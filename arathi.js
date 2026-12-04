/* ==========================================================
   模拟器：15 v 15 开旗战（下文为默认模拟器规则）

   旗杆 14 码内同层站定可开旗。每个人独立读条，受伤或离开范围后进度清零。
   开旗后有 12 秒确认期，其间暂停产分和墓地服务。原守方可读条反夺，
   成功后立即恢复控制。确认期结束后，突袭方取得据点。
   各稳定占领的据点每秒产出 5 点资源。
   复活每 10 秒一波。基地和稳定占领的墓地按到阵亡处的通行代价比较。
   墓地失守时，等待队列统一从原墓地改派，沿用同一波倒计时。
   行军沿桥或外岸小道进行，浅水减速，深水阻挡移动。
   ========================================================== */

var CAP_NEUTRAL = 3.6;
var CAP_ENEMY = 3.6;
var ASSAULT_WINDOW = 12;
var RES_TICK = 1.0;
var RES_PER_NODE = 5;
var RESPAWN_WAVE = 10;

// AzerothCore 3.3.5a. 下标为稳定占领的据点数，数对为间隔秒数和分值。
const ARATHI_WOTLK_TICKS = [[3, 0], [12, 10], [9, 10], [6, 10], [3, 10], [1, 30]];
const ARATHI_WOTLK_SUPPLY_RESPAWN = { heal: 20, dmg: 120, spd: 150 };

function walkingSpeedFactor(unit, dx, dy, layer) {
  const { x, y } = unit;
  if (ArathiMap.inWater(x, y)) {
    // 共用移速在水中跳过了平地步行系数，浅滩代价仍以步行速度为基准。
    const footSpeed = unit.role && !unit.npc ? FOOT_SPEED : 1;
    return footSpeed / ARATHI_WATER_COST;
  }
  const ramp = layer === 'r' && ArathiMap.rampAtHeightCell(x, y);
  if (ramp) {
    const forward = dx * (ramp.x2 - ramp.x1) + dy * (ramp.y2 - ramp.y1) >= 0;
    return 1 / (forward ? ramp.cost1To2 : ramp.cost2To1);
  }
  const length = Math.hypot(dx, dy);
  if (length === 0) return 1;
  const step = Math.min(ArathiMap.heightCell, length);
  const ahead = ArathiMap.groundAt(x + dx * step / length, y + dy * step / length);
  const grade = (ahead - ArathiMap.groundAt(x, y)) / step;
  if (Math.abs(grade) >= 0.15 && ArathiMap.rimRiseAt(x, y) >= 4 * ARATHI_HEIGHT_UNIT) {
    return 1 / (1.8 + 0.7 * smoothElevation((Math.abs(grade) - 0.15) / 0.60));
  }
  return rampSpeedForGrade(grade);
}

function dropHeight(x, y, tx, ty) {
  const dx = tx - x, dy = ty - y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return 0;
  // 边缘的网格会把崖面画成窄斜面，起跳高度取同层上沿。
  const lipOffset = 14 * ARATHI_SCALE / length;
  const lipX = x - dx * lipOffset, lipY = y - dy * lipOffset;
  const from = ArathiMap.elevationAt(x, y);
  const lip = ArathiMap.layerAt(lipX, lipY) === ArathiMap.layerAt(x, y) ? ArathiMap.elevationAt(lipX, lipY) : from;
  return Math.max(0, Math.max(lip, from) - ArathiMap.elevationAt(tx, ty));
}

function firstDropHeight(x, y, tx, ty, startLayer) {
  const length = Math.hypot(tx - x, ty - y);
  const steps = Math.ceil(length / (ArathiMap.heightCell / 2));
  let px = x, py = y;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const nx = x + (tx - x) * t, ny = y + (ty - y) * t;
    const layer = ArathiMap.layerAt(nx, ny);
    if (layer === 'r' || layer > startLayer) return null;
    if (layer < startLayer) {
      const beyond = Math.min(1, (i + Math.ceil(24 * ARATHI_SCALE * steps / length)) / steps);
      const lx = x + (tx - x) * beyond, ly = y + (ty - y) * beyond;
      return ArathiMap.layerAt(lx, ly) === layer ? dropHeight(px, py, lx, ly) : dropHeight(px, py, nx, ny);
    }
    px = nx; py = ny;
  }
  return null;
}

function fallDamageAtHeight(cls, height) {
  return fallDamageFor(cls) * clamp((height - 12) / (96 - 12), 0, 1);
}

function arathiObstacleRoute(unit, goal, waypoints, avoidLake = false) {
  const near = waypoints ?? ArathiMap.detourPoints.filter(point => dist(point.x, point.y, unit.x, unit.y) < 145 * ARATHI_SCALE);
  const allowShallows = !avoidLake && (ArathiMap.inWater(unit.x, unit.y) || ArathiMap.inWater(goal.x, goal.y));
  const crossesWater = avoidLake ? ArathiMap.crossesLakeOrBridge : ArathiMap.crossesWater;
  const canConnect = (a, b) => (allowShallows || !crossesWater(a.x, a.y, b.x, b.y))
    && ArathiMap.clearSegment(a, b);
  const points = [unit, ...near, goal];
  const last = points.length - 1;
  const cost = points.map(() => Infinity), previous = points.map(() => -1);
  const pending = new Set(points.keys());
  cost[0] = 0;
  while (pending.size) {
    let current = -1, best = Infinity;
    for (const i of pending) {
      const estimate = cost[i] + dist(points[i].x, points[i].y, goal.x, goal.y);
      if (estimate < best) { current = i; best = estimate; }
    }
    if (current < 0) return [];
    if (current === last) {
      const path = [];
      for (let i = last; i > 0; i = previous[i]) path.push(points[i]);
      return path.reverse();
    }
    pending.delete(current);
    const a = points[current];
    for (const i of pending) {
      const b = points[i], next = cost[current] + dist(a.x, a.y, b.x, b.y);
      if (next >= cost[i] || !canConnect(a, b)) continue;
      cost[i] = next;
      previous[i] = current;
    }
  }
  return [];
}

// 把徒步路线换算成等效平地距离，坡道和浅水沿用行军代价。
function arathiGroundCost(from, to) {
  if (!ArathiMap.clearSegment(from, to)) return Infinity;
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (!length) return 0;
  const steps = Math.ceil(length / ArathiMap.heightCell);
  let cost = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const point = { x: from.x + dx * t, y: from.y + dy * t };
    cost += (length / steps) / walkingSpeedFactor(point, dx / steps, dy / steps,
      ArathiMap.layerAt(point.x, point.y));
  }
  return cost;
}

let arathiGraveyardRoutes;
function buildArathiGraveyardRoutes() {
  const { graveyards, detourPoints, bridges, islandShallows } = ArathiMap;
  const points = [...new Map([
    ...Object.values(graveyards), ...detourPoints, ...islandShallows,
    ...bridges.flatMap(b => [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]),
  ].map(point => [point.x + ',' + point.y, point])).values()];
  const links = points.map(() => []);
  // 桥头、坡口、外岸路点及墙角均来自地图。长途利用相连的短路段。
  for (let from = 0; from < points.length; from++) {
    for (let to = from + 1; to < points.length; to++) {
      const a = points[from], b = points[to];
      if (dist(a.x, a.y, b.x, b.y) > 320 * ARATHI_SCALE) continue;
      const forward = arathiGroundCost(a, b);
      if (Number.isFinite(forward)) links[from].push({ to, cost: forward });
      const reverse = arathiGroundCost(b, a);
      if (Number.isFinite(reverse)) links[to].push({ to: from, cost: reverse });
    }
  }
  const fromGraveyard = Object.fromEntries(Object.entries(graveyards).map(([id, graveyard]) => {
    const origin = points.findIndex(point => point.x === graveyard.x && point.y === graveyard.y);
    const costs = points.map(() => Infinity);
    const visited = points.map(() => false);
    costs[origin] = 0;
    for (let step = 0; step < points.length; step++) {
      let next = -1, best = Infinity;
      for (let i = 0; i < points.length; i++) {
        if (!visited[i] && costs[i] < best) { next = i; best = costs[i]; }
      }
      if (next === -1) break;
      visited[next] = true;
      for (const { to, cost } of links[next]) {
        costs[to] = Math.min(costs[to], best + cost);
      }
    }
    return [id, costs];
  }));
  return { points, fromGraveyard };
}

function closestArathiGraveyard(ids, destination) {
  if (ids.length === 1) return ids[0];
  const { points, fromGraveyard } = arathiGraveyardRoutes;
  let closest = ids[0], best = Infinity;
  for (let i = 0; i < points.length; i++) {
    let id = closest, approach = best;
    for (const candidate of ids) {
      const cost = fromGraveyard[candidate][i];
      if (cost < approach) { id = candidate; approach = cost; }
    }
    if (approach >= best) continue;
    const total = approach + arathiGroundCost(points[i], destination);
    if (total < best) { closest = id; best = total; }
  }
  return closest;
}

var ArathiRules = {
  battlefield: 'arathi',
  field: ArathiMap.field,
  supportsPlayerCommand: true,
  defaultTarget: 2000,
  defaultTime: 200,
  defaultRespawn: RESPAWN_WAVE,
  firstRespawn: 3,
  assaultWindow: ASSAULT_WINDOW,
  startingTask: NODE_BS,
  startingScore(opts) { return opts.headP || 0; },
  home(side) { return ArathiMap.bases[side]; },
  inWater: ArathiMap.inWater,
  layerAt: ArathiMap.layerAt,
  elevationAt: ArathiMap.elevationAt,
  groundAt: ArathiMap.groundAt,
  sight: ArathiMap.sight,
  traceGround(x, y, tx, ty) {
    return ArathiMap.traceGround(x, y, tx, ty, this.startGatesClosed && this.t === 0);
  },
  shouldDisengage(unit, distance) { return distance > this.chaseLimit(unit); },
  interruptObjective(unit, hit) { if (unit.capNode) this.cancelUnitCap(unit, hit); },
  controlObjective(unit) {
    if (unit.capNode) {
      unit.state = 'capture';
      return true;
    }
    const node = this.nodes.find(n => this.canCapture(unit, n));
    return node ? this.beginCap(node, unit) : false;
  },
  prepareKnockback(source, target, distance) {
    return this.knockOff(source, target, distance) ? { x: target.x, y: target.y } : null;
  },
  finishKnockback(source, target, origin) {
    if (!origin) return;
    const start = ArathiMap.layerAt(origin.x, origin.y), end = ArathiMap.layerAt(target.x, target.y);
    if (start === 'r' || end === 'r' || end >= start) return;
    this.dropDown(target, ArathiMap.inWater(target.x, target.y),
      dropHeight(origin.x, origin.y, target.x, target.y), source, 'knockDropT');
    this.stat.knockoff = (this.stat.knockoff || 0) + 1;
  },
  spawnPoint(unit) {
    if (!unit.dead) return this.home(unit.side);
    const id = unit.respawnGraveyard ?? this.graveyardAt(unit.side, unit.deathX ?? unit.x, unit.deathY ?? unit.y);
    return ArathiMap.graveyards[id];
  },
  onSpawn(unit, base) {
    unit.respawnGraveyard = null;
    unit.arathiDetour = null;
    if (!ArathiMap.canStand(unit.x, unit.y)) {
      unit.x = base.x;
      unit.y = base.y;
    }
  },
  onDeath(unit) { unit.respawnGraveyard = this.graveyardAt(unit.side, unit.x, unit.y); },
  petSpawnPoint(unit) {
    const point = { x: unit.x + (unit.side === 'p' ? -18 : 18), y: unit.y + 10 };
    return ArathiMap.clearSegment(unit, point) ? point : { x: unit.x, y: unit.y };
  },
  movePet(pet, anchor, x, y, dt) {
    if (x === pet.x && y === pet.y) return;
    if (ArathiMap.inWater(pet.x, pet.y)) {
      x = pet.x + (x - pet.x) / ARATHI_WATER_COST;
      y = pet.y + (y - pet.y) / ARATHI_WATER_COST;
    }
    const step = this.traceGround(pet.x, pet.y, x, y);
    if (step.block || pet.arathiDetour?.points.length) {
      this.moveTo(pet, anchor.x, anchor.y, dt, 1, false, undefined, false, false);
    }
    else { pet.x = step.x; pet.y = step.y; }
  },
  displace(unit, x, y, knockback) {
    const step = this.traceGround(unit.x, unit.y, x, y);
    const landing = knockback && step.downhill ? ArathiMap.dropLanding(unit.x, unit.y, x, y) : null;
    unit.x = (landing || step).x;
    unit.y = (landing || step).y;
    unit.h = ArathiMap.layerAt(unit.x, unit.y);
    unit.arathiDetour = null;
  },
  updateBattlefieldAlerts() { this.updateAlerts(); },
  updateBattlefieldSupplies(dt) { this.updateCrates(dt); },
  beforeProjectiles(dt) { this.updateNodes(dt); },

  resetObjectives() {
    if (!this.usesWotlkRules) arathiGraveyardRoutes ??= buildArathiGraveyardRoutes();
    this.flags = null;
    this.resTick = 0.5;
    this.resourceDue = this.usesWotlkRules ? { p: 3, e: 3 } : null;
    this.startGatesClosed = true;
    this.nodes = ArathiMap.nodes.map((n, i) => ({
      i, ...n,
      owner: null,
      /* capBy / capT / capNeed 现在只是「领先者聚合」，给 AI 和侧栏看；
         真正的进度在每个人的 u.capT 上。capCount 是同时读条的人数。 */
      capT: 0, capNeed: CAP_NEUTRAL, capBy: null, capSide: null, capCount: 0,
      capP: 0, capE: 0,     // 双方各自有多少人正在读条（竞速时多个人同时读）
      // 确认期间保留原归属，原守方可以反夺，双方都停用该点墓地。
      assaultBy: null, assaultUntil: 0,
      lockT: 0, failT: 0, doneT: 0, capAt: -99,
      pIn: 0, eIn: 0, pHidden: 0, eHidden: 0, stall: 0, v: 0,
      // 正在开旗的人是不是潜行状态：潜行偷点时守军「看不见」，不会回防
      capStealth: false,
      // 守点人视野里发现敌人时拉响的警报（到期时刻），指挥官据此提前调人回防
      alarm: { p: 0, e: 0 }, alarmN: { p: 0, e: 0 }, alarmAt: { p: 0, e: 0 },
    }));
  },

  openStartGates() { this.startGatesClosed = false; },

  populateObjectives() {
    for (const node of this.nodes) this.crates.push(this.spawnCrate(node, true));
  },

  graveyardAt(side, dx, dy) {
    const available = [side, ...this.nodes.filter(n => n.owner === side && !n.assaultBy).map(n => n.id)];
    if (this.usesWotlkRules) {
      let closest = side, nearest = Infinity;
      for (const id of available) {
        const { x, y } = ArathiMap.graveyards[id];
        const distance = dist(dx, dy, x, y);
        if (distance < nearest) { closest = id; nearest = distance; }
      }
      return closest;
    }
    return closestArathiGraveyard(available, { x: dx, y: dy });
  },

  relocateGraveyardQueue(node) {
    const waiting = this.units.filter(u => u.dead && u.respawnGraveyard === node.id);
    if (!waiting.length) return;
    const { x, y } = ArathiMap.graveyards[node.id];
    const destination = this.graveyardAt(node.owner, x, y);
    for (const u of waiting) u.respawnGraveyard = destination;
  },

  /* 换岗登记：所有 task 赋值走这里，留下「上次岗位 + 换岗时间」，
     供 postScore 的惯性与回摆惩罚使用 —— 没有这两条，
     两秒一重排的指挥官会把人像摆棋子一样来回倒手。 */
  setTask(u, i) {
    if (u.task === i) return;
    u.lastTask = u.task;
    u.lastTaskT = this.t;
    u.task = i;
    u.taskT = this.t;
  },

  /* ---------------- 指挥官分岗 ----------------
     先算每个点该放几个人，再按性格把「人 × 岗位」配对。
     正在开旗的人不参与重排，否则旗会一直被打断。 */
  allocate() {
    this.allocateSide('p');
    this.allocateSide('e');
  },

  allocateSide(side) {
    const foe = side === 'p' ? 'e' : 'p';
    const all = [];
    for (const u of this.units) if (!u.dead && u.side === side) all.push(u);
    if (!all.length) return;

    const st = this.nodes.map(n => ({
      i: n.i, n,
      own: n.owner,
      myIn: side === 'p' ? n.pIn : n.eIn,
      // 潜行的人对敌方「看不见」：不算进回防人数，也不暴露开旗进度
      foeIn: Math.max(0, side === 'p' ? n.eIn - n.eHidden : n.pIn - n.pHidden),
      capping: (side === 'p' ? n.capP : n.capE) > 0,
      foeCapping: (side === 'p' ? n.capE : n.capP) > 0,
      retakers: n.owner === side && n.assaultBy === foe
        ? new Set(all.filter(u => u.manualYaw === undefined && this.canRetakeInTime(u, n))) : null,
      frac: n.capT / n.capNeed,
      alarm: n.alarm[side] > this.t,
      alarmN: n.alarmN[side],
    }));

    /* 正在开旗和正在进岛的单位留在当前岗位。确认期由来得及的原守方回防，
       突袭方留人护旗。 */
    const urgent = st.some(s => s.own === side && (s.foeIn > 0 || s.foeCapping || s.alarm || s.retakers?.size));
    const bsMine = st[NODE_BS].own === side;
    const locked = [];
    const list = [];
    for (const u of all) {
      /* 命令优先级高于调度器：受令单位直接钉在命令目标点，
         locked 会把它计入 quota（命令目标不再重复派 AI 的人手），
         也不参与配对 / 潜行渗透，避免「刚下令就被重排」。 */
      if (this.orderActive(u)) {
        this.applyOrderTask(u, u.order.node);
        locked.push(u);
        continue;
      }
      const committed = !bsMine && !urgent
        && u.commitTask === NODE_BS && this.t < u.commitT;
      (u.state === 'capture' || committed ? locked : list).push(u);
    }

    /* 守军钉岗硬闸：正在守的点归我方且出现敌情（敌人进圈 / 正在开旗 /
       警报 / 敌军接近 240px），血线安全就原地钉住 —— 敌人就是冲这个点
       来的，此时把守军调去开空点等于弃岗（伐木场两个守军先后脱岗、
       点白丢的教训）。被钉住的人会占住该点一个名额，等效自动增援。
       上限 = 守点表 max + 2，防止敌情时把整支机动部队都锁在原地。 */
    const pinned = this.nodes.map(() => 0);
    for (let k = list.length - 1; k >= 0; k--) {
      const u = list[k];
      const s = st[u.task];
      const n = this.nodes[u.task];
      if (!n || !s || s.own !== side || u.hp / u.maxHp <= 0.35) continue;
      if (s.retakers && !s.retakers.has(u)) continue;
      let foeNear = false;
      for (const o of this.units) {
        if (!o.dead && o.side !== side && Math.hypot(o.x - n.x, o.y - n.y) < 240) { foeNear = true; break; }
      }
      if (!(s.retakers || s.foeIn > 0 || s.foeCapping || s.alarm || foeNear)) continue;
      const dcap = (NODE_DEF[n.id] || {}).max || 0;
      if (pinned[u.task] >= dcap + 2) continue;
      pinned[u.task] += 1;
      locked.push(u);
      list.splice(k, 1);
    }

    const quota = this.nodes.map(() => 0);
    for (const u of locked) quota[u.task] += 1;

    /* ---- 守点表：每个点只留固定人数，其余全部是机动部队 ----
       铁匠铺 1–2 人（中枢，治疗/控场优先）、伐木场/金矿/农场各 1 人、
       兽栏 0 人（开完就走）。点一开下来就按这张表分流，多的人立刻转
       进攻 —— 这是修「全员死蹲到变色」的根。 */
    const defBase = this.nodes.map((n, i) => {
      const d = NODE_DEF[n.id];
      if (!d || st[i].own !== side || st[i].retakers || d.max <= 0) return 0;
      let need = d.min;
      // 铁匠铺是全图枢纽：中盘以后（或人手够、已经打起来）常驻 2 人
      if (n.id === 'bs' && (this.t > 30 || all.length >= 12 || st[i].foeIn > 0)) need = d.max;
      return Math.min(d.max, need);
    });
    /* 增援只允许三种情况，每种最多 +1，合计上限 2：
       敌方持续强行开旗 / 敌方 2 人以上集火 / 守军已经不在圈里。
       增援档位带迟滞：升档要敌情持续 4 秒才确认（敌人踩一下圈就走
       的情况不值得派人跑半张图），降档后再多守 6 秒才撤 ——
       否则守点人数在 1↔3 之间抖，每一轮重排都在换人，
       这就是「反复横跳」的另一半来源。
       唯一例外：敌人正在强行开旗（foeCapping）是最响的警报，
       第一档立即生效不等确认。 */
    if (!this.reinLvl) this.reinLvl = {};
    const rs = this.reinLvl[side]
      || (this.reinLvl[side] = this.nodes.map(() => ({ lvl: 0, upT: -999, dnT: -999, pend: 0 })));
    const defTotal = this.nodes.map((n, i) => {
      const d = NODE_DEF[n.id];
      if (!d || st[i].own !== side || st[i].retakers) {
        rs[i].lvl = 0; rs[i].upT = -999; rs[i].dnT = -999; return 0;
      }
      let raw = 0;
      if (st[i].foeCapping) raw += 1;
      if (st[i].foeIn >= 2) raw += 1;
      if (st[i].foeIn > 0 && st[i].myIn === 0) raw += 1;
      raw = Math.min(DEF_REINFORCE_MAX, raw);
      const r = rs[i];
      if (raw > r.lvl) {
        if (st[i].foeCapping && r.lvl === 0) { r.lvl = 1; r.pend = 0; r.upT = -999; }
        else {
          if (r.pend !== raw) { r.pend = raw; r.upT = this.t; }
          if (this.t - r.upT >= 4) { r.lvl = raw; r.pend = 0; r.upT = -999; r.dnT = -999; }
        }
      } else if (raw < r.lvl) {
        if (r.dnT === -999) r.dnT = this.t;
        if (this.t - r.dnT >= 6) { r.lvl = raw; r.dnT = -999; }
      } else {
        r.pend = 0; r.upT = -999; r.dnT = -999;
      }
      // 兽栏没有常驻位：只有真打起来才回防 1–2 人
      return defBase[i] > 0 ? defBase[i] + r.lvl : Math.min(2, r.lvl);
    });
    for (let i = 0; i < this.nodes.length; i++) {
      if (defTotal[i] > quota[i]) quota[i] = defTotal[i];
    }

    /* 开旗和确认期间留人护旗。原守方的反夺岗位只分给来得及赶到的人。 */
    for (const s of st) {
      if (s.retakers) quota[s.i] = Math.max(quota[s.i], Math.min(2, s.retakers.size));
      if (s.own === side) continue;
      if (s.n.assaultBy === side) quota[s.i] = Math.max(quota[s.i], Math.min(4, 2 + s.foeIn));
      else if (s.capping) quota[s.i] = Math.max(quota[s.i], 2);
    }

    /* 开局部署：别让家门口的近点把主力全吸走。
       常规抢点打分里，离基地最近的马厩 / 农场距离惩罚最小、分数最高，
       于是开局一大堆人挤去开近点，湖心铁匠铺反倒没人冲。
       这里开局前九秒直接按「离己方基地多远」摆阵：
         铁匠铺(湖心) 8 人主力 · 近点(马厩/农场) 2 人 · 次近点(伐木场/矿洞) 2 人
       余下 3 人分给对面的两个远点当骚扰。两军都用同一套规则、各自按自己的
       基地算距离，180° 对称不会被破坏。九秒后交回常规指挥官。 */
    if (this.t < 9) {
      const base = ArathiMap.bases[side];
      const order = this.nodes.map((n, i) => ({
        i, d: Math.hypot(n.x - base.x, n.y - base.y),
      })).sort((a, b) => a.d - b.d);
      const open = [0, 0, 0, 0, 0];
      open[NODE_BS] = 8;                 // 主力直插湖心
      open[order[0].i] = 2;             // 家门口的近点，只留两个人开旗
      open[order[1].i] = 2;             // 次近点（伐木场 / 矿洞）
      open[order[3].i] = 2;
      open[order[4].i] = 1;
      // 已经在开旗的人别被抽走，再把这个阵型对齐到在编人数
      for (let i = 0; i < open.length; i++) open[i] = Math.max(open[i], quota[i]);
      /* 开局阵型同样服从守点表：已经开下来的点只留固定守军，
         其余人立刻去压下一个点，不许蹲在旗下等人来。 */
      for (let i = 0; i < open.length; i++) {
        if (st[i].own === side && !st[i].retakers) open[i] = Math.min(open[i], defTotal[i]);
      }
      let sum = open.reduce((a, b) => a + b, 0);
      if (sum > all.length) {
        for (const i of [order[4].i, order[3].i, order[1].i, order[0].i, NODE_BS]) {
          while (sum > all.length && open[i] > 1) { open[i]--; sum--; }
          if (sum <= all.length) break;
        }
      }
      /* 剩下的人不塞回湖心岛（那是老版死蹲的来源），交给第 5 步
         当机动部队去抢下一个点。 */
      for (let i = 0; i < quota.length; i++) quota[i] = open[i];
    }

    // 5) 剩下的全去抢点：挑两个最值得打的，主力压一个
    const reservePosts = st.filter(s => !s.retakers);
    let rest = all.length - quota.reduce((a, b) => a + b, 0);
    let cand = [];
    if (rest > 0) {
      cand = st.filter(s => s.own !== side && s.n.assaultBy !== side).map(s => {
        let d = 0;
        for (const u of list) d += Math.hypot(u.x - s.n.x, u.y - s.n.y);
        d /= Math.max(1, list.length);
        /* 「有人守」要按净人数算：2v1 是我方占优，不该被当成软柿子之外
           的硬骨头。以前只看 foeIn>0 就扣分、stall 一涨再扣 26，
           结果伐木场 2 打 1 正要拿下时，分数反而低于无人守的农场，
           主力被整批抽走，旗卡在半路。现在占优的点反过来加权，僵持惩罚
           只在「我方没占到人数优势」时才生效。 */
        const net = s.myIn - s.foeIn;
        const opening = s.capping || (s.n.capSide === side && s.n.capT > 0.4);
        const sc = s.n.w * 36               // 点越肥越想打（铁匠铺是硬通货）
          - Math.max(0, -net) * 4.6         // 真以少打多才换软柿子
          + Math.min(3, Math.max(0, net)) * 6 // 人数占优的点压上打完
          - d * 0.042                       // 太远不划算
          + (s.own === foe ? 6 : 0)         // 抢敌人的点更有价值
          + (s.foeCapping ? 12 : 0)         // 敌人正在开，赶紧去打断
          + (opening ? 16 : 0)              // 我们正在开（有进度也算），去把旗护住
          // 僵持久了换热点的便宜仗可以，但铁匠铺这种硬骨头不能放；
          // 我方人数占优时不算僵持 —— 那是在推进，不是在拉锯
          - Math.min(26, (s.n.stall || 0) * 3.2)
            * (net > 0 ? 0.1 : (s.n.w > 1.4 ? 0.16 : 1));
        return { s, sc };
      }).sort((a, b) => b.sc - a.sc);

      if (!cand.length) {
        /* 五个点全是我方的：剩下的人是机动预备队，不是新的守军 ——
           压在离敌方基地最近的两个点（那是敌人反扑必经之路），
           每个点最多再放 4 个，多的往第三个点摊。守点表本身不变：
           常驻还是 1–2 人，不会退化成全员死蹲。 */
        const eb = ArathiMap.bases[foe];
        const order = reservePosts.slice().sort((a, b) =>
          Math.hypot(a.n.x - eb.x, a.n.y - eb.y) - Math.hypot(b.n.x - eb.x, b.n.y - eb.y));
        for (const s2 of order) {
          if (rest <= 0) break;
          const room = Math.max(0, 4 - quota[s2.i]);
          const take = Math.min(room, rest);
          quota[s2.i] += take;
          rest -= take;
        }
        if (rest > 0 && order.length) quota[order[0].i] += rest;
        rest = 0;
      } else {
        /* 主攻点粘性：第一名与上一轮主攻分差 < 10 时沿用旧目标。
           距离分随人潮流动 —— 人往 B 走，B 的均距就变小、分数就涨，
           两秒后整队又被吸回去，这是全队 A→B→A 的总开关。
           只有新目标明显更值得打（领先 ≥10 分）才换。 */
        if (!this.allocMain) this.allocMain = {};
        let mainI = cand[0].s.i;
        const prevMain = this.allocMain[side];
        if (prevMain != null) {
          const pc = cand.find(c => c.s.i === prevMain);
          if (pc && cand[0].sc - pc.sc < 10) mainI = prevMain;
        }
        this.allocMain[side] = mainI;
        const toMain = clamp(Math.round(rest * 0.55), Math.min(4, rest), rest);
        quota[mainI] += toMain;
        rest -= toMain;
        if (rest > 0) {
          const secI = cand[1] ? cand[1].s.i : mainI;
          const toSec = Math.ceil(rest * 0.62);
          quota[secI] += toSec;
          rest -= toSec;
        }
        if (rest > 0) {
          const thirdI = cand[2] ? cand[2].s.i : (cand[1] ? cand[1].s.i : mainI);
          quota[thirdI] += rest;
        }
      }
    } else if (quota.reduce((a, b) => a + b, 0) <= 0) {
      // 五个点全是我方的，多余的人摊到最肥的点
      let best = 0;
      for (let i = 1; i < this.nodes.length; i++) if (this.nodes[i].w > this.nodes[best].w) best = i;
      quota[best] += all.length;
    }

    // 6) 排岗：所有「人 × 岗位」按意愿排序，一个个落位
    const assigned = quota.map(() => 0);
    for (const u of locked) assigned[u.task] += 1;

    const hasHome = st.some(s => s.own === side);
    const taken = {};
    for (const u of locked) taken[u.id] = 1;

    /* 记住排岗前每个人的岗位：落位后做「椅子互换」还原 ——
       u1 A→B 且 u2 B→A 的纯交换没有任何战术价值，
       只是两个人对着跑一趟全图，这是肉眼最明显的一种横跳。 */
    const prevTask = new Map();
    for (const u of list) prevTask.set(u.id, u.task);

    const pairs = [];
    for (const u of list) {
      for (let i = 0; i < this.nodes.length; i++) {
        if (quota[i] <= assigned[i]) continue;
        if (st[i].retakers && !st[i].retakers.has(u)) continue;
        pairs.push({ u, i, sc: this.postScore(u, st[i], hasHome) });
      }
    }
    pairs.sort((a, b) => b.sc - a.sc);

    const commitBS = (u, i) => {
      if (i !== NODE_BS || !bsMine) return;
      if (dist(u.x, u.y, st[i].n.x, st[i].n.y) > st[i].n.r) {
        u.commitTask = NODE_BS;
        u.commitT = this.t + 26;   // 够走完整段桥，到位后还能守一会儿
      }
    };
    for (const p of pairs) {
      if (taken[p.u.id]) continue;
      if (assigned[p.i] >= quota[p.i]) continue;
      this.setTask(p.u, p.i);
      commitBS(p.u, p.i);
      assigned[p.i]++;
      taken[p.u.id] = 1;
    }
    /* 椅子互换还原：互换对配额是中性的（两边计数不变），直接还原。 */
    const moved = list.filter(u => prevTask.get(u.id) !== u.task);
    for (let a = 0; a < moved.length; a++) {
      for (let b = a + 1; b < moved.length; b++) {
        const u1 = moved[a], u2 = moved[b];
        if (!u1 || !u2) continue;
        const before1 = prevTask.get(u1.id), before2 = prevTask.get(u2.id);
        if (before1 === u2.task && before2 === u1.task
            && (st[before1]?.retakers?.has(u1) ?? true) && (st[before2]?.retakers?.has(u2) ?? true)) {
          u1.task = prevTask.get(u1.id);
          u2.task = prevTask.get(u2.id);
          moved[a] = null; moved[b] = null;
        }
      }
    }
    /* 潜行渗透：潜行游击队（贼 ×2 + 野德）抽出来摸没人守的点。
       阿拉希的经典配置就是「1 贼 1 德」的游击组 —— 潜行职业的价值
       全在偷旗和骚扰，混进正面团等于白给。这里最多派两人分赴两个
       空点，单走型（敏锐贼 / 野德）优先；只在他原岗位还有别人时才抽，
       别把主攻点抽空。 */
    if (this.t >= 10) {
      const spots = st.filter(s => s.own !== side && !s.n.assaultBy && s.foeIn === 0)
        .sort((a, b) => b.n.w - a.n.w);
      const stealthers = list.filter(u => this.stealthOf(u))
        .sort((a, b) => {
          const la = this.classTags(a).lone ? 1 : 0, lb = this.classTags(b).lone ? 1 : 0;
          if (la !== lb) return lb - la;   // 单走型优先
          return (TRAITS[b.trait].sneak || 0) - (TRAITS[a.trait].sneak || 0);
        });
      const used = {};
      for (let si = 0; si < 2 && si < spots.length && si < stealthers.length; si++) {
        const spot = spots[si];
        /* 最短驻留 8 秒：敌人进圈又出圈会让 foeIn 在 0↔1 抖，
           把贼拉出来又派回去 —— 不到 8 秒不折腾他（岗位换人除外）。 */
        const sneaker = stealthers.find(u => !used[u.id]
          && (assigned[u.task] || 0) > 1
          && ((st[u.task] && st[u.task].own === side)
            || this.t - (u.taskT || -999) > 8)
          && !(st[u.task] && st[u.task].own !== side && st[u.task].foeIn === 0));
        if (!sneaker) break;
        used[sneaker.id] = 1;
        assigned[sneaker.task] = Math.max(0, (assigned[sneaker.task] || 0) - 1);
        this.setTask(sneaker, spot.i);
        commitBS(sneaker, spot.i);
        quota[spot.i] = Math.max(quota[spot.i], 1);
        assigned[spot.i] = (assigned[spot.i] || 0) + 1;
      }
    }

    // 还有没安排的人，一律补到主攻点
    const extra = cand[0]?.s.i ?? reservePosts.find(s => s.i === NODE_BS)?.i ?? reservePosts[0]?.i;
    for (const u of list) {
      if (taken[u.id] || extra === undefined) continue;
      this.setTask(u, extra);
      commitBS(u, extra);
      taken[u.id] = 1;
    }

    /* 7) 捡箱子：排完岗再看谁顺路。
       一个箱子同阵营只派一个人，派出去的人最多花八秒，走不到就回去干正事。
       守湖心岛/正在开旗的人不参与 —— 那两件事比一个木箱值钱得多。 */
    for (const u of all) {
      if (u.crate && (u.crate.taken || this.crates.indexOf(u.crate) < 0)) u.crate = null;
      if (u.crate && this.t >= u.crateT) u.crate = null;
      if (u.crate) continue;                        // 已经在路上了，别重复派
      if (this.isDefender(u, this.nodes[u.task]) || u.state === 'capture') continue;
      /* 站在一面还没拿下的旗圈里，就别去捡箱子了 ——
         旗的收益是每分钟的分数，木箱只是 15 秒的增益。 */
      const cn = this.nodes[u.task];
      if (cn && cn.owner !== u.side
          && Math.hypot(u.x - cn.x, u.y - cn.y) <= cn.r * 1.15) continue;
      if (this.t < 4) continue;                     // 开局先抢点
      const pick = this.crateTarget(u);
      if (!pick) continue;
      u.crate = pick.c;
      u.crateT = this.t + 6;
      pick.c[u.side === 'p' ? 'claimP' : 'claimE'] = { by: u.id, t: this.t + 6 };
    }
  },

  /* 是不是这个点的常驻守军：点归我方、任务点就是它，且守点表里要留人。
     兽栏（st）min = 0，永远不算常驻 —— 开完就走，有敌情再回防。 */
  isDefender(u, n) {
    if (!u || !n || u.dead || n.owner !== u.side || u.task !== n.i) return false;
    const d = NODE_DEF[n.id];
    return !!d && d.min > 0;
  },

  /* 这个职业去这个岗位的适配分。和性格分叠加，不改性格权重。 */
  postFit(u, s) {
    const t = this.classTags(u);
    const isBS = s.i === NODE_BS;
    /* 只有伐木场 / 矿洞算「远点小队」。农场和马厩权重同为 1.0，
       但离基地近、常年打遭遇战，用 w 判断会把它们误当远点让刺杀贼去单偷。 */
    const small = s.n.id === 'mill' || s.n.id === 'mine';
    const underAttack = s.foeIn > 0 || s.foeCapping || s.alarm;
    const job = s.own === u.side ? (underAttack ? 'reinforce' : 'defend')
      : isBS ? 'teamfight' : small && !s.foeIn && !s.foeCapping ? 'flank' : 'skirmish';
    let sc = this.specRoleFit(u, job) * 6;

    if (s.own === u.side) {
      /* 守自家点 = 岗哨，不是决战：坦克能扛、治疗能续航、雷达职业报警早。
         纯近战输出守点没价值 —— 对方一转点就是空守；
         潜行和机动型的价值全在「出去摸」，钉在旗下看旗是纯浪费。
         治疗只给小分：奶是全队最稀缺的资源，本职是跟团，
         守点按下面各点的分工表选人，别让 +22 的大分把奶钉死在旗圈里。 */
      if (t.tank) sc += 26;
      if (t.heal) sc += 10;
      if (t.aoe) sc += 12;
      if (t.caster) sc += 6;
      if (t.scout) sc += 10;
      if (t.duel && !t.tank) sc -= 8;
      if (t.stealth) sc -= 34;
      if (t.mobile && !t.stealth) sc -= 8;
      if (t.dot) sc -= 8;
      /* 阿拉希正宗守点分工：点位不同，要的守军类型也不同。
         铁匠铺靠续航+控制拉扯，伐木场靠打断/减速消耗，农场靠近战牵制，
         金矿靠机动风筝拖时间 —— 纯输出脆皮单独守点等于白送一个点。 */
      const nid = s.n.id;
      if (nid === 'bs') {
        if (t.heal) sc += 20;                       // 治疗第一优先（10+20=30 > 坦克 26）
        else if (t.aoe || t.caster) sc += 10;       // 控场远程
        else if (t.duel) sc += 6;                   // 功能近战
        else sc -= 10;                              // 纯输出 / 脆皮
      } else if (nid === 'mill') {
        if (t.scout || t.caster) sc += 14;          // 猎/法/鸟德：打断+消耗
        if (t.mobile && !t.tank) sc += 8;
        if (t.tank) sc -= 10;
        if (t.heal) sc -= 8;
      } else if (nid === 'farm') {
        if (t.duel && !t.tank) sc += 14;            // 近战牵制、能脱战
        if (t.caster) sc -= 6;
        if (t.heal) sc -= 6;
      } else if (nid === 'mine') {
        if (t.mobile) sc += 16;                     // 高机动风筝，只求拖
        if (t.tank) sc -= 16;
        if (t.heal) sc -= 18;
        if (t.caster && !t.mobile) sc -= 8;
      }
      // 真打起来了就别再挑职业，能扛能奶的立刻回防最值钱
      if (underAttack) {
        if (t.tank) sc += 18;
        if (t.heal) sc += 16;
        if (t.aoe) sc += 10;
        if (t.stealth) sc += 12;
      }
    } else if (isBS) {
      /* 铁匠铺 = 湖心大团：治疗 / AOE / 坦克的正面战场。
         治疗加分不能给太狠，否则全队奶妈一窝蜂挤在湖心、别的点没人奶。
         潜行是偷点游击队，塞进正面团等于白给 —— 阿拉希的铁律：
         潜行职业不该出现在打团的路上。 */
      if (t.heal) sc += 18;
      if (t.tank) sc += 16;
      if (t.aoe) sc += 18;
      if (t.caster) sc += 8;
      if (t.stealth) sc -= (t.lone ? 30 : 18);
      if (t.mobile && !t.stealth) sc -= 6;
      if (t.dot) sc -= 8;
    } else if (small) {
      if (s.foeIn === 0 && !s.foeCapping) {
        /* 空远点：潜行游击队的主场（矿洞地形隐蔽，是偷袭最佳选择）。
           两个贼专精 + 野德都要承担偷点；单走型（敏锐/野德）更纯粹，分更高。
           坦克走得慢、治疗打不死人、慢热 DoT 还没叠起来旗就没了。 */
        if (t.stealth) sc += t.lone ? 38 : 30;
        if (t.mobile) sc += 14;
        if (t.duel) sc += 8;
        if (t.tank) sc -= 24;
        if (t.heal) sc -= 30;
        if (t.caster && !t.mobile) sc -= 6;
      } else {
        /* 有人守的远点变成遭遇战：能打、能奶、能扛的反而合适 */
        if (t.duel) sc += 14;
        if (t.aoe) sc += 12;
        if (t.heal) sc += 12;
        if (t.tank) sc += 8;
        if (t.stealth) sc -= 8;
      }
    } else {
      /* 农场 / 马厩近点：家门口，攻守都快。空着的近点潜行顺手就能开；
         有人守时坦克治疗稍微优先，潜行别窝在家门口打消耗战。
         马厩例外：它是进攻跳板，开完旗就该走人 ——
         奶蹲马厩等于把全队最稀缺的续航钉在没人打架的地方，倒扣。 */
      if (t.tank) sc += 10;
      if (s.n.id === 'st') {
        if (t.heal) sc -= 10;
        if (t.caster) sc += 6;
        /* 武器战这类纯输出近战守马厩 = 拿输出岗哨，白给。
           近战牵制的活归农场（duel +14），马厩要的是能报警/能拖的法系与坦克。 */
        if (t.duel) sc -= 14;
        if (t.scout) sc += 8;
      } else {
        if (t.heal) sc += 10;
        if (t.caster) sc += 6;
      }
      if (s.foeIn === 0 && !s.foeCapping) {
        if (t.stealth) sc += 12;
      } else {
        if (t.stealth) sc -= 14;
      }
    }
    return sc;
  },

  /* 我这个性格，去这个岗位合不合适 */
  postScore(u, s, hasHome) {
    const tr = TRAITS[u.trait];
    const d = Math.hypot(u.x - s.n.x, u.y - s.n.y);
    const mine = s.own === u.side;
    let sc = -d * 0.055 + this.postFit(u, s);

    if (mine) {
      sc += 11 * tr.hold;
      if (s.retakers) sc += 80;
      // 铁匠铺是湖心岛：刚打下来时人就在岛上，先让这几位守住旗，
      // 别在两秒一次的重排里一窝蜂散去别的点，留新兵在半路上赶
      if (s.i === NODE_BS && d < s.n.r * 2.4 && this.t - s.n.capAt < 16) sc += 30;
      if (s.foeIn > 0) sc += (26 + s.foeIn * 14) * tr.recall;
      if (s.foeCapping) sc += (34 + s.frac * 40) * tr.recall;   // 旗快被开掉了，拼了
      if (s.alarm && s.foeIn === 0) sc += (16 + s.alarmN * 3) * tr.recall;  // 守点人求援
      if (s.foeIn > 0 && s.myIn === 0) sc += 12;
      /* 性格 ↔ 点位硬绑定（用户规则）：
         死守/稳重 → 金矿、伐木场；死忠 → 铁匠铺；游击/猎手 → 农场；
         勇猛 → 绝不守点，全程机动进攻。 */
      const pref = DEF_TRAITS[u.trait] || [];
      if (pref.indexOf(s.n.id) >= 0) sc += 24;
      if (u.trait === 'brave') sc -= 70;
      /* 守军钉岗：现任守军就是「常驻」。
         没敌情 + 性格绑定 → +40 防两秒一换人；
         有敌情（敌人进圈 / 正在开旗 / 警报）→ 更要钉住：
         敌人就是冲着这个点来的，守军此时脱岗去开空点等于弃岗
         （伐木场守军被抽去金矿，半路被吃掉、点白丢，就是这条的教训）。
         残血（<35%）例外 —— 守军有权撤退，别钉着让他原地送死。 */
      const onPost = u.task === s.i;
      /* 威胁 = 进圈 / 正在开旗 / 警报 / 敌人接近中（240px 内）。
         只看 foeIn 会在「敌人大军压到 200px、还没踏进旗圈」的空窗里
         把钉岗分撤掉 —— 守军恰好在开打前一秒被抽走（实战复现过）。 */
      let foesAround = 0;
      for (const o of this.units) {
        if (o.dead || o.side === u.side) continue;
        if (Math.hypot(o.x - s.n.x, o.y - s.n.y) < 240) { foesAround = 1; break; }
      }
      const threat = s.foeIn > 0 || s.foeCapping || s.alarm || foesAround > 0;
      if (onPost) {
        if (threat) sc += u.hp / u.maxHp > 0.35 ? 90 : -40;
        else if (pref.indexOf(s.n.id) >= 0) sc += 40;
      }
      // 单走型潜行别留在自家旗下看旗，那是浪费（刺杀贼不在此列）
      if (this.classTags(u).lone) sc -= 16 * (tr.sneak || 0);
    } else {
      sc += (27 * s.n.w + 9) * tr.push;
      if (s.foeCapping) sc += 13 * tr.recall;                   // 敌人正在开别的点
      if (s.capping) sc += 20;                                  // 我们正在开这个点，去护旗
      /* 有人守 + 僵持才劝退；我方人数占优时那是正在推进，别掉头 */
      if (s.foeIn > s.myIn && s.n.stall > 5 && u.task !== s.i && s.n.w < 1.4) sc -= 22;

      /* 单走型潜行按性格挑活：sneak 高的专摸空点，有人守就绕着走。
         刺杀贼虽也潜行，但定位是团战持续伤害，跟大队推进才对。 */
      if (this.classTags(u).lone) {
        const sn = tr.sneak || 0;
        if (s.foeIn === 0) sc += 10 + 34 * sn;
        else sc -= 14 + 26 * sn;
      }
      /* 治疗本职是跟团奶人，不抢旗手：我方人多的点才值得跟过去，
         独自去空点开旗既浪费奶量又容易被单杀。 */
      if (this.isHealer(u)) {
        sc += (s.myIn - 1) * 7;                 // 0人 -7，3人 +14
        if (s.myIn === 0 && s.foeIn > 0) sc -= 10;
      }
    }

    /* 惯性：已经在往这儿走的，别因为一点风吹草动就掉头。
       基础 20 分之外，刚换岗 12 秒内再叠一份衰减奖励 ——
       「刚到新岗位就被抽走」是最典型的横跳来源；
       反向：从某岗位被调走 20 秒内又想回去，按剩余时间扣分，
       A→B→A 的三连跳就断在这一条上。 */
    /* 惯性（徘徊治理）：每单位每局 ~9 次换岗 = 全队每局 ~270 次，
       每次都是一趟新行军 —— 换岗必须「真有价值」而不是打分抖动。
       在任 +34 基础 + 到岗 14 秒内衰减 +64（刚到就被抽走是最典型横跳）；
       反向 A→B→A：26 秒内回旧岗最多 -55。 */
    if (s.i === u.task) {
      sc += 34 + 64 * Math.max(0, (14 - (this.t - (u.taskT || 0))) / 14);
    } else if (s.i === u.lastTask && this.t < (u.lastTaskT || -999) + 26) {
      sc -= 55 * (1 - (this.t - (u.lastTaskT || 0)) / 26);
    }

    // 死守型绝不出自家半场 —— 但开局一个点都没有时，得先跟着去打一个
    if (tr.home && !mine && hasHome) sc -= 140;

    sc += (u.id % 5) * 0.7;
    return sc;
  },

  /* ---------------- 单兵行为 ----------------
     打架优先于开旗：身边有敌人、或者刚被人打着，先还手解决掉；
     周围没威胁才轮到「离旗最近的那一个」去读条，其余人打掩护。
     开旗的人挨打会被打断并清空进度。 */
  act(u, dt) {
    /* 泡水计时：走水路的时间要算在每一帧上，而不只是移动时。
       光记「泡了多久」不够 —— 从岸边游到湖心岛的沙滩要七八秒，
       按时间一刀切会把人从半路赶回岸上，回到岸上目标还在对岸，
       于是又下水，来回横跳（看着就是在河边反复蹚水）。
       所以同时记这一趟水里的「净位移」：只有泡了很久又几乎没挪窝，
       才算真的卡住了，才需要先上岸。 */
    if (ArathiMap.inWater(u.x, u.y)) {
      if (!(u.wetT > 0)) { u.wetT = 0; u.wetX0 = u.x; u.wetY0 = u.y; }
      u.wetT += dt;
      u.wetNet = Math.hypot(u.x - u.wetX0, u.y - u.wetY0);
    } else {
      u.wetT = 0;
      u.wetNet = 0;
    }

    const role = ROLES[u.role];
    const n = this.nodes[u.task] || this.nodes[NODE_BS];
    const dc = dist(u.x, u.y, n.x, n.y);

    /* 铁匠铺不再「站在岛上就一律钉 18 秒」：刚打下来那一下会同时钉住
       七八个人，整批蹲在岛上直到变色。现在守军由守点表点名（bs 1–2 人），
       其余人开完旗就被分流转走。 */

    // 在水里泡了半天却几乎没挪窝：顶着崖壁、或者被人挤在浅水里打转，先爬上岸
    // 阈值放宽一点：在水里原地打架、或贴着崖壁磨的人也要赶上岸，
    // 但「正在朝沙滩游」的人净位移一直在涨，不会被误伤
    if (u.wetT > 2.6 && u.wetNet < 34 && u.state !== 'capture') {
      this.dismount(u);
      const sh = this.shoreGoal(u);
      if (sh) {
        // 上岸后先走陆路，避免重新走回原来的浅滩。
        u.dryUntil = this.t + 4.5;
        u.state = 'move';
        u.tgt = null;
        this.moveTo(u, sh.x, sh.y, dt, 1, true);
        return;
      }
    }

    // 先判断眼前有没有该打的敌人，再决定要不要开旗。
    // 旧版把开旗排在最前，开旗的人被弓手点着也站着读条。
    const tgt = this.pickEnemy(u);
    u.tgt = tgt;
    if (tgt) this.dismount(u);
    // 守护德铁鬃：交战中怒气够就叠一层，不打断正常战斗/开旗流程
    this.tryFur(u);
    /* 站在待开的旗圈里被骚扰时怎么办，由性格决定（TRAITS.cap）：
       hold 顶着开 —— 只有血见底、或近战已经能砍到才放手回击；
       drive 先驱逐 —— 只打圈里的，人赶出圈就回去接着开；
       chase 追杀 —— 谁动手就追出去弄死他。
       以前所有人都是「有敌人就先打完」，于是混战里旗永远开不动。 */
    const capStyle = (TRAITS[u.trait] || TRAITS.steady).cap || 'drive';
    const needCap = this.shouldOpenFlag(u, n);
    const inCapRing = needCap && this.inFlagRange(u, n);
    if (needCap && n.assaultBy) u.crate = null;
    if (!inCapRing && this.t - (u.capBreakT || 0) > 12) u.capBreak = 0;  // 离开旗圈一阵就把账清了
    let danger = false;
    if (tgt) {
      const dtar = Math.hypot(tgt.x - u.x, tgt.y - u.y);
      // 近战贴到能挥刀的距离就得回手；远程则必须是真的在射我，
      // 否则一个弓手站远处晃就能把全场的旗都拖住
      const threat = (role.key === 'melee' && dtar <= role.range + 12)
        || (this.t < u.revengeT && tgt.id === u.lastHitId);
      // 有人在开别的旗：打断比开自己的值钱，但顶着开的性格不管
      const foeCapper = !!this.capNodeOf(tgt) && dtar < 150;
      /* 旗已经开了大半：什么性格都先顶完这最后一段，
         被打断一次进度就清零，重来比挨两下贵得多。 */
      const capN = u.state === 'capture' ? this.capNodeOf(u) : null;
      const capP = (capN && u.capNeed) ? u.capT / u.capNeed : 0;
      /* 连着被打断三次：说明「先清场再开」这条路根本清不干净，
         换成硬顶——血还剩三分之二以上就顶着把旗按完。
         这一条对三种性格都生效，是给「开旗意愿」兜底的最后一道。 */
      const stubborn = inCapRing && (u.capBreak || 0) >= 3 && u.hp > u.maxHp * 0.35;
      if (inCapRing && capP > 0.72 && u.hp > u.maxHp * 0.35) {
        danger = false;
      } else if (stubborn) {
        danger = false;
      } else if (threat || foeCapper) {
        if (inCapRing && capStyle === 'hold') {
          const hpR = u.hp / u.maxHp;
          danger = hpR < 0.42 || (role.key === 'melee' && dtar <= role.range + 8);
        } else if (inCapRing && capStyle === 'drive') {
          /* 驱逐不是清场：只把贴到刀口上的人赶开。
             圈里我方人更多时干脆不赶 —— 有队友顶着，旗手就该按旗；
             人不占优才回头赶人（不然边开边被捅，什么都干不成）。 */
          const myN = u.side === 'p' ? n.pIn : n.eIn;
          const foeN = Math.max(0, u.side === 'p' ? n.eIn - n.eHidden : n.pIn - n.pHidden);
          danger = foeCapper || (myN <= foeN && dtar <= role.range + 14)
            || (this.t < u.revengeT && tgt.id === u.lastHitId
                && dtar <= role.range + 14);
        } else {
          danger = true;
        }
      }
      /* 驱逐型只是「赶一下」：圈里缠斗超过三秒就回头按旗。
         人头什么时候都能补，旗的进度是唯一等不起的东西。
         开起来之后计时清零，下次再被缠上重新计三秒。 */
      if (inCapRing && capStyle === 'drive') {
        if (danger) {
          if (!u.driveT) u.driveT = this.t;
          if (this.t - u.driveT > 3.2) danger = false;
        }
      } else u.driveT = 0;
      if (!danger && u.state === 'capture') u.driveT = 0;

      /* 修「开旗人被打断后呆站原地挨射」：连续被打断 2 次以上、
         且打我的就是眼前这个射手（就在射程边上），先出去把人解决掉，
         别站在圈里无限复读 0.45 秒的读条冷却。 */
      if (!danger && inCapRing && (u.capBreak || 0) >= 2
          && tgt.id === u.lastHitId && this.t < u.revengeT
          && dtar <= Math.max(role.range + 80, 120)) {
        danger = true;
      }

      if (danger && u.state === 'capture') u.fightHoldT = this.t + 0.45;
    }

    /* 混合职业：队友掉到阈值以下就补一口，但旗已经快开了就先开完——
       读条治疗会中断开旗并清空进度。 */
    const capNow = u.state === 'capture' ? this.capNodeOf(u) : null;
    const capFrac = (capNow && u.capNeed) ? u.capT / u.capNeed : 0;
    /* 旗手站在待开旗圈里、身边没有贴脸威胁时，先把旗按完再谈治疗。
       以前只看「正处于 capture 状态的人」的进度：旗手一被打断，state 就
       变了、capFrac 归 0，于是「进度 <30% 允许治疗」每帧恒成立，治疗职业
       站在旗圈里无限读条，旗卡在半路没人推；指挥官一看「有人守 + 僵持」
       就把 2v1 占优的人抽去软柿子点 —— 伐木场开不下旗就跑农场是这个死循环。
       濒死（<35%）例外：命都快没了先保命。 */
    const onFlag = !danger && inCapRing && this.isCapper(u, n)
      && (u.capNode === n || this.canCapture(u, n));
    const flagFirst = onFlag && u.hp / u.maxHp >= 0.35;
    /* 保命先于读条：治疗职业低血时以前会一直刷自己的圣光闪现，
       生存技能一次都放不出来。这里先给一次机会，不开才去读治疗。 */
    if (u.cd <= 0 && tgt && this.trySurvival(u, tgt, Math.hypot(tgt.x - u.x, tgt.y - u.y))) return;
    if (u.cd <= 0 && !flagFirst && capFrac < 0.3 && !this.healerKiteOrHeal(u, dt) && this.castHeal(u)) return;

    if (onFlag && this.t >= (u.fightHoldT || 0)) {
      this.dismount(u);
      u.state = 'capture';
      u.tgt = null;
      u.face = u.x > n.flag.x ? -1 : 1;
      return;
    }

    /* 顺路捡箱子：指挥部每两秒派一次，这里只负责走过去。
       走到拾取半径内就放手，由 updateCrates 结算（那边对所有单位一视同仁）。
       正在被贴脸打（danger）就不捡了，命比箱子重要。 */
    if (!danger && u.crate) {
      const c = u.crate;
      if (c.taken || this.crates.indexOf(c) < 0 || this.t >= u.crateT) {
        u.crate = null;
      } else if (dist(u.x, u.y, c.x, c.y) <= CRATE_PICK_R - 3) {
        u.crate = null;
      } else {
        u.state = 'loot';
        u.tgt = null;
        if (!tgt && this.prepareMount(u, dist(u.x, u.y, c.x, c.y) - CRATE_PICK_R)) return;
        this.moveTo(u, c.x, c.y, dt, 1);
        return;
      }
    }

    /* 刚判定卡住：先按「换个方向走两步」脱困，别接着一帧一左一右地抖。
       走完这两步（或走出去了）再回来照常打架。 */
    if (this.t < (u.escT || 0) && u.escP) {
      if (dist(u.x, u.y, u.escP.x, u.escP.y) < 10) {
        u.escT = 0; u.escP = null; u.tryN = 0;
      } else {
        u.state = 'move';
        u.tgt = null;
        this.moveTo(u, u.escP.x, u.escP.y, dt, 1, true);
        return;
      }
    }

    if (tgt) return this.fightUnit(u, tgt, dt, n);

    // 脱战吃喝：坐下就现形，所以必须先在周围没人的地方坐。
    // 之前只看「自己没在打/挨打」，结果跑敌人跟前潜行一下就坐下了 —— 那等于送人头。
    // 现在先按真实距离查一次：附近有人就先退开，退到安全半径外再吃。
    /* 修改点（硬安全规则·喝水五条）：foodAt 只是「尝试喝水」的血量门槛，
       不等于允许喝水。五条全部满足才坐：
       ① 血量 ≤ 性格 foodAt          ② 视野内没有可见敌人（foeNearby）
       ③ 不在争夺热点区域（hotZone）  ④ 没有持续伤害 DoT（hasDot）
       ⑤ 没有紧急指挥任务（hotZone 里的任务点被突袭/敌方开旗判定）
       ②不满足时改为向安全区域撤退（下面 foeNearby 分支），不是原地坐下。
       勇猛性格的门槛再砍半 —— 机动进攻型极少坐下，优先保持走位待命。
       受指挥命令约束的单位（orderBusy）不坐：任务没交回不吃饭。 */
    const foodGate = (TRAITS[u.trait].foodAt || 0.4) * (u.trait === 'brave' ? 0.5 : 1);
    /* 守点人血不满就补满：站在自家旗下等敌人，带 60% 血守旗等于白送
       第一波伤害。无敌情时守军门槛提到 92% —— 差一口也坐下来吃满再站；
       机动部队维持性格阈值不变（勇猛 15% 极限压血是故意的）。 */
    const homeNode = this.nodes[u.task];
    const guarding = homeNode && homeNode.owner === u.side && !this.hotZone(u);
    const gate = guarding ? Math.max(foodGate, 0.92) : foodGate;
    if (!this.orderBusy(u) && u.hp < u.maxHp * gate
        && this.t >= u.foodCd && u.engaged <= 0
        && this.t - u.lastFightT >= FOOD_DELAY
        && !ArathiMap.inWater(u.x, u.y)
        && !this.hasDot(u)          // 硬规则④
        && !this.hotZone(u)) {      // 硬规则③⑤
      const near = this.foeNearby(u, FOOD_SAFE_R);
      if (near) {
        /* 有人就别坐：潜行的悄悄挪开（保持潜行），没潜行的拉开距离。
           这里走的是 kite 后撤那套，会挑干地、不往崖下钻。 */
        u.state = 'move';
        const dx = near.x - u.x, dy = near.y - u.y;
        this.moveAway(u, dx, dy, dt, u.stealth ? 0.7 : 0.4);
        return;
      }
      /* 地块安检：脚下是大路/桥/旗圈就别坐 —— 就近找僻静角落，
         走过去再落座；实在找不到（四面全是路）就不吃，接着干正事。
         找点结果缓存几秒，别每帧全图扫。 */
      let spot = u.foodSpot;
      if (spot && this.foodSpotBlocked(spot.x, spot.y)) spot = u.foodSpot = null;
      if (!spot && this.t >= u.foodSpotT) {
        spot = this.findFoodSpot(u);
        if (spot) u.foodSpot = spot;
        else u.foodSpotT = this.t + 2;   // 没找到：2 秒后再试，这轮先干活
      }
      if (spot) {
        /* 必须真走到点上、且脚下过安检才落座 —— 只到「附近」就坐，
           可能还差几步仍站在大路缓冲区里，等于白挪。 */
        if (dist(u.x, u.y, spot.x, spot.y) > 4 || this.foodSpotBlocked(u.x, u.y)) {
          u.state = 'move';
          this.moveTo(u, spot.x, spot.y, dt, 0.85);
          return;
        }
        if (u.stealth) this.breakStealth(u, 'food');   // 周围确实没人，坐下才现形
        u.foodT = this.t + FOOD_TIME;
        u.foodCd = this.t + FOOD_TIME + FOOD_CD;
        u.state = 'food';
        u.foodTask = u.task;   // 落座时记住岗位：指挥官改派就得起身
        u.foodSpot = null;
        this.stat.food++;
        this.fx.push({ kind: 'food', x: u.x, y: u.y - 14, t: 0, side: u.side });
        if (u.side === 'p') this.pushEvent((CLASSES[u.cls] || CLASSES.warrior).name + ' 坐下吃喝');
        return;
      }    }

    const st = this.playerStyle(u);
    const goal = this.flagDestination(u, n, needCap);
    const arrived = goal === n.flag ? this.inFlagRange(u, n) : dc <= n.r * 0.6;
    if (!arrived) {
      u.state = 'move';
      /* 修改点（硬安全规则·大团规避）：敌方大团挡在去任务点的路上时
         不强行穿团接战，横向绕到人少的另一侧；没挡路就照常直达。 */
      const det = this.detourTo(u, goal.x, goal.y);
      const remaining = goal === n.flag ? dist(u.x, u.y, goal.x, goal.y) - goal.r : dc - n.r * 0.85;
      if (this.prepareMount(u, remaining)) return;
      this.moveTo(u, det.x, det.y, dt, st ? st.moveMul : 1);      u.wx = det.x; u.wy = det.y;
    } else {
      u.state = 'hold';
      this.wander(u, goal, dt, st ? st.hold : 1);
    }
  },

  /* 追人：贴身就直着上，隔着水或者隔着层就老实绕 */
  chase(u, tgt, d, dt) {
    const n = this.nodes[u.task];
    /* 指挥命令缰绳：受令单位（且已过 2 秒生存反射）不许被风筝拉出任务区，
       追击目标一旦跑离命令目标点太远，直接归队继续执行任务。
       生存反射窗口（orderReflexT 内 orderBusy=false）也算受令：
       就地还手可以，追着远程攻击者走进敌团旗圈不行。 */
    if (this.orderActive(u) && n) {
      const st = this.playerStyle(u);
      const lim = n.r * (st ? st.leash : 1.9);
      if (dist(tgt.x, tgt.y, n.x, n.y) > lim
          || dist(u.x, u.y, n.x, n.y) > lim * 1.5) {
        this.moveTo(u, n.x, n.y, dt, 1);
        return;
      }
    }
    /* 守军缰绳：常驻守军不为一个人跑出旗圈太远，追丢了点等于白送。
       出了 n.r*2.4 就松手回旗，把人交给机动部队。 */
    if (n && n.owner === u.side && u.task === n.i && NODE_DEF[n.id]
        && dist(tgt.x, tgt.y, n.x, n.y) > n.r * 2.4) {
      this.moveTo(u, n.x, n.y, dt, 1);
      return;
    }
    // 守着已占领的湖心岛时，不要被岸上的人钓出去：
    // 追到岛边（桥口/沙滩口）为止，再远就回旗守着。
    if (n && u.task === NODE_BS && n.owner === u.side
        && dist(tgt.x, tgt.y, n.x, n.y) > 230 * ARATHI_SCALE) {
      this.moveTo(u, n.x, n.y, dt, 1);
      return;
    }
    // 贴身才免导航直冲；只要有一方踩在水里就老实走导航，别跟着人一头扎进湖里
    const noNav = d < 70 && !ArathiMap.inWater(u.x, u.y) && !ArathiMap.inWater(tgt.x, tgt.y);
    this.moveTo(u, tgt.x, tgt.y, dt, 1, noNav);
  },

  shoreGoal(u) {
    if (u.shorePt && this.t < u.shoreT && dist(u.x, u.y, u.shorePt.x, u.shorePt.y) > 2) return u.shorePt;
    const exits = [ArathiMap.shorePoint(u.x, u.y), ...ArathiMap.bays,
      ...ArathiMap.bridges.flatMap(b => [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }])]
      .filter(point => ArathiMap.canStand(point.x, point.y) && !ArathiMap.inWater(point.x, point.y));
    exits.sort((a, b) => dist(u.x, u.y, a.x, a.y) - dist(u.x, u.y, b.x, b.y));
    let point = exits.find(exit => ArathiMap.clearSegment(u, exit));
    // 内侧浅滩沿岛岸接回沙滩或桥，不走外岸的深水捷径。
    if (!point) {
      for (const exit of exits) {
        [point] = arathiObstacleRoute(u, exit, ArathiMap.islandShallows);
        if (point) break;
      }
    }
    u.shoreT = this.t + 1.5;
    u.shorePt = point;
    return point;
  },

  /* 这个点上该由谁去开旗：不再排他。
     每个人读自己的一条进度、同时读、谁先读完谁拿旗 —— 所以「谁去开」
     不需要再挑唯一旗手。只保留治疗让位：旗圈里有别的队友时，治疗把
     开旗让出去（本职是奶人，站桩按旗是浪费），孤身一人时才自己顶。 */
  isCapper(u, n) {
    if (u.capNode === n) return true;          // 已经在读，继续读自己的
    if (!this.isHealer(u)) return true;
    for (const o of this.units) {
      if (o.side !== u.side || o.task !== n.i || this.isHealer(o)) continue;
      if (o.capNode === n || this.canCapture(o, n)) return false;
    }
    return true;
  },

  inFlagRange(u, n) {
    const flag = n.flag;
    return dist(u.x, u.y, flag.x, flag.y) <= flag.r + 1e-9
      && ArathiMap.layerAt(u.x, u.y) === flag.layer
      && ArathiMap.clearSegment(u, flag);
  },

  flagOpenTo(n, side) {
    return n.assaultBy ? n.owner === side : n.owner !== side;
  },

  flagControlUntil(u) {
    return Math.max(u.ccT || 0, u.cycloneT || 0, u.blindT || 0, u.dissolveT || 0);
  },

  canCapture(u, n) {
    return !u.dead && !u.castKind && this.t >= this.flagControlUntil(u)
      && n.lockT <= 0 && !(u.capLockT > this.t)
      && this.flagOpenTo(n, u.side) && (!n.assaultBy || this.t < n.assaultUntil)
      && this.inFlagRange(u, n);
  },

  canRetakeInTime(u, n, delay = 0) {
    if (u.dead || !n.assaultBy || n.owner !== u.side) return false;
    const channel = (u.capNode === n ? u.capNeed - u.capT : CAP_ENEMY) / (u.capBoost || 1);
    const ready = Math.max(this.t + delay, this.flagControlUntil(u), u.castKind ? u.castT : 0);
    const latestStart = n.assaultUntil - channel;
    if (Math.max(ready, u.capLockT || 0) > latestStart + 1e-9) return false;
    if (this.inFlagRange(u, n)) return true;
    const { x, y, r } = n.flag;
    const distance = dist(u.x, u.y, x, y);
    const speed = u.speed * FOOT_SPEED;
    const travelTime = latestStart - Math.max(ready, u.rootT || 0);
    if (Math.max(0, distance - r) > travelTime * speed) return false;
    const fraction = distance > r ? (distance - r + 1) / distance : 1;
    const edge = { x: u.x + (x - u.x) * fraction, y: u.y + (y - u.y) * fraction };
    const goal = ArathiMap.layerAt(edge.x, edge.y) === n.flag.layer ? edge : n.flag;
    return arathiGroundCost(u, goal) <= travelTime * speed;
  },

  shouldOpenFlag(u, n) {
    return u.capNode === n || (this.flagOpenTo(n, u.side)
      && (!n.assaultBy || this.canRetakeInTime(u, n)));
  },

  flagDestination(u, n, opening = this.shouldOpenFlag(u, n)) {
    return opening || n.assaultBy === u.side || (!n.assaultBy && this.isDefender(u, n)) ? n.flag : n;
  },

  lineTarget(u) {
    const target = Simulation.lineTarget.call(this, u);
    const n = target && this.nodes[target.node];
    if (!n || this.flagDestination(u, n) !== n.flag) return target;
    return { ...target, x: n.flag.x, y: n.flag.y, r: n.flag.r };
  },

  hotZone(u) {
    const n = this.nodes[u.task] || this.nodes[NODE_BS];
    if ((n.assaultBy && n.assaultBy !== u.side) || (n.capSide && n.capSide !== u.side)) return true;
    for (const nd of this.nodes) {
      const contested = nd.owner !== u.side
        || (nd.assaultBy && nd.assaultBy !== u.side)
        || (nd.capSide && nd.capSide !== u.side);
      if (!contested) continue;
      if (dist(u.x, u.y, nd.x, nd.y) <= nd.r + 40) return true;
    }
    if (u.blob && this.t < u.blob.t) return true;   // 附近有大团出没
    return false;
  },

  /* 视野扫描：视野半径内所有「看得见、同层」的敌人名单。
     潜行且未被察觉的敌人不进来（看不见就是看不见），同层用 canHit 过滤。 */
  visionFoes(u, r) {
    const out = [];
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (this.isHidden(o, u) || !this.canHit(u, o)) continue;
      if (dist(o.x, o.y, u.x, u.y) <= r) out.push(o);
    }
    return out;
  },

  /* 大团判定：视野名单里找最大的聚团 —— 以任一敌人为圆心数邻居，
     凑够 BLOB_SIZE 个就算大团，返回团心坐标和人数，没有就返回 null。 */
  enemyBlob(list, minN, clusterR) {
    for (const a of list) {
      let cx = 0, cy = 0, n = 0;
      for (const b of list) {
        if (dist(a.x, a.y, b.x, b.y) <= clusterR) { cx += b.x; cy += b.y; n++; }
      }
      if (n >= minN) return { x: cx / n, y: cy / n, n };
    }
    return null;
  },

  /* 追击距离上限：追出这么远就必须放手回岗位，防止被一个人无限拉扯。
     chase 权重高的追得远（猎手 1.75 → 457），权重低的追得近（死守 0.42 → 338）。 */
  chaseLimit(u) {
    const tr = TRAITS[u.trait] || TRAITS.steady;
    return CHASE_MAX_BASE + CHASE_MAX_PER * tr.chase;
  },

  /* 吃喝地块安检：旗圈/主干道/桥面/栈道都不许坐，就近找僻静角落 */
  foodSpotBlocked(x, y) {
    if (ArathiMap.inWater(x, y)) return true;
    for (const n of this.nodes) {
      if (dist(x, y, n.x, n.y) < n.r + 16 * ARATHI_SCALE) return true;         // 旗圈
    }
    for (const r of ArathiMap.roads) {
      if (segDistTo(x, y, r[0], r[1], r[2], r[3]) < 30 * ARATHI_SCALE) return true;   // 主干道
    }
    for (const b of ArathiMap.bridges) {
      if (segDistTo(x, y, b.x1, b.y1, b.x2, b.y2) < 46 * ARATHI_SCALE) return true;   // 桥面要道
    }
    for (const b of ArathiMap.bridgeApproaches) {
      if (segDistTo(x, y, b.x1, b.y1, b.x2, b.y2) < 30 * ARATHI_SCALE) return true;   // 上桥栈道
    }
    return false;
  },
  foodSpotFree(u, x, y) {
    for (const o of this.units) {
      if (o === u || o.dead) continue;
      let ox = null, oy = 0;
      if (this.t < o.foodT) { ox = o.x; oy = o.y; }
      else if (o.foodSpot) { ox = o.foodSpot.x; oy = o.foodSpot.y; }
      if (ox != null && dist(x, y, ox, oy) < 36) return false;
    }
    return true;
  },
  findFoodSpot(u) {
    const h0 = ArathiMap.layerAt(u.x, u.y);
    if (!this.foodSpotBlocked(u.x, u.y) && this.foodSpotFree(u, u.x, u.y)) {
      return { x: u.x, y: u.y };
    }
    for (let ri = 0; ri < 5; ri++) {
      const R = (34 + ri * 32) * ARATHI_SCALE;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + u.id * 0.9;
        const x = clamp(u.x + Math.cos(a) * R, 42, this.field.w - 42);
        const y = clamp(u.y + Math.sin(a) * R, 42, this.field.h - 42);
        if (h0 !== 'r' && ArathiMap.layerAt(x, y) !== h0) continue;      // 不跨层
        if (this.foodSpotBlocked(x, y) || !this.foodSpotFree(u, x, y)) continue;
        return { x, y };
      }
    }
    return null;
  },

  /* 大团绕行：大团大致挡在「我 → 目标点」的连线上时，把临时路点
     横向挪到人少的另一侧；没挡路就照常直达。给赶路分支用。 */
  /* 绕行规划（ march 用）：
     1) 大团规避（被动）：视野里已经有敌方大团 → 从团心切线外 140px 绕。
     2) 据点规避（主动）：直线会穿过「敌方/争夺中/正遭袭」的据点旗圈 →
        提前从圈外 55px 的切点绕过去，不等进了视野挨打才反应。
        矿洞→伐木场直线正好压着铁匠铺，敌我大团在那儿绞肉，就是这条命案现场。 */
  detourTo(u, tx, ty) {
    const foe = u.side === 'p' ? 'e' : 'p';
    /* 主动：敌占/争夺/遭袭据点挡路就绕。目标据点本身不绕（那是要去的地方）；
       已经贴在旗圈里的也不绕（绕行点会把人带离岗位）。
       滞回：一旦开始绕某个据点，绕到「据点已甩在身后」或远离 2 倍保护圈
       才松手 —— 逐帧重判会在绕行边界上反复进出，螺旋着往圈里磨。 */
    for (const n of this.nodes) {
      if (n.i === u.task) continue;
      const hostile = (n.owner && n.owner !== u.side)
        || (n.assaultBy && n.assaultBy !== u.side)
        || (n.capSide && n.capSide !== u.side)
        || (n.alarmN[foe] >= 3 && this.t < n.alarmAt[foe] + 6);
      if (!hostile) continue;
      const keep = n.r + 55 * ARATHI_SCALE;
      if (Math.hypot(u.x - n.x, u.y - n.y) < n.r + 20 * ARATHI_SCALE) continue;
      const dx = tx - u.x, dy = ty - u.y;
      const L = Math.hypot(dx, dy) || 1;
      const ux = dx / L, uy = dy / L;
      const t = clamp((n.x - u.x) * ux + (n.y - u.y) * uy, 0, L);
      const px = u.x + ux * t, py = u.y + uy * t;
      const gap = Math.hypot(n.x - px, n.y - py);
      const sticky = u.detN === n.i && this.t < (u.detUntil || 0);
      /* 据点在身后（垂足参数 < -r）说明已经绕过去了 */
      /* 释放条件收紧：不只是「已甩在身后 / 远离 2 倍圈」，
         还要「直线路径不再穿过保护圈」—— 否则绕完直行、再次进圈、
         再次绕行，贴着保护圈螺旋磨；也不允许冷却放行直接穿圈
         （受令行军穿敌旗圈的命案就是这么来的）。 */
      if (sticky && (((n.x - u.x) * ux + (n.y - u.y) * uy < -n.r)
          || (gap > keep * 2.2 && segDist(n.x, n.y, u.x, u.y, tx, ty) > keep))) {
        u.detN = null; u.detOx = null;
        continue;
      }
      if (gap > keep && !sticky) continue;
      /* 绕点：垂足沿「圆心→垂足」方向推到保护圈外；垂足贴圆心时用路径法线。
         方向带粘性：垂足滑过圆心的瞬间径向翻转，绕行点跳到另一侧 =
         180° 掉头，掉头完又过线再翻 —— 贴着圈螺旋磨就是这条造成的。
         开始绕行时定一次方向，绕完（detN 释放）才允许重算。 */
      let ox, oy;
      if (u.detN === n.i && u.detOx != null) {
        ox = u.detOx; oy = u.detOy;
      } else {
        ox = (px - n.x) / (gap || 1); oy = (py - n.y) / (gap || 1);
        if (gap < 1) {
          ox = -uy; oy = ux;
          if ((n.x - u.x) * ox + (n.y - u.y) * oy < 0) { ox = -ox; oy = -oy; }
        }
        u.detOx = ox; u.detOy = oy;
      }
      u.detN = n.i;
      u.detUntil = this.t + 2;
      return { x: px + ox * keep, y: py + oy * keep };
    }
    if (u.blob && this.t < u.blob.t) {
      const b = u.blob;
      if (segDist(b.x, b.y, u.x, u.y, tx, ty) < 110) {
        const dx = tx - u.x, dy = ty - u.y;
        const L = Math.hypot(dx, dy) || 1;
        const nx = -dy / L, ny = dx / L;   // 连线的单位垂线
        // 大团偏垂线哪一侧，就往另一侧绕。侧向带 3 秒粘性：
        // 人过线的瞬间符号翻转，绕行点瞬移到另一边 = 180° 掉头，
        // 掉头完又过线再翻 —— 绕行 oscillation 就在这。
        if (u.blobSideT == null || this.t > u.blobSideT + 3) {
          u.blobSide = ((b.x - u.x) * nx + (b.y - u.y) * ny) >= 0 ? -1 : 1;
          u.blobSideT = this.t;
        }
        const side = u.blobSide;
        return { x: b.x + nx * side * 140, y: b.y + ny * side * 140 };
      }
    }
    return { x: tx, y: ty };
  },

  /* 旅行形态（守护德被动）：脱战跑图加速，交战立刻退回熊形态。
     真实游戏里旅行形态是非战斗形态，被打/出手就变回熊 —— 所以判定用
     「没在交战、一段时间没动手、附近没有可见敌人、没在读条/开旗/吃喝」，
     任何一条不满足就掉回基础移速。速度收益只落在赶路上，团战肉度丝毫不影响。
     判定每帧现算（不写状态字段），天然无复活/切换残留问题。 */
  flagOpenerNear(u) {
    const R = this.stealthOf(u) ? 260 : 210;
    let best = null, bd = 1e9;
    for (const n of this.nodes) {
      if (!n.capBy) continue;
      if (n.capSide === u.side) continue;
      const o = this.unitById(n.capBy);
      if (!o || o.dead || o.side === u.side) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d <= R && d < bd && !this.isHidden(o, u) && this.canHit(u, o)) { bd = d; best = o; }
    }
    return best;
  },

  /* 视野里正在读条的敌人。
     守点视野只负责拉警报求援，但守军自己也该冲上去打断：
     常规索敌按「岗位/贴脸」过滤，站桩读条的法系正好两头不沾，
     于是守军站在圈里眼看敌人读条却不上前。半径与守点视野对齐。 */
  casterNear(u) {
    // 潜行者只顺手打断身边的读条：半径给太大会把它从偷点/绕后路上钓走
    const R = this.stealthOf(u) ? 150 : 210;
    const n = this.nodes[u.task] || this.nodes[NODE_BS];
    let best = null, bd = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (!o.castKind) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d > R || d >= bd) continue;
      const dn = Math.hypot(o.x - n.x, o.y - n.y);
      if (dn > n.r + R + 40 || this.isHidden(o, u) || !this.canHit(u, o)) continue;
      bd = d;
      best = o;
    }
    return best;
  },

  /* 找敌人：只打「跟我任务有关」的，路上不随便停下 */
  pickEnemy(u) {
    const role = ROLES[u.role];
    const n = this.nodes[u.task] || this.nodes[NODE_BS];
    const tr = TRAITS[u.trait];

    /* 被嘲讽：这几秒强制打嘲讽自己的人，后面所有判断都让路。
       只写一句 o.tgt = u 是不够的 —— 下一帧就会被「保持旧目标」
       的距离条件换回去，远程尤其明显，嘲讽等于白放。 */
    if (this.t < (u.tauntT || 0)) {
      const by = this.unitById(u.tauntBy);
      if (by && !by.dead && Math.hypot(by.x - u.x, by.y - u.y) < 420) return by;
    }

    /* 站在要开的旗圈里、性格是「顶着开 / 先驱逐」的人，眼睛只盯圈内：
       圈里的人赶出去（或顶着挨）就回去接着开，绝不追出圈外。
       追杀型不受这个限制 —— 谁动手就追谁。 */
    let ringR = 0;
    if ((tr.cap || 'drive') !== 'chase' && this.canCapture(u, n)) {
      ringR = n.r + 14;
    }

    /* 守点铁律：敌人进旗圈，第一优先级是冲脸打断开旗，不是追着人打。
       守军被引走一次，旗就没了 —— 所以这里不看能不能打到、也不看距离
       （追出去的上限由 chase 里的缰绳管），只认「谁在开我的旗」。 */
    if (n.owner === u.side && u.task === n.i && NODE_DEF[n.id]) {
      let ic = null, icd = 1e9;
      for (const o of this.units) {
        if (o.dead || o.side === u.side) continue;
        if (o.capNode !== n || this.isHidden(o, u)) continue;
        const d = Math.hypot(o.x - u.x, o.y - u.y);
        if (d < icd) { icd = d; ic = o; }
      }
      if (ic) return ic;
    }

    // 我要守的点正被人开旗 —— 放下手里的事也得冲过去打断。
    // 但潜行偷点看不见，远处的人不会凭空收到「旗被开了」的消息。
    if (n.capSide && n.capSide !== u.side && n.capBy) {
      const cu = this.unitById(n.capBy);
      if (cu && !cu.dead && this.canHit(u, cu) && Math.hypot(cu.x - u.x, cu.y - u.y) < 320) return cu;
    }

    /* 视野里有人在开旗（不管是哪个点），先打他。
       打断可以清空对方的开旗进度。
       以前只认「自己任务点的那面旗」，所以路过看到别人开旗基本不理会。 */
    const opener = ringR ? null : this.flagOpenerNear(u);
    if (opener) return opener;

    /* 守点视野看到敌人站桩读条：自己去打断，别光拉警报等队友。
       眼前已经有贴脸敌人时先还手，免得被远处的读条钓走岗位。 */
    if (!ringR) {
      const caster = this.casterNear(u);
      if (caster) {
        const closeFoe = this.foeNearby(u, u.range + 16);
        if (!closeFoe || closeFoe === caster) return caster;
      }
    }

    // 刚被谁射了：守旗的人不能等着被风筝死，得还手打回去。
    // 盗贼例外——只对贴脸的挑衅还手，别被前排一路牵着走，忘了后排。
    // 修改点：刚被硬规则放手的目标（超出追击上限）这几秒不接回来，
    // 否则「放弃追击 → 记仇再锁」等于追击上限白设。
    if (this.t < u.revengeT) {
      const av = this.unitById(u.lastHitId);
      if (av && !av.dead && !(this.t < (u.dropT || 0) && u.dropId === av.id)
          && !this.isHidden(av, u) && this.canHit(u, av)) {
        const d = Math.hypot(av.x - u.x, av.y - u.y);
        const dn = Math.hypot(av.x - n.x, av.y - n.y);
        // 追出去可以，但不能被一路引到地图另一头，把自己点位丢了
        // 修「开旗人被圈外射手点着却永远不还手」：仇恨目标允许追到
        // 旗圈外一小段（ringR+55），否则站在圈里无限复读读条
        if (d < (this.stealthOf(u) ? 110 : 380) && dn < 380
            && (!ringR || dn <= ringR + 55)) return av;   // 守旗时只回手圈内的挑衅
      }
    }

    /* 坐着吃喝的人 = 白给的靶子：只要看得见、离得近，路过也得顺手打。
       不能走下面那套「按岗位/据点距离过滤」的索敌 —— 吃喝的人多半不在
       我任务点附近，按那套算就会被当成「跟我无关」直接放过去。 */
    let duck = null, dd = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (this.t >= o.foodT) continue;   // 只在真坐下的那 6 秒窗口内
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d <= 100 && d < dd && !this.isHidden(o, u) && this.canHit(u, o)) { dd = d; duck = o; }
    }
    if (duck) return duck;

    /* 修改点（硬安全规则·视野交战）：赶路/守位途中撞见敌人不许擦肩而过。
       先扫视野，再区分两种情况：
       · 少量落单敌人（视野内 <BLOB_SIZE 个）→ 交战判定：追杀意愿由
         chase 权重决定接敌距离，接了就打，防「路过不打」；
       · 敌方大团（视野内聚够 BLOB_SIZE 个）→ 不强行接团：记下团心，
         本帧不接战，移动层会绕开，喝水判定也会把它当热点。
       潜行中的例外：潜行是在执行偷点任务（紧急指挥任务），不打、
       也不现身交战，保持原路线。正在开旗圈里（ringR）的也不走这条，
       那里有圈内的既定规则。 */
    if (!ringR && !this.stealthOf(u)) {
      const vis = this.visionFoes(u, VISION_R);
      if (vis.length) {
        const blob = this.enemyBlob(vis, BLOB_SIZE, BLOB_R);
        if (blob) {
          u.blob = { x: blob.x, y: blob.y, t: this.t + 2 };   // 移动/喝水层共用
        } else {
          const engageR = Math.max(u.range + 60, 110 + 70 * tr.chase);
          let near = null, bestScore = Infinity;
          for (const o of vis) {
            const d = dist(o.x, o.y, u.x, u.y);
            if (d > engageR || this.t < u.dropT && u.dropId === o.id) continue;
            const score = d - this.specTargetBonus(u, o);
            if (score < bestScore) { bestScore = score; near = o; }
          }
          if (near) {
            /* 受令赶路不接战：正在执行玩家/指挥官命令、人还没到目标圈时，
               视野里的零散敌人不当回事 —— 命令优先级高于顺手收割
               （矿洞奉命去伐木场，半路在铁匠铺跟人缠上，就是典型死法）。
               被打了有生存反射兜底；挡在目标圈附近的敌人不算路过（那是任务本身）。 */
            const od = u.order;
            const on = od && od.status === 'active' && this.t < (od.until || 0)
              ? this.nodes[od.node] : null;
            const marching = on && dist(u.x, u.y, on.x, on.y) > on.r + 40;
            if (!marching) return near;   // 落单敌人在接敌距离内：交战，禁止无视
          }
        }
      }
    }

    /* 补刀优先：能几下收掉的人，先收掉再去后排。
       残血近战、被集火的治疗、正在往后退的远程都算。
       这条不按职业权重打分 —— 一个人头等于对面躺 5 秒，
       比在满血治疗身上多砍两刀值钱，也是「路上遇到残血」该有的反应。 */
    if (this.stealthOf(u)) {
      const prey = this.pickPrey(u, n, 150, 300);
      if (prey) return prey;
    }

    /* 盗贼不恋战前排：目标是个没治疗能力的近战，就每帧重新挑，
       好让他一看到后排的治疗/远程就换过去。 */
    let huntBack = false;
    if (u.tgt && !u.tgt.dead) {
      const tc = CLASSES[u.tgt.cls] || {};
      huntBack = !!this.stealthOf(u) && u.tgt.role === 'melee'
        && !(tc.skills && tc.skills.heal);
    }
    if (!huntBack && u.tgt && !u.tgt.dead && this.t >= (u.tgt.feignT || 0)
        && !(this.t < (u.dropT || 0) && u.dropId === u.tgt.id)   // 修改点：刚放手的目标不回接
        && !this.isHidden(u.tgt, u) && this.canHit(u, u.tgt)) {
      const d = Math.hypot(u.tgt.x - u.x, u.tgt.y - u.y);
      // 别被风筝一路引到地图边上，把岗位丢了；但正在点射我的人要追到
      const dn = Math.hypot(u.tgt.x - n.x, u.tgt.y - n.y);
      const shooter = this.t < u.revengeT && u.tgt.id === u.lastHitId;
      if (ringR && dn > ringR) return null;      // 目标跑出圈了：放下，回去开旗
      if (d < Math.max(u.range + 42, 96) && dn < (shooter ? 380 : 300)) return u.tgt;
    }

    /* 盗贼的索敌半径比别人大：他要绕开前排去咬后排的治疗/远程，
       只盯身前 118 的话永远只能跟前排对砍。 */
    const reach = role.key === 'ranged' ? u.range + 40
      : this.stealthOf(u) ? 235
      : role.range + 26;
    const chaseR = 46 + 44 * tr.chase;

    let best = null, bd = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (this.t < (o.feignT || 0)) continue;   // 假死期间没人锁得了他
      if (this.t < (u.dropT || 0) && o.id === u.dropId) continue;   // 修改点：刚放手的目标不回接
      if (ringR && Math.hypot(o.x - n.x, o.y - n.y) > ringR) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      const capN = this.capNodeOf(o);       // 正在开旗的人：放宽距离，评分大幅加分
      if (d > reach + (capN ? 90 : 60)) continue;

      const dn = Math.hypot(o.x - n.x, o.y - n.y);
      const atPost = dn <= n.r + 40;
      const close = d <= chaseR;

      if (dn > 300 && !capN) continue;   // 追出据点太远就没必要了
      if (!atPost && !close && !capN) continue;
      if (!atPost && d > reach && !capN) continue;
      if (this.isHidden(o, u) || !this.canHit(u, o)) continue;

      const hpR = o.hp / o.maxHp;
      let score = d - (hpR < 0.4 ? 30 : 0) - this.specTargetBonus(u, o);
      /* 目标粘性：正咬着的人 -45 —— 新目标必须「明显更值钱」才值得换。
         两个敌人距离接近时逐帧重选，就会 A 打两步换 B、再换回 A，
         每次换向都是一次大调头（徘徊检测实测：战斗中 30~50 次/局）。 */
      if (o === u.tgt) score -= 45;
      if (capN) score -= 150;   // 开旗手压过治疗和残血
      /* 盗贼的活儿是切后排：治疗最优先，其次远程，正面肉盾往后放。
         只按「谁近打谁」的话，贼一出门就跟战士对砍，完全不像刺客。
         另外他的残血偏好是连续的——35% 和 5% 不该是一个价，
         越接近死越值钱，这样才会顺手把眼前的人收掉再去后排。 */
      if (this.stealthOf(u)) {
        const oc = CLASSES[o.cls] || CLASSES.warrior;
        if (oc.skills && oc.skills.heal) score -= 85;
        else if (o.role === 'ranged') score -= 60;
        else if (o.role === 'melee') score += 18;
        if (hpR < 0.5) score -= 45 * Math.pow((0.5 - hpR) / 0.5, 1.2);
      }
      if (score < bd) { bd = score; best = o; }
    }
    return best;
  },

  battlefieldAllowsAlternateTarget(unit, primary, target) {
    const goal = this.nodes[unit.task];
    if (!goal) return true;
    const atPost = Math.hypot(unit.x - goal.x, unit.y - goal.y) <= goal.r + 75;
    if (!atPost) return !this.orderActive(unit);
    return Math.hypot(target.x - goal.x, target.y - goal.y) <= goal.r + 90;
  },

  /* 补刀名单：几秒内打得死、且人就在附近（离自己点位也不远）的敌人。
     血线用绝对值和比例双闸——只看比例会把满血脆皮也算进来，
     只看绝对值又会盯着一个血厚的前排磨。 */
  pickPrey(u, n, r, dnMax) {
    const killHp = u.atk * 2.6;          // 约 3 秒的输出量
    const ok = (o) => {
      if (!o || o.dead || o.side === u.side) return false;
      if (o.hp > killHp) return false;
      if (o.hp / o.maxHp > 0.45) return false;
      if (Math.hypot(o.x - u.x, o.y - u.y) > r) return false;
      if (Math.hypot(o.x - n.x, o.y - n.y) > dnMax) return false;
      return !this.isHidden(o, u) && this.canHit(u, o);
    };
    if (ok(u.tgt)) return u.tgt;         // 已经咬着就别换，免得来回横跳
    let best = null, bd = 1e9;
    for (const o of this.units) {
      if (!ok(o)) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  },

  nearFlag(u) {
    for (const n of this.nodes) {
      if (dist(u.x, u.y, n.x, n.y) <= n.r + 60) return true;
    }
    return false;
  },

  /* 选技能：大招 CD 好了就放，否则轮转无 CD 攻击替代普攻 */
  /* 月神铠甲（平衡德）：护甲窗口内「受到的」减速时长、击退距离减半。
     所有施加减速/击退的点都过这两个函数，以后别的减控被动也能复用。 */
  knockOff(u, o, kn) {
    const h0 = ArathiMap.layerAt(o.x, o.y);
    /* 任何"从高到低"的跨层都算落差，不只台地(1)：平地(0)→矿坑(-1) 同样摔 50%。
       坡道'r'和非数字层不算起点（坡道是过渡带，推到坡上不会掉）。 */
    if (h0 === 'r' || typeof h0 !== 'number' || h0 <= -1) return false;
    const dx = o.x - u.x, dy = o.y - u.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = clamp(o.x + dx / d * kn, 20, this.field.w - 20);
    const ny = clamp(o.y + dy / d * kn, 20, this.field.h - 20);
    const h1 = ArathiMap.layerAt(nx, ny);
    return h1 !== 'r' && typeof h1 === 'number' && h1 < h0 && !ArathiMap.inWater(nx, ny);
  },

  /* AI 瞄准落差：给定一个候选目标 o，从 u 位置把它沿 o-u 推 kn 能否推下台。
     台风/雷霆风暴选目标时，把"能推下台"的敌人排在普通目标前面。 */
  knockOffScore(u, o, kn) {
    return this.knockOff(u, o, kn) ? 1 : 0;
  },

  waterNav(u, tx, ty) {
    // 已经踩在桥面上：桥只有一条，顺着桥轴往目标那一头走就是了，
    // 别再回头去找桥头，否则会在桥中间和引桥口之间反复横跳。
    const b = ArathiMap.onBridgeAt(u.x, u.y);
    if (b) {
      const dx = b.x2 - b.x1, dy = b.y2 - b.y1;
      const len = Math.hypot(dx, dy) || 1;
      const tu = ((u.x - b.x1) * dx + (u.y - b.y1) * dy) / (len * len);
      const tt = ((tx - b.x1) * dx + (ty - b.y1) * dy) / (len * len);
      // 已经走出桥端了（岸上还在桥的判定半径里）：放手直奔目标。
      // 但人要是还踩在引桥上，就不能这么放行 —— 引桥的内端接的是岛上台地，
      // 从那儿直冲目标会一脚踩上崖壁，然后在坡口和台地之间来回磨。
      if ((tu < -0.02 || tu > 1.02) && !ArathiMap.onRampAt(u.x, u.y)) {
        return { x: tx, y: ty, water: false };
      }
      const dir = tt >= tu ? 1 : -1;
      // 再往外多探出桥端一截，好真正离开桥面
      let k = (dir > 0 ? 1 : 0) + dir * (42 * ARATHI_SCALE / len);
      k = Math.max(-0.3, Math.min(1.3, k));
      return { x: b.x1 + dx * k, y: b.y1 + dy * k, water: false };
    }

    const target = { x: tx, y: ty };
    if (ArathiMap.inWater(u.x, u.y)) {
      const exit = ArathiMap.clearSegment(u, target) ? target : this.shoreGoal(u);
      return { x: exit?.x ?? u.x, y: exit?.y ?? u.y, water: true };
    }
    const crossesIsland = ArathiMap.crossesIsland(u.x, u.y, tx, ty);
    const fromIsland = ArathiMap.inIsland(u.x, u.y), toIsland = ArathiMap.inIsland(tx, ty);
    const mustBridge = this.t < (u.dryUntil || 0);
    const bsNode = this.nodes?.[NODE_BS];
    const foeSide = u.side === 'p' ? 'e' : 'p';
    const hostileIsland = bsNode && !mustBridge && !fromIsland && !toIsland && ((bsNode.owner && bsNode.owner !== u.side)
      || (bsNode.assaultBy && bsNode.assaultBy !== u.side)
      || (bsNode.capSide && bsNode.capSide !== u.side)
      || (bsNode.alarmN[foeSide] >= 3 && this.t < bsNode.alarmAt[foeSide] + 6));
    const stayOnBank = hostileIsland && ArathiMap.crossesLakeOrBridge(u.x, u.y, tx, ty);
    if (!stayOnBank && !crossesIsland && !ArathiMap.crossesWater(u.x, u.y, tx, ty)) return { ...target, water: false };

    const r = ArathiMap.bridgeRoute(u.x, u.y, tx, ty);
    if (!fromIsland && !toIsland && (stayOnBank || !r)) {
      const [waypoint] = arathiObstacleRoute(u, target, ArathiMap.shoreTrail, true);
      if (waypoint) return { ...waypoint, water: false };
    }
    const shallowCost = dist(u.x, u.y, tx, ty) * ARATHI_WATER_COST;
    if (!mustBridge && !fromIsland && !toIsland && !crossesIsland && !ArathiMap.onBridgeAt(tx, ty)
        && (!r || shallowCost < r.cost) && ArathiMap.clearSegment(u, target)) {
      return { ...target, water: true };
    }
    if (!r) {
      // 直达不了桥时先去同一岸的桥头，弯曲的外岸用岸边小道相连。
      let best = null, bd = 1e9;
      for (const b of ArathiMap.bridges) {
        for (const p of [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]) {
          if (ArathiMap.inIsland(p.x, p.y) !== fromIsland) continue;
          const d = Math.hypot(u.x - p.x, u.y - p.y);
          if (d < bd) { bd = d; best = p; }
        }
      }
      if (!best) return { ...target, water: true };
      const [waypoint] = fromIsland ? [] : arathiObstacleRoute(u, best, ArathiMap.shoreTrail);
      return { ...(waypoint || best), water: false };
    }

    if (Math.hypot(u.x - r.ax, u.y - r.ay) > 18 * ARATHI_SCALE) return { x: r.ax, y: r.ay, water: false };
    return { x: r.bx, y: r.by, water: false };
  },

  /* 情况急不急：自己快死了，或者自家已经拿下的旗正被人开。
     注意「急」不等于「可以跳崖」——跳崖的准入由 canRiskDrop 单独把关。 */
  isUrgent(u) {
    if (u.hp / u.maxHp < 0.38) return true;
    for (const n of this.nodes) {
      // 潜行偷点：守方根本不知道旗在被人开，谈不上「急」
      if (n.owner === u.side && n.capBy && n.capSide !== u.side && !n.capStealth) return true;
      // 确认期被突袭：旗已经在对方手里飘着，守不满这阵就真丢了
      if (n.owner === u.side && n.assaultBy && n.assaultBy !== u.side) return true;
    }
    return false;
  },

  /* 能不能主动往下跳抄近路。
     以前 isUrgent 把「自己快死了」也算急，于是残血的人反而更爱跳崖，
     跳下去再摔 50%，直接把自己送掉——「没血了还跳落差」就是这么来的。
     现在：免疫职业随便滑翔；会摔伤的职业，残血或这一跳可能摔死就一律
     老实绕坡道（脱战的自然会先坐下吃喝回血），只有血够厚且确实危急才跳。 */
  canRiskDrop(u, height) {
    if (height === null) return false;
    const loss = fallDamageAtHeight(u.cls, height);
    if (loss <= 0) return this.isUrgent(u);          // 滑翔无伤，残血跳也没风险
    const hp = u.hp / u.maxHp;
    if (hp - loss <= 0.12) return false;             // 这一跳会摔死/濒死
    if (hp < FALL_MIN_HP) return false;              // 残血不冒险，先绕路或吃喝
    return this.isUrgent(u);
  },

  /* 浅水落地免伤，负伤者沿崖边绕行，避免下水后被追上。 */
  canDive(u) {
    if (fallDamageFor(u.cls) <= 0) return true;
    return u.hp / u.maxHp >= FALL_MIN_HP;
  },

  /* 连接 za、zb 两层的坡道有好几条时，挑总路程最短的那条。
     以前只取第一条匹配的，从农场过来会一路跑到台地北面去，还得蹚水。 */
  bestRamp(za, zb, x0, y0, tx, ty, prefer, allowBay) {
    let best = null, bc = 1e9;
    const fromRegion = za !== 0 && ArathiMap.blobIdAt(x0, y0);
    const toRegion = zb !== 0 && ArathiMap.blobIdAt(tx, ty);
    for (const r of ArathiMap.ramps) {
      const ok = (r.z1 === za && r.z2 === zb) || (r.z1 === zb && r.z2 === za);
      if (!ok) continue;
      if ((fromRegion && r.region !== fromRegion) || (toRegion && r.region !== toRegion)) continue;
      // 沙滩那条短坡只给「下水 / 上岸」用：奔别的陆地走它，会下到沙滩里出不来
      if (r.bay && !allowBay) continue;
      const mine = rampEnd(r, za);
      const far = rampEnd(r, zb);
      // 去坡道口、以及出了坡道之后，只要中间隔着湖，这段就按两倍算。
      // 不然铁匠铺岛上的人会挑伐木场那条坡道，因为直线看过去「最近」。
      let head = Math.hypot(x0 - mine.x, y0 - mine.y);
      if (ArathiMap.crossesWater(x0, y0, mine.x, mine.y)) head *= 2.2;
      let tail = Math.hypot(far.x - tx, far.y - ty);
      if (ArathiMap.crossesWater(far.x, far.y, tx, ty)) tail *= 2.2;
      let c = head + r.length * (za === r.z1 ? r.cost1To2 : r.cost2To1) + tail;
      // 刚走过这条坡道就别再换：两条路一样长时，人会在这儿来回横跳
      if (prefer === r) c -= 90 * ARATHI_SCALE;
      if (c < bc) { bc = c; best = { r: r, mine: mine, far: far, cost: c }; }
    }
    return best;
  },

  /* 决定下一步往哪走：先看高度层（只能走坡道），再看水（尽量走桥） */
  navTo(u, tx, ty) {
    const h0 = ArathiMap.layerAt(u.x, u.y);
    const h1 = ArathiMap.layerAt(tx, ty);
    const targetOnMainland = !ArathiMap.inIsland(tx, ty) && !ArathiMap.inWater(tx, ty);

    /* 站在坡道上时不能直接奔目标：
       一脚踩出坡道区就会被判回台地/坑内，然后在坡道口来回拉锯。
       规矩是——中段就沿坡道走，走到头再按那一头的层重新规划。 */
    if (h0 === 'r') {
      const rp = ArathiMap.rampAtHeightCell(u.x, u.y);

      /* 桥上的引桥单独一套规矩。
         引桥一头踩在岛上的高台，一头接到桥面，方向只可能是「上山」或「下桥」：
           · 目标就在铁匠铺那块高台上 —— 往上爬到台地那一头
           · 目标在湖的北岸 —— 走北桥这一条；在南岸 —— 走南桥这一条
         按「目标在南岸却在北桥上」的极端情况算，就直接穿岛去另一座桥，
         而不是沿着北桥再爬回北岸兜一大圈。 */
      if (rp && rp.bridge) {
        // 目标也在同一条引桥上时直接靠近，避免追击和进岛任务把单位拉向相反方向。
        if (h1 === 'r' && ArathiMap.rampAtHeightCell(tx, ty) === rp) return { x: tx, y: ty, water: false, ramp: true };
        const top = rp.z1 === 1 ? { x: rp.x1, y: rp.y1 } : { x: rp.x2, y: rp.y2 };
        const out = rp.z1 === 0 ? { x: rp.x1, y: rp.y1 } : { x: rp.x2, y: rp.y2 };
        const bridgeIsSouth = Math.max(rp.y1, rp.y2) > ArathiMap.water.cy;

        let goal;
        if (h1 === 1 && ArathiMap.inIsland(tx, ty)) goal = top;          // 上岛去铁匠铺
        else if ((ty > ArathiMap.water.cy) === bridgeIsSouth) goal = out; // 目标就在本桥这一岸
        else goal = top;                                        // 目标在湖对岸：先上岛，到了台地再换桥

        // 顺着轴线再探出去一截，免得走到端头又被判回坡道里
        let ax = goal.x - (goal === top ? out.x : top.x);
        let ay = goal.y - (goal === top ? out.y : top.y);
        const L = Math.hypot(ax, ay) || 1;
        const exit = 34 * ARATHI_SCALE / L;
        return { x: goal.x + ax * exit, y: goal.y + ay * exit, water: false, ramp: true };
      }

      if (rp) {
        const p1 = { x: rp.x1, y: rp.y1 }, p2 = { x: rp.x2, y: rp.y2 };
        const d1 = Math.hypot(u.x - p1.x, u.y - p1.y);
        const d2 = Math.hypot(u.x - p2.x, u.y - p2.y);
        const b1 = ArathiMap.blobIdAt(p1.x, p1.y), b2 = ArathiMap.blobIdAt(p2.x, p2.y);
        const tb = ArathiMap.blobIdAt(tx, ty);

        /* 到底走哪一头。关键不是「高度一样」而是「同一块地形」：
           铁匠铺和伐木场高度都是 1，可一个在湖心、一个在西南，
           只比高度会让人站在伐木场坡口上直奔湖心，然后一头撞崖壁。
           规则：
             1) 目标就在坡道某一头的那块地形上 —— 去那一头
             2) 目标不在这条坡道的层上 —— 先回平地那头
             3) 都不是（跨层且没有平地头，理论上不会发生）—— 去远的那头 */
        let goal, back;
        // 沙滩坡的下端接浅水，去外岸要回岛上走桥。
        if ((rp.bay && targetOnMainland) || (h1 !== 'r' && h1 === rp.z1 && tb && tb === b1)) {
          goal = p1; back = p2;
        }
        else if (h1 !== 'r' && h1 === rp.z2 && tb && tb === b2) { goal = p2; back = p1; }
        else if (rp.z1 === 0 || rp.z2 === 0) {
          goal = rp.z1 === 0 ? p1 : p2;
          back = rp.z1 === 0 ? p2 : p1;
        } else { goal = d1 < d2 ? p2 : p1; back = d1 < d2 ? p1 : p2; }

        if (Math.hypot(u.x - goal.x, u.y - goal.y) > 26 * ARATHI_SCALE) {
          return { x: goal.x, y: goal.y, water: false, ramp: true };
        }

        /* 已经站在那一头了：顺着轴线再迈出去一小步，真离开坡道再说。
           这里以前是「直接奔目标」，人会斜着冲出坡道撞在崖壁上，
           然后又被判回坡道里，在坡口来回磨。 */
        let ax = goal.x - back.x, ay = goal.y - back.y;
        const L = Math.hypot(ax, ay) || 1;
        const exit = 30 * ARATHI_SCALE / L;
        return { x: goal.x + ax * exit, y: goal.y + ay * exit, water: false, ramp: true };
      }
      return this.waterNav(u, tx, ty);
    }

    /* 两块高地（岛上铁匠铺 / 西南伐木场台地）不在同一块地形上，
       光看高度会以为「都是 1，直着走就行」，结果一头撞在崖壁上。
       所以这里连「在哪块地形上」一起比。 */
    const b0 = ArathiMap.blobIdAt(u.x, u.y), b1 = ArathiMap.blobIdAt(tx, ty);
    const crossBlob = b0 && b1 && b0 !== b1;

    /* 沙滩是个三面崖、一面向水的口袋：从滩上要去岛外任何地方，
       唯一的陆路是先爬那条短坡回到台地。直接抄直线会被崖壁抵住，
       然后在滩上原地磨到死（以前整座岛是实心高台，没这个问题）。 */
    const onBeach = ArathiMap.inIsland(u.x, u.y) && h0 === 0;
    if (onBeach && targetOnMainland) {
      const r = this.bestRamp(0, 1, u.x, u.y, ArathiMap.water.cx, ArathiMap.water.cy, u.lastRamp, true);
      if (r) {
        const top = r.far;         // 台地那一头
        return {
          x: top.x + (top.x - r.mine.x) * 0.35,
          y: top.y + (top.y - r.mine.y) * 0.35,
          water: false, ramp: true,
        };
      }
    }

    if (h1 !== 'r' && (h0 !== h1 || crossBlob)) {
      /* 目标还在这座岛上、或者就在水里 —— 沙滩那条坡可以走；
         目标是别的陆地，就只能走南北两座桥，走沙滩坡会下到滩上出不来。 */
      const allowBay = !targetOnMainland && (ArathiMap.inIsland(u.x, u.y) || ArathiMap.inWater(u.x, u.y));
      // 台地 ↔ 矿坑这种没有直连坡道的，先回到平地再重新规划
      let pick = this.bestRamp(h0, h1, u.x, u.y, tx, ty, u.lastRamp, allowBay);
      let dest = h1;
      if (!pick) {
        pick = this.bestRamp(h0, 0, u.x, u.y, tx, ty, u.lastRamp, allowBay);
        dest = 0;
      }
      if (pick) {
        const mine = pick.mine;
        const far = pick.far;
        const straight = Math.hypot(tx - u.x, ty - u.y);

        const detourT = pick.cost + (u.lastRamp === pick.r ? 90 * ARATHI_SCALE : 0);

        // 往下跳：不危急就老实绕坡道，急了才跳；残血/可能摔死的一律不跳。
        // 这个 drop 标记是「允许主动跳崖」的唯一通道，moveTo 会据此决定真跳还是贴边绕。
        if (dest < h0 && detourT > straight * 1.25 && this.isUrgent(u)
            && this.canRiskDrop(u, firstDropHeight(u.x, u.y, tx, ty, h0))) {
          return { x: tx, y: ty, water: false, drop: true };
        }

        const wp = Math.hypot(u.x - mine.x, u.y - mine.y) > 30 * ARATHI_SCALE ? mine : far;
        const r = this.waterNav(u, wp.x, wp.y);
        r.ramp = true;
        return r;
      }
    }

    return this.waterNav(u, tx, ty);
  },

  /* 从台地边缘掉下去：落到硬地上摔伤，扑进水里不算。
     以前不管落哪儿都扣一半血，人从岛边往湖里跳也会「跳下高台 · 重伤」，
     水明明接住了他。这里按落点所在的地形分开处理。 */
  /* 落差摔伤：合并 3D 精确落差 + bg 击退独立戳。
     height  = 落差高度（3D 地形算出的精确值，自然掉落由 moveTo 传入；
               击退时调用点用 dropHeight 现算后传入）；undefined 时退回固定摔伤
     from    = 击退者（伤害记其名下，用于击退落差统计）
     stampField = 防重复戳字段名，击退走 'knockDropT' 独立戳，
                  避免和"追击放弃记忆"复用的 dropT 互相干扰。 */
  dropDown(u, intoWater, height, from, stampField) {
    if (u.mounted || u.mountCastUntil) this.dismount(u);
    if (intoWater) {
      // 落水只是溅个水花，不扣血、不算跳崖重伤、也不占跳崖冷却
      if (this.t - (u.splashT || -99) < 0.45) return;
      u.splashT = this.t;
      this.stat.splash = (this.stat.splash || 0) + 1;
      this.fx.push({ kind: 'splash', x: u.x, y: u.y, t: 0 });
      this.pushEvent('跃入湖中');
      return;
    }
    /* 击退摔伤走独立的 knockDropT 戳：dropT 同时被"跳崖防重复"和
       "追击放弃记忆(未来时刻)"复用，共用的话拿 dropT 判摔伤会被
       未来值误判成"刚摔过"而拒绝结算，摔伤也会反过来破坏追击放弃。 */
    const f = stampField || 'dropT';
    if (height != null && height <= 12) return;   // 有精确落差时，12 以下不算摔
    if (this.t - (u[f] == null ? -99 : u[f]) < 1.6) return;
    u[f] = this.t;
    this.stat.drops++;

    // 有精确落差用 3D 分级摔伤，没有则退回固定摔伤（兼容旧调用）
    const pct = height != null ? fallDamageAtHeight(u.cls, height) : fallDamageFor(u.cls);
    const cname = (CLASSES[u.cls] || CLASSES.warrior).name;
    let grade = 'full', label = '跳下高台 · 重伤';
    if (pct <= 0) {
      grade = 'glide';
      label = cname + ' 滑翔落地 · 无伤';
      this.stat.glide++;
    } else if (fallDamageFor(u.cls) < FALL_BASE) {
      grade = 'soft';
      label = cname + ' 轻身落地 · 伤害减半';
      this.stat.softDrop++;
    } else {
      this.stat.hardDrop++;
    }
    this.fx.push({ kind: 'drop', x: u.x, y: u.y, t: 0, grade: grade });
    /* DH / 龙人 / 鸟德跳落差：展开翅膀缓慢飘落（渲染层的展翅特效） */
    if (WING_GLIDE[u.cls]) {
      this.fx.push({ kind: 'wings', x: u.x, y: u.y, t: 0, side: u.side,
        cls: u.cls, dur: grade === 'glide' ? 1.4 : 1.0 });
    }
    this.pushEvent(label);
    if (pct > 0) this.hurt(u, u.maxHp * pct, from || null);
  },

  moveTo(u, tx, ty, dt, mul, noNav, _goal, manual = false, allowDrop = true) {
    let gx = tx, gy = ty, dropOK = false;
    if (!noNav) {
      const c = u.nav;
      if (c && Math.abs(c.tx - tx) < 26 && Math.abs(c.ty - ty) < 26 && this.t - c.t < 0.9) {
        gx = c.gx; gy = c.gy; dropOK = !!c.drop;
      } else {
        const r = this.navTo(u, tx, ty);
        gx = r.x; gy = r.y; dropOK = !!r.drop;
        u.nav = { tx, ty, gx, gy, drop: dropOK, t: this.t };
      }
    }

    const goal = { x: gx, y: gy };
    const route = manual ? null : u.arathiDetour;
    if (route && dist(route.goal.x, route.goal.y, gx, gy) < 18) {
      while (route.points.length && dist(u.x, u.y, route.points[0].x, route.points[0].y) < 0.6) route.points.shift();
      if (route.points.length) {
        ({ x: gx, y: gy } = route.points[0]);
        dropOK = false;
      }
    } else if (!manual) {
      u.arathiDetour = null;
    }

    const dx = gx - u.x, dy = gy - u.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.6 || dt <= 0) return;
    u.tryMove = true;

    const h0 = ArathiMap.layerAt(u.x, u.y);
    if (h0 === 'r') {
      const ramp = ArathiMap.rampAtHeightCell(u.x, u.y);
      if (ramp) u.lastRamp = ramp;
    }
    const sp = this.movementSpeed(u, u.speed ?? 260) * (mul || 1) * walkingSpeedFactor(u, dx, dy, h0);
    const fraction = Math.min(1, sp * dt / d);
    const nx = u.x + dx * fraction, ny = u.y + dy * fraction;
    const step = this.traceGround(u.x, u.y, nx, ny);
    const advance = (x, y) => {
      const moved = dist(u.x, u.y, x, y);
      // 抵墙时舍入误差可能产生极小位移，视作未移动，让寻路开始绕墙。
      if (moved <= 1e-6) return false;
      u.x = x; u.y = y;
      if (u.mounted && ArathiMap.inWater(x, y)) this.dismount(u);
      u.moving = true;
      u.walk = (u.walk || 0) + moved / 24;
      return true;
    };

    if (allowDrop && step.downhill && (dropOK || this.canDive(u))) {
      const reach = Math.min(30 * ARATHI_SCALE, d) / d;
      const landing = ArathiMap.dropLanding(u.x, u.y, u.x + dx * reach, u.y + dy * reach);
      if (landing) {
        const height = dropHeight(u.x, u.y, landing.x, landing.y);
        const wet = ArathiMap.inWater(landing.x, landing.y);
        if (wet ? this.canDive(u) : dropOK && this.canRiskDrop(u, height)) {
          advance(landing.x, landing.y);
          u.face = dx >= 0 ? 1 : -1;
          this.dropDown(u, wet, height);
          return;
        }
      }
    }

    if (!step.block) {
      advance(step.x, step.y);
      u.face = dx >= 0 ? 1 : -1;
      u.blockT = 0;
      u.slipSide = null;
      return;
    }

    if (advance(step.x, step.y) || manual) return;
    if ((step.block === 'wall' || step.block === 'slope') &&
        (!route || route.points.length || this.t >= route.retryAt)) {
      const points = arathiObstacleRoute(u, goal);
      u.arathiDetour = { goal, points, retryAt: this.t + 0.8 };
      if (points.length) return;
    }

    // Cliff edges still use the tactical path and its established escape behaviour.
    u.blockT = (u.blockT || 0) + dt;
    if (u.slipSide == null) u.slipSide = u.face >= 0 ? 1 : -1;
    if (u.blockT < 0.55) {
      for (const angle of [0.7, 1.05, 1.4, 1.75, 2.1, 2.45, 2.7]) {
        const cos = Math.cos(angle), sin = Math.sin(angle) * u.slipSide;
        const x = u.x + (dx * cos - dy * sin) * sp * dt / d;
        const y = u.y + (dx * sin + dy * cos) * sp * dt / d;
        if (ArathiMap.layerAt(x, y) !== h0 || this.traceGround(u.x, u.y, x, y).block) continue;
        advance(x, y);
        return;
      }
    }
    const cp = this.clearDirCached(u) || this.clearDir(u, 6);
    if (cp) {
      const cd = dist(u.x, u.y, cp.x, cp.y) || 1;
      const f = Math.min(1, sp * dt / cd);
      const escape = this.traceGround(u.x, u.y, u.x + (cp.x - u.x) * f, u.y + (cp.y - u.y) * f);
      advance(escape.x, escape.y);
    }
    u.nav = null;
    u.blockT = 0;
  },

  /* 远程被贴脸时边打边退。
     旧版只做一件事：沿「正后方」退，退不动再往左右偏 0~137°。
     问题是它只看一步（约 1.4px）—— 崖边在 20px 外根本看不出来，
     于是老老实实往崖边退，退到脚边没路了才横着滑，滑进死角就站住不动。
     现在分三层：
       1) 空路直退：正后方 54px 都是同层干地，直接走，不做多余计算；
       2) 濒死跳水：退路被挡、血 < 30%、敌人贴脸时，找 48px 内可达的浅水；
       3) 方向打分：跑道（沿该方向还能连走多远）+ 远离敌人 × 46，
          快到头的重罚；被逼进死角时允许从敌人身边绕过去，绝不再往崖边钻。
     kite 越高，退得越利索（常年风筝的职业脚步更熟）。 */
  moveAway(u, dx, dy, dt, kite) {
    const d = Math.hypot(dx, dy) || 1;
    const wet = ArathiMap.inWater(u.x, u.y);
    const hpR = u.hp / u.maxHp;
    u.tryMove = true;
    const sp = this.movementSpeed(u) * (0.80 + 0.18 * (kite == null ? KITE_DEFAULT : kite));
    const h0 = ArathiMap.layerAt(u.x, u.y);
    const ux = -dx / d, uy = -dy / d;    // 「远离敌人」的单位向量
    const go = (vx, vy, a) => {
      const step = sp * dt * walkingSpeedFactor(u, vx * ArathiMap.heightCell, vy * ArathiMap.heightCell, h0);
      const next = this.traceGround(u.x, u.y, u.x + vx * step, u.y + vy * step);
      if (next.x === u.x && next.y === u.y) return;
      u.x = next.x; u.y = next.y; u.moving = true;
      u.kiteA = a;
      if (!wet && ArathiMap.inWater(u.x, u.y)) this.dropDown(u, true);   // 溅水花，不摔伤
      u.face = dx >= 0 ? 1 : -1;
    };

    /* 1) 正后方 54px 内全是同层干地 —— 直接退。绝大部分后撤走这条。 */
    let clear = true;
    for (const a of [0, 0.5, -0.5]) {
      const ca = Math.cos(a), sa = Math.sin(a);
      const vx = ux * ca - uy * sa, vy = ux * sa + uy * ca;
      for (let s = 20; s <= 54; s += 17) {
        const px = u.x + vx * s, py = u.y + vy * s;
        if (px < 34 || px > this.field.w - 34 || py < 34 || py > this.field.h - 34) { clear = false; break; }
        if (this.traceGround(u.x, u.y, px, py).block) { clear = false; break; }
        if (!wet && ArathiMap.inWater(px, py)) { clear = false; break; }
      }
      if (!clear) break;
    }
    if (clear) { go(ux, uy, 0); return; }

    /* 2) 退路被挡 + 快死了 + 敌人贴脸：找一片能踩到的水扑进去。
       这里不套 canDive —— 那是给「跳崖落水」用的，要求血量 55% 以上；
       平层走进水里不摔伤，所以门槛按「还剩多少血」另算。 */
    if (!wet && hpR < 0.30 && d < 42) {
      let bw = null, ba = 9;
      for (let k = -4; k <= 4; k++) {
        const a = k * 0.35;
        const ca = Math.cos(a), sa = Math.sin(a);
        const vx = ux * ca - uy * sa, vy = ux * sa + uy * ca;
        let px0 = u.x, py0 = u.y;
        for (let s = 12; s <= 48; s += 12) {
          const px = u.x + vx * s, py = u.y + vy * s;
          if (px < 30 || px > this.field.w - 30 || py < 30 || py > this.field.h - 30) break;
          if (this.traceGround(px0, py0, px, py).block) break;
          if (ArathiMap.inWater(px, py)) { if (Math.abs(a) < ba) { ba = Math.abs(a); bw = { vx, vy, a }; } break; }
          px0 = px; py0 = py;
        }
      }
      if (bw) { go(bw.vx, bw.vy, bw.a); return; }
    }

    /* 3) 方向打分 */
    const ANG = [0, 0.42, -0.42, 0.84, -0.84, 1.26, -1.26, 1.72, -1.72, 2.2, -2.2, 2.6, -2.6];
    let best = null, bs = -1e9;
    for (const a of ANG) {
      const ca = Math.cos(a), sa = Math.sin(a);
      const vx = ux * ca - uy * sa, vy = ux * sa + uy * ca;
      let run = 0;
      let px0 = u.x, py0 = u.y;
      for (let s = 9; s <= 54; s += 9) {
        const px = u.x + vx * s, py = u.y + vy * s;
        if (px < 34 || px > this.field.w - 34 || py < 34 || py > this.field.h - 34) break;
        if (this.traceGround(px0, py0, px, py).block) break;
        if (!wet && ArathiMap.inWater(px, py)) break;                    // 陆地上不往水里退
        run = s;
        px0 = px; py0 = py;
      }
      if (run < 9) continue;
      let sc = Math.min(run, 54) + ca * 46;
      if (run < 27) sc -= 30;                                  // 快到头的方向先排除
      /* 惯性：上一帧的方向给一点加成。不加这条，敌人稍微一动
         「最远离」的方向就翻面，人会在原地一左一右地抖。 */
      if (u.kiteA != null) sc += Math.max(0, 12 * (1 - Math.abs(a - u.kiteA) / 0.6));
      if (sc > bs) { bs = sc; best = { vx, vy, a }; }
    }
    if (best) { go(best.vx, best.vy, best.a); return; }

    /* 四面都堵死（缩在崖角里）：朝最宽敞的方向迈一步。
       24px 内找不到出路就退到 6px —— 走一小步也好过杵着。 */
    const cp = this.clearDirCached(u) || this.clearDir(u, 6);
    if (cp) {
      const cdd = Math.hypot(cp.x - u.x, cp.y - u.y) || 1;
      go((cp.x - u.x) / cdd, (cp.y - u.y) / cdd, null);
    }
    u.kiteA = null;
    u.face = dx >= 0 ? 1 : -1;
  },

  wander(u, n, dt, holdMul) {
    u.wanderT -= dt;
    if (u.wanderT <= 0) {
      u.wanderT = 2.6 + Math.random() * 3.4;
      const a = Math.random() * Math.PI * 2;
      const rr = n.r * (0.18 + Math.random() * 0.5) * (holdMul || 1);
      u.wx = n.x + Math.cos(a) * rr;
      u.wy = n.y + Math.sin(a) * rr * 0.82;
    }
    const d = Math.hypot(u.wx - u.x, u.wy - u.y);
    if (d > 7) this.moveTo(u, u.wx, u.wy, dt, 0.42);
    else u.moving = false;
  },

  /* 同层判定：坡道上随便走，别的时候不能跨层 */
  sameLevel(x0, y0, x1, y1) {
    const h0 = ArathiMap.layerAt(x0, y0);
    if (h0 === 'r') return true;
    const h1 = ArathiMap.layerAt(x1, y1);
    if (h1 === 'r') return true;
    return h0 === h1;
  },

  /* 单位之间不做碰撞：相交就穿过去。
     以前这里有个 MIN=16 的互推，结果谁跑得快谁就能把对面顶着往后退 ——
     吃了加速物资的人一路把敌人推着走，被推的人每帧都被挪开，
     读条读不完、想打的打不到，看着就像傻站着挨打。
     战场本来挤，推开只会制造更多「被推进水里」「被挤下崖」的怪事。
     现在只保留场地边界收口，人不推人。 */
  /* ---------------- 卡住检测：别在原地抖 ----------------
     0.9 秒一结算：这段时间里有一半以上在「想走」，净位移却不到 8px，
     就算卡住。净位移而不是累计路程 —— 原地来回抖的路程很大，
     但净位移是零，正是要抓的那种。
     卡住分两级处理：先换个方向走两步（unstick → clearDir），
     连续卡三次就干脆站定开打（rootT），别再一帧一左一右地磨。 */
  trackStuck() {
    for (const u of this.units) {
      if (u.dead) { u.px0 = null; u.tryN = 0; continue; }
      if (u.px0 == null) { u.px0 = u.x; u.py0 = u.y; u.pt0 = this.t; u.tryN = 0; }
      u.tryN = u.tryMove ? (u.tryN || 0) + 1 / 60 : Math.max(0, (u.tryN || 0) - 1 / 30);
      if (this.t - u.pt0 < 0.9) continue;
      const net = Math.hypot(u.x - u.px0, u.y - u.py0);
      if (u.tryN > 0.45 && net < 8) this.unstick(u);
      else if (net > 8) u.stuckCount = 0;
      u.px0 = u.x; u.py0 = u.y; u.pt0 = this.t; u.tryN = 0;
    }
  },

  unstick(u) {
    u.stuckCount = (u.stuckCount || 0) + 1;
    u.cp = undefined;
    u.nav = null;
    u.arathiDetour = null;
    u.crate = null;
    u.kiteA = null;
    if (u.stuckCount >= 3) {
      // 换方向也走不动：这一轮就别挪了，站住把眼前这个打完
      u.stuckCount = 0;
      u.escT = 0; u.escP = null;
      u.rootT = this.t + 1.1;
      return;
    }
    const p = this.clearDirCached(u);
    if (p) { u.escP = p; u.escT = this.t + 0.7; }
    else { u.escT = 0; u.escP = null; u.rootT = this.t + 1.1; }
  },

  /* 同上的缓存版：扫一圈要 288 次高度查询，卡在死角时会被每帧调用 */
  clearDirCached(u) {
    if (u.cp !== undefined && this.t - (u.cpT || -9) < 0.2) return u.cp;
    u.cp = this.clearDir(u);
    u.cpT = this.t;
    return u.cp;
  },

  /* 脚下哪个方向最宽敞：扫一圈，挑「同层、不进水、连走最远」的那条。
     minRun 是「算不算出路」的门槛：默认 24px，被夹在死角时调用方可以
     放到 6px —— 走一小步也胜过原地杵着。 */
  clearDir(u, minRun) {
    const need = minRun || 24;
    // 从引桥边缘脱困时先回桥轴，避开桥侧狭窄的陡坡。
    const ramp = ArathiMap.rampAtHeightCell(u.x, u.y);
    if (ramp?.bridge && Math.abs(u.x - ramp.x1) >= need
        && !this.traceGround(u.x, u.y, ramp.x1, u.y).block) {
      return { x: ramp.x1, y: u.y };
    }
    const wet0 = ArathiMap.inWater(u.x, u.y);
    let best = null, bd = 0;
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      const cx = Math.cos(a), cy = Math.sin(a);
      let run = 0;
      let px = u.x, py = u.y;
      for (let s = 8; s <= 96; s += 8) {
        const x = u.x + cx * s, y = u.y + cy * s;
        if (x < 40 || x > this.field.w - 40 || y < 40 || y > this.field.h - 40) break;
        if (this.traceGround(px, py, x, y).block) break;
        if (!wet0 && ArathiMap.inWater(x, y)) break;                  // 别往水里走
        run = s;
        px = x; py = y;
      }
      if (run > bd) {
        bd = run;
        best = { x: u.x + cx * Math.min(run, 64), y: u.y + cy * Math.min(run, 64) };
      }
    }
    return bd >= need ? best : null;
  },

  /* ---------------- 物资箱：值不值得绕一趟 ----------------
     以前箱子是「谁路过谁蹭」，28 的拾取半径基本靠运气，一局下来大半个
     战场没人碰。现在指挥每两秒算一次：这个箱子对这个人值多少分。
     分三块：
       1) 箱子本身对这种职业的价值 —— 疗愈看血线，疾行看机动性，锋锐看输出；
       2) 这个人现在忙不忙 —— 打架、开旗、读条、残血跑路、泡在水里都不逛；
       3) 绕路成本 —— 越远越不值。
     分够高才去，而且同阵营一个箱子只派一个人，免得全队跟着一个木箱跑。 */
  crateValue(u, c) {
    const hp = u.hp / u.maxHp;
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    const heals = !!(cls.skills && cls.skills.heal);
    /* 身上已经挂着同一种增益就别再拿一个：覆盖不掉时间，纯属浪费。 */
    const mine = c.kind === 'heal' ? u.healT : c.kind === 'spd' ? u.spdT : u.dmgT;
    if (this.t < mine - 2) return 0.05;
    if (c.kind === 'heal') {
      // 满血的人不会为一片叶子绕路；血越少越想拿，残血时优先级压过一切
      return Math.max(0, (1 - hp) * 2.6 - 0.16) * (heals ? 0.75 : 1);
    }
    if (c.kind === 'spd') {
      // 疾行只对「跑得勤」的人有意义：斥候偷点、远程拉开身位，重甲近战不太在乎
      const mob = u.role === 'scout' ? 1.55 : u.role === 'ranged' ? 1.1 : 0.8;
      const n = this.nodes[u.task];
      const far = n && dist(u.x, u.y, n.x, n.y) > 240 ? 1.3 : 1;
      return 0.6 * mob * far;
    }
    // 锋锐：纯输出最想要；治疗职业拿了也打得动，但手上还有更该干的事
    return 0.64 * (heals ? 0.6 : 1.15);
  },

  /* 这个人在当前情况下要不要去捡箱子；返回 { c, sc } 或 null */
  crateTarget(u) {
    const hp = u.hp / u.maxHp;
    /* 残血的人另有一套优先级：正在挨打也要先摸到疗愈箱。
       治疗能把血线拉回来的话，命比「别在敌人面前乱跑」重要得多。 */
    const desperate = hp < 0.45;
    if (u.castKind) return null;                       // 正在读条
    if (u.state === 'capture') return null;            // 正在开旗
    if (!desperate && (u.engaged > 0 || this.t - u.lastFightT < 1.0)) return null;  // 刚打完
    if (this.t < u.foodT) return null;                  // 正在吃喝
    if (u.wetT > 0.5) return null;                      // 泡在水里，先上岸
    const foe = this.pickEnemy(u);
    const foeNear = !!foe && dist(u.x, u.y, foe.x, foe.y) < 105;
    if (foeNear && !desperate) return null;             // 贴脸就别惦记了
    let best = null, bs = 0;
    for (const c of this.crates) {
      if (!c || c.taken) continue;
      // 只想逃命的时候，除了疗愈箱什么都不惦记
      if (desperate && c.kind !== 'heal') continue;
      const d = dist(u.x, u.y, c.x, c.y);
      if (d > CRATE_SEEK_R) continue;
      // 高处的箱子够不着就别惦记，省得在崖下打转
      if (!this.sameLevel(u.x, u.y, c.x, c.y)) continue;
      const claim = c[u.side === 'p' ? 'claimP' : 'claimE'];
      if (claim && claim.by !== u.id && this.t < claim.t) continue;   // 本队已经有人去了
      const sc = this.crateValue(u, c) - d / 700;
      if (sc > bs) { bs = sc; best = c; }
    }
    return bs >= 0.45 ? { c: best, sc: bs } : null;
  },

  /* ---------------- 物资箱 ----------------
     每个据点旁边刷一个，站在箱边 20px 内谁先蹭到算谁的。
     位置要在和旗同一层、不在水里、不在崖上，否则看着能捡实际够不着。 */
  spawnCrate(n, initial) {
    const crate = { node: n.i, kind: rollCrateType(), taken: false, respawnAt: 0,
      born: initial ? 0 : this.t, bob: 0, claimP: null, claimE: null };
    if (this.usesWotlkRules) return { ...crate, ...ArathiMap.supplies[n.id] };
    const h0 = ArathiMap.layerAt(n.x, n.y);
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      // 贴着旗圈外沿刷，进出据点的人自然会蹭到；太远就永远没人碰
      const r = n.r + (2 + Math.random() * 26) * ARATHI_SCALE;
      const x = n.x + Math.cos(a) * r, y = n.y + Math.sin(a) * r * 0.86;
      if (x < 40 || x > this.field.w - 40 || y < 40 || y > this.field.h - 40) continue;
      if (ArathiMap.inWater(x, y) || ArathiMap.layerAt(x, y) !== h0 || !ArathiMap.canStand(x, y)) continue;
      let near = false;
      for (const c of this.crates) if (c && c.node === n.i && dist(c.x, c.y, x, y) < 60) near = true;
      if (near) continue;
      return { ...crate, x, y, bob: Math.random() * 6.28 };
    }
    // 实在找不到（矿坑边上全是坑）就贴着旗放
    const fallbackX = n.x + n.r * 0.7;
    return { ...crate, x: ArathiMap.canStand(fallbackX, n.y) ? fallbackX : n.x, y: n.y };
  },

  updateCrates(dt) {
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (c.taken) {
        if (this.t >= c.respawnAt) this.crates[i] = this.spawnCrate(this.nodes[c.node], false);
        continue;
      }
      for (const u of this.units) {
        if (u.dead || Math.abs(u.hp) < 0) continue;
        /* 满血的人不从疗愈箱上踩过去：留给后面那个残血的队友。
           踩过去就等于把它吃了（15 秒后才会再刷一个），白白浪费一次补给。 */
        if (c.kind === 'heal' && u.hp > u.maxHp * 0.92) continue;
        if (!this.sameLevel(u.x, u.y, c.x, c.y)) continue;
        if (dist(u.x, u.y, c.x, c.y) > CRATE_PICK_R) continue;
        if (u.mounted || u.mountCastUntil) this.dismount(u);
        c.taken = true;
        const delay = this.usesWotlkRules ? ARATHI_WOTLK_SUPPLY_RESPAWN[c.kind] : CRATE_RESPAWN;
        c.respawnAt = this.t + delay;
        const ty = crateTypeOf(c.kind);
        if (ty.key === 'heal') u.healT = this.t + CRATE_BUFF;
        else if (ty.key === 'spd') u.spdT = this.t + CRATE_BUFF;
        else u.dmgT = this.t + CRATE_BUFF;
        u.buffKind = ty.key;
        u.buffColor = ty.color;
        u.crate = null;
        u.lastFightT = this.t;   // 捡箱也算刚忙过，别立刻又触发普通回血
        this.stat.crates++;
        this.fx.push({ kind: 'loot', x: c.x, y: c.y, t: 0, color: ty.color });
        this.pushEvent((u.side === 'p' ? '联盟' : '部落') + '拾得物资 · ' + ty.name);
        break;
      }
    }
  },

  /* ---------------- 盗贼潜行 ----------------
     真隐身：默认谁也看不见。只有贴到 5 码（15 坐标）以内，每 0.5 秒
     才有 seeChance 的几率被某个敌人「察觉」。
     察觉 ≠ 现形：只是让那个人能锁他、打他，潜行状态还在。
     真正破潜只有四种：自己出手、被伤害打中（单体或范围）、
     开始吃喝、开始开旗。 */
  updateAlerts() {
    const VISION = 210;
    for (const n of this.nodes) {
      if (!n.owner) continue;
      const side = n.owner;
      const foe = side === 'p' ? 'e' : 'p';
      // 得有自己人站在附近才看得见；远距离路过的算没看见
      let watch = false;
      for (const u of this.units) {
        if (u.dead || u.side !== side || u.task !== n.i) continue;
        if (dist(u.x, u.y, n.x, n.y) < n.r + VISION * 0.45 * (1 + (u.visionBonus || 0))) { watch = true; break; }
      }
      if (!watch) continue;
      let seen = 0;
      for (const u of this.units) {
        if (u.dead || u.side !== foe) continue;
        if (u.stealth && !this.seenBySide(u, side)) continue;   // 没被察觉的潜行者，守军看不见
        if (dist(u.x, u.y, n.x, n.y) < n.r + VISION * (1 + (u.visionBonus || 0))) seen++;
      }
      if (seen > 0) {
        n.alarm[side] = this.t + 4.0;
        n.alarmN[side] = Math.max(n.alarmN[side], seen);
        if (this.t - n.alarmAt[side] > 6) {
          n.alarmAt[side] = this.t;
          this.pushEvent((side === 'p' ? '联盟' : '部落') + '求援 · ' + n.name + '告急');
        }
      } else {
        n.alarmN[side] = 0;
      }
    }
  },

  /* ---------------- 据点 · 开旗 ---------------- */
  updateNodes(dt) {
    for (const n of this.nodes) {
      let pIn = 0, eIn = 0, pHidden = 0, eHidden = 0;
      const groundLayer = ArathiMap.layerAt(n.x, n.y);
      for (const u of this.units) {
        if (u.dead || dist(u.x, u.y, n.x, n.y) > n.r || ArathiMap.layerAt(u.x, u.y) !== groundLayer) continue;
        if (u.side === 'p') { pIn++; if (!this.seenBySide(u, 'e')) pHidden++; }
        else { eIn++; if (!this.seenBySide(u, 'p')) eHidden++; }
      }
      n.pIn = pIn; n.eIn = eIn; n.pHidden = pHidden; n.eHidden = eHidden;

      // 双方都赖在圈里 = 僵持，时间越长越不值得继续堆人
      if (pIn > 0 && eIn > 0) n.stall += dt;
      else n.stall = Math.max(0, n.stall - dt * 2.2);

      if (n.lockT > 0) n.lockT -= dt;
      if (n.failT > 0) n.failT -= dt;
      if (n.doneT > 0) n.doneT -= dt;

      // 结算到截止时刻，刚好读完的反夺有效。
      const capEnd = n.assaultBy ? Math.min(this.t, n.assaultUntil) : this.t;
      for (const u of this.units) {
        if (u.capNode !== n) continue;
        if (u.dead || u.castKind || this.t < this.flagControlUntil(u) || u.state !== 'capture'
            || (u.manualYaw === undefined && u.task !== n.i)
            || !this.flagOpenTo(n, u.side) || !this.inFlagRange(u, n)) {
          this.cancelUnitCap(u, false);
          continue;
        }
        const elapsed = Math.max(0, capEnd - Math.max(this.t - dt, u.capSince));
        u.capT += elapsed * (u.capBoost || 1);
        if (u.capT + 1e-9 >= u.capNeed) {
          this.finishCap(n, u);
          break;
        }
      }

      if (n.assaultBy && this.t + 1e-9 >= n.assaultUntil) {
        this.cancelCap(n, false);
        n.owner = n.assaultBy;
        n.assaultBy = null; n.assaultUntil = 0;
        n.capAt = this.t;
        this.allocTimer = 0;
        this.pushEvent((n.owner === 'p' ? '联盟' : '部落') + '完全占领 · ' + n.name);
      }

      for (const u of this.units) {
        if (u.manualYaw !== undefined || u.state !== 'capture' || u.task !== n.i) continue;
        this.beginCap(n, u);
      }
      this.refreshCapLead(n);
    }

    this.updateResourceScore(dt);
  },

  updateResourceScore(dt) {
    if (this.usesWotlkRules) {
      const count = { p: 0, e: 0 };
      for (const node of this.nodes) {
        if (node.owner && !node.assaultBy) count[node.owner]++;
      }
      for (const side of ['p', 'e']) {
        this.resourceDue[side] -= dt;
        if (this.resourceDue[side] > 1e-9) continue;
        // 易手会改变下一次产分的档位，已安排的结算时刻照常到达。
        const [interval, points] = ARATHI_WOTLK_TICKS[count[side]];
        const batches = 1 + Math.floor((-this.resourceDue[side] + 1e-9) / interval);
        this.resourceDue[side] += batches * interval;
        this.score[side] = Math.min(this.scoreTarget, this.score[side] + batches * points);
      }
      return;
    }
    this.resTick -= dt;
    if (this.resTick <= 0) {
      this.resTick += RES_TICK;
      for (const n of this.nodes) {
        if (n.owner && !n.assaultBy) this.score[n.owner] += RES_PER_NODE;
      }
    }
  },

  /* 起一条自己的开旗读条。固定时长（中立/敌方旗同样 3.6 秒），
     不受同圈人数影响、也不和别人的进度共享；capBoost 是职业被动。 */
  beginCap(n, u) {
    if (!u || u.capNode || !this.canCapture(u, n)) return false;
    this.dismount(u);
    if (u.stealth) this.breakStealth(u, 'cap');   // 开旗当场现形
    u.state = 'capture';
    u.capNode = n;
    u.capT = 0;
    u.capNeed = n.owner === null ? CAP_NEUTRAL : CAP_ENEMY;
    u.capSince = this.t;
    this.refreshCapLead(n);
    return true;
  },

  /* 中断某个人的开旗：自己的进度清零、头顶条消失，其他人照常继续。 */
  cancelUnitCap(u, byHit) {
    const n = u && u.capNode;
    if (!n) return;
    const frac = u.capNeed ? u.capT / u.capNeed : 0;
    // 记一笔：同一个人被同一下打断第二次，就说明「先打完再开」这条路走不通了
    if (byHit) { u.capBreak = (u.capBreak || 0) + 1; u.capBreakT = this.t; }
    u.capNode = null;
    u.capT = 0;
    u.capNeed = 0;
    u.capLockT = this.t + (byHit ? 0.45 : 0.22);
    this.refreshCapLead(n);
    if (byHit) {
      n.failT = 0.9;   // 2D 旗点红圈闪一下：这条被打断了
      this.fx.push({ kind: 'break', x: n.flag.x, y: n.flag.y - 30, t: 0 });
      if (frac > 0.28) this.pushEvent('开旗被打断 · ' + n.name);
    }
  },

  /* 重算节点上的聚合值（领先者/人数）；真正的进度在每个人的 u.capT 上 */
  refreshCapLead(n) {
    let lead = null, best = -1, cnt = 0, np = 0, ne = 0;
    for (const u of this.units) {
      if (u.capNode !== n) continue;
      cnt++;
      if (u.side === 'p') np++; else ne++;
      if (u.capT > best) { best = u.capT; lead = u; }
    }
    n.capCount = cnt;
    n.capP = np; n.capE = ne;
    n.capBy = lead ? lead.id : null;
    n.capSide = lead ? lead.side : null;
    n.capT = lead ? lead.capT : 0;
    n.capNeed = lead ? lead.capNeed : CAP_NEUTRAL;
    const frac = Math.min(1, n.capT / n.capNeed);
    n.v = n.capSide === 'p' ? frac : n.capSide === 'e' ? -frac : 0;
  },

  /* 兼容旧接口：打断这面旗上的所有人（技能/旧调用仍可用） */
  breakCap(n) {
    for (const u of this.units) if (u.capNode === n) this.cancelUnitCap(u, true);
  },

  /* 兼容旧接口：取消这面旗上所有人的读条；byHit 决定是否算「被打断」 */
  cancelCap(n, byHit) {
    for (const u of this.units) if (u.capNode === n) this.cancelUnitCap(u, !!byHit);
  },

  // 开旗成功后等待确认。原守方反夺成功时直接恢复控制。
  finishCap(n, winner) {
    const side = winner ? winner.side : n.capSide;
    if (!side) return;
    if (winner) winner.capBreak = 0;
    for (const u of this.units) {
      if (u.capNode !== n) continue;
      u.capNode = null; u.capT = 0; u.capNeed = 0;
    }
    this.refreshCapLead(n);
    n.capStealth = false;
    n.doneT = 1.6; n.capAt = this.t;
    this.allocTimer = 0;
    this.fx.push({ kind: 'cap', x: n.flag.x, y: n.flag.y, t: 0, side, r: n.flag.r });
    if (n.owner === side) {
      n.assaultBy = null; n.assaultUntil = 0;
      n.lockT = 1.6;
      this.pushEvent((side === 'p' ? '联盟' : '部落') + '成功反夺 · ' + n.name);
    } else {
      n.assaultBy = side;
      n.assaultUntil = this.t + this.assaultWindow;
      if (n.owner) {
        this.relocateGraveyardQueue(n);
        this.cmdThinkT[n.owner] = this.t;
      }
      this.pushEvent((side === 'p' ? '联盟' : '部落') + '率先开旗 · ' + n.name
        + '，' + this.assaultWindow + ' 秒内守住才算数');
    }
  },

  objectiveTaskText(u) {
    const n = this.nodes[u.task] || this.nodes[NODE_BS];
    if (u.side !== 'p') return '';

    if (u.capNode) {
      const action = u.capNode.assaultBy ? '反夺 ' : '开旗 ';
      return action + Math.round(100 * Math.min(1, u.capT / u.capNeed)) + '%';
    }
    if (u.stealth) return '潜行 · ' + n.name;
    if (u.state === 'capture') return '就位 ' + n.name;
    if (u.kiting) return '风筝 · 边打边退';
    if (u.tgt && !u.tgt.dead) {
      // 目标是正在开旗的人：面板上直接写「打断开旗」，看得出 AI 在干什么
      const tn = this.capNodeOf(u.tgt);
      if (tn) return '打断开旗 · ' + tn.name;
      return '交战';
    }
    if (n.owner === 'p') {
      if (n.eIn > 0) return '死守 ' + n.name;
      return '驻守 ' + n.name;
    }
    if (n.owner === 'e') return '夺点 ' + n.name;
    if (n.capSide === 'e') return '打断 ' + n.name;
    return '进攻 ' + n.name;
  },
};

function createArathiRules(profile) {
  if (profile !== 'wotlk') return ArathiRules;
  const respawn = 30;
  return {
    ...ArathiRules,
    usesWotlkRules: true,
    defaultTarget: 1600,
    defaultTime: Infinity,
    defaultRespawn: respawn,
    firstRespawn: respawn,
    referenceRespawn: respawn,
    assaultWindow: 60,
  };
}
