import * as THREE from '../lib/three/three.module.min.js';
import { unitModelHeight } from './unit-forms.js';
import { headquarters, routes, dryGroundAt, groundAt, elevationAt, segmentDistance, canyonBounds,
  canyonBuffs, canyonCover, canyonRim, hutWalls } from './canyon-map.js';

const palette = {
  p: { flag: 0x65bfff, stone: 0x9ba6aa, beam: 0x586972, trim: 0xc9b48d, fabric: 0x386b92, spirit: 0xc7eeff },
  e: { flag: 0xff825b, stone: 0x926e50, beam: 0x68442e, trim: 0xc27a46, fabric: 0xa04434, spirit: 0xffda94 },
};

const material = color => new THREE.MeshLambertMaterial({ color });

function mesh(root, geometry, mat, x, y, z) {
  const object = new THREE.Mesh(geometry, mat);
  object.position.set(x, y, z);
  object.receiveShadow = true;
  root.add(object);
  return object;
}

function box(root, mat, x, y, z, w, h, d) {
  return mesh(root, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
}

function segmentGroup(root, a, b, y) {
  const segment = new THREE.Group();
  segment.position.set((a.x + b.x) / 2, y, (a.y + b.y) / 2);
  segment.rotation.y = Math.atan2(b.x - a.x, b.y - a.y);
  root.add(segment);
  return segment;
}

function gradedBox(root, mat, x, y, w, h, length, slope) {
  const geometry = new THREE.BoxGeometry(w, h, length);
  if (slope) {
    geometry.applyMatrix4(new THREE.Matrix4().set(
      1, 0, 0, 0,
      0, 1, slope, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ));
  }
  return mesh(root, geometry, mat, x, y, 0);
}

const tracks = routes.flatMap((path, lane) => path.slice(1).flatMap((end, i) =>
  !end.floor && !path[i].floor ? [{ a: path[i], b: end, width: [45, 25, 30][lane] }] : []));

function trackStrength(point) {
  let strength = 0;
  for (const { a, b, width } of tracks) {
    if (point.x < Math.min(a.x, b.x) - width || point.x > Math.max(a.x, b.x) + width
        || point.y < Math.min(a.y, b.y) - width || point.y > Math.max(a.y, b.y) + width) continue;
    strength = Math.max(strength, 1 - segmentDistance(point, a, b) / width);
  }
  return strength;
}

function buildTerrain(root, width, depth) {
  // 底层大厅和小屋地板与土台齐平，避免重复绘制同一平面。
  const columns = width / 8, rows = depth / 8;
  const interiors = [...Object.values(headquarters).map(camp => camp.decks[0]),
    ...canyonBuffs.flatMap(buff => buff.hut ? [buff.hut] : [])];
  const xs = [...new Set([
    ...Array.from({ length: columns + 1 }, (_, i) => width * i / columns),
    ...interiors.flatMap(room => [room.left, room.right]),
  ])].sort((a, b) => a - b);
  const zs = [...new Set([
    ...Array.from({ length: rows + 1 }, (_, i) => depth * i / rows),
    ...interiors.flatMap(room => [room.top, room.bottom]),
  ])].sort((a, b) => a - b);
  const geometry = new THREE.PlaneGeometry(width, depth, xs.length - 1, zs.length - 1);
  const cells = geometry.index.array;
  const indices = [];
  for (let row = 0; row < zs.length - 1; row++) {
    for (let col = 0; col < xs.length - 1; col++) {
      if (interiors.some(room => xs[col] >= room.left && xs[col + 1] <= room.right
        && zs[row] >= room.top && zs[row + 1] <= room.bottom)) continue;
      const index = (row * (xs.length - 1) + col) * 6;
      for (let vertex = 0; vertex < 6; vertex++) indices.push(cells[index + vertex]);
    }
  }
  geometry.setIndex(indices);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const grass = new THREE.Color(0x536737), moss = new THREE.Color(0x8c9b5a);
  const clay = new THREE.Color(0x936747), scrub = new THREE.Color(0xbfa36a);
  const soil = new THREE.Color(0xc4ad83), shale = new THREE.Color(0x687174);
  const sandstone = new THREE.Color(0xa77d61), scree = new THREE.Color(0x79766a);
  const color = new THREE.Color(), dryColor = new THREE.Color(), stone = new THREE.Color();
  const point = { x: 0, y: 0 };
  for (let i = 0; i < position.count; i++) {
    const x = xs[i % xs.length];
    const z = zs[Math.floor(i / xs.length)];
    point.x = x; point.y = z;
    const height = groundAt(x, z);
    const dry = dryGroundAt(x, z);
    const variation = 0.5 + 0.21 * Math.sin(x * 0.032 + z * 0.016)
      + 0.17 * Math.cos(z * 0.036 - x * 0.019) + 0.10 * Math.sin(x * 0.137 + z * 0.21);
    const slope = Math.hypot(groundAt(x + 5, z) - height, groundAt(x, z + 5) - height) / 5;
    const { west, east } = canyonRim(z);
    const ridge = Math.max(west - x, x - east, 84 - Math.min(z, depth - z));
    const exposed = Math.max(THREE.MathUtils.smoothstep(ridge, -45, 40),
      THREE.MathUtils.smoothstep(height, 28, 95));
    const road = trackStrength(point);
    color.lerpColors(grass, moss, variation).lerp(dryColor.lerpColors(clay, scrub, variation), dry);
    color.lerp(soil, (road ** 1.35) * 0.83);
    const strata = 0.14 * (1 + Math.sin(height * 0.21 + x * 0.029 - z * 0.017));
    stone.lerpColors(shale, sandstone, dry).lerp(scree, strata);
    color.lerp(stone, exposed * (1 - road * 0.44));
    color.multiplyScalar(1 - 0.22 * THREE.MathUtils.smoothstep(-height, 0, 18));
    color.multiplyScalar(0.88 + 0.20 * variation + exposed * 0.13 * Math.sin(height * 0.16 + x * 0.065));
    position.setXYZ(i, x - width / 2, height, z - depth / 2);
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  mesh(root, geometry, new THREE.MeshLambertMaterial({ vertexColors: true }), width / 2, 0, depth / 2);
}

function buildScenery(root) {
  let seed = 31837;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const transform = new THREE.Object3D();
  const bark = [], pines = [], brush = [], rocks = [];
  function place(batch, color, x, y, z, sx, sy, sz, turn, tilt = 0) {
    transform.position.set(x, y, z);
    transform.scale.set(sx, sy, sz);
    transform.rotation.set(tilt, turn, tilt * 0.65);
    transform.updateMatrix();
    batch.push({ matrix: transform.matrix.clone(), color });
  }
  function plant(x, z, size) {
    const y = groundAt(x, z);
    const turn = random() * Math.PI * 2;
    place(bark, 0x534335, x, y + size * 0.31, z, 2.3, size * 0.69, 2.3, turn);
    const colors = [0x344e3b, 0x456143, 0x62764b];
    for (let i = 0; i < colors.length; i++) {
      const radius = size * (0.48 - i * 0.1);
      place(pines, colors[i], x, y + size * (0.62 + 0.31 * i), z,
        radius, size * (0.8 - 0.06 * i), radius, turn + i * 0.31);
    }
  }
  const { w, h } = canyonBounds;
  const groves = [
    { x: 212, z: 270, rx: 102, rz: 124, count: 37 },
    { x: 218, z: 630, rx: 93, rz: 167, count: 41 },
    { x: 1056, z: 421, rx: 84, rz: 122, count: 34 },
    { x: 1085, z: 735, rx: 94, rz: 105, count: 24 },
    { x: 501, z: 780, rx: 55, rz: 26, count: 12 },
    { x: 757, z: 591, rx: 34, rz: 36, count: 8 },
  ];
  for (const grove of groves) {
    for (let i = 0; i < grove.count; i++) {
      const angle = random() * Math.PI * 2, spread = Math.sqrt(random());
      const x = grove.x + Math.cos(angle) * spread * grove.rx;
      const z = grove.z + Math.sin(angle) * spread * grove.rz;
      if (trackStrength({ x, y: z }) > 0.35) continue;
      const size = 19 + random() * 27;
      plant(x, z, size);
      plant(x, h - z, size);
    }
  }
  for (let i = 0; i < 190; i++) {
    const x = i % 2 ? 24 + random() * 128 : w - 24 - random() * 128;
    const z = 40 + random() * (h - 80);
    const y = groundAt(x, z);
    const size = 8 + random() ** 2 * 30;
    const colors = dryGroundAt(x, z) > 0.4 ? [0x9a6f50, 0xb18b6d, 0x89614c] : [0x65716d, 0x818780, 0x716f65];
    place(rocks, colors[i % 3], x, y - size * 0.20, z,
      size * 1.9, size * (0.67 + random() * 0.65), size, random() * Math.PI, random() * 0.55);
  }
  for (let i = 0; i < 490; i++) {
    const x = 215 + random() * 845;
    const z = 482 + random() * 716;
    if (trackStrength({ x, y: z }) > 0.38) continue;
    if (canyonBuffs.some(buff => buff.hut && Math.abs(x - buff.x) < 42 && Math.abs(z - buff.y) < 32)) continue;
    const y = groundAt(x, z);
    if (y > 42 || y < -5) continue;
    const size = 2.8 + random() * 4;
    const color = dryGroundAt(x, z) > 0.58 ? 0x9f8652 : i % 3 === 0 ? 0x7e874a : 0x576747;
    place(brush, color, x, y - size * 0.14, z, size * 1.8, size, size * 0.8, random() * Math.PI);
  }
  const cut = material(0xb49560), stump = material(0x584332);
  for (const item of canyonCover) {
    for (const z of [item.y, h - item.y]) {
      const { x, kind } = item, y = groundAt(x, z);
      if (kind === 'tree') plant(x, z, 30);
      else if (kind === 'rock') place(rocks, 0x81837a, x, y + 4, z, 15, 11, 13, x / 35, 0.3);
      else {
        mesh(root, new THREE.CylinderGeometry(7, 11, 8, 8), stump, x, y + 4, z);
        mesh(root, new THREE.CylinderGeometry(6.5, 6.5, 0.5, 8), cut, x, y + 8, z);
      }
    }
  }
  const white = material(0xffffff);
  const clusters = [
    [bark, new THREE.CylinderGeometry(0.7, 1, 1, 5), true],
    [pines, new THREE.ConeGeometry(1, 1, 6), true],
    [rocks, new THREE.DodecahedronGeometry(1, 0), true],
    [brush, new THREE.IcosahedronGeometry(1, 0), false],
  ];
  const color = new THREE.Color();
  for (const [batch, geometry, shadow] of clusters) {
    const instances = new THREE.InstancedMesh(geometry, white, batch.length);
    for (let i = 0; i < batch.length; i++) {
      instances.setMatrixAt(i, batch[i].matrix);
      instances.setColorAt(i, color.setHex(batch[i].color));
    }
    instances.castShadow = shadow;
    instances.receiveShadow = true;
    root.add(instances);
  }
}

function createFlagBadge(color) {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.translate(48, 43);
  ctx.beginPath();
  ctx.arc(0, 0, 36, 0, Math.PI * 2);
  ctx.fillStyle = '#142016';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#' + color.toString(16);
  ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle;
  ctx.beginPath();
  ctx.moveTo(-13, -17);
  ctx.lineTo(19, -17);
  ctx.lineTo(10, -7);
  ctx.lineTo(19, 4);
  ctx.lineTo(-9, 4);
  ctx.lineTo(-9, 18);
  ctx.lineTo(-14, 18);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-8, 34);
  ctx.lineTo(0, 47);
  ctx.lineTo(8, 34);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const badge = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, depthTest: false, depthWrite: false, fog: false,
  }));
  badge.scale.set(42, 42, 1);
  badge.renderOrder = 30;
  badge.visible = false;
  return badge;
}

function buildStair(root, link, surface, trim) {
  const { a, b, width, outer, slope } = link;
  const low = elevationAt(a.x, a.y, a), high = elevationAt(b.x, b.y, b);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const structure = new THREE.Group();
  structure.position.set(a.x, low, a.y);
  structure.rotation.y = Math.atan2(b.x - a.x, b.y - a.y);
  root.add(structure);
  if (outer || slope) {
    const frame = new THREE.Group();
    frame.position.z = length / 2;
    structure.add(frame);
    const grade = (high - low) / length;
    gradedBox(frame, surface, 0, (high - low) / 2 - 2.5, width, 5, length, grade);
    for (const x of [-width / 2 + 2, width / 2 - 2]) {
      gradedBox(frame, trim, x, (high - low) / 2 + 7, 3, 3, length, grade);
    }
  } else {
    for (let i = 0; i < 10; i++) {
      const step = (i + 0.5) / 10;
      const y = (high - low) * step;
      box(structure, surface, 0, y - 2.8, length * step, width, 5.6, length / 10 + 0.9);
      box(structure, trim, 0, y + 0.1, length * (i + 1) / 10 - 1.6, width - 0.8, 1.4, 2.5);
    }
  }
  return structure;
}

function buildFloor(root, deck, mat, trim, timber) {
  const { left, right, top, bottom, height, level } = deck;
  const { openings } = deck;
  const xs = [left, right, ...openings.flatMap(hole => [hole.left, hole.right])].sort((a, b) => a - b);
  const zs = [top, bottom, ...new Set(openings.flatMap(hole => [hole.top, hole.bottom])
    .filter(z => z > top && z < bottom))].sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) {
    for (let j = 1; j < zs.length; j++) {
      const x = (xs[i] + xs[i - 1]) / 2, z = (zs[j] + zs[j - 1]) / 2;
      if (openings.some(hole => x > hole.left && x < hole.right && z > hole.top && z < hole.bottom)) continue;
      const span = xs[i] - xs[i - 1], length = zs[j] - zs[j - 1];
      box(root, mat, x, height - 3, z, span, 6, length);
      if (timber && level > 1) {
        const boards = Math.ceil(length / 12);
        for (let k = 1; k < boards; k++) {
          box(root, trim, x, height + 0.13, zs[j - 1] + length * k / boards, span - 1, 0.35, 0.8);
        }
      }
    }
  }
  for (const x of [left + 4, right - 4]) {
    box(root, trim, x, height + 0.15, (top + bottom) / 2, 2.2, 0.6, bottom - top - 7);
  }
  if (level === 1 && !timber) {
    for (const x of [left + 22, right - 22]) {
      for (const z of [top + 19, bottom - 19]) {
        box(root, trim, x, height + 0.2, z, 19, 0.6, 19).rotation.y = Math.PI / 4;
      }
    }
  }
}

function groundBanner(root, x, y, z, fabric, trim, size) {
  const pole = mesh(root, new THREE.CylinderGeometry(1.2, 1.8, size, 7), trim, x, y + size / 2, z);
  pole.castShadow = true;
  const cloth = mesh(root, new THREE.BoxGeometry(size * 0.44, size * 0.52, 1.1), fabric,
    x + size * 0.22, y + size * 0.66, z);
  return cloth;
}

function buildFlagSeat(root, camp, stone, trim) {
  const { x, y: z } = camp.flag, y = camp.decks[1].height;
  const sides = camp.side === 'p' ? 8 : 6;
  mesh(root, new THREE.CylinderGeometry(15, 21, 4, sides), stone, x, y + 2, z);
  mesh(root, new THREE.CylinderGeometry(12, 14, 3, sides), trim, x, y + 5, z);
  const inlay = new THREE.RingGeometry(30, 33, sides);
  inlay.rotateX(-Math.PI / 2);
  mesh(root, inlay, trim, x, y + 0.5, z);
}

function markJump(root, jump, trim) {
  const { a, b } = jump, y = elevationAt(a.x, a.y, a);
  const direction = Math.sign(b.y - a.y);
  for (const side of [-1, 1]) {
    const stripe = box(root, trim, a.x + side * 3, y + 0.4, a.y - direction * 4, 2, 0.7, 9);
    stripe.rotation.y = -side * direction * Math.PI / 4;
  }
}

function buildStoneKeep(groups, camp, stone, beam, trim, fabric) {
  const light = new THREE.MeshBasicMaterial({ color: 0xffd7a0 });
  const [hall, flagDeck, attic] = camp.decks;
  const [lower, upper, loft] = groups;
  for (const x of [562, 721]) {
    const z = (hall.top + hall.bottom) / 2;
    box(lower, beam, x, hall.height + 16, z, 8, 32, 8);
    mesh(lower, new THREE.IcosahedronGeometry(3), light, x, hall.height + 30, z);
    groundBanner(upper, x, flagDeck.height, camp.flag.y + camp.direction * 52, fabric, trim, 29);
  }
  const z = (attic.top + attic.bottom) / 2;
  const beamHeight = attic.height + 12;
  box(loft, beam, 583, beamHeight - 7, z, 22, 10, 25);
  mesh(loft, new THREE.CylinderGeometry(4, 6, 12, 7), trim, 583, beamHeight + 3, z).rotation.z = -1.16;
  for (const x of [548, 736]) {
    const back = camp.flag.y - camp.direction * 85;
    const ground = groundAt(x, back), height = attic.height + 9 - ground;
    mesh(loft, new THREE.CylinderGeometry(12, 15, height, 8), stone, x, ground + height / 2, back).castShadow = true;
    mesh(loft, new THREE.ConeGeometry(17, 22, 8), fabric, x, ground + height + 10, back).castShadow = true;
  }
}

function buildTimberCamp(groups, camp, beam, trim, fabric) {
  const [hall, flagDeck, attic] = camp.decks;
  const [lower, upper, loft] = groups;
  const ember = new THREE.MeshBasicMaterial({ color: 0xffa960 });
  for (const x of [560, 720]) {
    const z = (hall.top + hall.bottom) / 2;
    mesh(lower, new THREE.CylinderGeometry(6, 5, 16, 5), beam, x, hall.height + 8, z);
    mesh(lower, new THREE.IcosahedronGeometry(4), ember, x, hall.height + 17, z);
    groundBanner(upper, x, flagDeck.height, camp.flag.y + camp.direction * 52, fabric, trim, 29);
  }
  const z = (attic.top + attic.bottom) / 2;
  for (const x of [568, 608]) {
    for (const offset of [-19, 19]) box(loft, beam, x, attic.height + 12, z + offset, 4, 24, 5);
  }
  const awning = box(loft, fabric, 588, attic.height + 25, z, 50, 2.5, 47);
  awning.rotation.z = 0.22;
  awning.castShadow = true;
}

function buildTunnel(root, camp, stone, beam, trim) {
  const [a, b] = camp.tunnel.points, { width } = camp.tunnel;
  const masonry = camp.side === 'p';
  const radius = width / 2;
  const y = groundAt(a.x, a.y), length = Math.hypot(b.x - a.x, b.y - a.y);
  const frame = segmentGroup(root, a, b, y);
  const roof = new THREE.Group();
  frame.add(roof);
  box(roof, masonry ? stone : beam, 0, 35, 0, width + 11, 5, length).castShadow = true;
  const light = new THREE.MeshBasicMaterial({ color: palette[camp.side].spirit });
  for (const z of [-length / 2, 0, length / 2]) {
    for (const x of [-radius, radius]) {
      box(frame, masonry ? stone : beam, x, 16, z, 10, 32, 10);
      box(frame, trim, x, 32, z, 12, 4, 12);
      mesh(frame, new THREE.IcosahedronGeometry(2.6), light, x * 0.79, 26, z);
    }
    box(roof, trim, 0, 37, z, width + 14, 5, 9).castShadow = true;
  }
  return roof;
}

function buildHeadquarters(root, camp) {
  const colors = palette[camp.side], timber = camp.side === 'e';
  const stone = material(colors.stone), beam = material(colors.beam);
  const trim = material(colors.trim), fabric = material(colors.fabric);
  const cutawayDeck = material(timber ? 0x8b6747 : colors.stone);
  const groups = camp.decks.map(deck => {
    const floor = new THREE.Group();
    floor.name = camp.side + '-floor-' + deck.level;
    root.add(floor);
    buildFloor(floor, deck, cutawayDeck, timber ? beam : trim, timber);
    return floor;
  });
  const wallMeshes = camp.walls.map(wall => {
    const { a, b, level, height, kind, baseA, baseB, thickness } = wall;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const slope = (baseB - baseA) / length;
    const segment = segmentGroup(groups[level - 1], a, b, (baseA + baseB) / 2);
    const base = gradedBox(segment, timber ? beam : stone, 0, (height - 6) / 2, thickness, height + 6, length, slope);
    const cap = gradedBox(segment, trim, 0, height, thickness + 3, 2.4, length, slope);
    const cut = gradedBox(segment, stone, 0, 3.4, thickness, 7, length, slope);
    cut.visible = false;
    if (kind !== 'tunnel') {
      const count = timber ? Math.ceil(length / 13) : Math.ceil(length / 38);
      for (let i = 0; i < count; i++) {
        const z = length * ((i + 0.5) / count - 0.5);
        if (timber) {
          box(segment, stone, 0, height * 0.49, z, thickness + 3, height, 6);
          mesh(segment, new THREE.ConeGeometry(6, 11, 4, 1), beam, 0, height + 5, z);
        } else {
          box(segment, beam, 0, height - 2, z, thickness + 4, 11, 11);
        }
      }
      // 剖面切换时同时隐藏墙饰。
      for (const child of segment.children.slice(3)) base.attach(child);
    }
    return { wall, base, cap, cut };
  });
  const tunnelRoof = buildTunnel(groups[0], camp, stone, beam, trim);
  buildFlagSeat(groups[1], camp, stone, trim);
  markJump(groups[2], camp.jumps[0], trim);
  if (timber) buildTimberCamp(groups, camp, beam, trim, fabric);
  else buildStoneKeep(groups, camp, stone, beam, trim, fabric);

  for (const deck of camp.decks.slice(1)) {
    for (const x of [deck.left + 9, deck.right - 9]) {
      const z = deck.top + 8, ground = groundAt(x, z);
      const span = deck.height - ground;
      box(groups[deck.level - 1], timber ? beam : stone, x, ground + span / 2, z,
        timber ? 10 : 14, span, 11).castShadow = true;
    }
  }
  const stairs = camp.links.map(link => {
    const object = buildStair(root, link, timber ? stone : cutawayDeck, trim);
    if (link.outer || link.a.floor === camp.graveDeck.floor) {
      const { a, b } = link;
      const supports = new THREE.Group();
      root.add(supports);
      for (const t of [0.25, 0.52, 0.76]) {
        const x = THREE.MathUtils.lerp(a.x, b.x, t), z = THREE.MathUtils.lerp(a.y, b.y, t);
        const ground = groundAt(x, z);
        const top = elevationAt(x, z, { ramp: link }) - 3;
        if (top > ground + 6) box(supports, beam, x, (top + ground) / 2, z, 12, top - ground, 14);
      }
      object.attach(supports);
    }
    return { object, link };
  });
  return { groups, wallMeshes, stairs, tunnelRoof };
}

function buildGraveyard(root, camp) {
  const colors = palette[camp.side];
  const ground = camp.graveDeck.height;
  const stone = material(colors.stone), trim = material(colors.trim);
  const { left, right, top, bottom } = camp.graveDeck;
  const z = (top + bottom) / 2;
  box(root, stone, (left + right) / 2, ground / 2 - 1, z, right - left, ground + 2, bottom - top);
  box(root, trim, (left + right) / 2, ground - 3, z, right - left + 1, 2.5, bottom - top + 1);
  const jump = camp.jumps[1];
  markJump(root, jump, trim);
  const lip = camp.direction > 0 ? bottom - 3 : top + 3;
  for (const x of [jump.a.x - 15, jump.a.x + 15]) box(root, trim, x, ground + 0.4, lip, 15, 0.8, 3);
  const altar = new THREE.Group();
  altar.name = camp.side + '-revival-altar';
  altar.position.set(camp.altar.x, ground, camp.altar.y);
  root.add(altar);
  const masonry = camp.side === 'p';
  const sides = masonry ? 8 : 5;
  mesh(altar, new THREE.CylinderGeometry(22, 28, 7, sides), stone, 0, 3, 0);
  mesh(altar, new THREE.CylinderGeometry(16, 18, 5, sides), trim, 0, 8, 0);
  const beam = material(colors.beam);
  const markers = [[-18, -15], [0, -22], [18, -14]];
  for (const [dx, dz] of markers) {
    const x = camp.altar.x + dx, z = camp.altar.y + dz * camp.direction, y = ground;
    if (masonry) {
      box(root, stone, x, y + 6, z, 9, 12, 5);
      mesh(root, new THREE.CylinderGeometry(4.5, 4.5, 5, 8), stone, x, y + 12, z).rotation.x = Math.PI / 2;
    } else {
      box(root, beam, x, y + 10, z, 5, 20, 5).rotation.z = dx * 0.006;
      box(root, trim, x, y + 16, z, 9, 6, 3).rotation.z = dx * 0.006;
    }
  }
}

function buildFlag(root, side) {
  const colors = palette[side];
  const flagMaterial = new THREE.MeshLambertMaterial({ color: colors.flag, side: THREE.DoubleSide });
  const banner = new THREE.Group();
  banner.name = side + '-flag';
  root.add(banner);
  const pole = mesh(banner, new THREE.CylinderGeometry(1.3, 1.7, 38, 7), material(colors.trim), 0, 19, 0);
  pole.castShadow = true;
  const cloth = mesh(banner, new THREE.PlaneGeometry(33, 18, 8, 3), flagMaterial, 16.5, 28, 0);
  const badge = createFlagBadge(colors.flag);
  badge.name = side + '-carrier-badge';
  root.add(badge);
  return { banner, cloth, badge };
}

function boundsFor(deck) {
  return [deck.left - 20, deck.right + 20].flatMap(x =>
    [deck.top - 25, deck.bottom + 25].flatMap(z =>
      [deck.height, deck.height + 48].map(y => new THREE.Vector3(x, y, z))));
}

function buildSupplies(root) {
  const shingles = material(0x704832), wooden = material(0x8c7050), trim = material(0x493c2c);
  return new Map(canyonBuffs.map(buff => {
    const { hut, x, y: z, height, color } = buff;
    let roof;
    if (hut) {
      box(root, wooden, x, height - 2, z, hut.right - hut.left, 4, hut.bottom - hut.top);
      for (const wall of hutWalls(buff)) {
        const segment = segmentGroup(root, wall.a, wall.b, height);
        box(segment, wooden, 0, wall.height / 2, 0, wall.thickness, wall.height, wall.length).castShadow = true;
        box(segment, trim, 0, wall.height - 1, 0, wall.thickness + 1, 3, wall.length);
      }
      roof = new THREE.Group();
      roof.name = 'canyon-supply-roof-' + buff.id;
      roof.position.set(x, height, z);
      root.add(roof);
      for (const side of [-1, 1]) {
        const panel = box(roof, shingles, side * 18, 31, 0, 42, 4, 60);
        panel.rotation.z = -side * 0.32;
        panel.castShadow = true;
      }
    }
    const glow = new THREE.MeshBasicMaterial({ color });
    const marker = new THREE.Group();
    marker.name = 'canyon-supply-' + buff.id;
    marker.position.set(x, height + 0.6, z);
    root.add(marker);
    const ring = mesh(marker, new THREE.TorusGeometry(9, 0.7, 6, 24), glow, 0, 0, 0);
    ring.rotation.x = Math.PI / 2;
    const icon = mesh(marker, new THREE.OctahedronGeometry(5), glow, 0, 10, 0);
    return [buff.id, { marker, icon, roof, hut, height }];
  }));
}

export function mountCanyonScene(view, root) {
  buildTerrain(root, view.W, view.H);
  buildScenery(root);
  const supplies = buildSupplies(root);
  const sides = Object.keys(headquarters);
  const camps = Object.fromEntries(sides.map(side => {
    const camp = headquarters[side];
    const buildings = buildHeadquarters(root, camp);
    buildGraveyard(root, camp);
    return [side, { layout: camp, buildings, flags: buildFlag(root, side) }];
  }));

  const controls = document.createElement('div');
  controls.className = 'hq-controls';
  controls.setAttribute('aria-label', '总部观战');
  controls.innerHTML = '<div class="hq-sides" role="group" aria-label="总部">'
    + '<button type="button" data-side="p">联盟总部</button><button type="button" data-side="e">部落总部</button></div>'
    + '<div class="hq-floors" role="group" aria-label="楼层">'
    + ['总览', '一楼', '二楼', '三楼'].map((label, level) =>
      '<button type="button" data-level="' + level + '">' + label + '</button>').join('') + '</div>';
  view.container.appendChild(controls);
  let selected = 'p', level = 0;
  let openRoof;
  function syncControls() {
    for (const button of controls.querySelectorAll('[data-side]')) {
      button.setAttribute('aria-pressed', String(button.dataset.side === selected));
    }
    for (const button of controls.querySelectorAll('[data-level]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.level) === level));
    }
  }
  function closeSupplyRoof() {
    if (!openRoof) return;
    openRoof.visible = true;
    openRoof = undefined;
  }
  function clearCutaway() {
    closeSupplyRoof();
    level = 0;
    syncControls();
  }
  function focusBuilding(id) {
    const supply = supplies.get(id);
    if (supply?.roof) {
      clearCutaway();
      openRoof = supply.roof;
      openRoof.visible = false;
      view.focusBounds(boundsFor({ ...supply.hut, height: supply.height }));
      return true;
    }
    const [side, place] = id.split('-');
    if (!camps[side] || !['tunnel', 'flag', 'loft'].includes(place)) return false;
    closeSupplyRoof();
    selected = side;
    level = { tunnel: 1, flag: 2, loft: 3 }[place];
    syncControls();
    const camp = headquarters[side];
    if (place === 'tunnel') {
      const [a, b] = camp.tunnel.points;
      view.focusBounds(boundsFor({ left: a.x - 32, right: a.x + 32,
        top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y), height: camp.decks[0].height }));
    } else view.focusBounds(boundsFor(camp.decks[level - 1]));
    return true;
  }
  function choose(event) {
    const button = event.target.closest('button');
    if (!button) return;
    closeSupplyRoof();
    if (button.dataset.side) selected = button.dataset.side;
    if (button.dataset.level) level = Number(button.dataset.level);
    syncControls();
    if (level) view.focusBounds(boundsFor(headquarters[selected].decks[level - 1]));
    else if (button.dataset.side) view.focusBounds(headquarters[selected].decks.flatMap(boundsFor));
    else view.resetCamera();
  }
  controls.addEventListener('click', choose);
  syncControls();

  function visible(entity) {
    if (!level) return true;
    const camp = headquarters[selected];
    if (entity.ramp) {
      const { a, b, outer } = entity.ramp;
      return level === 1 ? !a.floor && !outer && b.floor === selected + '2'
        : a.floor === selected + level || b.floor === selected + level;
    }
    if (level > 1) return entity.floor === selected + level;
    const deck = camp.decks[0];
    const z = entity.worldY ?? entity.y, exit = camp.tunnel.points[1].y;
    return !entity.floor && entity.x >= deck.left - 8 && entity.x <= deck.right + 8
      && z >= Math.min(deck.top, exit) - 8 && z <= Math.max(deck.bottom, exit) + 8;
  }

  return {
    bounds: sides.flatMap(side => headquarters[side].decks.flatMap(boundsFor)),
    visible,
    clearCutaway,
    focusBuilding,
    unmount() {
      controls.removeEventListener('click', choose);
      controls.remove();
    },
    reset() {
      selected = 'p';
      clearCutaway();
      view.resetCamera();
    },
    update(sim, now) {
      for (const buff of sim.canyonBuffs) {
        const { marker, icon } = supplies.get(buff.id);
        marker.visible = sim.t >= buff.readyAt;
        if (marker.visible) {
          icon.position.y = 10 + Math.sin(now / 310) * 2;
          icon.rotation.y = now / 550;
        }
      }
      for (const side of sides) {
        const { layout, buildings, flags } = camps[side];
        const { groups, wallMeshes, stairs, tunnelRoof } = buildings;
        const cutaway = level > 0 && selected === side;
        for (let i = 0; i < groups.length; i++) groups[i].visible = !cutaway || i < level;
        tunnelRoof.visible = !cutaway || level > 1;
        for (const { object, link } of stairs) {
          object.visible = !cutaway || (Number(link.a.floor?.[1]) || 1) <= level;
        }
        for (const { wall, base, cap, cut } of wallMeshes) {
          const deck = layout.decks[wall.level - 1];
          const front = wall.a.y === wall.b.y && wall.a.y === (layout.direction > 0 ? deck.bottom : deck.top);
          const hidden = wall.kind !== 'tunnel' && (cutaway && wall.level === level || front && !view.isChaseView);
          base.visible = cap.visible = !hidden;
          cut.visible = hidden;
        }

        const flag = sim.flags[side];
        const carrier = flag.status === 'carried' && flag.carrier && !flag.carrier.dead && flag.carrier.side !== side
          ? flag.carrier : null;
        const point = carrier || flag;
        const floor = elevationAt(point.x, point.y, point);
        const { banner, cloth, badge } = flags;
        const drawn = flag.status !== 'resetting' && visible(point);
        banner.visible = drawn;
        banner.position.set(point.x - (carrier ? carrier.face * 9 : 0), floor + (carrier ? 8 : 0), point.y);
        banner.rotation.y = carrier?.face < 0 ? Math.PI : 0;
        badge.visible = Boolean(carrier && drawn && !view.isChaseView);
        if (badge.visible) badge.position.set(point.x, floor + unitModelHeight(carrier, sim.t) + 31, point.y);
        const vertices = cloth.geometry.attributes.position;
        for (let i = 0; i < vertices.count; i++) {
          const x = vertices.getX(i);
          vertices.setZ(i, Math.sin(x * 0.16 - now / 160) * (x + 16.5) * 0.11);
        }
        vertices.needsUpdate = true;
      }
    },
  };
}
