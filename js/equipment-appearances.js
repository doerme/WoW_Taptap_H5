/* The editor and local configuration API share the same appearance catalog. */
const EQUIPMENT_APPEARANCES = (() => {
  const classic = typeof module === 'object' && module.exports
    ? require('./classic-equipment.js') : CLASSIC_EQUIPMENT;
  const signatures = typeof module === 'object' && module.exports
    ? require('./spec-equipment.js') : SPEC_EQUIPMENT;
  const slots = {
    head: '头盔', shoulder: '肩膀', chest: '衣服', legs: '裤子', back: '披风',
    hands: '手套', mainHand: '主手', offHand: '副手',
  };
  const armorByFamily = {
    法师: 'cloth', 牧师: 'cloth', 术士: 'cloth',
    德鲁伊: 'leather', 武僧: 'leather', 盗贼: 'leather', 恶魔猎手: 'leather',
    猎人: 'mail', 萨满: 'mail', 唤魔师: 'mail',
    战士: 'plate', 圣骑士: 'plate', 死亡骑士: 'plate',
  };
  const armorNames = { cloth: '布甲', leather: '皮甲', mail: '锁甲', plate: '板甲' };
  const specCuts = { cloth: [0.96, 1.12, 'lapel'], leather: [1, 0.96, 'split'],
    mail: [1.06, 1, 'scale'], plate: [1.13, 1.06, 'inlay'] };
  const armorStyles = {
    cloth: [
      { id: 'starweave', name: '星纹', color: '#525ba0', trim: '#acbbfd' },
      { id: 'dawnweave', name: '朝灯', color: '#9d4654', trim: '#ffd892' },
    ],
    leather: [
      { id: 'thornleaf', name: '棘叶', color: '#356b59', trim: '#b0d78b' },
      { id: 'ashstride', name: '灰踪', color: '#684f6d', trim: '#dfb892' },
    ],
    mail: [
      { id: 'reedwatch', name: '苇哨', color: '#657944', trim: '#dcbd71' },
      { id: 'rainward', name: '雨巡', color: '#3b6b89', trim: '#a5e2ef' },
    ],
    plate: [
      { id: 'ironhold', name: '铁关', color: '#657181', trim: '#e5c683' },
      { id: 'redforge', name: '绯铸', color: '#8b3447', trim: '#ffc1ae' },
    ],
  };
  const armorPieces = {
    head: '头盔', shoulder: '肩甲', chest: '胸甲', legs: '护腿', hands: '手套',
  };
  const cloaks = [
    { id: 'pineveil', name: '松影披风', color: '#2f665b', trim: '#aacd9c' },
    { id: 'emberfall', name: '余烬披风', color: '#833e4c', trim: '#efad72' },
  ];
  const twoHandedSpecs = ['warrior', 'fwar', 'retpal', 'bdk', 'udk', 'fdk', 'survhunter'];
  const rangedHunterSpecs = ['markhunter', 'bmhunter'];
  const fistSpecs = ['wwmonk', 'mwmonk', 'ensham', 'assassin', 'subtlety'];
  const clothCasterSpecs = ['discpriest', 'shadowpriest', 'firemage', 'frostmage', 'affwarlock', 'deswarlock'];
  const weaponTypes = [
    { id: 'greatsword', name: '大剑', grip: 'twoHanded', model: 'sword', mainHand: twoHandedSpecs },
    { id: 'greataxe', name: '长斧', grip: 'twoHanded', model: 'axe', mainHand: twoHandedSpecs },
    { id: 'maul', name: '重锤', grip: 'twoHanded', model: 'mace', mainHand: twoHandedSpecs },
    { id: 'sword', name: '单手剑', grip: 'single', model: 'sword', mainHand: ['pwar', 'ppal', 'outlaw', 'fdk'], offHand: ['fdk'] },
    { id: 'axe', name: '单手斧', grip: 'single', model: 'axe', mainHand: ['pwar', 'ensham'], offHand: ['ensham'] },
    { id: 'mace', name: '单手锤', grip: 'single', model: 'mace', mainHand: ['hpal', 'elsham', 'rstsham'] },
    { id: 'dagger', name: '匕首', grip: 'single', model: 'dagger', mainHand: ['assassin', 'subtlety'], offHand: ['assassin', 'subtlety'] },
    { id: 'glaive', name: '战刃', grip: 'single', model: 'glaive', mainHand: ['havoc', 'vengeance'], offHand: ['havoc', 'vengeance'] },
    { id: 'shield', name: '盾牌', grip: 'shield', model: 'shield', offHand: ['pwar', 'ppal', 'hpal', 'elsham', 'rstsham'] },
    { id: 'bow', name: '长弓', grip: 'bow', model: 'bow', mainHand: rangedHunterSpecs },
    { id: 'staff', name: '法杖', grip: 'staff', model: 'staff', mainHand: [
      'discpriest', 'hpriest', 'shadowpriest', 'elsham', 'rstsham', 'firemage', 'frostmage', 'amage', 'affwarlock', 'deswarlock', 'demwarlock',
      'wwmonk', 'bmonk', 'mwmonk', 'gdruid', 'fdruid', 'rdruid', 'bdruid', 'devastation', 'preservation', 'augvoker',
    ] },
  ];
  const addedWeaponTypes = [
    { id: 'polearm', name: '长柄武器', grip: 'twoHanded', model: 'polearm', mainHand: twoHandedSpecs },
    { id: 'fist', name: '拳套', grip: 'single', model: 'fist', mainHand: fistSpecs, offHand: fistSpecs },
    { id: 'crossbow', name: '弩', grip: 'twoHanded', model: 'crossbow', mainHand: rangedHunterSpecs },
    { id: 'gun', name: '枪', grip: 'twoHanded', model: 'gun', mainHand: rangedHunterSpecs },
    { id: 'wand', name: '魔杖', grip: 'single', model: 'wand', mainHand: clothCasterSpecs },
    { id: 'focus', name: '法系副手', grip: 'focus', model: 'focus', offHand: clothCasterSpecs },
  ];
  const weaponStyles = [
    { id: 'miststeel', name: '雾钢', color: '#566d88', trim: '#afe4f0' },
    { id: 'amberlight', name: '琥炬', color: '#9f593f', trim: '#ffd17c' },
  ];
  // Width, length, and trim cut come from the collection; each slot uses the same proportions differently.
  const armorCuts = {
    starweave: [0.92, 1.15, 'point'], dawnweave: [1.04, 0.94, 'band'],
    thornleaf: [1.05, 1.04, 'split'], ashstride: [0.91, 0.88, 'lapel'],
    reedwatch: [1.00, 1.04, 'scale'], rainward: [1.13, 0.92, 'lapel'],
    ironhold: [1.10, 1.03, 'band'], redforge: [1.18, 0.94, 'point'],
    wrath: [1.27, 1.15, 'split'], judgement: [1.05, 1.20, 'inlay'],
    dragonstalker: [1.21, 1.17, 'point'], bloodfang: [0.97, 1.19, 'point'],
    transcendence: [0.95, 0.87, 'inlay'], 'ten-storms': [1.06, 1.23, 'split'],
    netherwind: [1.10, 1.09, 'split'], nemesis: [1.15, 1.24, 'lapel'],
    stormrage: [1.16, 1.12, 'scale'], 'pale-rider': [1.22, 1.08, 'scale'],
    netherwalker: [1.08, 0.98, 'inlay'], 'earth-warder': [1.17, 1.12, 'inlay'],
    'august-acolyte': [1.02, 1.07, 'band'],
  };
  const cloakCuts = {
    pineveil: [0.86, 0.91, 'point'], emberfall: [1.12, 0.79, 'split'],
    'wow-15138': [1.05, 1.06, 'scale'], 'pale-rider': [0.94, 1.13, 'band'],
    netherwalker: [0.89, 1.12, 'split'], 'earth-warder': [1.16, 0.98, 'inlay'],
    'august-acolyte': [0.96, 0.87, 'lapel'],
  };
  const classicWeaponCuts = {
    19019: 2, 17182: 2, 22631: 2, 18713: 2, 22691: 2, 18816: 2, 17068: 2,
    32837: 2, 32838: 3, 32375: 2, 34334: 3, 49623: 2, 46017: 2, 19106: 2,
    18203: 2, 18202: 3, 19361: 2, 19368: 2, 19861: 2, 19366: 2,
  };

  function armorGeometry(slot, cut) {
    const [width, length, trim] = cut;
    return { slot, width, length, trim };
  }

  const items = new Map();
  const bySlot = Object.fromEntries(Object.keys(slots).map(slot => [slot, []]));
  const templates = new Map();
  const specTemplates = new Map();

  function addPiece(slot, item) {
    items.set(item.id, item);
    bySlot[slot].push(item);
  }

  function addWeapon(type, appearance, hand) {
    const cut = appearance.source ? classicWeaponCuts[appearance.source.itemId]
      : appearance.spec || appearance.id.startsWith('miststeel-') ? 0 : 1;
    const item = { ...type, ...appearance, detail: type.name, geometry: { model: type.model, cut } };
    items.set(item.id, item);
    for (const slot of ['mainHand', 'offHand']) {
      if (hand && hand !== slot) delete item[slot];
      if (item[slot]) bySlot[slot].push(item);
    }
  }

  const weaponsByType = new Map([...weaponTypes, ...addedWeaponTypes].map(type => [type.id, type]));
  for (const [spec, kit] of Object.entries(signatures)) {
    const { name, armor: armorType, color, trim, accent } = kit;
    const style = { spec, kit, color, trim, accent };
    const outfit = {};
    for (const [slot, suffix] of Object.entries({ ...armorPieces, back: '披风' })) {
      const id = `spec-${spec}-${slot}`;
      addPiece(slot, { ...style, id, name: name + ' · ' + suffix, armorType,
        detail: slot === 'back' ? slots.back : armorNames[armorType], geometry: armorGeometry(slot, specCuts[armorType]) });
      outfit[slot] = id;
    }
    for (const slot of ['mainHand', 'offHand']) {
      if (!kit[slot]) continue;
      const [type, modelKey, name] = kit[slot];
      const id = `spec-${spec}-${slot}`;
      const mirrored = slot === 'offHand' && modelKey === kit.mainHand[1];
      addWeapon(weaponsByType.get(type), { ...style, id, name, modelKey, [slot]: [spec], mirrored }, slot);
      outfit[slot] = id;
    }
    specTemplates.set(spec, { name, slots: outfit });
  }

  for (const [armorType, styles] of Object.entries(armorStyles)) {
    for (const style of styles) {
      for (const [slot, suffix] of Object.entries(armorPieces)) {
        const id = style.id + '-' + slot;
        const piece = slot === 'head' && armorType === 'cloth' ? '兜帽' : suffix;
        const item = { ...style, id, name: style.name + piece, armorType, detail: armorNames[armorType] };
        addPiece(slot, { ...item, geometry: armorGeometry(slot, armorCuts[style.id]) });
      }
    }
  }
  for (const cloak of [...cloaks, classic.cloak]) addPiece('back', { ...cloak, detail: slots.back, geometry: armorGeometry('back', cloakCuts[cloak.id]) });
  for (const { id, name, family, color, trim, source, pieces } of classic.armorSets) {
    const outfit = {};
    const armorType = armorByFamily[family];
    for (const [slot, reference] of Object.entries(pieces)) {
      const pieceId = id + '-' + slot;
      addPiece(slot, {
        id: pieceId, name: reference.name ?? name + ' · ' + slots[slot], color, trim, family, armorType,
        geometry: armorGeometry(slot, slot === 'back' ? cloakCuts[id] : armorCuts[id]),
        detail: slot === 'back' ? slots.back : armorNames[armorType], source: reference,
      });
      outfit[slot] = pieceId;
    }
    templates.set(family, { name, slots: outfit, source });
  }
  for (const type of weaponTypes) {
    for (const style of weaponStyles) {
      addWeapon(type, { ...style, id: style.id + '-' + type.id, name: style.name + type.name });
    }
  }
  for (const { type, slot, ...appearance } of classic.weapons) addWeapon(weaponsByType.get(type), appearance, slot);

  function choices(cls, family, slot) {
    return bySlot[slot].filter(item => {
      if (item.spec) return item.spec === cls;
      if (item.grip) return item[slot].includes(cls);
      if (item.family) return item.family === family;
      return !item.armorType || item.armorType === armorByFamily[family];
    });
  }

  const item = id => items.get(id);
  const templateFor = family => templates.get(family);
  const specTemplateFor = cls => specTemplates.get(cls);
  const allowsOffHand = outfit => item(outfit?.mainHand)?.grip === 'single';

  function changeSlot(outfit, slot, id) {
    const next = { ...outfit };
    if (id) next[slot] = id;
    else delete next[slot];
    if (slot === 'mainHand' && !allowsOffHand(next)) delete next.offHand;
    return next;
  }

  function resolve(outfit) {
    if (!outfit) return undefined;
    const parts = Object.fromEntries(Object.entries(outfit).map(([slot, id]) => [slot, item(id)]));
    const { mainHand: main, offHand: off } = parts;
    if (main) {
      const grip = off?.grip === 'shield' ? 'shield' : off?.grip === 'single' ? 'dual' : main.grip;
      parts.weaponLoadout = { grip, weapon: main.model, main, off };
    }
    return parts;
  }

  return { slots, choices, item, appearances: () => [...items.values()], templateFor, specTemplateFor, allowsOffHand, changeSlot, resolve };
})();
if (typeof module === 'object' && module.exports) module.exports = EQUIPMENT_APPEARANCES;
