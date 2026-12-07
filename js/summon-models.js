import * as THREE from '../lib/three/three.module.min.js';
import { makeMouthGeometry } from './animal-mouths.js';

export function companionLunge(age) {
  return age >= 0 && age < 0.32 ? Math.sin(age * Math.PI / 0.32) : 0;
}

export function createPetModel({ color, scale = 1 } = {}) {
  const grp = new THREE.Group();
  const coat = new THREE.Color(color || '#D2A679');
  const dark = coat.clone().multiplyScalar(0.66);
  const matCoat = new THREE.MeshLambertMaterial({ color: coat });
  const matDark = new THREE.MeshLambertMaterial({ color: dark });
  const matEye = new THREE.MeshBasicMaterial({ color: '#ffc575' });
  const matMuzzle = new THREE.MeshLambertMaterial({ color: dark, vertexColors: true });
  const matChin = new THREE.MeshLambertMaterial({ color: coat, vertexColors: true });
  const matMouth = new THREE.MeshLambertMaterial({ color: 0x3a2529, vertexColors: true });
  const matNose = new THREE.MeshLambertMaterial({ color: 0x352729 });
  const matFang = new THREE.MeshLambertMaterial({ color: 0xddd0b6 });
  const mats = [matCoat, matDark, matEye, matMuzzle, matChin, matMouth, matNose, matFang];

  const body = new THREE.Mesh(new THREE.BoxGeometry(8.5, 7.6, 15), matCoat);
  body.position.set(0, 9.6, -1);
  body.castShadow = true;
  grp.add(body);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(9, 8.4, 6.4), matCoat);
  chest.position.set(0, 11.2, 4.6);
  chest.castShadow = true;
  grp.add(chest);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(4.36, 1), matCoat);
  head.position.set(0, 14.8, 10);
  head.castShadow = true;
  grp.add(head);

  const muzzle = new THREE.Mesh(makeMouthGeometry('muzzleUpper'), matMuzzle);
  muzzle.position.set(0, 12.28, 11.3);
  muzzle.scale.set(4.85, 4.1, 6.65);
  grp.add(muzzle);

  const nose = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), matNose);
  nose.position.set(0, 13.0, 17.58);
  nose.scale.set(1.21, 0.54, 0.59);
  grp.add(nose);

  const jaw = new THREE.Group();
  jaw.position.copy(muzzle.position);
  const mandible = new THREE.Mesh(makeMouthGeometry('muzzleLower'), matChin);
  mandible.scale.copy(muzzle.scale);
  const palate = new THREE.Mesh(mandible.geometry, matMouth);
  palate.position.y = 0.39;
  palate.scale.set(4.03, 2, 6.07);
  jaw.add(mandible, palate);
  grp.add(jaw);

  for (const side of [-1, 1]) {
    const fang = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.91, 8), matFang);
    fang.position.set(side * 1.23, 11.94, 16.05);
    fang.rotation.x = Math.PI - 0.22;
    grp.add(fang);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(1.7, 4.2, 5), matDark);
    ear.position.set(side * 2.9, 18.2, 9.2);
    ear.rotation.z = -side * 0.22;
    grp.add(ear);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.65), matEye);
    eye.position.set(side * 2.3, 15.4, 13.2);
    grp.add(eye);
  }

  // 四条腿挂在髋关节上，跑动时绕 x 轴摆
  const legs = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 3.3, 8.2, sz * 5.4);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.2, 2.6), matCoat);
    leg.position.y = -3.8;
    leg.castShadow = true;
    hip.add(leg);
    grp.add(hip);
    legs.push(hip);
  }

  const tail = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 8.4), matDark);
  tail.position.set(0, 12.6, -10.4);
  tail.rotation.x = -0.62;
  grp.add(tail);

  grp.scale.setScalar(scale);
  return { grp, legs, jaw, mats };
}

export function animatePetModel({ legs, jaw }, now, run, lunge = 0) {
  for (let i = 0; i < legs.length; i++) {
    const gait = Math.sin(now / 105 + i * Math.PI * 0.5) * 0.55 * run;
    legs[i].rotation.x = THREE.MathUtils.lerp(gait, i < 2 ? -0.82 : 0.66, lunge);
  }
  jaw.rotation.x = 0.54 * lunge;
}

/* 邪DK食尸鬼：佝偻尸鬼，肋骨外露 + 前倾长臂 + 张颌骷髅头。
   与猎人宠物同契约（grp/legs/jaw/mats），复用 animatePetModel 的跑动与扑咬动画。 */
export function createGhoulModel({ color, scale = 1 } = {}) {
  const grp = new THREE.Group();
  const coat = new THREE.Color(color || '#A3E0DE');
  const dark = coat.clone().multiplyScalar(0.58);
  const bone = new THREE.Color('#E8E4D8');
  const matCoat = new THREE.MeshLambertMaterial({ color: coat });
  const matDark = new THREE.MeshLambertMaterial({ color: dark });
  const matBone = new THREE.MeshLambertMaterial({ color: bone });
  const matEye = new THREE.MeshBasicMaterial({ color: '#8CFFE8' });
  const matMouth = new THREE.MeshLambertMaterial({ color: 0x2c2126, vertexColors: true });
  const matClaw = new THREE.MeshLambertMaterial({ color: bone });
  const mats = [matCoat, matDark, matBone, matEye, matMouth, matClaw];

  /* 佝偻躯干：前倾的尸躯 */
  const torso = new THREE.Mesh(new THREE.BoxGeometry(7.6, 7.8, 12.4), matCoat);
  torso.position.set(0, 11.6, 1.2);
  torso.rotation.x = 0.34;
  torso.castShadow = true;
  grp.add(torso);

  /* 外露肋骨：三节浅色横条 */
  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(7.9, 1.05, 1.5), matBone);
    rib.position.set(0, 13.6 - i * 2.1, 4.4 - i * 1.7);
    rib.rotation.x = 0.34;
    grp.add(rib);
  }
  /* 背脊骨刺 */
  for (let i = 0; i < 3; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.6, 4), matBone);
    spike.position.set(0, 15.2 - i * 2.3, 1.2 - i * 3.1);
    spike.rotation.x = 0.34 + Math.PI / 2;
    grp.add(spike);
  }

  /* 骷髅头：前伸低垂 + 独立下颌（扑咬动画用） */
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(3.9, 1), matBone);
  head.position.set(0, 14.2, 9.6);
  head.castShadow = true;
  grp.add(head);
  const jaw = new THREE.Group();
  jaw.position.set(0, 12.6, 10.4);
  const mandible = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.5, 3.6), matBone);
  mandible.position.z = 1.2;
  jaw.add(mandible);
  const maw = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.0, 3.2), matMouth);
  maw.position.set(0, 0.8, 1.0);
  jaw.add(maw);
  grp.add(jaw);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.7), matEye);
    eye.position.set(side * 1.9, 15.3, 12.2);
    grp.add(eye);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.8, 2.4, 4), matDark);
    horn.position.set(side * 2.4, 16.6, 8.0);
    horn.rotation.z = -side * 0.5;
    grp.add(horn);
  }

  /* 前倾长臂：垂在身前，末端双爪 */
  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 4.3, 14.6, 4.2);
    shoulder.rotation.x = 0.95;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.0, 8.6, 2.0), matCoat);
    upper.position.y = -4.0;
    upper.castShadow = true;
    shoulder.add(upper);
    for (let c = 0; c < 2; c++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.2, 4), matClaw);
      claw.position.set((c - 0.5) * 1.3, -9.0, 0.4);
      claw.rotation.x = Math.PI;
      shoulder.add(claw);
    }
    grp.add(shoulder);
    arms.push(shoulder);
  }

  /* 双腿：髋关节挂腿，跑动摆动（契约里 legs 数组给 animatePetModel） */
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 2.9, 8.4, -2.6);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(2.5, 5.6, 2.5), matCoat);
    thigh.position.y = -2.6;
    thigh.castShadow = true;
    hip.add(thigh);
    const shin = new THREE.Mesh(new THREE.BoxGeometry(1.9, 4.4, 1.9), matDark);
    shin.position.set(0, -6.2, 0.7);
    hip.add(shin);
    grp.add(hip);
    legs.push(hip);
  }

  grp.scale.setScalar(scale);
  return { grp, legs, jaw, mats };
}

export function createGatePortal(colorHex, scale = 1) {
  const col = new THREE.Color(colorHex || '#8B4AE0');
  const colLight = col.clone().lerp(new THREE.Color('#ffffff'), 0.55);
  const colDark = col.clone().lerp(new THREE.Color('#0a0512'), 0.55);
  const grp = new THREE.Group();
  const anim = { spin: [], parts: [], mats: [] };

  /* 地座：碎石圆台 + 邪能光晕 */
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(13, 15, 2.2, 8),
    new THREE.MeshLambertMaterial({ color: 0x3a3244 })
  );
  base.position.y = 1.1; base.castShadow = true;
  grp.add(base);
  const halo = new THREE.Mesh(
    new THREE.CircleGeometry(15, 22),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.30 })
  );
  halo.rotation.x = -Math.PI / 2; halo.position.y = 0.35;
  grp.add(halo);
  anim.mats.push({ m: halo.material, base: halo.material.opacity });

  /* 门框：两根歪斜石柱 + 顶部碎裂拱石（恶魔风格的锯齿感） */
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x453b55 });
  const rockMatDark = new THREE.MeshLambertMaterial({ color: 0x2e2738 });
  const pillar = (sx, rz) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.4, 22, 5), rockMat);
    p.position.set(sx, 12, 0);
    p.rotation.z = rz; p.castShadow = true;
    grp.add(p);
    const claw = new THREE.Mesh(new THREE.ConeGeometry(2.0, 5.5, 5), rockMatDark);
    claw.position.set(sx * 0.92, 24, 0.4); claw.rotation.z = rz * 1.6 + sx * 0.06;
    grp.add(claw);
  };
  pillar(-11, -0.06); pillar(11, 0.06);
  /* 3 块拱石，中间缺一块 → 裂口感，能量从缺口涌出 */
  for (const [tx, ty, tz, rot] of [[-7.5, 27.5, -1, -0.18], [7.5, 27.5, 1, 0.18], [0, 30.5, 0, 0.06]]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(8.5, 3.4, 4.2), rockMat);
    slab.position.set(tx, ty, tz); slab.rotation.z = rot; slab.rotation.y = rot * 2;
    slab.castShadow = true;
    grp.add(slab);
  }

  /* 漩涡门面：3 层双面圆盘，反向旋转 + 中央亮核 */
  const disc = (r, color, opacity) => {
    const m = new THREE.Mesh(
      new THREE.CircleGeometry(r, 24, 0, Math.PI * 1.72),  // 缺 50° 扇口 → 漩涡感
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false })
    );
    m.position.set(0, 14, 0);
    grp.add(m); anim.spin.push(m);
    anim.mats.push({ m: m.material, base: m.material.opacity });
    return m;
  };
  disc(10.5, colDark, 0.62);
  disc(8.5, col, 0.55);
  disc(5.2, colLight, 0.5);
  /* 门口能量环 */
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(10.8, 0.55, 8, 28),
    new THREE.MeshBasicMaterial({ color: colLight, transparent: true, opacity: 0.85 })
  );
  ring.position.set(0, 14, 0);
  grp.add(ring);
  anim.mats.push({ m: ring.material, base: ring.material.opacity });

  /* 上升邪能粒子：8 片小光羽从地座飘向拱顶，循环 */
  const partMat = new THREE.MeshBasicMaterial({ color: colLight, transparent: true, opacity: 0.8, depthWrite: false });
  anim.mats.push({ m: partMat, base: partMat.opacity });
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.2), partMat);
    const ang = (i / 8) * Math.PI * 2;
    const seed = i * 1.37;
    p.position.set(Math.cos(ang) * 7.5, 4 + (i % 4) * 6, Math.sin(ang) * 7.5);
    grp.add(p);
    anim.parts.push({ mesh: p, seed, ang });
  }

  grp.scale.setScalar(scale);
  return { grp, anim };
}

export function animateGatePortal(r, now, flicker = 1) {
  for (let i = 0; i < r.anim.spin.length; i++)
    r.anim.spin[i].rotation.z = (i % 2 ? -1 : 1) * now / (520 + i * 190);
  for (const pr of r.anim.parts) {
    const cyc = ((now / 1000) * 0.55 + pr.seed) % 1;
    pr.mesh.position.y = 3 + cyc * 26;
    pr.mesh.rotation.y = Math.PI / 2;
    pr.mesh.position.x = Math.cos(pr.ang + cyc * 2.2) * (7.5 - cyc * 3);
    pr.mesh.position.z = Math.sin(pr.ang + cyc * 2.2) * (7.5 - cyc * 3);
  }
  for (const m of r.anim.mats) m.m.opacity = m.base * flicker;
}

export function createTotemModel(kind, { color = '#6ddfc3', scale = 1 } = {}) {
  const grp = new THREE.Group();
  const floating = new THREE.Group();
  const light = new THREE.Color(color);
  const baseMaterial = new THREE.MeshLambertMaterial({ color: kind === 'fireele' ? '#42332d' : '#5a4630' });
  const crystal = new THREE.MeshLambertMaterial({ color: light, emissive: light, emissiveIntensity: 0.78 });
  const accent = new THREE.MeshLambertMaterial({ color: light.clone().multiplyScalar(0.58) });
  const fire = kind === 'fireele';
  const spring = kind === 'spring';
  const hands = [];
  const motes = [];

  function add(parent, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  if (fire) {
    const hot = new THREE.MeshBasicMaterial({ color: light.clone().lerp(new THREE.Color('#fff0ab'), 0.64) });
    add(floating, new THREE.IcosahedronGeometry(7.8, 0), crystal, 0, 0, 0).scale.set(1.05, 1.15, 0.78);
    add(floating, new THREE.OctahedronGeometry(4.1), hot, 0, 0, 4.2).scale.y = 1.48;
    add(floating, new THREE.IcosahedronGeometry(5.1, 0), accent, 0, 8, 1.2);
    add(floating, new THREE.ConeGeometry(5.5, 14, 5), crystal, 0, -8.6, 0).rotation.z = Math.PI + 0.27;
    for (const side of [-1, 1]) {
      add(floating, new THREE.ConeGeometry(2.4, 9.3, 5), crystal, side * 2.4, 12, -0.5).rotation.z = -side * 0.36;
      add(floating, new THREE.BoxGeometry(1.6, 0.77, 0.6), hot, side * 1.65, 8.7, 4.95).rotation.z = -side * 0.26;
      add(floating, new THREE.IcosahedronGeometry(3.8, 0), baseMaterial, side * 7.1, 2.4, 0.65).scale.set(1.25, 0.85, 1);
      const hand = add(floating, new THREE.IcosahedronGeometry(3.4, 0), crystal, side * 11.2, -2, 3.4);
      hand.scale.set(0.93, 1.17, 1.1);
      hands.push(hand);
    }
    for (let i = 0; i < 7; i++) motes.push(add(grp, new THREE.OctahedronGeometry(i % 2 ? 0.75 : 1.05), hot, 0, 0, 0));
  } else {
    const height = spring ? 13 : 19;
    const pole = add(grp, new THREE.CylinderGeometry(2.8, 4.2, height, 6), baseMaterial, 0, height / 2, 0);
    pole.castShadow = true;
    add(grp, new THREE.CylinderGeometry(5.6, 6.1, 2.8, 6), baseMaterial, 0, 1.4, 0);
    add(grp, new THREE.CylinderGeometry(spring ? 6.9 : 4.8, 3.0, 2.7, 6), accent, 0, height - 1.1, 0);
    add(floating, new THREE.OctahedronGeometry(spring ? 3.3 : 4.8), crystal, 0, 0, 0).scale.y = spring ? 1.45 : 1.62;
    for (let i = 0; i < 3; i++) {
      const angle = i * Math.PI * 2 / 3;
      const shard = add(floating, new THREE.OctahedronGeometry(1.4), crystal, Math.sin(angle) * 6.2, -1, Math.cos(angle) * 6.2);
      if (spring) shard.scale.set(0.68, 1.42, 0.68);
    }
    if (!spring) {
      const orbit = add(floating, new THREE.TorusGeometry(6.7, 0.42, 6, 24), crystal, 0, 0, 0);
      orbit.rotation.set(1.12, 0.58, 0.32);
    }
  }
  const ring = add(grp, new THREE.RingGeometry(fire ? 7.8 : 5.8, fire ? 12.5 : 9.4, 28),
    new THREE.MeshBasicMaterial({ color: light, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false }),
    0, 0.6, 0);
  ring.rotation.x = -Math.PI / 2;
  grp.add(floating);
  grp.scale.setScalar(scale);
  const height = fire ? 19 : spring ? 19 : 27;
  const animate = (now, lunge = 0) => {
    floating.position.y = height + Math.sin(now / 330) * (fire ? 1.8 : 0.85);
    floating.rotation.y = fire ? Math.sin(now / 480) * 0.16 : now / 1500;
    for (const hand of hands) {
      hand.position.z = 3.4 + 7 * lunge;
      hand.position.y = -2 + 2.5 * lunge;
    }
    for (const [index, mote] of motes.entries()) {
      const phase = (now / 610 + index / motes.length) % 1;
      const angle = now / 420 + index * 2.4;
      const radius = (1 - phase) * 8.5 + 2;
      mote.position.set(Math.sin(angle) * radius, 5 + phase * 29, Math.cos(angle) * radius);
      mote.scale.setScalar((1 - phase) * (0.9 + lunge));
    }
    if (fire) crystal.emissiveIntensity = 0.78 + lunge * 0.48;
    ring.material.opacity = 0.28 + Math.sin(now / 360) * 0.11;
  };
  animate(0);
  return { grp, animate };
}

export function disposeSummonModel({ grp }) {
  grp.removeFromParent();
  const resources = new Set();
  grp.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    if (object.material) resources.add(object.material);
  });
  for (const resource of resources) resource.dispose();
}
