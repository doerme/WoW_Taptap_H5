import * as THREE from '../lib/three/three.module.min.js';

const octagon = [
  [-0.26, -0.5], [0.26, -0.5], [0.5, -0.26], [0.5, 0.26],
  [0.26, 0.5], [-0.26, 0.5], [-0.5, 0.26], [-0.5, -0.26],
];
const stoneRoof = [[-0.5, 1], [-0.21, 0.98], [0.14, 0.76], [0.5, 0.27]];
const timberRoof = [[-0.5, 1], [-0.29, 0.95], [0.10, 0.64], [0.5, 0.08]];
const stoneSnow = [[-0.035, 0.87], ...stoneRoof.slice(2)];
const timberSnow = [[-0.018, 0.734], ...timberRoof.slice(2)];

function layeredOctagon(profile, snow = false) {
  const rings = profile.map(([y, radius], level) => octagon.map(([x, z], corner) => {
    const fringe = snow && level === 0 ? Math.sin(corner * 4.7) * 0.022 : 0;
    return [x * radius * (1.012 + fringe), y + fringe, z * radius * (1.012 + fringe)];
  }));
  const vertices = [];
  const face = (a, b, c) => vertices.push(...a, ...b, ...c);
  for (let level = 1; level < rings.length; level++) {
    const lower = rings[level - 1], upper = rings[level];
    for (let i = 0; i < octagon.length; i++) {
      const next = (i + 1) % octagon.length;
      face(lower[i], upper[i], lower[next]);
      face(lower[next], upper[i], upper[next]);
    }
  }
  const bottom = rings[0], top = rings.at(-1);
  for (let i = 1; i < octagon.length - 1; i++) {
    face(bottom[0], bottom[i], bottom[i + 1]);
    face(top[0], top[i + 1], top[i]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function dressedBlock() {
  const outline = new THREE.Shape([
    [-0.50, -0.31], [-0.41, -0.46], [0.35, -0.50], [0.49, -0.29],
    [0.50, 0.32], [0.36, 0.46], [-0.35, 0.50], [-0.49, 0.32],
  ].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

export const architectureShapes = {
  quoin: dressedBlock,
  octagon: () => layeredOctagon([[-0.5, 1], [0.5, 1]]),
  battered: () => layeredOctagon([[-0.5, 1], [0.5, 0.81]]),
  stoneRoof: () => layeredOctagon(stoneRoof),
  stoneDrift: () => layeredOctagon(stoneSnow, true),
  timberRoof: () => layeredOctagon(timberRoof),
  timberDrift: () => layeredOctagon(timberSnow, true),
  glow: () => new THREE.BoxGeometry(),
};

export function stoneCourses(batch, wall, base, height, colors, course = 7.2) {
  const { a, b, thickness } = wall;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const yaw = -Math.atan2(b.y - a.y, b.x - a.x);
  const rows = Math.max(1, Math.round(height / course));
  const spacing = length / Math.max(1, Math.round(length / 14));
  const seed = Math.floor(a.x * 3 + a.y * 5 + base);
  for (let row = 0; row < rows; row++) {
    let column = 0;
    for (let start = row % 2 ? -spacing * 0.42 : 0; start < length; start += spacing) {
      const left = Math.max(0, start), right = Math.min(length, start + spacing);
      if (right - left < 1.4) continue;
      const t = (left + right) / (2 * length);
      const variation = (seed + row * 7 + column * 11) % colors.length;
      batch.add('quoin', colors[variation], a.x + (b.x - a.x) * t,
        base + height * (row + 0.5) / rows, a.y + (b.y - a.y) * t,
        right - left - 0.36, height / rows - 0.42, thickness + 0.8 + (column % 3) * 0.28, yaw);
      column++;
    }
  }
}

export function timberFrame(batch, wall, base, height, color) {
  const { a, b, thickness } = wall;
  const dx = b.x - a.x, dz = b.y - a.y;
  const length = Math.hypot(dx, dz), yaw = -Math.atan2(dz, dx);
  const bays = Math.max(1, Math.round(length / 19));
  for (const lift of [2, height - 2]) {
    batch.add('box', color, (a.x + b.x) / 2, base + lift, (a.y + b.y) / 2, length + 2, 4, thickness + 3, yaw);
  }
  for (let i = 0; i <= bays; i++) {
    batch.add('box', color, a.x + dx * i / bays, base + height / 2, a.y + dz * i / bays,
      3.4, height + 0.7, thickness + 3.5, yaw);
    if (i === bays || length / bays < 10) continue;
    const span = length / bays;
    const t = (i + 0.5) / bays;
    const brace = Math.atan2(span, height) * (i % 2 ? 1 : -1);
    batch.add('box', color, a.x + dx * t, base + height / 2, a.y + dz * t,
      2.7, Math.hypot(span, height), thickness + 2.3, yaw, brace);
  }
}

export function canopy(batch, material, snow, x, base, z, width, depth, height, timber = false) {
  batch.add(timber ? 'timberRoof' : 'stoneRoof', material, x, base + height / 2, z, width, height, depth);
  batch.add(timber ? 'timberDrift' : 'stoneDrift', snow, x, base + height / 2 + 0.85, z, width, height, depth);
  if (!timber) return;
  for (const [cornerX, cornerZ] of octagon) {
    const dx = cornerX * width, dz = cornerZ * depth;
    const run = Math.hypot(dx, dz) * 0.238;
    const rise = height * 0.31;
    batch.add('box', 0x8b634d, x + dx * 0.842, base + height * 0.385, z + dz * 0.842,
      1.75, 1.9, Math.hypot(run, rise), Math.atan2(-dx, -dz), 0, -Math.atan2(rise, run));
  }
}

export function stonePortal(batch, rock, stone, x, base, z, width, height, depth, yaw) {
  batch.add('arch', rock, x, base + height / 2, z, width, height, depth, yaw);
  const nx = Math.sin(yaw), nz = Math.cos(yaw);
  const offset = depth / 2 + 0.5;
  for (let i = 0; i <= 8; i++) {
    const angle = Math.PI * (i + 0.5) / 9;
    const along = Math.cos(angle) * width * 0.40;
    batch.add('quoin', stone[i % stone.length], x + along * nz + nx * offset,
      base + Math.sin(angle) * height * 0.86, z - along * nx + nz * offset,
      width * (i === 4 ? 0.115 : 0.084), height * (i === 4 ? 0.22 : 0.16), 3.2, yaw, angle - Math.PI / 2);
  }
}

export function windowInset(batch, x, y, z, width, height, yaw, light) {
  const nx = Math.sin(yaw), nz = Math.cos(yaw);
  batch.add('quoin', 0x283640, x, y, z, width + 3.2, height + 4, 2.1, yaw);
  batch.add('glow', light, x + nx * 1.13, y + 0.2, z + nz * 1.13, width, height, 0.28, yaw);
  batch.add('box', 0x37454d, x + nx * 1.45, y + 0.2, z + nz * 1.45, 0.85, height, 0.32, yaw);
  batch.add('box', 0x78878a, x + nx * 0.9, y - height / 2 - 1.2, z + nz * 0.9,
    width + 4, 2, 3.2, yaw);
}

export function lantern(batch, x, y, z) {
  batch.add('octagon', 0x3e4647, x, y - 3.9, z, 5.4, 1.2, 5.4);
  batch.add('glow', 0xffbe71, x, y, z, 3.8, 6.1, 3.8);
  batch.add('battered', 0x424746, x, y + 3.8, z, 5.7, 1.8, 5.7);
  for (const dx of [-2, 2]) {
    for (const dz of [-2, 2]) batch.add('box', 0x40484d, x + dx, y, z + dz, 0.65, 6.3, 0.65);
  }
}

export function bannerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 144;
  const ink = canvas.getContext('2d');
  const cloth = ink.createLinearGradient(0, 0, 96, 0);
  cloth.addColorStop(0, '#b7b7b7');
  cloth.addColorStop(0.43, '#eeeeee');
  cloth.addColorStop(0.70, '#cccccc');
  cloth.addColorStop(1, '#ababab');
  ink.fillStyle = cloth;
  ink.beginPath();
  ink.moveTo(3, 0);
  ink.lineTo(93, 0);
  ink.lineTo(91, 129);
  ink.lineTo(62, 138);
  ink.lineTo(47, 132);
  ink.lineTo(30, 144);
  ink.lineTo(5, 133);
  ink.closePath();
  ink.fill();
  ink.globalCompositeOperation = 'source-atop';
  ink.strokeStyle = 'rgba(55,55,55,.16)';
  for (let line = 2; line < 144; line += 3) {
    ink.beginPath();
    ink.moveTo(3, line);
    ink.lineTo(93, line);
    ink.stroke();
  }
  ink.strokeStyle = '#f8f8f8';
  ink.lineWidth = 2;
  ink.setLineDash([4, 3]);
  ink.strokeRect(9, 5, 78, 120);
  ink.setLineDash([]);
  ink.strokeStyle = '#747474';
  ink.lineWidth = 8;
  ink.beginPath();
  ink.moveTo(20, 81);
  ink.lineTo(48, 56);
  ink.lineTo(76, 81);
  ink.moveTo(27, 96);
  ink.lineTo(48, 77);
  ink.lineTo(69, 96);
  ink.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
