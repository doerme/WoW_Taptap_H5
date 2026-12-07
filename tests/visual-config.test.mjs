import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import classic from '../js/classic-equipment.js';
import rules from '../js/visual-rules.js';
import { pixelEffectFor, pixelEffects, sceneEffectFor } from '../js/combat-fx.js';
import { skillEffectDefaults } from '../js/skill-effect-defaults.js';
import { wotlkItems, wotlkSpells } from '../js/wotlk-reference.js';
import { createFrame, clearFrame, createFx, painterFor } from '../lib/pixelfx/core/fx.js';
import { Group } from '../lib/three/three.module.min.js';
import { SceneSpellEffects, TYPHOON_DURATION } from '../js/scene-spell-fx.js';
import { formAppearance, formHeight, unitForm } from '../js/unit-forms.js';
import { assignEquipment, skillModelAppearance } from '../js/visual-config.js';
import { animatePetModel, createGatePortal, createGhoulModel, createPetModel, createTotemModel, disposeSummonModel } from '../js/summon-models.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const { CLASSES, CLASS_ORDER, CLASS_FAMILY, createSimulation, ArathiRules } = new Function(
  scripts.join('\n') + '\nreturn { CLASSES, CLASS_ORDER, CLASS_FAMILY, createSimulation, ArathiRules };'
)();
const catalog = rules.catalog(CLASS_ORDER, CLASSES);
const { equipment } = rules;
const validateOutfit = data => rules.validate('spec-equipment', data, catalog, CLASS_FAMILY);
globalThis.VISUAL_RULES = rules;

test('3.3.5a 技能和物品参考对应现有目录，按职业区分同名技能', () => {
  const skills = new Set([...catalog].flatMap(([cls, entries]) =>
    [...entries.values()].map(({ skill }) => CLASS_FAMILY[cls] + '/' + skill.name)));
  for (const [family, entries] of Object.entries(wotlkSpells)) {
    for (const [name, spell] of Object.entries(entries)) {
      assert.ok(skills.has(family + '/' + name));
      assert.ok(Number.isInteger(spell.spellId) && spell.spellId > 0);
      assert.ok(spell.castMs >= 0 && spell.castMs < 600000);
    }
  }
  assert.equal(wotlkSpells['战士']['嘲讽'].spellId, 355);
  assert.equal(wotlkSpells['德鲁伊']['嘲讽'].spellId, 6795);
  assert.deepEqual(wotlkSpells['法师']['火球术'], { spellId: 42833, castMs: 3500, rangeYards: [0, 35] });
  assert.equal(wotlkSpells['猎人']['稳固射击'].castMs, 2000);
  assert.equal(wotlkSpells['猎人']['猎人印记'].castMs, 0);
  const references = [...classic.armorSets.flatMap(set => Object.values(set.pieces)), classic.cloak.source,
    ...classic.weapons.map(weapon => weapon.source)];
  const comparable = new Set(references.filter(source => !source.ensemble).map(source => source.itemId));
  assert.deepEqual(new Set(Object.keys(wotlkItems).map(Number)), comparable);
  assert.deepEqual(wotlkItems[49623], { itemClass: 2, subclass: 1, quality: 5, slot: 17, itemLevel: 284 });
});

function setup(cls) {
  const sim = createSimulation(ArathiRules);
  sim.reset();
  sim.canHit = sim.projectileSight = () => true;
  const source = sim.add('p', CLASSES[cls].role, 'steady', null, cls);
  const target = sim.add('e', 'melee', 'steady', null, 'warrior');
  Object.assign(source, { x: 300, y: 300 });
  Object.assign(target, { x: 345, y: 300 });
  sim.t = 10;
  sim.fx.length = 0;
  return { sim, source, target, skills: CLASSES[cls].skills };
}

function eventFor(sim, kind, source, skill) {
  const event = sim.fx.find(event => event.kind === kind && event.fxClass === source.cls && event.fxSkill === skill.visualId);
  assert.ok(event, source.cls + '/' + skill.visualId + '/' + kind);
  return event;
}

test('读条、弹丸命中和瞬发炎爆范围按原技能归属', () => {
  const { sim, source, target, skills } = setup('firemage');
  const [fireball] = skills.attacks;
  sim.beginCast(source, 'attack', fireball, false, target, null, 10);
  const cast = eventFor(sim, 'castStart', source, fireball);
  assert.equal(pixelEffectFor(cast)[0], pixelEffects['arcane/spell-charge']);
  sim.finishCast(source);
  sim.updateShots(1);
  const hit = eventFor(sim, 'hit', source, fireball);
  assert.equal(pixelEffectFor(hit)[0], pixelEffects['explosions/small-explosion']);

  sim.fx.length = 0;
  source.instantT = sim.t + 3;
  sim.beginCast(source, 'attack', skills.burst, true, target, null, 10);
  assert.equal(sim.fx.some(event => event.kind === 'castStart'), false);
  sim.finishCast(source);
  sim.updateShots(1);
  eventFor(sim, 'aoe', source, skills.burst);

  sim.fx.length = 0;
  source.hotStreakT = sim.t + 3;
  source.hotStreakTgt = target.id;
  source.burstCd = sim.t;
  sim.shoot(source, target);
  assert.equal(sim.fx.some(event => event.kind === 'castStart'), false);
  sim.updateShots(1);
  eventFor(sim, 'aoe', source, skills.burst);
});

test('闪电链保留连线并携带可解析的弹射命中标识', () => {
  const { sim, source, target, skills } = setup('elsham');
  const chain = skills.attacks.find(skill => skill.chain);
  sim.applySkillHit(source, target, chain, 10);
  const event = eventFor(sim, 'chain', source, chain);
  assert.ok(event.pts.length >= 2);
  const impact = { ...event.pts[1], kind: 'hit', school: 'lightning', fxSkill: event.fxSkill, fxClass: event.fxClass };
  const data = { elsham: { [chain.visualId]: { hit: null } } };
  rules.validate('skill-effects', data, catalog);
  assert.equal(pixelEffectFor(impact, data), undefined);
  assert.equal(pixelEffectFor(impact, {})[0], pixelEffects['lightning/zap-hit']);
});

test('直接治疗和图腾延迟治疗使用各自的技能标识', () => {
  const { sim, source, skills } = setup('rstsham');
  const ally = sim.add('p', 'melee', 'steady', null, 'warrior');
  Object.assign(ally, { x: 311, y: 300, hp: ally.maxHp / 3 });
  sim.beginCast(source, 'heal', skills.heal, false, null, [ally]);
  sim.finishCast(source);
  eventFor(sim, 'heal', source, skills.heal);

  sim.fx.length = 0;
  sim.placeTotem(source, skills.springTotem.totem, skills.springTotem);
  sim.t += 2;
  sim.updateTotems(0.1);
  eventFor(sim, 'heal', source, skills.springTotem);
});

test('特效覆盖按专精、技能和阶段匹配，且保留素材默认配置', () => {
  assert.equal(catalog.size, 39);
  assert.deepEqual(Object.keys(pixelEffects).sort(), [...rules.effects].sort());
  const [skill] = CLASSES.warrior.skills.attacks;
  const event = { kind: 'hit', school: 'slash', fxClass: 'warrior', fxSkill: skill.visualId };
  const palette = ['#221199', '#ff1133'];
  const config = { warrior: { [skill.visualId]: { hit: { effect: 'melee/sword-slash', speed: 3, palette } } } };
  rules.validate('skill-effects', config, catalog);
  assert.deepEqual(pixelEffectFor(event, config), [pixelEffects['melee/sword-slash'], 0.42, 3, { palette }, undefined]);
  const otherSpec = { ...event, fxClass: 'pwar' };
  assert.deepEqual(pixelEffectFor(otherSpec, config), pixelEffectFor(otherSpec, {}));
  assert.throws(() => rules.validate('skill-effects', { warrior: { [skill.visualId]: { castStart: null } } }, catalog));
  assert.throws(() => rules.validate('spec-models', { warrior: { equipment: { grip: 'bow', weapon: 'axe' } } }, catalog));
});

test('各专精主动技的默认特效均通过配置校验并可绘制（数量=设计拍板值），旧覆盖读取时只清除退役技能', () => {
  /* 主动技数量由设计拍板决定：默认 6 键，邪DK（udk）拍板 5 键。 */
  const DECIDED_SKILL_COUNTS = { udk: 5 };
  assert.equal(rules.validate('skill-effects', skillEffectDefaults, catalog), skillEffectDefaults);
  for (const [cls, entries] of catalog) {
    const skills = [...entries].filter(([, data]) => !data.petModel);   // 常驻宠物伪条目不算主动技
    assert.equal(skills.length, DECIDED_SKILL_COUNTS[cls] ?? 6, cls);
    for (const [id, { skill }] of skills) {
      const stages = skillEffectDefaults[cls]?.[id];
      assert.ok(stages || skill.visualScene, cls + '/' + id);
      for (const [kind, preset] of Object.entries(stages || {})) {
        const event = { kind, fxClass: cls, fxSkill: id, fxScene: skill.visualScene };
        const [asset, , , options] = pixelEffectFor(event, {});
        assert.equal(asset, pixelEffects[preset.effect]);
        const frame = createFrame(...asset.meta.size);
        const [x, y] = asset.meta.origin;
        const fx = createFx(asset, { x, y, seed: 12, ...options });
        for (let step = 0; step < 12; step++) {
          fx.update(asset.meta.duration / 12);
          clearFrame(frame);
          fx.draw(frame);
        }
      }
    }
  }
  const old = { discpriest: { 'attacks:暗言术：痛': { hit: null }, interrupt: { hit: null }, burst: { hit: null } } };
  assert.deepEqual(rules.read('skill-effects', old, catalog), { discpriest: { burst: { hit: null } } });
  assert.equal(old.discpriest.interrupt.hit, null);
  assert.throws(() => rules.validate('skill-effects', old, catalog), /技能无效/);
});

test('像素线段跳过非法坐标，后续线段照常绘制', () => {
  const frame = createFrame(4, 4);
  const painter = painterFor(frame);
  for (const coordinate of [NaN, Infinity, 2 ** 54]) {
    painter.line(0, 0, coordinate, 2, () => assert.fail('非法坐标进入逐像素循环'));
  }
  painter.line(0, 0, 3, 0, 0xffffffff);
  assert.deepEqual([...frame.color.slice(0, 4)], Array(4).fill(0xffffffff));
});

test('召唤和变身配置按专精和模型校验，预览与战场模型使用所选比例和颜色', () => {
  const summons = { bmhunter: { pet: { color: '#a2606c', scale: 1.3 } } };
  const forms = { havoc: { demon: { color: '#458bd8', scale: 1.45 } } };
  assert.equal(rules.validate('summon-models', summons, catalog), summons);
  assert.equal(rules.validate('transformation-models', forms, catalog), forms);
  assert.throws(() => rules.validate('summon-models', { rstsham: summons.bmhunter }, catalog), /rstsham\.pet/);
  assert.throws(() => rules.validate('transformation-models', { havoc: { demon: { scale: 2 } } }, catalog), /demon\.scale/);
  assert.throws(() => rules.validate('transformation-models', { havoc: { demon: { color: 'blue' } } }, catalog), /demon\.color/);
  assert.deepEqual(rules.modelsFor('summon-models', catalog.get('bmhunter')).get('pet'), ['杀戮命令', '治疗宠物', '胁迫']);

  /* 邪DK召唤物分型注册：常驻食尸鬼（pet.summonModel）+ 军团两型（summonModels 数组）。
     骸骨箭是法术弹（与寒冰箭同款法术弹道渲染），不注册实体模型。 */
  const udkModels = rules.modelsFor('summon-models', catalog.get('udk'));
  assert.deepEqual(udkModels.get('ghoul'), ['食尸鬼']);
  assert.deepEqual(udkModels.get('skelWarrior'), ['亡骸军团']);
  assert.deepEqual(udkModels.get('skelMage'), ['亡骸军团']);
  assert.equal(udkModels.get('boneArrow'), undefined);
  const udkLooks = { udk: { ghoul: { color: '#7adfcb', scale: 1.1 }, skelMage: { color: '#6a4ea8' } } };
  assert.equal(rules.validate('summon-models', udkLooks, catalog), udkLooks);
  assert.throws(() => rules.validate('summon-models', { warrior: { ghoul: { scale: 1.1 } } }, catalog), /warrior\.ghoul/);

  const ghoul = createGhoulModel(skillModelAppearance('summon-models', 'udk', 'ghoul', udkLooks));
  assert.equal(ghoul.grp.scale.x, 1.1);
  assert.equal(ghoul.mats[0].color.getHexString(), '7adfcb');
  assert.equal(ghoul.legs.length, 2);
  animatePetModel(ghoul, 250, 0.4, 0.6);
  disposeSummonModel(ghoul);

  const pet = createPetModel(skillModelAppearance('summon-models', 'bmhunter', 'pet', summons));
  assert.equal(pet.grp.scale.x, 1.3);
  assert.equal(pet.mats[0].color.getHexString(), 'a2606c');
  disposeSummonModel(pet);
  const elemental = createTotemModel('fireele', { scale: 1.25, color: '#ef8d43' });
  elemental.animate(750);
  assert.equal(elemental.grp.scale.x, 1.25);
  assert.ok(elemental.grp.children.length > 1);
  const gate = createGatePortal('#6bd9fd', 0.8);
  assert.equal(gate.grp.scale.x, 0.8);
  disposeSummonModel(elemental);
  disposeSummonModel(gate);

  const unit = { cls: 'havoc', demonFormUntil: 10 };
  const base = { form: 'robe', color: '#123456' };
  const appearance = formAppearance(unit, unitForm(unit, 7, base), base, forms);
  assert.equal(appearance.color, '#458bd8');
  assert.equal(formHeight('demon', appearance), 40 * 1.45);
  assert.equal(formAppearance(unit, unitForm(unit, 10, base), base, forms), base);
});

test('三个平衡德技能都能使用任一场景素材，材质和像素参数分别校验', () => {
  const balance = catalog.get('bdruid');
  assert.deepEqual([...balance].filter(([, data]) => data.stages.includes('scene')).map(([id]) => id), ['burst', 'tactical', 'interrupt']);
  for (const id of ['burst', 'tactical', 'interrupt']) {
    for (const effect of Object.keys(rules.sceneModels)) {
      const config = { bdruid: { [id]: { scene: { effect, color: '#aabbcc', scale: 1.25, speed: 1.5 } } } };
      assert.equal(rules.validate('skill-effects', config, catalog), config);
    }
  }
  const validateScene = scene => rules.validate('skill-effects', { bdruid: { tactical: { scene } } }, catalog);
  assert.doesNotThrow(() => validateScene(null));
  assert.doesNotThrow(() => validateScene({ effect: 'fire/fire-ring', palette: ['#eeee00', '#ff00ff'] }));
  assert.throws(() => validateScene({ effect: 'model/starfall', color: 'white' }), /scene\.color/);
  assert.throws(() => validateScene({ effect: 'model/starfall', palette: ['#ffffff', '#000000'] }), /scene\.palette/);
  assert.throws(() => validateScene({ effect: 'model/typhoon', speed: 0 }), /scene\.speed/);
  assert.throws(() => validateScene({ effect: ['model/typhoon'] }), /scene\.effect/);
  assert.throws(() => validateScene({ effect: 'fire/fire-ring', color: '#ffffff' }), /scene\.color/);
  assert.throws(() => rules.validate('skill-effects', { bdruid: { burst: { aoe: { effect: 'model/typhoon' } } } }, catalog), /aoe\.effect/);
  assert.throws(() => rules.validate('skill-effects', { bdruid: { 'attacks:月火术': { scene: null } } }, catalog), /月火术\.scene/);
});

test('整组关闭和替换优先于旧范围设置，独立命中仍使用原阶段', () => {
  const event = { kind: 'aoe', school: 'fire', fxClass: 'bdruid', fxSkill: 'burst', fxScene: 'model/starfall' };
  const range = { effect: 'ice/frost-nova', scale: 0.62 };
  const config = { bdruid: { burst: { aoe: range } } };
  const stages = config.bdruid.burst;
  rules.validate('skill-effects', config, catalog);
  assert.deepEqual(sceneEffectFor(event, config), { effect: 'model/starfall', original: true });
  assert.deepEqual(pixelEffectFor(event, config).slice(0, 2), [pixelEffects[range.effect], 0.62]);
  stages.aoe = null;
  assert.equal(pixelEffectFor(event, config), undefined);
  assert.equal(sceneEffectFor(event, config).effect, 'model/starfall');

  stages.aoe = range;
  stages.scene = null;
  assert.equal(sceneEffectFor(event, config), undefined);
  assert.equal(pixelEffectFor(event, config), undefined);
  assert.equal(pixelEffectFor({ ...event, kind: 'hit' }, config)[0], pixelEffects['arcane/mana-burst']);

  stages.scene = { effect: 'model/solar-beam', speed: 2 };
  assert.deepEqual(sceneEffectFor(event, config), stages.scene);
  assert.equal(pixelEffectFor(event, config), undefined);
  stages.scene = { effect: 'water/splash', speed: 1.5 };
  assert.deepEqual(sceneEffectFor(event, config).pixel.slice(0, 3), [pixelEffects['water/splash'], 0.4, 1.5]);
  assert.equal(pixelEffectFor(event, config), undefined);
  delete stages.scene;
  assert.equal(pixelEffectFor(event, config)[0], pixelEffects[range.effect]);
});

test('星辰坠落、日光术和台风沿实际施法路径标记场景表现', () => {
  const { sim, source, target, skills } = setup('bdruid');
  sim.applySkillHit(source, target, skills.burst, 1);
  assert.equal(source.auraVisual.fxScene, 'model/starfall');
  const direct = eventFor(sim, 'hit', source, skills.burst);
  assert.equal(direct.fxScene, 'model/starfall');
  sim.t++;
  sim.updateUnit(source, 1 / 60);
  assert.equal(eventFor(sim, 'aoe', source, skills.burst).fxScene, 'model/starfall');

  sim.canAffect = () => true;
  sim.castTactical(source, target, skills.interrupt);
  const zone = sim.zones[0];
  assert.equal(zone.fxScene, 'model/solar-beam');
  assert.equal(zone.fxSkill, 'interrupt');
  assert.equal(zone.until, sim.t + skills.interrupt.dur);
  target.castKind = 'attack';
  sim.updateZones(0);
  assert.equal(target.castKind, '');
  assert.ok(target.silenceT > sim.t);

  sim.castTactical(source, target, skills.tactical);
  assert.equal(eventFor(sim, 'typhoon', source, skills.tactical).fxScene, 'model/typhoon');
  assert.equal(eventFor(sim, 'aoe', source, skills.tactical).fxScene, 'model/typhoon');
  sim.fx.length = 0;
  target.x = source.x + skills.tactical.range * 2;
  sim.castTactical(source, null, skills.tactical);
  eventFor(sim, 'typhoon', source, skills.tactical);
  assert.equal(sim.fx.some(event => event.kind === 'aoe'), false);
});

test('持续场景替换跟随锚点、按楼层贴地并到期回收', () => {
  const root = new Group();
  const scene = new SceneSpellEffects(root, (_x, _y, point) => point.floor === 'upper' ? 80 : 0);
  const point = { x: 10, y: 20, floor: 'upper' };
  const source = { key: {}, point, effect: { effect: 'model/solar-beam', scale: 1.25, color: '#ffbb00' }, r: 60, until: 5 };
  scene.sync(0, [source]);
  const [disk, rim, beam] = root.children[0].children;
  assert.equal(disk.geometry.parameters.radius, 60);
  assert.equal(disk.geometry.attributes.position.getY(0), Math.fround(80.7));
  assert.equal(beam.geometry.parameters.height, 137.5);
  assert.equal(beam.material.color.getHexString(), 'ffbb00');
  Object.assign(point, { x: 30, y: 40, floor: null });
  scene.sync(2, [source]);
  assert.deepEqual(beam.position.toArray(), [30, 68.75, 40]);
  assert.equal(rim.geometry.attributes.position.getY(0), Math.fround(0.7));
  let disposed = 0;
  beam.material.addEventListener('dispose', () => disposed++);
  scene.sync(source.until, [source]);
  assert.equal(root.children.length, 0);
  assert.equal(disposed, 1);
});

test('台风换成落星时完整播放一次并回收星体、拖尾和涟漪', () => {
  const root = new Group();
  const scene = new SceneSpellEffects(root, () => 0);
  const source = { key: {}, point: { x: 0, y: 0 }, effect: { effect: 'model/starfall' }, r: 90,
    dx: 1, dy: 0, short: true, until: TYPHOON_DURATION };
  scene.sync(0, [source]);
  const group = root.children[0];
  const [star] = group.children;
  assert.equal(star.position.x, 45);
  let disposed = 0;
  star.children[0].geometry.addEventListener('dispose', () => disposed++);
  scene.sync(0.6, [source]);
  assert.deepEqual(group.children.map(mesh => mesh.geometry.type), ['RingGeometry']);
  assert.equal(disposed, 1);
  group.children[0].geometry.addEventListener('dispose', () => disposed++);
  scene.sync(TYPHOON_DURATION, [source]);
  assert.equal(root.children.length, 0);
  assert.equal(disposed, 2);
  assert.equal(scene.falling, 0);
});

test('每个专精共有六个护甲槽，经典套装与原有款式均可选', () => {
  assert.deepEqual(Object.keys(equipment.slots), ['head', 'shoulder', 'chest', 'legs', 'back', 'hands', 'mainHand', 'offHand']);
  assert.equal(classic.armorSets.length, 13);
  for (const cls of CLASS_ORDER) {
    const family = CLASS_FAMILY[cls];
    const template = equipment.templateFor(family);
    assert.ok(template);
    for (const slot of ['head', 'shoulder', 'chest', 'legs', 'back', 'hands', 'mainHand']) {
      const items = equipment.choices(cls, family, slot);
      assert.ok(items.length >= 2, cls + '/' + slot);
      assert.notEqual(items[0].color, items[1].color);
      if (template.slots[slot]) assert.ok(items.some(item => item.id === template.slots[slot] && Number.isInteger(item.source.itemId)));
    }
  }
  assert.equal(equipment.item(equipment.templateFor('圣骑士').slots.head).name, '审判头冠');
  assert.equal(equipment.item(equipment.templateFor('唤魔师').slots.back).source.itemId, 228207);
  assert.ok(!equipment.choices('warrior', '战士', 'head').some(item => item.id === 'judgement-head'));
});

test('30 个专精的出场预设引用各自的完整套装，专属单件按专精和手位筛选', () => {
  const presets = JSON.parse(readFileSync(new URL('../config/spec-equipment.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateOutfit(presets), presets);
  for (const cls of CLASS_ORDER) {
    const { name, slots } = equipment.specTemplateFor(cls);
    assert.deepEqual(presets[cls][0], { id: 'starter', name, slots });
    for (const slot of ['head', 'shoulder', 'chest', 'legs', 'back', 'hands', 'mainHand']) {
      assert.equal(equipment.item(slots[slot]).spec, cls);
    }
  }
  const gear = equipment.specTemplateFor('fdk').slots;
  assert.throws(() => validateOutfit({ bdk: { head: gear.head } }), /无法使用/);
  assert.throws(() => validateOutfit({ fdk: { mainHand: gear.offHand } }), /无法使用/);
});

test('经典武器覆盖全部类别，新式握法按专精和左右手筛选', () => {
  assert.equal(new Set(classic.weapons.map(weapon => weapon.type)).size, 17);
  for (const weapon of classic.weapons) {
    const appearance = equipment.item(weapon.id);
    assert.ok(appearance.source.url.endsWith('item=' + weapon.source.itemId));
    assert.ok(CLASS_ORDER.some(cls => ['mainHand', 'offHand'].some(slot =>
      equipment.choices(cls, CLASS_FAMILY[cls], slot).includes(appearance))), weapon.name);
  }
  const monk = { mainHand: 'wow-18203', offHand: 'wow-18202' };
  assert.equal(equipment.resolve(monk).weaponLoadout.grip, 'dual');
  assert.doesNotThrow(() => validateOutfit({ wwmonk: monk }));
  assert.throws(() => validateOutfit({ wwmonk: { ...monk, offHand: 'wow-18203' } }), /offHand/);
  const mage = { mainHand: 'wow-19861', offHand: 'wow-19366' };
  assert.equal(equipment.resolve(mage).weaponLoadout.grip, 'single');
  assert.equal(equipment.resolve(mage).weaponLoadout.off.model, 'focus');
  assert.doesNotThrow(() => validateOutfit({ firemage: mage }));
  assert.throws(() => validateOutfit({ firemage: { ...mage, mainHand: 'wow-22631' } }), /需要单手主武器/);
  for (const mainHand of ['wow-19361', 'wow-19368']) {
    assert.doesNotThrow(() => validateOutfit({ markhunter: { mainHand } }));
    assert.equal(equipment.resolve({ mainHand }).weaponLoadout.grip, 'twoHanded');
    assert.throws(() => validateOutfit({ survhunter: { mainHand } }), /mainHand/);
  }
});

test('外观配置校验专精、槽位、护甲类别和副手搭配', () => {
  assert.deepEqual(validateOutfit({}), {});
  assert.throws(() => validateOutfit({ unavailable: [] }), /专精无效/);
  assert.throws(() => validateOutfit({ fdk: { ring: 'ironhold-head' } }), /fdk\.ring/);
  assert.throws(() => validateOutfit({ fdk: { head: 'starweave-head' } }), /fdk\[0\]\.slots\.head/);
  assert.throws(() => validateOutfit({ fdk: { head: 'ironhold-chest' } }), /fdk\[0\]\.slots\.head/);
  assert.throws(() => validateOutfit({ firemage: { mainHand: 'miststeel-bow' } }), /firemage\[0\]\.slots\.mainHand/);
  assert.throws(() => validateOutfit({ fdk: { offHand: 'amberlight-sword' } }), /需要单手主武器/);
  assert.throws(() => validateOutfit({ fdk: { mainHand: 'miststeel-greatsword', offHand: 'amberlight-sword' } }), /需要单手主武器/);
});

test('旧的单套配置迁移为预设列表，保留所选外观并校验新预设', () => {
  const slots = { head: 'ironhold-head', mainHand: 'miststeel-sword', offHand: 'amberlight-sword' };
  const legacy = { fdk: { ...slots, wrist: 'ironhold-wrist', waist: 'ironhold-waist', feet: 'ironhold-feet' }, pwar: {} };
  const migrated = { fdk: [{ id: 'original', name: '原配装', slots }] };
  assert.deepEqual(validateOutfit(legacy), migrated);
  assert.deepEqual(validateOutfit(migrated), migrated);
  assert.equal(legacy.fdk.wrist, 'ironhold-wrist');
  const second = { id: 'ice', name: ' 冰刺 ', slots: { mainHand: 'wow-19106' } };
  const both = { fdk: [...migrated.fdk, second] };
  assert.deepEqual(validateOutfit(both), { fdk: [...migrated.fdk, { ...second, name: '冰刺' }] });
  assert.throws(() => validateOutfit({ fdk: [second, second] }), /预设 ID 无效或重复/);
  assert.throws(() => validateOutfit({ fdk: [{ ...second, name: ' ' }] }), /请填写预设名称/);
  assert.throws(() => validateOutfit({ fdk: [{ ...second, slots: legacy.fdk }] }), /\.slots\.wrist/);
});

test('更换或卸下主手只在组合失效时移除副手', () => {
  const outfit = { back: 'pineveil', mainHand: 'miststeel-sword', offHand: 'amberlight-sword' };
  const resolved = equipment.resolve(outfit).weaponLoadout;
  assert.equal(resolved.grip, 'dual');
  assert.equal(resolved.main.id, 'miststeel-sword');
  assert.equal(resolved.off.id, 'amberlight-sword');
  assert.equal(equipment.changeSlot(outfit, 'mainHand', 'amberlight-sword').offHand, outfit.offHand);
  assert.deepEqual(equipment.changeSlot(outfit, 'mainHand', 'miststeel-greatsword'), {
    back: 'pineveil', mainHand: 'miststeel-greatsword',
  });
  assert.equal(equipment.changeSlot(outfit, 'mainHand', 'wow-19106').offHand, undefined);
  assert.deepEqual(equipment.changeSlot(outfit, 'mainHand'), { back: 'pineveil' });
  assert.equal(outfit.offHand, 'amberlight-sword');
  assert.equal(equipment.resolve({ mainHand: 'miststeel-sword', offHand: 'amberlight-shield' }).weaponLoadout.grip, 'shield');
  assert.equal(equipment.resolve({ back: 'pineveil' }).weaponLoadout, undefined);
});

test('外观按单位身份独立抽取并缓存，零套和单套不消耗随机数', () => {
  const units = [
    { cls: 'fdk', side: 'p', id: 1 }, { cls: 'fdk', side: 'e', id: 2 }, { cls: 'fdk', side: 'p', id: 3 },
    { cls: 'hpal', side: 'p', id: 4 }, { cls: 'pwar', side: 'e', id: 5 },
  ];
  const options = [
    equipment.resolve({ head: 'ironhold-head' }), equipment.resolve({ head: 'pale-rider-head' }),
    equipment.resolve({ mainHand: 'wow-19106' }),
  ];
  const bySpec = { fdk: options, hpal: [{}], pwar: [] };
  const rolls = [0, 2, 2];
  const assigned = assignEquipment(units, bySpec, count => {
    assert.equal(count, options.length);
    return rolls.shift();
  });
  assert.deepEqual(rolls, []);
  assert.deepEqual(units.map(unit => assigned.get(unit)), [options[0], options[2], options[2], bySpec.hpal[0], undefined]);
  units[0].dead = true;
  units[0].dead = false;
  assert.equal(assigned.get(units[0]), options[0]);
  const anotherBattle = units.map(unit => ({ ...unit }));
  assert.equal(assigned.get(anotherBattle[0]), undefined);
  assert.equal(assignEquipment(anotherBattle, bySpec, () => 1).get(anotherBattle[0]), options[1]);
});

test('常驻模型比例用于锚点高度，幽魂之狼优先使用自己的形态和比例', () => {
  const unit = { cls: 'ensham', ghostWolfUntil: 6 };
  const appearance = { form: 'tree', scale: 1.4 };
  assert.equal(unitForm(unit, 5, appearance), 'wolf');
  assert.equal(formHeight('wolf', appearance), 19);
  assert.equal(unitForm(unit, 6, appearance), 'tree');
  assert.equal(formHeight('tree', appearance), 39 * 1.4);
});
