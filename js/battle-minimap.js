import { MathUtils, Vector3 } from '../lib/three/three.module.min.js';

const TERRAIN_SIZE = 128;
const DRAW_SIZE = 320;
const FRAME_MS = 1000 / 30;
const SIDE_COLORS = { p: '#81c6ff', e: '#ff826d' };
const FRUSTUM_EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

export function minimapPoint(rect, field, clientX, clientY) {
  if (!rect.width || !rect.height) return null;
  return {
    x: MathUtils.clamp((clientX - rect.left) / rect.width, 0, 1) * field.w,
    z: MathUtils.clamp((clientY - rect.top) / rect.height, 0, 1) * field.h,
  };
}

export function cameraFootprint(camera, elevation) {
  camera.updateMatrixWorld();
  const corners = [-1, 1].flatMap(z => [[-1, 1], [1, 1], [1, -1], [-1, -1]]
    .map(([x, y]) => new Vector3(x, y, z).unproject(camera)));
  const points = [];
  for (const [start, end] of FRUSTUM_EDGES) {
    const a = corners[start], b = corners[end];
    if ((a.y >= elevation) !== (b.y >= elevation)) {
      points.push(a.clone().lerp(b, (elevation - a.y) / (b.y - a.y)));
    }
  }
  if (points.length < 3) return [];
  const center = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
  return points.sort((a, b) => Math.atan2(a.z - center.z, a.x - center.x)
    - Math.atan2(b.z - center.z, b.x - center.x));
}

function sizeCanvas(canvas, { w, h }, longestSide) {
  const scale = longestSide / Math.max(w, h);
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
}

function terrainImage(doc, sim, snowy) {
  const canvas = doc.createElement('canvas');
  sizeCanvas(canvas, sim.field, TERRAIN_SIZE);
  const { width, height } = canvas;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  const heights = new Float32Array(width * height);
  const water = new Uint8Array(heights.length);
  const { w, h } = sim.field;
  let low = Infinity, high = -Infinity;
  for (let row = 0; row < height; row++) {
    const z = (row + 0.5) * h / height;
    for (let col = 0; col < width; col++) {
      const x = (col + 0.5) * w / width;
      const index = row * width + col;
      const ground = sim.groundAt(x, z);
      heights[index] = ground;
      water[index] = sim.waterDepthAt?.(x, z) > 2;
      low = Math.min(low, ground);
      high = Math.max(high, ground);
    }
  }
  const shadow = snowy ? [42, 60, 67] : [34, 47, 32];
  const light = snowy ? [150, 175, 181] : [125, 144, 91];
  const waterColor = [42, 79, 101];
  const relief = Math.max(1, high - low);
  for (let index = 0; index < heights.length; index++) {
    const ground = heights[index];
    const west = heights[index % width ? index - 1 : index];
    const north = heights[index >= width ? index - width : index];
    const shade = MathUtils.clamp(0.18 + 0.65 * (ground - low) / relief
      + 2 * (west + north - ground * 2) / relief, 0, 1);
    for (let channel = 0; channel < 3; channel++) {
      image.data[index * 4 + channel] = water[index] ? waterColor[channel]
        : MathUtils.lerp(shadow[channel], light[channel], shade);
    }
    image.data[index * 4 + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

export class BattleMinimap {
  constructor(canvas, canNavigate, navigate) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.terrain = new Map();
    this.pointer = null;
    this.lastDraw = -Infinity;
    const doc = canvas.ownerDocument;
    const move = event => {
      const point = minimapPoint(canvas.getBoundingClientRect(), this.field, event.clientX, event.clientY);
      if (point) navigate(point.x, point.z);
    };
    canvas.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || this.pointer !== null || canvas.hidden || !canNavigate()) return;
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      this.pointer = event.pointerId;
      move(event);
    });
    canvas.addEventListener('pointermove', event => {
      if (event.pointerId !== this.pointer) return;
      if (canNavigate()) move(event);
      else this.cancelDrag();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, event => {
        if (event.pointerId === this.pointer) this.cancelDrag();
      });
    }
    doc.defaultView.addEventListener('blur', () => this.cancelDrag());
    doc.addEventListener('visibilitychange', () => this.cancelDrag());
    this.canNavigate = canNavigate;
  }

  cancelDrag() {
    const pointer = this.pointer;
    this.pointer = null;
    if (pointer !== null && this.canvas.hasPointerCapture(pointer)) this.canvas.releasePointerCapture(pointer);
  }

  render(now, { visible, sim, mode, camera, target, units, canSee }) {
    const { canvas, context } = this;
    canvas.hidden = !visible || !context;
    if (this.pointer !== null && (canvas.hidden || !this.canNavigate())) this.cancelDrag();
    if (canvas.hidden) return;
    if (this.sim !== sim) {
      this.cancelDrag();
      this.sim = sim;
      this.field = sim.field;
      this.lastDraw = -Infinity;
      sizeCanvas(canvas, sim.field, DRAW_SIZE);
    }
    if (now - this.lastDraw < FRAME_MS) return;
    this.lastDraw = now;

    const { width, height } = canvas;
    const { w, h } = sim.field;
    const xScale = width / w, zScale = height / h;
    const key = `${mode.id}:${w}:${h}`;
    if (!this.terrain.has(key)) {
      this.terrain.set(key, terrainImage(canvas.ownerDocument, sim, mode.id === 'frostpass'));
    }
    context.drawImage(this.terrain.get(key), 0, 0, width, height);

    const footprint = cameraFootprint(camera, target.y);
    if (footprint.length) {
      context.beginPath();
      footprint.forEach((point, index) => {
        if (index === 0) context.moveTo(point.x * xScale, point.z * zScale);
        else context.lineTo(point.x * xScale, point.z * zScale);
      });
      context.closePath();
      context.fillStyle = '#fff4c51c';
      context.strokeStyle = '#fff0b9';
      context.lineWidth = 2.5;
      context.fill();
      context.stroke();
    }

    for (const unit of units) {
      if (unit.dead) continue;
      context.beginPath();
      context.arc(unit.x * xScale, unit.y * zScale, 3.1, 0, Math.PI * 2);
      context.fillStyle = SIDE_COLORS[unit.side];
      context.fill();
    }
    for (const node of sim.nodes) {
      const point = node.flag ?? node;
      if (!canSee(point)) continue;
      this.drawObjective(point.x * xScale, point.y * zScale, node.assaultBy || node.owner, node.destroyed);
    }
    for (const flag of Object.values(sim.flags ?? {})) {
      if (!flag) continue;
      const point = flag.carrier ?? flag;
      if (!canSee(point)) continue;
      this.drawObjective(point.x * xScale, point.y * zScale, flag.side);
    }
  }

  drawObjective(x, y, side, destroyed) {
    const { context } = this;
    const radius = 6;
    context.beginPath();
    context.moveTo(x, y - radius);
    context.lineTo(x + radius, y);
    context.lineTo(x, y + radius);
    context.lineTo(x - radius, y);
    context.closePath();
    context.fillStyle = destroyed ? '#697269' : SIDE_COLORS[side] ?? '#e5cf93';
    context.strokeStyle = '#141a16';
    context.lineWidth = 2.5;
    context.fill();
    context.stroke();
  }
}
