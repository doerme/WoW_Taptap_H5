import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Canyon, createCanyonRules } from '../canyon.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const api = new Function(scripts.join('\n') + `
  return { CLASSES, KILL_ORDER, KILL_TIERS, KILL_TIER_PENALTY, FOCUS_BONUS,
           FINISH_BONUS, killTierOf, createSimulation };
`);
const { CLASSES, KILL_ORDER, KILL_TIERS, KILL_TIER_PENALTY, FOCUS_BONUS,
        FINISH_BONUS, killTierOf, createSimulation } = api();

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function setup() {
  const rng = mulberry32(20261206);
  const sim = createSimulation(createCanyonRules());
  sim.reset({ commanderMode: 2 });
  return { sim, rng };
}

/* 造一个 p 方单位 + 一排 e 方靶子，返回 {sim, dps, tank, healer, ranged, melee} */
function duel() {
  const { sim } = setup();
  sim.t = 30;
  const dps = sim.add('p', 'melee', 'steady', null, 'warrior');
  const tank = sim.add('e', 'melee', 'steady', null, 'gdruid');
  const healer = sim.add('e', 'melee', 'steady', null, 'hpal');
  const ranged = sim.add('e', 'ranged', 'steady', null, 'firemage');
  const melee = sim.add('e', 'melee', 'steady', null, 'warrior');
  const x = 1000, y = 600;
  Object.assign(dps, { x, y, riseUntil: 0 });
  Object.assign(tank, { x: x + 26, y, riseUntil: 0 });
  Object.assign(healer, { x: x + 70, y: y + 6, riseUntil: 0 });
  Object.assign(ranged, { x: x + 40, y: y - 8, riseUntil: 0 });
  Object.assign(melee, { x: x + 30, y: y + 10, riseUntil: 0 });
  sim.canHit = () => true;
  sim.projectileSight = () => true;
  return { sim, dps, tank, healer, ranged, melee };
}

test('击杀顺序表：治疗/坦克显式点名，其余按 role 归档', () => {
  assert.equal(killTierOf('hpal', 'melee'), 'healer');
  assert.equal(killTierOf('hpriest', 'ranged'), 'healer');
  assert.equal(killTierOf('pwar', 'melee'), 'tank');
  assert.equal(killTierOf('gdruid', 'melee'), 'tank');
  assert.equal(killTierOf('vengeance', 'melee'), 'tank');   // 旧 stat 过滤漏掉的那个
  assert.equal(killTierOf('firemage', 'ranged'), 'ranged');
  assert.equal(killTierOf('warrior', 'melee'), 'melee');
  assert.equal(killTierOf('assassin', 'scout'), 'melee');   // 潜行归近战档
});

test('档位惩罚单调：治疗 < 远程 < 近战 < 坦克', () => {
  for (const k of KILL_ORDER) assert.ok(KILL_TIER_PENALTY[k] !== undefined);
  assert.ok(KILL_TIER_PENALTY.healer < KILL_TIER_PENALTY.ranged);
  assert.ok(KILL_TIER_PENALTY.ranged < KILL_TIER_PENALTY.melee);
  assert.ok(KILL_TIER_PENALTY.melee < KILL_TIER_PENALTY.tank);
  assert.ok(FOCUS_BONUS < KILL_TIER_PENALTY.ranged - KILL_TIER_PENALTY.healer,
    '集火加成必须小于最小档位差，否则集火会跨档压过顺序');
});

test('集火候选：拉拽/冲锋标记按顺序表选点，8 秒过期', () => {
  const { sim, ranged, healer } = duel();
  sim.t = 30;
  const charger = sim.add('p', 'melee', 'steady', null, 'warrior');
  // 先标远程（冲锋），再标治疗（拉拽）：顺序表治疗优先 → 集火 = 治疗
  sim.markEngagement(charger, ranged, 'charge');
  sim.markEngagement(charger, healer, 'pull');
  assert.equal(sim.focusTargetOf('p'), healer);
  // 只标坦克 → 集火 = 坦克
  sim.focusMarks.length = 0;
  const tank = sim.add('e', 'melee', 'steady', null, 'vengeance');
  sim.markEngagement(charger, tank, 'charge');
  assert.equal(sim.focusTargetOf('p'), tank);
  // 标记 8 秒后过期
  sim.t = 39;
  assert.equal(sim.focusTargetOf('p'), null);
});

test('集火选点：目标死亡立即失效', () => {
  const { sim, ranged } = duel();
  const charger = sim.add('p', 'melee', 'steady', null, 'warrior');
  sim.markEngagement(charger, ranged, 'charge');
  assert.equal(sim.focusTargetOf('p'), ranged);
  ranged.dead = true;
  assert.equal(sim.focusTargetOf('p'), null);
});

test('pickEnemy 消费顺序表：够得着时治疗压过贴脸坦克', () => {
  const { sim, dps, tank, healer } = duel();
  const order = {};
  assert.equal(Canyon.pickEnemy(sim, dps, order), healer,
    '治疗 70 码（0 惩罚）必须压过坦克 26 码（540 惩罚）');
  assert.ok(tank && healer);
});

test('pickEnemy：档位压过距离 —— 远程档火法压过近战档战士，集火锦上添花', () => {
  const { sim, dps, healer, ranged, melee } = duel();
  const charger = sim.add('p', 'melee', 'steady', null, 'warrior');
  const clsOf = u => (u || {}).cls + '@' + (u ? Math.hypot(u.x - dps.x, u.y - dps.y).toFixed(0) : '?');
  // 治疗先退场，才能验证 远程档 vs 近战档：火法（40+180=220）压过战士（30+360=390）
  healer.dead = true;
  assert.equal(Canyon.pickEnemy(sim, dps, {})?.cls, 'firemage',
    'step1 期望火法，实际 ' + clsOf(Canyon.pickEnemy(sim, dps, {})));
  // 集火不改变结果（远程档本来就是当前最优档）
  sim.markEngagement(charger, ranged, 'charge');
  assert.equal(sim.focusTargetOf('p')?.cls, 'firemage');
  assert.equal(Canyon.pickEnemy(sim, dps, {})?.cls, 'firemage',
    'step2 期望火法，实际 ' + clsOf(Canyon.pickEnemy(sim, dps, {})));
  // 治疗回场：集火坦克不跨档——坦克 26 码 + 集火 140 也压不过治疗 70 码
  healer.dead = false;
  // 清掉火法的旧标记（远程档压过坦克档是正确行为），只留坦克标记
  const tank = sim.add('e', 'melee', 'steady', null, 'vengeance');
  Object.assign(tank, { x: dps.x + 26, y: dps.y, riseUntil: 0 });
  sim.focusMarks.length = 0;
  sim.markEngagement(charger, tank, 'charge');
  assert.equal(sim.focusTargetOf('p')?.cls, 'vengeance');
  assert.equal(Canyon.pickEnemy(sim, dps, {})?.cls, 'hpal',
    'step3 集火坦克必须仍输给治疗，实际 ' + clsOf(Canyon.pickEnemy(sim, dps, {})));
  assert.ok(melee);
});

test('pickEnemy：补刀线压过档位 —— 20% 血坦克比满血治疗值钱', () => {
  const { sim, dps, tank, healer } = duel();
  tank.hp = tank.maxHp * 0.15;
  assert.equal(Canyon.pickEnemy(sim, dps, {}), tank,
    '15% 血坦克（26+540-700 < 0）必须压过满血治疗（80）');
});

test('指挥官集火指令：cmdFocus 更新 + 战报带 focus 动词', () => {
  const { sim, healer } = duel();
  const charger = sim.add('p', 'melee', 'steady', null, 'warrior');
  sim.t = 5;   // 开局窗口内也发集火（在意图逻辑之前）
  sim.markEngagement(charger, healer, 'pull');
  sim.commanderThink('p');
  assert.ok(sim.cmdFocus.p, '指挥官没发集火指令');
  assert.equal(sim.cmdFocus.p.id, healer.id);
  const report = sim.reports.filter(r => r.verb === 'focus').pop();
  assert.ok(report, '战报里没有集火条目');
  assert.equal(report.source, 'ai_commander');
});

test('评级阵容槽位池与顺序表兼容：池里的键都在表里', () => {
  for (const k of Object.keys(KILL_TIERS)) {
    for (const cls of KILL_TIERS[k]) assert.ok(CLASSES[cls], k + ' 档的 ' + cls + ' 不是有效专精');
  }
});
