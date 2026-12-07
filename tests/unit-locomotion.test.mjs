import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCanyonRules } from '../canyon.js';
import { createFrostpassRules } from '../frostpass.js';
import { Color, Matrix4, PerspectiveCamera, Scene, Vector3 } from '../lib/three/three.module.min.js';
import { headquarters, midfield } from '../js/canyon-map.js';
import { forts } from '../js/frostpass-map.js';
import { UnitFigures } from '../js/unit-figures.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const { ArathiMap, ArathiRules, CLASSES, createSimulation } = new Function(
  scripts.join('\n') + '\nreturn { ArathiMap, ArathiRules, CLASSES, createSimulation };'
)();
globalThis.CLASSES = CLASSES;
globalThis.document = { createElement: () => ({ getContext: () => null }) };

const dt = 1 / 60;
const jumpView = { camera: new PerspectiveCamera(), viewportHeight: 700 };

test('三张战场的手动与 AI 移动按减速效果连续切换步态', () => {
  for (const [rules, point] of [
    [ArathiRules, ArathiMap.bases.p], [createCanyonRules(), midfield[0]], [createFrostpassRules(), forts.p.spawn],
  ]) {
    const sim = createSimulation(rules);
    sim.reset();
    sim.t = 30;
    const actor = Object.assign(sim.add('p', 'scout', 'steady', null, 'subtlety'), point, { riseUntil: 0 });
    const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
    const sync = () => figures.sync([actor], sim.t, sim.elevationAt);
    sync();
    const { state } = figures.views.get(actor);
    const tick = (move, frames = 18) => {
      for (let frame = 0; frame < frames; frame++) {
        sim.t += dt;
        move();
        sync();
      }
    };

    assert.ok(sim.takeControl(actor.id, Math.PI / 2), sim.battlefield);
    sim.setControlInput(0.15, 0, true);
    const manual = () => sim.updateUnit(actor, dt);
    const speed = sim.movementSpeed(actor);
    actor.stealth = true;
    assert.ok(sim.movementSpeed(actor) < speed, sim.battlefield);
    tick(manual);
    assert.ok(state.gait > 0.98 && state.run === 1, sim.battlefield);

    const caster = sim.add('e', 'ranged', 'steady', null, 'frostmage');
    actor.stealth = false;
    Object.assign(caster, sim.mapPosition(actor), { x: actor.x + 10, y: actor.y, riseUntil: 0 });
    const frostbolt = CLASSES.frostmage.skills.attacks.find(skill => skill.slow);
    sim.applySkillHit(caster, actor, frostbolt, 1);
    assert.ok(actor.slowT > sim.t, sim.battlefield);
    const beforeSlow = state.stride;
    tick(manual, 1);
    assert.ok(state.run > 0 && state.run < 1, sim.battlefield);
    assert.ok(state.stride > beforeSlow && state.stride - beforeSlow < 1, sim.battlefield);
    tick(manual);
    assert.ok(state.gait > 0.98 && state.run < 0.01, sim.battlefield);

    sim.setControlInput(0, 0);
    const beforeStop = state.stride;
    tick(manual);
    assert.ok(state.gait < 0.01 && state.stride === beforeStop, sim.battlefield);

    sim.t = actor.slowT;
    sim.releaseControl();
    const goal = { ...sim.mapPosition(actor), x: actor.x + 45, y: actor.y };
    const ai = () => sim.moveTo(actor, goal.x, goal.y, dt, 1, false, goal);
    tick(ai);
    assert.ok(state.gait > 0.98 && state.run > 0.99, sim.battlefield);

    actor.slowT = sim.t + 2;
    tick(ai);
    assert.ok(state.run < 0.01, sim.battlefield);
    actor.slowT = 0;
    tick(ai);
    assert.ok(state.run > 0.99 && state.gait > 0.98, sim.battlefield);
  }
});

test('跑步姿态区分各形态，并让骑乘、游泳、跳跃和跟随镜头沿用各自的姿态', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const actor = { id: 1, cls: 'warrior', role: 'melee', side: 'p', x: 0, y: 0 };
  const sample = (form, run, { phase = Math.PI / 4, waterDepth = 0, airborne = false, ...unit } = {}) => {
    for (const mesh of figures.meshes) mesh.count = 0;
    const camera = figures.drawUnit({ ...actor, ...unit },
      { form, yaw: 0, stride: phase, gait: 1, run, revivedAt: -Infinity }, 10, 0, {}, undefined,
      true, false, waterDepth, airborne);
    const batch = form === 'wolf' ? figures.spirit : figures.solid;
    const feet = form === 'moonkin' || form === 'tree' ? batch.block : batch.foot;
    return {
      camera, pitch: figures.root.rotation.x, height: figures.root.position.y,
      feet: Array.from({ length: feet.count }, (_, index) => {
        const matrix = new Matrix4();
        feet.getMatrixAt(index, matrix);
        return matrix.toArray();
      }),
    };
  };

  for (const form of ['humanoid', 'robe', 'dracthyr', 'demon', 'bear', 'cat', 'wolf', 'moonkin', 'tree']) {
    const walk = sample(form, 0);
    const run = sample(form, 1);
    assert.ok(run.height > walk.height && run.pitch > walk.pitch, form);
    assert.notDeepEqual(run.feet, walk.feet, form);
    assert.deepEqual(run.camera, walk.camera, form);
  }
  for (const action of [{ mounted: true }, { waterDepth: 20 }, { airborne: true }, { state: 'food' }]) {
    assert.deepEqual(sample('humanoid', 1, action), sample('humanoid', 0, action));
  }
  for (const action of [{ castKind: 'attack' }, { weaponStrike: { time: 9.9, yaw: 0.2, hand: 1 } }]) {
    assert.equal(sample('humanoid', 1, action).pitch, sample('humanoid', 0, action).pitch);
  }
});

test('法袍静止时垂至靴口，走跑时下摆展开，坐姿和骑乘收起下摆', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const unit = { id: 1, cls: 'firemage', role: 'ranged', side: 'p', x: 0, y: 0, modelGender: 'female' };
  const matrix = new Matrix4(), offset = new Vector3();
  const morph = { morphTargetInfluences: Array(5) };
  const sample = (pose = {}, action = {}) => {
    for (const mesh of figures.meshes) mesh.count = 0;
    figures.drawUnit({ ...unit, ...action },
      { form: 'robe', yaw: 0, stride: 0, gait: 0, run: 0, revivedAt: -Infinity, ...pose },
      10, 0, {}, undefined, false);
    const { robeTrim, foot } = figures.solid;
    const { geometry } = robeTrim;
    robeTrim.getMatrixAt(0, matrix);
    robeTrim.getMorphAt(0, morph);
    const hem = [...new Set(geometry.index.array)].map(index => {
      const point = new Vector3().fromBufferAttribute(geometry.attributes.position, index);
      for (const [target, positions] of geometry.morphAttributes.position.entries()) {
        point.addScaledVector(offset.fromBufferAttribute(positions, index), morph.morphTargetInfluences[target]);
      }
      return point.applyMatrix4(matrix);
    });
    foot.getMatrixAt(0, matrix);
    return { hem, boot: new Vector3().setFromMatrixPosition(matrix) };
  };
  const low = hem => Math.min(...hem.map(point => point.y));
  const span = (hem, axis) => Math.max(...hem.map(point => point[axis])) - Math.min(...hem.map(point => point[axis]));
  const idle = sample();
  assert.ok(low(idle.hem) > idle.boot.y && low(idle.hem) < idle.boot.y + 0.7);
  assert.deepEqual(sample({}, { castKind: 'attack' }).hem, idle.hem);
  const walking = sample({ stride: Math.PI / 3, gait: 1 });
  const running = sample({ stride: Math.PI / 3, gait: 1, run: 1 });
  assert.ok(span(running.hem, 'z') > span(walking.hem, 'z') && span(walking.hem, 'z') > span(idle.hem, 'z'));
  for (let phase = 0; phase < Math.PI * 2; phase += Math.PI / 12) {
    assert.ok(low(sample({ stride: phase, gait: 1, run: 1 }).hem) > 0);
  }
  assert.deepEqual(sample({ stride: Math.PI / 3 }).hem, idle.hem);

  const seated = sample({}, { state: 'food' });
  assert.ok(low(seated.hem) > 0 && Math.max(...seated.hem.map(point => point.z)) > Math.max(...idle.hem.map(point => point.z)));
  const riding = sample({}, { mounted: true });
  assert.ok(low(riding.hem) > riding.boot.y + 4);
  assert.ok(span(riding.hem, 'x') > span(idle.hem, 'x'));
});

test('各角色形态有独立的蹬地、收腿、伸腿与落地姿态，第三人称使用同一离地高度', () => {
  let form;
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false, modelFor: () => ({ form }) });
  const matrix = new Matrix4();
  const floor = () => 15;
  for (const name of ['humanoid', 'robe', 'dracthyr', 'demon', 'bear', 'cat', 'wolf', 'moonkin', 'tree']) {
    form = name;
    const unit = { id: 1, cls: 'warrior', role: 'melee', side: 'p', x: 0, y: 0, manualYaw: 0 };
    const frame = (progress, chase = false) => {
      const lift = progress >= 0 && progress < 1 ? 40 * progress * (1 - progress) : 0;
      const controlJump = progress < 0 ? null : { unit, progress, lift };
      const pose = figures.sync([unit], 30 + progress / 2, floor, [], chase ? unit : null, { ...jumpView, controlJump });
      const batch = name === 'wolf' ? figures.spirit : figures.solid;
      const mesh = name === 'moonkin' ? batch.block : name === 'tree' ? batch.head : batch.foot;
      const footIndex = name === 'moonkin' ? 1 : name === 'tree' ? 3 : 0;
      mesh.getMatrixAt(footIndex, matrix);
      return { pose, position: matrix.toArray(), local: matrix.premultiply(figures.root.matrix.clone().invert()).toArray() };
    };
    const idle = frame(-0.1, true);
    const launch = frame(0.12);
    const tuck = frame(0.46);
    const chaseTuck = frame(0.46, true);
    const reach = frame(0.82);
    const land = frame(1.072);
    const recovered = frame(1.25);

    for (const phase of [launch, tuck, reach, land]) {
      assert.ok(phase.local.some((value, index) => Math.abs(value - idle.local[index]) > 0.1), name);
    }
    assert.ok(tuck.local[13] > reach.local[13] + 0.3, name);
    assert.deepEqual(chaseTuck.position, tuck.position, name);
    assert.ok(chaseTuck.pose.y > idle.pose.y + 9, name);
    assert.equal(chaseTuck.pose.floor, floor(), name);
    assert.deepEqual(recovered.position, idle.position, name);
  }
});

test('坐骑保持骑手贴合鞍点，收蹄和前后落地使用不同姿态', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const unit = { id: 1, cls: 'warrior', role: 'melee', side: 'p', x: 0, y: 0, manualYaw: 0.8, mounted: true };
  const mount = new Matrix4(), part = new Matrix4();
  const hoofColor = new Color(0x28232a), color = new Color();
  const drawMount = figures.drawMount;
  figures.drawMount = function (...args) {
    mount.copy(this.root.matrix);
    return drawMount.apply(this, args);
  };
  const frame = (progress, lift) => {
    const controlJump = progress < 0 ? null : { unit, progress, lift };
    figures.sync([unit], 30 + progress / 2, () => 0, [], null, { ...jumpView, controlJump });
    const saddle = new Vector3(0, 22, 0).applyMatrix4(mount);
    const hips = new Vector3(0, 11.8, 0).applyMatrix4(figures.root.matrix);
    assert.ok(saddle.distanceTo(hips) < 1e-8, `鞍点 ${progress}`);
    const hooves = [];
    const blocks = figures.solid.block;
    for (let index = 0; index < blocks.count; index++) {
      blocks.getColorAt(index, color);
      if (Math.abs(color.r - hoofColor.r) > 1e-6 || Math.abs(color.g - hoofColor.g) > 1e-6 || Math.abs(color.b - hoofColor.b) > 1e-6) continue;
      blocks.getMatrixAt(index, part);
      const point = new Vector3().setFromMatrixPosition(part).applyMatrix4(mount.clone().invert());
      hooves.push(point.y);
    }
    assert.equal(hooves.length, 4);
    return hooves;
  };

  const idle = frame(-0.1, 0);
  const tucked = frame(0.46, 9.94);
  const frontLanding = frame(1.072, 0);
  const rearLanding = frame(1.132, 0);
  assert.ok(tucked.every((height, i) => height > idle[i] + 1));
  assert.ok(frontLanding[1] > rearLanding[1] && frontLanding[0] < rearLanding[0]);
  assert.deepEqual(frame(1.25, 0), idle);
});

test('战歌跳点在普通跳跃计时结束后保持空中姿态，触地后恢复', () => {
  const sim = createSimulation(createCanyonRules());
  sim.reset();
  sim.t = 30;
  const { a, b } = headquarters.p.jumps[0];
  const unit = Object.assign(sim.add('p', 'melee', 'steady', null, 'warrior'), a, { riseUntil: 0 });
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  assert.ok(sim.takeControl(unit.id, Math.atan2(b.x - a.x, b.y - a.y)));
  const sync = () => {
    const progress = sim.controlJumpProgress(unit);
    figures.sync([unit], sim.t, sim.elevationAt, [], null, {
      ...jumpView,
      controlJump: progress == null ? null : { unit, progress, lift: sim.controlJumpHeight(unit) },
    });
    return figures.views.get(unit).state.jumpTop;
  };
  const step = () => {
    sim.t += dt;
    sim.updateUnit(unit, dt);
    return sync();
  };
  sync();
  sim.setControlInput(1, 0);
  sim.queueControlJump();
  assert.ok(Number.isFinite(step()));
  assert.ok(unit.transit?.committed);
  sim.setControlInput(0, 0);
  let keptPosePastArc = false;
  for (let frame = 0; frame < 120 && unit.transit; frame++) {
    const top = step();
    if (unit.transit && sim.controlJumpProgress(unit) >= 1) {
      assert.ok(Number.isFinite(top));
      keptPosePastArc = true;
    }
  }
  assert.ok(keptPosePastArc);
  assert.equal(unit.floor, b.floor);
  assert.ok(Number.isFinite(step()));
  for (let frame = 0; frame < 8; frame++) step();
  assert.equal(sync(), undefined);
});
