import { BufferGeometry, Float32BufferAttribute } from '../lib/three/three.module.min.js';

const SHELLS = {
  muzzleUpper: [
    [0, 0, 0.12, 0, 0], [0.09, 0.48, 0.10, 0.52, 0.11], [0.27, 0.50, 0.025, 0.48, 0.085],
    [0.57, 0.39, 0.018, 0.34, 0.065], [0.80, 0.35, 0.048, 0.245, 0.075],
    [0.94, 0.25, 0.068, 0.14, 0.075], [1, 0, 0.12, 0, 0],
  ],
  muzzleLower: [
    [0, 0, -0.04, 0, 0], [0.10, 0.435, -0.04, 0.09, 0.22], [0.30, 0.45, -0.072, 0.08, 0.27],
    [0.59, 0.35, -0.064, 0.08, 0.19], [0.82, 0.295, -0.038, 0.07, 0.13],
    [0.94, 0.19, -0.016, 0.065, 0.08], [0.975, 0, -0.01, 0, 0],
  ],
  dragonUpper: [
    [0, 0, 0.12, 0, 0], [0.10, 0.48, 0.12, 0.42, 0.105], [0.30, 0.50, 0.045, 0.52, 0.065],
    [0.56, 0.40, 0.012, 0.40, 0.05], [0.80, 0.33, 0.035, 0.28, 0.06],
    [0.945, 0.245, 0.077, 0.19, 0.07], [1, 0, 0.13, 0, 0],
  ],
  dragonLower: [
    [0, 0, -0.07, 0, 0], [0.10, 0.44, -0.04, 0.11, 0.26], [0.30, 0.46, -0.055, 0.09, 0.32],
    [0.58, 0.36, -0.058, 0.08, 0.21], [0.81, 0.29, -0.034, 0.07, 0.115],
    [0.94, 0.21, -0.005, 0.06, 0.08], [0.98, 0, 0.035, 0, 0],
  ],
  beakUpper: [
    [0, 0, 0.12, 0, 0], [0.13, 0.43, 0.07, 0.53, 0.09], [0.38, 0.49, 0.048, 0.53, 0.12],
    [0.65, 0.35, -0.02, 0.34, 0.12], [0.85, 0.20, -0.12, 0.25, 0.105],
    [0.96, 0.085, -0.26, 0.13, 0.05], [1, 0, -0.36, 0, 0],
  ],
  beakLower: [
    [0, 0, -0.06, 0, 0], [0.13, 0.39, -0.05, 0.10, 0.19], [0.38, 0.42, -0.09, 0.085, 0.17],
    [0.65, 0.29, -0.15, 0.095, 0.14], [0.84, 0.135, -0.22, 0.09, 0.075], [0.93, 0, -0.28, 0, 0],
  ],
};

export const MOUTH_PARTS = { muzzleUpper: 2, muzzleLower: 3, dragonUpper: 1, dragonLower: 2, beakUpper: 1, beakLower: 1 };
const MOUTHS = {
  mammal: ['muzzleUpper', 'muzzleLower'],
  dragon: ['dragonUpper', 'dragonLower'],
  bird: ['beakUpper', 'beakLower'],
};

export function makeMouthGeometry(shape) {
  // Each section describes the lip line and the rounded surfaces above and below it.
  const [root, ...sections] = SHELLS[shape];
  const tip = sections.pop();
  const upper = shape.endsWith('Upper');
  const sides = 12;
  const positions = [0, root[2], root[0]], colors = [0.85, 0.85, 0.85], indices = [];
  for (const [z, width, lip, crown, base] of sections) {
    for (let side = 0; side < sides; side++) {
      const angle = 2 * Math.PI * side / sides;
      const lateral = Math.cos(angle), vertical = Math.sin(angle);
      const x = width * Math.sign(lateral) * Math.abs(lateral) ** 0.78;
      const y = lip + (vertical >= 0 ? crown : base) * vertical;
      positions.push(x, y, z);
      const value = 0.69 + 0.31 * (upper ? Math.max(0, vertical) : Math.max(0, -vertical));
      colors.push(value, value, value);
    }
  }
  const end = positions.length / 3;
  positions.push(0, tip[2], tip[0]);
  colors.push(0.74, 0.74, 0.74);
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    indices.push(0, 1 + next, 1 + side);
    for (let ring = 0; ring < sections.length - 1; ring++) {
      const start = 1 + ring * sides;
      const a = start + side, b = start + next;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
    indices.push(end - sides + side, end - sides + next, end);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function drawMouth(rig, batch, parent, kind, coat, chin, y, z, w, h, d, tilt = 0, opening = 0) {
  const [upper, lower] = MOUTHS[kind];
  rig.drawPart(batch, parent, upper, coat, 0, y, z, w, h, d, tilt);
  rig.drawPart(batch, parent, lower, chin, 0, y, z, w, h, d, tilt + opening);
  if (opening > 0.07 && kind !== 'bird') {
    rig.drawPart(batch, parent, lower, 0x3c2528, 0, y - 0.10, z, w * 0.83, h * 0.74, d * 0.82, tilt + opening * 0.5);
  }
}
