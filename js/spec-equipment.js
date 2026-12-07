/* Original equipment sets shared by the editor and the local configuration API. */
const SPEC_EQUIPMENT = {
  warrior: {
    name: '裂阵武装', armor: 'plate', color: '#536070', trim: '#dfbf82', accent: '#d45e42',
    helm: 'visor', crest: 'plume', shoulder: 'bladed', cape: 'split', emblem: 'sword',
    mainHand: ['greatsword', 'breaksword', '裂阵大剑'],
  },
  pwar: {
    name: '城垒卫装', armor: 'plate', color: '#293d61', trim: '#d3b172', accent: '#64a4c7',
    helm: 'visor', crest: 'battlement', shoulder: 'bulwark', cape: 'banner', emblem: 'tower',
    mainHand: ['sword', 'gladius', '城门短剑'], offHand: ['shield', 'towerShield', '三垛塔盾'],
  },
  fwar: {
    name: '狂斧斗装', armor: 'plate', color: '#5a3a26', trim: '#d9a05b', accent: '#e07040',
    helm: 'visor', crest: 'stormhorns', shoulder: 'claws', cape: 'split', emblem: 'axes',
    mainHand: ['greatsword', 'furyBlade', '狂战裂刃'],
  },
  hpal: {
    name: '晨曦圣仪', armor: 'plate', color: '#e4dcc3', trim: '#8c6c35', accent: '#fff0a8',
    helm: 'circlet', crest: 'halo', shoulder: 'winged', cape: 'banner', emblem: 'sun',
    mainHand: ['mace', 'votive', '晨光圣灯锤'], offHand: ['shield', 'sunShield', '日冕圆盾'],
  },
  retpal: {
    name: '烈阳裁决', armor: 'plate', color: '#89342c', trim: '#dca855', accent: '#ffdc79',
    helm: 'visor', crest: 'radiant', shoulder: 'sunburst', cape: 'split', emblem: 'judgment',
    mainHand: ['maul', 'sunMaul', '烈阳裁决战锤'],
  },
  ppal: {
    name: '圣垒守装', armor: 'plate', color: '#4a5d7f', trim: '#d6bd7d', accent: '#9fd6ef',
    helm: 'circlet', crest: 'radiant', shoulder: 'mantle', cape: 'banner', emblem: 'scales',
    mainHand: ['sword', 'aegisBlade', '圣垒骑士剑'], offHand: ['shield', 'aegisShield', '圣垒壁垒盾'],
  },
  markhunter: {
    name: '鹰瞳远射', armor: 'mail', color: '#354b5e', trim: '#d6aa6a', accent: '#a6dfff',
    helm: 'mask', crest: 'scope', shoulder: 'rangefinder', cape: 'short', emblem: 'sight',
    mainHand: ['crossbow', 'sightbow', '鹰瞳双臂狙弩'],
  },
  survhunter: {
    name: '荆矛荒猎', armor: 'mail', color: '#56543c', trim: '#b7a37a', accent: '#e5bb74',
    helm: 'mask', crest: 'teeth', shoulder: 'bramble', cape: 'short', emblem: 'fang',
    mainHand: ['polearm', 'harpoon', '倒棘猎矛'],
  },
  bmhunter: {
    name: '兽契猎装', armor: 'mail', color: '#684332', trim: '#e2c39c', accent: '#d89255',
    helm: 'hood', crest: 'antlers', shoulder: 'fur', cape: 'quiver', emblem: 'paw',
    mainHand: ['bow', 'antlerBow', '兽角反曲弓'],
  },
  assassin: {
    name: '毒牙行装', armor: 'leather', color: '#29382e', trim: '#8c9e66', accent: '#cdf376',
    helm: 'mask', crest: 'respirator', shoulder: 'alchemist', cape: 'split', emblem: 'vial',
    mainHand: ['dagger', 'venom', '蚀液弯牙（主手）'], offHand: ['dagger', 'venom', '蚀液弯牙（副手）'],
  },
  subtlety: {
    name: '夜幕潜装', armor: 'leather', color: '#322842', trim: '#8c80c3', accent: '#d2b6fb',
    helm: 'hood', crest: 'veil', shoulder: 'mantle', cape: 'long', emblem: 'moon',
    mainHand: ['dagger', 'shade', '裂影长匕（主手）'], offHand: ['dagger', 'shade', '裂影长匕（副手）'],
  },
  outlaw: {
    name: '浪客短装', armor: 'leather', color: '#5a4a2a', trim: '#e0c27a', accent: '#ffd76b',
    helm: 'hood', crest: 'respirator', shoulder: 'rangefinder', cape: 'sash', emblem: 'fang',
    mainHand: ['sword', 'sabreBlade', '浪客军刀'],
  },
  discpriest: {
    name: '衡光祭服', armor: 'cloth', color: '#c1d1d1', trim: '#538285', accent: '#ffde8b',
    helm: 'circlet', crest: 'mitre', shoulder: 'mantle', cape: 'banner', emblem: 'scales',
    mainHand: ['staff', 'scales', '衡光天平杖'],
  },
  shadowpriest: {
    name: '虚视祭服', armor: 'cloth', color: '#322747', trim: '#8964af', accent: '#eeacf9',
    helm: 'hood', crest: 'eye', shoulder: 'tendrils', cape: 'long', emblem: 'eye',
    mainHand: ['wand', 'mindWand', '凝念短杖'], offHand: ['focus', 'voidEye', '窥渊之眼'],
  },
  hpriest: {
    name: '圣歌礼服', armor: 'cloth', color: '#efe6cf', trim: '#a98a45', accent: '#fff4c2',
    helm: 'circlet', crest: 'halo', shoulder: 'petals', cape: 'banner', emblem: 'sun',
    mainHand: ['staff', 'anthemStaff', '圣歌花枝杖'],
  },
  rstsham: {
    name: '回潮礼衣', armor: 'mail', color: '#2d6873', trim: '#73c9bd', accent: '#c5fcdf',
    helm: 'circlet', crest: 'shell', shoulder: 'shells', cape: 'banner', emblem: 'wave',
    mainHand: ['mace', 'tideMace', '回潮滴泉锤'], offHand: ['shield', 'tideShield', '潮纹贝盾'],
  },
  elsham: {
    name: '霆柱法装', armor: 'mail', color: '#343b50', trim: '#6caad6', accent: '#d2f8ff',
    helm: 'mask', crest: 'pylons', shoulder: 'totems', cape: 'split', emblem: 'bolt',
    mainHand: ['staff', 'stormStaff', '引雷图腾杖'],
  },
  ensham: {
    name: '奔雷战甲', armor: 'mail', color: '#493848', trim: '#d58755', accent: '#91d9fa',
    helm: 'visor', crest: 'stormhorns', shoulder: 'bladed', cape: 'short', emblem: 'axes',
    mainHand: ['axe', 'stormAxe', '奔雷斧（主手）'], offHand: ['axe', 'stormAxe', '奔雷斧（副手）'],
  },
  firemage: {
    name: '焰翎法衣', armor: 'cloth', color: '#9d392e', trim: '#ea824d', accent: '#fff09c',
    helm: 'circlet', crest: 'flame', shoulder: 'winged', cape: 'split', emblem: 'flame',
    mainHand: ['staff', 'flameStaff', '焰翎法杖'],
  },
  frostmage: {
    name: '霜棱法衣', armor: 'cloth', color: '#345c8b', trim: '#82c7ed', accent: '#ecfaff',
    helm: 'circlet', crest: 'ice', shoulder: 'shards', cape: 'long', emblem: 'snow',
    mainHand: ['staff', 'frostStaff', '六棱冰晶杖'],
  },
  amage: {
    name: '奥能法衣', armor: 'cloth', color: '#4a3a6e', trim: '#b79cf0', accent: '#e8d9ff',
    helm: 'circlet', crest: 'pylons', shoulder: 'orrery', cape: 'long', emblem: 'moon',
    mainHand: ['staff', 'arcaneStaff', '奥术星盘杖'],
  },
  affwarlock: {
    name: '枯契咒衣', armor: 'cloth', color: '#3e4730', trim: '#a59c63', accent: '#cce481',
    helm: 'hood', crest: 'chain', shoulder: 'shackles', cape: 'long', emblem: 'chain',
    mainHand: ['wand', 'curseWand', '枯契骨杖'], offHand: ['focus', 'grimoire', '缚魂锁典'],
  },
  deswarlock: {
    name: '熔狱咒甲', armor: 'cloth', color: '#423139', trim: '#b26452', accent: '#ff9a4f',
    helm: 'hood', crest: 'infernal', shoulder: 'inferno', cape: 'split', emblem: 'portal',
    mainHand: ['staff', 'infernalStaff', '熔狱门环杖'],
  },
  demwarlock: {
    name: '军团咒铠', armor: 'cloth', color: '#243a33', trim: '#7fae7d', accent: '#a4f0a0',
    helm: 'circlet', crest: 'infernal', shoulder: 'spiked', cape: 'split', emblem: 'claw',
    mainHand: ['staff', 'legionStaff', '军团号令杖'],
  },
  wwmonk: {
    name: '风虎武装', armor: 'leather', color: '#395862', trim: '#e8bd7b', accent: '#f4e0ba',
    helm: 'circlet', crest: 'headband', shoulder: 'strapped', cape: 'sash', emblem: 'claw',
    mainHand: ['fist', 'tiger', '风虎拳甲（主手）'], offHand: ['fist', 'tiger', '风虎拳甲（副手）'],
  },
  mwmonk: {
    name: '青雾禅衣', armor: 'leather', color: '#487a65', trim: '#dec392', accent: '#abf2c1',
    helm: 'circlet', crest: 'reedhat', shoulder: 'beaded', cape: 'banner', emblem: 'lotus',
    mainHand: ['staff', 'incense', '雾莲提灯杖'],
  },
  bmonk: {
    name: '醉雾酒装', armor: 'leather', color: '#2e4a3f', trim: '#c9b38a', accent: '#8fe0b6',
    helm: 'hood', crest: 'reedhat', shoulder: 'fur', cape: 'banner', emblem: 'wave',
    mainHand: ['staff', 'brewStaff', '醉莲提灯杖'],
  },
  gdruid: {
    name: '橡卫铠装', armor: 'leather', color: '#4c5134', trim: '#a99c67', accent: '#c5db72',
    helm: 'mask', crest: 'oak', shoulder: 'bark', cape: 'short', emblem: 'leaf', form: 'bear',
    mainHand: ['staff', 'ironwood', '铁皮橡枝杖'],
  },
  fdruid: {
    name: '月爪猎装', armor: 'leather', color: '#544654', trim: '#c1ae99', accent: '#a9dce3',
    helm: 'mask', crest: 'tuft', shoulder: 'claws', cape: 'sash', emblem: 'moonclaw', form: 'cat',
    mainHand: ['fist', 'moonClaws', '月爪掌刃（主手）'], offHand: ['fist', 'moonClaws', '月爪掌刃（副手）'],
  },
  rdruid: {
    name: '春芽礼装', armor: 'leather', color: '#426648', trim: '#a9c780', accent: '#ffc3cb',
    helm: 'circlet', crest: 'bloom', shoulder: 'petals', cape: 'long', emblem: 'bloom', form: 'tree',
    mainHand: ['staff', 'bloomStaff', '春芽花枝杖'],
  },
  bdruid: {
    name: '日月星仪', armor: 'leather', color: '#41406e', trim: '#a4abe1', accent: '#fee2a5',
    helm: 'circlet', crest: 'eclipse', shoulder: 'orrery', cape: 'banner', emblem: 'eclipse', form: 'moonkin',
    mainHand: ['staff', 'eclipseStaff', '日月星盘杖'],
  },
  fdk: {
    name: '凛刃骑装', armor: 'plate', color: '#324f69', trim: '#75b8d9', accent: '#cafaff',
    helm: 'visor', crest: 'rime', shoulder: 'shards', cape: 'split', emblem: 'rune',
    mainHand: ['sword', 'runeSword', '冰纹符剑（主手）'], offHand: ['sword', 'runeSword', '冰纹符剑（副手）'],
  },
  bdk: {
    name: '血棘重铠', armor: 'plate', color: '#46343a', trim: '#a76169', accent: '#fc7081',
    helm: 'visor', crest: 'ribs', shoulder: 'spiked', cape: 'banner', emblem: 'blood',
    mainHand: ['greataxe', 'bloodAxe', '血棘巨镰'],
  },
  udk: {
    name: '腐风死骑铠', armor: 'plate', color: '#2e3d38', trim: '#6fae9f', accent: '#a3e0de',
    helm: 'visor', crest: 'teeth', shoulder: 'tendrils', cape: 'banner', emblem: 'fang',
    mainHand: ['greataxe', 'stormAxe', '腐风战斧'],
  },
  havoc: {
    name: '蚀翼猎装', armor: 'leather', color: '#333842', trim: '#8c9f55', accent: '#c4fc75',
    helm: 'mask', crest: 'swept', shoulder: 'bladed', cape: 'sash', emblem: 'fel',
    mainHand: ['glaive', 'felGlaive', '蚀翼月刃（主手）'], offHand: ['glaive', 'felGlaive', '蚀翼月刃（副手）'],
  },
  vengeance: {
    name: '镇狱战甲', armor: 'leather', color: '#493645', trim: '#b27667', accent: '#ffc085',
    helm: 'mask', crest: 'ram', shoulder: 'spiked', cape: 'short', emblem: 'chain',
    mainHand: ['glaive', 'wardenGlaive', '镇狱钩刃（主手）'], offHand: ['glaive', 'wardenGlaive', '镇狱钩刃（副手）'],
  },
  devastation: {
    name: '裂空龙铠', armor: 'mail', color: '#693b38', trim: '#e4a164', accent: '#fcd080',
    helm: 'circlet', crest: 'dragonfin', shoulder: 'sunburst', cape: 'split', emblem: 'comet',
    mainHand: ['staff', 'breathStaff', '裂空龙息杖'],
  },
  preservation: {
    name: '回时龙铠', armor: 'mail', color: '#346b66', trim: '#c7a469', accent: '#f3e4a5',
    helm: 'circlet', crest: 'clock', shoulder: 'orrery', cape: 'banner', emblem: 'hourglass',
    mainHand: ['staff', 'timeStaff', '回时砂漏杖'],
  },
  augvoker: {
    name: '辉映龙铠', armor: 'mail', color: '#2e5f57', trim: '#c7a469', accent: '#a5f3d0',
    helm: 'mask', crest: 'dragonfin', shoulder: 'mantle', cape: 'banner', emblem: 'moon',
    mainHand: ['staff', 'echoStaff', '辉映印记杖'],
  },
};
if (typeof module === 'object' && module.exports) module.exports = SPEC_EQUIPMENT;
