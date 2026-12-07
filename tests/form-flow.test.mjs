import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCanyonRules } from '../canyon.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const api = new Function(scripts.join('\n')
  + '\nglobalThis.MAP_SPEC_RULES = MAP_SPEC_RULES;'
  + '\nreturn { CLASSES, ArathiRules, createSimulation };')();
const { CLASSES, ArathiRules, createSimulation } = api;

/* 注意：canHit 有视线/高差检查，测试单位统一用默认出生点（通视开阔地）。 */
function setup(rules = createCanyonRules()) {
  const sim = createSimulation(rules);
  sim.reset();
  sim.t = 30;
  return sim;
}

function add(sim, cls, side = 'p', point = {}) {
  const unit = sim.add(side, CLASSES[cls].role, 'steady', null, cls);
  return Object.assign(unit, { cd: 0, riseUntil: 0, engaged: 0, lastFightT: -999, foodT: 0 }, point);
}

test('形态流转①：守护德在峡谷获得豹形态潜行（阿拉希没有）', () => {
  const canyon = setup();
  const druid = add(canyon, 'gdruid');
  assert.ok(canyon.stealthOf(druid), '峡谷可潜行');
  assert.equal(canyon.stealthOf(druid).maps[0], 'canyon');
  const arathi = setup(ArathiRules);
  const ad = add(arathi, 'gdruid');
  assert.equal(arathi.stealthOf(ad), null, '占点图不潜行');
});

test('形态流转②：拾旗豹疾奔 +50%，与旅行形态取 max 不叠乘', () => {
  const sim = setup();
  const druid = add(sim, 'gdruid');
  assert.ok(druid.formFlow, '形态流转被动预计算');
  sim.flags.e.carrier = druid;
  assert.ok(sim.carriesObjective(druid));
  // 基线：扛旗 + 旅行形态（无人贴脸）= ×1.4
  const base = sim.movementSpeed(druid);
  assert.ok(base > druid.speed * 0.65 && base < druid.speed * 0.75,
    '扛旗旅行基线 ×0.7（含地面系数 0.5），实际 ' + (base / druid.speed).toFixed(2));
  // 疾奔窗口：取 max(1.4, 1.5) = 1.5；若错误叠乘会是 1.5×1.4=2.1
  druid.flagDashT = sim.t + (druid.flagDashDur || 4);
  const dash = sim.movementSpeed(druid);
  assert.ok(Math.abs(dash / base - 1.5 / 1.4) < 0.01,
    '疾奔从 1.4 提到 1.5（比值 ' + (dash / base).toFixed(3) + ' ≈ 1.071），不是叠乘 2.1');
});

test('形态流转③：扛旗甩开追兵可用旅行形态，贴脸退回熊形态', () => {
  const sim = setup();
  const druid = add(sim, 'gdruid');
  sim.flags.e.carrier = druid;
  assert.ok(sim.isTraveling(druid), '无人贴脸 → 旅行形态可用（旧规则扛旗禁用）');
  const foe = add(sim, 'warrior', 'e', { x: druid.x + 60, y: druid.y });
  assert.ok(sim.foeNearby(druid, 130), '贴脸敌人被发现（通视）');
  assert.ok(!sim.isTraveling(druid), '贴脸退熊');
  foe.x = druid.x + 300;
  assert.ok(sim.isTraveling(druid), '拉开到警戒圈外恢复旅行形态');
});

test('形态流转③b：被围殴（接战）时旅行与疾奔全部失效，退回熊形态', () => {
  const sim = setup();
  const druid = add(sim, 'gdruid');
  sim.flags.e.carrier = druid;
  druid.flagDashT = sim.t + 4;
  druid.engaged = 2;                                  // 接战中
  assert.ok(!sim.isTraveling(druid));
  const ratio = sim.movementSpeed(druid) / druid.speed;
  assert.ok(Math.abs(ratio - 0.5) < 0.01, '接战扛旗只有地面系数 ×0.5，实际 ' + ratio.toFixed(2));
});

test('形态流转④：非 formFlow 单位无疾奔加成', () => {
  const sim = setup();
  const hunter = add(sim, 'markhunter');
  sim.flags.e.carrier = hunter;
  hunter.flagDashT = sim.t + 4;                       // 手动塞了也不生效
  const plain = sim.movementSpeed(hunter);
  hunter.flagDashT = 0;
  assert.equal(sim.movementSpeed(hunter), plain, '无 formFlow 速度不变');
  assert.ok(!sim.isTraveling(hunter), '无 travelMul 不触发旅行形态');
});

test('开旗速度全职业统一：坚守被动已删除（pwar/gdruid capBoost=1）', () => {
  for (const cls of ['pwar', 'gdruid']) {
    assert.equal(CLASSES[cls].passive.some(p => p.key === 'capboost'), false, cls + ' 无坚守');
  }
  const sim = setup(ArathiRules);
  const pwar = add(sim, 'pwar');
  assert.equal(pwar.capBoost, 1);
});

test('扛旗软梯队：主力（复仇/熊德）必进攻击组，贼其次', () => {
  const sim = setup();
  const roster = ['fwar', 'warrior', 'havoc', 'frostmage', 'amage', 'assassin', 'vengeance', 'gdruid']
    .map(cls => add(sim, cls, 'p', { speed: 84, maxHp: 100 }));
  sim.allocate();
  const attack = roster.filter(u => u.canyonRole === 'attack');
  const atkCls = attack.map(u => u.cls);
  assert.ok(atkCls.includes('vengeance'), '主力复仇进攻击组');
  assert.ok(atkCls.includes('gdruid'), '主力熊德进攻击组');
  assert.ok(atkCls.includes('assassin'), '偷旗贼进攻击组');
  assert.equal(attack.length, 5, '攻击组仍为 5 席（含护送治疗）');
  delete globalThis.MAP_SPEC_RULES;
});

test('无梯队数据时退回旧分工逻辑（测试 eval 作用域兼容）', () => {
  const saved = globalThis.MAP_SPEC_RULES;
  delete globalThis.MAP_SPEC_RULES;
  const sim = setup();
  const roster = ['warrior', 'retpal', 'survhunter', 'vengeance', 'fdruid', 'discpriest', 'pwar', 'frostmage', 'affwarlock', 'fwar']
    .map(cls => add(sim, cls, 'p', { speed: 84, maxHp: 100 }));
  sim.allocate();
  const roles = Object.groupBy(roster, u => u.canyonRole);
  assert.deepEqual([roles.attack.length, roles.guard.length, roles.intercept.length], [5, 2, 3]);
  if (saved) globalThis.MAP_SPEC_RULES = saved;
});
