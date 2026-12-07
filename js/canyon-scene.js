import * as THREE from '../lib/three/three.module.min.js';
import { unitModelHeight } from './unit-forms.js';
import { headquarters, groundAt, elevationAt, canyonBuffs, hutWalls, outbuildingWalls } from './canyon-layout.js';
import { architectureShapes, stoneCourses, timberFrame } from './frostpass-architecture.js';
import { buildCanyonLandscape } from './canyon-landscape.js';
import { canyonScale, elevationAt as worldElevationAt } from './canyon-map.js';

const FLAG_POLE_HEIGHT = 38;
const CARRIED_FLAG_SCALE = 0.64;
const CARRIED_FLAG_BACK = 8;

const palette = {
  p: { flag: 0x65bfff, stone: 0x8a9699, beam: 0x52616b, trim: 0xb5ad94, fabric: 0x365d81, spirit: 0xc7eeff,
    courses: [0x6f7f86, 0x87949a, 0x929d9e, 0x79878b], shingles: [0x3c4968, 0x4c5c77] },
  e: { flag: 0xff825b, stone: 0x926e50, beam: 0x69482e, trim: 0xad8052, fabric: 0x9b4938, spirit: 0xffda94,
    courses: [0x6d5038, 0x835736, 0x9b6e46, 0x795536], shingles: [0x803f32, 0xa3503b] },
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

function cladWall(root, length, height, thickness, colors, timber) {
  const wall = { a: { x: 0, y: 0 }, b: { x: 0, y: length }, thickness };
  const pieces = [];
  const transform = new THREE.Object3D(), tint = new THREE.Color();
  const batch = {
    add(_shape, color, x, y, z, w, h, d, yaw = 0, roll = 0) {
      transform.position.set(x, y, z - length / 2);
      transform.scale.set(w, h, d);
      transform.rotation.set(0, yaw, roll, 'YXZ');
      transform.updateMatrix();
      pieces.push({ color, matrix: transform.matrix.clone() });
    },
  };
  if (timber) timberFrame(batch, wall, 0, height, colors.beam);
  else stoneCourses(batch, wall, 0, height, colors.courses);

  const geometry = timber ? new THREE.BoxGeometry() : architectureShapes.quoin();
  const facing = new THREE.InstancedMesh(geometry, material(0xffffff), pieces.length);
  pieces.forEach(({ matrix, color }, i) => {
    facing.setMatrixAt(i, matrix);
    facing.setColorAt(i, tint.setHex(color));
  });
  facing.receiveShadow = true;
  root.add(facing);
}

function pitchedRoof(root, x, y, z, width, depth, rise, shingles, trim) {
  const reach = depth / 2, angle = Math.atan2(rise, reach);
  const courses = 4, length = Math.hypot(reach, rise) / courses;
  const surfaces = shingles.map(material);
  for (const side of [-1, 1]) {
    for (let i = 0; i < courses; i++) {
      const t = (i + 0.5) / courses;
      const shingle = box(root, surfaces[(i + Number(side > 0)) % surfaces.length], x, y + rise * (1 - t),
        z + side * reach * t, width, 3, length + 0.65);
      shingle.rotation.x = side * angle;
      shingle.castShadow = true;
    }
  }
  box(root, trim, x, y + rise + 1, z, width + 3, 3.8, 6).castShadow = true;

  const gable = new THREE.Shape();
  gable.moveTo(-reach + 2, 0);
  gable.lineTo(0, rise - 1);
  gable.lineTo(reach - 2, 0);
  gable.closePath();
  const cap = new THREE.ExtrudeGeometry(gable, { depth: 2, bevelEnabled: false }).rotateY(Math.PI / 2);
  for (const side of [-1, 1]) mesh(root, cap, trim, x + side * (width / 2 - 4), y, z);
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

function buildStair(root, link, surface, trim, boardTrim) {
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
    if (outer && boardTrim) {
      for (let z = 9; z < length - 2; z += 9) {
        box(structure, boardTrim, 0, grade * z + 0.18, z, width - 6, 0.26, 0.95)
          .rotation.x = -Math.atan(grade);
      }
    }
  } else {
    const rise = high - low;
    const steps = Math.max(10, Math.ceil(Math.abs(rise) / 3));
    const tread = length / steps;
    for (let i = 0; i < steps; i++) {
      const y = rise * (i + 0.5) / steps;
      box(structure, surface, 0, y - 2.8, tread * (i + 0.5), width, 5.6, tread + 0.9);
      box(structure, trim, 0, y + 0.1, tread * (i + 1) - 1.6, width - 0.8, 1.4, 2.5);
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
  const paving = [];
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
      } else if (!timber && span >= 3 && length >= 3) {
        const columns = Math.ceil(span / 23), rows = Math.ceil(length / 19);
        const tileWidth = span / columns, tileDepth = length / rows;
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < columns; col++) {
            paving.push({ x: xs[i - 1] + (col + 0.5) * tileWidth,
              z: zs[j - 1] + (row + 0.5) * tileDepth, width: tileWidth - 0.8, depth: tileDepth - 0.8 });
          }
        }
      }
    }
  }
  if (paving.length) {
    const slabs = new THREE.InstancedMesh(new THREE.BoxGeometry(), mat, paving.length);
    const matrix = new THREE.Matrix4(), tint = new THREE.Color();
    paving.forEach((tile, index) => {
      matrix.makeScale(tile.width, 0.28, tile.depth).setPosition(tile.x, height + 0.12, tile.z);
      slabs.setMatrixAt(index, matrix);
      slabs.setColorAt(index, tint.setScalar(0.88 + (index * 17 % 13) / 44));
    });
    slabs.receiveShadow = true;
    root.add(slabs);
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

function buildStoneKeep(groups, roof, camp, stone, beam, trim, fabric) {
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
  const midX = (attic.left + attic.right) / 2;
  for (const rim of [attic.top, attic.bottom]) {
    box(roof, beam, midX, attic.height + 23, rim, attic.right - attic.left, 6, 5);
  }
  pitchedRoof(roof, midX, attic.height + 25, z,
    attic.right - attic.left + 12, attic.bottom - attic.top + 12, 28, palette.p.shingles, beam);
  for (const [x, rise] of [[flagDeck.left + 9, 35], [flagDeck.right - 9, 27]]) {
    const back = flagDeck.top + 9, base = attic.height;
    box(upper, beam, x, flagDeck.height + 9, flagDeck.top, 12, 18, 9);
    const supportBase = flagDeck.height + 18, supportTop = base - 6.5;
    box(roof, beam, x, (supportBase + supportTop) / 2, flagDeck.top, 12, supportTop - supportBase, 9).castShadow = true;
    mesh(roof, new THREE.CylinderGeometry(17, 21, 9, 8), beam, x, base - 2, back).castShadow = true;
    mesh(roof, new THREE.CylinderGeometry(16, 17, rise, 8), stone, x, base + rise / 2, back).castShadow = true;
    for (const height of [base + 5, base + rise - 2]) {
      mesh(roof, new THREE.CylinderGeometry(18, 18, 3, 8), trim, x, height, back);
    }
    box(roof, beam, x, base + rise * 0.65, back + 15, 6, 13, 2.4);
    const crown = mesh(roof, architectureShapes.stoneRoof(), fabric, x, base + rise + 9, back);
    crown.scale.set(41, 20, 41);
    crown.castShadow = true;
  }
}

function buildTimberCamp(groups, roof, camp, beam, trim, fabric) {
  const [hall, flagDeck, attic] = camp.decks;
  const [lower, upper] = groups;
  const ember = new THREE.MeshBasicMaterial({ color: 0xffa960 });
  for (const x of [560, 720]) {
    const z = (hall.top + hall.bottom) / 2;
    mesh(lower, new THREE.CylinderGeometry(6, 5, 16, 5), beam, x, hall.height + 8, z);
    mesh(lower, new THREE.IcosahedronGeometry(4), ember, x, hall.height + 17, z);
    groundBanner(upper, x, flagDeck.height, camp.flag.y + camp.direction * 52, fabric, trim, 29);
  }
  const z = (attic.top + attic.bottom) / 2;
  for (const x of [attic.left + 9, attic.right - 11]) {
    for (const offset of [-24, 24]) box(roof, beam, x, attic.height + 18, z + offset, 5, 36, 5);
  }
  pitchedRoof(roof, (attic.left + attic.right) / 2, attic.height + 25, z, 181, 86, 27, palette.e.shingles, trim);
  const x = flagDeck.right - 11, back = flagDeck.bottom - 13, height = attic.height;
  box(upper, beam, x, flagDeck.height + 10, flagDeck.bottom, 13, 20, 10);
  const supportBase = flagDeck.height + 20, supportTop = height - 4;
  box(roof, beam, x, (supportBase + supportTop) / 2, flagDeck.bottom, 13, supportTop - supportBase, 10).castShadow = true;
  const platform = mesh(roof, new THREE.CylinderGeometry(22, 18, 8, 6), beam, x, height, back);
  platform.castShadow = true;
  for (const dx of [-13, 13]) {
    for (const dz of [-12, 12]) box(roof, beam, x + dx, height + 14, back + dz, 5, 24, 5);
  }
  const cap = mesh(roof, architectureShapes.timberRoof(), fabric, x, height + 33, back);
  cap.scale.set(52, 21, 49);
  cap.castShadow = true;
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
  const entrance = length / 2;
  if (masonry) {
    for (let i = 0; i <= 10; i++) {
      const angle = i * Math.PI / 10;
      const keystone = i === 5;
      const block = box(roof, keystone ? trim : stone, Math.cos(angle) * (radius + 2),
        27 + Math.sin(angle) * 14, entrance + 3, 10, keystone ? 9 : 6.8, 13);
      block.rotation.z = angle - Math.PI / 2;
      block.castShadow = true;
    }
    pitchedRoof(roof, 0, 43, entrance - 8, width + 25, 43, 15, palette.p.shingles, beam);
    for (const x of [-radius - 2, radius + 2]) {
      box(roof, stone, x, 41, entrance - 3, 12, 9, 22).castShadow = true;
    }
  } else {
    pitchedRoof(roof, 0, 37, entrance - 2, width + 21, 29, 12, palette.e.shingles, beam);
  }
  return roof;
}

function buildHeadquarters(root, camp) {
  const colors = palette[camp.side], timber = camp.side === 'e';
  const stone = material(colors.stone), beam = material(colors.beam);
  const trim = material(colors.trim), fabric = material(colors.fabric);
  const cutawayDeck = material(timber ? 0x8b6747 : colors.stone);
  const wallSurface = timber ? material(0x986c48) : stone;
  const roof = new THREE.Group();
  roof.name = camp.side + '-headquarters-roof';
  root.add(roof);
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
    const full = new THREE.Group();
    segment.add(full);
    const base = gradedBox(full, wallSurface, 0, (height - 6) / 2, thickness, height + 6, length, slope);
    base.castShadow = true;
    gradedBox(full, trim, 0, height, thickness + 3, 2.4, length, slope);
    cladWall(full, length, height, thickness, colors, timber);
    const cut = gradedBox(segment, stone, 0, 3.4, thickness, 7, length, slope);
    cut.visible = false;
    if (kind !== 'tunnel') {
      const count = timber ? Math.ceil(length / 13) : Math.ceil(length / 38);
      for (let i = 0; i < count; i++) {
        const z = length * ((i + 0.5) / count - 0.5);
        if (timber) {
          box(full, beam, 0, height * 0.49, z, thickness + 3, height, 6);
          mesh(full, new THREE.ConeGeometry(5, 9, 4, 1), beam, 0, height + 4, z);
        } else {
          box(full, stone, 0, height + 3, z, thickness + 4, 9, 14);
        }
      }
    }
    return { wall, full, cut };
  });
  const tunnelRoof = buildTunnel(groups[0], camp, stone, beam, trim);
  buildFlagSeat(groups[1], camp, stone, trim);
  markJump(groups[2], camp.jumps[0], trim);
  if (timber) buildTimberCamp(groups, roof, camp, beam, trim, fabric);
  else buildStoneKeep(groups, roof, camp, stone, beam, trim, fabric);

  for (const deck of camp.decks.slice(1)) {
    for (const x of [deck.left + 9, deck.right - 9]) {
      const z = deck.top + 8, ground = groundAt(x, z);
      const span = deck.height - ground;
      box(groups[deck.level - 1], timber ? beam : stone, x, ground + span / 2, z,
        timber ? 10 : 14, span, 11).castShadow = true;
    }
  }
  const stairs = camp.links.map(link => {
    const object = buildStair(root, link, cutawayDeck, trim, timber ? beam : null);
    if (link.outer || link.a.floor === camp.graveDeck.floor) {
      const { a, b } = link;
      const supports = new THREE.Group();
      root.add(supports);
      for (const t of [0.25, 0.52, 0.76]) {
        const x = THREE.MathUtils.lerp(a.x, b.x, t), z = THREE.MathUtils.lerp(a.y, b.y, t);
        const ground = groundAt(x, z);
        const top = elevationAt(x, z, { ramp: link }) - 3;
        if (top <= ground + 6) continue;
        const height = top - ground;
        box(supports, stone, x, ground + 2, z, 19, 5, 18).castShadow = true;
        box(supports, timber ? beam : stone, x, ground + height / 2, z, timber ? 9 : 14, height, 13);
        box(supports, timber ? beam : trim, x, top - 1, z, link.width * 0.74, 3, 8);
        if (timber) {
          const run = link.width * 0.25, rise = Math.min(17, height - 3);
          for (const side of [-1, 1]) {
            const brace = box(supports, beam, x + side * run / 2, top - rise / 2, z,
              4.7, Math.hypot(run, rise), 5);
            brace.rotation.z = -side * Math.atan2(run, rise);
          }
        }
      }
      object.attach(supports);
    }
    return { object, link };
  });
  return { groups, wallMeshes, stairs, tunnelRoof, roof };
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
  const pole = mesh(banner, new THREE.CylinderGeometry(1.3, 1.7, FLAG_POLE_HEIGHT, 7), material(colors.trim),
    0, FLAG_POLE_HEIGHT / 2, 0);
  pole.castShadow = true;
  const cloth = mesh(banner, new THREE.PlaneGeometry(33, 18, 8, 3), flagMaterial, 16.5, 28, 0);
  // Keep moving flags out of the static camera index.
  pole.userData.cameraOcclusion = cloth.userData.cameraOcclusion = false;
  const badge = createFlagBadge(colors.flag);
  badge.name = side + '-carrier-badge';
  root.add(badge);
  return { banner, cloth, badge };
}

function boundsFor(deck) {
  return [deck.left - 20, deck.right + 20].flatMap(x =>
    [deck.top - 25, deck.bottom + 25].flatMap(z =>
      [deck.height, deck.height + 48].map(y => new THREE.Vector3(x, y, z).multiplyScalar(canyonScale))));
}

function boundsOf(object) {
  object.updateWorldMatrix(true, false);
  const { min, max } = new THREE.Box3().setFromObject(object);
  return [min.x, max.x].flatMap(x =>
    [min.z, max.z].flatMap(z => [min.y, max.y].map(y => new THREE.Vector3(x, y, z))));
}

function buildRoomShell(root, site, footprint, walls) {
  const { x, y: z, height, side } = site;
  const colors = palette[side], timber = side === 'e';
  const stone = material(colors.stone), frame = material(colors.beam);
  const surface = timber ? material(0x916948) : stone;
  const width = footprint.right - footprint.left, depth = footprint.bottom - footprint.top;
  const model = new THREE.Group();
  model.name = 'canyon-' + site.id;
  root.add(model);
  box(model, stone, x, height - 3, z, width, 6, depth);
  for (const wall of walls) {
    const segment = segmentGroup(model, wall.a, wall.b, height);
    box(segment, surface, 0, wall.height / 2, 0, wall.thickness, wall.height, wall.length).castShadow = true;
    box(segment, frame, 0, wall.height - 1, 0, wall.thickness + 1, 3, wall.length);
    cladWall(segment, wall.length, wall.height, wall.thickness, colors, timber);
  }
  const roof = new THREE.Group();
  roof.name = model.name + '-roof';
  roof.position.set(x, height, z);
  model.add(roof);
  return { model, roof, frame, colors, width, depth };
}

function buildOutbuilding(root, site) {
  const { model, roof, frame, colors, width, depth } =
    buildRoomShell(root, site, site.footprint, outbuildingWalls(site));
  const { x, y: z, height, wallHeight, doorHalf, kind } = site;
  const front = site.side === 'p' ? site.footprint.bottom : site.footprint.top;
  const lamp = new THREE.MeshBasicMaterial({ color: site.side === 'p' ? 0xa3d7f2 : 0xffc680 });
  for (const offset of [-1, 1]) {
    const post = x + offset * (doorHalf + 4);
    box(model, frame, post, height + wallHeight / 2, front, 6, wallHeight, 8);
    box(model, lamp, post, height + wallHeight * 0.69, front + Math.sign(site.entry.y - z) * 5, 3.8, 5.6, 4);
  }
  box(model, frame, x, height + wallHeight - 2, front, doorHalf * 2 + 14, 5, 8).castShadow = true;

  if (kind === 'watchhouse') {
    const cap = mesh(roof, architectureShapes.stoneRoof(), material(colors.shingles[0]), 0, wallHeight + 13, 0);
    cap.scale.set(width + 22, 26, depth + 24);
    cap.castShadow = true;
    mesh(roof, new THREE.CylinderGeometry(1.6, 3.5, 7, 6), frame, 0, wallHeight + 28, 0);
  } else {
    const rise = kind === 'armory' ? 22 : 16;
    pitchedRoof(roof, 0, wallHeight, 0, width + 12, depth + 14, rise, colors.shingles, frame);
    if (kind === 'armory') {
      const chimney = material(0x68787d);
      box(roof, chimney, width * 0.27, wallHeight + 14, -9, 9, 29, 10).castShadow = true;
      box(roof, frame, width * 0.27, wallHeight + 29, -9, 13, 3, 13);
    }
  }
  if (kind === 'sawmill') {
    const axle = material(0x896745);
    const side = site.footprint.right + 2;
    const wheel = mesh(model, new THREE.CylinderGeometry(13, 13, 3.5, 12), axle, side, height + 18, z);
    wheel.rotation.z = Math.PI / 2;
    for (let i = 0; i < 4; i++) {
      const spoke = box(model, frame, side + 2.1, height + 18, z, 1.1, 21, 2.1);
      spoke.rotation.x = i * Math.PI / 4;
    }
    const hub = mesh(model, new THREE.CylinderGeometry(4.6, 4.6, 6, 8), frame, side + 2, height + 18, z);
    hub.rotation.z = Math.PI / 2;
  } else if (kind === 'storehouse') {
    for (const offset of [-13, 0, 13]) {
      box(model, frame, x + offset, height + 18, site.footprint.bottom + 1, 3, 11, 2.2);
    }
  }
  return { roof, bounds: boundsOf(model), footprint: site.footprint, height };
}

function buildRoadEdging(root, path) {
  const stone = material(0x9b795a);
  for (let i = 1; i < path.length - 2; i++) {
    const a = path[i - 1], b = path[i];
    const dx = b.x - a.x, dz = b.y - a.y, length = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    for (let along = 7; along < length - 3; along += 15) {
      for (const side of [-1, 1]) {
        const x = a.x + (dx * along + side * dz * 20) / length;
        const z = a.y + (dz * along - side * dx * 20) / length;
        const curb = box(root, stone, x, groundAt(x, z) + 0.6, z, 4.3, 3.2, 11);
        curb.rotation.y = yaw;
      }
    }
  }
}

function buildSupplies(landscape, root) {
  return new Map(canyonBuffs.map(buff => {
    const { hut, x, y: z, height, color } = buff;
    let roof;
    if (hut) {
      const { model, roof: cover, frame, colors, width, depth } = buildRoomShell(landscape, buff, hut, hutWalls(buff));
      const timber = buff.side === 'e';
      const lamp = new THREE.MeshBasicMaterial({ color: colors.spirit });
      const entrance = z + (timber ? -1 : 1) * (depth / 2 + 3);
      for (const offset of [-20, 20]) {
        box(model, lamp, x + offset, height + 17, entrance, 4, 6, 4);
        box(model, frame, x + offset, height + 21, entrance, 6, 2.2, 6);
      }
      roof = cover;
      roof.name = 'canyon-supply-roof-' + buff.id;
      if (buff.kind === 'heal') {
        pitchedRoof(roof, 0, 26, 0, width + 10, depth + 12, 17, colors.shingles, frame);
      } else {
        const shape = timber ? architectureShapes.timberRoof() : architectureShapes.stoneRoof();
        const hood = mesh(roof, shape, material(colors.shingles[1]), 0, 37, 0);
        hood.scale.set(width + 24, 23, depth + 24);
        hood.castShadow = true;
        box(roof, frame, 0, 48, 0, 10, 3, 7);
      }
    }
    const glow = new THREE.MeshBasicMaterial({ color });
    const marker = new THREE.Group();
    marker.name = 'canyon-supply-' + buff.id;
    marker.position.set(x * canyonScale, height * canyonScale + 0.6, z * canyonScale);
    root.add(marker);
    const ring = mesh(marker, new THREE.TorusGeometry(9, 0.7, 6, 24), glow, 0, 0, 0);
    ring.rotation.x = Math.PI / 2;
    const icon = mesh(marker, new THREE.OctahedronGeometry(5), glow, 0, 10, 0);
    return [buff.id, { marker, icon, roof, footprint: hut, height }];
  }));
}

export function mountCanyonScene(view, root) {
  const landscape = new THREE.Group();
  landscape.name = 'canyon-landscape';
  landscape.scale.setScalar(canyonScale);
  root.add(landscape);
  buildCanyonLandscape(landscape);
  const supplies = buildSupplies(landscape, root);
  const rooms = new Map(supplies);
  const sides = Object.keys(headquarters);
  const camps = Object.fromEntries(sides.map(side => {
    const camp = headquarters[side];
    const buildings = buildHeadquarters(landscape, camp);
    buildGraveyard(landscape, camp);
    const bounds = [...camp.decks.flatMap(boundsFor), ...boundsOf(buildings.roof)];
    if (camp.gradedRoad) buildRoadEdging(landscape, camp.gradedRoad.path);
    const recoveryHut = camp.buffs.find(buff => buff.kind === 'heal');
    const compoundBounds = [...bounds, ...boundsFor(camp.graveDeck),
      ...boundsFor({ ...recoveryHut.hut, height: recoveryHut.height })];
    for (const site of camp.outbuildings) {
      const room = buildOutbuilding(landscape, site);
      rooms.set(site.id, room);
      compoundBounds.push(...room.bounds);
    }
    for (const { x, y } of camp.yardRoads.flat()) {
      for (const dx of [-29, 29]) {
        for (const dy of [-29, 29]) {
          compoundBounds.push(new THREE.Vector3(x + dx, groundAt(x + dx, y + dy), y + dy)
            .multiplyScalar(canyonScale));
        }
      }
    }
    return [side, { layout: camp, buildings, bounds: compoundBounds, flags: buildFlag(root, side) }];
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
  function closeRoomRoof() {
    if (!openRoof) return;
    openRoof.visible = true;
    openRoof = undefined;
  }
  function clearCutaway() {
    closeRoomRoof();
    level = 0;
    syncControls();
  }
  function focusBuilding(id) {
    const room = rooms.get(id);
    if (room?.roof) {
      clearCutaway();
      openRoof = room.roof;
      openRoof.visible = false;
      view.focusBounds(boundsFor({ ...room.footprint, height: room.height }));
      return true;
    }
    const [side, place] = id.split('-');
    if (!camps[side] || !['tunnel', 'flag', 'loft'].includes(place)) return false;
    closeRoomRoof();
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
    closeRoomRoof();
    if (button.dataset.side) selected = button.dataset.side;
    if (button.dataset.level) level = Number(button.dataset.level);
    syncControls();
    if (level) view.focusBounds(boundsFor(headquarters[selected].decks[level - 1]));
    else if (button.dataset.side) view.focusBounds(camps[selected].bounds, [0, 650, headquarters[selected].direction * 480]);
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
    const x = entity.x / canyonScale, z = (entity.worldY ?? entity.y) / canyonScale;
    const exit = camp.tunnel.points[1].y;
    return !entity.floor && x >= deck.left - 8 && x <= deck.right + 8
      && z >= Math.min(deck.top, exit) - 8 && z <= Math.max(deck.bottom, exit) + 8;
  }

  return {
    bounds: sides.flatMap(side => camps[side].bounds),
    overviewScale: canyonScale,
    focusScale: canyonScale,
    visible,
    clearCutaway,
    focusBuilding,
    unmount() {
      controls.removeEventListener('click', choose);
      controls.remove();
      landscape.traverse(object => {
        if (object.isInstancedMesh) object.dispose();
      });
    },
    reset() {
      selected = 'p';
      clearCutaway();
    },
    update(sim, now) {
      const followed = view.isChaseView ? sim.unitById(view.followedUnitId) : null;
      const aim = view.controls.target;
      const closeHallView = !level && !view.isChaseView && view.battleCamera.tacticalView
        && view.camera.position.distanceToSquared(aim) <= 510 ** 2;
      const aimX = aim.x / canyonScale, aimY = aim.y / canyonScale, aimZ = aim.z / canyonScale;
      for (const buff of sim.canyonBuffs) {
        const { marker, icon } = supplies.get(buff.id);
        marker.visible = sim.t >= buff.readyAt;
        if (marker.visible) {
          icon.position.y = 10 + Math.sin(now / 310) * 2;
          icon.rotation.y = now / 550;
        }
      }
      for (const side of sides) {
        const { layout, buildings } = camps[side];
        const { groups, wallMeshes, stairs, tunnelRoof, roof } = buildings;
        const [hall, flagDeck] = layout.decks;
        const insideHall = closeHallView && aimY < flagDeck.height && aimX >= hall.left && aimX <= hall.right
          && aimZ >= hall.top && aimZ <= hall.bottom;
        // The opening squad starts under the flag deck. Reveal the hall while inspecting it up close.
        const cutawayLevel = insideHall ? 1 : selected === side ? level : 0;
        for (let i = 0; i < groups.length; i++) groups[i].visible = !cutawayLevel || i < cutawayLevel;
        tunnelRoof.visible = cutawayLevel !== 1;
        const loft = layout.decks[2].floor;
        roof.visible = !cutawayLevel && followed?.floor !== loft
          && followed?.ramp?.a?.floor !== loft && followed?.ramp?.b?.floor !== loft;
        for (const { object, link } of stairs) {
          object.visible = !cutawayLevel || (Number(link.a.floor?.[1]) || 1) <= cutawayLevel;
        }
        for (const { wall, full, cut } of wallMeshes) {
          const hidden = wall.kind !== 'tunnel' && wall.level === cutawayLevel;
          full.visible = !hidden;
          cut.visible = hidden;
        }
      }
    },

    syncFlags(sim, now, { unitYaw, unitJumpTop, chaseUnit, chasePose }) {
      for (const side of sides) {
        const flag = sim.flags[side];
        const carrier = flag.status === 'carried' && flag.carrier && !flag.carrier.dead && flag.carrier.side !== side
          ? flag.carrier : null;
        const point = carrier || flag;
        const { banner, cloth, badge } = camps[side].flags;
        const drawn = flag.status !== 'resetting' && visible(point);
        banner.visible = drawn;
        badge.visible = Boolean(carrier && drawn && !view.isChaseView);
        if (!drawn) continue;
        const floor = worldElevationAt(point.x, point.y, point);
        if (carrier) {
          const height = unitModelHeight(carrier, sim.t);
          const pose = carrier === chaseUnit ? chasePose : null;
          const top = unitJumpTop(carrier) ?? pose?.top ?? floor + height;
          const yaw = unitYaw(carrier) ?? (carrier.face < 0 ? -Math.PI / 2 : Math.PI / 2);
          const scale = Math.min(CARRIED_FLAG_SCALE, height / FLAG_POLE_HEIGHT);
          banner.scale.setScalar(scale);
          // The cloth extends along local +X, which rotates into the carrier's rear direction.
          banner.rotation.y = yaw + Math.PI / 2;
          banner.position.set(carrier.x - Math.sin(yaw) * CARRIED_FLAG_BACK,
            top + 2 - FLAG_POLE_HEIGHT * scale, carrier.y - Math.cos(yaw) * CARRIED_FLAG_BACK);
          if (badge.visible) badge.position.set(carrier.x, top + 31, carrier.y);
        } else {
          banner.scale.setScalar(1);
          banner.rotation.y = 0;
          banner.position.set(flag.x, floor, flag.y);
        }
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
