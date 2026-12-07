import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MOUSE, PerspectiveCamera, PlaneGeometry, TOUCH, Vector3 } from '../lib/three/three.module.min.js';
import { BattleCamera } from '../js/battle-camera.js';
import { cameraFootprint, minimapPoint } from '../js/battle-minimap.js';
import { CameraOcclusion } from '../js/camera-occlusion.js';

const DIRECTIONS = [
  ['forward', 'ArrowUp', 'KeyW'],
  ['left', 'ArrowLeft', 'KeyA'],
  ['backward', 'ArrowDown', 'KeyS'],
  ['right', 'ArrowRight', 'KeyD'],
];
const FRAME_SECONDS = 0.02;
const PAN_SPEED = 500 * 0.65;
const FRAME_DISTANCE = PAN_SPEED * FRAME_SECONDS;
const TAP_DISTANCE = PAN_SPEED * 0.15;

test('观战自由镜头穿过地形和模型时保持玩家设置的镜位', () => {
  const { rig, camera, controls, tick } = setup();
  rig.fitOnResize = false;
  camera.position.set(1000, 10, 1400);
  const requested = camera.position.clone();
  const target = controls.target.clone();
  tick({
    avoidObstacles: false,
    getOcclusion: () => { throw new Error('观战不应查询模型遮挡'); },
  });
  assert.equal(rig.activeCamera, camera);
  assert.deepEqual(camera.position.toArray(), requested.toArray());
  assert.deepEqual(controls.target.toArray(), target.toArray());
});

test('观战自动跟随遇到高地和模型遮挡时不抬高镜头或解除跟随', () => {
  const { rig, camera, controls, sim, frame } = setupIdleFollow();
  const altitude = camera.position.y;
  const options = {
    avoidObstacles: false,
    getOcclusion: () => { throw new Error('观战不应查询模型遮挡'); },
  };
  frame(0, options);
  frame(6000, options);
  const baseline = setupIdleFollow();
  baseline.frame(0, options);
  baseline.frame(6000, options);
  baseline.frame(6016, options);
  sim.groundAt = () => 10000;
  frame(6016, options);
  assert.equal(rig.viewMode, 'auto-follow');
  assert.deepEqual(camera.position.toArray(), baseline.camera.position.toArray());
  assert.equal(camera.position.y, altitude);
  sim.elevationAt = () => 800;
  for (let now = 6032; now <= 10000; now += 16) frame(now, options);
  assert.equal(camera.position.y, altitude);
});

test('观战自由平移经过高地时保持镜头与焦点海拔', () => {
  const { camera, controls, sim, tick, press, release } = setup();
  const altitude = camera.position.y;
  const targetAltitude = controls.target.y;
  sim.groundAt = (x, z) => z * 2;
  press('forward');
  release('forward');
  tick({ avoidObstacles: false });
  assert.equal(camera.position.y, altitude);
  assert.equal(controls.target.y, targetAltitude);
});

test('观战主动跟随角色升降时保持镜头海拔', () => {
  const { rig, camera, sim, tick } = setup();
  const unit = { id: 1, x: 1000, y: 1000, dead: false };
  sim.unitById = () => unit;
  rig.follow(unit, sim);
  const altitude = camera.position.y;
  sim.elevationAt = () => 800;
  for (let i = 0; i < 100; i++) tick({ avoidObstacles: false });
  assert.equal(camera.position.y, altitude);
});

function dispatch(target, type, properties) {
  target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), properties));
}

function makeButton(cameraPan) {
  let capturedPointer;
  return Object.assign(new EventTarget(), {
    dataset: { cameraPan },
    contains(node) { return node === this; },
    setPointerCapture(id) { capturedPointer = id; },
    hasPointerCapture(id) { return capturedPointer === id; },
    releasePointerCapture() { capturedPointer = undefined; },
  });
}

function setup() {
  const win = new EventTarget();
  const touchPlay = Object.assign(new EventTarget(), { matches: false });
  const orientation = new EventTarget();
  win.matchMedia = query => query.includes('orientation') ? orientation : touchPlay;
  let hitButton;
  let modal = false;
  const doc = Object.assign(new EventTarget(), {
    defaultView: win,
    querySelector: () => modal ? {} : null,
    elementFromPoint: () => hitButton,
  });
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    getBoundingClientRect: () => ({ left: 0, right: 600, top: 0, bottom: 400 }),
  });
  const buttons = Object.fromEntries(DIRECTIONS.map(([direction]) => [direction, makeButton(direction)]));
  const pad = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    querySelectorAll: () => Object.values(buttons),
  });
  const container = Object.assign(new EventTarget(), { ownerDocument: doc });
  const controls = Object.assign(new EventTarget(), {
    domElement: canvas,
    target: new Vector3(1000, 0, 1000),
    minDistance: 300,
    enabled: true,
    update() {},
  });
  const camera = new PerspectiveCamera();
  function rotate(offsetX, offsetZ) {
    camera.position.copy(controls.target).add(new Vector3(offsetX, 300, offsetZ));
    camera.lookAt(controls.target);
  }
  rotate(0, 400);
  const rig = new BattleCamera(camera, controls, container, pad);
  const sim = { field: { w: 2000, h: 2000 }, groundAt: () => 0, elevationAt: () => 0, unitById: () => null };

  function tick(options) {
    const previousTarget = controls.target.clone();
    rig.update(FRAME_SECONDS, sim, 2000, 2000, 1, options);
    return controls.target.clone().sub(previousTarget);
  }

  function press(direction) {
    hitButton = buttons[direction];
    dispatch(hitButton, 'pointerdown', { button: 0, isPrimary: true, pointerId: 1 });
  }

  function release(direction) {
    const button = buttons[direction];
    dispatch(button, 'pointerup', { pointerId: 1 });
    dispatch(button, 'click', { detail: 1 });
  }

  function point(properties, type = 'pointermove') {
    hitButton = canvas;
    dispatch(canvas, type, { pointerType: 'mouse', buttons: 0, clientX: 598, clientY: 200, ...properties });
  }

  return { win, buttons, canvas, container, camera, controls, doc, rig, sim, touchPlay, orientation, rotate, tick, press, release, point,
    setModal(value) { modal = value; } };
}

function setupRotation(view) {
  const { rig, doc } = view;
  const left = makeButton();
  const right = makeButton();
  left.dataset.cameraRotate = '-1';
  right.dataset.cameraRotate = '1';
  let hit;
  doc.elementFromPoint = () => hit;
  const pad = Object.assign(new EventTarget(), { ownerDocument: doc, querySelectorAll: () => [left, right] });
  rig.bindRotationPad(pad);
  const pointer = (node, type, clientX = 100, clientY = 100, pointerId = 1) =>
    dispatch(node, type, { button: 0, isPrimary: true, pointerId, clientX, clientY });
  const tap = button => {
    hit = button;
    pointer(button, 'pointerdown');
    pointer(button, 'pointerup');
    dispatch(button, 'click', { detail: 1, pointerType: 'touch' });
  };
  return { left, right, pad, pointer, tap, setHit(node) { hit = node; } };
}

function setupIdleFollow() {
  const view = setup();
  const ally = { id: 1, x: 1005, y: 1018, side: 'p', deaths: 0 };
  view.sim.units = [ally];
  view.sim.unitById = id => view.sim.units.find(unit => unit.id === id);
  const frame = (now, options) => view.tick({ now, allowIdleFollow: true, ...options });
  return { ...view, ally, frame };
}

function assertPan(delta, [x, z], distance, action) {
  const expected = new Vector3(x * distance, 0, z * distance);
  assert.ok(delta.distanceTo(expected) < 1e-8,
    `${action} 的位移为 [${delta.toArray()}]，预期为 [${expected.toArray()}]`);
}

test('三个镜头朝向下四个按钮的点按方向与键盘一致', () => {
  const { win, rotate, tick, press, release } = setup();
  const views = [
    { angle: 0, offset: [0, 400], directions: [[0, -1], [-1, 0], [0, 1], [1, 0]] },
    { angle: 90, offset: [-400, 0], directions: [[1, 0], [0, -1], [-1, 0], [0, 1]] },
    { angle: 180, offset: [0, -400], directions: [[0, 1], [1, 0], [0, -1], [-1, 0]] },
  ];
  for (const { angle, offset, directions } of views) {
    rotate(...offset);
    for (const [index, [direction, arrow, wasd]] of DIRECTIONS.entries()) {
      press(direction);
      release(direction);
      assertPan(tick(), directions[index], TAP_DISTANCE, `${angle}° 按钮 ${direction}`);
      for (const code of [arrow, wasd]) {
        dispatch(win, 'keydown', { code });
        assertPan(tick(), directions[index], FRAME_DISTANCE, `${angle}° 按键 ${code}`);
        dispatch(win, 'keyup', { code });
      }
    }
  }
});

test('长按移动解除跟随，随当前帧的镜头转向，松手即停止', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const { controls, rig, sim, rotate, tick, press, release } = setup();
  const unit = { id: 1, x: 1000, y: 1000, dead: false };
  sim.unitById = id => id === unit.id ? unit : null;
  rig.follow(unit, sim);

  press('forward');
  now = 179;
  assertPan(tick(), [0, 0], 0, '等待长按');
  assert.equal(rig.followedUnitId, unit.id);

  now = 200;
  assertPan(tick(), [0, -1], FRAME_DISTANCE, '长按向前');
  assert.equal(rig.followedUnitId, null);

  controls.update = () => rotate(-400, 0);
  now += 20;
  assertPan(tick(), [1, 0], FRAME_DISTANCE, '长按期间转向');

  release('forward');
  assertPan(tick(), [0, 0], 0, '长按后松手');
});

test('键盘或辅助技术激活按钮时也按视角移动一步', () => {
  const { buttons, rotate, tick } = setup();
  rotate(-400, 0);
  dispatch(buttons.right, 'click', { detail: 0 });
  assertPan(tick(), [0, 1], TAP_DISTANCE, '激活向右按钮');
  assertPan(tick(), [0, 0], 0, '一次激活后的下一帧');
});

test('自由镜头靠边时按当前朝向平移，拖拽、覆盖、离焦和模态框停止边缘移动', () => {
  const { win, doc, point, rotate, setModal, tick } = setup();
  point({ clientY: 1 });
  assertPan(tick(), [Math.SQRT1_2, -Math.SQRT1_2], FRAME_DISTANCE, '角落沿对角线平移');
  rotate(-400, 0);
  point();
  assertPan(tick(), [0, 1], FRAME_DISTANCE, '旋转后仍按屏幕右侧移动');

  point({ buttons: 2 }, 'pointerdown');
  point({ buttons: 2 });
  assertPan(tick(), [0, 0], 0, '拖拽中');
  point({ pointerType: 'touch' });
  assertPan(tick(), [0, 0], 0, '触屏扫到画布边缘');
  point();
  const hitTest = doc.elementFromPoint;
  doc.elementFromPoint = () => ({ id: 'battle-minimap' });
  assertPan(tick(), [0, 0], 0, '鼠标上方出现覆盖控件');
  doc.elementFromPoint = hitTest;
  point();
  setModal(true);
  assertPan(tick(), [0, 0], 0, '打开模态框');
  setModal(false);
  assertPan(tick(), [0, 0], 0, '关闭模态框后不会恢复旧的边缘移动');
  point();
  dispatch(win, 'blur');
  assertPan(tick(), [0, 0], 0, '窗口失焦');
});

test('六秒后锁定离画布中心最近的可见友军，从后上方跟随并保持镜头距离', () => {
  const { rig, sim, ally, controls, camera, frame } = setupIdleFollow();
  const farther = { ...ally, id: 2, x: 1090 };
  sim.units.unshift(farther, { ...ally, id: 3, x: 1000, side: 'e' }, { ...ally, id: 4, x: 1000, dead: true },
    { ...ally, id: 5, x: 1000, npc: true }, { ...ally, id: 6, x: 1000, pendingEntry: true }, { ...ally, id: 7, x: 1860 },
    { ...ally, id: 8, x: 1000 });
  const options = { canSee: unit => unit.id !== 8, unitYaw: () => Math.PI / 2 };
  const offset = camera.position.clone().sub(controls.target);
  frame(100, options);
  frame(6099, options);
  assert.equal(rig.followedUnitId, null);
  frame(6100, options);
  assert.equal(rig.viewMode, 'auto-follow');
  assert.equal(rig.followedUnitId, ally.id);
  const before = controls.target.x;
  ally.x += 130;
  farther.x = before;
  frame(6116, options);
  assert.equal(rig.followedUnitId, ally.id);
  assert.ok(controls.target.x > before);
  assert.ok(camera.position.clone().sub(controls.target).distanceTo(offset) < 150);
  for (let now = 6132; now <= 8132; now += 16) frame(now, options);
  const back = camera.position.clone().sub(controls.target);
  assert.ok(Math.abs(back.length() - offset.length()) < 1e-9);
  assert.ok(back.x < 0 && back.y > 0 && Math.abs(back.z) < 0.01);
});

test('角色原地跨越 180° 转身时，摄像机沿最短方向平滑转动', () => {
  const { camera, controls, frame, rig } = setupIdleFollow();
  const angle = Math.PI / 180;
  let yaw = 179 * angle;
  const options = { unitYaw: () => yaw };
  frame(0);
  for (let now = 6000; now <= 8000; now += 16) frame(now, options);
  const previous = camera.position.clone();
  yaw = -179 * angle;
  frame(8016, options);
  const back = camera.position.clone().sub(controls.target);
  assert.equal(rig.viewMode, 'auto-follow');
  assert.ok(camera.position.distanceTo(previous) < 3);
  assert.ok(back.z > 0);
  for (let now = 8032; now <= 10032; now += 16) frame(now, options);
  const renderedYaw = Math.atan2(controls.target.x - camera.position.x, controls.target.z - camera.position.z);
  assert.ok(Math.abs(renderedYaw - yaw) < 1e-5);
});

test('后方有遮挡时抬高镜头并保留缩放，完全遮挡时保留最后一个清晰镜位', () => {
  const { camera, controls, rig, frame } = setupIdleFollow();
  const distance = camera.position.distanceTo(controls.target);
  const clearFromAbove = { distance: (_origin, ray, length) => ray.y >= 0.85 ? length : 1 };
  const blocked = { distance: () => 1 };
  frame(0);
  frame(6000, { getOcclusion: () => clearFromAbove });
  assert.equal(rig.viewMode, 'auto-follow');
  const back = camera.position.clone().sub(controls.target);
  assert.ok(back.y / back.length() > 0.85);
  assert.ok(Math.abs(back.length() - distance) < 1e-9);
  const position = camera.position.clone();
  const target = controls.target.clone();
  frame(6016, { getOcclusion: () => blocked });
  assert.equal(rig.viewMode, 'free');
  assert.deepEqual(camera.position.toArray(), position.toArray());
  assert.deepEqual(controls.target.toArray(), target.toArray());
});

test('持续操作和主动取景阻止跟随，手动拖动后重新计满六秒', () => {
  const { rig, frame, controls, win, sim, ally, setModal } = setupIdleFollow();
  frame(0);
  dispatch(controls, 'start');
  frame(7000);
  assert.equal(rig.viewMode, 'free');
  dispatch(controls, 'end');
  frame(7016);
  frame(13016);
  assert.equal(rig.followedUnitId, ally.id);
  dispatch(controls, 'start');
  assert.equal(rig.followedUnitId, null);
  dispatch(controls, 'end');
  frame(14000, { minimapDragging: true });
  frame(21000, { minimapDragging: true });
  assert.equal(rig.viewMode, 'free');
  frame(21100);
  setModal(true);
  frame(29000);
  setModal(false);
  frame(29016);
  frame(35015);
  assert.equal(rig.viewMode, 'free');
  frame(35016);
  assert.equal(rig.viewMode, 'auto-follow');
  dispatch(win, 'blur');
  assert.equal(rig.viewMode, 'free');
  rig.setTacticalView(false);
  frame(36000);
  dispatch(win, 'keydown', { code: 'KeyW' });
  frame(36016);
  dispatch(win, 'keyup', { code: 'KeyW' });
  frame(43000);
  frame(50000);
  assert.equal(rig.viewMode, 'free');
  rig.centerOn(sim, ally.x, ally.y);
  frame(50100);
  frame(56100);
  assert.equal(rig.followedUnitId, ally.id);
  frame(56116, { allowIdleFollow: false });
  assert.equal(rig.followedUnitId, null);
});

test('鼠标移到画布边缘解除自动跟随，并持续平移至鼠标离开', () => {
  const { rig, frame, point } = setupIdleFollow();
  frame(0);
  frame(6000);
  assert.equal(rig.viewMode, 'auto-follow');
  point();
  assert.ok(frame(6016).x > 0);
  assert.equal(rig.viewMode, 'free');
  assert.ok(frame(6032).x > 0);
  point({}, 'pointerleave');
  assert.equal(frame(6048).lengthSq(), 0);
});

test('触屏用单指平移、双指缩放，停留时保留取景和主动跟随', () => {
  const { rig, touchPlay, controls, sim, ally, frame } = setupIdleFollow();
  frame(0);
  frame(6000);
  assert.equal(rig.viewMode, 'auto-follow');
  touchPlay.matches = true;
  dispatch(touchPlay, 'change');
  assert.deepEqual(controls.touches, { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN });
  assert.equal(rig.viewMode, 'free');
  frame(14000);
  frame(21000);
  assert.equal(rig.viewMode, 'free');
  rig.follow(ally, sim);
  frame(28000);
  assert.equal(rig.followedUnitId, ally.id);
  touchPlay.matches = false;
  dispatch(touchPlay, 'change');
  assert.equal(controls.touches.ONE, TOUCH.ROTATE);
});

test('左右键轻点各转 15 度，键盘也可激活并保持地图焦点和缩放', () => {
  const view = setup();
  const { rig, controls, camera } = view;
  const { left, right, tap } = setupRotation(view);
  const target = controls.target.clone();
  const start = camera.position.clone();
  const expected = start.clone().sub(target).applyAxisAngle(new Vector3(0, 1, 0), Math.PI / 12).add(target);
  tap(right);
  assert.ok(camera.position.distanceTo(expected) < 1e-9);
  tap(left);
  assert.ok(camera.position.distanceTo(start) < 1e-9);
  dispatch(right, 'click', { detail: 0 });
  assert.ok(camera.position.distanceTo(expected) < 1e-9);
  assert.deepEqual(controls.target.toArray(), target.toArray());
  assert.ok(Math.abs(camera.position.distanceTo(target) - start.distanceTo(target)) < 1e-9);
  assert.equal(rig.fitOnResize, false);
});

test('任一旋转键都能横拖转向，扣除起拖距离并捕获滑出按钮的手指', () => {
  const view = setup();
  const { rig, camera, controls } = view;
  const { left, pad, pointer } = setupRotation(view);
  const start = camera.position.clone();
  const target = controls.target.clone();
  pointer(left, 'pointerdown');
  assert.equal(left.hasPointerCapture(1), true);
  pointer(pad, 'pointermove', 108);
  pointer(pad, 'pointermove', 200, 100, 2);
  assert.deepEqual(camera.position.toArray(), start.toArray());
  pointer(pad, 'pointermove', 228);
  const expected = start.clone().sub(target).applyAxisAngle(new Vector3(0, 1, 0), Math.PI / 2).add(target);
  assert.ok(camera.position.distanceTo(expected) < 1e-9);
  pointer(left, 'pointerup', 228);
  pointer(pad, 'pointermove', 258);
  dispatch(left, 'click', { detail: 1, pointerType: 'touch' });
  assert.ok(camera.position.distanceTo(expected) < 1e-9);
  assert.equal(left.hasPointerCapture(1), false);
  assert.equal(rig.rotationPress, null);
});

test('长按静止、仅垂直滑动、失焦和视角切换不会补转', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const view = setup();
  const { rig, camera, win, orientation } = view;
  const { left, pad, pointer, setHit } = setupRotation(view);
  const start = camera.position.clone();
  setHit(left);
  pointer(left, 'pointerdown');
  now = 451;
  pointer(left, 'pointerup');
  assert.deepEqual(camera.position.toArray(), start.toArray());
  pointer(left, 'pointerdown');
  pointer(pad, 'pointermove', 104, 115);
  pointer(left, 'pointerup');
  assert.deepEqual(camera.position.toArray(), start.toArray());

  for (const [node, event] of [[pad, 'pointercancel'], [pad, 'lostpointercapture'], [win, 'blur'], [orientation, 'change']]) {
    pointer(left, 'pointerdown');
    dispatch(node, event, { pointerId: 1 });
    pointer(pad, 'pointermove', 228);
    pointer(left, 'pointerup');
    assert.equal(left.hasPointerCapture(1), false);
    assert.deepEqual(camera.position.toArray(), start.toArray());
  }
  pointer(left, 'pointerdown');
  rig.selectUnit(1, 'chase');
  pointer(left, 'pointerup');
  dispatch(left, 'click', { detail: 0 });
  assert.equal(left.hasPointerCapture(1), false);
  assert.deepEqual(camera.position.toArray(), start.toArray());
});

test('没有可见目标时留在原位，目标复活或失去可见性后解除跟随', () => {
  const { rig, ally, frame } = setupIdleFollow();
  const initialX = ally.x;
  ally.x = 1900;
  frame(0);
  frame(6000);
  assert.equal(rig.viewMode, 'free');
  ally.x = initialX;
  frame(6250);
  assert.equal(rig.followedUnitId, ally.id);
  ally.deaths++;
  frame(6266);
  assert.equal(rig.followedUnitId, null);
  frame(6282);
  frame(12282);
  assert.equal(rig.followedUnitId, ally.id);
  frame(12298, { canSee: () => false });
  assert.equal(rig.followedUnitId, null);
});

test('定位从全图恢复战术镜头，自由镜头定位保留方向和距离并限制在场地内', () => {
  const { camera, controls, rig, sim, rotate } = setup();
  sim.groundAt = (x, z) => x / 100 + z / 50;
  rig.centerOn(sim, 340, 680, { elevation: 55 });
  assert.deepEqual(controls.target.toArray(), [340, 55, 680]);
  assert.ok(Math.abs(camera.position.distanceTo(controls.target) - 780) < 1e-9);
  assert.equal(camera.position.x, controls.target.x);
  assert.ok(camera.position.z > controls.target.z);
  assert.equal(rig.fitOnResize, false);

  rotate(-400, 0);
  const offset = camera.position.clone().sub(controls.target);
  rig.centerOn(sim, -20, 2240);
  assert.deepEqual(controls.target.toArray(), [0, 40, 2000]);
  assert.deepEqual(camera.position.clone().sub(controls.target).toArray(), offset.toArray());
});

test('己方出生点从我方后方看向出发路线，小地图定位沿用缩放和角度', () => {
  const { camera, controls, rig, sim } = setup();
  rig.centerOn(sim, 340, 680, { elevation: 55, startingView: true, startingYaw: Math.PI / 2 });
  const offset = camera.position.clone().sub(controls.target);
  assert.deepEqual(controls.target.toArray(), [376, 55, 680]);
  assert.ok(Math.abs(offset.length() - 340) < 1e-9);
  assert.ok(Math.abs(Math.atan2(offset.y, -offset.x) * 180 / Math.PI - 44) < 1e-9);
  assert.ok(camera.position.x < 340);
  rig.centerOn(sim, 600, 900);
  assert.ok(camera.position.clone().sub(controls.target).distanceTo(offset) < 1e-9);
});

test('自由镜头和自动跟随默认支持左键与单指旋转，并保留平移和缩放', () => {
  const { frame, rig, controls } = setupIdleFollow();
  const mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.PAN };
  const touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
  assert.deepEqual(controls.mouseButtons, mouseButtons);
  assert.deepEqual(controls.touches, touches);

  frame(0);
  frame(6000);
  assert.equal(rig.viewMode, 'auto-follow');
  assert.deepEqual(controls.mouseButtons, mouseButtons);
  assert.deepEqual(controls.touches, touches);

  dispatch(controls, 'start');
  assert.equal(rig.viewMode, 'free');
  assert.deepEqual(controls.mouseButtons, mouseButtons);
  assert.deepEqual(controls.touches, touches);
});

test('小地图以真实比例映射宽高并截取镜头视锥的地面轮廓', () => {
  const rect = { left: 10, top: 20, width: 80, height: 160 };
  const field = { w: 1500, h: 3000 };
  assert.deepEqual(minimapPoint(rect, field, 50, 60), { x: 750, z: 750 });
  assert.deepEqual(minimapPoint(rect, field, 2, 220), { x: 0, z: 3000 });

  const camera = new PerspectiveCamera(46, 1.4, 10, 2500);
  camera.position.set(660, 640, 1250);
  camera.lookAt(1000, 0, 1000);
  let points = cameraFootprint(camera, 0);
  assert.equal(points.length, 4);
  for (const point of points) {
    assert.ok(Math.abs(point.y) < 1e-8);
    const screen = point.clone().project(camera);
    assert.ok(Math.abs(Math.abs(screen.x) - 1) < 1e-8);
    assert.ok(Math.abs(Math.abs(screen.y) - 1) < 1e-8);
  }
  camera.lookAt(0, 625, 0);
  points = cameraFootprint(camera, 0);
  assert.ok(points.length >= 3 && points.every(point => Number.isFinite(point.x) && Number.isFinite(point.z)));
});

test('背后视角使用独立镜头，切换后仍跟随同一单位并恢复平移', () => {
  const { win, buttons, container, camera, controls, rig, sim, tick } = setup();
  const unit = { id: 1, x: 1000, y: 1000, dead: false, deaths: 0 };
  sim.unitById = id => id === unit.id ? unit : null;
  const changes = [];
  container.addEventListener('battle-camera-change', event => changes.push(event.detail));
  rig.follow(unit, sim, 'chase');
  rig.updateChasePose({ x: 1000, y: 132, z: 1000, yaw: Math.PI / 2, height: 30, top: 135 });

  assert.equal(controls.enabled, false);
  assert.notEqual(rig.activeCamera, camera);
  assert.deepEqual(rig.chaseEye.toArray(), [1000, 132, 1000]);
  assert.ok(rig.activeCamera.position.x < 1000 && rig.activeCamera.position.y > 135);
  assert.ok(Math.abs(rig.activeCamera.position.z - 1000) < 1e-8);
  const direction = rig.activeCamera.getWorldDirection(new Vector3());
  assert.ok(direction.x > 0.95 && direction.y < 0);
  rig.updateChasePose({ x: 1004, y: 135, z: 1006, yaw: 0, height: 30, top: 138 });
  assert.equal(rig.activeCamera.position.x, 1004);
  assert.ok(rig.activeCamera.position.z < 1006);
  assert.ok(rig.activeCamera.getWorldDirection(new Vector3()).z > 0.95);
  dispatch(win, 'keydown', { code: 'KeyW' });
  dispatch(buttons.right, 'click', { detail: 0 });
  assertPan(tick(), [0, 0], 0, '背后视角平移输入');

  rig.toggleChaseView(sim);
  assert.equal(rig.followedUnitId, unit.id);
  assert.equal(rig.activeCamera, camera);
  assert.equal(controls.enabled, true);
  assert.deepEqual(changes, [
    { followedUnitId: unit.id, viewMode: 'chase' },
    { followedUnitId: unit.id, viewMode: 'third-person' },
  ]);
  dispatch(win, 'keydown', { code: 'KeyW' });
  assertPan(tick(), [0, -1], FRAME_DISTANCE, '第三人称平移');
  assert.equal(rig.followedUnitId, null);
});

test('背后视角按模型高度调整距离，角色在画面下方且朝向对齐', () => {
  const { rig } = setup();
  const pose = { x: 10, y: 27, z: 20, yaw: 0, height: 30, top: 30 };
  rig.chaseCamera.aspect = 0.72;
  rig.chaseCamera.updateProjectionMatrix();
  rig.updateChasePose(pose);
  const before = rig.chaseDistance;
  const camera = rig.chaseCamera;
  camera.updateMatrixWorld();
  const top = new Vector3(pose.x, pose.top, pose.z).project(camera);
  const feet = new Vector3(pose.x, 0, pose.z).project(camera);
  assert.ok(Math.abs(top.x) < 1e-8 && top.y < 0 && feet.y > -1);
  rig.updateChasePose({ ...pose, y: 42, height: 45, top: 45 }, 0, 2);
  assert.ok(rig.chaseDistance > before);
  assert.ok(camera.position.y > 45);
});

test('背后镜头遇墙立即收近，持续无阻挡后才平滑回拉', () => {
  const { rig } = setup();
  const pose = { x: 1000, y: 132, z: 1000, yaw: 0, height: 30, top: 135 };
  const map = new Group();
  const wall = new Mesh(new BoxGeometry(80, 120, 4), new MeshBasicMaterial());
  wall.position.set(1000, 164, 975);
  wall.visible = false;
  map.add(wall);
  const occlusion = new CameraOcclusion(map);
  rig.updateChasePose(pose, 0, 1 / 60, occlusion);
  const open = rig.chaseDistance;
  wall.visible = true;
  rig.updateChasePose(pose, 0, 1 / 60, occlusion);
  const blocked = rig.chaseDistance;
  assert.ok(blocked < open && rig.chaseCamera.position.z > 977);
  wall.visible = false;
  rig.updateChasePose(pose, 0, 0.1, occlusion);
  assert.ok(Math.abs(rig.chaseDistance - blocked) < 1e-9);
  wall.visible = true;
  rig.updateChasePose(pose, 0, 0.1, occlusion);
  wall.visible = false;
  rig.updateChasePose(pose, 0, 0.12, occlusion);
  assert.ok(Math.abs(rig.chaseDistance - blocked) < 1e-9);
  rig.updateChasePose(pose, 0, 0.04, occlusion);
  assert.ok(rig.chaseDistance > blocked && rig.chaseDistance < open);
  rig.updateChasePose(pose, 0, 2, occlusion);
  assert.ok(Math.abs(rig.chaseDistance - open) < 1e-4);
});

function addBox(root, position, size, material = new MeshBasicMaterial()) {
  const box = new Mesh(new BoxGeometry(...size), material);
  box.position.set(...position);
  root.add(box);
  return box;
}

test('窄墙后的背后镜头换肩，同一朝向下绕不过宽墙时退到眼位', () => {
  const { rig } = setup();
  const map = new Group();
  addBox(map, [1000, 132, 997], [7, 60, 2]);
  const gate = addBox(map, [1000, 132, 997], [50, 60, 2]);
  gate.visible = false;
  const occlusion = new CameraOcclusion(map);
  const pose = { x: 1000, y: 132, z: 1000, yaw: 0, height: 30, top: 135, floor: 100 };
  rig.updateChasePose(pose, 0.1, 0.016, occlusion);
  const direction = rig.chaseCamera.getWorldDirection(new Vector3());
  assert.ok(rig.chaseCamera.position.x > 1005);
  assert.equal(rig.chaseAtEye, false);
  gate.visible = true;
  rig.updateChasePose(pose, 0.1, 0.016, occlusion);
  assert.equal(rig.chaseAtEye, true);
  assert.ok(rig.chaseCamera.getWorldDirection(new Vector3()).distanceTo(direction) < 1e-9);
  assert.equal(rig.chaseCamera.position.z, 1000);
  assert.equal(occlusion.containsSolid(rig.chaseCamera.position), false);
});

test('地下楼层和低屋顶限制眼位高度，保持单位的逻辑眼位', () => {
  const { rig } = setup();
  const map = new Group();
  addBox(map, [1000, 101, 1000], [200, 8, 200]);
  addBox(map, [1000, 128, 1000], [200, 4, 200]);
  addBox(map, [1000, 113, 997], [50, 30, 2]);
  const occlusion = new CameraOcclusion(map);
  rig.updateChasePose({ x: 1000, y: 132, z: 1000, yaw: 0, height: 30, top: 135, floor: 100 }, 0, 0.016, occlusion);
  assert.equal(rig.chaseAtEye, true);
  assert.ok(rig.chaseCamera.position.y > 100 && rig.chaseCamera.position.y < 126);
  assert.ok(rig.chaseCamera.position.y > 105);
  assert.equal(rig.chaseEye.y, 132);
  assert.equal(occlusion.containsSolid(rig.chaseCamera.position), false);
});

test('矿口的开放地表高出逻辑地面时，眼位越过地表再检查顶棚', () => {
  const { rig } = setup();
  const map = new Group();
  const ground = new Mesh(new PlaneGeometry(100, 100).rotateX(-Math.PI / 2), new MeshBasicMaterial());
  ground.position.set(1000, 102.6, 1000);
  map.add(ground);
  addBox(map, [1000, 128, 1000], [200, 4, 200]);
  addBox(map, [1000, 113, 997], [50, 30, 2]);
  const occlusion = new CameraOcclusion(map);
  rig.updateChasePose({ x: 1000, y: 132, z: 1000, yaw: 0, height: 30, top: 135, floor: 100 }, 0, 0.016, occlusion);
  const camera = rig.chaseCamera;
  assert.ok(camera.position.y > 103 && camera.position.y < 126);
  assert.equal(occlusion.poseClear(camera.position, camera.getWorldDirection(new Vector3()), camera), true);
});

test('近裁剪面擦墙、镜头路径穿墙和镜头已在实体内都能检测', () => {
  const map = new Group();
  const wall = addBox(map, [2.15, 10, 2], [0.5, 6, 1]);
  const occlusion = new CameraOcclusion(map);
  const camera = new PerspectiveCamera(60, 2, 2);
  const position = new Vector3(0, 10, 0);
  const forward = new Vector3(0, 0, 1);
  assert.equal(occlusion.distance(position, forward, 5), 5);
  assert.equal(occlusion.poseClear(position, forward, camera), false);
  assert.equal(occlusion.segmentClear(new Vector3(0, 10, 2), new Vector3(5, 10, 2)), false);
  assert.equal(occlusion.containsSolid(wall.position), true);
  wall.material.visible = false;
  assert.equal(occlusion.poseClear(position, forward, camera), true);
  assert.equal(occlusion.containsSolid(wall.position), false);
});

test('全图遮挡时抬高镜位，开门后恢复玩家请求的缩放与地图焦点', () => {
  const { rig, camera, controls, tick } = setup();
  const map = new Group();
  const gate = addBox(map, [1000, 170, 1280], [120, 340, 50]);
  const occlusion = new CameraOcclusion(map);
  const requested = camera.position.clone();
  const options = { getOcclusion: () => occlusion };
  tick(options);
  assert.ok(rig.activeCamera.position.y > requested.y);
  assert.deepEqual(rig.activeTarget.toArray(), controls.target.toArray());
  assert.deepEqual(camera.position.toArray(), requested.toArray());
  gate.visible = false;
  tick(options);
  assert.ok(rig.activeCamera.position.y > requested.y);
  for (let i = 0; i < 75; i++) tick(options);
  assert.deepEqual(rig.activeCamera.position.toArray(), requested.toArray());
});

test('训练手动向前平移时，远处焦点被遮挡也保持镜头俯角与距离', () => {
  const { win, rig, camera, controls, tick } = setup();
  camera.near = 10;
  const map = new Group();
  addBox(map, [1000, 216, 1260], [100, 24, 20]);
  const occlusion = new CameraOcclusion(map);
  const options = { getOcclusion: () => occlusion, allowOccludedFreeView: true };
  const frame = () => tick({ ...options, framedFocus: rig.fitOnResize });
  frame();
  assert.equal(rig.fitOnResize, true);
  const offset = camera.position.clone().sub(controls.target);
  assert.equal(occlusion.segmentClear(controls.target, camera.position), true);

  dispatch(win, 'keydown', { code: 'KeyW' });
  for (let i = 1; i <= 12; i++) {
    const previous = rig.activeCamera.position.clone();
    frame();
    const delta = rig.activeCamera.position.clone().sub(previous);
    assertPan(delta, [0, -1], FRAME_DISTANCE, `向前平移第 ${i} 帧`);
    assert.ok(rig.activeCamera.position.clone().sub(rig.activeTarget).distanceTo(offset) < 1e-8);
    if (i === 1) assert.equal(occlusion.segmentClear(controls.target, camera.position), false);
  }
  dispatch(win, 'keyup', { code: 'KeyW' });
  const stopped = rig.activeCamera.position.clone();
  frame();
  assert.equal(rig.fitOnResize, false);
  assert.deepEqual(rig.activeCamera.position.toArray(), stopped.toArray());
});

test('训练手动向前平移遇到实体墙时仍检查近裁剪面和移动路径', () => {
  const { win, rig, camera, tick } = setup();
  camera.near = 10;
  const map = new Group();
  const wall = addBox(map, [1000, 295, 1384], [80, 18, 6]);
  wall.visible = false;
  const occlusion = new CameraOcclusion(map);
  const options = { getOcclusion: () => occlusion, allowOccludedFreeView: true };
  tick(options);

  const previous = rig.activeCamera.position.clone();
  wall.visible = true;
  dispatch(win, 'keydown', { code: 'ArrowUp' });
  tick(options);
  dispatch(win, 'keyup', { code: 'ArrowUp' });

  assert.equal(occlusion.poseClear(camera.position, camera.getWorldDirection(new Vector3()), camera), false);
  const active = rig.activeCamera;
  assert.equal(occlusion.poseClear(active.position, active.getWorldDirection(new Vector3()), active), true);
  assert.equal(occlusion.segmentClear(previous, active.position), true);
});

test('全图上一个镜位被关门埋住后也要复核，必要时回全图', () => {
  const { rig, camera, controls, tick } = setup();
  const map = new Group();
  const gate = addBox(map, [1000, 280, 1220], [500, 560, 650]);
  gate.visible = false;
  const occlusion = new CameraOcclusion(map);
  let restores = 0;
  const options = {
    getOcclusion: () => occlusion,
    restoreOverview: () => {
      restores++;
      rig.setView(() => {
        controls.target.set(1000, 0, 1800);
        camera.position.set(1000, 900, 2000);
      });
    },
  };
  tick(options);
  gate.visible = true;
  tick(options);
  assert.equal(restores, 1);
  assert.equal(occlusion.containsSolid(rig.activeCamera.position), false);
  tick(options);
  assert.equal(restores, 1);
});

test('全图连续拖转会检查两个可用镜位之间的路径', () => {
  const view = setup();
  const { rig, camera, controls, tick } = view;
  const { right, pad, pointer } = setupRotation(view);
  const map = new Group();
  addBox(map, [1000, 300, 1400], [30, 70, 70]);
  const occlusion = new CameraOcclusion(map);
  const options = { getOcclusion: () => occlusion };
  camera.position.set(800, 300, 1400);
  tick(options);
  const previous = rig.activeCamera.position.clone();
  const turnPixels = 2 * Math.atan(0.5) * 180 / Math.PI / 0.75;
  pointer(right, 'pointerdown');
  pointer(pad, 'pointermove', 108 + turnPixels);
  assert.ok(camera.position.distanceTo(new Vector3(1200, 300, 1400)) < 1e-8);
  assert.equal(rig.tacticalJump, false);
  assert.equal(occlusion.segmentClear(controls.target, camera.position), true);
  assert.equal(occlusion.segmentClear(previous, camera.position), false);
  tick(options);
  assert.equal(occlusion.segmentClear(previous, rig.activeCamera.position), true);
  assert.deepEqual(rig.activeTarget.toArray(), controls.target.toArray());
});

test('建筑预设取景保留合法的外观构图，关掉剖开的遮挡面后可看入内', () => {
  const { rig, camera, controls, tick } = setup();
  const map = new Group();
  const cutaway = new Group();
  map.add(cutaway);
  addBox(cutaway, [1000, 120, 1100], [400, 240, 50]);
  const occlusion = new CameraOcclusion(map);
  const options = { getOcclusion: () => occlusion, framedFocus: true };
  const requested = camera.position.clone();
  tick(options);
  assert.deepEqual(rig.activeCamera.position.toArray(), requested.toArray());
  assert.equal(occlusion.segmentClear(controls.target, requested), false);
  cutaway.visible = false;
  tick(options);
  assert.equal(occlusion.segmentClear(controls.target, requested), true);
  assert.deepEqual(rig.activeCamera.position.toArray(), requested.toArray());
});

test('地图遮挡索引识别实际地面、实例化建筑和剖面可见状态', () => {
  const map = new Group();
  const floor = new Mesh(new PlaneGeometry(256, 256, 60, 60).rotateX(-Math.PI / 2), new MeshBasicMaterial());
  map.add(floor);
  const gate = new Group();
  map.add(gate);
  const sections = new InstancedMesh(new BoxGeometry(4, 20, 16), new MeshBasicMaterial(), 2);
  sections.setMatrixAt(0, new Matrix4().makeTranslation(20, 10, 0));
  sections.setMatrixAt(1, new Matrix4().makeTranslation(40, 10, 40));
  gate.add(sections);
  const occlusion = new CameraOcclusion(map);
  const origin = new Vector3(0, 10, 0);
  assert.equal(occlusion.distance(origin, new Vector3(0, -1, 0), 20), 10);
  const across = new Vector3(1, 0, 0);
  assert.equal(occlusion.distance(origin, across, 60), 18);
  gate.visible = false;
  assert.equal(occlusion.distance(origin, across, 60), 60);
});

test('切换目标会更新背后视角对象，Esc 恢复自由镜头', () => {
  const { win, camera, controls, rig, sim } = setup();
  const a = { id: 1, x: 1000, y: 1000, dead: false, deaths: 0 };
  const b = { id: 2, x: 1200, y: 1150, dead: true, deaths: 2 };
  sim.unitById = id => id === a.id ? a : b;
  const overview = () => assert.fail('有效目标无需切回全图');
  rig.follow(a, sim, 'chase');
  assert.equal(rig.chaseUnit(sim, overview), a);
  rig.follow(b, sim);
  rig.toggleChaseView(sim);
  assert.equal(rig.viewMode, 'third-person');
  b.dead = false;
  rig.toggleChaseView(sim);
  assert.equal(rig.chaseUnit(sim, overview), b);

  dispatch(win, 'keydown', { code: 'Escape' });
  assert.equal(rig.followedUnitId, null);
  assert.equal(rig.viewMode, 'free');
  assert.equal(rig.activeCamera, camera);
  assert.equal(controls.enabled, true);
});

test('背后视角目标阵亡、同帧复活或离场时只返回一次全图', () => {
  for (const lose of [
    unit => { unit.dead = true; },
    unit => { unit.deaths++; },
    (_unit, sim) => { sim.unitById = () => null; },
  ]) {
    const { camera, controls, rig, sim } = setup();
    const unit = { id: 1, x: 1000, y: 1000, dead: false, deaths: 0 };
    sim.unitById = () => unit;
    rig.follow(unit, sim, 'chase');
    let overviewCount = 0;
    const overview = () => { overviewCount++; };
    lose(unit, sim);
    assert.equal(rig.chaseUnit(sim, overview), null);
    assert.equal(rig.chaseUnit(sim, overview), null);
    assert.equal(overviewCount, 1);
    assert.equal(rig.followedUnitId, null);
    assert.equal(rig.activeCamera, camera);
    assert.equal(controls.enabled, true);
  }
});

test('复活点视角允许旋转和缩放，主动平移或按 Esc 结束等待', () => {
  const { win, camera, controls, rig, rotate, tick, press } = setup();
  rig.stopFollowing('respawn');
  assert.equal(rig.followedUnitId, null);
  assert.equal(rig.activeCamera, camera);
  assert.equal(controls.enabled, true);

  rotate(-300, 0);
  controls.dispatchEvent(new Event('change'));
  tick();
  assert.equal(rig.isRespawnView, true);
  assert.deepEqual(controls.target.toArray(), [1000, 0, 1000]);

  dispatch(win, 'keydown', { code: 'KeyW', repeat: true });
  assert.equal(rig.isRespawnView, true);
  dispatch(win, 'keydown', { code: 'KeyW' });
  assert.equal(rig.isRespawnView, false);
  dispatch(win, 'keyup', { code: 'KeyW' });

  rig.stopFollowing('respawn');
  controls.target.x += 20;
  controls.dispatchEvent(new Event('change'));
  assert.equal(rig.isRespawnView, false);

  rig.stopFollowing('respawn');
  press('forward');
  assert.equal(rig.isRespawnView, false);
  rig.clearInput();

  rig.stopFollowing('respawn');
  dispatch(win, 'keydown', { code: 'Escape' });
  assert.equal(rig.isRespawnView, false);
});
