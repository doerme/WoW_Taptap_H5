import { MathUtils, MOUSE, PerspectiveCamera, TOUCH, Vector3 } from '../lib/three/three.module.min.js';

export const TOUCH_PLAY_MEDIA = '(pointer: coarse), (any-pointer: coarse) and (max-width: 860px)';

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
const ROTATION_STEP = MathUtils.degToRad(15);
const ROTATION_PER_PIXEL = MathUtils.degToRad(0.75);
const ROTATION_DRAG_THRESHOLD = 8;
const ROTATION_TAP_LIMIT = 450;
const EDGE_PAN_WIDTH = 16;
const IDLE_FOLLOW_DELAY = 6000;
const FOLLOW_SEARCH_INTERVAL = 250;
const TACTICAL_DISTANCE = 780;
const TACTICAL_PITCH = MathUtils.degToRad(55);
const STARTING_DISTANCE = 340;
const STARTING_LOOK_AHEAD = 36;
const FOLLOW_PITCH = MathUtils.degToRad(44);
const FOLLOW_CLEARANCE_PITCHES = [55, 65, 75].map(MathUtils.degToRad);
const CHASE_PITCH = -0.22;
export const CHASE_PITCH_LIMIT = 0.58;
const CHASE_CLEARANCE = 2;
const CHASE_NEAR = 1;
const EYE_NEAR = 0.18;
const RECOVERY_DELAY = 0.15;
const CLEARANCE_FRACTIONS = [1, 0.65, 0.3, 0];
const TACTICAL_CLEARANCE_PITCHES = [55, 65, 75, 85].map(MathUtils.degToRad);
const UP = new Vector3(0, 1, 0);
const EDITABLE = 'input, select, textarea, [contenteditable]:not([contenteditable="false"])';
const DIALOG = '#lineup-modal:not(.hidden), #result:not(.hidden), #battle-info[open], #training[data-screen="menu"]:not([hidden])';

function rearOffset(vector, yaw, pitch, distance) {
  const horizontal = Math.cos(pitch) * distance;
  return vector.set(-Math.sin(yaw) * horizontal, Math.sin(pitch) * distance, -Math.cos(yaw) * horizontal);
}

export class BattleCamera {
  constructor(camera, controls, container, directionPad) {
    this.camera = camera;
    this.chaseCamera = new PerspectiveCamera(65, camera.aspect, CHASE_NEAR, camera.far);
    this.chaseEye = new Vector3();
    this.chasePivot = new Vector3();
    this.chaseDirection = new Vector3();
    this.chaseForward = new Vector3();
    this.chaseAnchor = new Vector3();
    this.chaseFloor = new Vector3();
    this.chaseOrigin = new Vector3();
    this.chaseProbe = new Vector3();
    this.chaseCandidate = new Vector3();
    this.chasePreviousPivot = new Vector3();
    this.chaseDistance = null;
    this.chaseAtEye = false;
    this.chaseShoulder = 1;
    this.chaseRecovery = null;
    this.safeCamera = new PerspectiveCamera();
    this.safeTarget = new Vector3();
    this.safeTacticalView = false;
    this.tacticalJump = true;
    this.tacticalBlocked = false;
    this.tacticalOffset = new Vector3();
    this.tacticalDirection = new Vector3();
    this.tacticalCandidate = new Vector3();
    this.tacticalAnchor = new Vector3();
    this.tacticalExterior = new Vector3();
    this.controls = controls;
    this.container = container;
    this.keys = new Set();
    this.panSteps = new Vector3();
    this.panPress = null;
    this.rotationPress = null;
    this.lastPosition = camera.position.clone();
    this.lastTarget = controls.target.clone();
    this.desired = new Vector3();
    this.delta = new Vector3();
    this.fitOnResize = true;
    this.followedUnitId = null;
    this.viewMode = 'free';
    this.observedDeaths = null;
    this.settingView = false;
    this.edgePointer = null;
    this.orbitGesture = false;
    this.tacticalView = true;
    this.idleSince = null;
    this.nextFollowSearch = 0;
    this.autoFollowPose = null;
    this.followEye = new Vector3();
    this.followSubject = new Vector3();
    const doc = container.ownerDocument;
    const win = doc.defaultView;
    this.touchPlay = win.matchMedia?.(TOUCH_PLAY_MEDIA);
    this.setControlBindings();
    this.touchPlay?.addEventListener('change', () => {
      this.clearInput();
      this.setControlBindings();
    });

    controls.addEventListener('change', () => {
      if (this.settingView) return;
      const moved = camera.position.distanceToSquared(this.lastPosition) > 0.0001;
      const panned = controls.target.distanceToSquared(this.lastTarget) > 0.0001;
      if (moved || panned) this.fitOnResize = false;
      if (panned) this.stopFollowing();
      else if (moved) this.noteManualInput();
    });
    controls.addEventListener('start', () => {
      if (!this.inputAvailable()) return;
      this.orbitGesture = true;
      this.noteManualInput();
    });
    controls.addEventListener('end', () => {
      if (this.orbitGesture) this.idleSince = null;
      this.orbitGesture = false;
    });

    win.addEventListener('keydown', event => {
      if (event.defaultPrevented || !this.keyboardAvailable(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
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
      this.noteManualInput();
      this.keys.add(event.code);
    });
    win.addEventListener('keyup', event => {
      if (this.keys.delete(event.code)) this.idleSince = null;
    });
    win.addEventListener('blur', () => this.clearInput());
    doc.addEventListener('visibilitychange', () => this.clearInput());

    if (directionPad) this.bindDirectionPad(directionPad);
    if (controls.domElement) this.bindEdgePan(controls.domElement);
  }

  inputAvailable() {
    const doc = this.container.ownerDocument;
    return !doc.hidden && !doc.defaultView.FXDEMO && !doc.querySelector(DIALOG);
  }

  keyboardAvailable(node) {
    return !node?.closest?.(EDITABLE) && this.inputAvailable();
  }

  setControlBindings() {
    const free = this.usesTacticalControls;
    this.controls.enableDamping = !free;
    this.controls.mouseButtons = {
      LEFT: MOUSE.ROTATE,
      MIDDLE: free ? MOUSE.PAN : MOUSE.DOLLY,
      RIGHT: MOUSE.PAN,
    };
    this.controls.touches = { ONE: this.touchPlay?.matches ? TOUCH.PAN : TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
  }

  bindEdgePan(canvas) {
    const track = event => {
      this.edgePointer = event.pointerType === 'mouse' && event.buttons === 0 && this.inputAvailable()
        ? { x: event.clientX, y: event.clientY } : null;
    };
    const clear = () => { this.edgePointer = null; };
    for (const type of ['pointerenter', 'pointermove']) canvas.addEventListener(type, track);
    for (const type of ['pointerdown', 'pointerleave', 'pointercancel']) canvas.addEventListener(type, clear);
  }

  readEdgePan(dt) {
    const pointer = this.edgePointer;
    if (!pointer || !this.usesTacticalControls) return;
    const canvas = this.controls.domElement;
    const { x, y } = pointer;
    if (canvas.ownerDocument.elementFromPoint(x, y) !== canvas) {
      this.edgePointer = null;
      return;
    }
    const { left, right, top, bottom } = canvas.getBoundingClientRect();
    const horizontal = Number(x >= right - EDGE_PAN_WIDTH) - Number(x <= left + EDGE_PAN_WIDTH);
    const vertical = Number(y >= bottom - EDGE_PAN_WIDTH) - Number(y <= top + EDGE_PAN_WIDTH);
    this.delta.set(horizontal, 0, vertical).setLength(dt);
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
        this.noteManualInput();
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
        this.noteManualInput();
        this.panSteps.add(direction);
      });
    }
  }

  releasePan() {
    const press = this.panPress;
    this.panPress = null;
    if (press) this.idleSince = null;
    if (press?.button.hasPointerCapture(press.id)) press.button.releasePointerCapture(press.id);
  }

  bindRotationPad(pad) {
    const doc = pad.ownerDocument;
    const available = () => !pad.hidden && !this.isChaseView && this.inputAvailable();
    const move = event => {
      const press = this.rotationPress;
      if (!press || press.id !== event.pointerId) return;
      if (!available()) {
        this.releaseRotation();
        return;
      }
      const dx = event.clientX - press.startX;
      if (!press.dragging) {
        if (Math.hypot(dx, event.clientY - press.startY) >= ROTATION_DRAG_THRESHOLD) press.moved = true;
        if (Math.abs(dx) <= ROTATION_DRAG_THRESHOLD) return;
        press.dragging = true;
        press.lastX = press.startX + Math.sign(dx) * ROTATION_DRAG_THRESHOLD;
      }
      this.rotateTactical((event.clientX - press.lastX) * ROTATION_PER_PIXEL);
      press.lastX = event.clientX;
    };
    const cancel = event => {
      if (this.rotationPress?.id === event.pointerId) this.releaseRotation();
    };
    pad.addEventListener('pointermove', move);
    pad.addEventListener('pointercancel', cancel);
    pad.addEventListener('lostpointercapture', cancel);
    doc.defaultView.matchMedia?.('(orientation: portrait)')?.addEventListener('change', () => this.releaseRotation());

    for (const button of pad.querySelectorAll('[data-camera-rotate]')) {
      const step = Number(button.dataset.cameraRotate) * ROTATION_STEP;
      button.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !event.isPrimary || this.rotationPress || !available()) return;
        this.cancelRespawnView();
        this.noteManualInput();
        button.setPointerCapture(event.pointerId);
        this.rotationPress = { button, id: event.pointerId, startX: event.clientX, startY: event.clientY,
          startedAt: performance.now(), dragging: false, moved: false };
      });
      button.addEventListener('pointerup', event => {
        move(event);
        const press = this.rotationPress;
        if (!press || press.id !== event.pointerId) return;
        this.releaseRotation();
        if (!press.moved && performance.now() - press.startedAt <= ROTATION_TAP_LIMIT
          && button.contains(doc.elementFromPoint(event.clientX, event.clientY))) this.rotateTactical(step);
      });
      button.addEventListener('click', event => {
        // Pointer release owns taps. Native keyboard and assistive clicks still take one step.
        if (event.detail === 0 && !event.pointerType && available()) this.rotateTactical(step);
      });
    }
  }

  releaseRotation() {
    const press = this.rotationPress;
    this.rotationPress = null;
    if (press?.button.hasPointerCapture(press.id)) press.button.releasePointerCapture(press.id);
  }

  clearInput() {
    this.keys.clear();
    this.panSteps.set(0, 0, 0);
    this.edgePointer = null;
    this.orbitGesture = false;
    this.noteManualInput();
    this.releasePan();
    this.releaseRotation();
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
    } else if (!this.delta.lengthSq()) {
      this.readEdgePan(dt);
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
    this.tacticalJump = true;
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

  get isAutoFollowView() { return this.viewMode === 'auto-follow'; }

  get usesTacticalControls() { return this.viewMode === 'free' || this.isAutoFollowView; }

  get activeCamera() {
    return this.isChaseView ? this.chaseCamera : this.safeTacticalView ? this.safeCamera : this.camera;
  }

  get activeTarget() { return this.safeTacticalView ? this.safeTarget : this.controls.target; }

  resetOcclusion() {
    this.safeTacticalView = false;
    this.tacticalJump = true;
    this.tacticalBlocked = false;
    this.chaseDistance = this.chaseRecovery = null;
    this.chaseAtEye = false;
  }

  selectUnit(id, mode) {
    if (this.followedUnitId === id && this.viewMode === mode) return;
    this.releaseRotation();
    const usedTacticalControls = this.usesTacticalControls;
    if (this.isChaseView || mode === 'chase') this.resetOcclusion();
    this.followedUnitId = id;
    this.viewMode = mode;
    if (!this.isAutoFollowView) this.autoFollowPose = null;
    if (!usedTacticalControls || !this.usesTacticalControls) this.edgePointer = null;
    this.controls.enabled = !this.isChaseView;
    this.setControlBindings();
    this.container.dispatchEvent(new CustomEvent('battle-camera-change', {
      detail: { followedUnitId: id, viewMode: mode },
    }));
  }

  stopFollowing(viewMode = 'free') {
    this.idleSince = null;
    this.observedDeaths = null;
    this.selectUnit(null, viewMode);
  }

  cancelRespawnView() {
    if (this.isRespawnView) this.stopFollowing();
  }

  noteManualInput() {
    this.idleSince = null;
    if (this.isAutoFollowView) this.stopFollowing();
  }

  setTacticalView(enabled) {
    this.tacticalView = enabled;
    this.noteManualInput();
  }

  rotateTactical(angle) {
    if (!angle || !Number.isFinite(angle) || this.isChaseView || !this.inputAvailable()) return;
    this.cancelRespawnView();
    this.noteManualInput();
    this.fitOnResize = false;
    const { target } = this.controls;
    // Leave explicit view jumps to setView so the rendered orbit is swept for obstacles.
    this.camera.position.sub(target).applyAxisAngle(UP, angle).add(target);
    this.camera.lookAt(target);
    this.rememberPose();
  }

  centerOn(sim, x, z, { elevation, startingView = false, startingYaw = Math.PI, startingPitch = 44 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const useDefaultPose = startingView || this.fitOnResize || !this.tacticalView || !this.usesTacticalControls;
    if (startingView) {
      x += Math.sin(startingYaw) * STARTING_LOOK_AHEAD;
      z += Math.cos(startingYaw) * STARTING_LOOK_AHEAD;
    }
    x = MathUtils.clamp(x, 0, sim.field.w);
    z = MathUtils.clamp(z, 0, sim.field.h);
    this.clearInput();
    this.stopFollowing();
    this.setTacticalView(true);
    this.fitOnResize = false;
    this.setView(() => {
      const { target } = this.controls;
      const { position } = this.camera;
      if (startingView) {
        rearOffset(position, startingYaw, MathUtils.degToRad(startingPitch), STARTING_DISTANCE);
      } else if (useDefaultPose) {
        position.set(0, Math.sin(TACTICAL_PITCH) * TACTICAL_DISTANCE, Math.cos(TACTICAL_PITCH) * TACTICAL_DISTANCE);
      } else {
        position.sub(target);
      }
      target.set(x, Number.isFinite(elevation) ? elevation : sim.groundAt(x, z), z);
      position.add(target);
    });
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

  updateChasePose({ x, y, z, yaw, height, top, floor }, pitch = 0, dt = 0, occlusion) {
    const eye = this.chaseEye.set(x, y, z);
    const anchor = this.findChaseAnchor(eye, floor, occlusion);
    const lift = Math.max(3, top + 5 - y);
    const headroom = occlusion?.distance(anchor, UP, lift + CHASE_CLEARANCE) ?? lift + CHASE_CLEARANCE;
    const pivot = this.chasePivot.copy(anchor);
    pivot.y += Math.min(lift, Math.max(0, headroom - CHASE_CLEARANCE));

    const angle = CHASE_PITCH + MathUtils.clamp(pitch, -CHASE_PITCH_LIMIT, CHASE_PITCH_LIMIT);
    const horizontal = Math.cos(angle);
    const back = this.chaseDirection.set(-Math.sin(yaw) * horizontal, -Math.sin(angle), -Math.cos(yaw) * horizontal);
    const forward = this.chaseForward.copy(back).negate();
    const desired = Math.max(42, height * 2.4);
    const minimum = Math.max(7, height * 0.42);
    const candidate = this.chaseCandidate;
    const origin = this.chaseOrigin.copy(pivot);
    const camera = this.chaseCamera;
    let distance = this.findChaseDistance(origin, desired, minimum, occlusion);
    let atEye = false;
    if (distance === null) {
      const shift = Math.max(5, height * 0.32);
      for (const side of [this.chaseShoulder, -this.chaseShoulder]) {
        origin.copy(pivot);
        origin.x += Math.cos(yaw) * side * shift;
        origin.z -= Math.sin(yaw) * side * shift;
        if (!occlusion.segmentClear(pivot, origin)) continue;
        distance = this.findChaseDistance(origin, desired * 0.72, minimum, occlusion);
        if (distance === null) continue;
        this.chaseShoulder = side;
        break;
      }
    }
    const hasPrevious = this.chaseDistance !== null && this.chasePreviousPivot.distanceToSquared(pivot) < desired ** 2;
    // A gate that just closed may invalidate the previous position. Recover locally in that case.
    const sweep = hasPrevious && occlusion && !occlusion.containsSolid(camera.position);
    const clearMotion = distance !== null && (!sweep || occlusion.segmentClear(camera.position, candidate));
    const open = distance === desired;
    if (!open) this.chaseRecovery = 0;
    else if (this.chaseRecovery !== null) this.chaseRecovery += dt;

    if (distance === null) {
      atEye = true;
      this.chaseRecovery = 0;
      this.placeChaseEye(yaw, occlusion, hasPrevious);
    } else if (hasPrevious && open && this.chaseRecovery !== null) {
      // Keep the short/shoulder/eye pose briefly, then validate each interpolated step.
      const held = this.chaseProbe.copy(camera.position).sub(this.chasePreviousPivot).add(pivot);
      const blend = this.chaseRecovery < RECOVERY_DELAY ? 0 : 1 - Math.exp(-8 * dt);
      held.lerp(candidate, blend);
      const heldAtEye = this.chaseAtEye && held.distanceTo(pivot) < minimum;
      if ((!occlusion || occlusion.segmentClear(pivot, held)
        && occlusion.poseClear(held, forward, camera, heldAtEye ? EYE_NEAR : CHASE_NEAR))
        && (!sweep || occlusion.segmentClear(camera.position, held))) {
        atEye = heldAtEye;
        if (held.distanceToSquared(candidate) > 1e-8) candidate.copy(held);
        else this.chaseRecovery = null;
      }
    } else if (hasPrevious && open && clearMotion && this.chaseDistance < desired) {
      const closer = this.chaseProbe.copy(pivot).addScaledVector(back,
        MathUtils.lerp(this.chaseDistance, desired, 1 - Math.exp(-8 * dt)));
      if (!occlusion || occlusion.poseClear(closer, forward, camera, CHASE_NEAR)
        && (!sweep || occlusion.segmentClear(camera.position, closer))) candidate.copy(closer);
    }

    const near = atEye ? EYE_NEAR : CHASE_NEAR;
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    this.chaseDistance = atEye ? 0 : candidate.distanceTo(origin);
    this.chaseAtEye = atEye;
    this.chasePreviousPivot.copy(pivot);
    camera.position.copy(candidate);
    camera.lookAt(this.chaseProbe.copy(candidate).add(forward));
  }

  findChaseAnchor(eye, floor, occlusion) {
    const base = this.chaseFloor.copy(eye);
    const anchor = this.chaseAnchor.copy(eye);
    if (!occlusion || !Number.isFinite(floor) || floor + CHASE_CLEARANCE >= eye.y) return anchor;
    base.y = floor + CHASE_CLEARANCE;
    // The simulation floor may run through a rendered foundation or stair tread.
    // Leave that solid before looking for a ceiling above the walkable layer.
    for (let sample = 0; sample < 4 && occlusion.containsSolid(base); sample++) {
      const limit = eye.y - base.y + CHASE_CLEARANCE;
      if (limit <= 0) break;
      const exit = occlusion.distance(base, UP, limit, 0.01);
      if (exit >= limit) break;
      base.y += exit + 0.35;
    }
    // Open terrain meshes can also sit slightly above the simulation floor at a portal seam.
    const surface = occlusion.distance(base, UP, CHASE_CLEARANCE, 0.01);
    if (surface < CHASE_CLEARANCE) base.y += surface + 0.35;
    const rise = Math.max(0, eye.y - base.y);
    const room = occlusion.distance(base, UP, rise + CHASE_CLEARANCE, 0.01);
    anchor.y = base.y + Math.min(rise, Math.max(0, room - CHASE_CLEARANCE));
    return anchor;
  }

  placeChaseEye(yaw, occlusion, hasPrevious) {
    const { chaseAnchor: anchor, chaseFloor: base, chaseCandidate: candidate, chaseCamera: camera } = this;
    const embedded = occlusion.containsSolid(anchor);
    const clear = () => (embedded || occlusion.segmentClear(anchor, candidate, 0.01))
      && occlusion.poseClear(candidate, this.chaseForward, camera, EYE_NEAR);
    candidate.copy(anchor);
    if (clear()) return;
    for (const y of [MathUtils.lerp(anchor.y, base.y, 0.5), base.y, this.chasePivot.y]) {
      candidate.y = y;
      if (clear()) return;
    }
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    for (const distance of [1.25, 3, 6, 10]) {
      for (const [back, side] of [[distance, 0], [0, distance], [0, -distance]]) {
        candidate.set(anchor.x - sin * back + cos * side, anchor.y, anchor.z - cos * back - sin * side);
        if (clear()) return;
      }
    }
    candidate.copy(camera.position);
    if (hasPrevious && candidate.distanceToSquared(anchor) <= 100 && clear()) return;
    candidate.copy(anchor);
  }

  findChaseDistance(origin, desired, minimum, occlusion) {
    const clearance = occlusion?.distance(origin, this.chaseDirection, desired + CHASE_CLEARANCE)
      ?? desired + CHASE_CLEARANCE;
    const allowance = Math.min(desired, clearance - CHASE_CLEARANCE);
    if (allowance < minimum) return null;
    for (const ratio of CLEARANCE_FRACTIONS) {
      const distance = ratio === 1 ? allowance : MathUtils.lerp(minimum, allowance, ratio);
      this.chaseCandidate.copy(origin).addScaledVector(this.chaseDirection, distance);
      if (!occlusion || occlusion.poseClear(this.chaseCandidate, this.chaseForward, this.chaseCamera, CHASE_NEAR)) return distance;
    }
    return null;
  }

  keepAboveGround(sim, width, depth) {
    const { position } = this.camera;
    if (position.x < 0 || position.x > width || position.z < 0 || position.z > depth) return;
    const minHeight = sim.groundAt(position.x, position.z) + 30;
    if (position.y < minHeight) {
      position.y = minHeight;
      this.camera.lookAt(this.controls.target);
    }
  }

  tacticalPoseClear(position, target, occlusion, sim, allowBelowTerrain, previous, checkFocus = true) {
    if (!allowBelowTerrain && position.x >= 0 && position.x <= sim.field.w && position.z >= 0 && position.z <= sim.field.h
      && position.y < sim.groundAt(position.x, position.z) + 30) return false;
    const forward = this.tacticalDirection.subVectors(target, position);
    const distance = forward.length();
    if (distance < this.camera.near * 2) return false;
    forward.divideScalar(distance);
    if (previous && !occlusion.segmentClear(previous, position)) return false;
    if (checkFocus) {
      // The focus can sit exactly on a floor or terrain surface.
      const anchor = this.tacticalAnchor.copy(target).addScaledVector(forward, -2);
      if (!occlusion.segmentClear(anchor, position)) return false;
    } else {
      const clearance = Math.min(distance, this.camera.near * 8);
      if (occlusion.distance(position, forward, clearance) < clearance) return false;
    }
    return occlusion.poseClear(position, forward, this.camera);
  }

  useTacticalPose(position, target) {
    const { safeCamera, camera } = this;
    safeCamera.position.copy(position);
    safeCamera.fov = camera.fov;
    safeCamera.aspect = camera.aspect;
    safeCamera.zoom = camera.zoom;
    safeCamera.near = camera.near;
    safeCamera.far = camera.far;
    safeCamera.projectionMatrix.copy(camera.projectionMatrix);
    safeCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    safeCamera.lookAt(target);
    safeCamera.updateMatrixWorld();
    this.safeTarget.copy(target);
    this.safeTacticalView = true;
  }

  resolveTacticalPose(dt, sim, occlusion, { allowBelowTerrain, framedFocus, allowOccludedFocus, restoreOverview }) {
    const { position } = this.camera;
    const { target } = this.controls;
    const last = this.safeTacticalView ? this.safeCamera.position : null;
    const previous = last && !this.tacticalJump && !occlusion.containsSolid(last) ? last : null;
    this.tacticalJump = false;
    const clear = (point, focus = target, checkFocus = !allowOccludedFocus, from = previous) =>
      this.tacticalPoseClear(point, focus, occlusion, sim, allowBelowTerrain, from, checkFocus);

    if (clear(position) || (framedFocus && clear(position, target, false))) {
      const transition = this.tacticalCandidate;
      if (previous && this.tacticalBlocked && previous.distanceToSquared(position) > 0.01) {
        transition.lerpVectors(previous, position, 1 - Math.exp(-7 * dt));
        if (clear(transition)) {
          this.useTacticalPose(transition, target);
          return;
        }
      }
      this.tacticalBlocked = false;
      this.useTacticalPose(position, target);
      return;
    }

    this.tacticalBlocked = true;
    const offset = this.tacticalOffset.subVectors(position, target);
    const distance = offset.length();
    const yaw = Math.atan2(-offset.x, -offset.z);
    const pitch = Math.atan2(offset.y, Math.hypot(offset.x, offset.z));
    const higher = TACTICAL_CLEARANCE_PITCHES.filter(angle => angle > pitch);
    const candidate = this.tacticalCandidate;
    let exterior = null;
    for (const angle of higher) {
      rearOffset(candidate, yaw, angle, distance).add(target);
      if (clear(candidate)) {
        this.useTacticalPose(candidate, target);
        return;
      }
      if (!allowOccludedFocus && clear(candidate, target, false)) exterior = this.tacticalExterior.copy(candidate);
    }
    const minimum = this.camera.near * 4;
    for (const angle of [pitch, ...higher]) {
      rearOffset(offset, yaw, angle, 1);
      const anchor = this.tacticalAnchor.copy(target).addScaledVector(offset, 2);
      const clearance = occlusion.distance(anchor, offset, Math.max(0, distance - 2));
      const shortened = clearance + 2 - this.camera.near;
      if (shortened < minimum || shortened >= distance) continue;
      for (const ratio of CLEARANCE_FRACTIONS) {
        candidate.copy(target).addScaledVector(offset, MathUtils.lerp(minimum, shortened, ratio));
        if (clear(candidate)) {
          this.useTacticalPose(candidate, target);
          return;
        }
      }
    }

    // An opaque roof can legitimately cover the selected focus. Keep the exterior in view.
    if (exterior || (!allowOccludedFocus && clear(position, target, false))) {
      this.useTacticalPose(exterior ?? position, target);
    } else if (!last || !clear(last, this.safeTarget, false, null)) {
      this.safeTacticalView = false;
      restoreOverview?.();
      this.tacticalBlocked = false;
    }
  }

  updateIdleFollow(now, sim, eligible, units, canSee) {
    if (!eligible || !this.tacticalView || !this.usesTacticalControls) {
      this.noteManualInput();
      return;
    }
    if (this.isAutoFollowView) {
      const unit = sim.unitById(this.followedUnitId);
      if (!unit || unit.dead || unit.deaths !== this.observedDeaths || !canSee(unit)) this.stopFollowing();
      return;
    }

    this.idleSince ??= now;
    if (now - this.idleSince < IDLE_FOLLOW_DELAY || now < this.nextFollowSearch) return;
    this.nextFollowSearch = now + FOLLOW_SEARCH_INTERVAL;
    this.camera.updateMatrixWorld();
    let closest = null;
    let nearest = Infinity;
    for (const unit of units) {
      if (unit.side !== 'p' || unit.dead || unit.npc || unit.pendingEntry || !canSee(unit)) continue;
      const elevation = sim.elevationAt(unit.x, unit.y, unit) + 14;
      const { x, y, z } = this.desired.set(unit.x, elevation, unit.y).project(this.camera);
      if (Math.abs(x) > 1 || Math.abs(y) > 1 || Math.abs(z) > 1 || !Number.isFinite(z)) continue;
      const distance = (x * this.camera.aspect) ** 2 + y ** 2;
      if (distance < nearest || (distance === nearest && unit.id < closest.id)) {
        closest = unit;
        nearest = distance;
      }
    }
    if (!closest) return;
    this.fitOnResize = false;
    this.wasDead = false;
    this.observedDeaths = closest.deaths;
    const back = this.delta.copy(this.camera.position).sub(this.controls.target);
    this.autoFollowPose = {
      distance: back.length(),
      yaw: Math.atan2(-back.x, -back.z),
      pitch: Math.atan2(back.y, Math.hypot(back.x, back.z)),
    };
    this.selectUnit(closest.id, 'auto-follow');
  }

  updateAutoFollowPose(sim, width, depth, elevation, unit, unitYaw, dt, occlusion, avoidObstacles = true) {
    const pose = this.autoFollowPose;
    const blend = 1 - Math.exp(-6 * dt);
    const turn = Number.isFinite(unitYaw) ? unitYaw - pose.yaw : 0;
    const yaw = pose.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * blend;
    const preferredPitch = MathUtils.lerp(pose.pitch, FOLLOW_PITCH, blend);
    const subject = this.followSubject.set(unit.x, elevation, unit.y);

    // Try the current height before raising the orbit, keeping the user's zoom at corners and walls.
    for (const pitch of [preferredPitch, pose.pitch, ...FOLLOW_CLEARANCE_PITCHES]) {
      if (pitch < preferredPitch) continue;
      const eye = rearOffset(this.followEye, yaw, pitch, pose.distance).add(this.desired);
      // Spectating follows horizontally without changing the camera's altitude.
      if (!avoidObstacles) eye.y = this.camera.position.y;
      if (avoidObstacles && eye.x >= 0 && eye.x <= width && eye.z >= 0 && eye.z <= depth
        && eye.y < sim.groundAt(eye.x, eye.z) + 30) continue;
      if (occlusion) {
        const ray = this.delta.copy(eye).sub(subject);
        const distance = ray.length();
        if (occlusion.distance(subject, ray.normalize(), distance) < distance - 0.1) continue;
      }
      pose.yaw = yaw;
      pose.pitch = pitch;
      this.camera.position.copy(eye);
      this.controls.target.copy(this.desired);
      this.camera.lookAt(this.controls.target);
      return true;
    }
    return false;
  }

  update(dt, sim, width, depth, overviewScale = 1, {
    now = performance.now(), allowIdleFollow = false, allowOccludedFreeView = false, minimapDragging = false,
    units = sim.units ?? [], canSee = () => true, unitYaw, getOcclusion, restoreOverview, framedFocus = false,
    avoidObstacles = true,
  } = {}) {
    this.controls.update(dt);
    const doc = this.container.ownerDocument;
    if (doc.defaultView.FXDEMO) {
      this.safeTacticalView = false;
      this.noteManualInput();
      this.rememberPose();
      return;
    }
    if (this.keys.size && doc.activeElement?.closest?.(EDITABLE)) this.keys.clear();
    const inputAvailable = this.inputAvailable();
    if (!inputAvailable && (this.keys.size || this.panPress || this.rotationPress || this.panSteps.lengthSq()
      || this.edgePointer || this.orbitGesture)) {
      this.clearInput();
    }
    const target = this.controls.target;
    const position = this.camera.position;
    this.readPanInput(dt);
    const panning = this.delta.lengthSq() > 0;
    if (panning) {
      this.stopFollowing();
      this.fitOnResize = false;
      const speed = MathUtils.clamp(position.distanceTo(target) * 0.65, 210, 950 * overviewScale);
      this.delta.multiplyScalar(speed);
      target.add(this.delta);
      position.add(this.delta);
    }

    const usingCamera = minimapDragging || panning || this.keys.size || this.panPress || this.rotationPress || this.orbitGesture;
    this.updateIdleFollow(now, sim,
      allowIdleFollow && !this.touchPlay?.matches && inputAvailable && doc.hasFocus?.() !== false && !usingCamera, units, canSee);

    const unit = this.followedUnitId === null ? null : sim.unitById(this.followedUnitId);
    if (!avoidObstacles) this.safeTacticalView = false;
    const occlusion = avoidObstacles && !this.isChaseView && getOcclusion?.();
    const keepFramedFocus = framedFocus && this.fitOnResize;
    const occlusionOptions = {
      framedFocus: keepFramedFocus,
      allowBelowTerrain: keepFramedFocus || unit?.floor != null || unit?.ramp != null,
      allowOccludedFocus: allowOccludedFreeView && this.viewMode === 'free' && !this.fitOnResize,
      restoreOverview,
    };
    if (unit) {
      const elevation = sim.elevationAt(unit.x, unit.y, unit) + 14;
      this.desired.set(unit.x, elevation, unit.y);
      const blend = this.wasDead && !unit.dead ? 1 : 1 - Math.exp(-12 * dt);
      this.desired.lerpVectors(target, this.desired, blend);
      this.wasDead = unit.dead;
      if (this.isAutoFollowView) {
        const followed = this.updateAutoFollowPose(sim, width, depth, elevation, unit, unitYaw?.(unit), dt, occlusion, avoidObstacles);
        if (!followed) this.stopFollowing();
        if (occlusion?.poseClear) this.resolveTacticalPose(dt, sim, occlusion, occlusionOptions);
        this.rememberPose();
        return followed ? unit : null;
      }
    } else {
      if (this.followedUnitId !== null) this.stopFollowing();
      const x = MathUtils.clamp(target.x, 0, width);
      const z = MathUtils.clamp(target.z, 0, depth);
      const dy = !avoidObstacles || x === this.lastTarget.x && z === this.lastTarget.z ? 0
        : sim.groundAt(x, z) - sim.groundAt(this.lastTarget.x, this.lastTarget.z);
      this.desired.set(x, target.y + dy, z);
    }
    this.delta.copy(this.desired).sub(target);
    if (!avoidObstacles) this.delta.y = 0;
    position.add(this.delta);
    target.copy(this.desired);

    if (occlusion?.poseClear) this.resolveTacticalPose(dt, sim, occlusion, occlusionOptions);
    else if (avoidObstacles && !this.fitOnResize && !this.isChaseView) this.keepAboveGround(sim, width, depth);
    this.rememberPose();
    return unit;
  }
}
