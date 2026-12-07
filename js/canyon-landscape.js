import * as THREE from '../lib/three/three.module.min.js';
import { canyonBounds, canyonBuffs, canyonCover, canyonEdgeOffset, canyonOutbuildings, canyonRim, dryGroundAt,
  groundAt, headquarters, roadStrengthAt, segmentDistance } from './canyon-layout.js';

const { w: width, h: depth } = canyonBounds;
const { lerp, smoothstep } = THREE.MathUtils;
const camps = Object.values(headquarters);
const rooms = [...canyonBuffs.flatMap(buff => buff.hut ? [buff.hut] : []),
  ...canyonOutbuildings.map(site => site.footprint)];
const groundOpenings = [...camps.map(camp => camp.decks[0]), ...rooms];
const clearings = [...camps.flatMap(camp => [camp.decks[1], camp.graveDeck]), ...rooms];
const passages = camps.flatMap(camp => [...camp.links, ...camp.jumps, {
  a: camp.tunnel.points[0], b: camp.tunnel.points.at(-1), width: camp.tunnel.width,
}]);

function hash(x, z) {
  const n = Math.imul(x, 0x1b873593) ^ Math.imul(z, 0x5bd1e995);
  return ((Math.imul(n ^ (n >>> 15), 0x85ebca6b) ^ (n >>> 7)) >>> 0) / 4294967296;
}

function noise(x, z) {
  const col = Math.floor(x), row = Math.floor(z);
  const u = smoothstep(x - col, 0, 1), v = smoothstep(z - row, 0, 1);
  return lerp(lerp(hash(col, row), hash(col + 1, row), u),
    lerp(hash(col, row + 1), hash(col + 1, row + 1), u), v);
}

function soilGrain() {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const tone = Math.round(220 + 22 * noise(x / 5, z / 5) + 12 * hash(x + 77, z - 29));
      const index = (z * size + x) * 4;
      pixels[index] = pixels[index + 1] = pixels[index + 2] = tone;
      pixels[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function groundAxis(size, firstEdge, lastEdge) {
  return [...new Set([
    ...Array.from({ length: size / 8 + 1 }, (_, index) => index * 8),
    ...groundOpenings.flatMap(room => [room[firstEdge], room[lastEdge]]),
  ])].sort((a, b) => a - b);
}

function buildGround(root) {
  // 室内地面由楼板和小屋模型绘制，地形网格在这些位置开口。
  const xs = groundAxis(width, 'left', 'right'), zs = groundAxis(depth, 'top', 'bottom');
  const geometry = new THREE.PlaneGeometry(width, depth, xs.length - 1, zs.length - 1);
  const cells = geometry.index.array;
  const indices = [];
  for (let row = 0; row < zs.length - 1; row++) {
    for (let col = 0; col < xs.length - 1; col++) {
      if (groundOpenings.some(room => xs[col] >= room.left && xs[col + 1] <= room.right
        && zs[row] >= room.top && zs[row + 1] <= room.bottom)) continue;
      const index = (row * (xs.length - 1) + col) * 6;
      for (let vertex = 0; vertex < 6; vertex++) indices.push(cells[index + vertex]);
    }
  }
  geometry.setIndex(indices);

  const damp = new THREE.Color(0x31462c), moss = new THREE.Color(0x758744);
  const ochre = new THREE.Color(0x96603d), straw = new THREE.Color(0xc0a26a);
  const woodlandTrail = new THREE.Color(0x8a8b79), desertTrail = new THREE.Color(0xd2b98e);
  const slate = new THREE.Color(0x585e57), paleSlate = new THREE.Color(0x82887a);
  const redstone = new THREE.Color(0x916044), paleStone = new THREE.Color(0xc38a60);
  const color = new THREE.Color(), blendColor = new THREE.Color(), stone = new THREE.Color();
  const { position, uv } = geometry.attributes;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = xs[i % xs.length], z = zs[Math.floor(i / xs.length)];
    const height = groundAt(x, z), dry = dryGroundAt(x, z);
    const edge = canyonEdgeOffset(x, z);
    const slope = Math.hypot(groundAt(x + 5, z) - height, groundAt(x, z + 5) - height) / 5;
    const patches = noise(x / 47, z / 47);
    const flecks = noise(x / 16 + 19, z / 16 - 13);
    const cover = 0.72 * patches + 0.28 * flecks;
    const path = roadStrengthAt(x, z) + (flecks - 0.5) * 0.11;
    const road = smoothstep(path, 0.13, 0.65);
    const exposure = Math.max(0.85 * smoothstep(edge, -40, 55), smoothstep(slope, 0.43, 1.25));
    const layers = 0.5 + Math.sin(height * 0.19 + 3 * (patches - 0.5)) * 0.29;
    color.lerpColors(damp, moss, smoothstep(cover, 0.16, 0.86))
      .lerp(blendColor.lerpColors(ochre, straw, cover), dry);
    color.multiplyScalar(1 - 0.19 * smoothstep(path, 0.04, 0.35));
    color.lerp(blendColor.lerpColors(woodlandTrail, desertTrail, dry), road * (0.80 + flecks * 0.15));
    stone.lerpColors(slate, paleSlate, 0.68 * patches + 0.32 * layers)
      .lerp(blendColor.lerpColors(redstone, paleStone, layers), dry);
    stone.lerp(moss, 0.35 * (1 - dry) * smoothstep(patches, 0.5, 0.82) * (1 - smoothstep(slope, 0.45, 1.4)));
    color.lerp(stone, exposure * (1 - road * 0.64));
    color.multiplyScalar((0.91 + 0.15 * flecks) * (1 - 0.25 * smoothstep(-height, 0, 18)));
    position.setXYZ(i, x - width / 2, height, z - depth / 2);
    uv.setXY(i, x / 44, z / 44);
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, map: soilGrain() }));
  ground.name = 'canyon-ground';
  ground.position.set(width / 2, 0, depth / 2);
  ground.receiveShadow = true;
  root.add(ground);
}

function plantable(x, z, clearance) {
  const point = { x, y: z };
  return roadStrengthAt(x, z, clearance) < 0.19 && !clearings.some(room => x > room.left - clearance && x < room.right + clearance
    && z > room.top - clearance && z < room.bottom + clearance)
    && !passages.some(link => segmentDistance(point, link.a, link.b) < link.width / 2 + clearance);
}

function outcropGeometry() {
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const cut = 1 + 0.13 * Math.sin(x * 7 + y * 3 + z * 5);
    position.setXYZ(i, x * cut + y * 0.19, y * cut + x * 0.1, z * cut - y * 0.12);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function buildScenery(root) {
  let seed = 31837;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const transform = new THREE.Object3D(), tint = new THREE.Color();
  const bark = [], pines = [], brush = [], rocks = [], stumps = [];
  const slate = [0x515b56, 0x737d72, 0x8c9385];
  const sandstone = [0x935c3d, 0xae724d, 0xbe8a61];
  const evergreen = [0x304839, 0x3d5a3a, 0x566b46];

  function place(batch, color, x, y, z, sx, sy, sz, yaw, lean = 0) {
    transform.position.set(x, y, z);
    transform.scale.set(sx, sy, sz);
    transform.rotation.set(lean, yaw, lean * 0.45);
    transform.updateMatrix();
    batch.push({ matrix: transform.matrix.clone(), color });
  }

  function scatter([x, z, rx, rz, count], put) {
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2, radius = Math.sqrt(random());
      put(x + Math.cos(angle) * radius * rx, z + Math.sin(angle) * radius * rz);
    }
  }

  function pine(x, z, size) {
    const y = groundAt(x, z), yaw = random() * Math.PI * 2;
    place(bark, 0x4b3c31, x, y + size * 0.31, z, size * 0.067, size * 0.68, size * 0.067, yaw);
    for (let i = 0; i < evergreen.length; i++) {
      const radius = size * (0.45 - i * 0.11);
      place(pines, evergreen[i], x + i * size * 0.019, y + size * (0.59 + i * 0.24), z,
        radius, size * (0.82 - i * 0.09), radius * (0.9 + random() * 0.18), yaw + i * 0.45, i * 0.04);
    }
  }

  function snag(x, z, size) {
    const y = groundAt(x, z), yaw = random() * Math.PI * 2;
    place(bark, 0x6a5037, x, y + size * 0.41, z, size * 0.092, size, size * 0.092, yaw, 0.12);
    const length = size * 0.51;
    place(bark, 0x715638, x, y + size * 0.6, z + length * 0.28,
      size * 0.052, length, size * 0.052, yaw, 0.84);
  }

  const groves = [
    [225, 273, 148, 150, 57], [375, 212, 110, 92, 34], [987, 252, 189, 140, 67],
    [1071, 543, 158, 213, 74], [246, 640, 128, 169, 59], [494, 691, 80, 93, 29], [824, 546, 73, 116, 24],
  ];
  for (const grove of groves) scatter(grove, (x, z) => {
    const size = 22 + random() * 31;
    if (canyonEdgeOffset(x, z) < 22 && plantable(x, z, size * 0.38)) pine(x, z, size);
  });
  const dryGroves = [[258, 1135, 104, 118, 17], [1035, 1291, 162, 224, 29], [288, 1385, 115, 117, 19]];
  for (const grove of dryGroves) scatter(grove, (x, z) => {
    const size = 14 + random() * 27;
    if (plantable(x, z, size * 0.36)) {
      if (random() < 0.25) pine(x, z, size);
      else snag(x, z, size);
    }
  });

  for (let z = 30; z < depth - 30; z += 23) {
    const { west, east } = canyonRim(z);
    for (const [edge, side] of [[west, -1], [east, 1]]) {
      for (const shelf of [22, 82]) {
        if (shelf === 22 && noise(z / 74, 11 + side) < 0.32) continue;
        const x = edge + side * (shelf + random() * 35);
        const spotZ = z + (random() - 0.5) * 28;
        const dry = dryGroundAt(x, spotZ);
        const size = shelf < 30 ? 13 + random() * 24 : 29 + random() * 29;
        const colors = dry > 0.5 ? sandstone : slate;
        const y = groundAt(x, spotZ);
        const lowerFace = groundAt(x - side * size * 0.48, spotZ);
        const anchor = Math.min(y - size * 0.21, lowerFace + size * 0.16);
        place(rocks, colors[Math.floor(random() * colors.length)], x, anchor, spotZ,
          size * (1.15 + random() * 0.5), size * lerp(1.06, 0.56, dry),
          size * (0.88 + random() * 0.38), random() * Math.PI, (random() - 0.5) * 0.55);
      }
    }
  }

  scatter([width / 2, depth / 2, 471, 664, 850], (x, z) => {
    if (!plantable(x, z, 11)) return;
    const y = groundAt(x, z), dry = dryGroundAt(x, z);
    if (y < -5 || y > 42 || random() < dry * 0.35) return;
    const size = 2.6 + random() * 4.7;
    const color = dry > 0.58 ? 0x9d8450 : random() < 0.45 ? 0x687e3f : 0x46603a;
    place(brush, color, x, y + size * 0.11, z, size * 1.68, size * 0.75, size, random() * Math.PI);
  });

  for (const { x, y: northZ, kind } of canyonCover) {
    for (const z of [northZ, depth - northZ]) {
      if (!plantable(x, z, 12)) continue;
      const y = groundAt(x, z), dry = dryGroundAt(x, z) > 0.5;
      if (kind === 'tree' && !dry) pine(x, z, 30);
      else if (kind === 'tree') snag(x, z, 26);
      else if (kind === 'rock') {
        place(rocks, (dry ? sandstone : slate)[1], x, y + 1, z, 15, 10, 13, x / 35, 0.23);
      } else place(stumps, dry ? 0x8a5e34 : 0x584638, x, y + 3.5, z, 8, 8, 8, x / 23);
    }
  }

  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const batches = [
    ['canyon-trunks', bark, new THREE.CylinderGeometry(0.48, 1, 1, 6)],
    ['canyon-canopies', pines, new THREE.ConeGeometry(1, 1, 7)],
    ['canyon-understory', brush, new THREE.IcosahedronGeometry(1, 0)],
    ['canyon-outcrops', rocks, outcropGeometry()],
    ['canyon-stumps', stumps, new THREE.CylinderGeometry(0.7, 1, 1, 7)],
  ];
  for (const [name, batch, geometry] of batches) {
    const instances = new THREE.InstancedMesh(geometry, material, batch.length);
    instances.name = name;
    for (let i = 0; i < batch.length; i++) {
      instances.setMatrixAt(i, batch[i].matrix);
      instances.setColorAt(i, tint.setHex(batch[i].color));
    }
    instances.castShadow = batch !== brush;
    instances.receiveShadow = true;
    root.add(instances);
  }
}

export function buildCanyonLandscape(root) {
  buildGround(root);
  buildScenery(root);
}
