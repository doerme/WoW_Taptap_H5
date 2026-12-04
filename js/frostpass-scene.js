import * as THREE from '../lib/three/three.module.min.js';
import {
  beveledFootprint, bridgeDeckAt, captainPosts, contains, containsBeveled, crossings, elevationAt, forts, frostpassBounds,
  groundAt, iceAt, landmarks, ledgeBoardwalk, mineEntrances, mineFloorAt, mineInteriors, objectives, passes,
  playableBounds, riverCenterAt,
  pineGorgeRoad, riverHalfWidthAt, roadSegments, terrainElevationAt as sceneryElevation, towerBuildings,
  valleyCenterAt, valleyHalfWidthAt, westSummit,
} from './frostpass-layout.js';
import { architectureShapes, bannerTexture, canopy, lantern, stoneCourses, stonePortal, timberFrame,
  windowInset } from './frostpass-architecture.js';
import { elevationAt as worldElevationAt, frostpassExpansion, frostpassScale, groundAt as worldGroundAt } from './frostpass-map.js';
import { unitModelHeight } from './unit-forms.js';

const sideColor = { p: 0x58b8ed, e: 0xe56542, neutral: 0xa2a8a7 };
const snow = 0xd8e8ef;
const shades = {
  p: { wall: 0x7b92a0, dark: 0x485d6c, trim: 0xaebfc8, roof: 0x344f6e,
    stone: [0x748c9c, 0x69818e, 0x8fa3ad, 0x7f979d, 0x687f91], window: 0x9bb7b5 },
  e: { wall: 0x6b5848, dark: 0x3e302b, trim: 0xa47a58, roof: 0x824337,
    stone: [0x5d666a, 0x6b7170, 0x76807f, 0x545f64, 0x687273], window: 0xffb779 },
};

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const ford = crossings.find(crossing => crossing.kind === 'ford');
const [snowfield, ridgeShelf] = landmarks;
const mines = Object.values(mineInteriors);
const roofSnowCover = 0.74;
const hipRidge = 0.26;
const hipSnowDepth = 2 * (hipRidge + (0.5 - hipRidge) * roofSnowCover);

function randomSequence(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function createGable() {
  const outline = new THREE.Shape();
  outline.moveTo(-0.5, -0.5);
  outline.lineTo(0.5, -0.5);
  outline.lineTo(0, 0.5);
  outline.closePath();
  return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

function createHippedRoof(ridge = hipRidge) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5,
    0, 0.5, -ridge, 0, 0.5, ridge,
  ], 3));
  geometry.setIndex([0, 4, 1, 1, 4, 5, 1, 5, 2, 2, 5, 3, 3, 5, 4, 3, 4, 0, 0, 1, 2, 0, 2, 3]);
  const roof = geometry.toNonIndexed();
  geometry.dispose();
  roof.computeVertexNormals();
  return roof;
}

function createArch() {
  const outline = new THREE.Shape();
  outline.moveTo(-0.5, 0.5);
  outline.lineTo(-0.5, -0.5);
  for (let step = 0; step <= 10; step++) {
    const angle = Math.PI * (1 - step / 10);
    outline.lineTo(0.36 * Math.cos(angle), -0.5 + 0.79 * Math.sin(angle));
  }
  outline.lineTo(0.5, -0.5);
  outline.lineTo(0.5, 0.5);
  outline.closePath();
  return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

function createRidge() {
  const perimeter = [
    [-0.60, -0.23], [-0.25, -0.51], [0.36, -0.42], [0.55, 0.05],
    [0.28, 0.51], [-0.13, 0.44], [-0.49, 0.32],
  ];
  const heights = [0.16, 0.30, 0.10, 0.24, -0.13, 0.19, 0.26];
  const peak = [0.10, 0.52, 0.04];
  const vertices = [], colors = [];
  const rock = [0x8e9ca5, 0x778893, 0x9aa9af].map(value => new THREE.Color(value));
  const frost = [0xc8d8de, 0xe4edf0, 0xd8e4e7].map(value => new THREE.Color(value));
  function face(a, b, c, shade) {
    vertices.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(shade.r, shade.g, shade.b);
  }
  for (let i = 0; i < perimeter.length; i++) {
    const next = (i + 1) % perimeter.length;
    const [x1, z1] = perimeter[i], [x2, z2] = perimeter[next];
    const lowerA = [x1, -0.5, z1], lowerB = [x2, -0.5, z2];
    const upperA = [x1 * 0.52 + 0.05, heights[i], z1 * 0.54 - 0.08];
    const upperB = [x2 * 0.52 + 0.05, heights[next], z2 * 0.54 - 0.08];
    face(lowerA, upperA, lowerB, rock[i % 3]);
    face(lowerB, upperA, upperB, rock[(i + 1) % 3]);
    face(upperA, peak, upperB, frost[i % 3]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function createBough() {
  const tips = Array.from({ length: 14 }, (_, i) => {
    const turn = i * Math.PI / 7;
    const radius = i % 2 ? 0.32 : 0.46 + 0.045 * Math.sin(i * 4.1);
    return [Math.cos(turn) * radius, -0.38 + 0.09 * Math.cos(i * 3.2), Math.sin(turn) * radius];
  });
  const vertices = [];
  for (let i = 0; i < tips.length; i++) {
    const next = tips[(i + 1) % tips.length];
    vertices.push(...tips[i], 0.03, 0.51, -0.04, ...next, 0, -0.43, 0, ...tips[i], ...next);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const shapeGeometry = {
  ...architectureShapes,
  box: () => new THREE.BoxGeometry(),
  fir: () => new THREE.ConeGeometry(0.5, 1, 6, 1),
  bough: createBough,
  pillar: () => new THREE.CylinderGeometry(0.46, 0.5, 1, 6),
  stone: () => new THREE.DodecahedronGeometry(0.6, 0),
  wheel: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  gable: createGable,
  hip: createHippedRoof,
  hipSnow: () => createHippedRoof(hipRidge / hipSnowDepth),
  arch: createArch,
  ridge: createRidge,
};

function mesh(root, geometry, material, x, y, z) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  object.receiveShadow = true;
  root.add(object);
  return object;
}

function newBatch() {
  const batches = new Map();
  const transform = new THREE.Object3D();
  return {
    add(kind, color, x, y, z, width, height, depth, yaw = 0, roll = 0, pitch = 0) {
      let entries = batches.get(kind);
      if (!entries) batches.set(kind, entries = []);
      transform.position.set(x, y, z);
      transform.rotation.set(pitch, yaw, roll, 'YXZ');
      transform.scale.set(width, height, depth);
      transform.updateMatrix();
      entries.push({ color, matrix: transform.matrix.clone() });
    },
    mount(root, castShadow = true) {
      const material = new THREE.MeshLambertMaterial();
      const tint = new THREE.Color();
      for (const [kind, entries] of batches) {
        const geometry = shapeGeometry[kind]();
        let surface = material;
        if (kind === 'glow') surface = new THREE.MeshBasicMaterial();
        if (geometry.hasAttribute('color')) surface = new THREE.MeshLambertMaterial({ vertexColors: true });
        const batch = new THREE.InstancedMesh(geometry, surface, entries.length);
        for (const [i, entry] of entries.entries()) {
          batch.setMatrixAt(i, entry.matrix);
          batch.setColorAt(i, tint.setHex(entry.color));
        }
        batch.castShadow = castShadow && kind !== 'glow';
        batch.receiveShadow = true;
        root.add(batch);
      }
    },
  };
}

function onRoad(x, z, padding = 0) {
  let traffic = 0;
  for (const { a, b, width } of roadSegments) {
    const limit = width * 0.58 + padding;
    if (x < Math.min(a.x, b.x) - limit || x > Math.max(a.x, b.x) + limit
      || z < Math.min(a.y, b.y) - limit || z > Math.max(a.y, b.y) + limit) continue;
    const dx = b.x - a.x, dz = b.y - a.y;
    const along = clamp(((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const distance = Math.hypot(x - a.x - dx * along, z - a.y - dz * along);
    traffic = Math.max(traffic, 1 - THREE.MathUtils.smoothstep(distance, limit * 0.43, limit));
  }
  return traffic;
}

function terrainSamples(outerMin, nearMin, nearMax, outerMax, anchors) {
  const points = [outerMin];
  function extendTo(end, step) {
    const start = points.at(-1);
    const pieces = Math.ceil((end - start) / step);
    for (let i = 1; i <= pieces; i++) points.push(lerp(start, end, i / pieces));
  }
  extendTo(nearMin - 255, 96);
  extendTo(nearMin, 24);
  extendTo(nearMax, 8);
  extendTo(nearMax + 255, 24);
  extendTo(outerMax, 96);
  return [...new Set([...points, ...anchors])].sort((a, b) => a - b);
}

function buildGround(root) {
  const { w, h } = frostpassBounds;
  const { minX, maxX, minY, maxY } = playableBounds;
  const horizon = h * 0.65;
  const masks = mines.flatMap(mine => [mine.cover, mine.mouth]);
  const xs = terrainSamples(-horizon, minX, maxX, w + horizon,
    [westSummit.x, ...masks.flatMap(mask => [mask.minX, mask.maxX])]);
  const zs = terrainSamples(minY - horizon, minY, maxY, maxY + horizon,
    [westSummit.y, ...masks.flatMap(mask => [mask.minY, mask.maxY])]);
  const positions = new Float32Array(xs.length * zs.length * 3);
  const colors = new Float32Array(positions.length);
  const normals = new Float32Array(positions.length);
  const faces = [];
  const covers = Object.fromEntries(mines.map(mine => [mine.id, []]));
  const drift = new THREE.Color(0xacbfca), fresh = new THREE.Color(0xecf1f0);
  const slate = new THREE.Color(0x485b6e), scree = new THREE.Color(0x675e57);
  const granite = new THREE.Color(0x84949d), ice = new THREE.Color(0x3d7898);
  const packedSnow = new THREE.Color(0xb8b8aa), trailEarth = new THREE.Color(0x8c795b);
  const heath = new THREE.Color(0x737366);
  const riverbank = new THREE.Color(0x77989e), frost = new THREE.Color(0xa9d1dc);
  const colour = new THREE.Color(), exposedRock = new THREE.Color(), trail = new THREE.Color();
  for (const [row, z] of zs.entries()) {
    const center = valleyCenterAt(z), halfWidth = valleyHalfWidthAt(z);
    const river = riverCenterAt(z), riverWidth = riverHalfWidthAt(z);
    const south = THREE.MathUtils.smoothstep(z, ford.y - 145, ford.y + 310);
    const upland = Math.max(1 - THREE.MathUtils.smoothstep(z, 390, crossings[0].y), south * 0.75);
    const fordSnow = 1 - THREE.MathUtils.smoothstep(Math.abs(z - ford.y), 9, ford.width * 0.63);
    const fieldZ = (z - snowfield.y) / 126;
    exposedRock.lerpColors(slate, scree, south);
    trail.lerpColors(packedSnow, trailEarth, south);
    for (const [column, x] of xs.entries()) {
      const elevation = sceneryElevation(x, z);
      const offset = (row * xs.length + column) * 3;
      positions[offset] = x;
      positions[offset + 1] = elevation;
      positions[offset + 2] = z;
      const dx = sceneryElevation(x + 8, z) - sceneryElevation(x - 8, z);
      const dz = sceneryElevation(x, z + 8) - sceneryElevation(x, z - 8);
      const slope = Math.hypot(dx, dz) / 16;
      const normal = 1 / Math.hypot(dx, 16, dz);
      normals[offset] = -dx * normal;
      normals[offset + 1] = 16 * normal;
      normals[offset + 2] = -dz * normal;
      const shoulder = Math.abs(x - center) - halfWidth;
      const detail = 1 - THREE.MathUtils.smoothstep(shoulder, 62, 312);
      const grain = 0.62 + 0.12 * Math.sin(x * 0.021 + z * 0.011)
        + detail * (0.11 * Math.cos(x * 0.019 - z * 0.049) + 0.075 * Math.sin((x + z) * 0.12));
      const shore = Math.abs(x - river);
      if (riverWidth > 0 && shore <= riverWidth) {
        colour.lerpColors(ice, frost, clamp((shore / riverWidth) ** 2 * 0.59 + grain * 0.19 + fordSnow * 0.49, 0, 1));
      } else {
        const fracture = Math.sin(elevation / 9 + z / 59 - x / 108 + Math.sin(x / 44 + z / 65) * 0.52);
        const shelf = THREE.MathUtils.smoothstep(fracture, -0.67, 0.63);
        const exposed = THREE.MathUtils.smoothstep(slope, 0.25, 1.05);
        const bank = riverWidth > 0 ? (1 - THREE.MathUtils.smoothstep(shore - riverWidth, 0, 24)) * (1 - fordSnow) : 0;
        const traffic = onRoad(x, z);
        const thaw = Math.sin(x / 44 + z / 73) * Math.cos(z / 56 - x / 126) + Math.sin(z / 22 + x / 28) * 0.24;
        const fieldX = (x - snowfield.x) / 91;
        const field = 1 - THREE.MathUtils.smoothstep(Math.hypot(fieldX, fieldZ), 0.32, 1);
        colour.lerpColors(drift, fresh, grain).lerp(exposedRock, exposed * (0.41 + shelf * 0.51));
        colour.lerp(granite, exposed * (1 - shelf) * (0.21 + upland * 0.23));
        colour.lerp(fresh, field * (1 - exposed) * (0.50 + 0.24 * Math.cos((x + z * 0.28) / 13)));
        colour.lerp(heath, THREE.MathUtils.smoothstep(thaw, 0.28, 0.94) * south * (1 - exposed) * 0.52);
        colour.lerp(riverbank, bank * 0.43).lerp(trail, traffic * (0.43 + south * 0.35 + grain * 0.13));
      }
      colour.multiplyScalar(0.92 + grain * 0.13).toArray(colors, offset);
      if (row === zs.length - 1 || column === xs.length - 1) continue;
      const cell = { x: (x + xs[column + 1]) / 2, y: (z + zs[row + 1]) / 2 };
      const mine = mines.find(mine => contains(mine.cover, cell));
      if (mine && contains(mine.mouth, cell)) continue;
      const layer = mine ? covers[mine.id] : faces;
      const a = row * xs.length + column, b = a + xs.length;
      if ((row + column) % 2) layer.push(a, b, a + 1, b, b + 1, a + 1);
      else layer.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const position = new THREE.BufferAttribute(positions, 3);
  const color = new THREE.BufferAttribute(colors, 3);
  const normal = new THREE.BufferAttribute(normals, 3);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  function mountSurface(indices) {
    const ground = new THREE.BufferGeometry().setAttribute('position', position)
      .setAttribute('color', color).setAttribute('normal', normal).setIndex(indices);
    return mesh(root, ground, material, 0, 0, 0);
  }
  mountSurface(faces);
  return Object.fromEntries(mines.map(mine => [mine.id, mountSurface(covers[mine.id])]));
}

function buildIceCracks(root) {
  const points = [];
  const random = randomSequence(59724);
  for (let z = 32; z < frostpassBounds.h - 25; z += 9 + random() * 16) {
    const width = riverHalfWidthAt(z);
    if (width < 6) continue;
    if (crossings.some(crossing => Math.abs(z - crossing.y) < crossing.width / 2 + 14)) continue;
    const border = random() < 0.5 ? -1 : 1;
    let x = riverCenterAt(z) + border * width * (0.36 + random() * 0.60);
    let current = z;
    for (let crack = 0; crack < 2 + random() * 3; crack++) {
      const nx = x - border * (4 + random() * 12), nz = current + (random() - 0.53) * 16;
      if (!iceAt(nx, nz)) break;
      points.push(x, groundAt(x, current) + 0.7, current, nx, groundAt(nx, nz) + 0.7, nz);
      x = nx;
      current = nz;
    }
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  root.add(new THREE.LineSegments(geometry,
    new THREE.LineBasicMaterial({ color: 0x335c77, transparent: true, opacity: 0.52, depthWrite: false })));
}

function buildAlpineScenery(subject, camps) {
  const random = randomSequence(18041);
  const { minX, maxX, minY, maxY } = playableBounds;
  const pale = [0xa6bccd, 0xd2e1e9, 0xe2edf2];
  const alpine = [0x2b424a, 0x3e5962, 0x4e6970];
  const woodland = [0x303d33, 0x3b5240, 0x536744];
  const rock = [0x637482, 0x798a95, 0x4e6278];
  const towers = Object.values(towerBuildings);
  const portals = Object.values(mineEntrances);
  function onOpenGround(x, z) {
    return x >= minX - 60 && x <= maxX + 60 && z >= minY - 70 && z <= maxY + 70
      && !iceAt(x, z) && onRoad(x, z, 30) < 0.16
      && Math.hypot(x - snowfield.x, z - snowfield.y) > 82
      && Math.hypot(x - ridgeShelf.x - 31, z - ridgeShelf.y) > 72
      && !objectives.some(node => Math.hypot(x - node.x, z - node.y) < node.radius + 25)
      && !camps.some(camp => Math.hypot(x - camp.x, z - camp.z) < 39)
      && !mines.some(mine => contains(mine.cover, { x, y: z }, -24))
      && !towers.some(tower => contains(tower.bounds, { x, y: z }, -14))
      && !portals.some(portal => Math.hypot(x - portal.x, z - portal.y) < 52)
      && !Object.values(forts).some(fort => Math.abs(x - fort.x) < fort.width / 2 + 65
        && Math.abs(z - fort.y) < fort.depth / 2 + 36);
  }

  const groves = [
    [1, 264, 78, 114, 28], [-1, 355, 97, 107, 29],
    [1, 548, 90, 161, 42], [-1, 668, 81, 98, 31],
    [-1, 925, 52, 109, 21], [1, 1080, 96, 116, 42],
    [-1, 1390, 70, 119, 26], [1, 1534, 81, 115, 46],
    [-1, 1720, 110, 151, 76], [1, 1808, 101, 132, 68],
    [-1, 1950, 134, 178, 94], [1, 2022, 107, 128, 77],
    [-1, 2225, 109, 133, 69], [1, 2366, 84, 99, 53],
  ];
  for (const [side, center, rx, rz, count] of groves) {
    const south = center > ford.y;
    const fern = south ? woodland : alpine;
    for (let i = 0; i < count; i++) {
      const turn = random() * 2 * Math.PI, r = Math.sqrt(random());
      const z = center + Math.sin(turn) * r * rz;
      const cx = valleyCenterAt(z) + side * (valleyHalfWidthAt(z) - (south ? 60 : 14));
      const x = cx + Math.cos(turn) * r * rx;
      const height = 24 + random() * (south ? 59 : 43), y = sceneryElevation(x, z);
      const slope = Math.hypot(sceneryElevation(x + 7, z) - y, sceneryElevation(x, z + 7) - y) / 7;
      if (!onOpenGround(x, z) || slope > 1.1) continue;
      subject.add('pillar', 0x574945, x, y + height * 0.20, z, height * 0.09, height * 0.50, height * 0.09, turn);
      for (let layer = 0; layer < 3; layer++) {
        const width = height * (0.54 - layer * 0.13);
        const baseY = y + height * (0.39 + layer * 0.225);
        const boughYaw = turn + layer * 0.61;
        subject.add('bough', fern[layer], x, baseY, z, width, height * 0.52, width, boughYaw);
        const crown = south ? 0.70 : 0.84;
        subject.add('bough', pale[layer], x + width * 0.037, baseY + height * (south ? 0.135 : 0.085), z,
          width * crown, height * 0.40, width * crown, boughYaw + 0.17);
      }
    }
  }
  for (let i = 0; i < 240; i++) {
    const z = minY + random() * (maxY - minY);
    const x = valleyCenterAt(z) + (random() * 2 - 1) * (valleyHalfWidthAt(z) + 44);
    if (!onOpenGround(x, z)) continue;
    const y = sceneryElevation(x, z), size = 5 + random() ** 1.65 * 27, turn = random() * Math.PI;
    const tilt = random() * 0.78 - 0.39;
    const seat = Math.min(y, sceneryElevation(x - size * 0.38, z), sceneryElevation(x + size * 0.38, z),
      sceneryElevation(x, z - size * 0.29), sceneryElevation(x, z + size * 0.29));
    if (y - seat > size * 0.62) continue;
    const bed = lerp(y, seat, 0.68);
    subject.add('stone', rock[i % 3], x, bed - size * 0.10, z, size * 1.60, size, size * 1.2, turn, tilt);
    if (size > 14) subject.add('stone', pale[i % 3], x, bed + size * 0.22, z,
      size * 1.42, size * 0.55, size, turn, tilt);
  }
}

function buildFortWindbreaks(batch) {
  const north = forts.p, south = forts.e;
  const trees = [
    [north.bounds.minX - 25, north.y - 42, 109], [north.bounds.minX - 33, north.y + 58, 92],
    [north.x - 67, north.bounds.maxY + 23, 78], [north.x + 20, north.bounds.minY - 31, 101],
    [north.x + 82, north.bounds.minY - 23, 86], [north.bounds.maxX + 51, north.bounds.minY + 21, 73],
    [south.x + 83, south.bounds.minY - 38, 104], [south.bounds.maxX + 26, south.y - 43, 126],
    [south.bounds.maxX + 27, south.y + 57, 87], [south.x + 38, south.bounds.maxY + 17, 96],
    [south.x - 100, south.bounds.maxY + 14, 83],
  ];
  for (const [x, z, height] of trees) {
    if (onRoad(x, z, 25) > 0.12) continue;
    const y = sceneryElevation(x, z);
    const yaw = (x + z) * 0.31;
    batch.add('pillar', 0x555045, x, y + height * 0.42, z, height * 0.065, height * 0.88, height * 0.058, yaw);
    for (let i = 0; i < 4; i++) {
      const width = height * (0.33 - i * 0.056);
      const centerY = y + height * (0.51 + i * 0.12);
      const tint = z > ford.y ? 0x304e48 : 0x3b5e60;
      const twist = yaw + i * 0.64;
      batch.add('bough', tint, x, centerY, z, width, height * 0.28, width, twist);
      batch.add('bough', 0xaebfca, x + width * 0.05, centerY + height * 0.057, z,
        width * 0.74, height * 0.19, width * 0.86, twist + 0.26);
    }
  }
}

function buildOutcrops(root) {
  const random = randomSequence(63271);
  const stone = newBatch();
  for (const side of [-1, 1]) {
    for (let z = -70 + side * 26; z < frostpassBounds.h + 90; z += 60 + random() * 78) {
      const x = valleyCenterAt(z) + side * (valleyHalfWidthAt(z) + 55 + random() * 119);
      const floor = sceneryElevation(x, z);
      const height = 38 + random() * 65;
      const width = 39 + random() * 51;
      const tilt = side * (0.10 + random() * 0.27);
      if (mines.some(mine => contains(mine.cover, { x, y: z }, -width / 2))) continue;
      stone.add('ridge', z < ford.y ? 0xddeaf6 : 0xd8c8b3, x, floor - height * 0.31, z,
        width, height, width * (0.76 + random() * 0.54), (random() - 0.5) * 0.58, tilt);
    }
  }
  for (const [x, z, width, height, depth, yaw] of [
    [439, 425, 80, 93, 123, -0.2], [724, 554, 73, 75, 105, 0.24],
    [565, 832, 87, 62, 92, 0.29], [909, 882, 88, 76, 110, -0.26],
    [572, 1105, 83, 62, 105, 0.23], [1026, 1302, 83, 61, 115, -0.2],
    [602, 1592, 102, 84, 96, -0.51], [1061, 1726, 92, 82, 135, 0.5],
    [733, 2212, 81, 70, 108, -0.22],
  ]) {
    if (mines.some(mine => contains(mine.cover, { x, y: z }, -Math.max(width, depth) / 2))) continue;
    stone.add('ridge', z < ford.y ? 0xc3d4e0 : 0xc0b3a5, x, sceneryElevation(x, z) - height * 0.23,
      z, width, height, depth, yaw, 0.24);
  }
  stone.mount(root, false);
}

function roomBounds(rect, base, height, padding = 0) {
  return [rect.minX - padding, rect.maxX + padding].flatMap(x => [rect.minY - padding, rect.maxY + padding].flatMap(z =>
    [base, base + height].map(y => new THREE.Vector3(x, y, z))));
}

function viewBounds(buildings) {
  const { minY, maxY } = playableBounds;
  const bounds = [];
  const centerZ = (minY + maxY) / 2;
  const centerX = valleyCenterAt(centerZ);
  for (let i = 0; i <= 10; i++) {
    const z = lerp(minY + 18, maxY - 14, i / 10);
    for (const side of [-1, 1]) {
      const x = valleyCenterAt(z) + side * (valleyHalfWidthAt(z) + 23);
      bounds.push(new THREE.Vector3(x, groundAt(x, z), z));
    }
  }
  for (const { layout, model } of buildings.values()) {
    if (layout.portal) continue;
    bounds.push(...roomBounds(layout.bounds, layout.base, model.exteriorHeight, 14));
  }
  for (const site of objectives) {
    if (!site.floor) bounds.push(new THREE.Vector3(site.x, groundAt(site.x, site.y) + 64, site.y));
  }
  for (const { x, y } of passes) bounds.push(new THREE.Vector3(x, groundAt(x, y) + 45, y));
  for (const { x, y } of [...landmarks, ...Object.values(captainPosts)]) {
    bounds.push(new THREE.Vector3(x, groundAt(x, y) + 42, y));
  }
  return { bounds, center: new THREE.Vector3(centerX, groundAt(centerX, centerZ) + 18, centerZ) };
}

function structureBeam(batch, a, b, height, thickness, color, lift = 0, grade = groundAt) {
  const dx = b.x - a.x, dz = b.y - a.y;
  const length = Math.hypot(dx, dz);
  const startY = grade(a.x, a.y), endY = grade(b.x, b.y);
  batch.add('box', color, (a.x + b.x) / 2, (startY + endY) / 2 + height / 2 + lift, (a.y + b.y) / 2,
    thickness, height, Math.hypot(length, endY - startY), Math.atan2(dx, dz), 0, -Math.atan2(endY - startY, length));
}

function buildCrossing(batch, crossing) {
  const { x, y: z, width, span, kind } = crossing;
  const stone = kind === 'stone';
  const deck = stone ? 0x9dadae : 0x9d7955;
  const pier = stone ? 0x596f7e : 0x4f453e;
  if (kind === 'ford') {
    for (const offset of [-1, 1]) {
      for (const xOffset of [-0.52, -0.32, 0.32, 0.52]) {
        const mx = x + xOffset * span, mz = z + offset * width * 0.41;
        const baseY = groundAt(mx, mz);
        batch.add('stone', 0xa1c5d8, mx, baseY + 2, mz, 14, 9, 24, offset * xOffset * 3);
      }
      for (const xOffset of [-0.56, 0.56]) {
        const mx = x + xOffset * span, mz = z + offset * width * 0.31;
        batch.add('pillar', 0x6c6250, mx, groundAt(mx, mz) + 10, mz, 4, 20, 4, 0, offset * 0.15);
      }
    }
    return;
  }

  const grade = x => bridgeDeckAt(crossing, x);
  const startX = x - span / 2;
  const sections = stone ? 10 : 18;
  const board = span / sections;
  for (let i = 0; i < sections; i++) {
    const x1 = startX + i * board, x2 = x1 + board;
    structureBeam(batch, { x: x1 + 0.16, y: z }, { x: x2 - 0.16, y: z }, 4, width + 0.4,
      i % 3 ? deck : stone ? 0x889a9e : 0x82654d, -4, grade);
  }
  if (stone) {
    const height = grade(x) - groundAt(x, z) + 5;
    const roll = Math.atan2(grade(x + span / 2) - grade(startX), span);
    batch.add('arch', pier, x, grade(x) - 3 - height / 2, z, span * 0.91, height, width - 5, 0, roll);
    for (const edge of [-1, 1]) {
      const border = z + edge * (width / 2 - 1.25);
      batch.add('arch', 0x8496a2, x, grade(x) - 3 - height * 0.46, border,
        span * 0.91, height * 0.92, 3.1, 0, roll);
    }
  } else {
    for (const station of [-0.35, -0.11, 0.15, 0.38]) {
      const px = x + span * station;
      for (const edge of [-1, 1]) {
        const pz = z + edge * (width / 2 - 5);
        const bed = groundAt(px, pz) - 3;
        const top = grade(px) - 2;
        if (top <= bed) continue;
        batch.add('box', pier, px, (top + bed) / 2, pz, 4.4, top - bed, 5.4);
      }
    }
  }
  for (const edge of [-1, 1]) {
    const railZ = z + edge * (width / 2 + 0.3);
    for (let i = 0; i < 5; i++) {
      const a = { x: startX + i * span / 5, y: railZ };
      const b = { x: a.x + span / 5, y: railZ };
      structureBeam(batch, a, b, stone ? 6 : 2.9, stone ? 5.7 : 3.4, pier, stone ? 0 : 7, grade);
      if (stone) structureBeam(batch, a, b, 1.4, 6.3, snow, 6, grade);
      const y = grade(a.x);
      batch.add('box', pier, a.x, y + 5, railZ, stone ? 7.5 : 3.9, 12, stone ? 8 : 4.6);
      batch.add('box', snow, a.x, y + 11, railZ, stone ? 8 : 4.2, 1.8, stone ? 8.7 : 5.1);
    }
  }
  for (const end of [-1, 1]) {
    const abutment = x + end * (span * 0.5 - 3.8);
    for (const side of [-1, 1]) {
      const edge = z + side * (width * 0.5 + 4);
      const y = grade(abutment);
      batch.add('box', pier, abutment, y + 0.5, edge, 12, 15, 10);
      batch.add('box', snow, abutment, y + 8, edge, 13, 1.8, 10.5);
    }
  }
}

function roof(batch, color, x, y, z, width, depth, rise, yaw = 0, shape = 'gable') {
  batch.add(shape, color, x, y + rise / 2, z, width, rise, depth, yaw);
  batch.add(shape === 'hip' ? 'hipSnow' : 'gable', snow, x, y + rise * (1 - roofSnowCover / 2) + 0.7, z,
    width * roofSnowCover, rise * roofSnowCover, depth * (shape === 'hip' ? hipSnowDepth : 1.007), yaw);
}

function floorSlab(batch, bounds, y, color, thickness = 2) {
  const { minX, minY, maxX, maxY } = bounds;
  batch.add('box', color, (minX + maxX) / 2, y - thickness / 2, (minY + maxY) / 2,
    maxX - minX, thickness, maxY - minY);
}

function clipSlab(polygon, axis, limit, direction) {
  const result = [];
  let previous = polygon.at(-1);
  for (const point of polygon) {
    const from = (previous[axis] - limit) * direction;
    const to = (point[axis] - limit) * direction;
    if (from * to < 0) {
      const fraction = from / (from - to);
      result.push({ x: lerp(previous.x, point.x, fraction), y: lerp(previous.y, point.y, fraction) });
    }
    if (to >= 0) result.push(point);
    previous = point;
  }
  return result;
}

function beveledSlab(root, bounds, bevel, elevation, color, thickness, opening) {
  const footprint = beveledFootprint(bounds, bevel);
  let pieces = [footprint];
  if (opening) {
    const west = clipSlab(footprint, 'x', opening.maxX, -1);
    pieces = [clipSlab(footprint, 'x', opening.maxX, 1),
      clipSlab(west, 'y', opening.minY, -1), clipSlab(west, 'y', opening.maxY, 1)];
  }
  const shapes = pieces.map(piece => new THREE.Shape(piece.map(({ x, y }) => new THREE.Vector2(x, y))));
  const geometry = new THREE.ExtrudeGeometry(shapes, { depth: thickness, bevelEnabled: false }).rotateX(Math.PI / 2);
  mesh(root, geometry, new THREE.MeshLambertMaterial({ color }), 0, elevation, 0);
}

function wallMesh(batch, wall, y, color, height = wall.height) {
  const dx = wall.b.x - wall.a.x, dz = wall.b.y - wall.a.y;
  batch.add('box', color, (wall.a.x + wall.b.x) / 2, y + height / 2, (wall.a.y + wall.b.y) / 2,
    Math.hypot(dx, dz) + wall.thickness, height, wall.thickness, -Math.atan2(dz, dx));
}

function cutawayWalls(base, upper, walls, y, paint, timber = false) {
  const sill = 8;
  for (const wall of walls) {
    wallMesh(base, wall, y, paint.dark, sill);
    wallMesh(upper, wall, y + sill, paint.wall, wall.height - sill);
    const stoneHeight = timber ? 11 : wall.height - sill - 2;
    stoneCourses(upper, wall, y + sill, stoneHeight, paint.stone);
    if (timber) timberFrame(upper, wall, y + sill + stoneHeight, wall.height - sill - stoneHeight, paint.dark);
    wallMesh(upper, wall, y + wall.height - 2, paint.trim, 3.2);
  }
}

function fortWallDetails(batch, wall, base, paint, masonry) {
  const { a, b, height, thickness } = wall;
  const dx = b.x - a.x, dz = b.y - a.y;
  const length = Math.hypot(dx, dz), yaw = -Math.atan2(dz, dx);
  const count = Math.floor(length / (masonry ? 17 : 8));
  if (masonry) {
    wallMesh(batch, { ...wall, thickness: thickness + 4 }, base - 4, paint.dark, 9);
    stoneCourses(batch, wall, base + 1, height - 4, paint.stone);
    wallMesh(batch, wall, base + height - 3, paint.trim, 4);
  } else {
    wallMesh(batch, { ...wall, thickness: thickness + 2 }, base - 2, paint.stone[0], 6);
    wallMesh(batch, { ...wall, thickness: thickness + 1 }, base + 10, paint.dark, 3);
  }
  for (let i = 1; i < count; i++) {
    const x = a.x + dx * i / count, z = a.y + dz * i / count;
    if (masonry) {
      batch.add('quoin', paint.stone[i % paint.stone.length], x, base + height + 4, z, 11, 9, thickness + 3, yaw);
      batch.add('quoin', snow, x, base + height + 8.4, z, 11.7, 1.8, thickness + 3.8, yaw);
    } else {
      const top = height - 1 + (i * 7 % 5) * 1.25;
      batch.add('pillar', i % 3 ? paint.wall : paint.dark, x, base + top / 2, z, 7.7, top, 10.4, yaw, (i % 3 - 1) * 0.035);
      batch.add('fir', paint.trim, x, base + top + 2.7, z, 7.8, 6.8, 10.4, yaw);
    }
  }
}

function buildCrenellations(batch, walls, top, paint) {
  for (const wall of walls) {
    const { a, b } = wall;
    const dx = b.x - a.x, dz = b.y - a.y;
    const length = Math.hypot(dx, dz);
    const yaw = -Math.atan2(dz, dx);
    const count = Math.max(1, Math.round(length / 15));
    wallMesh(batch, { ...wall, thickness: 10 }, top, paint.dark, 4);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const x = lerp(a.x, b.x, t), z = lerp(a.y, b.y, t);
      const width = Math.min(length / count - 1.2, 9);
      batch.add('quoin', paint.stone[i % paint.stone.length], x, top + 7, z, width, 8, 10, yaw);
      batch.add('quoin', snow, x, top + 11, z, width + 0.7, 1.9, 10.6, yaw);
    }
  }
}

function buildCourtyard(batch, fort) {
  const { side, base, direction, gate, yard } = fort;
  const paint = shades[side];
  const paving = side === 'p' ? 0xb1babc : 0x95816a;
  for (let i = 1; i <= 4; i++) {
    const x = lerp(yard.x, gate.x, i / 5);
    batch.add('box', paving, x, base + 0.57, yard.y, 7.6, 0.3, 24 + i * 3);
  }
  for (const edge of [-1, 1]) {
    const z = fort.y + edge * fort.depth / 3;
    const x = yard.x - direction * (edge > 0 ? 4 : 6);
    batch.add('box', paint.dark, x, base + 8.5, z, 24, 17, 20);
    roof(batch, paint.roof, x, base + 17, z, 29, 24, side === 'p' ? 8 : 12, 0, 'hip');
    batch.add('box', 0x9d7b54, x + direction * 16, base + 4, z + edge * 4, 8, 8, 9);
    batch.add('box', 0xc3a477, x + direction * 16, base + 8, z + edge * 4, 8.6, 1.2, 9.5);
  }
}

function buildFortGate(batch, moving, fort, wall, paint) {
  const { gate, base, side, direction } = fort;
  const { x, y: z, width } = gate;
  const masonry = side === 'p';
  const yaw = direction * Math.PI / 2;
  wallMesh(moving, wall, base, paint.dark);
  const slatWidth = width / 11;
  for (let slat = -5; slat <= 5; slat++) {
    moving.add('box', slat % 2 ? paint.wall : paint.trim, x, base + wall.height / 2, z + slat * slatWidth,
      wall.thickness + 1, wall.height - 0.5, slatWidth * 0.83);
  }
  for (const lift of [6, 19]) {
    moving.add('box', paint.dark, x, base + lift, z, wall.thickness + 2.5, 3.8, width);
    for (const across of [-0.28, 0, 0.28]) {
      moving.add('box', 0xa89b82, x + direction * 5.7, base + lift, z + across * width, 0.9, 1.6, 1.6);
    }
  }
  if (masonry) {
    stonePortal(batch, paint.dark, paint.stone, x, base - 1, z, width + 34, 60, 19, yaw);
    batch.add('octagon', paint.trim, x, base + 57.5, z, 26, 6, width + 33);
    batch.add('octagon', snow, x, base + 61.4, z, 27, 2.9, width + 34);
  } else {
    batch.add('box', paint.dark, x, base + 37, z, 23, 10, width + 27);
    batch.add('box', paint.trim, x + direction * 10, base + 40, z, 5, 4.5, width + 27);
    canopy(batch, paint.roof, snow, x, base + 41, z, 38, width + 34, 15, true);
  }
  for (const edge of [-1, 1]) {
    const postZ = z + edge * (width / 2 + 8);
    batch.add('battered', paint.dark, x, base + 6, postZ, 27, 14, 19);
    batch.add(masonry ? 'octagon' : 'box', masonry ? paint.stone[0] : paint.trim,
      x, base + 23.5, postZ, 21, 31, 14);
    batch.add('box', paint.dark, x + direction * 13.5, base + 24, postZ, 11, 2.3, 3.5);
    lantern(batch, x + direction * 17, base + 19.4, postZ);
  }
  for (let step = 0; step < 8; step++) {
    const px = x + direction * (6 + step * 3.65);
    const ground = groundAt(px, z);
    batch.add('quoin', paint.stone[step % paint.stone.length], px, ground - 0.8, z,
      width * 0.75 + step * 0.7, 3.7, 4.5, yaw);
  }
}

function buildBastions(batch, fort, paint) {
  const { base, direction, side } = fort;
  const masonry = side === 'p';
  for (const { x, y: z, width, depth, height, walls } of fort.bastions) {
    const shoulder = height * 0.56;
    batch.add('battered', paint.stone[1], x, base + shoulder / 2 - 2, z, width, shoulder + 5, depth);
    for (const fraction of [0.23, 0.48, 0.73, 0.97]) {
      const scale = 1.04 - fraction * 0.19;
      batch.add('octagon', paint.stone[2], x, base + fraction * shoulder, z, width * scale, 1.65, depth * scale);
    }
    const shaftHeight = height - shoulder;
    batch.add('octagon', masonry ? paint.stone[0] : paint.wall, x, base + shoulder + shaftHeight / 2, z,
      width * 0.81, shaftHeight, depth * 0.81);
    batch.add('octagon', paint.trim, x, base + shoulder + 1.4, z, width * 0.91, 3.2, depth * 0.91);
    windowInset(batch, x + direction * width * 0.404, base + shoulder + shaftHeight * 0.56, z,
      5, 9, direction * Math.PI / 2, paint.window);
    const end = Math.sign(z - fort.y);
    windowInset(batch, x, base + shoulder + shaftHeight * 0.56, z + end * depth * 0.404,
      5, 9, end < 0 ? Math.PI : 0, paint.window);
    const top = base + height;
    if (masonry) {
      batch.add('octagon', paint.dark, x, top, z, width + 1, 5, depth + 1);
      batch.add('octagon', snow, x, top + 2.5, z, width - 2, 1.3, depth - 2);
      buildCrenellations(batch, walls, top + 1.8, paint);
    } else {
      canopy(batch, paint.roof, snow, x, top, z, width + 8, depth + 8, 20, true);
    }
  }
}

function buildHallCanopy(batch, fort, paint) {
  const { hall, gallery, base, hallHeight, galleryHeight, direction, y: z, side } = fort;
  const masonry = side === 'p';
  const x = (hall.minX + hall.maxX) / 2;
  const width = hall.maxX - hall.minX, depth = hall.maxY - hall.minY;
  const top = base + hallHeight;
  const galleryX = (gallery.minX + gallery.maxX) / 2;
  roof(batch, paint.roof, galleryX, base + galleryHeight - 1, z, gallery.maxX - gallery.minX + 7,
    gallery.maxY - gallery.minY + 10, masonry ? 10 : 17, 0, 'hip');
  if (masonry) {
    batch.add('box', paint.trim, x, top + 1.5, z, width + 12, 5, depth + 10);
    roof(batch, paint.roof, x, top + 3, z, width + 17, depth + 14, 34, 0, 'hip');
    for (const offset of [-1, 1]) {
      const chimneyZ = z + offset * depth * 0.28;
      batch.add('box', paint.stone[1], x - 17, top + 22, chimneyZ, 13, 29, 14);
      batch.add('quoin', paint.dark, x - 17, top + 37, chimneyZ, 16, 4, 17);
      batch.add('quoin', snow, x - 17, top + 39.4, chimneyZ, 16.5, 1.8, 17.5);
    }
    return hallHeight + 41;
  }
  batch.add('octagon', paint.dark, x, top + 1.5, z, width + 12, 5, depth + 10);
  canopy(batch, paint.roof, snow, x, top + 2, z, width + 18, depth + 14, 34, true);
  for (const offset of [-1, 1]) {
    const end = z + offset * (depth / 2 - 2);
    const face = x + direction * (width / 2 + 4);
    batch.add('box', paint.dark, face, top - 4, end, 7, 21, 7, 0, -direction * 0.23);
    batch.add('box', 0xc8aa7c, face + direction * 2.5, top + 1, end, 7, 2.4, 7.4);
  }
  const monitorY = top + 29;
  const monitorZ = z - 25;
  const monitorX = x + direction * 7;
  batch.add('octagon', paint.dark, monitorX, monitorY + 6, monitorZ, 29, 13, 38);
  windowInset(batch, monitorX + direction * 14.7, monitorY + 7, monitorZ, 7, 6,
    direction * Math.PI / 2, paint.window);
  windowInset(batch, monitorX, monitorY + 7, monitorZ - 19.2, 8, 6, Math.PI, paint.window);
  canopy(batch, paint.roof, snow, monitorX, monitorY + 13, monitorZ, 44, 48, 18, true);
  return hallHeight + 61;
}

function buildFort(batch, root, fort) {
  const { side, x, y: z, base, bounds, hall, gallery, direction } = fort;
  const paint = shades[side];
  const masonry = side === 'p';
  const gate = new THREE.Group();
  const hallWalls = new THREE.Group();
  const roofs = new THREE.Group();
  root.add(gate, hallWalls, roofs);
  const movingGate = newBatch(), walls = newBatch(), covers = newBatch();

  floorSlab(batch, bounds, base + 0.5, masonry ? 0x91a0a4 : 0x806d5a);
  for (const wall of fort.walls) {
    if (wall.gateSide) {
      buildFortGate(batch, movingGate, fort, wall, paint);
    } else {
      wallMesh(batch, wall, base, paint.wall, masonry ? wall.height : wall.height - 4);
      fortWallDetails(batch, wall, base, paint, masonry);
    }
  }

  buildCourtyard(batch, fort);
  cutawayWalls(batch, walls, fort.hallWalls, base, paint, !masonry);
  wallMesh(batch, fort.galleryWall, base, paint.dark);
  floorSlab(batch, gallery, base + 0.9, paint.wall);
  floorSlab(batch, hall, base + 1.3, masonry ? 0x92908a : 0x886e55);
  for (const post of fort.galleryPosts) {
    const height = fort.galleryHeight - 1;
    batch.add('quoin', paint.stone[1], post.x, base + 2.5, post.y, 8.2, 5.4, 8.1);
    batch.add(masonry ? 'octagon' : 'box', masonry ? paint.trim : paint.dark,
      post.x, base + height / 2, post.y, 5.4, height, 5.4);
    batch.add('quoin', paint.trim, post.x, base + height - 1, post.y, 8.1, 3.8, 7.8);
  }
  const hallX = (hall.minX + hall.maxX) / 2;
  const hallDepth = hall.maxY - hall.minY;
  const hallWidth = hall.maxX - hall.minX;
  for (let plank = hall.minY + 8; plank < hall.maxY - 5; plank += 10) {
    batch.add('box', masonry ? 0x6a787e : 0x55423b, hallX, base + 1.4, plank, hallWidth - 7, 0.3, 0.8);
  }
  batch.add('quoin', paint.roof, fort.commander.x, base + 1.9, z, 27, 1.2, 43);
  batch.add('box', paint.trim, fort.commander.x, base + 2.6, z - 16, 25, 0.25, 1.8);
  batch.add('box', paint.trim, fort.commander.x, base + 2.6, z + 16, 25, 0.25, 1.8);
  for (const offset of [-1, 1]) {
    const edge = z + offset * (hallDepth / 2 - 5);
    batch.add('box', sideColor[side], hallX - direction * 19, base + 11, edge, 12, 20, 1.4);
    batch.add('box', paint.dark, hallX - direction * 19, base + 21, edge, 15, 1.7, 1.6);
    for (const px of [hall.minX + 5, hall.maxX - 5]) {
      walls.add('box', paint.trim, px, base + 22, edge, 6, 45, 6);
    }
    const armX = hallX + direction * 18;
    batch.add('box', paint.dark, armX, base + 20, edge, 2.1, 1.6, 12);
    lantern(batch, armX, base + 15, edge - offset * 5);
    const wallZ = z + offset * (hallDepth / 2 - 2);
    const stationX = hallX - direction * (masonry ? 16 : 23);
    batch.add('box', masonry ? 0x515f68 : 0x4f362d, stationX, base + 6, wallZ, 19, 11, 3.8);
    batch.add('box', paint.trim, stationX, base + 11.3, wallZ, 20, 1.8, 4);
    for (const slot of [-6, 0, 6]) {
      batch.add('box', masonry ? 0x98a7ac : 0xa38262, stationX + slot, base + 7, wallZ - offset * 1.7,
        1.05, 8, 0.7, 0, slot * 0.018);
    }
    if (!masonry) {
      const fireX = hallX + direction * 25;
      batch.add('octagon', paint.dark, fireX, base + 6.6, wallZ, 5.4, 2.4, 4.4);
      batch.add('glow', 0xffaf63, fireX, base + 8.4, wallZ, 3.2, 1.6, 2.6);
    }
  }
  const galleryX = (gallery.minX + gallery.maxX) / 2;
  for (const offset of [-1, 1]) {
    const z = fort.y + offset * (gallery.maxY - gallery.minY) * 0.43;
    batch.add('box', masonry ? 0x6f7c80 : 0x6e5142, galleryX, base + 1, z,
      gallery.maxX - gallery.minX - 5, 0.65, 2.2);
    lantern(batch, galleryX - direction * 8, base + 14, z);
  }
  if (!masonry) {
    for (const dx of [-0.32, 0, 0.32]) {
      covers.add('box', paint.dark, hallX + dx * hallWidth, base + fort.hallHeight - 6, z,
        4.8, 6, hallDepth - 4);
    }
  }
  floorSlab(covers, hall, base + fort.hallHeight, paint.trim, 2);
  const exteriorHeight = buildHallCanopy(covers, fort, paint);
  buildBastions(batch, fort, paint);
  const hallFront = direction > 0 ? hall.maxX : hall.minX;
  for (const across of [-0.43, 0, 0.43]) {
    windowInset(walls, hallFront + direction * 3.7, base + fort.hallHeight * 0.57, z + across * hallDepth,
      8, 10, direction * Math.PI / 2, paint.window);
  }
  const { spawn } = fort;
  const spawnY = groundAt(spawn.x, spawn.y);
  batch.add('pillar', paint.dark, spawn.x + direction * 24, spawnY + 11, spawn.y - 13, 2.6, 23, 2.6);
  batch.add('box', sideColor[side], spawn.x + direction * 30, spawnY + 19, spawn.y - 13, 13, 8, 1.3);

  movingGate.mount(gate);
  walls.mount(hallWalls);
  covers.mount(roofs);
  return {
    gate,
    exteriorHeight,
    show(level) { roofs.visible = hallWalls.visible = level === 0; },
  };
}

function buildSupplyDepot(batch, fort) {
  const depot = fort.supply;
  if (!depot) return;
  const y = groundAt(depot.x, depot.y);
  const { side, direction } = fort;
  const shelterX = depot.x + direction * 25, shelterZ = depot.y + direction * 19;
  const shelterGround = groundAt(shelterX, shelterZ);
  roof(batch, shades[side].roof, shelterX, shelterGround + 13, shelterZ, 31, 24, 10);
  for (const dx of [-12, 12]) {
    for (const dz of [-9, 9]) {
      const ground = groundAt(shelterX + dx, shelterZ + dz);
      const height = Math.max(4, shelterGround + 14 - ground);
      batch.add('box', 0x655345, shelterX + dx, ground + height / 2, shelterZ + dz, 3, height, 3);
    }
  }
  batch.add('box', shades[side].trim, depot.x, y + 0.8, depot.y, 26, 1.6, 22);
  for (const [dx, dz, height] of [[-6, -3, 8], [6, 4, 10], [6, -5, 6]]) {
    const x = depot.x + dx, z = depot.y + dz;
    batch.add('box', 0xa67d54, x, y + height / 2, z, 9, height, 8, dx * 0.025);
    batch.add('box', 0xe1b266, x, y + height, z, 9.4, 1.4, 8.4, dx * 0.025);
  }
}

function guardPostMarker(root, post, side) {
  const geometry = new THREE.RingGeometry(11.8, 13, 18).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: sideColor[side], transparent: true, opacity: 0.24, depthWrite: false,
  });
  return mesh(root, geometry, material, post.x, groundAt(post.x, post.y) + 1.3, post.y);
}

function groupAt(root, x, z) {
  const group = new THREE.Group();
  group.position.set(x, groundAt(x, z), z);
  root.add(group);
  return group;
}

function structureSite(site, offset) {
  let best, bestScore = Infinity;
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const x = site.x + Math.sin(angle) * offset, z = site.y + Math.cos(angle) * offset;
    const point = { x, y: z };
    if (!contains(playableBounds, point, 10) || iceAt(x, z)
      || Object.values(forts).some(fort => contains(fort.bounds, point, -19))
      || Object.values(towerBuildings).some(tower => contains(tower.bounds, point, -19))) continue;
    const elevation = groundAt(x, z);
    const slope = Math.hypot(groundAt(x + 9, z) - elevation, groundAt(x, z + 9) - elevation) / 9;
    const neighbors = objectives.some(node => node.id !== site.id
      && Math.hypot(node.x - x, node.y - z) < node.radius + 16);
    const score = onRoad(x, z, 25) * 3 + slope + (neighbors ? 2 : 0);
    if (score < bestScore) {
      best = { x, z, elevation, angle };
      bestScore = score;
    }
  }
  return best || { x: site.x + offset, z: site.y, elevation: groundAt(site.x + offset, site.y), angle: Math.PI / 2 };
}

function buildWatchBand(batch, tower, deck, paint) {
  const { x, y: z, side, upperWalls } = tower;
  for (const wall of upperWalls) {
    const { a, b } = wall;
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    const midX = (a.x + b.x) / 2, midZ = (a.y + b.y) / 2;
    let yaw = -Math.atan2(b.y - a.y, b.x - a.x);
    if (Math.sin(yaw) * (midX - x) + Math.cos(yaw) * (midZ - z) < 0) yaw += Math.PI;
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    wallMesh(batch, { ...wall, thickness: 8 }, deck, paint.trim, 4.2);
    wallMesh(batch, { ...wall, thickness: 8.3 }, deck + wall.height - 4, paint.dark, 5);
    wallMesh(batch, { ...wall, thickness: 9.1 }, deck + wall.height + 1, snow, 1.7);
    const slots = width > 32 ? [0.26, 0.5, 0.74] : [0.5];
    for (const t of slots) {
      const px = lerp(a.x, b.x, t) + nx * 2.9, pz = lerp(a.y, b.y, t) + nz * 2.9;
      windowInset(batch, px, deck + 17, pz, side === 'p' ? 4.3 : 6.5, 8, yaw,
        side === 'p' ? 0x748e97 : t === 0.5 ? paint.window : 0x8f633d);
    }
  }
}

function buildTower(root, tower, clothTexture) {
  const { x, y: z, base, rise, roofRise, bounds, door, bevel, platform, platformBevel, opening, stair, side } = tower;
  const paint = shades[side];
  const masonry = side === 'p';
  const { front } = door;
  const deckY = base + rise;
  const lowerWalls = new THREE.Group(), upperDeck = new THREE.Group();
  const upperWalls = new THREE.Group(), cap = new THREE.Group();
  const towerGroup = new THREE.Group();
  root.add(towerGroup);
  towerGroup.add(lowerWalls, upperDeck, cap);
  upperDeck.add(upperWalls);
  const ground = newBatch(), lower = newBatch(), deck = newBatch(), upper = newBatch(), cover = newBatch();

  beveledSlab(towerGroup, bounds, bevel, base + 0.65, paint.stone[1], 3.2);
  cutawayWalls(ground, lower, tower.walls, base, paint, !masonry);
  cutawayWalls(deck, upper, tower.upperWalls, deckY, paint, !masonry);
  buildWatchBand(upper, tower, deckY, paint);
  const entrance = door.y + front * 0.8;
  if (masonry) {
    stonePortal(lower, paint.dark, paint.stone, x, base, entrance, door.width + 20, rise - 2, 8, Math.PI);
  } else {
    for (const offset of [-1, 1]) {
      const post = x + offset * (door.width / 2 + 5);
      lower.add('quoin', paint.stone[0], post, base + 3, entrance, 10, 7.2, 11);
      lower.add('box', paint.dark, post, base + rise / 2 - 1, entrance, 6, rise - 8, 10);
    }
    lower.add('box', paint.trim, x, base + rise - 5, entrance, door.width + 19, 7, 12);
  }
  for (const offset of [-1, 1]) {
    const px = x + offset * (door.width / 2 + 8);
    lower.add('box', paint.dark, px, base + 22, entrance + 3.5 * front, 2, 1.5, 8);
    lantern(lower, px, base + 17, entrance + 7 * front);
  }
  beveledSlab(upperDeck, platform, platformBevel, deckY, masonry ? 0x77888a : 0x78614e, 3.3, opening);
  for (let pz = platform.minY + 4; pz < platform.maxY; pz += 6) {
    const corner = Math.max(0, platformBevel - Math.min(pz - platform.minY, platform.maxY - pz));
    const left = pz >= opening.minY && pz <= opening.maxY ? opening.maxX : platform.minX + corner;
    const right = platform.maxX - corner;
    deck.add('box', masonry ? 0x66797e : 0x514236, (left + right) / 2, deckY + 0.15, pz,
      right - left - 0.5, 0.3, 0.65);
  }

  const run = stair.b.y - stair.a.y;
  const steps = Math.ceil(Math.abs(run) / 4.1);
  for (let i = 0; i < steps; i++) {
    const fraction = (i + 0.5) / steps;
    const pz = stair.a.y + run * fraction;
    const top = base + rise * fraction;
    const tread = masonry ? paint.stone[i % paint.stone.length] : i % 2 ? 0x816e56 : 0x927d64;
    ground.add('box', tread, stair.a.x, top - 1.6, pz,
      stair.width, 3.2, Math.abs(run) / steps + 0.3);
    if (i % 3 === 0) {
      for (const edge of [-1, 1]) {
        ground.add('box', 0x4a4241, stair.a.x + edge * (stair.width / 2 - 1), top + 5, pz, 2.2, 11, 2.2);
      }
    }
  }
  for (const edge of [-1, 1]) {
    ground.add('box', 0x635547, stair.a.x + edge * (stair.width / 2 - 1), base + rise / 2 + 10,
      (stair.a.y + stair.b.y) / 2, 2.4, 2.4, Math.hypot(run, rise), 0, 0, Math.atan2(rise, -run));
  }
  const rackX = bounds.maxX - 4;
  ground.add('box', masonry ? 0x55646f : 0x614635, rackX, base + 5, z, 2.3, 9, 16);
  ground.add('box', paint.trim, rackX, base + 9.4, z, 2.8, 1.4, 17);
  lantern(ground, rackX - 1.5, base + 14, z + 10);
  const railX = opening.maxX - 1.6;
  const railA = opening.minY + 9, railB = opening.maxY - 2;
  for (const z of [railA, (railA + railB) / 2, railB]) {
    deck.add('box', paint.dark, railX, deckY + 3.8, z, 2.1, 7.6, 2.1);
  }
  deck.add('box', paint.trim, railX, deckY + 7.4, (railA + railB) / 2, 2.4, 1.7, railB - railA + 1.9);
  lantern(deck, bounds.maxX - 5, deckY + 11, z - 16);

  const canopyY = deckY + tower.upperWalls[0].height + 1;
  const span = bounds.maxX - bounds.minX;
  const depth = bounds.maxY - bounds.minY;
  if (masonry) {
    cover.add('octagon', paint.trim, x, canopyY + 1, z, span + 7, 5, depth + 7);
    cover.add('octagon', snow, x, canopyY + 3.5, z, span, 1.8, depth);
    buildCrenellations(cover, tower.upperWalls, canopyY + 2, paint);
  } else {
    cover.add('octagon', paint.dark, x, canopyY + 2, z, span + 22, 5, depth + 21);
    canopy(cover, paint.roof, snow, x, canopyY + 3, z, span + 24, depth + 23, roofRise, true);
    for (const offset of [-1, 1]) {
      const px = x + offset * span * 0.42;
      const pz = entrance + front * 4;
      upper.add('box', paint.dark, px, deckY + 8, pz, 6.5, 27, 7, 0, 0, -front * 0.32);
      upper.add('box', 0xb29575, px, deckY + 13, pz + front * 1.7, 7, 3.2, 7.8);
    }
  }
  if (tower.supplyTower) {
    lantern(upper, x - 12, deckY + 23, door.y + front * 5);
    lantern(upper, x + 12, deckY + 23, door.y + front * 5);
  }

  ground.mount(towerGroup);
  lower.mount(lowerWalls);
  deck.mount(upperDeck);
  upper.mount(upperWalls);
  cover.mount(cap);
  const structure = new Map();
  for (const group of [towerGroup, lowerWalls, upperDeck, upperWalls]) {
    for (const object of group.children) {
      if (object.isMesh) structure.set(object.material, object.material.color.clone());
    }
  }
  const marker = objectiveMarker(upperDeck, tower.flag, clothTexture);
  const roofTop = tower.crownElevation;
  const standard = bannerModel(cap, clothTexture, x, roofTop - 1.5, z, 25, 15, 16, sideColor[side]);
  const caption = label(towerGroup, tower.name, x, roofTop + 29, z, 1.12);

  const fire = new THREE.Group();
  towerGroup.add(fire);
  const flameShape = new THREE.ConeGeometry(0.5, 1, 5);
  const flames = [[-26, -17, 18], [7, 12, 19], [23, -18, 15], [18, 24, 12]].map(([dx, dz, height], i) => ({
    flame: mesh(fire, flameShape, new THREE.MeshBasicMaterial({ color: [0xffa32f, 0xffe29b, 0xf8712e][i % 3] }),
      x + dx, deckY + 6 + height / 2, z + dz),
    height,
  }));
  fire.visible = false;
  let level = 0, burnt = false;
  function show(next) {
    level = next;
    lowerWalls.visible = next !== 1;
    upperDeck.visible = next !== 1;
    upperWalls.visible = next === 0 && !burnt;
    cap.visible = next === 0 && !burnt;
    caption.visible = next === 0;
  }
  return {
    show,
    exteriorHeight: roofTop - base + 26,
    update(node, time, now) {
      if (burnt !== node.destroyed) {
        burnt = node.destroyed;
        const tint = burnt ? new THREE.Color(0x776763) : null;
        for (const [material, color] of structure) {
          material.color.copy(color);
          if (tint) material.color.multiply(tint);
        }
        show(level);
      }
      marker.update(node, now);
      if (cap.visible) standard.sway(now);
      fire.visible = !node.destroyed && node.burningUntil > time && level !== 1;
      if (!fire.visible) return;
      for (const [i, { flame, height }] of flames.entries()) {
        const wave = Math.sin(now / 86 + i * 1.9);
        flame.scale.set(height * 0.52, height * (1.05 + wave * 0.21), height * 0.63);
        flame.rotation.z = wave * 0.19;
      }
    },
  };
}

function buildCamp(batch, site, post) {
  const { x, y: z, radius, owner, frontline } = site;
  for (const edge of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const px = x + edge * (radius + 10 + i * 3), pz = z - 24 + i * 16;
      if (iceAt(px, pz) || onRoad(px, pz, 5) > 0.22) continue;
      const y = groundAt(px, pz), height = 9 + i * 2;
      const yaw = 0.3 - i * 0.18, lean = edge * 0.09;
      batch.add('quoin', 0x757b7a, px, y + 0.9, pz, 12, 3.2, 8, yaw);
      batch.add('quoin', 0x8299a8, px, y + height / 2, pz, 7.5, height, 4.4, yaw, lean);
      batch.add('quoin', snow, px - height * lean / 2, y + height - 0.4, pz, 7.8, 1.5, 4.8, yaw, lean);
    }
  }
  const { x: px, z: pz, elevation: y, angle } = post;
  if (owner === 'e') {
    const paint = shades.e;
    const width = frontline ? 37 : 46, depth = frontline ? 35 : 42;
    const height = frontline ? 19 : 23;
    batch.add('battered', paint.stone[1], px, y + 1, pz, width + 5, 9, depth + 5, angle);
    batch.add('box', paint.wall, px, y + height / 2 + 2, pz, width, height, depth, angle);
    roof(batch, paint.roof, px, y + height + 2, pz, width + 11, depth + 10, 20, angle);
    const nx = -Math.sin(angle), nz = -Math.cos(angle);
    const faceX = px + nx * (depth / 2 + 0.8), faceZ = pz + nz * (depth / 2 + 0.8);
    batch.add('quoin', paint.dark, faceX, y + 9, faceZ, 9, 15, 3.4, angle);
    for (const offset of [-1, 1]) {
      const x = faceX + offset * nz * width * 0.34, z = faceZ - offset * nx * width * 0.34;
      windowInset(batch, x, y + 13, z, 4.5, 5.5, angle + Math.PI, paint.window);
      batch.add('box', paint.dark, x + nx * 2, y + 8, z + nz * 2, 3.4, 18, 4, angle, offset * 0.16);
    }
    lantern(batch, faceX + nx * 4 + nz * 7, y + 12, faceZ + nz * 4 - nx * 7);
  } else if (frontline) {
    const paint = shades[owner];
    batch.add('battered', paint.stone[1], px, y + 3, pz, 38, 9, 32, angle);
    batch.add('octagon', paint.stone[0], px, y + 12, pz, 31, 13, 26, angle);
    roof(batch, paint.roof, px, y + 18, pz, 39, 34, 13, angle, 'hip');
    const yaw = angle + Math.PI;
    windowInset(batch, px + Math.sin(yaw) * 13.2, y + 12.5, pz + Math.cos(yaw) * 13.2,
      4.3, 4.7, yaw, paint.window);
  } else {
    const hospital = site.id === 'bridge-camp';
    const body = hospital ? 0x9faeb1 : 0x778b95;
    const cap = hospital ? 0x4b777a : shades[owner].roof;
    const width = hospital ? 46 : 33, depth = hospital ? 38 : 27;
    batch.add('box', 0x566166, px, y + 1.5, pz, width + 3, 5, depth + 3, angle);
    batch.add('box', body, px, y + 12, pz, width, 20, depth, angle);
    roof(batch, cap, px, y + 22, pz, width + 5, depth + 5, 15, angle, 'hip');
    if (hospital) {
      const offset = depth / 2 + 0.3;
      batch.add('box', cap, px - Math.sin(angle) * offset, y + 14, pz - Math.cos(angle) * offset,
        width - 7, 5, 0.9, angle);
    }
  }
  const crateX = px - Math.cos(angle) * 24, crateZ = pz + Math.sin(angle) * 24;
  const crateY = groundAt(crateX, crateZ);
  batch.add('box', 0x9b7d55, crateX, crateY + 3.5, crateZ, 10, 8, 9, angle);
  batch.add('box', 0x514841, crateX, crateY + 7.5, crateZ, 10.3, 1.4, 9.5, angle);
}

function buildCaptainPost(root, batch, post) {
  const { x, y: z, side } = post;
  const paint = shades[side];
  const { x: px, z: pz, elevation: y, angle } = structureSite(post, 36);
  const timber = side === 'e';
  roof(batch, paint.roof, px, y + 16, pz, 30, 24, timber ? 12 : 9, angle, 'hip');
  for (const dx of [-11, 11]) {
    for (const dz of [-8, 8]) {
      const x = px + dx * Math.cos(angle) + dz * Math.sin(angle);
      const z = pz - dx * Math.sin(angle) + dz * Math.cos(angle);
      const foot = Math.min(y + 11, groundAt(x, z));
      const height = y + 17 - foot;
      batch.add(timber ? 'box' : 'quoin', timber ? paint.dark : paint.stone[1],
        x, foot + height / 2, z, 4.5, height, 4.5, angle);
    }
  }
  lantern(batch, px, y + 11, pz);
  label(root, post.name, x, groundAt(x, z) + 42, z, 0.88);
  return guardPostMarker(root, post, side);
}

function buildLandmarks(root, batch) {
  label(root, westSummit.name, westSummit.x, westSummit.height + 31, westSummit.y, 1.1);
  for (const site of landmarks) {
    const { x, y: z } = site;
    label(root, site.name, x, groundAt(x, z) + 35, z, 0.94);
    if (site.id === snowfield.id) continue;
    for (const [dx, dz, width, height] of [[39, -17, 48, 44], [66, 6, 39, 37], [53, 29, 33, 24]]) {
      const px = x + dx, pz = z + dz;
      batch.add('ridge', 0xaaa294, px, groundAt(px, pz) - height * 0.18, pz,
        width, height, width * 0.74, dx * 0.06, -0.22);
    }
  }
}

function buildMineEntrance(batch, mine) {
  const { x, y: z, facing } = mine.entrance;
  const ground = groundAt(x, z), yaw = -facing * Math.PI / 2;
  const west = facing === 1;
  const rock = west ? 0x586979 : 0x665c55;
  const ore = west ? 0x996b50 : 0x91bccc;
  const { minX, minY, maxX, maxY } = mine.loadingBounds;
  const yardX = (minX + maxX) / 2, yardZ = (minY + maxY) / 2;
  const yardGround = groundAt(yardX, yardZ);
  batch.add('box', west ? 0x60717c : 0x73675b, yardX, yardGround + 0.38, yardZ,
    maxX - minX, 0.74, maxY - minY);
  for (const edge of [minY + 3, maxY - 3]) {
    batch.add('box', 0x9eaeb1, yardX, yardGround + 0.82, edge, maxX - minX - 7, 0.54, 1.3);
  }
  if (west) {
    stonePortal(batch, rock, shades.p.stone, x, ground - 1, z, 57, 42, 12, -yaw);
  } else {
    batch.add('arch', rock, x - facing * 3, ground + 20, z, 57, 42, 12, yaw);
    for (const offset of [-1, 1]) {
      batch.add('box', 0x523b31, x + facing * 4, ground + 15, z + offset * 19,
        9.2, 34, 7.3, 0, offset * 0.13);
      batch.add('box', 0x7d6049, x + facing * 9, ground + 23, z + offset * 15,
        4.4, 17, 3.9, 0, -offset * 0.73);
    }
    batch.add('box', 0x6b4d3a, x + facing * 5, ground + 33, z, 10.5, 7, 47);
    batch.add('box', snow, x + facing * 5, ground + 37, z, 11.5, 1.8, 49);
  }
  for (const edge of [-1, 1]) {
    const footZ = z + edge * 23;
    const footY = Math.min(ground, groundAt(x + facing * 7, footZ));
    batch.add('box', 0x6e533d, x + facing * 8, (footY + ground + 27) / 2, footZ, 9, ground + 27 - footY, 6.6);
    batch.add('box', 0xe0ae64, x + facing * 13, ground + 17, footZ, 3, 6.7, 5.1);
    const heapX = x + facing * (edge > 0 ? 36 : 41), heapZ = z + edge * 28;
    const heapY = Math.min(groundAt(heapX, heapZ), groundAt(heapX + facing * 7, heapZ) + 4,
      groundAt(heapX, heapZ - edge * 8) + 4);
    batch.add('stone', rock, heapX, heapY + 2, heapZ, 19, 12, 22, edge * 0.23);
    batch.add('stone', ore, heapX + facing * 3, heapY + 5, heapZ - edge * 2, 8, 5, 10, edge * 0.32);
  }
  batch.add('box', 0x7a5e43, x + facing * 7, ground + 28, z, 10, 5.6, 54);
  batch.add('box', snow, x + facing * 7, ground + 31, z, 11, 1.8, 55);
  for (let plank = 0; plank < 8; plank++) {
    const start = x + facing * (3 + plank * 5.5), end = start + facing * 5.5;
    batch.add('box', 0x6a5344, start, groundAt(start, z) + 0.7, z, 2.1, 1.6, 15);
    for (const edge of [-1, 1]) {
      const rail = z + edge * 4.8;
      structureBeam(batch, { x: start, y: rail }, { x: end, y: rail }, 0.8, 1.3, 0x515d64, 1.25);
    }
  }
}

function buildMineShell(root, roofLayer, sectionLayer, mine) {
  const spaces = [mine.mouth, ...mine.spaces];
  const xs = [...new Set(spaces.flatMap(space => [space.minX, space.maxX]))].sort((a, b) => a - b);
  const zs = [...new Set(spaces.flatMap(space => [space.minY, space.maxY]))].sort((a, b) => a - b);
  const filled = (i, j) => i >= 0 && i < xs.length - 1 && j >= 0 && j < zs.length - 1 &&
    spaces.some(space => contains(space, { x: (xs[i] + xs[i + 1]) / 2, y: (zs[j] + zs[j + 1]) / 2 }));
  const floor = { positions: [], colors: [] }, overhead = { positions: [], colors: [] };
  const section = { positions: [], colors: [] };
  const west = mine.entrance.facing > 0;
  const dirt = west ? [0x4d565e, 0x475058, 0x555b60] : [0x66564c, 0x5c4d45, 0x645c56];
  const rock = west ? [0x52626d, 0x3a4550, 0x64727d] : [0x675951, 0x514844, 0x79685a];
  const tint = new THREE.Color();
  const vertex = (x, z, height) => [x, mineFloorAt(mine, x) + height, z];
  function panel(layer, a, b, c, d, shade, alternate = shade) {
    layer.positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (const tone of [shade, alternate]) {
      tint.setHex(tone);
      for (let i = 0; i < 3; i++) layer.colors.push(tint.r, tint.g, tint.b);
    }
  }
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      if (!filled(i, j)) continue;
      const corners = [[xs[i], zs[j]], [xs[i], zs[j + 1]], [xs[i + 1], zs[j + 1]], [xs[i + 1], zs[j]]];
      const shade = (i * 2 + j) % dirt.length;
      const [a, b, c, d] = corners.map(p => vertex(...p, 0));
      panel(floor, a, b, c, d, dirt[shade], dirt[(shade + 1) % dirt.length]);
      const [topA, topB, topC, topD] = corners.map(p => vertex(...p, mine.height));
      panel(overhead, topD, topC, topB, topA, rock[1]);
      for (const [edge, dx, dz] of [[0, -1, 0], [1, 0, 1], [2, 1, 0], [3, 0, -1]]) {
        if (filled(i + dx, j + dz)) continue;
        const p = corners[edge], q = corners[(edge + 1) % corners.length];
        if (p[0] === mine.portal.a.x && q[0] === mine.portal.a.x) continue;
        const rim = 12 + ((i + j + edge) % 3) * 2;
        panel(floor, vertex(...p, 0), vertex(...q, 0), vertex(...q, rim), vertex(...p, rim),
          rock[shade], rock[(shade + 2) % rock.length]);
        panel(overhead, vertex(...p, rim), vertex(...q, rim), vertex(...q, mine.height), vertex(...p, mine.height),
          rock[(shade + 2) % rock.length], rock[1]);
      }
    }
  }
  const { minX, maxX, minY, maxY } = mine.cover;
  const cut = [[minX, minY], [minX, maxY], [maxX, maxY], [maxX, minY]];
  const bed = cut.map(p => vertex(...p, -8));
  panel(section, ...bed, rock[1], dirt[1]);
  for (let i = 0; i < cut.length; i++) {
    const next = (i + 1) % cut.length;
    const [a, b] = [cut[i], cut[next]];
    const surface = ([x, z]) => [x, sceneryElevation(x, z), z];
    // The inward faces leave a clear view from the near side of the section.
    panel(section, bed[next], bed[i], surface(a), surface(b), rock[0], rock[2]);
  }
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const sectionMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const [layer, group, paint] of [
    [floor, root, material], [overhead, roofLayer, material], [section, sectionLayer, sectionMaterial],
  ]) {
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute(layer.positions, 3))
      .setAttribute('color', new THREE.Float32BufferAttribute(layer.colors, 3));
    geometry.computeVertexNormals();
    mesh(group, geometry, paint, 0, 0, 0);
  }
}

function buildMine(root, batch, site, cover) {
  const mine = mineInteriors[site.id];
  const roofLayer = new THREE.Group(), sectionLayer = new THREE.Group();
  sectionLayer.visible = false;
  root.add(roofLayer, sectionLayer);
  buildMineEntrance(batch, mine);
  buildMineShell(root, roofLayer, sectionLayer, mine);
  const fixtures = newBatch();
  const west = mine.entrance.facing > 0;
  const grade = x => mineFloorAt(mine, x);
  const track = [mine.portal.a, ...mine.path];
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i];
    const dx = b.x - a.x, dz = b.y - a.y, length = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const at = (t, offset) => ({
      x: lerp(a.x, b.x, t) + offset * dz / length, y: lerp(a.y, b.y, t) - offset * dx / length,
    });
    for (let t = 3 / length; t < 1; t += 5.5 / length) {
      const { x, y: z } = at(t, 0);
      fixtures.add('box', west ? 0x695544 : 0x7c5b41, x, grade(x) + 0.45, z, 15, 0.9, 2.1, yaw);
    }
    for (const side of [-1, 1]) {
      structureBeam(fixtures, at(0, side * 4.7), at(1, side * 4.7), 0.65, 0.95, 0x87918c, 0.9, grade);
    }
    if (i === 1) continue;
    const posts = [-1, 1].map(side => at(0.5, side * (west ? 11 : 13)));
    for (const post of posts) {
      fixtures.add('box', west ? 0x534940 : 0x73513c, post.x, grade(post.x) + 9, post.y, 2.2, 18, 2.2, yaw);
    }
    if (!west) structureBeam(fixtures, ...posts, 2.3, 2.8, 0x846247, 17.5, grade);
    lantern(fixtures, posts[0].x, grade(posts[0].x) + 13, posts[0].y);
  }
  const { x, y: z } = mine.chamber;
  const ore = west ? 0xcf9060 : 0x9cccd2;
  const wallX = west ? mine.room.minX + 6 : mine.room.maxX - 6;
  for (const [i, dz] of [-16, -11, -6, 15, 19].entries()) {
    fixtures.add('stone', ore, wallX, grade(wallX) + 2 + i % 3, z + dz, 5, 5 + i % 3, 4, i * 0.83);
  }
  const workZ = z + (west ? 17 : -22);
  const workY = grade(x);
  fixtures.add('box', 0x49352c, x, workY + 1.1, workZ, west ? 19 : 27, 2.2, 11);
  fixtures.add('box', 0x9b734e, x, workY + 4.2, workZ, 12, 5, 8);
  if (!west) {
    fixtures.add('box', 0x594942, x, workY + 7.5, workZ, 13, 5, 9);
    for (const dx of [-4.5, 4.5]) {
      for (const dz of [-4.6, 4.6]) {
        fixtures.add('wheel', 0x393733, x + dx, workY + 3, workZ + dz, 3.6, 1.25, 3.6, 0, 0, Math.PI / 2);
      }
    }
  }
  lantern(fixtures, wallX, grade(wallX) + 14, z + 5);
  fixtures.mount(root);
  const caption = label(root, mine.name + '矿室', x, workY + 19, z, 0.85);
  caption.visible = false;
  const outside = {
    minX: Math.min(site.x, mine.entrance.x, mine.loadingBounds.minX) - 15,
    maxX: Math.max(site.x, mine.entrance.x, mine.loadingBounds.maxX) + 15,
    minY: mine.loadingBounds.minY - 7, maxY: mine.loadingBounds.maxY + 7,
  };
  return {
    exteriorHeight: 49,
    followHeight: Math.max(...[mine.portal.a, ...mine.path].map(({ x, y }) => sceneryElevation(x, y))) + 39,
    views: [outside, mine.bounds, mine.room],
    show(level, chase = false) {
      cover.visible = roofLayer.visible = level === 0 || chase;
      sectionLayer.visible = caption.visible = level !== 0 && !chase;
    },
  };
}

function buildSite(batch, site, camp) {
  const { x, y: z, kind, radius } = site;
  if (kind === 'graveyard') return buildCamp(batch, site, camp);

  const y = groundAt(x, z);
  const post = structureSite(site, radius + 11);
  batch.add('pillar', 0x7b8589, x, y + 0.4, z, 35, 2, 35);
  batch.add('box', 0x73675b, post.x, post.elevation + 12, post.z, 44, 24, 31, post.angle);
  roof(batch, 0x56676d, post.x, post.elevation + 24, post.z, 49, 36, 16, post.angle, 'hip');
  for (const edge of [-1, 1]) {
    const px = post.x + edge * Math.cos(post.angle) * 28;
    const pz = post.z - edge * Math.sin(post.angle) * 28;
    const y = groundAt(px, pz);
    batch.add('box', 0x95754c, px, y + 4, pz, 12, 8, 13, post.angle);
    batch.add('box', 0x514c48, px, y + 8, pz, 12.5, 1.5, 13.5, post.angle);
  }
}

function buildBoardwalk(batch) {
  for (let i = 1; i < ledgeBoardwalk.length; i++) {
    const a = ledgeBoardwalk[i - 1], b = ledgeBoardwalk[i];
    const dx = b.x - a.x, dz = b.y - a.y;
    const length = Math.hypot(dx, dz), count = Math.ceil(length / 5.3);
    const at = (fraction, edge = 0) => ({
      x: lerp(a.x, b.x, fraction) - edge * dz / length,
      y: lerp(a.y, b.y, fraction) + edge * dx / length,
    });
    for (let plank = 0; plank < count; plank++) {
      structureBeam(batch, at(plank / count), at((plank + 0.97) / count), 2.8, 27,
        plank % 3 ? 0x85735e : 0x725d4a, -0.9);
    }
    const next = ledgeBoardwalk[i + 1];
    if (next) {
      const yaw = Math.atan2(next.x - a.x, next.y - a.y);
      batch.add('box', 0x796651, b.x, groundAt(b.x, b.y) + 1.6, b.y, 27, 1.1, 4.3, yaw);
    }
    for (let post = 0; post < count; post += 3) {
      const edge = at(post / count, 13.7);
      const y = groundAt(edge.x, edge.y);
      batch.add('box', 0x5b5044, edge.x, y + 4, edge.y, 2.7, 15, 2.7);
      structureBeam(batch, edge, at(Math.min(1, (post + 3) / count), 13.7), 2.0, 2.4, 0x75624c, 8.1);
    }
  }
}

function buildPineGorge(batch) {
  for (let i = 1; i < pineGorgeRoad.length; i++) {
    const a = pineGorgeRoad[i - 1], b = pineGorgeRoad[i];
    const dx = b.x - a.x, dz = b.y - a.y;
    const length = Math.hypot(dx, dz);
    const yaw = -Math.atan2(dz, dx);
    for (const side of [-1, 1]) {
      for (let segment = 0; segment < 4; segment++) {
        const t = (segment + 0.5) / 4;
        const x = lerp(a.x, b.x, t) + side * 28 * dz / length;
        const z = lerp(a.y, b.y, t) - side * 28 * dx / length;
        const y = groundAt(x, z);
        const block = length / 4 - 0.5;
        batch.add('quoin', 0x607381, x, y - 2.8, z, block, 14.6, 7.5, yaw);
        batch.add('quoin', snow, x, y + 4.7, z, block + 0.2, 1.6, 8, yaw);
        if (segment === 1) lantern(batch, x, y + 9, z);
      }
    }
  }
}

function buildPass(root, batch, pass) {
  const { x, y: z } = pass;
  label(root, pass.name, x, groundAt(x, z) + 39, z, 0.9);
  if (pass.id === 'pine-gorge') {
    buildPineGorge(batch);
    return;
  }
  for (const side of [-1, 1]) {
    const px = x + side * 23;
    const y = groundAt(px, z);
    if (pass.id === 'west-ridge') {
      batch.add('stone', 0x73818a, px, y + 3, z, 20, 11, 15);
      batch.add('stone', 0x889ba5, px + 2, y + 9, z - 1, 13, 9, 11, side * 0.25);
      batch.add('stone', snow, px + 1, y + 14, z - 1, 9, 6, 8, side * -0.12);
    }
    batch.add('box', 0x6e5d4a, px, y + 10, z, 3, 20, 3, 0, side * 0.1);
    batch.add('box', 0xd4b479, px, y + 20, z, 5, 6, 5);
  }
}

function terrainRing(root, node) {
  const divisions = 48;
  const vertices = [], faces = [];
  const outerRadius = node.radius;
  for (let i = 0; i <= divisions; i++) {
    const angle = i * Math.PI * 2 / divisions;
    for (const radius of [outerRadius - 2.7, outerRadius]) {
      const x = node.x + Math.cos(angle) * radius, z = node.y + Math.sin(angle) * radius;
      vertices.push(x, elevationAt(x, z, node) + 1.1, z);
    }
    if (i < divisions) {
      const index = i * 2;
      faces.push(index, index + 2, index + 1, index + 1, index + 2, index + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(faces);
  const progressGeometry = geometry.clone();
  const base = mesh(root, geometry,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.62, depthWrite: false }), 0, 0, 0);
  const progress = mesh(root, progressGeometry,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 0, 0.65, 0);
  return { base, progress, divisions };
}

function signTexture(title) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 104;
  const context = canvas.getContext('2d');
  context.scale(2, 2);
  context.font = '700 31px "Microsoft YaHei", sans-serif';
  const width = Math.min(248, context.measureText(title).width + 26);
  const left = (256 - width) / 2;
  context.fillStyle = '#182932e8';
  context.fillRect(left, 5, width, 40);
  context.strokeStyle = '#b3cdd0a8';
  context.strokeRect(left + 0.5, 5.5, width - 1, 39);
  context.fillStyle = '#f3f9fc';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(title, 128, 26);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function label(root, title, x, y, z, scale = 1) {
  const texture = signTexture(title);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
  sprite.position.set(x, y, z);
  sprite.scale.set(138 * scale, 28 * scale, 1);
  const worldPosition = new THREE.Vector3();
  sprite.onBeforeRender = (_renderer, _scene, camera) => {
    const distance = camera.position.distanceTo(worldPosition.setFromMatrixPosition(sprite.matrixWorld));
    const size = scale * clamp(distance / 1250, 0.25, frostpassScale) / frostpassScale;
    sprite.scale.set(138 * size, 28 * size, 1);
    sprite.updateMatrixWorld();
  };
  root.add(sprite);
  return sprite;
}

function bannerModel(root, texture, x, base, z, mast, width, height, tint = 0xa2a8a7) {
  const anchor = new THREE.Group();
  root.add(anchor);
  anchor.position.set(x, base, z);
  anchor.rotation.y = -0.28;
  const wood = new THREE.MeshLambertMaterial({ color: 0x544c40 });
  const pole = mesh(anchor, new THREE.CylinderGeometry(1.2, 1.65, mast, 7), wood, 0, mast / 2, 0);
  pole.castShadow = true;
  const beam = new THREE.CylinderGeometry(0.73, 0.73, width + 5, 6).rotateZ(Math.PI / 2);
  mesh(anchor, beam, wood, 0, mast - 3.3, 1.2);
  const cloth = new THREE.PlaneGeometry(width, height, 7, 8);
  const fabric = mesh(anchor, cloth, new THREE.MeshLambertMaterial({
    map: texture, color: tint, alphaTest: 0.44, side: THREE.DoubleSide,
  }), 0, mast - 3.6 - height / 2, 1.5);
  const points = cloth.attributes.position;
  return {
    fabric,
    sway(now) {
      for (let i = 0; i < points.count; i++) {
        const drape = 0.5 - points.getY(i) / height;
        const ripple = Math.sin(now / 350 + points.getX(i) * 0.18 + drape * 2.1);
        points.setZ(i, drape * (1.2 + ripple * width * 0.13));
      }
      points.needsUpdate = true;
    },
  };
}

function objectiveMarker(root, site, texture) {
  const anchor = groupAt(root, site.x, site.y);
  anchor.position.y = elevationAt(site.x, site.y, site);
  const mast = site.floor ? 24 : 41;
  const size = site.floor ? 12 : 23;
  const plinth = newBatch();
  let foot = -1.8;
  if (!site.floor) {
    for (const [dx, dz] of [[-10, 0], [10, 0], [0, -9], [0, 9]]) {
      foot = Math.min(foot, groundAt(site.x + dx, site.y + dz) - anchor.position.y - 0.8);
    }
  }
  plinth.add('battered', 0x626e72, 0, (foot + 1.7) / 2, 0, size, 1.7 - foot, size * 0.91);
  plinth.add('octagon', 0x9caeb2, 0, 1.9, 0, size * 0.86, 1.65, size * 0.80);
  plinth.add('quoin', 0xd0dce0, -size * 0.15, 2.6, size * 0.10, size * 0.49, 0.6, size * 0.26, -0.39);
  plinth.add('octagon', 0x59676b, 0, 3.6, 0, size * 0.31, 2.0, size * 0.30);
  plinth.mount(anchor, false);
  const flag = bannerModel(anchor, texture, 0, 3.9, 0, mast, site.floor ? 16 : 23, site.floor ? 15 : 27);
  const gem = mesh(anchor, new THREE.OctahedronGeometry(2.6), new THREE.MeshBasicMaterial(), 0, mast + 5.6, 0);
  const { base, progress, divisions } = terrainRing(root, site);
  const caption = site.floor ? null : label(root, site.name, site.x, anchor.position.y + mast + 16, site.y);
  return {
    update(node, now) {
      const tint = sideColor[node.owner] || sideColor.neutral;
      const active = node.kind !== 'armory' || node.open;
      anchor.visible = base.visible = !node.destroyed;
      if (caption) caption.visible = !node.destroyed;
      const shown = sideColor[node.capturing || node.burningBy] || tint;
      flag.fabric.material.color.setHex(shown);
      gem.material.color.setHex(!active ? 0x787b7c : node.kind === 'armory' ? 0xf2bb65 : shown);
      base.material.color.setHex(tint);
      base.material.opacity = node.contested ? 0.45 + Math.sin(now / 140) * 0.15 : active ? 0.66 : 0.30;
      const progressCount = !node.destroyed && node.capturing ? Math.ceil(node.progress * divisions) * 6 : 0;
      progress.visible = progressCount > 0;
      progress.geometry.setDrawRange(0, progressCount);
      progress.material.color.setHex(shown);
      if (anchor.visible) flag.sway(now);
    },
  };
}

function wagonModel(root) {
  const anchor = new THREE.Group();
  anchor.scale.setScalar(frostpassExpansion);
  root.add(anchor);
  const batch = newBatch();
  batch.add('box', 0x715441, 0, 6, 0, 16, 5, 24);
  batch.add('box', 0x86694f, 0, 11, -3, 13, 9, 14);
  batch.add('box', 0xb89a6a, 0, 15, -3, 14, 2.1, 15);
  batch.add('box', 0x665046, 0, 5, 16, 5, 2, 15);
  for (const x of [-9, 9]) {
    for (const z of [-8, 8]) {
      batch.add('wheel', 0x433834, x, 4.6, z, 8.6, 2.4, 8.6, 0, Math.PI / 2);
    }
  }
  batch.mount(anchor);
  const lamp = mesh(anchor, new THREE.OctahedronGeometry(4), new THREE.MeshBasicMaterial(), 0, 23, 0);
  let current = null;
  return {
    update(wagon) {
      anchor.visible = Boolean(wagon);
      if (!wagon) { current = null; return; }
      if (current === wagon) {
        const dx = wagon.x - anchor.position.x, dz = wagon.y - anchor.position.z;
        if (dx * dx + dz * dz > 0.0001) anchor.rotation.y = Math.atan2(dx, dz);
      } else {
        anchor.rotation.y = forts[wagon.side].direction * -Math.PI / 2;
      }
      current = wagon;
      anchor.position.set(wagon.x, worldElevationAt(wagon.x, wagon.y), wagon.y);
      lamp.material.color.setHex(wagon.interceptProgress > 0 ? 0xffce63 : sideColor[wagon.side]);
    },
  };
}

function salvageModels(root) {
  const boxGeometry = new THREE.BoxGeometry();
  const gemGeometry = new THREE.OctahedronGeometry(1, 0);
  const boxMaterial = new THREE.MeshLambertMaterial({ color: 0xdba16b });
  const gemMaterial = new THREE.MeshBasicMaterial();
  const stamp = new THREE.Object3D();
  const tint = new THREE.Color();
  let capacity = 0, boxes, gems;

  function resize(size) {
    for (const previous of [boxes, gems]) {
      if (!previous) continue;
      previous.removeFromParent();
      previous.dispose();
    }
    capacity = size;
    boxes = new THREE.InstancedMesh(boxGeometry, boxMaterial, size);
    gems = new THREE.InstancedMesh(gemGeometry, gemMaterial, size);
    for (const instance of [boxes, gems]) {
      instance.count = 0;
      instance.frustumCulled = false;
      root.add(instance);
    }
  }
  resize(32);

  return {
    update(salvage, time, now) {
      if (salvage.length > capacity) resize(Math.max(salvage.length, capacity * 2));
      boxes.count = gems.count = salvage.length;
      for (const [i, piece] of salvage.entries()) {
        const unit = piece.carrier;
        const height = worldElevationAt(piece.x, piece.y, unit || piece);
        const lift = unit ? unitModelHeight(unit, time) + 6 : 0;
        const scale = unit ? 1 : frostpassExpansion;
        const size = Math.min(1.5, 0.9 + piece.amount * 0.095);
        stamp.position.set(piece.x, height + lift + 3 * scale, piece.y);
        stamp.rotation.set(0, (now / 1450 + i * 0.77) % (Math.PI * 2), 0);
        stamp.scale.set(7.5, 5.1, 6.3).multiplyScalar(size * scale);
        stamp.updateMatrix();
        boxes.setMatrixAt(i, stamp.matrix);
        stamp.position.y += (6 + size) * scale;
        stamp.scale.setScalar(2.4 * size * scale);
        stamp.updateMatrix();
        gems.setMatrixAt(i, stamp.matrix);
        gems.setColorAt(i, tint.setHex(sideColor[piece.side]));
      }
      boxes.instanceMatrix.needsUpdate = gems.instanceMatrix.needsUpdate = true;
      if (gems.instanceColor) gems.instanceColor.needsUpdate = true;
    },
  };
}

function reconModel(root, side) {
  const plane = new THREE.Group();
  plane.scale.setScalar(frostpassExpansion);
  root.add(plane);
  const skin = new THREE.BufferGeometry();
  const vertices = [
    0, 4, 29, -27, 0, -4, -9, 2, -19, 0, -1, -25,
    9, 2, -19, 27, 0, -4, 0, 7.5, 1,
  ];
  skin.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  skin.setIndex([0, 6, 1, 1, 6, 2, 2, 6, 3, 3, 6, 4, 4, 6, 5, 5, 6, 0]);
  skin.computeVertexNormals();
  const membrane = mesh(plane, skin,
    new THREE.MeshLambertMaterial({ color: 0xf3e0b1, side: THREE.DoubleSide }), 0, 0, 0);
  membrane.receiveShadow = false;

  const frame = newBatch();
  frame.add('box', 0x63483c, 0, 2, 0, 2, 1.8, 55, 0, 0, -0.092);
  frame.add('box', sideColor[side], 0, 2.1, -6, 48, 1.3, 2.8);
  frame.add('box', sideColor[side], 0, 1.3, -30, 5.5, 1.1, 14);
  frame.add('box', sideColor[side], 0, -1.5, -39, 3.5, 1.1, 11, 0, 0, 0.34);
  frame.add('box', 0x997d61, 0, -5.4, -5, 7, 7, 10);
  frame.mount(plane, false);
  const shadow = mesh(root, new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x2e4d60, transparent: true, opacity: 0.18, depthWrite: false }), 0, 0, 0);
  shadow.scale.set(46, 1, 37).multiplyScalar(frostpassExpansion);

  return {
    update(flight, now) {
      plane.visible = shadow.visible = Boolean(flight);
      if (!flight) return;
      const terrain = worldGroundAt(flight.x, flight.y);
      const axis = Math.PI / 2 - flight.heading;
      const beat = Math.sin(now / 350);
      const altitude = Math.max(terrain + 45 * frostpassExpansion, flight.altitude) + beat * 1.4 * frostpassExpansion;
      plane.position.set(flight.x, altitude, flight.y);
      plane.rotation.set(0.1 * beat, axis, 0.18 * Math.sin(now / 490), 'YXZ');
      shadow.position.set(flight.x, terrain + 1.65 * frostpassExpansion, flight.y);
      shadow.rotation.y = axis;
    },
  };
}

function readinessLamps(root, fort) {
  const baseX = fort.gate.x + fort.direction * 11, baseZ = fort.gate.y + fort.gate.width / 2 + 8;
  const geometry = new THREE.OctahedronGeometry(3.1);
  const lamps = [0, 8, 16].map(offset => mesh(root, geometry, new THREE.MeshBasicMaterial(),
    baseX, groundAt(baseX, baseZ) + 10 + offset, baseZ));
  return {
    update(value) {
      for (const [index, lamp] of lamps.entries()) lamp.material.color.setHex(value > index ? 0xffbf58 : 0x3c4247);
    },
  };
}

function observeBuildings(view, buildings) {
  const caveLevels = new Map([...buildings.values()].filter(({ layout }) => layout.portal)
    .map(building => [building.layout.floor, building]));
  const controls = document.createElement('div');
  controls.className = 'frost-build-view';
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', '建筑剖面');
  controls.hidden = true;
  controls.innerHTML = '<span></span><button type="button" data-level="0">外观</button>' +
    '<button type="button" data-level="1">一楼</button><button type="button" data-level="2">二楼</button>';
  view.container.appendChild(controls);
  const buttons = [...controls.querySelectorAll('button')];
  const caption = controls.querySelector('span');
  let selected = null, level = 0, automatic = false, chase = false, caveFollowOffset = null;

  function show(building, next, enclosed = false) {
    if (selected === building && level === next && chase === enclosed) return;
    if (selected && selected !== building) selected.model.show(0);
    selected = building;
    level = next;
    chase = enclosed;
    controls.hidden = !selected || chase;
    if (!selected) return;
    selected.model.show(level, chase);
    caption.textContent = selected.layout.name;
    const cave = Boolean(selected.layout.portal);
    buttons[1].textContent = cave ? '坑道' : selected.layout.stair ? '一楼' : '大厅';
    buttons[2].textContent = cave ? '矿室' : '二楼';
    buttons[2].hidden = !cave && !selected.layout.stair;
    for (const button of buttons) button.setAttribute('aria-pressed', String(Number(button.dataset.level) === level));
  }

  function focus(building, next) {
    automatic = false;
    show(building, next);
    const { bounds, hall, hallHeight, base, rise, upperWalls, side, direction, x, y } = building.layout;
    if (building.layout.portal) {
      const { entrance, chamber } = building.layout;
      const rect = building.model.views[next];
      const lower = next ? mineFloorAt(building.layout, chamber.x) : base;
      view.focusBounds(roomBounds(rect, lower, next === 0 ? 49 : 35, 8)
        .map(point => point.multiplyScalar(frostpassScale)),
      next ? [0, 500, 100] : [entrance.facing * 305, 190, 180]);
      return;
    }
    const elevation = next === 2 ? base + rise : base;
    const rect = next && hall ? hall : bounds;
    const size = next ? hallHeight ?? (next === 2 ? upperWalls[0].height : rise) : building.model.exteriorHeight;
    const towardValley = Math.sign(valleyCenterAt(y) - x) || 1;
    const exteriorOffset = hall ? [direction * 310, 232, side === 'p' ? 218 : -218]
      : side === 'p' ? [towardValley * 255, 212, -235] : [towardValley * 302, 230, 171];
    view.focusBounds(roomBounds(rect, elevation, size, next ? 0 : 18).map(point => point.multiplyScalar(frostpassScale)),
      next ? undefined : exteriorOffset);
  }

  function clearCutaway() {
    automatic = false;
    caveFollowOffset = null;
    show(null, 0);
  }

  function followCave(unit, cave) {
    if (view.isChaseView || caveFollowOffset) return;
    caveFollowOffset = view.camera.position.clone().sub(view.controls.target);
    view.battleCamera.setView(() => {
      const y = worldElevationAt(unit.x, unit.y, unit);
      view.controls.target.set(unit.x, y + 14, unit.y);
      view.camera.position.set(unit.x, cave.model.followHeight * frostpassScale, unit.y + 36);
    });
  }

  function leaveCave() {
    if (!caveFollowOffset) return;
    view.battleCamera.setView(() => view.camera.position.copy(view.controls.target).add(caveFollowOffset));
    caveFollowOffset = null;
  }

  controls.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (selected && button) focus(selected, Number(button.dataset.level));
  });

  return {
    focusBuilding(id) {
      const building = buildings.get(id);
      if (!building) return false;
      focus(building, building.layout.stair || building.layout.portal ? 2 : 1);
      return true;
    },
    clearCutaway,
    track(sim) {
      const unit = view.followedUnitId === null ? null : sim.unitById(view.followedUnitId);
      if (!unit) {
        if (automatic) clearCutaway();
        return;
      }
      automatic = true;
      const location = { x: unit.x / frostpassScale, y: unit.y / frostpassScale };
      const cave = caveLevels.get(unit.ramp || unit.floor);
      if (cave) {
        if (view.isChaseView) leaveCave();
        else followCave(unit, cave);
        show(cave, contains(cave.layout.room, location) ? 2 : 1, Boolean(view.isChaseView));
        return;
      }
      leaveCave();
      if (view.isChaseView) {
        show(null, 0);
        return;
      }
      if (unit.floor || unit.ramp) {
        show(buildings.get(unit.ramp || unit.floor) || null, unit.floor ? 2 : 1);
        return;
      }
      for (const building of buildings.values()) {
        const { layout } = building;
        if (layout.portal) continue;
        if (containsBeveled(layout.hall || layout.bounds, layout.bevel ?? 0, location)
            || (layout.gallery && contains(layout.gallery, location))) {
          show(building, 1);
          return;
        }
      }
      show(null, 0);
    },
    visible(entity) {
      const cave = caveLevels.get(entity.floor);
      if (cave) return cave === selected && level > 0;
      if (level && selected?.layout.portal) {
        return !contains(selected.layout.cover, {
          x: entity.x / frostpassScale, y: (entity.worldY ?? entity.y) / frostpassScale,
        }) || entity.ramp === selected.layout.floor;
      }
      if (!level || !selected?.layout.stair) return true;
      const { id, bounds, bevel } = selected.layout;
      if (entity.ramp === id) return true;
      const location = { x: entity.x / frostpassScale, y: (entity.worldY ?? entity.y) / frostpassScale };
      if (entity.floor === id || containsBeveled(bounds, bevel, location)) {
        return level === 2 ? entity.floor === id : entity.floor !== id;
      }
      return true;
    },
    unmount() { controls.remove(); },
  };
}

export function mountFrostpassScene(view, root) {
  root.add(new THREE.HemisphereLight(0xc2e5ff, 0x738ba1, 0.53));
  const landscape = new THREE.Group();
  landscape.scale.setScalar(frostpassScale);
  root.add(landscape);
  const mineCovers = buildGround(landscape);
  buildOutcrops(landscape);
  buildIceCracks(landscape);
  const batch = newBatch();
  const camps = new Map(objectives.filter(site => site.kind === 'graveyard')
    .map(site => [site.id, structureSite(site, site.radius + 24)]));
  buildAlpineScenery(batch, [...camps.values()]);
  buildFortWindbreaks(batch);

  for (const crossing of crossings) buildCrossing(batch, crossing);
  buildBoardwalk(batch);
  for (const pass of passes) buildPass(landscape, batch, pass);
  buildLandmarks(landscape, batch);
  const sides = ['p', 'e'];
  const gates = {}, lamps = {}, recon = {}, posts = {}, captainMarkers = {};
  const buildings = new Map();
  const wagons = new Map(), markers = new Map(), towers = new Map();
  const cargo = salvageModels(root);
  const cloth = bannerTexture();
  for (const side of sides) {
    const fort = forts[side];
    const model = buildFort(batch, landscape, fort);
    gates[side] = model.gate;
    buildings.set(fort.id, { layout: fort, model });
    lamps[side] = readinessLamps(landscape, fort);
    recon[side] = reconModel(root, side);
    posts[side] = fort.guardPosts.map(post => guardPostMarker(landscape, post, side));
    captainMarkers[side] = buildCaptainPost(landscape, batch, captainPosts[side]);
    buildSupplyDepot(batch, fort);
    const height = groundAt(fort.x, fort.y);
    label(landscape, fort.name, fort.x, height + model.exteriorHeight + 19, fort.y, 1.30);
  }
  for (const site of objectives) {
    if (site.kind === 'tower') {
      const tower = towerBuildings[site.id];
      const model = buildTower(landscape, tower, cloth);
      towers.set(site.id, model);
      buildings.set(site.id, { layout: tower, model });
    } else {
      markers.set(site.id, objectiveMarker(landscape, site, cloth));
      if (site.kind === 'mine') {
        const model = buildMine(landscape, batch, site, mineCovers[site.id]);
        buildings.set(site.id, { layout: mineInteriors[site.id], model });
        wagons.set(site.id, wagonModel(root));
      } else {
        buildSite(batch, site, camps.get(site.id));
      }
    }
  }
  batch.mount(landscape);
  const { bounds, center } = viewBounds(buildings);
  for (const point of bounds) point.multiplyScalar(frostpassScale);
  center.multiplyScalar(frostpassScale);
  const observer = observeBuildings(view, buildings);

  function update(sim, now) {
    observer.track(sim);
    for (const node of sim.nodes) {
      markers.get(node.id)?.update(node, now);
      towers.get(node.id)?.update(node, sim.t, now);
    }
    for (const side of sides) {
      gates[side].visible = !sim.fortGates[side];
      lamps[side].update(sim.readiness[side]);
      const flight = sim.reconFlights?.find(flight => flight.side === side);
      recon[side].update(flight, now);
      captainMarkers[side].visible = !sim.captains[side].dead;
      for (const [index, post] of posts[side].entries()) {
        post.visible = Boolean(sim.guards?.[side]?.[index] && !sim.guards[side][index].dead);
      }
    }
    for (const [id, wagon] of wagons) wagon.update(sim.wagons.find(active => active.mineId === id));

    cargo.update((sim.salvage || []).filter(observer.visible), sim.t, now);
  }

  return {
    bounds,
    overviewBounds: bounds,
    overviewCenter: center,
    overviewScale: frostpassExpansion,
    focusScale: frostpassScale,
    focusBuilding: observer.focusBuilding,
    visible: observer.visible,
    clearCutaway: observer.clearCutaway,
    update,
    reset(sim) { update(sim, 0); },
    unmount() {
      observer.unmount();
      root.traverse(object => {
        if (object.isInstancedMesh) object.dispose();
      });
    },
  };
}
