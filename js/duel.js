/* 插旗决斗 · 规则层。
   WoW 决斗语义：
     - 1v1，中央插旗，无旗无矿车无比分——胜负只有三种：击杀 / 出圈判负 / 超时按血量裁决。
     - 决斗大圈（duel-map 的 duelRing，50 码）内决斗；任一方出圈立即开始 5 秒读秒，
       回圈清零，读秒归零判负（reason 'ring'）。
     - AI 决斗者圈感：追击目标夹在圈内（不主动出圈送死）；
       风筝后撤沿圈沿切线滑动（不出圈拉扯，也不出盘）。
     - 玩家自由走（允许出圈——读秒惩罚就是代价），但出不了场地盘（碗沿）。
   战斗/技能/施法全部复用 sim 本体原语（fightUnit/trySurvival/castHeal/…），
   规则层只补：平地导航（advance/goTo/moveTo/chase/moveAway）、
   圈判定（judgeRing）、终局（checkEnd）、坐骑禁用。 */

import {
  duelField, spawns, groundAt, elevationAt, sight, canWalk,
  duelRing, ringCountdown, ringOvershoot, clampToArena,
  arenaCenter, arenaRadius, distFromCenter,
} from './duel-map.js';

const TEAM_NAMES = { p: '蓝方', e: '红方' };

/* CLASSES 是 sim 打包脚本里的 var（浏览器全局），ESM 模块读不到——
   由 duel-mode.js 构建打包时传入 */
export function createDuelRules(CLASSES) {
  CLASSES = CLASSES || {};
  return {
    battlefield: 'duel',
    field: duelField,
    /* 1v1 无指挥词表；以身入局走 takeControl，不靠命令总线 */
    supportsPlayerCommand: false,
    defaultTarget: 1,
    defaultTime: 300,
    defaultRespawn: 9999,   // 决斗无复活：死了就结算
    firstRespawn: 9999,

    groundAt, elevationAt, sight,

    startingScore() { return 0; },
    home(side) { return spawns[side]; },
    spawnPoint(unit) { return spawns[unit.side]; },

    resetObjectives() {
      /* 出圈读秒：side → 累计秒。>0 表示正在读秒 */
      this.ringT = { p: 0, e: 0 };
      this.ringOut = { p: false, e: false };
      this.noResurrect = true;   // 决斗亡者不复活（标记给 UI/统计）
      /* 决斗无据点，但 sim 的 nearFlag/图腾摆放等通用件会迭代 this.nodes
         （阿拉希/峡谷在各自 resetObjectives 里建）——给空数组兜底 */
      this.nodes = [];
      this.flags = { p: null, e: null };
    },

    onSpawn(unit) {
      unit.face = unit.side === 'p' ? 1 : -1;
      unit.riseUntil = 0;
      unit.floor = 0;
      unit.transit = null;
      unit.ramp = null;
      unit.route = null;
    },
    onRespawn() {},
    onDeath(unit) {
      this.pushEvent(TEAM_NAMES[unit.side] + ' ' + (CLASSES[unit.cls] || {}).name + ' 倒下，决斗结束');
    },

    afterProjectiles() {},

    /* 每帧：出圈判定 + 读秒 + 判负（挂在物资钩子上，step 每帧必调） */
    updateBattlefieldSupplies(dt) {
      if (this.over) return;
      for (const side of ['p', 'e']) {
        const champ = this.units.find(u => u.side === side && !u.dead);
        if (!champ) continue;                       // 已倒下：交给 checkEnd
        const out = ringOvershoot(champ) > 0;
        if (out && !this.ringOut[side]) {
          this.pushEvent(TEAM_NAMES[side] + '出圈！' + ringCountdown + ' 秒内未回圈判负');
        } else if (!out && this.ringOut[side]) {
          this.pushEvent(TEAM_NAMES[side] + '回到圈内，读秒清零');
        }
        this.ringOut[side] = out;
        if (out) {
          this.ringT[side] += dt;
          if (this.ringT[side] >= ringCountdown) {
            this.over = true;
            this.reason = 'ring';
            this.winner = side === 'p' ? 'e' : 'p';
            this.pushEvent(TEAM_NAMES[side] + '出圈超时，判负');
            return;
          }
        } else {
          this.ringT[side] = 0;
        }
      }
    },

    carriesObjective() { return false; },
    canMountAt() { return false; },   // 决斗不上坐骑
    allocate() {},                    // 无指挥分岗
    objectiveTaskText() { return '决斗'; },

    /* ---------- 平地导航（对齐 canyon 同名原语的契约） ---------- */

    advance(unit, goal, dt, multiplier = 1) {
      const dx = goal.x - unit.x, dy = goal.y - unit.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.01 || dt <= 0) return;
      const speed = this.movementSpeed(unit) * multiplier;
      const fraction = Math.min(1, speed * dt / length);
      let nx = unit.x + dx * fraction, ny = unit.y + dy * fraction;
      /* 硬边界：场地盘碗沿。圈沿（duelRing）不拦——出圈是合法行为，读秒惩罚 */
      const d = distFromCenter(nx, ny);
      if (d > arenaRadius) {
        const k = arenaRadius / d;
        nx = arenaCenter.x + (nx - arenaCenter.x) * k;
        ny = arenaCenter.y + (ny - arenaCenter.y) * k;
      }
      unit.x = nx; unit.y = ny;
      unit.tryMove = unit.moving = true;
      unit.face = dx >= 0 ? 1 : -1;
      unit.walk = (unit.walk || 0) + dt * speed / 24;
    },

    goTo(unit, goal, dt, multiplier = 1) {
      if (unit.transit) return this.advance(unit, unit.transit.to, dt, multiplier);
      this.advance(unit, canWalk(unit, goal) ? goal : clampToArena(goal), dt, multiplier);
    },

    moveTo(unit, x, y, dt, multiplier, noNav, goal) {
      this.goTo(unit, goal || { x, y, floor: unit.floor }, dt, multiplier);
    },

    /* 玩家摇杆：自由走，允许出圈（读秒是代价），只拦场地盘外 */
    moveControlled(unit, dx, dy, dt) {
      const reach = this.movementSpeed(unit) * dt;
      const step = { x: unit.x + dx * reach * 1.12, y: unit.y + dy * reach * 1.12, floor: unit.floor };
      this.advance(unit, step, dt, 1);
    },

    /* 追击：目标点夹在圈沿内 —— AI 不追出圈送死 */
    chase(unit, target, distanceToTarget, dt) {
      const d = distFromCenter(target.x, target.y);
      let goal = target;
      if (d > duelRing * 0.92) {
        const k = (duelRing * 0.92) / d;
        goal = { x: arenaCenter.x + (target.x - arenaCenter.x) * k,
          y: arenaCenter.y + (target.y - arenaCenter.y) * k, floor: unit.floor };
      }
      this.goTo(unit, goal, dt, 1);
    },

    /* 后撤：沿径向退；退向圈外时改切线滑（贴圈沿周旋，不出圈不出盘） */
    moveAway(unit, dx, dy, dt, kite) {
      const length = Math.hypot(dx, dy) || 1;
      const nx = -dx / length, ny = -dy / length;
      const ahead = this.movementSpeed(unit) * dt * (0.80 + 0.18 * kite);
      let gx = unit.x + nx * ahead * 6, gy = unit.y + ny * ahead * 6;
      if (distFromCenter(gx, gy) > duelRing * 0.90) {
        /* 切向：径向分量去掉，保留绕圈分量（顺时针，单位 id 定向防抖） */
        const sign = unit.id % 2 ? 1 : -1;
        gx = unit.x + -ny * sign * ahead * 6;
        gy = unit.y + nx * sign * ahead * 6;
        if (distFromCenter(gx, gy) > arenaRadius * 0.9) {
          gx = unit.x - nx * ahead * 6;
          gy = unit.y - ny * ahead * 6;
        }
      }
      this.goTo(unit, clampToArena({ x: gx, y: gy, floor: unit.floor }), dt, 1);
    },

    movePet(pet) {
      /* 决斗场小，宠物贴主人即可 */
      if (pet.anchor && !pet.anchor.dead) this.goTo(pet, pet.anchor, 0.016, 1);
    },

    /* ---------- 决斗 AI ---------- */

    act(unit, dt) {
      if (this.t < unit.riseUntil) return;
      const foe = this.units.find(o => o.side !== unit.side && !o.dead);
      if (!foe) { unit.state = 'idle'; unit.tgt = null; return; }
      unit.tgt = foe;
      const d = this.distanceBetween(unit, foe);
      if (unit.cd <= 0) {
        if (this.trySurvival(unit, foe, d)) return;
        if (!this.healerKiteOrHeal(unit, dt) && this.castHeal(unit)) return;
      }
      this.fightUnit(unit, foe, dt);
    },

    /* ---------- 终局 ---------- */

    checkEnd() {
      if (this.over) return;
      const p = this.units.find(u => u.side === 'p' && !u.dead);
      const e = this.units.find(u => u.side === 'e' && !u.dead);
      if (!p || !e) {
        this.over = true;
        this.reason = 'kill';
        this.winner = p ? 'p' : e ? 'e' : 'draw';
        return;
      }
      if (this.t >= this.timeLimit) {
        this.over = true;
        this.reason = 'time';
        const hpP = p.hp / p.maxHp, hpE = e.hp / e.maxHp;
        this.winner = Math.abs(hpP - hpE) < 0.02 ? 'draw' : hpP > hpE ? 'p' : 'e';
      }
    },
  };
}
