import * as THREE from '../lib/three/three.module.min.js';

const materials = {
  timber: new THREE.MeshLambertMaterial({ color: 0x86603c }),
  cutWood: new THREE.MeshLambertMaterial({ color: 0xc39a5d }),
  darkWood: new THREE.MeshLambertMaterial({ color: 0x4d3526 }),
  millRoof: new THREE.MeshLambertMaterial({ color: 0x79533a }),
  stone: new THREE.MeshLambertMaterial({ color: 0x8a8274 }),
  slate: new THREE.MeshLambertMaterial({ color: 0x4f6268 }),
  iron: new THREE.MeshLambertMaterial({ color: 0x585450 }),
  ember: new THREE.MeshBasicMaterial({ color: 0xff9a38 }),
  clay: new THREE.MeshLambertMaterial({ color: 0x85503a }),
  thatch: new THREE.MeshLambertMaterial({ color: 0xb59a5b }),
  soil: new THREE.MeshLambertMaterial({ color: 0x544030 }),
  crop: new THREE.MeshLambertMaterial({ color: 0x9d9a4c }),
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

function roof(group, material, w, d, rise, eaveY) {
  // 屋脊沿 X 轴，正面是长边。屋顶略向外挑出，俯视时能看出屋檐。
  const slope = new THREE.Shape();
  slope.moveTo(-d / 2, 0);
  slope.lineTo(0, rise);
  slope.lineTo(d / 2, 0);
  slope.closePath();
  const geometry = new THREE.ExtrudeGeometry(slope, { depth: w, bevelEnabled: false });
  geometry.rotateY(Math.PI / 2);
  addMesh(group, geometry, material, -w / 2, eaveY, 0);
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
  return (x, z) => groundY(group.position.x + x, group.position.z + z) - group.position.y;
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
    const rail = box(group, materials.timber, Math.hypot(length, rise), 3, 3, x + dx / 2, base + 9 + rise / 2, z + dz / 2);
    rail.rotation.set(0, -Math.atan2(dz, dx), Math.atan2(rise, length), 'YXZ');
    box(group, materials.darkWood, 4, 13, 4, x, base + 6.5, z);
  }
}

function buildMill(scene, node, groundY) {
  const { timber, darkWood, cutWood, millRoof, iron } = materials;
  const mill = placeBuilding(scene, node, 'lumber-mill', groundY);
  box(mill, darkWood, 72, 3, 42, 0, 1.5, 0);
  roof(mill, millRoof, 78, 45, 17, 32);

  const yard = place(scene, node, 'lumber-yard', -86, 8, groundY);
  box(yard, darkWood, 33, 8, 13, 1, 4, 7);
  box(yard, timber, 35, 4, 15, 1, 9, 7);
  const saw = addMesh(yard, new THREE.CylinderGeometry(8, 8, 2, 12), iron, 0, 14, 7);
  saw.rotation.x = Math.PI / 2;
  const bark = new THREE.CylinderGeometry(4.5, 5.2, 37, 8);
  const end = new THREE.CircleGeometry(4.2, 8);
  for (const [x, y, z] of [[-15, 5, -18], [-5, 5, -20], [-10, 13, -23]]) {
    addMesh(yard, bark, darkWood, x, y, z).rotation.x = Math.PI / 2;
    addMesh(yard, end, cutWood, x, y, z + 18.6);
  }
}

function buildForge(scene, node, groundY) {
  const { stone, slate, darkWood, iron, ember } = materials;
  const forge = placeBuilding(scene, node, 'blacksmith-forge', groundY);
  roof(forge, slate, 70, 43, 14, 25);
  box(forge, stone, 14, 45, 14, -22, 22.5, -10);
  box(forge, iron, 17, 3, 17, -22, 44, -10);
  box(forge, iron, 12, 1, 12, -22, 45.6, -10);
  box(forge, slate, 31, 3, 22, -8, 19, 20);
  box(forge, iron, 14, 8, 1, -8, 7, 22.1);
  box(forge, ember, 9, 4.5, 1, -8, 6.5, 22.8);
  box(forge, darkWood, 9, 8, 9, 18, 4, 27);
  box(forge, iron, 15, 4, 6, 18, 10, 27);
}

function buildFarm(scene, node, groundY) {
  const { clay, darkWood, cutWood, thatch, soil, crop } = materials;
  const barn = placeBuilding(scene, node, 'farm-barn', groundY);
  roof(barn, thatch, 77, 49, 22, 28);
  box(barn, darkWood, 25, 24, 1.5, 0, 12, 21);
  box(barn, cutWood, 26, 3, 2, 0, 25, 22);
  for (const x of [-12, 12]) box(barn, cutWood, 3, 25, 2, x, 12.5, 22);
  for (const angle of [-Math.PI / 4, Math.PI / 4]) {
    box(barn, cutWood, 2.5, 28, 1.5, 0, 12, 22).rotation.z = angle;
  }
  for (const [x, z] of [[-42, 11], [-47, -3], [42, 18]]) {
    box(barn, thatch, 13, 9, 15, x, 4.5, z);
    box(barn, darkWood, 2, 9.3, 15.2, x + 3, 4.7, z);
  }

  const field = place(scene, node, 'farm-fields', 113, 49, groundY);
  const ground = localGround(field, groundY);
  groundBox(field, soil, 106, 0.8, 56, 0, 0.4, 0, ground);
  for (let x = -41; x <= 41; x += 12) {
    groundBox(field, clay, 8, 1.2, 49, x, 1.2, 0, ground);
    for (const z of [-13, 13]) groundBox(field, crop, 5.5, 3, 22, x, 2.4, z, ground);
  }
  fence(field, -53, -28, 53, -28, ground);
  fence(field, 53, -28, 53, 28, ground);
  box(field, darkWood, 4, 13, 4, 53, ground(53, 28) + 6.5, 28);
}

function buildStables(scene, node, groundY) {
  const { darkWood, thatch, slate, chestnut } = materials;
  const stable = placeBuilding(scene, node, 'stables-bays', groundY);
  roof(stable, slate, 79, 46, 13, 27);
  for (const x of [-22, 0, 22]) box(stable, thatch, 14, 3.5, 13, x, 1.75, 6);

  const paddock = place(scene, node, 'stables-paddock', -88, 98, groundY);
  const ground = localGround(paddock, groundY);
  fence(paddock, -43, -17, -43, 21, ground);
  fence(paddock, -43, 21, 43, 21, ground);
  fence(paddock, 43, 21, 43, -17, ground);
  box(paddock, darkWood, 4, 13, 4, 43, ground(43, -17) + 6.5, -17);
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
  const { timber, stone, slate, thatch } = materials;
  const west = side === 'p';
  const camp = placeBuilding(scene, base, 'spawn-shelter-' + side, groundY, side);
  const cloth = new THREE.MeshLambertMaterial({ color: west ? 0x538abb : 0xb3573d });

  if (west) {
    for (const x of [-28, 28]) {
      box(camp, stone, 25, 5, 28, x, 29, 0);
      for (const z of [-9, 9]) box(camp, stone, 23, 5, 6, x, 34, z);
      box(camp, cloth, 11, 16, 1, x, 21, 13.1);
    }
    box(camp, stone, 42, 8, 17, 0, 29, 0);
    roof(camp, slate, 44, 22, 11, 32);
  } else {
    for (const x of [-29, 29]) {
      box(camp, cloth, 12, 17, 1.4, x, 19, 17);
      box(camp, timber, 7, 6, 42, x, 26, 0);
    }
    box(camp, timber, 70, 5, 6, 0, 29, 14);
    roof(camp, thatch, 74, 43, 16, 29);
  }
}

export const LANDMARKS = { mill: buildMill, bs: buildForge, farm: buildFarm, st: buildStables };
