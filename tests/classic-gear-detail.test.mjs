
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from '../lib/three/three.module.min.js';
import equipment from '../js/equipment-appearances.js';
import { classicGearModel, drawClassicGear } from '../js/classic-gear-models.js';
import { EquipmentDetail } from '../js/equipment-detail.js';
import { UnitFigures } from '../js/unit-figures.js';

const classicItems = equipment.appearances().filter(item => item.source
  && (item.grip || item.geometry.slot === 'head' || item.geometry.slot === 'shoulder'));
const identity = new Matrix4();

function renderItem(figures, item, detailed, dragon = false, side = 1) {
  for (const mesh of figures.meshes) mesh.count = 0;
  figures.equipmentDetail = detailed;
  figures.hitFlash = 0;
  figures.shade = 1;
  assert.equal(drawClassicGear(figures, figures.solid, identity, item, dragon, side), true, item.id);
  const instances = [];
  for (const [shape, mesh] of Object.entries(figures.solid)) {
    assert.ok(mesh.count <= mesh.instanceMatrix.count, item.id + ' ' + shape);
    for (let index = 0; index < mesh.count; index++) {
      const matrix = new Matrix4();
      mesh.getMatrixAt(index, matrix);
      assert.ok(matrix.elements.every(Number.isFinite), item.id);
      instances.push({ shape, matrix });
    }
  }
  return instances;
}

// Rasterize neutral silhouettes from the actual batch geometry. No palette or
// different camera framing can make two parts appear distinct for this test.
function silhouette(geometries, instances, view, extent) {
  const size = 48;
  const mask = new Uint8Array(size * size);
  const positions = [new Vector3(), new Vector3(), new Vector3()];
  const vertex = new Matrix4();
  const edge = (a, b, x, y) => (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
  for (const { shape, matrix } of instances) {
    const geometry = geometries[shape];
    vertex.multiplyMatrices(view, matrix);
    const attribute = geometry.attributes.position;
    const index = geometry.index;
    const count = index?.count ?? attribute.count;
    for (let face = 0; face < count; face += 3) {
      for (let corner = 0; corner < 3; corner++) {
        const point = positions[corner].fromBufferAttribute(attribute, index ? index.getX(face + corner) : face + corner);
        point.applyMatrix4(vertex);
        point.x = (0.5 + point.x / extent) * size;
        point.y = (0.5 + point.y / extent) * size;
      }
      const [a, b, c] = positions;
      const area = edge(a, b, c.x, c.y);
      if (Math.abs(area) < 1e-7) continue;
      const sign = Math.sign(area);
      const maxX = Math.min(size - 1, Math.floor(Math.max(a.x, b.x, c.x)));
      const maxY = Math.min(size - 1, Math.floor(Math.max(a.y, b.y, c.y)));
      for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))); y <= maxY; y++) {
        for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))); x <= maxX; x++) {
          if (edge(a, b, x + 0.5, y + 0.5) * sign >= 0 && edge(b, c, x + 0.5, y + 0.5) * sign >= 0
            && edge(c, a, x + 0.5, y + 0.5) * sign >= 0) mask[y * size + x] = 1;
        }
      }
    }
  }
  return mask;
}

test('46 件物品各有简化轮廓与精细结构，灰模远景也能区分', () => {
  assert.equal(classicItems.length, 46);
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const views = [identity, new Matrix4().makeRotationY(Math.PI / 2), new Matrix4().makeRotationY(Math.PI)];
  const groups = new Map();
  for (const item of classicItems) {
    const model = classicGearModel(item);
    assert.ok(model, item.id);
    const far = renderItem(figures, item, false);
    const near = renderItem(figures, item, true);
    assert.ok(far.length >= 3 && near.length > far.length, item.id);
    const group = item.grip ? item.model : item.geometry.slot;
    const extent = item.grip ? 37 : 10;
    const mask = views.flatMap(view => [...silhouette(figures.geometries, far, view, extent)]);
    const peers = groups.get(group) ?? [];
    for (const [id, previous] of peers) {
      assert.ok(mask.reduce((sum, pixel, i) => sum + Number(pixel !== previous[i]), 0) >= 5, item.id + ' 与 ' + id);
    }
    peers.push([item.id, mask]);
    groups.set(group, peers);
    if (!item.grip) {
      const dragonFar = renderItem(figures, item, false, true);
      const dragonNear = renderItem(figures, item, true, true);
      assert.ok(dragonNear.length > dragonFar.length, item.id);
    }
  }
  assert.equal(groups.get('head').length, 13);
  assert.equal(groups.get('shoulder').length, 13);
});

test('左右手成对造型在自己的挂点上互为镜像', () => {
  const figures = new UnitFigures(new Scene(), 1, { showIndicators: false });
  const reflection = new Matrix4().makeScale(-1, 1, 1);
  for (const [main, off] of [[32837, 32838], [18203, 18202]]) {
    const right = renderItem(figures, equipment.item('wow-' + main), true);
    const left = renderItem(figures, equipment.item('wow-' + off), true);
    assert.equal(right.length, left.length);
    for (const [index, piece] of right.entries()) {
      assert.equal(piece.shape, left[index].shape);
      const expected = new Matrix4().multiplyMatrices(reflection, piece.matrix).multiply(reflection);
      assert.ok(expected.elements.every((value, i) => Math.abs(value - left[index].matrix.elements[i]) < 1e-7));
    }
  }
});

test('细节档按投影大小保持滞回，跟随角色不占其他角色的 16 个名额', () => {
  const detail = new EquipmentDetail();
  const camera = new PerspectiveCamera(90, 1, 1, 1000);
  const view = { camera, viewportHeight: 800, followed: null };
  const unit = { id: 1, x: 0, y: 0 };
  const sample = () => ({ floor: 0, height: 30 });
  const at = (distance, units = [unit]) => {
    camera.position.set(0, 15, distance);
    camera.lookAt(0, 15, 0);
    return detail.update(units, view, sample);
  };
  assert.equal(at(155).size, 0);
  assert.ok(at(140).has(unit));
  assert.ok(at(155).has(unit));
  assert.equal(at(175).size, 0);

  const squad = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, x: 0, y: 0 }));
  const offscreen = { id: 0, x: 800, y: 0 };
  const crowd = [...squad, offscreen];
  const nearest = at(120, crowd);
  assert.deepEqual([...nearest], squad.slice(0, 16));
  view.followed = squad.at(-1);
  const selected = at(120, crowd);
  assert.equal(selected.size, 17);
  assert.ok(selected.has(view.followed));
  assert.ok(!selected.has(offscreen));
  assert.deepEqual([...at(250, crowd)], [view.followed]);
  assert.equal(detail.update([], undefined, sample).size, 0);
});
