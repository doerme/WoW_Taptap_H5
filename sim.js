/* 共用职业、单位和战斗结算。战场通过独立实例提供地图与目标规则。 */

function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

var TRAVEL_DELAY = 2.0;  // 旅行形态：脱战多久才变旅行（真实是脱战即可，这里留一点反应时间避免边缘反复横跳）
var TRAVEL_SAFE_R = 130; // 旅行形态：这个半径内有可见敌人就退回熊形态（同吃喝安全半径）
var FOOT_SPEED = 0.5;
var EPIC_MOUNT_SPEED = 2;
/* 坐骑速度全职业一致：骑乘时不再按职业脚程（盗贼/DH 120、近战 84、法系 74）
   折算，而是统一用 MOUNT_SPEED 绝对速度 —— 现实里也没人骑马比马本身快。 */
var MOUNT_SPEED = 84;
var MOUNT_COMBAT_DELAY = 3;
const MOUNT_THREAT_DELAY = 3;
var SPELL_RELEASE_POSE_TIME = 0.30;
const CONTROL_JUMP_DURATION = 0.5;
const CONTROL_JUMP_HEIGHT = 10;
const CONTROL_RANGE_MESSAGE = '目标超出射程';
const CONTROL_SKILL_SLOTS = ['attacks', 'heal', 'burst', 'survival', 'tactical', 'interrupt', 'support',
  'mobility', 'mitigate', 'taunt', 'breath', 'fur', 'springTotem'];
const CONTROL_COOLDOWNS = { burst: 'burstCd', survival: 'survCd', tactical: 'tacCd', interrupt: 'intCd',
  support: 'suppCd', mobility: 'mobCd', taunt: 'tauntCd', fur: 'furAt', springTotem: 'springCd' };

/* ---------- 指挥命令层（命令总线，AI 指挥官与未来玩家指挥共用）----------
   指挥官只是「命令源」之一：所有命令带 source / priority 走同一条总线，
   下游的仲裁、执行器、单位 AI 对来源完全无感。
   四级优先级：物理硬状态 > 命令 > 生存反射(2s) > 单位意愿。 */
var CMD_PRIORITY = { player: 100, script: 90, ai_commander: 80 };
/* commanderMode → 各边指挥官开关（reset 时用；运行期由托管开关改写） */
function commanderModeSides(mode) {
  return mode === 2 ? { p: true, e: true }
    : mode === 1 ? { p: true, e: false }
    : { p: false, e: false };
}
var CMD_REFLEX = 2.0;      // 生存反射：挨打后 2 秒内允许还手/追击，之后必须归队
var CMD_THINK_MIN = 5.5;   // 指挥官慢思考节拍下限
var CMD_THINK_VAR = 2.5;   // 上限 = MIN + VAR（5.5~8 秒）
var CMD_INTENT_MIN = 8;    // 意图最短存活 8 秒：8 秒内只补兵，不推翻重来
var CMD_LIFE = 30;         // 任务单默认寿命，到期自动交还调度器
var CMD_DELAY_MIN = 2.0;   // 通信延迟（模拟「下达后由 AI 自行执行」）
var CMD_DELAY_VAR = 2.0;
var PC_LIFE = 18;          // 玩家任务单寿命：短命令，绝不把人全时锁死（B1 的教训）

/* ---------- 玩家文字指令表（只表达意图，不做鼠标微操） ----------
   玩家写「谁 + 干什么 + 去哪」，解析成一条 source='player' 的普通任务单，
   走与 AI 指挥官完全相同的命令总线。 */
var PC_NODE_ALIAS = [
  ['伐木场', '伐木', '木场', 'fm', 'mill', '木'],
  ['矿洞', '金矿', '矿坑', 'kd', '矿', 'mine'],
  ['铁匠铺', '铁匠', 't', '铁', 'bs', '中路', '中央'],
  ['农场', '农', 'nc', 'farm'],
  ['马厩', '兽栏', 'sl', '马', 'st'],
];
/* 别名按长度倒序匹配；组的先后决定同长度时的优先级 */
var PC_VERB_ALIAS = [
  ['偷点', '潜行偷', '绕后', '偷', 'steal'],
  ['撤退', '撤回', '退守', '撤', 'retreat'],
  ['回防', '回去', '防守', '守住', '别丢', '别放', '别让', '守', '护', 'defend'],
  ['支援', '增援', '策应', '帮', 'support'],
  ['集结', '集合', '汇合', 'regroup'],
  ['突击', '冲击', '进攻', '拿下', '抢', '攻', '打', '推', 'assault'],
];
var PC_VERB_OF = ['steal', 'retreat', 'defend', 'support', 'regroup', 'assault'];
var PC_TRAIT_ALIAS = [['勇猛', 'brave'], ['稳重', 'steady'], ['死忠', 'loyal'],
  ['游击', 'roam'], ['死守', 'turtle'], ['猎手', 'hunter']];
var PC_CN_NUM = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };

/* 法术派系表：烙印加成按伤害派系分流 —— 法术系吃魔法烙印，
   其余（物理/无标注的平砍、宠物咬）吃物理烙印。 */
var SPELL_SCHOOLS = { fire: 1, lightning: 1, bolt: 1, storm: 1, frost: 1,
  water: 1, arcane: 1, holy: 1, shadow: 1, fel: 1, nature: 1, spell: 1 };
function isSpellSchool(sc) { return !!sc && !!SPELL_SCHOOLS[sc]; }

function spellHandSchool(skill, fallback = 'arcane') {
  return skill?.handGlowSchool || skill?.fxSchool || skill?.style || fallback;
}

/* 下落展翅的职业：DH（滑翔）、唤魔师（双翼）、平衡德（枭形态）。
   跳落差时推 wings 特效，渲染层展开翅膀做缓慢飘落表现。 */
var WING_GLIDE = { havoc: 1, vengeance: 1, devastation: 1, preservation: 1, bdruid: 1 };

/* ---------- AI 硬安全规则（修改点：优先级高于性格权重，性格只能打分、不能推翻）----------
   修三类智障行为：大路中间喝水 / 看见敌人路过不打 / 无脑追击被风筝拉扯。 */
var VISION_R = 210;      // 通用视野半径（与守点视野、开旗手视野对齐）：进视野的敌人必须触发交战判定
var BLOB_SIZE = 3;       // 视野内敌人聚到这个数量算「敌方大团」
var BLOB_R = 170;        // 大团判定：以任一敌人为圆心数邻居的聚拢半径
var CHASE_MAX_BASE = 300;// 追击距离上限基数：chase 权重只决定「愿不愿意追」，上限由硬规则钉死
var CHASE_MAX_PER = 90;  // 每 1 点 chase 权重额外放宽的追击距离（猎手追得远，死守追得近）
var CHASE_GIVEUP = 1.6;  // 放弃追击后这几秒不再锁同一个人，防止「放弃→再锁定」原地抽风

/* 点到线段的距离：判断大团是否挡在「我 → 目标点」的必经路上 */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
var Simulation = {
  field: FIELD,
  onSpawn() {},
  onRespawn() {},
  onDeath() {},
  populateObjectives() {},
  updateBattlefieldAlerts() {},
  updateBattlefieldSupplies() {},
  beforeProjectiles() {},
  afterProjectiles() {},
  carriesObjective() { return false; },
  canControl() { return true; },
  moveControlled(unit, dx, dy, dt) {
    this.moveTo(unit, unit.x + dx * 100, unit.y + dy * 100, dt, 1, true, undefined, true);
  },
  controlObjective() { return false; },
  walkControlledLayer(unit, dx, dy, dt, edges, canWalk, transitFor) {
    const floor = unit.floor || null;
    const active = edges.find(edge => unit.ramp === (edge.id ?? edge));
    if (active) {
      const { a, b } = active;
      const projection = ((b.x - a.x) * dx + (b.y - a.y) * dy) / Math.hypot(b.x - a.x, b.y - a.y);
      if (Math.abs(projection) < 0.01) return;
      const end = projection > 0 ? b : a;
      if (Math.hypot(end.x - unit.x, end.y - unit.y) < 0.01) {
        unit.floor = end.floor || null;
        unit.ramp = unit.transit = null;
        return;
      }
      unit.transit = transitFor(end);
      this.advance(unit, end, dt * Math.abs(projection), 1);
      return;
    }

    const reach = this.movementSpeed(unit) * dt;
    const entryReach = reach + (this.control?.touchMovement ? 10 : 3);
    for (const edge of edges) {
      const { a, b } = edge;
      const from = (a.floor || null) === floor ? a : b;
      const end = from === a ? b : a;
      if ((from.floor || null) !== floor
          || Math.hypot(from.x - unit.x, from.y - unit.y) > (edge.entryTolerance ?? entryReach)) continue;
      const projection = ((end.x - from.x) * dx + (end.y - from.y) * dy) / Math.hypot(end.x - from.x, end.y - from.y);
      if (projection < 0.45 || !canWalk(unit, from)) continue;
      this.dismount(unit);
      unit.x = from.x; unit.y = from.y;
      unit.ramp = edge.id ?? edge;
      unit.transit = transitFor(end);
      this.advance(unit, end, dt * projection, 1);
      return;
    }

    const step = { x: unit.x + dx * reach * 1.12, y: unit.y + dy * reach * 1.12, floor: unit.floor };
    this.advance(unit, step, dt, 1);
  },
  respawnAtFor() { return this.nextRespawn; },
  inWater() { return false; },
  canMountAt(u) { return !this.inWater(u.x, u.y); },
  mountCastTime: 3,
  layerAt() { return 0; },
  canAffect() { return true; },
  battlefieldAllowsAlternateTarget() { return true; },
  distanceBetween(a, b) { return dist(a.x, a.y, b.x, b.y); },
  mapPosition() { return {}; },
  petSpawnPoint(unit) {
    return { x: unit.x + (unit.side === 'p' ? -18 : 18), y: unit.y + 10, ...this.mapPosition(unit) };
  },
  displace(unit, x, y) { unit.x = x; unit.y = y; },
  movePet(pet, anchor, x, y) { this.displace(pet, x, y); },
  projectileSight(shot, target) {
    return this.sight(shot.originX, shot.originY, shot.originHeight,
      target.x, target.y, this.elevationAt(target.x, target.y, target) + 12);
  },
  hotZone() { return false; },
  nearFlag() { return false; },
  prepareKnockback() { return null; },
  finishKnockback() {},
  interruptObjective() {},
  knockOffScore() { return 0; },

  /* ---- 指挥命令层状态（我们的功能：B3 指挥官 + 玩家命令）----
     默认关闭（headless 回归保持旧调度器语义），UI 开局传 commanderMode:1/2 打开。
     2 = 双方都上。意图按 side 存，只指向当前主命令；玩家接管不残留幽灵命令。 */
  commanderMode: 0,
  supportsPlayerCommand: false,
  orders: [], reports: [], cmdSeq: 1,
  cmdThinkT: { p: 9, e: 9 },
  cmdIntent: { p: null, e: null },
  cmdFocus: { p: null, e: null },   // 指挥官集火指令：side → { id, at }
  focusMarks: [],                   // 接战标记：冲锋/拉拽成功时记录，集火候选池
  cmdStat: null,
  /* 团队框架：8 小队 × 5 人（15 人全编入，无预备队）；每队可挂一条持续命令，
     新拖进队的人自动继承（编队 = 指挥单位，不编队 = AI 自由发挥）。 */
  raidSquads: null, raidOrders: null, raidUnitOrders: null,
  lineMode: 1,           // 去向虚线：0 关 / 1 仅赶路（默认）/ 2 全部

  reset(opts) {
    this.releaseControl();
    opts = opts || {};
    this.units = []; this.shots = []; this.fx = []; this.events = [];
    this.zones = [];    // 日光术：定点沉默区域，逐帧给区内敌人续沉默
    this.crates = [];
    this.revivalPulses = new Map();
    this.totems = [];   // 萨满图腾：独立实体，有位置/血量/范围效果，只吃单体与平砍
    this._pendingRez = [];   // 复生（平衡德）战复队列：kill 挂单，step 结算
    this.pets = [];     // 兽王猎宠物：猎人的附属战斗单元，不进 units、不跑完整 AI
    this.gates = [];    // 恶魔之门：成对实体，A 进 B 出，友方有独立内置 CD
    this.t = 0; this.over = false; this.winner = null; this.reason = '';
    this.score = { p: this.startingScore(opts), e: 0 };
    this.resetObjectives(opts);
    this.scoreTarget = opts.target || this.defaultTarget;
    this.timeLimit = opts.time || this.defaultTime;
    this.respawnEvery = opts.respawnEvery || this.defaultRespawn;
    this.nextRespawn = this.firstRespawn;
    this.capMul = { p: 1, e: 1 };
    this._reflecting = false;
    this.uid = 1;
    this.allocTimer = 0;
    this.wave = opts.wave || 1;
    /* 命令总线状态：每次开局彻底清空，绝不跨局残留 */
    this.commanderMode = opts.commanderMode != null ? opts.commanderMode : 0;
    /* 每边指挥官开关：commanderMode 兼容旧语义（1=仅我方 / 2=双边），
       运行期由指挥托管开关改写 cmdSides.p ——
       托管开 = 我方 AI 指挥官调度未受令的部队，玩家命令优先。
       托管关 = 我方按常规调度，玩家可点常用话术。 */
    this.cmdSides = commanderModeSides(opts.commanderMode);
    this.delegate = this.cmdSides.p;
    this.orders = []; this.reports = []; this.cmdSeq = 1;
    this.raidSquads = { p: null, e: null };
    this.raidOrders = { p: new Array(8).fill(null), e: new Array(8).fill(null) };
    /* 个人覆盖：unitId → { orderId, squad, verb, node, until }。
       与队伍命令分开记账，取消个人指令才能把人挂回原队伍命令。 */
    this.raidUnitOrders = { p: {}, e: {} };
    this.cmdThinkT = { p: 9, e: 9 };
    this.cmdIntent = { p: null, e: null };
    this.cmdFocus = { p: null, e: null };
    this.focusMarks = [];
    this.lineMode = opts.lineMode != null ? opts.lineMode : 1;
    this.cmdStat = { issued: 0, activated: 0, refused: 0, achieved: 0,
      arrived: 0, fastArrive: 0, obeySamples: 0, obeyHits: 0, expired: 0,
      playerIssued: 0, playerAchieved: 0, playerRefused: 0, aiOverridden: 0 };
    this.stat = { drops: 0, glide: 0, softDrop: 0, hardDrop: 0, splash: 0, revenge: 0, ramp: 0, crates: 0, food: 0, skills: 0, heals: 0, casts: 0, stealthCaps: 0, spotted: 0, breakAtk: 0, breakHit: 0, breakCap: 0, breakFood: 0, knockoff: 0, sdProc: 0, momProc: 0, momKill: 0 };
    this.populateObjectives();
  },

  add(side, roleKey, traitKey, buffs, clsKey) {
    const role = ROLES[roleKey];
    const cls = CLASSES[clsKey] || CLASSES.warrior;
    const st = cls.stat || {};
    const b = buffs || {};
    /* 远程射程按职业分档（猎人 40 码 / 法系 35 码 / 唤魔师 25 码），
       近战与机动职业照旧用 ROLES 的贴身距离。
       keep 是「想保持的间距」，原本写死 90（30 码），唤魔师射程只有 75，
       沿用 90 会出现「一直后退却永远打不到」，所以按射程同比派生。 */
    const rng = roleKey === 'ranged' && rangeYdOf(clsKey)
      ? rangeYdOf(clsKey) * YARD
      : role.range;
    const keepR = roleKey === 'ranged' ? Math.min(role.keep, rng * 0.78) : (role.keep || 0);
    const u = {
      id: this.uid++,
      side, role: roleKey, trait: traitKey,
      cls: CLASSES[clsKey] ? clsKey : 'warrior',
      maxHp: Math.round(role.hp * (st.hp || 1) * (b.hp || 1)),
      hp: 0,
      atk: role.atk * (st.atk || 1) * (b.atk || 1),
      speed: role.speed * (st.spd || 1) * (b.spd || 1),
      range: rng,
      keep: keepR,
      // 打带跑倾向：性格决定，0=站桩炮台，1=全程风筝（近战职业不读）
      kite: (TRAITS[traitKey] && TRAITS[traitKey].kite != null)
        ? TRAITS[traitKey].kite : KITE_DEFAULT,
      kiting: false,    // 这一帧是不是正在后撤（给 UI 用）
      kiteMode: '',     // 'run' = 冷却里主动风筝 / 'panic' = 被贴身逃生
      /* 修改点（远程 panic 有效性校验）：连续贴脸 panic 的帧数 + 开始 panic 时的距离。
         用来判断「后撤到底拉没拉开距离」——近战比远程快时，硬跑只会把出手分支饿死，
         连着 panic 却拉不开就该放弃傻跑、改用瞬发/控制反制。 */
      panicFrames: 0,
      panicD0: 0,
      cd: 0,
      x: 0, y: 0,
      task: this.startingTask,
      state: 'move',
      /* 指挥命令：当前受领的任务单 / 生存反射到期 / 受令时刻。
         命令只钉「去哪、干什么」，不改战斗打法。 */
      order: null, orderReflexT: 0, orderAt: 0,
      tgt: null,
      engaged: 0,
      dead: false, deadT: 0, respawnAt: 0,
      hitFlash: 0, sway: Math.random() * 6.28,
      wanderT: Math.random() * 3,
      wx: 0, wy: 0,
      kills: 0,
      /* 赛后统计：整局累计，复活不清零 */
      dmgDone: 0, healDone: 0, dmgTaken: 0, deaths: 0,
      nav: null,
      capSince: 0,
      /* 开旗读条：每个单位一条独立进度，同阵营/敌方可以同时读、互不共享。
         谁先读完谁拿旗，其余人的条立刻清空。 */
      capNode: null,    // 正在开的旗（节点对象）；没在开就是 null
      capT: 0,          // 自己这一条已经读了多久（秒）
      capNeed: 0,       // 读完需要的总时长（中立旗 / 敌方旗）
      capLockT: 0,      // 自己被打断后的短暂重开冷却（不影响别人）
      lastRamp: null,
      h: -1,            // 当前高度层：-1 低地 / 0,1 台地 / 'r' 坡道
      lastHitId: 0,     // 刚被谁打的：近战不能站着挨射
      lastHitT: -99,
      revengeT: 0,      // 这段时间里优先回手打射手
      fightHoldT: 0,    // 刚脱离开旗去打架，短时间内别立刻回头读条
      dropT: -99,       // 上次跳崖的时间
      dryUntil: 0,      // 在这之前老实走桥，别又一步蹚回水里
      lastFightT: 0,    // 上次交手/挨打，用来算脱战回血
      capBreak: 0,      // 开旗被打断的次数（连着被打断就改硬顶）
      driveT: 0,        // 驱逐型开始赶人的时刻（赶三秒就回头开旗）
      capBreakT: 0,     // 上次被打断的时刻
      stealth: false,   // 盗贼潜行中：真隐身，5 码内才有几率被察觉
      stealthT: 0,      // 上次破潜的时刻，破潜后要等一会儿才能再潜
      spotted: false,   // 这一帧是不是刚被察觉（给 UI 用）
      seenBy: {},       // 敌人 id → 察觉到期时刻（察觉不等于现形）
      seeAt: 0,         // 下次判定「有没有人看见」的时刻
      dmgT: 0,          // 锋锐（伤害）增益到期时刻
      spdT: 0,          // 疾行（物资箱）增益到期时刻
      hasteT: 0, hasteMul: 0,   // 技能移速增益：到期时刻 / 加成倍率（和物资箱分开，可叠加）
      healT: 0,         // 疗愈（持续回血）到期时刻
      buffKind: '',     // 最近吃到的物资种类，只给 UI 上色用
      buffColor: '#f4ce6e',
      crate: null,      // 指挥部派去捡的那个箱子（object），到了就自动上手
      crateT: 0,        // 这趟捡箱子的截止时刻，超时就放弃
      skillCd: 0,       // 保留字段：旧职业大招冷却，新技能用 burstCd
      atkCd: {},        // 攻击技独立冷却（审判 6s 等）：按技能名记到期时刻
      healCutT: 0,      // 致死打击：受到治疗减半的到期时刻
      burstCd: 0,       // 大招冷却到期时刻
      atkIdx: 0,        // 无 CD 技能轮转索引
      foodT: 0,         // 吃喝结束时刻，> 当前时间表示正在坐着吃
      foodCd: 0,        // 下一轮吃喝的最早时刻
      foodSpot: null,   // 吃喝落座点：脚下是大路/旗圈时，就近找的僻静角落
      foodSpotT: 0,     // 找不到落座点时的重试时刻（别每帧全图扫）
      dotT: 0, dotDps: 0, dotFrom: null,   // 兼容字段：非技能来源的持续伤害（时间膨胀/腐蚀之种）
      /* 技能 DoT：多 DoT 并存。每项 { key, until, dps, from, seed }。
         以前所有 DoT 共用一个 dotT，痛苦术的腐蚀术/痛苦无常互相覆盖，
         永远只有一条在跳 —— 这条数组让不同技能各跳各的，同 key 才刷新。 */
      dots: [],
      /* 持续治疗：多 HoT 并存。每项 { key, until, dps, from, stacks, maxStack, bloom }。
         不同 key（绽放/回春/愈合/野性成长）可叠在同一目标身上，同 key 刷新。 */
      hots: [],
      hotT: 0, hotDps: 0,                  // 兼容字段：旧职业 HoT 的镜像
      drT: 0, dr: 1,    // 减伤到期时刻与系数
      immuneT: 0,       // 圣盾术：伤害/负面全免的到期时刻
      dodgeT: 0,        // 闪避到期时刻
      slowT: 0, slowMul: 0.78,  // 减速到期时刻与倍率（逃脱 −50% 等按技能写）
      /* ---- 猎人：鹰眼视野 / 追踪反潜 / 野外求生吃喝 / 印记易伤 / 假死清仇恨 ---- */
      visionBonus: 0, detectBonus: 0, foodMul: 0,
      markT: 0, markDmg: 0, feignT: 0,
      /* ---- 兽王猎：宠物引用（轻量实体在 Sim.pets）、狂野怒火免控窗口 ---- */
      pet: null, frenzyT: 0, petSummonCd: 0,
      /* ---- 牧师：救赎（伤害转治疗）/ 消散（自锁减伤） ----
         atonePct 是施法者身上的转化率，atoneT/atoneBy 是队友身上的标记，
         dissolveT 是消散自锁到期时刻。 */
      atonePct: 0, atoneDur: 0, atoneMax: 0,
      atoneT: 0, atoneBy: 0, dissolveT: 0,
      /* ---- 武僧：拳谱 / 分身 / 业报 / 缴械 / 雾 / 驱散 / 蓄茶 ----
         formStep 是下一招的拳谱索引，formTgt 是锁定目标，formT 是上次出招时刻，
         formBonus 是连招层数加成；karmaPool 是业报之触存下来的伤害池。 */
      formStep: 0, formTgt: 0, formT: -99, formHits: 0, formBonus: 0,
      cloneT: 0, cloneMul: 0,
      karmaT: 0, karmaPool: 0, karmaBack: 0, karmaRange: 0, disarmT: 0,
      mistT: 0, mistBy: 0, mistMul: 0, mistMax: 0, mistDur: 0,
      teaT: 0, teaMul: 0,
      /* ---- 资源（怒气/能量）：只有带 skills.resource 的职业才有 ---- */
      rage: 0, rageMax: 0,
      /* ---- 守护德铁鬃：每层的到期时刻，独立计时、可叠加 ---- */
      furStacks: [], furAt: 0,
      /* ---- 控制：ccT 是「动不了」的到期时刻，按 8 秒窗口递减 ---- */
      ccT: 0, ccCount: 0, ccLastT: -99, ccImmuneT: 0,
      rootT: 0,       // 血魔之握的短定身：只锁走位，不占 stun 递减
      blindT: 0,      // 致盲：定身 + 受击立刻解除，不占 stun 递减
      sleepT: 0,      // 忏悔（奶骑）：瘫痪 + 受击立刻解除，不占 stun 递减
      beaconTgt: 0, beaconUntil: 0,   // 圣光道标挂载目标（v5：震击奶友动态挂）
      /* ---- 被动族：常驻减伤 / 复仇窗口 / 反击 / 道标 / 复仇之怒 ---- */
      pDr: 0, vengT: 0, reflectT: 0, reflectMul: 0,
      ccRes: 0, capBoost: 1, beaconMul: 0, healTaken: 0, leech: 0,
      wrathT: 0, wrathMul: 0, wrathCd: 0,
      /* 冰霜 DK：受治疗放大、杀戮机器触发、冰霜之咬 */
      procT: 0, procMul: 1, procChance: 0, procBonus: 0, frostbite: 0,
      silenceT: 0,
      /* 爆发窗口：暗影之舞那种「开一轮限时增伤」，和 wrath 的一次性增伤不同 */
      burstT: 0, burstMul: 1, burstName: '',
      /* ---- 烙印（DH/武僧被动）----
         被恶魔猎手打到的敌人挂「魔法烙印」：受到的法术伤害永久 +5%；
         被武僧打到的挂「物理烙印」：受到的物理伤害永久 +5%。
         没有到期时刻 —— 只有目标死亡才清除，圣盾术也能驱散掉。
         字段记的是挂烙印的人 id，方便 UI 标注来源。 */
      brandSpellBy: 0, brandPhysBy: 0,
      openingMul: 0,   // 潜行首击加成（敏锐先手）
      dotBoost: 0,     // 毒药：流血/DoT 伤害放大
      /* ---- 护盾：吸收量 + 到期时刻。持续时间到了还没被打光就一起消失，
             「先铺满再进场」这条路就堵死了 ---- */
      shieldHp: 0, shieldT: 0,
      /* ---- 被打回怒：坦克的怒气主来源，节流写在 rageHurtT ---- */
      rageOnHurt: 0, rageHurtGap: 0.6, rageHurtT: 0,
      /* ---- 嘲讽：被谁锁、锁到什么时候（单体强制，不是群体改 targets） ---- */
      tauntBy: 0, tauntT: 0,
      /* ---- 战术技能各自的冷却 ---- */
      tacCd: 0, survCd: 0, suppCd: 0, mobCd: 0, tauntCd: 0,
      intCd: 0,          // 打断独立 CD：和 tactical 控制分开，读条职业不再没打断
      healCutMul: 0.5,  // 受到治疗时的乘数（致死打击写入）
      // 法系读条：castKind 非空表示正在施法
      castKind: '', castT: 0, castDur: 0, castName: '', castStyle: '',
      castColor: '', castSkill: null, castTgt: null, castFriends: null,
      castDmg: 0, castBurst: false,
      /* ---- 激活（恢复德功能槽）：目标身上的全瞬发窗口到期时刻 ---- */
      instantT: 0,
      /* ---- 新专精通用字段（10 个职业重做批次） ----
         ignitePool/T 是火法点燃池；hotStreakT 是炎爆瞬发窗口；
         frostCount 是寒冰指计数；dragonMarkT 是湮灭印记；
         chargeTier 是蓄力档位；echoT 是回响复制标记；
         backdraftT 是爆燃窗口；gate 是恶魔之门意图。 */
      igniteT: 0, ignitePool: 0, igniteBy: 0,
      hotStreakT: 0, hotStreakHits: 0, hotStreakTgt: 0,
      frostCount: 0, fingerT: 0,
      dragonMarkT: 0, dragonMarkBy: 0,
      essenceTickT: 0, chargeTier: 1,
      timeStopT: 0, echoTgt: 0, echoTgtUntil: 0, essenceFlashT: 0, chargeBreakT: 0, slowRes: 0,
      echoT: 0, echoBy: 0, echoMul: 0,
      dilateT: 0, dilateDot: 0,
      dmgLog: [], rewindCd: 0,
      scaleT: 0, hoverT: 0, hoverSlowT: 0,
      gate: null, gateT: 0, gateCd: {},
      auraT: 0, auraNext: 0, auraR: 0, auraDps: 0, auraGain: 0, auraTickGain: 0,
      channelT: 0, channelNext: 0, channelSkill: null,
      painShift: 0, rewindVal: 0, rewindDur: 0,
      lowHasteT: 0, lowHasteMul: 0,
      travelMul: 0,   // 旅行形态：脱战移速加成（守护德被动）
      burstMaxHp: 0,
    };
    /* 被动族预计算：只有带 key 的被动才真正进模拟。
       现在只有战士填了 key，其余 12 个职业的 passive 仍是纯文案 ——
       逐职业迁移时只需在数据里补 key，这里不用改。 */
    for (const p of (cls.passive || [])) {
      if (!p.key) continue;
      if (p.key === 'pdr') { u.pDr = Math.max(u.pDr, p.val || 0); u.spellBonus = Math.max(u.spellBonus || 0, p.spell || 0); }
      /* 蚀星回响（平衡德）：星火对月火目标额外回能、星涌对月火目标增伤。
         具体触发在 finishCast / skillMul，这里只把概率与系数挂到单位上。 */
      else if (p.key === 'eclipse') { u.eclipseChance = p.chance || 0; u.eclipseGain = p.gain || 0; u.eclipseDmg = p.dmg || 0; }
      else if (p.key === 'veng') u.vengVal = p.val || 0.25;
      else if (p.key === 'exec') { u.execAt = p.at || 0.35; u.execVal = p.val || 0.15; }
      /* 武器战三被动：突然死亡（确定性计数触发免费强化致死）、
         乘胜追击（斩杀线内命中返怒+冲锋CD清零）、摧枯拉朽（盯人递增）。 */
      else if (p.key === 'suddendeath') { u.sdEvery = p.every || 5; u.sdBonus = 1 + (p.bonus || 0.30); u.sdCount = 0; u.sdArmed = false; }
      else if (p.key === 'execmom') { u.momGain = p.val || 20; u.momAt = p.at || 0.35; u.momKillPct = p.killPct || 0; }
      else if (p.key === 'rampage') { u.rampVal = p.val || 0.10; u.rampMax = p.max || 3; u.rampTgt = 0; u.rampStack = 0; }
      else if (p.key === 'ccres') u.ccRes = Math.min(0.8, p.val || 0.3);
      else if (p.key === 'travel') u.travelMul = p.val || 0;
      /* 形态流转（守护德）：拾旗豹疾奔参数。疾奔与旅行形态都走
         movementSpeed 的 travel 乘区，取 max 不叠乘。 */
      else if (p.key === 'formFlow') {
        u.formFlow = true;
        u.flagDashMul = p.dashMul || 0.5;
        u.flagDashDur = p.dashDur || 4;
      }
      /* 奶骑 v5 三被动：道标镜像（beacon 目标动态挂）、狂热圣光（险境增益）、
         牺牲光环（替队友挡刀）。神圣壁垒的受击回能走 resource.onHurt。 */
      else if (p.key === 'beacon') u.beaconMul = p.val || 0;
      else if (p.key === 'zeal') { u.zealHeal = p.heal || 0.25; u.zealSpd = p.spd || 0.15; u.zealAt = p.at || 0.50; }
      else if (p.key === 'sacrifice') { u.sacMul = p.val || 0.05; u.sacR = p.radius || 30 * YARD; u.sacFloor = p.floor || 0.15; }
      /* 惩戒骑 v3 双被动：定罪（命中叠罪印）/ 殉道之焰（被围窗口） */
      else if (p.key === 'sin') { u.sinVal = p.val || 0.03; u.sinMax = p.stacks || 3; u.sinDur = p.dur || 8; u.sinJudgeVal = p.judge || 0.25; }
      else if (p.key === 'martyr') { u.martyrVal = p.val || 0.12; u.martyrDR = p.dr || 0.10; u.martyrR = p.r || 10 * YARD; u.martyrMin = p.min || 2; }
      /* 奶骑 v5：道标不再是独立被动——震击（beaconGrant）奶友动态挂载，
         镜像比例从 burst 上读（v5 设计：道标随震击滚动）。 */
      if (cls.skills && cls.skills.burst && cls.skills.burst.beaconGrant) {
        u.beaconMul = u.beaconMul || 0.5;
      }
      else if (p.key === 'healTaken') u.healTaken = p.val || 0;
      else if (p.key === 'leech') u.leech = p.val || 0;
      else if (p.key === 'frostbite') u.frostbite = p.val || 0;
      else if (p.key === 'opening') u.openingMul = p.val || 0;
      else if (p.key === 'dotboost') u.dotBoost = p.val || 0;
      else if (p.key === 'vision') u.visionBonus = p.val || 0;
      else if (p.key === 'detect') u.detectBonus = p.val || 0;
      else if (p.key === 'food') u.foodMul = p.val || 0;
      else if (p.key === 'atonement') { u.atonePct = p.val || 0; u.atoneDur = p.dur || 15; u.atoneMax = p.max || 3; }
      else if (p.key === 'castBonus') u.castBonus = p.val || 0;
      else if (p.key === 'castGuard') { u.castGuardCdVal = p.cd || 20; u.castGuardCd = 0; }
      else if (p.key === 'proc') { u.procChance = p.val || 0.15; u.procBonus = p.mul || 0.6; }
      else if (p.key === 'windfury') { u.wfEvery = p.every || 3; u.wfMul = p.mul || 0.6; u.wfCount = 0; }
      else if (p.key === 'formmaster') u.formPerHit = p.val || 0.03;
      else if (p.key === 'ignite') { u.igniteDur = p.dur || 4; u.igniteVal = p.val || 0.35; u.igniteSplash = p.splash || 0.15; u.igniteR = p.r || 50; }
      else if (p.key === 'hotstreak') { u.hotStreakNeed = p.hits || 2; u.hotStreakDur = p.dur || 6; u.hotStreakMul = p.mul || 1.30; }
      else if (p.key === 'shatter') u.shatterVal = p.val || 0.30;
      else if (p.key === 'frostfinger') { u.frostEvery = p.every || 3; u.fingerMul = p.mul || 1.60; }
      else if (p.key === 'darkpact') u.darkPactVal = p.val || 0.20;
      else if (p.key === 'seed') { u.seedVal = p.val || 0.50; u.seedR = p.r || 50; }
      /* 邪DK三被动：亡语（尸爆+滚雪球）/ 腐风灵气（移速光环）/ 骸骨壁垒（被击消耗层） */
      else if (p.key === 'deadwrath') {
        u.dwVal = p.val || 0.60; u.dwR = p.r || 10 * YARD; u.dwInfect = !!p.infect;
        u.snowVal = p.snow || 0.02; u.snowDR = p.snowDR || 0.01;
        u.snowMax = p.stacks || 10; u.snowWindow = p.snowT || 20;
      }
      else if (p.key === 'foulwind') { u.fwSelf = p.self || 0.15; u.fwAlly = p.ally || 0.10; u.fwR = p.r || 30 * YARD; }
      else if (p.key === 'bonewall') {
        u.boneMax = p.stacks || 4; u.boneVal = p.val || 0.03; u.boneRefill = p.refill || 10;
        u.boneStacks = u.boneMax; u.boneRefillAt = u.boneRefill;
      }
      else if (p.key === 'backdraft') u.backdraftDur = p.dur || 4;
      else if (p.key === 'voidwalker') u.aoeDr = p.val || 0.15;
      else if (p.key === 'painshift') u.painShift = p.val || 0.30;
      else if (p.key === 'highground') u.highDmgBonus = p.val || 0.10;
      else if (p.key === 'highgroundHeal') u.highHealBonus = p.val || 0.10;
      else if (p.key === 'lifebinder') u.lifeBinder = p.val || 0.20;
      /* 野兽掌控：宠物伤害加成 + 命中回集中的概率，宠物攻击结算时读取 */
      else if (p.key === 'beastmaster') { u.petDmgMul = p.val || 0; u.petRetChance = p.retChance || 0; u.petRetGain = p.retGain || 0; }
      /* 恢复德三被动：生命之树形态（治疗+/输出-）、自然之愈（自愈+）、自然集中（治疗+） */
      else if (p.key === 'lifetree') { u.treeHealMul = p.val || 0.12; u.treeDmgMul = (p.dmg != null ? p.dmg : -0.15); }
      else if (p.key === 'selfheal') u.selfHealMul = p.val || 0.30;
      else if (p.key === 'healmul') u.healMul = p.val || 0.10;
      else if (p.key === 'rewind') { u.rewindVal = p.pct || 0.40; u.rewindDur = p.dur || 5; u.rewindCdVal = p.cd || 25; }
      else if (p.key === 'demonspeed') u.killHaste = p.val || 0.30;
      else if (p.key === 'purge') { u.purgeEvery = p.every || 3; u.purgeCount = 0; }
      else if (p.key === 'glide') { /* fall:0 已在 data.js 生效 */ }
      else if (p.key === 'dragonScales') u.slowRes = p.val ? 1 - p.val : 0.6;   // 龙鳞韧性：减速时长 ×0.6
      else if (p.key === 'lifeFlux') u.hasLifeFlux = true;
      else if (p.key === 'resonance') u.hasResonance = true;
      else if (p.key === 'elementResonance') u.hasElementResonance = true;
      else if (p.key === 'breathMaster') u.hasBreathMaster = true;
      else if (p.key === 'mister') { /* 织雾治疗加成已计入技能系数，这里只做面板展示 */ }
      else if (p.key === 'wrath') {
        u.wrathMul = p.val || 0.3; u.wrathDur = p.dur || 3;
        u.wrathCdVal = p.cd || 6; u.wrathRange = (p.range || 40) * YARD;
        u.wrathSelfAt = p.selfAt || 0;   // 扩触发：自身单笔承伤 >15% HP 也进窗口
      }
    }
    /* 资源职业（怒气/能量）：max 上限 + start 开局初始值 + 被打回怒（坦克的命根子） */
    const rs = cls.skills && cls.skills.resource;
    if (rs) {
      u.rageMax = rs.max || 100;
      u.rageStart = rs.start || 0;
      u.rage = Math.min(u.rageMax, u.rageStart);
      u.rageOnHurt = rs.onHurt || 0;
      u.rageHurtGap = rs.onHurtGap || 0.6;
    }
    /* 邪DK食尸鬼：命中几率挂腐坏疮口（几率写在 pet 配置 woundChance）。 */
    if (cls.pet && cls.pet.woundChance) u.petWound = cls.pet.woundChance;
    /* 织雾：从治疗技能里读出雾的参数，供 heal()/finishCast() 统一使用 */
    const hm = cls.skills && cls.skills.heal && cls.skills.heal.mist;
    if (hm) {
      u.mistDur = hm.dur || 15;
      u.mistMul = hm.mul || 0.35;
      u.mistMax = hm.max || 3;
    }
    this.spawn(u);   // 猎人的战斗宠物随角色入场和复活。
    this.units.push(u);
    return u;
  },

  /* ---------------- 萨满图腾（真实体） ----------------
     图腾是地上的独立实体：有坐标、血量、半径、持续时间和效果。
     和「挂在身上的光环」不同，它可以被打掉 —— 但只吃单体技能与平砍，
     不吃 AOE 溅射（见 applySkillHit：aoe 那一发不走 hitTotems）。
     效果每帧结算，到期或血量归零就移除。三系萨满共用这一套。 */
  placeTotem(u, cfg, skill) {
    if (!cfg) return null;
    const totem = {
      id: this.uid++, side: u.side, owner: u.id, ownerCls: u.cls,
      kind: cfg.kind, name: cfg.name, ...skillVisualEvent(u, skill),
      x: u.x, y: u.y, ...this.mapPosition(u), hp: cfg.hp || 40, maxHp: cfg.hp || 40,
      r: cfg.r || 90, until: this.t + (cfg.dur || 20),
      effect: cfg.effect || '', val: cfg.val || 0, tick: cfg.tick || 2,
      nextTick: this.t + (cfg.tick || 2), attack: cfg.attack, skill,
      color: (CLASSES[u.cls] || {}).color || '#0070DE',
    };
    if (cfg.attack?.count) {
      const atk = cfg.attack;
      const nWar = atk.mages ? Math.max(0, atk.count - atk.mages) : atk.count;
      totem.members = Array.from({ length: atk.count }, (_, index) => ({
        ...this.petSpawnPoint({ ...u, side: index % 2 ? 'e' : 'p' }),
        id: this.uid++, side: u.side, speed: atk.speed, yaw: u.manualYaw ?? (u.side === 'p' ? 0.96 : 0.96 - Math.PI),
        skelKind: index < nWar ? 'warrior' : 'mage',
        range: index < nWar ? (atk.range || 40) : 0,   // 战士冲锋停点用（chargeTo 读 u.range）
      }));
    }
    this.totems.push(totem);
    if (cfg.kind === 'scourge') u._scourgeWaves = (u._scourgeWaves || 0) + 1;   // 样板间审计：军团波数
    this.emitSkillEffect(u, skill, 'activate', totem);
    this.fx.push({ kind: 'totem', x: totem.x, y: totem.y, ...this.mapPosition(totem), t: 0, side: u.side, color: totem.color });
    if (cfg.link) this.pulseSpiritLink(totem, u, this.totemAllies(totem));
    return totem;
  },

  totemAllies(totem) {
    return this.units.filter(ally => !ally.dead && ally.side === totem.side && this.t >= (ally.cycloneT || 0)
      && this.distanceBetween(totem, ally) <= totem.r && this.controlSight(totem, ally));
  },

  pulseSpiritLink(totem, owner, allies) {
    if (allies.length < 2) return;
    const hp = allies.reduce((total, ally) => total + ally.hp, 0);
    const maxHp = allies.reduce((total, ally) => total + ally.maxHp, 0);
    for (const ally of allies) {
      ally.hp = ally.maxHp * hp / maxHp;
      this.recordSkillTravel(owner, ally, totem.skill, 'water', { from: this.skillTravelPoint(totem, 20), summon: true });
    }
    this.fx.push({ kind: 'aoe', ...skillVisualEvent(owner, totem.skill), school: 'water', x: totem.x, y: totem.y,
      ...this.mapPosition(totem), t: 0, r: totem.r, color: '#6ddfc3' });
  },

  /* 图腾受击：只有直接单体命中（平砍/单体技能）才调用，AOE 溅射不调用。
     图腾替主人挡在身前：攻击落在主人附近时，附近的敌方图腾也吃这份伤害。 */
  hitTotems(tgt, dmg, from) {
    if (!tgt || dmg <= 0) return;
    /* 图腾站在主人身边，攻击落点也在主人（tgt）身上。所以是否算「拆图腾」
       只看攻击者阵营：敌人的单体/平砍砸过来，附近的敌方图腾（相对攻击者）
       跟着吃这份伤害；自己人的攻击绝不拆自己的图腾。 */
    if (!from) return;
    for (const o of this.totems) {
      if (!o || o.hp <= 0) continue;
      if (from.side === o.side) continue;             // 自己人不拆自己的图腾
      if (this.distanceBetween(o, tgt) > (o.r + 30)) continue;
      o.hp -= dmg;
      if (o.hp <= 0) {
        this.fx.push({ kind: 'totemDown', x: o.x, y: o.y, ...this.mapPosition(o), t: 0, color: o.color });
        this.pushEvent((CLASSES[o.ownerCls] || {}).name + '·' + o.name + ' 被摧毁');
      }
    }
  },

  /* 日光术区域：在目标位置留一片持续沉默区（5 秒），区内敌人每帧续 0.25 秒沉默。
     用「每帧续短沉默」而不是打一次性长沉默：进圈的人照样被锁、离开就恢复，
     符合 WoW 里 beam 区间的语义；野性位移/出圈就是破解办法。 */
  updateZones(dt) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      if (this.t >= z.until) { this.zones.splice(i, 1); continue; }
      for (const o of this.units) {
        if (o.dead || o.side === z.side) continue;
        if (this.distanceBetween(o, z) > z.r) continue;
        if (this.t < (o.immuneT || 0) || this.t < (o.scaleT || 0)) continue;
        if (z.kind === 'freeze') {
          /* 冰冻陷阱：踩中冻结 dur 秒，走 blindT —— 受击立即解除就是「受伤破冻」，
             狂野怒火期间不生效（和硬控免役一致）。只触发一次，然后陷阱失效。 */
          if (z.fired || !this.canControl(o) || this.t < (o.frenzyT || 0)) continue;
          this.mountCombat(o);
          o.blindT = Math.max(o.blindT || 0, this.t + (z.dur || 4));
          z.fired = true; z.until = this.t;
          this.fx.push({ kind: 'stun', x: o.x, y: o.y - 18, ...this.mapPosition(o), t: 0, color: '#8ED6FF' });
          this.pushEvent((CLASSES[o.cls] || {}).name + ' 被冰冻陷阱冻结');
          continue;
        }
        o.silenceT = Math.max(o.silenceT || 0, this.t + 0.25);
        o.castKind = ''; o.castSkill = null; o.castTgt = null; o.castFriends = null;
      }
      // 每 0.4 秒刷一次视觉，免得每帧往 fx 里堆同一圈
      if (this.t >= z.nextFx) {
        this.fx.push({ kind: 'aura', x: z.x, y: z.y, ...this.mapPosition(z), t: 0.4, r: z.r, color: z.kind === 'freeze' ? '#8ED6FF' : '#FFE066' });
        z.nextFx = this.t + 0.4;
      }
    }
  },

  /* 腐风灵气（邪DK）：全沙盘唯一移速光环。每帧扫一次——
     自身 +15%，30 码内队友 +10%（写进同一个 _fw 字段取大者，movementSpeed 乘区读取）。
     顺手处理邪DK两条帧级计时：骸骨壁垒每 10s 回充 1 层、亡语滚雪球 20s 无新死亡清零。 */
  updateAuras() {
    for (const u of this.units) {
      if (u._fw) u._fw = 0;
      if (u.boneMax && !u.dead && u.boneStacks < u.boneMax && this.t >= (u.boneRefillAt || 0)) {
        u.boneStacks++;
        u.boneRefillAt = this.t + (u.boneRefill || 10);
        this.fx.push({ kind: 'skill', soft: true, x: u.x, y: u.y - 26, ...this.mapPosition(u), t: 0,
          text: '骸骨壁垒', color: (CLASSES[u.cls] || {}).color });
      }
      if (u.snowStacks && this.t >= (u.snowT || 0)) u.snowStacks = 0;
      /* 鬼影缠身回魂：鬼影结束或目标死亡时，灵魂飞回治疗术士。
         每帧在这里兜一遍，不用给目标挂任何额外状态。 */
      if (u._hauntTgt) {
        const h = u._hauntTgt;
        if (u.dead || !h || h.dead || h.side === u.side || this.t >= (h.hauntUntil || 0)) {
          u._hauntTgt = null;
          if (!u.dead && h && (h.dead || this.t >= (h.hauntUntil || 0))) {
            const got = this.heal(u, u.maxHp * (u._hauntSkill?.healPct || 0.15), u);
            u._hauntHeals = (u._hauntHeals || 0) + (got > 0 ? 1 : 0);
            u._hauntHealAmt = (u._hauntHealAmt || 0) + got;
            if (got > 0) this.fx.push({ kind: 'heal', ...skillVisualEvent(u, u._hauntSkill), school: 'shadow',
              x: u.x, y: u.y - 14, ...this.mapPosition(u), t: 0, side: u.side, pct: u._hauntSkill?.healPct || 0.15 });
          }
          u._hauntSkill = null;
        }
      }
    }
    for (const u of this.units) {
      if (u.dead || !u.fwSelf) continue;
      u._fw = Math.max(u._fw || 0, u.fwSelf);
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) <= (u.fwR || 90)) o._fw = Math.max(o._fw || 0, u.fwAlly);
      }
    }
  },

  /* 图腾在场期间持续支援或驱动召唤物攻击。 */
  updateTotems(dt) {
    if (!this.totems.length) return;
    /* 消散自爆（邪DK亡骸军团）：到期消散或被打掉（图腾血量归零）的骷髅波，
       在清理前先炸——每只骷髅在各自位置 8 码自爆 0.30 全额，不连锁。 */
    for (const o of this.totems) {
      if (o.attack && o.attack.explode && (o.hp <= 0 || this.t >= o.until)) this.scourgeExplode(o);
    }
    this.totems = this.totems.filter(o => o.hp > 0 && this.t < o.until);
    // 狼魂受反伤时可能导致施法者阵亡，清除其图腾。
    for (const o of this.totems.slice().reverse()) {
      const owner = this.unitById(o.owner);
      if (!owner || owner.dead || o.hp <= 0) continue;
      if (o.attack) {
        this.updateSummonAttack(o, owner, dt);
        continue;
      }
      if (o.effect === 'heal') {
        while (this.t >= o.nextTick && o.nextTick <= o.until) {
          let best = null, worst = 0.98;
          for (const a of this.totemAllies(o)) {
            const rr = a.hp / a.maxHp;
            if (rr < worst) { worst = rr; best = a; }
          }
          if (best) {
            this.heal(best, best.maxHp * o.val, owner);
            this.recordSkillTravel(owner, best, o.skill, 'water', { from: this.skillTravelPoint(o, 19), summon: true });
            this.fx.push({ kind: 'heal', fxClass: o.fxClass, fxSkill: o.fxSkill, school: 'water', x: best.x, y: best.y - 14, ...this.mapPosition(best), worldY: best.y, t: 0, side: o.side, pct: o.val });
          }
          o.nextTick += o.tick;
        }
      } else if (o.effect === 'slow') {
        /* 地缚图腾：半径内敌人常驻减速，不吃递减 */
        for (const e of this.units) {
          if (e.dead || e.side === o.side) continue;
          if (this.distanceBetween(o, e) > o.r) continue;
          e.slowT = Math.max(e.slowT || 0, this.t + 0.25);
          e.slowMul = Math.min(e.slowMul || 0.78, 1 - o.val);
        }
      } else if (o.effect === 'aura') {
        const allies = this.totemAllies(o);
        for (const a of allies) {
          if (o.kind === 'windfury') a.totemDmgT = this.t + 0.25, a.totemDmg = o.val;
          else if (o.kind === 'link') a.totemDrT = this.t + 0.25, a.totemDr = o.val;
        }
        if (o.kind === 'link' && this.t >= o.nextTick) {
          this.pulseSpiritLink(o, owner, allies);
          o.nextTick = this.t + o.tick;
        }
      }
    }
  },

  updateSummonAttack(summon, owner, dt) {
    const { attack, skill, members } = summon;
    if (!members && this.t < summon.nextTick) return;
    const damage = owner.atk * summon.val * INSTANT_BALANCE;
    const anchor = members ? owner : summon;
    const inRange = enemy => !enemy.dead && enemy.side !== owner.side && this.t >= (enemy.feignT || 0) && !this.isHidden(enemy, owner)
      && Math.hypot(enemy.x - anchor.x, enemy.y - anchor.y) <= summon.r;
    if (members) {
      /* 食腐（邪DK亡骸军团）：骷髅优先咬带坏死疫病的目标——疫病铺得越广，
         军团波次整体伤害越高（咬中带病目标伤害 +50%）。 */
      let target = null;
      if (attack.scav) {
        let best = null, bd = 1e9;
        for (const o of this.units) {
          if (!inRange(o) || !this.hasDisease(o)) continue;
          const od = Math.hypot(o.x - anchor.x, o.y - anchor.y);
          if (od < bd) { bd = od; best = o; }
        }
        target = best || (owner.tgt && inRange(owner.tgt) ? owner.tgt : this.summonTarget(owner, inRange, false));
      } else {
        target = owner.tgt && inRange(owner.tgt) ? owner.tgt : this.summonTarget(owner, inRange, false);
      }
      const hasTgt = target && !target.dead;
      for (const wolf of members) {
        const anchor = hasTgt ? target : owner;
        /* 骷髅法师：只会一招——无读条骸骨箭（30 码吊射），吊在 20 码外放箭，
           伤害口径与战士一致（总伤/成员数），命中后走 updateShots 的随从审计。 */
        if (wolf.skelKind === 'mage') {
          this.moveCompanion(wolf, anchor, dt, 60);
          if (anchor !== owner && this.t >= (wolf.nextAtk ?? summon.nextTick)
              && Math.hypot(anchor.x - wolf.x, anchor.y - wolf.y) <= (attack.mageRange || 90)
              && this.controlSight(wolf, anchor)) {
            const shot = {
              x: wolf.x, y: wolf.y - 6, tgt: anchor, targetDeaths: anchor.deaths,
              dmg: damage / members.length, originX: wolf.x, originY: wolf.y,
              origin: this.mapPosition(wolf), originHeight: wolf.height,
              side: owner.side, sp: attack.projSpeed || 260, kind: 'arrow', from: owner, source: summon,
              style: attack.school, school: attack.school, minionAudit: true, scavAudit: !!attack.scav,
              ...skillVisualEvent(owner, skill),
            };
            wolf.strike = { time: this.t, yaw: Math.atan2(anchor.x - wolf.x, anchor.y - wolf.y) };
            if (this.projectileSight(shot, anchor)) {
              wolf.nextAtk = this.t + summon.tick;
              this.shots.push(shot);
            } else {
              wolf.nextAtk = this.t + 0.3;   // 弹道被地形挡住：稍后重试，别吞节拍
            }
          }
          if (owner.dead) break;
          continue;
        }
        /* 骷髅战士：近战撕咬 + 冲锋——目标在撕咬范围外、冲锋可达（55 码）内
           且自身冲锋 CD 好了，直接 chargeTo 冲过去接脸（带拖尾特效）。 */
        if (hasTgt && attack.charge && this.t >= (wolf.nextCharge || 0)) {
          const gap = Math.hypot(anchor.x - wolf.x, anchor.y - wolf.y);
          if (gap > (attack.range || 40) && gap <= attack.charge.dist) {
            wolf.nextCharge = this.t + (attack.charge.cd || 8);
            this.chargeTo(wolf, anchor, attack.charge.dist);
          }
        }
        const gap = wolf === members[0] ? 17 : 26;
        this.moveCompanion(wolf, anchor, dt, gap);
        if (anchor !== owner && this.t >= (wolf.nextAtk ?? summon.nextTick)
            && this.companionInReach(wolf, anchor, attack.range)) {
          wolf.nextAtk = this.t + summon.tick;
          this.companionStrike(owner, wolf, anchor, skill, attack.school);
          const scavMul = attack.scav && this.hasDisease(anchor) ? 1.5 : 1;
          this.hurt(anchor, damage / members.length * scavMul, owner, attack.school);
          owner._minionDmg = (owner._minionDmg || 0) + damage / members.length * scavMul;   // 审计口径
          if (attack.scav) {
            owner._scavHits = (owner._scavHits || 0) + 1;
            if (scavMul > 1) owner._scavDiseasedHits = (owner._scavDiseasedHits || 0) + 1;
          }
          this.emitSkillEffect(owner, skill, 'hit', anchor);
        }
        if (owner.dead) break;
      }
      return;
    }
    summon.nextTick = this.t + summon.tick;
    const target = this.summonTarget(summon, inRange);
    if (!target) return;
    const origin = this.skillTravelPoint(summon, 18);
    const shot = {
      x: origin.x, y: origin.y - 6, tgt: target, targetDeaths: target.deaths, dmg: damage,
      originX: origin.x, originY: origin.y, origin: this.mapPosition(summon), originHeight: origin.height,
      side: owner.side, sp: attack.projectileSpeed, kind: 'arrow', from: owner, source: summon,
      style: attack.school, school: attack.school, ...skillVisualEvent(owner, skill),
    };
    if (!this.projectileSight(shot, target)) return;
    summon.strike = { time: this.t, yaw: Math.atan2(target.x - summon.x, target.y - summon.y) };
    this.shots.push(shot);
  },

  summonTarget(summon, eligible, requireSight = true) {
    let target = null, nearest = Infinity;
    for (const enemy of this.units) {
      if (!eligible(enemy)) continue;
      const gap = Math.hypot(enemy.x - summon.x, enemy.y - summon.y);
      if (gap >= nearest || requireSight && !this.controlSight(summon, enemy)) continue;
      target = enemy;
      nearest = gap;
    }
    return target;
  },

  moveCompanion(companion, anchor, dt, keep) {
    const dx = anchor.x - companion.x, dy = anchor.y - companion.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0.1) companion.yaw = Math.atan2(dx, dy);
    if (distance <= keep && this.controlSight(companion, anchor)) {
      companion.moving = false;
      return;
    }
    const remaining = distance > keep ? distance - keep : distance;
    const step = Math.min(companion.speed * dt, remaining) / (distance || 1);
    const { x, y } = companion;
    this.movePet(companion, anchor, x + dx * step, y + dy * step, dt);
    companion.moving = Math.hypot(companion.x - x, companion.y - y) > 0.1;
  },

  companionInReach(companion, target, range) {
    return Math.hypot(target.x - companion.x, target.y - companion.y) <= range && this.controlSight(companion, target);
  },

  companionStrike(owner, companion, target, skill, school = 'physical') {
    const yaw = Math.atan2(target.x - companion.x, target.y - companion.y);
    companion.strike = { time: this.t, yaw };
    this.recordSkillTravel(owner, target, skill, school, { from: this.skillTravelPoint(companion, 12), style: 'slash', summon: true });
  },

  mirrorMonkStrike(unit, target, damage) {
    const skill = CLASSES[unit.cls].skills.burst;
    const yaw = Math.atan2(target.x - unit.x, target.y - unit.y);
    unit.cloneStrikes = [-1, 1].map(side => ({ side: unit.side, yaw,
      x: unit.x + Math.cos(yaw) * side * 13 - Math.sin(yaw) * 6,
      y: unit.y - Math.sin(yaw) * side * 13 - Math.cos(yaw) * 6,
      ...this.mapPosition(unit),
    }));
    for (const [index, clone] of unit.cloneStrikes.entries()) {
      if (target.dead || unit.dead) break;
      if (!this.controlSight(unit, clone) || !this.companionInReach(clone, target, unit.range + 24)) continue;
      const school = index === 0 ? 'earth' : 'fire';
      this.companionStrike(unit, clone, target, skill, school);
      this.hurt(target, damage * unit.cloneMul * INSTANT_BALANCE / unit.cloneStrikes.length, unit, 'physical');
      this.fx.push({ kind: 'hit', ...skillVisualEvent(unit, skill), school, x: target.x, y: target.y,
        ...this.mapPosition(target), t: 0, flip: clone.x > target.x });
    }
  },

  /* 猎人的战斗宠物会跟随、攻击、残血召回和阵亡后重新召唤。 */
  summonPet(u) {
    const pc = CLASSES[u.cls]?.pet;
    if (!pc || u.dead) return null;
    const p = {
      id: this.uid++, owner: u.id, side: u.side, ownerCls: u.cls,
      ...this.petSpawnPoint(u),
      hp: pc.hp, maxHp: pc.hp, state: 'follow', tgt: null,
      nextAtk: 0, respawnAt: 0, speed: 260, commands: [], color: pc.color || '#D2A679',
      summonModel: pc.summonModel,
    };
    this.pets.push(p);
    u.pet = p;
    this.fx.push({ kind: 'skill', x: p.x, y: p.y - 12, ...this.mapPosition(p), t: 0, text: '召唤宠物', color: p.color });
    return p;
  },

  canCommandPet(u) {
    return u.pet && u.pet.state !== 'dead' && u.pet.state !== 'recall'
      && u.pet.hp >= u.pet.maxHp * CLASSES[u.cls].pet.recallAt;
  },

  commandPet(u, target, skill, damage = 0) {
    if (!this.canCommandPet(u) || !target || target.dead) return;
    u.pet.commands.push({ target, deaths: target.deaths, skill, damage: damage * (1 + (u.petDmgMul || 0)), until: this.t + 2.5 });
    this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u),
      t: 0, text: skill.name, color: CLASSES[u.cls].color });
  },

  /* 普通撕咬造成物理伤害，野兽掌控按概率返还集中值。 */
  petBite(u, p, tgt) {
    this.mountCombat(u);
    const pc = CLASSES[u.cls].pet;
    const frenzy = this.t < (u.frenzyT || 0);
    const dance = this.t < (u.burstT || 0) ? (u.burstMul || 1) : 1;
    const dmg = u.atk * pc.dmg * INSTANT_BALANCE * (1 + (u.petDmgMul || 0)) * dance
      * (frenzy ? 1.25 : 1) * (0.9 + Math.random() * 0.2);
    this.companionStrike(u, p, tgt);
    this.hurt(tgt, dmg, u, 'physical');
    u._petDmg = (u._petDmg || 0) + dmg;   // 审计口径：宠物名义伤害（随从占比用）
    /* 食尸鬼（邪DK）：命中 50% 几率挂 1 层腐坏疮口——第三叠层来源，喂尸爆火种；
       疮口与主循环共享 cap 5 / 12s。 */
    if (u.petWound && !tgt.dead && Math.random() < u.petWound) {
      this.applyWound(u, tgt, 1);
      u._ghoulWounds = (u._ghoulWounds || 0) + 1;
    }
    if (Math.random() < (u.petRetChance || 0)) u.rage = Math.min(u.rageMax, u.rage + (u.petRetGain || 0));
    this.fx.push({ kind: 'petBite', x: tgt.x, y: tgt.y, ...this.mapPosition(tgt), t: 0, flip: p.x > tgt.x });
    this.stat.skills = (this.stat.skills || 0) + 1;
  },

  /* 宠物受击：宠物只吃「主人挨的那一口」的一部分伤害（不独立进索敌列表），
     AOE 溅射照常走主人；这样宠物会掉血但不会喧宾夺主抢走战场单位。 */
  hitPetByOwner(u, dmg) {
    const p = u.pet;
    if (!p || p.state === 'dead' || dmg <= 0) return;
    p.hp -= dmg * 0.45;
    if (p.hp <= 0) {
      p.hp = 0; p.state = 'dead'; p.tgt = null; p.respawnAt = this.t + CLASSES[u.cls].pet.respawn;
      p.commands.length = 0;
      u.petSummonCd = p.respawnAt;
      this.fx.push({ kind: 'totemDown', x: p.x, y: p.y, ...this.mapPosition(p), t: 0, color: p.color });
      this.pushEvent((CLASSES[u.cls] || {}).name + '·宠物阵亡 · 等待召唤');
    }
  },

  updatePets(dt) {
    for (const p of this.pets) {
      const u = this.unitById(p.owner);
      if (!u || u.dead) continue;
      const pc = CLASSES[u.cls].pet;
      if (p.state === 'dead') {
        if (this.t >= p.respawnAt) {
          Object.assign(p, this.petSpawnPoint(u), { state: 'follow', hp: p.maxHp, nextAtk: 0,
            hasteUntil: 0, moving: false, strike: null, route: null, frostRoute: null, transit: null, arathiDetour: null });
          u.petSummonCd = 0;
        }
        continue;
      }
      const recall = p.hp < p.maxHp * (p.state === 'recall' ? 0.7 : pc.recallAt);
      const valid = target => target && !target.dead && this.t >= (target.feignT || 0) && !this.isHidden(target, u);
      p.commands = recall ? [] : p.commands.filter(order => this.t < order.until
        && valid(order.target) && order.deaths === order.target.deaths);
      const order = p.commands[0];
      const target = !recall ? order?.target || (valid(u.tgt) ? u.tgt : null) : null;
      p.state = recall ? 'recall' : target ? 'attack' : 'follow';
      p.tgt = target?.id ?? null;
      this.moveCompanion(p, target || u, dt, target ? 22 : pc.keep);
      if (recall) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.04 * dt);
      if (!target || !this.companionInReach(p, target, 38)) continue;

      if (order) {
        p.commands.shift();
        this.companionStrike(u, p, target, order.skill);
        if (order.skill.kind === 'intimidate') {
          this.emitSkillEffect(u, order.skill, 'hit', target);
          this.stun(target, order.skill.cc, u);
          this.stat.skills++;
        } else {
          this.applySkillHit(u, target, order.skill, order.damage, p);
        }
      } else if (this.t >= p.nextAtk) {
        this.petBite(u, p, target);
        const haste = this.t < (p.hasteUntil || 0) ? p.haste : 0;
        p.nextAtk = this.t + pc.atkSpd / (1 + haste);
      }
    }
  },

  /* ---------------- 恶魔之门（痛苦术专属全队转场） ----------------
     成对实体：A 门开在施法者脚下，B 门朝己方基地方向、受 maxDist 限制。
     不是踩上去就走 —— AI 必须被分派 gate 意图并走到 A 门主动交互才传送；
     每个友方有独立内置 CD，门本身 20 秒后消失。 */
  placeGate(u, cfg) {
    const home = this.home(u.side);
    let dx = home.x - u.x, dy = home.y - u.y;
    const d = Math.hypot(dx, dy) || 1;
    const reach = Math.min(cfg.maxDist || 100, d);
    const a = { x: u.x, y: u.y, ...this.mapPosition(u) };
    const b = {
      x: clamp(u.x + dx / d * reach, 26, this.field.w - 26),
      y: clamp(u.y + dy / d * reach, 26, this.field.h - 26), ...this.mapPosition(u),
    };
    const pair = {
      id: this.uid++, side: u.side, owner: u.id, ownerCls: u.cls, a, b,
      until: this.t + (cfg.dur || 20), allyCd: cfg.allyCd || 60,
      color: (CLASSES[u.cls] || {}).color || '#8B4AE0',
    };
    this.gates.push(pair);
    return pair;
  },

  updateGates(dt) {
    for (let i = this.gates.length - 1; i >= 0; i--) {
      const g = this.gates[i];
      if (this.t >= g.until) { this.gates.splice(i, 1); continue; }
      for (const u of this.units) {
        if (u.dead || u.side !== g.side || !u.gate) continue;
        if (u.gate !== g) continue;
        if (this.distanceBetween(u, g.a) > 30) continue;
        this.dismount(u);
        /* 主动交互：走到 A 门半径内才触发，落到 B 门，并锁上这个人的内置 CD */
        this.displace(u, clamp(g.b.x, 26, this.field.w - 26),
          clamp(g.b.y, 26, this.field.h - 26));
        u.h = this.layerAt(u.x, u.y, u);
        u.nav = null; u.lastRamp = null;
        u.gateCd[g.id] = this.t + g.allyCd;
        u.gate = null; u.gateT = 0;
        this.fx.push({ kind: 'gate', x: u.x, y: u.y - 10, ...this.mapPosition(u), t: 0, color: g.color });
        this.pushEvent((CLASSES[u.cls] || {}).name + ' 通过恶魔之门');
      }
    }
  },

  /* 技能 DoT：按技能名分槽。同技能刷新时长与伤害，不同技能并存。
     以前所有 DoT 共用一个 dotT，痛苦术两条长 DoT 互相覆盖，
     「主打 DoT」实际只有半条在跳；这里和 HoT 用同一套并存规则。 */
  hasOwnDot(target, owner, key) {
    return target?.dots?.some(dot => dot.from === owner && dot.until > this.t && (!key || dot.key === key)) || false;
  },

  addDot(t, s, from) {
    if (!t || t.dead || !s || !s.dot || !s.dotMul) return;
    const key = s.name || 'dot';
    /* 月神铠甲：窗口内该平衡德挂的月火 DoT 伤害 +moonDotBoost(25%)。
       用「挂 DoT 的那一刻」快照进 dps —— 铠甲 6 秒内补的月火都吃到，
       铠甲结束后已挂的那些继续按快照跳完（符合 DoT 快照惯例）。 */
    const moonBoost = (this.t < (from.moonArmorT || 0) && s.name === '月火术')
      ? (1 + (from.moonDotBoost || 0)) : 1;
    const dps = from.atk * s.dotMul * (1 + (from.dotBoost || 0)) * moonBoost
      * (s.style ? 1 + (from.spellBonus || 0) : 1);
    let d = null;
    for (const x of t.dots) if (x.key === key && x.from === from) { d = x; break; }
    if (d) {
      d.until = this.t + s.dot;
      d.dps = dps;
      d.from = from;
      if (s.dotTick) { d.tick = s.dotTick; d.nextTick = this.t + s.dotTick; d.perTick = dps * s.dotTick;
        d.energyChance = s.dotEnergyChance || 0; d.energyGain = s.dotEnergyGain || 0; }
    } else {
      t.dots.push({ key, until: this.t + s.dot, dps, from, seed: !!s.seed,
        school: s.fxSchool || s.style || 'spell',   // 烙印分流：DoT 也按派系算
        /* 分跳 DoT（月火术）：每 2 秒一跳，每跳 10% 回 5 能量。
           连续伤害仍走 dps 字段兜底，分跳技能才读 tick/perTick。 */
        tick: s.dotTick || 0, nextTick: s.dotTick ? this.t + s.dotTick : 0,
        perTick: s.dotTick ? dps * s.dotTick : 0,
        energyChance: s.dotEnergyChance || 0, energyGain: s.dotEnergyGain || 0 });
    }
    if (s.seed) { t.seedT = this.t + s.dot; t.seedBy = from; t.seedVisual = skillVisualEvent(from, s); }
  },

  /* 点燃池：火系命中累计伤害，4 秒到期一次性爆开，周围再溅一层。
     独立通道，不占用通用 dotT —— 所以不会顶掉术士/牧师的长 DoT。 */
  explodeIgnite(t) {
    if (!t.igniteT || this.t < t.igniteT || t.ignitePool <= 0) return;
    const pool = t.ignitePool;
    const from = t.igniteBy;
    t.igniteT = 0; t.ignitePool = 0; t.igniteBy = 0;
    this.fx.push({ kind: 'aoe', ...t.igniteVisual, school: 'fire', x: t.x, y: t.y, ...this.mapPosition(t), t: 0, r: 50, color: '#FF7A29' });
    this.hurt(t, pool, from || t, 'fire');
    if (from) {
      for (const o of this.units) {
        if (o.dead || o.side === from.side || o === t) continue;
        if (this.distanceBetween(o, t) <= 50) this.hurt(o, pool * 0.15, from, 'fire');
      }
    }
  },

  /* 定罪（惩戒骑）：命中叠罪印 —— 目标输出 -3%/层（-9% 封顶），
     叠满 3 层即「宣判」：惩戒骑下一击 +25%（单发行刑，打完清层重计）。 */
  applySinHit(u, t) {
    const judged = t.sinJudge && this.t < (t.sinT || 0);
    if (this.t >= (t.sinT || 0)) t.sinStacksN = 0;
    t.sinStacksN = judged ? 1 : Math.min(u.sinMax || 3, (t.sinStacksN || 0) + 1);
    t.sinJudge = false;
    t.sinT = this.t + (u.sinDur || 8);
    t.sinPct = u.sinVal;
    if (!judged && t.sinStacksN >= (u.sinMax || 3)) t.sinJudge = true;
    this.fx.push({ kind: 'skill', soft: !judged, x: t.x, y: t.y - 26, ...this.mapPosition(t), t: 0,
      text: judged ? '行刑' : '定罪', color: '#E7A6C0' });
  },

  /* 神罚天降（惩戒骑大招）：对目标挂 8s 神罚标记 —— 每秒 0.10 神圣伤害
     （复用 dots 通道），标记期内施术者对该目标造成的全部伤害进引爆池；
     到期在目标处引爆，由 10 码内全部敌对单位均摊（含目标自己）。 */
  castPenance(u, t, s) {
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    this.mountCombat(u);
    this.playSpellPose(u, s, 'holy');
    t.penT = this.t + (s.markT || 8);
    t.penBy = u;
    t.penPool = 0;
    this.addDot(t, { name: '神罚', dot: s.markT || 8, dotMul: s.tick || 0.10, style: 'holy', fxSchool: 'holy' }, u);
    this.recordSkillTravel(u, t, s, 'holy', { to: this.skillTravelPoint(t, 2) });
    u.cd = Math.max(u.cd, 0.55);
    u.lastFightT = this.t;
    this.stat.skills = (this.stat.skills || 0) + 1;
    this.fx.push({ kind: 'skill', soft: false, x: t.x, y: t.y - 30, ...this.mapPosition(t), t: 0, text: s.name, color: cls.color });
    this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, s), school: 'holy', x: t.x, y: t.y, ...this.mapPosition(t), t: 0, r: 10 * YARD, color: '#FFE9A8' });
  },

  explodePenance(t) {
    const pool = t.penPool || 0;
    const from = (t.penBy && !t.penBy.dead) ? t.penBy : t;
    t.penT = 0; t.penPool = 0; t.penBy = null;   // 先清账再结算：爆炸不喂自己
    if (pool <= 0 || t.dead) return;
    const victims = (this.units || []).filter(o => o && !o.dead && o.side !== from.side
      && this.distanceBetween(o, t) <= 10 * YARD);
    if (!victims.length) victims.push(t);
    const share = pool / victims.length;
    this.fx.push({ kind: 'aoe', school: 'holy', x: t.x, y: t.y, ...this.mapPosition(t), t: 0, r: 10 * YARD, color: '#FFE9A8' });
    for (const v of victims) this.hurt(v, share, from, 'holy');
    if (from !== t && from.cls) this.pushEvent(CLASSES[from.cls].name + '·神罚天降 · 引爆');
  },

  /* 神圣风暴（惩戒骑）：直线 AOE（窄锥角近似 12 码宽 × 20 码长）。
     只命中 1 人触发圣光裁决 +solo；对神罚标记目标 +25% 喂引爆池。 */
  castConeStorm(u, t, s) {
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    const dx0 = t.x - u.x, dy0 = t.y - u.y;
    const dl = Math.hypot(dx0, dy0) || 1;
    const dx = dx0 / dl, dy = dy0 / dl;
    this.mountCombat(u);
    this.playSkillPose(u, s, t, 'weapon');
    this.recordSkillTravel(u, t, s, 'holy', { to: this.skillTravelPoint(t, 2) });
    const hits = [];
    for (const o of this.units) {
      if (o.dead || o.side === u.side || !this.canAffect(u, o)) continue;
      const ox = o.x - u.x, oy = o.y - u.y;
      const od = Math.hypot(ox, oy) || 1;
      if (od > s.coneLen || od < 1) continue;
      if ((ox * dx + oy * dy) / od < (s.coneDot || 0.64)) continue;
      hits.push({ o, od });
    }
    hits.sort((a, b) => a.od - b.od);
    const tax = (cls.hybrid || cls.skills.heal) ? HYBRID_DMG_TAX : 1;
    for (const h of hits) {
      let dmg = u.atk * (s.dmg || 1) * INSTANT_BALANCE * tax
        * this.passiveMul(u, h.o) * this.rollProc(u) * (0.9 + Math.random() * 0.2);
      if (s.solo && hits.length === 1) {
        dmg *= 1 + s.solo;
        this.fx.push({ kind: 'skill', soft: false, x: h.o.x, y: h.o.y - 26, ...this.mapPosition(h.o), t: 0, text: '圣光裁决', color: cls.color });
      }
      if (h.o.penT > this.t && h.o.penBy === u) dmg *= 1 + (s.markBonus || 0);
      this.hurt(h.o, dmg, u, 'holy');
    }
    if (s.cost) u.rage = Math.max(0, u.rage - s.cost);
    u.cd = Math.max(ROLES[u.role].cd * (0.9 + Math.random() * 0.2), 0.55);
    u.swing = 1;
    u.lastFightT = this.t;
    this.stat.skills = (this.stat.skills || 0) + 1;
    this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, s), school: 'holy', x: u.x + dx * s.coneLen * 0.5, y: u.y + dy * s.coneLen * 0.5,
      ...this.mapPosition(u), t: 0, r: 30, color: cls.color });
    if (hits.length) this.fx.push({ kind: 'slash', x: (u.x + t.x) / 2, y: (u.y + t.y) / 2 - 8, ...this.mapPosition(u), t: 0, ang: Math.atan2(t.y - u.y, t.x - u.x) });
  },

  /* ---------------- 邪DK：疮口 / 引爆 / 汁液 / 消散自爆 ---------------- */

  /* 腐坏疮口：弹药叠层。cap 5 / 12s，挂在敌人身上（换目标不清、目标死亡随死亡清）。
     同一施法者刷新时长；多来源（腐噬+2 / 食尸鬼+1）共享同一套 cap。 */
  applyWound(u, t, n) {
    if (!t || t.dead) return;
    if (t.woundBy !== u.id || this.t >= (t.woundT || 0)) t.woundN = 0;
    t.woundN = Math.min(5, (t.woundN || 0) + n);
    t.woundBy = u.id;
    t.woundT = this.t + 12;
    this.fx.push({ kind: 'skill', soft: true, x: t.x, y: t.y - 24, ...this.mapPosition(t), t: 0,
      text: '腐坏疮口×' + t.woundN, color: (CLASSES[u.cls] || {}).color });
  },

  /* 目标身上「我的」有效疮口层数（过期/换主归零）。 */
  woundStacksOf(u, t) {
    return t && !t.dead && t.woundBy === u.id && this.t < (t.woundT || 0) ? (t.woundN || 0) : 0;
  },

  /* 贴堆引爆选点（邪DK）：近战够得着的带疮目标里，挑「汁液圈内邻居最多」
     的那个引爆——引爆不只是结清伤害，还是唯一传染事件，落点=人堆中央。
     评分 = 邻居数×10 + 疮口层数（人堆优先，层数做平票判据）。 */
  woundBurstTarget(u, s) {
    const reach = ROLES[u.role].range;   // 只在当前挥击范围内换目标——保证这一发一定打得到
    const gate = t => t.hp / t.maxHp < 0.35 ? 2 : 4;
    let best = null, bestScore = -1;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (this.distanceBetween(u, o) > reach) continue;
      const stacks = this.woundStacksOf(u, o);
      if (stacks < gate(o)) continue;
      let near = 0;
      for (const e of this.units) {
        if (e.dead || e.side === u.side || e === o) continue;
        if (this.distanceBetween(e, o) <= (s.juice || 30)) near++;
      }
      const score = near * 10 + stacks;
      if (score > bestScore) { bestScore = score; best = o; }
    }
    return best;
  },

  /* 坏死疫病标记检测（军团食腐 / 尸爆火种共用）：带病=身上有未过期的坏死疫病 dot。 */
  hasDisease(o) {
    return !!(o && !o.dead && o.dots && o.dots.some(dot => dot.key === '坏死疫病' && dot.until > this.t));
  },

  /* 湮疮一击：当场引爆全部疮口（每层 +0.20，无台账无均摊——与神罚的延迟引爆分家），
     引爆后清空重计；汁液飞溅：给引爆目标 15 码内的其他敌人挂坏死疫病
     （0.05/s × 10s，刷新不叠层——主动铺病口（尸爆为亡语二次口），疫病=尸爆火种+军团食腐增伤源）。
     主目标本身不吃疫病（汁液只溅别人），引爆就是结清伤害+一次传染事件。 */
  castWoundBurst(u, t, s) {
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    const stacks = this.woundStacksOf(u, t);
    this.mountCombat(u);
    this.playSkillPose(u, s, t, 'weapon');
    this.recordSkillTravel(u, t, s, 'shadow', { to: this.skillTravelPoint(t, 2) });
    const tax = (cls.hybrid || cls.skills.heal) ? HYBRID_DMG_TAX : 1;
    const base = u.atk * (s.dmg || 0.95) * INSTANT_BALANCE * tax
      * this.passiveMul(u, t) * this.rollProc(u) * (0.9 + Math.random() * 0.2);
    const burstDmg = u.atk * (s.woundBurst || 0.20) * stacks * INSTANT_BALANCE * tax;
    let juiced = 0;
    if (stacks > 0) {
      for (const o of this.units) {
        if (o.dead || o.side === u.side || o === t || !this.canAffect(u, o)) continue;
        if (this.distanceBetween(o, t) > (s.juice || 30)) continue;
        if (this.t < (o.immuneT || 0)) continue;
        this.addDot(o, { name: '坏死疫病', dot: 10, dotMul: 0.05, style: 'shadow', fxSchool: 'shadow' }, u);
        juiced++;
      }
      this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, s), school: 'shadow', x: t.x, y: t.y, ...this.mapPosition(t), t: 0, r: s.juice || 30, color: cls.color });
    }
    t.woundN = 0; t.woundT = 0; t.woundBy = 0;
    this.fx.push({ kind: 'hit', ...skillVisualEvent(u, s), school: 'shadow', x: t.x, y: t.y, ...this.mapPosition(t), t: 0, flip: u.x > t.x });
    this.hurt(t, base + burstDmg, u, 'shadow');
    u.rage = Math.max(0, u.rage - (s.cost || 50));
    u.cd = Math.max(ROLES[u.role].cd * (0.9 + Math.random() * 0.2), 0.55);
    u.swing = 1;
    u.lastFightT = this.t;
    this.stat.skills = (this.stat.skills || 0) + 1;
    /* 样板间审计口径：引爆次数 / 引爆伤害占比 / 单次传病数（50 层实测回填用）。 */
    u._detN = (u._detN || 0) + 1;
    u._detBurstSum = (u._detBurstSum || 0) + burstDmg;
    u._detTotalSum = (u._detTotalSum || 0) + base + burstDmg;
    u._juiceN = (u._juiceN || 0) + juiced;
    if (stacks > 0) this.fx.push({ kind: 'skill', soft: false, x: t.x, y: t.y - 30, ...this.mapPosition(t), t: 0,
      text: '引爆×' + stacks, color: cls.color });
  },

  /* 消散自爆（亡骸军团）：骷髅到期消散或被击杀（图腾血量归零=整波被打掉）时，
     每只在各自位置 8 码自爆 0.30 全额——不连锁、与尸爆分开计数；
     主人已死时军团随主人消散（kill() 直接删图腾），不炸。 */
  scourgeExplode(totem) {
    if (totem.exploded) return;
    totem.exploded = true;
    const owner = this.unitById(totem.owner);
    if (!owner || owner.dead) return;
    const dmg = owner.atk * (totem.attack.explode || 0.30) * INSTANT_BALANCE;
    const r = totem.attack.explodeR || 8 * YARD;
    for (const m of (totem.members || [])) {
      this.fx.push({ kind: 'aoe', school: 'shadow', x: m.x, y: m.y, ...this.mapPosition(m), t: 0, r, color: (CLASSES[owner.cls] || {}).color });
      for (const o of this.units) {
        if (o.dead || o.side === owner.side) continue;
        if (this.distanceBetween(o, m) > r) continue;
        this.hurt(o, dmg, owner, 'shadow');
        owner._minionDmg = (owner._minionDmg || 0) + dmg;   // 审计口径
      }
      owner._skelBlasts = (owner._skelBlasts || 0) + 1;
    }
    this.pushEvent((CLASSES[owner.cls] || {}).name + '·亡骸骷髅消散自爆');
  },

  /* 神圣庇佑反炸（惩戒骑）：盾破/到期结算，伤害 = 已吸收量 + 剩余盾额，
     由惩戒骑 10 码内所有敌人均摊 —— 打得越狠炸得越狠。 */
  explodeBlessing(u) {
    const amount = (u.blessAbsorb || 0) + (u.shieldHp || 0);
    u.blessShield = false; u.blessAbsorb = 0; u.blessT = 0;
    if (amount <= 0) return;
    const victims = (this.units || []).filter(o => o && !o.dead && o.side !== u.side
      && this.distanceBetween(o, u) <= 10 * YARD);
    if (!victims.length) return;
    const share = amount / victims.length;
    this.fx.push({ kind: 'aoe', school: 'holy', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: 10 * YARD, color: '#FFE9A8' });
    this.pushEvent(CLASSES[u.cls].name + '·神圣庇佑 · 反炸');
    for (const v of victims) this.hurt(v, share, u, 'holy');
  },

  /* per-skill 攻击射程（惩戒骑审判/光明利刃 20 码远程化）：
     近战默认贴身 role.range*0.9；列表里带 s.range 的攻击 CD 就绪时出手半径放大。 */
  rangedAttackReady(u, d) {
    const list = (CLASSES[u.cls].skills && CLASSES[u.cls].skills.attacks) || [];
    for (const a of list) {
      const reach = a.range || a.coneLen;
      if (!reach) continue;
      if (a.cost && (u.rage || 0) < a.cost) continue;
      if ((u.atkCd[a.name] || 0) > this.t) continue;
      if (d !== undefined && d > reach) continue;
      return true;
    }
    return false;
  },

  /* 灵魂燃烧提前结清施法者留在目标身上的持续伤害。 */
  soulburn(t, from, skill) {
    if (!t || t.dead) return;
    this.recordSkillTravel(from, t, skill, 'shadow');
    let pay = 0;
    if (this.t < t.dotT && t.dotDps > 0 && t.dotFrom === from) {
      pay += t.dotDps * (t.dotT - this.t);
      t.dotT = 0; t.dotDps = 0;
    }
    for (let i = t.dots.length - 1; i >= 0; i--) {
      const d = t.dots[i];
      if (d.from !== from || d.until <= this.t) continue;
      /* 鬼影缠身：收割结清也按加深后的数字算——先缠后割才吃得满。 */
      const hauntMul = (this.t < (t.hauntUntil || 0) && from === t.hauntBy) ? 1 + (t.hauntMul || 0) : 1;
      pay += d.dps * (d.until - this.t) * hauntMul;
      t.dots.splice(i, 1);
    }
    if (t.seedBy === from) {
      const seed = t.dots.find(dot => dot.seed && dot.until > this.t && !dot.from.dead);
      const seedSkill = seed && CLASSES[seed.from.cls]?.skills?.attacks?.find(attack => attack.name === seed.key);
      t.seedT = seed?.until || 0;
      t.seedBy = seed?.from || 0;
      t.seedVisual = seedSkill ? skillVisualEvent(seed.from, seedSkill) : null;
    }
    if (pay > 0) {
      /* 灵魂收割（痛苦术评级斩杀位）：目标 <35% 血时结清伤害 ×1.5——
         评级战场死亡频次高，低血目标收割频率远高于竞技场，斩杀位是身份技。 */
      if (t.hp / t.maxHp < 0.35) { pay *= 1.5; from._soulHarvest = (from._soulHarvest || 0) + 1; }
      this.hurt(t, pay, from, 'shadow');
      this.fx.push({ kind: 'aoe', ...skillVisualEvent(from, skill), school: 'shadow', x: t.x, y: t.y, ...this.mapPosition(t), t: 0, r: 60, color: '#8B4AE0' });
    }
  },

  spawn(u) {
    const base = this.spawnPoint(u);
    const a = Math.random() * Math.PI * 2;
    const r = 12 + Math.random() * (base.spread ?? 38);
    u.x = clamp(base.x + Math.cos(a) * r, 26, this.field.w - 26);
    u.y = clamp(base.y + Math.sin(a) * r, 26, this.field.h - 26);
    u.hp = u.maxHp;
    u.dead = false;
    u.deadT = 0;
    u.weaponStrike = null;
    u.lastWeaponHand = -1;
    u.spellPoseUntil = 0;
    u.spellPoseAt = 0;
    u.spellPoseFromCast = false;
    u.handGlowSchool = '';
    this.onSpawn(u, base);
    u.cd = Math.random() * 0.6;
    u.stealth = false;
    u.seenBy = {};
    u.spotted = false;
    u.task = this.startingTask;
    u.state = 'move';
    u.tgt = null;
    u.engaged = 0;
    u.order = null; u.orderReflexT = 0; u.orderAt = 0;  // 复活后重新由指挥官受令
    this.dismount(u);
    u.mountCombatUntil = 0;
    u.mountThreatUntil = 0;
    u.nav = null;
    u.lastRamp = null;
    u.revengeT = 0; u.fightHoldT = 0;
    u.lastFightT = 0; u.dmgT = 0; u.spdT = 0; u.healT = 0;
    u.hasteT = 0; u.hasteMul = 0;
    u.ghostWolfUntil = 0;
    u.demonFormUntil = 0;
    u.buffKind = ''; u.buffColor = '#f4ce6e'; u.crate = null; u.crateT = 0;
    u.skillCd = 0; u.healCutT = 0; u.atkCd = {};
    u.burstCd = 0; u.atkIdx = 0;
    u.foodT = 0; u.foodCd = 0; u.foodSpot = null; u.foodSpotT = 0;
    u.dotT = 0; u.dotDps = 0; u.dotFrom = null;
    u.dots = [];
    u.seedT = 0; u.seedBy = 0; u.seedVisual = null;
    u.hots = []; u.hotT = 0; u.hotDps = 0;
    u.drT = 0; u.dr = 1; u.immuneT = 0; u.dodgeT = 0; u.slowT = 0; u.slowMul = 0.78;
    u.markT = 0; u.markDmg = 0; u.feignT = 0;
    u.pet = null; u.frenzyT = 0; u.petSummonCd = 0;
    u.rage = u.rageMax ? Math.min(u.rageMax, u.rageStart || 0) : 0;
    u.furStacks = []; u.furAt = 0;
    u.ccT = 0; u.ccCount = 0; u.ccLastT = -99; u.ccImmuneT = 0; u.rootT = 0;
    u.cycloneT = 0;   // 旋风（恢复德）：吹上天期间无法行动/免伤/免治疗/不可锁定
    u.vengT = 0; u.reflectT = 0; u.reflectMul = 0;
    u.sdCount = 0; u.sdArmed = false;   // 突然死亡：复活清零
    u.rampTgt = 0; u.rampStack = 0;     // 摧枯拉朽：复活清零
    /* 邪DK：重生满层骸骨壁垒重新开窗；滚雪球死亡即清（死亡清零在 kill() 已处理，
       这里兜底）；疮口/疫病挂在敌人身上，随目标死亡在 applyWound/kill() 里自然清理。 */
    if (u.boneMax) { u.boneStacks = u.boneMax; u.boneRefillAt = this.t + (u.boneRefill || 10); }
    u.snowStacks = 0; u.snowT = 0;
    u.wrathT = 0; u.wrathCd = 0;   // wrathMul 是被动值，复活不清
    u.procT = 0; u.procMul = 1; u.silenceT = 0; u.fleeZone = null; u.fleeZoneUntil = 0;
    u.atoneT = 0; u.atoneBy = 0; u.dissolveT = 0;   // 牧师：救赎标记 / 消散自锁
    u.formStep = 0; u.formTgt = 0; u.formT = -99; u.formHits = 0; u.formBonus = 0;
    u.cloneT = 0; u.cloneStrikes = null; u.karmaT = 0; u.karmaPool = 0; u.disarmT = 0;
    u.attackCombo = null; u.swiftHealT = 0; u.backdraftT = 0;
    u.beaconTgt = 0; u.beaconUntil = 0; u.sleepT = 0;   // 奶骑：道标挂载 / 忏悔软控复活清零
    u.mongooseT = 0; u.mongooseStacks = 0;
    u.mistT = 0; u.mistBy = 0; u.teaT = 0;
    if (u.castGuardCdVal) u.castGuardCd = 0;   // 星界沟通：复活后护读条可用
    u.burstT = 0; u.burstMul = 1; u.burstName = '';
    u.brandSpellBy = 0; u.brandPhysBy = 0;   // 烙印不跨复活
    u.totemDmgT = 0; u.totemDmg = 0; u.totemDrT = 0; u.totemDr = 0;   // 萨满图腾光环
    u.springCd = 0;   // 恢复萨：治疗之泉图腾的独立周期
    u.leechT = 0;     // 限时吸血（萨满之怒）：到期清掉 leech
    u.shieldHp = 0; u.shieldT = 0; u.rageHurtT = 0;
    u.tauntBy = 0; u.tauntT = 0;
    u.tacCd = 0; u.survCd = 0; u.suppCd = 0; u.mobCd = 0; u.tauntCd = 0;
    u.intCd = 0;
    u.healCutMul = 0.5;
    u.castKind = ''; u.castT = 0; u.castDur = 0; u.castName = ''; u.castStyle = '';
    u.castSkill = null; u.castTgt = null; u.castFriends = null;
    u.castDmg = 0; u.castBurst = false;
    u.instantT = 0;   // 激活窗口不跨复活
    u.igniteT = 0; u.ignitePool = 0; u.igniteBy = 0; u.igniteVisual = null;
    u.hotStreakT = 0; u.hotStreakHits = 0; u.hotStreakTgt = 0; u.hotStreakDeaths = 0;
    u.frostCount = 0; u.fingerT = 0; u.dragonMarkT = 0; u.dragonMarkBy = 0;
    u.essenceTickT = 0; u.chargeTier = 1;
    u.timeStopT = 0; u.echoTgt = 0; u.echoTgtUntil = 0; u.essenceFlashT = 0; u.chargeBreakT = 0;
    u.echoT = 0; u.echoBy = 0; u.echoMul = 0;
    u.dilateT = 0; u.dilateDot = 0; u.dmgLog = []; u.rewindCd = 0;
    u.scaleT = 0; u.hoverT = 0; u.hoverSlowT = 0;
    u.gate = null; u.gateT = 0; u.gateCd = {};
    u.auraVisual = null; u.auraT = 0; u.auraNext = 0; u.auraR = 0; u.auraDps = 0; u.auraGain = 0; u.auraTickGain = 0;
    u.channelT = 0; u.channelNext = 0; u.channelSkill = null;
    u.manualCast = null;
    u.lowHasteT = 0; u.lowHasteMul = 0;
    u.burstMaxHp = 0;
    u.commitTask = -1; u.commitT = 0;   // 派往湖心岛的路途承诺
    u.garrisonT = 0;                    // 到位后的驻守锁
    u.wetT = 0; u.wetNet = 0; u.dryUntil = 0;
    u.wx = u.x; u.wy = u.y;
    u.h = this.layerAt(u.x, u.y, u);
    /* 兽王猎：每次 spawn（含开局与复活）都重新召唤宠物。
       旧宠物实体在 kill 里已标记为 dead 等待召唤，这里挂一只新的。 */
    if ((CLASSES[u.cls] || {}).pet) this.summonPet(u);
    return base;
  },

  alive(side) {
    let n = 0;
    for (const u of this.units) if (!u.dead && (!side || u.side === side)) n++;
    return n;
  },

  /* 两军交错排列：否则每一帧联盟都先更新、先到位、先开旗，白送先手 */
  interleave() {
    const p = [], e = [];
    for (const u of this.units) (u.side === 'p' ? p : e).push(u);
    const out = [];
    const n = Math.max(p.length, e.length);
    for (let i = 0; i < n; i++) {
      if (p[i]) out.push(p[i]);
      if (e[i]) out.push(e[i]);
    }
    this.units = out;
  },

  unitById(id) {
    for (const u of this.units) if (u.id === id) return u;
    return null;
  },

  takeControl(id, yaw = 0) {
    const unit = this.unitById(id);
    if (this.over || !unit || unit.dead || unit.npc || unit.side !== 'p') return false;
    this.releaseControl();
    this.control = { unit, deaths: unit.deaths, yaw, pitch: 0, forward: 0, right: 0, request: null, message: '', rangeWarningUntil: 0,
      jumpRequested: false, jumpStartedAt: null };
    unit.manualYaw = yaw;
    unit.nav = unit.route = unit.frostRoute = null;
    unit.tgt = null;
    return true;
  },

  releaseControl() {
    if (!this.control) return;
    const { unit } = this.control;
    delete unit.manualYaw;
    unit.nav = unit.route = unit.frostRoute = null;
    unit.tgt = null;
    this.control = null;
  },

  controlledUnit() {
    const c = this.control;
    if (!c) return null;
    if (this.over || c.unit.dead || c.unit.deaths !== c.deaths || this.unitById(c.unit.id) !== c.unit) {
      this.releaseControl();
      return null;
    }
    return c.unit;
  },

  setControlInput(forward, right, touchMovement = false) {
    if (this.control) Object.assign(this.control, { forward, right, touchMovement });
  },

  aimControl(yaw, pitch) {
    if (!this.control) return;
    Object.assign(this.control, { yaw, pitch });
    this.control.unit.manualYaw = yaw;
  },

  queueControlSkill(id, targetId) {
    if (!this.controlledUnit()) return;
    const target = this.unitById(targetId);
    this.control.request = { id, target, deaths: target?.deaths };
  },

  queueControlMount() {
    if (this.controlledUnit()) this.control.request = { mount: true };
  },

  toggleControlMount(unit, moving) {
    if (unit.mounted || unit.mountCastUntil) {
      const message = unit.mounted ? '已下马' : '已取消召唤坐骑';
      this.dismount(unit);
      return message;
    }
    if (moving) return '请停下后召唤坐骑';
    if (!this.canMountAt(unit)) return '此处无法召唤坐骑';
    if (this.t < unit.riseUntil || this.mountBlocked(unit, true)) return '当前无法召唤坐骑';
    this.breakStealth(unit, 'mount');
    this.startMountCast(unit);
    return '';
  },

  queueControlJump() {
    const unit = this.controlledUnit();
    if (unit && this.canStartControlJump(unit)) this.control.jumpRequested = true;
  },

  controlJumpActive(control) {
    return control?.jumpStartedAt != null && this.t - control.jumpStartedAt < CONTROL_JUMP_DURATION;
  },

  canStartControlJump(unit) {
    const blockedUntil = Math.max(unit.rootT || 0, unit.ccT || 0, unit.blindT || 0,
      unit.cycloneT || 0, unit.dissolveT || 0, unit.riseUntil || 0);
    return !unit.transit?.committed && !this.controlJumpActive(this.control)
      && this.t >= blockedUntil && !this.inWater(unit.x, unit.y);
  },

  controlJumpProgress(unit) {
    const control = this.control;
    if (!control || control.unit !== unit || unit.dead || control.jumpStartedAt == null) return null;
    return (this.t - control.jumpStartedAt) / CONTROL_JUMP_DURATION;
  },

  controlJumpHeight(unit) {
    const progress = this.controlJumpProgress(unit);
    return progress != null && progress >= 0 && progress < 1 ? CONTROL_JUMP_HEIGHT * 4 * progress * (1 - progress) : 0;
  },

  targetableForControl(unit, target) {
    return target && !target.dead && this.t >= (target.cycloneT || 0)
      && (target.side === unit.side || (this.t >= (target.feignT || 0) && !this.isHidden(target, unit)));
  },

  controlSkills(unit) {
    const skills = CLASSES[unit.cls]?.skills || {};
    return CONTROL_SKILL_SLOTS.flatMap(slot =>
      [].concat(skills[slot] || []).map(skill => {
        let target = 'self';
        if (slot === 'heal' || (slot === 'survival' && skill.kind === 'guard')) target = 'ally';
        if (slot === 'support' && ['mark', 'freezetrap', 'haunt'].includes(skill.kind)) target = 'enemy';
        if (slot === 'support' && (['riptide', 'shield', 'activate'].includes(skill.kind) || !skill.kind && !skill.totem)) target = 'ally';
        if (slot === 'interrupt' || slot === 'taunt' || (slot === 'tactical' && skill.kind !== 'typhoon')) target = 'enemy';
        if (slot === 'mobility' && ['charge', 'pull', 'leapstrike'].includes(skill.kind)) target = 'enemy';
        if (slot === 'attacks' || slot === 'burst') {
          target = skill.allyHeal ? 'either' : 'enemy';
          if (skill.aura || skill.totem || skill.cloneT || skill.groupHot || skill.burstT && !skill.channel || skill.selfHeal || skill.radius || skill.scourge) target = 'self';
        }
        if (skill.kind === 'typhoon' || skill.kind === 'leap' || skill.cone || skill.coneHeal) target = 'direction';
        return { id: skill.visualId || (slot === 'attacks' ? slot + ':' + skill.name : slot), slot, skill, target };
      }));
  },

  controlCooldown(unit, entry) {
    const slotReady = unit[CONTROL_COOLDOWNS[entry.slot]] || 0;
    return Math.max(0, unit.cd, slotReady - this.t, (unit.atkCd[entry.skill.name] || 0) - this.t);
  },

  controlSkillError(unit, entry, target, moving = false) {
    if (!entry) return '技能不可用';
    const { skill, slot } = entry;
    const cleanse = skill.kind === 'tremor' || skill.cleanse;
    if (this.t < unit.riseUntil || this.t < unit.dissolveT || this.t < unit.cycloneT
        || !cleanse && (this.t < unit.ccT || this.t < unit.blindT)) return '当前无法行动';
    const spell = skill.cast || slot === 'heal' || slot === 'breath' || skill.totem
      || isSpellSchool(skill.fxSchool || skill.style);
    if (!cleanse && this.t < unit.silenceT && spell) return '沉默中';
    if (unit.castKind) return '正在施法';
    if (this.controlCooldown(unit, entry) > 0) return '技能冷却中';
    if ((skill.needsPet || skill.kind === 'intimidate') && !this.canCommandPet(unit)) return '没有可参战的宠物';
    if (skill.kind === 'healpet' && (!unit.pet || unit.pet.state === 'dead')) return '没有可治疗的宠物';
    const freeBite = skill.petBite && this.t < unit.frenzyT;
    if (skill.cost && !freeBite && unit.rage < skill.cost) return '资源不足';
    if ((entry.target === 'enemy' || entry.target === 'either') && (slot === 'attacks' || slot === 'burst')
        && this.t < unit.disarmT) return '缴械中';
    if (skill.vanish && this.carriesObjective(unit)) return '携带战场目标时无法消失';
    const instant = this.t < unit.instantT || (slot === 'heal' && (this.t < unit.teaT || this.t < unit.swiftHealT))
      || this.quickAttack(unit, target, skill)
      || (skill.hotStreak && this.t < unit.hotStreakT && unit.hotStreakTgt === target?.id);
    if (moving && skill.cast && !skill.moveCast && !skill.moveChannel && !instant) {
      return this.controlJumpActive(this.control) ? '落地后施放' : '停下后施放';
    }
    if (entry.target === 'self' || entry.target === 'direction') return '';
    if (!this.targetableForControl(unit, target)) return '请选择有效目标';
    const ally = target.side === unit.side;
    if (entry.target === 'enemy' && ally) return '该技能需要敌方目标';
    if (entry.target === 'ally' && !ally) return '该技能需要友方目标';
    if (skill.kind === 'activate' && target === unit) return '请选择另一名队友';
    const obstruction = this.controlTargetError(unit, entry, target);
    if (obstruction) return obstruction;
    if (skill.soulburn && !this.hasOwnDot(target, unit)) return '请先施加自己的持续伤害';
    if (skill.kind === 'kick' && !target.castKind) return '目标正在读条时才能打断';
    if (['kick', 'cyclone', 'sleep'].includes(skill.kind) && (!this.canControl(target)
      || this.t < target.immuneT || this.t < target.scaleT)) return '目标免疫此技能';
    return '';
  },

  controlTargetError(unit, { slot, skill }, target) {
    if (!this.targetableForControl(unit, target) || this.unitById(target.id) !== target) return '目标已失效';
    const ally = target.side === unit.side;
    const range = (ally && skill.allyRange) || skill.range
      || (ally ? HEAL_RANGE : slot === 'mobility' ? 240 : skill.finish ? unit.range + 40 : unit.range);
    if (Math.hypot(unit.x - target.x, unit.y - target.y) > range) return CONTROL_RANGE_MESSAGE;
    const attack = !ally && (slot === 'attacks' || slot === 'burst');
    return target !== unit && (!this.controlSight(unit, target) || attack && !this.canHit(unit, target)) ? '目标被遮挡' : '';
  },

  controlSight(unit, target) {
    return this.canAffect(unit, target) && this.projectileSight({
      origin: this.mapPosition(unit), originX: unit.x, originY: unit.y,
      originHeight: this.elevationAt(unit.x, unit.y, unit) + 12,
    }, target);
  },

  manualCastTargetValid(unit, { entry, target, deaths }) {
    return !target || target.deaths === deaths && !this.controlTargetError(unit, entry, target);
  },

  castControlled(u, entry, selected, yaw) {
    const { slot, target } = entry;
    let { skill } = entry;
    const recipient = target === 'self' || target === 'direction' ? null : selected;
    switch (slot) {
      case 'heal': return this.castHeal(u, { skill, target: recipient, entry });
      case 'breath':
        this.beginCast(u, 'heal', skill, false, null, null, 0, { entry, yaw });
        if (skill.cost) u.rage -= skill.cost;
        if (skill.cd) u.atkCd[skill.name] = this.t + skill.cd;
        return true;
      case 'survival': return this.trySurvival(u, recipient, 0, true, yaw);
      case 'support': return this.castSupport(u, recipient, skill, true);
      case 'mobility':
        return this.castMobility(u, recipient, recipient ? Math.hypot(recipient.x - u.x, recipient.y - u.y) : 0, skill, true, yaw);
      case 'mitigate': return this.castMitigate(u, skill, true);
      case 'taunt':
        if (!this.canControl(recipient)) return false;
        this.castTaunt(u, recipient, skill);
        return true;
      case 'fur': return this.tryFur(u, true);
      case 'springTotem':
        this.dismount(u);
        this.playSpellPose(u, skill, 'water');
        this.placeTotem(u, skill.totem, skill);
        u.springCd = this.t + skill.cd;
        u.cd = Math.max(u.cd, 0.55);
        return true;
      case 'tactical':
      case 'interrupt':
        this.castTactical(u, recipient, skill, yaw);
        u[slot === 'interrupt' ? 'intCd' : 'tacCd'] = this.t + skill.cd;
        return true;
    }

    if (slot === 'burst') u.burstCd = this.t + skill.cd;
    const manual = { entry, target: recipient, deaths: recipient?.deaths, yaw };
    if (target === 'direction') {
      const cls = CLASSES[u.cls];
      const tax = cls.hybrid || cls.skills.heal ? HYBRID_DMG_TAX : 1;
      const wrath = this.t < u.wrathT ? 1 + (u.wrathMul || 0.3) : 1;
      const burst = this.t < u.burstT ? u.burstMul || 1 : 1;
      const totem = this.t < u.totemDmgT ? 1 + (u.totemDmg || 0) : 1;
      const base = u.atk * (this.t < u.dmgT ? CRATE_DMG : 1) * (skill.dmg || 1) * tax * wrath * burst * totem;
      const passive = u.role === 'ranged' ? 1 : this.passiveMul(u, null);
      const dmg = base * passive * this.rollProc(u) * (0.9 + Math.random() * 0.2);
      this.beginCast(u, 'attack', skill, slot === 'burst', null, null, dmg, manual);
      return true;
    }
    if (skill.channel && (target === 'self' || !recipient)) {
      /* 剑刃风暴：self 目标的引导形态技 —— 和 direction 分支同一套伤害结算，
         引导由 beginCast(skill.channel) 接管，逐跳走 channelHit 的 radius 分支。 */
      const cls = CLASSES[u.cls];
      const tax = cls.hybrid || cls.skills.heal ? HYBRID_DMG_TAX : 1;
      const burst = this.t < u.burstT ? u.burstMul || 1 : 1;
      const base = u.atk * (this.t < u.dmgT ? CRATE_DMG : 1) * (skill.dmg || 1) * tax * burst;
      const passive = u.role === 'ranged' ? 1 : this.passiveMul(u, null);
      const dmg = base * passive * this.rollProc(u) * (0.9 + Math.random() * 0.2);
      this.beginCast(u, 'attack', skill, true, null, null, dmg, manual);
      return true;
    }
    if (target === 'self') {
      this.castSelfAttack(u, skill);
      return true;
    }
    if (skill.allyHeal && recipient.side === u.side) {
      this.mountCombat(u);
      this.playSpellPose(u, skill, skill.style || 'holy');
      this.healWithAttack(u, recipient, skill);
      if (skill.cost) u.rage -= skill.cost;
      if (skill.gain) u.rage = Math.min(u.rageMax, u.rage + skill.gain);
      if (skill.cd) u.atkCd[skill.name] = this.t + skill.cd;
      u.cd = ROLES[u.role].cd;
      this.fx.push({ kind: 'skill', ...skillVisualEvent(u, skill), x: u.x, y: u.y - 18, ...this.mapPosition(u),
        t: 0, text: skill.name, color: CLASSES[u.cls].color });
      return true;
    }
    u.tgt = recipient;
    const pick = { s: skill.allyHeal ? { ...skill, allyHeal: 0 } : skill, burst: slot === 'burst', manual };
    if (CLASSES[u.cls].skills.form && slot === 'attacks') this.controlForm(u, recipient, pick);
    if (u.role === 'ranged') this.shoot(u, recipient, pick);
    else this.melee(u, recipient, pick);
    return true;
  },

  controlForm(u, target, pick) {
    const { form, attacks } = CLASSES[u.cls].skills;
    const index = attacks.indexOf(pick.s);
    const reset = u.formTgt !== target.id || this.t - u.formT > (form.gap || 2);
    const expected = reset ? 0 : u.formStep % attacks.length;
    const matched = index === expected;
    pick.formBroken = !matched || reset && u.formHits > 0;
    pick.formLast = index === attacks.length - 1;
    pick.formChained = matched && pick.formLast;
    u.formTgt = target.id;
    u.formT = this.t;
    u.formStep = matched || index === 0 ? (index + 1) % attacks.length : 0;
  },

  updateControlled(u, dt) {
    const c = this.control;
    const moving = Boolean(c.forward || c.right);
    const jumping = this.controlJumpActive(c) || u.transit?.committed;
    if (moving || jumping || c.request) u.foodT = 0;
    const request = c.request;
    c.request = null;
    let used = false;
    if (request?.mount) {
      c.message = this.toggleControlMount(u, moving || jumping);
    } else if (request) {
      const entry = this.controlSkills(u).find(entry => entry.id === request.id);
      const target = request.target?.deaths === request.deaths ? request.target : null;
      c.message = this.controlSkillError(u, entry, target, moving || jumping);
      if (c.message === CONTROL_RANGE_MESSAGE) c.rangeWarningUntil = this.t + 1.5;
      if (!c.message) {
        used = this.castControlled(u, entry, target, c.yaw);
        c.message = used ? entry.skill.name : '当前条件无法施放';
        if (used) {
          this.dismount(u);
          this.interruptObjective(u, false);
          u.capLockT = Math.max(u.capLockT || 0, this.t + 0.4);
        }
        if (u.castKind && u.castT <= this.t) this.finishCast(u);
      }
    }
    if (u.dead || this.t < u.riseUntil || this.t < u.dissolveT || this.t < u.cycloneT
        || this.t < u.ccT || this.t < u.blindT) return;
    if ((moving || jumping) && u.mountCastUntil) {
      this.dismount(u);
      c.message = jumping ? '跳跃取消召唤坐骑' : '移动取消召唤坐骑';
    }
    this.finishMountCast(u);
    u.mountTravel = Boolean(u.mounted || u.mountCastUntil);
    if (u.mountCastUntil) {
      u.state = 'idle';
      u.moving = false;
      return;
    }
    if (u.transit?.committed) {
      this.advance(u, u.transit.to, dt, 1);
      return;
    }
    if (moving || jumping) {
      this.interruptObjective(u, false);
      u.state = 'move';
      u.tryMove = true;
      if (!moving || this.t < u.rootT) return;
      const length = Math.hypot(c.forward, c.right);
      const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
      this.moveControlled(u, (sin * c.forward - cos * c.right) / length,
        (cos * c.forward + sin * c.right) / length, dt * Math.min(1, length));
    } else if (!used && !this.controlObjective(u)) {
      u.state = 'idle';
    }
  },

  pushEvent(text) {
    const last = this.events[this.events.length - 1];
    if (last && last.text === text && this.t - last.t < 3) return;
    this.events.push({ t: this.t, text });
    if (this.events.length > 60) this.events = this.events.slice(-40);
  },

  /* ---------------- 主循环 ---------------- */
  step(dt) {
    this.controlledUnit();
    if (this.over) return;
    this.t += dt;

    /* 复生（平衡德）：战复结算——2s 施法完成后在德鲁伊身边复活。
       德鲁伊中途阵亡/目标已被墓地复活则跳过（充能不消耗）。 */
    if (this._pendingRez && this._pendingRez.length) {
      for (let i = this._pendingRez.length - 1; i >= 0; i--) {
        const rz = this._pendingRez[i];
        if (this.t < rz.at) continue;
        this._pendingRez.splice(i, 1);
        const d = rz.by, u = rz.unit;
        d.rezUntil = 0; d.rezTarget = 0;
        if (!u.dead || d.dead || d.rezUsed) continue;
        d.rezUsed = true;
        const site = this.spawn(u);
        Object.assign(u, { x: clamp(d.x + 14, 26, this.field.w - 26), y: clamp(d.y + 10, 26, this.field.h - 26) });
        this.onRespawn(u, site);
        this.fx.push({ kind: 'rise', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, side: u.side });
        this.fx.push({ kind: 'heal', x: u.x, y: u.y - 14, ...this.mapPosition(u), t: 0, side: u.side, pct: 1.0, ...skillVisualEvent(d, { name: '复生' }) });
        this.pushEvent((CLASSES[d.cls] || {}).name + '·复生 · ' + (CLASSES[u.cls] || {}).name + ' 战场复活');
        d._rezN = (d._rezN || 0) + 1;
      }
    }

    // 复活波：阿拉希那种「整批一起活」
    if (this.t >= this.nextRespawn) {
      for (const u of this.units) {
        if (u.dead && u.respawnAt <= this.t + 0.001) {
          const site = this.spawn(u);
          if (site?.serviceId && this.revivalPulses.get(site.serviceId) !== this.t) {
            this.revivalPulses.set(site.serviceId, this.t);
          }
          this.onRespawn(u, site);
          this.fx.push({ kind: 'rise', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, side: u.side });
        }
      }
      this.nextRespawn = this.t + this.respawnEvery;
      this.pushEvent('复活波');
    }


    // 守点视野 + 物资箱：放在重排之前，指挥官才能按最新警报调人
    // 先算潜行/现形，再让视野、分岗、索敌读到最新的可见性
    this.updateStealth();
    this.updateAuras();     // 腐风灵气：移速光环 + 邪DK帧级计时（壁垒回充/雪球清零）
    this.updateBattlefieldAlerts();
    this.updateZones(dt);   // 日光术：区域内敌人持续沉默（在 AI 决策前结算）
    this.updateBattlefieldSupplies(dt);

    /* 指挥命令层：先推进命令状态机 / 慢思考产出任务单，
       再让调度器把命令落到岗位 —— 顺序反了命令会被这一轮重排吃掉。 */
    this.updateCommander();

    // 指挥官：每两秒多重新分一次岗
    this.allocTimer -= dt;
    if (this.allocTimer <= 0) {
      this.allocTimer = 2.0 + Math.random() * 0.7;
      this.allocate();
    }

    for (const u of this.units) {
      if (u.dead) { u.deadT += dt; continue; }
      this.updateUnit(u, dt);
    }

    this.updateTotems(dt);   // 萨满图腾：效果结算 + 到期/摧毁清理
    this.updatePets(dt);     // 兽王猎宠物：跟随/攻击/召回/召唤四态
    this.updateGates(dt);    // 恶魔之门：AI 走到 A 门主动交互 → B 门

    this.clampBounds();
    this.trackStuck?.();
    this.beforeProjectiles(dt);
    this.updateShots(dt);
    this.afterProjectiles(dt);
    this.updateFx(dt);
    this.checkEnd();
  },

  /* ================= 指挥命令总线 =================
     指挥官（AI 或未来的玩家）只往这里写任务单，绝不直接改 u.task / u.state。
     四级优先级：物理硬状态 > 命令 > 生存反射(2s) > 单位意愿。
     命令只决定「去哪、干什么」，怎么打仍由单位 AI 自己决定。 */

  /* 结构化战报：headless 测试可断言，UI 直接渲染。 */
  pushReport(type, text, meta) {
    const r = Object.assign({ t: this.t, type, text, source: 'ai_commander' }, meta || {});
    this.reports.push(r);
    if (this.reports.length > 120) this.reports = this.reports.slice(-80);
    /* 只有意图/结果/抗命进顶部 feed，避免「已传达」把战报刷满 */
    if (type === 'intent' || type === 'result' || type === 'refuse') this.pushEvent(text);
    return r;
  },

  verbText(v) {
    return { assault: '突击', defend: '防守', steal: '偷点',
      regroup: '集结', retreat: '撤退', support: '支援' }[v] || '前往';
  },

  /* ---------------- 命令目标点抽象 ----------------
     阿拉希：node 是 nodes[i] 索引（默认实现）。
     其他战场：提供 commandTargets()（动态目标点词表，坐标每次实时解析，
     支持旗/矿车这类移动实体）覆盖下面几个钩子即可接入命令总线。 */
  commandTargetOf(node) {
    if (typeof node === 'number') {
      const n = this.nodes && this.nodes[node];
      return n ? { ...n, r: n.r ?? n.radius ?? 24 } : null;
    }
    const t = (this.commandTargets ? this.commandTargets() : [])
      .find(t => t.id === node);
    return t ? { x: t.x, y: t.y, r: t.r || 26, name: t.name } : null;
  },

  /* 命令达成判定：阿拉希=占点语义（拿下/突袭）。defend 永不自动达成，守到期满。 */
  orderAchieved(o, n) {
    if (!n || n.owner == null) return null;
    const mine = n.owner === o.side && !n.assaultBy;
    const won = mine || n.assaultBy === o.side;
    if (won && o.verb !== 'defend') return (mine ? '拿下 ' : '突袭 ') + n.name;
    return null;
  },

  /* 遵从率采样：阿拉希=岗位等于命令目标；其他战场自行定义（如峡谷=覆盖生效中） */
  orderObeyHit(u, o) {
    return u.task === o.node;
  },

  /* 目标词表匹配：战场提供 commandNodeAliases 则用之（动态实体目标），
     否则用阿拉希五据点别名。一律最长别名优先。返回目标 id 或 -1。 */
  matchCommandTarget(raw, low, side) {
    const vocab = this.commandNodeAliases
      ? this.commandNodeAliases()
      : PC_NODE_ALIAS.map((aliases, id) => ({ id, aliases }));
    const flat = [];
    for (const entry of vocab) {
      for (const a of entry.aliases) flat.push({ a: String(a).toLowerCase(), id: entry.id });
    }
    flat.sort((x, y) => y.a.length - x.a.length);
    for (const f of flat) {
      if (low.indexOf(f.a) >= 0) return f.id;
    }
    /* 「守家 / 家 / 老家」= 离己方基地最近的据点（本图 p=马厩 · e=农场），
       野战口语里「家」不是地图标签，必须是动态目标；真实据点名优先。 */
    if (/家/.test(low) && this.home && this.nodes && this.nodes.length) {
      const base = this.home(side || 'p');
      if (base) {
        let best = -1, bd = Infinity;
        this.nodes.forEach((n, i) => {
          const d = Math.hypot(n.x - base.x, n.y - base.y);
          if (d < bd) { bd = d; best = i; }
        });
        if (best >= 0) return best;
      }
    }
    return -1;
  },

  /* 未写动词时的默认动作：阿拉希=己方点守/敌方点攻 */
  defaultCommandVerb(node, side) {
    const n = this.nodes && this.nodes[node];
    return n && n.owner === (side || 'p') ? 'defend' : 'assault';
  },

  /* ---------------- 玩家指挥官（文字指令 → 命令总线） ----------------
     玩家只写「谁 × 干什么 × 去哪」，不点地图、不框选、不微操。
     同一条命令落到不同性格 / 专精的人身上，执行风格不同（见 orderStyleFor），
     但目标、岗位、打法决策仍全部交给单位 AI 自己。 */
  playerHelp() {
    return '格式：谁 + 干什么 + 去哪 ｜ 例「3人 突击 矿洞」「勇猛 防守 铁匠铺」'
      + '「奶骑 支援 铁匠铺」「二队 偷点 农场」「全员 集结 铁匠铺」'
      + ' ｜ 据点：伐木场/矿洞/铁匠铺/农场/马厩'
      + ' ｜ 动词：突击/防守/偷点/支援/集结/撤退'
      + ' ｜ 选人：N人/全员/性格名/职业名/近战·远程·治疗/一队~八队/#序号'
      + ' ｜ 团队框架里拖头像编队，一队~八队读真实编队';
  },

  playerRoster(side) {
    return this.units.filter(u => u.side === (side || 'p') && !u.dead)
      .sort((a, b) => a.id - b.id);
  },

  /* 性格 / 专精决定「怎么执行」：不改目标、不改岗位、不改攻击决策，
     只改赶路速度、追击缰绳、到位后的站位半径和启动先后。 */
  orderStyleFor(u) {
    const cls = CLASSES[u.cls] || {};
    const heal = !!(cls.skills && cls.skills.heal);
    let s;
    if (u.trait === 'brave')
      s = { key: 'brave', label: '正面压上', leash: 2.3, moveMul: 1.12, hold: 0.85, lag: 0 };
    else if (u.trait === 'turtle' || u.trait === 'steady')
      s = { key: 'hold', label: '稳扎稳打守圈', leash: 1.5, moveMul: 0.94, hold: 1.15, lag: 0.5 };
    else if (u.trait === 'roam' || u.trait === 'hunter')
      s = { key: 'flank', label: '绕侧翼切入', leash: 2.1, moveMul: 1.06, hold: 0.9, lag: 0.2 };
    else
      s = { key: 'loyal', label: '直奔旗圈', leash: 1.9, moveMul: 1.04, hold: 1.0, lag: 0.3 };
    if (heal || cls.role === 'ranged') {
      s.leash = Math.min(s.leash, 1.7);
      s.moveMul = Math.min(s.moveMul, 0.98);
      s.label += '·保持距离';
    }
    return s;
  },

  playerStyle(u) {
    const o = this.orderActive(u) ? u.order : null;
    if (!o || o.source !== 'player') return null;
    if (!o.style) o.style = {};
    if (!o.style[u.id]) o.style[u.id] = this.orderStyleFor(u);
    return o.style[u.id];
  },

  /* 选人关键词过滤：性格 / 职业 / 专精 / 角色。
     用于「4队猎人守家」这类「先圈定编队、再在队里筛人」的口语。 */
  whoFilter(text, pool) {
    if (!text || !pool || !pool.length) return null;
    for (const pair of PC_TRAIT_ALIAS) {
      if (text.indexOf(pair[0]) >= 0) {
        const p = pool.filter(u => u.trait === pair[1]);
        if (p.length) return { pool: p, matched: pair[0] };
      }
    }
    for (const k in CLASSES) {
      const nm = CLASSES[k].name || '';
      if (nm.length >= 2 && text.indexOf(nm) >= 0) {
        const p = pool.filter(u => (CLASSES[u.cls] || {}).name === nm);
        if (p.length) return { pool: p, matched: nm };
      }
    }
    const kwList = [['治疗', 'heal'], ['奶', 'heal'], ['坦克', 'tank'],
      ['法系', 'ranged'], ['远程', 'ranged'], ['近战', 'melee'],
      ['机动', 'scout'], ['潜行', 'scout']];
    for (const pair of kwList) {
      if (text.indexOf(pair[0]) >= 0) {
        const p = pool.filter(u => {
          const c = CLASSES[u.cls] || {};
          if (pair[1] === 'heal') return !!(c.skills && c.skills.heal);
          if (pair[1] === 'tank') return u.role === 'melee' && c.stat && c.stat.hp >= 1.15;
          return c.role === pair[1] || u.role === pair[1];
        });
        if (p.length) return { pool: p, matched: pair[0] };
      }
    }
    return null;
  },

  /* 把一句野战口语拆成多条子命令：「1铁2木3矿，4队猎人守家」
     → ['1队 铁', '2队 木', '3队 矿', '4队猎人守家']。
     只认「数字+据点单字」连写串（>=2 对）才拆；其余按标点切。 */
  splitCallout(text) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const out = [];
    for (const clause of raw.split(/[，,；;、\n]+/).map(s => s.trim()).filter(Boolean)) {
      const pairs = [...clause.matchAll(/(\d)\s*队?\s*([铁木矿农马])/g)];
      if (pairs.length >= 2) {
        for (const m of pairs) out.push(m[1] + '队 ' + m[2]);
      } else out.push(clause);
    }
    /* 纯语气词（「快」「走」「冲」）不是命令，丢弃；
       无目标的承接句（「2队回防」「其他来铁」）继承上一句的据点。 */
    let lastNode = '';
    const filtered = [];
    for (const part of out) {
      if (/^(快|走|冲|上|动|快点|赶紧|快去|快上)$/.test(part)) continue;
      /* 纯状态播报（「铁被开了」「矿丢了」）是喊话不是命令，丢弃；
         带「别丢/别放/守」的是防守指令，不能被误伤。 */
      if (part.length <= 7 && /被开|被偷|被占|丢了|掉了|没了/.test(part)
          && !/别|守|防|来|去|偷|打|拿|抢|集|回/.test(part)) continue;
      if (this.matchCommandTarget(part, part.toLowerCase(), 'p') < 0) {
        const nm = lastNode || '';
        if (!nm) continue;
        filtered.push(part + ' ' + nm);
      } else {
        const id = this.matchCommandTarget(part, part.toLowerCase(), 'p');
        const n = this.nodes && this.nodes[id];
        if (n) lastNode = n.name;
        filtered.push(part);
      }
    }
    return filtered;
  },

  /* 话术按钮入口：一条口语可下达多条命令，逐条走同一条命令总线。
     返回 calls[]（每条的子结果）方便回执逐条显示。 */
  playerCallout(text, opts) {
    opts = opts || {};
    const side = opts.side || 'p';
    const parts = this.splitCallout(text);
    if (!parts.length) return { ok: false, message: '空指令', calls: [] };
    const calls = parts.map(sub => {
      const r = this.playerCommand(sub, opts);
      return { text: sub, ok: r.ok, message: r.message, order: r.order || null };
    });
    const okCount = calls.filter(c => c.ok).length;
    const summary = '话术「' + String(text) + '」：' + okCount + '/' + calls.length + ' 条下达';
    this.pushReport('player', summary, { source: 'player', ok: okCount > 0, input: String(text) });
    return { ok: okCount > 0, message: summary, calls };
  },

  /* 解析：据点别名 / 动词别名 / 选人（人数 · 性格 · 职业 · 专精 · 小队 · 序号）。
     纯函数式，不写任何状态，headless 测试可直接断言。 */
  parsePlayerCommand(text, side) {
    const raw = String(text || '').trim();
    if (!raw) return { ok: false, message: '空指令' };
    if (/^(help|\?|帮助|指令说明)$/i.test(raw))
      return { ok: false, help: true, message: this.playerHelp() };
    const low = raw.toLowerCase();
    const mine = this.playerRoster(side || 'p');
    const node = this.matchCommandTarget(raw, low, side || 'p');
    if (node == null || node === -1) {
      const names = this.commandTargets
        ? this.commandTargets().map(t => t.name).join(' / ')
        : '伐木场 / 矿洞 / 铁匠铺 / 农场 / 马厩';
      return { ok: false, message: '没听清目标据点（' + names + '）' };
    }
    let verb = '';
    const flat = [];
    for (let g = 0; g < PC_VERB_ALIAS.length; g++) {
      for (const a of PC_VERB_ALIAS[g]) flat.push({ a, v: PC_VERB_OF[g] });
    }
    flat.sort((x, y) => y.a.length - x.a.length);
    for (const f of flat) {
      if (low.indexOf(f.a.toLowerCase()) >= 0) { verb = f.v; break; }
    }
    if (!verb) verb = this.defaultCommandVerb(node, side || 'p');

    let pool = mine.slice(), matched = '', squadSel = false;
    const idxM = raw.match(/#(\d+)/);
    if (idxM) {
      const k = parseInt(idxM[1], 10) - 1;
      pool = mine[k] ? [mine[k]] : [];
      matched = '#' + idxM[1];
    } else {
      const squadM = raw.match(/(一队|二队|三队|四队|五队|六队|七队|八队|[1-8]队|前队|中队|后队)/);
      if (squadM) {
        const q = { '一队': 0, '1队': 0, '前队': 0, '二队': 1, '2队': 1, '中队': 1,
          '三队': 2, '3队': 2, '后队': 2, '四队': 3, '4队': 3, '五队': 4, '5队': 4,
          '六队': 5, '6队': 5, '七队': 6, '7队': 6, '八队': 7, '8队': 7 }[squadM[1]];
        /* 读真实编队（框架里拖过人后，「一队」就是现在的一队）。
           没编过队时 raidFor 会自动把前 15 人按 5 人一队排好，旧行为不变。 */
        const raid = this.raidFor(side || 'p');
        pool = (raid.squads[q] || []).map(id => this.unitById(id)).filter(u => u && !u.dead);
        matched = squadM[1]; squadSel = true;
        /* 「4队猎人守家」= 4 队里的猎人：队号之后再按职业/性格收窄 */
        const sub = this.whoFilter(raw.replace(squadM[1], ''), pool);
        if (sub) { pool = sub.pool; matched += '·' + sub.matched; }
      } else {
        let tr = '';
        for (const pair of PC_TRAIT_ALIAS) {
          if (raw.indexOf(pair[0]) >= 0) { tr = pair[1]; matched = pair[0]; break; }
        }
        if (tr) pool = pool.filter(u => u.trait === tr);
        else {
          let clsHit = '';
          for (const k in CLASSES) {
            const nm = CLASSES[k].name || '';
            if (nm.length >= 2 && raw.indexOf(nm) >= 0) { clsHit = nm; break; }
          }
          if (clsHit) {
            pool = pool.filter(u => (CLASSES[u.cls] || {}).name === clsHit);
            matched = clsHit;
          } else {
            const kwList = [['治疗', 'heal'], ['奶', 'heal'], ['坦克', 'tank'],
              ['法系', 'ranged'], ['远程', 'ranged'], ['近战', 'melee'],
              ['机动', 'scout'], ['潜行', 'scout']];
            let kw = '';
            for (const pair of kwList) {
              if (raw.indexOf(pair[0]) >= 0) { kw = pair[1]; matched = pair[0]; break; }
            }
            if (kw) pool = pool.filter(u => {
              const c = CLASSES[u.cls] || {};
              if (kw === 'heal') return !!(c.skills && c.skills.heal);
              if (kw === 'tank') return u.role === 'melee' && c.stat && c.stat.hp >= 1.15;
              return c.role === kw || u.role === kw;
            });
          }
        }
      }
    }

    let count = 0, all = false;
    const numM = raw.match(/(\d+)\s*人/);
    if (numM) count = parseInt(numM[1], 10);
    else {
      const cnM = raw.match(/([一二三四五六七八九十]+)\s*人/);
      if (cnM) count = cnM[1] === '十' ? 10 : (PC_CN_NUM[cnM[1]] || 0);
    }
    if (/全员|所有人|全部人|全体|所有|全队|所有人来/.test(raw)) {
      all = true; count = pool.length; matched = '全员';
    }
    if (!count) count = squadSel ? Math.min(pool.length, 5)
      : verb === 'steal' ? 2 : verb === 'regroup' ? 4 : 3;
    if (all) count = pool.length;
    count = Math.max(1, Math.min(15, count));
    const n = this.commandTargetOf(node);
    if (n) {
      pool.sort((a, b) => Math.hypot(a.x - n.x, a.y - n.y) - Math.hypot(b.x - n.x, b.y - n.y));
    }
    let units = pool.slice(0, count).map(u => u.id);
    if (!units.length) {
      units = this.pickOrderUnits(side || 'p', node, count, verb).map(u => u.id);
      matched = '就近机动部队';
    }
    return { ok: true, text: raw, node, verb, units, matched: matched || (count + ' 人'),
      count: units.length, reason: '玩家指令：' + raw };
  },

  /* 玩家唯一入口：UI 输入框、快捷按钮、headless 脚本都调它。 */
  playerCommand(text, opts) {
    if (!this.supportsPlayerCommand) return { ok: false, message: '当前战场暂未开放玩家指挥' };
    opts = opts || {};
    const side = opts.side || 'p';
    const p = this.parsePlayerCommand(text, side);
    if (!p.ok) {
      this.pushReport('player', (p.help ? '' : '指令未执行：') + p.message,
        { source: 'player', ok: false, input: String(text || '') });
      return p;
    }
    return this.issuePlayerOrder(p, side, opts);
  },

  /* 玩家命令落地的唯一出口：文字输入、团队框架编队/单人命令都走这里，
     命令总线、行军寿命补偿、回执战报只维护这一份。 */
  issuePlayerOrder(p, side, opts) {
    opts = opts || {};
    /* 命令寿命 = 基础寿命 + 行军时间：矿洞→伐木场这种长途（~25s），
       18s 基础寿命会在半路到期，人变成无令状态，路过敌方据点立刻被
       接战逻辑拖进绞肉机。按最远受令人的路程补偿。
       按 32px/s 估算（实际步速 42px/s 扣坡道/电梯），峡谷全场 1200px
       用 45px/s 估会提前 ~10s 到期，受令人半路脱岗被调度器改派 ——
       这正是夺旗图「指挥不动」的主因之一。 */
    let travel = 0;
    const tgtPos = this.commandTargetOf(p.node);
    if (tgtPos) {
      for (const id of p.units) {
        const u = this.unitById(id);
        if (u && !u.dead) travel = Math.max(travel, Math.hypot(u.x - tgtPos.x, u.y - tgtPos.y) / 32);
      }
    }
    const o = this.enqueueOrder({
      source: 'player', side, verb: p.verb, node: p.node, units: p.units,
      delay: opts.delay != null ? opts.delay : 0.8,
      life: opts.life != null ? opts.life : Math.min(120, PC_LIFE + travel),
      reason: p.reason, text: p.text, stagger: true,
    });
    if (!o) {
      const msg = '指令未执行：可用人手为空或已被更高优先级命令占用';
      this.pushReport('player', msg, { source: 'player', ok: false, input: p.text });
      return { ok: false, message: msg };
    }
    this.cmdStat.playerIssued++;
    /* 回执列出受令人职业：谁接到命令一目了然。
       「潜行」筛选只会选潜行系（盗贼/浩劫）——其他单位去同一据点
       是 AI 指挥官或调度器自己的安排，回执写清楚免得算到玩家头上。 */
    const clsCount = {};
    for (const id of o.units) {
      const u = this.unitById(id);
      const nm = u ? (CLASSES[u.cls] || {}).name || u.cls : '?';
      clsCount[nm] = (clsCount[nm] || 0) + 1;
    }
    const ack = Object.keys(clsCount).map(k => k + '×' + clsCount[k]).join(' · ');
    const msg = '已下达：' + p.matched + ' ' + this.verbText(p.verb)
      + ((this.commandTargetOf(p.node) || {}).name || '') + '（' + o.units.length + ' 人 · 优先级 100 · 覆盖 AI 命令）';
    this.pushReport('player', msg + (ack ? ' ｜ 回执 ' + ack : ''),
      { source: 'player', ok: true, node: p.node, verb: p.verb, units: o.units.length,
        orderId: o.id, ack, input: p.text, squad: p.squad });
    return Object.assign({}, p, { order: o, message: msg, ack });
  },

  /* ---------------- 团队框架：8 小队 · 拖放编队 · 编队命令 ---------------- */
  raidFor(side) {
    side = side || 'p';
    if (!this.raidSquads) this.raidSquads = { p: null, e: null };
    if (!this.raidOrders) this.raidOrders = { p: new Array(8).fill(null), e: new Array(8).fill(null) };
    if (!this.raidUnitOrders) this.raidUnitOrders = { p: {}, e: {} };
    const units = this.units.filter(u => u.side === side && !u.npc).sort((a, b) => a.id - b.id);
    const sig = units.map(u => u.id).join(',');
    const old = this.raidSquads[side];
    if (old && old.sig === sig) return old;
    const fresh = !old;
    const where = old ? old.where : {};
    const squads = Array.from({ length: 8 }, () => []);
    /* 没有预备队：15 人全进小队；未知归属的新人塞进第一个有空位的队 */
    const put = (u, g) => {
      if (g != null && g >= 0 && g < 8 && squads[g].length < 5) squads[g].push(u.id);
      else {
        const free = squads.findIndex(arr => arr.length < 5);
        if (free >= 0) squads[free].push(u.id);
      }
    };
    if (fresh) units.forEach((u, i) => put(u, Math.floor(i / 5)));
    else units.forEach(u => put(u, where[u.id]));
    const table = {};
    squads.forEach((ids, g) => ids.forEach(id => {
      table[id] = g;
      const u = this.unitById(id);
      if (u) u.squad = g;
    }));
    const st = { sig, squads, where: table };
    this.raidSquads[side] = st;
    return st;
  },

  raidOrderOf(side, g) {
    const o = this.raidOrders && this.raidOrders[side] && this.raidOrders[side][g];
    return o && this.t < o.until ? o : null;
  },

  assignSquad(side, unitId, g) {
    side = side || 'p';
    const st = this.raidFor(side);
    const id = Number(unitId);
    g = Number(g);
    const u = this.unitById(id);
    if (!u || u.side !== side) return { ok: false, message: '只能编组己方单位' };
    if (g < 0 || g >= 8) return { ok: false, message: '小队编号无效' };
    if (!st.squads[g].includes(id) && st.squads[g].length >= 5)
      return { ok: false, message: (g + 1) + '队已满（5 人上限）' };
    for (const arr of st.squads) {
      const i = arr.indexOf(id);
      if (i >= 0) arr.splice(i, 1);
    }
    st.squads[g].push(id);
    st.where[id] = g;
    u.squad = g;
    /* 拖进已有命令的小队 → 继承该队命令；死人不继承，复活再编也不吃旧命令。 */
    let inherited = null;
    const order = g >= 0 ? this.raidOrderOf(side, g) : null;
    delete this.raidUnitOrders[side][id];   // 换队即放弃原个人令
    if (order && !u.dead) {
      inherited = this.issuePlayerOrder({ ok: true, units: [id], verb: order.verb,
        node: order.node, matched: (g + 1) + '队继承', text: '编队继承 ' + (g + 1) + '队',
        reason: '编队继承', squad: g }, side);
    }
    this.pushReport('player', '编队：' + ((CLASSES[u.cls] || {}).name || u.cls)
      + ' → ' + (g + 1) + '队', { source: 'player', ok: true, squad: g });
    return { ok: true, squad: g, inherited };
  },

  raidSquadOrder(side, g, verb, node) {
    side = side || 'p';
    g = Number(g);
    const st = this.raidFor(side);
    if (g < 0 || g >= 8) return { ok: false, message: '小队编号无效' };
    const ids = st.squads[g].filter(id => {
      const u = this.unitById(id);
      return u && !u.dead;
    });
    if (!ids.length) return { ok: false, message: (g + 1) + '队没有可下令的人' };
    const name = ((this.commandTargetOf(node) || {}).name || '目标');
    const res = this.issuePlayerOrder({ ok: true, units: ids, verb, node,
      matched: (g + 1) + '队', text: (g + 1) + '队 ' + this.verbText(verb) + ' ' + name,
      reason: '团队框架：' + (g + 1) + '队 ' + this.verbText(verb) + ' ' + name, squad: g }, side);
    if (res.ok) {
      this.raidOrders[side][g] = { verb, node, until: res.order.until, orderId: res.order.id,
        units: ids.slice() };
      /* 队伍令覆盖全队：该队原有的个人覆盖全部作废，
         否则取消队伍令时人会被挂回一条早已失效的个人令。 */
      for (const id of ids) delete this.raidUnitOrders[side][id];
    }
    return res;
  },

  /* 单人令：优先级与队伍令相同（都是 player 100），靠「后下覆盖」抢人。
     单独记一笔个人覆盖，取消时才能把人精确挂回原队伍令。 */
  raidUnitOrder(side, unitId, verb, node) {
    side = side || 'p';
    const u = this.unitById(Number(unitId));
    if (!u || u.side !== side) return { ok: false, message: '只能指挥己方单位' };
    if (u.dead) return { ok: false, message: '该单位已阵亡' };
    const name = ((this.commandTargetOf(node) || {}).name || '目标');
    const matched = ((CLASSES[u.cls] || {}).name || u.cls);
    const res = this.issuePlayerOrder({ ok: true, units: [u.id], verb, node,
      matched,
      text: matched + ' ' + this.verbText(verb) + ' ' + name,
      reason: '团队框架：单人 ' + this.verbText(verb) + ' ' + name,
      squad: u.squad }, side);
    if (res.ok) {
      this.raidUnitOrders[side][u.id] = { orderId: res.order.id, squad: u.squad,
        verb, node, until: res.order.until };
    }
    return res;
  },

  /* 个人令是否盖着队伍令：UI 在头像上打「单」标记。 */
  raidUnitOrderOf(side, unitId) {
    const rec = this.raidUnitOrders && this.raidUnitOrders[side || 'p'][unitId];
    return rec && this.t < rec.until ? rec : null;
  },

  /* 取消队伍令：整队回到调度器自由发挥。
     队伍令撤销后，该队所有个人令也一并撤销（皮之不存毛将焉附），
     否则「取消队伍令」却留下几个单干的人，语义混乱。 */
  raidCancelSquadOrder(side, g) {
    side = side || 'p';
    g = Number(g);
    const rec = this.raidOrders && this.raidOrders[side][g];
    if (!rec || this.t >= rec.until) return { ok: false, message: (g + 1) + '队当前没有队伍指令' };
    let count = 0;
    for (const id of rec.units || []) {
      const u = this.unitById(id);
      const o = u && u.order;
      /* 只撤属于这条队伍令的人：已被单人令覆盖的人不动（下面单独撤） */
      if (o && o.id === rec.orderId) { u.order = null; u.orderReflexT = 0; u.taskT = this.t; }
      count++;
    }
    const squadOrder = this.orders.find(o => o.id === rec.orderId);
    if (squadOrder) squadOrder.status = 'done';
    /* 该队及由该队派出的个人令一起撤销 */
    for (const id of Object.keys(this.raidUnitOrders[side])) {
      const r = this.raidUnitOrders[side][id];
      if (r.squad !== g) continue;
      const u = this.unitById(Number(id));
      if (u && u.order && u.order.id === r.orderId) { u.order = null; u.orderReflexT = 0; u.taskT = this.t; }
      const oo = this.orders.find(o => o.id === r.orderId);
      if (oo) oo.status = 'done';
      delete this.raidUnitOrders[side][id];
      count++;
    }
    this.raidOrders[side][g] = null;
    const msg = (g + 1) + '队指令已取消（' + count + ' 人恢复自由调度）';
    this.pushReport('player', msg, { source: 'player', ok: true, squad: g, cancel: 'squad' });
    return { ok: true, message: msg };
  },

  /* 取消单人令：把人精确挂回原队伍令（若仍有效），否则恢复自由调度。
     挂回的是同一条 order 对象，不新建命令 → 无通信延迟、无 12s 惯性重置。 */
  raidCancelUnitOrder(side, unitId) {
    side = side || 'p';
    const id = Number(unitId);
    const rec = this.raidUnitOrders && this.raidUnitOrders[side][id];
    if (!rec) return { ok: false, message: '该单位没有单独指令' };
    const u = this.unitById(id);
    const o = this.orders.find(x => x.id === rec.orderId);
    if (u && u.order && o && u.order.id === o.id) { u.order = null; u.orderReflexT = 0; }
    if (o) o.status = 'done';
    delete this.raidUnitOrders[side][id];
    const cls = (u && (CLASSES[u.cls] || {}).name) || '单位';

    /* 队伍令还活着 → 归队 */
    const sq = this.raidOrderOf(side, rec.squad);
    const squadOrder = sq && this.orders.find(x => x.id === sq.orderId
      && (x.status === 'active' || x.status === 'pending'));
    if (squadOrder && u && !u.dead) {
      if (!squadOrder.units.includes(id)) squadOrder.units.push(id);
      u.order = squadOrder;
      u.orderAt = this.t;
      delete squadOrder.refused[id]; delete squadOrder.queued[id];
      this.applyOrderTask(u, squadOrder.node);
      const msg = cls + ' 单独指令已取消，跟随 ' + (rec.squad + 1) + '队 '
        + this.verbText(squadOrder.verb) + ((this.commandTargetOf(squadOrder.node) || {}).name || '');
      this.pushReport('player', msg, { source: 'player', ok: true, unit: id, cancel: 'unit', follow: true });
      return { ok: true, message: msg, follow: true };
    }
    if (u) { u.taskT = this.t; }
    const msg = cls + ' 单独指令已取消（队伍无有效指令，恢复自由调度）';
    this.pushReport('player', msg, { source: 'player', ok: true, unit: id, cancel: 'unit', follow: false });
    return { ok: true, message: msg, follow: false };
  },

  /* 写命令：同单位身上优先级更低/相等的命令被覆盖；高优先级（玩家）不动。
     玩家接管那天只改 source，执行链一行都不用动。 */
  enqueueOrder(spec) {
    if (!spec || spec.node == null || !this.commandTargetOf(spec.node)) return null;
    const units = (spec.units || []).slice();
    if (!units.length) return null;
    const o = {
      id: this.cmdSeq++,
      source: spec.source || 'ai_commander',
      priority: spec.priority != null ? spec.priority
        : (CMD_PRIORITY[spec.source] || CMD_PRIORITY.ai_commander),
      side: spec.side || 'p',
      verb: spec.verb || 'assault',
      node: spec.node,
      units,
      issuedAt: this.t,
      startAt: this.t + (spec.delay != null ? spec.delay
        : CMD_DELAY_MIN + Math.random() * CMD_DELAY_VAR),
      until: this.t + (spec.life || CMD_LIFE),
      status: 'pending',
      reason: spec.reason || '',
      intentKey: spec.intentKey || '',
      arrived: {}, achieved: false, refused: {}, queued: {},
    };
    const covered = new Set(units);
    /* 入队即剔除已被更高优先级命令占用的人：玩家命令不许被 AI 抢走 */
    for (const prev of this.orders) {
      if (prev.side !== o.side || prev.status === 'done' || prev.status === 'expired') continue;
      if (prev.priority <= o.priority) continue;
      const blocked = new Set(prev.units);
      o.units = o.units.filter(id => !blocked.has(id));
      for (const id of blocked) covered.delete(id);
    }
    if (!o.units.length) return null;
    let overridden = 0;
    for (const prev of this.orders) {
      if (prev.side !== o.side || prev.status === 'done' || prev.status === 'expired') continue;
      if (prev.priority > o.priority) continue;          // 玩家命令：AI 不许抢人
      const keep = prev.units.filter(id => !covered.has(id));
      if (keep.length !== prev.units.length) {
        for (const id of prev.units) {
          if (covered.has(id)) {
            const u = this.unitById(id);
            if (u && u.order === prev) u.order = null;
          }
        }
        prev.units = keep;
      }
      if (!prev.units.length) {
        prev.status = 'expired';
        if (prev.source === 'ai_commander' && o.source === 'player') overridden++;
        if (this.cmdIntent[prev.side] && this.cmdIntent[prev.side].node === prev.node) {
          // 意图只记录引用特征，命令撤销时由下一轮思考重建
        }
      }
    }
    /* 玩家指令：记录每人因性格 / 专精略有先后的启动时刻与执行风格。
       只作用于 player 源，AI 指挥官的命令节奏完全不变。 */
    if (spec.stagger) {
      o.style = {}; o.readyAt = {};
      for (const id of o.units) {
        const u = this.unitById(id);
        const st = u ? this.orderStyleFor(u) : null;
        if (st) o.style[id] = st;
        o.readyAt[id] = o.startAt + (st ? st.lag : 0);
      }
    }
    /* 玩家覆盖 AI 的次数：只算本次直接撤空的 AI 单子，不重复计历史。 */
    if (o.source === 'player') this.cmdStat.aiOverridden += overridden;
    this.orders.push(o);
    this.cmdStat.issued++;
    this.pushReport('order', '已传达：' + o.units.length + ' 人 '
      + this.verbText(o.verb) + ((this.commandTargetOf(o.node) || {}).name || '')
      + '（约 ' + Math.round(o.startAt - this.t) + ' 秒后行动）',
      { source: o.source, node: o.node, verb: o.verb, priority: o.priority,
        units: o.units.length, orderId: o.id });
    return o;
  },

  /* 意图未变时不要重新下令，只续期 + 补兵。
     否则每 5~8 秒「撤销旧命令 → 2~4 秒通信延迟 → 再钉回来」，
     单位在延迟窗口里被调度器重排，这正是命令层自己造出来的横跳，
     而且旧命令会被判成 expired，意图达成率也跟着虚低。 */
  maintainOrder(spec, want) {
    const cur = this.orders.find(o => o.side === spec.side && o.verb === spec.verb
      && o.node === spec.node && (o.status === 'active' || o.status === 'pending')
      && o.source === (spec.source || 'ai_commander'));
    if (!cur) return this.enqueueOrder(spec);
    cur.until = Math.max(cur.until, this.t + (spec.life || CMD_LIFE) * 0.6);
    const need = Math.max(0, (want || cur.units.length) - cur.units.length);
    if (need > 0) {
      for (const u of this.pickOrderUnits(spec.side, spec.node, need, spec.verb)) {
        cur.units.push(u.id);
        if (cur.status === 'active' && !this.orderBlock(u, cur)) {
          u.order = cur;
          u.orderAt = this.t;
          this.applyOrderTask(u, cur.node);
        }
      }
    }
    return cur;
  },

  orderActive(u) {
    const o = u && u.order;
    return !!(o && o.status === 'active' && this.t < o.until && !u.dead);
  },

  /* 命令压过意愿：active 且不在 2 秒生存反射窗口里。
     吃喝、捡箱、远距离追击这些「个人意愿」全部让位。 */
  orderBusy(u) {
    return this.orderActive(u) && this.t >= (u.orderReflexT || 0);
  },

  /* 命令落地的阻挡原因：临时物理状态（被控/读条/开旗）只排队，
     状态一解除立刻归队；残血 / 死守性格才是真正的抗命。
     理由一律写进战报，绝不静默不动。 */
  orderBlock(u, o) {
    if (this.t < (u.ccT || 0) || this.t < (u.blindT || 0)
        || this.t < (u.cycloneT || 0) || this.t < (u.dissolveT || 0)
        || this.t < (u.sleepT || 0))
      return { text: '被控', retry: true };
    if (u.state === 'capture' || (u.capNode && u.capT > 0))
      return { text: '正在开旗', retry: true };
    if (u.castKind) return { text: '读条中', retry: true };
    if (o.verb === 'assault' && u.hp < u.maxHp * 0.35)
      return { text: '血量过低', retry: false };
    /* 死守性格 + 命令要求离开己方据点：确定性抗命，玩家学得会规律 */
    if (u.trait === 'turtle' && (o.verb === 'assault' || o.verb === 'steal')) {
      const hn = this.nodes && this.nodes[u.task];
      if (hn && hn.owner === u.side) return { text: '死守性格拒不离岗', retry: false };
    }
    return null;
  },

  /* 命令落地：钉岗位但不进 setTask 的惯性/回摆账本 ——
     否则「刚换岗 12 秒强惯性 + 离岗回摆惩罚」会把刚下的命令顶回原岗位。 */
  applyOrderTask(u, node) {
    u.task = node;
    u.lastTask = node;
    u.lastOrderNode = node;          // 选人连续性：下次同点任务优先还是他
    u.lastTaskT = -999;
    u.taskT = -999;
    u.commitTask = null; u.commitT = 0;
    u.crate = null; u.crateT = 0;        // 命令压过捡箱意愿
    if (this.t < u.foodT) u.foodT = 0;  // 命令压过吃喝意愿
  },

  /* 每帧推进命令状态机：延迟 → 激活 → 完成/过期 → 交还调度器。 */
  resolveOrders() {
    /* 同帧多条命令一起激活时，高优先级先落地（玩家 > 脚本 > AI 指挥官） */
    const ordered = this.orders.slice().sort((a, b) => b.priority - a.priority || a.id - b.id);
    for (const o of ordered) {
      if (o.status === 'pending') {
        if (this.t < o.startAt) continue;
        o.status = 'active';
        this.cmdStat.activated++;
        if (!o.queued) o.queued = {};
        for (const id of o.units) {
          const u = this.unitById(id);
          if (!u || u.dead || u.side !== o.side) continue;
          if (o.readyAt && this.t < o.readyAt[id]) continue;   // 性格启动先后
          /* 兜底：身上已有更高优先级的 active 命令，低优先级不许抢人 */
          if (u.order && u.order !== o && u.order.status === 'active'
              && u.order.priority > o.priority) {
            o.refused[id] = '已有更高优先级命令';
            continue;
          }
          const blk = this.orderBlock(u, o);
          if (blk) {
            o.refused[id] = blk.text;
            if (blk.retry) o.queued[id] = 1;   // 排队，状态解除后立刻归队
            else {
              this.cmdStat.refused++;
              if (o.source === 'player') this.cmdStat.playerRefused++;
              this.pushReport('refuse', (CLASSES[u.cls] || CLASSES.warrior).name
                + ' 拒绝执行：' + blk.text,
                { source: o.source, node: o.node, verb: o.verb, unit: id });
            }
            continue;
          }
          u.order = o;
          u.orderAt = this.t;
          this.applyOrderTask(u, o.node);
        }
      }
      if (o.status !== 'active') continue;
      /* 排队重试 + 复活归队：命令有效期内，只要临时物理状态解除、
         或单位在复活波里重新站起来的，立刻重新钉到命令目标点。
         命令优先于单位意愿，绝不因为一次 1.5 秒的读条就把人丢下。 */
      for (const id of o.units) {
        const u = this.unitById(id);
        if (!u || u.dead || u.side !== o.side || u.order === o) continue;
        if (o.readyAt && this.t < o.readyAt[id]) continue;
        if (u.order && u.order.status === 'active' && u.order.priority > o.priority) continue;
        if (o.refused[id] && !o.queued[id]) continue;   // 真抗命 / 被高优先级占用，不重试
        if (this.orderBlock(u, o)) continue;
        if (o.queued) delete o.queued[id];
        delete o.refused[id];
        u.order = o;
        u.orderAt = this.t;
        this.applyOrderTask(u, o.node);
      }
      const n = this.commandTargetOf(o.node);
      if (n) {
        for (const id of o.units) {
          if (o.arrived[id]) continue;
          const u = this.unitById(id);
          if (u && !u.dead && dist(u.x, u.y, n.x, n.y) <= n.r + 12) {
            o.arrived[id] = this.t;
            this.cmdStat.arrived++;
            if (this.t - o.startAt <= 12) this.cmdStat.fastArrive++;
          }
        }
        const verdict = this.orderAchieved(o, n);
        if (verdict && !o.achieved && o.verb !== 'defend') {
          o.achieved = true;
          this.cmdStat.achieved++;
          if (o.source === 'player') this.cmdStat.playerAchieved++;
          this.pushReport('result', verdict + '，命令达成',
            { source: o.source, node: o.node, verb: o.verb });
        }
      }
      /* 命令达成即释放 —— 但玩家命令例外：还没到场的受令人不许提前放走。
         否则目标点被队友顺手开下来的瞬间，assault 命令当场作废，
         半路上的人全部脱岗、被调度器 2 秒内改派别处 ——
         这就是「命令下了人半天不来」的主根：不是走得慢，是走一半命令蒸发了。
         玩家命令钉到「全员到场 / 阵亡 / 寿命到期」为止。 */
      const settled = o.units.every(id => o.arrived[id]
        || !this.unitById(id) || this.unitById(id).dead);
      if (this.t >= o.until
          || (o.achieved && o.releaseOnAchievement !== false && (o.verb === 'assault' || o.verb === 'steal')
              && (o.source !== 'player' || settled))) {
        o.status = 'done';
        if (!o.achieved) this.cmdStat.expired++;
        for (const id of o.units) {
          const u = this.unitById(id);
          if (u && u.order === o) {
            u.order = null; u.orderReflexT = 0;
            /* 命令到期 ≠ 立刻听调度器的：在现岗位挂一份 12 秒衰减惯性，
               否则 applyOrderTask 清掉的 taskT/lastTaskT 让人零惯性，
               调度器下一帧就把他拽去别的点 —— 指挥官下一个窗口又把
               他叫回来，A↔B 无限拉扯就是「受令人全场徘徊」的主源。 */
            u.taskT = this.t;
          }
        }
        const it = this.cmdIntent[o.side];
        if (it && it.node === o.node && it.orderId === o.id) this.cmdIntent[o.side] = null;
      }
    }
    /* 每帧采样遵从率：active 且未被拒绝的单位，岗位必须等于命令目标 */
    for (const o of this.orders) {
      if (o.status !== 'active') continue;
      for (const id of o.units) {
        if (o.refused[id]) continue;
        const u = this.unitById(id);
        if (!u || u.dead) continue;
        this.cmdStat.obeySamples++;
        if (this.orderObeyHit(u, o)) this.cmdStat.obeyHits++;
      }
    }
    if (this.orders.length > 40) {
      this.orders = this.orders.filter(o => o.status === 'pending' || o.status === 'active'
        || this.t - (o.until || 0) < 6).slice(-30);
    }
  },

  commanderSides() {
    return Object.keys(this.cmdSides || {}).filter(s => this.cmdSides[s]);
  },

  /* 我方 AI 调度与玩家命令并行。常用话术按钮随托管开关切换。 */
  setDelegate(on) {
    if (!this.supportsPlayerCommand) return;
    this.delegate = !!on;
    this.cmdSides.p = !!on;
    this.pushReport('result',
      on ? '指挥托管已开启。AI 指挥官调度未受令的部队，玩家可用文字和团队框架下令。'
          : '指挥托管已关闭。未受令的部队按常规调度，常用话术可用。',
      { source: 'player', side: 'p' });
  },

  updateCommander() {
    /* 命令总线常驻：即使关掉 AI 指挥官，玩家指令照样要走状态机。
       没有命令时 resolveOrders 只是空转，对旧调度器零影响。 */
    this.resolveOrders();
    if (!this.commanderMode) return;
    for (const side of this.commanderSides()) {
      if (this.t < (this.cmdThinkT[side] || 0)) continue;
      this.cmdThinkT[side] = this.t + CMD_THINK_MIN + Math.random() * CMD_THINK_VAR;
      this.commanderThink(side);
    }
  },

  /* 选人：只调机动部队（常驻守军默认不动），按「离目标近 + 性格适配」排序。
     已受令 / 正在开旗 / 死亡的人不重复征调。 */
  pickOrderUnits(side, node, count, verb, eligible = null) {
    const n = this.commandTargetOf(node);
    if (!n) return [];
    const pool = this.units.filter(u => !u.dead && u.side === side
      && !this.orderActive(u) && u.state !== 'capture' && !(u.capNode && u.capT > 0)
      && !(this.nodes && this.isDefender && this.nodes[u.task]
        && this.isDefender(u, this.nodes[u.task]))
      && (!eligible || eligible(u)));
    for (const u of pool) {
      const tr = TRAITS[u.trait] || TRAITS.steady;
      let fit = 0;
      if (verb === 'defend') fit = tr.hold * 12;
      else if (verb === 'steal') fit = (tr.sneak || 0) * 16 + (this.stealthOf(u) ? 30 : 0);
      else fit = tr.push * 12 + (u.trait === 'brave' ? 8 : 0);
      /* 连续性：上次就派去这个点的人优先 —— 换一批新人等于凭空多两趟
         全图行军，是「指挥官和调度器互相拉扯」的另一半来源。 */
      if (u.lastOrderNode === node) fit += 15;
      u._cmdFit = fit - Math.hypot(u.x - n.x, u.y - n.y) * 0.055;
    }
    pool.sort((a, b) => b._cmdFit - a._cmdFit);
    return pool.slice(0, Math.max(1, count));
  },

  /* 点位期望值：产出速率 × 人数优势 − 行军成本，加上老兵的时机判断。 */
  nodeExpect(s, ctx) {
    const net = s.myIn - s.foeIn;
    let sc = s.n.w * 36
      + clamp(net, -3, 3) * 6
      - s.dist * 0.04
      + (s.own && s.own !== ctx.side ? 8 : 0)
      + (s.foeCapping ? 10 : 0)
      - Math.min(20, (s.n.stall || 0) * 2);
    /* 老兵与新手最大的区别：卡敌方复活波，趁对方减员发起进攻 */
    if (ctx.respSoon < 10 && net >= 0) sc += 12;
    /* 领先 300 分以上转入收缩，不开新战场 */
    if (ctx.lead > 300 && ctx.t > 60) sc -= 14;
    return sc;
  },

  finishThink(side, title, node, verb, reason, order) {
    const prev = this.cmdIntent[side];
    /* 同一意图：只刷新时间戳 / 理由 / 当前命令，不重复发战报。
       主攻点粘性常常让意图连续几十秒不变，横幅不能因此空白。 */
    if (prev && prev.node === node && prev.verb === verb) {
      prev.at = this.t;
      prev.title = title;
      prev.reason = reason;
      if (order) prev.orderId = order.id;
      return;
    }
    this.cmdIntent[side] = { node, verb, minUntil: this.t + CMD_INTENT_MIN,
      at: this.t, orderId: order ? order.id : 0, title, reason };
    const phase = this.t < 40 ? 'opening' : (this.timeLimit - this.t < 40 ? 'endgame' : 'midgame');
    this.pushReport('intent', '意图：' + title + '（' + reason + '）',
      { source: 'ai_commander', side, node, verb, phase });
  },

  /* 老兵 AI 指挥官：慢思考（5.5~8 秒），产出「谁 × 干什么 × 去哪」。
     抢分 / 回防 / 偷点 / 末盘止损五类意图；最短存活 8 秒 + 15% 变更代价。 */
  /* 集火指令（AI 指挥官通用）：从 8 秒内的冲锋/拉拽接战标记里，
     按击杀顺序表（治疗>远程>近战>坦克）选集火目标。目标变化才发令，
     不与抢分/回防意图抢方向盘——集火只改「打谁」，不改「去哪」。
     峡谷与阿拉希的 commanderThink 都覆盖了本方法所在基类，两头都要调。 */
  commanderFocus(side) {
    const focus = this.focusTargetOf(side);
    if (focus && (!this.cmdFocus[side] || this.cmdFocus[side].id !== focus.id)) {
      this.cmdFocus[side] = { id: focus.id, at: this.t };
      const mark = this.focusMarks.find(m => m.id === focus.id) || {};
      this.pushReport('intent',
        '集火：' + (CLASSES[focus.cls] || {}).name + '（' + (mark.kind || '接战') + '目标，按击杀顺序表）',
        { source: 'ai_commander', side, verb: 'focus', phase: 'focus' });
    }
  },

  commanderThink(side) {
    const foe = side === 'p' ? 'e' : 'p';
    const mine = this.units.filter(u => !u.dead && u.side === side);
    if (!mine.length) return;
    this.commanderFocus(side);
    /* 开局 9 秒沿用既有阵型（主力直插湖心），指挥官不抢方向盘 */
    if (this.t < 9) {
      this.finishThink(side, '主力直插铁匠铺，两翼抢近点', NODE_BS, 'assault',
        '开局阵型，先拿中枢', null);
      return;
    }
    const st = this.nodes.map((n, i) => {
      const myIn = side === 'p' ? n.pIn : n.eIn;
      const foeIn = side === 'p' ? n.eIn : n.pIn;
      return {
        i, n, own: n.owner, myIn, foeIn,
        foeCapping: (side === 'p' ? n.capE : n.capP) > 0
          || (n.owner === side && n.assaultBy === foe),
        assault: n.assaultBy === side,
        dist: mine.reduce((a, u) => a + Math.hypot(u.x - n.x, u.y - n.y), 0) / mine.length,
      };
    });
    const left = this.timeLimit - this.t;
    const lead = this.score[side] - this.score[foe];
    const ctx = { side, lead, respSoon: this.nextRespawn - this.t, t: this.t };

    /* 1) 紧急回防：自家点被开旗或 2 人以上集火 */
    const threat = st.filter(s => s.own === side
      && (s.foeCapping || (s.foeIn >= 2 && s.myIn <= s.foeIn)))
      .sort((a, b) => (b.n.w - a.n.w) || (b.foeIn - a.foeIn));
    for (const t0 of threat) {
      const retake = t0.n.assaultBy && this.canRetakeInTime;
      const delay = 1.2;
      const eligible = retake ? u => u.manualYaw === undefined && this.canRetakeInTime(u, t0.n, delay) : null;
      const pick = this.pickOrderUnits(side, t0.i, 2, 'defend', eligible);
      if (!pick.length) continue;
      const seconds = retake ? t0.n.assaultUntil - this.t : 18;
      const order = { side, verb: 'defend', node: t0.i, units: pick.map(u => u.id), life: seconds, delay,
        reason: retake ? '反夺剩余 ' + Math.ceil(seconds) + ' 秒'
          : t0.n.name + ' 告急（敌 ' + t0.foeIn + ' : 我 ' + t0.myIn + '）' };
      const o = retake ? this.enqueueOrder(order) : this.maintainOrder(order, 2);
      if (!o) continue;
      this.finishThink(side, (retake ? '反夺 ' : '回防 ') + t0.n.name, t0.i, 'defend', order.reason, o);
      return;
    }

    /* 2) 末盘落后：全员赌一个点（显式意图，不是把家送光） */
    if (left < 40 && lead < 0) {
      const c = st.filter(s => s.own !== side)
        .sort((a, b) => this.nodeExpect(b, ctx) - this.nodeExpect(a, ctx))[0];
      if (c) {
        const pick = this.pickOrderUnits(side, c.i, mine.length, 'assault');
        const o = this.enqueueOrder({ side, verb: 'assault', node: c.i,
          units: pick.map(u => u.id), life: Math.max(12, Math.min(35, left)), delay: 0.8,
          reason: '末盘落后 ' + Math.round(-lead) + ' 分，全力抢 ' + c.n.name });
        this.finishThink(side, '全员抢 ' + c.n.name, c.i, 'assault',
          '末盘落后 ' + Math.round(-lead) + ' 分，只剩 ' + Math.round(left) + ' 秒', o);
        return;
      }
    }

    /* 3) 主攻：只在「机会窗口」介入，其余时间把方向盘交还调度器。
       100 局 A/B 证明：每 5~8 秒都把一批人钉在自己选的点上，
       会锁死调度器最擅长的动态分兵（初版胜率 52%→27%、
       开旗被打断 73.5→94.8 次/局）。老兵的价值是挑时机，
       不是替下属走路。 */
    const cand = st.filter(s => s.own !== side && !s.assault)
      .map(s => ({ s, sc: this.nodeExpect(s, ctx) }))
      .sort((a, b) => b.sc - a.sc);
    const timing = ctx.respSoon > 0 && ctx.respSoon < 9;   // 敌方复活前趁减员
    const softSpot = st.some(s => s.own !== side && s.foeIn === 0 && s.myIn >= 1);
    const edge = st.some(s => s.own !== side && s.myIn > s.foeIn && s.myIn >= 2);
    const opportunity = timing || softSpot || edge || lead < -150;
    if (!opportunity) {
      const hold = st.filter(s => s.own === side).sort((a, b) => b.n.w - a.n.w)[0];
      this.finishThink(side, '稳住阵线，由战场调度自行推进',
        hold ? hold.i : NODE_BS, 'hold',
        '无明显机会窗口，不占用机动兵力', null);
    } else if (cand.length) {
      const prev = this.cmdIntent[side];
      let target = cand[0];
      if (prev && (prev.verb === 'assault' || prev.verb === 'steal')) {
        const pc = cand.find(c => c.s.i === prev.node);
        if (pc && (this.t < prev.minUntil || cand[0].sc < pc.sc * 1.15)) target = pc;
      }
      const s0 = target.s;
      /* 短促的「箭头」：2~3 人、18 秒，打完立刻交还。
         机会窗口本身只有几秒，钉太久就变成新的死蹲。 */
      const want = (lead > 300 && this.t > 60) ? 2
        : Math.min(3, Math.max(2, Math.round(mine.length * 0.2)));
      const pick = this.pickOrderUnits(side, s0.i, want, 'assault');
      if (pick.length) {
        const why = (timing ? '距敌方复活 ' + Math.round(ctx.respSoon) + ' 秒、' : '')
          + (softSpot ? '有无人防守的点、' : '')
          + '圈内 ' + s0.myIn + ':' + s0.foeIn;
        const o = this.maintainOrder({ side, verb: 'assault', node: s0.i,
          units: pick.map(u => u.id), life: 18, reason: why }, want);
        this.finishThink(side, '集中打 ' + s0.n.name, s0.i, 'assault', why, o);
      }
    }

    /* 4) 偷点：有空点且有潜行单位，另派 1 人（不占主攻兵力） */
    const targetI = this.cmdIntent[side] ? this.cmdIntent[side].node : -1;
    const empty = st.filter(s => s.own !== side && s.foeIn === 0 && s.i !== targetI
      && this.t >= 10).sort((a, b) => b.n.w - a.n.w)[0];
    if (empty) {
      const already = this.orders.some(o => o.side === side && o.verb === 'steal'
        && o.node === empty.i && (o.status === 'active' || o.status === 'pending'));
      const sneaks = already ? [] : this.units.filter(u => !u.dead && u.side === side
        && this.stealthOf(u) && !this.orderActive(u) && u.state !== 'capture'
        && !this.isDefender(u, this.nodes[u.task]));
      if (sneaks.length) {
        const u = sneaks[0];
        this.enqueueOrder({ side, verb: 'steal', node: empty.i,
          units: [u.id], life: 20, delay: 2.5,
          reason: empty.n.name + ' 无人防守，潜行偷点' });
      }
    }

    /* 5) 态势简报：每 15 秒一条，让玩家读得懂战场（不刷屏） */
    if (!this._briefT) this._briefT = {};
    if (this.t - (this._briefT[side] || -99) >= 15) {
      this._briefT[side] = this.t;
      const own = st.filter(s => s.own === side).length;
      this.pushReport('brief', '态势：控 ' + own + '/5 点 · 比分 '
        + Math.floor(this.score[side]) + ':' + Math.floor(this.score[foe])
        + ' · 存活 ' + mine.length + ' 人', { source: 'ai_commander', phase: 'brief' });
    }
  },

  /* 去向虚线的数据源：有命令取命令目标（动态解析，跟随旗/矿车移动），
     没命令取当前岗位。渲染层只读这个，不碰命令内部实现。 */
  lineTarget(u) {
    if (!u || u.dead) return null;
    const o = this.orderActive(u) ? u.order : null;
    if (o) {
      const t = this.commandTargetOf(o.node);
      if (t) return { x: t.x, y: t.y, r: t.r, node: o.node,
        verb: o.verb, ordered: true, flashAt: o.startAt };
    }
    const n = this.nodes && this.nodes[u.task];
    if (!n) return null;
    return { x: n.x, y: n.y, r: n.r ?? n.radius ?? 0, node: n.i,
      verb: n.owner === u.side ? 'defend' : 'assault',
      ordered: false, flashAt: 0 };
  },

  /* 当前作战意图（UI 横幅用），只取 active 命令的意图，不残留幽灵文本 */
  intentText(side) {
    const po = this.orders.find(o => o.side === (side || 'p') && o.source === 'player'
      && (o.status === 'active' || o.status === 'pending') && this.t < o.until);
    if (po) return '玩家指令 · ' + (po.text || (this.verbText(po.verb)
      + ((this.commandTargetOf(po.node) || {}).name || '')));
    const it = this.cmdIntent[side || 'p'];
    if (!it || this.t - it.at > 18) return '';
    return it.title + ' · ' + it.reason;
  },

  /* 换岗登记：所有 task 赋值走这里，留下「上次岗位 + 换岗时间」，
     供 postScore 的惯性与回摆惩罚使用 —— 没有这两条，
     两秒一重排的指挥官会把人像摆棋子一样来回倒手。 */
  setTask(u, i) {
    if (u.task === i) return;
    u.lastTask = u.task;
    u.lastTaskT = this.t;
    u.task = i;
    u.taskT = this.t;
  },

  /* ---------------- 指挥官分岗 ----------------
     先算每个点该放几个人，再按性格把「人 × 岗位」配对。
     正在开旗的人不参与重排，否则旗会一直被打断。 */
  allocate() {
    this.allocateSide('p');
    this.allocateSide('e');
  },

  allocateSide(side) {
    const foe = side === 'p' ? 'e' : 'p';
    const all = [];
    for (const u of this.units) if (!u.dead && u.side === side) all.push(u);
    if (!all.length) return;

    const st = this.nodes.map(n => ({
      i: n.i, n,
      own: n.owner,
      myIn: side === 'p' ? n.pIn : n.eIn,
      // 潜行的人对敌方「看不见」：不算进回防人数，也不暴露开旗进度
      foeIn: Math.max(0, side === 'p' ? n.eIn - n.eHidden : n.pIn - n.pHidden),
      capping: (side === 'p' ? n.capP : n.capE) > 0,
      foeCapping: (side === 'p' ? n.capE : n.capP) > 0
        || (n.owner === side && n.assaultBy === foe),   // 确认期被突袭 = 旗正被人抢
      frac: n.assaultBy ? 1 : n.capT / n.capNeed,
      alarm: n.alarm[side] > this.t,
      alarmN: n.alarmN[side],
    }));

    /* 钉岗：正在开旗的人不动；还在往湖心岛路上的进攻承诺也先钉住
       （湖心岛来回二十多秒，两秒一重排的话人永远在半路上）。
       但点一旦打下来，承诺当场失效 —— 这就是「开完旗瞬间分流」：
       只按守点表留人，其余全部转机动，绝不原地蹲到变色。
       （确认期不需要全员钉死：敌方确认期内开不了旗，期满必易主，
       留护旗的两个人就够，其余继续推进 —— 全钉死就退回「等占领」了。） */
    const urgent = st.some(s => s.own === side && (s.foeIn > 0 || s.foeCapping || s.alarm));
    const bsMine = st[NODE_BS].own === side;
    const locked = [];
    const list = [];
    for (const u of all) {
      /* 命令优先级高于调度器：受令单位直接钉在命令目标点，
         locked 会把它计入 quota（命令目标不再重复派 AI 的人手），
         也不参与配对 / 潜行渗透，避免「刚下令就被重排」。 */
      if (this.orderActive(u)) {
        this.applyOrderTask(u, u.order.node);
        locked.push(u);
        continue;
      }
      const committed = !bsMine && !urgent
        && u.commitTask === NODE_BS && this.t < u.commitT;
      (u.state === 'capture' || committed ? locked : list).push(u);
    }

    const quota = this.nodes.map(() => 0);
    for (const u of locked) quota[u.task] += 1;

    /* ---- 守点表：每个点只留固定人数，其余全部是机动部队 ----
       铁匠铺 1–2 人（中枢，治疗/控场优先）、伐木场/金矿/农场/马厩各 1 人。
       点一开下来就按这张表分流，多的人立刻转
       进攻 —— 这是修「全员死蹲到变色」的根。 */
    const defBase = this.nodes.map((n, i) => {
      const d = NODE_DEF[n.id];
      if (!d || st[i].own !== side || d.max <= 0) return 0;
      let need = d.min;
      // 铁匠铺是全图枢纽：中盘以后（或人手够、已经打起来）常驻 2 人
      if (n.id === 'bs' && (this.t > 30 || all.length >= 12 || st[i].foeIn > 0)) need = d.max;
      return Math.min(d.max, need);
    });
    /* 增援只允许三种情况，每种最多 +1，合计上限 2：
       敌方持续强行开旗 / 敌方 2 人以上集火 / 守军已经不在圈里。
       增援档位带迟滞：升档要敌情持续 4 秒才确认（敌人踩一下圈就走
       的情况不值得派人跑半张图），降档后再多守 6 秒才撤 ——
       否则守点人数在 1↔3 之间抖，每一轮重排都在换人，
       这就是「反复横跳」的另一半来源。
       唯一例外：敌人正在强行开旗（foeCapping）是最响的警报，
       第一档立即生效不等确认。 */
    if (!this.reinLvl) this.reinLvl = {};
    const rs = this.reinLvl[side]
      || (this.reinLvl[side] = this.nodes.map(() => ({ lvl: 0, upT: -999, dnT: -999, pend: 0 })));
    const defTotal = this.nodes.map((n, i) => {
      const d = NODE_DEF[n.id];
      if (!d || st[i].own !== side) { rs[i].lvl = 0; rs[i].upT = -999; rs[i].dnT = -999; return 0; }
      let raw = 0;
      if (st[i].foeCapping) raw += 1;
      if (st[i].foeIn >= 2) raw += 1;
      if (st[i].foeIn > 0 && st[i].myIn === 0) raw += 1;
      raw = Math.min(DEF_REINFORCE_MAX, raw);
      const r = rs[i];
      if (raw > r.lvl) {
        if (st[i].foeCapping && r.lvl === 0) { r.lvl = 1; r.pend = 0; r.upT = -999; }
        else {
          if (r.pend !== raw) { r.pend = raw; r.upT = this.t; }
          if (this.t - r.upT >= 4) { r.lvl = raw; r.pend = 0; r.upT = -999; r.dnT = -999; }
        }
      } else if (raw < r.lvl) {
        if (r.dnT === -999) r.dnT = this.t;
        if (this.t - r.dnT >= 6) { r.lvl = raw; r.dnT = -999; }
      } else {
        r.pend = 0; r.upT = -999; r.dnT = -999;
      }
      // 马厩已有常驻 1 人，增援照常叠加
      return defBase[i] > 0 ? defBase[i] + r.lvl : Math.min(2, r.lvl);
    });
    for (let i = 0; i < this.nodes.length; i++) {
      if (defTotal[i] > quota[i]) quota[i] = defTotal[i];
    }

    /* 4) 我方正在开的点（敌方点 / 确认期）—— 至少两个人护旗。
       不只看 capBy：旗手一被打断 capBy 就清空，但进度还留着，
       这时候正是最需要护旗、一口气按完的时候。
       自家点不在这里堆人 —— 那里归守点表管。 */
    for (const s of st) {
      if (s.own === side) continue;
      const opening = s.capping || (s.n.capSide === side && s.n.capT > 0.4)
        || s.n.assaultBy === side;
      if (opening) quota[s.i] = Math.max(quota[s.i], 2);
    }

    /* 开局部署：别让家门口的近点把主力全吸走。
       常规抢点打分里，离基地最近的马厩 / 农场距离惩罚最小、分数最高，
       于是开局一大堆人挤去开近点，湖心铁匠铺反倒没人冲。
       这里开局前九秒直接按「离己方基地多远」摆阵：
         铁匠铺(湖心) 8 人主力 · 近点(马厩/农场) 2 人 · 次近点(伐木场/矿洞) 2 人
       余下 3 人分给对面的两个远点当骚扰。两军都用同一套规则、各自按自己的
       基地算距离，180° 对称不会被破坏。九秒后交回常规指挥官。 */
    if (this.t < 9) {
      const base = BASES[side];
      const order = this.nodes.map((n, i) => ({
        i, d: Math.hypot(n.x - base.x, n.y - base.y),
      })).sort((a, b) => a.d - b.d);
      const open = [0, 0, 0, 0, 0];
      open[NODE_BS] = 8;                 // 主力直插湖心
      open[order[0].i] = 2;             // 家门口的近点，只留两个人开旗
      open[order[1].i] = 2;             // 次近点（伐木场 / 矿洞）
      open[order[3].i] = 2;
      open[order[4].i] = 1;
      // 已经在开旗的人别被抽走，再把这个阵型对齐到在编人数
      for (let i = 0; i < open.length; i++) open[i] = Math.max(open[i], quota[i]);
      /* 开局阵型同样服从守点表：已经开下来的点只留固定守军，
         其余人立刻去压下一个点，不许蹲在旗下等人来。 */
      for (let i = 0; i < open.length; i++) {
        if (st[i].own === side) open[i] = Math.min(open[i], defTotal[i]);
      }
      let sum = open.reduce((a, b) => a + b, 0);
      if (sum > all.length) {
        for (const i of [order[4].i, order[3].i, order[1].i, order[0].i, NODE_BS]) {
          while (sum > all.length && open[i] > 1) { open[i]--; sum--; }
          if (sum <= all.length) break;
        }
      }
      /* 剩下的人不塞回湖心岛（那是老版死蹲的来源），交给第 5 步
         当机动部队去抢下一个点。 */
      for (let i = 0; i < quota.length; i++) quota[i] = open[i];
    }

    // 5) 剩下的全去抢点：挑两个最值得打的，主力压一个
    // 修正「等据点完全占领」：确认期（assaultBy = 我方）的点已经开完旗、
    // 谁也不能再开，守满 12 秒自动易主 —— 那里只需要守点表留的 2 个护旗手，
    // 机动部队必须去下一个目标，不能再把主力压在旗下干等变色。
    let rest = all.length - quota.reduce((a, b) => a + b, 0);
    let cand = [];
    if (rest > 0) {
      cand = st.filter(s => s.own !== side && s.n.assaultBy !== side).map(s => {
        let d = 0;
        for (const u of list) d += Math.hypot(u.x - s.n.x, u.y - s.n.y);
        d /= Math.max(1, list.length);
        /* 「有人守」要按净人数算：2v1 是我方占优，不该被当成软柿子之外
           的硬骨头。以前只看 foeIn>0 就扣分、stall 一涨再扣 26，
           结果伐木场 2 打 1 正要拿下时，分数反而低于无人守的农场，
           主力被整批抽走，旗卡在半路。现在占优的点反过来加权，僵持惩罚
           只在「我方没占到人数优势」时才生效。 */
        const net = s.myIn - s.foeIn;
        const opening = s.capping || (s.n.capSide === side && s.n.capT > 0.4)
          || s.n.assaultBy === side;   // 确认期内：把旗守满才算拿下，继续压人
        const sc = s.n.w * 36               // 点越肥越想打（铁匠铺是硬通货）
          - Math.max(0, -net) * 4.6         // 真以少打多才换软柿子
          + Math.min(3, Math.max(0, net)) * 6 // 人数占优的点压上打完
          - d * 0.042                       // 太远不划算
          + (s.own === foe ? 6 : 0)         // 抢敌人的点更有价值
          + (s.foeCapping ? 12 : 0)         // 敌人正在开，赶紧去打断
          + (opening ? 16 : 0)              // 我们正在开（有进度也算），去把旗护住
          // 僵持久了换热点的便宜仗可以，但铁匠铺这种硬骨头不能放；
          // 我方人数占优时不算僵持 —— 那是在推进，不是在拉锯
          - Math.min(26, (s.n.stall || 0) * 3.2)
            * (net > 0 ? 0.1 : (s.n.w > 1.4 ? 0.16 : 1));
        return { s, sc };
      }).sort((a, b) => b.sc - a.sc);

      if (!cand.length) {
        /* 五个点全是我方的：剩下的人是机动预备队，不是新的守军 ——
           压在离敌方基地最近的两个点（那是敌人反扑必经之路），
           每个点最多再放 4 个，多的往第三个点摊。守点表本身不变：
           常驻还是 1–2 人，不会退化成全员死蹲。 */
        const eb = BASES[foe];
        const order = st.slice().sort((a, b) =>
          Math.hypot(a.n.x - eb.x, a.n.y - eb.y) - Math.hypot(b.n.x - eb.x, b.n.y - eb.y));
        for (const s2 of order) {
          if (rest <= 0) break;
          const room = Math.max(0, 4 - quota[s2.i]);
          const take = Math.min(room, rest);
          quota[s2.i] += take;
          rest -= take;
        }
        if (rest > 0) quota[order[0].i] += rest;
        rest = 0;
      } else {
        /* 主攻点粘性：第一名与上一轮主攻分差 < 10 时沿用旧目标。
           距离分随人潮流动 —— 人往 B 走，B 的均距就变小、分数就涨，
           两秒后整队又被吸回去，这是全队 A→B→A 的总开关。
           只有新目标明显更值得打（领先 ≥10 分）才换。 */
        if (!this.allocMain) this.allocMain = {};
        let mainI = cand[0].s.i;
        const prevMain = this.allocMain[side];
        if (prevMain != null) {
          const pc = cand.find(c => c.s.i === prevMain);
          if (pc && cand[0].sc - pc.sc < 10) mainI = prevMain;
        }
        this.allocMain[side] = mainI;
        const toMain = clamp(Math.round(rest * 0.55), Math.min(4, rest), rest);
        quota[mainI] += toMain;
        rest -= toMain;
        if (rest > 0) {
          const secI = cand[1] ? cand[1].s.i : mainI;
          const toSec = Math.ceil(rest * 0.62);
          quota[secI] += toSec;
          rest -= toSec;
        }
        if (rest > 0) {
          const thirdI = cand[2] ? cand[2].s.i : (cand[1] ? cand[1].s.i : mainI);
          quota[thirdI] += rest;
        }
      }
    } else if (quota.reduce((a, b) => a + b, 0) <= 0) {
      // 五个点全是我方的，多余的人摊到最肥的点
      let best = 0;
      for (let i = 1; i < this.nodes.length; i++) if (this.nodes[i].w > this.nodes[best].w) best = i;
      quota[best] += all.length;
    }

    // 6) 排岗：所有「人 × 岗位」按意愿排序，一个个落位
    const assigned = quota.map(() => 0);
    for (const u of locked) assigned[u.task] += 1;

    const hasHome = st.some(s => s.own === side);
    const taken = {};
    for (const u of locked) taken[u.id] = 1;

    /* 记住排岗前每个人的岗位：落位后做「椅子互换」还原 ——
       u1 A→B 且 u2 B→A 的纯交换没有任何战术价值，
       只是两个人对着跑一趟全图，这是肉眼最明显的一种横跳。 */
    const prevTask = new Map();
    for (const u of list) prevTask.set(u.id, u.task);

    const pairs = [];
    for (const u of list) {
      for (let i = 0; i < this.nodes.length; i++) {
        if (quota[i] <= assigned[i]) continue;
        pairs.push({ u, i, sc: this.postScore(u, st[i], hasHome) });
      }
    }
    pairs.sort((a, b) => b.sc - a.sc);

    const commitBS = (u, i) => {
      if (i !== NODE_BS || !bsMine) return;
      if (dist(u.x, u.y, st[i].n.x, st[i].n.y) > st[i].n.r) {
        u.commitTask = NODE_BS;
        u.commitT = this.t + 26;   // 够走完整段桥，到位后还能守一会儿
      }
    };
    for (const p of pairs) {
      if (taken[p.u.id]) continue;
      if (assigned[p.i] >= quota[p.i]) continue;
      this.setTask(p.u, p.i);
      commitBS(p.u, p.i);
      assigned[p.i]++;
      taken[p.u.id] = 1;
    }
    /* 椅子互换还原：互换对配额是中性的（两边计数不变），直接还原。 */
    const moved = list.filter(u => prevTask.get(u.id) !== u.task);
    for (let a = 0; a < moved.length; a++) {
      for (let b = a + 1; b < moved.length; b++) {
        const u1 = moved[a], u2 = moved[b];
        if (!u1 || !u2) continue;
        if (prevTask.get(u1.id) === u2.task && prevTask.get(u2.id) === u1.task) {
          u1.task = prevTask.get(u1.id);
          u2.task = prevTask.get(u2.id);
          moved[a] = null; moved[b] = null;
        }
      }
    }
    /* 潜行渗透：潜行游击队（贼 ×2 + 野德）抽出来摸没人守的点。
       阿拉希的经典配置就是「1 贼 1 德」的游击组 —— 潜行职业的价值
       全在偷旗和骚扰，混进正面团等于白给。这里最多派两人分赴两个
       空点，单走型（敏锐贼 / 野德）优先；只在他原岗位还有别人时才抽，
       别把主攻点抽空。 */
    if (this.t >= 10) {
      const spots = st.filter(s => s.own !== side && s.foeIn === 0)
        .sort((a, b) => b.n.w - a.n.w);
      const stealthers = list.filter(u => this.stealthOf(u))
        .sort((a, b) => {
          const la = this.classTags(a).lone ? 1 : 0, lb = this.classTags(b).lone ? 1 : 0;
          if (la !== lb) return lb - la;   // 单走型优先
          return (TRAITS[b.trait].sneak || 0) - (TRAITS[a.trait].sneak || 0);
        });
      const used = {};
      for (let si = 0; si < 2 && si < spots.length && si < stealthers.length; si++) {
        const spot = spots[si];
        /* 最短驻留 8 秒：敌人进圈又出圈会让 foeIn 在 0↔1 抖，
           把贼拉出来又派回去 —— 不到 8 秒不折腾他（岗位换人除外）。 */
        const sneaker = stealthers.find(u => !used[u.id]
          && (assigned[u.task] || 0) > 1
          && ((st[u.task] && st[u.task].own === side)
            || this.t - (u.taskT || -999) > 8)
          && !(st[u.task] && st[u.task].own !== side && st[u.task].foeIn === 0));
        if (!sneaker) break;
        used[sneaker.id] = 1;
        assigned[sneaker.task] = Math.max(0, (assigned[sneaker.task] || 0) - 1);
        this.setTask(sneaker, spot.i);
        commitBS(sneaker, spot.i);
        quota[spot.i] = Math.max(quota[spot.i], 1);
        assigned[spot.i] = (assigned[spot.i] || 0) + 1;
      }
    }

    // 还有没安排的人，一律补到主攻点
    const extra = cand.length ? cand[0].s.i : NODE_BS;
    for (const u of list) {
      if (taken[u.id]) continue;
      this.setTask(u, extra);
      commitBS(u, extra);
      taken[u.id] = 1;
    }

    /* 7) 捡箱子：排完岗再看谁顺路。
       一个箱子同阵营只派一个人，派出去的人最多花八秒，走不到就回去干正事。
       守湖心岛/正在开旗的人不参与 —— 那两件事比一个木箱值钱得多。 */
    for (const u of all) {
      /* 受令单位不派去捡箱子：命令压过「顺路捡点东西」的个人意愿 */
      if (this.orderActive(u)) { u.crate = null; continue; }
      if (u.crate && (u.crate.taken || this.crates.indexOf(u.crate) < 0)) u.crate = null;
      if (u.crate && this.t >= u.crateT) u.crate = null;
      if (u.crate) continue;                        // 已经在路上了，别重复派
      if (this.isDefender(u, this.nodes[u.task]) || u.state === 'capture') continue;
      /* 站在一面还没拿下的旗圈里，就别去捡箱子了 ——
         旗的收益是每分钟的分数，木箱只是 15 秒的增益。 */
      const cn = this.nodes[u.task];
      if (cn && cn.owner !== u.side
          && Math.hypot(u.x - cn.x, u.y - cn.y) <= cn.r * 1.15) continue;
      if (this.t < 4) continue;                     // 开局先抢点
      const pick = this.crateTarget(u);
      if (!pick) continue;
      u.crate = pick.c;
      u.crateT = this.t + 6;
      pick.c[u.side === 'p' ? 'claimP' : 'claimE'] = { by: u.id, t: this.t + 6 };
    }
  },

  /* 职业定位标签（只算一次，缓存到单位上）。
     指挥官以前只看性格，于是出现「奶妈单枪匹马去偷矿洞、刺杀贼钉在自家旗下
     看旗、潜行贼混进铁匠铺正面团」这种错配。这里按技能表反推每个职业适合
     干什么，再按岗位类型给适配分。 */
  classTags(u) {
    if (u._classTags) return u._classTags;
    const c = CLASSES[u.cls] || {};
    const sk = c.skills || {};
    const hp = (c.stat && c.stat.hp) || 1;
    const atk = (c.stat && c.stat.atk) || 1;
    const list = [].concat(sk.attacks || [], sk.burst || [], sk.tactical || [],
      sk.support || [], sk.mobility || [], sk.survival || []).filter(Boolean);
    const tank = hp >= 1.08 && atk <= 0.92;
    const stealth = !!c.stealth;
    /* 单走型潜行（敏锐贼 / 野德）：有「潜行先手」被动，纯为偷点而生。
       刺杀贼同样是贼 —— 阿拉希的潜行游击队就是「贼+德」标配，
       两个贼专精都要承担偷点，只是单走型更纯粹。 */
    const lone = stealth && (c.passive || []).some(p => p.key === 'opening');
    const t = {
      tank,
      heal: !!sk.heal,
      stealth,
      lone,
      /* 雷达职业（猎人鹰眼）：守点的本质是岗哨 —— 报警、拖时间、打断开旗，
         视野加成让警报拉得更早，是最经典的守点职业。 */
      scout: (c.passive || []).some(p => p.key === 'vision'),
      /* 群体缠绕占 mobility 槽但不是位移 —— 分岗别把奶德当机动位派去偷点 */
      mobile: c.role === 'scout' || (!!sk.mobility && sk.mobility.kind !== 'rootaoe'),
      aoe: list.filter(x => x.aoe || (x.targets || 0) > 2).length >= 2,
      caster: c.role === 'ranged',
      duel: (c.role === 'melee' || c.role === 'scout') && atk >= 1.0 && !tank,
      dot: list.filter(x => x.dot).length >= 2,
    };
    return (u._classTags = t);
  },

  /* 是不是这个点的常驻守军：点归我方、任务点就是它，且守点表里要留人。 */
  isDefender(u, n) {
    if (!u || !n || u.dead || n.owner !== u.side || u.task !== n.i) return false;
    const d = NODE_DEF[n.id];
    return !!d && d.min > 0;
  },

  /* 这个职业去这个岗位的适配分。和性格分叠加，不改性格权重。 */
  postFit(u, s) {
    const t = this.classTags(u);
    const isBS = s.i === NODE_BS;
    /* 只有伐木场 / 矿洞算「远点小队」。农场和马厩权重同为 1.0，
       但离基地近、常年打遭遇战，用 w 判断会把它们误当远点让刺杀贼去单偷。 */
    const small = s.n.id === 'mill' || s.n.id === 'mine';
    const underAttack = s.foeIn > 0 || s.foeCapping || s.alarm;
    let sc = 0;

    if (s.own === u.side) {
      /* 守自家点 = 岗哨，不是决战：坦克能扛、治疗能续航、雷达职业报警早。
         纯近战输出守点没价值 —— 对方一转点就是空守；
         潜行和机动型的价值全在「出去摸」，钉在旗下看旗是纯浪费。 */
      if (t.tank) sc += 26;
      if (t.heal) sc += 22;
      if (t.aoe) sc += 12;
      if (t.caster) sc += 6;
      if (t.scout) sc += 10;
      if (t.duel && !t.tank) sc -= 8;
      if (t.stealth) sc -= 34;
      if (t.mobile && !t.stealth) sc -= 8;
      if (t.dot) sc -= 8;
      /* 阿拉希正宗守点分工：点位不同，要的守军类型也不同。
         铁匠铺靠续航+控制拉扯，伐木场靠打断/减速消耗，农场靠近战牵制，
         金矿靠机动风筝拖时间 —— 纯输出脆皮单独守点等于白送一个点。 */
      const nid = s.n.id;
      if (nid === 'bs') {
        if (t.heal) sc += 14;                       // 治疗第一优先
        else if (t.aoe || t.caster) sc += 10;       // 控场远程
        else if (t.duel) sc += 6;                   // 功能近战
        else sc -= 10;                              // 纯输出 / 脆皮
      } else if (nid === 'mill') {
        if (t.scout || t.caster) sc += 14;          // 猎/法/鸟德：打断+消耗
        if (t.mobile && !t.tank) sc += 8;
        if (t.tank) sc -= 10;
        if (t.heal) sc -= 8;
      } else if (nid === 'farm') {
        if (t.duel && !t.tank) sc += 14;            // 近战牵制、能脱战
        if (t.caster) sc -= 6;
        if (t.heal) sc -= 6;
      } else if (nid === 'mine') {
        if (t.mobile) sc += 16;                     // 高机动风筝，只求拖
        if (t.tank) sc -= 16;
        if (t.heal) sc -= 18;
        if (t.caster && !t.mobile) sc -= 8;
      }
      // 真打起来了就别再挑职业，能扛能奶的立刻回防最值钱
      if (underAttack) {
        if (t.tank) sc += 18;
        if (t.heal) sc += 16;
        if (t.aoe) sc += 10;
        if (t.stealth) sc += 12;
      }
    } else if (isBS) {
      /* 铁匠铺 = 湖心大团：治疗 / AOE / 坦克的正面战场。
         治疗加分不能给太狠，否则全队奶妈一窝蜂挤在湖心、别的点没人奶。
         潜行是偷点游击队，塞进正面团等于白给 —— 阿拉希的铁律：
         潜行职业不该出现在打团的路上。 */
      if (t.heal) sc += 18;
      if (t.tank) sc += 16;
      if (t.aoe) sc += 18;
      if (t.caster) sc += 8;
      if (t.stealth) sc -= (t.lone ? 30 : 18);
      if (t.mobile && !t.stealth) sc -= 6;
      if (t.dot) sc -= 8;
    } else if (small) {
      if (s.foeIn === 0 && !s.foeCapping) {
        /* 空远点：潜行游击队的主场（矿洞地形隐蔽，是偷袭最佳选择）。
           两个贼专精 + 野德都要承担偷点；单走型（敏锐/野德）更纯粹，分更高。
           坦克走得慢、治疗打不死人、慢热 DoT 还没叠起来旗就没了。 */
        if (t.stealth) sc += t.lone ? 38 : 30;
        if (t.mobile) sc += 14;
        if (t.duel) sc += 8;
        if (t.tank) sc -= 24;
        if (t.heal) sc -= 30;
        if (t.caster && !t.mobile) sc -= 6;
      } else {
        /* 有人守的远点变成遭遇战：能打、能奶、能扛的反而合适 */
        if (t.duel) sc += 14;
        if (t.aoe) sc += 12;
        if (t.heal) sc += 12;
        if (t.tank) sc += 8;
        if (t.stealth) sc -= 8;
      }
    } else {
      /* 农场 / 马厩近点：家门口，攻守都快。空着的近点潜行顺手就能开；
         有人守时坦克治疗稍微优先，潜行别窝在家门口打消耗战。 */
      if (t.tank) sc += 10;
      if (t.heal) sc += 10;
      if (t.caster) sc += 6;
      if (s.foeIn === 0 && !s.foeCapping) {
        if (t.stealth) sc += 12;
      } else {
        if (t.stealth) sc -= 14;
      }
    }
    return sc;
  },

  /* 我这个性格，去这个岗位合不合适 */
  postScore(u, s, hasHome) {
    const tr = TRAITS[u.trait];
    const d = Math.hypot(u.x - s.n.x, u.y - s.n.y);
    const mine = s.own === u.side;
    let sc = -d * 0.055 + this.postFit(u, s);

    if (mine) {
      sc += 11 * tr.hold;
      // 铁匠铺是湖心岛：刚打下来时人就在岛上，先让这几位守住旗，
      // 别在两秒一次的重排里一窝蜂散去别的点，留新兵在半路上赶
      if (s.i === NODE_BS && d < s.n.r * 2.4 && this.t - s.n.capAt < 16) sc += 30;
      if (s.foeIn > 0) sc += (26 + s.foeIn * 14) * tr.recall;
      if (s.foeCapping) sc += (34 + s.frac * 40) * tr.recall;   // 旗快被开掉了，拼了
      if (s.alarm && s.foeIn === 0) sc += (16 + s.alarmN * 3) * tr.recall;  // 守点人求援
      if (s.foeIn > 0 && s.myIn === 0) sc += 12;
      /* 性格 ↔ 点位硬绑定（用户规则）：
         死守/稳重 → 金矿、伐木场；死忠 → 铁匠铺；游击/猎手 → 农场；
         勇猛 → 绝不守点，全程机动进攻。 */
      const pref = DEF_TRAITS[u.trait] || [];
      if (pref.indexOf(s.n.id) >= 0) sc += 24;
      if (u.trait === 'brave') sc -= 70;
      /* 守军钉岗：没敌情时不要两秒一换人 —— 守点表认的是「常驻」。
         只钉表里点名的性格，勇猛照样被赶去冲点。 */
      if (u.task === s.i && !s.foeIn && !s.foeCapping
          && pref.indexOf(s.n.id) >= 0) sc += 40;
      // 单走型潜行别留在自家旗下看旗，那是浪费（刺杀贼不在此列）
      if (this.classTags(u).lone) sc -= 16 * (tr.sneak || 0);
    } else {
      sc += (27 * s.n.w + 9) * tr.push;
      if (s.foeCapping) sc += 13 * tr.recall;                   // 敌人正在开别的点
      if (s.capping) sc += 20;                                  // 我们正在开这个点，去护旗
      /* 有人守 + 僵持才劝退；我方人数占优时那是正在推进，别掉头 */
      if (s.foeIn > s.myIn && s.n.stall > 5 && u.task !== s.i && s.n.w < 1.4) sc -= 22;

      /* 单走型潜行按性格挑活：sneak 高的专摸空点，有人守就绕着走。
         刺杀贼虽也潜行，但定位是团战持续伤害，跟大队推进才对。 */
      if (this.classTags(u).lone) {
        const sn = tr.sneak || 0;
        if (s.foeIn === 0) sc += 10 + 34 * sn;
        else sc -= 14 + 26 * sn;
      }
      /* 治疗本职是跟团奶人，不抢旗手：我方人多的点才值得跟过去，
         独自去空点开旗既浪费奶量又容易被单杀。 */
      if (this.isHealer(u)) {
        sc += (s.myIn - 1) * 7;                 // 0人 -7，3人 +14
        if (s.myIn === 0 && s.foeIn > 0) sc -= 10;
      }
    }

    /* 惯性：已经在往这儿走的，别因为一点风吹草动就掉头。
       基础 20 分之外，刚换岗 12 秒内再叠一份衰减奖励 ——
       「刚到新岗位就被抽走」是最典型的横跳来源；
       反向：从某岗位被调走 20 秒内又想回去，按剩余时间扣分，
       A→B→A 的三连跳就断在这一条上。 */
    if (s.i === u.task) {
      sc += 20 + 46 * Math.max(0, (12 - (this.t - (u.taskT || 0))) / 12);
    } else if (s.i === u.lastTask && this.t < (u.lastTaskT || -999) + 20) {
      sc -= 34 * (1 - (this.t - (u.lastTaskT || 0)) / 20);
    }

    // 死守型绝不出自家半场 —— 但开局一个点都没有时，得先跟着去打一个
    if (tr.home && !mine && hasHome) sc -= 140;

    sc += (u.id % 5) * 0.7;
    return sc;
  },

  /* ---------------- 单兵行为 ----------------
     打架优先于开旗：身边有敌人、或者刚被人打着，先还手解决掉；
     周围没威胁才轮到「离旗最近的那一个」去读条，其余人打掩护。
     开旗的人挨打会被打断，掉一半进度，解决完敌人再接着开。 */
  updateUnit(u, dt) {
    const control = this.control?.unit === u ? this.control : null;
    u.cd -= dt;
    if (u.skillCd > 0) u.skillCd -= dt;
    if (u.engaged > 0) u.engaged -= dt;
    /* 指挥命令 · 生存反射：挨打后的 2 秒允许还手 / 追击，之后必须归队。
       命令压的是「意愿」，不是「本能」—— 这是唯一的限时例外窗口，
       否则单位会像木桩一样从敌人身边走过去。 */
    if (this.orderActive(u) && this.t - (u.lastHitT || -99) < 0.35) {
      u.orderReflexT = this.t + CMD_REFLEX;
    }
    /* 限时吸血到期（萨满之怒）：清掉，别让 6 秒变永久 */
    if (u.leechT && this.t >= u.leechT) { u.leech = 0; u.leechT = 0; }
    /* 惩戒骑：神罚到期引爆 / 庇佑到期反炸（盾破的即时引爆在 hurt 里）。 */
    if (u.penT && this.t >= u.penT && !u.dead) this.explodePenance(u);
    if (u.blessShield && u.shieldT && this.t >= u.shieldT && !u.dead) this.explodeBlessing(u);
    if (u.burstMaxHp && this.t >= u.burstT) {
      u.maxHp -= u.burstMaxHp;
      u.hp = Math.min(u.hp, u.maxHp);
      u.burstMaxHp = 0;
    }
    if (u.hitFlash > 0) u.hitFlash -= dt;
    u.moving = false;
    u.kiting = false;
    u.kiteMode = '';
    u.tryMove = false;   // 本帧是否「想走」（被地形/人群卡住也算）
    u.h = this.layerAt(u.x, u.y, u);
    if (u.h === 'r') this.stat.ramp += dt;

    /* 治疗之泉图腾（恢复萨）：身边有掉血队友时按 20 秒周期插一根。
       周期独立计时，不占公共 CD；图腾本体由 updateTotems 逐帧结算。 */
    const spring = (CLASSES[u.cls] || {}).skills && (CLASSES[u.cls] || {}).skills.springTotem;
    if (!control && spring && this.t >= (u.springCd || 0)) {
      let need = false;
      for (const o of this.units) {
        if (o.dead || o.side !== u.side || o.hp >= o.maxHp) continue;
        if (this.distanceBetween(u, o) <= (spring.range || HEAL_RANGE)) { need = true; break; }
      }
      if (need) {
        this.dismount(u);
        this.playSpellPose(u, spring, 'water');
        this.placeTotem(u, spring.totem, spring);
        u.springCd = this.t + spring.cd;
        u.lastFightT = this.t;
      }
    }

    /* 业报之触到期：把攒下来的伤害一次性弹给周围敌人。
       用 _reflecting 标记防止对方也有业报时来回无限递归。 */
    if (u.karmaT && this.t >= u.karmaT && u.karmaPool > 0) {
      const pay = u.karmaPool * (u.karmaBack || 0.8);
      u.karmaT = 0; u.karmaPool = 0;
      this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, CLASSES[u.cls]?.skills?.survival), school: 'nature', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: u.karmaRange || 80, color: '#00FF98' });
      this._reflecting = true;
      try {
        for (const o of this.units) {
          if (o.dead || o.side === u.side || o === u) continue;
          if (this.distanceBetween(o, u) > (u.karmaRange || 80)) continue;
          this.hurt(o, pay, u);
        }
      } finally { this._reflecting = false; }
      this.pushEvent('踏风僧·业报之触 · 反弹 ' + Math.round(pay));
    }
    /* 月神铠甲结束：6 秒窗口到期时对周围 8 码敌人造成一次小额月光伤害 +
       轻微减速。用 moonArmorFired 保证只触发一次（每帧都会走到这里）。 */
    if (u.moonArmorEndT && !u.moonArmorFired && this.t >= u.moonArmorEndT) {
      u.moonArmorFired = true;
      if (u.moonArmorEndAoe && u.moonArmorEndDmg) {
        let hit = false;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          if (this.distanceBetween(u, o) > u.moonArmorEndAoe) continue;
          if (this.t < (o.immuneT || 0)) continue;
          this.hurt(o, u.atk * u.moonArmorEndDmg * INSTANT_BALANCE, u);
          if (u.moonArmorEndSlow && !o.dead) {
            o.slowT = Math.max(o.slowT || 0, this.t + this.ccDur(o, u.moonArmorEndSlow));
            o.slowMul = Math.min(o.slowMul || 0.78, u.moonArmorEndSlowMul || 0.70);
          }
          hit = true;
        }
        if (hit) this.fx.push({ kind: 'aoe', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, ...skillVisualEvent(u, CLASSES[u.cls]?.skills?.survival), r: u.moonArmorEndAoe, color: '#C9A6FF' });
      }
    }
    /* 点燃池到期：一次性爆开，和「持续流血」不是一回事 */
    this.explodeIgnite(u);
    /* 献祭光环 / 星辰坠落：以自身为中心的持续 AOE，每跳回碎片，跟着人走 */
    if (u.auraT && this.t >= u.auraT) {
      u.auraT = 0; u.auraNext = 0; u.auraMoonfire = 0;
    } else if (u.auraT) {
      while (this.t >= u.auraNext && u.auraNext <= u.auraT) {
        let hit = false;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          if (this.distanceBetween(u, o) <= (u.auraR || 30)) {
            this.hurt(o, (u.auraDps || 0) * u.atk, u);
            hit = true;
            /* 星辰坠落：受 AOE 伤害的敌人有 10% 概率被自动补一发月火。
               补充版硬约束：单个目标在「本次」星辰坠落里最多触发一次 ——
               用 starfallCd 记该目标本次光环的到期时刻，跳伤时比对：光环
               已刷新（新到期时刻）才算新一轮，杜绝连跳把整片刷满 DoT。 */
            if (u.auraMoonfire && !o.dead && this.t >= (o.immuneT || 0)
                && this.t >= (o.starfallCd || 0)) {
              const mf = (((CLASSES[u.cls] || {}).skills || {}).attacks || [])
                .find(a => a.name === '月火术');
              if (mf && Math.random() < u.auraMoonfire) {
                this.addDot(o, mf, u);
                o.starfallCd = u.auraT;   // 本次光环到期前不再触发
              }
            }
          }
        }
        if (hit) {
          this.fx.push({ kind: 'aoe', ...u.auraVisual, school: 'fire', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: u.auraR || 30, color: '#FF7A29' });
          u.rage = Math.min(u.rageMax, u.rage + (u.auraTickGain || 0));
        }
        u.auraNext += 1;
      }
    }
    /* 持续伤害 / 持续治疗：DoT 也算战斗，会阻止坐下吃喝 */
    if (this.t < u.dotT && u.dotDps > 0) this.hurt(u, u.dotDps * dt, u.dotFrom, 'spell');
    /* 多 DoT 各自按帧跳伤，不同技能并存、同技能续时。
       鬼影缠身：目标身上的 dot 只有「缠它的人」挂的才加深（按帧实时乘，
       不改 dps 快照——窗口结束自动失效，已挂的 dot 也吃满剩余时长）。 */
    if (u.dots.length) {
      for (let i = u.dots.length - 1; i >= 0; i--) {
        const d = u.dots[i];
        if (d.until <= this.t || !d.from || d.from.dead) { u.dots.splice(i, 1); continue; }
        const hauntMul = (this.t < (u.hauntUntil || 0) && d.from === u.hauntBy) ? 1 + (u.hauntMul || 0) : 1;
        if (d.tick) {
          /* 月火术：2 秒一跳，每跳按几率给施法者回星界能量；
             不用连续 dps，跳与跳之间不结算，数字才对得上技能描述。 */
          while (this.t >= d.nextTick && d.nextTick <= d.until) {
            this.hurt(u, d.perTick * hauntMul, d.from, d.school);
            if (d.energyGain && d.from && !d.from.dead && Math.random() < (d.energyChance || 0)) {
              d.from.rage = Math.min(d.from.rageMax || 100, (d.from.rage || 0) + d.energyGain);
            }
            d.nextTick += d.tick;
          }
        } else this.hurt(u, d.dps * dt * hauntMul, d.from, d.school);
      }
    }
    /* 多个 HoT 各自跳：不同 key 并存、同 key 续时。每 tick 秒才跳一大口，
       不是每帧连续回血 —— 满血那口会溢出，这是 HoT 流的天然平衡阀。
       过期的当场清掉，否则挂过一次就永远留在数组里，每帧白遍历。 */
    if (u.hots.length) {
      for (let i = u.hots.length - 1; i >= 0; i--) {
        const h = u.hots[i];
        if (h.until <= this.t) { u.hots.splice(i, 1); continue; }
        while (this.t >= h.nextTick && h.nextTick <= h.until) {
          if (h.perTick > 0) this.heal(u, h.perTick, h.from);
          h.nextTick += h.interval;
        }
      }
    }
    /* 兼容旧职业的单槽 HoT（data.js 里只有带 legacy hot 字段的职业会写这两个值） */
    if (this.t < u.hotT && u.hotDps > 0) this.heal(u, u.hotDps * dt);
    // 物资箱的持续回血另外叠一层
    if (u.hp < u.maxHp && this.t < u.healT) {
      this.heal(u, u.maxHp * CRATE_HEAL * dt);
    }

    if (u.dead) return;
    if ((u.mounted || u.mountCastUntil) && this.mountBlocked(u)) this.dismount(u);
    if (control) {
      if (control.jumpRequested) {
        control.jumpRequested = false;
        if (this.canStartControlJump(u)) control.jumpStartedAt = this.t;
      }
      const moving = control.forward || control.right || this.controlJumpActive(control);
      if (moving || control.request) u.foodT = 0;
      if (moving && u.castKind && !(u.castSkill && (u.castSkill.moveCast || u.castSkill.moveChannel))
          && this.breakCast(u, u, 'movement')) {
        control.message = '移动取消施法';
      }
    }

    /* 硬控：动不了、出不了手、开不了旗。DoT/HoT 在上面已经结算过，
       所以「晕住 = 无敌」不成立；冷却照常往前走（被控不是蓄力）。
       旋风例外：吹上天的人同时免疫伤害/治疗（hurt/heal 单独拦）。 */
    if (this.t < u.ccT || this.t < (u.blindT || 0) || this.t < (u.cycloneT || 0) || this.t < (u.sleepT || 0)) {
      u.state = this.t < (u.cycloneT || 0) ? 'cyclone'
        : this.t < (u.sleepT || 0) ? 'sleep'
        : this.t < u.ccT ? 'stun' : 'blind';
      u.moving = false;
      if (control?.request) this.updateControlled(u, dt);
      return;
    }
    /* 消散：自锁减伤，这几秒什么都做不了（但 DoT/HoT/物资回血照常结算）。
       和低血吃喝的区别是：吃喝会被敌人打断，消散是硬扛。 */
    if (this.t < u.dissolveT) {
      u.state = 'dissolve'; u.moving = false;
      if (control?.request) this.updateControlled(u, dt);
      return;
    }

    /* 脱战吃喝：坐下吃 6 秒，回 40% 最大生命。性格只决定低于多少血才吃，
       不再影响恢复量。期间原地不动，看到敌人/挨打立刻中断，已回的血保留。 */
    if (this.t < u.foodT) {
      // 只要有人贴进安全半径就起来 —— 不能等 pickEnemy 选中他：
      // 那套索敌会放掉「路过但不在我岗位上」的敌人，坐着的就成了活靶子。
      const foe = this.foeNearby(u, FOOD_SAFE_R);
      /* 修改点（硬安全规则·喝水）：坐下之后条件仍然要持续成立 ——
         身上跳着 DoT、或脚下变成争夺热点，也立刻起身，已回的血保留。
         指挥官改派岗位（开旗/支援/回防指令）同样立刻起身 —— 吃喝是
         最低优先级的休闲动作，任何指令都无缝打断它。 */
      if (foe || u.engaged > 0 || this.t - u.lastFightT < FOOD_DELAY
          || this.hasDot(u) || this.hotZone(u)
          || (u.foodTask !== undefined && u.task !== u.foodTask)
          || this.orderBusy(u)) {          // 命令下达，吃喝立刻中断
        u.foodT = 0;
      } else if (u.hp >= u.maxHp) {
        u.foodT = 0;   // 吃满了：提前起身回岗位，别坐满 6 秒发呆
      } else {
        this.heal(u, u.maxHp * FOOD_HEAL / FOOD_TIME * (1 + (u.foodMul || 0)) * dt);
        u.state = 'food';
        return;
      }
    }

    /* 法系读条：起手先站桩，读满才真正出手/治疗。
       期间不移动、不吃喝；攻击目标死了或治疗对象都没了就取消。
       CD 从起手时刻算（读条时长 + 一小段公共冷却），所以不能无 CD 连发。
       例外：moveCast 技能（恩护·活化烈焰）读条期间照常移动 —— 不站桩、
       不减速，完成/取消判定照走，只是落到下面的 act() 里继续走路。 */
    if (u.castKind) {
      if (control?.request) {
        control.request = null;
        control.message = '正在施法';
      }
      const moveCast = !!(u.castSkill && (u.castSkill.moveCast || (u.castKind === 'channel' && u.castSkill.moveChannel)));
      /* 治疗锁定的队友在这 1.5~2 秒里可能跑出 40 码：全出界就别白站桩了 */
      const gone = u.manualCast
        ? !this.manualCastTargetValid(u, u.manualCast)
        : u.castKind === 'heal'
        ? (!u.castFriends || !u.castFriends.some(o => !o.dead && o.hp < o.maxHp
            && this.distanceBetween(u, o) <= ((u.castSkill && u.castSkill.range) || HEAL_RANGE)))
        : (!u.castTgt || u.castTgt.dead);
      if (gone) {
        u.castKind = ''; u.castSkill = null; u.castTgt = null; u.castFriends = null;
        u.manualCast = null;
        u.channelSkill = null; u.channelNext = 0;
      } else {
        /* 引导技能：每 0.4 秒跳一次伤害并画光束，读完触发爆发。 */
        if (u.castKind === 'channel') {
          const tick = (u.channelSkill && u.channelSkill.tick) || 0.4;
          let guard = 0;
          while (this.t >= u.channelNext && u.channelNext <= u.castT && guard++ < 20) {
            this.channelHit(u);
            u.channelNext += tick;
          }
        }
        if (this.t >= u.castT) {
          this.finishCast(u);
          return;
        } else if (!moveCast && !this.inWater(u.x, u.y)) {
          // 干地上才站桩读条（moveCast 的人不站桩，落到后面继续走）
          u.state = u.castKind === 'channel' ? 'channel' : 'cast';
          return;
        }
      }
      // 落到这里的有两类人：泡在水里读条的（读条照常推进、人继续往前游），
      // 和 moveCast 移动读条的 —— 都继续走 act()，别杵在原地。
    }

    // 手动骑乘和实际选择长途调动的 AI 都可使用坐骑速度。
    if (control) {
      this.updateControlled(u, dt);
    } else {
      u.mountTravel = false;
      /* 日光束里站着 = 晒日光浴：被沉默的法系在圈内零输出、纯挨打，
         第一时间沿径向走出去（统一层处理，三个战场共用）。
         近战沉默不影响平砍，留在圈内照常打。
         逃脱带 1.6 秒承诺：否则沉默一断 act 又把人拽回圈里追目标，
         在束边来回拉锯，永远走不干净。开旗不受影响（开旗不吃沉默）。 */
      if (u.state !== 'capture' && (ROLES[u.role] || {}).range >= 60) {
        const zIn = (this.zones || []).find(z => z.kind !== 'freeze' && z.side !== u.side
          && this.distanceBetween(u, z) <= z.r + 8);
        if (zIn && this.t < (u.silenceT || 0)) {
          u.fleeZone = { x: zIn.x, y: zIn.y, r: zIn.r };
          u.fleeZoneUntil = this.t + 1.6;
        }
        const fz = u.fleeZone;
        if (fz && this.t < (u.fleeZoneUntil || 0)) {
          const d0 = Math.hypot(u.x - fz.x, u.y - fz.y);
          /* 正好站在束心的人没有「径向」可言（方向向量是 0,0，moveTo 原地
             = 晒死）。用单位 id 做个固定扇角散开，避免所有人挤同一出口。 */
          const ang = d0 > 1 ? Math.atan2(u.y - fz.y, u.x - fz.x)
            : ((u.id * 2.39996) % (Math.PI * 2));   // 黄金角散开
          if (d0 <= fz.r + 24) {
            u.mountTravel = true;
            this.moveTo(u, fz.x + Math.cos(ang) * (fz.r + 36),
              fz.y + Math.sin(ang) * (fz.r + 36), dt, 1, true);
            return;
          }
          u.fleeZone = null;
        }
      }
      /* 河里不打架：水中移速腰斩，风筝/追击/走位全失效，交战双方会钉在
         河心互耗到天荒地老。只要人在水里且处于交战状态，就近游泳上岸
         再打（截击/追击上岸后照常继续）。开旗、过河赶路不受影响。 */
      if ((u.tgt || u.engaged > 0) && u.state !== 'capture' && this.inWater(u.x, u.y)) {
        const g = this.shoreGoal(u);
        if (g) {
          u.mountTravel = true;
          this.moveTo(u, g.x, g.y, dt, 1, true);
          return;
        }
      }
      this.act(u, dt);
    }
    if ((u.mounted || u.mountCastUntil) && (!u.mountTravel || !this.canMountAt(u))) this.dismount(u);
  },

  fightUnit(u, tgt, dt, n) {
    const role = ROLES[u.role];
    this.mountCombat(u);
    u.engaged = 0.7;
    u.state = 'fight';
    const dx = tgt.x - u.x, dy = tgt.y - u.y;
    const d = Math.hypot(dx, dy);
    /* 修改点（硬安全规则·追击上限）：chase 权重只决定追击意愿，
       距离上限由硬规则钉死 —— 目标把我拉出 chaseLimit 就放手，
       回到任务点。记 dropId/dropT 短期不再锁同一个人，
       防止「放手 → 立刻又锁定」原地抽风被无限风筝。 */
    if (n && this.shouldDisengage(u, d)) {
      u.dropId = tgt.id;
      u.dropT = this.t + CHASE_GIVEUP;
      u.tgt = null;
      u.state = 'move';
      this.moveTo(u, n.x, n.y, dt, 1);
      return;
    }
    u.face = dx >= 0 ? 1 : -1;
    /* 站定状态：连着三次换方向都走不动，就别再挪了 ——
       眼前这个够得着就先打完，够不着才继续想办法绕。 */
    const rooted = this.t < (u.rootT || 0) && d <= u.range + 10;

    /* 战术技能通道：生存 → 控制 → 位移。条件不成立就落到普攻。
       放在远近分支之前，因为近战和远程都可能带战术技能。 */
    if (u.cd <= 0 && this.tryTactical(u, tgt, d)) return;

    if (role.key === 'ranged') {
      /* 远程站位重构（修「只会跑打不出」死循环）：
         老逻辑把 panic 后撤放在出手前面，近战一贴脸（d<backAt≈44）就每帧
         命中后撤分支、出手分支永远走不到；而后撤速度又追不上近战，距离
         锁死 27px，于是整局 panic 却 0 输出。打断 CD 其实完全正常——
         根本不是「一直被打断」，是自己把自己饿死了。
         新顺序：① 能出手先出手（读条中上面已 return，天然屏蔽 panic，护栏A）；
                 ② 只有 CD 空窗/够不着才处理 panic，且校验后撤是否真能拉开；
                 ③ 跑不动就别傻跑，站住用瞬发/控制反制。 */
      const kite = u.kite == null ? KITE_DEFAULT : u.kite;
      /* 冰法『control』：风筝带拉到整个射程（敌人没被控住就边跑边打），
         撤退速度拉满——不然近战必追上，风筝循环根本转不起来。 */
      const controlKite = (SPEC_AI[u.cls] || {}).combat === 'control';
      /* 标记给 canyon.moveAway 用：control 风格后撤提速（1.15 倍），
         否则 0.80+0.18×kite 公式把 1.1 的倍率吃成 ≈1.0 常速，
         近战同速追击永远贴脸，风筝循环从速度层面转不起来。 */
      if (controlKite) u.controlKiter = true;
      const backAt = controlKite ? u.range : Math.max(44, u.keep * (0.32 + 0.38 * kite));
      const runAt = controlKite ? u.range : u.range * (0.55 + 0.30 * kite);
      let meleeNear = false;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || o.role !== 'melee') continue;
        if (this.distanceBetween(o, u) < u.range * 0.9) { meleeNear = true; break; }
      }
      const wantRun = tgt.role === 'melee' ? d < runAt : meleeNear;
      u.kiting = false;
      u.kiteMode = '';
      const capTgt = !!this.capNodeOf(tgt);
      const castTgt = !!tgt.castKind;   // 站桩读条的人也别风筝掉，冲上去打断
      /* 护栏：正在开旗读条的人不进入 panic 后撤（和读条中 return 同一条规则），
         否则被贴脸时 panic 会抢走 state，自己的开旗条直接被清掉。 */
      const panic = d < backAt && !u.capNode && !((capTgt || castTgt) && d > 34);
      /* 冰法『control』站桩条件：目标被控（新星定身/寒冰箭减速）或已拉开
         距离才允许读条。rootT 只锁走位不锁出手 —— 被钉住的近战照样挥剑，
         所以被控目标也必须在挥剑圈外（>44px）才许站桩：新星钉住 → 先拉开
         → 再读尖刺，被钉的战士追不上，碎裂窗口才是真白嫖。贴脸站桩 =
         白挨整套近战（实测近身占有率 63~90% 的元凶）。 */
      const rootedFoe = tgt.rootT > this.t;
      const burstCost = (((CLASSES[u.cls] || {}).skills || {}).burst || {}).cost || 99;
      const safeStand = !controlKite || (rootedFoe && d > 44) || (tgt.slowT > this.t && d > 60)
        || d > 75 || (u.rage >= burstCost && d > 55);

      /* 第一优先：射程内 + CD 好 + 打得到 → 先出手。
         正在开旗/读条的敌人即使贴脸也打（下面 panic 判定已排除这种情况）。
         shoot() 内部若选到读条技能会 beginCast，下一帧在 1360 段直接
         return，整段读条不触发 panic —— 这就是护栏A，读条一旦启动就读完。 */
      if (d <= u.range && u.cd <= 0 && this.canHit(u, tgt) && safeStand) {
        u.panicFrames = 0;   // 能出手就不算 panic 死循环
        this.shoot(u, tgt);
      } else if (panic && !rooted) {
        /* 冰法『control』：目标被新星钉住时站住是刻意的（rootT 只锁走位
           不锁出手，被钉的战士照样挥剑——所以先拉开到挥剑圈外再读条）。
           定身窗口内的「站」不算「跑不动」：不累计 panicFrames，否则
           stall 误判把人永久钉进 counter 站桩挨打。窗口尾段（<1.1s）
           抓紧拉开，抢在被追上之前抢出读条距离。 */
        if (controlKite && tgt.rootT > this.t) {
          u.panicFrames = 0;
          if (tgt.rootT - this.t < 1.1) this.moveAway(u, dx, dy, dt, Math.max(kite, 1.1));
          else this.driftBlast(u, tgt);
          return;
        }
        /* 第二优先：当前没法出手才处理贴脸恐慌。
           有效性校验：连着 panic 却没拉开距离 = 追兵比我快，硬跑只会继续
           饿死出手。累计到阈值就放弃后撤，站住让瞬发/控制技能接管。 */
        if (u.panicFrames === 0) u.panicD0 = d;
        u.panicFrames++;
        /* control 风格后撤是恒速优势（1.2 倍 + 地形惩罚），stall 判定
           放宽到 4px/1.1s（≈3.6px/s）：只有撞墙/真跑不动才算，
           上坡 Retreat 骑在旧阈值（8px）线上会被误判成跑不动。 */
        const stalled = u.panicFrames > 22 && d - u.panicD0 < (controlKite ? 4 : 8);
        if (!stalled) {
          u.kiting = true; u.kiteMode = 'panic';
          /* 贴脸先钉（新星在 CD 就先跑），再拉开距离 */
          if (controlKite && this.tryTactical(u, tgt, d)) return;
          this.moveAway(u, dx, dy, dt, controlKite ? Math.max(kite, 1.1) : kite);
          this.driftBlast(u, tgt);
        } else {
          /* 跑不动：不再原地傻跑，站住用瞬发/控制反制。
             1587 的战术通道有 u.cd<=0 门槛，CD 空窗时放不出控制；
             这里补一次不带普攻 CD 门槛的调用（各战术槽内部有自己的
             tacCd/intCd/survCd，不会重复放），让贴脸时也能甩控制/盾/打断。
             性格味道保留：kite 越高越能跑（stalled 阈值更晚到），
             勇猛/死守贴脸本就不怕（backAt 小），快进反制=站桩对轰。 */
          u.kiteMode = 'counter';
          if (this.tryTactical(u, tgt, d)) return;
          this.driftBlast(u, tgt);
        }
      } else if (d > u.range && !rooted) {
        u.panicFrames = 0;
        this.chase(u, tgt, d, dt);
      } else if (!u.castKind && kite >= 0.45 && wantRun) {
        // 打带跑：趁下一发冷却，退回射程边缘等机会
        u.panicFrames = 0;
        u.kiting = true; u.kiteMode = 'run';
        this.moveAway(u, dx, dy, dt, controlKite ? Math.max(kite, 1.1) : kite);
        this.driftBlast(u, tgt);
      } else {
        u.panicFrames = 0;
        this.driftBlast(u, tgt);   // control 签名兜底：跑不掉站不住也甩瞬发（其他远程自门控）
      }
    } else {
      if (d > role.range * 0.9 && !rooted && !(d <= 20 * YARD && this.rangedAttackReady(u, d))) {
        /* 岸边别追下水：目标泡在水里、我在岸上，追进去就是水速腰斩，
           而且「河里不打架」的上岸反射会把我拽回来 —— 岸线拉锯。
           站在岸上等：对面同样交战状态会被 shoreGoal 拉上岸，
           上岸那一刻照常接着打。 */
        if (!this.inWater(u.x, u.y) && this.inWater(tgt.x, tgt.y)) {
          u.engaged = 0.7;
          return;
        }
        this.chase(u, tgt, d, dt);
      } else if (u.cd <= 0 && this.canHit(u, tgt)
          && (d <= role.range * 0.9 || this.rangedAttackReady(u, d))) {
        this.melee(u, tgt);
      }
    }
  },

  canHit(a, b) {
    const from = this.elevationAt(a.x, a.y, a), to = this.elevationAt(b.x, b.y, b);
    if (a.role && a.role !== 'ranged' && Math.abs(from - to) > 14) return false;
    return this.sight(a.x, a.y, from + 12, b.x, b.y, to + 12);
  },

  /* 这个人是不是正在开某面旗？返回他开的那面旗，没在开就是 null */
  capNodeOf(u) {
    return (u && u.capNode) ? u.capNode : null;
  },

  /* 半径内还有几个敌人。给「范围技能值不值得放」用 ——
     为了一个人放 AOE，单体技能反而更疼。 */
  foesNear(u, r) {
    let n = 0;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (this.isHidden(o, u)) continue;
      if (Math.hypot(o.x - u.x, o.y - u.y) <= r) n++;
    }
    return n;
  },

  /* 吃喝专用：半径内最近的「看得见、打得到」的敌人。
     不能复用 pickEnemy —— 那套索敌按岗位/据点距离过滤，敌人路过身边
     却因为不在我任务点附近而被忽略，于是「当面吃喝」和「路过不打」都发生。
     这里只按真实距离 + 可见性 + 同层判定，跟岗位无关。 */
  foeNearby(u, r) {
    let best = null, bd = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d <= r && d < bd && !this.isHidden(o, u) && this.canHit(u, o)) { bd = d; best = o; }
    }
    return best;
  },

  /* ---------- 修改点：AI 硬安全规则的感知辅助 ----------
     视野扫描 / DoT 检查 / 热点区判定 / 大团识别 / 追击上限。
     这些是「硬规则」的事实来源：性格权重只负责在安全前提下打分。 */

  /* 身上有没有还在跳的持续伤害（新槽 dots 或旧职业单槽 dotT）。
     喝水硬规则④：挂着他 DoT 坐下等于把自己坐成血皮。 */
  hasDot(u) {
    if (u.dots && u.dots.length) return true;
    return this.t < u.dotT && u.dotDps > 0;
  },

  /* 地面坐骑由长途调动分支发起，战斗和目标交互随时可以打断。 */
  dismount(u) {
    u.mounted = false;
    u.mountCastUntil = 0;
    u.mountTravel = false;
  },

  mountCombat(u) {
    if (!u?.role || u.npc) return;
    this.dismount(u);
    u.mountCombatUntil = this.t + MOUNT_COMBAT_DELAY;
  },

  mountBlocked(u, ignoreStealth = false) {
    return !u.role || u.npc || u.dead || (!ignoreStealth && u.stealth) || u.capNode || u.castKind
      || this.t < u.foodT || this.t < u.ghostWolfUntil || this.t < u.feignT
      || this.t < u.ccT || this.t < u.blindT || this.t < u.cycloneT
      || this.t < u.rootT || this.t < u.dissolveT || this.t < u.silenceT
      || this.t < u.mountCombatUntil || u.engaged > 0 || this.hasDot(u)
      || !this.canMountAt(u) || this.carriesObjective(u);
  },

  prepareMount(u, remaining) {
    const footSpeed = u.speed * FOOT_SPEED;
    const ridingSpeed = MOUNT_SPEED;               // 全职业骑乘速度一致
    // 守护德在长途徒步中会进入旅行形态，开局的短暂等待也按全程形态估算。
    const travelSpeed = footSpeed * (1 + (u.travelMul || 0));
    const shortTrip = !u.mounted && remaining / travelSpeed <= this.mountCastTime + remaining / ridingSpeed;
    const blocked = shortTrip || this.mountBlocked(u);
    // 敌人在警戒范围边缘来回进出时，先继续徒步，等威胁消失后再读条。
    if (!blocked && this.foeNearby(u, Math.max(60, u.range + 18))) {
      u.mountThreatUntil = this.t + MOUNT_THREAT_DELAY;
    }
    if (blocked || this.t < u.mountThreatUntil) {
      if (u.mounted || u.mountCastUntil) this.dismount(u);
      return false;
    }
    if (!u.mounted && !u.mountCastUntil) this.startMountCast(u);
    this.finishMountCast(u);
    u.mountTravel = true;
    return !u.mounted;
  },

  startMountCast(u) {
    u.weaponStrike = null;
    u.spellPoseUntil = 0;
    u.mountCastUntil = this.t + this.mountCastTime;
  },

  finishMountCast(u) {
    if (!u.mountCastUntil || this.t < u.mountCastUntil) return;
    u.mountCastUntil = 0;
    u.mounted = true;
  },

  movementSpeed(u, base = u.speed) {
    const wet = this.inWater(u.x, u.y);
    const riding = !wet && u.mounted && u.mountTravel && this.canMountAt(u);
    const ground = u.role && !u.npc && !wet ? FOOT_SPEED : 1;
    /* 旅行形态 / 扛旗豹疾奔共用一个乘区，取 max 不叠乘：
       疾奔（拾旗后 4s，+50%）期间不进入旅行形态判定，两者互不叠加。
       接战/刚挨打（2s 内，与旅行形态同口径）都会打断形态流转 ——
       被围殴就退回熊形态硬抗，不许边挨打边 1.5 倍速扛旗跑。 */
    const fighting = u.engaged > 0 || this.t - u.lastFightT < 2.0;
    const dash = !riding && u.formFlow && this.carriesObjective(u)
      && !fighting && this.t < (u.flagDashT || 0) ? 1 + (u.flagDashMul || 0.5) : 1;
    const travel = !riding && u.role
      ? Math.max(this.isTraveling(u) ? 1 + u.travelMul : 1, dash) : 1;
    /* 坐骑速度恒定：①全职业统一 MOUNT_SPEED（盗贼/DH 不再快过别人）；
       ②任何加速效果（技能急速/物资箱疾行/旅行形态）都不叠加到骑乘上。
       减速照常生效。 */
    let baseEff = riding ? MOUNT_SPEED : base;
    /* 旗手限速（战歌规则）：携带战场目标时最高只跑近战基准速（84）——
       机动职业（盗贼/浩劫 120）拿旗不能再靠跑速优势全场超车，
       破潜瞬间「噌地提速」的观感也一并消除；坐骑本身已禁止扛旗骑乘。 */
    if (!riding && this.carriesObjective(u) && baseEff > ROLES.melee.speed) {
      baseEff = ROLES.melee.speed;
    }
    const boosted = riding ? 1
      : (this.t < u.spdT ? CRATE_SPD : 1)
        * (this.t < u.hasteT ? 1 + (u.hasteMul || 0) : 1);
    return baseEff * ground * (riding ? EPIC_MOUNT_SPEED : travel) * boosted
      * (u.stealth ? this.stealthOf(u)?.speed ?? 1 : 1)
      * (u.zealSpd && u.hp / u.maxHp < u.zealAt ? 1 + u.zealSpd : 1)   // 狂热圣光：险境移速 +15%
      * (u._fw ? 1 + u._fw : 1)   // 腐风灵气（邪DK）：自身 +15% / 30 码内队友 +10%，updateAuras 每帧刷新
      * (this.t < u.slowT ? u.slowMul || 0.78 : 1);
  },

  isTraveling(u) {
    if (!(u.travelMul > 0)) return false;                       // 只有守护德有
    /* 扛旗不禁用旅行形态（形态流转 2026-12-06）：熊T扛旗甩开追兵就切
       旅行形态长途巡航，是战歌扛旗之王的原版行为。被贴脸由下面的
       foeNearby(TRAVEL_SAFE_R) 和接战检查兜住 —— 敌人一近身自动退回
       熊形态。旗手限速（baseEff 封顶近战速）仍在，坐骑照旧禁扛旗，
       +40% 是熊德独占的乘区特权（85→118，远低于坐骑/机动裸奔）。 */
    if (u.engaged > 0 || this.t - u.lastFightT < TRAVEL_DELAY) return false;
    if (u.castKind || u.state === 'capture' || this.t < u.foodT) return false;
    if (this.foeNearby(u, TRAVEL_SAFE_R)) return false;
    return true;
  },

  /* 视野内正在开旗的敌人。
     普通职业 210 坐标（约 70 码）内算「看得见」；盗贼索敌本来就远，
     给到 260。开旗手站在旗圈里不隐身（开旗当场现形），所以只要过滤
     掉「还没被自己察觉的潜行者」即可。 */
  flagOpenerNear(u) {
    const R = this.stealthOf(u) ? 260 : 210;
    let best = null, bd = 1e9;
    for (const n of this.nodes) {
      if (!n.capBy) continue;
      if (n.capSide === u.side) continue;
      const o = this.unitById(n.capBy);
      if (!o || o.dead || o.side === u.side) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d <= R && d < bd && !this.isHidden(o, u) && this.canHit(u, o)) { bd = d; best = o; }
    }
    return best;
  },

  /* 视野里正在读条的敌人。
     守点视野只负责拉警报求援，但守军自己也该冲上去打断：
     常规索敌按「岗位/贴脸」过滤，站桩读条的法系正好两头不沾，
     于是守军站在圈里眼看敌人读条却不上前。半径与守点视野对齐。 */
  casterNear(u) {
    // 潜行者只顺手打断身边的读条：半径给太大会把它从偷点/绕后路上钓走
    const R = this.stealthOf(u) ? 150 : 210;
    const n = this.nodes[u.task] || this.nodes[NODE_BS];
    let best = null, bd = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (!o.castKind) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d > R || d >= bd) continue;
      const dn = Math.hypot(o.x - n.x, o.y - n.y);
      if (dn > n.r + R + 40 || this.isHidden(o, u) || !this.canHit(u, o)) continue;
      bd = d;
      best = o;
    }
    return best;
  },

  /* 找敌人：只打「跟我任务有关」的，路上不随便停下 */
  pickEnemy(u) {
    const role = ROLES[u.role];
    const n = this.nodes[u.task] || this.nodes[NODE_BS];
    const tr = TRAITS[u.trait];

    /* 被嘲讽：这几秒强制打嘲讽自己的人，后面所有判断都让路。
       只写一句 o.tgt = u 是不够的 —— 下一帧就会被「保持旧目标」
       的距离条件换回去，远程尤其明显，嘲讽等于白放。 */
    if (this.t < (u.tauntT || 0)) {
      const by = this.unitById(u.tauntBy);
      if (by && !by.dead && Math.hypot(by.x - u.x, by.y - u.y) < 420) return by;
    }

    /* 站在要开的旗圈里、性格是「顶着开 / 先驱逐」的人，眼睛只盯圈内：
       圈里的人赶出去（或顶着挨）就回去接着开，绝不追出圈外。
       追杀型不受这个限制 —— 谁动手就追谁。 */
    let ringR = 0;
    if ((tr.cap || 'drive') !== 'chase' && n.owner !== u.side
        && Math.hypot(u.x - n.x, u.y - n.y) <= n.r * 0.95 && this.canCapture(u, n)) {
      ringR = n.r + 14;
    }

    /* 守点铁律：敌人进旗圈，第一优先级是冲脸打断开旗，不是追着人打。
       守军被引走一次，旗就没了 —— 所以这里不看能不能打到、也不看距离
       （追出去的上限由 chase 里的缰绳管），只认「谁在开我的旗」。 */
    if (n.owner === u.side && u.task === n.i && NODE_DEF[n.id]) {
      let ic = null, icd = 1e9;
      for (const o of this.units) {
        if (o.dead || o.side === u.side) continue;
        if (o.capNode !== n || this.isHidden(o, u)) continue;
        const d = Math.hypot(o.x - u.x, o.y - u.y);
        if (d < icd) { icd = d; ic = o; }
      }
      if (ic) return ic;
    }

    // 我要守的点正被人开旗 —— 放下手里的事也得冲过去打断。
    // 但潜行偷点看不见，远处的人不会凭空收到「旗被开了」的消息。
    if (n.capSide && n.capSide !== u.side && n.capBy) {
      const cu = this.unitById(n.capBy);
      if (cu && !cu.dead && this.canHit(u, cu) && Math.hypot(cu.x - u.x, cu.y - u.y) < 320) return cu;
    }

    /* 视野里有人在开旗（不管是哪个点），先打他。
       打断一次进度掉一半多，比在原地多砍两下前排有价值得多；
       以前只认「自己任务点的那面旗」，所以路过看到别人开旗基本不理会。 */
    const opener = ringR ? null : this.flagOpenerNear(u);
    if (opener) return opener;

    /* 守点视野看到敌人站桩读条：自己去打断，别光拉警报等队友。
       眼前已经有贴脸敌人时先还手，免得被远处的读条钓走岗位。 */
    if (!ringR) {
      const caster = this.casterNear(u);
      if (caster) {
        const closeFoe = this.foeNearby(u, u.range + 16);
        if (!closeFoe || closeFoe === caster) return caster;
      }
    }

    // 刚被谁射了：守旗的人不能等着被风筝死，得还手打回去。
    // 盗贼例外——只对贴脸的挑衅还手，别被前排一路牵着走，忘了后排。
    // 修改点：刚被硬规则放手的目标（超出追击上限）这几秒不接回来，
    // 否则「放弃追击 → 记仇再锁」等于追击上限白设。
    if (this.t < u.revengeT) {
      const av = this.unitById(u.lastHitId);
      if (av && !av.dead && !(this.t < (u.dropT || 0) && u.dropId === av.id)
          && !this.isHidden(av, u) && this.canHit(u, av)) {
        const d = Math.hypot(av.x - u.x, av.y - u.y);
        const dn = Math.hypot(av.x - n.x, av.y - n.y);
        // 追出去可以，但不能被一路引到地图另一头，把自己点位丢了
        // 修「开旗人被圈外射手点着却永远不还手」：仇恨目标允许追到
        // 旗圈外一小段（ringR+55），否则站在圈里无限复读读条
        if (d < (this.stealthOf(u) ? 110 : 380) && dn < 380
            && (!ringR || dn <= ringR + 55)) return av;   // 守旗时只回手圈内的挑衅
      }
    }

    /* 坐着吃喝的人 = 白给的靶子：只要看得见、离得近，路过也得顺手打。
       不能走下面那套「按岗位/据点距离过滤」的索敌 —— 吃喝的人多半不在
       我任务点附近，按那套算就会被当成「跟我无关」直接放过去。 */
    let duck = null, dd = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (this.t >= o.foodT) continue;   // 只在真坐下的那 6 秒窗口内
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d <= 100 && d < dd && !this.isHidden(o, u) && this.canHit(u, o)) { dd = d; duck = o; }
    }
    if (duck) return duck;

    /* 修改点（硬安全规则·视野交战）：赶路/守位途中撞见敌人不许擦肩而过。
       先扫视野，再区分两种情况：
       · 少量落单敌人（视野内 <BLOB_SIZE 个）→ 交战判定：追杀意愿由
         chase 权重决定接敌距离，接了就打，防「路过不打」；
       · 敌方大团（视野内聚够 BLOB_SIZE 个）→ 不强行接团：记下团心，
         本帧不接战，移动层会绕开，喝水判定也会把它当热点。
       潜行中的例外：潜行是在执行偷点任务（紧急指挥任务），不打、
       也不现身交战，保持原路线。正在开旗圈里（ringR）的也不走这条，
       那里有圈内的既定规则。 */
    if (!ringR && !this.stealthOf(u)) {
      const vis = this.visionFoes(u, VISION_R);
      if (vis.length) {
        const blob = this.enemyBlob(vis, BLOB_SIZE, BLOB_R);
        if (blob) {
          u.blob = { x: blob.x, y: blob.y, t: this.t + 2 };   // 移动/喝水层共用
        } else {
          const engageR = Math.max(u.range + 60, 110 + 70 * tr.chase);
          let near = null, nd = 1e9;
          for (const o of vis) {
            const d = dist(o.x, o.y, u.x, u.y);
            if (d < nd) { nd = d; near = o; }
          }
          if (near && nd <= engageR && !(this.t < (u.dropT || 0) && u.dropId === near.id)) {
            return near;   // 落单敌人在接敌距离内：交战，禁止无视
          }
        }
      }
    }

    /* 补刀优先：能几下收掉的人，先收掉再去后排。
       残血近战、被集火的治疗、正在往后退的远程都算。
       这条不按职业权重打分 —— 一个人头等于对面躺 5 秒，
       比在满血治疗身上多砍两刀值钱，也是「路上遇到残血」该有的反应。 */
    if (this.stealthOf(u)) {
      const prey = this.pickPrey(u, n, 150, 300);
      if (prey) return prey;
    }

    /* 武器战「强行转打奶」（Playbook 规则 2 加强版）：接战后若敌方治疗
       存活且在猎杀半径内，直接把目标压成治疗——即使它超近战射程，
       AI 会朝它走过去；够得着的瞬间评分块的 -90 自然接管，冲锋可达时
       切奶冲锋兜底。SPEC_AI.warrior.huntHeal 是预留接口：后续集火
       优先级（focusTarget）从这条注入转火目标，无需再改 pickEnemy。 */
    if (u.cls === 'warrior' && SPEC_AI.warrior && SPEC_AI.warrior.huntHeal
        && this.t < (u.lastFightT || 0) + 6) {
      const hr = SPEC_AI.warrior.huntHeal.radius || 150;
      let healT = null, healD = 1e9;
      for (const o of this.units) {
        if (o.dead || o.side === u.side) continue;
        if (this.t < (o.feignT || 0) || this.isHidden(o, u)) continue;
        const oc = CLASSES[o.cls] || CLASSES.warrior;
        if (!oc.skills || !oc.skills.heal) continue;
        const od = Math.hypot(o.x - u.x, o.y - u.y);
        if (od > hr || od >= healD) continue;
        healT = o; healD = od;
      }
      if (healT) return healT;
    }

    /* 盗贼不恋战前排：目标是个没治疗能力的近战，就每帧重新挑，
       好让他一看到后排的治疗/远程就换过去。 */
    let huntBack = false;
    if (u.tgt && !u.tgt.dead) {
      const tc = CLASSES[u.tgt.cls] || {};
      huntBack = !!this.stealthOf(u) && u.tgt.role === 'melee'
        && !(tc.skills && tc.skills.heal);
    }
    if (!huntBack && u.tgt && !u.tgt.dead && this.t >= (u.tgt.feignT || 0)
        && !(this.t < (u.dropT || 0) && u.dropId === u.tgt.id)   // 修改点：刚放手的目标不回接
        && !this.isHidden(u.tgt, u) && this.canHit(u, u.tgt)) {
      const d = Math.hypot(u.tgt.x - u.x, u.tgt.y - u.y);
      // 别被风筝一路引到地图边上，把岗位丢了；但正在点射我的人要追到
      const dn = Math.hypot(u.tgt.x - n.x, u.tgt.y - n.y);
      const shooter = this.t < u.revengeT && u.tgt.id === u.lastHitId;
      if (ringR && dn > ringR) return null;      // 目标跑出圈了：放下，回去开旗
      if (d < Math.max(u.range + 42, 96) && dn < (shooter ? 380 : 300)) return u.tgt;
    }

    /* 盗贼的索敌半径比别人大：他要绕开前排去咬后排的治疗/远程，
       只盯身前 118 的话永远只能跟前排对砍。 */
    const reach = role.key === 'ranged' ? u.range + 40
      : this.stealthOf(u) ? 235
      : role.range + 26;
    const chaseR = 46 + 44 * tr.chase;

    let best = null, bd = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      if (this.t < (o.feignT || 0)) continue;   // 假死期间没人锁得了他
      if (this.t < (u.dropT || 0) && o.id === u.dropId) continue;   // 修改点：刚放手的目标不回接
      if (ringR && Math.hypot(o.x - n.x, o.y - n.y) > ringR) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      const capN = this.capNodeOf(o);       // 正在开旗的人：放宽距离，评分大幅加分
      if (d > reach + (capN ? 90 : 60)) continue;

      const dn = Math.hypot(o.x - n.x, o.y - n.y);
      const atPost = dn <= n.r + 40;
      const close = d <= chaseR;

      if (dn > 300 && !capN) continue;   // 追出据点太远就没必要了
      if (!atPost && !close && !capN) continue;
      if (!atPost && d > reach && !capN) continue;
      if (this.isHidden(o, u) || !this.canHit(u, o)) continue;

      const hpR = o.hp / o.maxHp;
      let score = d - (hpR < 0.4 ? 30 : 0);   // 普通职业保持原样，不折腾
      if (capN) score -= 150;   // 开旗手压过治疗和残血
      /* 盗贼的活儿是切后排：治疗最优先，其次远程，正面肉盾往后放。
         只按「谁近打谁」的话，贼一出门就跟战士对砍，完全不像刺客。
         另外他的残血偏好是连续的——35% 和 5% 不该是一个价，
         越接近死越值钱，这样才会顺手把眼前的人收掉再去后排。 */
      if (this.stealthOf(u)) {
        const oc = CLASSES[o.cls] || CLASSES.warrior;
        if (oc.skills && oc.skills.heal) score -= 85;
        else if (o.role === 'ranged') score -= 60;
        else if (o.role === 'melee') score += 18;
        if (hpR < 0.5) score -= 45 * Math.pow((0.5 - hpR) / 0.5, 1.2);
      }
      /* 武器战 Playbook（样板间最佳打法规则 2/4/8 + 移动纪律·目标粘性）：
         优先级 = 治疗 > 远程 DPS > 近战 DPS > 坦克（样板间拍板顺序）；
         斩杀窗口（≤35%）内专注收割 —— 命中返怒、击杀冲锋+回血都在这条线上；
         目标粘性：保持当前目标吃满摧枯拉朽层数（例外由续档/斩杀/减速转火承担）；
         被减速且远程贴不到时转火近身目标（移动纪律·被减速 3s 转火）。 */
      if (u.cls === 'warrior') {
        const oc = CLASSES[o.cls] || CLASSES.warrior;
        const isTank = o.role === 'melee' && oc.stat && oc.stat.hp >= 1.15;
        if (oc.skills && oc.skills.heal) score -= 90;
        else if (isTank) score += 25;
        else if (o.role === 'ranged') score -= 30;
        else score += 10;
        if (hpR <= 0.35) score -= 70;
        if (u.tgt === o) score -= 30;
        if ((this.t < (u.slowT || 0) || this.t < (u.rootT || 0)) && o.role === 'ranged' && d > u.range + 16)
          score += 45;
      }
      if (score < bd) { bd = score; best = o; }
    }
    return best;
  },

  /* 补刀名单：几秒内打得死、且人就在附近（离自己点位也不远）的敌人。
     血线用绝对值和比例双闸——只看比例会把满血脆皮也算进来，
     只看绝对值又会盯着一个血厚的前排磨。 */
  pickPrey(u, n, r, dnMax) {
    const killHp = u.atk * 2.6;          // 约 3 秒的输出量
    const ok = (o) => {
      if (!o || o.dead || o.side === u.side) return false;
      if (o.hp > killHp) return false;
      if (o.hp / o.maxHp > 0.45) return false;
      if (Math.hypot(o.x - u.x, o.y - u.y) > r) return false;
      if (Math.hypot(o.x - n.x, o.y - n.y) > dnMax) return false;
      return !this.isHidden(o, u) && this.canHit(u, o);
    };
    if (ok(u.tgt)) return u.tgt;         // 已经咬着就别换，免得来回横跳
    let best = null, bd = 1e9;
    for (const o of this.units) {
      if (!ok(o)) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  },

  nearFlag(u) {
    for (const n of this.nodes) {
      if (dist(u.x, u.y, n.x, n.y) <= n.r + 60) return true;
    }
    return false;
  },

  /* 选技能：大招 CD 好了就放，否则轮转无 CD 攻击替代普攻 */
  /* 月神铠甲（平衡德）：护甲窗口内「受到的」减速时长、击退距离减半。
     所有施加减速/击退的点都过这两个函数，以后别的减控被动也能复用。 */
  ccDur(u, dur) { let d = (u && this.t < (u.moonArmorT || 0)) ? dur * 0.5 : dur; if (u && u.slowRes) d *= u.slowRes; return d; },
  ccDist(u, d) { return (u && this.t < (u.moonArmorT || 0)) ? d * 0.5 : d; },

  /* 击退落差判定（台风/雷霆风暴共用）：目标 o 被从施法者 u 沿 o-u 方向推开 kn。
     只有「起点在高处(台地 h=1)、落点落到低处(平地/矿坑)」才构成落差摔伤。
     落水不摔（有 splash 分支处理）、坡道' r '不算、滑翔职业由 dropDown 自己免疫。
     返回 true 表示这一推真把人推下了台，调用方据此调 dropDown 结算。 */
  /* 职业定位标签（只算一次，缓存到单位上）。
     指挥官以前只看性格，于是出现「奶妈单枪匹马去偷矿洞、刺杀贼钉在自家旗下
     看旗、潜行贼混进铁匠铺正面团」这种错配。这里按技能表反推每个职业适合
     干什么，再按岗位类型给适配分。 */
  classTags(u) {
    if (u._classTags) return u._classTags;
    const c = CLASSES[u.cls] || {};
    const sk = c.skills || {};
    const hp = (c.stat && c.stat.hp) || 1;
    const atk = (c.stat && c.stat.atk) || 1;
    const list = [].concat(sk.attacks || [], sk.burst || [], sk.tactical || [],
      sk.support || [], sk.mobility || [], sk.survival || []).filter(Boolean);
    const tank = hp >= 1.08 && atk <= 0.92;
    const stealth = !!c.stealth;
    /* 单走型潜行（敏锐贼 / 野德）：有「潜行先手」被动，纯为偷点而生。
       刺杀贼同样是贼 —— 阿拉希的潜行游击队就是「贼+德」标配，
       两个贼专精都要承担偷点，只是单走型更纯粹。 */
    const lone = stealth && (c.passive || []).some(p => p.key === 'opening');
    const t = {
      tank,
      heal: !!sk.heal,
      stealth,
      lone,
      /* 雷达职业（猎人鹰眼）：守点的本质是岗哨 —— 报警、拖时间、打断开旗，
         视野加成让警报拉得更早，是最经典的守点职业。 */
      scout: (c.passive || []).some(p => p.key === 'vision'),
      /* 群体缠绕占 mobility 槽但不是位移 —— 分岗别把奶德当机动位派去偷点 */
      mobile: c.role === 'scout' || (!!sk.mobility && sk.mobility.kind !== 'rootaoe'),
      aoe: list.filter(x => x.aoe || (x.targets || 0) > 2).length >= 2,
      caster: c.role === 'ranged',
      duel: (c.role === 'melee' || c.role === 'scout') && atk >= 1.0 && !tank,
      dot: list.filter(x => x.dot).length >= 2,
    };
    return (u._classTags = t);
  },

  quickAttack(u, target, skill) {
    return Boolean(skill && ((skill.hotStreak && this.t < u.hotStreakT && u.hotStreakTgt === target?.id && u.hotStreakDeaths === target.deaths)
      || (skill.immolateBonus && this.t < (u.backdraftT || 0))));
  },

  prepareAttack(u, target, skill) {
    if (!this.quickAttack(u, target, skill)) return skill;
    if (skill.hotStreak) u.hotStreakT = u.hotStreakHits = 0;
    if (skill.immolateBonus) u.backdraftT = 0;
    return { ...skill, cast: 0 };
  },

  /* 冰法漂移风筝（combat='control' 签名）：撤退中不停车甩瞬发攻击
     （冰枪术）。读条技能仍要站桩——拉开距离就是为了下一发寒冰箭。
     其他远程（无 control 标）行为完全不变。 */
  driftBlast(u, tgt) {
    if ((SPEC_AI[u.cls] || {}).combat !== 'control' || !tgt || tgt.dead) return;
    if (u.cd > 0 || this.distanceBetween(u, tgt) > u.range || !this.canHit(u, tgt)) return;
    const lance = ((CLASSES[u.cls].skills || {}).attacks || []).find(a => !a.cast);
    if (!lance) return;
    this.shoot(u, tgt, { s: lance });
  },

  specRoleFit(unit, job) {
    const roles = SPEC_AI[unit.cls]?.[this.battlefield];
    if (!roles || unit.npc) return 0;
    const rank = roles.indexOf(job);
    const fit = rank < 0 ? 0 : roles.length - rank;
    const trait = TRAITS[unit.trait] || TRAITS.steady;
    const tendency = job === 'defend' || job === 'guard' ? trait.hold
      : job === 'reinforce' || job === 'intercept' ? trait.recall
      : job === 'flank' || job === 'logistics' ? trait.sneak + 0.5 * trait.kite
      : trait.push;
    return fit + (tendency - 1) * 0.3;
  },

  /* ---- 击杀顺序表 / 集火系统 ----
     killTier：治疗 > 远程 > 近战 > 坦克（data.js 显式表，坦克不靠 stat 推断）。
     markEngagement：冲锋/拉拽成功时记录接战标记（8 秒窗口，集火候选池）。
     focusTargetOf：按顺序表从候选池里选集火目标——同档取最新；
     这就是指挥官集火指令的目标选择逻辑，单位消费时也读同一个结果。 */
  killTier(u) { return killTierOf(u.cls, u.role); },

  markEngagement(u, tgt, kind) {
    if (!tgt || tgt.dead || tgt.side === u.side) return;
    this.focusMarks.push({ side: u.side, id: tgt.id, t: this.t, kind,
      tier: KILL_ORDER.indexOf(killTierOf(tgt.cls, tgt.role)) });
    if (this.focusMarks.length > 40) this.focusMarks.shift();
  },

  focusTargetOf(side) {
    let best = null, bestTier = 99, bestT = -1;
    for (const m of this.focusMarks) {
      if (m.side !== side || this.t - m.t > 8) continue;
      const u = this.unitById(m.id);
      if (!u || u.dead) continue;
      if (m.tier < bestTier || (m.tier === bestTier && m.t > bestT)) {
        best = u; bestTier = m.tier; bestT = m.t;
      }
    }
    return best;
  },

  /* 击杀顺序表统一打分（canyon/arathi 两张图共用）：
     distance + 档位惩罚 − 补刀 − 集火 − 专精口味。 */
  targetScore(u, target, distance, focus) {
    const hpR = target.hp / target.maxHp;
    return distance + KILL_TIER_PENALTY[this.killTier(target)]
      - (hpR < 0.2 ? FINISH_BONUS : 0)
      - (target === focus ? FOCUS_BONUS : 0)
      - this.specTargetBonus(u, target);
  },

  specTargetBonus(unit, target) {
    const combat = SPEC_AI[unit.cls]?.combat;
    if (!combat || unit.npc) return 0;
    const trait = TRAITS[unit.trait] || TRAITS.steady;
    const hp = target.hp / target.maxHp;
    const active = target === unit.tgt ? 6 + trait.hold * 3 : 0;
    const combo = unit.attackCombo;
    const followUp = combo?.target === target && combo.deaths === target.deaths && combo.until > this.t ? 13 : 0;
    if (combat === 'mortalStrike') {
      const receivingHeals = target.hots?.some(hot => hot.until > this.t) || target.castKind === 'heal';
      return active * 1.4 + followUp + (receivingHeals || this.isHealer(target) ? 14 : 0);
    }
    if (combat === 'backline') return followUp + (this.isHealer(target) ? 16 : target.role === 'ranged' ? 10 : 0);
    if (combat === 'finish') return followUp + Math.max(0, 0.6 - hp) * (30 + trait.chase * 12);
    if (combat === 'peel' || combat === 'control') {
      const ally = target.tgt;
      const needsHelp = ally && ally !== unit && ally.side === unit.side && !ally.dead
        && (ally.hp / ally.maxHp < 0.6 || this.isHealer(ally) || this.carriesObjective(ally));
      const slowed = combat === 'control' && (target.slowT > this.t || target.rootT > this.t);
      return active * 0.5 + (needsHelp ? 16 + 4 * trait.recall : 0) + (slowed ? 7 : 0);
    }
    if (combat === 'spread') return active;
    const inSequence = unit.formStep > 0 && unit.formTgt === target.id;
    const inStreak = unit.hotStreakTgt === target.id && unit.hotStreakDeaths === target.deaths
      && (unit.hotStreakHits > 0 || unit.hotStreakT > this.t);
    return active + followUp + (inSequence || inStreak ? 12 : 0);
  },

  mayRedirectAttack(unit, primary) {
    return primary && !unit.npc && !unit.capNode && !primary.capNode
      && !this.carriesObjective(unit) && !this.carriesObjective(primary)
      && !(unit.tauntT > this.t && unit.tauntBy === primary.id)
      && this.battlefieldAllowsAlternateTarget(unit, primary, primary);
  },

  pendingDot(target, from, name) {
    return this.shots.some(shot => !shot.done && shot.tgt === target && shot.from === from && shot.skill?.name === name);
  },

  chooseDotSpread(unit, primary, ready, [first, second]) {
    if (!this.mayRedirectAttack(unit, primary) || ready.some(skill => skill.cost && !skill.dotPriority)) return;
    const setup = ready.find(skill => skill.name === first);
    const follow = ready.find(skill => skill.name === second);
    if (!setup && !follow) return;

    const trait = TRAITS[unit.trait] || TRAITS.steady;
    const limit = trait.hold >= TRAITS.steady.hold ? 2 : 3;
    const spreadRange = 40 + trait.kite * 58;
    const covered = (target, name) => this.hasOwnDot(target, unit, name) || this.pendingDot(target, unit, name);
    let count = Number(covered(primary, first));
    let newTarget = null, newGap = Infinity;
    let followTarget = null, followGap = Infinity;
    for (const other of this.units) {
      if (other === primary || other.side === unit.side || other.dead || other.hp < other.maxHp * 0.25
          || this.t < other.feignT || this.t < other.blindT || this.t < other.immuneT) continue;
      const gap = Math.hypot(other.x - unit.x, other.y - unit.y);
      if (gap > unit.range || Math.hypot(other.x - primary.x, other.y - primary.y) > spreadRange
          || this.isHidden(other, unit) || !this.canHit(unit, other)
          || !this.battlefieldAllowsAlternateTarget(unit, primary, other)) continue;

      if (covered(other, first)) {
        count++;
        if (follow && gap < followGap && !covered(other, second)) {
          followTarget = other;
          followGap = gap;
        }
      } else if (gap < newGap) {
        newTarget = other;
        newGap = gap;
      }
    }
    if (setup && newTarget && count < limit) return { s: setup, target: newTarget, burst: false };
    if (followTarget) return { s: follow, target: followTarget, burst: false };
  },

  chooseSkill(u, t) {
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    const sk = cls.skills;
    if (!sk) return { s: null, burst: false };
    const profile = !u.npc && SPEC_AI[u.cls];
    if (profile?.combat === 'mortalStrike' && t) {
      const mortalStrike = sk.attacks.find(skill => skill.healCut);
      /* 突然死亡亮着时致死打击免耗怒 —— 不再卡怒气门槛，直接打出去 */
      if ((u.sdArmed || u.rage >= mortalStrike.cost) && (u.atkCd[mortalStrike.name] || 0) <= this.t
          && (t.healCutT <= this.t + 1 || t.healCutMul > mortalStrike.healCut)) {
        return { s: mortalStrike, burst: false };
      }
    }
    if (sk.burst && this.t >= u.burstCd) {
      const b = sk.burst;
      let ok = u.rage >= (b.cost || b.aiResource || 0)
        && (!b.needsPet || this.canCommandPet(u))
        && (!b.soulburn || sk.attacks.every(a => this.hasOwnDot(t, u, a.name))
          || (b.soulHarvest && t && !t.dead && t.hp / t.maxHp < 0.35
            && sk.attacks.some(a => this.hasOwnDot(t, u, a.name))))
        && (!b.consumeImmolate || this.hasOwnDot(t, u, '献祭'))
        && (!b.selfHeal || u.hp < u.maxHp * 0.80);
      if (ok && b.hotStreak && !this.quickAttack(u, t, b)) ok = false;
      if (ok && b.kind === 'penance') ok = !!t && !t.dead && this.distanceBetween(u, t) <= 20 * YARD;
      /* 冰川尖刺（碎裂爆发）：2 秒读条要落在定身窗口里才吃碎裂加成，
         没控住就等窗口；残血斩杀线以上不硬读。 */
      if (ok && b.shatter && t && !t.dead) {
        if (!(t.rootT > this.t + (b.cast || 2)) && t.hp / t.maxHp > 0.35) ok = false;
      }
      /* 亡骸军团（邪DK）：开在人堆中央、开在病圈里——带病 ≥2 或圈里 ≥4 敌才开；
         病圈没铺出来就先引爆一发传病再开（Playbook 第一纪律的 AI 落点）。 */
      if (ok && b.scourge) {
        let near = 0, diseased = 0;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          if (this.distanceBetween(o, t || u) <= (b.radius || 120)) near++;
          if (this.hasDisease(o)) diseased++;
        }
        ok = !!t && !t.dead && (diseased >= 2 || near >= 4);
      }
      /* 百发百中（射击猎）：评级集火窗口——目标带猎人印记（信号灯亮了）
         或正面团战（≥3 敌接战）才开；单挑放空窗浪费 30s CD。 */
      if (ok && b.trueshot) {
        let near = 0;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          if (this.distanceBetween(o, t || u) <= 16 * YARD) near++;
        }
        ok = !!t && !t.dead && (this.t < (t.markT || 0) || near >= 3);
      }
      if (ok && b.aoe >= 80) {
        let near = 0;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          if (this.distanceBetween(o, t) <= b.aoe) near++;
        }
        ok = near >= 2 || (b.breakCap && this.nearFlag(t));
      }
      /* 剑刃风暴三时机（原版 Wiki 战术）：①被减速/定身时开 —— 解控追杀，
         这是它作为「免控形态技」的核心用法；②8 码内有敌方治疗 —— 引导期间
         持续压制奶量（武器战的减疗压制打法）；③半径内扎堆 ≥2 人 —— AoE 收割。
         三个都不满足就别浪费 30s CD。 */
      if (ok && b.storm) {
        const snared = this.t < (u.slowT || 0) || this.t < (u.rootT || 0);
        let near = 0, healerNear = false;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          if (dist(o.x, o.y, u.x, u.y) <= b.radius) {
            near++;
            if ((CLASSES[o.cls] || {}).role === 'healer') healerNear = true;
          }
        }
        const tgtClose = t && !t.dead && dist(t.x, t.y, u.x, u.y) <= b.radius;
        ok = !this.carriesObjective(u) && ((snared && tgtClose) || healerNear || near >= 2);
      }
      /* 性格挂钩（平衡德·星辰坠落）：防守型（稳重/死忠/死守）不裸开 ——
         等主目标周围扎堆 ≥2 人、或正在守点/抢旗时才开；进攻型（勇猛/游击/
         猎手）CD 好就开，抢节奏。只作用于鸟德这一个爆发点，不动性格系统。 */
      if (ok && u.cls === 'bdruid' && HOLDY.indexOf(u.trait) >= 0) {
        let near = 0;
        if (t) for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          if (this.distanceBetween(o, t) <= (b.r || 150)) near++;
        }
        if (near < 2 && !this.nearFlag(t)) ok = false;
      }
      if (ok) {
        u.burstCd = this.t + b.cd;
        return { s: b, burst: true };
      }
    }
    const list = sk.attacks || [];
    if (!list.length) return { s: null, burst: false };
    /* 中距缠斗（惩戒骑）：目标在贴身圈外但远程键够得着 → 直接放远程键，
       不傻跑贴脸；远程键全在 CD 时落到常规轮转（继续走近）。 */
    if (t && !t.dead) {
      const d0 = Math.hypot(t.x - u.x, t.y - u.y);
      const baseR = ROLES[u.role].range * 0.9;
      if (d0 > baseR) {
        const ranged = list.filter(a => a.range && d0 <= a.range
          && (u.atkCd[a.name] || 0) <= this.t && (!a.cost || (u.rage || 0) >= a.cost)
          && (!a.gain || (u.rage || 0) < 3));
        if (ranged.length) {
          const s = ranged[(u.atkIdx || 0) % ranged.length];
          u.atkIdx = (u.atkIdx || 0) + 1;
          return { s, burst: false };
        }
      }
    }
    /* 踏风拳谱：按 form.step 声明的顺序出招，顺序本身决定伤害。
       断谱三条件：换了目标、超过 gap 秒没接上、正被控。断谱就归零重打，
       同时把 formHits 清零 —— 连招层数要靠「连续按序命中同一目标」重新攒。
       气不够时旭日打不出来，退回攒气招，但拳谱进度保留（不是断谱）。 */
    if (sk.form) {
      const order = sk.form.order || [];
      let broken = false;
      /* 换目标永远断谱（层数绑定「连续打同一人」），哪怕刚好打完一轮、
         formStep 已经归零 —— 否则转火一轮不断层，拳谱就白设计了。 */
      if (u.formTgt && (!t || t.id !== u.formTgt)) broken = true;
      else if (u.formStep > 0) {
        if (this.t - u.formT > (sk.form.gap || 2)) broken = true;
        else if (this.t < u.ccT) broken = true;
      }
      if (broken) { u.formStep = 0; u.formHits = 0; u.formBonus = 0; }
      let idx = u.formStep % list.length;
      let s = list[idx];
      /* 耗气招气不够：退到上一式攒气。不能退到「第一式」，
         否则从旭日退回来时会平白吃掉一次猛虎掌的进度。 */
      if (s.cost && u.rage < s.cost) {
        idx = Math.max(0, idx - 1);
        s = list[idx];
      }
      const chained = idx === list.length - 1 && !broken && this.t - u.formT <= (sk.form.gap || 2);
      u.formStep = (idx + 1) % list.length;
      u.formTgt = t ? t.id : 0;
      u.formT = this.t;
      return { s, burst: false, formChained: chained, formBroken: broken, formLast: idx === list.length - 1 };
    }
    const fury = this.t < (u.frenzyT || 0);
    const costOf = skill => fury && skill.petBite ? 0 : skill.cost || 0;
    /* 凋零缠绕（邪DK）rangeOnly：目标在近战圈内时不进候选——贴脸让位普攻
       （移动纪律：空窗贴脸平砍，不站桩丢暗影弹）。 */
    const d0m = t && !t.dead ? Math.hypot(t.x - u.x, t.y - u.y) : 1e9;
    const ready = list.filter(a => u.rage >= costOf(a) && this.t >= (u.atkCd[a.name] || 0)
      && (!a.needsPet || this.canCommandPet(u))
      && (!a.rangeOnly || d0m > ROLES[u.role].range * 0.9));
    if (!ready.length) return { s: null, burst: false };
    const combo = u.attackCombo;
    const followUp = ready.find(a => this.quickAttack(u, t, a) ||
      (combo?.skill === a.name && combo.target === t && combo.deaths === t.deaths && combo.until > this.t) ||
      (a.iceLance && this.t < u.fingerT));
    if (followUp) return { s: followUp, burst: false };

    const missingDot = ready.find(a => a.dotPriority && t && !this.hasOwnDot(t, u, a.name)
      && (!profile?.spread || !this.pendingDot(t, u, a.name)));
    if (missingDot) {
      // 等远程命中再重判，避免弹丸尚在飞行时重复起手。
      if (!profile?.spread && !missingDot.cd && (missingDot.cast || u.role === 'ranged')) u.atkCd[missingDot.name] = this.t + 1;
      return { s: missingDot, burst: false };
    }
    if (profile?.spread) {
      const spread = this.chooseDotSpread(u, t, ready, profile.spread);
      if (spread) return spread;
    }
    const specialty = ready.find(a =>
      (a.heatFinisher && u.hotStreakHits > 0 && u.hotStreakTgt === t?.id && u.hotStreakDeaths === t.deaths) ||
      (a.petHaste && u.pet && u.pet.state !== 'dead' && this.t >= (u.pet.hasteUntil || 0)) ||
      (a.dotBonusName && !a.cost && this.hasOwnDot(t, u, a.dotBonusName)) ||
      /* 多重射击（射击猎）：守点弹幕——目标 12 码圈里挤了 ≥2 敌才优先
         cleave；重炮（瞄准）够得着时让位单发高伤，弹幕是重炮间歇的填充。 */
      (a.multiCleave && this.foesNear(t, a.aoe) >= 2
        && (u.rage < 35 || (u.atkCd['瞄准射击'] || 0) > this.t || (CLASSES[u.cls].skills.attacks || []).every(x => x.name !== '瞄准射击'))) ||
      (a.charge && this.t < u.burstT));
    if (specialty) return { s: specialty, burst: false };

    if (sk.resource) {
      /* 眼棱要 50 怒，刃舞 30 怒：没有保留线的话，一攒到 30 就被刃舞花掉，
         爆发整场都开不出来。爆发 CD 快好（或已经好了）时，普通耗怒招
         不能把怒气压到爆发阈值以下，让位给攒怒填充招。 */
      const reserve = sk.burst?.cost && !sk.burst.aoe && this.t >= (u.burstCd || 0) - 3
        ? sk.burst.cost : 0;
      /* 兽王猎两处特化（都是「技能能不能放」的前置判断，不是新分支）：
         ①杀戮命令需要宠物活着 —— 宠物阵亡期间这个技能直接不能用；
         ②狂野怒火窗口内杀戮命令免消耗 —— 消耗视为 0，和攒资源招并列。 */
      let spend = null;
      for (const a of ready) {
        /* aiReserve：次要耗资源技的保留线（射击猎多重让位瞄准重炮）——
           资源不够越过保留线就先攒，别被便宜的 spend 吸干。 */
        if (!a.cost || a.dotPriority || u.rage - costOf(a) < Math.max(reserve, a.aiReserve || 0)) continue;
        /* 湮疮一击（邪DK）woundGate：疮口 ≥4 层才爆（铺→铺→爆节奏）；
           目标将死（<35%）时 ≥2 层就爆——残层不浪费，也不为凑层憋能。 */
        if (a.woundGate && this.woundStacksOf(u, t) < (t && t.hp / t.maxHp < 0.35 ? 2 : 4)) continue;
        if (!spend || a.cost > spend.cost) spend = a;
      }
      if (spend) {
        /* 贴堆引爆（邪DK第一纪律的 AI 落点）：够得着的带疮目标里，
           挑汁液圈内邻居最多的那个引爆——伤害+传染双收；
           就地换目标起手（pick.target），疮口留在旧目标身上 12s 不清。 */
        if (spend.woundGate) {
          const bt = this.woundBurstTarget(u, spend);
          if (bt && bt !== t) return { s: spend, burst: false, target: bt };
        }
        return { s: spend, burst: false };
      }
      /* 填充技的选择：带 aoe 的那条在圈里挤了两个人以上时优先，
         否则挑攒得最多的。坦克靠这一条才会在混战里改成雷霆一击 ——
         只按 gain 排序的话，雷霆一击永远排在盾牌猛击后面，一次都不会用。 */
      /* 眼镜蛇射击 nearAvoid：被近战贴脸时不再无脑攒资源，让位给后撤/控制；
         但仍保留在列表里 —— 周围没别的攒气招时不能把自己饿死。 */
      const faceNear = t && this.distanceBetween(u, t) < 60;
      const builders = ready.filter(a => !a.cost && (a.gain || a.hitGain) && !a.dotPriority && !a.petHaste);
      const aoeBuilder = builders.find(a => a.aoe && this.foesNear(u, a.aoe) >= 2);
      if (aoeBuilder) return { s: aoeBuilder, burst: false };
      const safe = builders.filter(a => !faceNear || !a.nearAvoid);
      const fills = safe.length ? safe : builders;
      if (fills.length) {
        const gain = a => a.gain || a.hitGain;
        const bestGain = Math.max(...fills.map(gain));
        const top = fills.filter(a => gain(a) === bestGain);
        const s = top[u.atkIdx % top.length];
        u.atkIdx = (u.atkIdx + 1) % top.length;
        return { s, burst: false };
      }
      return { s: ready.find(a => !a.cost) || null, burst: false };
    }
    const routine = ready.filter(a => !a.heatFinisher);
    const options = routine.length ? routine : ready;
    const s = options[u.atkIdx % options.length];
    u.atkIdx = (u.atkIdx + 1) % options.length;
    return { s, burst: false };
  },

  emitSkillEffect(u, skill, kind, target = u) {
    const visual = skillVisualEvent(u, skill);
    if (!visual) return;
    this.fx.push({ kind, ...visual, school: skill.fxSchool || skill.style || skill.handGlowSchool,
      x: target.x, y: target.y, ...this.mapPosition(target), t: 0 });
  },

  castSelfAttack(u, skill) {
    if (skill?.name) u['_sk_' + skill.name] = (u['_sk_' + skill.name] || 0) + 1;   // 样板间审计：施放次数
    this.mountCombat(u);
    this.playSkillPose(u, skill);
    this.applyCasterSkill(u, skill);
    u.rage = clamp(u.rage + (skill.gain || 0) - (skill.cost || 0), 0, u.rageMax);
    if (skill.cd) u.atkCd[skill.name] = this.t + skill.cd;
    u.cd = ROLES[u.role].cd;
    this.fx.push({ kind: 'skill', ...skillVisualEvent(u, skill), x: u.x, y: u.y - 18, ...this.mapPosition(u),
      t: 0, text: skill.name, color: CLASSES[u.cls].color });
    this.stat.skills++;
  },

  /* 技能命中效果：DoT、减疗、减速、范围、嘲讽、震退、闪避、自我治疗、冲刺 */
  applyCasterSkill(u, s) {
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    if (s.groupHeal) {
      const R = s.healRange || 100;
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > R) continue;
        this.heal(o, o.maxHp * s.groupHeal, u);
        this.fx.push({
          kind: 'heal', x: o.x, y: o.y - 14, worldY: o.y, ...this.mapPosition(o), t: 0, side: u.side,
          fromX: u.x, fromY: u.y - 10, ally: o.id !== u.id, pct: s.groupHeal, ...skillVisualEvent(u, s),
        });
      }
      this.stat.heals++;
    }
    /* 野性成长（恢复德）：范围群 HoT。和即时群疗的差别是治疗摊在 8 秒里，
       全程可预铺、溢出更少，但瞬间救不回濒死。同 key 续时走 addHot。 */
    /* 图腾放置：任何技能带 totem 配置就在施法者脚下插一根。 */
    if (s.totem) this.placeTotem(u, s.totem, s);
    /* 献祭光环：起手把「跟着人走的持续 AOE」挂到施法者身上，updateUnit
       每 1 秒逐跳，范围里有人就回碎片。以前只有数据字段没有挂状态，
       导致复仇放了技能也看不到光环、拿不到资源。 */
    if (s.aura) {
      u.auraT = this.t + s.aura;
      u.auraVisual = skillVisualEvent(u, s);
      u.auraNext = this.t + 1;
      u.auraR = s.r || 30;
      u.auraDps = s.dmg || 0.18;
      u.auraGain = s.gain || 0;
      u.auraTickGain = s.tickGain || 0;
      u.auraMoonfire = s.auraMoonfire || 0;   // 星辰坠落：每跳 10% 自动补月火
      this.fx.push({ kind: 'aura', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: u.auraR, color: '#FF7A29' });
      if (!s.visualScene) {
        this.fx.push({ kind: 'aoe', ...u.auraVisual, school: s.fxSchool || s.style,
          x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: u.auraR, color: cls.color });
      }
    }
    if (s.groupHot) {
      const R = s.healRange || 100;
      let hit = 0;
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > R) continue;
        const cfg = Object.assign({}, s.groupHot, {
          key: 'wild', allowRefresh: true,
        });
        this.addHot(o, cfg, u);
        this.fx.push({ kind: 'heal', x: o.x, y: o.y - 14, worldY: o.y, ...this.mapPosition(o), t: 0, side: u.side,
                       fromX: u.x, fromY: u.y - 10, ally: o.id !== u.id, pct: s.groupHot.total, ...skillVisualEvent(u, s) });
        hit++;
      }
      if (hit) this.stat.heals++;
    }
    /* 减伤 / 反击：同一份持续时间，写在出手者身上而不是目标身上 */
    if (s.dr) { u.drT = this.t + (s.drT || 5); u.dr = 1 - s.dr; }
    if (s.reflect) { u.reflectT = this.t + (s.drT || 5); u.reflectMul = s.reflect; }
    if (s.dodgeT) u.dodgeT = this.t + s.dodgeT;
    if (s.burstT) {
      u.burstT = this.t + s.burstT; u.burstMul = s.burstMul || 1;
      u.burstName = s.name || '爆发';
      if (s.visualForm === 'demon') u.demonFormUntil = u.burstT;
      /* 龙怒期间满蓄力，裂解自动溅射。 */
      if (s.eternal) {
        u.chargeTier = 3;
        this.fx.push({ kind: 'aura', x: u.x, y: u.y, ...this.mapPosition(u), t: 0.8, r: 46, color: '#ff7b40' });
        this.pushEvent(cls.name + '·' + s.name + ' · 满蓄必发');
      }
      /* 时光停滞：窗口内回响/梦境吐息双倍目标，所有治疗附带时光回溯护盾 */
      if (s.timeStop) {
        u.timeStopT = this.t + s.burstT;
        this.fx.push({ kind: 'aura', x: u.x, y: u.y, t: 1.0, r: 52, color: '#C8A84B' });
        this.pushEvent((CLASSES[u.cls] || {}).name + '·时光停滞 · 双倍目标 6 秒');
      }
    }
    /* 狂野怒火：frenzy 字段把免硬控窗口也写上（与 burstT 同长），宠物增伤
       读同一个 burstT/burstMul，杀戮命令免消耗也读 frenzyT。 */
    if (s.frenzy) {
      u.frenzyT = this.t + s.burstT;
      this.fx.push({ kind: 'aura', x: u.x, y: u.y, ...this.mapPosition(u), t: 0.6, r: 40, color: '#D2A679' });
      this.pushEvent((CLASSES[u.cls] || {}).name + '·狂野怒火 · 宠物狂暴');
    }
    /* 百发百中（射击猎）：trueshot 窗口内读条全瞬发（instantT 通用通道），
       伤害 +30% 由通用 burstT/burstMul 窗口结算；_tsDmg 审计窗口内打出的伤害。 */
    if (s.trueshot) {
      u.trueshotT = this.t + s.burstT;
      u.instantT = Math.max(u.instantT || 0, this.t + s.burstT);
      u._tsUses = (u._tsUses || 0) + 1;
      this.fx.push({ kind: 'aura', x: u.x, y: u.y, ...this.mapPosition(u), t: 0.8, r: 44, color: '#B9D779' });
      this.pushEvent((CLASSES[u.cls] || {}).name + '·百发百中 · 爆发窗口 10 秒');
    }
    /* 恶魔变形：临时 +25% 最大生命，窗口结束由 updateUnit 收回 */
    if (s.maxHp && !u.burstMaxHp) {
      u.burstMaxHp = u.maxHp * s.maxHp;
      u.maxHp += u.burstMaxHp;
      u.hp += u.burstMaxHp;
    }
    if (s.cloneT) { u.cloneT = this.t + s.cloneT; u.cloneMul = s.cloneMul; u.cloneStrikes = null; }
    if (s.heal) this.heal(u, u.maxHp * s.heal, u);
    if (s.selfHeal) this.heal(u, u.maxHp * s.selfHeal, u);
    if (!s.aura && !s.totem && (s.burstT || s.selfHeal || s.cloneT)) this.emitSkillEffect(u, s, 'activate');
  },

  applySkillHit(u, t, s, dmg, origin = u, shot) {
    if (!this.canAffect(origin, t)) return false;
    const school = s?.fxSchool || s?.style || (u.role === 'ranged' ? 'physical' : 'slash');
    /* 双用途技能优先照顾射程内的伤员。 */
    if (s && s.allyHeal) {
      let best = null, worst = 0.9;
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > (s.allyRange || 25 * YARD) || !this.controlSight(u, o)) continue;
        const r = o.hp / o.maxHp;
        if (r < worst) { worst = r; best = o; }
      }
      if (best) {
        this.healWithAttack(u, best, s);
        return false;
      }
    }
    if (!s?.aoe) this.fx.push({ kind: 'hit', ...skillVisualEvent(u, s), school, x: t.x, y: t.y, ...this.mapPosition(t), t: 0, flip: origin.x > t.x });
    if (!s) { this.hitTotems(t, dmg, u); this.hurt(t, dmg, u, school); return; }
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    const immune = this.t < (t.immuneT || 0);   // 圣盾术期间负面效果一律不挂
    const combo = u.attackCombo;
    if (!immune && combo?.skill === s.name && combo.target === t && combo.deaths === t.deaths && combo.until > this.t) {
      dmg *= 1 + combo.bonus;
      u.attackCombo = null;
    }
    if (!immune && s.empowers) {
      u.attackCombo = { ...s.empowers, target: t, deaths: t.deaths, until: this.t + s.empowers.duration };
    }
    if (!immune && s.swiftHeal) u.swiftHealT = this.t + s.swiftHeal;
    if (!immune && s.hitGain) u.rage = Math.min(u.rageMax, u.rage + s.hitGain);
    if (!immune && s.mongoose) {
      if (this.t >= u.mongooseT) {
        u.mongooseT = this.t + s.mongoose.duration;
        u.mongooseStacks = 0;
      }
      u.mongooseStacks = Math.min(s.mongoose.max, u.mongooseStacks + 1);
    }
    if (!immune && s.petHaste && u.pet && u.pet.state !== 'dead') {
      const pet = u.pet;
      const previous = this.t < (pet.hasteUntil || 0) ? pet.haste : 0;
      pet.hasteUntil = this.t + s.petHaste.duration;
      pet.haste = s.petHaste.bonus;
      if (pet.nextAtk > this.t) pet.nextAtk = this.t + (pet.nextAtk - this.t) * (1 + previous) / (1 + pet.haste);
    }
    /* 烙印被动：恶魔猎手命中 → 目标挂「魔法烙印」（受法术伤害 +5%）；
       武僧命中 → 挂「物理烙印」（受物理伤害 +5%）。
       永久存在，只有目标死亡或开圣盾术才清除；圣盾期间不挂新的。 */
    if (!t.dead && !immune) {
      const fam = (typeof CLASS_FAMILY !== 'undefined' && CLASS_FAMILY[u.cls]) || '';
      if (fam === '恶魔猎手' && t.brandSpellBy !== u.id) {
        t.brandSpellBy = u.id;
        this.fx.push({ kind: 'skill', soft: true, x: t.x, y: t.y - 30, ...this.mapPosition(t), t: 0, text: '魔法烙印', color: '#A330C9' });
      } else if (fam === '武僧' && t.brandPhysBy !== u.id) {
        t.brandPhysBy = u.id;
        this.fx.push({ kind: 'skill', soft: true, x: t.x, y: t.y - 30, ...this.mapPosition(t), t: 0, text: '物理烙印', color: '#00FF98' });
      }
    }
    if (u.frostbite && !t.dead && !immune) t.slowT = Math.max(t.slowT || 0, this.t + u.frostbite);
    /* 毒伤引爆（dotBurst 通用通道）：命中瞬间结清自己挂在目标身上的全部
       DoT 剩余量 ×dotBurst，旧 DoT 移除——叠毒（刀扇/毒伤）→引爆→
       下方 s.dot 重新铺新毒。引爆量并入 dmg，走正常结算链（烙印/减伤/暴击）。 */
    if (s.dotBurst && !immune && t.dots?.length) {
      let burst = 0;
      for (let i = t.dots.length - 1; i >= 0; i--) {
        const d = t.dots[i];
        if (d.from !== u || d.until <= this.t) continue;
        burst += d.dps * (d.until - this.t);
        t.dots.splice(i, 1);
      }
      if (burst > 0) {
        dmg += burst * s.dotBurst;
        this.fx.push({ kind: 'skill', soft: false, x: t.x, y: t.y - 30, ...this.mapPosition(t), t: 0,
          text: '引爆', color: cls.color });
        u._dotBurstN = (u._dotBurstN || 0) + 1;          // 审计口径：引爆次数 / 引爆伤害
        u._dotBurstSum = (u._dotBurstSum || 0) + burst * s.dotBurst;
      }
    }
    if (s.dot && !immune) this.addDot(t, s, u);
    /* 火法点燃：火系命中把这一发的伤害存进目标身上的池子，到期再爆。
       累计不清零，所以连续火球会滚成一个大数字。 */
    if (s.ignite && !immune && u.igniteDur) {
      t.ignitePool += dmg * (u.igniteVal || 0.35);
      t.igniteBy = u;
      t.igniteVisual = skillVisualEvent(u, s);
      t.igniteT = this.t + (u.igniteDur || 4);
    }
    /* 炽热连击：同一目标连续命中两次才开窗，换目标清零。 */
    if (s.ignite && u.hotStreakNeed && !t.dead && !immune) {
      if (u.hotStreakTgt !== t.id || u.hotStreakDeaths !== t.deaths) {
        u.hotStreakHits = u.hotStreakT = 0;
        u.hotStreakTgt = t.id;
        u.hotStreakDeaths = t.deaths;
      }
      u.hotStreakHits++;
      if (u.hotStreakHits >= (u.hotStreakNeed || 2)) {
        u.hotStreakT = this.t + (u.hotStreakDur || 6);
        u.hotStreakHits = 0;
        this.fx.push({ kind: 'cast', school: 'fire', x: u.x, y: u.y - 20, ...this.mapPosition(u), worldY: u.y, t: 0, color: '#FF7A29' });
      }
    }
    /* 寒冰指：每 N 次寒冰箭命中后，下一发冰枪拿到确定性强化窗口。 */
    if (s.frostFinger && !t.dead && !immune) {
      u.frostCount = (u.frostCount || 0) + 1;
      if (u.frostCount >= (u.frostEvery || 3)) { u.frostCount = 0; u.fingerT = this.t + 6; }
    }
    /* 湮灭印记落在目标身上，由下一发裂解引爆。 */
    if (s.dragonMark && !immune) { t.dragonMarkT = this.t + s.dragonMark; t.dragonMarkBy = u; }
    /* 吞噬魔法：每 3 次混乱打击拆掉目标一个增益并回 20 怒。 */
    if (s.purgeCount && u.purgeEvery) {
      u.purgeCount = (u.purgeCount || 0) + 1;
      if (u.purgeCount >= u.purgeEvery) {
        u.purgeCount = 0;
        let broke = false;
        if (t.shieldHp > 0) { t.shieldHp = 0; t.shieldT = 0; broke = true; }
        if (this.t < t.drT) { t.drT = 0; t.dr = 1; broke = true; }
        if (this.t < t.hasteT) { t.hasteT = 0; t.hasteMul = 0; broke = true; }
        if (this.t < t.markT) { t.markT = 0; t.markDmg = 0; broke = true; }
        if (broke) {
          u.rage = Math.min(u.rageMax, u.rage + 20);
          this.fx.push({ kind: 'kick', x: t.x, y: t.y - 20, ...this.mapPosition(t), t: 0 });
        }
      }
    }
    if (typeof s.slow === 'number' && !immune && !this.ccBlocked(t)) t.slowT = this.t + this.ccDur(t, s.slow);
    /* 对象形式 slow:{mul,dur}（软减速，不吃硬控递减）在下方专门分支结算——
       以前没这个守卫，对象会先把 slowT 污染成字符串，Math.max 变 NaN，
       软减速整条链静默失效（公正审判中招）。 */
    /* 风暴打击易伤：目标在 markT 内受到的伤害 +mark（增强萨招牌，复用猎人印记字段） */
    if (s.mark && !immune) { t.markT = this.t + (s.markT || 8); t.markDmg = s.mark; }
    if (s.silence && !immune && !this.ccBlocked(t)) {
      t.silenceT = Math.max(t.silenceT || 0, this.t + s.silence);
      this.breakCast(u, t, '沉默');
      this.pushEvent(cls.name + '·' + s.name + ' · 沉默 ' + s.silence + 's');
    }
    if (s.healCut && !immune) {
      t.healCutT = this.t + s.healCutT;
      t.healCutMul = s.healCut;
      this.fx.push({ kind: 'mortal', x: t.x, y: t.y - 10, ...this.mapPosition(t), t: 0, side: u.side });
      this.pushEvent(cls.name + '·' + s.name + ' · 减疗 ' + s.healCutT + 's');
    }
    /* 惩戒骑定罪：命中叠罪印（目标输出 -3%/层），叠满=宣判（行刑清层重计）。 */
    if (!t.dead && !immune && u.sinVal) this.applySinHit(u, t);
    /* 腐坏疮口（邪DK）：腐噬命中挂 2 层（食尸鬼命中 50% 几率 +1 层走 petBite）。
       疮口是弹药库：cap 5 / 12s，由湮疮一击当场引爆。 */
    if (s.wound && !t.dead && !immune) this.applyWound(u, t, s.wound);
    /* 公正审判（审判命中）：软减速 -20% × 4s，不吃硬控递减。 */
    if (s.slow && !immune) {
      t.slowT = Math.max(t.slowT || 0, this.t + this.ccDur(t, s.slow.dur || 4));
      t.slowMul = Math.min(t.slowMul || 0.78, s.slow.mul || 0.80);
    }
    /* 攻击自愈（审判 2.5%）：贴脸续航。 */
    if (s.healOnHit) this.heal(u, u.maxHp * s.healOnHit, u);
    /* 野性成长：以施法者为中心的范围群疗。放在这里而不是 castHeal，
       是因为它是有 CD 的爆发，且要能跟伤害技能共用一次出手。 */
    this.applyCasterSkill(u, s);
    /* 硬控：走统一递减，见 stun()。
       星涌术补充版：50% 概率眩晕 1.5 秒，没掷中（也没被免疫）时给 2 秒减速
       保底 —— 100 能量的终结技不该因为掷骰失败就完全没收益。 */
    if (s.cc && !immune) {
      if (!s.ccChance || Math.random() < s.ccChance) this.stun(t, s.cc, u);
      else if (s.ccMissSlow) {
        t.slowT = Math.max(t.slowT || 0, this.t + this.ccDur(t, s.ccMissSlow));
        t.slowMul = Math.min(t.slowMul || 0.78, s.ccMissSlowMul || 0.70);
      }
    }
    if (s.breakCap && !immune) {
      /* 破旗类技能：只断挨打的这一个人（其他人各读各的，不受牵连） */
      this.interruptObjective(t, true);
    }
    if (s.taunt && !immune) {
      for (const o of this.units) {
        if (o.dead || o.side === u.side || o === t) continue;
        if (this.distanceBetween(o, u) <= s.taunt) o.tgt = u;
      }
    }
    if (s.knock && !immune) {
      const dx = t.x - u.x, dy = t.y - u.y;
      const d = Math.hypot(dx, dy) || 1;
      const kn = this.ccDist(t, s.knock);   // 月神铠甲：击退距离减半
      this.displace(t, clamp(t.x + dx / d * kn, 20, this.field.w - 20),
        clamp(t.y + dy / d * kn, 20, this.field.h - 20));
    }
    /* 血魔之握：把人拽到面前 + 短定身。定身走 rootT（走位兜底那个字段），
       不占 stun 的递减窗口 —— 0.8 秒的定身不该把后面的真晕抗掉。 */
    if (s.pull && !immune) this.pullTo(u, t, s.pull);
    if (s.root && !immune && !this.ccBlocked(t)) {
      this.mountCombat(t);
      t.rootT = Math.max(t.rootT || 0, this.t + s.root);
    }
    /* 缴械：能动能施法，但不能普攻。melee/shoot 出手前会检查 disarmT。 */
    if (s.disarm && !immune && !this.ccBlocked(t)) t.disarmT = this.t + s.disarm;
    /* 禅院古训：虎掌/幻灭踢命中时，给带自己雾标记的最危险队友回血。
       和戒律牧救赎的区别是——必须预先挂雾，且回血量是固定百分比不吃伤害比例。 */
    if (s.mistHeal && u.mistDur > 0) {
      let best = null, worst = 2;
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (o.mistBy !== u.id || this.t >= o.mistT) continue;
        const r = o.hp / o.maxHp;
        if (r < worst) { worst = r; best = o; }
      }
      if (best) this.heal(best, best.maxHp * s.mistHeal, u);
    }
    /* 旭日东升踢（织雾）：延长全队身上的雾 6 秒，并各触发一次治疗。
       这是织雾「预铺→收回报」的闭环，现有职业没有「续标记时间」的概念。 */
    if (s.extendMist && u.mistDur > 0) {
      for (const o of this.units) {
        if (o.dead || o.side !== u.side || o.mistBy !== u.id) continue;
        if (this.t >= o.mistT) continue;
        o.mistT += s.extendMist;
        this.heal(o, o.maxHp * 0.05, u);
        this.fx.push({ kind: 'heal', x: o.x, y: o.y - 14, worldY: o.y, ...this.mapPosition(o), t: 0, side: u.side, pct: 0.05, ...skillVisualEvent(u, s) });
      }
    }
    if (s.dash) {
      const dx = t.x - u.x, dy = t.y - u.y;
      const d = Math.hypot(dx, dy) || 1;
      this.displace(u, clamp(u.x + dx / d * s.dash, 20, this.field.w - 20),
        clamp(u.y + dy / d * s.dash, 20, this.field.h - 20));
      u.h = this.layerAt(u.x, u.y, u);
    }
    if (s.aoe) {
      /* 闪电链：主目标 + 溅射目标串成一条弹射路径，绘制层画成锯齿电弧。
         和治疗链的 green 链环区分开——这个是伤害弹射，蓝白色。 */
      const chainPts = s.chain ? [{ x: u.x, y: u.y - 10, ...this.mapPosition(u), worldY: u.y }, { x: t.x, y: t.y - 12, ...this.mapPosition(t), worldY: t.y }] : null;
      const travelPoints = chainPts ? [shot ? this.shotTravelOrigin(shot) : this.skillTravelPoint(u), this.skillTravelPoint(t)] : null;
      /* 光明利刃（aoeMax）：只溅射最近的 N 个副目标；不填=旧行为（圈内全部）。 */
      const side = [];
      for (const o of this.units) {
        if (o.dead || o.side === u.side || o === t) continue;
        if (this.distanceBetween(o, t) <= s.aoe) side.push(o);
      }
      if (s.aoeMax) side.sort((a, b) => this.distanceBetween(a, t) - this.distanceBetween(b, t));
      for (const o of (s.aoeMax ? side.slice(0, s.aoeMax) : side)) {
          if (chainPts) {
            chainPts.push({ x: o.x, y: o.y - 12, ...this.mapPosition(o), worldY: o.y });
            travelPoints.push(this.skillTravelPoint(o));
          }
          /* 范围控制要跟着溅射走：以前 aoe 只结算伤害，
             震荡波/冰霜新星这类就变成「只晕主目标」，名不副实。 */
          if (s.cc) this.stun(o, s.cc, u);
          /* 平心之环：缴械跟着 aoe 分发，不然只缴到主目标 */
          if (s.disarm) o.disarmT = this.t + s.disarm;
          /* 刀扇：DoT 也跟着溅射，刺杀的多线流血才成立。
             主目标由上面的 applySkillHit 开头挂，这里补的是周围那些。 */
          if (s.dot && this.t >= (o.immuneT || 0)) this.addDot(o, s, u);
          if (s.multiCleave) u._multiHits = (u._multiHits || 0) + 1;   // 弹幕审计
          this.hurt(o, dmg * 0.6, u, school);
      }
      if (!chainPts) this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, s), school, x: t.x, y: t.y, ...this.mapPosition(t), t: 0, r: s.aoe, color: cls.color });
      /* 即使旁边没有第二个人，也要画「施法者 → 主目标」这一节电弧。
         以前必须 chainPts.length > 2 才出特效，单目标时闪电链看起来
         和普通闪电箭一模一样，玩家会以为这招没放出来。 */
      if (chainPts) this.fx.push({ kind: 'chain', ...skillVisualEvent(u, s), pts: chainPts, travelPoints,
        shot, t: 0, side: u.side, color: cls.color });
    }
    /* 图腾受击只跟「直接单体命中」：带 aoe 的技能（主目标 + 溅射一圈）都不算，
       DoT 也不走这里 —— 符合「图腾不吃 AOE/DoT，只吃单体技能和平砍」。 */
    if (!s.aoe) this.hitTotems(t, dmg, u);
    if (s.pierce) u.pierceNext = true;   // 混乱之箭：这一发无视减伤
    this.hurt(t, dmg, u, school);
    /* 消耗型标记在真正命中后才清，没打中（目标已死）不消耗 */
    if (s.iceLance) u.fingerT = 0;
    if (s.markBonus && this.t < t.dragonMarkT) { t.dragonMarkT = 0; t.dragonMarkBy = 0; }
    if (!immune && s.consumeImmolate && this.hasOwnDot(t, u, '献祭')) {
      t.dots = t.dots.filter(dot => dot.from !== u || dot.key !== '献祭');
      u.backdraftT = this.t + (u.backdraftDur || 4);   // 爆燃：下一发烧尽瞬发
    }
    if (s.name) this.stat.skills++;
    return true;
  },

  /* 起手读条：技能带 cast 秒数时先站桩，读满才真正结算伤害/治疗。
     CD 从起手就算（读条时长 + 一点点公共冷却），所以不能无 CD 连发。
     治疗对象在现场锁定，读条途中死了就自然取消。 */
  /* 硬控统一入口：眩晕、定身、恐惧都走这里，按 8 秒窗口递减。
     不设递减的话，三个近战轮流按就能让一个治疗永远读不出条；
     但递减也不能设太长，否则正常打断每次都被算进去，技能等于废了。
     8 秒是一局（约 62 秒）的八分之一：错开轮按防得住，正常节奏不受影响。 */
  healWithAttack(u, target, skill) {
    const moving = u.manualYaw === undefined ? u.nav : this.control?.unit === u && (this.control.forward || this.control.right);
    const amount = target.maxHp * skill.allyHeal * (u.hasLifeFlux && moving ? 1.15 : 1);
    const school = skill.style === 'holy' ? 'holy' : 'nature';
    this.recordSkillTravel(u, target, skill, school);
    /* 圣光道标（v5）：被震击治疗过的友军成为道标——伤敌不挂、不刷新、
       不转移（自然过期是设计内节奏）。 */
    if (skill.beaconGrant) {
      u.beaconTgt = target.id;
      u.beaconUntil = this.t + skill.beaconGrant;
    }
    this.heal(target, amount, u);
    if (skill.swiftHeal) u.swiftHealT = this.t + skill.swiftHeal;
    this.fx.push({ kind: 'heal', ...skillVisualEvent(u, skill), school, x: target.x, y: target.y - 14,
      ...this.mapPosition(target), worldY: target.y, t: 0, side: u.side });
  },

  /* 剑刃风暴式引导免控：引导期间带 ccImmune 标记的技能让单位免疫所有
     移动限制与失控效果（原版「immune to movement impairing and loss of
     control effects」）。硬控/减速/定身/沉默/缴械/恐惧全部拦在入口。 */
  ccBlocked(t) {
    return !!(t && t.castKind === 'channel' && t.castSkill && t.castSkill.ccImmune);
  },

  stun(t, dur, from) {
    if (!t || t.dead || !dur || !this.canControl(t)) return 0;
    if (this.t < (t.immuneT || 0)) return 0;
    if (this.ccBlocked(t)) return 0;
    /* 狂野怒火（兽王猎）：12 秒内免疫眩晕/恐惧这类硬控，但减速照常吃 ——
       减速不走 stun()，所以这里只拦硬控入口，不影响 slowT。 */
    if (this.t < (t.frenzyT || 0)) return 0;
    if (this.t < t.ccImmuneT) return 0;
    if (this.t - (t.ccLastT || -99) > CC_WINDOW) t.ccCount = 0;
    t.ccCount = (t.ccCount || 0) + 1;
    t.ccLastT = this.t;
    if (t.ccCount >= 4) {
      t.ccImmuneT = this.t + CC_IMMUNE;
      t.ccCount = 0;
      this.fx.push({ kind: 'imm', x: t.x, y: t.y - 26, ...this.mapPosition(t), t: 0 });
      return 0;
    }
    const mul = [1, 0.5, 0.25][t.ccCount - 1];
    // 抗性在递减之后再打折：钢铁意志这种被动只影响时长，不影响「被控几次会免疫」
    const real = dur * mul * (1 - (t.ccRes || 0));
    if (real < 0.12) return 0;
    this.mountCombat(t);
    t.ccT = Math.max(t.ccT || 0, this.t + real);
    /* 眩晕当场打断读条：这一条是硬控真正的价值，
       不然「晕 1.2 秒」只等于让对方少走两步。
       星界沟通（平衡德）：每 20 秒有一次「读条不被打断」，消耗后这次硬控
       只晕人、不断条 —— 那是枭兽站桩流能在评级里活下来的唯一原因。 */
    if (t.castKind) {
      const guard = (t.castGuardCdVal && this.t >= (t.castGuardCd || 0)) || this.t < (t.scaleT || 0);
      if (guard) {
        t.castGuardCd = this.t + t.castGuardCdVal;
        this.fx.push({ kind: 'imm', x: t.x, y: t.y - 26, ...this.mapPosition(t), t: 0 });
      } else {
        this.breakCast(null, t, '眩晕');
        t.cd = Math.max(t.cd, 0.25);
        this.fx.push({ kind: 'kick', x: t.x, y: t.y - 22, ...this.mapPosition(t), t: 0 });
        this.pushEvent((CLASSES[t.cls] || {}).name + ' 读条被打断');
      }
    }
    this.fx.push({ kind: 'stun', x: t.x, y: t.y - 28, ...this.mapPosition(t), t: 0, dur: real });
    return real;
  },

  /* 硬控打断读条的统一入口：蓄力类技能（charge/chargeHeal）被打断时 ——
     技能立刻进冷却、不产生任何效果（CD 在这里补记，避免打断后 AI 立刻重读），
     蓄力条进入 0.5 秒红色闪烁；大招窗口内蓄力不可打断（满蓄必发）。 */
  breakCast(u, t, why) {
    if (!t || !t.castKind) return false;
    const s = t.castSkill;
    if (s && (s.charge || s.chargeHeal)) {
      if (why !== 'movement' && this.t < (t.burstT || 0)) return false;   // 加成窗口只免疫外部打断
      t.chargeBreakT = this.t + 0.5;
      if (s.cd) t.atkCd[s.name] = this.t + s.cd;
      this.pushEvent((CLASSES[t.cls] || {}).name + '·' + s.name + ' 蓄力被打断');
    }
    t.castKind = ''; t.castSkill = null; t.castTgt = null; t.castFriends = null;
    t.channelSkill = null; t.channelNext = 0;
    t.manualCast = null;
    return true;
  },

  beginCast(u, kind, skill, burst, tgt, friends, dmg, manual = null) {
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    /* moveCast（恩护·活化烈焰这类移动读条）落地后，act() 在读条期间会持续
       尝试新的攻击/治疗 —— 一律拒绝，读完这条为止。站桩读条本来就被
       读条块的提前 return 挡住了，这里只拦移动读条漏进来的新请求。 */
    if (u.castKind) return false;
    /* 窒息：沉默期间起不了新条，也不会偷偷把旧条读下去 */
    if (this.t < (u.silenceT || 0)) { u.cd = Math.max(u.cd, 0.6); return; }
    this.dismount(u);
    u.weaponStrike = null;
    u.spellPoseUntil = 0;
    /* 激活（恢复德功能槽）：目标 6 秒窗口内所有读条瞬发。
       在统一入口把读条时长抹成 0，攻击/治疗/带 cast 的战术技能一并覆盖；
       castDmg 的站桩加成随 dur=0 自然消失（和炎爆瞬发同一规则）。 */
    /* paceless：剑刃风暴这类引导形态技，时长是玩法本体（可移动+免控），不吃 CAST_PACE。 */
    const dur = (this.t < (u.instantT || 0)) ? 0 : (skill.cast || 0) * (skill.paceless ? 1 : CAST_PACE);
    if (skill.channel) kind = 'channel';   // 眼棱这类持续引导，逐跳结算
    if (u.stealth) this.breakStealth(u, 'attack');   // 起手施法即现形
    u.castKind = kind;
    u.castDur = dur;
    u.castT = this.t + dur;
    u.castName = skill.name;
    u.castStyle = skill.style || (kind === 'heal' ? 'holy' : 'arcane');
    u.castColor = cls.color;
    u.castSkill = skill;
    if (dur > 0 && skill.visualId) {
      this.fx.push({ kind: 'castStart', ...skillVisualEvent(u, skill), school: skill.fxSchool || u.castStyle,
        x: u.x, y: u.y, ...this.mapPosition(u), t: 0 });
    }
    u.castBurst = !!burst;
    /* 通用蓄力机制：蓄力技能按下即开始蓄力（上限 1.5 秒）。AI 的「按住时长」
       由安全程度决定 —— 贴脸（45 内有敌）低蓄 60%，附近（110 内）中蓄 100%，
       无威胁满蓄 150%；大招窗口内强制满蓄。伤害不打断，硬控打断（见 breakCast）。 */
    if (skill.charge || skill.chargeHeal) {
      u.chargeTier = (burst || this.t < (u.burstT || 0)) ? 3
        : this.foesNear(u, 45) ? 1 : this.foesNear(u, 110) ? 2 : 3;
    }
    if (skill.channel) {
      u.channelSkill = skill;
      u.channelNext = this.t + (skill.tick || 0.4);
      u.channelT = this.t + dur;
      /* 引导伤害逐跳结算，finishCast 的普通读条分支不会走，
         所以资源与 CD 必须在这里结。否则近战位的眼棱永远免费放。 */
      if (skill.cost) u.rage = Math.max(0, u.rage - skill.cost);
      if (skill.gain) u.rage = Math.min(u.rageMax, u.rage + skill.gain);
      if (skill.cd) u.atkCd[skill.name] = this.t + skill.cd;
    }
    u.castTgt = tgt || null;
    u.castFriends = friends || null;
    u.manualCast = manual;
    // 站桩读条换来的伤害回报；治疗类读条不吃加成，免得奶量也跟着膨胀
    const bonus = (kind === 'attack' && dur > 0)
      ? (1 + dur * CAST_DMG_PER_SEC) * (1 + (u.castBonus || 0)) : 1;
    // 引导技能的 dmg 是「每一跳」的数值，不能再乘一次站桩加成
    const finalBonus = kind === 'channel' ? 1 : bonus;
    const directionalDamage = kind !== 'heal' && manual?.entry.target === 'direction' ? this.skillMul(u, u, skill) : 1;
    u.castDmg = (dmg || 0) * finalBonus * directionalDamage;
    // 读条本身就是出手间隔，读完只留一点点公共冷却，不再额外等一轮普攻间隔
    u.cd = dur + 0.12 + Math.random() * 0.08;
    u.lastFightT = this.t;
    u.state = 'cast';
    this.stat.casts++;
    if (u.side === 'p') this.pushEvent(cls.name + ' 读条 ' + skill.name);
  },

  /* 引导逐跳：眼棱朝锁定目标方向打锥形，每 tick 独立结算伤害与光束特效。
     湮灭·裂解没有 cone —— 单体蓝紫光束；精华攒满或大招窗口时向目标周围
     4 码溅射（大招窗口自动溅射最多 3 个目标）。 */
  channelHit(u) {
    const s = u.channelSkill;
    const t = u.castTgt;
    /* 剑刃风暴这类以自身为中心的引导 AoE：不需要目标，每跳对 radius 内所有敌人
       结算，并按 rageGain 产生怒气（原版「剑刃风暴回怒」）。 */
    if (s.radius) {
      let hits = 0;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || !this.canAffect(u, o)) continue;
        if (dist(o.x, o.y, u.x, u.y) > s.radius) continue;
        this.emitSkillEffect(u, s, 'hit', o);
        this.hurt(o, u.castDmg, u);
        hits++;
      }
      if (s.rageGain) u.rage = Math.min(u.rageMax || 100, u.rage + s.rageGain);
      this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, s), school: s.fxSchool || s.style,
        x: u.x, y: u.y - 10, ...this.mapPosition(u), t: 0, r: s.radius, color: (CLASSES[u.cls] || {}).color });
      return;
    }
    const direction = u.manualCast?.entry.target === 'direction' ? u.manualCast.yaw : undefined;
    if (!s || direction === undefined && (!t || t.dead || !this.canAffect(u, t))) return;
    const burstOn = this.t < (u.burstT || 0);
    const dx = direction === undefined ? t.x - u.x : Math.sin(direction);
    const dy = direction === undefined ? t.y - u.y : Math.cos(direction);
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d;
    const hits = [];
    if (s.cone) {
      for (const o of this.units) {
        if (o.dead || o.side === u.side || !this.canAffect(u, o)) continue;
        if (direction !== undefined && (!this.targetableForControl(u, o) || !this.controlSight(u, o))) continue;
        const ox = o.x - u.x, oy = o.y - u.y;
        const od = Math.hypot(ox, oy);
        if (od > (s.cone || 20 * YARD) || od < 1) continue;
        if ((ox * ux + oy * uy) / od < 0.64) continue;   // 约 ±50° 锥形
        hits.push({ o, od });
      }
    } else {
      hits.push({ o: t, od: d });
    }
    hits.sort((a, b) => a.od - b.od);
    const picked = hits.slice(0, s.targets || 5);
    const tip = picked[0]?.o || t || { ...this.mapPosition(u), x: u.x + ux * s.cone, y: u.y + uy * s.cone };
    this.fx.push({
      kind: 'beam', school: s.fxSchool || s.style, pts: [{ x: u.x, y: u.y - 12, ...this.mapPosition(u), worldY: u.y }, { x: tip.x, y: tip.y - 12, ...this.mapPosition(tip), worldY: tip.y }],
      travelPoints: s.cone ? null : [this.skillTravelPoint(u), this.skillTravelPoint(tip)],
      t: 0, color: (CLASSES[u.cls] || {}).color || '#A330C9',
    });
    for (const h of picked) {
      this.emitSkillEffect(u, s, 'hit', h.o);
      this.hurt(h.o, u.castDmg, u);
    }
    /* 精华迸发溅射：裂解在精华满仓 / 大招窗口时，向目标周围溅射 */
    if (s.splash && (u.rage >= u.rageMax || burstOn)) {
      const maxS = burstOn ? (s.splashTargets || 3) : 3;
      let n = 0;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || o === t) continue;
        if (dist(o.x, o.y, t.x, t.y) > s.splash) continue;
        if (++n > maxS) break;
        this.hurt(o, u.castDmg * 0.4, u);
        this.emitSkillEffect(u, s, 'hit', o);
      }
      if (n) {
        u.essenceFlashT = this.t + 0.8;
        this.fx.push({ kind: 'skill', soft: true, x: t.x, y: t.y - 26, t: 0, text: '精华迸发', color: '#67E8C8' });
      }
    }
  },

  /* 读条完成：伤害/治疗在这一刻才真正落地 */
  finishCast(u) {
    const s = u.castSkill;
    const kind = u.castKind;
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    /* 先把这次读条锁定的目标/队友取出来再清状态。
       以前是先清空再从 u.castTgt / u.castFriends 读，读到的永远是 null，
       结果读条伤害与读条治疗全部不结算 —— 法系等于零输出。 */
    const t = u.castTgt;
    const lockedFriends = u.castFriends;
    const manual = u.manualCast;
    const directional = manual?.entry.target === 'direction';
    const fromCast = u.castDur > 0;
    u.castKind = ''; u.castSkill = null; u.castTgt = null; u.castFriends = null;
    u.manualCast = null;
    if (!s) return;
    if (manual && !this.manualCastTargetValid(u, manual)) return;
    if (kind === 'channel') {
      this.playSpellPose(u, s, u.castStyle, fromCast);
      /* 眼棱完整引导：伤害已在每一跳结算，这里只负责触发恶魔变形。
         被打断时 cast 状态被 stun/silence 清掉，根本走不到这里。 */
      u.channelSkill = null; u.channelNext = 0;
      if (s.triggerBurst) {
        u.burstT = this.t + (s.burstT || 8);
        u.burstMul = s.burstMul || 1.30;
        u.burstName = '恶魔变形';
        if (s.visualForm === 'demon') u.demonFormUntil = u.burstT;
        this.emitSkillEffect(u, s, 'activate');
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 22, ...this.mapPosition(u), t: 0, text: '恶魔变形', color: cls.color });
        this.pushEvent(cls.name + '·眼棱 · 恶魔变形');
      }
      return;
    }
    if (kind === 'heal') {
      /* 读条完成的这一刻重新验一次距离：起手时够得着、读完人跑远了就算落空。
         否则射程限制会被「先锁定再慢慢读」绕过，光束照样横跨半张图。
         治疗链按跳跃距离逐节重算，第一跳仍受 40 码施法距离约束。 */
      const R = s.range || HEAL_RANGE;
      const alive = (directional ? this.units : lockedFriends || []).filter(o => !o.dead
        && (o.hp < o.maxHp || o === manual?.target)
        && (!directional || o.side === u.side && this.targetableForControl(u, o) && this.controlSight(u, o)));
      let friends;
      if (s.coneHeal) {
        /* 恩护·梦境吐息：朝血量最低的队友方向喷 60° 锥形（18 码），锥内队友全吃 */
        const anchor = directional ? null : alive.slice().sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (!anchor && !directional) return;
        const dx = anchor ? anchor.x - u.x : Math.sin(manual.yaw);
        const dy = anchor ? anchor.y - u.y : Math.cos(manual.yaw);
        const dd = Math.hypot(dx, dy) || 1;
        const ux = dx / dd, uy = dy / dd;
        friends = alive.filter(o => {
          const ox = o.x - u.x, oy = o.y - u.y;
          const od = Math.hypot(ox, oy);
          return od > 0 && od <= s.coneHeal && (ox * ux + oy * uy) / od >= 0.5;
        });
        this.fx.push({ kind: 'breath', school: 'nature', x: u.x, y: u.y, ang: Math.atan2(dy, dx),
          len: s.coneHeal, t: 0, full: (u.chargeTier || 1) >= 3, heal: true });
      } else {
        friends = (s.targets || 1) > 1 ? this.chainPick(u, alive, s)
          : alive.filter(o => dist(u.x, u.y, o.x, o.y) <= R);
      }
      if (friends.length || s.coneHeal) this.playSpellPose(u, s, u.castStyle, fromCast);
      if (!friends.length) return;
      let cnt = Math.min(s.targets || 1, friends.length);
      /* 时光停滞：回响 / 梦境吐息同时作用双倍目标 */
      if (this.t < (u.timeStopT || 0)) cnt = Math.min(cnt * 2, friends.length);
      const chainHit = [];
      const hotCombo = s.hotCombo;
      const comboMul = hotCombo && friends[0].hots?.some(hot =>
        hot.key === hotCombo.key && hot.from === u && hot.until > this.t) ? 1 + hotCombo.bonus : 1;
      for (let i = 0; i < cnt; i++) {
        const o = friends[i];
        const tierMul = s.chargeHeal ? [0.6, 1, 1.5][Math.min(3, Math.max(1, u.chargeTier || 1)) - 1] : 1;
        const pct = s.pct * Math.pow(s.falloff || 1, i) * tierMul * comboMul;
        if (!s.coneHeal && !(s.targets > 1)) this.recordSkillTravel(u, o, s, s.fxSchool || 'holy');
        this.heal(o, o.maxHp * pct, u);
        if (s.echoMark) { u.echoTgt = o.id; u.echoTgtUntil = this.t + 15;
          this.fx.push({ kind: 'skill', soft: true, x: o.x, y: o.y - 28, t: 0, text: '回响', color: '#7CE0B8' }); }
        if (s.mist && u.mistDur > 0) {
          o.mistT = this.t + (s.mist.dur || u.mistDur);
          o.mistBy = u.id; o.mistMul = s.mist.mul || 0.35;
        }
        /* HoT 走 addHot：按 key 区分，已有同 key 不续（避免连续读条把持续治疗
           重置到永远走不到头），不同 key 各跳各的。 */
        if (s.hot) this.addHot(o, Object.assign({ key: 'regrow' }, s.hot), u);
        chainHit.push(o);
        this.fx.push({
          kind: 'heal', ...skillVisualEvent(u, s), school: s.fxSchool, x: o.x, y: o.y - 14, ...this.mapPosition(o), worldY: o.y, t: 0, side: u.side,
          fromX: u.x, fromY: u.y - 10, ally: o.id !== u.id,
          chain: (s.targets || 1) > 1 ? i : null, pct,
        });
      }
      if (!s.coneHeal && s.targets > 1) this.recordHealingChain(u, chainHit, s);
      else if (s.coneHeal && chainHit.length > 1) this.pushChainFx(u, chainHit, s.fxSchool);
      this.stat.heals++;
    } else {
      if (!directional && (!t || t.dead || !this.canHit(u, t))) return;
      this.playSpellPose(u, s, u.castStyle, fromCast);
      const mul = s.dmg || 1;
      const dmg = u.castDmg || u.atk * mul * (0.9 + Math.random() * 0.2);
      /* 资源结算：读条完成的这一下才算真出手，漩涡/怒气在这里加扣。
         以前只有瞬发的 melee 路径结算，导致元素萨整场读闪电箭却永远攒不出
         漩涡 → 闪电链一次都放不出来。打空（目标已死）上面已 return，不白拿资源。 */
      if (s.cost) u.rage = Math.max(0, u.rage - s.cost);
      if (s.gain) u.rage = Math.min(u.rageMax, u.rage + s.gain);
      /* 蚀星回响：星火术命中「已挂月火」的目标，额外概率再回一笔能量。
         打空（目标已死）上面已 return，这里只在实际命中时掷骰。 */
      if (s.dotGain && t && t.dots && t.dots.some(d => d.key === '月火术' && d.until > this.t)
          && Math.random() < (u.eclipseChance || s.dotGainChance || 0)) {
        u.rage = Math.min(u.rageMax, u.rage + (u.eclipseGain || s.dotGain || 0));
      }
      if (s.cd) u.atkCd[s.name] = this.t + s.cd;
      /* 通用蓄力资源联动：释放蓄力技能时若有精华，消耗 1 精华缩短冷却（固定值，
         不受蓄力档位影响）。 */
      if (s.essReduce && u.rage >= 1) {
        u.rage -= 1;
        u.atkCd[s.name] = Math.max(this.t + 2, (u.atkCd[s.name] || this.t) - s.essReduce);
        u.essenceFlashT = this.t + 0.8;
        this.fx.push({ kind: 'skill', soft: true, x: u.x, y: u.y - 30, t: 0, text: '精华 −1 · CD −' + s.essReduce + 's', color: '#67E8C8' });
      }
      if (s.charge) {
        /* 蓄力吐息释放：60° 锥形（18 码），档位倍率已在 skillMul 乘入 castDmg */
        const dx = directional ? Math.sin(manual.yaw) : t.x - u.x;
        const dy = directional ? Math.cos(manual.yaw) : t.y - u.y;
        const dd = Math.hypot(dx, dy) || 1;
        const ux2 = dx / dd, uy2 = dy / dd;
        const coneLen = s.cone || 18 * YARD;
        const hits = [];
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          const ox = o.x - u.x, oy = o.y - u.y;
          const od = Math.hypot(ox, oy);
          if (od > coneLen || od < 1) continue;
          if ((ox * ux2 + oy * uy2) / od < 0.5) continue;
          if (directional && (!this.targetableForControl(u, o) || !this.controlSight(u, o))) continue;
          hits.push(o);
        }
        if (t && !hits.includes(t)) hits.push(t);
        const tier = Math.min(3, Math.max(1, u.chargeTier || 1));
        this.fx.push({ kind: 'breath', school: s.fxSchool || s.style, x: u.x, y: u.y,
          ang: Math.atan2(dy, dx), len: coneLen, t: 0, full: tier >= 3 });
        for (const o of hits) {
          this.applySkillHit(u, o, s, dmg);
          /* 吐息专精：满蓄力吐息命中附带减速 */
          if (tier >= 3 && u.hasBreathMaster && this.t >= (o.immuneT || 0)) {
            o.slowT = Math.max(o.slowT || 0, this.t + this.ccDur(o, 3));
            o.slowMul = 0.70;
          }
        }
        /* 元素共鸣：吐息命中 2 个及以上敌人，额外产出 1 精华 */
        if (u.hasElementResonance && hits.length >= 2 && u.rage < u.rageMax) {
          u.rage = Math.min(u.rageMax, u.rage + 1);
          u.essenceFlashT = this.t + 0.8;
          this.fx.push({ kind: 'skill', soft: true, x: u.x, y: u.y - 34, t: 0, text: '精华迸发', color: '#67E8C8' });
        }
      } else if (u.role === 'ranged') {
        // 弹速放到能看清的档位：620 时飞完 118 只要 0.19 秒，火球一闪就没了
        this.shots.push({
          x: u.x, y: u.y - 6, tgt: t, dmg,
          originX: u.x, originY: u.y, origin: this.mapPosition(u), originHeight: this.elevationAt(u.x, u.y, u) + 12,
          side: u.side, sp: 320, kind: 'spell', from: u,
          skill: s, school: s.fxSchool, style: s.style || 'arrow',
        });
        // 读满条这一刻给一圈发射闪光，明确告诉玩家「这一发放出去了」
        this.fx.push({ kind: 'cast', x: u.x, y: u.y - 10, ...this.mapPosition(u), t: 0, color: cls.color });
      } else {
        u.swing = 1;
        this.recordAttackTravel(u, t, s);
        this.applySkillHit(u, t, s, dmg);
        this.fx.push({ kind: 'slash', x: (u.x + t.x) / 2, y: (u.y + t.y) / 2 - 8, ...this.mapPosition(u), t: 0, ang: Math.atan2(t.y - u.y, t.x - u.x) });
      }
    }
    this.fx.push({ kind: 'skill', soft: !u.castBurst, x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: s.name, color: cls.color });
  },

  /* 治疗链的视觉：把「施法者 → 第一个 → 第二个 → 第三个」串成一条路径，
     绘制层按段依次点亮，配上头顶序号，一眼看出这一链奶到了谁。 */
  recordHealingChain(u, list, skill) {
    if (list.length === 1) this.recordSkillTravel(u, list[0], skill, skill.fxSchool || 'holy');
    else if (list.length > 1) this.pushChainFx(u, list, skill.fxSchool, true);
  },

  pushChainFx(u, list, school, showTravel = false) {
    const pts = [{ x: u.x, y: u.y - 10, ...this.mapPosition(u), worldY: u.y }];
    for (const o of list) pts.push({ x: o.x, y: o.y - 12, ...this.mapPosition(o), worldY: o.y });
    this.fx.push({ kind: 'healchain', school, pts,
      travelPoints: showTravel ? [u, ...list].map(unit => this.skillTravelPoint(unit)) : null,
      t: 0, side: u.side, color: (CLASSES[u.cls] || CLASSES.warrior).color });
  },

  /* 治疗链选人：ordered 已按「该奶谁」排好序，从这个顺序里按跳距贪心取人。
     第 1 跳限制施法距离，之后每跳只允许跳到上一个目标 jump 距离内 ——
     链子才会贴着人群一节一节传过去，而不是随手甩到后排。 */
  chainPick(u, ordered, h) {
    const cnt = Math.min(h.targets || 1, ordered.length);
    const out = [];
    let prev = u;
    for (let i = 0; i < cnt; i++) {
      const R = i === 0 ? (h.range || HEAL_RANGE) : (h.jump || HEAL_RANGE);
      let pick = null;
      for (const o of ordered) {
        if (out.indexOf(o) >= 0) continue;
        if (this.distanceBetween(prev, o) > R) continue;
        pick = o;
        break;
      }
      if (!pick) break;
      out.push(pick);
      prev = pick;
    }
    return out;
  },

  /* 混合职业无 CD 治疗：治疗链跳 3 人递减 15/7.5/3.75%；愈合带 5 秒 HoT 共 10% */
  castHeal(u, manual = null) {
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    if (this.t < (u.silenceT || 0)) return false;
    const h = manual?.skill || cls.skills?.heal;
    if (!h) return false;
    /* 回响：核心治疗有独立 CD 与精华消耗 —— 攒不到精华就回头打活化烈焰攒资源 */
    if (h.cd && this.t < (u.atkCd[h.name] || 0)) return false;
    if (h.cost && u.rage < h.cost) return false;
    /* 恩护·梦境吐息（蓄力锥形群疗）：≥2 名队友掉血且自身 45 内无敌（蓄得满）
       才放 —— 贴脸时 AI 蓄不满，宁可读回响。 */
    const br = cls.skills && cls.skills.breath;
    if (!manual && br && !u.castKind && this.t >= (u.atkCd[br.name] || 0)
        && u.rage >= (br.cost || 0) && this.foesNear(u, 45) === 0) {
      const inR = [];
      for (const o of this.units) {
        if (o.dead || o.side !== u.side || o.hp >= o.maxHp * 0.95) continue;
        if (dist(u.x, u.y, o.x, o.y) > (br.range || HEAL_RANGE)) continue;
        inR.push(o);
      }
      if (inR.length >= (br.minTargets || 2)) {
        if (br.cost) u.rage -= br.cost;
        u.atkCd[br.name] = this.t + br.cd;
        inR.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
        this.beginCast(u, 'heal', br, false, null, inR);
        return true;
      }
    }
    const friends = [];
    for (const o of this.units) {
      if (o.dead || o.side !== u.side || o.hp >= o.maxHp && o !== manual?.target) continue;
      if (this.distanceBetween(u, o) > (h.range || HEAL_RANGE)) continue;
      if (manual && (!this.targetableForControl(u, o) || o !== u && !this.controlSight(u, o))) continue;
      friends.push(o);
    }
    const shock = cls.skills.burst;
    if (!manual && shock?.swiftHeal && this.t >= u.burstCd) {
      /* 震击的道标账：奶友（挂/续道标）还是伤敌（攒能）——
         有残血队友或当前无道标时倾向奶友；有道标且无人告急就留着伤敌，
         道标自然过期是设计内节奏，不必为续而续。
         无人掉血时也要能挂道标：从治疗范围内全体友军（含自己）里挑挂点，
         优先贴脸的近战（承伤位，道标镜像收益最高）。 */
      const top = friends[0]
        || this.units.filter(o => !o.dead && o.side === u.side
          && this.distanceBetween(u, o) <= (shock.allyRange || HEAL_RANGE))
          .sort((a, b) => (a.id === u.id ? 1 : 0) - (b.id === u.id ? 1 : 0)
            || a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (top) {
        const needAlly = top.hp / top.maxHp < 0.75
          || !(u.beaconTgt && this.t < (u.beaconUntil || 0));
        if (needAlly) {
          this.dismount(u);
          this.playSpellPose(u, shock, shock.style);
          u.burstCd = this.t + shock.cd;
          u.cd = ROLES[u.role].cd;
          this.healWithAttack(u, top, shock);
          this.stat.heals++;
          return true;
        }
      }
    }
    if (!friends.length) return false;
    if (manual && !friends.includes(manual.target)) return false;
    /* 恢复德：以 HoT 为主。和别的治疗「读到血线才奶一口」不同，它要在掉血
       之前就把 HoT 铺上去（预铺），所以选人看的是「缺口 + HoT 覆盖薄」，
       一次给目标补齐 heal.hots 里所有持续治疗；绽放叠层、回春/愈合各跳各的。
       血量门槛因此放宽到 h.at（通常 0.9），自己非濒死时排到最后。 */
    if (h.hots && h.hots.length) {
      friends.sort((a, b) => {
        if (a.id !== u.id && b.id === u.id) return -1;
        if (a.id === u.id && b.id !== u.id) return 1;
        const cov = o => {
          let s = 0;
          for (const x of o.hots) if (x.until > this.t) s += x.dps * (x.until - this.t);
          return s / o.maxHp;
        };
        return (a.hp / a.maxHp + cov(a) * 0.25) - (b.hp / b.maxHp + cov(b) * 0.25);
      });
      if (!manual && friends[0].hp / friends[0].maxHp > (h.at || 0.92)) return false;
      this.dismount(u);
      this.playSpellPose(u, h, 'nature');
      const t = manual?.target || friends[0];
      this.recordSkillTravel(u, t, h, h.fxSchool || 'nature');
      if (h.pct) this.heal(t, t.maxHp * h.pct, u);
      for (const cfg of h.hots) this.addHot(t, cfg, u, h);
      this.emitSkillEffect(u, h, 'heal', t);
      u.cd = Math.max(ROLES[u.role].cd * (0.9 + Math.random() * 0.2), h.cd || 0);
      this.stat.heals++;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: h.name, color: cls.color });
      return true;
    }
    friends.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
    if (!manual && friends[0].hp / friends[0].maxHp > (h.at || 0.65)) return false;
    /* 治疗职业的本职是奶队友：只要自己没到濒死，就把队友排到自己前面。
       以前纯按血量排，自己掉一点血就永远先奶自己，看着像「只会给自己加血」。 */
    const self = friends.find(o => o.id === u.id);
    const selfCritical = self && self.hp / self.maxHp < 0.35;
    if (!selfCritical) {
      friends.sort((a, b) => (a.id === u.id ? 1 : 0) - (b.id === u.id ? 1 : 0)
        || a.hp / a.maxHp - b.hp / b.maxHp);
    }
    if (manual) {
      friends.splice(friends.indexOf(manual.target), 1);
      friends.unshift(manual.target);
    }
    /* 治疗链要「一节一节贴着人跳」：第一跳 40 码内挑最该奶的，之后每跳只
       在上一个目标 jump（12.5 码）内找。以前是三个人各自只要离萨满 40 码就算，
       结果第二三跳最远能甩到 43 码外，链子横跨半个战场，跟链子没关系。 */
    const chain = (h.targets || 1) > 1;
    let picks = chain
      ? this.chainPick(u, friends, h)
      : friends.slice(0, Math.min(h.targets || 1, friends.length));
    if (!picks.length) return false;
    /* 时光停滞：回响双倍目标 */
    if (this.t < (u.timeStopT || 0)) {
      const extra = friends.filter(o => picks.indexOf(o) < 0);
      picks = picks.concat(extra.slice(0, picks.length));
    }
    /* 只奶自己的时候，血还没掉到 selfAt 就先还手。
       治疗本身不设冷却（独自面对输出时血线要撑得住），但「每帧都先满足
       自愈」会让混合职业一刀不出：被贴着打就全程读条，别人也打不死它，
       它也不打人。留一个自愈阈值，血线在阈值上方时正常输出。 */
    if (!manual && picks.length === 1 && picks[0] === u
        && u.hp / u.maxHp > (h.selfAt != null ? h.selfAt : 0.55)) return false;
    this.dismount(u);
    const cnt = picks.length;
    /* 雷光聚神茶：下一次治疗瞬发且 ×1.5。趁还没读条把 h 换成一个临时副本，
       不污染 CLASSES 里的数据。用完即清，CD 15 秒不能连发。 */
    let hh = h;
    if (this.t < (u.teaT || 0)) {
      hh = Object.assign({}, h, { cast: 0, pct: h.pct * (u.teaMul || 1.5) });
      u.teaT = 0;
    }
    /* 奶骑闪现三态：满 3 圣能 → 神光术（瞬发 ×2，耗 3 能，优先级最高）；
       震击触发窗 → 圣光术（瞬发 ×1.5）；都不满足 → 圣光闪现读条 12%。
       形态升级连名字进化，战斗日志可直接看出奶骑当前处在哪个形态档。 */
    if (hh.hp3 && (u.rage || 0) >= (hh.hp3.cost || 3)) {
      hh = Object.assign({}, hh, { cast: 0, pct: hh.pct * hh.hp3.pctMul, name: hh.hp3.name, cost: hh.hp3.cost });
      u.godLightCount = (u.godLightCount || 0) + 1;
    } else if (this.t < (u.swiftHealT || 0) && hh.hp1) {
      hh = Object.assign({}, hh, { cast: 0, pct: hh.pct * hh.hp1.pctMul, name: hh.hp1.name });
      u.swiftHealT = 0;
      u.holyLightCount = (u.holyLightCount || 0) + 1;
    } else if (this.t < (u.swiftHealT || 0)) {
      hh = { ...hh, cast: 0 };
      u.swiftHealT = 0;
    } else if (hh.hp3) {
      u.flashReadCount = (u.flashReadCount || 0) + 1;   // 三态都未触发：读条闪现
    }
    if (hh.cost) u.rage -= hh.cost;
    if (hh.cd) u.atkCd[hh.name] = this.t + hh.cd;
    if (hh.cast) {
      this.beginCast(u, 'heal', hh, false, null, picks, 0, manual && { ...manual, deaths: manual.target.deaths });
      return true;
    }
    this.playSpellPose(u, hh, 'holy');
    const chainHit = [];
    for (let i = 0; i < cnt; i++) {
      const o = picks[i];
      // 链子逐跳递减（falloff），自己那一跳不打折：自愈不设冷却也不降价
      const pct = hh.pct * Math.pow(hh.falloff || 1, i);
      if (!chain) this.recordSkillTravel(u, o, hh, hh.fxSchool || 'holy');
      this.heal(o, o.maxHp * pct, u);
      if (hh.echoMark) { u.echoTgt = o.id; u.echoTgtUntil = this.t + 15;
        this.fx.push({ kind: 'skill', soft: true, x: o.x, y: o.y - 28, t: 0, text: '回响', color: '#7CE0B8' }); }
      /* 复苏之雾：给目标挂雾。标记数限制 mist.max，超过就把最老的挤掉 ——
         用 mistT 最早到期当"最老"的判据。 */
      if (hh.mist && u.mistDur > 0) {
        let marked = 0;
        for (const q of this.units) {
          if (!q.dead && q.side === u.side && q.mistBy === u.id && this.t < q.mistT) marked++;
        }
        if (marked >= (hh.mist.max || 3) && o.mistBy !== u.id) {
          let old = null, soon = Infinity;
          for (const q of this.units) {
            if (q.dead || q.side !== u.side || q.mistBy !== u.id || q === o) continue;
            if (q.mistT < soon) { soon = q.mistT; old = q; }
          }
          if (old) { old.mistT = 0; old.mistBy = 0; }
        }
        o.mistT = this.t + (hh.mist.dur || u.mistDur);
        o.mistBy = u.id;
        o.mistMul = hh.mist.mul || 0.35;
      }
      if (h.hot) this.addHot(o, Object.assign({ key: 'regrow' }, h.hot), u);
      chainHit.push(o);
      this.fx.push({
        kind: 'heal', ...skillVisualEvent(u, h), school: h.fxSchool, x: o.x, y: o.y - 14, ...this.mapPosition(o), worldY: o.y, t: 0, side: u.side,
        fromX: u.x, fromY: u.y - 10, ally: o.id !== u.id,
        chain: (h.targets || 1) > 1 ? i : null, pct,
      });
    }
    if (chain) this.recordHealingChain(u, chainHit, hh);
    // 瞬发治疗的出手间隔：技能自带 cd 就按它，否则跟普攻间隔一致
    u.cd = Math.max(ROLES[u.role].cd * (0.9 + Math.random() * 0.2), h.cd || 0);
    this.stat.heals++;
    this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: h.name, color: cls.color });
    return true;
  },

  /* 就近上岸点：从当前位置向外螺旋搜索第一块陆地（上限 170px）。
     结果缓存 1.5 秒，避免每帧重搜抖动换向。找不到返回 null。 */
  shoreGoal(u) {
    if (u.shoreT && this.t < u.shoreT && u.shorePt) return u.shorePt;
    for (let r = 24; r <= 170; r += 18) {
      for (let k = 0; k < 10; k++) {
        const ang = (u.id * 2.39996) + (k * Math.PI * 2) / 10;
        const x = u.x + Math.cos(ang) * r, y = u.y + Math.sin(ang) * r;
        if (!this.inWater(x, y)) {
          u.shorePt = { x, y };
          u.shoreT = this.t + 1.5;
          return u.shorePt;
        }
      }
    }
    return null;
  },

  /* 治疗风筝闸：近战（盗贼/熊/战士）贴脸抽治疗时，治疗不该顶着刀站桩读条。
     有人濒死（<30%）例外 —— 治疗职业的取舍本来就是「死人比掉血更贵」，
     真要抬人时贴脸也得读完。没有濒死队友就先拉开身位再奶。
     返回 true = 本帧已处理（风筝移动），调用方不要再 castHeal。 */
  healerKiteOrHeal(u, dt) {
    const cls = CLASSES[u.cls] || {};
    if (!(cls.skills && cls.skills.heal)) return false;   // 不是治疗
    if (this.t < (u.rootT || 0) || u.castKind || u.state === 'capture') return false;
    // 三角检定：有濒死队友在治疗范围内 → 优先抬人，不风筝
    const h = cls.skills.heal;
    const range = h.range || HEAL_RANGE;
    for (const o of this.units) {
      if (o.dead || o.side !== u.side || o.id === u.id) continue;
      if (o.hp / o.maxHp < 0.30 && this.distanceBetween(u, o) <= range) return false;
    }
    // 找贴身威胁：近战 55px 内/近 2s 打过我；孤立治疗（260px 内无队友）
    // 被远程点名也走 —— 1v1 没人奶，靠自愈循环永远打不死对方，跑才是活路
    let foe = null, bd = 1e9;
    const recentlyHit = this.t - (u.dmgT || -9) < 2;
    let isolated = true;
    for (const o of this.units) {
      if (o.dead || o.side !== u.side || o.id === u.id) continue;
      if (this.distanceBetween(o, u) < 260) { isolated = false; break; }
    }
    for (const o of this.units) {
      if (o.dead || o.side === u.side) continue;
      const d = this.distanceBetween(o, u);
      if (d > 100) continue;
      const meleePress = o.role === 'melee' && (d < 55 || (recentlyHit && (o.id === u.lastHitId || o.tgt === u)));
      const rangedPress = isolated && o.role === 'ranged' && recentlyHit && (o.id === u.lastHitId || o.tgt === u);
      if (meleePress || rangedPress) {
        if (d < bd) { bd = d; foe = o; }
      }
    }
    if (!foe) return false;
    const kite = u.kite == null ? 0.5 : u.kite;
    this.moveAway(u, foe.x - u.x, foe.y - u.y, dt, Math.max(kite, 0.55));
    return true;
  },

  /* 出手时的被动乘数：条件增伤（处决：打残血更疼）+ 触发增伤（复仇：挨打后一下）。
     复仇是一次性的，算进去就清空窗口 —— 不这样的话「挨打」等于永久 +25%。
     只有填了 key 的被动才生效，没填的职业一律返回 1，行为与改动前一致。
     注意：vengT 窗口是 hurt() 给「所有挨打的人」挂的，增伤必须再过 u.vengVal
     这道门；早期写成 `u.vengVal || 0.25` 让没被动的职业白嫖 25%，已修。 */
  passiveMul(u, t) {
    let m = 1;
    if (u.execVal && t && !t.dead && t.hp / t.maxHp <= u.execAt) m *= 1 + u.execVal;
    if (u.vengVal && this.t < u.vengT) {
      m *= 1 + u.vengVal;
      u.vengT = 0;
    }
    /* 痛苦术黑暗契约：自己血越低，伤害越高（最多 20%） */
    if (u.darkPactVal && u.hp > 0 && u.hp < u.maxHp) {
      const low = 1 - u.hp / u.maxHp;
      m *= 1 + u.darkPactVal * Math.min(1, low / 0.5);
    }
    /* 唤魔师高地专精：站坡道/高台打人更疼 */
    if (u.highDmgBonus && u.h === 'r') m *= 1 + u.highDmgBonus;
    /* 定罪（惩戒骑）：被挂罪印的目标输出 -3%/层；宣判=惩戒骑下一击 +25%。 */
    if (this.t < (u.sinT || 0) && u.sinStacksN) m *= 1 - (u.sinPct || 0.03) * u.sinStacksN;
    if (u.martyrVal && this.foesNear(u, u.martyrR) >= u.martyrMin) m *= 1 + u.martyrVal;
    if (t && t.sinJudge && this.t < (t.sinT || 0) && u.sinJudgeVal) m *= 1 + u.sinJudgeVal;
    /* 亡语·滚雪球（邪DK）：每层伤害 +2%（上限 10 层），20s 无新死亡清零。 */
    if (u.snowVal && u.snowStacks) m *= 1 + u.snowVal * u.snowStacks;
    /* 骸骨壁垒（邪DK）：每层伤害 +3%（受伤端与消耗在 hurt()）。 */
    if (u.boneMax && u.boneStacks) m *= 1 + (u.boneVal || 0.03) * u.boneStacks;
    return m;
  },

  /* 技能专属乘数：和被动乘数分开，避免把「条件技能」写进通用乘数链。 */
  skillMul(u, t, s) {
    let m = 1;
    if (!s || !t) return m;
    /* 突然死亡（武器战）：亮着时打致死打击 —— 这次伤害 +30%（免耗在 melee 结算） */
    if (u.sdArmed && s.healCut) m *= u.sdBonus || 1.30;
    /* 生命之树形态（恢复德）：治疗提高的代价 —— 输出伤害 -15%（平砍与技能共用）。 */
    if (u.treeDmgMul) m *= 1 + u.treeDmgMul;
    /* 枭兽形态：法术伤害 +8%（带 style 的都是法术技能，物理平砍 style 为空） */
    if (s.style && u.spellBonus) m *= 1 + u.spellBonus;
    if (s.dotDmgBonus && this.hasOwnDot(t, u, s.dotBonusName || '月火术'))
      m *= 1 + s.dotDmgBonus;
    const rooted = this.t < (t.rootT || 0) || this.t < (t.ccT || 0);
    if (s.hotStreak && s.cast === 0) m *= (u.hotStreakMul || 1.30);
    if (s.iceLance) {
      if (this.t < (t.slowT || 0)) m *= 1.60;
      if (this.t < (u.fingerT || 0)) m *= (u.fingerMul || 1.60);
      if (rooted) m *= 1 + (u.shatterVal || 0.30);
    }
    if (s.shatter && rooted) m *= 1 + (u.shatterVal || 0.30);
    if (s.immolateBonus && this.hasOwnDot(t, u, '献祭')) m *= 1 + s.immolateBonus;
    if (s.mongoose && this.t < u.mongooseT) m *= 1 + s.mongoose.bonus * u.mongooseStacks;
    if (s.markBonus && this.t < (t.dragonMarkT || 0) && t.dragonMarkBy === u) m *= 1 + (s.markBonus || 0.40);
    if (s.consumeImmolate && this.hasOwnDot(t, u, '献祭')) m *= 1 + s.consumeImmolate;
    if (s.charge || s.chargeHeal) {
      /* 通用蓄力档位：低 60% / 中 100% / 满 150%（beginCast 按安全程度定档，
         大招窗口内强制满蓄）。范围、持续时间、数值全部按倍率同步。 */
      const tier = Math.min(3, Math.max(1, u.chargeTier || 1));
      u.chargeTier = tier;
      m *= [0.6, 1, 1.5][tier - 1];
    }
    return m;
  },

  /* 生存槽：血线到点就开。单独拆出来是为了让它在「自愈读条」之前判断 ——
     以前治疗职业血量一低就先读圣光闪现，生存技能永远轮不到，等于没装。 */
  /* 守护德铁鬃：没有 CD，怒气够就花 40 叠一层减伤。
     · 每层独立记到期时刻（8 秒），各自过期，可叠加（上限 maxStack）
     · 只在交战中叠（有目标或刚挨打），脱战不空耗怒气
     · 用 furAt 做 0.4 秒节流，免得一帧内把攒的怒气一次花光 */
  tryFur(u, manual = false) {
    const fur = ((CLASSES[u.cls] || {}).skills || {}).fur;
    if (!fur) return false;
    const cost = fur.cost || 40;
    if (u.rage < cost || this.t < (u.furAt || 0)) return false;
    if (!manual && !u.tgt && u.engaged <= 0) return false;
    // 先清掉过期层，再判断上限
    const dur = fur.dur || 8;
    u.furStacks = (u.furStacks || []).filter(exp => exp > this.t);
    const cap = fur.maxStack || 6;
    if (u.furStacks.length >= cap) return false;
    u.rage -= cost;
    u.furStacks.push(this.t + dur);
    u.furAt = this.t + 0.4;
    this.emitSkillEffect(u, fur, 'activate');
    this.stat.skills = (this.stat.skills || 0) + 1;
    this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: fur.name, color: (CLASSES[u.cls] || {}).color });
    return true;
  },

  trySurvival(u, tgt, d, manual = false, yaw) {
    const sv = ((CLASSES[u.cls] || {}).skills || {}).survival;
    if (!sv || this.t < u.survCd) return false;
    /* 治疗宠物（兽王猎）：宠物血量偏低、且周围相对安全（近处无敌人）才用。
       受击会打断 —— 用「本帧周围有敌人就不施放」近似，不引入新的读条分支。 */
    if (sv.kind === 'healpet') {
      const p = u.pet;
      if (!p || p.state === 'dead' || (!manual && p.hp / p.maxHp > (sv.at || 0.55))) return false;
      if (!manual && this.foesNear(u, 90) > 0) return false;
      this.playSpellPose(u, sv, 'nature');
      this.recordSkillTravel(u, p, sv, 'nature', { to: this.skillTravelPoint(p, 6) });
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * (sv.heal || 0.30));
      u.survCd = this.t + sv.cd;
      this.fx.push({ kind: 'heal', x: p.x, y: p.y - 12, worldY: p.y, ...this.mapPosition(p), t: 0, side: u.side, ...skillVisualEvent(u, sv), pct: sv.heal || 0.30 });
      this.pushEvent((CLASSES[u.cls] || {}).name + '·治疗宠物');
      this.stat.skills = (this.stat.skills || 0) + 1;
      return true;
    }
    /* 月神铠甲（平衡德）：护盾流自保。血线到点（被贴脸）就开 ——
       6 秒护盾吸收 18% 最大生命、月火 DoT 伤害 +25%、受到的减速/击退
       时长减半（ccDur/ccDist 全局接入），到期再对周围 8 码补一发 AoE。
       结束 AoE 的到期时刻写在 moonArmorEndT，由 updateUnit 结算，
       用 moonArmorFired 防止同一窗口重复触发。 */
    if (sv.kind === 'moonarmor') {
      if (!manual && u.hp / u.maxHp > (sv.at || 0.55)) return false;
      this.playSpellPose(u, sv, 'arcane');
      u.moonArmorT = this.t + (sv.dur || 6);
      u.moonDotBoost = sv.moonDotBoost || 0;
      u.moonArmorEndT = this.t + (sv.dur || 6);
      u.moonArmorEndAoe = sv.endAoe || 0;
      u.moonArmorEndDmg = sv.endDmg || 0;
      u.moonArmorEndSlow = sv.endSlow || 0;
      u.moonArmorEndSlowMul = sv.endSlowMul || 0.70;
      u.moonArmorFired = false;
      if (sv.shield) { u.shieldHp = Math.max(u.shieldHp, u.maxHp * sv.shield); u.shieldT = this.t + (sv.dur || 6); }
      u.survCd = this.t + sv.cd;
      u.cd = Math.max(u.cd, 0.55);
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sv.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    /* 痛苦压制（guard）：保的是「最危险的队友」，不是自己。队友血到线就开，
       自己血到线也能用（自己也算候选），但只看血量比例最低的那个。 */
    /* 业报之触（踏风）：低血时开 6 秒池子，挨的打一半存起来。
       和减伤不同——它是「把伤害还回去」，越被围越划算。
       必须先过血线检查，否则满血也会开、并且每帧抢占掉其它战术槽。 */
    if (sv.kind === 'karma') {
      if (!manual && u.hp / u.maxHp > (sv.at || 0.45)) return false;
      this.playSpellPose(u, sv, 'nature');
      u.karmaT = this.t + (sv.karmaT || 6);
      u.karmaPool = 0;
      u.karmaBack = sv.karmaBack || 0.8;
      u.karmaRange = sv.range || 80;
      this.emitSkillEffect(u, sv, 'activate');
      u.survCd = this.t + sv.cd;
      u.cd = Math.max(u.cd, 0.55);
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sv.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    /* 战栗图腾（恢复萨）：只在自己被控时交，解自身控制 + 3 秒免控。
       不群疗 —— 它是解控技，不是第二个还魂术。 */
    if (sv.kind === 'tremor') {
      if (this.t >= u.ccT && this.t >= (u.blindT || 0)) return false;
      this.playSpellPose(u, sv, 'earth');
      u.ccT = 0; u.ccCount = 0; u.ccLastT = -99;
      u.blindT = 0; u.rootT = 0; u.silenceT = 0;
      u.ccImmuneT = this.t + (sv.ccImmune || 3);
      u.survCd = this.t + sv.cd;
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sv.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    /* 还魂术（织雾）：群疗 + 解全队控制。判定用「最危险队友血量」，
       只有真有人撑不住才用 40 秒 CD，不当普通群疗刷。 */
    if (sv.kind === 'revival') {
      let worst = 2, any = false;
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > (sv.healRange || 100)) continue;
        const r = o.hp / o.maxHp;
        if (r < worst) worst = r;
        if (r < (o.id === u.id ? 0.5 : (sv.at || 0.62))) any = true;
      }
      if (!any && !manual) return false;
      this.playSpellPose(u, sv, 'nature');
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > (sv.healRange || 100)) continue;
        this.heal(o, o.maxHp * (sv.groupHeal || 0.12), u);
        if (sv.dispel) {
          o.ccT = 0; o.ccCount = 0; o.ccLastT = -99;
          o.rootT = 0; o.silenceT = 0; o.slowT = 0; o.blindT = 0;
        }
        this.fx.push({ kind: 'heal', x: o.x, y: o.y - 14, worldY: o.y, ...this.mapPosition(o), t: 0, side: u.side, ...skillVisualEvent(u, sv), pct: sv.groupHeal });
      }
      u.survCd = this.t + sv.cd;
      u.cd = Math.max(u.cd, 0.55);
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.stat.heals++;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sv.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    /* 时间膨胀：接下来 5 秒的爆发伤害减半，另一半转成 8 秒 DoT 延后结算。 */
    if (sv.kind === 'dilate') {
      if (!manual && u.hp / u.maxHp > (sv.at || 0.45)) return false;
      this.playSpellPose(u, sv, 'arcane');
      u.dilateT = this.t + (sv.dur || 5);
      u.dilateDot = sv.convert || 0.50;
      u.survCd = this.t + sv.cd;
      u.cd = Math.max(u.cd, 0.55);
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sv.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    /* 鳞片屏障（恩护）：高额护盾；护盾存续期间蓄力吐息不会被伤害打断
       （伤害本来就不打断蓄力，护盾的真实价值是硬吃爆发保住读条）。 */
    if (sv.kind === 'scaleshield') {
      if (!manual && u.hp / u.maxHp > (sv.at || 0.50)) return false;
      this.playSpellPose(u, sv, 'nature');
      u.shieldHp = Math.max(u.shieldHp, u.maxHp * (sv.shield || 0.30));
      u.shieldT = this.t + (sv.shieldT || 8);
      this.emitSkillEffect(u, sv, 'activate');
      u.survCd = this.t + sv.cd;
      u.cd = Math.max(u.cd, 0.55);
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, t: 0, text: sv.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    /* 神圣庇佑（惩戒骑）：-30% 受伤 6s + 50% HP 护盾；盾破/到期反炸
       （破盾即时引爆在 hurt 的护盾分支，到期引爆在 updateUnit）。 */
    if (sv.kind === 'blessing') {
      /* 辟法护罩（邪DK）：霜狼长局阈值放宽（frostpassAt）；noBlast=盾不反炸
         （与惩戒骑盾破反炸分家）；ccImmune=期间全类型免控。 */
      const blessAt = this.battlefield === 'frostpass' && sv.frostpassAt ? sv.frostpassAt : (sv.at || 0.45);
      if (!manual && u.hp / u.maxHp > blessAt) return false;
      this.playSpellPose(u, sv, 'holy');
      u.blessT = this.t + (sv.drT || 6);
      u.blessDRMul = 1 - (sv.dr || 0.30);
      u.shieldHp = Math.max(u.shieldHp, u.maxHp * (sv.shield || 0.50));
      u.shieldT = this.t + (sv.drT || 6);
      u.blessShield = !sv.noBlast;
      if (sv.ccImmune) u.ccImmuneT = this.t + sv.ccImmune;
      u.blessAbsorb = 0;
      this.emitSkillEffect(u, sv, 'activate');
      u.survCd = this.t + sv.cd;
      u.cd = Math.max(u.cd, 0.55);
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, t: 0, text: sv.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    if (sv.kind === 'guard') {
      let best = manual ? tgt : null, worst = sv.allyAt || 0.55;
      for (const o of manual ? [] : this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > (sv.range || HEAL_RANGE)) continue;
        const r = o.hp / o.maxHp;
        const th = o.id === u.id ? (sv.selfAt || 0.40) : worst;
        if (r > th || r >= worst) continue;
        if (r < worst) { worst = r; best = o; }
      }
      if (!best) return false;
      this.playSpellPose(u, sv, u.cls === 'rdruid' ? 'nature' : 'holy');
      this.recordSkillTravel(u, best, sv, u.cls === 'rdruid' ? 'nature' : 'holy');
      best.drT = this.t + (sv.drT || 6);
      best.dr = 1 - (sv.dr || 0.50);
      this.emitSkillEffect(u, sv, 'activate', best);
      u.survCd = this.t + sv.cd;
      u.cd = Math.max(u.cd, 0.55);
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.fx.push({ kind: 'skill', x: best.x, y: best.y - 18, ...this.mapPosition(best), t: 0, text: sv.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    if (!manual && u.hp / u.maxHp > (sv.at || 0.45)) return false;
    this.castTactical(u, tgt, sv, manual ? yaw : undefined);
    u.survCd = this.t + sv.cd;
    return true;
  },

  /* 杀戮机器：命中时先吃掉已攒的窗口，没窗口才掷 15% 给「下一击」。
     下一次出手直接 consume，不会同一次双吃。 */
  rollProc(u) {
    if (this.t < (u.procT || 0)) {
      const m = u.procMul || 1.6;
      u.procT = 0;
      return m;
    }
    if (u.procChance > 0 && Math.random() < u.procChance) {
      u.procT = this.t + 6;
      u.procMul = 1 + (u.procBonus || 0.6);
    }
    return 1;
  },

  /* ---------------- 战术技能 ----------------
     四个槽（survival / support / tactical / mobility），按「活着 > 保人 > 控住 > 够得着」排序。
     每个槽只看 kind，不看职业：以后加恐惧、加盾，只加一个 kind 分支。 */
  /* 打断选人：只找正在读条/引导的敌人，射程内最近。找不到就返回 null，
     让 AI 不要把 12~24 秒 CD 浪费在一个平砍的近战身上。
     免疫与黑曜鳞片（scaleT）在选人阶段就排除，避免白交 CD。 */
  pickKickTarget(u, range) {
    const R = range || u.range;
    let pick = null, pd = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side === u.side || !o.castKind || this.isHidden(o, u)) continue;
      if (this.t < (o.immuneT || 0) || this.t < (o.scaleT || 0)) continue;
      const od = Math.hypot(o.x - u.x, o.y - u.y);
      if (od > R || od >= pd) continue;
      pick = o; pd = od;
    }
    return pick;
  },

  castSupport(u, tgt, sp, manual = false) {
    if (!sp || this.t < u.suppCd) return false;
    /* 冰冻陷阱（兽王猎）：在目标位置布置陷阱，敌人踩中冻结 4 秒。
       冻结复用 blindT（定身 + 受击立即解除 = 「受伤破冻」），守点神器；
       不打断读条、不占眩晕递减 —— 这是冰冻陷阱和胁迫的定位区别。 */
    if (sp.kind === 'freezetrap') {
      let pick = manual ? tgt : null;
      if (tgt && !tgt.dead) pick = tgt;
      if (!pick) {
        let pd = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > (sp.range || 60) || od >= pd) continue;
          pick = o; pd = od;
        }
      }
      if (!pick) return false;
      const travel = this.recordSkillTravel(u, pick, sp, 'frost', { to: this.skillTravelPoint(pick, 2) });
      this.zones.push({ x: pick.x, y: pick.y, ...this.mapPosition(pick), r: sp.r || 36, until: this.t + (sp.life || 15),
        side: u.side, kind: 'freeze', dur: sp.dur || 4, nextFx: this.t, fired: false, by: u.id, travel });
      u.suppCd = this.t + sp.cd;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
      if (u.side === 'p') this.pushEvent((CLASSES[u.cls] || {}).name + '·冰冻陷阱');
      this.stat.skills = (this.stat.skills || 0) + 1;
      return true;
    }
    /* 鬼影缠身（痛苦术）：给目标挂 8 秒鬼影——身上的持续伤害加深 30%，
       鬼影结束或目标死亡时灵魂飞回治疗术士。窗口制不刷 CD：
       AI 只对「身上有自己的 dot、还没进斩杀线（≥35%）」的目标交，
       铺 dot 越多越值得缠；放完接灵魂燃烧收割，收割的是加深过的 dot。 */
    if (sp.kind === 'haunt') {
      let pick = manual ? tgt : null;
      if (!pick) {
        let bd = 0, pd = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          if (this.t < (o.immuneT || 0)) continue;
          if (o.hp / o.maxHp < 0.35) continue;                            // 斩杀线以内留给灵魂燃烧
          if (o.hauntBy === u && this.t < (o.hauntUntil || 0)) continue;  // 自己的鬼影窗口还开着
          const od = this.distanceBetween(u, o);
          if (od > (sp.range || u.range)) continue;
          let myDots = 0;
          for (const d of o.dots) if (d.from === u && d.until > this.t) myDots++;
          if (!myDots) continue;                                          // 没铺 dot 不空放
          if (myDots > bd || (myDots === bd && od < pd)) { bd = myDots; pd = od; pick = o; }
        }
      }
      if (pick) {
        this.playSpellPose(u, sp, 'shadow');
        this.mountCombat(u);
        this.recordSkillTravel(u, pick, sp, 'shadow', { to: this.skillTravelPoint(pick, 2) });
        if (sp?.name) u['_sk_' + sp.name] = (u['_sk_' + sp.name] || 0) + 1;   // 样板间审计：施放次数
        if (sp.dmg) this.hurt(pick, u.atk * sp.dmg * INSTANT_BALANCE * (0.9 + Math.random() * 0.2), u, 'shadow');
        pick.hauntBy = u; pick.hauntUntil = this.t + (sp.ampT || 8); pick.hauntMul = sp.amp || 0.30;
        u._hauntTgt = pick; u._hauntSkill = sp;
        u.suppCd = this.t + sp.cd;
        this.fx.push({ kind: 'activate', ...skillVisualEvent(u, sp), school: 'shadow', x: pick.x, y: pick.y - 14, ...this.mapPosition(pick), t: 0 });
        this.fx.push({ kind: 'aura', ...skillVisualEvent(u, sp), school: 'shadow', x: pick.x, y: pick.y, ...this.mapPosition(pick), t: 0.4, r: 26, color: '#B04AE0' });
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        if (u.side === 'p') this.pushEvent((CLASSES[u.cls] || {}).name + '·鬼影缠身');
        this.stat.skills = (this.stat.skills || 0) + 1;
        return true;
      }
    }
    /* 恶魔之门（留档）：2026-12-06 从痛苦术替换为鬼影缠身——
       30 局对照无收益（穿门 81% 是正在交战的健康人，被往基地方向拽）。 */
    if (sp.kind === 'portal') {
      this.playSpellPose(u, sp, 'shadow');
      const pair = this.placeGate(u, sp);
      let assigned = 0;
      for (const a of this.units) {
        if (a.dead || a.side !== u.side) continue;
        if (this.distanceBetween(u, a) > 120) continue;
        if ((a.gateCd[pair.id] || 0) > this.t) continue;
        a.gate = pair; a.gateT = this.t + (sp.dur || 20);
        assigned++;
      }
      if (assigned) {
        u.suppCd = this.t + sp.cd;
        u.lastFightT = this.t;
        this.emitSkillEffect(u, sp, 'activate', pair.a);
        this.emitSkillEffect(u, sp, 'activate', pair.b);
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        return true;
      }
    }
    /* 逆转（恩护）：小治疗 + 6 秒 HoT，没有 kind 的 support 治疗走这里 */
    if (sp.hot && !sp.kind) {
      let pick = manual ? tgt : null, worst = 2;
      for (const o of manual ? [] : this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > (sp.range || HEAL_RANGE)) continue;
        const r = o.hp / o.maxHp;
        if (r > (sp.at || 0.88)) continue;
        if (r < worst) { worst = r; pick = o; }
      }
      if (pick) {
        this.playSpellPose(u, sp, 'nature');
        this.recordSkillTravel(u, pick, sp, sp.fxSchool || 'nature');
        this.heal(pick, pick.maxHp * (sp.pct || 0.10), u);
        this.addHot(pick, sp.hot, u);
        u.suppCd = this.t + (sp.allyCd || 12);
        this.fx.push({ kind: 'heal', x: pick.x, y: pick.y - 14, ...this.mapPosition(pick), t: 0, side: u.side, ...skillVisualEvent(u, sp), pct: sp.pct || 0.10 });
        return true;
      }
    }
    /* 激流（riptide，恢复萨）：瞬发治疗 + 一个 12 秒小 HoT。带 8 秒 CD，
       所以不会像普通瞬发治疗那样每帧刷屏。找最危险的队友（自己也算）。 */
    if (sp.kind === 'riptide') {
      let pick = manual ? tgt : null, worst = 2;
      for (const o of manual ? [] : this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > (sp.range || HEAL_RANGE)) continue;
        const r = o.hp / o.maxHp;
        const th = o.id === u.id ? (sp.selfAt || 0.60) : (sp.allyAt || 0.90);
        if (r > th) continue;
        const score = r - (o.id === u.id ? 0.05 : 0);
        if (score < worst) { worst = score; pick = o; }
      }
      if (pick) {
        this.playSpellPose(u, sp, 'water');
        this.recordSkillTravel(u, pick, sp, sp.fxSchool || 'water');
        this.heal(pick, pick.maxHp * (sp.pct || 0.10), u);
        if (sp.hot) this.addHot(pick, sp.hot, u);
        u.suppCd = this.t + sp.cd;
        u.lastFightT = this.t;
        this.fx.push({ kind: 'heal', ...skillVisualEvent(u, sp), school: sp.fxSchool, x: pick.x, y: pick.y - 14, ...this.mapPosition(pick), worldY: pick.y, t: 0, side: u.side,
                       fromX: u.x, fromY: u.y - 10, ally: pick.id !== u.id, pct: sp.pct || 0.10 });
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        this.stat.heals = (this.stat.heals || 0) + 1;
        return true;
      }
    }
    /* 雷霆风暴（stormburst，元素萨）：以自己为圆心把范围内敌人一起击退
       + 减速。是近战贴脸时的自保技，只有圈里真有敌人才交 CD，别空放。
       击退写坐标（不是力），每帧移动由寻路兜底；减速走 slowT/slowMul。 */
    if (sp.kind === 'stormburst') {
      const R = sp.r || 30;
      let any = false;
      for (const o of this.units) {
        if (o.dead || o.side === u.side) continue;
        if (this.distanceBetween(u, o) > R) continue;
        if (this.t < (o.immuneT || 0)) continue;   // 圣盾/无敌不吃击退减速
        const dx = o.x - u.x, dy = o.y - u.y;
        const d = Math.hypot(dx, dy) || 1;
        const kn = this.ccDist(o, sp.knock || 48);
        /* 雷霆风暴推人下台：起点在台地、沿 o-u 方向推到低处才摔 */
        const impact = this.prepareKnockback(u, o, kn);
        this.displace(o, clamp(o.x + dx / d * kn, 20, this.field.w - 20),
          clamp(o.y + dy / d * kn, 20, this.field.h - 20), impact);
        o.h = this.layerAt(o.x, o.y, o); o.nav = null;
        o.slowT = Math.max(o.slowT || 0, this.t + this.ccDur(o, sp.slow || 4));
        o.slowMul = Math.min(o.slowMul || 0.78, sp.slowMul || 0.50);
        this.finishKnockback(u, o, impact);
        any = true;
      }
      if (any || manual) {
        this.playSpellPose(u, sp, 'lightning');
        u.suppCd = this.t + sp.cd;
        u.lastFightT = this.t;
        this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, sp), school: sp.fxSchool || sp.style, x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: R, color: (CLASSES[u.cls] || {}).color });
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        if (u.side === 'p') this.pushEvent((CLASSES[u.cls] || {}).name + '·雷霆风暴 · 击退减速');
        this.stat.skills = (this.stat.skills || 0) + 1;
        return true;
      }
    }
    /* 图腾功能槽（增强）：风怒图腾，交战里顺手插，别空放。 */
    if (sp.totem && !sp.kind) {
      let engaged = false;
      for (const o of this.units) {
        if (o.dead || o.side === u.side) continue;
        if (this.distanceBetween(u, o) <= 130) { engaged = true; break; }
      }
      if (engaged || manual) {
        this.playSpellPose(u, sp, 'nature');
        this.placeTotem(u, sp.totem, sp);
        u.suppCd = this.t + sp.cd;
        u.lastFightT = this.t;
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        this.stat.skills = (this.stat.skills || 0) + 1;
        return true;
      }
    }
    /* 雷光聚神茶（tea）：给自己蓄一发强化治疗，下次治疗瞬发且 ×1.5。
       只在队友有人掉血时蓄，免得空放浪费 15 秒 CD。 */
    if (sp.kind === 'tea') {
      let hurt = false;
      for (const o of this.units) {
        if (o.dead || o.side !== u.side || o.hp >= o.maxHp) continue;
        if (this.distanceBetween(u, o) <= HEAL_RANGE) { hurt = true; break; }
      }
      if (hurt || manual) {
        u.teaT = this.t + (sp.teaT || 8);
        u.teaMul = sp.teaMul || 1.5;
        this.emitSkillEffect(u, sp, 'activate');
        u.suppCd = this.t + sp.cd;
        u.lastFightT = this.t;
        this.stat.skills = (this.stat.skills || 0) + 1;
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        return true;
      }
    }
    /* 心灵之火（innerfire）：给自己挂限时增伤窗口，不需要目标。
       和猎人印记一样占功能槽 CD，交战里顺手开，别空放。 */
    if (sp.kind === 'innerfire') {
      this.playSpellPose(u, sp, 'holy');
      u.burstT = this.t + (sp.burstT || 8);
      u.burstMul = sp.burstMul || 1.10;
      u.burstName = sp.name || '爆发';
      u.suppCd = this.t + sp.cd;
      u.lastFightT = this.t;
      this.emitSkillEffect(u, sp, 'activate');
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    /* 狂奔怒吼（守护德）：给附近友军群体加速，交战里顺手开。
       和恢复德的 mobility 版同效果（+30%/4s），但占 support 功能槽：
       要求附近至少还有 2 个队友在往这边赶，免得空放 18 秒 CD。 */
    if (sp.kind === 'roar') {
      let mates = 0;
      for (const o of this.units) {
        if (o.dead || o.side !== u.side || o === u) continue;
        if (this.distanceBetween(u, o) <= (sp.range || HEAL_RANGE)) mates++;
      }
      if (!manual && mates < 2) return false;
      const until = this.t + (sp.hasteT || 4);
      this.emitSkillEffect(u, sp, 'activate');
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > (sp.range || HEAL_RANGE)) continue;
        o.hasteT = Math.max(o.hasteT || 0, until);
        o.hasteMul = Math.max(o.hasteMul || 0, sp.groupHaste || 0.30);
        this.fx.push({ kind: 'skill', x: o.x, y: o.y - 18, ...this.mapPosition(o), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
      }
      u.suppCd = this.t + sp.cd;
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      return true;
    }
    /* 猎人印记：给敌人挂易伤，全队跟着受益。没有队友濒死时才标，
       免得把保命槽的 CD 让给一个增伤。目标优先当前交手的人。 */
    if (sp.kind === 'mark') {
      let pick = manual ? tgt : null;
      if (tgt && !tgt.dead && this.distanceBetween(u, tgt) <= (sp.range || 140)) pick = tgt;
      else {
        /* 集火导向（评级战场特色）：优先标「队友正在集火」的目标——
           印记的价值=全队增伤，标给挨打最多的敌人兑现率最高。 */
        let bs = -Infinity;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          const dd = this.distanceBetween(u, o);
          if (dd > (sp.range || 140)) continue;
          let allies = 0;
          for (const f of this.units) if (!f.dead && f.side === u.side && f.tgt === o) allies++;
          const sc = allies * 300 - dd;
          if (sc > bs) { bs = sc; pick = o; }
        }
      }
      if (pick) {
        this.recordSkillTravel(u, pick, sp, sp.fxSchool || 'physical');
        pick.markT = this.t + (sp.dur || 6);
        pick.markDmg = sp.dmgTaken || 0.08;
        u._markN = (u._markN || 0) + 1;
        this.emitSkillEffect(u, sp, 'activate', pick);
        u.suppCd = this.t + sp.cd;
        u.cd = Math.max(u.cd, 0.55);
        u.lastFightT = this.t;
        this.stat.skills = (this.stat.skills || 0) + 1;
        this.fx.push({ kind: 'skill', x: pick.x, y: pick.y - 18, ...this.mapPosition(pick), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        return true;
      }
    }
    /* 真言术：盾：救赎的预铺手段。队友血量只要不是满的就能挂（allyAt 0.92），
       给它续上救赎标记，之后戒律牧打伤害就转成治疗。盾本身吸收 15% 生命。 */
    if (sp.kind === 'shield') {
      let best = manual ? tgt : null, worst = 2;
      for (const o of manual ? [] : this.units) {
        if (o.dead || o.side !== u.side) continue;
        const r = o.hp / o.maxHp;
        const th = o.id === u.id ? (sp.selfAt || 0.55) : (sp.allyAt || 0.92);
        if (r > th) continue;
        if (this.distanceBetween(u, o) > (sp.range || HEAL_RANGE)) continue;
        // 救赎标记快到期、或还没挂上的人优先续，避免把盾浪费在同一人身上
        const score = r - ((o.atoneBy === u.id && this.t < o.atoneT - 3) ? 0.10 : 0);
        if (score < worst) { worst = score; best = o; }
      }
      if (best) {
        this.playSpellPose(u, sp, 'holy');
        this.recordSkillTravel(u, best, sp, sp.fxSchool || 'holy');
        const capHp = best.maxHp * (sp.shield || 0.15);
        best.shieldHp = Math.max(best.shieldHp, capHp);
        best.shieldT = this.t + (sp.shieldT || 8);
        this.emitSkillEffect(u, sp, 'activate', best);
        if (u.atonePct > 0) { best.atoneT = this.t + u.atoneDur; best.atoneBy = u.id; }
        u.suppCd = this.t + sp.cd;
        u.cd = Math.max(u.cd, 0.55);
        u.lastFightT = this.t;
        this.stat.skills = (this.stat.skills || 0) + 1;
        this.fx.push({ kind: 'skill', x: best.x, y: best.y - 18, ...this.mapPosition(best), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        return true;
      }
    }
    /* 激活（activate，恢复德功能槽）：点名一名队友，6 秒内 TA 的所有
       技能瞬发。优先给「正在读条」的法系/治疗 —— 把爆发窗口接在一次
       即将出手的大招上收益最高；没人读条就退而给法系/治疗；自己不吃。
       附近完全没有队友就不放，别空扔 45 秒 CD。 */
    if (sp.kind === 'activate') {
      let pick = manual ? tgt : null, best = -1;
      for (const o of manual ? [] : this.units) {
        if (o.dead || o.side !== u.side || o.id === u.id) continue;
        if (this.distanceBetween(u, o) > (sp.range || HEAL_RANGE)) continue;
        const tg = this.classTags(o);
        let sc = 0;
        if (o.castKind) sc += 100;                  // 正在读条：窗口立刻兑现
        if (tg.heal) sc += 30;                      // 治疗队友
        if (tg.caster) sc += 20;                    // 法系队友
        if (sc > best) { best = sc; pick = o; }
      }
      if (pick) {
        this.playSpellPose(u, sp, 'nature');
        pick.instantT = this.t + (sp.dur || 6);
        this.emitSkillEffect(u, sp, 'activate', pick);
        u.suppCd = this.t + sp.cd;
        u.cd = Math.max(u.cd, 0.55);
        u.lastFightT = this.t;
        this.stat.skills = (this.stat.skills || 0) + 1;
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
        this.fx.push({ kind: 'beam', pts: [{ x: u.x, y: u.y, ...this.mapPosition(u) }, { x: pick.x, y: pick.y, ...this.mapPosition(pick) }],
          travelPoints: [this.skillTravelPoint(u), this.skillTravelPoint(pick)], travelSchool: 'nature', t: 0, color: '#7CFF6B' });
        if (u.side === 'p') this.pushEvent((CLASSES[u.cls] || {}).name + '·激活 → ' + (CLASSES[pick.cls] || {}).name);
        return true;
      }
    }
    let best = manual ? tgt : null, worst = 2;
    for (const o of manual ? [] : this.units) {
      if (o.dead || o.side !== u.side) continue;
      const r = o.hp / o.maxHp;
      const th = o.id === u.id ? (sp.selfAt || 0.45) : (sp.allyAt || 0.60);
      if (r > th) continue;
      if (this.distanceBetween(u, o) > (sp.range || HEAL_RANGE)) continue;
      const score = r - (o.id === u.id ? 0.05 : 0);   // 同等危险时先保自己
      if (score < worst) { worst = score; best = o; }
    }
    if (best) {
      this.playSpellPose(u, sp, 'holy');
      this.recordSkillTravel(u, best, sp, sp.fxSchool || 'holy');
      best.drT = this.t + (sp.drT || 4);
      best.dr = 1 - (sp.dr || 0.30);
      /* 神恩祝福（奶骑）：保护之手+圣疗术融合——减伤之外再回 50% 血。 */
      if (sp.healPct) {
        this.heal(best, best.maxHp * sp.healPct, u);
        this.fx.push({ kind: 'heal', x: best.x, y: best.y - 14, ...this.mapPosition(best), t: 0, side: u.side, pct: sp.healPct });
        if (u.side === 'p') this.pushEvent((CLASSES[u.cls] || {}).name + '·' + sp.name + ' → ' + ((CLASSES[best.cls] || {}).name || '?'));
      }
      this.emitSkillEffect(u, sp, 'activate', best);
      u.suppCd = this.t + sp.cd;
      u.cd = Math.max(u.cd, 0.55);
      u.lastFightT = this.t;
      this.stat.skills = (this.stat.skills || 0) + 1;
      this.fx.push({ kind: 'skill', x: best.x, y: best.y - 18, ...this.mapPosition(best), t: 0, text: sp.name, color: (CLASSES[u.cls] || {}).color });
      return true;
    }
    return false;
  },

  castMitigate(u, mg, manual = false) {
    if (mg && u.rage >= (mg.cost || 0)) {
      const cur = (u.shieldHp > 0 && this.t < u.shieldT) ? u.shieldHp : 0;
      const capHp = u.maxHp * (mg.shieldMax || 0.45);
      const capping = !!this.capNodeOf(u);
      if (cur < capHp - 1 && (manual || (cur <= (mg.atShield || 10) && (u.hp / u.maxHp <= (mg.at || 0.8) || capping)))) {
        const amt = u.maxHp * (mg.shield || 0.17);
        u.rage -= mg.cost;
        u.shieldHp = Math.min(capHp, cur + amt);
        u.shieldT = this.t + (mg.shieldT || 8);
        this.emitSkillEffect(u, mg, 'activate');
        u.cd = Math.max(u.cd, 0.55);      // 占一次出手：加盾的代价就是不输出
        this.stat.skills = (this.stat.skills || 0) + 1;
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: mg.name, color: (CLASSES[u.cls] || {}).color });
        return true;
      }
    }

    return false;
  },

  castTaunt(u, pick, tt) {
    this.recordSkillTravel(u, pick, tt, tt.fxSchool || tt.style || 'physical');
    pick.tauntBy = u.id;
    pick.tauntT = this.t + (tt.lock || 2.5);
    pick.tgt = u;
    this.emitSkillEffect(u, tt, 'activate', pick);
    u.tauntCd = this.t + tt.cd;
    u.cd = Math.max(u.cd, 0.55);
    u.face = pick.x >= u.x ? 1 : -1;
    this.stat.skills = (this.stat.skills || 0) + 1;
    this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: tt.name, color: (CLASSES[u.cls] || {}).color });
    this.pushEvent((CLASSES[u.cls] || {}).name + '·嘲讽 → ' + ((CLASSES[pick.cls] || {}).name || '?'));
  },

  tryTactical(u, tgt, d) {
    const sk = (CLASSES[u.cls] || {}).skills;
    if (!sk) return false;
    if (this.trySurvival(u, tgt, d)) return true;

    /* 打断：优先级压在控制/功能之前 —— 掐掉一口读条治疗或爆发，
       价值高于再晕一个人。独立槽 + 独立 CD，读条职业不再因为没有
       空余战术槽而永远拿不到打断。 */
    const it = sk.interrupt;
    if (it && this.t >= u.intCd) {
      /* 忏悔（奶骑软控）：优先瘫痪正在读条的人（断读条价值最高）；
         没有读条目标时找「正在追打己方残血队友」的敌人——落点选
         还没被集火的关键人，受伤即醒的软控落在挨打堆里等于白给。 */
      if (it.kind === 'sleep') {
        let pick = this.pickKickTarget(u, it.range);
        if (!pick) {
          /* 没有读条目标时只找「正在追打己方残血队友」的敌人——
             受伤即醒的软控落在挨打堆里等于白给，宁缺毋滥不空放。 */
          let bd = 0;   // 门槛：score 必须 >0（真在打残血才值得交）
          for (const o of this.units) {
            if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
            if (this.t < (o.immuneT || 0) || this.t < (o.scaleT || 0)) continue;
            const od = this.distanceBetween(u, o);
            if (od > (it.range || u.range)) continue;
            const victim = (o.tgt && !o.tgt.dead && o.tgt.side === u.side) ? o.tgt : null;
            const score = (victim && victim.hp / victim.maxHp < 0.6 ? 100 - od : 0);
            if (score > bd) { bd = score; pick = o; }
          }
        }
        if (pick) {
          this.castTactical(u, pick, it);
          u.intCd = this.t + it.cd;
          return true;
        }
      } else
      /* 日光术：不是单体打断，而是在目标脚下丢一片 5 秒沉默区。
         有读条目标优先；没有就锁旗手/射程内最近敌人 —— 区域封锁本来
         就是守株待兔的打断，不必等对面起手才交。 */
      if (it.kind === 'silencezone') {
        let pick = this.pickKickTarget(u, it.range);
        if (!pick) {
          let pd = 1e9;
          for (const o of this.units) {
            if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
            if (this.t < (o.immuneT || 0)) continue;
            const od = this.distanceBetween(u, o);
            if (od > (it.range || u.range) || od >= pd) continue;
            if (!this.capNodeOf(o) && o !== tgt) continue;   // 旗手或当前目标才值得封
            pick = o; pd = od;
          }
        }
        if (pick) {
          this.castTactical(u, pick, it);
          u.intCd = this.t + it.cd;
          return true;
        }
      } else {
      const pick = this.pickKickTarget(u, it.range);
      if (pick) {
        this.castTactical(u, pick, it);
        u.intCd = this.t + it.cd;
        return true;
      }
      }
    }

    /* 功能槽（保护之手）：找 40 码内血量最危险的友军，自己也算一个。
       和生存槽分开：生存救自己，功能救队友，两者不互相挤 CD。 */
    if (this.castSupport(u, tgt, sk.support)) return true;

    /* 耗怒减伤（坦克）：没有 CD，只要有怒、盾快没了就补。
       「正在开旗」也算条件 —— 坦克站圈里哪怕满血也要先垫一层，
       因为下一波集火来的时候，盾得已经在那儿了。 */
    if (this.castMitigate(u, sk.mitigate)) return true;

    /* 控制：只在「控了有用」时用，不当成另一个输出技能。
       注意它不认 pickEnemy 选出来的那个目标 —— 眼前多半是个近战，
       而该断的是旁边正在读条的治疗/法师。所以自己在射程内找一个
       正在读条的人，找不到再退回「旗手 / 残血」这两种值得控的情况。 */
    const tc = sk.tactical;
    // 盗贼接战后再用控制，避免在接近时提前破潜。
    if (tc && this.t >= u.tacCd && !(tc.stealthHold && u.stealth)) {
      let tct = null;
      /* 台风：前方锥形，圈里有人就吹（击退能把人推离旗圈/推下坡）。
         锥角约 ±50°，和 channelHit 的锥形判定一致；没人挡在前方就别空放。 */
      if (tc.kind === 'typhoon') {
        /* 台风瞄准落差：在锥形内挑"能被推下台"的敌人优先，其次才按最近。
           锥形方向 fx/fy 由当前目标 tgt 定，所以只有在锥内候选里择优，
           不会为了追悬崖边的人而背对眼前的目标 —— 那是另一种送死。 */
        const R = tc.range || u.range;
        let pick = null, best = -1e9;
        const fx = tgt ? tgt.x - u.x : (u.face || 1), fy = tgt ? tgt.y - u.y : 0;
        const fl = Math.hypot(fx, fy) || 1;
        const kn = tc.knock || 60;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          if (this.t < (o.immuneT || 0)) continue;
          const od = this.distanceBetween(u, o);
          if (od > R || od < 1) continue;
          if (((o.x - u.x) * fx + (o.y - u.y) * fy) / (od * fl) < 0.64) continue;
          /* 打分：能推下台 +10000 压倒一切，其余按"越近越好"给负距离分 */
          const score = this.knockOffScore(u, o, kn) * 10000 - od;
          if (score > best) { best = score; pick = o; }
        }
        if (pick) tct = pick;
      }
      /* 心灵尖啸（fear）走和 stun 相同的选人逻辑：aoe 圈里 ≥2 人就群恐，
         单体时也对旗手/残血生效。恐惧的 cc 时长走统一递减。 */
      /* 盲目圣光（fearAll）：防御群盲 —— 圈里 ≥2 敌人才开，单人不值得交 30s CD。 */
      if (tc.fearAll) {
        let near = 0, nearT = null, nd = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          const od = this.distanceBetween(o, u);
          if (od > (tc.range || u.range)) continue;
          near++;
          if (od < nd) { nd = od; nearT = o; }
        }
        if (near >= 2) tct = nearT;
      }
      if (tc.kind === 'stun' || (tc.kind === 'fear' && !tc.fearAll)) {
        const R = tc.range || u.range;
        /* 武器战 Playbook：风暴之锤优先留给治疗读条中（治疗加权 30）——
           断一口奶比断一口输出值钱；其余读条者次之。 */
        let castT = null, castD = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || !o.castKind) continue;
          if (this.isHidden(o, u)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > R) continue;
          const oc = CLASSES[o.cls] || {};
          const effD = od - (oc.skills && oc.skills.heal ? 30 : 0);
          if (effD >= castD) continue;
          castT = o; castD = effD;
        }
        if (castT) tct = castT;
        else if (d <= R && (this.capNodeOf(tgt) || tgt.hp / tgt.maxHp < 0.35 || tc.looseFear)) tct = tgt;
        /* 范围控制：圈里挤了两个人以上才值得放；或者自己正在开旗、
           哪怕只有一个敌人贴着 —— 那 1.4 秒空窗就是进度。 */
        if (!tct && tc.aoe) {
          let near = 0, nearT = null, nd = 1e9;
          for (const o of this.units) {
            if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
            const od = Math.hypot(o.x - u.x, o.y - u.y);
            if (od > R) continue;
            near++;
            if (od < nd) { nd = od; nearT = o; }
          }
          if (nearT && (near >= 2 || (this.capNodeOf(u) && near >= 1))) tct = nearT;
        }
      }
      /* 窒息：只对「会施法的人」用 —— 沉默近战没有收益，别浪费 22 秒 CD。
         读条中的优先，其次是治疗职业（随时可能开始读条）。 */
      if (tc.kind === 'silence') {
        const R = tc.range || u.range;
        let pick = null, pd = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          const os = (CLASSES[o.cls] || {}).skills;
          const spell = !!o.castKind || !!(os && os.heal);
          if (!spell) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > R || od >= pd) continue;
          pick = o; pd = od;
        }
        if (pick) tct = pick;
      }
      /* 血魔之握：把身边一圈敌人拽到面前，方便队友 AOE。
         只在圈里 ≥2 人（或目标正在开旗值得拽出来）时放，别浪费 25 秒 CD。 */
      if (tc.kind === 'grip') {
        const R = tc.range || u.range;
        let near = 0, nearT = null, nd = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > R) continue;
          near++;
          if (od < nd) { nd = od; nearT = o; }
        }
        if (nearT && (near >= 2 || this.capNodeOf(nearT))) tct = nearT;
      }
      /* 平心之环（disarm）：缴械一圈近战，让菜刀队 3 秒出不了手。
         只在圈里 ≥2 个近战、或有旗手时放 —— 缴械远程等于白给。 */
      if (tc.kind === 'disarm') {
        const R = tc.range || u.range;
        let near = 0, nearT = null, nd = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > R) continue;
          const os = (CLASSES[o.cls] || {}).skills;
          const meleeish = (o.role === 'melee') && !(os && os.heal);
          if (!meleeish && !this.capNodeOf(o)) continue;
          near++;
          if (od < nd) { nd = od; nearT = o; }
        }
        if (nearT && (near >= 2 || this.capNodeOf(nearT))) tct = nearT;
      }
      /* 风剪（kick）：只断正在读条的人。找不到读条目标就不放 —— 打断的价值
         全在「掐掉那一口治疗/爆发」，对近战平砍放等于白交 12 秒 CD。 */
      if (tc.kind === 'kick') {
        const pick = this.pickKickTarget(u, tc.range);
        if (pick) tct = pick;
      }
      /* 旋风（恢复德）：单体硬控，读条者最优先（掐口）、开旗者其次（暂停
         占领 4 秒），再次是射程内最近敌人 —— 控住一个输出换 4 秒也值。
         已被吹上天的人 isHidden 自动排除，不会重复吹。 */
      if (tc.kind === 'cyclone') {
        const R = tc.range || u.range;
        let pick = null, score = -1;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > R || !this.canControl(o) || this.t < (o.immuneT || 0) || this.t < (o.scaleT || 0)) continue;
          const s2 = (o.castKind ? 2 : 0) + (this.capNodeOf(o) ? 1 : 0) - od / 500;
          if (s2 > score) { score = s2; pick = o; }
        }
        if (pick) tct = pick;
      }
      /* 恐惧（死亡缠绕 / 恐惧符文）：优先恐正在读条或开旗的人，
         其次是射程内离自己最近的敌人。 */
      if (tc.kind === 'fear' && !tc.fearAll) {
        const R = tc.range || u.range;
        let pick = null, score = -1;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > R || !this.canControl(o) || this.t < (o.immuneT || 0)) continue;
          const s = (o.castKind ? 2 : 0) + (this.capNodeOf(o) ? 1 : 0) - od / 500;
          if (s > score) { score = s; pick = o; }
        }
        if (pick) tct = pick;
      }
      /* 胁迫（兽王猎）：命令宠物扑上去眩晕 —— 抓单/断旗专用。
         优先开旗手和落单目标（周围自己人少），找不到值得控的就别放。 */
      if (tc.kind === 'intimidate') {
        const petOK = this.canCommandPet(u);
        const R = tc.range || u.range;
        let pick = null, score = -1e9;
        if (petOK) for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > R || this.t < (o.immuneT || 0) || this.t < (o.frenzyT || 0)) continue;
          let friends = 0;
          for (const a of this.units) if (!a.dead && a.side === o.side && a !== o && this.distanceBetween(a, o) < 80) friends++;
          const s2 = (this.capNodeOf(o) ? 3 : 0) + (o.castKind ? 1 : 0) - friends * 1.5 - od / 500;
          if (s2 > score) { score = s2; pick = o; }
        }
        if (pick) tct = pick;
      }
      /* 定身（割碎 / 纠缠根须）：把正在开旗或正在读条的人钉在原地。
         定身走 rootT，不占 stun 递减、也不打断读条 —— 那是「打断」的价值。
         冰法『control』签名扩展：新星不只是钉读条/开旗——被近战贴脸追打
         时把人钉住再拉开，是法师风筝循环的起手式；新星带 aoe，人堆里
         一起钉住（强力群控）。找不到值得钉的人就别浪费 CD。 */
      if (tc.kind === 'root') {
        const R = tc.range || u.range;
        const controlKite = (SPEC_AI[u.cls] || {}).combat === 'control';
        let pick = null, pd = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
          if (!o.castKind && !this.capNodeOf(o)
              && (!controlKite || o.role !== 'melee' || o.tgt !== u || this.distanceBetween(u, o) > 26 * YARD)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od > R || od >= pd) continue;
          pick = o; pd = od;
        }
        if (pick) tct = pick;
      }
      /* 引导免控目标（剑刃风暴引导中）不交控制：控不进去还烧 CD，
         伤害组件也多半不值一个战术 CD —— 落回普攻/风筝，等免控结束。 */
      if (tct && !this.ccBlocked(tct)) {
        this.castTactical(u, tct, tc);
        u.tacCd = this.t + tc.cd;
        return true;
      }
    }

    /* 嘲讽：单体点名，专门用来把后排从残血队友身上拽下来。
       群体嘲讽等于一次抽掉对面三四个输出，靠 8 秒 CD 就能维持，
       那就不是「保护」而是「永久减员」了。 */
    const tt = sk.taunt;
    if (tt && this.t >= u.tauntCd) {
      let pick = null, pd = 1e9;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
        if (!o.tgt || o.tgt.dead || o.tgt.side !== u.side) continue;
        if (o.tgt.hp / o.tgt.maxHp > (tt.allyAt || 0.55)) continue;
        const od = Math.hypot(o.x - u.x, o.y - u.y);
        if (od > (tt.range || 40) || od >= pd) continue;
        pick = o; pd = od;
      }
      if (pick) {
        this.castTaunt(u, pick, tt);
        return true;
      }
    }

    /* 位移：只在真的够不着的时候用，冲上去是为了下一帧就能砍到。
       旗圈里不乱冲 —— 那是把人从旗下面带走，等于白送进度。 */
    return this.castMobility(u, tgt, d, sk.mobility);
  },

  castMobility(u, tgt, d, mb, manual = false, yaw) {
    if (mb && mb.kind === 'pull' && this.t >= u.mobCd
        && (manual || d > (mb.at || 46)) && d <= (mb.range || 120)) {
      const to = this.skillTravelPoint(tgt);
      const moved = this.pullTo(u, tgt, mb.pull || 120);
      if (moved > 16 || manual && moved > 0) {
        u._pulls = (u._pulls || 0) + 1;   // 审计口径：拽人次数
        if (tgt && (CLASSES[tgt.cls] || {}).skills?.heal) u._pullHealer = (u._pullHealer || 0) + 1;   // 拽的是治疗
        this.markEngagement(u, tgt, 'pull');   // 接战标记：拽进人堆 = 集火发令枪
        this.playSkillPose(u, mb, tgt);
        this.recordSkillTravel(u, tgt, mb, mb.fxSchool || mb.style || (u.cls === 'survhunter' ? 'physical' : 'shadow'), { to });
        if (mb.dmg && !tgt.dead) {
          const dmg = u.atk * mb.dmg * INSTANT_BALANCE * (0.9 + Math.random() * 0.2);
          this.applySkillHit(u, tgt, mb, dmg);
        }
        u.mobCd = this.t + mb.cd;
        u.cd = Math.max(u.cd, 0.5);
        u.face = tgt.x >= u.x ? 1 : -1;
        this.stat.skills = (this.stat.skills || 0) + 1;
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: mb.name, color: (CLASSES[u.cls] || {}).color });
        return true;
      }
    }
    /* 闪现 / 疾影冲刺：远离当前目标，顺带给闪避。 */
    if (mb && mb.kind === 'leap' && this.t >= u.mobCd && !u.castKind && (tgt || manual)) {
      this.castTactical(u, tgt, mb, manual ? yaw : undefined);
      u.mobCd = this.t + mb.cd;
      return true;
    }
    /* 浮空 / 梦境飞行：引导期间可移动施法，并免疫减速。 */
    if (mb && mb.kind === 'hover' && this.t >= u.mobCd && !u.castKind) {
      this.castTactical(u, tgt, mb, manual ? yaw : undefined);
      u.mobCd = this.t + mb.cd;
      return true;
    }
    /* 恶魔法阵：朝己方基地方向短距转移并解减速。 */
    if (mb && mb.kind === 'homestep' && this.t >= u.mobCd && !u.castKind) {
      this.castTactical(u, tgt, mb, manual ? yaw : undefined);
      u.mobCd = this.t + mb.cd;
      return true;
    }
    /* 恶魔大跳：跳向目标，落地 AOE 伤害 + 减速。 */
    /* 近战射程 30，chargeTo 会停在 range*0.7≈21：25 的门槛位移只有 4，
       永远过不了 moved>16 的判定。抬到 46 才是真正的「开团大跳」。 */
    if (mb && mb.kind === 'leapstrike' && this.t >= u.mobCd && tgt && (manual || d > (mb.at || 46))) {
      const from = this.skillTravelPoint(u);
      const moved = this.chargeTo(u, tgt, mb.leap || 120);
      if (moved > 16 || manual && moved > 0) {
        this.playSkillPose(u, mb, tgt);
        this.recordSkillTravel(u, tgt, mb, mb.fxSchool || mb.style || 'earth', { from, style: 'slash' });
        const dmg = u.atk * (mb.dmg || 0.6) * INSTANT_BALANCE;
        this.applySkillHit(u, tgt, mb, dmg);
        for (const o of this.units) {
          if (o.dead || o.side === u.side || o === tgt) continue;
          if (this.distanceBetween(u, o) <= (mb.aoe || 70)) {
            if (mb.slow) { o.slowT = this.t + this.ccDur(o, mb.slow); o.slowMul = mb.slowMul || 0.50; }
            this.hurt(o, dmg * 0.6, u);
          }
        }
        this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, mb), school: mb.fxSchool || mb.style || 'earth', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: mb.aoe || 70, color: (CLASSES[u.cls] || {}).color });
        u.mobCd = this.t + mb.cd;
        u.cd = 0.35;
        return true;
      }
    }
    /* 群体缠绕（恢复德）：30 码群体定身 3 秒 —— 团战把冲进来的近战钉住，
       锁走位不打断读条（rootT 机制，不占递减）。先数够 ≥2 人才统一挂，
       不空放 24 秒 CD。旋风吹上天的人已被 isHidden 排除。 */
    if (mb && mb.kind === 'rootaoe' && this.t >= u.mobCd && !u.castKind) {
      const R = mb.range || 30 * YARD;
      const picks = [];
      for (const o of this.units) {
        if (o.dead || o.side === u.side || this.isHidden(o, u)) continue;
        if (this.distanceBetween(u, o) > R) continue;
        if (this.t < (o.immuneT || 0) || this.t < (o.scaleT || 0)) continue;
        picks.push(o);
      }
      if (picks.length >= 2 || manual) {
        this.playSpellPose(u, mb, 'nature');
        for (const o of picks) {
          this.mountCombat(o);
          o.rootT = Math.max(o.rootT || 0, this.t + (mb.root || 3));
        }
        this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, mb), x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: R, color: (CLASSES[u.cls] || {}).color });
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: mb.name, color: (CLASSES[u.cls] || {}).color });
        if (u.side === 'p') this.pushEvent((CLASSES[u.cls] || {}).name + '·' + mb.name + ' · 定身 ' + picks.length + ' 人');
        this.stat.skills = (this.stat.skills || 0) + 1;
        u.mobCd = this.t + (mb.cd || 24);
        return true;
      }
    }
    /* 疾奔 / 狂奔怒吼：不需要目标，只在交战里顺手给自己（或全队）提速。
       放在位移槽最后，前面那些「冲上去够得着」的技能优先。 */
    if (mb && mb.kind === 'haste' && this.t >= u.mobCd && !u.castKind) {
      const s = Object.assign({}, mb);
      // groupHaste 是范围技能：队伍里得有别人也在往这边赶，不然不浪费 18 秒 CD
      if (s.groupHaste) {
        let mates = 0;
        for (const o of this.units) {
          if (o.dead || o.side !== u.side || o === u) continue;
          if (this.distanceBetween(u, o) <= (s.range || HEAL_RANGE)) mates++;
        }
        if (!manual && mates < 2) return false;
      }
      this.castTactical(u, tgt, s);
      u.mobCd = this.t + (mb.cd || 12);
      return true;
    }
    if (mb && mb.kind === 'charge' && this.t >= u.mobCd && d < 240) {
      /* 武器战「切奶冲锋」：治疗站后排，近战攻击候选里根本没有它——
         pickEnemy 评分给 -90 也够不着。冲锋是唯一能把它送进攻击范围的位移。
         冲锋可达（距离 ≤ dash+攻击范围）且存在存活治疗时，冲锋目标直接切成治疗，
         且不再要求「当前目标够远才冲」（接战后贴脸也允许起冲锋切奶）。
         落地后 u.tgt 锁治疗，摧枯拉朽层数和减疗评分从第一击开始生效。 */
      let chargeGate = manual || d > (mb.at || 62) * (TRAITS[u.trait] && TRAITS[u.trait].chargeAtMul || 1);
      if (u.cls === 'warrior' && !(tgt && (CLASSES[tgt.cls] || {}).skills && (CLASSES[tgt.cls] || {}).skills.heal)) {
        const reach = (mb.dash || 100) + (u.range || 30);
        let healTgt = null, healD = 1e9;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          const oc = CLASSES[o.cls] || CLASSES.warrior;
          if (!oc.skills || !oc.skills.heal) continue;
          if (this.isHidden(o, u)) continue;
          const od = Math.hypot(o.x - u.x, o.y - u.y);
          if (od <= u.range || od > reach || od >= healD) continue;
          healTgt = o; healD = od;
        }
        if (healTgt) { tgt = healTgt; d = healD; u.tgt = healTgt; chargeGate = true; }
      }
      if (chargeGate) {
      const from = this.skillTravelPoint(u);
      const moved = this.chargeTo(u, tgt, mb.dash || 100);
      if (moved > 16 || manual && moved > 0) {
        this.markEngagement(u, tgt, 'charge');   // 接战标记：冲锋接战 = 集火候选
        this.recordSkillTravel(u, tgt, mb, mb.fxSchool || mb.style || 'physical', { from, style: 'slash' });
        this.emitSkillEffect(u, mb, 'activate');
        if (mb.slow) tgt.slowT = this.t + this.ccDur(tgt, mb.slow);
        if (mb.rageGain) u.rage = Math.min(u.rageMax || 100, (u.rage || 0) + mb.rageGain);
        u.mobCd = this.t + mb.cd;
        u.cd = 0.35;
        u.face = tgt.x >= u.x ? 1 : -1;
        this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: mb.name, color: (CLASSES[u.cls] || {}).color });
        return true;
      }
      }
    }
    return false;
  },

  castTactical(u, tgt, s, yaw) {
    if (s?.name) u['_sk_' + s.name] = (u['_sk_' + s.name] || 0) + 1;   // 样板间审计：施放次数
    if (tgt && !this.canAffect(u, tgt)) return;
    this.mountCombat(u);
    this.playSkillPose(u, s, tgt);
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    const role = ROLES[u.role];
    u.lastFightT = this.t;
    if (u.stealth) this.breakStealth(u, 'attack');
    // 战术技能也占一次出手间隔，但留一点余量，别把普攻完全堵死
    u.cd = Math.max(role.cd * (0.9 + Math.random() * 0.2), 0.6);
    u.swing = 1;
    /* 台风（平衡德）：前方 15 码锥形群击退 20 码 + 6 秒 50% 减速。
       和雷霆风暴不同，它是锥形不是自身一圈，且击退距离远得多 —— 能把
       贴脸的近战直接吹离旗圈，给读条争取空窗。 */
    if (s.kind === 'typhoon') {
      const R = s.range || 45;
      const fx = yaw !== undefined ? Math.sin(yaw) : tgt ? tgt.x - u.x : (u.face || 1);
      const fy = yaw !== undefined ? Math.cos(yaw) : tgt ? tgt.y - u.y : 0;
      const fl = Math.hypot(fx, fy) || 1;
      /* 台风起手即推专属事件：3D 原生风锥，空放也有可见表现 */
      this.fx.push({ kind: 'typhoon', ...skillVisualEvent(u, s), x: u.x, y: u.y, ...this.mapPosition(u), dx: fx / fl, dy: fy / fl,
        r: R, kn: s.knock || 60, t: 0, color: cls.color });
      let any = false;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || this.isHidden(o, u) || !this.canAffect(u, o)) continue;
        if (yaw !== undefined && !this.controlSight(u, o)) continue;
        if (this.t < (o.immuneT || 0)) continue;
        const dx = o.x - u.x, dy = o.y - u.y;
        const d = Math.hypot(dx, dy);
        if (d > R || d < 1) continue;
        if ((dx * fx + dy * fy) / (d * fl) < 0.64) continue;
        const kn = this.ccDist(o, s.knock || 60);   // 月神铠甲：击退距离减半
        /* 推人下台：在移动坐标前先判落差（用的是起点 o.x/o.y 与推力方向） */
        const impact = this.prepareKnockback(u, o, kn);
        this.displace(o, clamp(o.x + dx / d * kn, 20, this.field.w - 20),
          clamp(o.y + dy / d * kn, 20, this.field.h - 20), impact);
        o.h = this.layerAt(o.x, o.y, o); o.nav = null;
        o.slowT = Math.max(o.slowT || 0, this.t + this.ccDur(o, s.slow || 6));
        o.slowMul = Math.min(o.slowMul || 0.78, s.slowMul || 0.50);
        this.hurt(o, u.atk * (s.dmg || 0) * INSTANT_BALANCE * (0.9 + Math.random() * 0.2), u);
        /* 落差摔伤：独立 knockDropT 戳，伤害记在击退者头上。水花由 dropDown 自己分流。 */
        this.finishKnockback(u, o, impact);
        any = true;
      }
      if (any) {
        this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, s), x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: R, color: cls.color });
        if (u.side === 'p') this.pushEvent(cls.name + '·台风 · 击退');
        this.stat.skills = (this.stat.skills || 0) + 1;
      }
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: s.name, color: cls.color });
      return;
    }
    /* 日光术：目标位置留一片沉默区，进圈的敌人不能读新条（updateZones 每帧结算）。 */
    if (s.kind === 'silencezone' && tgt) {
      const travel = this.recordSkillTravel(u, tgt, s, 'holy', { to: this.skillTravelPoint(tgt, 2) });
      this.zones.push({ ...skillVisualEvent(u, s), x: tgt.x, y: tgt.y, ...this.mapPosition(tgt),
        dx: tgt.x - u.x || (tgt.y === u.y ? u.face || 1 : 0), dy: tgt.y - u.y,
        r: s.r || 24, until: this.t + (s.dur || 5), side: u.side, nextFx: this.t, travel });
      this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: s.name, color: cls.color });
      this.fx.push({ kind: 'aura', x: tgt.x, y: tgt.y, ...this.mapPosition(tgt), t: 0.4, r: s.r || 24, color: '#FFE066' });
      this.stat.skills = (this.stat.skills || 0) + 1;
      return;
    }
    if (s.dr) { u.drT = this.t + (s.drT || 5); u.dr = 1 - s.dr; }
    /* 消散：减伤期间完全不能行动（不是眩晕，不吃递减、不算被控）。
       updateUnit 在硬控判定后面单独拦 dissolveT。 */
    if (s.kind === 'dissolve' || s.dissolve) u.dissolveT = this.t + (s.drT || 4);
    if (s.heal) this.heal(u, u.maxHp * s.heal, u);
    if (s.selfHeal) this.heal(u, u.maxHp * s.selfHeal, u);
    /* 黑暗契约：先扣自己 15% 当前血，再按最大生命 30% 套盾。 */
    if (s.selfCost) u.hp = Math.max(u.maxHp * 0.15, u.hp - u.maxHp * s.selfCost);
    if (s.shield) { u.shieldHp = Math.max(u.shieldHp, u.maxHp * s.shield); u.shieldT = this.t + (s.shieldT || 6); }
    /* 灵魂榨取：8 秒吸血窗口，同时给一个初始护盾 */
    if (s.shieldLeech) {
      u.leech = s.shieldLeech; u.leechT = this.t + (s.shieldT || 6);
      u.shieldHp = Math.max(u.shieldHp, u.maxHp * 0.10); u.shieldT = this.t + (s.shieldT || 6);
    }
    /* 黑曜鳞片：减伤期间读条不被打断（硬控仍生效） */
    if (s.scaleT) u.scaleT = this.t + s.scaleT;
    /* 浮空：移动施法 + 免疫减速 */
    if (s.dur && (s.kind === 'hover' || s.slowImmune)) {
      u.hoverT = this.t + s.dur;
      u.hoverSlowT = this.t + (s.slowImmune || s.dur);
    }
    if (s.dodgeT) u.dodgeT = this.t + s.dodgeT;
    if (s.fear && tgt && !tgt.dead && this.canControl(tgt) && this.t >= (tgt.immuneT || 0) && this.t >= (tgt.frenzyT || 0) && !this.ccBlocked(tgt)) {
      this.mountCombat(tgt);
      tgt.blindT = this.t + s.fear;
      if (s.selfHealPct) this.heal(u, u.maxHp * s.selfHealPct, u);
      this.fx.push({ kind: 'stun', x: tgt.x, y: tgt.y - 18, ...this.mapPosition(tgt), t: 0, color: '#8B4AE0' });
    }
    /* 盲目圣光（惩戒骑 fearAll）：10 码内其余敌人逐个致盲（主目标走上面的单恐惧）。 */
    if (s.fearAll) {
      if (tgt) this.recordSkillTravel(u, tgt, s, 'holy', { to: this.skillTravelPoint(tgt, 2) });
      let any = false;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || o === tgt || !this.canControl(o)) continue;
        if (this.t < (o.immuneT || 0) || this.t < (o.frenzyT || 0) || this.ccBlocked(o)) continue;
        if (this.distanceBetween(o, u) > (s.range || u.range)) continue;
        this.mountCombat(o);
        o.blindT = Math.max(o.blindT || 0, this.t + s.fear);
        this.fx.push({ kind: 'stun', x: o.x, y: o.y - 18, ...this.mapPosition(o), t: 0, color: '#FFE9A8' });
        any = true;
      }
      this.fx.push({ kind: 'aoe', ...skillVisualEvent(u, s), school: 'holy', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: s.range || u.range, color: '#FFE9A8' });
    }
    /* 恶魔法阵：朝己方基地瞬移一段并解减速 */
    if (s.kind === 'homestep') {
      const home = this.home(u.side);
      const dx = home.x - u.x, dy = home.y - u.y, d = Math.hypot(dx, dy) || 1;
      this.displace(u, clamp(u.x + dx / d * (s.dash || 100), 26, this.field.w - 26),
        clamp(u.y + dy / d * (s.dash || 100), 26, this.field.h - 26));
      u.h = this.layerAt(u.x, u.y, u); u.nav = null; u.lastRamp = null;
      if (s.cleanseSlow) u.slowT = 0;
    }
    /* 移速增益：自己和队友分别写，用「较大倍率」避免和物资箱疾行互相覆盖。
       两个技能共用一份 hasteT，谁的倍率大听谁的，到期一起清。 */
    if (s.haste) {
      const t = this.t + (s.hasteT || 4);
      if (t > u.hasteT || s.haste > u.hasteMul) {
        u.hasteT = Math.max(u.hasteT, t);
        u.hasteMul = Math.max(u.hasteMul, s.haste);
      }
    }
    if (s.visualForm === 'wolf') u.ghostWolfUntil = this.t + (s.hasteT || 4);
    if (s.groupHaste) {
      for (const o of this.units) {
        if (o.dead || o.side !== u.side) continue;
        if (this.distanceBetween(u, o) > (s.range || HEAL_RANGE)) continue;
        const t = this.t + (s.hasteT || 4);
        o.hasteT = Math.max(o.hasteT, t);
        o.hasteMul = Math.max(o.hasteMul, s.groupHaste);
        this.fx.push({ kind: 'skill', x: o.x, y: o.y - 18, ...this.mapPosition(o), t: 0, text: s.name, color: cls.color });
      }
    }
    /* 圣盾术：开盾瞬间把身上的负面一次清干净，但保留 ccImmuneT ——
       那是自己挨控攒出来的递减免疫，清掉等于自废。 */
    if (s.cleanse) {
      u.ccT = 0; u.ccCount = 0; u.ccLastT = -99;
      u.slowT = 0; u.healCutT = 0; u.dotT = 0; u.dotDps = 0;
      u.dots.length = 0;
      u.tauntBy = 0; u.tauntT = 0;
      u.castKind = ''; u.castSkill = null; u.castTgt = null; u.castFriends = null;
    }
    if (s.immune) {
      u.immuneT = this.t + (s.drT || 5);
      /* 圣盾术驱散身上的烙印：魔法烙印/物理烙印一并清掉 */
      u.brandSpellBy = 0; u.brandPhysBy = 0;
    }
    if (s.blind && tgt && !tgt.dead && this.canControl(tgt) && this.t >= (tgt.immuneT || 0) && this.t >= (tgt.frenzyT || 0)) {
      this.mountCombat(tgt);
      tgt.blindT = this.t + s.blind;
    }
    if (s.vanish && this.stealthOf(u)
        && !this.carriesObjective(u)) {
      /* 消失：立刻重新隐身，清掉所有人的察觉。
         低血时 AI 会自己吃喝，坐下一现形是 WoW 行为，不额外拦。 */
      u.stealth = true;
      u.seenBy = {};
      u.stealthT = 0;
      u.tgt = null;
    }
    if (s.cleanseSlow) u.slowT = 0;
    /* 逃脱：沿敌人反方向瞬移一段，顺手给追兵挂减速。
       落点按场地边界收紧，避免跳到地图外卡死。 */
    if (s.leap && (tgt || yaw !== undefined)) {
      const sign = s.slow ? -1 : 1;
      const dx = tgt ? u.x - tgt.x : Math.sin(yaw) * sign;
      const dy = tgt ? u.y - tgt.y : Math.cos(yaw) * sign;
      const dd = Math.hypot(dx, dy) || 1;
      this.displace(u, clamp(u.x + dx / dd * s.leap, 20, this.field.w - 20),
        clamp(u.y + dy / dd * s.leap, 20, this.field.h - 20));
      u.h = this.layerAt(u.x, u.y, u);
      u.nav = null; u.lastRamp = null;
      if (tgt && s.slow && this.t >= (tgt.immuneT || 0)) {
        tgt.slowT = this.t + this.ccDur(tgt, s.slow);
        tgt.slowMul = s.slowMul || 0.78;
      }
    }
    /* 假死：清掉所有盯着我的人的目标，他们下一帧自己重选。
       feignT 是「短暂不可被锁定」，不是隐身 —— 范围内看得见的敌人仍会改打别人。 */
    if (s.feign || s.kind === 'feign') {
      u.feignT = this.t + (s.dur || 1.5);
      for (const o of this.units) {
        if (o.dead || o.side === u.side || o === u) continue;
        if (o.tgt === u) o.tgt = null;
      }
      u.tgt = null;
    }
    /* 熔鳞护壳：清掉自身减速（被近战贴脸的反制窗口） */
    if (s.cleanseSlow) { u.slowT = 0; }
    if (s.reflect) { u.reflectT = this.t + (s.drT || 5); u.reflectMul = s.reflect; }
    if (s.leech) { u.leech = s.leech; u.leechT = this.t + (s.drT || 6); }
    /* 忏悔（奶骑）：30 码瘫痪 3 秒——软控：受到任何伤害立即解除（hurt 入口）。
       瘫痪期间锁读条（起不了新条）；不占眩晕递减，这是它和硬控的定位区别。 */
    if (s.kind === 'sleep' && tgt && !tgt.dead && this.canControl(tgt)
        && this.t >= (tgt.immuneT || 0) && this.t >= (tgt.scaleT || 0) && !this.ccBlocked(tgt)) {
      this.recordSkillTravel(u, tgt, s, s.fxSchool || s.style || 'holy');
      const had = !!tgt.castKind;
      tgt.castKind = ''; tgt.castSkill = null; tgt.castTgt = null; tgt.castFriends = null;
      tgt.sleepT = this.t + (s.cc || 3);
      this.emitSkillEffect(u, s, 'hit', tgt);
      tgt.cd = Math.max(tgt.cd, 0.3);
      this.fx.push({ kind: 'stun', x: tgt.x, y: tgt.y - 18, ...this.mapPosition(tgt), t: 0, color: '#FFE9A8' });
      this.pushEvent((CLASSES[u.cls] || {}).name + '·' + s.name + ' → ' + ((CLASSES[tgt.cls] || {}).name || '?') + (had ? ' · 掐断读条' : ''));
      this.stat.skills = (this.stat.skills || 0) + 1;
      return;
    }
    /* 风剪：打断目标读条并锁系 2 秒。读条当场清空、进度作废；锁系期间起不了新条。
       引导免控（剑刃风暴这类 ccImmune 引导）在此拦截：免控 = 沉默/打断都进不来。 */
    if (s.kind === 'kick' && tgt && !tgt.dead && this.t >= (tgt.immuneT || 0) && this.t >= (tgt.scaleT || 0)
        && !this.ccBlocked(tgt)) {
      if (!s.dmg) {
        this.recordSkillTravel(u, tgt, s, s.fxSchool || s.style || 'physical');
        this.emitSkillEffect(u, s, 'hit', tgt);
      }
      const had = !!tgt.castKind;
      tgt.castKind = ''; tgt.castSkill = null; tgt.castTgt = null; tgt.castFriends = null;
      tgt.cd = Math.max(tgt.cd, 0.3);
      tgt.silenceT = Math.max(tgt.silenceT || 0, this.t + (s.silence || 2));
      if (had) {
        this.fx.push({ kind: 'kick', x: tgt.x, y: tgt.y - 22, ...this.mapPosition(tgt), t: 0 });
        this.pushEvent((CLASSES[u.cls] || {}).name + '·' + (s.name || '打断') + ' · 打断读条');
      }
      /* 瓦解冲击：打断之外附带短暂眩晕 */
      if (s.stun && this.t >= (tgt.immuneT || 0)) this.stun(tgt, s.stun, u);
    }
    /* 旋风（恢复德，官方 Cyclone）：吹上天 dur 秒 ——
       · 无法行动：updateUnit 硬控段拦 cycloneT（state='cyclone'）
       · 免疫伤害：hurt() 开头拦；DoT tick 走 hurt 一并被拦
       · 免疫治疗/增益：heal() 开头拦（HoT tick 一并被拦）
       · 不可被锁定：isHidden 对所有人返回 true，索敌/选人全部跳过
       · 正在读条的当场清空（打断的等价物）；开旗进度按「被控停住」处理。
       官方同一时间只能吹一个 + 递减，AI 一场放不了几次（30 秒 CD），不模拟。 */
    if (s.kind === 'cyclone' && tgt && !tgt.dead && this.canControl(tgt) && this.t >= (tgt.immuneT || 0) && this.t >= (tgt.scaleT || 0) && !this.ccBlocked(tgt)) {
      this.recordSkillTravel(u, tgt, s, s.fxSchool || s.style || 'nature');
      const had = !!tgt.castKind;
      tgt.castKind = ''; tgt.castSkill = null; tgt.castTgt = null; tgt.castFriends = null;
      this.mountCombat(tgt);
      tgt.cycloneT = this.t + (s.dur || 4);
      this.emitSkillEffect(u, s, 'hit', tgt);
      tgt.cd = Math.max(tgt.cd, 0.3);
      if (had) this.fx.push({ kind: 'kick', x: tgt.x, y: tgt.y - 22, ...this.mapPosition(tgt), t: 0 });
      this.fx.push({ kind: 'stun', x: tgt.x, y: tgt.y - 18, ...this.mapPosition(tgt), t: 0, color: '#BFE8FF' });
      this.pushEvent((CLASSES[u.cls] || {}).name + '·' + s.name + ' → ' + ((CLASSES[tgt.cls] || {}).name || '?') + (had ? ' · 掐断读条' : ''));
      this.stat.skills = (this.stat.skills || 0) + 1;
      return;
    }
    if (s.kind === 'intimidate') {
      this.commandPet(u, tgt, s);
      return;
    }
    if (s.dmg && tgt && !tgt.dead) {
      u.face = tgt.x >= u.x ? 1 : -1;
      const wrath = this.t < (u.wrathT || 0) ? (u.wrathMul || 0.3) : 0;
      const dance = this.t < (u.burstT || 0) ? (u.burstMul || 1) : 1;
      const dmg = u.atk * s.dmg * INSTANT_BALANCE * (1 + wrath) * dance * (0.9 + Math.random() * 0.2);
      this.recordSkillTravel(u, tgt, s, s.fxSchool || s.style || 'physical');
      this.applySkillHit(u, tgt, s, dmg);
    } else if (s.kind === 'silence' && tgt && this.t >= (tgt.immuneT || 0) && this.t >= (tgt.scaleT || 0) && !this.ccBlocked(tgt)) {
      this.recordSkillTravel(u, tgt, s, s.fxSchool || s.style || 'shadow');
      tgt.silenceT = Math.max(tgt.silenceT || 0, this.t + s.silence);
      this.breakCast(u, tgt, 'silence');
      this.emitSkillEffect(u, s, 'hit', tgt);
    } else if (!s.dmg && !['kick', 'silence', 'cyclone', 'intimidate', 'silencezone'].includes(s.kind)) {
      this.emitSkillEffect(u, s, 'activate');
    }
    this.fx.push({ kind: 'skill', x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: s.name, color: cls.color });
    if (!s.dmg) this.stat.skills = (this.stat.skills || 0) + 1;   // 有伤害的由 applySkillHit 记
  },

  /* 冲锋位移：沿直线推进，每一步都验层高与水面。
     不验的话会从崖上直接冲到台下、或者一头扎进湖里 ——
     那不是「冲锋」，那是摔死自己。 */
  chargeTo(u, tgt, maxD) {
    const dx = tgt.x - u.x, dy = tgt.y - u.y;
    const d = Math.hypot(dx, dy) || 1;
    const h0 = this.layerAt(u.x, u.y, u);
    const wet0 = this.inWater(u.x, u.y);
    const want = Math.min(maxD, Math.max(0, d - u.range * 0.7));
    let lx = u.x, ly = u.y;
    const sx = u.x, sy = u.y;   // 起点记下来，给冲锋拖尾特效用
    for (let s = 10; s <= want; s += 10) {
      const nx = u.x + dx / d * s, ny = u.y + dy / d * s;
      if (nx < 34 || nx > this.field.w - 34 || ny < 34 || ny > this.field.h - 34) break;
      const h1 = this.layerAt(nx, ny, u);
      if (h0 !== 'r' && h1 !== 'r' && h1 !== h0) break;
      if (!wet0 && this.inWater(nx, ny)) break;
      lx = nx; ly = ny;
    }
    this.displace(u, lx, ly);
    u.h = this.layerAt(u.x, u.y, u);
    /* 冲锋拖尾：从起点到落点拉一条渐隐的残影带（渲染层画）。
       位移太小（撞墙/贴脸）就不推，别为 4px 的挪动放特效。 */
    const moved = Math.hypot(u.x - sx, u.y - sy);
    if (moved > 16) {
      this.fx.push({ kind: 'charge', x: sx, y: sy, x2: u.x, y2: u.y, ...this.mapPosition(u),
        t: 0, side: u.side, color: (CLASSES[u.cls] || CLASSES.warrior).color });
    }
    return moved;
  },

  /* 死亡之握：沿直线拉目标，遇到地形时停在碰撞前。 */
  pullTo(u, tgt, maxD) {
    const dx = u.x - tgt.x, dy = u.y - tgt.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d <= u.range * 0.8) return 0;
    const step = Math.min(maxD || 120, Math.max(0, d - u.range * 0.8));
    if (step < 16) return 0;
    const x = tgt.x, y = tgt.y;
    this.displace(tgt, clamp(tgt.x + dx / d * step, 20, this.field.w - 20),
      clamp(tgt.y + dy / d * step, 20, this.field.h - 20));
    tgt.h = this.layerAt(tgt.x, tgt.y, tgt);
    return dist(x, y, tgt.x, tgt.y);
  },

  playSpellPose(u, skill, fallback, fromCast = false) {
    if (u.dead || u.castKind) return;
    u.weaponStrike = null;
    u.spellPoseAt = this.t;
    u.spellPoseUntil = this.t + SPELL_RELEASE_POSE_TIME;
    u.spellPoseFromCast = fromCast;
    u.handGlowSchool = spellHandSchool(skill, fallback);
  },

  playSkillPose(u, skill, target, fallback) {
    if (u.dead || skill?.cast) return;
    const school = skill?.fxSchool || skill?.style;
    const pose = skill?.actionPose ?? (skill?.totem || isSpellSchool(school) ? 'spell' : fallback);
    if (pose === 'spell') {
      this.playSpellPose(u, skill);
    } else if (pose === 'ranged') {
      u.weaponStrike = null;
      u.spellPoseUntil = 0;
    } else if (pose === 'weapon' && target && this.distanceBetween(u, target) <= u.range + 6) {
      const hand = -(u.lastWeaponHand ?? u.weaponStrike?.hand ?? -1);
      u.lastWeaponHand = hand;
      u.spellPoseUntil = 0;
      u.weaponStrike = { time: this.t, yaw: Math.atan2(target.x - u.x, target.y - u.y), hand };
    }
  },

  melee(u, t, requested) {
    if (!this.canAffect(u, t)) return;
    this.mountCombat(u);
    const role = ROLES[u.role];
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    u.lastFightT = this.t;
    /* 缴械：不能普攻，但技能照放（tryTactical 在 melee 之前走）。
       只空过出手、照常推冷却，不锁死单位。 */
    if (this.t < (u.disarmT || 0)) {
      u.cd = Math.max(u.cd, role.cd);
      u.swing = 0;
      return;
    }
    const opening = u.stealth && this.isHidden(u, t);   // 潜行中且没被察觉 = 真偷袭
    const stealthed = !!u.stealth;                       // 出手前是否在潜行（野性德撕碎：潜行中释放 ×1.5）
    if (u.stealth) this.breakStealth(u, 'attack');   // 出手即现形
    const pick = { ...(requested || this.chooseSkill(u, t)) };
    if (pick.target && !pick.target.dead) { t = pick.target; u.tgt = t; }
    pick.s = this.prepareAttack(u, t, pick.s);
    if (pick.s?.totem || pick.s?.cloneT) { this.castSelfAttack(u, pick.s); return; }
    /* 惩戒骑专用通道：神罚标记 / 直线风暴不走常规近战命中。 */
    if (pick.s && pick.s.kind === 'penance' && t && !t.dead) { this.castPenance(u, t, pick.s); return; }
    if (pick.s && pick.s.coneLen && t && !t.dead) { this.castConeStorm(u, t, pick.s); return; }
    /* 邪DK专用通道：湮疮一击当场引爆疮口+汁液传病（亡骸军团走 totem/castSelfAttack 通道）。 */
    if (pick.s && pick.s.woundBurst && t && !t.dead) { this.castWoundBurst(u, t, pick.s); return; }
    this.playSkillPose(u, pick.s, t, 'weapon');
    /* 灵魂燃烧提前结清施法者自己的持续伤害。 */
    if (pick.s && pick.s.soulburn && t && !t.dead) {
      this.soulburn(t, u, pick.s);
      u.cd = ROLES[u.role].cd * (0.92 + Math.random() * 0.16);
      this.fx.push({ kind: 'skill', soft: false, x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: pick.s.name, color: cls.color });
      return;
    }
    const mul = pick.s ? (pick.s.dmg || 1) : 1;
    /* 突然死亡（武器战）：每 N 次出手亮一次。已亮着时不再重新计数，
       直到这次强化致死打出去才熄灭 —— 欧非同权，每局触发次数可测。 */
    if (u.sdEvery) {
      u.sdCount = (u.sdCount || 0) + 1;
      if (u.sdCount >= u.sdEvery && !u.sdArmed) {
        u.sdCount = 0;
        u.sdArmed = true;
        this.fx.push({ kind: 'skill', soft: true, x: u.x, y: u.y - 22, ...this.mapPosition(u), t: 0, text: '突然死亡', color: cls.color });
      }
    }
    /* 摧枯拉朽（武器战）：连续打同一个目标伤害递增，换目标清零。
       首击无加成，第二击 +10%，第三击起满层 +20%…… 上限由数据层定。 */
    let rampMul = 1;
    if (u.rampVal && t && !t.dead) {
      if (u.rampTgt === t.id) u.rampStack = Math.min(u.rampMax, u.rampStack + 1);
      else { u.rampTgt = t.id; u.rampStack = 0; }
      rampMul = 1 + u.rampVal * u.rampStack;
    }
    // 瞬发攻击按读条平衡系数打折；读条技能走 beginCast，dmg 不打折
    const bal = pick.s && pick.s.cast ? 1 : INSTANT_BALANCE;
    // 混合职业税：能自愈的职业，输出比纯输出职业低一档
    const tax = (cls.hybrid || (cls.skills && cls.skills.heal)) ? HYBRID_DMG_TAX : 1;
    /* 先手加成：被察觉了就不算偷袭 —— 侦测环的存在才有意义。
       加成叠在被动乘数里（和处决/复仇并列），一处结算，不散落。 */
    const pas = this.passiveMul(u, t) * (opening ? 1 + (u.openingMul || 0) : 1);
    const wrath = this.t < (u.wrathT || 0) ? (u.wrathMul || 0.3) : 0;
    const dance = this.t < (u.burstT || 0) ? (u.burstMul || 1) : 1;
    const aura = this.t < (u.totemDmgT || 0) ? (1 + (u.totemDmg || 0)) : 1;   // 风怒图腾
    /* 拳谱：连对第三式 +30%，断谱的第三式只有 50%。连招层数（拳谱大师）
       每连对一式 +3%，断谱清零，上限 15%。 */
    let formMul = 1;
    if (pick.formLast) {
      if (pick.formChained) {
        u.formHits = Math.min(5, (u.formHits || 0) + 1);
        u.formBonus = Math.min(0.15, (u.formPerHit || 0.03) * u.formHits);
        formMul = 1 + ((CLASSES[u.cls] || {}).skills || {}).form.bonus;
      } else if (pick.formBroken) {
        u.formHits = 0; u.formBonus = 0;
        formMul = ((CLASSES[u.cls] || {}).skills || {}).form.breakMul;
      } else {
        /* 气不够没打成旭日，不算断谱也不算连对，保持原样 */
        formMul = 1;
      }
    } else if (pick.formBroken) {
      u.formHits = 0; u.formBonus = 0;
    }
    /* 撕碎潜行加成：潜行中释放的那一击 ×1.5（野性德）。
       和 opening 首击被动（+10%）并存、各自结算：一个是「技能条件」，一个是「状态加成」。 */
    const stealthMul = stealthed && pick.s && pick.s.stealthMul ? pick.s.stealthMul : 1;
    const dmg = u.atk * (this.t < u.dmgT ? CRATE_DMG : 1) * mul * bal * tax * pas
      * (1 + wrath) * dance * aura * (1 + (u.formBonus || 0)) * formMul * stealthMul
      * rampMul
      * this.skillMul(u, t, pick.s) * this.rollProc(u) * (0.88 + Math.random() * 0.24);
    if (pick.s && pick.s.cast) {
      this.beginCast(u, 'attack', pick.s, pick.burst, t, null, dmg, pick.manual);
      return;
    }
    u.cd = role.cd * (0.9 + Math.random() * 0.2);
    u.swing = 1;
    /* 资源结算与真正出手同步：攒的加、耗的扣。打空（目标已死）不走这里，
       所以「挥空」不会白拿怒气。 */
    /* 狂野怒火（兽王猎）：窗口内杀戮命令免消耗，其余技能照扣。
       突然死亡（武器战）：亮着时打致死打击 —— 这次不扣怒，强化由 skillMul 结算。 */
    if (pick.s && pick.s.cost && !(pick.s.petBite && this.t < (u.frenzyT || 0))) {
      if (u.sdArmed && pick.s.healCut) { u.sdArmed = false; this.stat.sdProc++; }
      else u.rage = Math.max(0, u.rage - pick.s.cost);
    }
    if (pick.s && pick.s.gain) {
      /* 野性德撕碎：猛虎之怒窗口内每击 +burstGain(3) 星，加速凶猛撕咬循环。 */
      const g = (this.t < u.burstT && pick.s.burstGain) ? pick.s.burstGain : pick.s.gain;
      u.rage = Math.min(u.rageMax, u.rage + g);
    }
    if (pick.s && pick.s.cd) u.atkCd[pick.s.name] = this.t + pick.s.cd;
    if (pick.s?.petBite) {
      this.commandPet(u, t, pick.s, dmg);
      return;
    }
    this.recordAttackTravel(u, t, pick.s);
    this.applySkillHit(u, t, pick.s, dmg);
    /* 乘胜追击（武器战）：命中斩杀线内（≤35%）目标 → 返还 20 怒；
       若这一击击杀目标 → 冲锋 CD 清零 + 回复 20% 血量。
       残局追击加速器 —— 敌人血量健康时这个分支根本不会进。 */
    if (u.momGain && t && t.hp <= t.maxHp * u.momAt) {
      u.rage = Math.min(u.rageMax, u.rage + u.momGain);
      this.stat.momProc++;
      if (t.dead && u.momKillPct) {
        u.mobCd = 0;
        this.heal(u, u.maxHp * u.momKillPct, u);
        this.stat.momKill++;
        this.fx.push({ kind: 'skill', soft: false, x: u.x, y: u.y - 26, ...this.mapPosition(u), t: 0, text: '乘胜追击', color: cls.color });
      } else {
        this.fx.push({ kind: 'skill', soft: true, x: u.x, y: u.y - 26, ...this.mapPosition(u), t: 0, text: '乘胜追击', color: cls.color });
      }
    }
    /* 风怒武器（增强萨）：确定性计数触发 —— 每 3 次出手追加一发 0.6 倍。
       和 rollProc 的随机追加区别开：这是「攒够次数必出」，节奏可预期。 */
    if (u.wfEvery > 0) {
      u.wfCount = (u.wfCount || 0) + 1;
      if (u.wfCount >= u.wfEvery && t && !t.dead && dmg > 0) {
        u.wfCount = 0;
        this.hurt(t, dmg * u.wfMul * INSTANT_BALANCE, u);
        this.fx.push({ kind: 'slash', x: (u.x + t.x) / 2, y: (u.y + t.y) / 2 - 4, ...this.mapPosition(u), t: 0, ang: Math.atan2(t.y - u.y, t.x - u.x) });
      }
    }
    if (!u.dead && this.t < u.cloneT && !t.dead && dmg > 0) this.mirrorMonkStrike(u, t, dmg);
    this.fx.push({ kind: 'slash', x: (u.x + t.x) / 2, y: (u.y + t.y) / 2 - 8, ...this.mapPosition(u), t: 0, ang: Math.atan2(t.y - u.y, t.x - u.x) });
    // 每次出手都是技能：无 CD 的小字淡显，大招醒目，别让人看着像在普攻
    if (pick.s) this.fx.push({ kind: 'skill', soft: !pick.burst, x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: pick.s.name, color: cls.color });
  },

  shoot(u, t, requested) {
    if (!this.canAffect(u, t)) return;
    this.mountCombat(u);
    const role = ROLES[u.role];
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    u.lastFightT = this.t;
    if (this.t < (u.disarmT || 0)) {
      u.cd = Math.max(u.cd, role.cd);
      return;
    }
    if (u.stealth) this.breakStealth(u, 'attack');   // 出手即现形
    /* 瞄准射击：大招就绪时改打射程内血比例最低的人。只在大招那一发生效，
       不干扰平时的索敌，也不把人从岗位上钓走。 */
    const bs = cls.skills && cls.skills.burst;
    if (!requested && bs?.finish && this.t >= u.burstCd && this.mayRedirectAttack(u, t)) {
      let best = t, low = t.hp / t.maxHp;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || o === t) continue;
        if (this.isHidden(o, u) || this.t < o.feignT || !this.canHit(u, o)
            || !this.battlefieldAllowsAlternateTarget(u, t, o)) continue;
        if (this.distanceBetween(u, o) > u.range + 40) continue;
        const r = o.hp / o.maxHp;
        if (r < low) { low = r; best = o; }
      }
      t = best;
    }
    const pick = { ...(requested || this.chooseSkill(u, t)) };
    if (pick.s?.name) u['_sk_' + pick.s.name] = (u['_sk_' + pick.s.name] || 0) + 1;   // 样板间审计：施放次数
    if (pick.target) t = pick.target;
    pick.s = this.prepareAttack(u, t, pick.s);
    if (pick.s?.totem || pick.s?.cloneT) { this.castSelfAttack(u, pick.s); return; }
    const hunter = u.cls === 'hunter' || CLASS_FAMILY[u.cls] === '猎人';
    this.playSkillPose(u, pick.s, t, hunter ? 'ranged' : 'spell');
    /* 灵魂燃烧提前结清施法者自己的持续伤害。 */
    if (pick.s && pick.s.soulburn && t && !t.dead) {
      this.soulburn(t, u, pick.s);
      u.cd = ROLES[u.role].cd * (0.92 + Math.random() * 0.16);
      this.fx.push({ kind: 'skill', soft: false, x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: pick.s.name, color: cls.color });
      return;
    }
    const mul = pick.s ? (pick.s.dmg || 1) : 1;
    // 瞬发攻击按读条平衡系数打折；读条技能走 beginCast，dmg 不打折
    const bal = pick.s && pick.s.cast ? 1 : INSTANT_BALANCE;
    const tax = (cls.hybrid || (cls.skills && cls.skills.heal)) ? HYBRID_DMG_TAX : 1;
    const wrath = this.t < (u.wrathT || 0) ? (u.wrathMul || 0.3) : 0;
    const dance = this.t < (u.burstT || 0) ? (u.burstMul || 1) : 1;
    const aura = this.t < (u.totemDmgT || 0) ? (1 + (u.totemDmg || 0)) : 1;   // 风怒图腾
    const dmg = u.atk * (this.t < u.dmgT ? CRATE_DMG : 1) * mul * bal * tax * (1 + wrath) * dance * aura
      * this.skillMul(u, t, pick.s) * this.rollProc(u) * (0.9 + Math.random() * 0.2);
    if (pick.s && pick.s.cast) {
      this.beginCast(u, 'attack', pick.s, pick.burst, t, null, dmg, pick.manual);
      return;
    }
    u.cd = role.cd * (0.92 + Math.random() * 0.16);
    /* 远程瞬发也要结算资源：闪电链（cost:5）走这条，不扣漩涡就能无限放。 */
    /* 狂野怒火（兽王猎）：窗口内杀戮命令免消耗，其余技能照扣 */
    if (pick.s && pick.s.cost && !(pick.s.petBite && this.t < (u.frenzyT || 0)))
      u.rage = Math.max(0, u.rage - pick.s.cost);
    if (pick.s && pick.s.gain) {
      const g = (this.t < u.burstT && pick.s.burstGain) ? pick.s.burstGain : pick.s.gain;
      u.rage = Math.min(u.rageMax, u.rage + g);
    }
    if (pick.s && pick.s.cd) u.atkCd[pick.s.name] = this.t + pick.s.cd;
    if (pick.s?.petBite) {
      this.commandPet(u, t, pick.s, dmg);
      return;
    }
    this.shots.push({
      x: u.x, y: u.y - 6, tgt: t, dmg,
      originX: u.x, originY: u.y, origin: this.mapPosition(u), originHeight: this.elevationAt(u.x, u.y, u) + 12,
      side: u.side, sp: 420, kind: 'arrow', from: u,
      skill: pick.s, school: pick.s?.fxSchool, style: pick.s?.style || 'arrow',
    });
    /* 闪电链是耗 5 点漩涡的爆发键，技能名不做淡显；普通填充招仍然淡显。 */
    if (pick.s) this.fx.push({ kind: 'skill', soft: !pick.burst && !pick.s.chain, x: u.x, y: u.y - 18, ...this.mapPosition(u), t: 0, text: pick.s.name, color: cls.color });
  },

  /* 所有回血都走这里：致死打击的减疗才能统一生效。
     「自己奶自己」的折扣不在这里做 —— 那属于治疗技能本身的系数（heal.self），
     否则 DK 的死亡缠绕、德鲁伊的 HoT 也会被一起算进去。 */
  /* 挂一个持续治疗。按 key 区分：同一 key 刷新/续时，不同 key 并存。
     cfg: { key, dur, total（整段名义治疗比例）, tick（每跳间隔，默认 2s）,
            from, stacks, maxStack, bloom }
     HoT 不是每帧连续跳，而是每 tick 秒跳一大口（WoW 的回春/绽放就是 2 秒
     一跳）。这一口按 dur/tick 均分 total，满血时溢出——溢出正是平衡阀，
     不必再靠压数值或加 CD 节流去压治疗量。 */
  addHot(t, cfg, from, skill) {
    if (!t || t.dead || !cfg) return;
    let h = null;
    for (const x of t.hots) if (x.key === cfg.key && (!cfg.perCaster || x.from === from)) { h = x; break; }
    const dur = cfg.dur || 5;
    const tick = cfg.tick || 2;
    const jumps = Math.max(1, Math.floor(dur / tick));
    const perTick = t.maxHp * (cfg.total || 0) / jumps;
    if (!h) {
      h = { key: cfg.key, until: 0, nextTick: 0, perTick: 0, interval: tick,
            from: from || null, stacks: 0, maxStack: cfg.maxStack || 0, bloom: cfg.bloom || 0 };
      t.hots.push(h);
    }
    /* 同 key 还在跳就不续时：以前连续读愈合会把 5 秒 HoT 重置到永远走不完，
       「立即 + 持续」实际只兑现立即那一口，德鲁伊单挑 DK 必倒。
       生命绽放（多叠层）和显式 allowRefresh 的才允许续。 */
    if (h.until > this.t && !cfg.allowRefresh && h.maxStack <= 1) return h;
    let bloomed = false;
    if (h.maxStack > 1) {
      const before = h.stacks;
      h.stacks = Math.min(h.maxStack, h.stacks + 1);
      // 只在首次叠满那一刻绽放；之后满层续时不再重复触发
      if (cfg.bloom && h.stacks >= h.maxStack && before < h.maxStack) bloomed = true;
    }
    h.interval = tick;
    h.perTick = perTick * (h.maxStack > 1 ? h.stacks : 1);
    h.nextTick = this.t + tick;
    h.until = this.t + dur;
    h.from = from || h.from;
    if (bloomed) {
      this.heal(t, t.maxHp * cfg.bloom, from);
      this.fx.push({ kind: 'heal', x: t.x, y: t.y - 14, ...this.mapPosition(t), t: 0, side: t.side,
                     ally: from && from.id !== t.id, pct: cfg.bloom, ...skillVisualEvent(from, skill) });
    }
    return h;
  },

  /* 续时：把目标身上所有 HoT 的到期时刻延长 sec 秒（迅捷治愈 / 绽放）。 */
  extendHots(t, sec) {
    if (!t || t.dead) return 0;
    let n = 0;
    for (const h of t.hots) {
      if (h.until > this.t) { h.until += sec; n++; }
    }
    return n;
  },

  /* 消耗目标身上最快的那个 HoT，返回它（迅捷治愈的燃料）。 */
  consumeHot(t) {
    if (!t || t.dead || !t.hots.length) return null;
    let idx = -1, soon = Infinity;
    for (let i = 0; i < t.hots.length; i++) {
      if (t.hots[i].until > this.t && t.hots[i].until < soon) { soon = t.hots[i].until; idx = i; }
    }
    if (idx < 0) return null;
    return t.hots.splice(idx, 1)[0];
  },

  heal(t, amount, from) {
    if (t.dead || this.t < (t.cycloneT || 0) || amount <= 0) return 0;   // 旋风：免疫治疗
    /* 戒律牧的治疗（快速治疗 / 救赎外溢）顺手给目标续上救赎标记，
       这样「边打边奶」能自我维持；from===t 的自愈不挂，避免自己转给自己。 */
    if (from && from !== t && from.atonePct > 0 && from.side === t.side) {
      t.atoneT = this.t + from.atoneDur; t.atoneBy = from.id;
    }
    /* 织雾的雾标记：治疗带雾队友时放大 35%（由施法者自己的 mistMul 决定）。
       和道标/救赎一样按 from 认领，两个织雾不会串台。 */
    if (from && from.mistMul > 0 && t.mistBy === from.id && this.t < t.mistT) {
      amount *= 1 + from.mistMul;
    }
    /* 恩护：生命缚誓者（目标血比自己低时治疗 +20%）、高地专精 */
    if (from && from.lifeBinder && t.hp / t.maxHp < from.hp / from.maxHp) amount *= 1 + from.lifeBinder;
    /* 恢复德三被动：自然集中（全部治疗 +10%）、生命之树形态（治疗 +12%）、
       自然之愈（只奶自己时 +30%）。相乘叠加，只作用于施法者自己。 */
    if (from) {
      if (from.healMul) amount *= 1 + from.healMul;
      if (from.treeHealMul) amount *= 1 + from.treeHealMul;
      if (from === t && from.selfHealMul) amount *= 1 + from.selfHealMul;
      /* 狂热圣光（奶骑）：HP <50% 的险境时段治疗 +25%。血量状态触发，
         不挂任何主动技；和牺牲光环（HP>50% 生效）在时间上互补。 */
      if (from.zealHeal && from.hp / from.maxHp < from.zealAt) {
        amount *= 1 + from.zealHeal;
        from.zealHits = (from.zealHits || 0) + 1;
      }
    }
    if (from && from.highHealBonus && from.h === 'r') amount *= 1 + from.highHealBonus;
    amount *= 1 + (t.healTaken || 0);   // 亡者之韧：先放大再加减疗
    const cut = this.t < t.healCutT ? (t.healCutMul || 0.5) : 1;
    const before = t.hp;
    t.hp = Math.min(t.maxHp, t.hp + amount * cut);
    // 治疗量按「实际回上去的血」算，不按名义值；溢出部分不计
    const healed = t.hp - before;
    if (healed > 0) (from || t).healDone += healed;
    /* 时光停滞（恩护大招）：持续期间所有治疗附带时光回溯 ——
       治疗量的 40% 转成 3 秒护盾，抵消目标后续受到的伤害。 */
    if (from && !from.dead && this.t < (from.timeStopT || 0) && t && !t.dead && amount > 0) {
      t.shieldHp = Math.min(t.maxHp * 0.6, (t.shieldHp || 0) + amount * 0.4);
      t.shieldT = Math.max(t.shieldT || 0, this.t + 3);
    }
    /* 恩护·回响（新语义）：标记挂在施法者身上 —— 标记一名队友后，接下来
       释放的治疗法术复制一份给回响目标（一次性，15 秒窗口）。
       共鸣：回响目标血量低于 30% 时复制治疗 ×1.5。 */
    if (from && from !== t && from.echoTgt && this.t < (from.echoTgtUntil || 0) && !this._echoing) {
      const eo = this.units.find(o => o && o.id === from.echoTgt && !o.dead && o !== t);
      from.echoTgt = 0; from.echoTgtUntil = 0;
      if (eo) {
        const boost = (eo.hp / eo.maxHp < 0.30 && from.hasResonance) ? 1.5 : 1;
        this._echoing = true;
        try { this.heal(eo, amount * 0.5 * boost, from); } finally { this._echoing = false; }
        this.fx.push({ kind: 'heal', school: 'nature', x: eo.x, y: eo.y - 14, worldY: eo.y, t: 0, side: from.side });
      }
    }
    /* 圣光道标（v5 滚动版）：被震击治疗过的友军是道标——奶骑治疗任何人时
       50% 镜像流向道标目标。道标跟着震击治疗走（打给谁谁就是道标），
       6 秒自然过期；挂载方是自己时不再镜像（from===bo 防递归）。 */
    if (from && from !== t && !from.dead && from.beaconMul > 0
        && from.beaconTgt && this.t < (from.beaconUntil || 0)) {
      const bo = this.units.find(o => o && o.id === from.beaconTgt && !o.dead && o !== t);
      if (bo) {
        /* 镜像量按名义值计（道标经济口径）：道标目标多半刚被震击奶过，
           按实际回血算会因溢出而漏记。 */
        const nominal = amount * from.beaconMul;
        this.heal(bo, nominal, from);
        from.mirrorHeal = (from.mirrorHeal || 0) + nominal;
      }
    }
    return t.hp - before;
  },

  /* hurt 的 school 参数：伤害派系（fire/shadow/物理…），烙印加成靠它分流。
     没传的按物理处理 —— 平砍、宠物咬、图腾拍击都是物理。 */
  hurt(t, dmg, from, school) {
    if (t.dead) return;
    /* 百发百中（射击猎）窗口审计：来源处于爆发窗口时累计其窗口伤害。 */
    if (from && !from.dead && from.trueshotT && this.t < from.trueshotT) from._tsDmg = (from._tsDmg || 0) + dmg;
    if (this.t < (t.immuneT || 0)) return;   // 圣盾术：刀箭直接穿过
    if (this.t < (t.cycloneT || 0)) return;  // 旋风：吹上天免疫一切伤害（DoT tick 也走这里被拦）
    // 武僧/恶魔猎手的闪避：留个飘字，没打中就不算进战
    if (this.t < t.dodgeT && Math.random() < 0.35) {
      this.fx.push({ kind: 'dodge', x: t.x, y: t.y - 12, ...this.mapPosition(t), t: 0 });
      return;
    }
    if (dmg > 0) this.mountCombat(t);
    // 被伤害打中（单体或范围）立刻现形；闪避掉的不算
    if (t.stealth) this.breakStealth(t, 'hit');
    /* 致盲：任何伤害立刻醒。放在减伤之前，哪怕这一刀被盾吃掉也算打破。 */
    if (this.t < (t.blindT || 0)) { t.blindT = 0; t.rootT = 0; }
    /* 忏悔（奶骑软控）：受到任何伤害立即清醒——这是它和硬控的本质区别。 */
    if (this.t < (t.sleepT || 0)) {
      t.sleepT = 0;
      this.fx.push({ kind: 'stun', x: t.x, y: t.y - 18, ...this.mapPosition(t), t: 0, color: '#FFE9A8' });
    }
    /* 神罚引爆池（惩戒骑）：标记期内施术者对该目标造成的全部伤害入账。 */
    if (t.penT > this.t && from === t.penBy && dmg > 0) t.penPool = (t.penPool || 0) + dmg;
    /* 牺牲光环（奶骑）：队友受伤时，30 码内 HP>50% 的牺牲光环骑士替其
       承担 5%（队友少挨这 5%，骑士多挨这 5%）。骑士血量 <15% 自动停手；
       _sacLock 防止转移来的伤害再触发别的骑士的光环（连环套）。
       转移伤害照常走 hurt 入口 → 神圣壁垒的受击回能自然触发。 */
    if (!this._sacLock && from && from !== t && dmg > 0 && t.side != null) {
      const holder = (this.units || []).find(p => p && !p.dead && p !== t && p.side === t.side
        && p.sacMul && p.hp / p.maxHp > p.sacFloor
        && this.distanceBetween(p, t) <= p.sacR);
      if (holder) {
        const taken = dmg * holder.sacMul;
        dmg -= taken;
        holder.sacHits = (holder.sacHits || 0) + 1;
        this._sacLock = true;
        try { this.hurt(holder, taken, from, school); } finally { this._sacLock = false; }
      }
    }
    /* 常驻减伤（坚韧一家）：只有数据里填了 key:'pdr' 的被动才有值，
       没填的职业 pDr = 0，行为与改动前完全一致。 */
    if (t.pDr) dmg *= 1 - t.pDr;
    /* 亡语·滚雪球（邪DK）：每层受伤 -1%（上限 10 层）。 */
    if (t.snowVal && t.snowStacks) dmg *= 1 - (t.snowDR || 0.01) * t.snowStacks;
    /* 骸骨壁垒（邪DK）：每层受伤 -3%，按消耗前层数结算；被击消耗 1 层
       （0.5s 节流——DoT 连跳不剥层，按「每次被攻击命中」的体感走）。 */
    if (t.boneMax && t.boneStacks > 0 && from && from !== t) {
      dmg *= 1 - (t.boneVal || 0.03) * t.boneStacks;
      if (this.t >= (t.boneHurtT || 0)) {
        t.boneHurtT = this.t + 0.5;
        t.boneStacks--;
      }
    }
    /* 神圣庇佑（惩戒骑）：6 秒窗口 -30% 受伤（护盾另算）。 */
    if (this.t < (t.blessT || 0)) dmg *= (t.blessDRMul || 1);
    /* 殉道之焰（惩戒骑）：被围时受伤 -10%。 */
    if (t.martyrVal && this.foesNear(t, t.martyrR) >= t.martyrMin) dmg *= 1 - t.martyrDR;
    // 猎人印记：全队对这个目标的伤害都吃 +8%，不是只有猎人自己
    if (t.markT > this.t && t.markDmg > 0) dmg *= 1 + t.markDmg;
    /* 烙印：目标带魔法烙印时法术伤害 +5%，带物理烙印时物理伤害 +5%。
       两种烙印独立挂、可以同时存在（被 DH 和武僧都打过）；
       放在减伤之前、印记之后，和易伤同一档结算。 */
    if (from && from !== t) {
      const spellHit = isSpellSchool(school);
      if (t.brandSpellBy && spellHit) dmg *= 1.05;
      else if (t.brandPhysBy && !spellHit) dmg *= 1.05;
    }
    /* 混乱之箭：这一发无视目标减伤（护盾仍然能吸收） */
    const pierce = !!(from && from.pierceNext);
    if (pierce && from) from.pierceNext = false;
    if (this.t < t.drT && !pierce) dmg *= t.dr;
    /* 守护德铁鬃：每层独立计时的减伤，乘法叠加（0.92^N），上限 6 层≈39%。
       和护甲一样可被混乱之箭 pierce 无视；每层各自到期，过期层清掉。 */
    if (t.furStacks && t.furStacks.length && !pierce) {
      const fur = ((CLASSES[t.cls] || {}).skills || {}).fur;
      const live = t.furStacks.filter(exp => exp > this.t);
      t.furStacks = live;   // 顺手清掉过期层
      if (fur && live.length) dmg *= Math.pow(1 - (fur.dr || 0.08), live.length);
    }
    if (this.t < (t.totemDrT || 0) && !pierce) dmg *= 1 - t.totemDr;   // 灵魂链接图腾减伤
    /* 业报之触（踏风）：6 秒窗口内受到的伤害一半存进池子，自己只承另一半。
       池子到期后由 updateUnit 一次性弹给周围敌人 —— 被围得越狠，还回去的越多。
       放在减伤之后、扣血之前；反射的递归那一刀不重复入池。 */
    if (this.t < (t.karmaT || 0) && from && from !== t && !this._reflecting) {
      const keep = dmg * (t.karmaKeep || 0.5);
      t.karmaPool += keep;
      dmg -= keep;
    }
    /* 复仇：挨打就开一个 3 秒窗口，下一次出手吃掉它。
       放在这里而不是 applySkillHit，是为了让 DoT、AOE 溅射也算「挨打」。 */
    if (from && from !== t) t.vengT = this.t + 3;
    /* 反击（剑在人在）：把这刀的 15% 弹回去。
       用实例标记而不是加参数 —— 外面任何对 hurt 的包装（测试脚本、UI 钩子）
       都会把多余参数丢掉，靠参数防递归一旦被包装就会无限递归。 */
    if (!this._reflecting && from && from !== t
        && this.t < t.reflectT && t.reflectMul > 0) {
      this._reflecting = true;
      try { this.hurt(from, dmg * t.reflectMul, t); }
      finally { this._reflecting = false; }
    }
    /* 痛苦转化（复仇）：挨打的一部分变成护盾，不是回血 */
    if (t.painShift && from && from !== t && !this._reflecting) {
      t.shieldHp = Math.min(t.maxHp * 0.35, t.shieldHp + dmg * t.painShift);
      t.shieldT = this.t + 6;
    }
    /* 时间膨胀：窗口内的一半伤害转成 8 秒 DoT 延后结算 */
    if (this.t < (t.dilateT || 0) && from && from !== t && !this._reflecting) {
      const deferred = dmg * (t.dilateDot || 0.5);
      dmg -= deferred;
      const old = this.t < t.dotT ? t.dotDps * (t.dotT - this.t) : 0;
      t.dotT = this.t + 8;
      t.dotDps = (old + deferred) / 8;
      t.dotFrom = from;
    }
    /* 回溯：记录最近 5 秒真实承伤，恩护被动在队友大额掉血时回血 */
    if (!this._reflecting && t.dmgLog) {
      t.dmgLog.push({ t: this.t, dmg });
      while (t.dmgLog.length && t.dmgLog[0].t < this.t - 5) t.dmgLog.shift();
      if (t.rewindVal && t.rewindCdVal && this.t >= (t.rewindCd || 0) && dmg > t.maxHp * 0.12) {
        const pay = t.dmgLog.reduce((s, x) => s + x.dmg, 0) * t.rewindVal;
        if (pay > 0) {
          this.heal(t, pay, from || t);
          t.rewindCd = this.t + t.rewindCdVal;
          this.fx.push({ kind: 'cast', x: t.x, y: t.y - 20, ...this.mapPosition(t), t: 0, color: '#4FAF8E' });
        }
      }
    }
    const hpBefore = t.hp;
    /* 护盾先吃这一刀，剩下的才掉血。
       raw 留一份「护盾之前」的伤害：开旗被打断要按真实吃到的伤害算，
       否则坦克顶着盾就能把旗读穿 —— 那样护盾就不只是减伤，而是免打断。 */
    const raw = dmg;
    if (t.shieldHp > 0 && this.t < t.shieldT) {
      const ab = Math.min(t.shieldHp, dmg);
      t.shieldHp -= ab;
      dmg -= ab;
      if (t.blessShield) t.blessAbsorb = (t.blessAbsorb || 0) + ab;
      if (t.shieldHp <= 0.01) { t.shieldHp = 0; t.shieldT = 0; if (t.blessShield) this.explodeBlessing(t); }
      if (ab > 0.5) this.fx.push({ kind: 'absorb', x: t.x, y: t.y - 8, ...this.mapPosition(t), t: 0 });
    }
    /* 复仇之怒扩触发（惩戒骑）：自身单笔承伤 >15% HP 也进增伤窗口。 */
    if (t.wrathMul && (t.wrathSelfAt || 0) > 0 && dmg >= t.maxHp * t.wrathSelfAt
        && from && from !== t && this.t >= (t.wrathCd || 0)) {
      t.wrathT = this.t + (t.wrathDur || 3);
      t.wrathCd = this.t + (t.wrathCdVal || 6);
      this.fx.push({ kind: 'skill', x: t.x, y: t.y - 18, ...this.mapPosition(t), t: 0, text: '复仇之怒', color: (CLASSES[t.cls] || {}).color });
    }
    /* 被打回怒：坦克的怒气主来源。0.6 秒节流 ——
       被十几个人围着打也不能一秒攒满，否则「围殴」等于给对面送资源。 */
    if (t.rageOnHurt > 0 && from && from !== t && this.t >= (t.rageHurtT || 0)) {
      t.rageHurtT = this.t + (t.rageHurtGap || 0.6);
      t.rage = Math.min(t.rageMax, t.rage + t.rageOnHurt);
    }
    t.hp -= dmg;
    /* 赛后统计：伤害按「实际打掉的血 + 护盾吃掉的」算，溢出不计。
       反射的那一刀会递归走这里，自然算成反弹者打出的伤害。 */
    const landed = Math.min(hpBefore, Math.max(0, hpBefore - t.hp)) + (raw - dmg);
    t.dmgTaken += landed;
    if (from && from !== t) from.dmgDone += landed;
    /* 兽王猎：主人挨打时宠物跟着分一份伤害（45%），宠物会掉血、会阵亡，
       但宠物不占索敌列表、不抢战场单位 —— 这是「附属战斗单元」的代价。 */
    if (t.pet && t.pet.state !== 'dead' && landed > 0) this.hitPetByOwner(t, landed);
    /* 吸血鬼：按「实际打掉的血」回血，不是按名义伤害。
       from 必须在字段里填了 leech 才有值；反射/DoT 都不会凭空激活它，
       因为那两处的 from 要么是受害者自己、要么带 _reflecting 标记。 */
    if (from && from !== t && from.leech > 0 && !this._reflecting && dmg > 0) {
      this.heal(from, Math.min(dmg, hpBefore) * from.leech, from);
    }
    /* 救赎（戒律牧）：造成伤害时，把「实际打掉的血」的一部分转给带自己救赎标记的
       队友（最多 3 个）。和吸血同一处结算：都按实际掉血算、反射/DoT 不触发。
       走 heal() 让治疗记账到施法者头上；标记按 atoneBy 认领，避免两个戒律牧串台。 */
    if (from && from !== t && from.atonePct > 0 && !this._reflecting && landed > 0) {
      let given = 0;
      const share = landed * from.atonePct;
      for (const o of this.units) {
        if (given >= from.atoneMax) break;
        if (o.dead || o.side !== from.side) continue;
        if (o.atoneBy !== from.id || this.t >= o.atoneT) continue;
        if (o.hp >= o.maxHp) continue;
        this.heal(o, share, from);
        given++;
      }
    }
    // 掉血残影：血条上留一截红色慢慢退，缩几个像素也看得出挨了一发
    t.hpGhost = hpBefore;
    t.hpGhostT = this.t + 0.55;
    t.hitFlash = 0.3;   // 受击闪白留久一点，掉血在细血条上才看得出来

    // 记下是谁打的：挨射不还手是之前的毛病
    if (from && from !== t) {
      if (this.t - t.lastHitT > 1.5) this.stat.revenge++;
      // 连续被同一个弓手点射时不能只在第一箭记仇，之后就忘了继续挨打
      t.revengeT = this.t + 3.2;
      t.lastHitId = from.id;
      t.lastHitT = this.t;
    }

    /* 开旗被打断：任意伤害都真断、自己的进度清零重来；
       只断挨打的这一个人 —— 同一个圈里其他人照常读自己的条。 */
    this.interruptObjective(t, true);

    t.lastFightT = this.t;
    if (t.hp <= 0) this.kill(t, from);
  },

  kill(u, by) {
    this.dismount(u);
    this.onDeath(u, by);
    u.dead = true;
    if (this.control?.unit === u) this.releaseControl();
    /* 死亡直接中断自己的开旗读条（不算「被打断」，不记 capBreak） */
    this.interruptObjective(u, false);
    u.deadT = 0;
    u.deaths++;
    u.hp = 0;
    u.deathX = u.x; u.deathY = u.y;   // 灵魂医者按阵亡处找最近的己方墓地
    u.respawnAt = this.respawnAtFor(u);
    u.tgt = null;
    if (by) by.kills++;
    this.fx.push({ kind: 'down', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, side: u.side });
    /* 萨满一死，他插的图腾立刻跟着消失 —— 图腾是萨满持续引导的效果，
       主人倒下就不能继续生效（火元素不再打人、治疗之泉不再跳、光环全断）。
       复活后也不会回来：只删实体，不做延迟重建。 */
    for (let i = this.totems.length - 1; i >= 0; i--) {
      const o = this.totems[i];
      if (!o) continue;
      if (o.owner !== u.id) continue;
      this.fx.push({ kind: 'totemDown', x: o.x, y: o.y, ...this.mapPosition(o), t: 0, color: o.color });
      this.totems.splice(i, 1);
    }
    /* 兽王猎一死，宠物直接消失（不留尸体、不进复活队列）；
       复活后由 spawn 末尾的 summonPet 重新召唤一只全新的。 */
    if (u.pet) {
      const pi = this.pets.indexOf(u.pet);
      if (pi >= 0) this.pets.splice(pi, 1);
      u.pet = null;
      this.fx.push({ kind: 'totemDown', x: u.x + 12, y: u.y + 8, ...this.mapPosition(u), t: 0, color: '#D2A679' });
    }
    /* 烙印随死亡清除：DH/武僧挂的加伤 debuff 不跨复活 */
    u.brandSpellBy = 0; u.brandPhysBy = 0;
    /* 腐蚀之种：带腐蚀的目标死亡时爆开，给周围敌人挂上剩余腐蚀伤害。 */
    if (u.seedBy && this.t < (u.seedT || 0) && !u.seedBy.dead) {
      const src = u.seedBy;
      src._seedBursts = (src._seedBursts || 0) + 1;   // 样板间审计：种子死亡爆开
      const pay = src.seedVal || 0.5;
      this.fx.push({ kind: 'aoe', school: 'shadow', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, ...u.seedVisual, r: src.seedR || 50, color: '#8B4AE0' });
      for (const o of this.units) {
        if (o.dead || o.side === src.side) continue;
        if (this.distanceBetween(o, u) > (src.seedR || 50)) continue;
        this.hurt(o, src.atk * 0.45 * pay, src);
        o.dotT = this.t + 8; o.dotDps = src.atk * 0.05 * pay; o.dotFrom = src;
      }
    }
    /* 亡语（邪DK）：①滚雪球——任一单位死亡（双方），全场邪DK 伤害 +2%/受伤 -1%，
       上限 10 层，20s 无新死亡清零（清零计时在 updateAuras）；
       ②尸爆——带坏死疫病/腐坏疮口标记的敌人死亡，尸体 15 码爆炸 0.60 全额，炸到的活人挂坏死疫病（二次传染）。
       不连锁：尸爆炸死的标记尸体不再引爆（_dwBlasting 拦递归链），实测若场面太冷再开。 */
    for (const o of this.units) {
      if (o.dead || o.cls !== 'udk' || o.snowVal == null) continue;
      o.snowStacks = Math.min(o.snowMax || 10, (o.snowStacks || 0) + 1);
      o.snowT = this.t + (o.snowWindow || 20);
    }
    if (!this._dwBlasting) {
      let bomber = null;
      if (u.woundBy && this.t < (u.woundT || 0)) bomber = this.unitById(u.woundBy);
      if (!bomber) {
        const dot = (u.dots || []).find(d => d.key === '坏死疫病' && d.until > this.t
          && d.from && !d.from.dead && d.from.cls === 'udk');
        bomber = dot ? dot.from : null;
      }
      if (bomber && !bomber.dead && bomber.cls === 'udk') {
        this._dwBlasting = true;
        try {
          this.fx.push({ kind: 'aoe', school: 'shadow', x: u.x, y: u.y, ...this.mapPosition(u), t: 0, r: bomber.dwR || 30, color: (CLASSES[bomber.cls] || {}).color });
          for (const o of this.units) {
            if (o.dead || o.side === bomber.side) continue;
            if (this.distanceBetween(o, u) > (bomber.dwR || 30)) continue;
            this.hurt(o, bomber.atk * (bomber.dwVal || 0.60) * INSTANT_BALANCE, bomber, 'shadow');
            /* 尸爆传染（邪DK v1.9 试验）：炸到的活人挂坏死疫病——尸爆=伤害+二次传染事件，
               与汁液同口径（0.05/s × 10s，刷新不叠层）。 */
            if (bomber.dwInfect && !o.dead && this.t >= (o.immuneT || 0)) {
              this.addDot(o, { name: '坏死疫病', dot: 10, dotMul: 0.05, style: 'shadow', fxSchool: 'shadow' }, bomber);
              bomber._corpseInfectN = (bomber._corpseInfectN || 0) + 1;
            }
          }
          bomber._corpseBlasts = (bomber._corpseBlasts || 0) + 1;
          this.pushEvent((CLASSES[bomber.cls] || {}).name + '·亡语尸爆');
        } finally { this._dwBlasting = false; }
      }
    }
    /* 复仇之怒：附近队友倒下给惩戒骑一层短时增伤。
       范围 40 码 + 6 秒内部 CD，避免一局 8 次队友死亡叠成常驻。 */
    for (const o of this.units) {
      if (o.dead || o.id === u.id || o.side !== u.side || !o.wrathMul) continue;
      if (this.t < o.wrathCd) continue;
      if (this.distanceBetween(o, u) > (o.wrathRange || 40 * YARD)) continue;
      o.wrathT = this.t + (o.wrathDur || 3);
      o.wrathCd = this.t + (o.wrathCdVal || 6);
      this.fx.push({ kind: 'skill', x: o.x, y: o.y - 18, ...this.mapPosition(o), t: 0, text: '复仇之怒', color: (CLASSES[o.cls] || {}).color });
    }
    /* 复生（平衡德）：评级战场唯一的战复。同侧 20 码内存活且有充能的鸟德
       自动响应——2 秒施法后在德鲁伊身边复活（spawn 同款流程，省去墓地等待）。
       每局每德 1 充能；德鲁伊在 2s 内阵亡则充能不消耗、目标走正常重生。 */
    const rezCfg = (CLASSES.bdruid || {}).rez;
    if (rezCfg) {
      for (const d of this.units) {
        if (d.dead || d.cls !== 'bdruid' || d.side !== u.side || d.id === u.id) continue;
        if (d.rezUsed || d.rezUntil > this.t) continue;
        if (this.distanceBetween(d, u) > rezCfg.range) continue;
        d.rezUntil = this.t + rezCfg.delay;          // 施法中标记：期间不再响应第二具尸体
        d.rezTarget = u.id;
        (this._pendingRez ||= []).push({ unit: u, by: d, at: this.t + rezCfg.delay });
        this.fx.push({ kind: 'castStart', school: 'nature', x: d.x, y: d.y, ...this.mapPosition(d), t: 0 });
        this.pushEvent((CLASSES[d.cls] || {}).name + '·复生 · 施法中（' + (CLASSES[u.cls] || {}).name + '）');
        break;
      }
    }
  },

  /* ---------------- 移动 ----------------
     （水路导航 waterNav 已随战场结构移入 arathi.js / arathi-terrain.js） */
  clampBounds() {
    for (const u of this.units) {
      if (u.dead) continue;
      u.x = clamp(u.x, 26, this.field.w - 26);
      u.y = clamp(u.y, 26, this.field.h - 26);
    }
  },

  stealthOf(u) {
    const cls = CLASSES[u.cls];
    const sd = cls && cls.stealth;
    if (!sd) return null;
    /* 地图限定潜行（形态流转：熊德只在峡谷切豹潜行摸旗，
       占点/围攻图不改变已调平的分工与平衡）。 */
    if (sd.maps && sd.maps.indexOf(this.battlefield) < 0) return null;
    return sd;
  },

  /* 带真治疗技能的职业：本职是跟团奶人，不该抢着当旗手站桩。 */
  isHealer(u) {
    const cls = CLASSES[u.cls];
    return !!(cls && cls.skills && cls.skills.heal);
  },

  /* u 对 o 是否隐身：潜行中且 o 没察觉到他 */
  isHidden(u, o) {
    /* 旋风：吹上天的人对所有人「不可选」—— 不能被攻击/治疗/锁定/索敌，
       正是官方 Cyclone「无法行动但也无法被攻击」的双向隔离。 */
    if (this.t < (u.cycloneT || 0)) return true;
    return !!u.stealth && !(u.seenBy && u.seenBy[o.id] > this.t);
  },

  /* 这一方有没有人察觉到他（守军报警、据点人数要用） */
  seenBySide(u, side) {
    if (!u.stealth) return true;
    for (const o of this.units) {
      if (o.dead || o.side !== side) continue;
      if (u.seenBy && u.seenBy[o.id] > this.t) return true;
    }
    return false;
  },

  breakStealth(u, why) {
    if (!u.stealth) return;
    u.stealth = false;
    u.stealthT = this.t;
    u.seenBy = {};
    if (why === 'hit') this.stat.breakHit++;
    else if (why === 'cap' || why === 'flag') this.stat.breakCap++;
    else if (why === 'food') this.stat.breakFood++;
    else if (why !== 'mount') this.stat.breakAtk++;
    this.fx.push({ kind: 'unstealth', x: u.x, y: u.y - 14, ...this.mapPosition(u), t: 0, side: u.side });
    if (u.side === 'p') {
      const tag = why === 'food' ? '吃喝' : why === 'cap' ? '开旗' : '';
      if (tag) this.pushEvent((CLASSES[u.cls] || CLASSES.warrior).name + ' ' + tag + '现形');
    }
  },

  updateStealth() {
    for (const u of this.units) {
      const sd = this.stealthOf(u);
      if (!sd) { u.stealth = false; continue; }
      if (u.dead) { u.stealth = false; continue; }
      if (u.mounted || u.mountCastUntil || this.carriesObjective(u)) continue;

      if (!u.stealth) {
        // 脱战、没读条、没开旗、没吃喝，安静 wait 秒才潜得下去；水里藏不住
        const calm = u.engaged <= 0 && u.state !== 'cast' && u.state !== 'capture'
          && this.t >= u.foodT
          && this.t - u.lastFightT > sd.wait && this.t - u.stealthT > 1.2
          && !this.inWater(u.x, u.y);
        if (calm) {
          u.stealth = true;
          u.seenBy = {};
          u.seeAt = this.t + (sd.seeTick || 0.5);
          u.spotted = false;
          this.fx.push({ kind: 'stealth', x: u.x, y: u.y - 14, ...this.mapPosition(u), t: 0, side: u.side });
        }
        continue;
      }

      /* 潜行中：5 码内逐个 Roll。察觉只是记住「这个人看得见他」，
         不会把潜行取消 —— 只有真挨打/出手才会。 */
      if (this.t >= u.seeAt) {
        u.seeAt = this.t + (sd.seeTick || 0.5);
        let noticed = false;
        for (const o of this.units) {
          if (o.dead || o.side === u.side) continue;
          if (this.distanceBetween(u, o) > sd.detect + (o.detectBonus || 0)) continue;
          if (Math.random() < sd.seeChance) {
            u.seenBy[o.id] = this.t + sd.seeMem;
            noticed = true;
          }
        }
        for (const k in u.seenBy) if (u.seenBy[k] <= this.t) delete u.seenBy[k];
        if (noticed) {
          this.stat.spotted++;
          this.fx.push({ kind: 'spotted', x: u.x, y: u.y - 22, ...this.mapPosition(u), t: 0, side: u.side });
          if (u.side === 'p') this.pushEvent((CLASSES[u.cls] || CLASSES.warrior).name + ' 的行踪被察觉');
        }
      }
      // 「被察觉」是个持续窗口（seeMem 秒），这期间 UI 标「潜!」，但人仍隐身
      u.spotted = false;
      for (const k in u.seenBy) { u.spotted = true; break; }

      /* 破潜：吃喝、开旗当场现形；出手/挨打在 shoot/melee/hurt 里各自处理。 */
      if (this.t < u.foodT) this.breakStealth(u, 'food');
      else if (u.state === 'capture') this.breakStealth(u, 'cap');
    }
  },

  /* ---------------- 守点视野 · 求援 ----------------
     站在自己点上的守军，视野（旗圈外再扩一圈）里看到敌人，
     就拉响警报；指挥官在重排时按警报提前调人回来，不必等敌人踩进旗圈。 */
  skillTravelPoint(unit, lift = 12) {
    return { x: unit.x, y: unit.y, ...this.mapPosition(unit),
      height: this.elevationAt(unit.x, unit.y, unit) + lift, unit };
  },

  recordSkillTravel(u, target, skill, school, { from, to, style = 'light', shot, summon = false } = {}) {
    if (!target || (target === u && !from) || target.dead && !to) return;
    const event = { kind: 'skillTravel', ...skillVisualEvent(u, skill), school, travelStyle: style, shot, summon,
      from: from || this.skillTravelPoint(u), to: to || this.skillTravelPoint(target), t: 0 };
    this.fx.push(event);
    return event;
  },

  shotTravelOrigin(shot) {
    return { ...shot.origin, x: shot.originX, y: shot.originY, height: shot.originHeight, unit: shot.source || shot.from };
  },

  recordAttackTravel(u, target, skill, shot, impact) {
    // AI may use a combat target to decide when to use a self or directional skill.
    if (!skill || skill.aura || skill.totem || skill.groupHot || skill.selfHeal
        || skill.burstT && !skill.channel || skill.cone || skill.coneHeal || skill.chain) return;
    const school = skill.fxSchool || skill.style || 'physical';
    if (shot) {
      this.recordSkillTravel(u, target, skill, school, { from: this.shotTravelOrigin(shot), to: impact, style: 'missile', shot });
    } else {
      this.recordSkillTravel(u, target, skill, school, { style: isSpellSchool(school) ? 'light' : 'slash' });
    }
  },

  updateShots(dt) {
    for (const s of this.shots) {
      if (s.done) continue;
      const t = s.tgt;
      if (!t || t.dead || s.source && (t.deaths !== s.targetDeaths || s.from.dead || s.source.hp <= 0)) {
        s.done = true;
        continue;
      }
      // 从发射位置重新检查移动目标，穿过崖壁的弹道作废。
      if (!this.projectileSight(s, t)) { s.done = true; continue; }
      const dx = t.x - s.x, dy = (t.y - 8) - s.y;
      const d = Math.hypot(dx, dy);
      const step = s.sp * dt;
      if (d <= step) {
        const beforeHp = t.hp;
        if (s.skill && s.from) {
          const impact = this.skillTravelPoint(t);
          const landed = this.applySkillHit(s.from, t, s.skill, s.dmg, { x: s.originX, y: s.originY, ...s.origin }, s);
          if (landed) this.recordAttackTravel(s.from, t, s.skill, s, impact);
        } else {
          if (!s.source) this.hitTotems(t, s.dmg, s.from || null);
          if (s.source) this.recordSkillTravel(s.from, t, s.source.skill, s.school, {
            from: this.shotTravelOrigin(s), shot: s, style: 'missile', summon: true,
          });
          this.hurt(t, s.dmg, s.from || null, s.school);
          /* 随从箭矢审计（邪DK骷髅法师）：伤害计入 _minionDmg，
             食腐口径与战士撕咬同表——命中数/带病命中数。 */
          if (s.minionAudit && s.from && !s.from.dead) {
            s.from._minionDmg = (s.from._minionDmg || 0) + s.dmg;
            if (s.scavAudit) {
              s.from._scavHits = (s.from._scavHits || 0) + 1;
              if (this.hasDisease(t)) s.from._scavDiseasedHits = (s.from._scavDiseasedHits || 0) + 1;
            }
          }
          this.fx.push({ kind: 'hit', fxClass: s.fxClass, fxSkill: s.fxSkill, school: s.school || s.style,
            x: t.x, y: t.y, ...this.mapPosition(t), t: 0 });
        }
        s.done = true;
        // 命中飘出实际掉血数字：以前只有个 2~6px 的小圆点，敌人血条
        // 掉 13% 也只缩 2.5px，看着就像这一发根本没打中。
        const real = Math.max(0, beforeHp - t.hp);
        if (real >= 1) this.fx.push({ kind: 'dmg', x: t.x, y: t.y - 20, ...this.mapPosition(t), t: 0,
          text: Math.round(real), style: s.style || 'arrow' });
      } else {
        s.x += (dx / d) * step;
        s.y += (dy / d) * step;
      }
    }
    if (this.shots.length > 40) this.shots = this.shots.filter(s => !s.done);
  },

  updateFx(dt) {
    for (const p of this.fx) p.t += dt;
    this.fx = this.fx.filter(p => p.t < (p.kind === 'down' ? 0.9 : p.kind === 'cap' ? 1.4
      : p.kind === 'healchain' || p.kind === 'chain' ? 1.0
        : p.kind === 'beam' ? 0.5 : p.kind === 'gate' || p.kind === 'aura' ? 1.2
        : p.kind === 'wings' ? 1.4 : p.kind === 'charge' ? 0.5
        : p.kind === 'dmg' ? 0.8 : 0.6));
    if (this.events.length > 60) this.events = this.events.slice(-40);
  },

  checkEnd() {
    if (this.score.p >= this.scoreTarget || this.score.e >= this.scoreTarget) {
      this.over = true;
      this.reason = 'score';
      this.winner = this.score.p >= this.scoreTarget ? 'p' : 'e';
      return;
    }
    if (this.t >= this.timeLimit) {
      this.over = true;
      this.reason = 'time';
      const d = this.score.p - this.score.e;
      this.winner = Math.abs(d) < 1 ? 'draw' : d > 0 ? 'p' : 'e';
    }
  },

  /* ---------------- 查询：给 UI 用 ---------------- */
  taskText(u) {
    if (u.dead) return '阵亡 ' + Math.max(0, Math.ceil(u.respawnAt - this.t)) + 's';
    /* 受令状态优先显示：指令有没有真的落到人头上，侧栏一眼可查 */
    if (this.orderActive(u)) {
      const o = u.order;
      return '令·' + this.verbText(o.verb) + ((this.commandTargetOf(o.node) || {}).name || '')
        + (o.source === 'player' ? '(你)' : '')
        + (Number.isFinite(o.until) ? ' ' + Math.max(0, Math.ceil(o.until - this.t)) + 's' : '');
    }
    if (this.t < (u.immuneT || 0)) return '圣盾 ' + Math.ceil(u.immuneT - this.t) + 's';
    if (this.t < (u.silenceT || 0)) return '沉默 ' + Math.ceil(u.silenceT - this.t) + 's';
    if (this.t < (u.ccT || 0)) return '被控 ' + Math.ceil(u.ccT - this.t) + 's';
    if (this.t < (u.blindT || 0)) return '致盲 ' + Math.ceil(u.blindT - this.t) + 's';
    if (this.t < (u.burstT || 0)) return (u.burstName || '爆发') + ' ' + Math.ceil(u.burstT - this.t) + 's';
    if (this.t < (u.procT || 0)) return '杀戮机器 ' + Math.ceil(u.procT - this.t) + 's';
    if (this.t < (u.wrathT || 0)) return '复仇之怒 ' + Math.ceil(u.wrathT - this.t) + 's';
    if (u.castKind) return '读条·' + u.castName + ' ' + Math.max(0, u.castT - this.t).toFixed(1) + 's';
    if (u.mountCastUntil > this.t) return '召唤坐骑 ' + (u.mountCastUntil - this.t).toFixed(1) + 's';
    if (u.mounted) return '骑乘';
    if (this.t < u.foodT) return '进食中 ' + Math.ceil(u.foodT - this.t) + 's';
    if (this.t < u.healT) return '疗愈 ' + Math.ceil(u.healT - this.t) + 's';
    if (this.t < u.dmgT) return '锋锐 ' + Math.ceil(u.dmgT - this.t) + 's';
    if (this.t < u.spdT) return '疾行 ' + Math.ceil(u.spdT - this.t) + 's';
    if (u.crate && !u.crate.taken) return '去捡' + crateNameOf(u.crate.kind);
    return this.objectiveTaskText(u);
  },

};

function createSimulation(battlefield) {
  return Object.assign(Object.create(Simulation), battlefield);
}

function skillVisualEvent(unit, skill) {
  if (!skill?.visualId || !unit) return;
  const visual = { fxClass: unit.cls, fxSkill: skill.visualId };
  if (skill.visualScene) visual.fxScene = skill.visualScene;
  return visual;
}
