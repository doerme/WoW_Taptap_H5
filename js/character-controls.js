import { Box3, Ray, Vector3 } from '../lib/three/three.module.min.js';
import { unitModelHeight } from './unit-forms.js';
import { CHASE_PITCH_LIMIT } from './battle-camera.js';
import { touchStickOffset } from './touch-stick.js';

const DIRECTIONS = {
  KeyW: 'forward', KeyS: 'backward', KeyA: 'left', KeyD: 'right',
  ArrowUp: 'forward', ArrowDown: 'backward', ArrowLeft: 'left', ArrowRight: 'right',
};
const TARGET_LABELS = { ally: '友方', enemy: '敌方', either: '友方或敌方', self: '自身', direction: '朝向' };
const EDITABLE = 'input, select, textarea, [contenteditable]:not([contenteditable="false"])';
const NATIVE_KEYS = `${EDITABLE}, #training`;
const BLOCKING_PANEL = '#lineup-modal:not(.hidden), #result:not(.hidden), #battle-info[open]';
const TOUCH_DRAG_THRESHOLD = 8;
const TOUCH_TAP_LIMIT_MS = 450;
const MOUSE_AIM_SENSITIVITY = 0.006;
const TOUCH_YAW_SENSITIVITY = 0.0075;
const TOUCH_PITCH_SENSITIVITY = 0.0036;

function releasePointer(element, id) {
  if (element?.hasPointerCapture?.(id)) element.releasePointerCapture(id);
}

export class CharacterControls {
  constructor(view, state) {
    this.view = view;
    this.state = state;
    this.stage = view.container;
    this.canvas = view.renderer.domElement;
    this.doc = this.stage.ownerDocument;
    this.button = this.doc.querySelector('#character-control');
    this.panel = this.doc.querySelector('#character-panel');
    this.touch = this.doc.querySelector('#character-touch');
    this.stick = this.doc.querySelector('#character-stick');
    this.recenter = this.doc.querySelector('#character-recenter');
    this.skills = this.doc.querySelector('#character-skills');
    this.mountButton = this.doc.querySelector('#character-mount');
    this.quickTarget = this.doc.querySelector('#character-quick-target');
    this.moreButton = this.doc.querySelector('#character-more');
    this.morePanel = this.doc.querySelector('#character-more-panel');
    this.extraActions = this.doc.querySelector('#character-extra-actions');
    this.jumpButton = this.doc.querySelector('#character-jump');
    this.touchPlay = this.view.battleCamera.touchPlay;
    this.healthHud = this.doc.querySelector('#chase-hud');
    this.selfHud = this.doc.querySelector('#chase-self');
    this.flagStatus = this.doc.querySelector('#chase-flag-status');
    this.targetHud = this.doc.querySelector('#chase-target');
    this.keys = new Set();
    this.actionPointers = new Map();
    this.touchActivations = new WeakMap();
    this.target = null;
    this.entryUnit = null;
    this.entryControl = null;
    this.respawnFocus = null;
    this.entries = [];
    this.skillButtons = [];
    this.lastRefresh = -Infinity;
    this.ray = new Ray();
    this.box = new Box3();
    this.point = new Vector3();
    this.bind();
    this.refresh(true);
  }

  bind() {
    const win = this.doc.defaultView;
    this.button.addEventListener('click', () => this.toggle());
    this.doc.addEventListener('pointerdown', event => {
      if (!this.morePanel.hidden && !this.morePanel.contains(event.target) && !this.moreButton.contains(event.target)) {
        this.setMoreOpen(false);
      }
    }, { capture: true });
    win.addEventListener('keydown', event => {
      if (event.code !== 'Escape' || this.morePanel.hidden) return;
      event.preventDefault();
      this.setMoreOpen(false);
    }, { capture: true });
    this.bindActionButtons();
    this.bindStick();
    this.bindAim();
    this.stage.addEventListener('battle-camera-change', () => this.refresh(true));
    this.view.battleCamera.onEscape = () => this.release();
    win.addEventListener('keydown', event => this.onKeyDown(event));
    win.addEventListener('keyup', event => {
      if (this.keys.delete(event.code)) this.updateMovement();
    });
    win.addEventListener('blur', () => this.clearInput());
    this.doc.addEventListener('visibilitychange', () => this.clearInput());
    win.matchMedia('(orientation: portrait)').addEventListener('change', () => {
      this.clearInput();
      this.setMoreOpen(false);
    });
    this.touchPlay.addEventListener('change', () => {
      this.clearInput();
      this.setMoreOpen(false);
      this.layoutActions();
    });
    this.doc.addEventListener('focusin', event => {
      if (event.target.closest?.(EDITABLE)) this.clearInput();
    });
  }

  bindActionButtons() {
    const selector = '#character-panel :is([data-skill],[data-target],#character-jump,#character-mount,#character-more), #character-recenter';
    const activate = button => {
      if (button === this.recenter) {
        if (this.canInput()) this.sim.aimControl(this.sim.control.yaw, 0);
      } else if (button === this.moreButton) {
        if (this.canInput()) this.setMoreOpen(this.morePanel.hidden);
      } else if (button === this.mountButton) this.useMount();
      else if (button.id === 'character-jump') this.jump();
      else if (button.dataset.target) this.selectFromInput(button.dataset.target);
      else this.useSkill(Number(button.dataset.skill));
      if (this.morePanel.contains(button)) this.setMoreOpen(false);
    };
    this.doc.addEventListener('click', event => {
      const button = event.target.closest(selector);
      if (!button) return;
      const lastTouch = this.touchActivations.get(button);
      // A native click can follow the touch release. Keep keyboard and mouse clicks available.
      if (event.detail && event.pointerType !== 'mouse' && lastTouch !== undefined && performance.now() - lastTouch < 800) return;
      activate(button);
    });
    this.doc.addEventListener('pointerdown', event => {
      const button = event.target.closest(selector);
      if (event.pointerType !== 'touch' || !button || !this.canInput()) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      this.actionPointers.set(event.pointerId, button);
    });
    const finish = event => {
      const button = this.actionPointers.get(event.pointerId);
      if (!button) return;
      this.actionPointers.delete(event.pointerId);
      this.touchActivations.set(button, performance.now());
      if (event.type === 'pointerup' && button.contains(this.doc.elementFromPoint(event.clientX, event.clientY))) {
        activate(button);
      }
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.doc.addEventListener(type, finish);
  }

  bindStick() {
    const stick = this.stick;
    stick.addEventListener('pointerdown', event => {
      if (event.button !== 0 || this.steer || !this.canInput() || this.state().paused) return;
      event.preventDefault();
      stick.setPointerCapture(event.pointerId);
      const { left, top, width, height } = stick.getBoundingClientRect();
      this.steer = { id: event.pointerId, x: left + width / 2, y: top + height / 2, radius: width * 0.35 };
      stick.classList.add('engaged');
      this.updateStick(event);
    });
    stick.addEventListener('pointermove', event => {
      if (this.steer?.id === event.pointerId) this.updateStick(event);
    });
    const finish = event => {
      if (this.steer?.id !== event.pointerId) return;
      this.clearStick();
      this.updateMovement();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(type, finish);
  }

  updateStick(event) {
    const steer = this.steer;
    const offset = touchStickOffset(event.clientX - steer.x, event.clientY - steer.y, steer.radius);
    steer.forward = -offset.y;
    steer.right = offset.x;
    this.stick.style.setProperty('--stick-x', `${offset.thumbX}px`);
    this.stick.style.setProperty('--stick-y', `${offset.thumbY}px`);
    this.updateMovement();
  }

  clearStick() {
    if (!this.steer) return;
    const { id } = this.steer;
    this.steer = null;
    this.stick.classList.remove('engaged');
    this.stick.style.removeProperty('--stick-x');
    this.stick.style.removeProperty('--stick-y');
    releasePointer(this.stick, id);
  }

  bindAim() {
    this.canvas.addEventListener('pointerdown', event => {
      if (!this.canSelect() || this.drag) return;
      const touch = event.pointerType === 'touch';
      if (touch || this.actor && (event.button === 0 || event.button === 2)) {
        this.canvas.setPointerCapture(event.pointerId);
        this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0, touch,
          button: event.button, startedAt: event.timeStamp };
      } else if (event.button === 0) this.selectFromInput('aim', event);
    });
    this.canvas.addEventListener('pointermove', event => {
      const drag = this.drag;
      if (drag?.id !== event.pointerId) return;
      let dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      const distance = Math.hypot(dx, dy);
      if (drag.touch && !drag.distance) {
        if (distance < TOUCH_DRAG_THRESHOLD) return;
        const excess = (distance - TOUCH_DRAG_THRESHOLD) / distance;
        dx *= excess;
        dy *= excess;
      }
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.distance += distance;
      if (!this.canInput()) return;
      const { yaw, pitch } = this.sim.control;
      const yawSensitivity = drag.touch ? TOUCH_YAW_SENSITIVITY : MOUSE_AIM_SENSITIVITY;
      const pitchSensitivity = drag.touch ? TOUCH_PITCH_SENSITIVITY : MOUSE_AIM_SENSITIVITY;
      this.sim.aimControl((yaw - dx * yawSensitivity) % (Math.PI * 2),
        Math.max(-CHASE_PITCH_LIMIT, Math.min(CHASE_PITCH_LIMIT, pitch - dy * pitchSensitivity)));
    });
    this.canvas.addEventListener('pointerup', event => {
      const drag = this.drag;
      if (drag?.id !== event.pointerId) return;
      this.drag = null;
      if (drag.touch ? !drag.distance && event.timeStamp - drag.startedAt <= TOUCH_TAP_LIMIT_MS
        && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < TOUCH_DRAG_THRESHOLD
        : drag.button === 0 && drag.distance < 5) this.selectFromInput('aim', event);
    });
    const finish = event => {
      if (this.drag?.id === event.pointerId) this.drag = null;
    };
    this.canvas.addEventListener('pointercancel', finish);
    this.canvas.addEventListener('lostpointercapture', finish);
  }

  canInput() {
    return this.actor && this.canSelect();
  }

  canSelect() {
    return this.watched && !this.state().blocked && !this.doc.hidden && !this.doc.querySelector(BLOCKING_PANEL);
  }

  handleSpace(event) {
    const { sim, playing, paused } = this.state();
    if (!playing || !sim?.controlledUnit()) return false;
    if (this.canSelect() && !event.target.closest?.(NATIVE_KEYS) && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat && !paused) sim.queueControlJump();
    }
    return true;
  }

  jump() {
    if (this.canInput() && !this.state().paused) this.sim.queueControlJump();
  }

  onKeyDown(event) {
    if (event.defaultPrevented || !this.canSelect() || event.target.closest?.(NATIVE_KEYS)
        || event.code === 'Tab' && !this.morePanel.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
    const direction = DIRECTIONS[event.code];
    const target = { Tab: 'enemy', KeyQ: 'ally', KeyF: 'self' }[event.code];
    const number = /^(Digit|Numpad)([1-6])$/.exec(event.code);
    const skill = number && (number[1] === 'Digit' || number[2] === event.key) ? Number(number[2]) - 1 : -1;
    if (!target && (!this.actor || !direction && skill < 0)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (direction && !this.state().paused) {
      this.keys.add(event.code);
      this.updateMovement();
    } else if (target) this.selectFromInput(target);
    else if (skill >= 0) this.useSkill(skill);
  }

  updateMovement() {
    if (this.steer) {
      this.sim?.setControlInput(this.steer.forward, this.steer.right, true);
      return;
    }
    const active = new Set(Array.from(this.keys, key => DIRECTIONS[key]));
    this.sim?.setControlInput(Number(active.has('forward')) - Number(active.has('backward')),
      Number(active.has('right')) - Number(active.has('left')));
  }

  clearInput() {
    this.keys.clear();
    this.clearStick();
    const drag = this.drag;
    this.drag = null;
    if (drag) releasePointer(this.canvas, drag.id);
    for (const [id, button] of this.actionPointers) {
      this.actionPointers.delete(id);
      this.touchActivations.set(button, performance.now());
      releasePointer(button, id);
    }
    this.sim?.setControlInput(0, 0);
    const control = this.sim?.control;
    if (control) {
      control.request = null;
      control.jumpRequested = false;
    }
  }

  eligibleUnit({ sim, playing }) {
    if (!playing || !sim || !this.view.isChaseView || this.view.sim !== sim) return null;
    const unit = sim.unitById(this.view.followedUnitId);
    return unit && !unit.dead && unit.side === 'p' && !unit.npc ? unit : null;
  }

  toggle() {
    if (this.release()) return;
    const state = this.state();
    const unit = this.eligibleUnit(state);
    if (!unit) return;
    const rig = this.view.battleCamera;
    rig.activeCamera.getWorldDirection(this.point);
    const yaw = rig.chaseDistance === null
      ? this.view.figures.views.get(unit)?.state.yaw ?? Math.atan2(this.point.x, this.point.z)
      : Math.atan2(this.point.x, this.point.z);
    this.takeControl(state, unit, yaw);
  }

  enterBattle(unit) {
    this.view.followUnit(unit.id);
    const state = this.state();
    if (this.eligibleUnit(state) !== unit) return;
    this.entryUnit = unit;
    if (!this.takeControlAtSpawn(state, unit)) {
      this.entryUnit = null;
      return;
    }
    this.canvas.tabIndex = -1;
    this.canvas.focus({ preventScroll: true });
  }

  updateEntryRespawn() {
    const { battleCamera } = this.view;
    const waiting = battleCamera.isRespawnView;
    if (!waiting) {
      this.respawnFocus = null;
      // The simulation releases control on death, even if a later step already revived the unit.
      const control = this.entryControl;
      if (!control || control.unit.deaths === control.deaths
          || !battleCamera.isChaseView || battleCamera.followedUnitId !== control.unit.id) return;
    }

    const state = this.state();
    const { sim, playing } = state;
    const unit = this.entryUnit;
    if (!playing || !unit || sim !== this.sim || sim !== this.view.sim || sim.over || sim.unitById(unit.id) !== unit) {
      battleCamera.cancelRespawnView();
      this.respawnFocus = null;
      return;
    }

    if (!waiting) {
      this.clearInput();
      this.target = null;
    }
    if (!unit.dead) {
      this.respawnFocus = null;
      // A unit can start an AI action in the simulation step that revives it.
      sim.dismount(unit);
      sim.breakCast(null, unit, 'control');
      battleCamera.follow(unit, sim, 'chase');
      this.takeControlAtSpawn(state, unit);
      return;
    }

    const point = sim.spawnPoint(unit);
    const elevation = sim.elevationAt(point.x, point.y, point);
    const previous = this.respawnFocus;
    if (previous?.x === point.x && previous.y === point.y && previous.elevation === elevation) return;
    this.view.focusPoint(point.x, point.y, elevation, 1, 'respawn');
    this.respawnFocus = { x: point.x, y: point.y, elevation };
  }

  takeControlAtSpawn(state, unit) {
    const enemy = state.sim.spawnPoint({ side: 'e', dead: false });
    return this.takeControl(state, unit, Math.atan2(enemy.x - unit.x, enemy.y - unit.y));
  }

  takeControl({ sim }, unit, yaw) {
    const taken = sim.takeControl(unit.id, yaw);
    this.refresh(true);
    return taken;
  }

  release() {
    if (!this.sim?.control) return false;
    this.clearInput();
    this.sim.releaseControl();
    this.refresh(true);
    return true;
  }

  visibleCandidates(kind, pointer) {
    const { watched, sim } = this;
    const rig = this.view.battleCamera;
    if (rig.chaseDistance === null) return [];
    const camera = rig.activeCamera;
    const maxRange = Math.min(camera.far, this.view.scene.fog?.far ?? Infinity, kind === 'enemy' ? VISION_R : Infinity);
    this.ray.origin.copy(camera.position);
    if (pointer && kind === 'aim') {
      const rect = this.canvas.getBoundingClientRect();
      const x = (pointer.clientX - rect.left) / rect.width * 2 - 1;
      const y = 1 - (pointer.clientY - rect.top) / rect.height * 2;
      this.point.set(x, y, 0.5).unproject(camera);
      this.ray.direction.copy(this.point).sub(camera.position).normalize();
    } else camera.getWorldDirection(this.ray.direction);
    const shot = { origin: sim.mapPosition(watched), originX: watched.x, originY: watched.y, originHeight: rig.chaseEye.y };
    const candidates = [];
    for (const target of sim.units) {
      const distance = Math.hypot(target.x - watched.x, target.y - watched.y);
      if (target === watched || (kind === 'enemy' && target.side === watched.side)
          || (kind === 'ally' && target.side !== watched.side) || !sim.targetableForControl(watched, target)
          || distance > maxRange
          || !this.view.canSee(target) || !sim.projectileSight(shot, target)) continue;
      const floor = sim.elevationAt(target.x, target.y, target);
      const height = unitModelHeight(target, sim.t);
      if (kind === 'aim') {
        const width = Math.max(7, height / 4);
        this.box.min.set(target.x - width, floor, target.y - width);
        this.box.max.set(target.x + width, floor + height, target.y + width);
        if (!this.ray.intersectBox(this.box, this.point)) continue;
      } else {
        this.point.set(target.x, floor + height * 0.6, target.y);
        if (this.point.sub(camera.position).dot(this.ray.direction) <= 0) continue;
        this.point.add(camera.position).project(camera);
        if (Math.abs(this.point.x) > 1 || Math.abs(this.point.y) > 1 || this.point.z > 1) continue;
      }
      candidates.push({ target, distance: kind === 'aim' ? this.point.distanceTo(camera.position) : distance });
    }
    candidates.sort((a, b) => a.distance - b.distance || a.target.id - b.target.id);
    if (kind === 'aim' && candidates.length && this.view.cameraOcclusion) {
      const distance = candidates[0].distance;
      if (this.view.cameraOcclusion.distance(this.ray.origin, this.ray.direction, distance) < distance - 0.05) return [];
    }
    return candidates.map(candidate => candidate.target);
  }

  selectFromInput(kind, pointer) {
    if (!this.canSelect()) return;
    if (kind === 'self') this.target = this.watched;
    else {
      const candidates = this.visibleCandidates(kind, pointer);
      const index = kind === 'aim' || !candidates.length ? 0 : (candidates.indexOf(this.target) + 1) % candidates.length;
      this.target = candidates[index] || null;
    }
    this.targetDeaths = this.target?.deaths;
    this.refresh(true);
  }

  useSkill(index) {
    if (!this.canInput() || !this.entries[index]) return;
    if (this.state().paused) this.sim.control.message = '战斗已暂停';
    else this.sim.queueControlSkill(this.entries[index].id, this.target?.id);
    this.refresh(true);
  }

  useMount() {
    if (!this.canInput()) return;
    if (this.state().paused) this.sim.control.message = '战斗已暂停';
    else this.sim.queueControlMount();
    this.refresh(true);
  }

  refresh(force = false) {
    const state = this.state();
    if (state.sim !== this.sim) {
      this.clearInput();
      this.sim?.releaseControl();
      this.sim = state.sim;
      this.entryUnit = this.entryControl = this.respawnFocus = null;
    }
    const followed = this.view.isChaseView && this.view.sim === this.sim ? this.sim?.unitById(this.view.followedUnitId) : null;
    const watched = followed && !followed.dead ? followed : null;
    if (watched !== this.watched) {
      this.watched = watched;
      this.target = null;
      force = true;
    }
    const eligible = this.eligibleUnit(state);
    let actor = this.sim?.controlledUnit();
    if (actor && actor !== eligible) {
      this.clearInput();
      this.sim.releaseControl();
      actor = null;
    }
    this.entryControl = actor && actor === this.entryUnit ? this.sim.control : null;
    if (actor !== this.actor) {
      const restoreFocus = !actor && (this.panel.contains(this.doc.activeElement) || this.touch.contains(this.doc.activeElement)
        || !eligible && this.doc.activeElement === this.button);
      this.clearInput();
      this.setMoreOpen(false);
      this.actor = actor;
      this.entries = actor ? this.sim.controlSkills(actor) : [];
      this.mountSkills();
      if (restoreFocus) (eligible ? this.button : this.doc.querySelector('#camera-overview')).focus();
      force = true;
    }
    if (this.target && (this.target.deaths !== this.targetDeaths || !this.sim.targetableForControl(watched, this.target)
        || this.sim.unitById(this.target.id) !== this.target)) {
      this.target = null;
      force = true;
    }
    this.view.controlTarget = this.target;
    if (!force && performance.now() - this.lastRefresh < 90) return;
    this.lastRefresh = performance.now();
    this.button.hidden = !eligible;
    this.button.textContent = actor ? '交还 AI' : '控制角色';
    this.button.setAttribute('aria-pressed', String(Boolean(actor)));
    this.panel.hidden = !actor;
    this.touch.hidden = !actor;
    this.stage.closest?.('.wrap')?.toggleAttribute('data-controlled', Boolean(actor));
    this.healthHud.hidden = !watched;
    this.flagStatus.hidden = !watched || this.view.mode?.id !== 'canyon' || !this.sim.carriesObjective(watched);
    this.stage.classList.toggle('character-targeting', Boolean(watched));
    this.stage.classList.toggle('character-active', Boolean(actor));
    this.doc.querySelector('#chase-viewhint').parentElement.classList.toggle('character-hidden-hint', Boolean(actor));
    this.updateHealth(this.selfHud, watched, false);
    this.updateHealth(this.targetHud, this.target, Boolean(this.target && this.target.side !== watched.side));
    if (actor) this.refreshPanel(state.paused);
  }

  mountSkills() {
    this.skillButtons = this.entries.map(({ skill, target }, index) => {
      const button = this.doc.createElement('button');
      button.type = 'button';
      button.dataset.skill = index;
      button.setAttribute('aria-label', skill.name);
      button.setAttribute('aria-keyshortcuts', String(index + 1));
      const castSec = skill.cast ? Math.round(skill.cast * (typeof CAST_PACE === 'number' ? CAST_PACE : 1) * 10) / 10 : 0;
      const timing = castSec ? `${castSec} 秒${skill.channel ? '引导' : '施法'}` : '瞬发';
      button.title = [TARGET_LABELS[target], timing, skill.desc].filter(Boolean).join(' · ');
      const key = this.doc.createElement('kbd');
      key.textContent = index + 1;
      const name = this.doc.createElement('span');
      name.className = 'character-skill-name';
      name.textContent = skill.name;
      const status = this.doc.createElement('small');
      status.id = 'character-skill-status-' + index;
      button.setAttribute('aria-describedby', status.id);
      button.append(key, name, status);
      return button;
    });
    this.layoutActions();
  }

  layoutActions() {
    if (!this.touchPlay.matches) {
      this.skills.replaceChildren(...this.skillButtons);
      this.jumpButton.before(this.mountButton);
      this.extraActions.replaceChildren();
      return;
    }

    const find = slot => this.skillButtons[this.entries.findIndex(entry => entry.slot === slot)];
    const heal = find('heal');
    const attacks = this.skillButtons.filter((button, index) => this.entries[index].slot === 'attacks');
    const utility = find('mobility') ?? find('interrupt') ?? find('tactical');
    const preferred = heal ? [heal, attacks[0], utility] : [attacks[0], attacks[1], utility];
    const quick = [...new Set([...preferred, ...this.skillButtons].filter(Boolean))].slice(0, 3);
    this.quickTarget.dataset.target = heal ? 'ally' : 'enemy';
    this.quickTarget.textContent = heal ? '友方' : '敌方';
    for (const button of this.morePanel.querySelectorAll('[data-target]')) {
      button.hidden = button.dataset.target === this.quickTarget.dataset.target;
    }
    this.skills.replaceChildren(...quick);
    this.extraActions.replaceChildren(...this.skillButtons.filter(button => !quick.includes(button)), this.mountButton);
  }

  setMoreOpen(open) {
    if (this.morePanel.hidden === !open) return;
    const restoreFocus = !open && this.morePanel.contains(this.doc.activeElement);
    this.morePanel.hidden = !open;
    this.moreButton.setAttribute('aria-expanded', String(open));
    if (restoreFocus) this.moreButton.focus({ preventScroll: true });
  }

  refreshPanel(paused) {
    const { sim, actor } = this;
    const resource = CLASSES[actor.cls].skills.resource?.name;
    this.setText('#character-status', resource ? resource + ' ' + Math.floor(actor.rage) + '/' + actor.rageMax : '');
    const { message } = sim.control;
    const overhead = (actor.castKind && actor.castDur > 0) || message === CONTROL_RANGE_MESSAGE;
    this.setText('#character-message', paused ? '战斗已暂停' : overhead ? '' : message);
    const mounting = actor.mountCastUntil > sim.t;
    this.setText('#character-mount-name', mounting ? '取消召唤' : actor.mounted ? '下马' : '召唤坐骑');
    this.mountButton.classList.toggle('mount-active', mounting || actor.mounted);
    for (const [index, button] of this.skillButtons.entries()) {
      const entry = this.entries[index];
      const cooldown = sim.controlCooldown(actor, entry);
      const cost = entry.skill.cost;
      const cooldownText = cooldown > 0.05 ? cooldown.toFixed(1) : '';
      const status = [TARGET_LABELS[entry.target], cost ? '耗 ' + cost : '', cooldownText ? cooldownText + ' 秒' : '']
        .filter(Boolean).join(' · ');
      const label = button.lastElementChild;
      if (label.textContent !== status) label.textContent = status;
      if (button.dataset.cooldown !== cooldownText) button.dataset.cooldown = cooldownText;
      button.classList.toggle('on-cooldown', Boolean(cooldownText));
    }
  }

  updateHealth(card, unit, hostile) {
    card.hidden = !unit;
    if (!unit) return;
    card.dataset.hostile = String(hostile);
    const name = card.querySelector('strong');
    const value = card.querySelector('span');
    const meter = card.querySelector('meter');
    const label = unit.npcName || CLASSES[unit.cls]?.name || '单位';
    const hp = Math.ceil(Math.max(0, unit.hp));
    const maxHp = Math.ceil(unit.maxHp);
    const fraction = unit.maxHp ? Math.max(0, Math.min(1, unit.hp / unit.maxHp)) : 0;
    if (name.textContent !== label) name.textContent = label;
    const health = hp + '/' + maxHp;
    if (value.textContent !== health) value.textContent = health;
    if (meter.value !== fraction) meter.value = fraction;
  }

  setText(selector, text) {
    const element = this.panel.querySelector(selector);
    if (element.textContent !== text) element.textContent = text;
  }
}
