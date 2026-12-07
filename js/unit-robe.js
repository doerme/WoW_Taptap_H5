import { BufferGeometry, Float32BufferAttribute, MathUtils } from '../lib/three/three.module.min.js';

export const ROBE_WIDTH = 8.25;

const SIDES = 20;
const WAIST = 13.38;
const HEM = 1.45;
const TRIM_RING = 5;
// Half widths and depths in biped space. The last ring turns the hem inward.
const PROFILE = [
  [WAIST, 3.11, 2.58],
  [12.28, 3.33, 2.73],
  [9.65, 3.71, 2.92],
  [7.05, 4.02, 3.20],
  [4.35, 4.31, 3.36],
  [2.06, 4.48, 3.46],
  [HEM, 4.54, 3.54],
  [HEM + 0.10, 4.36, 3.34],
];

const rounded = value => Math.sign(value) * Math.abs(value) ** 0.75;

function robeSections() {
  const base = [], forward = [], backward = [], sway = [], seated = [], riding = [];
  for (const [height, radiusX, radiusZ] of PROFILE) {
    const drop = (WAIST - height) / (WAIST - HEM);
    const bend = drop * (0.78 + 0.22 * drop);
    const lip = height === HEM + 0.10 ? 0.17 : 0;
    for (let side = 0; side < SIDES; side++) {
      const angle = side * Math.PI * 2 / SIDES;
      const across = rounded(Math.sin(angle));
      const depth = rounded(Math.cos(angle));
      const front = Math.max(0, depth);
      const rear = Math.max(0, -depth);
      const pleat = (0.13 * Math.cos(6 * angle) + 0.07 * Math.cos(8 * angle)) * drop;
      const x = across * (radiusX + pleat);
      const y = height + drop * (0.18 * Math.abs(depth) + 0.11 * Math.cos(4 * angle));
      const z = depth * (radiusZ + pleat) + 0.09;
      base.push(x, y, z);
      forward.push(x, y + bend * front * 0.28, z + bend * front * 5.3);
      backward.push(x, y + bend * rear * 0.38, z - bend * rear * 6.3);
      sway.push(x + bend * 0.32, y + bend * across * 0.16, z - bend * across * 0.65);

      const seatHem = 8.40 + 1.12 * front + 0.34 * rear + lip;
      seated.push(x, MathUtils.lerp(y, seatHem, drop),
        z + drop ** 0.63 * (2.58 + 3.05 * front + 1.35 * rear - lip * depth));

      const saddleHem = 12.67 + 0.54 * rear - 5.65 * Math.abs(across) ** 4 + lip;
      riding.push(x + across * drop ** 0.68 * (3.42 - lip),
        MathUtils.lerp(y, saddleHem, drop),
        z + drop * (0.47 * front - 0.45 * rear - lip * depth));
    }
  }
  return { base, targets: [forward, backward, sway, seated, riding] };
}

const indicesBetween = (start, end) => {
  const indices = [];
  for (let ring = start; ring < end; ring++) {
    for (let side = 0; side < SIDES; side++) {
      const a = ring * SIDES + side;
      const b = ring * SIDES + (side + 1) % SIDES;
      indices.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
    }
  }
  return indices;
};

export function createRobeGeometries() {
  const { base, targets } = robeSections();
  const indices = indicesBetween(0, PROFILE.length - 1);
  const surface = positions => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry.attributes;
  };
  const rest = surface(base);
  const morphs = targets.map(surface);
  const relative = (shape, name) => new Float32BufferAttribute(
    shape[name].array.map((value, index) => value - rest[name].array[index]), 3,
  );
  // Both batches use the same vertices and normals on either side of the trim seam.
  const positions = morphs.map(shape => relative(shape, 'position'));
  const normals = morphs.map(shape => relative(shape, 'normal'));
  const section = (start, end) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', rest.position);
    geometry.setAttribute('normal', rest.normal);
    geometry.setIndex(indicesBetween(start, end));
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = positions;
    geometry.morphAttributes.normal = normals;
    return geometry;
  };
  return {
    robeCloth: section(0, TRIM_RING),
    robeTrim: section(TRIM_RING, PROFILE.length - 1),
  };
}

export function createRobeMorph() {
  return { morphTargetInfluences: new Float32Array(5) };
}

export function updateRobeMorph(morph, left, right, stride, mounted, sitting) {
  const weights = morph.morphTargetInfluences;
  weights.fill(0);
  if (mounted) weights[4] = 1;
  else if (sitting) weights[3] = 1;
  else {
    // The front and rear of the skirt can move independently as the legs pass.
    weights[0] = MathUtils.clamp((Math.max(left.z, right.z) - 0.30) / 3.20, 0, 1);
    weights[1] = MathUtils.clamp((-Math.min(left.z, right.z) - 0.38) / 5.25, 0, 1);
    weights[2] = stride * 0.55;
  }
}
