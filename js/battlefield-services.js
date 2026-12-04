import * as THREE from '../lib/three/three.module.min.js';

const colors = { p: '#87bde8', e: '#df9978' };

export const secondsUntil = (sim, time) => Math.max(0, Math.ceil(time - sim.t));

export function revivalService(sim, id, side) {
  const elapsed = sim.t - (sim.revivalPulses.get(id) ?? -Infinity);
  const pulse = side && elapsed >= 0 && elapsed < 1.2 ? 1 - elapsed / 1.2 : 0;
  return {
    side, pulse,
    detail: !side ? '复活暂停' : pulse ? '正在复活' : '下波复活 · ' + secondsUntil(sim, sim.nextRespawn) + ' 秒',
  };
}

function addMesh(root, geometry, material, x, y, z) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  root.add(object);
  return object;
}

function buildAngel(root, lift) {
  const figure = new THREE.Group();
  figure.name = 'revival-angel';
  root.add(figure);
  const surface = (color, emissiveIntensity = 0) => new THREE.MeshLambertMaterial({
    color, flatShading: true, emissive: color, emissiveIntensity,
  });
  const cloth = surface(0xf0e9d6, 0.13), sash = surface(0xfff7e7, 0.13);
  const skin = surface(0xebbfaa, 0.08), hair = surface(0x694a37), gold = surface(0xd0a16a);
  const plumage = surface(0xd3e1e9, 0.12), coverts = surface(0xf3f3e9, 0.16);
  const accent = surface(0xffffff);
  const glow = new THREE.MeshBasicMaterial({ color: 0xffd994 });
  const sphere = new THREE.SphereGeometry(1, 10, 7);
  const oval = (parent, material, x, y, z, width, height, depth) => {
    const mesh = addMesh(parent, sphere, material, x, y, z);
    mesh.scale.set(width, height, depth);
    return mesh;
  };

  addMesh(figure, new THREE.CylinderGeometry(4.2, 10.5, 19, 10), cloth, 0, 11, 0);
  addMesh(figure, new THREE.CylinderGeometry(6.8, 4.2, 10, 10), sash, 0, 25.5, 0);
  addMesh(figure, new THREE.CylinderGeometry(4.55, 4.65, 1.8, 10), gold, 0, 20.5, 0);
  addMesh(figure, new THREE.CylinderGeometry(10.3, 10.6, 1.15, 10), gold, 0, 2, 0);
  addMesh(figure, new THREE.BoxGeometry(1.6, 5.7, 0.8), accent, -1.5, 27.4, 4.9).rotation.z = 0.54;
  addMesh(figure, new THREE.BoxGeometry(1.6, 5.7, 0.8), accent, 1.5, 27.4, 4.9).rotation.z = -0.54;
  oval(figure, skin, 0, 31.1, 0.7, 2.2, 2.7, 2.2);
  oval(figure, hair, 0, 34.3, -2.8, 5.3, 10.1, 3.6);
  oval(figure, skin, 0, 37, 0.8, 4.25, 5.15, 3.75);
  oval(figure, hair, -0.65, 40.6, 0.1, 4.85, 2.8, 4.3).rotation.z = 0.19;
  for (const side of [-1, 1]) {
    oval(figure, hair, side * 3.9, 34.6, 1.1, 1.45, 6.6, 1.5).rotation.z = side * 0.12;
    oval(figure, hair, side * 1.55, 37.6, 4.15, 0.55, 0.28, 0.34);
  }
  const halo = addMesh(figure, new THREE.TorusGeometry(6.2, 0.6, 6, 24), glow, 0, 46, 0);
  halo.rotation.x = Math.PI / 2;

  const arms = [], wings = [];
  const featherRows = [
    { material: plumage, z: 0, feathers: [
      [3, 4, 24, 14, 2.7], [4, 3, 26, 8, 2.8], [5, 2, 25, 2, 2.7],
      [5, 0, 22, -5, 2.6], [4, -1, 17, -10, 2.5], [3, -2, 11, -12, 2.3],
    ] },
    { material: coverts, z: 1.5, feathers: [
      [0, 1, 17, 10, 2.9], [1, 0, 19, 6, 2.7], [1, -1, 18, 1, 2.6],
      [1, -2, 15, -4, 2.5], [0, -2, 10, -7, 2.3],
    ] },
  ];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 5.9, 29.2, 0.8);
    figure.add(arm);
    addMesh(arm, new THREE.CylinderGeometry(2.7, 2, 9, 7), cloth, 0, -4.2, 0);
    addMesh(arm, new THREE.CylinderGeometry(2.1, 2.1, 1.1, 7), gold, 0, -8.6, 0);
    oval(arm, skin, 0, -9.9, 0, 1.3, 1.9, 1.2);
    arms.push(arm);

    const wing = new THREE.Group();
    wing.position.set(side * 4, 25.5, -3.7);
    figure.add(wing);
    for (const { material, z, feathers } of featherRows) {
      for (const [x, y, tipX, tipY, width] of feathers) {
        const dx = (tipX - x) * side, dy = tipY - y;
        const feather = oval(wing, material, side * (x + tipX) / 2, (y + tipY) / 2, z,
          width, Math.hypot(dx, dy) / 2, 1.05);
        feather.rotation.z = Math.atan2(-dx, dy);
      }
    }
    wings.push(wing);
  }

  // The camera indexes solid map geometry at a fixed position.
  figure.traverse(part => { part.userData.cameraOcclusion = false; });

  const ring = addMesh(root, new THREE.RingGeometry(15, 17, 32), new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }), 0, lift + 1.2, 0);
  ring.name = 'revival-ring';
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;

  return (side, color, pulse, now) => {
    figure.visible = Boolean(side);
    ring.visible = Boolean(side && pulse > 0);
    if (!side) return;
    accent.color.set(color);
    figure.position.y = lift + 4.2 + Math.sin(now / 420) * 1.35 + pulse * 4;
    for (const [i, arm] of arms.entries()) {
      const direction = i === 0 ? -1 : 1;
      arm.rotation.z = direction * (0.24 + 1.87 * pulse);
      wings[i].rotation.y = direction * (0.5 + Math.sin(now / 490) * 0.09 - 0.4 * pulse);
      wings[i].rotation.z = direction * (0.04 + 0.22 * pulse);
    }
    if (ring.visible) {
      ring.material.color.set(color);
      ring.material.opacity = pulse * 0.82;
      ring.scale.setScalar(1 + (1 - pulse) * 2.25);
    }
  };
}

function buildMiner(root) {
  const figure = new THREE.Group();
  root.add(figure);
  const robe = new THREE.MeshLambertMaterial({ color: 0x7996a3, flatShading: true });
  const leather = new THREE.MeshLambertMaterial({ color: 0x53463a, flatShading: true });
  const skin = new THREE.MeshLambertMaterial({ color: 0xc19c7b, flatShading: true });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xb6dfaf });
  addMesh(figure, new THREE.CylinderGeometry(6.5, 9, 22, 6), robe, 0, 18, 0);
  addMesh(figure, new THREE.IcosahedronGeometry(6.1, 0), skin, 0, 34, 0);
  addMesh(figure, new THREE.CylinderGeometry(4.8, 7, 4, 6), leather, 0, 38, 0);
  addMesh(figure, new THREE.BoxGeometry(15, 3, 11), leather, 0, 21, 0);
  for (const side of [-1, 1]) {
    const sleeve = addMesh(figure, new THREE.CylinderGeometry(3.3, 2.1, 13, 5), robe, side * 8, 23, 0);
    sleeve.rotation.z = side * 0.34;
    addMesh(figure, new THREE.BoxGeometry(6, 8, 8), leather, side * 4.5, 4, 0);
  }
  addMesh(root, new THREE.BoxGeometry(17, 12, 15), leather, -18, 6, 6);
  addMesh(root, new THREE.BoxGeometry(16, 1.8, 2.8), lamp, -18, 12.5, 6);
  return (_side, color) => {
    robe.color.set(color);
    lamp.color.set(color);
  };
}

function serviceSign(root, height) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 100;
  const context = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
  sprite.scale.set(142, 27.7, 1);
  sprite.position.y = height;
  root.add(sprite);
  let lastText = '';
  return (name, detail, color, visible) => {
    sprite.visible = visible;
    if (!visible) return;
    const text = name + '\n' + detail + '\n' + color;
    if (text === lastText) return;
    lastText = text;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#141b18e8';
    context.fillRect(3, 4, 506, 92);
    context.fillStyle = color;
    context.fillRect(3, 91, 506, 5);
    context.font = 'bold 29px system-ui, Microsoft YaHei, sans-serif';
    context.textAlign = 'center';
    context.fillText(name, 256, 39, 470);
    context.fillStyle = '#edf0e4';
    context.font = '23px system-ui, Microsoft YaHei, sans-serif';
    context.fillText(detail, 256, 74, 470);
    texture.needsUpdate = true;
  };
}

export function mountBattlefieldServices(root, sites, sim) {
  const actors = sites.filter(site => site.role !== 'supply').map(site => {
    const group = new THREE.Group();
    group.name = site.id;
    group.position.set(site.x, sim.elevationAt(site.x, site.y, site), site.y);
    root.add(group);
    const guide = site.role === 'revival';
    const lift = site.modelLift ?? 0;
    const updateModel = guide ? buildAngel(group, lift) : buildMiner(group);
    const sign = serviceSign(group, guide ? 85 + lift : 68);
    return { site, group, updateModel, guide, sign };
  });

  return (battle, camera, canSee, now) => {
    for (const { site, group, updateModel, guide, sign } of actors) {
      group.visible = canSee(site);
      if (!group.visible) continue;
      const { side, detail, pulse = 0, color = colors[side] || '#c2bb95' } = site.status(battle);
      updateModel(side, color, pulse, now);
      const nearby = camera.position.distanceToSquared(group.position) < 1250 ** 2;
      sign(site.name, detail, color, nearby && (!guide || Boolean(side)));
    }
  };
}
