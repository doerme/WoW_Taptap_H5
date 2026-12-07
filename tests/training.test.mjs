import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from '../lib/three/three.module.min.js';
import { createCanyonRules } from '../canyon.js';
import { createFrostpassRules } from '../frostpass.js';
import { canWalk, contains, towerBuildings } from '../js/frostpass-map.js';
import { createTrainingExercise, TRAINING_LESSONS, Training } from '../js/training.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const { CLASSES, createSimulation, ArathiRules } = new Function(
  scripts.join('\n') + '\nreturn { CLASSES, createSimulation, ArathiRules };'
)();
const rules = { arathi: () => ArathiRules, canyon: createCanyonRules, frostpass: createFrostpassRules };
const dt = 1 / 60;

test('跳过教程允许进入战场，保存跳过选择且保留真实训练进度', () => {
  let stored = JSON.stringify({ completed: ['basics'] });
  const training = Object.create(Training.prototype);
  Object.assign(training, {
    required: true,
    skipped: false,
    completed: new Set(),
    root: { ownerDocument: { defaultView: { localStorage: {
      getItem: () => stored,
      setItem: (key, value) => { stored = value; },
    } } } },
  });
  assert.equal(training.canExit, false);
  training.skipped = true;
  training.save();
  assert.equal(training.canExit, true);
  assert.equal(training.allComplete, false);
  assert.deepEqual(JSON.parse(stored), {
    inviteSeen: true, completed: ['basics'], skipped: true,
  });
});

test('战场指挥持续跟随部队时保持镜头海拔，不重新缩放取景', () => {
  const source = readFileSync(new URL('../js/render3d.js', import.meta.url), 'utf8');
  const bounds = source.slice(source.indexOf('function formationBounds('), source.indexOf('\nvar V3'));
  const method = source.slice(source.indexOf('  trackFriendlyFormation('), source.indexOf('\n  focusPoint('));
  const track = new Function('THREE', 'unitModelHeight',
    bounds + '\nreturn ({' + method + '}).trackFriendlyFormation;')(THREE, () => 30);
  const unit = { id: 1, side: 'p', x: 1000, y: 1200 };
  let elevation = 800;
  const target = new THREE.Vector3(0, 0, 0);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 380, 260);
  const view = {
    sim: { units: [unit], unitById: () => unit, elevationAt: () => elevation },
    controls: { target }, camera, cameraBounds: [],
    battleCamera: { fitOnResize: true, rememberPose() {} },
    fitCamera() { assert.fail('持续跟随不应重新缩放取景'); },
  };
  for (const height of [800, -200, 1500]) {
    elevation = height;
    unit.x += 100;
    for (let i = 0; i < 60; i++) track.call(view, [1], dt);
    assert.equal(camera.position.y, 380);
    assert.ok(Math.abs(camera.position.x - target.x) < 1e-9);
    assert.ok(Math.abs(camera.position.z - target.z - 260) < 1e-9);
  }
});

async function start(id) {
  const lesson = TRAINING_LESSONS.find(entry => entry.id === id);
  const mode = { createSimulation: profile => createSimulation(rules[lesson.map](profile)) };
  const exercise = await createTrainingExercise(lesson, mode);
  if (exercise.actor) assert.equal(exercise.sim.takeControl(exercise.actor.id, exercise.yaw), true);
  return exercise;
}

function tick(exercise, seconds, selected) {
  for (let i = 0; i < seconds * 60; i++) {
    exercise.sim.step(dt);
    exercise.advance(selected);
  }
}

function followGuide(exercise, stop, maxSeconds, { forward = 1, touch = true } = {}) {
  const { actor, sim } = exercise;
  for (let i = 0; i < maxSeconds * 60 && !stop(); i++) {
    const guide = exercise.step.marker();
    assert.ok(guide, '可通行的位置应有路标');
    const { point } = guide;
    sim.aimControl(Math.atan2(point.x - actor.x, point.y - actor.y), 0);
    sim.setControlInput(forward, 0, touch);
    tick(exercise, dt);
  }
  sim.setControlInput(0, 0);
  assert.ok(stop(), `${exercise.lesson.title}应能沿路标完成${exercise.step?.title}。`
    + JSON.stringify({ x: actor.x, y: actor.y, floor: actor.floor, waypoint: exercise.step?.marker?.()?.point }));
}

test('基础训练根据真实移动、转向、跳跃、选中和伤害依次推进', async () => {
  const exercise = await start('basics');
  const { sim, actor, yaw } = exercise;
  const dummy = sim.units.find(unit => unit.side === 'e');
  const dummyPosition = [dummy.x, dummy.y];
  tick(exercise, 1);
  assert.equal(exercise.step.title, '移动');
  const startX = actor.x;
  sim.setControlInput(0.5, 0, true);
  tick(exercise, 0.5);
  const slowDistance = actor.x - startX;
  sim.setControlInput(1, 0, true);
  tick(exercise, 0.5);
  assert.ok(slowDistance > 0 && actor.x - startX > slowDistance * 2.5);
  assert.equal(exercise.step.title, '转向');

  sim.setControlInput(0, 0);
  sim.aimControl(yaw + 0.6, 0);
  assert.equal(exercise.advance(), true);
  assert.equal(exercise.step.title, '跳跃');
  sim.queueControlJump();
  tick(exercise, 0.6);
  assert.equal(exercise.step.title, '选中假人');
  assert.equal(exercise.advance(actor), false);
  assert.equal(exercise.advance(dummy), true);
  assert.equal(exercise.step.title, '施法命中');
  sim.aimControl(yaw, 0);
  sim.queueControlSkill(sim.controlSkills(actor)[0].id, dummy.id);
  tick(exercise, 0.25, dummy);
  assert.equal(exercise.step.title, '施法命中');
  tick(exercise, 4, dummy);
  assert.equal(exercise.step, undefined);
  assert.ok(actor.dmgDone > 0);
  assert.deepEqual([dummy.x, dummy.y], dummyPosition);
  assert.equal((await start('basics')).step.title, '移动');
});

test('阿拉希训练等待马厩确认归属', async () => {
  const exercise = await start('arathi');
  const { sim, actor } = exercise;
  const node = sim.nodes.find(site => site.id === 'st');
  followGuide(exercise, () => Math.hypot(actor.x - node.flag.x, actor.y - node.flag.y) < 4, 3);
  tick(exercise, 5);
  assert.equal(exercise.step.title, '确认占领');
  assert.equal(node.owner, null);
  tick(exercise, 6);
  assert.equal(exercise.step.title, '确认占领');
  tick(exercise, 6);
  assert.equal(exercise.step, undefined);
  assert.equal(node.owner, 'p');
});

test('战歌训练放大旗台光圈和触碰范围', async () => {
  const exercise = await start('canyon');
  const { sim, actor } = exercise;
  const flag = sim.flags.e;
  assert.equal(exercise.step.marker().radius, 26);
  assert.equal(sim.flagPickupRadius, 52);
  Object.assign(actor, { x: flag.x + 40, y: flag.y, floor: flag.floor, ramp: null, immuneT: 0 });
  sim.afterProjectiles();
  assert.equal(flag.carrier, actor);
  exercise.advance();
  assert.equal(exercise.step.marker().radius, 18);
  const home = sim.flags.p;
  Object.assign(actor, { x: home.x + home.r * 0.75, y: home.y, floor: home.floor });
  sim.afterProjectiles();
  assert.equal(sim.score.p, 1);
});

test('战歌训练的路标经由隧道和楼梯通往可交旗的位置', async () => {
  for (const input of [{ touch: false }, { touch: true, forward: 0.65 }]) {
    const exercise = await start('canyon');
    const { sim, actor } = exercise;
    followGuide(exercise, () => sim.flags.e.carrier === actor, 8, input);
    assert.equal(exercise.step.title, '把旗带回家');
    assert.equal(sim.score.p, 0);
    followGuide(exercise, () => !exercise.step, 90, input);
    assert.equal(sim.score.p, 1);
    assert.equal(sim.flags.e.status, 'home');
  }
});

test('霜狼训练从二楼旗旁开始，焚塔倒计时仅应用于练习实例', async () => {
  const exercise = await start('frostpass');
  const { sim, actor } = exercise;
  const tower = sim.towers.find(node => node.id === 'slate-beacon');
  const regularRules = createFrostpassRules();
  assert.equal(sim.reinforcementRules.burnTime, 8);
  assert.equal(regularRules.reinforcementRules.burnTime, 30);
  assert.equal(actor.floor, tower.floor);
  assert.ok(!actor.ramp);
  assert.ok(Math.hypot(actor.x - tower.x, actor.y - tower.y) <= 4);
  assert.equal(exercise.step.title, '点燃哨塔');
  followGuide(exercise, () => Math.hypot(actor.x - tower.x, actor.y - tower.y) < 4, 8, { touch: false });
  tick(exercise, 6);
  assert.equal(exercise.step.title, '等待敌堡开门');
  assert.equal(sim.fortGates.e, false);
  tick(exercise, 8);
  assert.equal(exercise.step, undefined);
  assert.equal(tower.destroyed, true);
  assert.equal(sim.fortGates.e, true);
});

test('折岩哨塔从两侧和背面返回正门时，摇杆路标沿可通行的雪路引导', async () => {
  const { bounds: { minX, maxX, minY, maxY }, entry } = towerBuildings['slate-beacon'];
  const startPoints = [
    { x: minX - 24, y: (minY + maxY) / 2 },
    { x: maxX + 24, y: (minY + maxY) / 2 },
    { x: (minX + maxX) / 2, y: minY - 24 },
  ];
  for (const point of startPoints) {
    const exercise = await start('frostpass');
    const { actor, sim } = exercise;
    Object.assign(actor, point, { floor: null, ramp: null });
    assert.equal(canWalk(actor, entry, sim.fortGates), false, '外墙应挡住直穿');
    const guide = exercise.step.marker();
    assert.equal(guide.label, '沿雪路绕到正门');
    assert.ok(canWalk(actor, guide.point, sim.fortGates));
    followGuide(exercise, () => actor.floor === 'slate-beacon' && !actor.ramp, 65, { forward: 0.65 });
  }
});

test('折岩哨塔进门后和爬楼中途均可折返，下楼后仍可沿路标回到旗帜', async () => {
  const exercise = await start('frostpass');
  const { actor, sim } = exercise;
  const tower = sim.towers.find(node => node.id === 'slate-beacon');
  const { bounds, stair, entry, approach } = towerBuildings[tower.id];
  Object.assign(actor, approach, { floor: null, ramp: null });
  const distance = point => Math.hypot(actor.x - point.x, actor.y - point.y);
  const touch = { forward: 0.6 };
  const backtrack = (stop, point) => {
    sim.aimControl(point ? Math.atan2(point.x - actor.x, point.y - actor.y) : 0, 0);
    sim.setControlInput(0.6, 0, true);
    for (let i = 0; i < 600 && !stop(); i++) tick(exercise, dt);
    sim.setControlInput(0, 0);
    assert.ok(stop(), '应该能沿原路线折返');
  };

  followGuide(exercise, () => actor.y < bounds.maxY - 22, 12, touch);
  assert.equal(exercise.step.marker().label, '楼梯入口');
  backtrack(() => distance(entry) < 2, entry);
  backtrack(() => !contains(bounds, actor) && actor.y > bounds.maxY + 20, approach);
  assert.equal(exercise.step.marker().label, '哨塔正门');
  followGuide(exercise, () => actor.ramp === tower.id && actor.y < stair.a.y - 45, 25, touch);
  backtrack(() => !actor.ramp);
  assert.equal(actor.floor, null);
  assert.equal(exercise.step.marker().label, '沿楼梯上楼');
  followGuide(exercise, () => actor.floor === tower.id && !actor.ramp, 25, touch);
  assert.equal(exercise.step.marker().label, '二楼走道');
  backtrack(() => !actor.floor && !actor.ramp);
  followGuide(exercise, () => actor.floor === tower.id && !actor.ramp, 25, touch);
  followGuide(exercise, () => distance(tower) < 4, 12, touch);
  tick(exercise, 6);
  assert.equal(exercise.step.title, '等待敌堡开门');
  tick(exercise, 8);
  assert.equal(exercise.step, undefined);
  assert.equal(sim.fortGates.e, true);
});

test('战场指挥接令后继续行军，阅读提示期间可保留待撤销指令', async t => {
  globalThis.CLASSES = CLASSES;
  t.after(() => { delete globalThis.CLASSES; });
  const exercise = await start('commander');
  const { sim, commander } = exercise;
  const squad = sim.raidFor('p').squads[0];
  const memberId = squad[0];
  const stable = sim.nodes.find(node => node.id === 'st').i;
  const smithy = sim.nodes.find(node => node.id === 'bs').i;
  const distanceTo = (id, node) => {
    const unit = sim.unitById(id);
    const { x, y } = sim.nodes[node];
    return Math.hypot(unit.x - x, unit.y - y);
  };
  const update = () => commander.update(exercise, dt, (current, seconds) => current.step(seconds));
  const observe = seconds => {
    for (let i = 0; i < seconds * 60; i++) assert.equal(update(), false);
  };
  const record = (channel, result, extra) => commander.record(exercise, { channel, result, ...extra });
  const settle = () => {
    for (let i = 0; i < 300; i++) if (update()) return;
    assert.fail(`未完成步骤「${exercise.step.title}」`);
  };
  const initialTime = sim.t;

  assert.equal(sim.delegate, true);
  assert.deepEqual(sim.raidFor('p').squads.slice(0, 2).map(ids => ids.length), [5, 5]);
  assert.ok(sim.reports.some(report => report.source === 'ai_commander'));
  record('text', sim.playerCommand('help'));
  assert.equal(update(), false);
  assert.equal(sim.t, initialTime);

  const alternate = sim.playerCommand('2队 防守 矿洞');
  record('text', alternate);
  observe(2);
  assert.ok(alternate.order.units.some(id => sim.unitById(id).order === alternate.order));
  assert.equal(exercise.step.title, '托管开启时下令');
  assert.equal(commander.cameraUnitIds, null);

  const text = sim.playerCommand(exercise.step.prompt);
  assert.equal(text.ok, true);
  assert.equal(sim.reports.at(-1).input, '2队 防守 马厩');
  assert.match(sim.reports.at(-1).text, /回执/);
  record('text', text);
  assert.equal(update(), false);
  assert.equal(text.order.status, 'pending');
  settle();
  assert.ok(text.order.units.some(id => sim.unitById(id).order === text.order));
  assert.deepEqual(commander.cameraUnitIds, text.order.units);
  const distanceAtReceipt = text.order.units.map(id => distanceTo(id, stable));
  observe(4);
  assert.ok(text.order.units.some((id, i) => distanceAtReceipt[i] - distanceTo(id, stable) > 10),
    '接令后，2 队应继续向马厩移动');

  sim.setDelegate(false);
  record('delegate');
  settle();
  record('callout', sim.playerCallout('盗贼去偷农场'));
  settle();
  const giveSquadOrder = () => {
    const result = sim.raidSquadOrder('p', 0, 'assault', smithy);
    record('squad', result, { squad: 0 });
    settle();
    return result.order;
  };

  giveSquadOrder();
  record('cancel-squad', sim.raidCancelSquadOrder('p', 0), { squad: 0 });
  assert.equal(update(), true);
  assert.equal(exercise.step.title, '给整队下令');
  const groupOrder = giveSquadOrder();
  const personal = sim.raidUnitOrder('p', memberId, 'defend', stable);
  record('unit', personal, { unitId: memberId });
  settle();
  assert.equal(sim.unitById(memberId).order, personal.order);
  assert.deepEqual(commander.cameraUnitIds, [memberId]);
  assert.ok(!groupOrder.units.includes(memberId));
  const framesToOccupy = Math.ceil((45 + sim.assaultWindow) / dt);
  for (let frame = 0; frame < framesToOccupy && !groupOrder.achieved; frame++) {
    assert.equal(update(), false);
  }
  assert.equal(groupOrder.achieved, true);
  observe(2);
  assert.equal(groupOrder.status, 'active');
  assert.equal(sim.unitById(memberId).order, personal.order);

  record('cancel-unit', sim.raidCancelUnitOrder('p', memberId), { unitId: memberId });
  settle();
  assert.equal(sim.unitById(memberId).order, groupOrder);
  assert.deepEqual(commander.cameraUnitIds, groupOrder.units);
  record('cancel-squad', sim.raidCancelSquadOrder('p', 0), { squad: 0 });
  settle();
  assert.equal(sim.raidOrderOf('p', 0), null);
  assert.equal(exercise.step, undefined);
  const completedAt = sim.t;
  observe(1);
  assert.ok(sim.t > completedAt);
});
