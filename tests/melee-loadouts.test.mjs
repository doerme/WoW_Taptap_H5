import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { meleeLoadout, strikeMotion } from '../js/melee-loadouts.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js'].map(file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const { Sim, CLASSES } = new Function(scripts.join('\n') + '\nconst Sim = createSimulation(ArathiRules); return { Sim, CLASSES };')();

test('近战专精使用对应的武器和握法', () => {
  const grips = {
    twoHanded: ['warrior', 'retpal', 'bdk', 'udk'],
    shield: ['pwar', 'hpal'],
    dual: ['fdk', 'ensham', 'assassin', 'subtlety', 'havoc', 'vengeance'],
    fists: ['wwmonk', 'mwmonk'],
  };
  for (const [grip, classes] of Object.entries(grips)) {
    for (const cls of classes) assert.equal(meleeLoadout({ cls }).grip, grip, cls);
  }
  assert.equal(meleeLoadout({ cls: 'assassin' }).weapon, 'dagger');
  assert.equal(meleeLoadout({ cls: 'havoc' }).weapon, 'glaive');
});

test('实际近战出手更新朝向和攻击手，增益、远距离法术和缴械不触发挥击', () => {
  Sim.reset();
  const attacker = Sim.add('p', CLASSES.ensham.role, 'steady', null, 'ensham');
  const target = Sim.add('e', 'melee', 'steady', null, 'warrior');
  const attack = { s: CLASSES.ensham.skills.attacks[0] };
  Object.assign(attacker, { x: 300, y: 300 });
  Object.assign(target, { x: 318, y: 300 });
  Sim.t = 1;
  Sim.melee(attacker, target, attack);
  const first = attacker.weaponStrike;
  assert.deepEqual(first, { time: 1, yaw: Math.PI / 2, hand: 1 });
  Sim.t = 2;
  Sim.castTactical(attacker, target, { name: '增益', haste: 0.2 });
  assert.equal(attacker.weaponStrike, first);
  attacker.disarmT = 3;
  Sim.melee(attacker, target, attack);
  assert.equal(attacker.weaponStrike, first);
  target.x += 80;
  Sim.applySkillHit(attacker, target, { name: '测试远程伤害', cast: 1.5 }, 1);
  assert.equal(attacker.weaponStrike, first);
  target.x -= 80;
  Sim.t = 4;
  Sim.melee(attacker, target, attack);
  assert.equal(attacker.weaponStrike.hand, -1);
  assert.equal(strikeMotion(attacker.weaponStrike, 4, 'dual').force, 1);
  assert.equal(strikeMotion(attacker.weaponStrike, 4.4, 'dual').force, 0);
  Sim.spawn(attacker);
  assert.equal(attacker.weaponStrike, null);
});

test('瞬发施法、引导和召唤坐骑会结束旧挥击，并保留双持交替', () => {
  Sim.reset();
  const attacker = Sim.add('p', 'melee', 'steady', null, 'ensham');
  const target = Sim.add('e', 'melee', 'steady', null, 'warrior');
  const mage = Sim.add('p', 'ranged', 'steady', null, 'firemage');
  const hunter = Sim.add('p', 'ranged', 'steady', null, 'markhunter');
  const dh = Sim.add('p', 'scout', 'steady', null, 'havoc');
  for (const unit of [attacker, mage, hunter, dh]) Object.assign(unit, { x: 300, y: 300 });
  Object.assign(target, { x: 318, y: 300 });
  const [stormstrike, lavaLash, lightningBolt] = CLASSES.ensham.skills.attacks;

  Sim.t = 10;
  Sim.melee(attacker, target, { s: stormstrike });
  assert.equal(attacker.weaponStrike.hand, 1);
  Sim.melee(attacker, target, { s: lightningBolt });
  assert.equal(attacker.weaponStrike, null);
  assert.equal(attacker.spellPoseUntil, Sim.t + 0.3);
  assert.equal(attacker.spellPoseAt, Sim.t);
  assert.equal(attacker.spellPoseFromCast, false);
  assert.equal(attacker.handGlowSchool, 'bolt');
  Sim.melee(attacker, target, { s: lavaLash });
  assert.equal(attacker.weaponStrike.hand, -1);
  assert.equal(attacker.spellPoseUntil, 0);

  const fireBlast = Sim.controlSkills(mage).find(entry => entry.skill.name === '火焰冲击');
  assert.equal(Sim.castControlled(mage, fireBlast, target, 0), true);
  assert.equal(mage.spellPoseUntil, Sim.t + 0.3);
  assert.equal(mage.handGlowSchool, 'fire');
  assert.equal(mage.castKind, '');
  Sim.playSpellPose(hunter);
  Sim.shoot(hunter, target, { s: CLASSES.markhunter.skills.attacks[0] });
  assert.equal(hunter.spellPoseUntil, 0);

  Sim.melee(dh, target, { s: CLASSES.havoc.skills.attacks[0] });
  Sim.beginCast(dh, 'attack', CLASSES.havoc.skills.burst, true, target, null, 1);
  assert.equal(dh.castKind, 'channel');
  assert.equal(dh.castStyle, 'fel');
  assert.equal(dh.weaponStrike, null);
  assert.ok(Sim.breakCast(dh, dh, 'movement'));
  assert.equal(dh.spellPoseUntil, 0);

  Sim.t += 4;
  assert.equal(Sim.toggleControlMount(attacker, false), '');
  assert.ok(attacker.mountCastUntil > Sim.t);
  assert.equal(attacker.weaponStrike, null);
  Sim.toggleControlMount(attacker, false);
  assert.equal(attacker.mountCastUntil, 0);
  assert.equal(attacker.weaponStrike, null);
  Sim.melee(attacker, target, { s: stormstrike });
  assert.equal(attacker.weaponStrike.hand, 1);
});

test('读条转为瞬发、瞬发治疗和没有弹道的法术都记录手光派系', () => {
  Sim.reset();
  Sim.t = 10;
  const shaman = Sim.add('p', 'ranged', 'steady', null, 'rstsham');
  const friend = Sim.add('p', 'melee', 'steady', null, 'warrior');
  const dk = Sim.add('e', 'melee', 'steady', null, 'fdk');
  Object.assign(shaman, { x: 300, y: 300 });
  Object.assign(friend, { x: 316, y: 300, hp: friend.maxHp * 0.65 });
  Object.assign(dk, { x: 320, y: 300 });
  shaman.instantT = Sim.t + 1;
  Sim.beginCast(shaman, 'attack', CLASSES.shaman.skills.burst, true, dk, null, 1);
  assert.equal(shaman.castStyle, 'bolt');
  Sim.finishCast(shaman);
  assert.equal(shaman.handGlowSchool, 'earth');
  assert.equal(shaman.spellPoseFromCast, false);
  assert.equal(Sim.castSupport(shaman, friend, CLASSES.rstsham.skills.support, true), true);
  assert.equal(shaman.handGlowSchool, 'water');
  Sim.castTactical(dk, shaman, CLASSES.fdk.skills.tactical);
  assert.equal(dk.handGlowSchool, 'shadow');
});

test('读条和引导成功结束时触发释放动作，打断或失去目标时直接收势', () => {
  Sim.reset();
  Sim.t = 10;
  const mage = Sim.add('p', 'ranged', 'steady', null, 'firemage');
  const shaman = Sim.add('p', CLASSES.rstsham.role, 'steady', null, 'rstsham');
  const dh = Sim.add('p', 'scout', 'steady', null, 'havoc');
  const enemy = Sim.add('e', 'melee', 'steady', null, 'warrior');
  for (const caster of [mage, shaman, dh]) Object.assign(caster, { x: 300, y: 300 });
  Object.assign(enemy, { x: 318, y: 300 });
  const fireball = CLASSES.firemage.skills.attacks[0];
  const finish = (unit, school) => {
    Sim.t = unit.castT;
    Sim.finishCast(unit);
    assert.equal(unit.castKind, '');
    assert.equal(unit.spellPoseAt, Sim.t);
    assert.equal(unit.spellPoseUntil, Sim.t + 0.3);
    assert.equal(unit.handGlowSchool, school);
    assert.equal(unit.spellPoseFromCast, true);
  };

  Sim.beginCast(mage, 'attack', fireball, false, enemy, null, 1);
  assert.equal(mage.spellPoseUntil, 0);
  finish(mage, 'fire');
  assert.equal(Sim.shots.at(-1).skill, fireball);

  mage.hp = mage.maxHp * 0.55;
  Sim.beginCast(shaman, 'heal', CLASSES.rstsham.skills.heal, false, null, [mage]);
  finish(shaman, 'water');
  assert.ok(mage.hp > mage.maxHp * 0.55);

  const eyeBeam = CLASSES.havoc.skills.burst;
  Sim.beginCast(dh, 'attack', eyeBeam, true, enemy, null, 1);
  assert.equal(dh.castKind, 'channel');
  finish(dh, 'fel');

  Sim.beginCast(dh, 'attack', eyeBeam, true, enemy, null, 1);
  assert.ok(Sim.breakCast(dh, dh, 'movement'));
  Sim.finishCast(dh);
  assert.equal(dh.spellPoseUntil, 0);

  Sim.beginCast(mage, 'attack', fireball, false, enemy, null, 1);
  enemy.dead = true;
  Sim.t = mage.castT;
  Sim.finishCast(mage);
  assert.equal(mage.spellPoseUntil, 0);
  assert.equal(Sim.shots.length, 1);
});
