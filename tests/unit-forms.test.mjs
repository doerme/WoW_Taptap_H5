import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assignBattleModelGenders, formHeight, isHumanForm, unitForm } from '../js/unit-forms.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js'].map(file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const { Sim, CLASSES } = new Function(scripts.join('\n') + '\nconst Sim = createSimulation(ArathiRules); return { Sim, CLASSES };')();

test('按专精保留四种德鲁伊形态、龙人和法袍', () => {
  const forms = ['gdruid', 'fdruid', 'bdruid', 'rdruid'].map(cls => unitForm({ cls }, 0));
  assert.deepEqual(forms, ['bear', 'cat', 'moonkin', 'tree']);
  assert.ok(formHeight('cat') < formHeight('bear'));
  assert.ok(formHeight('tree') > formHeight('robe'));
  for (const cls of ['frostmage', 'discpriest', 'affwarlock', 'elsham', 'rstsham']) {
    assert.equal(unitForm({ cls }, 0), 'robe');
  }
  for (const cls of ['preservation', 'devastation']) {
    assert.equal(unitForm({ cls }, 0), 'dracthyr');
  }
  assert.equal(unitForm({ cls: 'markhunter' }, 0), 'humanoid');
  assert.equal(unitForm({ cls: 'ensham' }, 0), 'humanoid');
});

test('每局为双方人形阵容抽取体型比例，复活继续使用同一体型', () => {
  const lineup = ['warrior', 'pwar', 'retpal', 'markhunter', 'wwmonk', 'firemage', 'elsham', 'discpriest',
    'assassin', 'fdk', 'devastation', 'gdruid', 'fdruid'];
  for (const [roll, expected] of [[0, 3], [40, 7]]) {
    Sim.reset();
    for (const side of ['p', 'e']) {
      for (const cls of lineup) Sim.add(side, CLASSES[cls].role, 'steady', null, cls);
    }
    const guard = Sim.add('p', 'melee', 'steady', null, 'warrior');
    guard.npc = 'guard';
    const original = Sim.units.slice();
    let first = true;
    assignBattleModelGenders(Sim.units, Sim.t, count => {
      if (!first) return count - 1;
      first = false;
      assert.equal(count, 41);
      return roll;
    });
    assert.deepEqual(Sim.units, original);
    for (const side of ['p', 'e']) {
      const roster = Sim.units.filter(unit => unit.side === side && !unit.npc);
      const humans = roster.filter(unit => isHumanForm(unitForm(unit, Sim.t)));
      assert.equal(humans.filter(unit => unit.modelGender === 'female').length, expected);
      assert.equal(humans.filter(unit => unit.modelGender === 'male').length, 10 - expected);
      assert.ok(roster.every(unit => unit.modelGender === 'female' || unit.modelGender === 'male'));
      for (const unit of roster) {
        const gender = unit.modelGender;
        Sim.spawn(unit);
        assert.equal(unit.modelGender, gender);
      }
    }
    assert.equal(guard.modelGender, undefined);
  }
});

test('幽魂之狼仅影响施法者，其他加速和复活不会保留狼形', () => {
  const shamans = ['rstsham', 'elsham', 'ensham'].filter(cls => CLASSES[cls].skills.mobility?.visualForm === 'wolf');
  assert.ok(shamans.includes('rstsham'));
  for (const cls of shamans) {
    Sim.reset();
    const shaman = Sim.add('p', CLASSES[cls].role, 'steady', null, cls);
    const ally = Sim.add('p', 'melee', 'steady', null, 'warrior');
    ally.x = shaman.x;
    ally.y = shaman.y;
    const skill = CLASSES[cls].skills.mobility;
    const original = unitForm(shaman, Sim.t);
    Sim.t = 5;
    Sim.castTactical(shaman, null, skill);
    const until = Sim.t + skill.hasteT;
    assert.equal(shaman.ghostWolfUntil, until);
    assert.equal(unitForm(shaman, until - 0.1), 'wolf');
    assert.equal(unitForm(ally, Sim.t), 'humanoid');
    assert.equal(ally.hasteT, until);
    Sim.t += 1;
    Sim.castTactical(shaman, null, { name: '额外加速', haste: 0.5, hasteT: 10 });
    assert.ok(shaman.hasteT > until);
    assert.equal(unitForm(shaman, until), original);
    Sim.spawn(shaman);
    assert.equal(shaman.ghostWolfUntil, 0);
    assert.equal(unitForm(shaman, Sim.t), original);
  }
});

test('复仇施放时进入恶魔形态，浩劫完成眼棱才变身，变身会到期并随复活清除', () => {
  Sim.reset();
  Sim.t = 5;
  const tank = Sim.add('p', 'melee', 'steady', null, 'vengeance');
  const havoc = Sim.add('p', 'scout', 'steady', null, 'havoc');
  const target = Sim.add('e', 'melee', 'steady', null, 'warrior');
  const eyeBeam = CLASSES.havoc.skills.burst;
  Sim.applyCasterSkill(tank, CLASSES.vengeance.skills.burst);
  assert.equal(unitForm(tank, Sim.t), 'demon');
  assert.equal(unitForm(tank, tank.demonFormUntil), 'humanoid');
  Sim.beginCast(havoc, 'attack', eyeBeam, true, target, null, 10);
  Sim.breakCast(null, havoc, 'movement');
  assert.equal(unitForm(havoc, Sim.t), 'humanoid');
  Sim.beginCast(havoc, 'attack', eyeBeam, true, target, null, 10);
  Sim.t = havoc.castT;
  Sim.finishCast(havoc);
  assert.equal(unitForm(havoc, Sim.t), 'demon');
  Sim.spawn(havoc);
  assert.equal(unitForm(havoc, Sim.t), 'humanoid');
});
