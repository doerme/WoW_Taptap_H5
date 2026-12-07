import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Canyon, createCanyonRules } from '../canyon.js';
import { createFrostpassRules } from '../frostpass.js';
import { headquarters, midfield } from '../js/canyon-map.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const { CLASS_ORDER, CLASSES, SPEC_AI, ArathiRules, createSimulation } = new Function(scripts.join('\n')
  + '\nreturn { CLASS_ORDER, CLASSES, SPEC_AI, ArathiRules, createSimulation };')();

function setup(rules = ArathiRules) {
  const sim = createSimulation(rules);
  sim.reset();
  sim.t = 30;
  return sim;
}

function add(sim, cls, side = 'p', trait = 'steady', point = {}) {
  const unit = sim.add(side, CLASSES[cls].role, trait, null, cls);
  return Object.assign(unit, { cd: 0, riseUntil: 0 }, point);
}

function fire(sim, unit, target) {
  unit.cd = 0;
  sim.shoot(unit, target);
  if (unit.castKind) {
    sim.t = unit.castT;
    sim.finishCast(unit);
  }
  sim.updateShots(1);
}

test('30 个专精的主备岗位都能在三张地图的实际评分入口使用', () => {
  assert.deepEqual(Object.keys(SPEC_AI), [...CLASS_ORDER]);
  const jobs = {
    arathi: ['teamfight', 'skirmish', 'flank', 'defend', 'reinforce'],
    canyon: ['attack', 'guard', 'intercept'],
    frostpass: ['defend', 'siege', 'assault', 'logistics', 'advance'],
  };
  for (const rules of [ArathiRules, createCanyonRules(), createFrostpassRules()]) {
    const sim = setup(rules);
    for (const cls of CLASS_ORDER) {
      const [first, second] = SPEC_AI[cls][sim.battlefield];
      assert.notEqual(first, second, cls);
      assert.ok(jobs[sim.battlefield].includes(first) && jobs[sim.battlefield].includes(second), cls);
      const unit = { cls, trait: 'steady' };
      assert.ok(sim.specRoleFit(unit, first) > sim.specRoleFit(unit, second), cls);
    }
  }
});

test('武器战对同一目标优先维持致死打击，夺点目标仍优先', () => {
  const sim = setup();
  const actor = add(sim, 'warrior', 'p', 'steady', { x: 150, y: 150, rage: 60 });
  const primary = add(sim, 'warrior', 'e', 'steady', { x: 173, y: 150 });
  const other = add(sim, 'warrior', 'e', 'steady', { x: 167, y: 153 });
  actor.tgt = primary;
  assert.equal(sim.pickEnemy(actor), primary);
  assert.equal(sim.chooseSkill(actor, primary).s.name, '致死打击');
  sim.melee(actor, primary);
  assert.ok(primary.healCutT > sim.t);
  assert.equal(other.healCutT, 0);

  const point = sim.nodes[actor.task];
  point.owner = actor.side;
  other.capNode = point;
  assert.equal(sim.pickEnemy(actor), other);
});

test('痛苦术和鸟德在保持走位主目标的同时铺 DoT，性格影响铺几线', () => {
  for (const [cls, dot] of [['affwarlock', '腐蚀术'], ['bdruid', '月火术']]) {
    for (const [trait, limit] of [['steady', 2], ['roam', 3]]) {
      const sim = setup();
      const actor = add(sim, cls, 'p', trait, { x: 150, y: 150, burstCd: Infinity });
      const enemies = [0, 1, 2].map(i => add(sim, 'warrior', 'e', 'steady', { x: 168 + i * 10, y: 152 }));
      const [primary, secondary] = enemies;
      actor.tgt = primary;
      for (let i = 0; i < (cls === 'affwarlock' ? 5 : 4); i++) fire(sim, actor, primary);
      assert.equal(enemies.filter(enemy => sim.hasOwnDot(enemy, actor, dot)).length, limit, cls + ' ' + trait);
      assert.equal(actor.tgt, primary);
      if (cls === 'affwarlock') {
        assert.ok(sim.hasOwnDot(secondary, actor, '痛苦无常'));
        actor.burstCd = 0;
        fire(sim, actor, primary);
        assert.equal(sim.hasOwnDot(primary, actor, dot), false);
        assert.equal(sim.hasOwnDot(secondary, actor, dot), true);
      } else {
        actor.rage = actor.rageMax;
        assert.equal(sim.chooseSkill(actor, primary).s.name, '星涌术');
      }
    }
  }
});

test('副目标先查视野、楼层和弹道，已有在途 DoT 时将机会留给另一条线', () => {
  const sim = setup(createCanyonRules());
  const { x, y } = midfield[0];
  const actor = add(sim, 'bdruid', 'p', 'roam', { x, y, floor: null, burstCd: Infinity });
  const primary = add(sim, 'warrior', 'e', 'steady', { x: x + 21, y, floor: null });
  const higher = add(sim, 'warrior', 'e', 'steady', { x: x + 4, y, floor: headquarters.p.flag.floor });
  const secondary = add(sim, 'warrior', 'e', 'steady', { x: x + 23, y: y + 6, floor: null });
  actor.tgt = primary;
  sim.shoot(actor, primary);
  assert.equal(sim.shots.at(-1).tgt, primary);
  assert.equal(sim.canHit(actor, higher), false);
  actor.cd = 0;
  sim.shoot(actor, primary);
  assert.equal(sim.shots.at(-1).tgt, secondary);
  assert.equal(actor.tgt, primary);
  sim.updateShots(1);
  assert.ok(sim.hasOwnDot(primary, actor, '月火术'));
  assert.ok(sim.hasOwnDot(secondary, actor, '月火术'));
});

test('战歌敌方持旗者优先于多线和残血补刀，霜狼军资任务禁止转火', () => {
  const sim = setup(createCanyonRules());
  const { x, y } = midfield[0];
  const balance = add(sim, 'bdruid', 'p', 'roam', { x, y, floor: null, burstCd: Infinity });
  const marksman = add(sim, 'markhunter', 'p', 'roam', { x, y, floor: null });
  const carrier = add(sim, 'warrior', 'e', 'steady', { x: x + 40, y, floor: null });
  const low = add(sim, 'discpriest', 'e', 'steady', { x: x + 10, y, floor: null, hp: 5 });
  sim.flags.p.carrier = carrier;
  assert.equal(Canyon.pickEnemy(sim, marksman, { kind: 'intercept' }), carrier);
  sim.shoot(marksman, carrier, { s: CLASSES.markhunter.skills.attacks[1], burst: false });   // 多重射击：瞬发弹
  assert.equal(sim.shots.at(-1).tgt, carrier);
  assert.equal(sim.shots.at(-1).skill.name, '多重射击');
  sim.addDot(carrier, CLASSES.bdruid.skills.attacks[0], balance);
  low.hp = low.maxHp;
  assert.equal(sim.chooseSkill(balance, carrier).target, undefined);

  const frost = setup(createFrostpassRules());
  const courier = add(frost, 'affwarlock', 'p');
  const enemy = add(frost, 'warrior', 'e');
  assert.ok(frost.mayRedirectAttack(courier, enemy));
  courier.frostOrder = { label: '拾取 · 军资', salvage: {}, point: courier };
  assert.equal(frost.mayRedirectAttack(courier, enemy), false);
});

test('战歌和霜狼实际按专精调度岗位，并保留原有小队容量', () => {
  const canyon = setup(createCanyonRules());
  const roster = ['warrior', 'warrior', 'retpal', 'survhunter', 'vengeance', 'fdruid', 'discpriest', 'pwar', 'frostmage', 'affwarlock']
    .map(cls => add(canyon, cls, 'p', 'steady', { speed: 84, maxHp: 100 }));
  canyon.allocate();
  const roles = Object.groupBy(roster, unit => unit.canyonRole);
  assert.deepEqual([roles.attack.length, roles.guard.length, roles.intercept.length], [5, 2, 3]);
  assert.ok(roles.guard.some(unit => unit.cls === 'pwar'));
  assert.ok(roles.intercept.some(unit => unit.cls === 'warrior'));
  assert.ok(roles.attack.some(unit => unit.cls === 'discpriest'));

  const frost = setup(createFrostpassRules());
  for (let i = 0; i < 32; i++) add(frost, 'warrior', 'p');
  const defenders = ['pwar', 'gdruid', 'bdk', 'frostmage'].map(cls => add(frost, cls, 'p'));
  const ranger = add(frost, 'survhunter', 'p');
  const healers = ['hpal', 'discpriest', 'rstsham'].map(cls => add(frost, cls, 'p'));
  frost.allocate();
  assert.ok(defenders.every(unit => unit.frostOrder.label.startsWith('驻守')));
  assert.equal(ranger.frostOrder.point.kind, 'mine');
  assert.equal(new Set(healers.map(unit => unit.frostOrder.point)).size, healers.length);
});

test('复生（平衡德）：20 码友方阵亡 2 秒后战复，充能每局一次且自身阵亡不消耗', () => {
  const sim = setup(createCanyonRules());
  const druid = add(sim, 'bdruid', 'p', 'steady', { x: 300, y: 300 });
  const victim = add(sim, 'warrior', 'p', 'steady', { x: 320, y: 300 });
  const far = add(sim, 'warrior', 'p', 'steady', { x: 700, y: 700 });
  sim.kill(victim, null);
  victim.respawnAt = sim.t + 60;                     // 墓地重生排远，验证战复先到
  assert.ok(sim._pendingRez.length === 1, '近处阵亡挂战复单');
  assert.equal(sim._pendingRez[0].unit, victim);
  sim.kill(far, null);
  assert.ok(!sim._pendingRez.some(rz => rz.unit === far), '20 码外不响应');
  sim.step(0.05); sim.step(0.05);
  sim.t += 2.1;
  for (let i = 0; i < 4; i++) sim.step(0.05);
  assert.ok(!victim.dead, '2 秒后战场复活');
  assert.ok(druid.rezUsed, '充能消耗');
  assert.ok(Math.hypot(victim.x - druid.x, victim.y - druid.y) < 30, '复活在德鲁伊身边');
  const again = add(sim, 'warrior', 'p', 'steady', { x: 320, y: 300 });
  sim.kill(again, null);
  assert.ok(!sim._pendingRez.some(rz => rz.unit === again), '充能已用不再战复');
});
