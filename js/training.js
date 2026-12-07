import { Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from '../lib/three/three.module.min.js';
import { setupCommanderTraining } from './commander-training.js';

const STORAGE_KEY = 'battlefield_training_v1';
export const TRAINING_LESSONS = [
  { id: 'basics', map: 'arathi', title: '基础操控', description: '移动、转向、跳跃、选人和施法' },
  { id: 'arathi', map: 'arathi', title: '阿拉希盆地', description: '开旗并占领马厩' },
  { id: 'canyon', map: 'canyon', title: '战歌峡谷', description: '夺取敌旗并交回己方旗台' },
  { id: 'frostpass', map: 'frostpass', title: '霜狼山谷', description: '焚毁折岩哨塔，打开敌堡' },
  { id: 'commander', map: 'arathi', title: '战场指挥', description: '指挥托管、文字和团队框架下令' },
];

function readCompletedLessons(win) {
  try {
    const progress = JSON.parse(win.localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(progress?.completed)) {
      return TRAINING_LESSONS.filter(lesson => progress.completed.includes(lesson.id)).map(lesson => lesson.id);
    }
  } catch {}
  return [];
}

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const yawToward = (from, to) => Math.atan2(to.x - from.x, to.y - from.y);
const secondsLeft = (end, now) => Math.max(0, Math.ceil(end - now));

function addMage(sim, point) {
  const actor = sim.add('p', 'ranged', 'steady', null, 'firemage');
  Object.assign(actor, { x: point.x, y: point.y, floor: point.floor ?? null, riseUntil: 0, cd: 0 });
  return actor;
}

function marker(point, label, radius = 9) {
  return { point, label, radius };
}

function guideRoute(actor, route, destination) {
  let index = 0;
  return () => {
    while (index + 1 < route.length && !actor.ramp) {
      const point = route[index];
      const floor = point.floor ?? null;
      const stairs = floor !== (route[index + 1].floor ?? null);
      const arrivalRadius = stairs ? 3 : floor ? 5 : 18;
      if (floor !== (actor.floor ?? null) || gap(point, actor) > arrivalRadius) break;
      index++;
    }
    const point = route[index];
    const changingFloor = (point.floor ?? null) !== (actor.floor ?? null);
    const entrance = index + 1 < route.length && (point.floor ?? null) !== (route[index + 1].floor ?? null);
    const label = index === route.length - 1 ? destination : changingFloor ? '沿楼梯前进' : entrance ? '对准楼梯入口' : '沿路标前进';
    return marker(point, label, entrance ? 4 : 9);
  };
}

function guideTower(sim, actor, node, { towerBuildings, canWalk, contains, containsBeveled, routeBetween, transitionFraction }) {
  const { approach, entry, bounds, bevel, stairApproach, stair, landing } = towerBuildings[node.id];
  const walk = point => canWalk(actor, point, sim.fortGates);
  const towerMarker = (point, label, radius, heightOffset = 3) => ({ ...marker(point, label, radius), heightOffset });
  let destination, detour = [], retryAt = 0;

  function guideAround(goal, label) {
    if (destination !== goal || (detour[0] ? !walk(detour[0]) : sim.t >= retryAt)) {
      destination = goal;
      detour = routeBetween(actor, goal, sim.fortGates);
      retryAt = sim.t + 0.25;
    }
    while (detour.length > 1 && walk(detour[1])) detour.shift();
    return detour[0] ? towerMarker(detour[0], label) : null;
  }

  function climb() {
    const { a, b, id } = stair;
    const progress = actor.ramp === id ? transitionFraction(stair, actor) : 0;
    const ahead = Math.min(1, progress + 24 / gap(a, b));
    return towerMarker({ x: a.x + (b.x - a.x) * ahead, y: a.y + (b.y - a.y) * ahead, ramp: id },
      '沿楼梯上楼', 6, 6);
  }

  return () => {
    if (actor.ramp === stair.id) return climb();
    if (actor.floor === node.floor) {
      if (walk(node)) return towerMarker(node, '二楼旗帜');
      if (walk(landing)) return towerMarker(landing, '二楼走道');
      return guideAround(node, '二楼走道');
    }
    if (contains(bounds, actor, 17) && containsBeveled(bounds, bevel, actor)) {
      if (walk(stair.a)) {
        if (gap(actor, stair.a) <= 10) return climb();
        return towerMarker(stair.a, '楼梯入口', 8);
      }
      if (walk(stairApproach)) return towerMarker(stairApproach, '楼梯前空地');
      return guideAround(stair.a, '通往楼梯的走道');
    }
    if (walk(entry)) return towerMarker(entry, '哨塔正门');
    if (walk(approach)) return towerMarker(approach, '绕到哨塔正门');
    return guideAround(approach, '沿雪路绕到正门');
  };
}

function basics(sim) {
  const flag = sim.nodes.find(node => node.id === 'st').flag;
  const spawn = { x: flag.x + 75, y: flag.y };
  const actor = addMage(sim, spawn);
  const dummy = sim.add('e', 'melee', 'steady', { hp: 50 }, 'warrior');
  Object.assign(dummy, { x: flag.x + 145, y: flag.y, riseUntil: 0, npcName: '训练假人' });
  const updateUnit = sim.updateUnit;
  sim.updateUnit = function (unit, dt) {
    if (unit === dummy) unit.hitFlash = Math.max(0, unit.hitFlash - dt);
    else updateUnit.call(this, unit, dt);
  };
  const showDummy = () => marker(dummy, '训练假人');
  let startYaw, startJump, startDamage;
  return { actor, yaw: yawToward(spawn, dummy), steps: [
    { title: '移动', keyboard: '用 WASD 在空地上走几步。', touch: '推动左下摇杆移动。',
      passed: () => gap(actor, spawn) >= 20 },
    { title: '转向', keyboard: '按住鼠标右键拖动，转动角色的朝向。', touch: '拖动右侧空白处转向。',
      enter: () => { startYaw = sim.control.yaw; },
      passed: () => Math.cos(sim.control.yaw - startYaw) <= Math.cos(Math.PI / 6) },
    { title: '跳跃', keyboard: '按空格完成一次跳跃。', touch: '点右下角的「跳跃」。',
      enter: () => { startJump = sim.control.jumpStartedAt; },
      passed: () => sim.control.jumpStartedAt != null && sim.control.jumpStartedAt !== startJump },
    { title: '选中假人', keyboard: '转向场内标出的假人，点击它或按 Tab 选中。', touch: '点假人或点「敌方」选中。',
      marker: showDummy, passed: target => target === dummy && !dummy.dead },
    { title: '施法命中', keyboard: '停步后按 1 对假人施放火球术。', touch: '停步后点「火球术」。',
      marker: showDummy, enter: () => { startDamage = actor.dmgDone; }, passed: () => actor.dmgDone > startDamage },
  ] };
}

function captureStable(sim) {
  const node = sim.nodes.find(site => site.id === 'st');
  const spawn = { x: node.flag.x, y: node.flag.y + 75 };
  const stable = () => marker(node.flag, '马厩旗圈');
  return { actor: addMage(sim, spawn), yaw: yawToward(spawn, node.flag), steps: [
    { title: '开旗', keyboard: '用 WASD 走进马厩的小旗圈，停步完成开旗读条。',
      touch: '用摇杆走进马厩的小旗圈，松手完成开旗读条。', marker: stable,
      timer: () => node.capBy ? `开旗 ${secondsLeft(node.capNeed, node.capT)} 秒` : '',
      passed: () => node.assaultBy === 'p' || node.owner === 'p' },
    { title: '确认占领', hint: '开旗后进入确认期。等待马厩变为我方据点。', marker: stable,
      timer: () => `占领确认 ${secondsLeft(node.assaultUntil, sim.t)} 秒`, passed: () => node.owner === 'p' },
  ] };
}

async function captureFlag(sim) {
  const { routes } = await import('./canyon-map.js');
  const returnPath = routes[0].slice(0, -1).reverse();
  const spawn = returnPath[0];
  const actor = addMage(sim, spawn);
  return { actor, yaw: yawToward(spawn, sim.flags.e), steps: [
    { title: '拾取敌旗', keyboard: '用 WASD 走到敌方旗台，靠近旗帜时会自动拾取。',
      touch: '用摇杆走到敌方旗台，靠近旗帜时会自动拾取。',
      marker: () => marker(sim.flags.e, '敌方旗台'), passed: () => sim.flags.e.carrier === actor },
    { title: '把旗带回家', hint: '沿路标走隧道、穿过中场，回到己方旗台。己旗在位时自动交旗。',
      marker: guideRoute(actor, returnPath, '己方旗台'), passed: () => sim.score.p > 0 },
  ] };
}

async function burnTower(sim) {
  const map = await import('./frostpass-map.js');
  const node = sim.towers.find(tower => tower.id === 'slate-beacon');
  const { approach, entry } = map.towerBuildings[node.id];
  // The exercise keeps the objective data used by the siege rules and leaves the garrison off the field.
  sim.units.length = 0;
  sim.reinforcementRules = { ...sim.reinforcementRules, burnTime: 8 };
  sim.trainingTowerId = node.id;
  const actor = addMage(sim, approach);
  const route = guideTower(sim, actor, node, map);
  return { actor, yaw: yawToward(approach, entry), steps: [
    { title: '登上折岩哨塔', keyboard: '用 WASD 跟随路标从正门进塔，沿楼梯登上二楼。',
      touch: '推动摇杆跟随路标从正门进塔，沿楼梯登上二楼。', marker: route,
      passed: () => actor.floor === node.floor && !actor.ramp },
    { title: '点燃哨塔', hint: '沿路标走近二楼旗帜，停在原地直到点燃读条结束。', marker: route,
      timer: () => node.channeler === actor ? `点燃 ${secondsLeft(actor.capNeed, actor.capT)} 秒` : '',
      passed: () => node.burningBy === 'p' },
    { title: '等待敌堡开门', hint: '首座攻坚塔焚毁后，霜砾堡的堡门会开启。练习等待 8 秒。',
      timer: () => `燃烧中 · ${secondsLeft(node.burningUntil, sim.t)} 秒后焚毁`, passed: () => node.destroyed && sim.fortGates.e },
  ] };
}

const setupLesson = { basics, arathi: captureStable, canyon: captureFlag, frostpass: burnTower, commander: setupCommanderTraining };

export async function createTrainingExercise(lesson, mode) {
  const sim = mode.createSimulation();
  const options = lesson.id === 'commander' ? { commanderMode: 1, target: Infinity, lineMode: 1 } : { lineMode: 0 };
  sim.reset({ time: Infinity, ...options });
  sim.openStartGates?.();
  return {
    lesson, mode, sim, ...await setupLesson[lesson.id](sim), stepIndex: 0,
    get step() { return this.steps[this.stepIndex]; },
    advance(selected) {
      if (!this.step?.passed(selected)) return false;
      this.stepIndex++;
      this.step?.enter?.();
      return true;
    },
  };
}

export class Training {
  constructor(root, view, controls, loadMode, exit, commandUi) {
    this.root = root;
    this.view = view;
    this.controls = controls;
    this.loadMode = loadMode;
    this.exit = exit;
    this.commandUi = commandUi;
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    this.heading = root.querySelector('#training-heading');
    this.menu = root.querySelector('#training-menu');
    this.menuStatus = root.querySelector('#training-menu-status');
    this.choices = root.querySelector('#training-choices');
    this.lessonsButton = root.querySelector('#training-lessons');
    this.exitButton = root.querySelector('#training-exit');
    this.skipButton = root.querySelector('#training-skip');
    this.goal = root.querySelector('#training-goal');
    this.progress = root.querySelector('#training-progress');
    this.hint = root.querySelector('#training-copy');
    this.timer = root.querySelector('#training-timer');
    this.hintToggle = root.querySelector('#training-hint-toggle');
    this.retry = root.querySelector('#training-retry');
    this.commandPanels = root.querySelector('#training-command-panels');
    this.pin = doc.getElementById('training-waypoint');
    this.touch = view.battleCamera.touchPlay;
    this.request = 0;

    this.completed = new Set(readCompletedLessons(win));
    this.skipped = false;
    try {
      this.skipped = JSON.parse(win.localStorage.getItem(STORAGE_KEY))?.skipped === true;
    } catch {}

    this.ring = new Mesh(new RingGeometry(0.78, 1, 36), new MeshBasicMaterial({ color: 0xffd67b, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.ring.renderOrder = 2;
    this.view.scene.add(this.ring);
    this.projected = new Vector3();
    this.cameraSpace = new Vector3();

    for (const lesson of TRAINING_LESSONS) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.lesson = lesson.id;
      const name = doc.createElement('strong');
      name.textContent = lesson.title;
      button.append(name, doc.createElement('small'));
      button.addEventListener('click', () => this.start(lesson));
      this.choices.append(button);
    }
    this.lessonsButton.addEventListener('click', () => this.showMenu());
    this.retry.addEventListener('click', () => this.start(this.exercise.lesson));
    this.hintToggle.addEventListener('click', () => {
      const expanded = this.goal.toggleAttribute('data-hint-expanded');
      this.hintToggle.setAttribute('aria-expanded', String(expanded));
      this.hintToggle.textContent = expanded ? '收起' : '提示';
    });
    this.exitButton.addEventListener('click', () => {
      if (this.active && this.canExit) this.exit();
    });
    this.skipButton.addEventListener('click', () => {
      if (!this.active || !this.required) return;
      this.skipped = true;
      this.save();
      this.exit();
    });
    this.touch.addEventListener('change', () => this.updateGoal());
    win.visualViewport?.addEventListener('resize', () => {
      if (!this.commanderExercise) return;
      this.sizeCommandScreen();
      if (doc.activeElement?.id === 'pc-input') doc.activeElement.scrollIntoView({ block: 'nearest' });
    });
    win.addEventListener('keydown', event => {
      if (!this.active || event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      if (event.repeat) return;
      if (this.commanderExercise && this.commandUi.dismissMenu()) return;
      if (this.exercise) this.showMenu();
      else if (!this.required) this.exit();
    }, { capture: true });
  }

  get active() { return !this.root.hidden; }

  get allComplete() { return TRAINING_LESSONS.every(lesson => this.completed.has(lesson.id)); }

  get canExit() { return !this.required || this.allComplete || this.skipped; }

  get canOperate() { return Boolean(this.exercise?.step && !this.failed); }

  get commanderExercise() { return this.exercise?.commander ? this.exercise : null; }

  sizeCommandScreen() {
    const height = this.root.ownerDocument.defaultView.visualViewport?.height;
    if (height) this.root.parentElement.style.setProperty('--command-visible-height', `${height}px`);
  }

  showCommandPanels(visible) {
    if (this.commandPanels.hidden === !visible) return;
    this.commandPanels.hidden = !visible;
    this.commandUi.show(visible);
    if (visible) {
      this.sizeCommandScreen();
      this.timer.setAttribute('role', 'status');
    } else {
      this.commandPanels.removeAttribute('data-text-command');
      this.root.parentElement.style.removeProperty('--command-visible-height');
      this.timer.removeAttribute('role');
    }
    this.commandFocus = null;
  }

  save() {
    const win = this.root.ownerDocument.defaultView;
    for (const id of readCompletedLessons(win)) this.completed.add(id);
    try {
      win.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        inviteSeen: true, completed: [...this.completed], skipped: this.skipped,
      }));
    } catch {}
  }

  open({ required = false, exitLabel = required ? '进入战场' : '返回战场' } = {}) {
    this.required = required;
    this.skipButton.hidden = !required || this.allComplete || this.skipped;
    this.exitButton.textContent = exitLabel;
    this.root.hidden = false;
    this.showMenu();
  }

  close() {
    this.request++;
    this.controls.release();
    this.exercise = null;
    this.showCommandPanels(false);
    this.root.hidden = true;
    this.setWaypoint(null);
    this.pin.hidden = true;
    this.view.container.inert = false;
  }

  showMenu(message) {
    this.request++;
    this.controls.release();
    this.exercise = null;
    this.showCommandPanels(false);
    this.root.dataset.screen = 'menu';
    this.menu.hidden = false;
    this.goal.hidden = this.lessonsButton.hidden = true;
    this.heading.textContent = '新手训练';
    this.view.container.inert = true;
    this.setWaypoint(null);
    this.pin.hidden = true;
    const unlocked = this.completed.has('basics');
    const instruction = this.allComplete
      ? (this.required ? '全部训练均已完成，可以进入战场。' : '全部训练均已完成，可挑选任意一项重练。')
      : this.required ? (unlocked ? '任选剩余的练习，或点击「跳过教程」直接进入战场。' : '先完成基础操控，或点击「跳过教程」直接进入战场。')
        : (unlocked ? '任选一项练习。' : '先完成基础操控，再选择战场或指挥练习。');
    this.menuStatus.textContent = `已完成 ${this.completed.size} / ${TRAINING_LESSONS.length} 项。${message ?? instruction}`;
    this.exitButton.hidden = !this.canExit;
    this.skipButton.hidden = !this.required || this.allComplete || this.skipped;
    for (const [index, button] of Array.from(this.choices.children).entries()) {
      const lesson = TRAINING_LESSONS[index];
      button.disabled = lesson.id !== 'basics' && !unlocked;
      button.lastElementChild.textContent = this.completed.has(lesson.id) ? '已完成 · 可重练' : lesson.description;
    }
    this.heading.focus({ preventScroll: true });
  }

  async start(lesson) {
    if (lesson.id !== 'basics' && !this.completed.has('basics')) return;
    this.showMenu(`正在加载${lesson.title}练习…`);
    const request = this.request;
    try {
      const mode = await this.loadMode(lesson.map);
      if (request !== this.request) return;
      const exercise = await createTrainingExercise(lesson, mode);
      if (request !== this.request) return;
      this.exercise = exercise;
      this.failed = false;
      this.root.dataset.screen = exercise.commander ? 'commander' : 'exercise';
      this.menu.hidden = true;
      this.goal.hidden = this.lessonsButton.hidden = false;
      this.heading.textContent = lesson.title;
      this.view.container.inert = false;
      this.view.showBattle(mode, exercise.sim);
      if (exercise.commander) {
        this.view.focusFriendlyFormation();
        this.showCommandPanels(true);
        this.heading.focus({ preventScroll: true });
      } else {
        this.view.followUnit(exercise.actor.id);
        if (!this.controls.takeControl({ sim: exercise.sim }, exercise.actor, exercise.yaw)) {
          throw new Error('训练角色无法接管');
        }
        this.controls.canvas.tabIndex = -1;
        this.controls.canvas.focus({ preventScroll: true });
      }
      this.updateGoal();
    } catch (error) {
      if (request !== this.request) return;
      console.error('训练加载失败', error);
      this.showMenu(`${lesson.title}练习加载失败，请重新选择。`);
    }
  }

  render(now, dt, stepSimulation) {
    const exercise = this.exercise;
    if (!exercise) return;
    let advanced = false;
    if (exercise.commander) {
      const before = exercise.sim.t;
      advanced = exercise.commander.update(exercise, dt, stepSimulation);
      if (exercise.sim.t !== before) this.view.trackFriendlyFormation(exercise.commander.cameraUnitIds, dt);
    } else if (this.canOperate) {
      stepSimulation(exercise.sim, dt);
      if (exercise.sim.controlledUnit()) advanced = exercise.advance(this.controls.target);
      else {
        this.failed = true;
        this.controls.clearInput();
        this.updateGoal();
      }
    }
    if (advanced) {
      if (!exercise.step) {
        this.completed.add(exercise.lesson.id);
        this.save();
        this.exitButton.hidden = !this.canExit;
        this.skipButton.hidden = !this.required || this.allComplete || this.skipped;
        this.controls.clearInput();
      }
      this.updateGoal();
    }
    const target = this.canOperate ? exercise.step.marker?.() : null;
    this.setWaypoint(target);
    this.view.render(now, dt, exercise.sim, exercise.mode, {
      showCastLabels: !exercise.commander,
      allowOccludedFreeView: Boolean(exercise.commander),
      avoidObstacles: !exercise.commander,
    });
    this.placePin(target);
    const timer = exercise.commander ? exercise.commander.message : this.canOperate ? exercise.step.timer?.() : '';
    if (this.timer.textContent !== (timer || '')) this.timer.textContent = timer || '';
    this.timer.hidden = !timer;
  }

  updateGoal() {
    if (!this.exercise) return;
    this.goal.removeAttribute('data-hint-expanded');
    this.hintToggle.setAttribute('aria-expanded', 'false');
    this.hintToggle.textContent = '提示';
    const { step, stepIndex, steps } = this.exercise;
    this.progress.textContent = this.failed ? '角色已倒下' : step ? `${stepIndex + 1} / ${steps.length} · ${step.title}` : '本项训练完成';
    if (this.failed) this.hint.textContent = '选择「重试本项」回到练习起点。';
    else if (step) this.hint.textContent = step.hint || (this.touch.matches ? step.touch : step.keyboard);
    else if (this.required) this.hint.textContent = this.allComplete
      ? '五项训练均已完成。选择「进入战场」继续。' : '返回练习列表，继续完成其余训练。';
    else this.hint.textContent = `可在练习列表选择下一项，也可${this.exitButton.textContent}。`;
    if (this.commanderExercise) {
      this.hint.textContent += ' 镜头海拔保持不变；过高或过低时可手动调整。';
    }
    this.retry.textContent = step ? '重试本项' : '重练本项';
    this.commandPanels.toggleAttribute('data-text-command', Boolean(step?.prompt));
    if (step?.focus && step.focus !== this.commandFocus) {
      this.commandFocus = step.focus;
      this.commandPanels.querySelector(step.focus)?.scrollIntoView({ block: 'nearest' });
    }
  }

  setWaypoint(target) {
    this.ring.visible = Boolean(target);
    if (!target) return;
    const { point, radius, heightOffset = 0.8 } = target;
    const height = this.exercise.sim.elevationAt(point.x, point.y, point);
    this.ring.position.set(point.x, height + heightOffset, point.y);
    this.ring.scale.set(radius, radius, 1);
  }

  placePin(target) {
    this.pin.hidden = !target;
    if (!target) return;
    const camera = this.view.battleCamera.activeCamera;
    this.projected.copy(this.ring.position);
    this.projected.y += 15;
    this.cameraSpace.copy(this.projected).applyMatrix4(camera.matrixWorldInverse);
    this.projected.project(camera);
    const { x, y } = this.projected;
    const behind = this.cameraSpace.z >= 0;
    const edge = behind || Math.abs(x) > 0.88 || Math.abs(y) > 0.74;
    const left = behind ? this.cameraSpace.x < 0 : x < 0;
    const arrow = behind || Math.abs(x) > 0.88 ? (left ? '←' : '→') : y < 0 ? '↓' : '↑';
    this.pin.dataset.edge = String(edge);
    const label = edge ? `${arrow} ${target.label}` : target.label;
    if (this.pin.textContent !== label) this.pin.textContent = label;
    this.pin.style.left = `${behind ? left ? 18 : 82 : Math.max(18, Math.min(82, 50 + x * 50))}%`;
    this.pin.style.top = `${behind ? 50 : Math.max(32, Math.min(72, 50 - y * 50))}%`;
  }
}
