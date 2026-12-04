import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, OctahedronGeometry } from '../lib/three/three.module.min.js';
import { SkillTrails, skillLegVisible, skillTrailLeg } from '../js/skill-trails.js';

const caster = { side: 'p' };
const enemy = { side: 'e' };
const from = { x: 0, y: 5, height: 14, floor: 'hall', unit: caster };
const to = { x: 32, y: 5, height: 15, floor: 'hall', unit: enemy };

test('轨迹使用出手时的实际三维坐标，沿路径移动并在结束后释放材质', () => {
  const root = new Group();
  const geometry = new OctahedronGeometry(1);
  const trails = new SkillTrails(root, geometry);
  const leg = skillTrailLeg(from, to, true);
  assert.deepEqual(leg.points[0].toArray(), [0, 14, 5]);
  assert.ok(leg.points[1].y > 15);
  assert.deepEqual(leg.points[2].toArray(), [32, 15, 5]);

  const event = { travelStyle: 'slash' };
  trails.add(event, 'physical', [leg], () => true);
  trails.add(event, 'physical', [leg], () => true);
  assert.equal(root.children.length, 1);
  const [streak] = root.children;
  assert.equal(streak.material.depthTest, true);
  assert.equal(streak.material.depthWrite, false);
  let disposed = 0;
  streak.material.addEventListener('dispose', () => disposed++);
  trails.update(0.02, () => true);
  const start = streak.position.clone();
  trails.update(0.09, () => true);
  assert.ok(streak.position.x > start.x);
  trails.update(0.15, () => true);
  trails.update(0.01, () => true);
  assert.equal(trails.has(event), false);
  assert.equal(root.children.length, 0);
  assert.equal(disposed, 1);
  geometry.dispose();
});

test('按楼层、遮挡和潜行过滤每段轨迹，隐藏一跳仍可播放后来可见的弹射', () => {
  const hidden = { ...to, x: 18, unit: { ...enemy, stealth: true } };
  const upper = { ...to, floor: 'roof' };
  const other = { ...to, x: 57 };
  const viewer = { side: 'p' };
  let wall = false;
  const sim = {
    isHidden: () => true,
    projectileSight: ({ origin, originHeight }, target) => origin.floor === target.floor && originHeight >= 12 && !wall,
  };
  const canSee = point => point.x >= 0;
  const visible = leg => skillLegVisible(leg, viewer, sim, canSee);
  assert.equal(visible(skillTrailLeg(from, hidden)), false);
  assert.equal(visible(skillTrailLeg(from, upper)), false);
  assert.equal(visible(skillTrailLeg({ ...from, x: -1 }, to)), false);
  wall = true;
  assert.equal(visible(skillTrailLeg(from, to)), false);
  wall = false;

  const root = new Group();
  const geometry = new OctahedronGeometry(1);
  const trails = new SkillTrails(root, geometry);
  const event = {};
  trails.add(event, 'water', [skillTrailLeg(hidden, to), skillTrailLeg(to, other)], visible);
  trails.update(0.13, visible);
  assert.equal(root.children[0].visible, false);
  trails.update(0.03, visible);
  assert.equal(root.children[0].visible, true);
  trails.clear();
  assert.equal(root.children.length, 0);
  assert.equal(trails.has(event), false);
  geometry.dispose();
});
