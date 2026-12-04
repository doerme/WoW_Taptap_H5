import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Vector3 } from '../lib/three/three.module.min.js';
import { BattleCamera } from '../js/battle-camera.js';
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
  let hitButton;
  const doc = Object.assign(new EventTarget(), {
    defaultView: win,
    querySelector: () => null,
    elementFromPoint: () => hitButton,
  });
  const buttons = Object.fromEntries(DIRECTIONS.map(([direction]) => [direction, makeButton(direction)]));
  const pad = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    querySelectorAll: () => Object.values(buttons),
  });
  const container = Object.assign(new EventTarget(), { ownerDocument: doc });
  const controls = Object.assign(new EventTarget(), {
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
  const sim = { groundAt: () => 0, elevationAt: () => 0, unitById: () => null };

  function tick() {
    const previousTarget = controls.target.clone();
    rig.update(FRAME_SECONDS, sim, 2000, 2000);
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

  return { win, buttons, container, camera, controls, rig, sim, rotate, tick, press, release };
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

test('背后镜头遇到墙壁立即收近，遮挡移开后平滑回拉', () => {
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
  rig.updateChasePose(pose, 0, 1 / 60, occlusion);
  assert.ok(rig.chaseDistance > blocked && rig.chaseDistance < open);
  rig.updateChasePose(pose, 0, 2, occlusion);
  assert.ok(Math.abs(rig.chaseDistance - open) < 1e-4);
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
