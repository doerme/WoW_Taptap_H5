/* ==========================================================
   主流程：开战 → 结算 → 下一战（战术卡暂未启用）
   ========================================================== */

var BATTLEFIELD_KEY = 'battleground_selection_v1';
var battlefield = 'arathi';
var mode;
var Sim;
var selection = 0;
var arathiMode;
var readBattleSave;
var assignBattleModelGenders;
var hasPreviousBattle = false;
var initialGameStarting = false;
var loadBattlefields = {
  arathi: () => Promise.resolve(arathiMode),
  canyon: () => import('./js/canyon-mode.js').then(module => module.canyonMode),
  frostpass: () => import('./js/frostpass-mode.js').then(module => module.frostpassMode),
  duel: () => import('./js/duel-mode.js').then(module => module.duelMode),
};
var DEFAULT_TEAM_NAMES = { p: '联盟', e: '部落' };
var restartTimer = 0;
var DEFAULT_COMP = { melee: 7, ranged: 5, scout: 3 };

var run = null;
var phase = 'boot';      // boot | prep | fight | over
var PREP_SECONDS = 60;
var prepDeadline = 0;
var battleEntry = null;
var battleSeatUnit = null;   // 备战期占位的玩家席位单位（第 15 人），选完专精后原地接管/换人
var Engine = { raf: 0, last: 0, speed: 1, uiT: 0 };
var battleWrap = document.querySelector('.wrap');
var squadSide = 'p';
var renderedSquadSide;
var squadRows = [];
var supportRows = [];
var supportListKey;
var squadIcons = new Map();
var raidFrameSig = '';
var raidSelected = new Set();
var raidMenuState = null;
var trainingCommandState;
var touchPlay;
var RAID_VERBS = [
  { v: 'assault', label: '突击' }, { v: 'defend', label: '防守' },
  { v: 'steal', label: '偷点' }, { v: 'support', label: '支援' },
  { v: 'regroup', label: '集结' }, { v: 'retreat', label: '撤退' },
];
/* 魔兽世界职业色（按职业归色，专精变体统一用本职业标准色）。
   团队框架头像背景按这张表着色，和 WoW 团队框架一致。 */
var RAID_CLASS_COLORS = {
  warrior: '#C69B6D', pwar: '#C69B6D',
  paladin: '#F48CBA', hpal: '#F48CBA', retpal: '#F48CBA',
  hunter: '#AAD372', markhunter: '#AAD372', survhunter: '#AAD372', bmhunter: '#AAD372',
  rogue: '#FFF468', assassin: '#FFF468', subtlety: '#FFF468',
  priest: '#FFFFFF', discpriest: '#FFFFFF', shadowpriest: '#FFFFFF',
  shaman: '#0070DD', rstsham: '#0070DD', elsham: '#0070DD', ensham: '#0070DD',
  mage: '#3FC7EB', firemage: '#3FC7EB', frostmage: '#3FC7EB',
  warlock: '#8788EE', affwarlock: '#8788EE', deswarlock: '#8788EE',
  monk: '#00FF98', wwmonk: '#00FF98', mwmonk: '#00FF98',
  druid: '#FF7C0A', gdruid: '#FF7C0A', fdruid: '#FF7C0A',
  rdruid: '#FF7C0A', bdruid: '#FF7C0A',
  dk: '#C41E3A', fdk: '#C41E3A', bdk: '#C41E3A',
  dh: '#A330C9', havoc: '#A330C9', vengeance: '#A330C9',
  evoker: '#33937F', devastation: '#33937F', preservation: '#33937F',
};
var characterControls;
var training;
var trainingReturn;

function $(id) { return document.getElementById(id); }
function teamNames() { return mode.teamNames || DEFAULT_TEAM_NAMES; }
function rosterUnits() { return Sim.units.filter(unit => !unit.npc); }
function canEnterBattle() { return hasPreviousBattle || training?.allComplete === true || training?.skipped === true; }

/* ---------------- 存档 ---------------- */
function saveRun(wave = run.wave) {
  try {
    localStorage.setItem(mode.saveKey, JSON.stringify({
      wave, comp: run.comp, fair: run.fair, lineup: run.lineup, mode: run.mode,
    }));
  } catch (e) { /* 无痕模式忽略 */ }
}
function loadRun() {
  try {
    const { saveKey, size } = mode;
    const d = readBattleSave(saveKey);
    if (!d) return null;
    const lineup = Array.isArray(d.lineup)
      ? d.lineup.map(k => Object.hasOwn(LEGACY_CLASS, k) ? LEGACY_CLASS[k] : k)
      : [];
    // 旧存档里由战术卡改过的编制/加成不再生效，只保留战次与公平模式
    return {
      wave: Math.floor(d.wave),
      comp: Object.assign({}, DEFAULT_COMP),
      fair: d.fair === undefined ? true : !!d.fair,
      mode: d.mode === 'random' ? 'random' : 'rated',
      // 老存档里若还留着旧模型（paladin/rogue/dk），映射到当前专精，
      // 否则它们会绕过 CLASS_ORDER 混进赛场。
      lineup: lineup.length === size && lineup.every(playableClass)
        ? lineup
        : generateLineup(d.mode === 'random' ? 'random' : 'rated'),
    };
  } catch (e) { return null; }
}
async function selectBattlefield(key) {
  if (!canEnterBattle() || training?.active) return;
  const request = ++selection;
  const requested = key === 'frostpass-classic' ? 'frostpass' : key;
  const id = Object.hasOwn(loadBattlefields, requested) ? requested : 'arathi';
  const notice = $('battlefield-status');
  notice.hidden = true;
  let wanted;
  try {
    wanted = await loadBattlefields[id]();
  } catch (error) {
    if (request !== selection) return;
    console.error('战场加载失败', error);
    $('battlefield').value = battlefield;
    const option = Array.from($('battlefield').options).find(option => option.value === id);
    notice.textContent = (option?.textContent || '战场') + '加载失败，请刷新后重试。';
    notice.hidden = false;
    if (mode) return;
    wanted = arathiMode;
  }
  if (request !== selection) return;
  if (mode === wanted) {
    $('battlefield').value = battlefield;
    return;
  }
  resetRestartButton();
  mode = wanted;
  battlefield = wanted.id;
  if (id === wanted.id) {
    try { localStorage.setItem(BATTLEFIELD_KEY, battlefield); } catch (error) {}
  }
  $('battlefield').value = battlefield;
  battleWrap.dataset.battlefield = battlefield;
  $('battle-name').textContent = mode.name;
  $('battle-subtitle').textContent = mode.subtitle;
  document.title = mode.name + ' · 战场指挥官';
  $('objective-label').textContent = mode.objectiveLabel;
  $('objective-hint').textContent = mode.objectiveHint;
  squadSide = 'p';
  closeLineup();
  $('result').classList.add('hidden');
  newRun(loadRun());
  $('btn-music').disabled = false;
}

function generateLineup(kind) {
  return lineupForMode(kind, null, mode.size, mode.ratedCounts, mode.id);
}

/* ---------------- 开局 ---------------- */
function newRun(fromSave) {
  const s = fromSave || null;
  // 阵容模式：评级阵容（配比合理）/ 完全随机（对手每个位置各抽各的）
  const lineupMode = s && s.mode === 'random' ? 'random' : 'rated';
  run = {
    wave: s ? s.wave : 1,
    comp: Object.assign({}, DEFAULT_COMP),
    /* 没配过队伍就按当前模式给一套：评级模式给评级阵容，随机模式随机抽。
       之后玩家自己在「配置职业」里改什么就是什么，只有对手每战重抽。 */
    lineup: s && s.lineup ? s.lineup.slice() : generateLineup(lineupMode),
    mode: lineupMode,
    foeLineup: null,
    // 公平模式：双方数值完全对等，只比阵容和打法（默认开）
    fair: s && s.fair !== undefined ? !!s.fair : true,
  };
  startBattle();
}

/* ---------------- 开战 ---------------- */
function startBattle() {
  if (!canEnterBattle() || training?.active) return;
  closeBattleInfo();
  clearBattleEntry();
  characterControls?.release();
  $('result').classList.add('hidden');
  window.FXDEMO = window.FXDEMO_FOE = null;
  /* 公平模式：两边都是 1.00，谁也别吃数值 —— 只比阵容和打法。
     关掉时敌方按波次变精锐，我方固定不加成（战术卡暂未启用）。 */
  const fair = !!run.fair;
  const pBuff = { hp: 1, atk: 1, spd: 1, cap: 1, respawn: 1, head: 0 };
  const eBuff = fair ? { hp: 1, atk: 1, spd: 1 } : enemyBuff(run.wave);

  Sim = mode.createSimulation();
  Sim.reset({
    wave: run.wave,
    headP: 0,
    respawnEvery: mode.fixedRulesProfile ? Sim.defaultRespawn : 10,
    commanderMode: mode.commanderMode ?? 2,   // AI 指挥官（老兵）：双边开战；决斗 1v1 自关
  });
  Sim.capMul = { p: 1, e: 1 };

  /* 对手阵容按模式现抽：评级模式配比恒定、人选有浮动；随机模式纯看运气。
     每一战重抽一次，所以「继续」进下一战时会看到不同的对手。 */
  const { size } = mode;
  run.foeLineup = generateLineup(run.mode);

  const allies = makeSquad(null, null, run.lineup, size);
  const seatIndex = allies.findLastIndex(unit => unit.cls === run.lineup[size - 1]);
  const [seat] = allies.splice(seatIndex, 1);
  for (const u of allies) Sim.add('p', u.role, u.trait, pBuff, u.cls);
  /* 玩家席位第 15 人开局即占位进 Sim：备战期引擎不 step（无战斗），团队框架全程 15 人可见。
     备战结束按玩家选择的专精原地接管；选了别的专精才换人。 */
  battleSeatUnit = Sim.add('p', seat.role, seat.trait, pBuff, seat.cls);
  battleSeatUnit.pendingEntry = true;
  for (const u of makeSquad(null, null, run.foeLineup, size)) Sim.add('e', u.role, u.trait, eBuff, u.cls);
  assignBattleModelGenders(Sim.units, Sim.t);
  Sim.interleave();

  phase = 'prep';
  Engine.speed = 1;
  resetRestartButton();
  saveRun();
  window.V3?.showBattle(mode, Sim);
  buildObjectiveList();
  buildSquadList();
  raidFrameSig = '';
  raidSelected.clear();
  buildRaidFrame(true);
  renderAll();
  openBattleEntry(seat, pBuff);
  Engine.start();
}

function openBattleEntry(seat, buffs) {
  battleEntry = { seat, buffs };
  $('entry-title').textContent = '备战';
  $('entry-watch').textContent = '开始观战';
  $('entry-training').hidden = false;
  $('entry-spec').value = '';
  refreshEntryChoice();
  const clock = $('prep-clock');
  clock.textContent = PREP_SECONDS;
  clock.classList.remove('urgent');
  $('prep-countdown').hidden = false;
  const dialog = $('prep');
  dialog.hidden = false;
  dialog.focus({ preventScroll: true });
  prepDeadline = performance.now() + PREP_SECONDS * 1000;
}

/* ---------------- 独立训练 ---------------- */
function openTraining(event) {
  if (!Sim || training.active || window.FXDEMO || phase === 'over' || !$('lineup-modal').classList.contains('hidden')) return;
  ++selection;
  $('battlefield').value = battlefield;
  closeBattleInfo();
  closeRaidMenu();
  trainingReturn = {
    openedAt: performance.now(), prepVisible: !$('prep').hidden,
    entryPoint: V3.entryPoint, invoker: event.currentTarget, orderLineMode: V3.orderLineMode,
  };
  characterControls.clearInput();
  V3.battleCamera.clearInput();
  V3.setEntryMarker(null);
  $('prep').hidden = true;
  battleWrap.setAttribute('data-training', '');
  const exitLabel = phase === 'prep' && trainingReturn.prepVisible ? '返回备战' : undefined;
  training.open({ exitLabel });
}

function closeTraining() {
  const previous = trainingReturn;
  if (!previous) {
    if (training.active && training.required && training.canExit) void startInitialGame();
    return;
  }
  trainingReturn = null;
  training.close();
  battleWrap.removeAttribute('data-training');
  V3.showBattle(mode, Sim);
  V3.overview();
  V3.orderLineMode = previous.orderLineMode;
  V3.setEntryMarker(previous.entryPoint ?? null);
  $('prep').hidden = !previous.prepVisible;
  characterControls.refresh(true);
  refreshFollowState();
  (previous.invoker.getClientRects().length ? previous.invoker : $('stage3d')).focus({ preventScroll: true });
  const now = performance.now();
  if (phase === 'prep') prepDeadline += now - previous.openedAt;
  Engine.last = now;
}

function clearBattleEntry() {
  if (!battleEntry) return;
  battleEntry = null;
  $('prep').hidden = true;
  $('entry-training').hidden = true;
  window.V3?.setEntryMarker(null);
}

function beginFight() {
  phase = 'fight';
  $('entry-training').hidden = true;
  Sim.openStartGates?.();
  Engine.setSpeed(1);
}

function finishPrep() {
  if (phase !== 'prep' || !battleEntry) return;
  if (!playableClass($('entry-spec').value)) {
    finishBattleEntry();
    return;
  }
  if (document.activeElement === $('entry-training')) $('entry-join').focus({ preventScroll: true });
  beginFight();
  $('entry-title').textContent = '以身入局';
  $('prep-countdown').hidden = true;
  $('entry-description').textContent = '已开战，我方出生点已为你保留席位。';
  $('entry-watch').textContent = '继续观战';
  window.V3?.setEntryMarker(Sim.spawnPoint({ side: 'p', dead: false }));
  renderAll();
}

function finishBattleEntry(spec) {
  if (!battleEntry || Sim.over) return;
  const focused = $('prep').contains(document.activeElement);
  const { seat, buffs } = battleEntry;
  clearBattleEntry();

  const cls = spec ?? seat.cls;
  /* 席位单位开局已占位：专精一致直接原地接管；选了别的专精（或占位已死）才换人 */
  let unit = battleSeatUnit && Sim.units.includes(battleSeatUnit) && !battleSeatUnit.dead
    ? battleSeatUnit : null;
  if (unit && unit.cls !== cls) {
    const i = Sim.units.indexOf(unit);
    if (i >= 0) Sim.units.splice(i, 1);
    unit = null;   // raidFor 的 sig 会因单位列表变化自动重排小队
  }
  if (unit) unit.pendingEntry = false;
  if (!unit) {
    unit = Sim.add('p', CLASSES[cls].role, seat.trait, buffs, cls);
    unit.modelGender = battleSeatUnit?.modelGender;
  }
  battleSeatUnit = null;
  if (spec) unit.cd = 0;
  Sim.interleave();
  window.V3?.assignUnitEquipment(unit);
  if (phase === 'prep') beginFight();
  else if (spec && Engine.speed === 0) Engine.setSpeed(1);
  buildSquadList();
  renderAll();

  if (spec) characterControls?.enterBattle(unit);
  else if (focused) $('stage3d').focus({ preventScroll: true });
}

function refreshEntryChoice() {
  const selected = playableClass($('entry-spec').value);
  $('entry-join').disabled = !selected;
  if (phase === 'prep') {
    $('entry-description').textContent = selected
      ? '确认即开战并接管角色，倒计时结束后仍可入局。'
      : '可调整编队，或选择专精以身入局。';
  }
}

function bindBattleEntry() {
  const form = $('entry-form');
  const spec = $('entry-spec');
  spec.insertAdjacentHTML('beforeend', groupedSpecOptions());
  spec.addEventListener('change', refreshEntryChoice);
  $('entry-watch').addEventListener('click', () => finishBattleEntry());
  $('entry-training').addEventListener('click', event => {
    if (phase === 'prep' && battleEntry) openTraining(event);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (playableClass(spec.value)) finishBattleEntry(spec.value);
  });
  form.addEventListener('keydown', event => {
    // 面板内的按键由表单处理，防止移动、选目标或暂停抢走焦点。
    event.stopPropagation();
    if (event.key === 'Escape' && event.target !== spec && phase === 'fight') {
      event.preventDefault();
      finishBattleEntry();
    }
  });
}

function tickPrep() {
  const seconds = Math.ceil((prepDeadline - performance.now()) / 1000);
  if (seconds <= 0) {
    finishPrep();
    return;
  }
  const clock = $('prep-clock');
  if (clock.textContent !== String(seconds)) {
    clock.textContent = seconds;
    clock.classList.toggle('urgent', seconds <= 10);
  }
}

/* ---------------- 特效演示模式 ----------------
   ?fxdemo：跳过菜单直接开一场只有平衡德的表演局，星辰坠落持续激活、
   脚下持续刷新日光圈，镜头跟着人走 —— 用来截图验收 3D 原生技能表现。 */
function fxDemoStart() {
  /* 演示局也要给侧栏一个最小可用的 run，免得 refreshTop 读 run.wave 报错 */
  run = { wave: 1, fair: true, mode: 'rated', lineup: ['bdruid'], foeLineup: ['warrior'] };
  Sim = mode.createSimulation();
  Sim.reset({ target: 9999999, time: 99999, respawnEvery: 6 });
  Sim.capMul = { p: 1, e: 1 };
  const center = Sim.nodes[NODE_BS];
  const u = Sim.add('p', 'ranged', 'steady', { hp: 1, atk: 1, spd: 1 }, 'bdruid');
  u.x = center.x; u.y = center.y;
  u.auraVisual = skillVisualEvent(u, CLASSES.bdruid.skills.burst);
  window.FXDEMO = u;
  /* 假人当台风靶子，站平衡德正南方 */
  const foe = Sim.add('e', 'melee', 'steady', { hp: 1, atk: 1, spd: 1 }, 'warrior');
  foe.x = center.x + 90; foe.y = center.y + 210;
  window.FXDEMO_FOE = foe;
  phase = 'fight';
  buildObjectiveList();
  buildSquadList();
  raidFrameSig = '';
  buildRaidFrame(true);
  renderAll();
  Engine.speed = 2;
  Engine.start();
}
function fxDemoTick() {
  const u = window.FXDEMO;
  if (!u || u.dead) return;
  /* 星辰坠落常开：auraT 永远比当前时刻多 2 秒，渲染层据此持续落星 */
  u.auraT = Sim.t + 2;
  u.auraNext = Math.min(u.auraNext || Sim.t, Sim.t + 1);
  u.auraR = 40 * 3;
  u.auraDps = 0.13;
  u.auraMoonfire = 0.10;
  /* 日光圈跟随：每 1.2 秒在脚下压一片 20 码区域 */
  if (Sim.t >= (u._zoneNext || 0)) {
    u._zoneNext = Sim.t + 1.2;
    Sim.zones.push({ ...skillVisualEvent(u, CLASSES.bdruid.skills.interrupt),
      x: u.x, y: u.y, dx: u.face || 1, dy: 0, r: 20 * 3, until: Sim.t + 4, side: 'p', nextFx: Sim.t });
  }
  /* 演示用假人保持存活并周期性吃一发台风 */
  const foe = window.FXDEMO_FOE;
  if (foe && !foe.dead) {
    foe.hp = foe.maxHp;
    if (Sim.t >= (u._tyNext || 0)) {
      u._tyNext = Sim.t + 1.5;
      Sim.castTactical(u, foe, CLASSES.bdruid.skills.tactical);
    }
  }
  u.hp = u.maxHp;
  if (window.V3 && V3.controls) {
    const ground = Sim.groundAt(u.x, u.y);
    V3.controls.target.set(u.x, ground, u.y);
    V3.camera.position.set(u.x + 120, ground + 260, u.y + 340);
  }
}

/* ---------------- 主循环 ---------------- */
function stepSimulation(sim, seconds) {
  for (let i = 0; seconds > 0.0001 && i < 12; i++) {
    const dt = Math.min(seconds, 1 / 60);
    sim.step(dt);
    seconds -= dt;
  }
}

Engine.start = function () {
  if (this.raf) return;
  this.last = performance.now();
  const tick = (ts) => {
    this.raf = requestAnimationFrame(tick);
    const raw = Math.max(0, Math.min(0.06, (ts - this.last) / 1000));
    this.last = ts;
    this.uiT += raw * 1000;
    const refreshUi = this.uiT > 110;
    if (refreshUi) this.uiT = 0;

    if (training?.active) {
      training.render(ts, raw, stepSimulation);
      characterControls?.refresh();
      if (refreshUi && training.commanderExercise) {
        refreshDelegateToggle();
        refreshCommander();
      }
      return;
    }
    if (!Sim) return;

    if (window.FXDEMO) fxDemoTick();
    if (phase === 'prep') tickPrep();
    else if (phase === 'fight' && this.speed > 0) {
      stepSimulation(Sim, raw * this.speed);
      if (Sim.over) onEnd();
    }

    characterControls?.updateEntryRespawn();
    if (window.V3) V3.render(ts, raw, Sim, mode, {
      allowIdleFollow: phase === 'fight' && this.speed > 0 && $('prep').hidden,
    });
    characterControls?.refresh();
    if (refreshUi) { refreshTop(); refreshSide(); }
  };
  this.raf = requestAnimationFrame(tick);
};

/* ---------------- 结算 ---------------- */
function onEnd() {
  closeBattleInfo();
  phase = 'over';
  clearBattleEntry();
  characterControls?.release();
  const win = Sim.winner === 'p';
  const draw = Sim.winner === 'draw';

  if (win) run.wave += 1;
  saveRun(win ? run.wave : 1);
  renderAll();
  showResult(win, draw);
  Engine.setSpeed(0);
}

function showResult(win, draw) {
  const t = $('r-title');
  const result = mode.result(Sim, win, draw);
  t.textContent = result.title;
  t.className = 'rtitle ' + (win ? 'win' : draw ? 'draw' : 'lose');

  const roster = rosterUnits();
  const pK = roster.filter(u => u.side === 'p').reduce((a, u) => a + u.kills, 0);
  const eK = roster.filter(u => u.side === 'e').reduce((a, u) => a + u.kills, 0);

  const rows = [
    ...result.rows,
    ['击杀', pK + ' : ' + eK],
    ['用时', Math.round(Sim.t) + ' 秒'],
  ];

  $('r-stats').innerHTML = rows.map(r =>
    '<div class="rrow"><i>' + r[0] + '</i><b>' + r[1] + '</b></div>'
  ).join('');

  renderBoard();

  $('r-note').textContent = result.note;

  const b = $('r-btn');
  b.textContent = win ? '继续 · 第 ' + run.wave + ' 战' : '重 新 开 始';
  b.dataset.act = win ? 'next' : 'restart';
  window.V3?.battleCamera.clearInput();
  $('result').classList.remove('hidden');
}

/* ---------------- 结算：逐人统计 ---------------- */
function renderBoard() {
  const fmt = n => n >= 1000 ? (n / 1000).toFixed(1) + 'k' : Math.round(n);
  const roster = rosterUnits();
  const side = key => {
    const all = roster.filter(u => u.side === key);
    const sum = k => all.reduce((a, u) => a + (u[k] || 0), 0);
    // 按伤害降序；同伤害时治疗高者靠前
    const sorted = all.slice().sort((a, b) =>
      (b.dmgDone || 0) - (a.dmgDone || 0) || (b.healDone || 0) - (a.healDone || 0));
    const rows = sorted.map((u, i) => {
      const cls = CLASSES[u.cls] || CLASSES.warrior;
      return '<tr class="' + (i === 0 ? 'rd-top' : '') + '">' +
        '<td><span class="rd-name"><i class="rd-dot" style="background-color:' + cls.color + '"></i>' +
          cls.name + '</span></td>' +
        '<td>' + fmt(u.dmgDone || 0) + '</td>' +
        '<td>' + fmt(u.healDone || 0) + '</td>' +
        '<td>' + fmt(u.dmgTaken || 0) + '</td>' +
        '<td>' + (u.kills || 0) + '</td>' +
        '<td>' + (u.deaths || 0) + '</td>' +
      '</tr>';
    }).join('');
    return '<div class="rd-side ' + key + '">' +
      '<h4>' + (key === 'p' ? '我 方' : '敌 方') +
        '<span>' + fmt(sum('dmgDone')) + ' 伤害 · ' + fmt(sum('healDone')) + ' 治疗 · ' +
          sum('kills') + ' 击杀</span></h4>' +
      '<div class="rd-scroll"><table class="rdt"><thead><tr>' +
        '<th>职业</th><th>伤害</th><th>治疗</th><th>承伤</th><th>击杀</th><th>死亡</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  };
  $('r-detail').innerHTML = '<div class="rd-cols">' + side('p') + side('e') + '</div>';
}

/* ---------------- 渲染：顶栏 ---------------- */
function refreshTop() {
  $('wave').textContent = run.wave;
  const { p, e } = Sim.score;
  const target = Sim.scoreTarget;
  const sp = Math.floor(p), se = Math.floor(e);
  $('sc-p').textContent = sp;
  $('sc-e').textContent = se;
  $('bar-p').style.width = Math.min(100, sp / target * 100) + '%';
  $('bar-e').style.width = Math.min(100, se / target * 100) + '%';
  $('score-target').textContent = mode.scoreLabel || target;
  $('score-target').title = mode.scoreLabel ? '满额 ' + target : '';
  const unlimited = !Number.isFinite(Sim.timeLimit);
  const seconds = unlimited ? Math.floor(Sim.t) : Math.max(0, Math.ceil(Sim.timeLimit - Sim.t));
  $('clock-label').textContent = unlimited ? '用时' : '剩余';
  $('clock').textContent = mode.clock(seconds);

  const roster = rosterUnits();
  const left = roster.filter(u => u.side === 'p' && !u.dead).length;
  const right = roster.filter(u => u.side === 'e' && !u.dead).length;
  $('hud-p').textContent = left;
  $('hud-e').textContent = right;
}

/* ---------------- 渲染：侧栏据点 ---------------- */
function buildObjectiveList() {
  const wasOpen = $('service-list')?.open ?? false;
  mode.buildObjectives(Sim, $);
  if (!mode.services?.length) return;
  const details = document.createElement('details');
  details.id = 'service-list';
  details.open = wasOpen;
  const heading = document.createElement('summary');
  heading.textContent = '战场勤务';
  const rows = document.createElement('div');
  rows.className = 'service-items';
  details.append(heading, rows);
  for (const site of mode.services) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nrow service-row';
    button.dataset.cameraX = site.x;
    button.dataset.cameraY = site.y;
    button.dataset.cameraHeight = Sim.elevationAt(site.x, site.y, site);
    button.dataset.cameraRange = site.role === 'revival' ? 1 : 1.6;
    if (site.role === 'supply') button.dataset.supplyId = site.id;
    if (site.cameraBuilding) button.dataset.cameraBuilding = site.cameraBuilding;
    button.title = '定位' + site.name;
    const name = document.createElement('span');
    name.textContent = site.name;
    const status = document.createElement('span');
    status.className = 'service-status';
    status.id = 'service-status-' + site.id;
    button.append(name, status);
    rows.append(button);
  }
  $('node-list').append(details);
}

function refreshObjectives() {
  mode.refreshObjectives(Sim, $);
  for (const site of mode.services || []) {
    const label = $('service-status-' + site.id);
    if (!label) continue;
    const { detail, side } = site.status(Sim);
    if (label.textContent !== detail) label.textContent = detail;
    if (label.dataset.side !== (side || '')) label.dataset.side = side || '';
  }
}

/* ---------------- 渲染：观战名单 ---------------- */
function mountSquadRows(container, units) {
  container.innerHTML = units.map(u => {
    const cls = CLASSES[u.cls];
    const trait = TRAITS[u.trait];
    if (!squadIcons.has(u.cls)) squadIcons.set(u.cls, classIcon(u.cls, cls.color).toDataURL());
    return '<button type="button" class="srow' + (u.npc ? ' npc-row' : '') + '" data-unit-id="' + u.id +
      '" aria-pressed="false">' +
      '<i class="sdot ' + u.side + '" style="background-color:' + cls.color +
      ';background-image:url(' + squadIcons.get(u.cls) + ')"></i>' +
      '<span class="sn">' + (u.npcName || cls.name) + '</span>' +
      '<span class="st" title="' + (CAP_STYLE_TEXT[trait.cap] || '') + '">' +
      (u.npc ? '' : trait.name) + '</span><span class="ss"></span></button>';
  }).join('');
  return units.map((unit, i) => {
    const button = container.children[i];
    return { unit, button, status: button.querySelector('.ss') };
  });
}

function buildSquadList() {
  renderedSquadSide = visibleSquadSide();
  const squad = $('squad');
  const focused = squad.contains(document.activeElement) ? document.activeElement.dataset.unitId : null;
  const units = rosterUnits().filter(u => u.side === renderedSquadSide);
  units.sort((a, b) => CLASS_ORDER.indexOf(a.cls) - CLASS_ORDER.indexOf(b.cls) || a.id - b.id);
  for (const button of $('squad-sides').children) {
    button.setAttribute('aria-pressed', String(button.dataset.side === renderedSquadSide));
  }
  squadRows = mountSquadRows($('squad-roster'), units);
  squad.scrollTop = 0;
  supportListKey = null;
  refreshSquad();
  if (focused) {
    const button = squad.querySelector('[data-unit-id="' + focused + '"]') || $('camera-overview');
    button.focus({ preventScroll: true });
  }
}

function visibleSquadSide() {
  return battleWrap.hasAttribute('data-chase') && !$('battle-info').open ? 'p' : squadSide;
}

function refreshSquadSelection(id) {
  for (const { unit, button } of [...squadRows, ...supportRows]) {
    button.setAttribute('aria-pressed', String(unit.id === id));
  }
}

function refreshFollowState() {
  const id = window.V3?.followedUnitId ?? null;
  const isChaseView = window.V3?.isChaseView ?? false;
  battleWrap.toggleAttribute('data-chase', isChaseView);
  if (training?.active) return;
  $('squad-heading').textContent = isChaseView && !$('battle-info').open ? '我方部队' : '部队名单';
  if (renderedSquadSide !== visibleSquadSide()) buildSquadList();
  refreshSquadSelection(id);
  const release = $('camera-release');
  const perspective = $('camera-perspective');
  const restoreFocus = id === null && (document.activeElement === release || document.activeElement === perspective);
  release.hidden = perspective.hidden = id === null;
  perspective.setAttribute('aria-pressed', String(isChaseView));
  const hideCameraPan = !window.V3 || Boolean(window.FXDEMO) || isChaseView;
  $('camera-pan').hidden = hideCameraPan;
  $('camera-rotate').hidden = hideCameraPan || !touchPlay?.matches;
  $('camera-auto-status').hidden = !window.V3?.battleCamera.isAutoFollowView;
  $('orbit-viewhint').hidden = isChaseView;
  $('chase-viewhint').hidden = !isChaseView;
  if (id !== null) perspective.disabled = Sim.unitById(id)?.dead !== false;
  if (restoreFocus) $('camera-overview').focus({ preventScroll: true });
}

function refreshSquad() {
  const support = Sim.units.filter(u => u.npc && u.side === renderedSquadSide);
  const key = support.map(unit => unit.id).join(',');
  if (supportListKey !== key) {
    supportListKey = key;
    supportRows = mountSquadRows($('squad-support'), support);
    refreshSquadSelection(window.V3?.followedUnitId ?? null);
  }
  for (const { unit: u, button, status: el } of [...squadRows, ...supportRows]) {
    const txt = u.npc && u.dead ? '阵亡' : Sim.taskText(u);
    const title = button.getAttribute('aria-pressed') === 'true' ? '解除跟随'
      : u.dead ? '第三人称跟随' : '背后视角观战';
    if (button.title !== title) button.title = title;
    if (el.textContent === txt) continue;
    el.textContent = txt;
    el.title = txt;
    el.className = 'ss' +
      (u.dead ? ' dead' :
        (Sim.orderActive(u) && u.order.source === 'player') ? ' pc-order' :
        txt.indexOf('令·') === 0 ? ' order' :
        /^(开旗|扛旗|持旗)/.test(txt) ? ' flag' :
          txt === '交战' ? ' fight' :
            txt.indexOf('夺点') === 0 || txt.indexOf('进攻') === 0 || txt.indexOf('打断') === 0 ? ' push' :
              txt.indexOf('死守') === 0 || txt.indexOf('驻守') === 0 || txt.indexOf('就位') === 0 ? ' back' : '');
  }
  const perspective = $('camera-perspective');
  if (!perspective.hidden) perspective.disabled = Sim.unitById(window.V3.followedUnitId)?.dead !== false;
}

/* ---------------- 团队框架：8 小队 · 拖放编队 · 右键下令 ----------------
   框架只管「谁跟谁一队」和「给谁下命令」，不打乱单位 AI 的战斗打法。
   15 人全在 1–8 队里；没被玩家下令的队由 AI 调度器自由发挥，编队 = 玩家指挥的基本单位。 */
function commandSimulation() {
  return training?.active ? training.commanderExercise?.sim : Sim;
}

function commandInputSimulation() {
  return training?.active && !training.canOperate ? null : commandSimulation();
}

function recordTrainingCommand(sim, action) {
  const exercise = training?.commanderExercise;
  if (exercise?.sim === sim) exercise.commander.record(exercise, action);
}

function showTrainingCommands(visible) {
  closeRaidMenu();
  const panels = [$('player-command-panel'), $('raid-panel'), $('commander-panel')];
  const input = $('pc-input'), raidBody = $('raid-body'), toggle = $('raid-toggle');
  if (visible) {
    trainingCommandState = { draft: input.value, collapsed: raidBody.hidden, selected: raidSelected };
    input.value = training.commanderExercise.step?.prompt ?? '';
    raidBody.hidden = false;
    raidSelected = new Set();
    const host = $('training-command-panels');
    host.append(panels[2], panels[0], panels[1]);
    host.scrollTop = 0;
  } else {
    const state = trainingCommandState;
    if (!state) return;
    $('battle-sidebar').prepend(...panels);
    input.value = state.draft;
    raidBody.hidden = state.collapsed;
    raidSelected = state.selected;
    trainingCommandState = null;
  }
  toggle.textContent = raidBody.hidden ? '展开' : '收起';
  const sim = visible ? commandSimulation() : Sim;
  refreshPlayerCommandPanel(sim);
  refreshCommander(sim);
  buildRaidFrame(true, sim);
}

function raidTargets(sim) {
  if (sim.commandTargets) return sim.commandTargets() || [];
  return (sim.nodes || []).map((n, i) => ({ id: i, name: n.name, num: true }));
}
function raidNodeValue(t) {
  return typeof t.id === 'number' ? t.id : String(t.id);
}
function raidRgba(hex, alpha) {
  const h = String(hex || '#9ca3af').replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const n = parseInt(full, 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
}
function raidSlotHtml(sim, id) {
  if (id == null) return '<div class="raid-slot empty" title="空位（把人拖进来）">·</div>';
  const u = sim.unitById(id);
  if (!u) return '<div class="raid-slot empty">·</div>';
  const nm = (CLASSES[u.cls] || {}).name || u.cls;
  const label = nm.slice(0, 2);
  /* WoW 职业色做底：深→浅渐变保证白字可读，边框同色，血量条仍独立绿/红。 */
  const color = RAID_CLASS_COLORS[u.cls] || (CLASSES[u.cls] || {}).color || '#9ca3af';
  const style = 'background:linear-gradient(180deg,' + raidRgba(color, 0.62) + ','
    + raidRgba(color, 0.30) + ');border-color:' + raidRgba(color, 0.85)
    + ';color:#fff;text-shadow:0 1px 2px #000;';
  const solo = sim.raidUnitOrderOf && sim.raidUnitOrderOf('p', id);
  return '<button type="button" class="raid-slot' + (u.dead ? ' dead' : '') + (solo ? ' solo' : '') + '"'
    + ' draggable="true" data-id="' + id + '" aria-label="' + nm + '"'
    + ' style="' + style + '"'
    + ' title="' + nm + '（' + ((TRAITS[u.trait] || {}).name || u.trait) + '）'
    + (u.pendingEntry ? ' ｜ 待入场（备战结束接管）' : '')
    + (solo ? ' ｜ 单独指令：' + sim.verbText(solo.verb) + ((sim.commandTargetOf(solo.node) || {}).name || '') : '') + '">'
    + '<span class="cl">' + label + '</span>'
    + (u.pendingEntry ? '<span class="solo">待</span>' : '')
    + (solo ? '<span class="solo">单</span>' : '')
    + '<span class="hp"><i></i></span></button>';
}
function buildRaidFrame(force, sim = commandSimulation()) {
  const host = $('raid-grid');
  if (!host || !sim?.raidFor) return;
  const st = sim.raidFor('p');
  const orderSig = sim.raidOrders.p.map(o => o && sim.t < o.until ? o.verb + '@' + o.node : '').join('|');
  const soloSig = Object.keys(sim.raidUnitOrders.p).map(id =>
    id + ':' + sim.raidUnitOrders.p[id].orderId).join(',');
  const pendingSig = sim.units.filter(u => u.side === 'p' && u.pendingEntry).map(u => u.id).join(',');
  const sig = JSON.stringify(st.squads) + '|' + orderSig + '|' + soloSig + '|' + pendingSig;
  if (force || sig !== raidFrameSig) {
    raidFrameSig = sig;
    host.innerHTML = st.squads.map((ids, g) => {
      const order = sim.raidOrderOf('p', g);
      const badge = order ? sim.verbText(order.verb) + ((sim.commandTargetOf(order.node) || {}).name || '') : '';
      const slots = Array.from({ length: 5 }, (_, i) => raidSlotHtml(sim, ids[i])).join('');
      return '<div class="raid-grp' + (order ? ' has-order' : '') + '" data-g="' + g + '">'
        + '<button type="button" class="raid-gh" data-g="' + g + '"><b>' + (g + 1) + '队</b>'
        + '<span class="ord" title="' + badge + '">' + badge + '</span></button>'
        + '<div class="raid-slots">' + slots + '</div></div>';
    }).join('');
  }
  /* 每帧只改血条与选中态，不重建 DOM —— 拖拽中节点不会被换掉 */
  for (const el of host.querySelectorAll('.raid-slot[data-id]')) {
    const u = sim.unitById(Number(el.dataset.id));
    if (!u) continue;
    const pct = Math.max(0, Math.min(100, Math.round(u.hp / u.maxHp * 100)));
    const bar = el.querySelector('.hp i');
    if (bar) {
      bar.style.width = pct + '%';
      bar.className = pct < 35 ? 'low' : '';
    }
    el.classList.toggle('selected', raidSelected.has(u.id));
    el.classList.toggle('dead', !!u.dead);
    el.title = ((CLASSES[u.cls] || {}).name || u.cls) + ' · ' + pct + '% · ' + sim.taskText(u);
  }
  /* 团队框架任何时候可用（包括托管中）：玩家命令优先生效，AI 兜底 */
}
function showRaidResult(sim, res) {
  if (!res || !res.message) return;
  const feed = $('pc-feed');
  if (!feed) return;
  const line = document.createElement('div');
  line.className = res.ok ? 'ack' : 'bad';
  line.textContent = Math.floor(sim.t) + 's · ' + res.message;
  feed.insertBefore(line, feed.firstChild);
  while (feed.children.length > 4) feed.removeChild(feed.lastChild);
  feed.dataset.sig = '';
}
function openRaidMenu(ev, state, step) {
  const menu = $('raid-menu');
  if (!menu) return;
  raidMenuState = state;
  state.step = step || 'verb';
  const { sim } = state;
  const head = state.kind === 'squad' ? (state.g + 1) + '队' : ((CLASSES[sim.unitById(state.id)?.cls] || {}).name || '单人');
  let html = '<div class="mt">' + head + ' · ' + (state.step === 'verb' ? '选动作' : '选目标') + '</div>';
  if (state.step === 'verb') {
    html += RAID_VERBS.map(v => '<button type="button" data-act="verb" data-v="' + v.v + '">' + v.label + '</button>').join('');
    const has = state.kind === 'squad'
      ? !!sim.raidOrderOf('p', state.g)
      : !!sim.raidUnitOrderOf('p', state.id);
    const label = state.kind === 'squad' ? '取消队伍指令' : '取消个人指令';
    html += '<button type="button" class="cancel" data-act="cancel"' + (has ? '' : ' disabled') + '>' + label + '</button>';
  } else {
    html += raidTargets(sim).map(t => '<button type="button" data-act="node" data-v="'
      + (typeof t.id === 'number' ? 'n' + t.id : String(t.id)) + '">' + t.name + '</button>').join('');
  }
  menu.innerHTML = html;
  menu.classList.toggle('raid-menu-touch', state.touch);
  menu.dataset.step = state.step;
  menu.style.display = state.touch && state.step === 'verb' ? 'grid' : 'block';
  menu.style.left = state.touch ? '' : Math.max(4, Math.min(ev.clientX, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = state.touch ? '' : Math.max(4, Math.min(ev.clientY, window.innerHeight - menu.offsetHeight - 8)) + 'px';
  menu.scrollTop = 0;
  menu.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
}
function closeRaidMenu(restoreFocus = false) {
  const state = raidMenuState;
  const menu = $('raid-menu');
  if (menu) menu.style.display = 'none';
  raidMenuState = null;
  if (restoreFocus && state) {
    const selector = state.kind === 'squad' ? `.raid-gh[data-g="${state.g}"]` : `.raid-slot[data-id="${state.id}"]`;
    $('raid-grid').querySelector(selector)?.focus({ preventScroll: true });
  }
  return Boolean(state);
}
function bindRaidCommands() {
  const panel = $('raid-panel');
  if (!panel) return;
  const toggle = $('raid-toggle'), body = $('raid-body');
  if (toggle) toggle.addEventListener('click', () => {
    const hidden = body.hidden = !body.hidden;
    toggle.textContent = hidden ? '展开' : '收起';
  });
  /* 常用话术按钮：一点即下达整句口语（拆分条逐条走命令总线）。
     托管开启时按钮置灰（refreshDelegateToggle），这里只兜非按钮点击。 */
  const callouts = $('raid-callouts');
  if (callouts) callouts.addEventListener('click', e => {
    const b = e.target.closest('button[data-callout]');
    const sim = commandInputSimulation();
    if (!b || b.disabled || !sim?.playerCallout) return;
    const res = sim.playerCallout(b.dataset.callout);
    /* 逐条回执：一条话术里哪几条成了、哪几条没成，一眼看清 */
    if (res && res.calls && res.calls.length > 1) {
      for (const c of res.calls) showRaidResult(sim, { ok: c.ok, message: c.text + ' → ' + c.message });
    }
    showRaidResult(sim, res);
    recordTrainingCommand(sim, { channel: 'callout', result: res });
    buildRaidFrame(true);
  });
  const openForTarget = (e, touch) => {
    const sim = commandInputSimulation();
    const gh = e.target.closest('.raid-gh');
    const slot = e.target.closest('.raid-slot[data-id]');
    if (!sim || !gh && !slot) return false;
    e.preventDefault();
    e.stopPropagation();
    const anchor = gh || slot;
    const state = slot && (touch || !e.altKey)
      ? { kind: 'unit', id: Number(slot.dataset.id) }
      : { kind: 'squad', g: Number(anchor.closest('.raid-grp').dataset.g) };
    if (state.kind === 'unit') raidSelected = new Set([state.id]);
    const rect = anchor.getBoundingClientRect();
    const from = e.clientX || e.clientY ? e : { clientX: rect.left, clientY: rect.bottom };
    openRaidMenu(from, { ...state, sim, touch }, 'verb');
    return true;
  };
  panel.addEventListener('contextmenu', e => {
    if (e.pointerType !== 'touch' && (e.pointerType || !touchPlay.matches)) openForTarget(e, false);
  });
  let pressedByTouch = false;
  panel.addEventListener('pointerdown', e => { pressedByTouch = e.pointerType === 'touch'; });
  panel.addEventListener('pointercancel', () => { pressedByTouch = false; });
  panel.addEventListener('pointerup', e => {
    // Some touch browsers dispatch click as a MouseEvent after pointerup.
    pressedByTouch = e.pointerType === 'touch';
  });
  panel.addEventListener('click', e => {
    const touch = e.pointerType === 'touch' || !e.pointerType && pressedByTouch && e.detail > 0;
    pressedByTouch = false;
    if ((touch || e.detail === 0) && openForTarget(e, touch)) return;
    const slot = e.target.closest('.raid-slot[data-id]');
    if (!slot) return;
    const id = Number(slot.dataset.id);
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      if (raidSelected.has(id)) raidSelected.delete(id); else raidSelected.add(id);
    } else raidSelected = new Set([id]);
    buildRaidFrame();
  });
  /* HTML5 拖放：头像 → 小队框（随时可拖，含托管中） */
  panel.addEventListener('dragstart', e => {
    const slot = e.target.closest('.raid-slot[data-id]');
    if (!slot || !commandInputSimulation()) { e.preventDefault(); return; }
    e.dataTransfer.setData('text/plain', slot.dataset.id);
    e.dataTransfer.effectAllowed = 'move';
    e.target.classList.add('drag');
  });
  panel.addEventListener('dragend', e => e.target.classList.remove('drag'));
  const zone = $('raid-grid');
  if (zone) {
    zone.addEventListener('dragover', e => {
      e.preventDefault();
      const grp = e.target.closest('.raid-grp');
      for (const el of zone.querySelectorAll('.raid-grp.over')) el.classList.remove('over');
      if (grp) grp.classList.add('over');
    });
    zone.addEventListener('drop', e => {
      e.preventDefault();
      const grp = e.target.closest('.raid-grp');
      const sim = commandInputSimulation();
      if (!grp || !sim) return;
      const res = sim.assignSquad('p', e.dataTransfer.getData('text/plain'), Number(grp.dataset.g));
      showRaidResult(sim, res);
      buildRaidFrame(true);
    });
  }
  const menu = $('raid-menu');
  menu.addEventListener('click', e => {
    /* 选动作后菜单 DOM 会重建，原按钮已脱离 menu.contains 判断；
       不拦住冒泡就会被「点外部关闭」误关，第二步选据点直接失效。 */
    e.stopPropagation();
    const b = e.target.closest('button[data-act]');
    const st = raidMenuState;
    if (!b || !st || b.disabled) return;
    const sim = commandInputSimulation();
    if (sim !== st.sim) { closeRaidMenu(); return; }
    if (b.dataset.act === 'cancel') {
      const res = st.kind === 'squad'
        ? sim.raidCancelSquadOrder('p', st.g)
        : sim.raidCancelUnitOrder('p', st.id);
      showRaidResult(sim, res);
      recordTrainingCommand(sim, { channel: 'cancel-' + st.kind, squad: st.g, unitId: st.id, result: res });
      buildRaidFrame(true);
      closeRaidMenu(true);
      return;
    }
    if (b.dataset.act === 'verb') {
      openRaidMenu({ clientX: menu.offsetLeft, clientY: menu.offsetTop },
        Object.assign(st, { verb: b.dataset.v }), 'node');
      return;
    }
    const raw = b.dataset.v;
    const node = raw[0] === 'n' && /^\d+$/.test(raw.slice(1)) ? Number(raw.slice(1)) : raw;
    const res = st.kind === 'squad'
      ? sim.raidSquadOrder('p', st.g, st.verb, node)
      : sim.raidUnitOrder('p', st.id, st.verb, node);
    showRaidResult(sim, res);
    recordTrainingCommand(sim, { channel: st.kind, squad: st.g, unitId: st.id, result: res });
    buildRaidFrame(true);
    closeRaidMenu(true);
  });
  document.addEventListener('click', e => {
    if (!menu.contains(e.target) && raidMenuState) closeRaidMenu();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && closeRaidMenu(true)) e.preventDefault();
  });
}

/* ---------------- 渲染：底部 ----------------
   以前每 110ms 整个 innerHTML 重建一次：鼠标按下的按钮经常在抬起前
   被换掉，click 事件就丢在了旧节点上 —— 加速按钮「点了没反应」的元凶。
   现在只在 phase 切换时重建骨架，之后只更新文字/选中态，按钮不动。 */
function renderBottom() {
  const el = $('bottom');
  if (phase === 'fight') {
    el.className = 'fightbar';
    const feed = mode.feed(Sim).slice(-3).reverse();
    const feedHtml = feed.map(e => '<span>' + e.text + '</span>').join('');
    const roster = rosterUnits();
    const allies = roster.filter(u => u.side === 'p' && !u.dead).length;
    const foes = roster.filter(u => u.side === 'e' && !u.dead).length;
    const names = teamNames();
    const countText = names.p + ' ' + allies + ' · ' + names.e + ' ' + foes;
    if (el.dataset.mode !== 'fight') {
      el.dataset.mode = 'fight';
      el.innerHTML =
        '<div class="fstat"><span>交 战 中</span><em id="fstat-n"></em></div>' +
        '<div class="feed" id="feed"></div>' +
        '<div class="spd" id="spd">' +
        '<button data-s="0">❚❚</button><button data-s="1">1×</button>' +
        '<button data-s="2">2×</button><button data-s="3">3×</button></div>';
    }
    $('fstat-n').textContent = countText;
    $('feed').classList.toggle('ctf-feed', mode.compactFeed);
    $('feed').innerHTML = feedHtml;
    const cur = Engine.speed;
    for (const b of el.querySelectorAll('#spd button')) {
      b.className = (+b.dataset.s === cur) ? 'on' : '';
    }
  } else if (phase === 'prep') {
    if (el.dataset.mode !== 'prep') {
      el.dataset.mode = 'prep';
      el.className = 'fightbar';
      el.innerHTML = '<div class="fstat"><span>备 战 中</span><em id="fstat-n"></em></div>';
    }
    const roster = rosterUnits();
    const allies = roster.filter(u => u.side === 'p' && !u.dead).length;
    const foes = roster.filter(u => u.side === 'e' && !u.dead).length;
    const names = teamNames();
    $('fstat-n').textContent = names.p + ' · ' + allies + '  vs  ' + names.e + ' · ' + foes;
  } else {
    if (el.dataset.mode !== phase) {
      el.dataset.mode = phase;
      el.className = 'fightbar';
      el.innerHTML = '<div class="fstat"><span>' + (phase === 'prep' ? '开 局 准 备' : '战 斗 结 束') + '</span></div>';
    }
  }
}

/* ---------------- 统一刷新 ---------------- */
function renderAll() {
  refreshTop();
  const foeLine = run.foeLineup;
  const modeName = compModeOf(run.mode).name;
  const foeBase = teamNames().e + ' · ' + modeName + ' · ' + fmtComp(roleCounts(foeLine));
  refreshObjectives();
  refreshSquad();
  buildRaidFrame();
  $('foe-line').textContent = run.fair ? foeBase + ' · 数值对等' : foeBase + ' · 精锐 +' + Math.round((enemyBuff(run.wave).hp - 1) * 100) + '%';
  const allies = phase === 'prep' ? run.lineup : rosterUnits().filter(unit => unit.side === 'p').map(unit => unit.cls);
  const waiting = battleEntry && phase === 'fight' ? ' · 1 席待入局' : '';
  $('mine-comp').textContent = fmtComp(roleCounts(allies)) + waiting;
  $('mine-classes').textContent = classCountsText(allies);
  $('mine-buff').textContent = buffText();
  const fb = $('btn-fair');
  if (fb) {
    fb.classList.toggle('on', !!run.fair);
    fb.querySelector('i').textContent = run.fair ? '开' : '关';
  }
  const mb = $('btn-mode');
  if (mb) {
    mb.classList.toggle('on', run.mode === 'random');
    mb.querySelector('i').textContent = run.mode === 'random' ? '随机' : '评级';
    const hint = mode.lineupHint(run.mode);
    mb.title = '对手阵容：' + hint + '（点一下重开这一战）';
  }
  refreshPlayerCommandPanel();
  renderBottom();
}

function refreshSide() {
  if (phase !== 'fight' && phase !== 'prep') return;
  refreshObjectives();
  refreshSquad();
  renderBottom();
  refreshCommander();
}

function fmtComp(c) {
  return ROLES.melee.name + (c.melee | 0) + ' ' + ROLES.ranged.name + (c.ranged | 0) + ' ' + ROLES.scout.name + (c.scout | 0);
}

function roleCounts(list) {
  const c = { melee: 0, ranged: 0, scout: 0 };
  for (const k of list) {
    const r = CLASSES[k] ? CLASSES[k].role : 'melee';
    c[r]++;
  }
  return c;
}

function classCountsText(list) {
  const counts = {};
  for (const k of list) counts[k] = (counts[k] || 0) + 1;
  return CLASS_ORDER.filter(k => counts[k]).map(k => CLASSES[k].name + (counts[k] > 1 ? '×' + counts[k] : '')).join(' ');
}

function buffText() {
  if (run.fair) return '无（公平模式 · 双方同数值）';
  return '无加成（战术卡暂未启用）';
}

/* ---------------- 职业配置 ---------------- */
function groupedSpecOptions(selected, showRange = false) {
  const groups = new Map();
  for (const key of CLASS_ORDER) {
    const family = CLASS_FAMILY[key] || '其他';
    if (!groups.has(family)) groups.set(family, []);
    const yards = CLASSES[key].role === 'ranged' ? rangeYdOf(key) : 0;
    const range = showRange ? (yards ? ' · ' + yards + '码' : ' · 近战') : '';
    groups.get(family).push('<option value="' + key + '"' + (key === selected ? ' selected' : '') + '>'
      + CLASSES[key].name + range + '</option>');
  }
  return Array.from(groups, ([family, options]) =>
    '<optgroup label="' + family + '">' + options.join('') + '</optgroup>').join('');
}

function buildLineupUI() {
  const grid = $('lineup-grid');
  const { size, defaultLineup } = mode;
  grid.innerHTML = Array.from({ length: size }, (_, i) => {
    const key = run.lineup[i] || defaultLineup[i];
    const opts = groupedSpecOptions(key, true);
    const kc = CLASSES[key].color;
    return '<label class="lu-row"><b>' + (i + 1) + '</b>' +
      '<i class="lu-ic" data-cls="' + key + '" style="background-color:' + kc +
        ';background-image:url(' + classIcon(key, kc).toDataURL() + ')"></i>' +
      '<select data-i="' + i + '">' + opts + '</select></label>';
  }).join('');
}

function openLineup() {
  characterControls?.clearInput();
  buildLineupUI();
  window.V3?.battleCamera.clearInput();
  $('lineup-modal').classList.remove('hidden');
}

function syncLuIcon(sel) {
  const ic = sel.previousElementSibling;
  if (!ic) return;
  const c = classColor(sel.value);
  ic.style.backgroundColor = c;
  ic.style.backgroundImage = 'url(' + classIcon(sel.value, c).toDataURL() + ')';
  ic.dataset.cls = sel.value;
}

function fillLineup(list) {
  const sels = $('lineup-grid').querySelectorAll('select');
  sels.forEach((s, i) => { s.value = list[i]; syncLuIcon(s); });
}

function closeLineup() {
  $('lineup-modal').classList.add('hidden');
}

function applyLineup() {
  const vals = Array.from($('lineup-grid').querySelectorAll('select')).map(s => s.value);
  if (vals.length !== mode.size || !vals.every(k => playableClass(k))) return;
  run.lineup = vals;
  closeLineup();
  $('result').classList.add('hidden');
  startBattle();
}

/* ---------------- 事件绑定 ---------------- */
function resetRestartButton() {
  clearTimeout(restartTimer);
  const button = $('btn-restart');
  button.dataset.arm = '0';
  button.textContent = '重开一局';
  button.classList.remove('arm');
}

function renderCommandReports(feed, reports, classFor) {
  const lines = reports.map(r => [classFor(r), Math.floor(r.t) + 's · ' + r.text]);
  const signature = JSON.stringify(lines);
  if (feed.dataset.sig === signature) return;
  feed.replaceChildren(...lines.map(([className, text]) => {
    const line = document.createElement('div');
    line.className = className;
    line.textContent = text;
    return line;
  }));
  feed.dataset.sig = signature;
}

/* ---------------- AI 指挥官：意图横幅 + 结构化战报 ---------------- */
function refreshCommander(sim = commandSimulation()) {
  if (!sim) return;
  refreshPlayerCmd(sim);
  const bar = $('cmdbar');
  if (!bar) return;
  const txt = sim.commanderMode && sim.intentText ? sim.intentText('p') : '';
  bar.classList.toggle('hidden', !txt);
  const it = $('cmd-intent');
  if (it) it.textContent = txt || '—';
  const feed = $('cmd-feed');
  if (!feed) return;
  const list = (sim.reports || []).filter(r =>
    r.type === 'intent' || r.type === 'result' || r.type === 'refuse' || r.type === 'order')
    .slice(-5).reverse();
  renderCommandReports(feed, list, r => r.type);
}

/* ---------------- 玩家指挥官：文字指令 ----------------
   只接收「谁 + 干什么 + 去哪」的一句话，解析与下令全在 Sim.playerCommand。
   玩家给的是意图，不是微操：不做鼠标框选、不点地图、不直接改单位状态。 */
function refreshPlayerCmd(sim) {
  if (!sim.supportsPlayerCommand) return;
  const feed = $('pc-feed');
  if (!feed) return;
  const list = (sim.reports || []).filter(r =>
    r.type === 'player' || (r.source === 'player' &&
      (r.type === 'result' || r.type === 'refuse' || r.type === 'order')))
    .slice(-4).reverse();
  renderCommandReports(feed, list, r => r.type === 'player' ? (r.ok === false ? 'bad' : 'ack')
    : r.type === 'refuse' ? 'bad' : r.type === 'result' ? 'ack' : '');
}

function bindPlayerCommand() {
  const inp = $('pc-input'), btn = $('pc-send'), quick = $('pc-quick');
  if (!inp || !btn) return;
  const send = (textOverride) => {
    const sim = commandInputSimulation();
    if (!sim?.supportsPlayerCommand) return;
    const text = String(textOverride != null ? textOverride : inp.value).trim();
    if (!text) return;
    const res = sim.playerCommand(text);
    inp.value = '';
    showRaidResult(sim, res);
    recordTrainingCommand(sim, { channel: 'text', result: res });
    if (training?.commanderExercise && touchPlay.matches) inp.blur();
    else inp.focus();
  };
  btn.addEventListener('click', () => send());
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); }
  });
  if (quick) quick.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cmd]');
    if (!b) return;
    send(b.dataset.cmd);
  });
  bindPlayerCmdPad(send);
  $('pc-delegate').addEventListener('click', () => {
    const sim = commandInputSimulation();
    if (!sim?.supportsPlayerCommand) return;
    sim.setDelegate(!sim.delegate);
    recordTrainingCommand(sim, { channel: 'delegate' });
    refreshDelegateToggle(sim);
  });
}

function refreshPlayerCommandPanel(sim = commandSimulation()) {
  $('player-command-panel').hidden = !sim?.supportsPlayerCommand;
  if (!sim?.supportsPlayerCommand) return;
  refreshDelegateToggle(sim);
  refreshPlayerCmd(sim);
}

function refreshDelegateToggle(sim = commandSimulation()) {
  const on = sim.delegate;
  const finished = training?.commanderExercise?.sim === sim && !training.canOperate;
  const btn = $('pc-delegate'), pad = $('pc-pad');
  if (!btn) return;
  btn.textContent = '指挥托管：' + (on ? '开' : '关');
  btn.setAttribute('aria-pressed', String(on));
  btn.style.borderColor = on ? 'var(--gold)' : 'var(--line2)';
  btn.style.color = on ? 'var(--gold)' : '';
  btn.disabled = $('pc-input').disabled = $('pc-send').disabled = finished;
  $('raid-grid').inert = finished;
  if (pad) { pad.style.opacity = on ? '0.35' : '1'; pad.style.pointerEvents = on ? 'none' : ''; }
  /* 托管开启：只置灰常用话术按钮；输入框和团队框架保持可用 */
  const co = $('raid-callouts');
  if (co) {
    co.style.opacity = on ? '0.4' : '1';
    for (const b of co.querySelectorAll('button[data-callout]')) b.disabled = on || finished;
  }
  buildRaidFrame(false, sim);
}

/* 三段式按键拼指令：数量/小队/人选 → 动作 → 据点。
   每组单选（再点一次取消），点满「动作+据点」自动下达并复位。
   后续语音控制只需把识别文本喂给同一个 send 入口。 */
function bindPlayerCmdPad(send) {
  const pad = $('pc-pad');
  if (!pad) return;
  const state = { who: '', verb: '', node: '' };
  const inp = $('pc-input');
  const render = () => {
    if (inp) inp.value = [state.who, state.verb, state.node].filter(Boolean).join(' ');
    for (const b of pad.querySelectorAll('button[data-k]')) {
      b.classList.toggle('sel', state[b.dataset.k] === b.dataset.v);
    }
  };
  pad.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    if (b.dataset.k === 'clear') {
      state.who = state.verb = state.node = '';
      render();
      return;
    }
    const k = b.dataset.k, v = b.dataset.v;
    state[k] = state[k] === v ? '' : v;
    render();
    /* 动作+据点齐了就自动下达：谁没选就交给解析器默认（3人/偷点2人/集结4人） */
    if (state.verb && state.node) {
      send([state.who, state.verb, state.node].filter(Boolean).join(' '));
      state.who = state.verb = state.node = '';
      render();
    }
  });
}

/* H 键：去向虚线三档 —— 关 / 仅赶路（默认）/ 全部 */
function bindLineMode() {
  document.addEventListener('keydown', (e) => {
    if (training?.active || $('battle-info').open) return;
    if (e.key !== 'h' && e.key !== 'H') return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable)) return;
    const names = ['关', '仅赶路', '全部'];
    const objs = [window.V3, window.Cv].filter(Boolean);
    let m = 1;
    for (const o of objs) {
      o.orderLineMode = ((o.orderLineMode == null ? 1 : o.orderLineMode) + 1) % 3;
      m = o.orderLineMode;
    }
    $('order-line-hint').textContent = 'H 去向虚线（' + names[m] + '）';
  });
}

function setBattleInfoTab(panel) {
  const dialog = $('battle-info');
  for (const button of dialog.querySelectorAll('[data-info-tab]')) {
    const selected = button.dataset.infoTab === panel;
    button.setAttribute('aria-pressed', String(selected));
    $(button.dataset.infoTab).hidden = !selected;
  }
  dialog.scrollTop = 0;
}

function openBattleInfo() {
  const dialog = $('battle-info');
  if (dialog.open || training?.active) return;
  characterControls.clearInput();
  V3.battleCamera.clearInput();
  closeRaidMenu();
  $('battle-info-panels').append($('objective-panel'), $('squad-panel'));
  setBattleInfoTab('objective-panel');
  dialog.showModal();
  $('battle-info-open').setAttribute('aria-expanded', 'true');
  refreshFollowState();
}

function closeBattleInfo() {
  const dialog = $('battle-info');
  if (!dialog.open) return false;
  $('objective-panel').hidden = $('squad-panel').hidden = false;
  $('battle-sidebar').append($('objective-panel'), $('squad-panel'));
  dialog.close();
  $('battle-info-open').setAttribute('aria-expanded', 'false');
  refreshFollowState();
  return true;
}

function bindNativeGestures() {
  let lastPointerType;
  const clearPointerType = () => { lastPointerType = undefined; };
  document.addEventListener('pointerdown', event => { lastPointerType = event.pointerType; }, { capture: true });
  document.addEventListener('keydown', clearPointerType, { capture: true });
  const suppressNativeGesture = event => {
    const touch = event.pointerType === 'touch' || lastPointerType === 'touch';
    if (!touch && event.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    if (!touch && event.type === 'dragstart' && event.target.closest?.('.raid-slot[data-id]')) return;
    event.preventDefault();
  };
  for (const type of ['contextmenu', 'selectstart', 'dragstart']) {
    document.addEventListener(type, suppressNativeGesture, { capture: true });
  }
  const command = $('pc-input');
  command.addEventListener('beforeinput', clearPointerType);
  command.addEventListener('select', () => {
    // Some mobile editors select a word directly without dispatching selectstart.
    if (lastPointerType === 'touch' && command.selectionStart !== command.selectionEnd) {
      command.setSelectionRange(command.selectionEnd, command.selectionEnd);
    }
  });
}

function bind() {
  bindBattleEntry();
  bindLineMode();
  bindPlayerCommand();
  bindRaidCommands();
  $('btn-training').addEventListener('click', openTraining);
  $('battle-info-open').addEventListener('click', openBattleInfo);
  $('battle-info-close').addEventListener('click', closeBattleInfo);
  $('battle-info').addEventListener('cancel', event => {
    event.preventDefault();
    closeBattleInfo();
  });
  $('battle-info').addEventListener('click', event => {
    const button = event.target.closest('[data-info-tab]');
    if (button) setBattleInfoTab(button.dataset.infoTab);
  });
  $('battlefield').addEventListener('change', e => selectBattlefield(e.target.value));
  $('camera-overview').addEventListener('click', () => window.V3?.overview());
  $('camera-home').addEventListener('click', () => window.V3?.showStartingView());
  V3.battleCamera.bindRotationPad($('camera-rotate'));
  $('camera-perspective').addEventListener('click', () => window.V3?.toggleChaseView());
  $('camera-release').addEventListener('click', () => window.V3?.followUnit(null));
  $('stage3d').addEventListener('battle-camera-change', refreshFollowState);
  $('node-list').addEventListener('click', e => {
    const button = e.target.closest('[data-camera-x]');
    if (button) {
      const fromInfo = closeBattleInfo();
      const { cameraArea, cameraBuilding, cameraView, cameraX, cameraY, cameraHeight, cameraRange, supplyId } = button.dataset;
      const view = window.V3;
      if (cameraArea && view?.focusArea(cameraArea)) {
        if (fromInfo) $('stage3d').scrollIntoView({ block: 'nearest' });
        return;
      }
      const service = button.classList.contains('service-row');
      if (!cameraBuilding || !view?.focusBuilding(cameraBuilding, cameraView)) {
        const supply = supplyId && mode.services.find(site => site.id === supplyId);
        const point = supply ? supply.status(Sim).point : null;
        const x = point?.x ?? Number(cameraX), y = point?.y ?? Number(cameraY);
        const height = point ? Sim.elevationAt(x, y, point) : Number(cameraHeight);
        const range = Number(cameraRange) / (service ? view?.map?.focusScale ?? 1 : 1);
        view?.focusPoint(x, y, height, range);
      }
      if (service || fromInfo) $('stage3d').scrollIntoView({ block: 'nearest' });
    }
  });
  $('squad').addEventListener('click', e => {
    const button = e.target.closest('[data-unit-id]');
    if (button) {
      closeBattleInfo();
      window.V3?.followUnit(Number(button.dataset.unitId));
    }
  });
  $('squad-sides').addEventListener('click', e => {
    const button = e.target.closest('[data-side]');
    const chaseOnly = battleWrap.hasAttribute('data-chase') && !$('battle-info').open;
    if (!button || chaseOnly || squadSide === button.dataset.side) return;
    squadSide = button.dataset.side;
    buildSquadList();
  });
  $('bottom').addEventListener('click', (e) => {
    const sp = e.target.closest('#spd button');
    if (sp) { Engine.setSpeed(+sp.dataset.s); renderBottom(); }
  });

  $('btn-lineup').addEventListener('click', openLineup);
  $('lineup-grid').addEventListener('change', (e) => {
    const sel = e.target.closest('select');
    if (sel) syncLuIcon(sel);
  });
  $('lu-default').addEventListener('click', () => fillLineup(mode.defaultLineup));
  $('lu-gen').addEventListener('click', () => fillLineup(generateLineup(run.mode)));
  $('lu-cancel').addEventListener('click', closeLineup);
  $('lu-apply').addEventListener('click', applyLineup);

  $('r-btn').addEventListener('click', () => {
    $('result').classList.add('hidden');
    if ($('r-btn').dataset.act === 'restart') run.wave = 1;
    startBattle();
  });

  $('btn-fair').addEventListener('click', () => {
    run.fair = !run.fair;
    saveRun();
    // 战斗中切换要等下一场才生效，先刷新文案
    renderAll();
  });

  /* 换对手阵容没法「战斗中生效」——人都在场上了。所以直接重开这一战，
     点一下就能立刻看到新阵容，省得以为按钮没反应。 */
  $('btn-mode').addEventListener('click', () => {
    run.mode = run.mode === 'random' ? 'rated' : 'random';
    $('result').classList.add('hidden');
    startBattle();
  });

  $('btn-restart').addEventListener('click', () => {
    if ($('btn-restart').dataset.arm === '1') {
      run.wave = 1;
      startBattle();
    } else {
      $('btn-restart').dataset.arm = '1';
      $('btn-restart').textContent = '确定重开？';
      $('btn-restart').classList.add('arm');
      restartTimer = setTimeout(resetRestartButton, 2600);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' && e.key !== ' ') return;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || $('battle-info').open || !$('lineup-modal').classList.contains('hidden')) return;
    if (characterControls?.handleSpace(e)) return;
    if (training?.active || !Sim) return;
    if (e.target.closest?.('button, select, input, textarea, [contenteditable]') || phase === 'over') return;
    e.preventDefault();
    if (e.repeat) return;
    if (phase === 'prep') finishPrep();
    else {
      Engine.setSpeed(Engine.speed === 0 ? 1 : 0);
      renderBottom();
    }
  });
}

Engine.setSpeed = function (s) {
  if (s === 0) characterControls?.clearInput();
  this.speed = s;
  if (s > 0) this.last = performance.now();
};

/* ---------------- 启动 ---------------- */
function setGameLoading(message) {
  if (message) $('game-loading-status').textContent = message;
  $('game-loading').hidden = !message;
  battleWrap.inert = Boolean(message);
}

function showGameLoadError(error) {
  console.error('3D 渲染层加载失败', error);
  const hint = $('file-hint');
  hint.classList.add('show');
  hint.querySelector('h3').textContent = '3D 渲染层加载失败';
  hint.querySelector('p').textContent = '模块没能加载：' + error.message;
}

async function startInitialGame() {
  if (!canEnterBattle() || initialGameStarting || Sim) return;
  initialGameStarting = true;
  setGameLoading('正在进入战场…');
  try {
    if (training.active) {
      training.close();
      battleWrap.removeAttribute('data-training');
      // 训练结束进入战场时，给加载层一次绘制机会，再同步构建场景。
      if (document.visibilityState === 'visible') {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
    }
    if (/[?&]fxdemo/.test(location.search)) {
      mode = arathiMode;
      fxDemoStart();
    } else {
      let savedBattlefield;
      try { savedBattlefield = localStorage.getItem(BATTLEFIELD_KEY); } catch (error) {}
      const query = new URLSearchParams(location.search);
      const requestedBattlefield = query.get('battlefield');
      await selectBattlefield(Object.hasOwn(loadBattlefields, requestedBattlefield) ? requestedBattlefield : savedBattlefield);
      const area = query.get('area');
      if (area && V3.focusArea(area)) {
        finishBattleEntry();
        Engine.setSpeed(0);
        renderBottom();
      }
      $('btn-training').hidden = false;
    }
    refreshFollowState();
    $('battlefield').disabled = false;
  } catch (error) {
    showGameLoadError(error);
  } finally {
    initialGameStarting = false;
    setGameLoading();
    if (!$('prep').hidden) $('prep').focus({ preventScroll: true });
  }
}

bindNativeGestures();
window.addEventListener('DOMContentLoaded', async () => {
  if (location.protocol === 'file:') {
    setGameLoading();
    return;
  }
  try {
    const saves = await import('./js/battlefield-saves.js');
    readBattleSave = saves.readBattleSave;
    hasPreviousBattle = Object.values(saves.BATTLEFIELD_SAVE_KEYS).some(readBattleSave);
    const { loadVisualConfig } = await import('./js/visual-config.js');
    const failures = await loadVisualConfig();
    if (failures.length) {
      const status = $('visual-config-status');
      status.textContent = '配置加载失败，已使用默认外观：' + failures.join('、');
      status.hidden = false;
    }
    const module = await import('./js/arathi-mode.js');
    arathiMode = module.arathiMode;
    const { V3 } = await import('./js/render3d.js');
    ({ assignBattleModelGenders } = await import('./js/unit-forms.js'));
    const { CharacterControls } = await import('./js/character-controls.js');
    const { Training } = await import('./js/training.js');
    const { bindBattleMusic } = await import('./js/battle-music.js');
    V3.init($('stage3d'), $('camera-pan'), $('battle-minimap'));
    window.V3 = V3;
    characterControls = new CharacterControls(V3, () => training?.active
      ? { sim: training.exercise?.sim, playing: Boolean(training.exercise), blocked: !training.canOperate }
      : { sim: Sim, playing: phase === 'fight' && !window.FXDEMO, paused: Engine.speed === 0 });
    training = new Training($('training'), V3, characterControls, id => loadBattlefields[id](), closeTraining, {
      show: showTrainingCommands,
      dismissMenu: () => closeRaidMenu(true),
    });
    touchPlay = V3.battleCamera.touchPlay;
    touchPlay.addEventListener('change', event => {
      if (!event.matches) closeBattleInfo();
      refreshFollowState();
    });
    bindBattleMusic($('btn-music'));
    bind();
    if (canEnterBattle()) await startInitialGame();
    else {
      battleWrap.setAttribute('data-training', '');
      setGameLoading();
      training.open({ required: true });
      Engine.start();
    }
  } catch (error) {
    showGameLoadError(error);
    setGameLoading();
  }
});
