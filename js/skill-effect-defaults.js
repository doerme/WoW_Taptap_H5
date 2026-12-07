const pixel = (effect, scale, speed, palette) => ({ effect, scale, speed, ...(palette && { palette }) });
const flame = ['#391715', '#84301c', '#d75c2a', '#ff9b42', '#ffd273', '#fff1c6'];
const ice = ['#102746', '#26517d', '#559dcc', '#8fe8ff', '#e4fbff'];
const runeIce = ['#142127', '#2b4653', '#4d6a7a', '#80b7bb', '#c6e6e4'];
const storm = ['#16294f', '#385396', '#6890dc', '#a9c5ff', '#eef5ff'];
const moon = ['#202044', '#4c3e88', '#8d74d2', '#c4b3ff', '#f3f0ff'];
const light = ['#493117', '#94702f', '#d6a650', '#ffe3a2', '#fff8df'];
const bronze = ['#352018', '#784723', '#bc7937', '#eabb65', '#fff0be'];
const shadow = ['#1f112b', '#422353', '#784595', '#b375d0', '#e4b8fc'];
const fel = ['#172712', '#344d1a', '#628233', '#a9da56', '#eaffae'];
const jade = ['#102b2c', '#245b53', '#40a485', '#78e2b8', '#d8ffee'];
const leaf = ['#202b1d', '#425937', '#72a45a', '#b0db75', '#eff7c9'];
const blood = ['#301019', '#591827', '#952e3e', '#dc5359', '#ffb7a3'];
const poison = ['#293015', '#55632c', '#8ba23d', '#c8dd6c', '#f1f6c3'];
const dust = ['#322920', '#675341', '#a18461', '#cbb391', '#f0dfc0'];

const charge = palette => pixel('arcane/spell-charge', 0.40, 2, palette);
const slash = pixel('melee/sword-slash', 0.42, 1.8);
const shot = pixel('impacts/blunt-hit', 0.34, 2);
const holyHit = pixel('holy/smite', 0.34, 2.7);
const holyHeal = pixel('holy/heal', 0.45, 2);
const lightning = pixel('lightning/zap-hit', 0.43, 1.45);
const frostHit = pixel('ice/ice-shatter', 0.39, 3, ice);
const fireHit = pixel('explosions/small-explosion', 0.28, 5.5, flame);
const windShear = pixel('lightning/spark-arc', 0.41, 2, storm);
const counterspell = pixel('arcane/rune-circle', 0.40, 2.8, moon);
const holyShield = pixel('holy/divine-shield', 0.48, 2.4, light);
const speed = palette => pixel('status/haste', 0.42, 2.7, palette);

export const skillEffectDefaults = {
  warrior: {
    'attacks:压制': { hit: slash },
    'attacks:致死打击': { hit: pixel('melee/heavy-cleave', 0.48, 2, blood) },
    burst: { aoe: pixel('melee/spin-slash', 0.57, 1.6) },
    tactical: { hit: pixel('melee/hammer-smash', 0.50, 2, storm) },
    survival: { activate: pixel('impacts/parry', 0.50, 1.5) },
    mobility: { activate: speed(dust) },
  },
  pwar: {
    'attacks:盾牌猛击': { hit: pixel('impacts/shield-block', 0.39, 2.7) },
    'attacks:雷霆一击': { aoe: pixel('lightning/thunderclap', 0.51, 1.3, storm) },
    mitigate: { activate: pixel('holy/divine-shield', 0.42, 2.7, dust) },
    survival: { activate: pixel('impacts/shield-block', 0.58, 1.4) },
    tactical: { aoe: pixel('impacts/ground-slam', 0.55, 2.3, dust) },
    taunt: { activate: pixel('impacts/crit-hit', 0.34, 2.6, blood) },
  },
  hpal: {
    'attacks:十字军打击': { hit: pixel('melee/sword-slash', 0.43, 1.9, light) },
    heal: { castStart: charge(light), heal: holyHeal },
    burst: { hit: holyHit, heal: pixel('holy/heal', 0.53, 2.3, light) },
    survival: { activate: pixel('holy/divine-shield', 0.60, 1.8, light) },
    support: { activate: holyShield },
    interrupt: { hit: pixel('holy/smite', 0.29, 3.5) },
  },
  retpal: {
    'attacks:审判': { hit: pixel('holy/holy-pillar', 0.32, 3.6, light) },
    'attacks:光明利刃': { aoe: pixel('holy/holy-pillar', 0.32, 3.6, light) },
    'attacks:神圣风暴': { aoe: pixel('melee/spin-slash', 0.60, 1.8, light) },
    burst: { aoe: pixel('holy/holy-pillar', 0.55, 3.0, light) },
    tactical: { aoe: pixel('holy/holy-pillar', 0.40, 3.0, light) },
    survival: { activate: holyShield },
  },
  markhunter: {
    'attacks:稳固射击': { hit: shot },
    'attacks:多重射击': { aoe: pixel('impacts/crit-hit', 0.42, 3.2, dust) },
    'attacks:瞄准射击': { hit: pixel('arcane/mana-burst', 0.45, 3.4, moon) },
    burst: { activate: pixel('arcane/rune-circle', 0.42, 3.0, moon), hit: pixel('impacts/crit-hit', 0.47, 1.8, dust) },
    tactical: { hit: pixel('ice/freeze', 0.46, 3.2, ice) },
    support: { activate: pixel('arcane/rune-circle', 0.35, 2.4, blood) },
  },
  survhunter: {
    'attacks:野火炸弹': { aoe: pixel('explosions/small-explosion', 0.52, 4.6, flame) },
    'attacks:猫鼬撕咬': { hit: pixel('melee/claw-swipe', 0.43, 2, dust) },
    burst: { hit: pixel('melee/claw-swipe', 0.54, 1.6, blood) },
    survival: { activate: pixel('spawn/poof', 0.32, 2.5, dust) },
    tactical: { hit: pixel('nature/root-snare', 0.40, 2.6, dust) },
    mobility: { hit: pixel('melee/thrust', 0.40, 2.0, dust) },
  },
  bmhunter: {
    'attacks:眼镜蛇射击': { hit: pixel('nature/acid-splash', 0.32, 2.8, poison) },
    'attacks:杀戮命令': { hit: pixel('melee/claw-swipe', 0.47, 1.9, blood) },
    'attacks:倒刺射击': { hit: pixel('status/bleeding', 0.37, 3, blood) },
    burst: { activate: pixel('status/rage', 0.53, 2.6, blood) },
    survival: { heal: pixel('nature/healing-bloom', 0.38, 2.6, leaf) },
    tactical: { hit: pixel('status/stunned', 0.43, 2.4) },
  },
  assassin: {
    'attacks:毁伤': { hit: pixel('melee/dagger-flurry', 0.42, 2.3) },
    'attacks:毒伤引爆': { hit: pixel('nature/acid-splash', 0.38, 2.8, poison) },
    'attacks:刀扇': { aoe: pixel('melee/spin-slash', 0.48, 2, poison) },
    burst: { hit: pixel('impacts/crit-hit', 0.44, 1.9, blood) },
    survival: { activate: pixel('shadow/hex-sigil', 0.47, 2.5, shadow) },
    tactical: { hit: pixel('explosions/smoke-bomb', 0.42, 4.2, dust) },
  },
  subtlety: {
    'attacks:背刺': { hit: pixel('melee/thrust', 0.40, 2.4, shadow) },
    'attacks:出血': { hit: pixel('status/bleeding', 0.38, 3, blood) },
    'attacks:刺骨': { hit: pixel('melee/dagger-flurry', 0.53, 1.8, moon) },
    burst: { activate: pixel('shadow/shadow-flames', 0.50, 2.7, shadow) },
    survival: { activate: pixel('explosions/smoke-bomb', 0.43, 4.6, shadow) },
    tactical: { hit: pixel('status/stunned', 0.34, 2.8, moon) },
  },
  discpriest: {
    'attacks:惩击': { castStart: charge(light), hit: holyHit },
    heal: { castStart: charge(light), heal: holyHeal },
    burst: { castStart: charge(light), hit: pixel('holy/holy-pillar', 0.38, 3.8, light) },
    survival: { activate: pixel('holy/halo', 0.52, 2.6, light) },
    tactical: { aoe: pixel('shadow/dark-explosion', 0.51, 3.8, shadow) },
    support: { activate: holyShield },
  },
  shadowpriest: {
    'attacks:精神鞭笞': { castStart: charge(shadow), hit: pixel('shadow/shadow-tendrils', 0.37, 3.2, shadow) },
    'attacks:暗言术：痛': { castStart: charge(shadow), hit: pixel('shadow/curse', 0.40, 3, shadow) },
    'attacks:噬灵疫病': { hit: pixel('shadow/shadow-flames', 0.43, 3.2, shadow) },
    burst: { castStart: charge(shadow), hit: pixel('shadow/dark-explosion', 0.43, 4, shadow) },
    survival: { activate: pixel('shadow/shadow-flames', 0.48, 2.1, shadow) },
    tactical: { hit: pixel('shadow/hex-sigil', 0.43, 3, shadow) },
  },
  rstsham: {
    heal: { castStart: charge(storm), heal: pixel('water/splash', 0.42, 2.6) },
    burst: { activate: pixel('holy/halo', 0.54, 2.6, jade), aoe: pixel('water/ripples', 0.88, 2.4, jade) },
    tactical: { hit: windShear },
    support: { heal: pixel('water/geyser', 0.39, 4.7) },
    mobility: { activate: pixel('arcane/blink-in', 0.48, 2.1, ice) },
    springTotem: { activate: pixel('water/ripples', 0.59, 2.4), heal: pixel('water/splash', 0.31, 2.8) },
  },
  elsham: {
    'attacks:闪电箭': { castStart: charge(storm), hit: lightning },
    'attacks:烈焰震击': { hit: pixel('fire/flame-pillar', 0.31, 3.6, flame) },
    'attacks:熔岩爆裂': { castStart: charge(flame), hit: pixel('explosions/small-explosion', 0.42, 5, flame) },
    'attacks:闪电链': { hit: lightning },
    burst: { activate: pixel('fire/fire-ring', 0.59, 3.3, flame), hit: fireHit },
    support: { aoe: pixel('lightning/thunderclap', 0.65, 1.2, storm) },
  },
  ensham: {
    'attacks:风暴打击': { hit: pixel('melee/double-slash', 0.48, 2.1, storm) },
    'attacks:熔岩猛击': { hit: pixel('melee/heavy-cleave', 0.46, 2.1, flame) },
    'attacks:闪电箭': { hit: lightning },
    burst: { activate: pixel('spawn/summon-rise', 0.50, 2.7, ice), hit: pixel('melee/claw-swipe', 0.35, 2.2, ice) },
    tactical: { hit: pixel('ice/snowflake-burst', 0.43, 3, ice) },
    survival: { activate: pixel('status/rage', 0.47, 2.7, storm) },
  },
  firemage: {
    'attacks:火球术': { castStart: charge(flame), hit: fireHit, aoe: pixel('fire/fire-ring', 0.49, 3.8, flame) },
    'attacks:火焰冲击': { hit: pixel('fire/flame-pillar', 0.34, 4.4, flame), aoe: pixel('fire/fire-ring', 0.43, 4.2, flame) },
    burst: { castStart: charge(flame), aoe: pixel('explosions/small-explosion', 0.58, 4.1, flame) },
    survival: { activate: pixel('fire/fire-ring', 0.49, 3.1, flame) },
    tactical: { hit: counterspell },
    mobility: { activate: pixel('arcane/blink-in', 0.47, 2.2, moon) },
  },
  frostmage: {
    'attacks:寒冰箭': { castStart: charge(ice), hit: frostHit },
    'attacks:冰枪术': { hit: pixel('ice/ice-shatter', 0.30, 4, ice) },
    burst: { castStart: charge(ice), hit: pixel('ice/ice-spikes', 0.53, 2.9, ice) },
    survival: { activate: pixel('ice/freeze', 0.59, 2.6, ice) },
    tactical: { aoe: pixel('ice/frost-nova', 0.61, 2.7, ice) },
    interrupt: { hit: counterspell },
  },
  affwarlock: {
    'attacks:腐蚀术': { hit: pixel('shadow/curse', 0.34, 3.4, shadow), aoe: pixel('shadow/dark-explosion', 0.47, 3.6, shadow) },
    'attacks:痛苦无常': { castStart: charge(shadow), hit: pixel('shadow/hex-sigil', 0.42, 3.2, shadow) },
    burst: { aoe: pixel('shadow/shadow-flames', 0.58, 3.2, shadow) },
    survival: { activate: pixel('holy/divine-shield', 0.49, 2.5, shadow) },
    tactical: { hit: pixel('shadow/life-steal', 0.41, 2.7, shadow) },
    support: { activate: pixel('shadow/curse', 0.50, 3.2, shadow) },
  },
  deswarlock: {
    'attacks:献祭': { hit: pixel('fire/spirit-flame', 0.38, 4.1, flame) },
    'attacks:烧尽': { castStart: charge(flame), hit: pixel('fire/flame-pillar', 0.36, 3.9, flame) },
    burst: { castStart: charge(fel), hit: pixel('shadow/dark-explosion', 0.49, 3.7, fel) },
    survival: { activate: pixel('holy/divine-shield', 0.46, 2.5, fel) },
    interrupt: { hit: pixel('shadow/hex-sigil', 0.36, 3.2, shadow) },
    mobility: { activate: pixel('arcane/blink-in', 0.50, 2.2, fel) },
  },
  wwmonk: {
    'attacks:猛虎掌': { hit: pixel('impacts/blunt-hit', 0.39, 2.3, jade) },
    'attacks:幻灭踢': { hit: pixel('melee/uppercut', 0.40, 2.3, shadow) },
    'attacks:旭日东升踢': { aoe: pixel('melee/uppercut', 0.55, 1.9, light) },
    burst: { activate: pixel('spawn/summon-rise', 0.56, 2.7, jade), hit: pixel('impacts/ground-slam', 0.43, 2.7, jade) },
    survival: { activate: pixel('holy/divine-shield', 0.51, 2.4, jade), aoe: pixel('holy/halo', 0.54, 2.6, jade) },
    mobility: { activate: speed(jade) },
  },
  mwmonk: {
    'attacks:虎掌': { hit: pixel('impacts/blunt-hit', 0.38, 2.3, jade) },
    'attacks:幻灭踢': { hit: pixel('melee/uppercut', 0.40, 2.3, jade) },
    heal: { heal: pixel('nature/healing-bloom', 0.44, 2.8, jade) },
    burst: { hit: pixel('melee/uppercut', 0.48, 2, light), heal: pixel('nature/healing-bloom', 0.38, 2.8, jade) },
    survival: { heal: pixel('holy/heal-aoe', 0.46, 2.7, jade) },
    support: { activate: pixel('lightning/spark-arc', 0.42, 2.6, jade) },
  },
  gdruid: {
    'attacks:裂伤': { hit: pixel('melee/claw-swipe', 0.47, 2.1, blood) },
    'attacks:痛击': { aoe: pixel('melee/spin-slash', 0.47, 2, blood) },
    burst: { activate: pixel('nature/healing-bloom', 0.53, 2.4, leaf) },
    fur: { activate: pixel('nature/thorns', 0.44, 2.8, dust) },
    support: { activate: speed(leaf) },
    taunt: { activate: pixel('impacts/crit-hit', 0.34, 2.6, dust) },
  },
  fdruid: {
    'attacks:撕碎': { hit: pixel('melee/claw-swipe', 0.41, 2.2, blood) },
    'attacks:撕扯': { hit: pixel('status/bleeding', 0.46, 2.8, blood) },
    'attacks:凶猛撕咬': { hit: pixel('melee/double-slash', 0.48, 1.9, blood) },
    burst: { activate: pixel('status/rage', 0.46, 2.5, bronze) },
    survival: { activate: pixel('holy/divine-shield', 0.47, 2.7, leaf) },
    mobility: { activate: speed(leaf) },
  },
  rdruid: {
    'attacks:月火术': { castStart: charge(moon), hit: pixel('holy/holy-pillar', 0.30, 3.8, moon) },
    heal: { heal: pixel('nature/healing-bloom', 0.43, 2.8, leaf) },
    burst: { heal: pixel('nature/leaf-storm', 0.40, 3.5, leaf) },
    survival: { activate: pixel('nature/thorns', 0.52, 2.8, leaf) },
    support: { activate: pixel('holy/blessing', 0.45, 2.7, leaf) },
    tactical: { hit: pixel('nature/tornado', 0.50, 3.2, ice) },
  },
  bdruid: {
    'attacks:月火术': { hit: pixel('holy/holy-pillar', 0.30, 3.8, moon) },
    'attacks:星火术': { castStart: charge(moon), aoe: pixel('arcane/mana-burst', 0.44, 2.4, moon) },
    'attacks:星涌术': { hit: pixel('arcane/mana-burst', 0.49, 2.2, moon) },
    burst: { hit: pixel('arcane/mana-burst', 0.32, 2.9, moon), aoe: pixel('arcane/mana-burst', 0.53, 2.7, moon) },
    // 台风和日光术使用技能定义中的 3D 场景特效。
  },
  fdk: {
    'attacks:冰霜打击': { hit: pixel('melee/sword-slash', 0.46, 1.8, runeIce) },
    'attacks:湮没': { hit: pixel('melee/heavy-cleave', 0.54, 1.7, runeIce) },
    burst: { aoe: pixel('ice/frost-breath', 0.65, 2.4, runeIce) },
    survival: { activate: pixel('ice/freeze', 0.48, 2.9, runeIce) },
    tactical: { hit: pixel('shadow/shadow-tendrils', 0.44, 3.4, runeIce) },
    mobility: { hit: pixel('shadow/shadow-tendrils', 0.48, 3.3, shadow) },
  },
  bdk: {
    'attacks:心脏打击': { hit: pixel('melee/sword-slash', 0.46, 1.9, blood) },
    'attacks:血液沸腾': { aoe: pixel('fire/fire-ring', 0.52, 3.4, blood) },
    'attacks:灵界打击': { hit: pixel('melee/heavy-cleave', 0.48, 2.0, shadow) },
    burst: { activate: pixel('shadow/life-steal', 0.52, 2.3, blood) },
    survival: { activate: pixel('holy/heal', 0.46, 2.5, blood) },
    tactical: { aoe: pixel('shadow/shadow-tendrils', 0.61, 3.3, shadow) },
  },
  udk: {
    'attacks:腐噬': { hit: pixel('melee/claw-swipe', 0.46, 2.0, shadow) },
    'attacks:湮疮一击': { hit: pixel('shadow/dark-explosion', 0.30, 5.0, shadow) },
    burst: { activate: pixel('shadow/shadow-flames', 0.62, 2.5, shadow) },
    survival: { activate: pixel('holy/divine-shield', 0.50, 2.2, shadow) },
    mobility: { hit: pixel('shadow/shadow-tendrils', 0.48, 3.3, shadow) },
  },
  havoc: {
    'attacks:混乱打击': { hit: pixel('melee/double-slash', 0.48, 2.1, fel) },
    'attacks:恶魔之咬': { hit: pixel('melee/claw-swipe', 0.45, 2.2, fel) },
    'attacks:刃舞': { aoe: pixel('melee/spin-slash', 0.55, 1.8, fel) },
    burst: { castStart: charge(fel), hit: pixel('shadow/dark-explosion', 0.28, 5.5, fel), activate: pixel('shadow/shadow-flames', 0.62, 2.6, fel) },
    survival: { activate: pixel('status/rage', 0.48, 2.6, fel) },
    mobility: { activate: speed(fel) },
  },
  vengeance: {
    'attacks:裂魂': { hit: pixel('shadow/shadow-tendrils', 0.38, 3.3, fel) },
    'attacks:灵魂切削': { aoe: pixel('melee/spin-slash', 0.50, 2.2, fel) },
    'attacks:献祭光环': { hit: fireHit, aoe: pixel('fire/fire-ring', 0.55, 3.5, fel) },
    burst: { activate: pixel('shadow/shadow-flames', 0.65, 2.5, fel) },
    survival: { activate: pixel('ice/ice-spikes', 0.51, 2.9, fel) },
    mobility: { aoe: pixel('impacts/ground-slam', 0.56, 2.4, fel) },
  },
  devastation: {
    'attacks:碧蓝打击': { aoe: pixel('ice/snowflake-burst', 0.57, 2.6, ice) },
    'attacks:裂解': { castStart: charge(ice), hit: pixel('arcane/mana-burst', 0.27, 3.9, ice) },
    'attacks:火焰吐息': { castStart: charge(flame), hit: fireHit },
    burst: { activate: pixel('fire/fire-ring', 0.57, 2.9, flame) },
    survival: { activate: pixel('holy/divine-shield', 0.52, 2.2, flame) },
    mobility: { aoe: pixel('fire/fire-ring', 0.67, 3.1, flame) },
  },
  preservation: {
    'attacks:活化烈焰': { hit: fireHit, heal: pixel('nature/healing-bloom', 0.41, 2.7, jade) },
    heal: { castStart: charge(bronze), heal: pixel('holy/heal', 0.42, 2.4, bronze) },
    breath: { castStart: charge(jade), heal: pixel('nature/healing-bloom', 0.46, 2.7, jade) },
    burst: { activate: pixel('arcane/time-stop', 0.59, 2.2, bronze) },
    survival: { activate: pixel('holy/divine-shield', 0.51, 2.2, jade) },
    mobility: { activate: speed(jade) },
  },
  fwar: {
    'attacks:嗜血': { hit: pixel('melee/heavy-cleave', 0.46, 2.1, blood) },
    'attacks:旋风斩': { aoe: pixel('melee/spin-slash', 0.57, 1.6) },
    burst: { activate: pixel('status/rage', 0.53, 2.6, blood) },
    tactical: { hit: pixel('melee/hammer-smash', 0.50, 2, storm) },
    survival: { activate: pixel('impacts/parry', 0.50, 1.5) },
    mobility: { activate: speed(dust) },
  },
  ppal: {
    'attacks:正义之锤': { aoe: pixel('melee/hammer-smash', 0.50, 2, light) },
    'attacks:公正圣印': { hit: pixel('holy/smite', 0.35, 2.5, light) },
    mitigate: { activate: pixel('holy/divine-shield', 0.42, 2.7, light) },
    survival: { activate: pixel('holy/divine-shield', 0.60, 1.8, light) },
    tactical: { hit: pixel('holy/holy-pillar', 0.32, 3.0, light) },
    taunt: { activate: pixel('impacts/crit-hit', 0.34, 2.6, blood) },
  },
  outlaw: {
    'attacks:军刀猛击': { hit: pixel('melee/dagger-flurry', 0.44, 2) },
    'attacks:手枪射击': { hit: shot },
    burst: { activate: pixel('arcane/rune-circle', 0.40, 2.6, moon) },
    tactical: { hit: pixel('explosions/smoke-bomb', 0.42, 3.5, dust) },
    survival: { activate: pixel('impacts/parry', 0.50, 1.5) },
    mobility: { activate: pixel('arcane/blink-in', 0.48, 2.1, ice) },
  },
  hpriest: {
    'attacks:惩击': { castStart: charge(light), hit: holyHit },
    heal: { castStart: charge(light), heal: holyHeal },
    burst: { castStart: charge(light), hit: pixel('holy/holy-pillar', 0.38, 3.2, light), heal: pixel('holy/heal', 0.53, 2.3, light) },
    survival: { activate: pixel('holy/halo', 0.52, 2.6, light) },
    tactical: { hit: pixel('holy/smite', 0.29, 3.0) },
    support: { activate: holyShield },
  },
  bmonk: {
    'attacks:醉酿击': { aoe: pixel('explosions/small-explosion', 0.45, 3.5, jade) },
    'attacks:火焰之息': { aoe: pixel('fire/fire-ring', 0.52, 3.4, flame) },
    mitigate: { activate: pixel('holy/divine-shield', 0.42, 2.7, jade) },
    survival: { activate: pixel('nature/thorns', 0.52, 2.8, jade) },
    tactical: { aoe: pixel('impacts/ground-slam', 0.55, 2.3, jade) },
    taunt: { activate: pixel('impacts/crit-hit', 0.34, 2.6, jade) },
  },
  amage: {
    'attacks:奥术冲击': { castStart: charge(moon), hit: pixel('arcane/mana-burst', 0.42, 3.0, moon) },
    'attacks:奥术飞弹': { hit: pixel('arcane/mana-burst', 0.34, 2.2, moon) },
    burst: { activate: pixel('arcane/rune-circle', 0.42, 3.0, moon) },
    survival: { activate: pixel('ice/freeze', 0.46, 2.6, moon) },
    tactical: { hit: counterspell },
    mobility: { activate: pixel('arcane/blink-in', 0.47, 2.2, moon) },
  },
  demwarlock: {
    'attacks:古尔丹之手': { castStart: charge(shadow), aoe: pixel('shadow/dark-explosion', 0.44, 3.6, shadow) },
    'attacks:恶魔之火': { hit: pixel('fire/spirit-flame', 0.38, 3.4, flame) },
    burst: { activate: pixel('shadow/shadow-flames', 0.62, 2.5, fel) },
    tactical: { hit: pixel('shadow/life-steal', 0.41, 2.7, shadow) },
    survival: { activate: pixel('holy/divine-shield', 0.47, 2.5, fel) },
    mobility: { activate: pixel('arcane/blink-in', 0.50, 2.2, fel) },
  },
  augvoker: {
    'attacks:蚀空之惧': { castStart: charge(shadow), hit: pixel('shadow/dark-explosion', 0.40, 3.4, shadow) },
    'attacks:火焰之息': { aoe: pixel('fire/fire-ring', 0.46, 3.2, flame) },
    burst: { activate: pixel('nature/leaf-storm', 0.44, 3.0, jade), heal: pixel('nature/healing-bloom', 0.38, 2.6, jade) },
    tactical: { hit: pixel('arcane/mana-burst', 0.36, 3.0, moon) },
    survival: { activate: pixel('holy/divine-shield', 0.51, 2.2, jade) },
    mobility: { activate: speed(jade) },
  },
};
