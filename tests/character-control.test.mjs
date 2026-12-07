import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCanyonRules } from '../canyon.js';
import { createFrostpassRules } from '../frostpass.js';
import { PerspectiveCamera, Vector3 } from '../lib/three/three.module.min.js';
import { BattleCamera } from '../js/battle-camera.js';
import { headquarters } from '../js/canyon-map.js';
import { CharacterControls } from '../js/character-controls.js';
import { pixelEffectFor, pixelEffects, sceneEffectFor } from '../js/combat-fx.js';
import { skillEffectDefaults } from '../js/skill-effect-defaults.js';
import { forts, mineInteriors, towerBuildings } from '../js/frostpass-map.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const { CLASSES, CLASS_ORDER, ArathiRules, createSimulation } = new Function(
  scripts.join('\n') + '\nreturn { CLASSES, CLASS_ORDER, ArathiRules, createSimulation };'
)();

function setup(cls = 'warrior') {
  const sim = createSimulation(ArathiRules);
  sim.reset();
  sim.t = 30;
  sim.canHit = sim.projectileSight = () => true;
  const actor = sim.add('p', CLASSES[cls].role, 'steady', null, cls);
  const enemy = sim.add('e', 'melee', 'steady', null, 'warrior');
  const ally = sim.add('p', 'melee', 'steady', null, 'warrior');
  const x = 300, y = 300;
  Object.assign(actor, { x, y, riseUntil: 0, cd: 0, rage: 100, rageMax: 100 });
  if (actor.pet) Object.assign(actor.pet, { x, y: y + 10 });
  Object.assign(ally, { x: x + 15, y: y + 5, hp: ally.maxHp / 2 });
  Object.assign(enemy, { x: x + 16, y, castKind: 'attack' });
  assert.equal(sim.takeControl(actor.id, Math.PI / 2), true);
  return { sim, actor, enemy, ally };
}

function use(sim, actor, id, target) {
  sim.queueControlSkill(id, target?.id);
  sim.updateUnit(actor, 1 / 60);
}

test('每个专精的全部主动技能可从接管入口施放并触发已配特效（数量=设计拍板值）', () => {
  /* 主动技数量由设计拍板决定，不默认补齐：默认 6 键，邪DK（udk）拍板 5 键。 */
  const DECIDED_SKILL_COUNTS = { udk: 5 };
  const expectedSlots = ['attacks', 'heal', 'burst', 'survival', 'tactical', 'interrupt', 'support',
    'mobility', 'mitigate', 'taunt', 'breath', 'fur', 'springTotem'];
  for (const cls of CLASS_ORDER) {
    const initial = setup(cls);
    const entries = initial.sim.controlSkills(initial.actor);
    assert.equal(entries.length, DECIDED_SKILL_COUNTS[cls] ?? 6, cls);
    assert.equal(entries.length, expectedSlots.flatMap(slot => CLASSES[cls].skills?.[slot] || []).length, cls);
    assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length, cls);
    for (const { id, skill, target, slot } of entries) {
      const { sim, actor, enemy, ally } = setup(cls);
      if (slot === 'mobility') enemy.x = actor.x + Math.min(skill.range || 110, 110);
      if (skill.soulburn) sim.addDot(enemy, CLASSES[cls].skills.attacks[0], actor);
      use(sim, actor, id, target === 'ally' ? ally : enemy);
      assert.equal(sim.control.message, skill.name, cls + ' ' + skill.name);
      if (actor.castKind === 'channel') sim.channelHit(actor);
      if (actor.castKind) {
        sim.t = actor.castT;
        sim.finishCast(actor);
      }
      if (skill.petBite || skill.kind === 'intimidate') sim.updatePets(1 / 60);
      sim.updateShots(1);
      const preset = skillEffectDefaults[cls]?.[id];
      const events = [...sim.fx, ...sim.zones, actor.auraVisual]
        .filter(event => event?.fxSkill === id && event.fxClass === cls);
      assert.ok(events.some(event => {
        if (skill.visualScene && sceneEffectFor(event, {})?.effect === skill.visualScene) return true;
        const kind = event.kind === 'chain' ? 'hit' : event.kind;
        const effect = preset?.[kind]?.effect;
        return Boolean(effect && pixelEffectFor({ ...event, kind }, {})?.[0] === pixelEffects[effect]);
      }), cls + ' ' + skill.name);
    }
  }
});

test('所有指定他人目标的主动技能都有实际出手轨迹', () => {
  for (const cls of CLASS_ORDER) {
    const initial = setup(cls);
    for (const { id, skill, target, slot } of initial.sim.controlSkills(initial.actor)) {
      if (target === 'self' || target === 'direction') continue;
      const { sim, actor, enemy, ally } = setup(cls);
      if (slot === 'mobility') enemy.x = actor.x + Math.min(skill.range || 110, 110);
      if (skill.soulburn) sim.addDot(enemy, CLASSES[cls].skills.attacks[0], actor);
      const recipient = target === 'ally' ? ally : enemy;
      use(sim, actor, id, recipient);
      assert.equal(sim.control.message, skill.name);
      if (actor.castKind === 'channel') sim.channelHit(actor);
      else if (actor.castKind) {
        sim.t = actor.castT;
        sim.finishCast(actor);
      }
      if (skill.petBite || skill.kind === 'intimidate') sim.updatePets(1 / 60);
      sim.updateShots(1);
      const direct = sim.fx.filter(fx => fx.kind === 'skillTravel' && (fx.from.unit === actor || fx.from.unit === actor.pet));
      const links = sim.fx.filter(fx => fx.travelPoints?.[0].unit === actor);
      const recipients = [...direct.map(fx => fx.to.unit), ...links.flatMap(fx => fx.travelPoints.slice(1).map(point => point.unit))];
      assert.ok(recipients.includes(recipient), cls + ' ' + skill.name);
      assert.ok(direct.length + links.length <= 2, cls + ' ' + skill.name);
    }
  }
});

function castAndResolve(sim, actor, id, target) {
  actor.cd = 0;
  use(sim, actor, id, target);
  const skill = sim.controlSkills(actor).find(entry => entry.id === id).skill;
  assert.equal(sim.control.message, skill.name);
  if (actor.castKind) {
    sim.t = actor.castT;
    sim.finishCast(actor);
  }
  sim.updateShots(1);
}

test('压制强化在原目标的对应终结技命中时消耗', () => {
  for (const [cls, lead, follow] of [
    ['warrior', 'attacks:压制', 'attacks:致死打击'],
  ]) {
    const { sim, actor, enemy } = setup(cls);
    const otherEnemy = sim.add('e', 'melee', 'steady', null, 'warrior');
    Object.assign(otherEnemy, { x: enemy.x, y: enemy.y + 10 });
    castAndResolve(sim, actor, lead, enemy);
    const bonus = actor.attackCombo;
    assert.equal(bonus.target, enemy);
    assert.equal(bonus.skill, follow.split(':')[1]);
    castAndResolve(sim, actor, follow, otherEnemy);
    assert.equal(actor.attackCombo, bonus);
    castAndResolve(sim, actor, follow, enemy);
    assert.equal(actor.attackCombo, null);
  }
});

test('射击猎百发百中窗口：读条瞬发', () => {
  const { sim, actor, enemy } = setup('markhunter');
  use(sim, actor, 'burst');                          // 手动开窗不受 AI 集火门槛约束
  assert.equal(actor.trueshotT, sim.t + CLASSES.markhunter.skills.burst.burstT);
  actor.cd = 0;                                      // 过开窗公共 CD（测试跳帧跳表），仍在 10s 窗口内
  use(sim, actor, 'attacks:瞄准射击', enemy);        // 窗口内读条瞬发
  assert.ok(!actor.castKind);                        // 没有进入读条状态
  assert.equal(sim.control.message, '瞄准射击');
  for (let i = 0; i < 8; i++) {                      // 弹道飞行结算
    sim.updateUnit(actor, 1 / 60);
    sim.updateShots(1 / 60);
  }
  assert.ok(enemy.hp < enemy.maxHp || sim.shots.length);
});

test('神圣震击触发一次瞬发圣光闪现，治疗链读取首跳目标上的本方激流', () => {
  const paladin = setup('hpal');
  /* 闪现三态：满能优先升格神光术。要验证震击触发窗（圣光术），
     先把圣能清掉，保证走的 hp1 分支。 */
  paladin.actor.rage = 0;
  castAndResolve(paladin.sim, paladin.actor, 'burst', paladin.ally);
  assert.ok(paladin.actor.swiftHealT > paladin.sim.t);
  castAndResolve(paladin.sim, paladin.actor, 'heal', paladin.ally);
  assert.equal(paladin.actor.swiftHealT, 0);
  assert.ok(!paladin.sim.fx.some(fx => fx.kind === 'castStart' && fx.fxSkill === 'heal'));

  const chainHealing = ownRiptide => {
    const { sim, actor, ally } = setup('rstsham');
    const other = sim.add('p', 'melee', 'steady', null, 'rstsham');
    sim.addHot(ally, CLASSES.rstsham.skills.support.hot, other);
    if (ownRiptide) castAndResolve(sim, actor, 'support', ally);
    const before = ally.hp = ally.maxHp * 0.35;
    castAndResolve(sim, actor, 'heal', ally);
    return ally.hp - before;
  };
  assert.ok(Math.abs(chainHealing(true) / chainHealing(false) - 1.22) < 1e-8);
});

test('惩戒骑按人数选择圣能终结技，敏锐贼可在暗影之舞中用偷袭衔接刺骨', () => {
  const paladin = setup('retpal');
  const paladinSkills = CLASSES.retpal.skills;
  paladin.actor.rage = 3;
  // v3：大招神罚天降 CD 好就优先（不吃圣能）
  assert.equal(paladin.sim.chooseSkill(paladin.actor, paladin.enemy).s.name, '神罚天降');
  paladin.actor.burstCd = paladin.sim.t + 40;
  // 风暴是唯一耗能口（无 CD，纯资源门槛）：攒满 3 圣能就放，单目标触发圣光裁决 +0.75
  assert.equal(paladin.sim.chooseSkill(paladin.actor, paladin.enemy).s.name, '神圣风暴');
  // 圣能不满 → 攒能键，风暴不抢
  paladin.actor.rage = 2;
  assert.notEqual(paladin.sim.chooseSkill(paladin.actor, paladin.enemy).s.name, '神圣风暴');
  paladin.actor.rage = 3;
  castAndResolve(paladin.sim, paladin.actor, 'attacks:神圣风暴', paladin.enemy);
  assert.equal(paladin.actor.rage, 0);  // 风暴耗 3
  paladin.actor.burstCd = 0;
  paladin.actor.rage = 3;
  castAndResolve(paladin.sim, paladin.actor, paladinSkills.burst.visualId, paladin.enemy);
  assert.equal(paladin.actor.rage, 3);  // 神罚不吃圣能

  const { sim, actor, enemy } = setup('subtlety');
  actor.rage = 0;
  for (const attack of ['背刺', '出血', '背刺']) castAndResolve(sim, actor, 'attacks:' + attack, enemy);
  assert.equal(actor.rage, 3);
  castAndResolve(sim, actor, 'burst');
  castAndResolve(sim, actor, 'tactical', enemy);
  assert.ok(enemy.ccT > sim.t);
  castAndResolve(sim, actor, 'attacks:刺骨', enemy);
  assert.equal(actor.rage, 0);
});

test('火球术接火焰冲击后瞬发炎爆，目标复活后原有炽热连击失效', () => {
  const { sim, actor, enemy } = setup('firemage');
  castAndResolve(sim, actor, 'attacks:火球术', enemy);
  assert.equal(actor.hotStreakHits, 1);
  castAndResolve(sim, actor, 'attacks:火焰冲击', enemy);
  const pyroblast = CLASSES.firemage.skills.burst;
  assert.equal(sim.quickAttack(actor, enemy, pyroblast), true);
  enemy.deaths++;
  assert.equal(sim.quickAttack(actor, enemy, pyroblast), false);
  enemy.deaths--;
  castAndResolve(sim, actor, 'burst', enemy);
  assert.equal(actor.hotStreakT, 0);
  assert.ok(!sim.fx.some(fx => fx.kind === 'castStart' && fx.fxSkill === 'burst'));
  assert.ok(sim.fx.some(fx => fx.kind === 'aoe' && fx.fxSkill === 'burst'));
});

test('寒冰箭命中获得冰刺，三枚冰刺就能施放冰川尖刺', () => {
  const { sim, actor, enemy } = setup('frostmage');
  actor.rage = 0;
  actor.rageMax = CLASSES.frostmage.skills.resource.max;
  use(sim, actor, 'burst', enemy);
  assert.equal(sim.control.message, '资源不足');
  enemy.hp = enemy.maxHp = 1000;
  enemy.immuneT = sim.t + 4;
  castAndResolve(sim, actor, 'attacks:寒冰箭', enemy);
  assert.equal(actor.rage, 0);
  enemy.immuneT = 0;
  for (let i = 1; i <= 3; i++) {
    castAndResolve(sim, actor, 'attacks:寒冰箭', enemy);
    assert.equal(actor.rage, i);
  }
  assert.ok(actor.fingerT > sim.t);
  castAndResolve(sim, actor, 'burst', enemy);
  assert.equal(actor.rage, 0);
});

test('持续伤害连招按施法者归属结算', () => {
  for (const [cls, tag, follow] of [['elsham', '烈焰震击', '熔岩爆裂'], ['fdruid', '撕扯', '凶猛撕咬']]) {
    const { sim, actor, enemy } = setup(cls);
    const other = sim.add('p', CLASSES[cls].role, 'steady', null, cls);
    const skills = CLASSES[cls].skills.attacks;
    const setupSkill = skills.find(skill => skill.name === tag);
    const finisher = skills.find(skill => skill.name === follow);
    const raw = sim.skillMul(actor, enemy, finisher);
    sim.addDot(enemy, setupSkill, other);
    assert.equal(sim.skillMul(actor, enemy, finisher), raw);
    castAndResolve(sim, actor, setupSkill.visualId, enemy);
    assert.equal(sim.skillMul(actor, enemy, finisher), raw * (1 + finisher.dotDmgBonus));
  }

  const affliction = setup('affwarlock');
  const { sim, actor, enemy } = affliction;
  const other = sim.add('p', 'ranged', 'steady', null, 'affwarlock');
  const [corruption, unstable] = CLASSES.affwarlock.skills.attacks;
  sim.addDot(enemy, corruption, other);
  use(sim, actor, 'burst', enemy);
  assert.equal(sim.control.message, '请先施加自己的持续伤害');
  castAndResolve(sim, actor, corruption.visualId, enemy);
  castAndResolve(sim, actor, unstable.visualId, enemy);
  castAndResolve(sim, actor, 'burst', enemy);
  assert.deepEqual(enemy.dots.map(dot => dot.from), [other]);
  assert.equal(enemy.seedBy, other);
});

test('混乱之箭消耗自己的献祭，下一发烧尽从接管和 AI 都能瞬发', () => {
  for (const manual of [true, false]) {
    const { sim, actor, enemy } = setup('deswarlock');
    const [immolate, incinerate] = CLASSES.deswarlock.skills.attacks;
    castAndResolve(sim, actor, immolate.visualId, enemy);
    castAndResolve(sim, actor, 'burst', enemy);
    assert.equal(sim.hasOwnDot(enemy, actor, immolate.name), false);
    assert.ok(actor.backdraftT > sim.t);
    if (manual) {
      castAndResolve(sim, actor, incinerate.visualId, enemy);
    } else {
      sim.releaseControl();
      sim.shoot(actor, enemy);
      assert.equal(sim.shots.at(-1).skill.name, incinerate.name);
    }
    assert.equal(actor.castKind, '');
    assert.equal(actor.backdraftT, 0);
    assert.ok(!sim.fx.some(fx => fx.kind === 'castStart' && fx.fxSkill === incinerate.visualId));
  }
});

test('杀戮命令从宠物位置命中，生存猎回复集中值并叠加猫鼬撕咬', () => {
  const { sim, actor, enemy } = setup('survhunter');
  const pet = actor.pet;
  actor.rageMax = CLASSES.survhunter.skills.resource.max;
  actor.rage = 1;
  pet.x -= 85;
  const start = pet.x;
  const before = enemy.hp;
  use(sim, actor, 'burst', enemy);
  sim.updatePets(1 / 60);
  assert.ok(pet.x > start);
  assert.equal(pet.tgt, enemy.id);
  assert.equal(actor.rage, 1);
  assert.equal(enemy.hp, before);
  sim.t += 0.6;
  sim.updatePets(0.6);
  assert.ok(enemy.hp < before);
  assert.equal(actor.rage, 3);
  const trail = sim.fx.find(fx => fx.kind === 'skillTravel' && fx.fxSkill === 'burst');
  assert.equal(trail.from.unit, pet);
  assert.equal(trail.to.unit, enemy);
  castAndResolve(sim, actor, 'attacks:猫鼬撕咬', enemy);
  assert.equal(actor.mongooseStacks, 1);
  assert.equal(actor.attackCombo, null);
  castAndResolve(sim, actor, 'attacks:野火炸弹', enemy);
  castAndResolve(sim, actor, 'attacks:猫鼬撕咬', enemy);
  assert.equal(actor.mongooseStacks, 2);
});

test('宠物命令受墙体和目标复活影响，倒刺射击缩短普通撕咬间隔', () => {
  const { sim, actor, enemy } = setup('bmhunter');
  const pet = actor.pet;
  pet.nextAtk = sim.t + 2;
  castAndResolve(sim, actor, 'attacks:倒刺射击', enemy);
  assert.equal(pet.nextAtk, sim.t + 2 / 1.3);
  assert.equal(pet.hasteUntil, sim.t + 8);
  actor.cd = 0;
  use(sim, actor, 'tactical', enemy);
  sim.projectileSight = () => false;
  sim.updatePets(1 / 60);
  assert.equal(enemy.ccT, 0);
  enemy.deaths++;
  sim.projectileSight = () => true;
  sim.updatePets(1 / 60);
  assert.equal(pet.commands.length, 0);
  assert.equal(enemy.ccT, 0);
  sim.t = pet.nextAtk;
  sim.updatePets(1 / 60);
  assert.ok(sim.fx.some(fx => fx.kind === 'petBite'));
  assert.equal(pet.nextAtk, sim.t + CLASSES.bmhunter.pet.atkSpd / 1.3);
});

test('AI 召来火元素后由元素发射火焰箭，飞行中的射线会重检遮挡', () => {
  const { sim, actor, enemy } = setup('elsham');
  sim.releaseControl();
  sim.shoot(actor, enemy);
  assert.equal(sim.shots.length, 0);
  const elemental = sim.totems[0];
  assert.equal(elemental.kind, 'fireele');
  actor.y -= 10;
  const before = enemy.hp;
  sim.t = elemental.nextTick;
  sim.updateTotems(1 / 60);
  const blocked = sim.shots.at(-1);
  assert.equal(blocked.source, elemental);
  assert.equal(blocked.originY, elemental.y);
  sim.projectileSight = () => false;
  sim.updateShots(1);
  assert.equal(enemy.hp, before);

  sim.projectileSight = () => true;
  sim.t = elemental.nextTick;
  sim.updateTotems(1 / 60);
  sim.updateShots(1);
  assert.ok(enemy.hp < before);
  assert.equal(sim.totems.length, 1);
  assert.ok(sim.fx.some(fx => fx.kind === 'hit' && fx.fxClass === 'elsham' && fx.fxSkill === 'burst'));
});

test('狼魂分别接敌，风火雷电由两个分身的位置发起追击', () => {
  const shaman = setup('ensham');
  shaman.enemy.x += 76;
  use(shaman.sim, shaman.actor, 'burst');
  const pack = shaman.sim.totems[0];
  assert.equal(pack.members.length, 2);
  const before = shaman.enemy.hp;
  shaman.sim.t = pack.nextTick;
  shaman.sim.updateTotems(1 / 60);
  assert.equal(shaman.enemy.hp, before);
  shaman.sim.updateTotems(0.5);
  assert.ok(shaman.enemy.hp < before);
  const bites = shaman.sim.fx.filter(fx => fx.kind === 'skillTravel' && fx.summon);
  assert.deepEqual(bites.map(fx => fx.from.unit), pack.members);
  assert.notEqual(bites[0].from.x, bites[1].from.x);

  const { sim, actor, enemy } = setup('wwmonk');
  use(sim, actor, 'burst');
  castAndResolve(sim, actor, 'attacks:猛虎掌', enemy);
  castAndResolve(sim, actor, 'attacks:幻灭踢', enemy);
  castAndResolve(sim, actor, 'attacks:旭日东升踢', enemy);
  assert.equal(actor.formHits, 1);
  const strikes = sim.fx.filter(fx => fx.kind === 'skillTravel' && fx.summon);
  assert.equal(strikes.length, 6);
  assert.deepEqual(strikes.slice(-2).map(fx => fx.from.unit), actor.cloneStrikes);
  assert.deepEqual(strikes.slice(-2).map(fx => fx.school), ['earth', 'fire']);
});

test('灵魂链接按生命比例重分配且总生命守恒，治疗之泉从图腾发出水流', () => {
  const { sim, actor, ally } = setup('rstsham');
  Object.assign(actor, { hp: 20, maxHp: 100 });
  Object.assign(ally, { hp: 270, maxHp: 300 });
  use(sim, actor, 'burst');
  assert.equal(actor.hp, 72.5);
  assert.equal(ally.hp, 217.5);
  const link = sim.totems[0];
  actor.hp = 40;
  ally.hp = 200;
  sim.t = link.nextTick;
  sim.updateTotems(1 / 60);
  assert.equal(actor.hp, 60);
  assert.equal(ally.hp, 180);
  assert.equal(ally.totemDr, 0.15);
  assert.ok(sim.fx.some(fx => fx.kind === 'skillTravel' && fx.from.unit === link && fx.to.unit === actor));

  actor.cd = 0;
  use(sim, actor, 'springTotem');
  const spring = sim.totems.at(-1);
  ally.hp = 100;
  sim.t = spring.nextTick;
  sim.updateTotems(1 / 60);
  assert.ok(sim.fx.some(fx => fx.kind === 'skillTravel' && fx.from.unit === spring && fx.to.unit === ally));
});

test('飞弹补播保留起点和移动后的命中点，遮挡时取消，致死也只记录一次', () => {
  const { sim, actor, enemy } = setup('preservation');
  const attack = 'attacks:活化烈焰';
  const originX = actor.x;
  use(sim, actor, attack, enemy);
  // 活化烈焰现在带读条（移动读条）：补播从读条完成、飞弹落地那刻算
  assert.equal(sim.fx.some(fx => fx.kind === 'skillTravel'), false);
  sim.t = actor.castT;
  sim.finishCast(actor);
  const shot = sim.shots.at(-1);
  actor.x -= 10;
  enemy.x += 3;
  enemy.hp = 0.01;
  const impactX = enemy.x;
  sim.updateShots(1);
  sim.updateShots(1);
  const impacts = sim.fx.filter(fx => fx.kind === 'skillTravel');
  assert.equal(impacts.length, 1);
  assert.equal(impacts[0].shot, shot);
  assert.equal(impacts[0].from.x, originX);
  assert.equal(impacts[0].to.x, impactX);
  assert.equal(enemy.dead, true);

  const blocked = setup('preservation');
  use(blocked.sim, blocked.actor, attack, blocked.enemy);
  blocked.sim.t = blocked.actor.castT;
  blocked.sim.finishCast(blocked.actor);
  blocked.sim.projectileSight = () => false;
  blocked.sim.updateShots(1);
  assert.equal(blocked.sim.fx.some(fx => fx.kind === 'skillTravel'), false);
  assert.equal(blocked.enemy.hp, blocked.enemy.maxHp);
});

test('AI 点名护盾和治疗、取消读条与持续治疗沿用同一出手时机', () => {
  const { sim, actor, ally } = setup('discpriest');
  sim.releaseControl();
  assert.equal(sim.castSupport(actor, null, CLASSES.discpriest.skills.support), true);
  assert.equal(sim.fx.find(fx => fx.kind === 'skillTravel').to.unit, ally);
  sim.fx.length = 0;
  assert.equal(sim.castHeal(actor), true);
  assert.equal(sim.fx.some(fx => fx.kind === 'skillTravel'), false);
  sim.breakCast(null, actor, 'movement');
  sim.finishCast(actor);
  assert.equal(sim.fx.some(fx => fx.kind === 'skillTravel'), false);

  const druid = setup('rdruid');
  assert.equal(druid.sim.castHeal(druid.actor), true);
  const druidTravel = () => druid.sim.fx.filter(fx => fx.kind === 'skillTravel' && fx.from.unit === druid.actor);
  assert.equal(druidTravel().length, 1);
  assert.equal(druidTravel()[0].to.unit, druid.ally);
  druid.sim.t += 1;
  druid.sim.updateUnit(druid.ally, 1 / 60);
  assert.equal(druidTravel().length, 1);
});

test('攻击、双用途技能与友方技能使用选中的阵营和单位', () => {
  const { sim, actor, enemy, ally } = setup('preservation');
  const attack = 'attacks:活化烈焰';
  const hp = ally.hp;
  use(sim, actor, attack, enemy);
  sim.t = actor.castT;
  sim.finishCast(actor);
  assert.equal(sim.shots.at(-1).tgt, enemy);
  assert.equal(ally.hp, hp);
  actor.cd = 0;
  use(sim, actor, attack, ally);
  sim.t = actor.castT;
  sim.finishCast(actor);
  assert.ok(ally.hp > hp);
  actor.cd = 0;
  use(sim, actor, 'heal', enemy);
  assert.equal(sim.control.message, '该技能需要友方目标');
});

test('治疗链第一跳锁定玩家选中的队友，盾可预铺在满血队友身上', () => {
  const { sim, actor, ally } = setup('rstsham');
  const other = sim.add('p', 'melee', 'steady', null, 'warrior');
  Object.assign(other, { x: ally.x + 10, y: ally.y, hp: other.maxHp * 0.1 });
  use(sim, actor, 'heal', ally);
  assert.equal(actor.castFriends[0], ally);
  assert.equal(actor.castFriends[1], other);
  sim.t = actor.castT;
  sim.finishCast(actor);
  const chain = sim.fx.find(event => event.kind === 'healchain');
  assert.deepEqual([chain.pts[1].x, chain.pts[2].x], [ally.x, other.x]);

  const priest = setup('discpriest');
  priest.ally.hp = priest.ally.maxHp;
  use(priest.sim, priest.actor, 'support', priest.ally);
  assert.ok(priest.ally.shieldHp > 0);
  assert.equal(priest.ally.atoneBy, priest.actor.id);
});

test('错误目标、射程、遮挡、隐身、资源与冷却均阻止施放', () => {
  const { sim, actor, ally, enemy } = setup('warrior');
  const skill = 'attacks:致死打击';
  use(sim, actor, skill, ally);
  assert.match(sim.control.message, /敌方/);
  enemy.x += 1000;
  use(sim, actor, skill, enemy);
  assert.equal(sim.control.message, '目标超出射程');
  enemy.x = actor.x + 12;
  sim.projectileSight = () => false;
  use(sim, actor, skill, enemy);
  assert.equal(sim.control.message, '目标被遮挡');
  sim.projectileSight = () => true;
  enemy.stealth = true;
  use(sim, actor, skill, enemy);
  assert.equal(sim.control.message, '请选择有效目标');
  enemy.stealth = false;
  actor.rage = 0;
  use(sim, actor, skill, enemy);
  assert.equal(sim.control.message, '资源不足');
  assert.ok(actor.cd <= 0);
  actor.rage = 100;
  use(sim, actor, skill, enemy);
  assert.equal(actor.rage, 100 - CLASSES.warrior.skills.attacks[1].cost);
  use(sim, actor, skill, enemy);
  assert.equal(sim.control.message, '技能冷却中');
});

test('沉默阻止法术，仍可使用瞬发物理射击', () => {
  const { sim, actor, enemy } = setup('markhunter');
  actor.silenceT = sim.t + 5;
  use(sim, actor, 'attacks:瞄准射击', enemy);
  assert.equal(sim.control.message, '沉默中');   // 奥术伤害的重炮读条被沉默拦
  use(sim, actor, 'attacks:多重射击', enemy);
  assert.equal(sim.shots.at(-1).tgt, enemy);     // 物理弹幕不受沉默影响
});

test('方向引导无需目标，移动取消后保留已经命中的伤害并停止后续跳数', () => {
  const { sim, actor, enemy } = setup('havoc');
  const before = enemy.hp;
  use(sim, actor, 'burst');
  assert.equal(actor.castKind, 'channel');
  assert.equal(actor.castTgt, null);
  sim.t = actor.channelNext + 0.01;
  sim.updateUnit(actor, 1 / 60);
  const after = enemy.hp;
  assert.ok(after < before);
  const start = actor.x;
  sim.setControlInput(1, 0);
  sim.updateUnit(actor, 1 / 60);
  assert.equal(actor.castKind, '');
  assert.equal(actor.manualCast, null);
  assert.equal(actor.channelSkill, null);
  assert.ok(actor.x > start);
  sim.t += 2;
  sim.updateUnit(actor, 1 / 60);
  assert.equal(enemy.hp, after);
});

test('换目标或同帧阵亡复活都不会让已经起手的读条改打别人', () => {
  const { sim, actor, enemy } = setup('firemage');
  const other = sim.add('e', 'melee', 'steady', null, 'warrior');
  Object.assign(other, { x: enemy.x + 10, y: enemy.y });
  use(sim, actor, 'attacks:火球术', enemy);
  assert.equal(actor.castTgt, enemy);
  use(sim, actor, 'attacks:火球术', other);
  assert.equal(actor.castTgt, enemy);
  enemy.deaths++;
  sim.t = actor.castT + 0.01;
  sim.updateUnit(actor, 1 / 60);
  assert.equal(actor.castKind, '');
  assert.equal(sim.shots.length, 0);
});

test('接管时停用 AI，交还时恢复，并拒绝敌方、NPC 和阵亡单位', () => {
  const { sim, actor, enemy, ally } = setup();
  let calls = 0;
  sim.act = () => { calls++; };
  assert.equal(sim.takeControl(enemy.id), false);
  ally.npc = 'guard';
  assert.equal(sim.takeControl(ally.id), false);
  sim.updateUnit(actor, 1 / 60);
  assert.equal(calls, 0);
  sim.releaseControl();
  sim.updateUnit(actor, 1 / 60);
  assert.equal(calls, 1);
  assert.equal(sim.takeControl(actor.id), true);
  actor.deaths++;
  assert.equal(sim.controlledUnit(), null);
  assert.equal(actor.manualYaw, undefined);
  actor.dead = true;
  assert.equal(sim.takeControl(actor.id), false);
});

test('入局角色跟随改派的墓地，连续阵亡和同帧复活均可恢复操作', () => {
  const { sim, actor, ally } = setup();
  sim.releaseControl();
  const element = Object.assign(new EventTarget(), {
    hidden: true,
    classList: { toggle() {} },
    querySelectorAll: () => [],
    setAttribute() {},
    contains: () => false,
    focus() {},
  });
  element.parentElement = element;
  const win = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
  const doc = Object.assign(new EventTarget(), { defaultView: win, querySelector: () => element });
  const container = Object.assign(new EventTarget(), { ownerDocument: doc, classList: element.classList });
  const camera = new PerspectiveCamera();
  camera.position.set(0, 300, 400);
  const orbit = Object.assign(new EventTarget(), { target: new Vector3(), minDistance: 300, update() {} });
  const battleCamera = new BattleCamera(camera, orbit, container);
  const view = {
    sim, container, battleCamera, renderer: { domElement: element },
    get isChaseView() { return battleCamera.isChaseView; },
    get followedUnitId() { return battleCamera.followedUnitId; },
    followUnit(id) { battleCamera.follow(sim.unitById(id), sim, 'chase'); },
    focusPoint(x, y, elevation, _range, mode) {
      this.focus = [x, y, elevation];
      battleCamera.stopFollowing(mode);
    },
  };
  class TestCharacterControls extends CharacterControls {
    mountSkills() {}
    refreshPanel() {}
    updateHealth() {}
  }
  const controls = new TestCharacterControls(view, () => ({ sim, playing: true }));
  const smith = sim.nodes.find(node => node.id === 'bs');
  for (const node of sim.nodes) node.owner = node === smith ? 'p' : null;
  Object.assign(actor, { x: smith.x, y: smith.y });
  controls.enterBattle(actor);
  assert.equal(sim.controlledUnit(), actor);
  controls.keys.add('KeyW');
  controls.target = ally;

  sim.kill(actor, null);
  controls.updateEntryRespawn();
  assert.equal(battleCamera.isRespawnView, true);
  const originalFocus = view.focus;
  assert.equal(controls.keys.size, 0);
  assert.equal(view.controlTarget, null);
  smith.assaultBy = 'e';
  sim.relocateGraveyardQueue(smith);
  controls.updateEntryRespawn();
  const point = sim.spawnPoint(actor);
  assert.notDeepEqual(view.focus, originalFocus);
  assert.deepEqual(view.focus, [point.x, point.y, sim.elevationAt(point.x, point.y, point)]);

  for (let death = 1; death <= 2; death++) {
    if (death === 2) sim.kill(actor, null);
    sim.spawn(actor);
    actor.mountCastUntil = sim.t + sim.mountCastTime;
    controls.updateEntryRespawn();
    assert.equal(sim.controlledUnit(), actor);
    assert.equal(sim.control.deaths, death);
    assert.equal(actor.mountCastUntil, 0);
    assert.equal(battleCamera.chaseUnit(sim, () => assert.fail('复活后应跟随入局角色')), actor);
  }
});

test('触屏转向只应用超过起拖阈值的位移，拖拽结束不选中目标', () => {
  const canvas = Object.assign(new EventTarget(), { setPointerCapture() {} });
  const control = { yaw: 0, pitch: 0 };
  const taps = [];
  const controls = Object.assign(Object.create(CharacterControls.prototype), {
    canvas, actor: {}, sim: { control, aimControl: (yaw, pitch) => Object.assign(control, { yaw, pitch }) },
    canSelect: () => true, selectFromInput: (kind, event) => taps.push([kind, event.clientX, event.clientY]),
  });
  controls.bindAim();
  const touch = (type, clientX, clientY, timeStamp = 0) => {
    const event = Object.assign(new Event(type), { pointerType: 'touch', pointerId: 1, clientX, clientY, button: 0 });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    canvas.dispatchEvent(event);
  };

  touch('pointerdown', 100, 100);
  touch('pointermove', 106, 100);
  assert.equal(control.yaw, 0);
  touch('pointermove', 109, 100);
  assert.ok(Math.abs(control.yaw + 0.0075) < 1e-12);
  touch('pointermove', 119, 110);
  assert.ok(Math.abs(control.yaw + 0.0825) < 1e-12);
  assert.ok(Math.abs(control.pitch + 0.036) < 1e-12);
  touch('pointerup', 119, 110);
  assert.deepEqual(taps, []);

  touch('pointerdown', 120, 120);
  touch('pointerup', 124, 120);
  assert.deepEqual(taps, [['aim', 124, 120]]);

  touch('pointerdown', 120, 120);
  touch('pointerup', 120, 120, 700);
  assert.equal(taps.length, 1);
});

test('接管单位可在阿拉希站定开旗，移动后取消', () => {
  const { sim, actor } = setup();
  const node = sim.nodes.find(node => node.owner !== 'p');
  Object.assign(actor, { x: node.flag.x, y: node.flag.y, task: -1 });
  sim.updateUnit(actor, 1 / 60);
  assert.equal(actor.capNode, node);
  sim.t += 1 / 60;
  sim.updateNodes(1 / 60);
  assert.ok(actor.capT > 0);
  sim.setControlInput(1, 0);
  sim.updateUnit(actor, 1 / 60);
  assert.equal(actor.capNode, null);
});

function advanceControlled(sim, actor, seconds) {
  const frames = Math.ceil(seconds * 60);
  for (let i = 0; i < frames; i++) {
    sim.t += seconds / frames;
    sim.updateUnit(actor, seconds / frames);
  }
}

test('三张战场都能原地和移动起跳，半空的跳跃请求不会排队', () => {
  for (const rules of [ArathiRules, createCanyonRules(), createFrostpassRules()]) {
    const sim = createSimulation(rules);
    sim.reset();
    sim.t = 30;
    const actor = sim.add('p', 'melee', 'steady', null, 'warrior');
    actor.riseUntil = 0;
    assert.ok(sim.takeControl(actor.id, Math.PI / 2));
    const origin = [actor.x, actor.y];
    sim.queueControlJump();
    advanceControlled(sim, actor, 0.25);
    assert.ok(sim.controlJumpHeight(actor) > 9);
    assert.deepEqual([actor.x, actor.y], origin);

    sim.queueControlJump();
    advanceControlled(sim, actor, 0.18);
    assert.ok(sim.controlJumpHeight(actor) > 0 && sim.controlJumpHeight(actor) < 9);
    advanceControlled(sim, actor, 0.2);
    assert.equal(sim.controlJumpHeight(actor), 0);

    sim.setControlInput(1, 0);
    sim.queueControlJump();
    advanceControlled(sim, actor, 0.25);
    assert.ok(sim.controlJumpHeight(actor) > 9);
    assert.ok(actor.x > origin[0]);
    sim.releaseControl();
    assert.equal(sim.controlJumpHeight(actor), 0);
  }
});

test('定身和水中按跳跃不会在限制解除后补跳', () => {
  const { sim, actor } = setup();
  actor.rootT = sim.t + 0.1;
  sim.queueControlJump();
  advanceControlled(sim, actor, 0.2);
  assert.equal(sim.controlJumpHeight(actor), 0);

  const inWater = sim.inWater;
  sim.inWater = () => true;
  sim.queueControlJump();
  sim.inWater = inWater;
  advanceControlled(sim, actor, 0.2);
  assert.equal(sim.controlJumpHeight(actor), 0);
});

test('起跳取消读条或开旗，落地后能再次开旗', () => {
  const { sim, actor, enemy } = setup('firemage');
  use(sim, actor, 'attacks:火球术', enemy);
  assert.equal(actor.castKind, 'attack');
  sim.queueControlJump();
  advanceControlled(sim, actor, 0.05);
  assert.equal(actor.castKind, '');
  assert.equal(sim.control.message, '移动取消施法');
  advanceControlled(sim, actor, 0.5);

  const node = sim.nodes.find(node => node.owner !== 'p');
  Object.assign(actor, { x: node.flag.x, y: node.flag.y, task: -1 });
  advanceControlled(sim, actor, 0.05);
  assert.equal(actor.capNode, node);
  sim.queueControlJump();
  advanceControlled(sim, actor, 0.25);
  assert.equal(actor.capNode, null);
  advanceControlled(sim, actor, 0.5);
  assert.equal(actor.capNode, node);
});

test('手动移动沿峡谷楼梯与霜狼矿道换层，中途可停步、折返', () => {
  const maps = [
    [createSimulation(createCanyonRules()), headquarters.p.links[0]],
    [createSimulation(createFrostpassRules()), Object.values(mineInteriors)[0].portal],
    [createSimulation(createFrostpassRules()), Object.values(towerBuildings)[0].stair],
  ];
  for (const [sim, { a, b }] of maps) {
    sim.reset();
    sim.t = 30;
    const actor = sim.add('p', 'melee', 'steady', null, 'warrior');
    Object.assign(actor, { x: a.x, y: a.y, floor: a.floor || null, riseUntil: 0 });
    assert.equal(sim.takeControl(actor.id, Math.atan2(b.x - a.x, b.y - a.y)), true);
    const run = (forward, count) => {
      sim.setControlInput(forward, 0);
      for (let i = 0; i < count; i++) sim.updateUnit(actor, 1 / 60);
    };
    run(1, 5);
    assert.ok(actor.ramp);
    const point = [actor.x, actor.y];
    run(0, 5);
    assert.deepEqual([actor.x, actor.y], point);
    run(-1, 5);
    assert.ok(Math.hypot(actor.x - a.x, actor.y - a.y) < 2);
    sim.setControlInput(1, 0);
    for (let i = 0; i < 600 && actor.floor !== b.floor; i++) sim.updateUnit(actor, 1 / 60);
    assert.equal(actor.floor, b.floor);
    assert.equal(actor.ramp, null);
  }
});

test('霜狼堡门关闭时手动移动被挡，开门后可以通过', () => {
  const sim = createSimulation(createFrostpassRules());
  sim.reset();
  sim.t = 30;
  const { gate } = forts.p;
  const actor = sim.add('p', 'melee', 'steady', null, 'warrior');
  Object.assign(actor, { x: gate.x - 36, y: gate.y, riseUntil: 0 });
  assert.equal(sim.takeControl(actor.id, Math.PI / 2), true);
  sim.setControlInput(1, 0);
  for (let i = 0; i < 120; i++) sim.updateUnit(actor, 1 / 60);
  assert.ok(actor.x < gate.x);
  sim.fortGates.p = true;
  for (let i = 0; i < 120; i++) sim.updateUnit(actor, 1 / 60);
  assert.ok(actor.x > gate.x + 8);
});
