/* Public item references paired with this project's model palettes. */
const CLASSIC_EQUIPMENT = (() => {
  const versions = { classic: '旧世经典', tbc: '燃烧的远征', wotlk: '巫妖王之怒', anniversary: '20 周年庆典' };
  function itemSource(version, itemId, ensemble = false) {
    const edition = version === 'anniversary' ? '' : version + '/';
    return { version: versions[version], itemId, url: `https://www.wowhead.com/${edition}item=${itemId}`, ensemble };
  }

  const tierTwo = [
    { id: 'wrath', name: '愤怒', family: '战士', setId: 218, color: '#435376', trim: '#e2bd81',
      pieces: { head: [16963, '愤怒头盔'], shoulder: [16961, '愤怒肩铠'], chest: [16966, '愤怒胸甲'], legs: [16962, '愤怒腿铠'], hands: [16964, '愤怒护手'] } },
    { id: 'judgement', name: '审判', family: '圣骑士', setId: 217, color: '#943e54', trim: '#e9c389',
      pieces: { head: [16955, '审判头冠'], shoulder: [16953, '审判肩铠'], chest: [16958, '审判胸甲'], legs: [16954, '审判腿铠'], hands: [16956, '审判护手'] } },
    { id: 'dragonstalker', name: '巨龙追猎者', family: '猎人', setId: 215, color: '#56537a', trim: '#e7a571',
      pieces: { head: [16939, '巨龙追猎者头盔'], shoulder: [16937, '巨龙追猎者肩甲'], chest: [16942, '巨龙追猎者胸甲'], legs: [16938, '巨龙追猎者腿甲'], hands: [16940, '巨龙追猎者护手'] } },
    { id: 'bloodfang', name: '血牙', family: '盗贼', setId: 213, color: '#443245', trim: '#e27680',
      pieces: { head: [16908, '血牙头巾'], shoulder: [16832, '血牙肩甲'], chest: [16905, '血牙胸甲'], legs: [16909, '血牙短裤'], hands: [16907, '血牙手套'] } },
    { id: 'transcendence', name: '卓越', family: '牧师', setId: 211, color: '#747fa1', trim: '#ffe2aa',
      pieces: { head: [16921, '卓越之环'], shoulder: [16924, '卓越肩铠'], chest: [16923, '卓越法袍'], legs: [16922, '卓越护腿'], hands: [16920, '卓越护手'] } },
    { id: 'ten-storms', name: '无尽风暴', family: '萨满', setId: 216, color: '#42717d', trim: '#bce9f0',
      pieces: { head: [16947, '无尽风暴头盔'], shoulder: [16945, '无尽风暴肩饰'], chest: [16950, '无尽风暴胸甲'], legs: [16946, '无尽风暴护腿'], hands: [16948, '无尽风暴护手'] } },
    { id: 'netherwind', name: '灵风', family: '法师', setId: 210, color: '#575391', trim: '#c8b4fb',
      pieces: { head: [16914, '灵风头冠'], shoulder: [16917, '灵风衬肩'], chest: [16916, '灵风长袍'], legs: [16915, '灵风短裤'], hands: [16913, '灵风手套'] } },
    { id: 'nemesis', name: '复仇', family: '术士', setId: 212, color: '#463659', trim: '#e7a3be',
      pieces: { head: [16929, '复仇骨帽'], shoulder: [16932, '复仇肩铠'], chest: [16931, '复仇法袍'], legs: [16930, '复仇护腿'], hands: [16928, '复仇手套'] } },
    { id: 'stormrage', name: '怒风', family: '德鲁伊', setId: 214, color: '#3b6a54', trim: '#e0c88f',
      pieces: { head: [16900, '怒风头巾'], shoulder: [16902, '怒风肩甲'], chest: [16897, '怒风胸甲'], legs: [16901, '怒风腿甲'], hands: [16899, '怒风护手'] } },
  ];
  const anniversarySets = [
    { id: 'pale-rider', name: '永恒苍白骑士', family: '死亡骑士', itemId: 228205, color: '#435b70', trim: '#a8deee' },
    { id: 'netherwalker', name: '永恒虚无行者', family: '恶魔猎手', itemId: 228206, color: '#423853', trim: '#a7da86' },
    { id: 'earth-warder', name: '永恒大地守护者', family: '唤魔师', itemId: 228207, color: '#506779', trim: '#edc28d' },
    { id: 'august-acolyte', name: '永恒天神助祭', family: '武僧', itemId: 228208, color: '#45765c', trim: '#c1e4a4' },
  ];
  const armorSets = tierTwo.map(({ setId, pieces, ...set }) => ({
    ...set,
    source: { version: versions.classic + ' T2', url: `https://classicdb.ch/?itemset=${setId}` },
    pieces: Object.fromEntries(Object.entries(pieces).map(([slot, [id, name]]) => [slot, { ...itemSource('classic', id), name }])),
  }));
  for (const { itemId, ...set } of anniversarySets) {
    const source = itemSource('anniversary', itemId, true);
    const slots = ['head', 'shoulder', 'chest', 'legs', 'back', 'hands'];
    armorSets.push({ ...set, source, pieces: Object.fromEntries(slots.map(slot => [slot, source])) });
  }

  const cloak = {
    id: 'wow-15138', name: '奥妮克希亚鳞片披风', color: '#4a3b51', trim: '#cc936f', source: itemSource('classic', 15138),
  };
  const weaponReferences = [
    { type: 'sword', itemId: 19019, name: '雷霆之怒，逐风者的祝福之剑', color: '#506c97', trim: '#b8ecff' },
    { type: 'maul', itemId: 17182, name: '萨弗拉斯，炎魔拉格纳罗斯之手', color: '#7e4337', trim: '#ff9c59' },
    { type: 'staff', itemId: 22631, name: '埃提耶什，守护者的传说之杖', color: '#6c5045', trim: '#d9bd88' },
    { type: 'bow', itemId: 18713, name: '伦鲁迪洛尔，上古守护者的长弓', color: '#4a745c', trim: '#bce38d' },
    { type: 'greatsword', itemId: 22691, name: '堕落的灰烬使者', color: '#4a4967', trim: '#bfca78' },
    { type: 'dagger', itemId: 18816, name: '毁灭之刃', color: '#5c4148', trim: '#ed8e72' },
    { type: 'axe', itemId: 17068, name: '死亡召唤者', color: '#435669', trim: '#cad4e5' },
    { type: 'glaive', version: 'tbc', itemId: 32837, name: '埃辛诺斯战刃（主手）', slot: 'mainHand', color: '#435946', trim: '#b6df7c' },
    { type: 'glaive', version: 'tbc', itemId: 32838, name: '埃辛诺斯战刃（副手）', slot: 'offHand', color: '#435946', trim: '#b6df7c' },
    { type: 'shield', version: 'tbc', itemId: 32375, name: '埃辛诺斯壁垒', color: '#5e546b', trim: '#ce99bb' },
    { type: 'bow', version: 'tbc', itemId: 34334, name: '索利达尔，群星之怒', color: '#556c95', trim: '#b5bcff' },
    { type: 'greataxe', version: 'wotlk', itemId: 49623, name: '影之哀伤', color: '#474760', trim: '#c6add9' },
    { type: 'mace', version: 'wotlk', itemId: 46017, name: '瓦兰奈尔，远古王者之锤', color: '#8c7350', trim: '#f9e4aa' },
    { type: 'polearm', itemId: 19106, name: '冰刺长矛', color: '#476379', trim: '#bdeafb' },
    { type: 'fist', itemId: 18203, name: '艾斯卡达尔的右爪', slot: 'mainHand', color: '#746052', trim: '#f1d9b6' },
    { type: 'fist', itemId: 18202, name: '艾斯卡达尔的左爪', slot: 'offHand', color: '#746052', trim: '#f1d9b6' },
    { type: 'crossbow', itemId: 19361, name: '埃瑟利苏尔，惩戒之弩', color: '#5d465f', trim: '#e8b98e' },
    { type: 'gun', itemId: 19368, name: '龙息手持火炮', color: '#4a5b69', trim: '#e79965' },
    { type: 'wand', itemId: 19861, name: '混乱之触', color: '#5c4c75', trim: '#f0aadc' },
    { type: 'focus', itemId: 19366, name: '屠龙大师宝珠', color: '#526080', trim: '#dcabed' },
  ];
  const weapons = weaponReferences.map(({ version = 'classic', itemId, ...weapon }) => ({
    ...weapon, id: 'wow-' + itemId, source: itemSource(version, itemId),
  }));
  return { armorSets, cloak, weapons };
})();
if (typeof module === 'object' && module.exports) module.exports = CLASSIC_EQUIPMENT;
