/* 共用战场尺寸、阵容和职业数据。 */
var FIELD = { w: 1520, h: 1140 };

function segDistTo(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const L = dx * dx + dy * dy;
  if (L < 1e-6) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / L;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

function smoothElevation(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

function rampSpeedForGrade(grade) {
  return Math.max(0.55, 1 - 0.85 * Math.abs(grade));
}

/* ---------- 兵种：全部用圆点表示，只有大小和标记的差别 ---------- */
var ROLES = {
  /* rr 只是「画多大」，不参与碰撞与数值。原来远程 7.4、机动 7.6，
     在同一张战场上一个个人头大小不一；现在统一成 9.4（原来近战的尺寸），
     圈里放得下职业图标。 */
  melee: {
    key: 'melee', name: '近战', tag: '近战',
    hp: 108, atk: 15, cd: 0.95, range: 30, speed: 84, rr: 9.4,
  },
  ranged: {
    key: 'ranged', name: '远程', tag: '远程',
    hp: 76, atk: 13, cd: 1.28, range: 118, speed: 84, rr: 9.4, keep: 90,
  },
  scout: {
    key: 'scout', name: '机动', tag: '机动',
    hp: 88, atk: 11, cd: 0.80, range: 32, speed: 84, rr: 9.4,
  },
};

var ROLE_ORDER = ['melee', 'ranged', 'scout'];

/* 读条平衡：法系要站桩 1.5~2.5 秒读条、还会被打断，瞬发职业却 0.8~1.3 秒
   就能打一发。加入读条后近战/机动的实战 DPS 变成读条法系的 1.7 倍，
   而读条前只有 1.26 倍。这里只给「无读条的瞬发攻击」打折，按 40 局对照
   扫描取 0.60，把相对格局拉回读条前的 1.26 倍；读条技能（含读条大招）
   与治疗完全不受影响。想让近战更硬就把这个值往上调。 */
var INSTANT_BALANCE = 0.60;

/* 读条回报开关：默认 0，保持上一轮「近战/法系 DPS ≈1.1~1.2」的平衡。
   诊断实测火球单发约 19 点（敌方 18~25% 血），伤害本身并不低，
   「技能没生效」是 UI 反馈太弱，不是数值不够。若想让读条更重，
   调到 0.06~0.12（每读条秒数加成，2 秒约 +12~24%）即可；
   实测 0.25 会让法系反超近战到 0.78 倍，需同步回调 INSTANT_BALANCE。 */
var CAST_DMG_PER_SEC = 0;

/* ---------- 硬控递减 ----------
   同一目标在 CC_WINDOW 秒内连续被控，效果 100% → 50% → 25% → 免疫。
   第 4 次直接免掉，并给 CC_IMMUNE 秒免疫，防止「三个近战轮流按死一个人」。
   窗口取 8 秒：一局约 62 秒，正好八分之一 —— 短了防不住错开轮按，
   长了正常节奏的打断也会被算进递减，控制技能等于废掉。 */
var CC_WINDOW = 8;
var CC_IMMUNE = 6;

/* ---------- 混合职业的两道闸 ----------
   1) 万金油税：会奶人的职业（圣骑士/萨满/武僧/德鲁伊/牧师）输出天生低一档。
      能自愈还能打出跟纯输出一样的伤害，正面就没人处理得了。
   2) 自愈不设冷却：治疗独自面对一个输出时必须奶得起来，这条不能被削。
      真正的代价放在「占用出手」上 —— 读条/瞬发治疗和攻击共用同一个间隔，
      边打边奶就等于放弃一半输出。各职业只在数据里定自己的自愈阈值
      （heal.selfAt），血线在阈值以上时先还手，不无脑刷血。
   参数是全局的，五个混合职业一起调，避免各家一个手感。

   真正决定「谁单挑更硬」的不是这道税，而是单目标奶量（hp/秒）。
   以前圣骑士 22%/1.5s ≈ 15.9 hp/s、德鲁伊 17 hp/s，牧师 8.5、萨满 7.8，
   同一个身板差 2.3 倍：圣骑士顶着死亡骑士打不掉血，牧师一被贴就倒。
   现在五个治疗技能统一到 11~12 hp/s（见各职业 heal.pct 注释）——
   一个治疗刚好奶得住一个输出（约 10.5 dps），两个输出就奶不住，
   于是「治疗必须有人保」这条才立得住。 */
var HYBRID_DMG_TAX = 0.88;   // 带治疗技能的职业，伤害 ×

/* ---------- 距离换算 ----------
   本作坐标不是「码」：远程 40 码对应 ROLES.ranged.range = 118，所以
   1 码 ≈ 3 个坐标单位。治疗射程按魔兽官方数据取 40 码（圣骑士圣光闪现/
   圣光术、牧师快速治疗、萨满治疗链、德鲁伊愈合、武僧活血术全部是 40 码），
   只有守护唤魔师是 30 码。以前治疗写死 300/320（约 100 码），能隔着半张
   地图把人奶起来；治疗链真正的「短」在跳距，见 shaman 的 heal.jump。
   ROLES.ranged.range 现在只是「没有职业时的兜底」，实战射程走下面的
   RANGED_YD：猎人 40 码、法系 35 码、元素/平衡法术 30 码、唤魔师 25 码。 */
var YARD = 3;
var HEAL_RANGE_YD = 40;
var HEAL_RANGE = HEAL_RANGE_YD * YARD;   // 120 个坐标单位 = 40 码

/* 远程输出射程（码），按魔兽现行数值收敛：
   法师/牧师/术士 35 码，唤魔师是唯一的中距离职业（25 码），
   猎人保留最远的 40 码。
   萨满/德鲁伊虽然也会放闪电箭、月火术，但本作里是近战定位（凑 7 近战
   编制），所以它们的 30 码只在以后改成远程定位时才会生效。 */
var RANGED_YD = {
  hunter: 40, markhunter: 40, bmhunter: 40,
  mage: 35,
  discpriest: 35, shadowpriest: 35,
  priest: 35,
  warlock: 35,
  shaman: 30,
  elsham: 35,   // 元素萨：远程定位，法系 35 码
  druid: 30, bdruid: 30,
  evoker: 25,
  firemage: 35, frostmage: 35,
  affwarlock: 35, deswarlock: 35,
  devastation: 25, preservation: 25,
};
function rangeYdOf(clsKey) {
  return RANGED_YD[clsKey] || 0;
}

/* ---------- 职业：17 个可上场专精，颜色沿用职业代表色 ----------
   每职业一套技能组；专精是独立 key。旧模型（paladin / rogue / dk）只作为
   CLASSES 里的数据留存给老存档读取，不再进 CLASS_ORDER，所以不会被随机抽到、
   也不会出现在配置名单里。存档读到旧 key 时由 app.js 映射到对应专精。
   role 决定复用哪套寻路与射程。 */
var CLASS_ORDER = [
  'warrior', 'pwar', 'fwar', 'hpal', 'retpal', 'ppal', 'markhunter', 'survhunter', 'bmhunter', 'assassin', 'subtlety', 'outlaw', 'discpriest', 'hpriest', 'shadowpriest',
  'rstsham', 'elsham', 'ensham', 'firemage', 'frostmage', 'amage', 'affwarlock', 'deswarlock', 'demwarlock', 'wwmonk', 'bmonk', 'mwmonk', 'gdruid', 'fdruid', 'rdruid', 'bdruid',
  'fdk', 'bdk', 'udk', 'havoc', 'vengeance', 'devastation', 'preservation', 'augvoker',
];

/* 老存档里的旧模型 key → 现行专精。只为存档兼容，不参与游戏内抽取。 */
var LEGACY_CLASS = { paladin: 'hpal', rogue: 'assassin', dk: 'fdk', druid: 'rdruid', hunter: 'markhunter', priest: 'discpriest', monk: 'mwmonk', shaman: 'rstsham', mage: 'firemage', warlock: 'affwarlock', dh: 'havoc', evoker: 'devastation' };
function playableClass(k) { return CLASS_ORDER.indexOf(k) >= 0; }

/* 配置名单的下拉按职业系分组（39 个专精平铺已经难找了） */
var CLASS_FAMILY = {
  warrior: '战士', pwar: '战士', fwar: '战士',
  hpal: '圣骑士', retpal: '圣骑士', ppal: '圣骑士',
  markhunter: '猎人', survhunter: '猎人', bmhunter: '猎人',
  assassin: '盗贼', subtlety: '盗贼', outlaw: '盗贼',
  discpriest: '牧师', hpriest: '牧师', shadowpriest: '牧师',
  rstsham: '萨满', elsham: '萨满', ensham: '萨满',
  firemage: '法师', frostmage: '法师', amage: '法师',
  affwarlock: '术士', deswarlock: '术士', demwarlock: '术士',
  wwmonk: '武僧', bmonk: '武僧', mwmonk: '武僧',
  gdruid: '德鲁伊', fdruid: '德鲁伊', rdruid: '德鲁伊', bdruid: '德鲁伊',
  fdk: '死亡骑士', bdk: '死亡骑士', udk: '死亡骑士',
  havoc: '恶魔猎手', vengeance: '恶魔猎手',
  devastation: '唤魔师', preservation: '唤魔师', augvoker: '唤魔师',
};

/* skills 是真正接进模拟的技能：
   attacks 无 CD，轮转替代普通攻击（仍受公共攻击间隔限制）；
   heal    无 CD 治疗，队友低于阈值时优先放；
   burst   有 CD 的偏大招。
   伤害倍率以「两招平均≈1」为准，避免远程整体输出突然翻倍。 */
/* 读条节奏系数：data.js 里的 cast 秒数保留「原版相对比例」作设计基准，
   引擎实际读条 = cast × CAST_PACE。战场的节奏比正式服快（硬控 1~2s、
   爆发 CD 18~25s），2 秒读条在这个节奏里根本读不完——实测恢复萨完成率
   81% 但痛苦术系读条压力最大。0.6 = 1.5s→0.9s、2s→1.2s、2.5s→1.5s。 */
var CAST_PACE = 0.6;
var CLASSES = {
  /* 武器战：第一套「攒耗资源」的技能模型。
     循环层不再是「两招轮流用」，而是一招攒怒、一招耗怒：
       压制攒 20 怒，并强化下一次致死打击
       致死打击 1.40 / −40 怒   ←  有怒就放，减疗只有 3 秒，要续就得一直投怒
     均值 (0.65×2 + 1.40)/3 = 0.90，和旧版 0.85/0.95 轮转等价，
     所以换模型本身不改总输出，改的是节奏：打不到人就攒不出怒。
     攒耗比设成 2:1（20/40）是为了让 AI 只有一条判断「怒 ≥ 40 就放」，
     不会出现「攒了 3 下还差 5 点」的尴尬帧。 */
  warrior: {
    name: '武器战', color: '#C69B6D', role: 'melee',
    stat: { hp: 1.12, atk: 1.05, spd: 1.00 },
    passive: [
      /* 突然死亡：每 5 次出手亮一次（确定性计数，同增强萨风怒的路子），
         下一次致死打击免费且 +30% —— 概率改计数，避免欧非局方差，指标可测。 */
      { key: 'suddendeath', name: '突然死亡', every: 5, bonus: 0.30,
        desc: '每 5 次出手：下一次致死打击不耗怒气且伤害 +30%' },
      /* 乘胜追击：命中斩杀线内（<35%）目标 → 返还 20 怒；
         若击杀目标 → 冲锋 CD 清零 + 回复 20% 血量。
         残局追击加速器，敌人健康时这个被动不存在。 */
      { key: 'execmom', name: '乘胜追击', val: 20, at: 0.35, killPct: 0.20,
        desc: '命中血量低于 35% 的目标：返还 20 怒气；若击杀：冲锋 CD 清零并回复 20% 血量' },
      /* 摧枯拉朽：连续打同一目标伤害递增，换目标清零 —— 双手巨剑
         「一剑比一剑重」，同时反向拉动 AI 集火不横跳。 */
      { key: 'rampage', name: '摧枯拉朽', val: 0.10, max: 3,
        desc: '连续攻击同一目标伤害递增 +10%/层（最多 3 层），换目标清零' },
    ],
    skills: {
      resource: { name: '怒气', max: 100, start: 0, color: '#C69B6D' },
      attacks: [
        { name: '压制', dmg: 0.65, gain: 20, empowers: { skill: '致死打击', bonus: 0.18, duration: 6 },
          desc: '积攒 20 怒，强化对该目标的下一次致死打击' },
        { name: '致死打击', dmg: 1.40, cost: 40, healCut: 0.5, healCutT: 3 },
      ],
      /* 剑刃风暴（重做）：引导形态技。原版 6s/每秒一跳/8 码/可移动/免疫失控。
         战场换算：4s 引导 × 每秒 1 跳 × 16 码（48px，原版 8 码÷近战 5 码 × 我方近战 10 码），每跳 0.55 伤害 + 5 怒。
         paceless：引导时长是玩法本体（原版 8s 也没缩），不吃 CAST_PACE。
         ccImmune：减速/定身/眩晕/恐惧/缴械/沉默全免 —— 伤害打不断，唯一
         停止方式是死亡。可移动、保命技可用，攻击技锁定。AI 战略：被控时开
         （解控追杀）、贴身治疗在 8 码内时开（压制奶量）、人多时开（AoE 收割）。 */
      burst: { name: '剑刃风暴', cd: 30, cast: 4, paceless: true, channel: true, tick: 1,
        dmg: 0.55, radius: 16 * YARD, aoe: 16 * YARD, rageGain: 5, moveChannel: true, ccImmune: true,
        storm: true, style: 'storm', desc: '引导 4 秒旋风斩：每秒对 16 码内所有敌人造成伤害并 +5 怒；期间可移动，免疫减速/定身/眩晕/恐惧/缴械/沉默，只有死亡能停下你。' },
      tactical: {
        kind: 'stun', name: '风暴之锤', actionPose: 'other', cd: 22, dmg: 0.50,
        cc: 1.2, range: 20 * YARD, style: 'storm', desc: '20 码内眩晕 1.2 秒',
      },
      survival: {
        kind: 'dr', name: '剑在人在', cd: 35, dr: 0.25, drT: 5, reflect: 0.15, at: 0.45,
        desc: '减伤 25% 持续 5 秒，期间反弹 15% 伤害',
      },
      mobility: {
        kind: 'charge', name: '冲锋', cd: 12, dash: 100, slow: 2.0, at: 62, rageGain: 10,
        desc: '冲向单个目标（AI 只在约 21 码外使用），命中减速 40% 持续 2 秒并获得 10 怒气',
      },
    },
  },
  /* 防护战：坦克。怒气主要来自「挨打」，靠护盾维持生存。
     打不动人，也打不死 —— 价值是用时间换点：站住旗圈、驱逐、扛住集火。 */
  pwar: {
    name: '防护战', color: '#8C9BA5', role: 'melee',
    stat: { hp: 1.18, atk: 0.70, spd: 1.00 },
    passive: [
      { key: 'pdr', name: '盾牌精通', val: 0.12, desc: '受伤 -12%' },
      { key: 'ccres', name: '钢铁意志', val: 0.30, desc: '被控制时间 -30%' },
    ],
    skills: {
      // 被打回怒是坦克的命根子：不挨打就攒不出盾，挨打才硬
      resource: { name: '怒气', max: 100, start: 30, color: '#8C9BA5', onHurt: 3, onHurtGap: 0.6 },
      attacks: [
        { name: '盾牌猛击', dmg: 0.95, gain: 6 },
        { name: '雷霆一击', dmg: 0.72, gain: 5, aoe: 60, slow: 2.0 },
      ],
      // 耗怒：45 怒换 14% 生命的护盾，上限 45%。没有 CD，只能靠怒控制频率
      mitigate: { name: '无视苦痛', cost: 45, shield: 0.14, shieldMax: 0.45, shieldT: 8, at: 0.80, atShield: 10 },
      survival: { kind: 'dr', name: '盾墙', cd: 25, dr: 0.45, drT: 6, at: 0.55, desc: '减伤 45% 持续 6 秒' },
      tactical: {
        kind: 'stun', name: '震荡波', actionPose: 'weapon', fxSchool: 'earth', cd: 22, dmg: 0.65, aoe: 70, range: 70,
        cc: 1.4, style: 'storm', desc: '范围眩晕 1.4 秒',
      },
      taunt: { name: '嘲讽', cd: 8, range: 40, lock: 2.5, allyAt: 0.55, desc: '强制一名敌人打自己 2.5 秒' },
    },
  },

  /* 狂暴战：双持狂战士。和武器战差异在「旋风斩 AOE + 嗜血自愈」的多线输出，
     鲁莽=无脑增伤窗口（攒怒开窗倾泻）。默认配置级样板（2026-12-05 补齐）。 */
  fwar: {
    name: '狂暴战', color: '#CD6B39', role: 'melee',
    stat: { hp: 1.05, atk: 1.04, spd: 1.00 },
    passive: [
      { key: 'exec', name: '残酷', at: 0.35, val: 0.20, desc: '目标低于 35% 血时伤害 +20%' },
      { name: '无尽怒气', desc: '怒气获取提升（已计入攒怒数值）' },
      { name: '泰坦之握', desc: '双手各持一把巨斧' },
    ],
    skills: {
      resource: { name: '怒气', max: 100, start: 30, color: '#CD6B39' },
      attacks: [
        { name: '嗜血', dmg: 1.00, gain: 20, healOnHit: 0.02, desc: '双斧猛击并吸血 2%' },
        { name: '旋风斩', dmg: 0.70, gain: 15, aoe: 60, desc: '范围旋砍，团战攒怒主力' },
      ],
      burst: { name: '鲁莽', cd: 40, burstT: 6, burstMul: 1.20, style: 'storm',
        desc: '6 秒内伤害 +20%——攒够怒气再开窗倾泻' },
      tactical: { kind: 'stun', name: '巨人一击', cd: 22, dmg: 0.50, cc: 1.2, range: 20 * YARD, style: 'storm',
        desc: '20 码眩晕 1.2 秒' },
      survival: { kind: 'dr', name: '狂怒回复', cd: 35, dr: 0.25, drT: 6, selfHeal: 0.15, at: 0.45,
        desc: '6 秒减伤 25% 并回复 15% 生命' },
      mobility: { kind: 'charge', name: '冲锋', cd: 12, dash: 100, slow: 2.0, at: 62, rageGain: 10,
        desc: '冲向单个目标，命中减速并获得 10 怒气' },
    },
  },
  paladin: {
    name: '圣骑士', color: '#F48CBA', role: 'melee',
    stat: { hp: 1.08, atk: 0.95, spd: 1.00 },
    active: { name: '神圣护盾', cd: 20, dr: 0.60, drT: 6, knock: 60, desc: '6 秒减伤 40% 并震退身边敌人' },
    passive: [{ name: '光环', desc: '附近友军脱战回血 +30%' }, { name: '忠诚', desc: '守自家点时移速 +10%' }],
    skills: {
      attacks: [{ name: '十字军打击', dmg: 1.05 }],
      // 圣光闪现：16% × 117 血 / 1.5 秒读条 ≈ 11.5 hp/s（原来 22% ≈ 15.9，太能顶）
      heal: { name: '圣光闪现', pct: 0.16, range: HEAL_RANGE, at: 0.80, cast: 1.5, selfAt: 0.55 },
      burst: { name: '神圣护盾', handGlowSchool: 'holy', actionPose: 'spell', cd: 20, dr: 0.60, drT: 6, knock: 60 },
    },
  },
  /* 奶骑（神圣骑）：治疗量和其他四个治疗持平，差别在「手套」。
     圣光道标把奶队友的 50% 复制给自己，所以团战里越奶越硬；
     圣盾术是唯一的保命窗口，保护之手改成可给自己/队友放的功能技能。 */
  /* 奶骑 v5（样板间 2026-12-04 定稿）：核心机制 = 道标镜像经济。
     震击奶友 → 该友军成道标 6s，所有治疗 50% 镜像流向道标；
     闪现三态：圣光闪现（读条12%）→ 圣光术（震击触发瞬发18%）→ 神光术（满3圣能瞬发24%）。
     神恩祝福 = 保护之手+圣疗融合（回50%血+减伤30%）；忏悔 = 30码软控瘫痪3s受伤即醒。
     三被动：神圣壁垒（HP+10%+受击+1能）/ 狂热圣光（HP<50%治疗+25%移速+15%）/
     牺牲光环（HP>50%时30码内友军受伤5%转移给自己）。不做爆发技。 */
  hpal: {
    name: '奶骑', color: '#F48CBA', role: 'melee',
    stat: { hp: 1.10 },   // 神圣壁垒：板甲奶身份，30 专精唯一板甲奶比布皮奶硬一档
    active: { name: '圣盾术', cd: 40, dr: 1, drT: 5, cleanse: true, immune: true, desc: '解负面 + 免疫伤害 5 秒' },
    passive: [
      { key: 'holyBarrier', name: '神圣壁垒', desc: 'HP +10%，受击 +1 圣能（2 秒冷却，转移伤害同样触发）' },
      { key: 'zeal', name: '狂热圣光', heal: 0.25, spd: 0.15, at: 0.50, desc: 'HP <50% 时治疗 +25%、移速 +15%' },
      { key: 'sacrifice', name: '牺牲光环', val: 0.05, radius: 30 * YARD, floor: 0.15, desc: 'HP >50% 时，30 码内友军受到伤害的 5% 转移给自己' },
    ],
    skills: {
      /* 圣能：十字军打击 +1 / 震击 +1 / 受击 +1（神圣壁垒）；唯一出口：神光术耗 3 */
      resource: { name: '圣能', max: 3, start: 0, color: '#F48CBA', onHurt: 1, onHurtGap: 2 },
      attacks: [{ name: '十字军打击', dmg: 1.05, gain: 1, desc: '近战攒圣能——只有贴脸能放，攒能要冒挨打风险' }],
      /* 圣光闪现三态：pct 12% 是镜像定价（挂道标时目标+镜像等效 18%）；
         hp1 = 震击触发窗（圣光术，瞬发×1.5）；hp3 = 满能（神光术，瞬发×2 耗 3 能） */
      heal: { name: '圣光闪现', pct: 0.12, range: HEAL_RANGE, at: 0.80, cast: 1.5, selfAt: 0.55,
        hp1: { name: '圣光术', pctMul: 1.5 }, hp3: { name: '神光术', pctMul: 2, cost: 3 } },
      burst: { name: '神圣震击', cd: 7, dmg: 0.95, allyHeal: 0.14, allyRange: HEAL_RANGE, style: 'holy',
        swiftHeal: 8, beaconGrant: 6, desc: '治疗友军（该友军成为圣光道标 6 秒）或伤害敌人；释放后下一个圣光闪现瞬发且效果 +50%（圣光术）' },
      survival: { kind: 'dr', name: '圣盾术', handGlowSchool: 'holy', actionPose: 'spell', cd: 40, dr: 1, drT: 5, at: 0.45, cleanse: true, immune: true, desc: '解负面 + 免疫伤害 5 秒' },
      /* 神恩祝福：保护之手+圣疗术融合技 */
      support: { name: '神恩祝福', cd: 60, range: HEAL_RANGE, healPct: 0.30, dr: 0.30, drT: 4, allyAt: 0.50, selfAt: 0.40, desc: '给友军或自己回复 30% 血 + 减伤 30%/4 秒' },
      /* 忏悔：全沙盘第一个「受伤即醒」软控——瘫痪不断读条不算硬控递减，
         但被打瞬间清醒，落点最好在团队集火开始前 */
      interrupt: { kind: 'sleep', name: '忏悔', cd: 30, cc: 3, range: 30 * YARD, style: 'holy', desc: '30 码瘫痪 3 秒（软控：受到任何伤害立即解除）' },
    },
  },
  /* 惩戒骑：第三套资源模型 —— 3 点圣能。
     审判 +1 / 光明利刃 +2，神圣风暴花 3（唯一耗能口，无 CD 纯资源门槛）：
     收入速率 1/4 + 2/6 ≈ 0.58 能/s → 攒满 3 点约 5s 一发风暴，频率由收入门控。 */
  retpal: {
    name: '惩戒骑', color: '#E7A6C0', role: 'melee',
    hybrid: true,
    active: { name: '神罚天降', cd: 45, desc: '单体标记 8 秒延迟引爆' },
    stat: { hp: 1.08, atk: 1.00, spd: 1.00 },
    passive: [
      { key: 'sin', name: '定罪', val: 0.03, stacks: 3, dur: 8, judge: 0.25,
        desc: '命中使目标伤害 -3%/层（最多 -9%）；叠满=宣判，下一击 +25% 行刑后清层重计' },
      { key: 'martyr', name: '殉道之焰', val: 0.12, dr: 0.10, r: 10 * YARD, min: 2,
        desc: '身边 10 码 ≥2 敌：伤害 +12%、受伤 -10%（HP+8% 已并入 stat）' },
      { key: 'wrath', name: '复仇之怒', val: 0.30, dur: 3, cd: 6, range: 40, selfAt: 0.15,
        desc: '队友阵亡或自身单笔承伤 >15% HP：伤害 +30%×3s（6s 内限 1 次，40 码内）' },
    ],
    skills: {
      resource: { name: '圣能', max: 3, start: 0, color: '#F48CBA' },
      attacks: [
        { name: '审判', dmg: 0.85, gain: 1, healOnHit: 0.025, style: 'holy', cd: 4, range: 20 * YARD,
          slow: { mul: 0.80, dur: 4 },
          desc: '20 码远程攒 1 圣能 + 自愈 2.5%；命中挂公正审判（-20% 移速 4s，CD=时长减速无缝）' },
        { name: '光明利刃', dmg: 1.05, gain: 2, style: 'holy', cd: 6, range: 20 * YARD,
          aoe: 8 * YARD, aoeMax: 2, dot: 8, dotMul: 0.07,
          desc: '20 码远程攒 2 圣能：主目标 + 8 码内最近 2 敌（副目标 0.60），全部挂光明之火 0.07/s × 8s' },
        { name: '神圣风暴', actionPose: 'weapon', dmg: 1.60, cost: 3, style: 'holy',
          coneLen: 20 * YARD, coneDot: 0.958, solo: 0.75, markBonus: 0.25,
          desc: '耗 3 圣能（唯一耗能口，无 CD）：宽 12 × 长 20 码直线 1.60/目标；只中 1 人=圣光裁决 +0.75；神罚标记目标 +25%' },
      ],
      burst: { name: '神罚天降', kind: 'penance', actionPose: 'spell', cd: 45, markT: 8, tick: 0.10, style: 'holy',
        desc: '单体挂神罚标记 8s：0.10/s，风暴对其 +25%；到期引爆=期内对其全部伤害，10 码内敌人均摊' },
      tactical: { kind: 'fear', fearAll: true, name: '盲目圣光', cd: 30, fear: 2, range: 10 * YARD, aoe: 10 * YARD, style: 'holy',
        desc: '10 码内全部敌人致盲 2s（受击即醒，恐惧族软控）' },
      survival: { kind: 'blessing', name: '神圣庇佑', actionPose: 'spell', cd: 60, dr: 0.30, drT: 6, shield: 0.50, at: 0.45,
        desc: '6s 受伤 -30% + 50% HP 护盾；盾破/到期反炸=已吸收量，10 码内敌人均摊' },
    },
  },
  /* 防护骑：坦克。和防护战同构（挨打攒资源 → 护盾），圣能上限 3、
     复仇者之盾=远程沉默打断。默认配置级样板（2026-12-05 补齐）。 */
  ppal: {
    name: '防护骑', color: '#D9A66B', role: 'melee',
    stat: { hp: 1.15, atk: 0.68, spd: 1.00 },
    passive: [
      { key: 'pdr', name: '坚韧', val: 0.10, desc: '受伤 -10%' },
      { name: '正义之盾', desc: '圣能护盾（已计入圣佑术数值）' },
    ],
    skills: {
      resource: { name: '圣能', max: 3, start: 0, color: '#F48CBA', onHurt: 1, onHurtGap: 2 },
      attacks: [
        { name: '正义之锤', dmg: 0.70, gain: 1, aoe: 50, desc: '锤击范围目标并攒 1 圣能' },
        { name: '公正圣印', dmg: 0.95, gain: 1, healOnHit: 0.02, style: 'holy', desc: '圣印斩击并吸血 2%' },
      ],
      mitigate: { name: '圣佑术', cost: 3, shield: 0.15, shieldMax: 0.45, shieldT: 8, at: 0.80, atShield: 10,
        desc: '耗 3 圣能换 15% 生命护盾（上限 45%）' },
      survival: { kind: 'dr', name: '圣盾术', cd: 45, dr: 0.35, drT: 5, at: 0.50, style: 'holy',
        desc: '减伤 35% 持续 5 秒' },
      tactical: { kind: 'silence', name: '复仇者之盾', cd: 18, dmg: 0.85, range: 30 * YARD, silence: 2, style: 'holy',
        desc: '30 码投掷盾牌：伤害并沉默 2 秒（打断读条）' },
      taunt: { name: '嘲讽', cd: 8, range: 40, lock: 2.5, allyAt: 0.55, desc: '强制一名敌人打自己 2.5 秒' },
    },
  },
  /* 旧猎人模型：只留数据供老存档读取（LEGACY_CLASS.hunter → markhunter），不再上场。 */
  hunter: {
    name: '猎人', color: '#AAD372', role: 'ranged',
    stat: { hp: 0.94, atk: 1.06, spd: 1.00 },
    active: { name: '瞄准射击', fxSchool: 'physical', cd: 18, dmg: 2.30, desc: '超远高伤，优先打残血' },
    passive: [{ name: '鹰眼', desc: '视野 +20%，更早触发警报' }, { name: '处决', desc: '目标低于 35% 血时伤害 +25%' }],
    skills: {
      attacks: [
        { name: '奥术射击', actionPose: 'ranged', dmg: 1.15, style: 'arcane' },
        { name: '稳固射击', dmg: 0.85, style: 'arrow' },
      ],
      burst: { name: '瞄准射击', fxSchool: 'physical', cd: 18, dmg: 2.30, style: 'arcane' },
    },
  },
  /* 射击猎：远程平伤 + 标记增伤。处决/鹰眼沿用旧模型，补追踪（侦测潜行 +8 码）、
     猎人印记（全队对该目标 +8%）、逃脱（后跳 + 减速）、冰冻陷阱（放置型定身简化为定点定身）。 */
  /* 射击猎 v2 样板间（2026-12-05，评级战场锁甲第一热门 4.5%/全专精第 6）。
     评级身份 = 集火信号员 + 守点弹幕炮台：
     · 猎人印记是全队的集火信号灯——标给队友正在打的目标（AI 集火导向），
       全队对其伤害提升；这是评级战场「指挥喊转火」的技能化。
     · 多重射击守点弹幕：站桩在点上 cleave，占点图的远程输出形态。
     · 百发百中 = 爆发窗口：10 秒读条全瞬发 + 30% 伤害——评级集火
       「转火就打这一轮」的窗口制（不搞模板化大招，窗口内输出密度自定）。
     · 鹰眼/追踪 = 反潜预警：评级战场偷点/开旗的视觉情报位。
     老技能「奥术射击」（单体 filler）与「逃脱」（后跳）留档未编——
     6 键按评级特色取舍：印记/弹幕/窗口比单体补刀和自保位移更评级。 */
  markhunter: {
    name: '射击猎', color: '#B9D779', role: 'ranged',
    stat: { hp: 0.94, atk: 1.06, spd: 1.00 },
    passive: [
      { key: 'exec', name: '处决', at: 0.35, val: 0.15, desc: '目标低于 35% 血时伤害 +15%' },
      { key: 'vision', name: '鹰眼', val: 0.20, desc: '视野 +20%，更早触发警报' },
      { key: 'detect', name: '追踪', val: 8 * YARD, desc: '察觉潜行距离 +8 码' },
    ],
    skills: {
      resource: { name: '集中值', max: 100, start: 0, color: '#F4D35E' },
      attacks: [
        { name: '稳固射击', dmg: 0.75, cast: 1.2, gain: 25, style: 'arrow', actionPose: 'ranged',
          desc: '1.2 秒读条攒 25 集中值，基础填充弹' },
        { name: '多重射击', dmg: 0.80, cost: 25, aoe: 12 * YARD, multiCleave: true, aiReserve: 35, style: 'arrow', actionPose: 'ranged',
          desc: '耗 25 集中值，主目标 + 12 码内弹幕溅射（60%）——守点弹幕，站桩 cleave；AI 攒到 60 才放，别把瞄准重炮的资源吸干' },
        { name: '瞄准射击', dmg: 1.40, cost: 35, cast: 1.5, style: 'arcane', finish: true,
          desc: '1.5 秒读条重炮（超远射程），耗 35 集中值——站桩输出的主要伤害口' },
      ],
      burst: { name: '百发百中', handGlowSchool: 'arcane', actionPose: 'ranged', cd: 30, burstT: 6, burstMul: 1.10, trueshot: true,
        desc: '爆发窗口 6 秒：所有读条瞬发 + 全伤害 +20%——评级集火转火就打这一轮；窗口由战场时机自选，不锁目标' },
      tactical: { kind: 'root', name: '冰冻陷阱', actionPose: 'other', cd: 18, dmg: 0.30, root: 2.0, range: 20 * YARD, style: 'frost',
        desc: '20 码内定身 2 秒——守点控制 / 保护自己被贴脸' },
      support: { kind: 'mark', name: '猎人印记', cd: 16, dur: 8, dmgTaken: 0.12, range: 140,
        desc: '标记目标 8 秒，全队对其伤害 +12%——AI 集火导向（优先标队友正在打的目标），评级集火指挥的信号灯' },
    },
  },
  /* 生存猎：近战机动型（按 5.0 定位表归 melee，5.3 的「机动」是行为原型）。
     鱼叉把人拉近、蛛网自己定人、假死清仇恨让敌人改目标，脱战吃喝更稳。 */
  survhunter: {
    name: '生存猎', color: '#8FBC5A', role: 'melee',
    stat: { hp: 1.02, atk: 1.06, spd: 1.00 },
    fall: 0.7,   // 野外求生：跳落差伤害减轻
    pet: { name: '狩猎伙伴', hp: 60, dmg: 0.32, atkSpd: 2.2, keep: 26, recallAt: 0.30, respawn: 15 },
    passive: [
      { key: 'exec', name: '致命', at: 0.35, val: 0.15, desc: '目标低于 35% 血时伤害 +15%' },
      { key: 'vision', name: '鹰眼', val: 0.20, desc: '视野 +20%，更早触发警报' },
      { key: 'food', name: '野外求生', val: 0.25, desc: '脱战吃喝恢复量 +25%' },
    ],
    skills: {
      resource: { name: '集中值', max: 4, start: 2, color: '#F4D35E' },
      attacks: [
        { name: '野火炸弹', dmg: 0.70, gain: 1, aoe: 54, cd: 7, dot: 5, dotMul: 0.055, style: 'fire',
          desc: '爆炸并使范围内的敌人灼烧，回复 1 点集中值' },
        { name: '猫鼬撕咬', dmg: 1.20, cost: 2, mongoose: { duration: 8, bonus: 0.10, max: 3 },
          desc: '消耗 2 点集中值，连用可叠加撕咬伤害，首口可承接杀戮命令的强化' },
      ],
      burst: { name: '杀戮命令', summonModel: 'pet', actionPose: 'other', cd: 8, dmg: 0.95, hitGain: 2, petBite: true, needsPet: true,
        empowers: { skill: '猫鼬撕咬', bonus: 0.20, duration: 6 }, desc: '指挥宠物撕咬，回复 2 点集中值，并强化下一次猫鼬撕咬' },
      survival: { kind: 'feign', name: '假死', cd: 35, at: 0.55, dur: 1.5, desc: '清空仇恨 1.5 秒，敌人改打别人' },
      tactical: { kind: 'root', name: '蛛网', cd: 20, dmg: 0.30, root: 1.2, range: 20 * YARD, desc: '20 码内定身 1.2 秒' },
      mobility: { kind: 'pull', name: '鱼叉', cd: 14, at: 46, range: 120, pull: 90, dmg: 0.30, desc: '把 120 码内目标拉近 90' },
    },
  },
  /* 兽王猎：宠物是猎人的附属战斗单元，不独立跑完整性格 —— 跟随猎人的
     性格/目标，只做「跟随 / 攻击 / 残血召回 / 阵亡等待召唤」四态。
     集中值复用引擎 rage 字段；致死/标记/免控/受击破冻都复用现有钩子，
     不为它单独开大分支。 */
  bmhunter: {
    name: '兽王猎', color: '#D2A679', role: 'ranged',
    stat: { hp: 0.98, atk: 1.08, spd: 1.00 },
    // 宠物承担主要输出，倒刺射击提高其普通撕咬频率。
    pet: { name: '宠物', hp: 70, dmg: 0.60, atkSpd: 1.8, keep: 26,
      recallAt: 0.30, respawn: 15, color: '#D2A679' },
    passive: [
      { key: 'beastmaster', name: '野兽掌控', val: 0.25, retChance: 0.25, retGain: 6,
        desc: '宠物伤害 +25%；宠物攻击命中 25% 概率返还猎人 6 集中值' },
      { key: 'vision', name: '鹰眼', val: 0.20, desc: '视野 +20%，更早触发警报' },
      { key: 'detect', name: '追踪', val: 6 * YARD, desc: '察觉潜行距离 +6 码' },
    ],
    skills: {
      resource: { name: '集中值', max: 100, start: 0, color: '#F4D35E' },
      attacks: [
        { name: '眼镜蛇射击', dmg: 0.29, gain: 18, dot: 6, dotMul: 0.05,
          style: 'arrow', nearAvoid: true,
          desc: '瞬发攒 18 集中，挂 6 秒毒蛇钉刺；被贴脸时少放，优先拉开' },
        { name: '杀戮命令', summonModel: 'pet', actionPose: 'other', dmg: 0.98, cost: 35, cd: 8, petBite: true, needsPet: true,
          healCut: 0.30, healCutT: 6,
          desc: '消耗 35 集中，命令宠物撕咬并附加 30% 减疗 6 秒；宠物阵亡时不可用' },
        { name: '倒刺射击', dmg: 0.31, cd: 12, gain: 6, dot: 8, dotMul: 0.035, petHaste: { duration: 8, bonus: 0.30 },
          style: 'arrow', desc: '使目标流血，回复 6 集中值，并让宠物 8 秒内攻击速度提高 30%' },
      ],
      /* 狂野怒火：借现有 burstT/burstMul 做猎人+宠物增伤窗口；frenzy 字段
         让 stun/fear 在这一段失效（减速照常吃），杀戮命令免消耗。 */
      burst: { name: '狂野怒火', cd: 75, burstT: 12, burstMul: 1.25, frenzy: true, dmg: 0.30,
        desc: '12 秒猎人+宠物增伤 25%，免疫眩晕/恐惧，杀戮命令不消耗集中' },
      survival: { kind: 'healpet', name: '治疗宠物', summonModel: 'pet', cd: 20, heal: 0.30, at: 0.55,
        desc: '宠物血量偏低且周围安全时，给宠物回 30% 血' },
      tactical: { kind: 'intimidate', name: '胁迫', summonModel: 'pet', cd: 30, cc: 2, range: 20 * YARD,
        desc: '命令宠物攻击并眩晕目标 2 秒，抓单/断旗专用' },
    },
  },
  rogue: {
    name: '盗贼', color: '#FFF468', role: 'scout',
    stat: { hp: 0.92, atk: 1.10, spd: 1.00 },
    fall: 0.5,   // 轻身：跳落差伤害减半
    /* 潜行：真隐身。脱战 wait 秒后自动进入，移速 speed 倍；
       默认谁也看不见，只有贴到 detect（5 码）以内才有 seeRate 的几率被某个
       敌人「察觉」——察觉只是让那个人能锁他，并不会当场现形。
       真正破潜只有三种：自己出手、被任何伤害打中（含范围伤害）、
       开始吃喝或开旗。 */
    stealth: {
      speed: 0.78,
      detect: 5 * YARD,   // 15 个坐标：5 码内才有机会看见
      seeChance: 0.45,    // 每 0.5 秒判定一次，贴脸时的察觉概率
      seeMem: 2.5,        // 察觉后记住多久（秒）
      seeTick: 0.5,       // 判定间隔
      wait: 2.2,          // 脱战多久才潜得下去
    },
    active: { name: '冷血', cd: 20, dmg: 2.20, desc: '一次高强度爆发攻击' },
    passive: [
      { name: '潜行', desc: '脱战 2 秒后隐去身形，靠近敌人会被察觉' },
      { name: '疾跑', desc: '脱战移速 +25%' },
      { name: '背刺', desc: '背后攻击 +30%' },
      { name: '轻身', desc: '跳落差伤害减半' },
    ],
    skills: {
      attacks: [
        { name: '邪恶攻击', dmg: 1.05 },
        { name: '背刺', dmg: 1.15 },
      ],
      burst: { name: '冷血', cd: 20, dmg: 2.20 },
    },
  },
  /* 刺杀贼：评级里的团战位。不靠爆发，靠「进潜就能打」的平伤 +
     刀扇多线流血，波波稳定。单体偏弱、多目标才显威力。 */
  assassin: {
    name: '刺杀贼', color: '#D8D62C', role: 'scout',
    stat: { hp: 0.96, atk: 1.02, spd: 1.00 },
    fall: 0.5,
    stealth: {
      speed: 0.78, detect: 5 * YARD, seeChance: 0.45,
      seeMem: 2.5, seeTick: 0.5, wait: 2.2,
    },
    active: { name: '冷血', cd: 20, dmg: 1.60, desc: '一次中等爆发；刺杀主要靠平伤，不指望大招' },
    passive: [
      { key: 'dotboost', name: '毒药', val: 0.25, desc: '流血/毒药伤害 +25%' },
      { name: '轻身', desc: '跳落差伤害减半' },
    ],
    skills: {
      resource: { name: '连击点', max: 5, start: 0, color: '#FFF468' },
      attacks: [
        { name: '毁伤', dmg: 1.15, gain: 1 },
        { name: '毒伤引爆', dmg: 0.85, cost: 2, dot: 6, dotMul: 0.085, dotBurst: 0.5,
          desc: '消耗 2 个连击点，结清目标身上自己毒伤剩余量的一半引爆，再铺上新毒' },
        { name: '刀扇', dmg: 0.80, gain: 1, aoe: 60, dot: 4, dotMul: 0.055 },
      ],
      burst: { name: '冷血', cd: 20, dmg: 1.60 },
      survival: { kind: 'dr', name: '暗影斗篷', cd: 40, dr: 0.40, drT: 3, at: 0.42 },
      tactical: { kind: 'stun', name: '致盲', cd: 22, dmg: 0.30, blind: 1.5, range: 20 * YARD, stealthHold: true, desc: '致盲 1.5 秒，受击立刻解除' },
    },
  },
  /* 敏锐贼：评级里的外场单杀位。平伤低、爆发长，攒满连击点后
     暗影之舞开一轮 6 秒窗口倾泻；团战有奶就打不动，别往人堆里挤。 */
  subtlety: {
    name: '敏锐贼', color: '#E8D34A', role: 'scout',
    stat: { hp: 0.94, atk: 1.10, spd: 1.00 },
    fall: 0.5,
    stealth: {
      speed: 0.82, detect: 5 * YARD, seeChance: 0.45,
      seeMem: 2.5, seeTick: 0.5, wait: 2.0,
    },
    active: { name: '暗影之舞', cd: 25, burstT: 6, burstMul: 2.20, desc: '6 秒内伤害 ×2.2，攒满连击点再开' },
    passive: [
      { key: 'opening', name: '先手', val: 0.40, desc: '潜行未被察觉时的第一击 +40%' },
      { name: '轻身', desc: '跳落差伤害减半' },
    ],
    skills: {
      resource: { name: '连击点', max: 5, start: 0, color: '#FFF468' },
      attacks: [
        { name: '背刺', dmg: 0.95, gain: 1 },
        { name: '出血', dmg: 0.70, gain: 1, dot: 8, dotMul: 0.045 },
        { name: '刺骨', dmg: 1.45, cost: 3, desc: '消耗 3 个连击点，对单个目标造成伤害' },
      ],
      /* 暗影之舞：无 dmg 字段，靠 burstT/burstMul 给自己开增伤窗口。
         CD 25s / 窗口 6s ≈ 24% 覆盖率，不能常驻。 */
      burst: { name: '暗影之舞', cd: 25, burstT: 6, burstMul: 2.20, aiResource: 3,
        desc: '6 秒内提高伤害，可留到连击点足够时接刺骨' },
      survival: { kind: 'dr', name: '消失', cd: 35, vanish: true, dr: 0.30, drT: 2, at: 0.30 },
      tactical: { kind: 'stun', name: '偷袭', cd: 20, dmg: 0.45, cc: 1.2, range: 20 * YARD, stealthHold: true,
        desc: '眩晕目标 1.2 秒，可用来打断读条或为刺骨创造窗口' },
    },
  },
  /* 狂徒：正脸流氓。军刀猛击正脸输出、手枪射击远程攒点，命运骨骰开运窗。
     潜行/轻身沿用盗贼模板。默认配置级样板（2026-12-05 补齐）。 */
  outlaw: {
    name: '狂徒', color: '#F5C242', role: 'scout',
    stat: { hp: 0.94, atk: 1.06, spd: 1.00 },
    fall: 0.5,
    stealth: {
      speed: 0.78, detect: 5 * YARD, seeChance: 0.45,
      seeMem: 2.5, seeTick: 0.5, wait: 2.2,
    },
    passive: [
      { name: '潜行', desc: '脱战 2 秒后隐去身形，靠近敌人会被察觉' },
      { name: '轻身', desc: '跳落差伤害减半' },
    ],
    skills: {
      resource: { name: '连击点', max: 5, start: 0, color: '#FFF468' },
      attacks: [
        { name: '军刀猛击', dmg: 1.00, gain: 1 },
        { name: '手枪射击', dmg: 0.80, gain: 1, range: 20 * YARD, desc: '远程攒 1 连击点' },
      ],
      burst: { name: '命运骨骰', cd: 30, burstT: 6, burstMul: 1.25, aiResource: 3,
        desc: '掷骰开运：6 秒内伤害 +25%，攒够连击点再开窗' },
      tactical: { kind: 'stun', name: '致盲', cd: 22, dmg: 0.30, blind: 1.5, range: 20 * YARD, stealthHold: true,
        desc: '致盲 1.5 秒，受击立刻解除' },
      survival: { kind: 'dr', name: '闪避', cd: 35, dr: 0.35, drT: 3, at: 0.45,
        desc: '3 秒减伤 35%' },
      mobility: { kind: 'haste', name: '疾跑', cd: 18, groupHaste: 0.30, hasteT: 4,
        desc: '自身加速 30% / 4 秒' },
    },
  },
  /* 旧牧师模型：只留数据供老存档读取（LEGACY_CLASS.priest → discpriest），不再上场。 */
  priest: {
    name: '牧师', color: '#FFFFFF', role: 'ranged',
    stat: { hp: 1.00, atk: 0.95, spd: 1.00 },
    active: { name: '神圣新星', cd: 18, dmg: 1.20, aoe: 100, desc: '范围伤害并小治疗附近友军' },
    passive: [{ name: '真言', desc: '附近友军受伤 -10%' }, { name: '虔诚', desc: '自身开旗速度 +15%' }],
    skills: {
      attacks: [{ name: '暗言术：痛', dmg: 0.55, dot: 6, dotMul: 0.075, style: 'shadow', cast: 1.5 }],
      heal: { name: '快速治疗', pct: 0.32, range: HEAL_RANGE, at: 0.82, cast: 2, selfAt: 0.60 },
      burst: { name: '神圣新星', cd: 18, dmg: 1.20, aoe: 100, selfHeal: 0.10, style: 'holy', cast: 2 },
    },
  },
  /* 戒律牧：伤害驱动型治疗（Midnight S1 PvP S 级）。靠救赎把伤害转成治疗，
     同一组按钮既奶又打。直接治疗刻意压低（≈8 hp/s），缺口靠救赎补 —— 必须打伤害
     才奶得满，这是职业特色。真言术：盾=护盾+救赎续时，痛苦压制=队友单保。 */
  discpriest: {
    name: '戒律牧', color: '#E8E8F0', role: 'ranged',
    stat: { hp: 1.00, atk: 0.95, spd: 1.00 },
    passive: [
      { key: 'atonement', name: '救赎', val: 0.20, dur: 15, max: 3, desc: '给队友挂救赎，造成伤害的 20% 转给带标记的队友（最多 3 人）' },
      { key: 'pdr', name: '真言', val: 0.10, desc: '自身受到伤害 -10%' },
    ],
    skills: {
      attacks: [
        { name: '惩击', dmg: 0.85, style: 'holy', cast: 1.5 },
      ],
      // 直接治疗效率低于纯治疗（旧牧师 32%/2s≈11.5），这里 16%/1.5s≈8.1；缺口靠救赎
      heal: { name: '快速治疗', pct: 0.16, range: HEAL_RANGE, at: 0.82, cast: 1.5, selfAt: 0.60 },
      burst: { name: '苦修', cd: 18, dmg: 1.20, style: 'holy', cast: 1.5 },
      // 痛苦压制：给 40 码内最危险队友 50% 减伤 6 秒（复用 support 槽的 dr 分支）
      support: { kind: 'shield', name: '真言术：盾', cd: 12, shield: 0.15, shieldT: 8, range: HEAL_RANGE, allyAt: 0.92, selfAt: 0.55, desc: '队友护盾 15% 生命，并给其续上救赎标记' },
      survival: { kind: 'guard', name: '痛苦压制', cd: 40, at: 0.70, dr: 0.50, drT: 6, range: HEAL_RANGE, allyAt: 0.55, selfAt: 0.40, desc: '最危险队友减伤 50%/6s，自己也能用' },
      tactical: { kind: 'fear', name: '心灵尖啸', cd: 22, dmg: 0.30, cc: 1.3, aoe: 120, range: 120, style: 'shadow', desc: '范围恐惧 1.3 秒' },
    },
  },
  /* 暗牧：远程 DoT 职业。精神鞭笞带短 DoT、暗言术：痛挂长 DoT， dotboost 放大两跳。
     消散=自锁减伤（4 秒不能动，换 40% 减伤），沉默专挑会施法的人。 */
  shadowpriest: {
    name: '暗牧', color: '#8A2BE2', role: 'ranged',
    stat: { hp: 0.98, atk: 1.00, spd: 1.00 },
    passive: [
      { key: 'dotboost', name: '暗影亲和', val: 0.15, desc: '所有 DoT 伤害 +15%' },
      { key: 'leech', name: '吸血鬼之触', val: 0.10, desc: '造成伤害的 10% 回自身生命' },
    ],
    skills: {
      resource: { name: '狂乱', max: 5, start: 0, color: '#bb80ef' },
      attacks: [
        { name: '精神鞭笞', dmg: 0.92, gain: 1, dot: 2, dotMul: 0.07, style: 'shadow', cast: 2,
          slow: { mul: 0.50, dur: 2 }, desc: '读条鞭笞，命中减速 50% 持续 2 秒' },
        { name: '暗言术：痛', dmg: 0.85, dot: 6, dotMul: 0.085, dotPriority: true, style: 'shadow', cast: 1.5 },
        { name: '噬灵疫病', dmg: 0.78, cost: 4, dot: 6, dotMul: 0.13, style: 'shadow',
          desc: '消耗 4 点狂乱，释放一轮暗影持续伤害' },
      ],
      burst: { name: '心灵震爆', cd: 18, dmg: 1.80, gain: 2, style: 'shadow', cast: 1.5 },
      // 消散：低血时开，减伤 40%/4s 但完全不能行动（沉睡式自锁）
      survival: { kind: 'dissolve', name: '消散', handGlowSchool: 'shadow', actionPose: 'spell', cd: 40, at: 0.32, dr: 0.40, drT: 4, desc: '减伤 40%/4s，期间无法行动' },
      tactical: { kind: 'silence', name: '沉默', handGlowSchool: 'shadow', actionPose: 'spell', cd: 22, silence: 2, range: 130, desc: '让目标 2 秒无法施法' },
    },
  },
  /* 神牧：正统治疗。直接治疗效率高于戒律牧（不用靠救赎打伤害补奶），
     圣言术：回=治疗+群回双出口，真言术：盾护队友。默认配置级样板（2026-12-05 补齐）。 */
  hpriest: {
    name: '神牧', color: '#F0E6C8', role: 'ranged',
    hybrid: true,
    stat: { hp: 0.98, atk: 0.92, spd: 1.00 },
    passive: [
      { key: 'healTaken', name: '救赎恩泽', val: 0.05, desc: '受到的治疗 +5%' },
      { name: '神圣专注', desc: '读条更稳（伤害打断概率降低）' },
    ],
    skills: {
      attacks: [{ name: '惩击', dmg: 0.85, style: 'holy', cast: 1.5 }],
      heal: { name: '治疗术', pct: 0.20, range: HEAL_RANGE, at: 0.82, cast: 1.5, selfAt: 0.60,
        desc: '读条治疗，直接奶量高于戒律牧' },
      burst: { name: '圣言术：回', cd: 25, dmg: 0.55, allyHeal: 0.12, allyRange: HEAL_RANGE, style: 'holy', cast: 1.5,
        desc: '伤害敌人或治疗友军（12% 生命），可攻可奶' },
      survival: { kind: 'dr', name: '信仰守护', cd: 40, dr: 0.35, drT: 4, at: 0.45,
        desc: '4 秒减伤 35%' },
      tactical: { kind: 'silence', name: '圣言术：静', cd: 30, silence: 2, range: 130, style: 'holy',
        desc: '让目标 2 秒无法施法' },
      support: { kind: 'shield', name: '真言术：盾', cd: 12, shield: 0.15, shieldT: 8, range: HEAL_RANGE, allyAt: 0.92, selfAt: 0.55,
        desc: '给队友套 15% 生命护盾' },
    },
  },
  /* 旧萨满模型：只留数据供老存档读取（LEGACY_CLASS.shaman → rstsham），不再上场。 */
  shaman: {
    name: '萨满', color: '#0070DE', role: 'melee',
    stat: { hp: 0.96, atk: 1.00, spd: 1.00 },
    active: { name: '地震术', fxSchool: 'earth', cd: 18, dmg: 1.30, aoe: 80, desc: '范围伤害并打断开旗' },
    passive: [{ name: '潮汐', desc: '涉水减速减半' }, { name: '元素余韵', desc: '出水后 4 秒伤害 +20%' }],
    skills: {
      attacks: [{ name: '闪电箭', dmg: 1.05, style: 'bolt', cast: 1.5 }],
      heal: { name: '治疗链', fxSchool: 'water', pct: 0.24, targets: 3, falloff: 0.5, jump: 12.5 * YARD, range: HEAL_RANGE, at: 0.80, cast: 2, selfAt: 0.60 },
      burst: { name: '地震术', fxSchool: 'earth', cd: 18, dmg: 1.30, aoe: 80, breakCap: true, style: 'bolt', cast: 1.5 },
    },
  },
  /* 恢复萨：治疗链和激流维持血线，治疗之泉周期单抬，灵魂链接均摊队友血量。
     用风剪打断读条，化为幽魂之狼转场。 */
  rstsham: {
    name: '恢复萨', color: '#3BABF0', role: 'melee', hybrid: true,
    stat: { hp: 0.98, atk: 0.92, spd: 1.00 },
    passive: [
      { key: 'healTaken', name: '先祖活力', val: 0.06, desc: '受到的治疗 +6%' },
      { key: 'castGuard', name: '潮汐', cd: 20, desc: '每 20 秒一次，读条不被打断' },
    ],
    skills: {
      heal: { name: '治疗链', fxSchool: 'water', pct: 0.17, targets: 3, falloff: 0.5, jump: 12.5 * YARD, range: HEAL_RANGE, at: 0.80, cast: 2, selfAt: 0.60,
        hotCombo: { key: 'riptide', bonus: 0.22 }, desc: '从第一名友军向附近队友弹跳。第一目标带有自己的激流时，整条治疗链增强' },
      burst: { name: '灵魂链接图腾', handGlowSchool: 'nature', cd: 40, totem: { kind: 'link', name: '灵魂链接', hp: 55, dur: 6, effect: 'aura', val: 0.15, link: true, tick: 1, r: 100 } },
      tactical: { kind: 'kick', name: '风剪', cd: 12, dmg: 0.20, range: 20 * YARD, style: 'storm', desc: '打断读条并锁系 2 秒' },
      support: { kind: 'riptide', name: '激流', fxSchool: 'water', cd: 8, pct: 0.10, hot: { key: 'riptide', dur: 12, tick: 3, total: 0.10, perCaster: true }, range: HEAL_RANGE, allyAt: 0.90, selfAt: 0.60, desc: '瞬发治疗 + 12 秒持续' },
      mobility: { kind: 'haste', name: '幽魂之狼', visualForm: 'wolf', cd: 14, groupHaste: 0.30, hasteT: 4, desc: '自身加速 30% / 4 秒' },
      springTotem: { kind: 'spring', name: '治疗之泉图腾', cd: 20, totem: { kind: 'spring', name: '治疗之泉', hp: 40, dur: 20, effect: 'heal', val: 0.06, tick: 2, r: 90 } },
    },
  },
  /* 元素萨（elsham）：远程炮台，漩涡资源「攒满 5 点换一发大闪电链」。
     烈焰震击瞬发挂长 DoT（6 秒 CD），漩涡满了打闪电链；招牌图腾是火元素（周期自动攻击），
     熔岩爆裂追加烈焰震击伤害，雷霆风暴提供近身击退。 */
  elsham: {
    name: '元素萨', color: '#2E9BE6', role: 'ranged',
    stat: { hp: 0.90, atk: 1.10, spd: 1.00 },
    passive: [
      { key: 'dotboost', name: '烈焰蔓延', val: 0.15, desc: 'DoT 伤害 +15%' },
      { key: 'castBonus', name: '元素余韵', val: 0.10, desc: '读条伤害 +10%' },
    ],
    skills: {
      resource: { name: '漩涡', max: 5, start: 0, color: '#2E9BE6' },
      attacks: [
        { name: '闪电箭', dmg: 1.00, gain: 1, style: 'bolt', cast: 1.5 },
        { name: '烈焰震击', dmg: 0.55, gain: 1, dot: 18, dotMul: 0.045, style: 'fire', cd: 6, dotPriority: true },
        { name: '熔岩爆裂', dmg: 1.20, gain: 1, cast: 1.5, cd: 9, style: 'fire', dotBonusName: '烈焰震击', dotDmgBonus: 0.35,
          desc: '对带有自身烈焰震击的目标造成额外伤害' },
        { name: '闪电链', dmg: 1.90, cost: 5, style: 'bolt', aoe: 60, chain: true },
      ],
      burst: { name: '火元素图腾', handGlowSchool: 'fire', cd: 20, totem: { kind: 'fireele', name: '火元素', hp: 45, dur: 12, effect: 'damage', val: 0.55, tick: 2, r: 130,
        attack: { name: '火焰箭', school: 'fire', projectileSpeed: 170 } } },
      support: { kind: 'stormburst', name: '雷霆风暴', fxSchool: 'lightning', cd: 30, r: 10 * YARD, knock: 48, slow: 4, slowMul: 0.50, desc: '以自身为圆心击退敌人并减速 50%/4s' },
    },
  },
  /* 增强萨（ensham）：近战爆发，风怒「每 3 次出手必追加一发」是确定性触发
     （区别于游侠的随机追加），漩涡满了打瞬发闪电箭。野性狼魂周期攻击，
     冰霜震击负责定身。 */
  ensham: {
    name: '增强萨', color: '#1E7FC4', role: 'melee',
    stat: { hp: 1.00, atk: 1.04, spd: 1.00 },
    passive: [
      { key: 'windfury', name: '风怒武器', every: 3, mul: 0.60, desc: '每 3 次出手追加一发 0.6 倍攻击' },
      { key: 'castBonus', name: '元素武器', val: 0.08, desc: '元素伤害 +8%' },
    ],
    skills: {
      resource: { name: '漩涡', max: 5, start: 0, color: '#1E7FC4' },
      attacks: [
        { name: '风暴打击', actionPose: 'weapon', dmg: 1.05, gain: 1, mark: 0.08, markT: 8, style: 'storm' },
        { name: '熔岩猛击', actionPose: 'weapon', dmg: 0.95, gain: 1, style: 'fire' },
        { name: '闪电箭', dmg: 1.30, cost: 5, style: 'bolt' },
      ],
      burst: { name: '野性狼魂', handGlowSchool: 'nature', cd: 20, totem: { kind: 'wolves', name: '野性狼魂', hp: 50, dur: 12, effect: 'damage', val: 0.40, tick: 1.5, r: 100,
        attack: { name: '狼魂扑咬', school: 'physical', count: 2, speed: 190, range: 37 } } },
      tactical: { kind: 'root', name: '冰霜震击', cd: 20, dmg: 0.30, root: 1.5, range: 20 * YARD, style: 'frost', desc: '定身 1.5 秒' },
      survival: { kind: 'dr', name: '萨满之怒', handGlowSchool: 'lightning', actionPose: 'spell', cd: 40, dr: 0.30, drT: 6, at: 0.45, leech: 0.30, desc: '减伤 30% + 吸血 30% / 6 秒' },
    },
  },
  mage: {
    name: '法师', color: '#3FC7EB', role: 'ranged',
    stat: { hp: 0.88, atk: 1.12, spd: 1.00 },
    active: { name: '炎爆术', cd: 18, dmg: 1.90, aoe: 60, desc: '高伤并小范围溅射' },
    passive: [{ name: '奥术智慧', desc: '增益效果 +25%' }, { name: '闪现', desc: '首次低于 25% 血时后撤' }],
    skills: {
      attacks: [
        { name: '寒冰箭', dmg: 1.05, slow: 2, style: 'frost', cast: 2 },
        { name: '火球术', dmg: 1.12, style: 'fire', cast: 2 },
      ],
      burst: { name: '炎爆术', cd: 18, dmg: 1.90, aoe: 60, style: 'fire', cast: 2.5 },
    },
  },
  warlock: {
    name: '术士', color: '#8788EE', role: 'ranged',
    stat: { hp: 0.94, atk: 1.05, spd: 1.00 },
    active: { name: '召唤地狱火', fxSchool: 'fire', cd: 25, dmg: 1.60, aoe: 90, desc: '范围压制' },
    passive: [{ name: '吸取生命', desc: '造成伤害时回血 15%' }, { name: '黑暗契约', desc: '血越低伤害越高，最多 +20%' }],
    skills: {
      attacks: [
        { name: '暗影箭', dmg: 1.15, style: 'shadow', cast: 2 },
        { name: '痛苦无常', dmg: 0.40, dot: 6, dotMul: 0.10, style: 'shadow', cast: 1.5 },
      ],
      burst: { name: '召唤地狱火', fxSchool: 'fire', cd: 25, dmg: 1.60, aoe: 90, style: 'shadow', cast: 2.5 },
    },
  },
  monk: {
    name: '武僧', color: '#00FF98', role: 'melee',
    stat: { hp: 0.98, atk: 1.00, spd: 1.00 },
    active: { name: '神鹤引项踢', cd: 18, dmg: 1.40, aoe: 80, desc: '范围伤害并短时闪避' },
    passive: [{ name: '轻盈', desc: '坡道/涉水移速 +15%' }, { name: '真气', desc: '脱战回血 +20%' }],
    skills: {
      attacks: [{ name: '虎掌', dmg: 1.05 }],
      // 真气波原本没有读条、又跟着普攻间隔出手（0.95 秒一口 20%），单挑等于无敌；
      // 现在按技能自带 cd 走 1.8 秒，仍然瞬发、仍然不占自愈冷却
      // 真气波：20% × 106 血 / 1.8 秒自带间隔 ≈ 11.0 hp/s
      heal: { name: '真气波', handGlowSchool: 'nature', pct: 0.20, range: HEAL_RANGE, at: 0.78, cd: 1.8, selfAt: 0.50 },
      burst: { name: '神鹤引项踢', cd: 18, dmg: 1.40, aoe: 80, dodgeT: 3 },
    },
  },
  /* 踏风武僧：拳谱连招专精。真气 5 上限、开局 2，三式收支闭合（+2/+1/−3 = 0）。
     特色不在攒耗，而在「顺序本身决定伤害」：form.step 声明出招顺序，
     连对时第三式 +30% 且 aoe，断谱（被控/换目标/超时）只出 50% 基础伤害。
     风火雷电的 cloneT 是分身追击、业报之触的 karmaT 是延期反弹，都是新机制。 */
  wwmonk: {
    name: '踏风僧', color: '#00FF98', role: 'melee',
    stat: { hp: 0.96, atk: 1.04, spd: 1.00 },
    passive: [
      { key: 'food', name: '真气', val: 0.20, desc: '脱战吃喝恢复 +20%' },
      { key: 'formmaster', name: '拳谱大师', val: 0.03, desc: '拳谱连招每层 +3%，最多 15%' },
      { key: 'fall', name: '轻盈', val: 0.5, desc: '跳落差伤害减半' },
    ],
    skills: {
      resource: { name: '真气', max: 5, start: 2, color: '#00FF98' },
      /* 拳谱：step 是出招顺序索引，gap 是两招之间的最大间隔（秒）。
         AI 选招时按 form.step 走，断谱重置到 0。 */
      form: { order: ['猛虎掌', '幻灭踢', '旭日东升踢'], gap: 2, bonus: 0.30, breakMul: 0.50 },
      attacks: [
        { name: '猛虎掌', dmg: 0.75, gain: 2 },
        { name: '幻灭踢', dmg: 0.95, gain: 1 },
        { name: '旭日东升踢', dmg: 1.30, cost: 3, aoe: 50 },
      ],
      burst: { name: '风火雷电', summonModel: 'clones', handGlowSchool: 'nature', actionPose: 'spell', cd: 20, dmg: 1.00, cloneT: 8, cloneMul: 0.30,
        desc: '召唤两名分身，在 8 秒内追击本体命中的目标' },
      survival: { kind: 'karma', name: '业报之触', cd: 40, at: 0.45,
        karmaKeep: 0.50, karmaT: 6, karmaBack: 0.80, range: 15 * YARD,
        desc: '6 秒内受伤 50% 入池、自己只承 50%；到期把池子 80% 弹给周围敌人' },
      mobility: { kind: 'charge', name: '翔龙在天', cd: 10, dash: 90, at: 58,
        desc: '向目标飞掠 90 码（沿地面，不穿水不跨层）' },
    },
  },
  /* 织雾武僧：治疗端两大特色——雾标记放大后续治疗（和戒律牧「伤害转治疗」相反），
     以及旭日东升踢延长队友身上所有雾的持续时间。禅院古训让打拳也给带雾队友回血，
     所以织雾必须打伤害才奶得满，但奶法完全不同于戒律牧。 */
  mwmonk: {
    name: '织雾僧', color: '#7DE8B8', role: 'melee',
    stat: { hp: 0.98, atk: 0.90, spd: 1.00 },
    passive: [
      { key: 'food', name: '真气', val: 0.20, desc: '脱战吃喝恢复 +20%' },
      { key: 'mister', name: '迷雾之赐', val: 0.10, desc: '所有治疗量 +10%（已计入技能系数）' },
      { key: 'fall', name: '轻盈', val: 0.5, desc: '跳落差伤害减半' },
    ],
    skills: {
      attacks: [
        { name: '虎掌', dmg: 0.85, mistHeal: 0.06 },
        { name: '幻灭踢', dmg: 0.90, mistHeal: 0.06 },
      ],
      /* 复苏之雾：瞬发挂雾 15 秒，之后对该目标的治疗 +35%，最多同时 3 人。
         基础治疗刻意压到 6 hp/s（含迷雾之赐 6.6），缺口靠禅院古训打拳补。 */
      heal: { name: '复苏之雾', handGlowSchool: 'nature', pct: 0.11, cd: 1.8, range: HEAL_RANGE, at: 0.82, selfAt: 0.50,
        mist: { dur: 15, mul: 0.35, max: 3 }, desc: '瞬发挂雾，治疗该目标 +35%' },
      burst: { name: '旭日东升踢', cd: 18, dmg: 1.20, extendMist: 6,
        desc: '所有队友身上的雾 +6 秒，并各触发一次治疗' },
      survival: { kind: 'revival', name: '还魂术', cd: 40, at: 0.62,
        groupHeal: 0.12, healRange: 100, dispel: true,
        desc: '群疗 12% 并解除全队控制（眩晕/定身/沉默/减速）' },
      support: { kind: 'tea', name: '雷光聚神茶', cd: 15, teaT: 8, teaMul: 1.50,
        desc: '下一次治疗瞬发且治疗量 ×1.5' },
    },
  },
  /* 酒仙：坦克。和防护战同构（挨打攒怒 → 护盾），醉酿击/火焰之息双攒怒口，
     扫堂腿团控。默认配置级样板（2026-12-05 补齐）。 */
  bmonk: {
    name: '酒仙', color: '#2FA36B', role: 'melee',
    stat: { hp: 1.16, atk: 0.68, spd: 1.00 },
    passive: [
      { key: 'pdr', name: '醉拳', val: 0.10, desc: '受伤 -10%' },
      { name: '飘渺步', desc: '攻击有几率被闪避' },
    ],
    skills: {
      resource: { name: '怒气', max: 100, start: 30, color: '#2FA36B', onHurt: 3, onHurtGap: 0.6 },
      attacks: [
        { name: '醉酿击', dmg: 0.72, gain: 6, aoe: 55, slow: 1.5, desc: '掷酒壶范围伤害并减速' },
        { name: '火焰之息', dmg: 0.85, gain: 6, aoe: 45, cd: 6, style: 'fire', desc: '喷吐烈焰攒怒' },
      ],
      mitigate: { name: '壮胆酒', cost: 45, shield: 0.13, shieldMax: 0.40, shieldT: 8, at: 0.80, atShield: 10,
        desc: '耗 45 怒换 13% 生命护盾（上限 40%）' },
      survival: { kind: 'dr', name: '飘渺酒', cd: 25, dr: 0.22, drT: 5, at: 0.65,
        desc: '5 秒减伤 22%' },
      tactical: { kind: 'stun', name: '扫堂腿', actionPose: 'weapon', cd: 22, dmg: 0.50, cc: 1.3, aoe: 70, range: 70, style: 'storm',
        desc: '范围眩晕 1.3 秒' },
      taunt: { name: '嘲讽', cd: 8, range: 40, lock: 2.5, allyAt: 0.55, desc: '强制一名敌人打自己 2.5 秒' },
    },
  },
  druid: {
    name: '德鲁伊', color: '#FF7C0A', role: 'melee',
    stat: { hp: 1.02, atk: 0.98, spd: 1.00 },
    fall: 0.5,   // 野性轻盈：跳落差伤害减半
    active: { name: '熊形态', cd: 20, dr: 0.60, drT: 8, taunt: 120, desc: '8 秒减伤并嘲讽附近敌人' },
    passive: [{ name: '旅行姿态', desc: '非战斗移速 +20%' }, { name: '自然愈合', desc: '脱战回血 +40%' }, { name: '野性轻盈', desc: '跳落差伤害减半' }],
    skills: {
      attacks: [{ name: '月火术', dmg: 0.55, dot: 8, dotMul: 0.056, style: 'arcane', cast: 1.5 }],
      // 愈合：立即 14%，再挂 5 秒 HoT 共 8%（≈ 11.2 hp/s；HoT 只在不重叠时补，不刷新）
      heal: { name: '愈合', handGlowSchool: 'nature', pct: 0.14, hot: { dur: 5, total: 0.08 }, range: HEAL_RANGE, at: 0.80, cast: 1.5, selfAt: 0.55 },
      burst: { name: '熊形态', cd: 20, dr: 0.60, drT: 8, taunt: 120 },
    },
  },
  /* ---------- 德鲁伊四形态：旧 druid 只留存档映射（→ rdruid），不再上场 ---------- */
  /* 守护德：坦克。和防战的差异是「靠狂暴回复回血」而不是「挨打攒盾」，
     外加 8 秒 CD 的嘲讽。atk 0.67 介于防战 0.70 与血DK 0.63 之间。 */
  /* 守护德：真实熊德靠「挨打/平砍攒怒 → 花怒叠铁鬃护甲」站着不倒。
     这里把护甲翻译成可叠加减伤：每花 40 怒叠一层 8% 减伤，每层独立计时
     8 秒；怒气来自平砍和挨打（onHurt），所以越被围越硬 —— 这正是坦克该有的样子。
     原来的「40% 减伤 / 40 秒 CD」铁鬃已移除，避免两套减伤并存。 */
  gdruid: {
    name: '守护德', color: '#FF7C0A', role: 'melee',
    stat: { hp: 1.18, atk: 0.67, spd: 1.00 },
    /* 形态流转（战歌扛旗之王的原版流程，全部自动切换不加技能槽）：
       ① 豹形态潜行摸旗（峡谷限定潜行，弱于野德）；
       ② 拾旗瞬间豹疾奔 +50% 移速 4 秒，把旗运出敌营；
       ③ 甩开追兵（敌人不在警戒圈）自动切旅行形态 +40% 长途巡航；
       ④ 被围殴（贴脸/接战）退回熊形态硬抗 + 狂暴回复回血。 */
    stealth: {
      speed: 0.92, detect: 4 * YARD, seeChance: 0.5,
      seeMem: 2, seeTick: 0.6, wait: 2.0,
      maps: ['canyon'],   // 峡谷限定：占点图不改变已调平的分工
    },
    active: { name: '狂暴回复', cd: 22, selfHeal: 0.20, dr: 0.20, drT: 5, desc: '回 20% 生命并减伤 20% 持续 5 秒' },
    passive: [
      { key: 'pdr', name: '厚皮', val: 0.10, desc: '受伤 -10%' },
      { key: 'formFlow', name: '形态流转', dashMul: 0.5, dashDur: 4,
        desc: '峡谷中豹形态潜行摸旗；拾旗后豹疾奔 +50% 移速 4 秒脱困；甩开追兵切旅行形态运旗；被围殴退回熊形态' },
      { key: 'travel', name: '旅行形态', val: 0.40, desc: '脱战移速 +40%，扛旗可用（敌人贴脸自动退回熊形态）' },
      { name: '熊皮', desc: '最大生命 +18%（已计入基础值）' },
    ],
    skills: {
      resource: { name: '怒气', max: 100, start: 30, onHurt: 5, onHurtGap: 0.55, color: '#FF7C0A' },
      attacks: [
        { name: '裂伤', dmg: 0.95, gain: 8 },
        { name: '痛击', dmg: 0.75, gain: 8, aoe: 60, slow: 1.0 },  // gain 对齐裂伤，单体也轮转得到（保留减速覆盖）
      ],
      burst: { name: '狂暴回复', cd: 22, selfHeal: 0.20, dr: 0.20, drT: 5 },
      fur: { name: '铁鬃', cost: 40, dr: 0.08, dur: 8, maxStack: 6, desc: '花 40 怒叠一层 8% 减伤，持续 8 秒，最多 6 层' },
      support: { kind: 'roar', name: '狂奔怒吼', cd: 18, groupHaste: 0.30, hasteT: 4, desc: '附近友军移速 +30% 持续 4 秒' },
      taunt: { name: '嘲讽', cd: 8, range: 40, lock: 2.5, allyAt: 0.55, desc: '强制一名敌人打自己 2.5 秒' },
    },
  },
  /* 野性德：撕碎攒连击点，撕扯铺流血，凶猛撕咬在流血期间获得加成。
     猛虎之怒加快连击点循环，疾奔帮助转火。 */
  fdruid: {
    name: '野性德', color: '#FF9A2E', role: 'melee',
    stat: { hp: 1.02, atk: 1.05, spd: 1.00 },
    fall: 0.5,   // 野性轻盈：跳落差伤害减半
    stealth: {
      speed: 0.88, detect: 5 * YARD, seeChance: 0.45,
      seeMem: 2.5, seeTick: 0.5, wait: 2.0,
    },
    active: { name: '猛虎之怒', cd: 18, burstT: 8, burstMul: 1.40, desc: '8 秒内伤害 +40%，期间撕碎每击 +3 星' },
    passive: [
      { key: 'opening', name: '背刺', val: 0.10, desc: '潜行未被察觉时第一击 +10%' },
      { key: 'dotboost', name: '撕裂', val: 0.20, desc: '流血/毒药伤害 +20%' },
      { name: '猫形态', desc: '潜行移速 +12%（已计入 stealth.speed）' },
      { name: '野性轻盈', desc: '跳落差伤害减半' },
    ],
    skills: {
      resource: { name: '连击点', max: 5, start: 0, color: '#FFF468' },
      attacks: [
        { name: '撕碎', dmg: 1.00, gain: 1, stealthMul: 1.5, burstGain: 3,
          desc: '单体伤害并攒 1 星；潜行中释放伤害 ×1.5；猛虎之怒期间每击 +3 星' },
        { name: '撕扯', dmg: 0.45, cost: 3, dot: 8, dotMul: 0.095, dotPriority: true,
          desc: '消耗 3 个连击点，施加持续流血' },
        { name: '凶猛撕咬', dmg: 1.15, cost: 3, dotBonusName: '撕扯', dotDmgBonus: 0.38,
          desc: '消耗 3 个连击点，对带有自身撕扯的目标造成额外伤害' },
      ],
      burst: { name: '猛虎之怒', cd: 18, burstT: 8, burstMul: 1.40,
        desc: '8 秒内伤害 +40%，期间撕碎每击 +3 星' },
      survival: { kind: 'dr', name: '生存本能', cd: 40, dr: 0.40, drT: 4, at: 0.45, desc: '减伤 40% 持续 4 秒' },
      mobility: { kind: 'haste', name: '疾奔', cd: 12, haste: 0.50, hasteT: 4, desc: '移速 +50% 持续 4 秒' },
    },
  },
  /* 恢复德：以持续治疗（HoT）为主。和别的治疗「读到血线才奶一口」不同，
     它先在目标身上铺一层层 HoT（生命绽放叠 3 层 + 回春 15s + 愈合小 HoT），
     治疗量主要来自之后十几秒的持续跳；野性成长是范围群 HoT，激活点名
     友军 6 秒全瞬发。即时部分刻意压到 4%，避免退化成「换皮的圣光闪现」。
     旋风暂停一名敌人 4 秒；
     生命之树形态三被动把治疗量抬上去，代价是输出伤害 -15%。 */
  rdruid: {
    name: '恢复德', color: '#7CFF6B', role: 'melee',
    stat: { hp: 1.02, atk: 0.98, spd: 1.00 },
    fall: 0.5,
    active: { name: '野性成长', cd: 20, groupHot: { dur: 8, tick: 4, total: 0.12 }, healRange: 100, desc: '范围内友军 8 秒内持续回血' },
    passive: [
      { key: 'lifetree', name: '生命之树形态', val: 0.12, dmg: -0.15,
        desc: '生命之树形态：治疗 +12%，输出伤害 -15%（形态代价）' },
      { key: 'selfheal', name: '自然之愈', val: 0.30, desc: '对自己的治疗效果 +30%' },
      { key: 'healmul', name: '自然集中', val: 0.10, desc: '所有治疗 +10%' },
      { name: '自然愈合', desc: '脱战回血 +40%' },
      { name: '旅行姿态', desc: '非战斗移速 +20%' },
      { name: '野性轻盈', desc: '跳落差伤害减半' },
    ],
    skills: {
      attacks: [{ name: '月火术', dmg: 0.55, dot: 8, dotMul: 0.056, style: 'arcane', cast: 1.5 }],
      heal: {
        name: '生命绽放', handGlowSchool: 'nature', pct: 0.03, range: HEAL_RANGE, at: 0.92, selfAt: 0.55,
        hots: [
          { key: 'bloom', dur: 12, tick: 3, total: 0.16, maxStack: 3, bloom: 0.08 },
          { key: 'rejuv', dur: 15, tick: 5, total: 0.24 },
          { key: 'regrow', dur: 8, tick: 4, total: 0.08 },
        ],
      },
      burst: { name: '野性成长', handGlowSchool: 'nature', actionPose: 'spell', cd: 20, groupHot: { dur: 8, tick: 4, total: 0.12 }, healRange: 100 },
      survival: { kind: 'guard', name: '铁树皮术', cd: 40, range: HEAL_RANGE, dr: 0.35, drT: 5, allyAt: 0.60, selfAt: 0.45, desc: '给最危险的友军减伤 35% 持续 5 秒（治疗生存槽给别人）' },
      support: { kind: 'activate', name: '激活', cd: 45, range: HEAL_RANGE, dur: 6, desc: '点名一名友军，6 秒内其所有技能瞬发' },
      /* 旋风（替代割碎，官方 Cyclone）：单体硬控 —— 吹上天 4 秒无法行动、
         免疫一切伤害、无法被治疗/上增益，正在读条的当场掐断。
         吃控制递减的技能 AI 一场放不了几次，不做递减。 */
      tactical: { kind: 'cyclone', name: '旋风', handGlowSchool: 'nature', actionPose: 'spell', cd: 30, range: 20 * YARD, dur: 4,
        desc: '把一名敌人吹上天空 4 秒：无法行动、免疫伤害、无法被治疗，读条当场打断' },
    },
  },
  /* 平衡德：唯一改 role 的专精。ranged 基础血 76，stat.hp 1.42 补到 108，
     否则会变成全场最脆的远程。星界能量循环：星火读条攒 20、月火每跳 10%
     回 5，满 100 甩瞬发星涌（50% 晕 1.5 秒，没晕则减速保底）。
     星辰坠落瞬发、60 秒 CD、10 秒自身 40 码光环，每跳概率自动补月火但每目标
     本次只补一次（防批量刷 DoT）。台风击退，日光术封锁范围内的施法。 */
  bdruid: {
    name: '平衡德', color: '#9D7BD8', role: 'ranged',
    stat: { hp: 1.42, atk: 1.12, spd: 1.00 },
    fall: 0,   // 振翅：免疫落差伤害；枭兽形态约束见 passive（无治疗技能）
    /* 复生：评级战场唯一的战复（每局 1 充能）——同侧 20 码友方阵亡时
       自动响应，2s 施法后在德鲁伊身边复活（省去墓地等待）。 */
    rez: { range: 20 * YARD, delay: 2 },
    active: { name: '星辰坠落', cd: 60, aura: 10, auraDps: 0.13, r: 30 * YARD,
      auraMoonfire: 0.10, desc: '10 秒内以自身为圆心 40 码每秒 AOE，每跳 10% 自动补月火' },
    passive: [
      { key: 'pdr', name: '枭兽形态', val: 0.06, spell: 0.08,
        desc: '枭兽形态：受到伤害 -6%，法术伤害 +8%；形态下不能施放治疗法术' },
      /* 蚀星回响：星火打带月火的目标额外回能概率 +35%（再回 10），
         星涌打带月火的目标伤害 +15%。字段落在技能上，这两个被动值做展示。 */
      { key: 'eclipse', name: '蚀星回响', chance: 0.35, gain: 10, dmg: 0.15,
        desc: '星火术对月火目标额外回能概率 +35%；星涌术对月火目标伤害 +15%' },
      { key: 'castBonus', name: '自然之赐', val: 0.10, desc: '施法伤害 +10%' },
      { key: 'castGuard', name: '星界沟通', cd: 20, desc: '每 20 秒一次，读条不被打断' },
      { name: '振翅', desc: '免疫落差伤害（fall=0）' },
    ],
    skills: {
      resource: { name: '星界能量', max: 100, start: 0, color: '#B79CFF' },
      attacks: [
        { name: '月火术', dmg: 0.35, dot: 8, dotMul: 0.05, dotTick: 2,
          dotEnergyChance: 0.10, dotEnergyGain: 5, dotPriority: true, style: 'arcane',
          desc: '瞬发；直伤 + 8 秒 DoT（每 2 秒一跳），每跳 10% 回 5 星界能量；目标已有月火只刷新时长不叠加' },
        { name: '星火术', dmg: 0.95, cast: 1.5, gain: 20, aoe: 5 * YARD, style: 'arcane',
          dotGainChance: 0.35, dotGain: 10,
          desc: '1.5 秒读条；单体伤害并对目标位置 5 码内溅射，命中 +20 星界能量；被打断不获得；月火目标额外回能' },
        { name: '星涌术', dmg: 1.65, cost: 100, cc: 1.5, ccChance: 0.5,
          ccMissSlow: 2, ccMissSlowMul: 0.70, dotDmgBonus: 0.15, style: 'arcane',
          desc: '瞬发；消耗 100 星界能量造成大伤害，50% 概率眩晕 1.5 秒，没晕则减速 2 秒；月火目标伤害 +15%' },
      ],
      burst: { name: '星辰坠落', handGlowSchool: 'arcane', actionPose: 'spell', visualScene: 'model/starfall', cd: 60, dmg: 0.30, aura: 10, auraDps: 0.13,
        r: 40 * YARD, auraMoonfire: 0.10, burstT: 10, burstMul: 1.0,
        desc: '瞬发；10 秒星辰坠落：自身 40 码每秒 AOE，每跳 10% 概率补月火（每目标本次仅一次）' },
      tactical: { kind: 'typhoon', name: '台风', handGlowSchool: 'nature', actionPose: 'spell', visualScene: 'model/typhoon', cd: 20, dmg: 0.35, range: 30 * YARD,
        knock: 20 * YARD, slow: 3, slowMul: 0.60,
        desc: '前方 30 码锥形击退 20 码并减速 40% 持续 3 秒' },
      interrupt: { kind: 'silencezone', name: '日光术', handGlowSchool: 'holy', actionPose: 'spell', visualScene: 'model/solar-beam', cd: 30, range: 30 * YARD,
        dur: 5, r: 10 * YARD,
        desc: '目标位置生成 5 秒 10 码日光区域，立刻打断正在施放的法术，区域内敌人无法施法' },
    },
  },
  dk: {
    name: '死亡骑士', color: '#C41E3A', role: 'melee',
    stat: { hp: 1.14, atk: 1.02, spd: 1.00 },
    active: { name: '死亡缠绕', cd: 10, dmg: 1.20, heal: 0.25, desc: '伤害敌人或治疗友军' },
    passive: [{ name: '冰霜之咬', desc: '攻击附带减速' }, { name: '亡者之韧', desc: '受到治疗 +15%' }],
    skills: {
      attacks: [
        { name: '冰霜打击', dmg: 1.05, slow: 1.5 },
        { name: '湮没', dmg: 1.15 },
      ],
      burst: { name: '死亡缠绕', handGlowSchool: 'shadow', actionPose: 'spell', cd: 10, dmg: 1.20, heal: 0.25 },
    },
  },
  /* 冰霜 DK：符文资源 + 触发追加。保留旧 dk 做存档兼容，
     区别是旧 dk 的死亡缠绕是 10 秒免费自愈，冰 DK 改成资源与位移控制。
     输出定位接近旧版（1v1 对武器战约三到四成胜），多出来的全拆成控制/功能。 */
  fdk: {
    name: '冰DK', color: '#80D0E0', role: 'melee',
    active: { name: '冰霜巨龙之怒', cd: 20, dmg: 1.90, aoe: 80, desc: '范围冰霜伤害' },
    /* 团战平衡：初版输出 331/局，全场第二、机动位里断层第一。
       根因是双技能循环均值 1.185（武器战 1.08）+ 杀戮机器期望 +9%，
       两层叠一起。第一轮压到 atk 0.96 + 技能 0.92/1.15 后仍有 305
       （武器战 226），说明机动位基础 atk 11 太适合纯输出循环。
       第二轮 atk 再压到 0.83，目标 240~260，与武器战同档。 */
    stat: { atk: 0.83 },
    passive: [
      { key: 'healTaken', name: '亡者之韧', val: 0.15, desc: '受到治疗 +15%' },
      { key: 'proc', name: '杀戮机器', val: 0.12, mul: 0.50, desc: '12% 概率让下一击伤害 ×1.5' },
      { key: 'frostbite', name: '冰霜之咬', val: 1.5, desc: '每次攻击附带 1.5 秒减速' },
    ],
    skills: {
      resource: { name: '符文能量', max: 6, start: 3, color: '#80D0E0' },
      attacks: [
        { name: '湮没', dmg: 0.92, gain: 1, desc: '积攒 1 点符文能量' },
        { name: '冰霜打击', dmg: 1.15, cost: 2, slow: 1.5, desc: '消耗 2 点符文能量，造成冰霜伤害和减速' },
      ],
      burst: { name: '冰霜巨龙之怒', handGlowSchool: 'frost', actionPose: 'spell', cd: 20, dmg: 1.90, aoe: 80 },
      survival: { kind: 'dr', name: '冰封之韧', handGlowSchool: 'frost', actionPose: 'spell', cd: 40, dr: 0.30, drT: 6, at: 0.45, cleanseSlow: true, desc: '减伤 30% 持续 6 秒并解除减速' },
      tactical: { kind: 'silence', name: '窒息', handGlowSchool: 'shadow', actionPose: 'spell', cd: 22, dmg: 0.55, silence: 2.5, range: 20 * YARD, desc: '沉默 2.5 秒，打断正在读条的人' },
      mobility: { kind: 'pull', name: '死亡之握', handGlowSchool: 'shadow', actionPose: 'spell', cd: 14, pull: 120, range: 120, dmg: 0.45, desc: '把 40 码内的目标拉到面前' },
    },
  },
  /* 鲜血 DK：坦克。和防战的区别是「挨打后回血」而不是「预支护盾」，
     外加血魔之握把敌人从旗圈里拽出来。攻击力必须压住：
     防战的断崖测试（0.70→64%、0.73→100%）证明坦克 atk 多 0.03 就碾压输出。 */
  bdk: {
    name: '鲜血DK', color: '#C41E3A', role: 'melee',
    stat: { hp: 1.16, atk: 0.63, spd: 1.00 },
    active: { name: '吸血鬼之血', cd: 22, selfHeal: 0.20, dr: 0.20, drT: 8, desc: '回 20% 生命并减伤 20% 持续 8 秒' },
    passive: [
      { key: 'healTaken', name: '亡者之韧', val: 0.15, desc: '受到治疗 +15%' },
      { key: 'leech', name: '吸血鬼', val: 0.08, desc: '造成伤害的 8% 回血' },
    ],
    skills: {
      resource: { name: '符文', max: 6, start: 3, color: '#C41E3A', onHurt: 2, onHurtGap: 0.8 },
      attacks: [
        { name: '心脏打击', dmg: 0.95, gain: 1 },
        { name: '血液沸腾', handGlowSchool: 'shadow', actionPose: 'spell', dmg: 0.75, gain: 1, aoe: 60, slow: 1.0 },
        { name: '灵界打击', dmg: 1.10, cost: 2, heal: 0.02 },
      ],
      burst: { name: '吸血鬼之血', handGlowSchool: 'shadow', actionPose: 'spell', cd: 22, selfHeal: 0.20, dr: 0.20, drT: 8 },
      survival: { kind: 'dr', name: '符文分流', handGlowSchool: 'shadow', actionPose: 'spell', cd: 40, dr: 0.25, drT: 6, selfHeal: 0.15, at: 0.50, desc: '回 15% 生命并减伤 25% 持续 6 秒' },
      tactical: { kind: 'grip', name: '血魔之握', cd: 25, dmg: 0.45, aoe: 70, pull: 120, root: 0.8, range: 70, style: 'shadow', desc: '把附近敌人拉到面前并定身 0.8 秒' },
    },
  },
  /* 邪DK：亡语绞肉机（v1.6 样板间，2026-12-05，与惩戒骑分家：台账脉冲 vs 流水引爆）。
     符文能量收支：腐噬 +25/CD5s（5 能/s），湮疮 -50 无 CD（唯一耗能口，纯资源门槛）
     ——「铺→铺→爆」三拍自平衡，AI 通用 spend/builders 逻辑天然跑出这个节奏。
     腐坏疮口=弹药库（cap 5 / 12s，腐噬 +2、食尸鬼命中 50% 几率 +1）；
     湮疮当场引爆每层 +0.20 并汁液飞溅（15 码内其他敌人挂坏死疫病——主动铺病口，尸爆二次传染为亡语口）；
     疫病=尸爆火种 + 军团食腐增伤源 + dot 附赠。骷髅军团走萨满狼魂同款
     totems+members 通道（lifetime=15s 到期消散，图腾血量被打掉=整波被拆，都触发消散自爆）。
     凋零缠绕：v1.3 删除后因「每专精 6 主动技」硬约束回归，改定位为无耗远程补刀键
     （rangeOnly：目标超出近战圈才进候选，贴脸自动让位普攻），不耗不攒符文能量，
     不破坏「湮疮唯一耗能口」。 */
  udk: {
    name: '邪DK', color: '#A3E0DE', role: 'melee',
    stat: { hp: 1.10, atk: 1.00, spd: 1.00 },
    pet: { name: '食尸鬼', hp: 40, dmg: 0.14, atkSpd: 1.6, keep: 20, respawn: 20, woundChance: 0.5, color: '#A3E0DE', summonModel: 'ghoul' },
    passive: [
      { key: 'deadwrath', name: '亡语', val: 0.60, r: 15 * YARD, infect: true, snow: 0.02, snowDR: 0.01, stacks: 10, snowT: 20,
        desc: '①尸爆：带坏死疫病/腐坏疮口标记的敌人死亡 → 尸体 15 码爆炸 0.60 全额（不连锁），**炸到的活人挂坏死疫病**（同汁液口径：0.05/s × 10s，刷新不叠层）——尸爆=伤害+二次传染事件；②滚雪球：任一单位死亡 → 伤害 +2%/受伤 -1%，上限 10 层，20s 无新死亡清零' },
      { key: 'foulwind', name: '腐风灵气', self: 0.15, ally: 0.10, r: 30 * YARD,
        desc: '自身移速 +15%、30 码内队友移速 +10%（全沙盘唯一移速光环）' },
      { key: 'bonewall', name: '骸骨壁垒', stacks: 4, val: 0.03, refill: 10,
        desc: '开局 4 层白骨护甲：每层伤害 +3%/受伤 -3%（受伤按消耗前层数结算）；被击消耗 1 层（0.5s 节流），每 10s 回充 1 层' },
    ],
    skills: {
      resource: { name: '符文能量', max: 100, start: 0, color: '#A3E0DE' },
      attacks: [
        { name: '腐噬', dmg: 0.95, gain: 25, cd: 5, wound: 2, style: 'shadow',
          desc: '近战单体：挂 2 层腐坏疮口（上限 5 层/12s，换目标不清）并攒 25 符文能量——纯弹药键，不碰疫病' },
        { name: '湮疮一击', dmg: 0.95, cost: 50, woundGate: true, woundBurst: 0.20, juice: 15 * YARD, style: 'shadow',
          desc: '耗 50 符文能量（唯一耗能口，无 CD）：当场引爆全部腐坏疮口，每层 +0.20；汁液飞溅给 15 码内其他敌人挂坏死疫病（0.05/s × 10s，刷新不叠层）' },
      ],
      burst: { name: '亡骸军团', handGlowSchool: 'shadow', actionPose: 'spell', cd: 75, scourge: true, radius: 120,
        summonModels: ['skelWarrior', 'skelMage'],
        totem: { kind: 'scourge', name: '亡骸军团', hp: 60, r: 90, dur: 15, tick: 1.6, val: 0.60,
          attack: { name: '骷髅撕咬', count: 4, warriors: 2, mages: 2, speed: 120, school: 'shadow', scav: true,
            explode: 0.30, explodeR: 8 * YARD, range: 40, mageRange: 90, projSpeed: 260,
            charge: { cd: 8, dist: 110 } } },
        desc: '召唤 2 骷髅战士 + 2 骷髅法师（15s）：战士近战撕咬带冲锋（8s CD，目标 40 码外、55 码内起手冲脸）；法师只会无读条骸骨箭（30 码吊射）；食腐——优先咬带坏死疫病目标并对带病 +50%；每只到期/被杀时 8 码自爆 0.30（不连锁，与尸爆分开计数）；病圈 ≥2 带病或 ≥4 敌才开' },
      survival: { kind: 'blessing', name: '辟法护罩', handGlowSchool: 'shadow', actionPose: 'spell', cd: 45,
        dr: 0, drT: 5, shield: 0.30, at: 0.45, frostpassAt: 0.50, ccImmune: 5, noBlast: true,
        desc: '5s 吸收 30% 最大生命 + 期间免疫控制（全类型免控）；盾不反炸——纯吸收+免控的防御窗（霜狼阈值放宽 50%）' },
      mobility: { kind: 'pull', name: '缚魂之爪', handGlowSchool: 'shadow', actionPose: 'spell', cd: 22,
        pull: 90, range: 90, dmg: 0.45, silence: 2, at: 46, style: 'shadow',
        desc: '把 30 码内目标拉到面前并沉默 2s（拽治疗=2s 哑火的集火发令枪；开旗读条不吃沉默，断条靠拉拽伤害+位移出圈）' },
    },
  },
  dh: {
    name: '恶魔猎手', color: '#A330C9', role: 'scout',
    stat: { hp: 0.94, atk: 1.08, spd: 1.00 },
    fall: 0,     // 滑翔：跳落差完全无伤
    active: { name: '疾影冲刺', cd: 10, dmg: 1.50, dash: 120, desc: '冲刺穿过单位并获得短暂闪避' },
    passive: [{ name: '恶魔之敏', desc: '击杀后移速 +30%' }, { name: '滑翔', desc: '跳落差免疫伤害' }],
    skills: {
      attacks: [
        { name: '混乱打击', dmg: 1.15 },
        { name: '刃舞', dmg: 0.85, aoe: 70 },
      ],
      burst: { name: '疾影冲刺', actionPose: 'other', cd: 10, dmg: 1.50, dash: 120, dodgeT: 2 },
    },
  },
  evoker: {
    name: '唤魔师', color: '#33937F', role: 'ranged',
    stat: { hp: 0.94, atk: 1.02, spd: 1.00 },
    fall: 0,     // 展翼滑翔：跳落差完全无伤
    active: { name: '龙息术', cd: 20, dmg: 1.80, aoe: 100, desc: '扇形伤害并打断开旗' },
    passive: [{ name: '高地专精', desc: '高台/坡道伤害 +10%' }, { name: '翼行', desc: '展翼滑翔，跳落差免疫伤害' }],
    skills: {
      attacks: [
        { name: '活化烈焰', dmg: 1.15, style: 'fire', cast: 1.5 },
        { name: '碧蓝打击', dmg: 0.90, aoe: 60, style: 'frost', cast: 1.5 },
      ],
      burst: { name: '龙息术', cd: 20, dmg: 1.80, aoe: 100, breakCap: true, style: 'fire', cast: 2 },
    },
  },

  /* 火法：点燃池到期一次性爆，炽热连击把炎爆变成瞬发爆发。
     读条职业拿法术反制（打断），闪现是向后位移。 */
  firemage: {
    name: '火法', color: '#FF7A29', role: 'ranged',
    stat: { hp: 0.88, atk: 1.14, spd: 1.00 },
    passive: [
      { key: 'ignite', name: '点燃', dur: 4, val: 0.35, splash: 0.15, r: 50, desc: '火系命中累计点燃，4 秒到期爆开' },
      { key: 'hotstreak', name: '炽热连击', hits: 2, dur: 6, mul: 1.30, desc: '同目标连续 2 次火系命中后炎爆瞬发 ×1.3' },
      { key: 'castBonus', name: '奥术智慧', val: 0.10, desc: '读条伤害 +10%' },
    ],
    skills: {
      attacks: [
        { name: '火球术', dmg: 1.12, style: 'fire', cast: 2, ignite: true },
        { name: '火焰冲击', dmg: 0.85, cd: 8, style: 'fire', ignite: true, heatFinisher: true,
          desc: '瞬发，可接在火球术后凑成炽热连击，让下一次炎爆术瞬发' },
      ],
      burst: { name: '炎爆术', cd: 18, dmg: 1.90, aoe: 60, style: 'fire', cast: 2, hotStreak: true },
      survival: { kind: 'dr', name: '炙灼', handGlowSchool: 'fire', actionPose: 'spell', cd: 40, selfHeal: 0.25, dr: 0.25, drT: 4, at: 0.30 },
      tactical: { kind: 'kick', name: '法术反制', cd: 22, dmg: 0.20, range: 20 * YARD, silence: 2.5, style: 'arcane' },
      mobility: { kind: 'leap', name: '闪现', actionPose: 'spell', cd: 15, leap: 80 },
    },
  },
  /* 冰法：寒冰箭挂减速，冰枪打减速/定身目标加成；寒冰指确定性触发。 */
  frostmage: {
    name: '冰法', color: '#66C2FF', role: 'ranged',
    stat: { hp: 0.95, atk: 1.08, spd: 1.00 },
    passive: [
      { key: 'shatter', name: '碎裂', val: 0.30, desc: '对定身目标伤害 +30%' },
      { key: 'frostfinger', name: '寒冰指', every: 3, mul: 1.60, desc: '每 3 次寒冰箭后冰枪瞬发强化' },
      { key: 'castBonus', name: '奥术智慧', val: 0.10, desc: '读条伤害 +10%' },
    ],
    skills: {
      resource: { name: '冰刺', max: 5, start: 3, color: '#8fe8ff' },
      attacks: [
        { name: '寒冰箭', dmg: 1.05, style: 'frost', cast: 2, slow: 2, slowMul: 0.78, frostFinger: true, hitGain: 1 },
        { name: '冰枪术', dmg: 0.90, style: 'frost', iceLance: true, hitGain: 1, slow: 1.5, slowMul: 0.75 },
      ],
      burst: { name: '冰川尖刺', cd: 18, dmg: 2.00, cost: 3, style: 'frost', cast: 2, shatter: true,
        desc: '消耗 3 枚寒冰箭/冰枪命中积攒的冰刺，对被定身的目标伤害更高' },
      survival: { kind: 'dr', name: '寒冰屏障', handGlowSchool: 'frost', actionPose: 'spell', cd: 45, immune: true, dissolve: true, drT: 3, at: 0.45 },
      tactical: { kind: 'root', name: '冰霜新星', cd: 14, dmg: 0.20, aoe: 70, root: 3.0, range: 20 * YARD, style: 'frost' },
      interrupt: { kind: 'kick', name: '法术反制', cd: 22, dmg: 0.20, range: 20 * YARD, silence: 2.5, style: 'arcane' },
    },
  },
  /* 奥法：远程法术炮台。奥术冲击读条主伤害 + 奥术飞弹瞬发补刀，
     奥术强化=增伤窗口。默认配置级样板（2026-12-05 补齐）。 */
  amage: {
    name: '奥法', color: '#9B6BE8', role: 'ranged',
    stat: { hp: 0.88, atk: 1.10, spd: 1.00 },
    passive: [
      { key: 'castBonus', name: '奥术流动', val: 0.10, desc: '读条伤害 +10%' },
      { name: '法力护甲', desc: '棱光屏障吸收伤害（已计入屏障数值）' },
    ],
    skills: {
      attacks: [
        { name: '奥术冲击', dmg: 1.05, style: 'arcane', cast: 1.5, desc: '读条主伤害口' },
        { name: '奥术飞弹', dmg: 0.80, style: 'arcane', cd: 6, desc: '瞬发弹幕补刀' },
      ],
      burst: { name: '奥术强化', cd: 45, burstT: 6, burstMul: 1.25,
        desc: '6 秒内伤害 +25%——留到集火窗口开' },
      survival: { kind: 'dr', name: '棱光屏障', cd: 40, dr: 0.30, drT: 4, at: 0.35,
        desc: '4 秒减伤 30%' },
      tactical: { kind: 'silence', name: '奥术静默', cd: 22, dmg: 0.20, silence: 2, range: 130, style: 'arcane',
        desc: '让目标 2 秒无法施法' },
      mobility: { kind: 'leap', name: '闪现', actionPose: 'spell', cd: 15, leap: 80,
        desc: '瞬间位移 80 码' },
    },
  },
  /* 痛苦术：多 DoT 并行；灵魂燃烧提前收割，恶魔之门是全队转场工具。 */
  /* 痛苦术 v2 样板间（2026-12-05，布甲 DPS 第一热 3.3%/全专精 11~12）。
     评级身份 = 死亡播种机 + 灵魂收割者：
     · 腐蚀之种——带腐蚀的目标死亡爆开传播：评级战场死亡频次远高于竞技场，
       人死得越多种子播得越远，「谁的 dot 铺得广」在评级是结构性优势；
     · 灵魂收割——灵魂燃烧结清 dot 时对 <35% 血目标 ×1.5（斩杀位）；
     · 死亡缠绕恐惧 2s——守点驱离；
     · 恶魔之门——评级战场战术机动签名（增援/撤退通道）。 */
  affwarlock: {
    name: '痛苦术', color: '#8B4AE0', role: 'ranged',
    stat: { hp: 0.94, atk: 1.06, spd: 1.00 },
    passive: [
      { key: 'leech', name: '吸取生命', val: 0.15, desc: '造成伤害的 15% 回血' },
      { key: 'darkpact', name: '黑暗契约', val: 0.20, desc: '自身血量越低伤害越高，最多 +20%' },
      { key: 'seed', name: '腐蚀之种', val: 0.50, r: 50, desc: '带腐蚀的目标死亡时爆开传播——评级死亡频次高=播种机' },
    ],
    skills: {
      attacks: [
        { name: '腐蚀术', dmg: 0.45, dot: 8, dotMul: 0.17, style: 'shadow', seed: true, dotPriority: true },
        { name: '痛苦无常', dmg: 0.40, dot: 6, dotMul: 0.19, style: 'shadow', cast: 1.5, dotPriority: true },
      ],
      burst: { name: '灵魂燃烧', cd: 20, style: 'shadow', soulburn: true, soulHarvest: true,
        desc: '提前收割自己施加的持续伤害；目标 <35% 血时结清伤害 ×1.5（灵魂收割斩杀位，AI 低血单 dot 即放）' },
      survival: { kind: 'dr', name: '黑暗契约', handGlowSchool: 'shadow', actionPose: 'spell', cd: 40, selfCost: 0.15, shield: 0.30, shieldT: 6, at: 0.45 },
      tactical: { kind: 'fear', name: '死亡缠绕', cd: 22, dmg: 0.45, fear: 2.0, range: 40 * YARD, looseFear: true, selfHealPct: 0.15, style: 'shadow',
        desc: '恐惧 2 秒（40 码射程，守点驱离），吸 15% 生命——CD 好了就丢，软控不心疼' },
      /* 鬼影缠身（WLK 痛苦术 51 点天赋位）：给目标挂 8 秒鬼影，
         身上的持续伤害加深 30%；鬼影结束或目标死亡时灵魂飞回治疗术士。
         2026-12-06 替换恶魔之门（30 局对照无收益，见样板间文档）。 */
      support: { kind: 'haunt', name: '鬼影缠身', handGlowSchool: 'shadow', actionPose: 'spell', cd: 20, range: 40 * YARD,
        dmg: 0.45, amp: 0.30, ampT: 8, healPct: 0.15, style: 'shadow',
        desc: '瞬发；目标身上的持续伤害加深 30% 持续 8 秒，鬼影结束或目标死亡时灵魂飞回治疗术士 15% 最大生命' },
    },
  },
  /* 毁灭术：献祭作为增伤灯，混乱之箭吃掉献祭并穿透减伤，爆燃让烧尽瞬发。 */
  deswarlock: {
    name: '毁灭术', color: '#6B4FD8', role: 'ranged',
    stat: { hp: 0.92, atk: 1.10, spd: 1.00 },
    passive: [
      { key: 'backdraft', name: '爆燃', dur: 4, desc: '混乱之箭后 4 秒烧尽瞬发' },
      { key: 'voidwalker', name: '虚空行者', val: 0.15, desc: '范围伤害 −15%' },
      { key: 'leech', name: '吸取生命', val: 0.15, desc: '造成伤害的 15% 回血' },
    ],
    skills: {
      resource: { name: '灰烬', max: 4, start: 0, color: '#B57BFF' },
      attacks: [
        { name: '献祭', dmg: 0.50, dot: 8, dotMul: 0.08, style: 'fire', gain: 1, dotPriority: true },
        { name: '烧尽', dmg: 1.35, style: 'fire', cast: 1.5, gain: 1, immolateBonus: 0.15 },
      ],
      burst: { name: '混乱之箭', cd: 20, dmg: 2.30, cost: 4, style: 'shadow', fxSchool: 'fel', cast: 2, pierce: true, consumeImmolate: 0.30 },
      survival: { kind: 'shield', name: '灵魂榨取', handGlowSchool: 'shadow', actionPose: 'spell', cd: 40, shieldLeech: 0.30, shieldT: 6, at: 0.45 },
      interrupt: { kind: 'kick', name: '法术封锁', cd: 24, dmg: 0.20, range: 20 * YARD, silence: 2, style: 'shadow' },
      mobility: { kind: 'homestep', name: '恶魔法阵', handGlowSchool: 'shadow', actionPose: 'spell', cd: 18, dash: 100, cleanseSlow: true },
    },
  },
  /* 恶魔术：军团召唤师。古尔丹之手 AOE + 恶魔之火铺 dot，恶魔变形开窗，
     恶魔法阵转场。默认配置级样板（2026-12-05 补齐）。 */
  demwarlock: {
    name: '恶魔术', color: '#5E48B8', role: 'ranged',
    stat: { hp: 0.96, atk: 1.02, spd: 1.00 },
    passive: [
      { key: 'leech', name: '吸取生命', val: 0.15, desc: '造成伤害的 15% 回血' },
      { name: '军团统御', desc: '恶魔变形期间体型与力量增强' },
    ],
    skills: {
      attacks: [
        { name: '古尔丹之手', dmg: 0.95, aoe: 40, style: 'shadow', cast: 1.5, desc: '邪能之手拍击目标及附近敌人' },
        { name: '恶魔之火', dmg: 0.45, dot: 6, dotMul: 0.11, dotPriority: true, style: 'fire', desc: '邪火点燃，持续燃烧' },
      ],
      burst: { name: '恶魔变形', visualForm: 'demon', cd: 45, burstT: 8, burstMul: 1.20,
        desc: '恶魔化 8 秒：伤害 +20%，体型增大' },
      tactical: { kind: 'fear', name: '恐惧', cd: 22, dmg: 0.45, fear: 2.0, range: 30 * YARD, style: 'shadow',
        desc: '恐惧目标 2 秒（受击即醒，软控）' },
      survival: { kind: 'dr', name: '恶魔韧性', handGlowSchool: 'shadow', actionPose: 'spell', cd: 40, selfCost: 0.10, shield: 0.25, shieldT: 6, at: 0.45,
        desc: '耗 10% 生命换 25% 护盾 6 秒' },
      mobility: { kind: 'homestep', name: '恶魔法阵', handGlowSchool: 'shadow', actionPose: 'spell', cd: 18, dash: 100, cleanseSlow: true,
        desc: '传送到法阵位置并解除减速' },
    },
  },
  /* 浩劫：混乱打击攒怒、刃舞/眼棱耗怒；眼棱完整引导触发恶魔变形。 */
  havoc: {
    name: '浩劫', color: '#A330C9', role: 'scout',
    stat: { hp: 0.96, atk: 1.10, spd: 1.00 },
    fall: 0,
    passive: [
      { key: 'demonspeed', name: '恶魔之敏', val: 0.30, desc: '击杀后移速 +30%' },
      { key: 'purge', name: '吞噬魔法', every: 3, desc: '每 3 次混乱打击驱散目标一个增益并回 20 怒' },
      { key: 'glide', name: '滑翔', desc: '摔伤免疫' },
    ],
    skills: {
      resource: { name: '恶魔之怒', max: 100, start: 30, color: '#A330C9' },
      attacks: [
        { name: '混乱打击', dmg: 1.12, cost: 25, purgeCount: true },
        { name: '恶魔之咬', dmg: 0.80, gain: 25, desc: '积攒 25 点恶魔之怒' },
        { name: '刃舞', dmg: 0.85, aoe: 70, cost: 30, cd: 8 },
      ],
      burst: { name: '眼棱', visualForm: 'demon', cd: 20, cost: 50, cast: 2, channel: 2, tick: 0.4, dmg: 0.45, cone: 20 * YARD, targets: 5, triggerBurst: true, burstT: 8, burstMul: 1.30, style: 'fel', hud: 'beam' },
      survival: { kind: 'dr', name: '恶魔之血', handGlowSchool: 'fel', actionPose: 'spell', cd: 40, dr: 0.30, drT: 5, haste: 0.20, hasteT: 5, at: 0.45 },
      mobility: { kind: 'leap', name: '疾影冲刺', cd: 12, leap: 120, dodgeT: 2 },
    },
  },
  /* 复仇：碎片资源 + 献祭光环，大跳是开团位移。 */
  vengeance: {
    name: '复仇', color: '#8E44AD', role: 'melee',
    /* 团战平衡：初版输出 335 + 治疗 97 + 死亡 0.2，坦克位却全面超模。
       根因有三层：atk 0.92 偏高、灵魂切削 aoe 高频命中、痛苦转化 30%
       把受伤变成护盾形成永动。atk 压到 0.84，痛苦转化降到 18%，
       灵魂切削去掉治疗、降为单体小 aoe，目标输出 240~270、治疗归零。 */
    stat: { hp: 1.10, atk: 0.84, spd: 1.00 },
    fall: 0,
    passive: [
      { key: 'pdr', name: '恶魔监视', val: 0.10, desc: '受伤 −10%' },
      { key: 'voidwalker', name: '虚空行者', val: 0.15, desc: '范围伤害 −15%' },
      { key: 'painshift', name: '痛苦转化', val: 0.18, desc: '受伤 18% 转护盾' },
    ],
    skills: {
      resource: { name: '灵魂碎片', max: 5, start: 0, color: '#D8B4FE' },
      attacks: [
        { name: '裂魂', actionPose: 'other', dmg: 0.95, gain: 1, desc: '击碎目标的灵魂，积攒 1 枚灵魂碎片' },
        { name: '灵魂切削', dmg: 0.85, aoe: 50, cost: 3, heal: 0.045, desc: '消耗 3 枚灵魂碎片进行范围斩击并回复生命' },
        { name: '献祭光环', dmg: 0.15, cd: 18, aura: 6, r: 8 * YARD, gain: 2, tickGain: 1, style: 'fire' },
      ],
      burst: { name: '恶魔变形', visualForm: 'demon', handGlowSchool: 'fel', actionPose: 'spell', cd: 25, burstT: 10, burstMul: 1.20, maxHp: 0.25 },
      survival: { kind: 'dr', name: '恶魔尖刺', actionPose: 'other', cd: 18, dr: 0.24, drT: 5, at: 0.65,
        desc: '5 秒内降低所受伤害' },
      mobility: { kind: 'leapstrike', name: '恶魔大跳', cd: 15, leap: 120, aoe: 70, dmg: 0.60, slow: 3, slowMul: 0.50 },
    },
  },
  /* 湮灭：精华循环 —— 碧蓝打击攒精华、裂解引导倾泻、蓄力火焰吐息锥形爆发。
     通用蓄力机制：上限 1.5 秒，低/中/满 = 60%/100%/150%；伤害不打断蓄力，
     硬控打断进冷却；大招窗口内直接满蓄且不可打断；精华可缩短吐息冷却。 */
  devastation: {
    name: '湮灭', color: '#33937F', role: 'ranged',
    stat: { hp: 0.92, atk: 1.06, spd: 1.00 },
    fall: 0,
    passive: [
      { key: 'highground', name: '高地专精', val: 0.10, desc: '高处伤害 +10%' },
      { key: 'glide', name: '翼行', desc: '摔伤免疫' },
      { key: 'elementResonance', name: '元素共鸣', desc: '吐息命中 2+ 敌人时额外 +1 精华' },
      { key: 'dragonSwift', name: '龙疾', desc: '深呼吸结束后移速 +30%，持续 4 秒' },
      { key: 'breathMaster', name: '吐息专精', desc: '满蓄力吐息命中附带 30% 减速 3 秒' },
    ],
    skills: {
      resource: { name: '精华', max: 5, start: 3, color: '#FF6A55', color2: '#7C5CFF' },
      attacks: [
        { name: '碧蓝打击', dmg: 0.80, aoe: 60, gain: 1, style: 'frost' },
        { name: '裂解', dmg: 0.34, cost: 3, cast: 3, channel: true, tick: 0.5, dur: 3, splash: 4 * YARD, splashTargets: 3, style: 'shadow' },
        { name: '火焰吐息', dmg: 0.55, cd: 25, cost: 2, cast: 1.5, charge: true, chargeTime: 1.5, cone: 18 * YARD, essReduce: 6, style: 'fire', fxSchool: 'fire' },
      ],
      burst: { name: '龙怒', handGlowSchool: 'fire', actionPose: 'spell', cd: 120, dmg: 0.25, burstT: 5, burstMul: 1.25, eternal: true,
        desc: '在 5 秒爆发窗内让火焰吐息满蓄力，裂解溅射附近敌人' },
      survival: { kind: 'dr', name: '熔鳞护壳', handGlowSchool: 'fire', actionPose: 'spell', cd: 38, dr: 0.30, drT: 5, reflect: 0.25, reflectT: 5, cleanseSlow: true, at: 0.55 },
      mobility: { kind: 'leapstrike', name: '深呼吸', handGlowSchool: 'fire', actionPose: 'spell', cd: 45, leap: 130, aoe: 70, dmg: 0.85, dragonSwift: true },
    },
  },
  /* 恩护：活化烈焰填充 + 回响接力 + 蓄力梦境吐息群疗，大招时光停滞双倍目标。
     蓄力机制与湮灭共用：安全时满蓄 150%，贴脸低蓄 60%，硬控打断进冷却。 */
  preservation: {
    name: '恩护', color: '#4FAF8E', role: 'ranged',
    stat: { hp: 0.94, atk: 0.98, spd: 1.00 },
    hybrid: true,
    fall: 0,
    passive: [
      { key: 'highgroundHeal', name: '高地专精', val: 0.10, desc: '高处治疗 +10%' },
      { key: 'glide', name: '翼行', desc: '摔伤免疫' },
      { key: 'lifeFlux', name: '生机流转', desc: '移动施法的活化烈焰治疗 +15%' },
      { key: 'resonance', name: '共鸣', desc: '回响目标血量低于 30% 时复制治疗 ×1.5' },
      { key: 'dragonScales', name: '龙鳞韧性', desc: '受到减速的持续时间缩短 40%' },
    ],
    skills: {
      resource: { name: '精华', max: 5, start: 3, color: '#67E8C8' },
      /* 恩护身份证：全场唯一「移动读条」的治疗。
         活化烈焰 0.9s（×CAST_PACE）边跑边读：25 码内有掉血队友就改成治疗
         （allyHeal），没有就当输出攒精华。不再瞬发——瞬发让它要么白赚机动
         要么数值缩水，移动读条才是「机动奶」的真形态。
         群抬强项：梦境吐息锥形 6 人，需要站位的群体大治疗，和活化烈焰形成
         「跑着单奶 + 站定群抬」的节奏。 */
      attacks: [{ name: '活化烈焰', dmg: 0.45, gain: 1, allyHeal: 0.18, allyRange: 25 * YARD, cast: 1.5, moveCast: true, style: 'fire' }],
      heal: { name: '回响', handGlowSchool: 'nature', pct: 0.14, range: HEAL_RANGE, at: 0.82, cast: 1.5, selfAt: 0.60,
        echoMark: true, cost: 2, cd: 7 },
      breath: { name: '梦境吐息', handGlowSchool: 'nature', pct: 0.15, cd: 22, cost: 1, cast: 1.5, chargeHeal: true,
        chargeTime: 1.5, coneHeal: 18 * YARD, targets: 6, essReduce: 6, minTargets: 2,
        hot: { key: 'dream', dur: 5, tick: 1, total: 0.10 } },
      burst: { name: '时光停滞', handGlowSchool: 'arcane', actionPose: 'spell', cd: 90, dmg: 0.15, burstT: 6, burstMul: 1, timeStop: true },
      survival: { kind: 'scaleshield', name: '鳞片屏障', cd: 35, shield: 0.30, shieldT: 8, at: 0.50 },
      mobility: { kind: 'hover', name: '振翅滑翔', cd: 28, dur: 8, slowImmune: 8, dragonSwift: true },
    },
  },
  /* 增辉：辅助输出位。伤害偏弱但黑檀之忆开窗时顺带给队友回血，
     静滞+鳞片屏障保命。默认配置级样板（2026-12-05 补齐）。 */
  augvoker: {
    name: '增辉', color: '#56C2A7', role: 'ranged',
    stat: { hp: 0.94, atk: 0.92, spd: 1.00 },
    passive: [
      { key: 'highground', name: '高地专精', val: 0.08, desc: '高处伤害 +8%' },
      { key: 'glide', name: '翼行', desc: '摔伤免疫' },
    ],
    skills: {
      resource: { name: '精华', max: 5, start: 3, color: '#56C2A7' },
      attacks: [
        { name: '蚀空之惧', dmg: 0.85, gain: 1, style: 'shadow', cast: 1.5, desc: '侵蚀目标并攒精华' },
        { name: '火焰之息', dmg: 0.60, aoe: 60, gain: 1, cd: 6, style: 'fire', desc: '锥形范围伤害' },
      ],
      burst: { name: '黑檀之忆', cd: 40, burstT: 6, burstMul: 1.15, allyHeal: 0.08, allyRange: HEAL_RANGE,
        desc: '6 秒内自身伤害 +15%，并持续为身边队友回血' },
      tactical: { kind: 'silence', name: '压制符文', cd: 22, dmg: 0.20, silence: 2, range: 130, style: 'arcane',
        desc: '让目标 2 秒无法施法' },
      survival: { kind: 'scaleshield', name: '鳞片屏障', cd: 35, shield: 0.30, shieldT: 8, at: 0.50 },
      mobility: { kind: 'hover', name: '振翅滑翔', cd: 28, dur: 8, slowImmune: 8, dragonSwift: true },
    },
  },
};

/* 攻击用技能名区分，同一槽的多项技能可调整顺序。普通字段让临时技能副本继承标识。 */
for (const cls of CLASS_ORDER) {
  for (const [slot, value] of Object.entries(CLASSES[cls].skills || {})) {
    if (slot === 'resource' || slot === 'form') continue;
    if (Array.isArray(value)) {
      for (const skill of value) {
        if (skill.name) skill.visualId = slot + ':' + skill.name;
      }
    } else if (value?.name) {
      value.visualId = slot;
    }
  }
}

var SPEC_COMBOS = {
  warrior: '压制攒怒，接致死打击，对同一目标追加伤害和减疗。',
  pwar: '用盾牌猛击和雷霆一击攒怒，转为无视苦痛的护盾。',
  hpal: '神圣震击可攻可奶，接一发瞬发圣光闪现。',
  retpal: '审判和光明利刃攒圣能，攒满 3 点就放神圣风暴（直线 AOE）。',
  markhunter: '猎人印记提高集火伤害，瞄准射击强化对同一目标的奥术射击。',
  survhunter: '杀戮命令命中后回集中值，接猫鼬撕咬。连续撕咬可以叠伤。',
  bmhunter: '倒刺射击加快宠物撕咬，狂野怒火窗口内免费下达杀戮命令。',
  assassin: '毁伤攒连击点，敌人扎堆时用刀扇施毒，攒够后毒伤引爆结清毒伤。',
  subtlety: '背刺和出血攒连击点，暗影之舞期间接偷袭和刺骨。',
  discpriest: '先用真言术：盾标记救赎，再以惩击或苦修转化伤害为治疗。',
  shadowpriest: '暗言术：痛维持续伤，精神鞭笞减速 50% 拖住近战，用心灵震爆攒狂乱再放噬灵疫病。',
  rstsham: '先给队友挂激流，从该队友起跳的治疗链会增强。',
  elsham: '烈焰震击强化熔岩爆裂，积攒漩涡后用闪电链打多个目标。',
  ensham: '风暴打击给目标挂易伤，接熔岩猛击攒漩涡，再放瞬发闪电箭。',
  firemage: '对同一目标打出火球术和火焰冲击，接瞬发炎爆术。',
  frostmage: '寒冰箭命中攒冰刺并触发寒冰指。冰枪吃减速和寒冰指，五枚冰刺可换冰川尖刺。',
  affwarlock: '先挂腐蚀术和痛苦无常，再用灵魂燃烧提前结算自己的持续伤害。',
  deswarlock: '先用献祭和烧尽攒灰烬，混乱之箭消耗献祭后触发瞬发烧尽。',
  wwmonk: '同一目标按猛虎掌、幻灭踢、旭日东升踢连打。风火雷电期间分身一起追击。',
  mwmonk: '铺复苏之雾后用虎掌和幻灭踢触发治疗，旭日东升踢续雾。',
  gdruid: '裂伤和痛击攒怒叠铁鬃，血量偏低时用狂暴回复。',
  fdruid: '猛虎之怒期间用撕碎加快攒点，给目标挂撕扯，再用凶猛撕咬。',
  rdruid: '用生命绽放叠持续治疗，团战用野性成长铺开，铁树皮术保护被集火的队友。',
  bdruid: '月火术起手，星火术攒星界能量，再对带月火的目标使用星涌术。',
  fdk: '湮没攒符文能量，再用冰霜打击消耗能量并减速目标。',
  bdk: '心脏打击和血液沸腾攒符文，用灵界打击把符文转为伤害与自疗。',
  udk: '腐噬贴脸挂疮攒能，攒满 50 符文能量就湮疮一击引爆疮口并汁液传病，军团开在病圈里。',
  havoc: '恶魔之咬攒怒，引导眼棱完成变形，趁爆发窗口接混乱打击或刃舞。',
  vengeance: '裂魂和献祭光环攒灵魂碎片，用灵魂切削打群体伤害并回血。',
  devastation: '用碧蓝打击补精华，龙怒窗口内接满蓄火焰吐息或带溅射的裂解。',
  preservation: '回响标记一名队友，随后治疗另一名队友时，给标记目标复制一份治疗。',
  fwar: '嗜血和旋风斩攒怒，攒够怒气开鲁莽窗口倾泻，巨人一击留着打断。',
  ppal: '正义之锤和公正圣印攒圣能，攒满 3 点开圣佑术护盾，复仇者之盾远程沉默。',
  outlaw: '军刀猛击和手枪射击攒连击点，攒够 3 点开命运骨骰窗口接爆发。',
  hpriest: '治疗术维持血线，圣言术：回可攻可奶，真言术：盾护住被集火的队友。',
  bmonk: '醉酿击和火焰之息攒怒，转为壮胆酒的护盾，扫堂腿留着团控。',
  amage: '奥术冲击读条输出，奥术飞弹瞬发补刀，奥术强化窗口里倾泻。',
  demwarlock: '古尔丹之手和恶魔之火铺伤害，恶魔变形开窗，恐惧留着驱离。',
  augvoker: '蚀空之惧和火焰之息攒精华，黑檀之忆窗口里边打边给队友回血。',
};

// 交战侧重与各战场的主、备岗位。技能顺序和资源条件沿用各专精的技能表。
var SPEC_AI = {
  warrior:      { combat: 'mortalStrike', huntHeal: { radius: 150 }, arathi: ['teamfight', 'reinforce'], canyon: ['intercept', 'attack'], frostpass: ['assault', 'advance'] },
  pwar:         { combat: 'peel',         arathi: ['defend', 'reinforce'],    canyon: ['guard', 'intercept'],  frostpass: ['defend', 'siege'] },
  fwar:          { combat: 'focus',        arathi: ['teamfight', 'skirmish'],  canyon: ['attack', 'intercept'], frostpass: ['assault', 'advance'] },
  hpal:         { combat: 'peel',         arathi: ['teamfight', 'reinforce'], canyon: ['attack', 'guard'],     frostpass: ['assault', 'siege'] },
  retpal:       { combat: 'focus',        arathi: ['teamfight', 'skirmish'],  canyon: ['attack', 'intercept'], frostpass: ['assault', 'siege'] },
  ppal:          { combat: 'peel',         arathi: ['defend', 'reinforce'],    canyon: ['guard', 'intercept'],  frostpass: ['defend', 'siege'] },
  markhunter:   { combat: 'finish',       arathi: ['defend', 'reinforce'],    canyon: ['intercept', 'guard'],  frostpass: ['defend', 'advance'] },
  survhunter:   { combat: 'focus',        arathi: ['skirmish', 'flank'],     canyon: ['attack', 'intercept'], frostpass: ['logistics', 'advance'] },
  bmhunter:     { combat: 'focus',        arathi: ['defend', 'skirmish'],    canyon: ['guard', 'intercept'],  frostpass: ['logistics', 'defend'] },
  assassin:     { combat: 'backline',     arathi: ['skirmish', 'flank'],     canyon: ['attack', 'intercept'], frostpass: ['advance', 'siege'] },
  subtlety:     { combat: 'backline',     arathi: ['flank', 'skirmish'],     canyon: ['attack', 'intercept'], frostpass: ['logistics', 'advance'] },
  outlaw:        { combat: 'backline',     arathi: ['skirmish', 'flank'],      canyon: ['attack', 'intercept'], frostpass: ['advance', 'siege'] },
  discpriest:   { combat: 'peel',         arathi: ['teamfight', 'reinforce'], canyon: ['attack', 'intercept'], frostpass: ['siege', 'assault'] },
  hpriest:       { combat: 'peel',         arathi: ['teamfight', 'reinforce'], canyon: ['attack', 'guard'],     frostpass: ['siege', 'assault'] },
  shadowpriest: { combat: 'focus',        arathi: ['teamfight', 'reinforce'], canyon: ['intercept', 'guard'],  frostpass: ['advance', 'siege'] },
  rstsham:      { combat: 'peel',         arathi: ['teamfight', 'reinforce'], canyon: ['attack', 'guard'],     frostpass: ['siege', 'defend'] },
  elsham:       { combat: 'focus',        arathi: ['teamfight', 'defend'],   canyon: ['intercept', 'guard'],  frostpass: ['siege', 'advance'] },
  ensham:       { combat: 'focus',        arathi: ['skirmish', 'teamfight'], canyon: ['intercept', 'attack'], frostpass: ['siege', 'assault'] },
  firemage:     { combat: 'focus',        arathi: ['teamfight', 'reinforce'], canyon: ['intercept', 'attack'], frostpass: ['siege', 'assault'] },
  frostmage:    { combat: 'control',      arathi: ['defend', 'reinforce'],    canyon: ['guard', 'intercept'],  frostpass: ['defend', 'siege'] },
  amage:         { combat: 'focus',        arathi: ['teamfight', 'reinforce'], canyon: ['intercept', 'attack'], frostpass: ['siege', 'assault'] },
  affwarlock:   { combat: 'spread',       arathi: ['teamfight', 'reinforce'], canyon: ['intercept', 'guard'],  frostpass: ['siege', 'advance'], spread: ['腐蚀术', '痛苦无常'] },
  deswarlock:   { combat: 'focus',        arathi: ['teamfight', 'skirmish'], canyon: ['intercept', 'attack'], frostpass: ['assault', 'siege'] },
  demwarlock:    { combat: 'focus',        arathi: ['teamfight', 'skirmish'],  canyon: ['intercept', 'attack'], frostpass: ['siege', 'advance'] },
  wwmonk:       { combat: 'focus',        arathi: ['skirmish', 'teamfight'], canyon: ['intercept', 'attack'], frostpass: ['assault', 'advance'] },
  bmonk:         { combat: 'peel',         arathi: ['defend', 'skirmish'],     canyon: ['guard', 'intercept'],  frostpass: ['defend', 'siege'] },
  mwmonk:       { combat: 'peel',         arathi: ['teamfight', 'skirmish'], canyon: ['attack', 'intercept'], frostpass: ['advance', 'assault'] },
  gdruid:       { combat: 'peel',         arathi: ['defend', 'skirmish'],    canyon: ['guard', 'attack'],     frostpass: ['defend', 'logistics'] },
  fdruid:       { combat: 'backline',     arathi: ['flank', 'skirmish'],     canyon: ['attack', 'intercept'], frostpass: ['logistics', 'advance'] },
  rdruid:       { combat: 'peel',         arathi: ['teamfight', 'reinforce'], canyon: ['attack', 'guard'],     frostpass: ['advance', 'siege'] },
  bdruid:       { combat: 'spread',       arathi: ['teamfight', 'defend'],   canyon: ['intercept', 'guard'],  frostpass: ['siege', 'defend'], spread: ['月火术'] },
  fdk:          { combat: 'control',      arathi: ['reinforce', 'teamfight'], canyon: ['intercept', 'guard'],  frostpass: ['defend', 'assault'] },
  bdk:          { combat: 'peel',         arathi: ['defend', 'teamfight'],   canyon: ['guard', 'intercept'],  frostpass: ['defend', 'assault'] },
  udk:          { combat: 'focus',        arathi: ['defend', 'teamfight'],   canyon: ['attack', 'intercept'], frostpass: ['siege', 'assault'] },
  havoc:        { combat: 'backline',     arathi: ['flank', 'skirmish'],     canyon: ['attack', 'intercept'], frostpass: ['advance', 'logistics'] },
  vengeance:    { combat: 'peel',         arathi: ['defend', 'reinforce'],    canyon: ['attack', 'guard'],     frostpass: ['assault', 'defend'] },
  devastation:  { combat: 'focus',        arathi: ['teamfight', 'reinforce'], canyon: ['intercept', 'attack'], frostpass: ['siege', 'assault'] },
  preservation: { combat: 'peel',         arathi: ['teamfight', 'reinforce'], canyon: ['attack', 'intercept'], frostpass: ['advance', 'assault'] },
  augvoker:      { combat: 'peel',         arathi: ['teamfight', 'defend'],    canyon: ['intercept', 'guard'],  frostpass: ['siege', 'defend'] },
};

/* ---------- 跳落差（落到硬地）伤害 ----------
   基础摔掉 50% 最大生命，按职业减免：
     · 恶魔猎手 / 唤魔师：滑翔展翼 → fall:0，完全无伤
     · 盗贼 / 德鲁伊：身法轻盈 → fall:0.5，伤害减半（25%）
     · 其余职业：老老实实摔 50%
   fall 写在职业数据里，避免减免规则和职业表两处各自维护。 */
var FALL_BASE = 0.5;
var FALL_MIN_HP = 0.55;   // 血量低于这个比例，不许主动跳落差抄近路

function fallDamageFor(clsKey) {
  const c = CLASSES[clsKey];
  const m = c && typeof c.fall === 'number' ? c.fall : 1;
  return FALL_BASE * m;
}

/* 默认名单：只作为「玩家还没自己配过队伍」时的兜底，15 人。
   队伍不再受 7/5/3 编制约束，想怎么搭就怎么搭；对手阵容走 lineupForMode。

   团战平衡复核：旧默认阵容对随机评级阵容只有 30% 胜率（40 局），
   且换到红方一样 30% —— 说明是阵容本身弱，不是蓝方场地/先手问题。
   旧名单塞了鲜血DK(165)、痛苦术(123)、射击猎(153)三个低输出位，
   治疗位又占了 5 个（4 治疗 + 1 混合恩护）。新名单按评级配比
   4 治疗 / 3 前排 / 2 潜行 / 4 远程 / 2 机动重配，每个位置挑团战
   表现靠前、机制有代表性的专精，目标是和随机评级阵容五五开。 */
var DEFAULT_CLASS_LINEUP = [
  'hpal', 'rdruid', 'preservation', 'discpriest',      // 4 治疗
  'pwar', 'gdruid', 'retpal',                          // 3 前排
  'subtlety', 'fdruid',                                // 2 潜行
  'firemage', 'elsham', 'bdruid', 'devastation',       // 4 远程
  'warrior', 'survhunter',                             // 2 机动
];

function classColor(key) {
  return CLASSES[key] ? CLASSES[key].color : '#C69B6D';
}

var SQUAD_SIZE = 15;

/* ---------- 阵容模式：两种打法生态 ----------
   rated  —— 评级阵容。参照评级战场（10 人常规：3 治疗 + 1 扛旗 + 2 潜行 +
             远近混编）按 15 人放大成 4 治疗 / 3 前排 / 2 潜行 / 4 远程 / 2 机动。
             每个位置在自己的职业池里抽，所以两局不会一模一样，但配比恒定。
             治疗固定 4 个：剩下的位置只从「不会奶的 8 个职业」里出，
             否则前排再带两个混合职业，治疗供给会虚高到 6~7 个。
   random —— 完全随机。15 个位置各自从 20 个专精里抽，允许重复。
             可能一局 7 个治疗打 0 个治疗，也可能两队都没远程。
             这个模式不为平衡负责，是用来测「不讲理阵容」下限的。 */
var RATED_SLOTS = [
  { n: 4, pool: ['discpriest', 'hpal', 'rstsham', 'rdruid', 'mwmonk', 'preservation'] },  // 治疗：恩护
  { n: 3, pool: ['warrior', 'pwar', 'retpal', 'gdruid', 'fdk', 'bdk', 'udk', 'vengeance', 'ensham'] },  // 前排：复仇
  { n: 2, pool: ['assassin', 'subtlety', 'fdruid', 'havoc'] },          // 潜行位：浩劫进池
  { n: 4, pool: ['markhunter', 'bmhunter', 'firemage', 'frostmage', 'affwarlock', 'deswarlock', 'bdruid', 'shadowpriest', 'devastation', 'elsham'] },
  { n: 2, pool: ['havoc', 'warrior', 'assassin', 'survhunter', 'wwmonk'] },
];

function shuffleArr(a, rnd) {
  rnd = rnd || Math.random;
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

var COMP_MODES = [
  { key: 'rated',  name: '评级阵容', hint: '4 治疗 · 3 前排 · 2 潜行 · 4 远程 · 2 机动' },
  { key: 'random', name: '完全随机', hint: '15 个位置各抽各的，极端阵容也会出现' },
];

/* ---------- 专精热度：三档加权抽取 ----------
   按 PVP 热门度分三档（用户 2026-12-06 拍板：5/2/1；分档表 2026-12-06 按真实
   评级战场数据重调——9.0 暗影国度 RBG 标配攻略 + 11.x/12.0 前夕当前赛季
   全服 6086 名评级天梯专精占比（thewowdb Season 42）交叉定档）：
   hot  —— 版本常青：9.0→12.0 每个版本评级都有席位（天梯占比 ≥3.5%，
           或 9.0/10.x 攻略共识主力）。惩戒骑 5.4%/鸟德 5.6%/神牧 5.4%/
           织雾 4.3%/邪DK 3.3%/痛苦 3.3% 升入；武器战 4.9%/戒律 6.8%/
           射击猎 4.4%/刺杀 3.9%/敏锐 4.0%/浩劫/恢复德 保持。
   mid  —— 中坚配置位：奶骑 1.3%（9.0 必带但 11.x 掉档，跨版本中档）、
           冰DK 1.5%（9.0 前排主力后掉档）、火法 1.7%/冰法 2.1%/恢复萨 2.0%
           （9.0 主力后回落）、狂暴战 2.0%/奥法 1.9%（11.x 回升）、
           复仇DH（天梯 0.1% 但扛旗位刚需，与熊德并列保底对）等。
   cold —— 天梯长期垫底 ≤1.6%：生存猎 0.8%/恶魔术 0.7%/血DK 0.5%/
           防骑 0.5%/狂徒 0.5%/增强萨 1.6%/增辉 0.4%/防护战 0.3%/酒仙 0.3%。
   抽取入口：ratedLineup / randomLineup；玩家手动配置的阵容不吃权重。 */
var SPEC_POPULARITY = {
  hot: ['warrior', 'discpriest', 'retpal', 'markhunter', 'assassin', 'subtlety', 'bdruid', 'hpriest', 'mwmonk', 'udk', 'affwarlock', 'rdruid', 'havoc'],
  mid: ['hpal', 'firemage', 'frostmage', 'rstsham', 'shadowpriest', 'deswarlock', 'elsham', 'bmhunter', 'fdruid', 'gdruid', 'fdk', 'fwar', 'amage', 'wwmonk', 'devastation', 'preservation', 'vengeance'],
  cold: ['ppal', 'outlaw', 'ensham', 'demwarlock', 'bmonk', 'bdk', 'augvoker', 'pwar', 'survhunter'],
};
var POP_WEIGHT = { hot: 5, mid: 2, cold: 1 };
var SPEC_POP_TIER = {};
for (var popTier of Object.keys(SPEC_POPULARITY)) {
  for (var popCls of SPEC_POPULARITY[popTier]) SPEC_POP_TIER[popCls] = popTier;
}
function specWeightOf(cls) { return POP_WEIGHT[SPEC_POP_TIER[cls] || 'mid'] || 1; }

/* 地图特殊规则。
   flagCarrier：夺旗图每队自动生成的阵容必须带一个扛旗坦
   （复仇DH/熊德二选一），从前排槽位里强制保留 1 个名额。
   flagPriority：峡谷攻击组编成的软梯队——熊/复仇主力扛旗，
   贼/浩劫DH 次之，法师再次，其余职业最次（法师仍有保命技能
   可临时持旗）。 */
var MAP_SPEC_RULES = {
  canyon: {
    flagCarrier: ['vengeance', 'gdruid'],
    flagPriority: {
      main: ['vengeance', 'gdruid'],
      second: ['havoc'],
      third: ['firemage', 'frostmage', 'amage'],
    },
  },
};
function mapSpecRules(mapId) { return (mapId && MAP_SPEC_RULES[mapId]) || null; }

/* ---------- 击杀顺序表：治疗 > 远程 > 近战 > 坦克 ----------
   全 DPS 共用的集火优先级。坦克/治疗用显式表点名（不用 stat 推断——
   旧的 hp>=1.15 关键词过滤漏掉复仇DH），其余按 role 归档：role ranged
   且不在治疗表里 = 远程档，近战/潜行（scout）= 近战档。
   pickEnemy 按档位打分（KILL_TIER_BONUS），指挥官集火从接战标记里
   按同一顺序选目标，单位消费集火加成（FOCUS_BONUS）——加成设计保证
   档位顺序永远不会被集火压过（见表尾数值推演）。 */
var KILL_ORDER = ['healer', 'ranged', 'melee', 'tank'];
var KILL_TIERS = {
  tank: ['pwar', 'ppal', 'bmonk', 'gdruid', 'bdk', 'vengeance'],
  healer: ['hpal', 'discpriest', 'rdruid', 'rstsham', 'mwmonk', 'preservation', 'hpriest'],
};
/* 两级语义（都是加到 distance 上的惩罚）：
   档位惩罚 KILL_TIER_PENALTY —— 档位差 180 压过一切集火/距离项：
   够得着的敌人里严格按 治疗>远程>近战>坦克 选，距离只在同档内比；
   集火惩罚 FOCUS_BONUS 140 —— 同档内压过距离差，但 140 < 180 永远
   不跨档（集火坦克也抢不过够得着的治疗，这就是「也要遵循顺序」）；
   补刀线 FINISH_BONUS 700 —— 20% 血以下压过档位（收人头优先），
   与阿拉希既有的「补刀优先」哲学一致。 */
var KILL_TIER_PENALTY = { healer: 0, ranged: 180, melee: 360, tank: 540 };
var FOCUS_BONUS = 140;
var FINISH_BONUS = 700;
function killTierOf(clsKey, role) {
  if (KILL_TIERS.healer.indexOf(clsKey) >= 0) return 'healer';
  if (KILL_TIERS.tank.indexOf(clsKey) >= 0) return 'tank';
  if (role === 'ranged') return 'ranged';
  return 'melee';   // 近战/潜行同档
}

function pickWeighted(pool, rnd) {
  let total = 0;
  for (let i = 0; i < pool.length; i++) total += specWeightOf(pool[i]);
  let r = rnd() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= specWeightOf(pool[i]);
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

function randomLineup(rnd, size = SQUAD_SIZE, mapId) {
  rnd = rnd || Math.random;
  const rules = mapSpecRules(mapId);
  const out = [];
  for (let i = 0; i < size; i++) {
    // 夺旗图：完全随机也保底一个扛旗坦，防止抽出一队没坦守不住旗
    if (rules && rules.flagCarrier && i === 0) {
      out.push(rules.flagCarrier[Math.floor(rnd() * rules.flagCarrier.length)]);
    } else {
      out.push(pickWeighted(CLASS_ORDER, rnd));
    }
  }
  return out;
}

function ratedLineup(rnd, counts, mapId) {
  if (counts == null) counts = RATED_SLOTS.map(slot => slot.n);
  rnd = rnd || Math.random;
  const rules = mapSpecRules(mapId);
  const out = [];
  for (const [i, g] of RATED_SLOTS.entries()) {
    const count = counts[i];
    // 扛旗坦保底：该槽组池子里含复仇/熊德时，留 1 个名额只抽保底对
    let reserved = 0;
    if (rules && rules.flagCarrier && count > 0
        && g.pool.some(k => rules.flagCarrier.indexOf(k) >= 0)) reserved = 1;
    if (reserved) out.push(rules.flagCarrier[Math.floor(rnd() * rules.flagCarrier.length)]);
    for (let j = reserved; j < count; j++) out.push(pickWeighted(g.pool, rnd));
  }
  return shuffleArr(out, rnd);
}

function lineupForMode(mode, rnd, size = SQUAD_SIZE, counts, mapId) {
  return mode === 'random' ? randomLineup(rnd, size, mapId) : ratedLineup(rnd, counts, mapId);
}

function compModeOf(key) {
  for (const m of COMP_MODES) if (m.key === key) return m;
  return COMP_MODES[0];
}

/* ---------- 物资箱：每个据点附近刷一个，谁先蹭到算谁的 ---------- */
var CRATE_PICK_R = 28;      // 碰到箱子的距离
var CRATE_BUFF = 15;        // 增益持续秒数
var CRATE_DMG = 1.25;       // 伤害 +25%
var CRATE_SPD = 2.0;        // 速度 +100%
var CRATE_HEAL = 0.30;      // 每秒回 30% 最大生命，持续到增益结束或回满

/* 三种物资，箱盖上的标记各不相同：疗愈=一片叶子，疾行=一只短靴，锋锐=一把剑。
   颜色也分开（绿 / 蓝 / 橙），混战里扫一眼就知道这个箱子值不值得绕。
   以前三种效果绑在同一个箱子上，捡什么都一样，也就没得选。 */
var CRATE_TYPES = [
  { key: 'heal',  name: '疗愈', color: '#7BE07B', icon: 'leaf',  w: 0.36 },
  { key: 'spd',   name: '疾行', color: '#7CC7FF', icon: 'boot',  w: 0.32 },
  { key: 'dmg',   name: '锋锐', color: '#FF9A5C', icon: 'sword', w: 0.32 },
];
/* 捡箱子的意愿：多远之内会为它改道。
   拾取半径只有 28，以前「顺路蹭到」基本靠运气；现在指挥会专门派人去拿。 */
var CRATE_SEEK_R = 200;

function crateTypeOf(key) {
  for (var i = 0; i < CRATE_TYPES.length; i++) if (CRATE_TYPES[i].key === key) return CRATE_TYPES[i];
  return CRATE_TYPES[0];
}
function crateNameOf(key) { return crateTypeOf(key).name; }
function rollCrateType(rnd) {
  const r = (rnd || Math.random)();
  let acc = 0;
  for (let i = 0; i < CRATE_TYPES.length; i++) {
    acc += CRATE_TYPES[i].w;
    if (r <= acc) return CRATE_TYPES[i].key;
  }
  return CRATE_TYPES[CRATE_TYPES.length - 1].key;
}

/* ---------- 性格：决定进攻 / 守点 / 回防 的取舍 ----------
   push   抢新点的倾向
   hold   留在自己点上的倾向
   recall 己方点被抢时回防的倾向
   chase  敌人靠近时脱离岗位去追的倾向
   home   只肯在己方控制点附近活动（死守型）
   foodAt 血量低于这个比例才坐下来吃喝；恢复量对所有人一样 */
/* sneak：盗贼潜行时「想不想去偷点」。高的专挑没人守的点摸过去，
   低的宁可跟着大部队打团战。只对带 stealth 的职业生效。 */
/* 性格还决定远程怎么打：kite 越高越爱「打带跑」——开完火趁冷却往后撤，
   把交战距离始终压在射程边缘；越低越像站桩炮台，站在点上一直放，
   只有被贴到近身才不情愿地挪一步。近战/机动职业不读这个字段。 */
var KITE_DEFAULT = 0.45;

/* 性格的第七个轴：开旗时被骚扰怎么办。
   hold  —— 顶着开：只有血掉到危险线、或者近战已经贴到身上才放手；
            单发小伤害不会打断读条（掉一点进度而已）。死守、稳重型。
   drive —— 先驱逐：只打旗圈里的敌人，把人赶出圈就回去接着开，
            绝不追出圈外。死忠、游击型。
   chase —— 追杀：谁打我我就追出去弄死他，打完再回来开。勇猛、猎手型。
   以前所有人都是「有敌人就先打完」，等于全场都是 chase，
   混战里旗永远开不动（实测开旗成功率只有 29%）。 */
/* chargeAtMul：冲锋触发门槛乘数（仅猎手 0.8）——门槛基线 62px≈21 码，
   猎手爱追落单的，17 码就开始冲。其余性格不填 = 1.0，行为不变。 */
var TRAITS = {
  brave:  { key: 'brave',  name: '勇猛', push: 1.58, hold: 0.58, recall: 0.70, chase: 1.35, foodAt: 0.30, sneak: 0.15, kite: 0.15, cap: 'drive', desc: '见点就冲，站着对轰' },
  steady: { key: 'steady', name: '稳重', push: 0.88, hold: 1.45, recall: 1.05, chase: 0.78, foodAt: 0.50, sneak: 0.25, kite: 0.50, cap: 'hold',  desc: '占住就守，略微拉扯' },
  loyal:  { key: 'loyal',  name: '死忠', push: 0.92, hold: 1.10, recall: 1.90, chase: 0.92, foodAt: 0.45, sneak: 0.30, kite: 0.35, cap: 'drive', desc: '哪丢了就往哪冲' },
  roam:   { key: 'roam',   name: '游击', push: 1.28, hold: 0.68, recall: 0.82, chase: 1.12, foodAt: 0.40, sneak: 1.00, kite: 0.95, cap: 'drive', desc: '专挑没人守的点，全程风筝' },
  turtle: { key: 'turtle', name: '死守', push: 0.32, hold: 1.90, recall: 0.58, chase: 0.42, foodAt: 0.70, sneak: 0.05, kite: 0.10, cap: 'hold',  home: true, desc: '半步不离自己的点' },
  hunter: { key: 'hunter', name: '猎手', push: 1.22, hold: 0.80, recall: 0.62, chase: 1.75, foodAt: 0.35, sneak: 0.55, kite: 0.80, cap: 'chase', chargeAtMul: 0.8, desc: '专挑落单的追，边追边放' },
};

/* 性格面板上的说明：开旗时被骚扰的处理方式 */
var CAP_STYLE_TEXT = {
  hold: '开旗时顶着打，先把旗按完',
  drive: '开旗时先把圈里的赶出去，赶不动就硬按',
  chase: '开旗时谁动手就追谁，打完再回来',
};

/* ---------- 阿拉希正宗守点表（15v15 高端实战分工） ----------
   每个点只留固定人数的常驻守军，其余全部是机动部队 —— 这是「不许全员
   死蹲」的根：以前太平点按 1–2 人兜底、被骚扰就堆到 5–6 人，十五个人里
   有五六个钉在旗下不动，剩下的人也不够冲点。
     · bs   铁匠铺：全图交通枢纽，1–2 人常驻，治疗 > 控场远程 > 功能近战
     · mill 伐木场：高地单守，带打断/减速的远程（猎人/法师/鸟德）
     · mine 金矿  ：死角单守，高机动、能风筝、只求拖时间
     · farm 农场  ：平原单守，近战牵制、能自保脱战
     · st   兽栏  ：纯进攻跳板，开完旗直接走人，有敌情再回防
   增援只允许三种情况：守军阵亡、敌方 2 人以上集火、敌方持续强行开旗；
   敌情一消失，多出来的人立刻回机动位。 */
var NODE_DEF = {
  bs:   { min: 1, max: 2 },
  mill: { min: 1, max: 1 },
  mine: { min: 1, max: 1 },
  farm: { min: 1, max: 1 },
  st:   { min: 1, max: 1 },   // 马厩也要常驻 1 人：0 守军实测 50 局里 55% 时间空无一人，最长 76s
};
var DEF_REINFORCE_MAX = 2;

/* 性格 ↔ 点位绑定：死守/稳重守死角与马厩，死忠去铁匠铺，游击/猎手看农场，
   勇猛绝不守点（全程机动进攻）。 */
var DEF_TRAITS = {
  turtle: ['mine', 'mill', 'st'],
  steady: ['mine', 'mill', 'st'],
  loyal:  ['bs'],
  roam:   ['farm'],
  hunter: ['farm'],
  brave:  [],
};

/* ---------- 脱战吃喝：魔兽式坐下吃喝，不是自己慢慢回 ----------
   脱战几秒后原地坐下吃 6 秒，共回 40% 最大生命；移动/挨打立刻中断，
   已经回到的血保留。性格只决定「低于多少血才吃」，不影响恢复量。 */
var FOOD_DELAY = 3.0;   // 脱战多久才坐下来
var FOOD_TIME = 6.0;    // 吃喝持续时间，期间原地不动
var FOOD_HEAL = 0.40;   // 一轮吃喝总共回 40% 最大生命
var FOOD_CD = 14;       // 两轮吃喝之间的间隔，避免反复原地吃
var FOOD_SAFE_R = 130;  // 这个半径内有看得见的敌人就不坐下，先躲开（比远程射程略大）

// 死守型只占少数，否则开局没人去抢点
var TRAIT_POOL = ['brave', 'brave', 'steady', 'steady', 'loyal', 'loyal', 'roam', 'roam', 'turtle', 'hunter', 'hunter'];
var PUSHY = ['brave', 'roam', 'hunter'];
var HOLDY = ['steady', 'loyal', 'turtle'];

/* ---------- 战术卡：暂未启用，保留定义方便以后恢复 ---------- */
var CARDS = [
  { id: 'line',    name: '重甲阵线', desc: '近战 +3 · 远程 −3', comp: { melee: 3, ranged: -3 } },
  { id: 'volley',  name: '箭雨',     desc: '远程 +3 · 近战 −3', comp: { ranged: 3, melee: -3 } },
  { id: 'outride', name: '斥候队',   desc: '机动 +3 · 远程 −3', comp: { scout: 3, ranged: -3 } },
  // 微调卡：一次只挪一两个人，凑阵容时更灵活（公平模式下没有加成卡，全靠这几张）
  { id: 'shield',  name: '盾墙',     desc: '近战 +1 · 远程 −1', comp: { melee: 1, ranged: -1 } },
  { id: 'quiver',  name: '补箭',     desc: '远程 +1 · 近战 −1', comp: { ranged: 1, melee: -1 } },
  { id: 'trail',   name: '斥候小路', desc: '机动 +2 · 近战 −2', comp: { scout: 2, melee: -2 } },
  { id: 'road',    name: '疾行道',   desc: '全员移动 +12%',     buff: { spd: 1.12 } },
  { id: 'banner',  name: '战旗',     desc: '开旗速度 +22%',     buff: { cap: 1.22 } },
  { id: 'medic',   name: '战地医疗', desc: '复活间隔 −22%',     buff: { respawn: 0.78 } },
  { id: 'plate',   name: '精铁甲',   desc: '全员生命 +14%',     buff: { hp: 1.14 } },
  { id: 'whet',    name: '磨刀石',   desc: '全员攻击 +12%',     buff: { atk: 1.12 } },
  { id: 'rally',   name: '集结号',   desc: '初始资源 +40',      buff: { head: 40 } },
];

/* ---------- 编队 ---------- */
function rollTrait(rnd) {
  return TRAIT_POOL[Math.floor(rnd() * TRAIT_POOL.length)];
}

/* 保证每队都有能攻的和能守的，剩下随便随机 */
function balanceTraits(list, rnd) {
  let np = 0, nh = 0;
  for (const t of list) {
    if (PUSHY.indexOf(t) >= 0) np++;
    if (HOLDY.indexOf(t) >= 0) nh++;
  }
  const need = Math.min(4, Math.floor(list.length / 4) + 2);
  let guard = 0;
  while (np < need && guard++ < 60) {
    const i = list.findIndex(t => PUSHY.indexOf(t) < 0);
    if (i < 0) break;
    list[i] = PUSHY[Math.floor(rnd() * PUSHY.length)];
    np++;
  }
  guard = 0;
  while (nh < need && guard++ < 60) {
    const i = list.findIndex(t => HOLDY.indexOf(t) < 0);
    if (i < 0) break;
    list[i] = HOLDY[Math.floor(rnd() * HOLDY.length)];
    nh++;
  }
  return list;
}

/* 按战场人数生成队伍。没有有效名单时用该战场的默认阵容。 */
function makeSquad(comp, rnd, lineup, size = SQUAD_SIZE, fallback = DEFAULT_CLASS_LINEUP) {
  rnd = rnd || Math.random;
  const list = (lineup && lineup.length === size ? lineup : fallback).slice();
  // 打乱职业顺序，别让性格和职业绑死
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = list[i]; list[i] = list[j]; list[j] = t;
  }
  const roles = list.map(k => CLASSES[k] ? CLASSES[k].role : 'melee');
  const traits = balanceTraits(list.map(() => rollTrait(rnd)), rnd);
  return list.map((k, i) => ({ cls: k, role: roles[i], trait: traits[i] }));
}

/* 敌方随波次变得更精锐（只加数值，不再改编制：
   阵容现在由 COMP_MODES 决定，见 lineupForMode） */
function enemyBuff(wave) {
  const k = Math.max(0, wave - 1);
  return {
    // 第一战对阵的是「散兵」，越往后越是成建制的精锐
    hp: 0.90 + k * 0.052 + Math.pow(k, 1.45) * 0.0034,
    atk: 0.90 + k * 0.042 + Math.pow(k, 1.45) * 0.0029,
    spd: 1 + Math.min(0.20, k * 0.008),
  };
}

function compTotal(c) {
  return (c.melee | 0) + (c.ranged | 0) + (c.scout | 0);
}

/* 应用一张战术卡：暂未接入主流程；同类加成第二次起只给 72% 的效果 */
function applyCard(run, card) {
  if (card.comp) {
    for (const k in card.comp) run.comp[k] = (run.comp[k] | 0) + card.comp[k];
  }
  if (card.buff) {
    run.stacks = run.stacks || {};
    for (const k in card.buff) {
      if (k === 'head') {
        run.buffs.head = (run.buffs.head || 0) + card.buff.head;
        continue;
      }
      const n = (run.stacks[k] = (run.stacks[k] || 0) + 1);
      const f = Math.pow(0.72, n - 1);
      run.buffs[k] = (run.buffs[k] || 1) * (1 + (card.buff[k] - 1) * f);
    }
  }
  run.picks = run.picks || [];
  run.picks.push(card.id);
}

if (typeof module === 'object' && module.exports) module.exports = { CLASSES, CLASS_ORDER, CLASS_FAMILY };
