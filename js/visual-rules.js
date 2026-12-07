/* Shared by the local server and the browser. */
const VISUAL_RULES = (() => {
  const equipment = typeof module === 'object' && module.exports
    ? require('./equipment-appearances.js') : EQUIPMENT_APPEARANCES;
  const effects = [
    'impacts/blunt-hit', 'impacts/ground-slam', 'melee/sword-slash', 'explosions/small-explosion',
    'fire/fire-ring', 'lightning/zap-hit', 'lightning/thunderclap', 'ice/ice-shatter',
    'ice/frost-nova', 'water/splash', 'water/geyser', 'arcane/mana-burst', 'arcane/spell-charge',
    'holy/smite', 'holy/heal', 'holy/heal-aoe', 'shadow/dark-explosion', 'nature/quake',
    'nature/root-snare', 'nature/healing-bloom', 'spawn/poof',
    'arcane/blink-in', 'arcane/portal', 'arcane/rune-circle', 'arcane/time-stop',
    'explosions/smoke-bomb', 'fire/flame-pillar', 'fire/spirit-flame', 'holy/blessing',
    'holy/divine-shield', 'holy/halo', 'holy/holy-pillar', 'ice/freeze',
    'ice/frost-breath', 'ice/ice-spikes', 'ice/snowflake-burst', 'impacts/crit-hit',
    'impacts/parry', 'impacts/shield-block', 'lightning/spark-arc', 'melee/claw-swipe',
    'melee/dagger-flurry', 'melee/double-slash', 'melee/hammer-smash', 'melee/heavy-cleave',
    'melee/spin-slash', 'melee/thrust', 'melee/uppercut', 'nature/acid-splash',
    'nature/leaf-storm', 'nature/thorns', 'nature/tornado', 'shadow/curse',
    'shadow/hex-sigil', 'shadow/life-steal', 'shadow/shadow-flames', 'shadow/shadow-tendrils',
    'spawn/summon-rise', 'status/bleeding', 'status/haste', 'status/rage',
    'status/stunned', 'water/ripples',
  ];
  const sceneModels = {
    'model/starfall': '落星', 'model/solar-beam': '日光柱', 'model/typhoon': '风锥',
  };
  const forms = ['humanoid', 'robe', 'dracthyr', 'bear', 'cat', 'moonkin', 'tree'];
  const grips = ['fists', 'staff', 'bow', 'dual', 'twoHanded', 'shield'];
  const weapons = ['sword', 'axe', 'mace', 'dagger', 'glaive'];
  const limits = { modelScale: [0.5, 1.75], fxScale: [0.1, 1.5], speed: [0.5, 8] };
  const files = {
    'skill-effects': 'skill-effects.json', 'spec-models': 'spec-models.json', 'spec-equipment': 'spec-equipment.json',
    'summon-models': 'summon-models.json', 'transformation-models': 'transformation-models.json',
  };
  const skillModels = {
    'summon-models': {
      pet: { name: '战斗宠物', color: '#d2a679', scale: 1 },
      ghoul: { name: '食尸鬼', color: '#A3E0DE', scale: 1 },
      skelWarrior: { name: '骷髅战士', color: '#E8E4D8', scale: 0.7 },
      skelMage: { name: '骷髅法师', color: '#8E6CC8', scale: 0.62 },
      link: { name: '灵魂链接图腾', color: '#6ddfc3', scale: 1 },
      spring: { name: '治疗之泉图腾', color: '#6ebef9', scale: 1 },
      fireele: { name: '火元素', color: '#ff742f', scale: 1 },
      wolves: { name: '双狼', color: '#76c8e6', scale: 0.75 },
      portal: { name: '成对传送门', color: '#9b78e2', scale: 1 },
      clones: { name: '分身', color: '#75d4b0', scale: 0.92 },
    },
    'transformation-models': {
      wolf: { name: '幽魂之狼', color: '#76c8e6', scale: 1 },
      demon: { name: '恶魔形态', color: '#829d3c', scale: 1.18 },
    },
  };
  const retired = {
    warrior: ['attacks:英勇打击'], survhunter: ['attacks:猛禽一击'], bmhunter: ['support'],
    discpriest: ['attacks:暗言术：痛', 'interrupt'], shadowpriest: ['interrupt', 'support'],
    rstsham: ['attacks:闪电箭', 'survival'], elsham: ['survival', 'mobility', 'tactical'], ensham: ['support', 'mobility'],
    wwmonk: ['tactical'], rdruid: ['mobility'], bdruid: ['survival'], frostmage: ['support'],
    firemage: ['attacks:灼烧'], fdruid: ['tactical'], havoc: ['tactical'],
    affwarlock: ['interrupt'], deswarlock: ['attacks:暗影箭', 'tactical'], vengeance: ['attacks:恶魔尖刺', 'tactical'],
    devastation: ['interrupt'], preservation: ['tactical'],
  };
  const within = (value, [min, max]) => Number.isFinite(value) && value >= min && value <= max;
  const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const own = (value, key) => value && Object.hasOwn(value, key) ? value[key] : undefined;
  const gearSlots = Object.keys(equipment.slots);
  const retiredGearSlots = ['wrist', 'waist', 'feet'];

  function skillModelKey(type, skill) {
    return type === 'summon-models' ? skill.summonModel || skill.totem?.kind : skill.visualForm;
  }

  function modelsFor(type, spec) {
    const models = new Map();
    for (const { skill } of spec.values()) {
      const id = skillModelKey(type, skill);
      if (Object.hasOwn(skillModels[type], id)) {
        if (!models.has(id)) models.set(id, []);
        models.get(id).push(skill.name);
      }
      /* 一个技能可拆多个召唤物外观（如亡骸军团 → 战士/法师/骸骨箭分型） */
      for (const extra of type === 'summon-models' ? skill.summonModels || [] : []) {
        if (!Object.hasOwn(skillModels[type], extra)) continue;
        if (!models.has(extra)) models.set(extra, []);
        if (!models.get(extra).includes(skill.name)) models.get(extra).push(skill.name);
      }
    }
    return models;
  }

  function stagesFor(slot, skill) {
    const stages = [];
    if (skill.cast > 0) stages.push('castStart');
    const attack = slot === 'attacks' || slot === 'burst';
    const tacticalHit = ['tactical', 'interrupt'].includes(slot) && skill.kind !== 'typhoon' &&
      (skill.dmg || ['kick', 'cyclone', 'intimidate', 'silence', 'sleep', 'fear'].includes(skill.kind));
    const mobilityDamage = slot === 'mobility' && ['pull', 'leapstrike'].includes(skill.kind);
    if (skill.totem || (attack && !skill.aura && (skill.burstT && !skill.channel || skill.selfHeal || skill.cloneT)) ||
        (skill.channel && skill.triggerBurst) || ['mitigate', 'taunt', 'fur'].includes(slot) ||
        (slot === 'survival' && !['healpet', 'revival'].includes(skill.kind)) ||
        (slot === 'support' && !['riptide', 'stormburst'].includes(skill.kind)) ||
        (slot === 'mobility' && !mobilityDamage && skill.kind !== 'rootaoe')) stages.push('activate');
    if ((attack && !skill.soulburn) || tacticalHit || mobilityDamage) {
      stages.push(skill.aoe && !skill.chain || skill.coneLen || skill.kind === 'penance' ? 'aoe' : 'hit');
    }
    if (skill.aura || skill.ignite || skill.seed || skill.soulburn || skill.totem?.link ||
        ['moonarmor', 'karma', 'typhoon', 'stormburst', 'rootaoe', 'leapstrike'].includes(skill.kind)) {
      if (!stages.includes('aoe')) stages.push('aoe');
    }
    if (skill.totem?.effect === 'damage' && !stages.includes('hit')) stages.push('hit');
    if (['heal', 'breath'].includes(slot) || skill.allyHeal || skill.groupHeal || skill.groupHot || skill.extendMist || skill.totem?.effect === 'heal' ||
        ['healpet', 'revival', 'riptide'].includes(skill.kind) || (slot === 'support' && skill.hot && !skill.kind)) stages.push('heal');
    if (Object.hasOwn(sceneModels, skill.visualScene)) stages.push('scene');
    return stages;
  }

  function catalog(classOrder, classes) {
    return new Map(classOrder.map(cls => {
      const entries = Object.entries(classes[cls].skills).flatMap(([slot, value]) =>
        (Array.isArray(value) ? value : [value])
          .filter(skill => skill?.visualId)
          .map(skill => [skill.visualId, { skill, stages: stagesFor(slot, skill) }])
      );
      /* 常驻宠物不在技能表里（猎人战斗宠物/邪DK食尸鬼）：有 summonModel 时注册成可配置外观 */
      const pet = classes[cls].pet;
      if (pet?.summonModel && Object.hasOwn(skillModels['summon-models'], pet.summonModel)) {
        entries.push([pet.summonModel, { skill: { name: pet.name, summonModel: pet.summonModel }, stages: [], petModel: true }]);
      }
      return [cls, new Map(entries)];
    }));
  }

  function validate(type, data, skills, families) {
    function requireValue(ok, path, expectation) {
      if (!ok) throw new Error(path + ' ' + expectation);
    }
    function fields(value, allowed, path) {
      requireValue(object(value), path, '应为对象');
      for (const key of Object.keys(value)) requireValue(allowed.includes(key), path + '.' + key, '字段无效');
    }
    requireValue(Object.hasOwn(files, type) && object(data), '配置', '应为对象');
    if (type === 'spec-equipment') {
      const entries = [];
      for (const [cls, entry] of Object.entries(data)) {
        requireValue(skills.has(cls), cls, '专精无效');
        let presets = entry;
        if (!Array.isArray(presets)) {
          fields(entry, [...gearSlots, ...retiredGearSlots], cls);
          const slots = Object.fromEntries(Object.entries(entry).filter(([slot]) => !retiredGearSlots.includes(slot)));
          presets = Object.keys(entry).length ? [{ id: 'original', name: '原配装', slots }] : [];
        }

        const ids = new Set();
        const validated = presets.map((preset, index) => {
          const path = cls + '[' + index + ']';
          fields(preset, ['id', 'name', 'slots'], path);
          const { id, name, slots } = preset;
          requireValue(typeof id === 'string' && id.trim() === id && id.length > 0 && !ids.has(id), path + '.id', '预设 ID 无效或重复');
          requireValue(typeof name === 'string' && name.trim().length > 0, path + '.name', '请填写预设名称');
          ids.add(id);
          fields(slots, gearSlots, path + '.slots');
          for (const [slot, appearance] of Object.entries(slots)) {
            requireValue(equipment.choices(cls, families[cls], slot).some(item => item.id === appearance),
              path + '.slots.' + slot, '此专精或槽位无法使用该外观');
          }
          if ('offHand' in slots) requireValue(equipment.allowsOffHand(slots), path + '.slots.offHand', '需要单手主武器');
          return { id, name: name.trim(), slots };
        });
        if (validated.length) entries.push([cls, validated]);
      }
      return Object.fromEntries(entries);
    }
    for (const [cls, entry] of Object.entries(data)) {
      const spec = skills.get(cls);
      requireValue(spec && object(entry), cls, '专精或配置无效');
      if (Object.hasOwn(skillModels, type)) {
        const models = modelsFor(type, spec);
        fields(entry, [...models.keys()], cls);
        for (const [id, model] of Object.entries(entry)) {
          const path = cls + '.' + id;
          fields(model, ['scale', 'color'], path);
          if ('scale' in model) requireValue(within(model.scale, limits.modelScale), path + '.scale', '超出范围');
          if ('color' in model) requireValue(color(model.color), path + '.color', '应为 #RRGGBB');
        }
        continue;
      }
      if (type === 'spec-models') {
        fields(entry, ['form', 'scale', 'color', 'equipment'], cls);
        if ('form' in entry) requireValue(forms.includes(entry.form), cls + '.form', '形态无效');
        if ('scale' in entry) requireValue(within(entry.scale, limits.modelScale), cls + '.scale', '超出范围');
        if ('color' in entry) requireValue(color(entry.color), cls + '.color', '应为 #RRGGBB');
        if ('equipment' in entry) {
          const path = cls + '.equipment';
          fields(entry.equipment, ['grip', 'weapon'], path);
          const { grip, weapon } = entry.equipment;
          requireValue(grips.includes(grip), path + '.grip', '握法无效');
          requireValue(['dual', 'twoHanded', 'shield'].includes(grip) ? weapons.includes(weapon) : !('weapon' in entry.equipment),
            path + '.weapon', '武器与握法不匹配');
        }
        continue;
      }
      for (const [id, settings] of Object.entries(entry)) {
        const path = cls + '.' + id;
        requireValue(spec.has(id), path, '技能无效');
        fields(settings, spec.get(id).stages, path);
        for (const [stage, fx] of Object.entries(settings)) {
          const key = path + '.' + stage;
          if (fx === null) continue;
          const model = stage === 'scene' && typeof fx?.effect === 'string' && Object.hasOwn(sceneModels, fx.effect);
          fields(fx, ['effect', 'scale', 'speed', model ? 'color' : 'palette'], key);
          requireValue(model || effects.includes(fx.effect), key + '.effect', '素材无效');
          if ('scale' in fx) requireValue(within(fx.scale, limits.fxScale), key + '.scale', '超出范围');
          if ('speed' in fx) requireValue(within(fx.speed, limits.speed), key + '.speed', '超出范围');
          if ('color' in fx) requireValue(color(fx.color), key + '.color', '应为 #RRGGBB');
          if ('palette' in fx) requireValue(Array.isArray(fx.palette) && fx.palette.length >= 2 &&
            fx.palette.length <= 12 && fx.palette.every(color), key + '.palette', '需要 2–12 个 #RRGGBB 颜色');
        }
      }
    }
    return data;
  }

  function read(type, data, skills, families) {
    if (type === 'skill-effects' && object(data)) {
      data = Object.fromEntries(Object.entries(data).flatMap(([cls, entry]) => {
        const ids = own(retired, cls);
        if (!ids || !object(entry) || !ids.some(id => Object.hasOwn(entry, id))) return [[cls, entry]];
        const remaining = Object.entries(entry).filter(([id]) => !ids.includes(id));
        return remaining.length ? [[cls, Object.fromEntries(remaining)]] : [];
      }));
    }
    return validate(type, data, skills, families);
  }

  return { effects, sceneModels, forms, grips, weapons, equipment, limits, files, catalog, validate, read,
    skillModels, skillModelKey, modelsFor, own };
})();
if (typeof module === 'object' && module.exports) module.exports = VISUAL_RULES;
