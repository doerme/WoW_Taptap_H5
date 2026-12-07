import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Vector3 } from '../lib/three/three.module.min.js';

const WINGS = [
  { side: -1, membrane: 'wingMembraneLeft', bones: 'wingBonesLeft' },
  { side: 1, membrane: 'wingMembraneRight', bones: 'wingBonesRight' },
];
export const WING_PARTS = Object.fromEntries(WINGS.flatMap(({ membrane, bones }) => [[membrane, 1], [bones, 1]]));
export const WING_MEMBRANES = new Set(WINGS.map(({ membrane }) => membrane));

const shoulder = new Vector3();
const elbow = new Vector3(2.05, 4.2, -0.62);
const wrist = new Vector3(6.15, 7.45, -1.27);
const curveFromWrist = (...points) => new CatmullRomCurve3([wrist, ...points.map(point => new Vector3(...point))]);
const fingers = [
  curveFromWrist([9.9, 8.4, -1.78], [13.4, 5.4, -2.52], [14.2, -2.6, -3.58]),
  curveFromWrist([9.1, 5.85, -1.56], [10.65, 1.45, -2.13], [11.1, -5.9, -2.76]),
  curveFromWrist([7.0, 4.3, -1.3], [7.56, -1.0, -1.72], [7.25, -7.7, -2.19]),
  curveFromWrist([5.1, 3.1, -0.98], [4.45, -1.25, -1.05], [3.95, -6.7, -1.48]),
];
const attachment = new CatmullRomCurve3([wrist, elbow, shoulder, new Vector3(-0.23, -5.1, 0.46)]);
const thumb = curveFromWrist([6.52, 8.4, -1.25], [7.12, 8.85, -1.34]);
const depthAxis = new Vector3(0, 0, 1);

function geometryFor(side, positions, indices, colors) {
  if (side < 0) {
    for (let i = 0; i < positions.length; i += 3) positions[i] *= -1;
    for (let i = 0; i < indices.length; i += 3) {
      [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  if (colors) geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function membraneGeometry(side) {
  const rows = 8, columns = 6;
  const positions = [], indices = [], colors = [];
  const boundaries = [...fingers, attachment];
  const a = new Vector3(), b = new Vector3(), vertex = new Vector3();
  for (let bay = 0; bay < boundaries.length - 1; bay++) {
    const base = positions.length / 3;
    positions.push(wrist.x, wrist.y, wrist.z);
    colors.push(0.54, 0.54, 0.54);
    const scallop = bay === boundaries.length - 2 ? 0.27 : 0.33;
    for (let row = 1; row <= rows; row++) {
      const along = row / rows;
      for (let column = 0; column <= columns; column++) {
        const across = column / columns;
        const bow = Math.sin(Math.PI * across);
        // Pull the trailing edge inward between the finger tips and bow the membrane in depth.
        const reach = along * (1 - scallop * bow);
        boundaries[bay].getPoint(reach, a);
        boundaries[bay + 1].getPoint(reach, b);
        vertex.lerpVectors(a, b, across);
        vertex.z -= 0.82 * bow * Math.sin(Math.PI * reach);
        positions.push(vertex.x, vertex.y, vertex.z);
        const tint = 0.53 + 0.33 * bow + 0.10 * Math.sin(Math.PI * reach) - 0.10 * along ** 8;
        colors.push(tint, tint, tint);
      }
    }
    for (let column = 0; column < columns; column++) {
      const first = base + 1 + column;
      indices.push(base, first + 1, first);
      for (let row = 0; row < rows - 1; row++) {
        const next = first + row * (columns + 1);
        const outer = next + columns + 1;
        indices.push(next, next + 1, outer, next + 1, outer + 1, outer);
      }
    }
  }
  return geometryFor(side, positions, indices, colors);
}

function boneGeometry(side) {
  const positions = [], indices = [];
  const center = new Vector3(), tangent = new Vector3();
  const normal = new Vector3(), binormal = new Vector3(), vertex = new Vector3();
  const sides = 6;
  function addBone(curve, segments, startRadius, endRadius, end = 1) {
    const base = positions.length / 3;
    for (let row = 0; row <= segments; row++) {
      const progress = row / segments;
      curve.getPoint(progress * end, center);
      curve.getTangent(progress * end, tangent);
      normal.crossVectors(tangent, depthAxis).normalize();
      binormal.crossVectors(tangent, normal);
      const radius = startRadius + (endRadius - startRadius) * progress;
      for (let column = 0; column < sides; column++) {
        const angle = 2 * Math.PI * column / sides;
        vertex.copy(center).addScaledVector(normal, radius * Math.cos(angle))
          .addScaledVector(binormal, radius * Math.sin(angle));
        positions.push(vertex.x, vertex.y, vertex.z);
      }
    }
    for (let row = 0; row < segments; row++) {
      for (let column = 0; column < sides; column++) {
        const near = base + row * sides + column;
        const next = base + row * sides + (column + 1) % sides;
        indices.push(near, next, near + sides, next, next + sides, near + sides);
      }
    }
  }
  addBone(attachment, 10, 0.48, 0.72, 2 / 3);
  for (const [index, finger] of fingers.entries()) addBone(finger, 12, 0.38 - index * 0.06, 0.025);
  addBone(thumb, 5, 0.29, 0.025);
  return geometryFor(side, positions, indices);
}

export function createWingGeometries() {
  const geometries = {};
  for (const { side, membrane, bones } of WINGS) {
    geometries[membrane] = membraneGeometry(side);
    geometries[bones] = boneGeometry(side);
  }
  return geometries;
}

export function drawDracthyrWings(rig, batch, skin, stride, spread) {
  for (const { side, membrane, bones } of WINGS) {
    const wing = rig.setPivot(side * 1.88, 20.6, -1.93, -0.06 - spread * 0.10,
      side * (-0.34 + spread * 0.43 + stride * 0.06), side * (1.08 - spread * 0.94));
    rig.drawPart(batch, wing, membrane, skin.membrane, 0, 0, 0, 1, 1, 1);
    rig.drawPart(batch, wing, bones, skin.scaleDark, 0, 0, 0, 1, 1, 1);
  }
}
