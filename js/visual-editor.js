import { pixelEffectFor, pixelEffects, sceneEffectFor } from './combat-fx.js';
import { createPixelAnimation, pixelWorldScale } from './pixel-animation.js';
import { createModelPreview } from './model-preview.js';
import { createSceneSpellPreview } from './scene-spell-preview.js';
import { TYPHOON_DURATION } from './scene-spell-fx.js';
import { defaultEquipment } from './unit-figures.js';
import { isHumanForm, unitForm } from './unit-forms.js';
import { isWearableForm } from './unit-biped.js';
import { skillModelAppearance } from './visual-config.js';
import { wotlkItems, wotlkSpells } from './wotlk-reference.js';

const $ = id => document.getElementById(id);
const { catalog, files, forms, grips, weapons, equipment, limits, own, sceneModels, skillModels,
  skillModelKey, modelsFor, validate, read } = VISUAL_RULES;
const skills = catalog(CLASS_ORDER, CLASSES);
const skillModelLinks = {
  'summon-models': 'manage-summon',
  'transformation-models': 'manage-transformation',
};
const summonActions = {
  pet: '自动撕咬，接到杀戮命令后扑向指定目标。',
  fireele: '对视线内的敌人投射火焰箭。',
  wolves: '两只狼魂各自贴近目标后扑咬。',
  clones: '土灵与火灵跟随本体近战出手。',
  link: '持续减伤，周期均衡范围内友军的生命百分比。',
  spring: '周期治疗范围内生命比例最低的队友。',
  portal: '为队友提供两点之间的传送。',
};
const skillModelItems = Object.fromEntries(Object.keys(skillModelLinks).map(type => [
  type,
  new Map([...skills].flatMap(([cls, entries]) => [...modelsFor(type, entries)].map(([id, names]) => [
    cls + '/' + id, { cls, id, label: CLASSES[cls].name + ' · ' + names.join(' / ') },
  ]))),
]));
const skillModelSelection = {};
const endpoint = 'api/visual-config';
const readOnly = document.documentElement.hasAttribute('data-taptap-package')
  || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const tabs = [...document.querySelectorAll('[data-type]')];
const states = Object.fromEntries(Object.keys(files).map(key => [key, {
  draft: {}, saved: '{}', etag: null, status: '正在读取配置', error: false, busy: true, loading: true, recovery: null,
}]));
const outdatedService = '已从文件读取配置。本地服务需要重启，重启后可保留草稿并重试。';
const stageNames = { castStart: '读条开始', activate: '施放生效', hit: '命中', aoe: '范围', heal: '治疗', scene: '范围表现' };
const formNames = { humanoid: '人形', robe: '法袍', dracthyr: '龙人', bear: '熊', cat: '豹', moonkin: '枭兽', tree: '生命之树' };
const gripNames = { fists: '徒手', staff: '法杖', bow: '弓', dual: '双持', twoHanded: '双手', shield: '单手与盾' };
const weaponNames = { sword: '剑', axe: '斧', mace: '锤', dagger: '匕首', glaive: '战刃' };
const weaponGrips = new Set(['dual', 'twoHanded', 'shield']);
const slotNames = {
  attacks: '攻击', burst: '爆发', heal: '治疗', tactical: '战术', interrupt: '打断',
  survival: '生存', support: '支援', mobility: '机动', mitigate: '防护', taunt: '嘲讽',
  breath: '吐息', fur: '防护', springTotem: '图腾',
};
const gearGroups = [
  ['gear-left', ['head', 'shoulder', 'chest']],
  ['gear-right', ['back', 'hands', 'legs']],
  ['gear-hands', ['mainHand', 'offHand']],
];
const referenceQuality = ['粗糙', '普通', '优秀', '精良', '史诗', '传说', '神器', '传家宝'];
const referenceSlots = {
  1: '头部', 3: '肩部', 5: '胸部', 7: '腿部', 10: '手部', 13: '单手', 14: '副手盾牌',
  15: '远程', 16: '背部', 17: '双手', 20: '法袍', 21: '主手', 22: '副手', 23: '副手持物', 26: '远程',
};
const referenceItemTypes = {
  2: {
    0: '单手斧', 1: '双手斧', 2: '弓', 3: '枪械', 4: '单手锤', 5: '双手锤', 6: '长柄武器',
    7: '单手剑', 8: '双手剑', 10: '法杖', 13: '拳套', 15: '匕首', 18: '弩', 19: '魔杖',
  },
  4: { 0: '杂项护甲', 1: '布甲', 2: '皮甲', 3: '锁甲', 4: '板甲', 6: '盾牌' },
};
const referenceProcEvents = [
  [0x4, '近战普攻'], [0x8, '受到近战普攻'], [0x10, '近战技能'], [0x20, '受到近战技能'],
  [0x40, '远程普攻'], [0x80, '受到远程普攻'], [0x100, '远程技能'], [0x200, '受到远程技能'],
  [0x4400, '施放有益法术'], [0x11000, '施放敌对法术'], [0x22000, '受到敌对法术'],
  [0x80000, '受到周期效果'],
];

function referenceRange([minimum, maximum]) {
  if (!maximum) return '自身';
  if (maximum === 50000) return '全局';
  return (minimum ? minimum + '–' + maximum : maximum) + ' 码';
}

function describeReferenceSpell(spell) {
  const parts = ['3.3.5a', '技能 ID ' + spell.spellId];
  const cast = spell.passive ? '被动' : spell.channeled ? '引导'
    : spell.castMs > 0 ? '基础读条 ' + spell.castMs / 1000 + ' 秒' : '瞬发';
  parts.push(cast);
  if (spell.friendlyRangeYards) {
    parts.push('敌方 ' + referenceRange(spell.rangeYards) + ' / 友方 ' + referenceRange(spell.friendlyRangeYards));
  } else if (spell.rangeYards) {
    parts.push('射程 ' + referenceRange(spell.rangeYards));
  }
  if (spell.procFlags) {
    const events = referenceProcEvents.filter(([mask]) => spell.procFlags & mask).map(([, name]) => name);
    parts.push('触发事件 ' + (events.length ? events.join('、') : '0x' + spell.procFlags.toString(16)));
  }
  if (spell.triggerSpellIds) parts.push('关联触发 ID ' + spell.triggerSpellIds.join('、'));
  return parts.join(' · ');
}

let type = 'skill-effects';
let cls = CLASS_ORDER[0], skillId, stage, gearSlot = 'head';
let canWrite = false;
let modelPreview, modelPreviewFailed = false;
let spellPreview, spellPreviewFailed = false;
let pixelRequest = 0;
const pixelCanvas = $('pixel-canvas');
const ctx = pixelCanvas.getContext('2d');
ctx.imageSmoothingEnabled = false;
const isModel = () => type === 'spec-models';
const isEquipment = () => type === 'spec-equipment';
const isSkillModel = () => Object.hasOwn(skillModelItems, type);
const isSummon = () => type === 'summon-models';
const usesModel = () => isModel() || isEquipment() || isSkillModel();
const current = () => states[type];
const bucket = () => own(current().draft, cls);
const entry = () => skills.get(cls).get(skillId);
const currentSkillModel = () => skillModelItems[type].get(skillModelSelection[type]);
const hasLegacyRange = () => stage === 'scene' && own(own(bucket(), skillId), 'aoe') !== undefined;
const presetIds = new Map();
const presets = () => bucket() || [];
const currentPreset = () => presets().find(preset => preset.id === presetIds.get(cls)) ?? presets()[0];
const currentTemplate = () => equipment.templateFor(CLASS_FAMILY[cls]);
const settings = () => {
  if (isEquipment()) return currentPreset()?.slots;
  if (isSkillModel()) {
    const model = currentSkillModel();
    return own(own(current().draft, model.cls), model.id);
  }
  return isModel() ? bucket() : own(own(bucket(), skillId), stage);
};

function addPreset(name, slots = {}) {
  const list = presets();
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, '0')).join('');
  const preset = { id, name: name ?? '外观 ' + (list.length + 1), slots: { ...slots } };
  current().draft[cls] = [...list, preset];
  presetIds.set(cls, preset.id);
  return preset;
}

function renderPresets() {
  const preset = currentPreset();
  const items = presets().map(({ id, name }) => [id, name]);
  options($('gear-preset'), items.length ? items : [['', '默认外观']], preset?.id);
  $('gear-preset').disabled = $('gear-copy').disabled = $('gear-rename').disabled = $('gear-delete').disabled = !preset;
  $('gear-preset-note').hidden = items.length < 2;
  const specTemplate = equipment.specTemplateFor(cls);
  $('gear-spec-template').hidden = readOnly || !specTemplate;
  if (specTemplate) $('gear-apply-spec').textContent = '套用「' + specTemplate.name + '」';
  const template = currentTemplate();
  $('gear-template').hidden = readOnly || !template;
  if (template) {
    $('gear-apply-template').textContent = '套用「' + template.name + '」';
    $('gear-template-source').href = template.source.url;
    $('gear-template-source').textContent = template.source.version + ' · 出处 ↗';
  }
}

function gearButton(className) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.innerHTML = '<span class="gear-icon" aria-hidden="true"></span><span class="gear-text"><strong></strong><small></small></span>';
  return button;
}

function describeGear(button, slot, item, title, subtitle) {
  const icon = button.firstElementChild;
  icon.dataset.shape = item?.model ?? slot;
  if (item) {
    icon.style.setProperty('--gear-tone', item.color);
    icon.style.setProperty('--gear-trim', item.trim);
  } else {
    icon.style.removeProperty('--gear-tone');
    icon.style.removeProperty('--gear-trim');
  }
  button.classList.toggle('has-appearance', Boolean(item));
  button.querySelector('strong').textContent = title;
  const detail = button.querySelector('small');
  detail.textContent = subtitle || '';
  detail.hidden = !subtitle;
}

const gearButtons = new Map();
for (const [group, slots] of gearGroups) {
  for (const slot of slots) {
    const button = gearButton('gear-slot');
    button.setAttribute('aria-controls', readOnly ? 'gear-availability' : 'gear-choices');
    button.addEventListener('click', () => {
      gearSlot = slot;
      gearNotice('');
      renderEquipmentFields();
      if (matchMedia('(max-width: 740px)').matches) $('equipment-fields').scrollIntoView({ block: 'nearest' });
    });
    $(group).append(button);
    gearButtons.set(slot, button);
  }
}

function gearNotice(message) {
  $('gear-change').textContent = message;
  $('gear-change').hidden = !message;
}

function renderEquipmentFields() {
  const outfit = currentPreset()?.slots || {};
  const allowsOffHand = equipment.allowsOffHand(outfit);
  let help = '';
  for (const [slot, button] of gearButtons) {
    const item = equipment.item(outfit[slot]);
    let label = item?.name || '默认外观';
    if (slot === 'offHand' && outfit.mainHand && !item) label = allowsOffHand ? '空置' : '主手占用';
    describeGear(button, slot, item, equipment.slots[slot], label);
    button.setAttribute('aria-pressed', String(slot === gearSlot));
    if (readOnly && slot === gearSlot) help = item?.detail ? label + ' · ' + item.detail : label;
  }

  let choices = readOnly ? [] : equipment.choices(cls, CLASS_FAMILY[cls], gearSlot);
  if (!readOnly && gearSlot === 'offHand') {
    if (!choices.length) help = '该专精没有副手款式。';
    else if (!allowsOffHand) {
      help = outfit.mainHand ? '当前主手占用双手。' : '请先选择单手主武器。';
      choices = [];
    }
  } else if (!readOnly && gearSlot === 'mainHand' && outfit.offHand) {
    help = '切换到双手武器或卸下主手时，副手也会卸下。';
  }
  $('gear-slot-title').textContent = equipment.slots[gearSlot] + '外观';
  $('gear-availability').textContent = help;
  $('gear-availability').hidden = !help;
  $('gear-remove').hidden = readOnly || !outfit[gearSlot];
  const source = equipment.item(outfit[gearSlot])?.source;
  const link = $('gear-item-source');
  link.hidden = !source;
  if (source) {
    link.href = source.url;
    link.textContent = source.version + ' · ' + (source.ensemble ? '套装物品 ' : '物品 ') + source.itemId + ' ↗';
  }
  const reference = wotlkItems[source?.itemId];
  const details = $('gear-item-reference');
  details.hidden = !reference;
  if (reference) {
    details.textContent = ['3.3.5a', '物品等级 ' + reference.itemLevel, referenceQuality[reference.quality],
      referenceItemTypes[reference.itemClass]?.[reference.subclass], referenceSlots[reference.slot]].filter(Boolean).join(' · ');
  }
  if (readOnly) return;
  const list = $('gear-choices');
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.appearance : undefined;
  const buttons = choices.map(item => {
    const button = gearButton('gear-choice');
    const detail = item.source ? item.detail + ' · ' + item.source.version : item.detail;
    describeGear(button, gearSlot, item, item.name, detail);
    button.dataset.appearance = item.id;
    button.setAttribute('aria-pressed', String(outfit[gearSlot] === item.id));
    return button;
  });
  list.replaceChildren(...buttons);
  if (focused) buttons.find(button => button.dataset.appearance === focused)?.focus({ preventScroll: true });
}

function changeGear(id) {
  const preset = currentPreset() || addPreset();
  const before = preset.slots;
  const next = equipment.changeSlot(before, gearSlot, id);
  preset.slots = next;
  const removedOffHand = before?.offHand && !next.offHand && gearSlot === 'mainHand';
  gearNotice(removedOffHand ? '已卸下副手 ' + equipment.item(before.offHand).name + '。' : '');
  draftChanged(true);
  if (!id) gearButtons.get(gearSlot).focus({ preventScroll: true });
}

function options(select, items, value) {
  select.replaceChildren(...items.map(([key, text]) => new Option(text, key)));
  if (items.some(([key]) => key === value)) select.value = value;
  return select.value;
}

function applyRange(id, [min, max]) {
  $(id).min = min;
  $(id).max = max;
}
applyRange('model-scale', limits.modelScale);
applyRange('skill-model-scale', limits.modelScale);
applyRange('fx-scale', limits.fxScale);
applyRange('fx-speed', limits.speed);

const families = new Map();
for (const key of CLASS_ORDER) {
  const family = CLASS_FAMILY[key];
  if (!families.has(family)) {
    const group = document.createElement('optgroup');
    group.label = family;
    families.set(family, group);
    $('spec').append(group);
  }
  families.get(family).append(new Option(CLASSES[key].name, key));
}

function previewEvent(kind = stage) {
  const { skill } = entry();
  let school = skill.fxSchool || skill.style;
  if (kind === 'hit' && skill.chain) school = 'lightning';
  if (kind === 'hit' && skill.totem?.effect === 'damage') school = skill.totem.kind === 'wolves' ? 'slash' : 'fire';
  if (kind === 'hit' && !school && !skill.totem && CLASSES[cls].role !== 'ranged') school = 'slash';
  if (kind === 'aoe' && (skill.aura || skill.ignite)) school = 'fire';
  if (kind === 'aoe' && skill.totem?.link) school = 'water';
  if (kind === 'aoe' && skill.kind === 'karma') school = 'nature';
  if (kind === 'aoe' && skill.kind === 'leapstrike' && !school) school = 'earth';
  if (kind === 'heal' && skill.totem?.effect === 'heal') school = 'water';
  return { kind, fxClass: cls, fxSkill: skillId, fxScene: skill.visualScene, school,
    r: skill.aoe || skill.r || (skill.visualScene ? skill.range : undefined) };
}

function renderSkillModelFields() {
  skillModelSelection[type] = options($('skill-model'),
    [...skillModelItems[type]].map(([key, { label }]) => [key, label]), skillModelSelection[type]);
  const { id } = currentSkillModel();
  const defaults = skillModels[type][id];
  const model = settings() || {};
  $('skill-model-label').textContent = isSummon() ? '召唤来源' : '变身技能';
  const action = isSummon() ? summonActions[id] : '';
  $('summon-action').hidden = !action;
  $('summon-action').textContent = action;
  $('skill-model-scale').placeholder = defaults.scale;
  $('skill-model-scale').value = model.scale ?? (readOnly ? defaults.scale : '');
  $('skill-model-color').placeholder = defaults.color;
  $('skill-model-color').value = model.color ?? (readOnly ? defaults.color : '');
  $('preview-name').textContent = defaults.name;
}

function renderFields() {
  $('effect-fields').hidden = usesModel();
  $('skill-model-fields').hidden = !isSkillModel();
  $('spec-field').hidden = isSkillModel();
  $('model-fields').hidden = !isModel();
  $('equipment-fields').hidden = !isEquipment();
  $('pixel-controls').hidden = usesModel();
  $('model-stage').hidden = $('model-view').hidden = $('model-controls').hidden = !usesModel();
  $('model-stage').classList.toggle('gear-stage', isEquipment());
  $('pose-field').hidden = isSummon();
  for (const option of $('pose').options) {
    option.hidden = option.disabled = isSkillModel() && ['summon', 'ride'].includes(option.value);
  }
  if ($('pose').selectedOptions[0]?.disabled) $('pose').value = 'idle';
  $('gear-spec').hidden = !isEquipment();
  $('preview-name').hidden = isEquipment();
  $('preview-title').textContent = isEquipment() ? '试穿预览' : isSummon() ? '召唤物预览' : isSkillModel() ? '变身预览' : '预览';
  const specHost = $(isEquipment() ? 'gear-spec' : 'configuration-fields');
  if ($('spec-field').parentElement !== specHost) specHost.prepend($('spec-field'));
  for (const [group] of gearGroups) $(group).hidden = !isEquipment();
  $('gear-form-field').hidden = true;
  $('gear-cloak-note').hidden = true;
  $('file-name').textContent = 'config/' + files[type];
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.type === type));

  if (isSkillModel()) {
    renderSkillModelFields();
  } else if (isEquipment()) {
    renderPresets();
    renderEquipmentFields();
  } else if (isModel()) {
    const model = bucket() || {};
    const form = unitForm({ cls }, 0, model);
    const formDefault = unitForm({ cls }, 0, {});
    options($('form'), [['', '默认 · ' + formNames[formDefault]], ...Object.entries(formNames)], model.form);
    $('model-scale').placeholder = '1';
    $('model-scale').value = model.scale ?? (readOnly ? 1 : '');
    $('model-color').value = model.color ?? '';
    const baseGear = defaultEquipment({ cls, role: CLASSES[cls].role }, form);
    options($('grip'), [['', '默认 · ' + gripNames[baseGear.grip]], ...grips.map(grip => [grip, gripNames[grip]])], model.equipment?.grip);
    options($('weapon'), weapons.map(weapon => [weapon, weaponNames[weapon]]), model.equipment?.weapon ?? baseGear.weapon);
    const holdsEquipment = isWearableForm(form);
    const grip = model.equipment?.grip ?? (readOnly ? baseGear.grip : undefined);
    $('grip').disabled = readOnly || !holdsEquipment;
    $('equipment-help').hidden = holdsEquipment;
    $('weapon-field').hidden = !holdsEquipment || !weaponGrips.has(grip);
    const savedPresets = own(JSON.parse(states['spec-equipment'].saved), cls);
    $('model-weapon-note').hidden = !holdsEquipment || !savedPresets?.some(preset => preset.slots.mainHand);
    $('preview-name').textContent = CLASSES[cls].name + ' · ' + formNames[form];
  } else {
    const available = [...skills.get(cls)];
    $('spec-combo').textContent = SPEC_COMBOS[cls];
    const skillItems = available.map(([id, { skill }]) => {
      const label = slotNames[id.split(':')[0]];
      return [id, skill.name + (label ? ' · ' + label : '')];
    });
    skillId = options($('skill'), skillItems, skillId);
    const currentSkill = entry();
    const reference = wotlkSpells[CLASS_FAMILY[cls]]?.[currentSkill.skill.name];
    const details = $('skill-reference');
    details.hidden = !reference;
    if (reference) details.textContent = describeReferenceSpell(reference);
    let hasModel = false;
    for (const [key, button] of Object.entries(skillModelLinks)) {
      const id = skillModelKey(key, currentSkill.skill);
      const exists = skillModelItems[key].has(cls + '/' + id);
      $(button).hidden = !exists;
      hasModel ||= exists;
    }
    $('skill-model-links').hidden = !hasModel;
    const allStages = currentSkill?.stages || [];
    const stages = allStages.includes('scene') ? ['scene', ...allStages.filter(key => key !== 'aoe' && key !== 'scene')] : allStages;
    stage = options($('stage'), stages.map(key => [key, stageNames[key]]), stage);
    $('no-stage').hidden = Boolean(stage);
    $('stage-fields').hidden = !stage;
    if (stage) {
      const event = previewEvent();
      const scene = stage === 'scene';
      const base = scene ? undefined : pixelEffectFor(event, {});
      const fx = settings();
      const sceneFx = readOnly && scene ? sceneEffectFor(event, current().draft) : undefined;
      const pixels = readOnly ? (scene ? sceneFx?.pixel : pixelEffectFor(event, current().draft)) : undefined;
      const model = readOnly ? Boolean(sceneFx && !pixels) : Object.hasOwn(sceneModels, fx?.effect);
      const defaultName = scene ? sceneModels[event.fxScene] : base?.[0].meta.name ?? '无特效';
      $('effect-legend').textContent = scene ? '范围特效' : '像素特效';
      options($('effect'), [
        ['', '默认 · ' + defaultName],
        ['off', scene ? '关闭范围表现' : '关闭像素特效'],
        ...(scene ? Object.entries(sceneModels).map(([key, name]) => [key, '3D · ' + name]) : []),
        ...VISUAL_RULES.effects.map(key => [key, pixelEffects[key].meta.name + ' · ' + key]),
      ], fx === null ? 'off' : fx?.effect);
      $('legacy-range').hidden = fx !== undefined || !hasLegacyRange();
      $('effect-options').hidden = readOnly ? !sceneFx && !pixels : !fx;
      $('fx-color-field').hidden = !model;
      $('fx-palette-fields').hidden = model;
      $('fx-scale').placeholder = model ? '1' : base?.[1] ?? '0.4';
      $('fx-speed').placeholder = model ? '1' : base?.[2] ?? '2';
      $('fx-scale').value = fx?.scale ?? (readOnly ? pixels?.[1] ?? 1 : '');
      $('fx-speed').value = fx?.speed ?? (readOnly ? pixels?.[2] ?? 1 : '');
      $('fx-color').value = fx?.color ?? '';
      $('palette').value = (fx?.palette ?? pixels?.[3]?.palette)?.join(', ') ?? '';
    }
    $('preview-name').textContent = (currentSkill?.skill.name || CLASSES[cls].name) + (stage ? ' · ' + stageNames[stage] : '');
  }
  updateActions();
  updatePreview();
}

function validationError(state = current(), key = type) {
  try {
    validate(key, state.draft, skills, CLASS_FAMILY);
  } catch (error) {
    return error.message;
  }
  return '';
}

function updateActions() {
  const state = current();
  const error = validationError();
  const dirty = JSON.stringify(state.draft) !== state.saved;
  $('save').disabled = !canWrite || !state.etag || state.busy || state.recovery || !dirty || Boolean(error);
  $('restore').disabled = state.busy || (isEquipment() ? !Object.keys(settings() || {}).length : settings() === undefined && !hasLegacyRange());
  $('stage-fields').disabled = $('model-fields').disabled = $('equipment-fields').disabled =
    $('skill-model-fields').disabled = state.loading;
  $('restore').title = isEquipment() ? '清空当前预设的装备外观' :
    isSkillModel() ? '恢复当前模型的默认配置' :
      isModel() ? '恢复当前专精模型的默认配置' : '恢复当前特效阶段的默认配置';
  $('reload').hidden = !state.recovery || state.busy;
  $('reload').textContent = dirty
    ? (state.recovery === 'conflict' ? '放弃草稿并重新读取' : '保留草稿并重试')
    : '重试读取';
  $('status').textContent = error || state.status || (dirty ? '有未保存的修改' : readOnly ? '已读取发布配置' : '已读取配置');
  $('status').classList.toggle('error', Boolean(error) || state.error);
}

function updateModel(changes) {
  const data = current().draft;
  const updated = { ...bucket(), ...changes };
  for (const key of Object.keys(updated)) if (updated[key] === undefined) delete updated[key];
  if (Object.keys(updated).length) data[cls] = updated;
  else delete data[cls];
}

function setSkillModel(value) {
  const { cls, id } = currentSkillModel();
  const data = current().draft;
  const group = { ...own(data, cls) };
  if (Object.keys(value).length) group[id] = value;
  else delete group[id];
  if (Object.keys(group).length) data[cls] = group;
  else delete data[cls];
}

function setEffect(value) {
  const data = current().draft;
  const group = { ...bucket() };
  const settings = { ...own(group, skillId) };
  if (value === undefined) {
    delete settings[stage];
    if (stage === 'scene') delete settings.aoe;
  } else {
    settings[stage] = value;
  }
  if (Object.keys(settings).length) group[skillId] = settings;
  else delete group[skillId];
  if (Object.keys(group).length) data[cls] = group;
  else delete data[cls];
}

function draftChanged(refresh = false) {
  if (!current().recovery) current().status = '';
  if (refresh) renderFields();
  else {
    updateActions();
    updatePreview();
  }
}

function updatePreview() {
  cancelAnimationFrame(pixelRequest);
  spellPreview?.stop();
  $('pixel-view').hidden = usesModel() || stage === 'scene';
  $('spell-scene-view').hidden = usesModel() || stage !== 'scene';
  if (usesModel()) {
    if (!modelPreview && !modelPreviewFailed) {
      try {
        modelPreview = createModelPreview($('model-view'));
      } catch {
        modelPreviewFailed = true;
        $('model-empty').textContent = '当前浏览器无法打开 3D 预览。';
        $('model-empty').hidden = false;
      }
    }
    $('model-gender-field').hidden = true;
    if (validationError()) return;
    const pose = $('pose').value;
    let previewCls = cls;
    let appearance, outfit;
    if (isSkillModel()) {
      const { cls, id } = currentSkillModel();
      const model = skillModelAppearance(type, cls, id, current().draft);
      if (isSummon()) {
        modelPreview?.updateSummon(cls, id, model);
        return;
      }
      previewCls = cls;
      appearance = { form: id, ...model };
    } else if (isEquipment()) {
      const model = own(JSON.parse(states['spec-models'].saved), cls) || {};
      const form = unitForm({ cls }, 0, model);
      const hasEquipment = isWearableForm(form);
      $('gear-form-field').hidden = hasEquipment;
      $('gear-form').options[0].textContent = '战场形态 · ' + formNames[form];
      appearance = !hasEquipment && $('gear-form').value === 'fitting' ? { ...model, form: 'humanoid' } : model;
      outfit = equipment.resolve(settings());
      $('gear-cloak-note').hidden = form !== 'dracthyr' || pose === 'ride' || !outfit?.back;
    } else {
      appearance = bucket();
    }
    const form = unitForm({ cls: previewCls, role: CLASSES[previewCls].role, mounted: pose === 'ride' }, 0, appearance || {});
    $('model-gender-field').hidden = !isHumanForm(form);
    modelPreview?.update(previewCls, appearance, pose, {
      equipment: outfit, fitting: isEquipment(), modelGender: $('model-gender').value,
    });
    return;
  }
  const invalid = validationError();
  if (stage === 'scene') {
    updateSpellPreview(invalid);
    return;
  }
  pixelCanvas.width = $('pixel-view').clientWidth;
  pixelCanvas.height = $('pixel-view').clientHeight;
  const event = stage ? previewEvent() : null;
  const fx = event && !invalid && pixelEffectFor(event, current().draft);
  $('pixel-empty').hidden = Boolean(fx);
  $('replay').disabled = !fx;
  if (!fx) {
    $('pixel-empty').textContent = invalid ? '修正参数后可预览' : event ? '此阶段没有像素特效' : '此技能没有可预览阶段';
    return;
  }
  let animation = createPixelAnimation(fx, { seed: 12 });
  const scale = pixelWorldScale(fx, event) * Math.min(pixelCanvas.width / 125, pixelCanvas.height / 104);
  let last = performance.now();
  let restartAt = 0;
  function frame(now) {
    if (restartAt && now >= restartAt) {
      animation = createPixelAnimation(fx, { seed: 12 });
      restartAt = 0;
      last = now;
    }
    animation.advance(Math.min(0.05, (now - last) / 1000));
    last = now;
    const { width, height } = pixelCanvas;
    ctx.clearRect(0, 0, width, height);
    if (animation.done) {
      restartAt ||= now + 550;
    } else {
      const { canvas, origin: [x, y] } = animation;
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = animation.opacity;
      ctx.drawImage(canvas, width / 2 - x * scale, height * 0.62 - y * scale, canvas.width * scale, canvas.height * scale);
    }
    pixelRequest = requestAnimationFrame(frame);
  }
  pixelRequest = requestAnimationFrame(frame);
}

function updateSpellPreview(invalid) {
  const panel = $('spell-scene-view');
  const event = previewEvent();
  const draft = current().draft;
  const effect = !invalid && sceneEffectFor(event, draft);
  if (effect && !spellPreview && !spellPreviewFailed) {
    try {
      spellPreview = createSceneSpellPreview(panel);
    } catch {
      spellPreviewFailed = true;
    }
  }
  const ready = Boolean(effect && spellPreview);
  const canvas = panel.querySelector('canvas');
  if (canvas) canvas.hidden = !ready;
  const note = $('spell-scene-empty');
  note.hidden = ready;
  $('replay').disabled = !ready;
  if (!ready) {
    note.textContent = invalid ? '修正参数后可预览' : effect ? '当前浏览器无法打开 3D 预览。' : '此技能的范围表现已关闭';
    return;
  }
  const { skill, stages } = entry();
  const short = skill.kind === 'typhoon';
  const duration = short ? TYPHOON_DURATION : skill.aura || skill.dur;
  const legacy = effect.original && stages.includes('aoe') ? pixelEffectFor(previewEvent('aoe'), draft) : undefined;
  spellPreview.play(effect, { r: event.r, knock: skill.knock, short, duration }, legacy);
}

async function readConfig(key, url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    const error = new Error('HTTP ' + response.status);
    error.status = response.status;
    throw error;
  }
  return {
    data: read(key, await response.json(), skills, CLASS_FAMILY),
    etag: response.headers.get('etag'),
  };
}

async function load(key, { discard = false } = {}) {
  const state = states[key];
  const draft = JSON.stringify(state.draft);
  const dirty = draft !== state.saved;
  state.busy = true;
  state.loading = true;
  state.status = '正在读取配置';
  state.error = false;
  updateActions();
  try {
    let snapshot;
    let notice = '';
    if (canWrite) {
      try {
        snapshot = await readConfig(key, endpoint + '/' + key);
        if (!snapshot.etag) notice = '已读取配置。保存接口未返回文件版本，请重试。';
      } catch (error) {
        notice = error.status === 404 ? outdatedService : '已从文件读取配置。保存接口暂不可用，可保留草稿并重试。';
      }
    }
    snapshot ??= await readConfig(key, new URL('../config/' + files[key], import.meta.url));
    const saved = JSON.stringify(snapshot.data);
    if (dirty && !discard && saved !== state.saved && saved !== draft) {
      state.etag = null;
      state.status = '文件已更新。草稿仍在，可重新读取文件中的配置。';
      state.error = true;
      state.recovery = 'conflict';
      return;
    }
    if (!dirty || discard) state.draft = snapshot.data;
    state.saved = saved;
    state.etag = canWrite && !notice ? snapshot.etag : null;
    state.status = notice;
    state.error = Boolean(notice);
    state.recovery = notice ? 'retry' : null;
  } catch (error) {
    state.etag = null;
    state.status = '配置读取失败。' + (error.message || '请重试。');
    state.error = true;
    state.recovery = 'retry';
  } finally {
    state.busy = false;
    state.loading = false;
    if (type === key || (isModel() && key === 'spec-equipment')) renderFields();
    else if (isEquipment() && key === 'spec-models') updatePreview();
  }
}

async function save() {
  if (!canWrite || $('save').disabled) return;
  const key = type, state = current();
  const snapshot = JSON.stringify(state.draft);
  state.busy = true;
  state.status = '正在保存';
  state.error = false;
  updateActions();
  try {
    const res = await fetch(endpoint + '/' + key, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': state.etag },
      body: snapshot,
    });
    const result = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 412) state.recovery = 'conflict';
      if (res.status === 404 || res.status === 428) state.recovery = 'retry';
      if (res.status === 404) throw new Error('保存接口尚未启用。重启本地服务后可保留草稿并重试。');
      throw new Error(result?.error || '保存失败，草稿仍在。');
    }
    const etag = res.headers.get('etag');
    if (!result || !etag) {
      state.recovery = 'retry';
      throw new Error('保存响应缺少配置版本，请保留草稿并重试。');
    }
    state.saved = JSON.stringify(result);
    state.etag = etag;
    state.status = JSON.stringify(state.draft) === state.saved
      ? '已保存，返回或刷新战场即可查看。' : '已保存先前的版本，当前还有未保存的修改。';
  } catch (error) {
    state.error = true;
    state.status = error.message || '保存失败，草稿仍在。';
  } finally {
    state.busy = false;
    if (type === key) updateActions();
    else if (isModel() && key === 'spec-equipment') renderFields();
    else if (isEquipment() && key === 'spec-models') updatePreview();
  }
}

for (const tab of tabs) {
  tab.addEventListener('click', () => { type = tab.dataset.type; renderFields(); });
  tab.disabled = false;
}
$('spec').addEventListener('change', event => {
  cls = event.target.value;
  skillId = undefined;
  stage = undefined;
  gearNotice('');
  renderFields();
});
$('skill').addEventListener('change', event => {
  skillId = event.target.value;
  stage = undefined;
  renderFields();
});
for (const [key, button] of Object.entries(skillModelLinks)) {
  $(button).addEventListener('click', () => {
    skillModelSelection[key] = cls + '/' + skillModelKey(key, entry().skill);
    type = key;
    renderFields();
    $('skill-model').focus();
  });
}
$('skill-model').addEventListener('change', ({ target }) => {
  skillModelSelection[type] = target.value;
  renderFields();
});
$('stage').addEventListener('change', event => { stage = event.target.value; renderFields(); });
function onEdit(id, event, handler) {
  if (!readOnly) $(id).addEventListener(event, handler);
}

onEdit('effect', 'change', ({ target: { value } }) => {
  const previous = stage === 'scene' ? undefined : settings();
  setEffect(value === '' ? undefined : value === 'off' ? null : { ...previous, effect: value });
  draftChanged(true);
});
const readNumber = input => input.value === '' ? (input.validity.badInput ? NaN : undefined) : Number(input.value);
for (const [id, field] of [['skill-model-scale', 'scale'], ['skill-model-color', 'color']]) {
  onEdit(id, 'input', ({ target }) => {
    const model = { ...settings() };
    const value = field === 'scale' ? readNumber(target) : target.value.trim() || undefined;
    if (value === undefined) delete model[field];
    else model[field] = value;
    setSkillModel(model);
    draftChanged();
  });
}
for (const [id, name] of [['fx-scale', 'scale'], ['fx-speed', 'speed'], ['palette', 'palette'], ['fx-color', 'color']]) {
  onEdit(id, 'input', ({ target }) => {
    const updated = { ...settings() };
    const trimmed = target.value.trim();
    const value = name === 'palette' ? (trimmed ? trimmed.split(',').map(color => color.trim()) : undefined)
      : name === 'color' ? trimmed || undefined : readNumber(target);
    if (value === undefined) delete updated[name];
    else updated[name] = value;
    setEffect(updated);
    draftChanged();
  });
}
onEdit('form', 'change', ({ target }) => { updateModel({ form: target.value || undefined }); draftChanged(true); });
onEdit('model-scale', 'input', ({ target }) => { updateModel({ scale: readNumber(target) }); draftChanged(); });
onEdit('model-color', 'input', ({ target }) => { updateModel({ color: target.value.trim() || undefined }); draftChanged(); });
onEdit('grip', 'change', ({ target }) => {
  const grip = target.value;
  const weapon = bucket()?.equipment?.weapon || 'sword';
  updateModel({ equipment: grip ? (weaponGrips.has(grip) ? { grip, weapon } : { grip }) : undefined });
  draftChanged(true);
});
onEdit('weapon', 'change', ({ target }) => {
  updateModel({ equipment: { grip: $('grip').value, weapon: target.value } });
  draftChanged();
});
$('gear-preset').addEventListener('change', ({ target }) => {
  presetIds.set(cls, target.value);
  gearNotice('');
  renderFields();
});
onEdit('gear-new', 'click', () => {
  addPreset();
  gearNotice('');
  draftChanged(true);
});
onEdit('gear-copy', 'click', () => {
  const { name, slots } = currentPreset();
  addPreset(name + ' 副本', slots);
  gearNotice('');
  draftChanged(true);
});
onEdit('gear-delete', 'click', () => {
  const id = currentPreset().id;
  const remaining = presets().filter(preset => preset.id !== id);
  if (remaining.length) current().draft[cls] = remaining;
  else delete current().draft[cls];
  presetIds.delete(cls);
  gearNotice('');
  draftChanged(true);
  $(remaining.length ? 'gear-preset' : 'gear-new').focus();
});
onEdit('gear-rename', 'click', () => {
  $('gear-preset-name').value = currentPreset().name;
  $('gear-preset-name').setCustomValidity('');
  $('gear-rename-dialog').showModal();
  $('gear-preset-name').select();
});
onEdit('gear-preset-name', 'input', event => event.target.setCustomValidity(''));
onEdit('gear-rename-form', 'submit', event => {
  event.preventDefault();
  const input = $('gear-preset-name');
  const name = input.value.trim();
  input.setCustomValidity(name ? '' : '请填写预设名称');
  if (!input.reportValidity()) return;
  currentPreset().name = name;
  $('gear-rename-dialog').close();
  draftChanged(true);
});
onEdit('gear-rename-cancel', 'click', () => $('gear-rename-dialog').close());
onEdit('gear-apply-spec', 'click', () => {
  const template = equipment.specTemplateFor(cls);
  const preset = currentPreset() || addPreset(template.name);
  preset.slots = { ...template.slots };
  gearNotice('');
  draftChanged(true);
});
onEdit('gear-apply-template', 'click', () => {
  const template = currentTemplate();
  const preset = currentPreset() || addPreset(template.name);
  preset.slots = { ...preset.slots, ...template.slots };
  gearNotice('');
  draftChanged(true);
});
onEdit('gear-choices', 'click', event => {
  const choice = event.target.closest('button[data-appearance]');
  if (choice) changeGear(choice.dataset.appearance);
});
onEdit('gear-remove', 'click', () => changeGear());
onEdit('restore', 'click', () => {
  if (isEquipment()) currentPreset().slots = {};
  else if (isSkillModel()) setSkillModel({});
  else if (isModel()) delete current().draft[cls];
  else setEffect(undefined);
  gearNotice('');
  draftChanged(true);
});
onEdit('save', 'click', save);
$('reload').addEventListener('click', () => load(type, { discard: current().recovery === 'conflict' }));
$('replay').addEventListener('click', updatePreview);
$('pose').addEventListener('change', updatePreview);
$('gear-form').addEventListener('change', updatePreview);
$('model-gender').addEventListener('change', updatePreview);
new ResizeObserver(() => { if (!usesModel() && stage !== 'scene') updatePreview(); }).observe($('pixel-view'));
window.addEventListener('beforeunload', event => {
  if (canWrite && Object.values(states).some(state => JSON.stringify(state.draft) !== state.saved)) {
    event.preventDefault();
    event.returnValue = '';
  }
});

if (readOnly) {
  document.body.dataset.readOnly = '';
  for (const element of document.querySelectorAll('[data-edit-only]')) element.hidden = true;
  for (const input of $('configuration-fields').querySelectorAll('input')) input.readOnly = true;
  for (const id of ['effect', 'form', 'weapon']) $(id).disabled = true;
  $('palette').removeAttribute('aria-describedby');
  $('palette').placeholder = $('fx-color').placeholder = $('model-color').placeholder = '默认配色';
  $('manage-summon').textContent = '查看召唤物';
  $('manage-transformation').textContent = '查看变身';
}
renderFields();
if (!readOnly) {
  try {
    const res = await fetch(endpoint, { cache: 'no-store' });
    canWrite = res.ok && (await res.json()).enabled === true;
  } catch { /* A static host has no configuration API. */ }
}
$('capability').textContent = readOnly ? '线上只读' : canWrite ? '本地文件编辑' : '预览模式 · 使用本机 Node.js 服务可保存';
await Promise.all(Object.keys(files).map(key => load(key)));
