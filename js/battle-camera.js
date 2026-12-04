import { MathUtils, PerspectiveCamera, Vector3 } from '../lib/three/three.module.min.js';

const MOVEMENT_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
]);
const VIEW_DIRECTIONS = {
  forward: new Vector3(0, 0, -1),
  backward: new Vector3(0, 0, 1),
  left: new Vector3(-1, 0, 0),
  right: new Vector3(1, 0, 0),
};
const PAN_STEP_SECONDS = 0.15;
const PAN_HOLD_DELAY = 180;
const CHASE_PITCH = -0.22;
export const CHASE_PITCH_LIMIT = 0.58;
const CHASE_CLEARANCE = 2;
const UP = new Vector3(0, 1, 0);
const EDITABLE = 'input, select, textarea, [contenteditable]:not([contenteditable="false"])';
const DIALOG = '#lineup-modal:not(.hidden), #result:not(.hidden)';

export class BattleCamera {
  constructor(camera, controls, container, directionPad) {
    this.camera = camera;
    this.chaseCamera = new PerspectiveCamera(65, camera.aspect, 1, camera.far);
    this.chaseEye = new Vector3();
    this.chasePivot = new Vector3();
    this.chaseDirection = new Vector3();
    this.chaseProbe = new Vector3();
    this.chaseDistance = null;
    this.controls = controls;
    this.container = container;
    this.keys = new Set();
    this.panSteps = new Vector3();
    this.panPress = null;
    this.lastPosition = camera.position.clone();
    this.lastTarget = controls.target.clone();
    this.desired = new Vector3();
    this.delta = new Vector3();
    this.fitOnResize = true;
    this.followedUnitId = null;
    this.viewMode = 'free';
    this.observedDeaths = null;
    this.settingView = false;

    controls.addEventListener('change', () => {
      if (this.settingView) return;
      const moved = camera.position.distanceToSquared(this.lastPosition) > 0.0001;
      const panned = controls.target.distanceToSquared(this.lastTarget) > 0.0001;
      if (moved || panned) this.fitOnResize = false;
      if (panned) this.stopFollowing();
    });

    const doc = container.ownerDocument;
    const win = doc.defaultView;
    win.addEventListener('keydown', event => {
      if (!this.keyboardAvailable(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'Escape' && this.viewMode !== 'free') {
        if (this.onEscape?.()) {
          event.preventDefault();
          return;
        }
        if (this.isRespawnView) event.preventDefault();
        this.stopFollowing();
        return;
      }
      if (this.isChaseView || !MOVEMENT_KEYS.has(event.code)) return;
      event.preventDefault();
      if (event.repeat) return;
      this.cancelRespawnView();
      this.keys.add(event.code);
    });
    win.addEventListener('keyup', event => this.keys.delete(event.code));
    win.addEventListener('blur', () => this.clearInput());
    doc.addEventListener('visibilitychange', () => this.clearInput());

    if (directionPad) this.bindDirectionPad(directionPad);
  }

  inputAvailable() {
    const doc = this.container.ownerDocument;
    return !doc.hidden && !doc.defaultView.FXDEMO && !doc.querySelector(DIALOG);
  }

  keyboardAvailable(node) {
    return !node?.closest?.(EDITABLE) && this.inputAvailable();
  }

  bindDirectionPad(pad) {
    const doc = pad.ownerDocument;
    const cancel = event => {
      if (this.panPress?.id === event.pointerId) this.releasePan();
    };
    pad.addEventListener('pointercancel', cancel);
    pad.addEventListener('lostpointercapture', cancel);
    pad.addEventListener('contextmenu', event => event.preventDefault());

    for (const button of pad.querySelectorAll('[data-camera-pan]')) {
      const direction = VIEW_DIRECTIONS[button.dataset.cameraPan];
      button.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !event.isPrimary || this.panPress || this.isChaseView || !this.inputAvailable()) return;
        this.cancelRespawnView();
        button.setPointerCapture(event.pointerId);
        this.panPress = { button, direction, id: event.pointerId, startedAt: performance.now(), holding: false };
      });
      button.addEventListener('pointerup', event => {
        const press = this.panPress;
        if (press?.id !== event.pointerId) return;
        this.releasePan();
        if (!press.holding && this.inputAvailable() &&
          button.contains(doc.elementFromPoint(event.clientX, event.clientY))) {
          this.panSteps.add(direction);
        }
      });
      button.addEventListener('click', event => {
        // Pointer activation is handled above. Keep native keyboard and assistive clicks.
        if (event.detail !== 0 || this.isChaseView || !this.inputAvailable()) return;
        this.cancelRespawnView();
        this.panSteps.add(direction);
      });
    }
  }

  releasePan() {
    const press = this.panPress;
    this.panPress = null;
    if (press?.button.hasPointerCapture(press.id)) press.button.releasePointerCapture(press.id);
  }

  clearInput() {
    this.keys.clear();
    this.panSteps.set(0, 0, 0);
    this.releasePan();
  }

  readPanInput(dt) {
    this.delta.copy(this.panSteps).multiplyScalar(PAN_STEP_SECONDS);
    this.panSteps.set(0, 0, 0);
    const press = this.panPress;
    if (press) {
      const elapsed = (performance.now() - press.startedAt - PAN_HOLD_DELAY) / 1000;
      if (elapsed > 0) {
        press.holding = true;
        this.delta.addScaledVector(press.direction, Math.min(dt, elapsed));
      }
    } else if (!this.delta.lengthSq() && this.keys.size) {
      const forward = Number(this.keys.has('KeyW') || this.keys.has('ArrowUp'))
        - Number(this.keys.has('KeyS') || this.keys.has('ArrowDown'));
      const right = Number(this.keys.has('KeyD') || this.keys.has('ArrowRight'))
        - Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft'));
      this.delta.set(right, 0, -forward).setLength(dt);
    }
    if (!this.delta.lengthSq()) return;

    // Resolve camera-local input against the ground-plane heading on this frame.
    const heading = this.desired.copy(this.controls.target).sub(this.camera.position).setY(0).normalize();
    if (!heading.lengthSq()) heading.set(0, 0, -1);
    const forward = -this.delta.z;
    const right = this.delta.x;
    const dx = heading.x * forward - heading.z * right;
    const dz = heading.z * forward + heading.x * right;
    this.delta.set(dx, 0, dz);
  }

  rememberPose() {
    this.lastPosition.copy(this.camera.position);
    this.lastTarget.copy(this.controls.target);
  }

  setView(change) {
    this.settingView = true;
    const damping = this.controls.enableDamping;
    try {
      // Flush drag inertia before a deliberate jump to another viewpoint.
      this.controls.enableDamping = false;
      this.controls.update();
      change();
      this.controls.update();
    } finally {
      this.controls.enableDamping = damping;
      this.settingView = false;
      this.rememberPose();
    }
  }

  get isChaseView() { return this.viewMode === 'chase'; }

  get isRespawnView() { return this.viewMode === 'respawn'; }

  get activeCamera() { return this.isChaseView ? this.chaseCamera : this.camera; }

  selectUnit(id, mode) {
    this.chaseDistance = null;
    if (this.followedUnitId === id && this.viewMode === mode) return;
    this.followedUnitId = id;
    this.viewMode = mode;
    this.controls.enabled = !this.isChaseView;
    this.container.dispatchEvent(new CustomEvent('battle-camera-change', {
      detail: { followedUnitId: id, viewMode: mode },
    }));
  }

  stopFollowing(viewMode = 'free') {
    this.observedDeaths = null;
    this.selectUnit(null, viewMode);
  }

  cancelRespawnView() {
    if (this.isRespawnView) this.stopFollowing();
  }

  follow(unit, sim, mode = 'third-person') {
    this.clearInput();
    this.fitOnResize = false;
    this.wasDead = unit.dead;
    this.observedDeaths = mode === 'chase' ? unit.deaths : null;
    this.setView(() => {
      const offset = this.delta.copy(this.camera.position).sub(this.controls.target);
      offset.clampLength(this.controls.minDistance, 510);
      this.controls.target.set(unit.x, sim.elevationAt(unit.x, unit.y, unit) + 14, unit.y);
      this.camera.position.copy(this.controls.target).add(offset);
    });
    this.selectUnit(unit.id, mode);
  }

  toggleChaseView(sim) {
    const unit = this.followedUnitId === null ? null : sim.unitById(this.followedUnitId);
    if (!unit || unit.dead) return;
    this.follow(unit, sim, this.isChaseView ? 'third-person' : 'chase');
  }

  chaseUnit(sim, restoreOverview) {
    if (!this.isChaseView) return null;
    const unit = sim.unitById(this.followedUnitId);
    if (unit && !unit.dead && unit.deaths === this.observedDeaths) return unit;
    this.stopFollowing();
    restoreOverview();
    return null;
  }

  updateChasePose({ x, y, z, yaw, height, top }, pitch = 0, dt = 0, occlusion) {
    const eye = this.chaseEye.set(x, y, z);
    const lift = Math.max(3, top + 5 - y);
    const headroom = occlusion?.distance(eye, UP, lift + CHASE_CLEARANCE) ?? lift + CHASE_CLEARANCE;
    const pivot = this.chasePivot.copy(eye);
    pivot.y += Math.min(lift, Math.max(0, headroom - CHASE_CLEARANCE));

    const angle = CHASE_PITCH + MathUtils.clamp(pitch, -CHASE_PITCH_LIMIT, CHASE_PITCH_LIMIT);
    const horizontal = Math.cos(angle);
    const back = this.chaseDirection.set(-Math.sin(yaw) * horizontal, -Math.sin(angle), -Math.cos(yaw) * horizontal);
    const desired = Math.max(42, height * 2.4);
    let allowed = desired;
    if (occlusion) {
      for (const side of [0, -CHASE_CLEARANCE, CHASE_CLEARANCE]) {
        const origin = this.chaseProbe.copy(pivot);
        origin.x += Math.cos(yaw) * side;
        origin.z -= Math.sin(yaw) * side;
        const clear = occlusion.distance(origin, back, allowed + CHASE_CLEARANCE);
        allowed = Math.max(0.05, Math.min(allowed, clear - CHASE_CLEARANCE));
      }
    }
    this.chaseDistance = this.chaseDistance === null || allowed <= this.chaseDistance
      ? allowed : MathUtils.lerp(this.chaseDistance, allowed, 1 - Math.exp(-8 * dt));
    this.chaseCamera.position.copy(pivot).addScaledVector(back, this.chaseDistance);
    this.chaseCamera.lookAt(pivot);
  }

  update(dt, sim, width, depth, overviewScale = 1) {
    this.controls.update(dt);
    const doc = this.container.ownerDocument;
    if (doc.defaultView.FXDEMO) {
      this.rememberPose();
      return;
    }
    if (this.keys.size && doc.activeElement?.closest?.(EDITABLE)) this.keys.clear();
    if ((this.keys.size || this.panPress || this.panSteps.lengthSq()) && !this.inputAvailable()) {
      this.clearInput();
    }
    const target = this.controls.target;
    const position = this.camera.position;
    this.readPanInput(dt);
    if (this.delta.lengthSq()) {
      this.stopFollowing();
      this.fitOnResize = false;
      const speed = MathUtils.clamp(position.distanceTo(target) * 0.65, 210, 950 * overviewScale);
      this.delta.multiplyScalar(speed);
      target.add(this.delta);
      position.add(this.delta);
    }

    const unit = this.followedUnitId === null ? null : sim.unitById(this.followedUnitId);
    if (unit) {
      this.desired.set(unit.x, sim.elevationAt(unit.x, unit.y, unit) + 14, unit.y);
      const blend = this.wasDead && !unit.dead ? 1 : 1 - Math.exp(-12 * dt);
      this.desired.lerpVectors(target, this.desired, blend);
      this.wasDead = unit.dead;
    } else {
      if (this.followedUnitId !== null) this.stopFollowing();
      const x = MathUtils.clamp(target.x, 0, width);
      const z = MathUtils.clamp(target.z, 0, depth);
      const dy = x === this.lastTarget.x && z === this.lastTarget.z ? 0
        : sim.groundAt(x, z) - sim.groundAt(this.lastTarget.x, this.lastTarget.z);
      this.desired.set(x, target.y + dy, z);
    }
    this.delta.copy(this.desired).sub(target);
    position.add(this.delta);
    target.copy(this.desired);

    if (!this.fitOnResize && position.x >= 0 && position.x <= width && position.z >= 0 && position.z <= depth) {
      const minHeight = sim.groundAt(position.x, position.z) + 30;
      if (position.y < minHeight) {
        position.y = minHeight;
        this.camera.lookAt(target);
      }
    }
    this.rememberPose();
    return unit;
  }
}
