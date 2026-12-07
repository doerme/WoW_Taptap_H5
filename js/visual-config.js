const active = { 'skill-effects': {}, 'spec-models': {}, 'spec-equipment': {}, 'summon-models': {}, 'transformation-models': {} };
const own = (value, key) => value && Object.hasOwn(value, key) ? value[key] : undefined;

export function modelOverride(cls) {
  return Object.hasOwn(active['spec-models'], cls) ? active['spec-models'][cls] : undefined;
}

export function skillModelAppearance(type, cls, id, settings = active[type]) {
  const defaults = VISUAL_RULES.skillModels[type][id];
  return { ...defaults, ...own(own(settings, cls), id) };
}

export function randomAppearanceIndex(count) {
  const sample = new Uint32Array(1);
  const range = 2 ** 32;
  const limit = range - range % count;
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return sample[0] % count;
}

export function assignEquipment(units, bySpec = active['spec-equipment'], chooseIndex = randomAppearanceIndex) {
  const assignments = new WeakMap();
  for (const unit of units) {
    const choices = own(bySpec, unit.cls);
    if (choices?.length) assignments.set(unit, choices[choices.length === 1 ? 0 : chooseIndex(choices.length)]);
  }
  return assignments;
}

export function effectOverride(event, settings = active['skill-effects'], stage = event.kind) {
  if (!event.fxSkill) return undefined;
  return own(own(own(settings, event.fxClass), event.fxSkill), stage);
}

export async function loadVisualConfig() {
  const catalog = VISUAL_RULES.catalog(CLASS_ORDER, CLASSES);
  const errors = await Promise.all(Object.entries(VISUAL_RULES.files).map(async ([type, file]) => {
    try {
      const response = await fetch(new URL('../config/' + file, import.meta.url), { cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = VISUAL_RULES.read(type, await response.json(), catalog, CLASS_FAMILY);
      active[type] = type === 'spec-equipment'
        ? Object.fromEntries(Object.entries(data).map(([cls, presets]) => [cls,
          presets.map(preset => VISUAL_RULES.equipment.resolve(preset.slots)),
        ]))
        : data;
    } catch (error) {
      active[type] = {};
      console.warn('外观配置读取失败', file, error);
      return file;
    }
  }));
  return errors.filter(Boolean);
}
