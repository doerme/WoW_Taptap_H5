
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Color, Matrix4, Scene, Vector3 } from '../lib/three/three.module.min.js';
import { projectileColors } from '../js/combat-fx.js';
import equipment from '../js/equipment-appearances.js';
import { defaultEquipment, UnitFigures } from '../js/unit-figures.js';
import { riderLift, unitForm } from '../js/unit-forms.js';
import { isWearableForm } from '../js/unit-biped.js';

const classData = readFileSync(new URL('../data.js', import.meta.url), 'utf8');
const { CLASSES, CLASS_ORDER } = new Function(classData + '\nreturn { CLASSES, CLASS_ORDER };')();
globalThis.CLASSES = CLASSES;

const appearances = equipment.appearances();
const draw = (figures, form, outfit, unit = {}, pose = {}) => figures.drawUnit(
  { id: 1, cls: 'pwar', role: 'melee', side: 'p', x: 0, y: 0, ...unit },
  { form, yaw: 0, stride: 0, gait: 0, revivedAt: -Infinity, ...pose },
  1, 0, {}, outfit, true,
);

test('手光分别跟随两只手，随施法派系换色，并在施法结束后消失', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const glows = figures.handGlows;
  const position = new Matrix4();
  const tint = new Color();
  const sizeOf = () => {
    glows.getMatrixAt(0, position);
    return new Vector3().setFromMatrixColumn(position, 0).length();
  };
  for (const form of ['humanoid', 'robe', 'dracthyr', 'moonkin', 'tree', 'bear', 'cat', 'wolf']) {
    reset(figures);
    draw(figures, form, undefined, {
      castKind: 'attack', castStyle: 'bolt', castSkill: { fxSchool: 'water' }, handGlowSchool: 'fire', spellPoseUntil: 1.25,
    });
    assert.equal(glows.count, 2, form);
    const centers = [0, 1].map(i => {
      glows.getColorAt(i, tint);
      const water = new Color(projectileColors.water);
      assert.ok(Math.abs(tint.r / tint.b - water.r / water.b) < 1e-5, form);
      glows.getMatrixAt(i, position);
      return new Vector3().setFromMatrixPosition(position);
    });
    assert.ok(centers[0].distanceTo(centers[1]) > 3, form);
  }

  reset(figures);
  draw(figures, 'robe', undefined, { spellPoseUntil: 1.28, handGlowSchool: 'bolt' });
  assert.equal(glows.count, 1);
  const fullSize = sizeOf();
  glows.getColorAt(0, tint);
  const lightning = new Color(projectileColors.lightning);
  assert.ok(Math.abs(tint.r / tint.b - lightning.r / lightning.b) < 1e-5);
  reset(figures);
  draw(figures, 'robe', undefined, { spellPoseUntil: 1.04, handGlowSchool: 'bolt' });
  assert.ok(sizeOf() < fullSize);

  for (const action of [{ spellPoseUntil: 1 }, { mountCastUntil: 2 }, { mounted: true, spellPoseUntil: 2 },
    { dead: true, deadT: 0.2, castKind: 'attack' }, { weaponStrike: { time: 0.9, hand: 1, yaw: 0 } }]) {
    reset(figures);
    draw(figures, 'humanoid', undefined, { ...action, handGlowSchool: 'fire' });
    assert.equal(glows.count, 0);
  }
});

test('释放时只抬右手并保留右手光效，随后平滑落下', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const pose = figures.biped;
  const place = pose.place.bind(pose);
  const wrists = [];
  pose.place = (name, ...args) => {
    const matrix = place(name, ...args);
    if (name === 'wrist') wrists.push(new Vector3().setFromMatrixPosition(matrix));
    return matrix;
  };
  const handPositions = unit => {
    reset(figures);
    wrists.length = 0;
    draw(figures, 'humanoid', undefined, unit);
    return wrists.slice();
  };
  const ready = handPositions({ castKind: 'attack' });
  assert.equal(figures.handGlows.count, 2);
  const resting = handPositions({});
  const releaseAtPeak = { spellPoseAt: 0.90, spellPoseUntil: 1.20, handGlowSchool: 'fire' };
  const peak = handPositions({ ...releaseAtPeak, spellPoseFromCast: true });
  assert.equal(figures.handGlows.count, 1);
  assert.ok(peak[1].y > ready[1].y + 4);
  assert.ok(peak[0].y < ready[0].y);
  const matrix = new Matrix4();
  figures.handGlows.getMatrixAt(0, matrix);
  assert.ok(new Vector3().setFromMatrixPosition(matrix).distanceTo(peak[1]) < 2);
  const instant = handPositions(releaseAtPeak);
  assert.deepEqual(instant[0], resting[0]);
  assert.ok(instant[1].y > resting[1].y + 8);
  const end = handPositions({ ...releaseAtPeak, spellPoseAt: 0.701, spellPoseUntil: 1.001 });
  assert.ok(end[1].distanceTo(resting[1]) < 0.1);

  for (const form of ['robe', 'dracthyr', 'moonkin', 'tree', 'bear', 'cat', 'wolf']) {
    reset(figures);
    draw(figures, form, undefined, releaseAtPeak);
    assert.equal(figures.handGlows.count, 1, form);
    figures.handGlows.getMatrixAt(0, matrix);
    assert.ok(new Vector3().setFromMatrixPosition(matrix).x > 0, form);
  }
});

function reset(figures) {
  for (const mesh of figures.meshes) mesh.count = 0;
}

function signature(figures) {
  return JSON.stringify(Object.entries(figures.solid).flatMap(([shape, mesh]) =>
    Array.from({ length: mesh.count }, (_, index) => {
      const offset = index * 16;
      return [shape, ...mesh.instanceMatrix.array.slice(offset, offset + 16)];
    }),
  ));
}

test('全部目录外观可绘制，同槽同类具有不同的实例几何', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false, forceEquipmentDetail: true });
  const groups = new Map();
  for (const item of appearances) {
    assert.ok(item.geometry, item.id);
    let slots;
    let group;
    if (item.grip) {
      assert.equal(item.geometry.model, item.model, item.id);
      assert.ok(Number.isInteger(item.geometry.cut), item.id);
      if (item.mainHand) slots = { mainHand: item.id };
      else {
        const match = appearances.find(candidate => candidate.model === item.model && candidate.mainHand);
        const mainHand = item.spec ? equipment.specTemplateFor(item.spec).slots.mainHand : match?.id ?? 'miststeel-sword';
        slots = { mainHand, offHand: item.id };
      }
      group = item.model + ':' + item.grip;
    } else {
      const { slot, width, length } = item.geometry;
      assert.ok(Object.hasOwn(equipment.slots, slot) && width > 0 && length > 0, item.id);
      slots = { [slot]: item.id };
      group = slot + ':' + (item.armorType || 'cloak');
    }
    reset(figures);
    draw(figures, 'humanoid', equipment.resolve(slots));
    const geometry = signature(figures);
    const seen = groups.get(group) ?? new Map();
    assert.ok(!seen.has(geometry), item.id + ' 与 ' + seen.get(geometry) + ' 的实例几何相同');
    seen.set(geometry, item.id);
    groups.set(group, seen);
    for (const mesh of Object.values(figures.solid)) {
      assert.ok(mesh.count <= mesh.instanceMatrix.count, item.id + ' ' + mesh.name);
      assert.ok(mesh.instanceMatrix.array.slice(0, mesh.count * 16).every(Number.isFinite), item.id);
    }
  }
});

test('龙人保留披风选择，切到可穿戴披风的形态即恢复显示', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const template = equipment.templateFor('唤魔师');
  const { back, ...armor } = template.slots;
  const outfit = equipment.resolve({ ...armor, back, mainHand: 'wow-22631' });
  const withoutCloak = equipment.resolve({ ...armor, mainHand: 'wow-22631' });
  const dragon = { cls: 'devastation', role: 'ranged', castKind: 'attack' };
  draw(figures, 'dracthyr', withoutCloak, dragon);
  const dragonNoCloak = signature(figures);
  reset(figures);
  draw(figures, 'dracthyr', outfit, dragon);
  assert.equal(signature(figures), dragonNoCloak);
  assert.equal(outfit.back.id, back);

  reset(figures);
  draw(figures, 'humanoid', withoutCloak, dragon);
  const humanNoCloak = signature(figures);
  reset(figures);
  draw(figures, 'humanoid', outfit, dragon);
  assert.notEqual(signature(figures), humanNoCloak);

  for (const form of ['bear', 'cat', 'wolf', 'moonkin', 'tree']) {
    assert.equal(isWearableForm(form), false);
    reset(figures);
    draw(figures, form);
    const base = Object.values(form === 'wolf' ? figures.spirit : figures.solid).map(mesh => mesh.count);
    reset(figures);
    draw(figures, form, outfit);
    assert.deepEqual(Object.values(form === 'wolf' ? figures.spirit : figures.solid).map(mesh => mesh.count), base, form);
  }
});

test('满套混搭、挥击、展翼和骑乘可在实例批次内绘制', () => {
  const capacity = 80;
  const figures = new UnitFigures(new Scene(), capacity, { showIndicators: false, forceEquipmentDetail: true });
  const builds = [
    ['humanoid', { cls: 'fdk' }, {
      head: 'pale-rider-head', shoulder: 'pale-rider-shoulder', chest: 'redforge-chest',
      legs: 'ironhold-legs', hands: 'pale-rider-hands', back: 'wow-15138',
      mainHand: 'wow-19019', offHand: 'miststeel-sword',
    }],
    ['humanoid', { cls: 'pwar' }, { mainHand: 'wow-17068', offHand: 'wow-32375' }],
    ['humanoid', { cls: 'warrior' }, { mainHand: 'wow-22691' }],
    ['robe', { cls: 'firemage', role: 'ranged' }, {
      head: 'starweave-head', shoulder: 'netherwind-shoulder', chest: 'dawnweave-chest',
      legs: 'netherwind-legs', hands: 'netherwind-hands', back: 'wow-15138',
      mainHand: 'wow-19861', offHand: 'wow-19366',
    }],
    ['dracthyr', { cls: 'devastation', role: 'ranged' }, {
      ...equipment.templateFor('唤魔师').slots, mainHand: 'wow-22631',
    }],
    ...CLASS_ORDER.map(cls => {
      const unit = { cls, role: CLASSES[cls].role };
      return [unitForm(unit, 1, {}), unit, equipment.specTemplateFor(cls).slots];
    }),
  ];
  for (const [form, unit, slots] of builds) {
    const outfit = equipment.resolve(slots);
    for (const action of [{}, { castKind: 'attack' }, { weaponStrike: { time: 0.97, hand: -1, yaw: 0.2 } }, { mounted: true }]) {
      const actualForm = unitForm({ ...unit, ...action }, 1, { form });
      reset(figures);
      for (let i = 0; i < capacity; i++) {
        const pose = draw(figures, actualForm, outfit, { ...unit, ...action, id: i + 1 }, { stride: 1.3, gait: 1 });
        assert.ok(Number.isFinite(pose.y) && pose.top > pose.y);
        if (action.mounted) assert.ok(pose.top >= 30 + riderLift(actualForm, {}) - 1.15);
      }
      for (const mesh of figures.meshes) {
        assert.ok(mesh.count <= mesh.instanceMatrix.count, `${unit.cls}/${actualForm} ${mesh.name}`);
        assert.ok(mesh.instanceMatrix.array.slice(0, mesh.count * 16).every(Number.isFinite));
      }
    }
  }
});

test('四种德鲁伊形态只显示为该形态制作的装备，近景追加细节', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  for (const cls of ['gdruid', 'fdruid', 'rdruid', 'bdruid']) {
    const unit = { cls, role: CLASSES[cls].role, castKind: 'attack' };
    const form = unitForm(unit, 1, {});
    const { head, shoulder, chest } = equipment.specTemplateFor(cls).slots;
    reset(figures);
    draw(figures, form, undefined, unit);
    const base = signature(figures);
    const other = cls === 'gdruid' ? 'fdruid' : 'gdruid';
    reset(figures);
    draw(figures, form, equipment.resolve(equipment.specTemplateFor(other).slots), unit);
    assert.equal(signature(figures), base, cls);
    for (const [slot, id] of Object.entries({ head, shoulder, chest })) {
      reset(figures);
      const outfit = equipment.resolve({ [slot]: id });
      draw(figures, form, outfit, unit);
      const far = signature(figures);
      assert.notEqual(far, base, `${cls}/${slot}`);
      figures.forceEquipmentDetail = true;
      reset(figures);
      draw(figures, form, outfit, unit);
      assert.notEqual(signature(figures), far, `${cls}/${slot}`);
      figures.forceEquipmentDetail = false;
    }
  }
});

test('双手握持的肘腕保持段长，空槽仍使用专精默认武器', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const outfit = equipment.resolve({ mainHand: 'wow-22691' });
  draw(figures, 'humanoid', outfit, { cls: 'warrior', weaponStrike: { time: 0.96, hand: 1, yaw: 0 } });
  const { bones } = figures.biped;
  const position = bone => new Vector3().setFromMatrixPosition(bones[bone].matrixWorld);
  assert.ok(Math.abs(position('shoulder').distanceTo(position('elbow')) - 4.24) < 1e-6);
  assert.ok(Math.abs(position('elbow').distanceTo(position('wrist')) - 4) < 1e-6);
  assert.equal(defaultEquipment({ cls: 'warrior' }, 'humanoid').grip, 'twoHanded');
  assert.equal(defaultEquipment({ cls: 'preservation', role: 'ranged' }, 'dracthyr').grip, 'fists');

  reset(figures);
  draw(figures, 'humanoid', undefined, { cls: 'warrior' });
  const defaultModel = signature(figures);
  reset(figures);
  draw(figures, 'humanoid', equipment.resolve({}), { cls: 'warrior' });
  assert.equal(signature(figures), defaultModel);
});

test('施法、召唤和骑乘把武器绘制一次并挂在对应的背部或腰部', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const sockets = [];
  const pose = figures.biped;
  const place = pose.place.bind(pose);
  pose.place = (name, parent, x, y, z, ...rotation) => {
    if (name === 'weapon') sockets.push({ parent, x, y, z });
    return place(name, parent, x, y, z, ...rotation);
  };
  const outfits = [
    ['humanoid', { mainHand: 'wow-22691', back: 'wow-15138' }, ['back']],
    ['humanoid', { mainHand: 'wow-19106' }, ['back']],
    ['humanoid', { mainHand: 'wow-19361' }, ['back']],
    ['humanoid', { mainHand: 'wow-19019', offHand: 'wow-32375' }, ['right', 'back']],
    ['humanoid', { mainHand: 'miststeel-dagger', offHand: 'wow-18816' }, ['right', 'left']],
    ['robe', { mainHand: 'amberlight-staff' }, ['back']],
    ['robe', { mainHand: 'wow-19861', offHand: 'wow-19366' }, ['right', 'left']],
    ['dracthyr', { mainHand: 'wow-22631' }, ['back']],
  ];
  for (const [form, slots, expected] of outfits) {
    const outfit = equipment.resolve(slots);
    for (const action of [{ castKind: 'attack' }, { spellPoseUntil: 1.1 }, { mountCastUntil: 2 }, { mounted: true }]) {
      reset(figures);
      sockets.length = 0;
      draw(figures, unitForm({ ...action, role: 'melee' }, 1, { form }), outfit, action);
      assert.equal(sockets.length, expected.length, slots.mainHand);
      sockets.forEach(({ parent, x, y, z }, i) => {
        assert.equal(parent, figures.root.matrix);
        if (expected[i] === 'back') assert.ok(z < -3.5 && y > 16);
        else assert.ok(Math.sign(x) === (expected[i] === 'right' ? 1 : -1) && Math.abs(x) >= 5 && y < 13);
      });
    }
    reset(figures);
    sockets.length = 0;
    draw(figures, form, outfit, { mountCastUntil: 1, spellPoseUntil: 1 });
    assert.ok(sockets.some(({ parent, y }) => parent !== figures.root.matrix || y < 17.8));
  }
});

test('双手随握柄挥过身前，单手与双持每击只挥动一侧手臂', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const pose = figures.biped;
  const gripArm = pose.gripArm.bind(pose);
  const wrists = [];
  pose.gripArm = (root, side, x, y, z, upper, lower, ranged) => {
    gripArm(root, side, x, y, z, upper, lower, ranged);
    const wrist = new Vector3(0, -lower, 0).applyMatrix4(pose.bones.elbow.matrixWorld);
    const grip = pose.gripPoint(side, ranged).clone().applyMatrix4(root);
    assert.ok(wrist.distanceTo(grip) < 1e-6);
    wrists.push(side);
  };
  const heavy = equipment.resolve({ mainHand: 'wow-22691' });
  const handPositions = [];
  for (const elapsed of [0, 0.19, 0.3, 0.42]) {
    reset(figures);
    wrists.length = 0;
    draw(figures, 'humanoid', heavy, { cls: 'warrior', weaponStrike: { time: 1 - elapsed, hand: 1, yaw: 0 } });
    assert.deepEqual(wrists, [-1, 1]);
    handPositions.push(pose.bones.weapon.position.x);
  }
  assert.ok(handPositions[0] > handPositions[3] && handPositions[1] < handPositions[3]);

  const shoulders = [];
  const place = pose.place.bind(pose);
  pose.place = (name, parent, x, y, z, ...rotation) => {
    if (name === 'shoulder') shoulders.push(rotation);
    return place(name, parent, x, y, z, ...rotation);
  };
  const shoulderPose = (outfit, weaponStrike) => {
    reset(figures);
    shoulders.length = 0;
    draw(figures, 'humanoid', outfit, { weaponStrike });
    return shoulders.slice();
  };
  const single = equipment.resolve({ mainHand: 'wow-19019', offHand: 'wow-32375' });
  const ready = shoulderPose(single, null);
  const strike = hand => ({ time: 0.9, hand, yaw: 0 });
  const main = shoulderPose(single, strike(-1));
  assert.deepEqual(main[0], ready[0]);
  assert.notDeepEqual(main[1], ready[1]);

  const dual = equipment.resolve({ mainHand: 'miststeel-dagger', offHand: 'wow-18816' });
  const off = shoulderPose(dual, strike(-1));
  assert.notDeepEqual(off[0], ready[0]);
  assert.deepEqual(off[1], ready[1]);
});
