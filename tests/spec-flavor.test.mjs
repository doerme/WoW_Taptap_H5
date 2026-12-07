import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCanyonRules } from '../canyon.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const api = new Function(scripts.join('\n')
  + '\nglobalThis.MAP_SPEC_RULES = MAP_SPEC_RULES;'
  + '\nreturn { CLASSES, createSimulation };')();
const { CLASSES, createSimulation } = api;

function setup() {
  const sim = createSimulation(createCanyonRules());
  sim.reset();
  sim.t = 30;
  return sim;
}

function add(sim, cls, side = 'p', point = {}) {
  const unit = sim.add(side, CLASSES[cls].role, 'steady', null, cls);
  return Object.assign(unit, { cd: 0, riseUntil: 0, engaged: 0, lastFightT: -999, foodT: 0 }, point);
}

/* ---------------- 刺杀贼：毒伤引爆（1 换 1，技能数不变） ---------------- */

test('毒伤引爆①：1换1——攻击位仍是 3 个，旧「毒伤」换成带 dotBurst 的「毒伤引爆」', () => {
  const atk = CLASSES.assassin.skills.attacks;
  assert.equal(atk.length, 3, '攻击位数量不变（红线：技能数用户拍板）');
  assert.equal(atk[1].name, '毒伤引爆');
  assert.equal(atk[1].dotBurst, 0.5, '引爆系数 0.5');
  assert.equal(atk[1].cost, 2, '连击点消耗不变');
  assert.equal(atk[1].dot, 6, '自带新毒不变');
});

test('毒伤引爆②：结清自己的 DoT 剩余量×0.5 并入伤害，别人的毒不动，然后铺上新毒', () => {
  const sim = setup();
  const rogue = add(sim, 'assassin');
  const mate = add(sim, 'affwarlock');                     // 别人的毒提供者
  const dotted = add(sim, 'firemage', 'e', { hp: 500, maxHp: 500 });
  const plain = add(sim, 'firemage', 'e', { hp: 500, maxHp: 500 });
  /* 手工铺毒：自己的毒剩余 4s × dps 10 = 40，引爆 0.5 → 20；
     战术家的腐蚀术是「别人的毒」，不能被引爆。 */
  dotted.dots.push({ key: '毒伤引爆', until: sim.t + 4, dps: 10, from: rogue });
  dotted.dots.push({ key: '腐蚀术', until: sim.t + 5, dps: 99, from: mate });
  const skill = { name: '毒伤引爆', dmg: 0.85, dot: 6, dotMul: 0.085, dotBurst: 0.5 };
  const hpA = plain.hp;
  sim.applySkillHit(rogue, plain, skill, 100);
  const baseLoss = hpA - plain.hp;
  const hpB = dotted.hp;
  sim.applySkillHit(rogue, dotted, skill, 100);
  const burstLoss = hpB - dotted.hp;
  assert.equal(rogue._dotBurstN, 1, '引爆计数 1 次');
  assert.equal(Math.round(rogue._dotBurstSum * 100) / 100, 20, '引爆量 = 10×4×0.5');
  /* 伤害比例断言（同减伤系数相消）：带毒一击 = 基础一击 × 1.2 */
  assert.ok(Math.abs(burstLoss / baseLoss - 1.2) < 0.02,
    '带毒目标伤害比 = 120/100（实际 ' + (burstLoss / baseLoss).toFixed(3) + '）');
  const own = dotted.dots.filter(d => d.from === rogue);
  assert.equal(own.length, 1, '旧毒被结清，只剩新铺的一条');
  assert.ok(Math.abs(own[0].until - (sim.t + 6)) < 1e-9, '新毒时长回到满 6 秒');
  assert.ok(dotted.dots.some(d => d.key === '腐蚀术' && d.from === mate), '别人的毒完好无损');
});

test('毒伤引爆③：目标没带自己的毒时只打基础伤害，不炸出引爆计数', () => {
  const sim = setup();
  const rogue = add(sim, 'assassin');
  const bare = add(sim, 'firemage', 'e');
  const skill = { name: '毒伤引爆', dmg: 0.85, dot: 6, dotMul: 0.085, dotBurst: 0.5 };
  sim.applySkillHit(rogue, bare, skill, 100);
  assert.ok(!rogue._dotBurstN, '无毒可引，无引爆计数');
  assert.ok(bare.hp < bare.maxHp, '基础伤害照常结算');
  assert.ok(bare.dots.some(d => d.from === rogue), '新毒照常挂上');
});

/* ---------------- 暗牧：精神鞭笞减速 50%（轻方案） ---------------- */

test('鞭笞减速④：暗牧精神鞭笞自带对象减速 {50%, 2s}，技能数不变', () => {
  const atk = CLASSES.shadowpriest.skills.attacks;
  assert.equal(atk.length, 3, '暗牧攻击位数量不变');
  assert.deepEqual(atk[0].slow, { mul: 0.50, dur: 2 });
  const sim = setup();
  const sp = add(sim, 'shadowpriest');
  const foe = add(sim, 'firemage', 'e');
  sim.applySkillHit(sp, foe, atk[0], 50);
  assert.ok(Number.isFinite(foe.slowT) && foe.slowT > sim.t, '减速窗口生效');
  assert.ok(Math.abs((foe.slowT - sim.t) - 2) < 1e-9, '减速 2 秒');
  assert.equal(foe.slowMul, 0.50, '减速 50%');
});

test('减速⑤：数字 slow 通道照旧（不认对象），对象 slow 不再把 slowT 污染成 NaN', () => {
  const sim = setup();
  const u = add(sim, 'frostmage');
  const a = add(sim, 'firemage', 'e');
  const b = add(sim, 'firemage', 'e');
  sim.applySkillHit(u, a, { name: '寒冰箭', slow: 2 }, 50);      // 数字通道
  assert.ok(Number.isFinite(a.slowT) && a.slowT > sim.t, '数字减速生效');
  assert.equal(a.slowMul, 0.78, '数字通道不碰 slowMul（默认 0.78）');
  /* 修复回归：以前对象 slow 会把 slowT 写成字符串，后续 Math.max 变 NaN，
     软减速整条链静默失效（公正审判中招）。 */
  sim.applySkillHit(u, b, { name: '软减速', slow: { mul: 0.50, dur: 4 } }, 50);
  assert.ok(Number.isFinite(b.slowT) && b.slowT > sim.t, '对象减速生效且 slowT 是有效数字');
  assert.equal(b.slowMul, 0.50, '对象减速吃到 mul');
});
