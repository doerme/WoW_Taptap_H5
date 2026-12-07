/* 峡谷夺旗规则。旗帜、AI、路线和楼层状态属于当前对局。 */
import { headquarters, groundAt, elevationAt, sight, canMountAt, canWalk, onSameFloor,
  routes, midfield, findLink, routeBetween, segmentDistance, canyonBuffs, canyonScale,
  canyonBounds as FIELD } from './js/canyon-map.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const distance = (a, b) => dist(a.x, a.y, b.x, b.y);
const ramps = Object.values(headquarters).flatMap(camp => camp.links);
const outerRamps = ramps.filter(ramp => ramp.outer);
const controlLinks = ramps.filter(ramp => !ramp.outer);
const controlJumps = Object.values(headquarters).flatMap(camp => camp.jumps);
const buffTimers = { spd: 'spdT', heal: 'healT', dmg: 'dmgT' };
const buffDuration = 15, buffRespawn = 24;
const interceptOffset = 102 * canyonScale;
const baseDefenseRadius = 240 * canyonScale, guardRadius = 160 * canyonScale;

function escortPoint(carrier, xOffset, yOffset) {
  if (carrier.transit) return carrier.transit.to;
  const point = { x: carrier.x + xOffset, y: carrier.y + yOffset, floor: carrier.floor };
  return canWalk(carrier, point) ? point : carrier;
}
/* 自己是不是扛着敌旗（旗手身份判定，供「不主动接战」用） */
const enemyFlagOf = (sim, unit) => sim.flags[Canyon.other(unit.side)].carrier === unit;

const Canyon = {
  time: 300,
  target: 3,
  size: 10,
  pickupRadius: 26,
  returnTime: 15,
  sides: ['p', 'e'],
  teamNames: { p: '联盟', e: '部落' },
  orderNames: {
    guard: '守旗', intercept: '中场拦截', attack: '进攻夺旗', escort: '护送旗手',
    pursue: '追击旗手', recover: '回收己旗', return: '扛旗回营', wait: '持旗待交',
  },
  bases: { p: headquarters.p.flag, e: headquarters.e.flag },
  spawns: { p: headquarters.p.grave, e: headquarters.e.grave },
  lanes: midfield,
  elevation: groundAt,

  other(side) {
    return side === 'p' ? 'e' : 'p';
  },

  createFlags() {
    return Object.fromEntries(this.sides.map(side => [
      side, { side, status: 'home', carrier: null, returnAt: 0, ...this.bases[side] },
    ]));
  },

  usable(sim, unit) {
    return !unit.dead && sim.t >= (unit.immuneT || 0) && sim.t >= (unit.feignT || 0);
  },

  log(sim, text) {
    sim.pushEvent(text);
    sim.flagEvents.push({ t: sim.t, text });
    if (sim.flagEvents.length > 30) sim.flagEvents.shift();
  },

  sendHome(flag) {
    const base = this.bases[flag.side];
    flag.status = 'home';
    flag.x = base.x;
    flag.y = base.y;
    flag.floor = base.floor;
    flag.carrier = null;
    flag.returnAt = 0;
  },

  drop(sim, unit) {
    const flag = sim.flags[this.other(unit.side)];
    if (flag.carrier !== unit) return;
    flag.status = 'dropped';
    const landing = unit.ramp
      ? [unit.ramp.a, unit.ramp.b].reduce((a, b) => distance(unit, a) < distance(unit, b) ? a : b)
      : unit;
    flag.x = clamp(landing.x, 26, FIELD.w - 26);
    flag.y = clamp(landing.y, 26, FIELD.h - 26);
    flag.floor = landing.floor;
    flag.carrier = null;
    flag.returnAt = sim.t + (sim.flagReturnTime ?? this.returnTime);
    this.log(sim, this.teamNames[flag.side] + '旗帜掉落');
  },

  nearest(sim, flag, side) {
    let best = null, nearest = sim.flagPickupRadius ?? this.pickupRadius;
    for (const unit of sim.units) {
      if (unit.side !== side || !this.usable(sim, unit)
          || sim.t < unit.ccT || sim.t < (unit.blindT || 0)
          || sim.t < unit.dissolveT || !sim.canAffect(unit, flag)) continue;
      const distance = dist(unit.x, unit.y, flag.x, flag.y);
      if (distance > nearest || (distance === nearest && best && unit.id > best.id)) continue;
      best = unit;
      nearest = distance;
    }
    return best;
  },

  updateFlags(sim) {
    for (const side of this.sides) {
      const flag = sim.flags[side];
      if (flag.status === 'resetting' && sim.t >= flag.returnAt) this.sendHome(flag);
      if (flag.carrier && !this.usable(sim, flag.carrier)) this.drop(sim, flag.carrier);
    }
    // 原属方和接力者同帧到达掉旗时，原属方优先。
    for (const side of this.sides) {
      const flag = sim.flags[side];
      if (flag.status !== 'dropped') continue;
      const expired = sim.t >= flag.returnAt;
      const defender = this.nearest(sim, flag, side);
      if (!expired && !defender) continue;
      if (defender && !expired) sim.dismount(defender);
      this.sendHome(flag);
      this.log(sim, this.teamNames[side] + '旗帜' + (expired ? '自动归位' : '已归还'));
    }

    // 用拾取前的旗座状态判定交旗，双方同帧抵达敌营时也能同时拾旗。
    let captured = null;
    for (const side of this.sides) {
      const flag = sim.flags[side];
      const unit = flag.carrier;
      const home = sim.flags[this.other(side)];
      if (!unit || home.status !== 'home' || !sim.canAffect(unit, home)
          || dist(unit.x, unit.y, home.x, home.y) > home.r) continue;
      this.sendHome(flag);
      captured = flag;
      sim.score[unit.side]++;
      this.log(sim, this.teamNames[unit.side] + '夺旗得分 · ' + sim.score.p + ':' + sim.score.e);
      if (sim.score[unit.side] >= sim.scoreTarget) return;
      if (sim.flagRespawnTime) {
        for (const resetSide of this.sides) {
          const resetFlag = sim.flags[resetSide];
          this.sendHome(resetFlag);
          resetFlag.status = 'resetting';
          resetFlag.returnAt = sim.t + sim.flagRespawnTime;
        }
        return;
      }
    }

    for (const side of this.sides) {
      const flag = sim.flags[side];
      if (flag.carrier || flag === captured || flag.status === 'resetting') continue;
      const unit = this.nearest(sim, flag, this.other(side));
      if (!unit) continue;
      const action = flag.status === 'dropped' ? '接力拾起' : '夺走';
      sim.dismount(unit);
      sim.breakStealth(unit, 'flag');
      unit.foodT = 0;
      unit.canyonReturnLane = this.safeLane(sim, unit);
      unit.canyonJourney = null;
      /* 形态流转②：守护德拾旗瞬间豹疾奔脱困（+50% 移速 dashDur 秒，
         每次拾旗刷新一次）——把旗运出敌营的原版流程。 */
      if (unit.formFlow) unit.flagDashT = sim.t + (unit.flagDashDur || 4);
      flag.status = 'carried';
      flag.pickedAt = sim.t;
      flag.carrier = unit;
      flag.returnAt = 0;
      this.log(sim, this.teamNames[unit.side] + action + this.teamNames[side] + '旗帜');
    }
  },

  path(side, towardHome, lane) {
    const northbound = (side === 'p') === towardHome;
    return northbound ? routes[lane].slice().reverse() : routes[lane];
  },

  remainingPath(unit, towardHome, lane) {
    const path = this.path(unit.side, towardHome, lane);
    // 从当前楼层最接近的路段接入，保留必要的换层节点。
    let next = 1, best = Infinity;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      if (!onSameFloor(unit, a) || !onSameFloor(unit, b)) continue;
      const score = segmentDistance(unit, a, b);
      if (score >= best) continue;
      best = score;
      next = i;
    }
    return path.slice(next);
  },

  routePoint(unit, towardHome, lane) {
    let journey = unit.canyonJourney;
    if (!journey || journey.towardHome !== towardHome || journey.lane !== lane) {
      journey = { towardHome, lane, points: this.remainingPath(unit, towardHome, lane), next: 0 };
      unit.canyonJourney = journey;
    }
    const { points } = journey;
    while (journey.next < points.length - 1) {
      const point = points[journey.next];
      const next = points[journey.next + 1];
      if (!onSameFloor(unit, point) || distance(unit, point) > (findLink(point, next) ? 1 : 10)) break;
      journey.next++;
    }
    return points[journey.next];
  },

  remainingDistance(unit, goal) {
    let previous = goal;
    let remaining = distance(unit, goal);
    const journey = unit.canyonJourney;
    if (journey?.points[journey.next] !== goal) return remaining;
    for (let i = journey.next + 1; i < journey.points.length; i++) {
      const next = journey.points[i];
      remaining += distance(previous, next);
      previous = next;
    }
    return remaining;
  },

  safeLane(sim, carrier) {
    let best = 0, bestCost = Infinity;
    const threatRadius = 135 * canyonScale;
    for (let lane = 0; lane < this.lanes.length; lane++) {
      const points = [carrier, ...this.remainingPath(carrier, true, lane)];
      let cost = 0;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        cost += Math.hypot(distance(a, b), (elevationAt(b.x, b.y, b) - elevationAt(a.x, a.y, a)) * 1.5);
        if (i > 1 && !a.floor && !b.floor && sim.canyonBuffs.some(buff =>
          buff.kind === 'spd' && sim.t >= buff.readyAt && segmentDistance(buff, a, b) <= 12)) {
          cost -= distance(a, b) / 2;
        }
      }
      for (const enemy of sim.units) {
        if (enemy.dead || enemy.stealth || enemy.side === carrier.side) continue;
        let nearest = threatRadius;
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1], b = points[i];
          if (!onSameFloor(enemy, a) || !onSameFloor(enemy, b)) continue;
          nearest = Math.min(nearest, segmentDistance(enemy, a, b));
        }
        cost += 235 * canyonScale * (1 - nearest / threatRadius);
      }
      if (cost >= bestCost) continue;
      best = lane;
      bestCost = cost;
    }
    return best;
  },

  allocate(sim) {
    for (const side of this.sides) {
      const team = sim.units.filter(u => u.side === side);
      if (team.every(u => u.canyonRole)) continue;
      // 先留偷旗和护送治疗名额，再按专精岗位适配、速度和承伤能力分配剩余位置。
      const attackRank = unit => unit.speed + 5 * sim.specRoleFit(unit, 'attack');
      const guardRank = unit => unit.maxHp + 6 * (sim.specRoleFit(unit, 'guard') - 0.5 * sim.specRoleFit(unit, 'intercept'));
      const attackersFirst = team.slice().sort((a, b) => attackRank(b) - attackRank(a) || a.id - b.id);
      /* 扛旗软梯队（MAP_SPEC_RULES.canyon.flagPriority）：
         主力（复仇/熊德）必进攻击组当旗手核心 → 潜行偷旗位（贼×2）
         → 浩劫DH → 法师 → 其余按 attackRank。软梯队=凑满主力+贼+DH+
         法师一队攻旗（配 1 护送治疗）；法师冰环/闪现有保命，可临时持旗。 */
      const prio = (typeof MAP_SPEC_RULES !== 'undefined'
        ? (MAP_SPEC_RULES.canyon || {}) : {}).flagPriority || {};
      const attackers = attackersFirst.filter(u => (prio.main || []).indexOf(u.cls) >= 0).slice(0, 2);
      const healers = attackersFirst.filter(unit => sim.isHealer(unit));
      const stealthers = attackersFirst.filter(unit => sim.stealthOf(unit) && !attackers.includes(unit));
      attackers.push(...stealthers.slice(0, 2));
      const others = attackersFirst.filter(unit => !attackers.includes(unit) && !healers.includes(unit));
      for (const tier of [prio.second, prio.third]) {
        for (const unit of attackersFirst) {
          if (attackers.length >= 4) break;
          if (tier && tier.indexOf(unit.cls) >= 0 && !attackers.includes(unit)
              && !healers.includes(unit)) attackers.push(unit);
        }
      }
      const support = healers.find(u => !attackers.includes(u));
      if (support) attackers.push(support);
      while (attackers.length < 5) {
        const next = others.find(u => !attackers.includes(u))
          || healers.find(u => !attackers.includes(u));
        if (!next) break;
        attackers.push(next);
      }
      const defenders = team.filter(u => !attackers.includes(u))
        .sort((a, b) => guardRank(b) - guardRank(a) || a.id - b.id);
      const camp = headquarters[side];
      const [ridgeLane, flankLane] = [camp.ridge, camp.flank]
        .map(branch => routes.findIndex(route => route.includes(branch.at(-1))));
      const lanes = [ridgeLane, flankLane, 0, ridgeLane, 0];
      attackers.forEach((u, i) => {
        u.canyonRole = 'attack';
        u.canyonPriority = i;
        u.canyonLane = lanes[i];
      });
      defenders.forEach((u, i) => {
        u.canyonRole = i < 2 ? 'guard' : 'intercept';
        u.canyonLane = i < 2 ? i : i - 2;
      });
    }
  },

  /* 玩家/AI 指挥官命令覆盖：命令总线 active 时压过传统分工。
     旗手例外——送旗回家高于一切命令，绝不在敌阵里听指挥晃悠。
     命令语义映射：
       敌旗 + 突击/偷点/支援 → 夺旗（敌旗掉落直奔落点；己方已拿旗则贴身护送）
       己旗 + 防守           → 己旗被扛走=追击、掉落=回收、在营=守旗座（自动切换姿态）
       中场                  → 中场集结拦截
       旗座 / 撤退           → 回营守座 */
  /* 突击位动态选道：地图只有三条通路（隧道/山脊/侧翼），开局静态分道
     会让偷旗位撞进敌方重兵路线。按各路线上分布的可见敌人数量挑最空的
     走；每 4s 重估一次，且新路线必须至少比当前空 1 个人才换（防抖）。 */
  laneThreat(sim, side, lane) {
    const path = this.path(side, false, lane);
    let threat = 0;
    for (const u of sim.units) {
      if (u.dead || u.side === side || u.stealth) continue;
      for (const p of path) {
        if (dist(u.x, u.y, p.x, p.y) < 140 * canyonScale) { threat += 1; break; }
      }
    }
    return threat;
  },

  pickLane(sim, unit) {
    /* lane 越界兜底：canyonLane 由 allocate 按守备 10 人编制分配（可到 9），
       通路只有 3 条 —— 15v15 下玩家突击命令会带着 lane≥3 走到这里，
       routes[lane] 直接 undefined 崩局。clamp 到 0~2（与 order() 的
       midfield 兜底同一类问题）。 */
    const raw = unit.canyonLaneChoice != null ? unit.canyonLaneChoice : unit.canyonLane;
    const cur = raw != null ? Math.min(raw, 2) : null;
    if (unit.canyonLaneT != null && sim.t - unit.canyonLaneT < 4) return cur || 0;
    unit.canyonLaneT = sim.t;
    const threat = cur != null ? this.laneThreat(sim, unit.side, cur) : Infinity;
    let best = cur, bestT = threat;
    for (const lane of [0, 1, 2]) {
      const t = this.laneThreat(sim, unit.side, lane);
      if (t <= bestT - 1) { bestT = t; best = lane; }
    }
    unit.canyonLaneChoice = best || 0;
    return unit.canyonLaneChoice;
  },

  commandOverride(sim, unit) {
    if (!sim.orderActive || !sim.orderActive(unit)) return null;
    if (enemyFlagOf(sim, unit)) return null;
    const side = unit.side;
    const ef = sim.flags[this.other(side)], hf = sim.flags[side];
    const base = this.bases[side];
    const slot = unit.canyonLane || 0;
    const mid = midfield[slot] || midfield[0];
    const direction = headquarters[side].direction;
    const verb = unit.order.verb, node = unit.order.node;
    if (verb === 'retreat' || node === 'base') return { kind: 'guard', point: base };
    if (verb === 'regroup' || node === 'mid') {
      return { kind: 'intercept', point: { x: mid.x, y: mid.y - interceptOffset * direction } };
    }
    if (node === 'hf') {
      if (hf.status === 'dropped') return { kind: 'recover', point: hf, rush: true };
      if (hf.carrier) {
        return { kind: 'pursue', point: hf.carrier,
          rush: dist(unit.x, unit.y, hf.carrier.x, hf.carrier.y) > 190 };
      }
      return { kind: 'guard', point: base };
    }
    /* node === 'ef'：突击 / 偷点 / 支援 → 夺敌旗 */
    if (ef.carrier && ef.carrier.side === side) {
      const c = ef.carrier;
      const point = escortPoint(c, (unit.id % 3 - 1) * 15, (unit.id % 2 ? 22 : -22) * direction);
      return { kind: 'escort', point, rush: distance(unit, c) > 126 };
    }
    if (ef.status === 'dropped') return { kind: 'attack', point: ef, rush: true };
    return { kind: 'attack', point: this.routePoint(unit, false, this.pickLane(sim, unit)), rush: false };
  },

  order(sim, unit) {
    const cmd = this.commandOverride(sim, unit);
    if (cmd) {
      unit.canyonCmd = unit.order ? unit.order.id : null;
      return cmd;
    }
    unit.canyonCmd = null;
    const side = unit.side;
    const home = sim.flags[side];
    const enemyFlag = sim.flags[this.other(side)];
    const direction = headquarters[side].direction;
    const slot = unit.canyonLane || 0;
    /* lane 越界兜底：守备组 lane 按 10 人编制设计，人数一旦超编 lane 可能超出
       midfield 范围，裸取 midfield[slot] 会直接崩。 */
    const mid = () => midfield[slot] || midfield[0];
    const intercept = { x: mid().x, y: mid().y - interceptOffset * direction };
    /* 优势判断：可用人数差 ≥2 才算明确的优/劣。
       劣势收缩防守（突击组压回中场，不强行进攻）；优势全军压上冲旗。 */
    const alive = s => sim.units.filter(u => !u.dead && u.side === s).length;
    const ours = alive(side), theirs = alive(this.other(side));
    const outnumbered = ours + 3 <= theirs;
    const advantage = theirs + 2 <= ours;
    if (enemyFlag.carrier === unit) {
      const base = this.bases[side];
      const wait = home.status !== 'home';
      const point = this.routePoint(unit, true, unit.canyonReturnLane);
      const inside = point === base && onSameFloor(unit, base) && distance(unit, base) < 77 * canyonScale;
      const destination = wait && inside ? headquarters[side].holding : point;
      return { kind: wait && inside ? 'wait' : 'return', point: destination, rush: !wait || !inside };
    }

    if (unit.canyonRole === 'attack') {
      if (enemyFlag.carrier) {
        const carrier = enemyFlag.carrier;
        // 持旗者已安全回营仍无法交旗时，拆出先遣队取回己旗。
        const relief = unit.canyonPriority < 3 && home.status !== 'home'
          && sim.t >= enemyFlag.pickedAt + 20
          && distance(carrier, this.bases[side]) < 157 * canyonScale;
        if (relief && home.status === 'dropped') return { kind: 'recover', point: home, rush: true };
        if (relief && home.carrier) {
          const acrossField = (home.carrier.y - unit.y) * direction > 400 * canyonScale;
          const point = acrossField ? this.routePoint(unit, false, slot) : home.carrier;
          return { kind: 'pursue', point, rush: dist(unit.x, unit.y, home.carrier.x, home.carrier.y) > 190 };
        }
        unit.canyonJourney = null;
        const point = escortPoint(carrier, (unit.canyonPriority - 2) * 15,
          (unit.canyonPriority % 2 ? 22 : -22) * direction);
        return { kind: 'escort', point, rush: dist(unit.x, unit.y, point.x, point.y) > 126 };
      }
      const runner = !sim.units.some(u => !u.dead && u.side === side
        && u.canyonRole === 'attack' && u.canyonPriority < unit.canyonPriority);
      /* 劣势收缩：压后沿的突击成员改守中场；先锋（潜行偷旗位）仍伺机拿旗。
         优势压上：全军 rush 直奔敌旗。 */
      if (enemyFlag.status !== 'dropped' && enemyFlag.status !== 'carried'
          && outnumbered && unit.canyonPriority >= 1) {
        return { kind: 'intercept', point: intercept };
      }
      const point = enemyFlag.status === 'dropped' ? enemyFlag
        : this.routePoint(unit, false, this.pickLane(sim, unit));
      return { kind: 'attack', point, rush: runner || advantage };
    }

    if (unit.canyonRole !== 'guard') {
      if (home.carrier) return {
        kind: 'pursue', point: home.carrier,
        rush: dist(unit.x, unit.y, home.carrier.x, home.carrier.y) > 190,
      };
      if (home.status === 'dropped') return { kind: 'recover', point: home, rush: true };
      return { kind: 'intercept', point: intercept };
    }
    if (home.status === 'dropped' && dist(unit.x, unit.y, home.x, home.y) < 260 * canyonScale) {
      return { kind: 'recover', point: home, rush: true };
    }
    /* 2 号哨位平时站楼上观察哨，但敌方压到旗座附近（或己旗被扛走）时
       必须下楼参战 —— 否则楼下开战他永远在楼上发呆（守旗 pickEnemy
       只认岗位附近的同层敌人）。 */
    const enemyNearBase = sim.units.some(u => !u.dead && u.side !== side
      && dist(u.x, u.y, home.x, home.y) < baseDefenseRadius) || home.carrier;
    const point = enemyNearBase ? home
      : slot ? headquarters[side].lookouts[0] : headquarters[side].guard;
    return { kind: 'guard', point };
  },

  /* 待命支援目标：治疗优先抬受伤队友，其余增援交火中的友军。
     守旗位在敌方压旗座/己旗被扛走时不离开（守旗高于支援）。 */
  supportPoint(sim, unit, order) {
    const home = sim.flags[unit.side];
    if (order.kind === 'guard') {
      const pressed = sim.units.some(u => !u.dead && u.side !== unit.side
        && dist(u.x, u.y, home.x, home.y) < baseDefenseRadius) || home.carrier;
      if (pressed) return null;
    }
    const healer = sim.isHealer(unit);
    let best = null, bestD = Infinity;
    for (const o of sim.units) {
      if (o.dead || o.side !== unit.side || o.id === unit.id) continue;
      if (healer) {
        if (o.hp / o.maxHp >= 0.85) continue;
      } else {
        if (!o.tgt || o.tgt.dead || o.tgt.side === o.side) continue;
        if (dist(o.x, o.y, o.tgt.x, o.tgt.y) > 260) continue;
      }
      const d = dist(unit.x, unit.y, o.x, o.y);
      if (d > 520 || d >= bestD) continue;
      bestD = d; best = o;
    }
    if (!best) return null;
    return { x: best.x, y: best.y, floor: best.floor };
  },

  pickEnemy(sim, unit, order) {
    if (sim.t < (unit.tauntT || 0)) {
      const target = sim.unitById(unit.tauntBy);
      if (target && !target.dead && sim.canHit(unit, target) && dist(unit.x, unit.y, target.x, target.y) < 420) return target;
    }
    if (order.rush) return null;

    /* 受令行军纪律：还没到命令目标点（>90px）时不恋战 ——
       接敌半径缩到贴脸挡路（约 60px），否则受令单位一路 200 码内
       见谁打谁，走两步打十秒，半张地图 30 秒都走不完，
       玩家观感就是「团队框架指挥不动」。到场后恢复正常接战。 */
    const marching = sim.orderActive(unit)
      && order.point && dist(unit.x, unit.y, order.point.x, order.point.y) > 90;
    const marchReach = Math.max(unit.range + 10, 60);

    const carrier = sim.flags[unit.side].carrier;
    /* 旗手不主动接战（战歌规则）：只有贴脸威胁（110 码内）才允许还手，
       其余精力全部留给赶路和脱身。 */
    const carrying = enemyFlagOf(sim, unit);
    let best = null, bestScore = Infinity;
    /* 击杀顺序表（治疗>远程>近战>坦克）+ 集火：档位惩罚 180/档，
       集火 140 只在同档内压距离，永远不跨档；20% 血以下补刀压过档位。 */
    const focus = sim.focusTargetOf(unit.side);
    for (const target of sim.units) {
      if (target.dead || target.side === unit.side || sim.t < (target.feignT || 0)) continue;
      const distance = dist(unit.x, unit.y, target.x, target.y);
      const priority = target === carrier;
      /* 冰法『control』骚扰纪律：坐下吃喝的敌人是合法追击目标——
         贴进 FOOD_SAFE_R(130) 他就得起身，别让他白吃 40% 血。
         其他职业维持原有接战半径。 */
      /* SPEC_AI 是 data.js 的 var（浏览器全局）。canyon 是 ESM 模块，
         Node 下读不到 —— 不加 typeof 守卫，吃兵骚扰分支会在 Node 测试里
         直接 ReferenceError。 */
      const eating = sim.t < (target.foodT || 0);
      const reach = carrying ? 110 : marching ? marchReach : priority ? 200
        : eating && ((typeof SPEC_AI === 'object' && SPEC_AI) || {})[unit.cls]?.combat === 'control' ? 320 : unit.range + 48;
      if (distance > reach || (order.kind === 'guard'
          && (!onSameFloor(order.point, target) || dist(order.point.x, order.point.y, target.x, target.y) > guardRadius))) continue;
      if (sim.isHidden(target, unit) || !sim.canHit(unit, target)) continue;
      if (priority) return target;
      const score = sim.targetScore(unit, target, distance, focus);
      if (score >= bestScore) continue;
      best = target;
      bestScore = score;
    }
    return best;
  },
};

export { Canyon };

export function createCanyonRules(profile) {
  const wotlk = profile === 'wotlk';
  return {
    battlefield: 'canyon',
    field: FIELD,
    /* 峡谷支持玩家指挥（敌旗/己旗/中场/旗座动态词表）；远端 sim 默认 false，必须显式开 */
    supportsPlayerCommand: true,
    defaultTarget: Canyon.target,
    defaultTime: wotlk ? 25 * 60 : Canyon.time,
    flagReturnTime: wotlk ? 10 : Canyon.returnTime,
    flagRespawnTime: wotlk ? 23 : 0,
    defaultRespawn: 8,
    firstRespawn: 4,
    groundAt,
    elevationAt,
    sight,

    startingScore() { return 0; },
    home(side) { return Canyon.bases[side]; },
    spawnPoint(unit) {
      const camp = headquarters[unit.side];
      return unit.dead ? camp.grave : camp.start;
    },

    resetObjectives() {
      this.nodes = [];
      this.flags = Canyon.createFlags();
      this.canyonBuffs = canyonBuffs.map(buff => ({ ...buff, readyAt: 0 }));
      this.flagEvents = [];
      this.respawnPulse = { p: -Infinity, e: -Infinity };
    },

    onSpawn(unit, point) {
      unit.floor = point.floor;
      unit.ramp = null;
      unit.transit = null;
      unit.route = null;
      unit.canyonJourney = null;
      unit.canyonOrder = null;
      unit.canyonGoal = null;
      unit.riseUntil = 0;
      unit.face = unit.side === 'p' ? 1 : -1;
    },

    onRespawn(unit) {
      this.respawnPulse[unit.side] = this.t;
      unit.riseUntil = this.t + 0.3;
    },
    onDeath(unit) { Canyon.drop(this, unit); },
    afterProjectiles() { Canyon.updateFlags(this); },
    updateBattlefieldSupplies() {
      for (const buff of this.canyonBuffs) {
        if (this.t < buff.readyAt) continue;
        const unit = this.units.find(candidate => !candidate.dead && distance(candidate, buff) <= 12
          && this.canAffect(candidate, buff));
        if (!unit) continue;
        buff.readyAt = this.t + buffRespawn;
        unit[buffTimers[buff.kind]] = this.t + buffDuration;
        unit.buffKind = buff.kind;
        unit.buffColor = buff.color;
      }
    },
    carriesObjective(unit) { return this.flags[Canyon.other(unit.side)].carrier === unit; },
    battlefieldAllowsAlternateTarget(unit, primary, target) {
      const goal = unit.canyonGoal;
      if (this.orderActive(unit) && goal && distance(unit, goal) > 90) return false;
      if (unit.canyonOrder === 'pursue' || unit.canyonOrder === 'recover' || unit.canyonOrder === 'return') return false;
      return unit.canyonOrder !== 'guard' || !goal || (onSameFloor(goal, target) && distance(goal, target) <= guardRadius);
    },
    canMountAt,
    allocate() { Canyon.allocate(this); },
    objectiveTaskText(unit) { return Canyon.orderNames[unit.canyonOrder] || '就位'; },

    mapPosition(point) { return { floor: point.floor, ramp: point.ramp }; },

    distanceBetween(a, b) { return this.canAffect(a, b) ? distance(a, b) : Infinity; },

    canAffect(a, b) {
      if (!onSameFloor(a, b)) return false;
      return sight(a.x, a.y, elevationAt(a.x, a.y, a) + 12,
        b.x, b.y, elevationAt(b.x, b.y, b) + 12);
    },

    canHit(a, b) {
      if (!onSameFloor(a, b)) return false;
      const from = elevationAt(a.x, a.y, a), to = elevationAt(b.x, b.y, b);
      if (a.role && a.role !== 'ranged' && Math.abs(from - to) > 14) return false;
      return sight(a.x, a.y, from + 12, b.x, b.y, to + 12);
    },

    projectileSight(shot, target) {
      return onSameFloor(shot.origin, target) && sight(shot.originX, shot.originY, shot.originHeight,
        target.x, target.y, elevationAt(target.x, target.y, target) + 12);
    },

    act(unit, dt) {
      if (this.t < unit.riseUntil) return;
      if (unit.transit) {
        if (unit.mounted) this.prepareMount(unit, distance(unit, unit.transit.to));
        this.advance(unit, unit.transit.to, dt, 1);
        return;
      }
      const order = Canyon.order(this, unit);
      unit.canyonOrder = order.kind;
      unit.canyonGoal = order.point;
      const target = Canyon.pickEnemy(this, unit, order);
      unit.tgt = target;
      if (target) this.dismount(unit);
      const carrying = this.carriesObjective(unit);
      /* 受令行军纪律：还没到命令目标点时不停下来奶别人（保命技能保留），
         否则治疗职业一路捡伤员，队伍永远到不了集合点 */
      const marching = this.orderActive(unit)
        && distance(unit, order.point) > 90;
      if (unit.cd <= 0) {
        const threat = target || (carrying && this.foeNearby(unit, 125));
        if (threat && this.trySurvival(unit, threat, distance(unit, threat))) return;
        if (!carrying && !marching
            && !this.healerKiteOrHeal(unit, dt) && this.castHeal(unit)) return;
      }
      if (target) return this.fightUnit(unit, target, dt);
      if (onSameFloor(unit, order.point) && distance(unit, order.point) < 0.65) {
        unit.state = 'hold';
        /* 待命支援：岗位没敌人时不空站发呆 —— 治疗走向受伤队友，
           其余职业增援 520 码内的友军交火（到场即由接战逻辑接管）。 */
        const assist = Canyon.supportPoint(this, unit, order);
        if (assist) { unit.state = 'move'; this.goTo(unit, assist, dt, 1); }
        return;
      }
      unit.state = 'move';
      if (order.kind !== 'pursue' && !carrying && this.prepareMount(unit, Canyon.remainingDistance(unit, order.point))) return;
      this.goTo(unit, order.point, dt, 1);
    },

    chase(unit, target, distanceToTarget, dt) { this.goTo(unit, target, dt, 1); },
    moveTo(unit, x, y, dt, multiplier, noNav, goal) {
      this.goTo(unit, goal || { x, y, floor: unit.floor }, dt, multiplier);
    },

    moveControlled(unit, dx, dy, dt) {
      const reach = this.movementSpeed(unit) * dt;
      if (!unit.ramp && this.control?.unit === unit && this.controlJumpActive(this.control)) {
        for (const jump of controlJumps) {
          const { a, b, width } = jump;
          if (!onSameFloor(unit, a) || Math.abs(unit.y - a.y) > reach + 4
              || Math.abs(unit.x - a.x) > width / 2 || Math.sign(b.y - a.y) * dy < 0.45) continue;
          const launch = { ...a, x: unit.x }, land = { ...b, x: unit.x };
          if (!canWalk(unit, launch)) continue;
          this.dismount(unit);
          unit.y = launch.y;
          unit.ramp = { ...jump, a: launch, b: land };
          unit.transit = { to: land, committed: true };
          return this.advance(unit, land, dt, 1);
        }
      }
      if (!unit.ramp) {
        for (const ramp of outerRamps) {
          const { a, b, width } = ramp;
          const [from, to] = unit.floor === a.floor ? [a, b] : [b, a];
          if (!onSameFloor(unit, from) || Math.abs(unit.y - from.y) > reach + 3
              || Math.abs(unit.x - from.x) > width / 2 - 5 || Math.sign(to.y - from.y) * dy < 0.45
              || !canWalk(unit, { ...from, x: unit.x })) continue;
          unit.y = from.y;
          unit.ramp = ramp;
          break;
        }
      }
      if (unit.ramp?.outer) {
        const { a, b, width } = unit.ramp;
        unit.x = clamp(unit.x + dx * reach, a.x - width / 2 + 5, a.x + width / 2 - 5);
        if (!dy) return;
        const end = dy * (b.y - a.y) > 0 ? b : a;
        const to = { ...end, x: unit.x };
        if (unit.y === to.y) {
          unit.floor = to.floor;
          unit.ramp = unit.transit = null;
        } else {
          unit.transit = { to };
          this.advance(unit, to, dt * Math.abs(dy), 1);
        }
        return;
      }
      this.walkControlledLayer(unit, dx, dy, dt, controlLinks, canWalk, to => ({ to }));
    },

    moveAway(unit, dx, dy, dt, kite) {
      const length = Math.hypot(dx, dy) || 1;
      const ux = -dx / length, uy = -dy / length;   // 「远离敌人」的单位向量
      /* 全向逃逸扫描（与阿拉希 moveAway 同思路）：直退 → 斜后 → 横移 →
         斜前绕行，按「沿该方向能连续走通的距离」打分选最优，再不行才站住。
         只认 5 个固定角度会在墙角/断崖边全挡住，把风筝单位钉死在原地。 */
      const ANG = [0, 0.42, -0.42, 0.84, -0.84, 1.26, -1.26, 1.72, -1.72, 2.2, -2.2, 2.6, -2.6];
      let best = null, bs = -1e9;
      for (const turn of ANG) {
        const ca = Math.cos(turn), sa = Math.sin(turn);
        const vx = ux * ca - uy * sa, vy = ux * sa + uy * ca;
        let run = 0, px0 = unit.x, py0 = unit.y;
        for (let s = 10; s <= 60; s += 10) {
          const target = { x: clamp(px0 + vx * 10, 26, FIELD.w - 26),
            y: clamp(py0 + vy * 10, 26, FIELD.h - 26), floor: unit.floor };
          if (!canWalk(unit, target) || (target.x === px0 && target.y === py0)) break;
          run += 10; px0 = target.x; py0 = target.y;
        }
        /* 打分：能跑的距离优先，同距离偏向更背对敌人的方向 */
        const score = run - Math.abs(turn) * 4;
        if (run > 0 && score > bs) { bs = score; best = { vx, vy, run }; }
      }
      if (!best) return;
      const step = 40;
      const target = { x: clamp(unit.x + best.vx * step, 26, FIELD.w - 26),
        y: clamp(unit.y + best.vy * step, 26, FIELD.h - 26), floor: unit.floor };
      if (!canWalk(unit, target)) return;
      /* control 风格（冰法）：后撤 1.25 倍速 —— sim 侧给单位打 controlKiter
         标记。基础移速 42px/s 下 1.15 只有 ~6px/s 相对速度，撑不过
         panic 的 stalled 判定；1.25 + control 专属 stall 宽容（4px/1.1s）
         让上坡也不误判。1.30 实测战士近身占有率掉到 14%，偏强。 */
      this.advance(unit, target, dt, unit.controlKiter ? 1.25 : 0.80 + 0.18 * kite);
      unit.face = dx >= 0 ? 1 : -1;
    },

    goTo(unit, goal, dt, multiplier = 1) {
      if (unit.transit) return this.advance(unit, unit.transit.to, dt, multiplier);
      if (canWalk(unit, goal)) {
        unit.route = null;
        return this.advance(unit, goal, dt, multiplier);
      }
      let route = unit.route;
      if (!route || route.floor !== goal.floor || distance(route.goal, goal) > 20
          || (this.t - route.time > 0.8 && !route.points.length)) {
        route = { time: this.t, goal: { x: goal.x, y: goal.y }, floor: goal.floor,
          points: routeBetween(unit, goal), previous: null, next: 0 };
        unit.route = route;
      }
      while (route.next < route.points.length) {
        const next = route.points[route.next];
        if (!onSameFloor(unit, next) || distance(unit, next) > 0.65) break;
        route.previous = next;
        route.next++;
      }
      const next = route.points[route.next];
      if (!next) return;
      if (!onSameFloor(unit, next)) {
        const ramp = findLink(route.previous, next);
        if (!ramp) { unit.route = null; return; }
        unit.ramp = ramp;
        unit.transit = { to: next, committed: ramp.jump };
      } else if (!canWalk(unit, next)) {
        unit.route = null;
        return;
      }
      this.advance(unit, next, dt, multiplier);
    },

    advance(unit, goal, dt, multiplier) {
      const dx = goal.x - unit.x, dy = goal.y - unit.y;
      const length = Math.hypot(dx, dy);
      if (dt <= 0 || (length < 0.01 && !unit.transit)) return;
      let speed = this.movementSpeed(unit, unit.speed || 260) * multiplier;
      // A transit still needs to commit its destination floor inside the position tolerance.
      let fraction = 1;
      if (length >= 0.01) {
        const sample = Math.min(8, length);
        const ahead = sample / length;
        const current = elevationAt(unit.x, unit.y, unit);
        const rise = elevationAt(unit.x + dx * ahead, unit.y + dy * ahead, unit) - current;
        speed *= clamp(1 - rise / sample * 0.55, 0.48, 1.12);
        fraction = Math.min(1, speed * dt / length);
      }
      const next = { x: unit.x + dx * fraction, y: unit.y + dy * fraction, floor: unit.floor };
      if (!unit.transit && !canWalk(unit, next)) {
        const x = unit.x, y = unit.y;
        this.displace(unit, next.x, next.y);
        if (unit.x === x && unit.y === y) return;
      } else {
        unit.x = next.x; unit.y = next.y;
      }
      unit.tryMove = unit.moving = true;
      unit.face = dx >= 0 ? 1 : -1;
      unit.walk = (unit.walk || 0) + dt * speed / 24;
      if (unit.transit && fraction === 1) {
        unit.floor = goal.floor;
        unit.transit = unit.ramp = null;
      }
      if (unit.mounted && !this.canMountAt(unit)) this.dismount(unit);
    },

    displace(unit, x, y) {
      if (unit.ramp) return;
      const dx = x - unit.x, dy = y - unit.y;
      const segments = Math.ceil(Math.hypot(dx, dy) / 4);
      let last = unit;
      for (let i = 1; i <= segments; i++) {
        const point = { x: unit.x + dx * i / segments, y: unit.y + dy * i / segments, floor: unit.floor };
        if (!canWalk(unit, point)) break;
        last = point;
      }
      unit.x = last.x;
      unit.y = last.y;
    },

    movePet(pet, anchor, x, y, dt) {
      if (onSameFloor(pet, anchor) && canWalk(pet, { x, y, floor: pet.floor })) {
        pet.x = x;
        pet.y = y;
      } else {
        this.goTo(pet, anchor, dt, 1);
      }
    },

    /* ---------------- 指挥官玩法接入：命令目标词表 ----------------
       目标是动态实体：敌旗/己旗坐标每次实时解析（旗会移动、会掉落）。
       id：ef=敌旗 hf=己旗 mid=中场 base=旗座 */
    commandTargets() {
      const ef = this.flags[Canyon.other('p')], hf = this.flags.p;
      const mid = midfield[0];
      const base = Canyon.bases.p;
      return [
        { id: 'ef', name: '敌旗', x: ef.x, y: ef.y, r: 30 },
        { id: 'hf', name: '己旗', x: hf.x, y: hf.y, r: 30 },
        { id: 'mid', name: '中场', x: mid.x, y: mid.y, r: 60 },
        { id: 'base', name: '旗座', x: base.x, y: base.y, r: 44 },
      ];
    },

    commandNodeAliases() {
      return [
        { id: 'ef', aliases: ['敌旗', '夺旗', '抢旗', '偷旗', 'ef'] },
        { id: 'hf', aliases: ['己旗', '我方旗', '守旗位', 'hf'] },
        { id: 'mid', aliases: ['中场', 'mid'] },
        { id: 'base', aliases: ['旗座', '回营', '基地', 'base'] },
      ];
    },

    defaultCommandVerb(node) {
      return node === 'hf' || node === 'base' ? 'defend' : 'assault';
    },

    /* 遵从率采样：命令覆盖生效中即算遵从（canyonCmd = 命令 id） */
    orderObeyHit(u, o) {
      return u.canyonCmd === o.id;
    },

    /* 达成判定：夺旗命令在己方把敌旗扛起来的一刻即达成；防守守到期满 */
    orderAchieved(o) {
      if (o.node !== 'ef' || o.verb === 'defend') return null;
      const ef = this.flags[Canyon.other(o.side)];
      if (ef.carrier && ef.carrier.side === o.side) return '敌旗到手';
      return null;
    },

    playerHelp() {
      return '格式：谁 + 干什么 + 去哪 ｜ 例「3人 突击 敌旗」「勇猛 防守 己旗」'
        + '「治疗 支援 敌旗」「全员 集结 中场」「3人 撤回 旗座」'
        + ' ｜ 目标：敌旗/己旗/中场/旗座'
        + ' ｜ 动词：突击/防守/偷点/支援/集结/撤退'
        + ' ｜ 选人：N人/全员/性格名/近战·远程·治疗/一队·二队·三队/#序号';
    },

    /* ---------------- AI 指挥官（峡谷 · 老兵）----------------
       慢思考 5.5~8s，挑时机不抢方向盘：传统分工仍是主力，
       指挥官只在「己旗危机 / 旗手护送 / 夺旗窗口 / 末盘赌旗」时介入。 */
    commanderThink(side) {
      const foe = Canyon.other(side);
      const mine = this.units.filter(u => !u.dead && u.side === side);
      if (!mine.length) return;
      this.commanderFocus(side);   // 集火指令：冲锋/拉拽目标按击杀顺序表选点
      const ef = this.flags[foe], hf = this.flags[side];
      const ours = mine.length;
      const theirs = this.units.filter(u => !u.dead && u.side === foe).length;
      const lead = this.score[side] - this.score[foe];
      const left = this.timeLimit - this.t;
      if (this.t < 9) {
        this.finishThink(side, '开局传统分工：先锋寻机拿旗，主力控中场', 'ef', 'assault',
          '开局阵型，先分兵', null);
        return;
      }
      /* 1) 末盘落后：全员赌旗 */
      if (left < 40 && lead < 0) {
        const pick = this.pickOrderUnits(side, 'ef', ours, 'assault');
        if (pick.length) {
          const o = this.enqueueOrder({ side, verb: 'assault', node: 'ef',
            units: pick.map(u => u.id), life: Math.max(12, Math.min(35, left)), delay: 0.8,
            reason: '末盘落后 ' + Math.round(-lead) + ' 分，全员夺旗' });
          this.finishThink(side, '全员夺旗', 'ef', 'assault',
            '落后 ' + Math.round(-lead) + ' 分，只剩 ' + Math.round(left) + ' 秒', o);
          return;
        }
      }
      /* 2) 己旗危机：被扛走=追击、掉落=回收（defend/hf 覆盖自动切姿态） */
      if (hf.carrier || hf.status === 'dropped') {
        const want = Math.min(3, Math.max(2, theirs - ours + 2));
        const pick = this.pickOrderUnits(side, 'hf', want, 'defend');
        if (pick.length) {
          const o = this.maintainOrder({ side, verb: 'defend', node: 'hf',
            units: pick.map(u => u.id), life: 16, delay: 1.0,
            reason: hf.carrier ? '己旗被扛走，追击旗手' : '己旗掉落，立即回收' }, want);
          this.finishThink(side, hf.carrier ? '追击敌旗手' : '回收己旗', 'hf', 'defend',
            hf.carrier ? '己旗在敌方手里，需要拦截' : '己旗掉落，就近回收', o);
          return;
        }
      }
      /* 3) 我方旗手护送：抽 1 名治疗贴身保 */
      if (ef.carrier && ef.carrier.side === side) {
        const healer = this.units.find(u => !u.dead && u.side === side
          && this.isHealer && this.isHealer(u) && !this.orderActive(u));
        if (healer) {
          const o = this.enqueueOrder({ side, verb: 'support', node: 'ef',
            units: [healer.id], life: 25, delay: 0.6, reason: '护送旗手回营' });
          this.finishThink(side, '护送旗手回营', 'ef', 'support',
            '旗手扛旗推进，治疗贴身保', o);
          return;
        }
      }
      /* 4) 夺旗窗口：敌复活前减员 / 敌旗掉落 / 兵力不劣 */
      const foeRespawnIn = Math.max(0, this.respawnPulse[foe] + this.respawnEvery - this.t);
      const timing = foeRespawnIn > 0 && foeRespawnIn < 6;
      const dropped = ef.status === 'dropped';
      const soft = !ef.carrier && ours >= theirs;
      if (timing || dropped || soft || lead < -1) {
        const want = Math.min(4, Math.max(2, Math.round(ours * 0.35)));
        const pick = this.pickOrderUnits(side, 'ef', want, 'assault');
        if (pick.length) {
          const why = (timing ? '距敌复活 ' + Math.round(foeRespawnIn) + ' 秒、' : '')
            + (dropped ? '敌旗掉落、' : '') + '兵力 ' + ours + ':' + theirs;
          const o = this.maintainOrder({ side, verb: 'assault', node: 'ef',
            units: pick.map(u => u.id), life: 18, reason: why }, want);
          this.finishThink(side, dropped ? '抢夺掉落的敌旗' : '集中夺旗', 'ef', 'assault', why, o);
          return;
        }
      }
      /* 5) 没有窗口：交还传统分工 */
      this.finishThink(side, '稳住阵线，由战场分工自行推进', 'mid', 'hold',
        '无明显机会窗口，不占用机动兵力', null);
      /* 6) 态势简报：每 15 秒一条 */
      if (!this._briefT) this._briefT = {};
      if (this.t - (this._briefT[side] || -99) >= 15) {
        this._briefT[side] = this.t;
        const flagText = f => f.carrier
          ? (f.carrier.side === side ? '我方扛着' : '被对方扛走')
          : f.status === 'home' ? '在营' : f.status === 'resetting' ? '等待重刷' : '掉落';
        this.pushReport('brief', '态势：比分 ' + this.score[side] + ':' + this.score[foe]
          + ' · 己旗' + flagText(hf) + ' · 敌旗' + flagText(ef)
          + ' · 存活 ' + ours + ':' + theirs, { source: 'ai_commander', phase: 'brief' });
      }
    },
  };
}
