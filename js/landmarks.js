import * as THREE from '../lib/three/three.module.min.js';

const materials = {
  timber: new THREE.MeshLambertMaterial({ color: 0x94704a }),
  cutWood: new THREE.MeshLambertMaterial({ color: 0xc4a170 }),
  darkWood: new THREE.MeshLambertMaterial({ color: 0x554234 }),
  millRoof: new THREE.MeshLambertMaterial({ color: 0x745f48 }),
  stone: new THREE.MeshLambertMaterial({ color: 0x898578 }),
  ashlar: new THREE.MeshLambertMaterial({ color: 0xa7a297 }),
  slate: new THREE.MeshLambertMaterial({ color: 0x546c71 }),
  blueSlate: new THREE.MeshLambertMaterial({ color: 0x315b83 }),
  redHide: new THREE.MeshLambertMaterial({ color: 0x8d4131 }),
  hideTrim: new THREE.MeshLambertMaterial({ color: 0xb47951 }),
  iron: new THREE.MeshLambertMaterial({ color: 0x585450 }),
  ember: new THREE.MeshBasicMaterial({ color: 0xff9a38 }),
  clay: new THREE.MeshLambertMaterial({ color: 0x9a5d44 }),
  thatch: new THREE.MeshLambertMaterial({ color: 0xb99a58 }),
  soil: new THREE.MeshLambertMaterial({ color: 0x685139 }),
  crop: new THREE.MeshLambertMaterial({ color: 0x778348 }),
  straw: new THREE.MeshLambertMaterial({ color: 0xbea15a }),
  chestnut: new THREE.MeshLambertMaterial({ color: 0x9c633f }),
};

function addMesh(group, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = !material.isMeshBasicMaterial;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function box(group, material, w, h, d, x, y, z) {
  return addMesh(group, new THREE.BoxGeometry(w, h, d), material, x, y, z);
}

function boxDetails(group, material, details) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, details.length);
  const transform = new THREE.Object3D();
  for (const [i, [w, h, d, x, y, z, rx = 0, rz = 0]] of details.entries()) {
    transform.scale.set(w, h, d);
    transform.position.set(x, y, z);
    transform.rotation.set(rx, 0, rz);
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
  }
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
}

function roof(group, material, w, d, rise, eaveY, x = 0, z = 0, trim = materials.darkWood) {
  // 屋脊沿 X 轴，正面是长边。屋顶略向外挑出，俯视时能看出屋檐。
  const slope = new THREE.Shape();
  slope.moveTo(-d / 2, 0);
  slope.lineTo(0, rise);
  slope.lineTo(d / 2, 0);
  slope.closePath();
  const geometry = new THREE.ExtrudeGeometry(slope, { depth: w, bevelEnabled: false });
  geometry.rotateY(Math.PI / 2);
  addMesh(group, geometry, material, x - w / 2, eaveY, z);
  const rafter = Math.hypot(d / 2, rise), pitch = Math.atan2(rise, d / 2);
  const count = Math.ceil(w / 10);
  const seams = Array.from({ length: count }, (_, i) => x + (i / (count - 1) - 0.5) * (w - 1));
  boxDetails(group, trim, [
    [w + 2, 2.2, 3.4, x, eaveY + rise + 0.6, z],
    ...[-1, 1].flatMap(side => [
      [w + 2, 2.5, 2.5, x, eaveY, z + side * d / 2],
      ...seams.map((position, i) => [i === 0 || i === count - 1 ? 1.8 : 0.65, 0.65, rafter,
        position, eaveY + rise / 2 + 0.45, z + side * d / 4, side * pitch]),
    ]),
  ]);
}

function place(scene, node, label, dx, dz, groundY) {
  const group = new THREE.Group();
  const x = node.x + dx, z = node.y + dz;
  group.name = label;
  group.position.set(x, groundY(x, z), z);
  scene.add(group);
  return group;
}

function placeBuilding(scene, node, label, groundY, id = node.id) {
  const { x, z, yaw = 0, parts } = ARATHI_BUILDINGS[id];
  const group = place(scene, node, label, x, z, groundY);
  group.rotation.y = yaw;
  for (const [material, w, h, d, px, py, pz] of parts) {
    if (material === 'post') {
      addMesh(group, new THREE.CylinderGeometry(3.6, w / 2, h, 7), materials.darkWood, px, py, pz);
    } else {
      box(group, materials[material], w, h, d, px, py, pz);
    }
  }
  return group;
}

function localGround(group, groundY) {
  const c = Math.cos(group.rotation.y), s = Math.sin(group.rotation.y);
  return (x, z) => groundY(group.position.x + c * x + s * z, group.position.z - s * x + c * z) - group.position.y;
}

function groundBox(group, material, w, h, d, x, y, z, ground) {
  const geometry = new THREE.BoxGeometry(w, h, d, Math.ceil(w / 6), 1, Math.ceil(d / 6));
  const points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    points.setY(i, points.getY(i) + ground(x + points.getX(i), z + points.getZ(i)));
  }
  geometry.computeVertexNormals();
  return addMesh(group, geometry, material, x, y, z);
}

function fence(group, x1, z1, x2, z2, ground) {
  const sections = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 24);
  const dx = (x2 - x1) / sections, dz = (z2 - z1) / sections;
  const length = Math.hypot(dx, dz);
  for (let i = 0; i < sections; i++) {
    const x = x1 + dx * i, z = z1 + dz * i;
    const base = ground(x, z), rise = ground(x + dx, z + dz) - base;
    for (const level of [5, 11]) {
      const rail = box(group, materials.timber, Math.hypot(length, rise), 2.7, 3,
        x + dx / 2, base + level + rise / 2, z + dz / 2);
      rail.rotation.set(0, -Math.atan2(dz, dx), Math.atan2(rise, length), 'YXZ');
    }
    box(group, materials.darkWood, 4, 15, 4, x, base + 7.5, z);
  }
}

function buildMill(scene, node, groundY) {
  const { timber, darkWood, cutWood, millRoof, iron } = materials;
  const mill = placeBuilding(scene, node, 'lumber-mill', groundY);
  box(mill, darkWood, 76, 3, 44, 0, 1.5, 0);
  box(mill, timber, 79, 5, 6, 0, 34, 20);
  box(mill, cutWood, 74, 2.5, 4, 0, 30, -17);
  roof(mill, millRoof, 83, 53, 20, 36);
  roof(mill, millRoof, 25, 31, 8, 25, -42, -5);
  boxDetails(mill, darkWood, [-1, 1].flatMap(side => [0, -34, 34].map(x =>
    [4.5, 15, 5, x + side * 5, 27.5, 19, 0, -side * 0.65])));

  const yard = place(scene, node, 'lumber-yard', -102, 75, groundY);
  box(yard, darkWood, 38, 8, 15, 16, 4, 8);
  box(yard, timber, 40, 3, 19, 16, 9, 8);
  const sawProfile = new THREE.Shape();
  for (let i = 0; i < 36; i++) {
    const a = i * Math.PI / 18, r = i % 2 ? 10.5 : 12.5;
    if (i === 0) sawProfile.moveTo(r, 0);
    else sawProfile.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  sawProfile.closePath();
  const saw = addMesh(yard, new THREE.ExtrudeGeometry(sawProfile, { depth: 1.6, bevelEnabled: false }),
    iron, 17, 14, 8);
  saw.rotation.x = Math.PI / 2;
  const bark = new THREE.CylinderGeometry(4.5, 5.2, 42, 8);
  const end = new THREE.CircleGeometry(4.3, 8);
  for (const [x, y, z] of [[-37, 5, 0], [-27, 5, -3], [-17, 5, 3], [-32, 13, 1], [-22, 13, 0], [-27, 21, -3]]) {
    addMesh(yard, bark, darkWood, x, y, z).rotation.x = Math.PI / 2;
    addMesh(yard, end, cutWood, x, y, z + 21.1);
    addMesh(yard, end, cutWood, x, y, z - 21.1).rotation.y = Math.PI;
  }
}

function buildForge(scene, node, groundY) {
  const { stone, ashlar, slate, darkWood, iron, ember } = materials;
  const forge = placeBuilding(scene, node, 'blacksmith-forge', groundY);
  roof(forge, slate, 73, 43, 17, 28, 0, -8);
  box(forge, ashlar, 70, 4, 37, 0, 1, -8);
  box(forge, stone, 20, 47, 16, -20, 23.5, -7);
  box(forge, ashlar, 22, 4, 19, -20, 46, -7);
  box(forge, stone, 15, 10, 13, -20, 53, -7);
  box(forge, ashlar, 19, 3.5, 17, -20, 58, -7);
  box(forge, iron, 12, 1.2, 9, -20, 60, -7);
  box(forge, slate, 61, 3, 31, -1, 22, 18).rotation.x = 0.16;
  box(forge, darkWood, 58, 4, 4, -1, 21, 29);
  box(forge, ashlar, 21, 3, 15, -12, 13, 15);
  box(forge, iron, 14, 8, 1, -12, 7, 22.1);
  box(forge, ember, 10, 4.8, 1, -12, 6.9, 22.8);
  box(forge, darkWood, 11, 8, 9, 11, 4, 18);
  box(forge, iron, 16, 3, 6, 11, 10, 18);
  box(forge, iron, 6, 5, 5, 10, 8, 18);
  boxDetails(forge, ashlar, [4, 11, 18, 25].flatMap((y, row) => [-28, -8, 12, 26].map(x =>
    [10, 2.7, 1.2, x + (row % 2) * 2, y, 8.2])));
}

function buildFarm(scene, node, groundY) {
  const { clay, timber, darkWood, cutWood, ashlar, thatch, soil, crop, straw } = materials;
  const barn = placeBuilding(scene, node, 'farm-barn', groundY);
  box(barn, ashlar, 72, 4.5, 44, 0, 1.5, 0);
  roof(barn, thatch, 79, 52, 23, 28, 0, 0, straw);
  box(barn, darkWood, 27, 23, 1.6, 0, 11.5, 21);
  const studs = [-33, -14, 14, 33].map(x => [3, 28, 2.2, x, 14, 21]);
  boxDetails(barn, cutWood, [...studs, [69, 3, 2.2, 0, 26, 21.7],
    [2.3, 26, 2, 0, 12, 22.4, 0, -0.66], [2.3, 26, 2, 0, 12, 22.4, 0, 0.66]]);
  for (const x of [-24, 24]) {
    box(barn, darkWood, 10, 8, 1.6, x, 18, 21.3);
    box(barn, timber, 12, 2, 3.4, x, 14, 22.1);
  }
  const hay = new THREE.CylinderGeometry(6, 6.3, 12, 9);
  for (const [x, y, z] of [[-40, 5.6, 16], [-45, 5.6, 3], [-42, 14.8, 9], [43, 5.6, 19]]) {
    addMesh(barn, hay, straw, x, y, z).rotation.z = Math.PI / 2;
  }

  for (const [dx, dz, width, depth, angle, foliage] of [
    [98, -29, 80, 42, -0.12, crop], [186, 38, 60, 47, 0.24, straw],
  ]) {
    const field = place(scene, node, 'farm-fields', dx, dz, groundY);
    field.rotation.y = angle;
    const ground = localGround(field, groundY);
    groundBox(field, soil, width, 1.1, depth, 0, 0.45, 0, ground);
    const plants = [];
    for (let x = -width / 2 + 8; x <= width / 2 - 7; x += 9) {
      const length = depth - 10 - Math.abs(x) * 0.12;
      groundBox(field, clay, 6, 1.5, length, x, 1.2, 0, ground);
      for (let z = -length / 2 + 2; z < length / 2; z += 4.4) {
        const offset = x + Math.sin(x * 1.7 + z * 0.62) * 1.1;
        const height = 3.2 + Math.cos(x + z) * 1.1;
        plants.push([2.6, height, 3.2, offset, ground(offset, z) + 1.8 + height / 2, z, 0.13, 0.16]);
      }
    }
    boxDetails(field, foliage, plants);
    const halfX = width / 2, halfZ = depth / 2;
    fence(field, -halfX, -halfZ, halfX, -halfZ, ground);
    fence(field, halfX, -halfZ, halfX, halfZ, ground);
    box(field, darkWood, 4, 15, 4, halfX, ground(halfX, halfZ) + 7.5, halfZ);
  }
}

function buildStables(scene, node, groundY) {
  const { timber, darkWood, ashlar, thatch, slate, chestnut } = materials;
  const stable = placeBuilding(scene, node, 'stables-bays', groundY);
  roof(stable, slate, 83, 51, 15, 29);
  box(stable, timber, 77, 4.6, 4.1, 0, 27, 21);
  box(stable, ashlar, 74, 2.3, 43, 0, 0.9, 0);
  for (const x of [-23, 0, 23]) box(stable, thatch, 14, 3.5, 13, x, 2.5, 5);
  boxDetails(stable, timber, [-34, -11, 11, 34].flatMap(x => [-1, 1].map(side =>
    [2.8, 10, 4, x + side * 3.5, 23.5, 20.5, 0, -side * 0.55])));

  const paddock = place(scene, node, 'stables-paddock', -111, 86, groundY);
  const ground = localGround(paddock, groundY);
  groundBox(paddock, materials.soil, 78, 0.55, 43, 0, 0.25, 3, ground);
  fence(paddock, -42, -22, -42, 26, ground);
  fence(paddock, -42, 26, 42, 26, ground);
  fence(paddock, 42, 26, 42, -22, ground);
  fence(paddock, -42, -22, -17, -22, ground);
  fence(paddock, 17, -22, 42, -22, ground);
  box(paddock, darkWood, 4, 15, 4, -17, ground(-17, -22) + 7.5, -22);
  const troughY = ground(21, 5);
  box(paddock, darkWood, 24, 7, 9, 21, troughY + 3.5, 5);
  box(paddock, slate, 20, 1.5, 6, 21, troughY + 7, 5);

  const horse = new THREE.Group();
  horse.position.set(-15, ground(-15, 5), 5);
  horse.rotation.y = -0.25;
  paddock.add(horse);
  const coatShape = new THREE.SphereGeometry(1, 8, 6);
  addMesh(horse, coatShape, chestnut, 0, 12, 0).scale.set(11, 5.8, 4.8);
  const neck = addMesh(horse, coatShape, chestnut, 8, 16, 0);
  neck.scale.set(3.4, 7, 3.6);
  neck.rotation.z = -0.4;
  addMesh(horse, coatShape, chestnut, 13, 21, 0).scale.set(5.1, 3.5, 3);
  addMesh(horse, coatShape, darkWood, 17, 20, 0).scale.set(2, 2.2, 2.6);
  box(horse, darkWood, 2, 8, 2.5, -10.5, 9, 0).rotation.z = -0.55;
  for (const z of [-2.8, 2.8]) {
    box(horse, chestnut, 2.1, 10, 2.1, -7, 5, z);
    box(horse, chestnut, 2.1, 10, 2.1, 7, 5, z);
    box(horse, darkWood, 1.8, 3.8, 1.8, 11, 24, z * 0.61);
  }
}

export function buildSpawnShelter(scene, base, side, groundY) {
  const { timber, darkWood, stone, ashlar, blueSlate, redHide, hideTrim } = materials;
  const west = side === 'p';
  const camp = placeBuilding(scene, base, 'spawn-shelter-' + side, groundY, side);
  const cloth = new THREE.MeshLambertMaterial({ color: west ? 0x538abb : 0xb3573d });

  if (west) {
    for (const x of [-33, 33]) {
      const height = x < 0 ? 54 : 47;
      box(camp, stone, 25, height - 43, 36, x, (height + 43) / 2, -8);
      box(camp, ashlar, 29, 4, 39, x, height - 1, -8);
      box(camp, ashlar, 28, 5, 39, x, 3, -8);
      const tower = addMesh(camp, new THREE.ConeGeometry(1, 22, 4), blueSlate, x, height + 11, -8);
      tower.scale.set(21, 1, 30);
      tower.rotation.y = Math.PI / 4;
      box(camp, darkWood, 9, 16, 1.3, x, 32, 10.4);
      box(camp, cloth, 12, 20, 1.1, x, 19, 11.7);
      box(camp, ashlar, 16, 2, 3, x, 29.5, 12);
      boxDetails(camp, ashlar, [7, 13, 23, 38, 43].map((y, i) =>
        [11, 2.8, 1.3, x + (i % 2 ? 5.5 : -5), y, 10.3]));
    }
    box(camp, stone, 46, 7, 43, 0, 37.5, -8);
    roof(camp, blueSlate, 62, 48, 18, 41, 0, -9);
    for (let i = 0; i < 9; i++) {
      const start = (i + 0.055) * Math.PI / 9, end = (i + 0.945) * Math.PI / 9;
      const profile = new THREE.Shape();
      profile.moveTo(15.5 * Math.cos(start), 15.5 * Math.sin(start));
      profile.lineTo(21 * Math.cos(start), 21 * Math.sin(start));
      profile.lineTo(21 * Math.cos(end), 21 * Math.sin(end));
      profile.lineTo(15.5 * Math.cos(end), 15.5 * Math.sin(end));
      profile.closePath();
      addMesh(camp, new THREE.ExtrudeGeometry(profile, { depth: 5, bevelEnabled: false }), ashlar, 0, 17, 10);
    }
  } else {
    for (const x of [-34, 34]) {
      box(camp, cloth, 13, 22, 1.7, x, 30, 22.5);
      box(camp, timber, 6, 7, 49, x, 40, 0);
      box(camp, stone, 13, 5, 12, x, 2, 17);
      for (const y of [13, 39]) box(camp, hideTrim, 11, 3, 11, x, y, 17);
    }
    box(camp, darkWood, 79, 5, 6, 0, 41, 16.8);
    roof(camp, redHide, 90, 64, 22, 43, 0, -2, hideTrim);
    roof(camp, redHide, 53, 27, 7, 33, 0, 22, hideTrim);
    boxDetails(camp, timber, [-1, 1].flatMap(side => [
      [4, 26, 5, side * 27, 32, 16.8, 0, side * 0.64],
      [5, 26, 4, side * 34, 49, 9, -0.58],
      [5, 26, 4, side * 34, 49, -13, 0.58],
    ]));
  }
}

export const LANDMARKS = { mill: buildMill, bs: buildForge, farm: buildFarm, st: buildStables };
