/* 插旗决斗 · 独立小竞技场 3D 场景。
   WoW 决斗仪式感三件套：中央旗杆（插旗）、决斗大圈（出圈判负线，读秒时红脉冲）、
   圆形场地盘 + 环沿立柱。坐标约定对齐全仓：three.js (x, elevation, z=sim.y)。 */

import * as THREE from '../lib/three/three.module.min.js';
import {
  arenaCenter, arenaRadius, duelRing, groundHeight,
} from './duel-map.js';

const material = color => new THREE.MeshLambertMaterial({ color });

function mesh(root, geometry, mat, x, y, z) {
  const object = new THREE.Mesh(geometry, mat);
  object.position.set(x, y, z);
  root.add(object);
  return object;
}

/* 环沿立柱：决斗竞技场的仪式感（6 根，圈上均布） */
function buildPillars(root) {
  const g = new THREE.Group();
  const geo = new THREE.CylinderGeometry(7, 9, 56, 8);
  const capGeo = new THREE.SphereGeometry(6, 8, 6);
  const flame = new THREE.SphereGeometry(3.4, 8, 6);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = arenaCenter.x + Math.cos(ang) * (arenaRadius - 6);
    const z = arenaCenter.y + Math.sin(ang) * (arenaRadius - 6);
    mesh(g, geo, material(0x8a7f6d), x, groundHeight + 28, z);
    mesh(g, capGeo, material(0xa89a82), x, groundHeight + 58, z);
    mesh(g, flame, new THREE.MeshBasicMaterial({ color: 0xffa54a }), x, groundHeight + 64, z);
  }
  root.add(g);
}

/* 中央插旗：旗杆 + 金边战旗（WoW /duel 旗子） */
function buildFlag(root) {
  const g = new THREE.Group();
  const pole = mesh(g, new THREE.CylinderGeometry(1.6, 2.2, 66, 8),
    material(0x5a4633), arenaCenter.x, groundHeight + 33, arenaCenter.y);
  pole.name = 'duel-pole';
  /* 战旗：两面的双面平面，风感靠 update 摆动 */
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 80;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#7d1f2e';
  ctx.fillRect(0, 0, 128, 80);
  ctx.strokeStyle = '#e8c35a';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 118, 70);
  ctx.fillStyle = '#e8c35a';
  ctx.font = 'bold 34px serif';
  ctx.textAlign = 'center';
  ctx.fillText('决斗', 64, 52);
  const texture = new THREE.CanvasTexture(canvas);
  const mat = new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide });
  const bannerGeo = new THREE.PlaneGeometry(34, 20, 6, 3);
  const banner = new THREE.Mesh(bannerGeo, mat);
  banner.position.set(arenaCenter.x + 17, groundHeight + 54, arenaCenter.y);
  g.add(banner);
  root.add(g);
  return { banner };
}

export function mountDuelScene(view, root) {
  const g = new THREE.Group();
  g.name = 'duel-landscape';
  root.add(g);

  /* 地面：场外深色基座方板 + 场内圆形石盘 */
  const apron = mesh(g, new THREE.BoxGeometry(560, 4, 560),
    material(0x1c231b), 280, groundHeight - 4, 280);
  apron.position.y = groundHeight - 4;
  const disc = mesh(g, new THREE.CircleGeometry(arenaRadius + 14, 48),
    material(0x6f6353), arenaCenter.x, groundHeight, arenaCenter.y);
  disc.rotation.x = -Math.PI / 2;

  /* 内圈地纹：决斗圈内略浅，出圈判负线一目了然 */
  const inner = mesh(g, new THREE.CircleGeometry(duelRing, 40),
    material(0x7c7160), arenaCenter.x, groundHeight + 0.4, arenaCenter.y);
  inner.rotation.x = -Math.PI / 2;

  /* 碗沿矮墙 */
  const rim = mesh(g, new THREE.TorusGeometry(arenaRadius + 8, 5, 8, 48),
    material(0x8a7f6d), arenaCenter.x, groundHeight + 5, arenaCenter.y);
  rim.rotation.x = Math.PI / 2;

  /* 决斗大圈：判负线。读秒时向红色脉冲（update 里改） */
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xe8c35a });
  const ring = mesh(g, new THREE.TorusGeometry(duelRing, 1.6, 6, 72),
    ringMat, arenaCenter.x, groundHeight + 1.2, arenaCenter.y);
  ring.rotation.x = Math.PI / 2;

  buildPillars(g);
  const { banner } = buildFlag(g);

  /* 出圈警示弧：某方在读秒时，其所在半场亮红（p=西半 / e=东半） */
  const warnMat = new THREE.MeshBasicMaterial({ color: 0xd8453a, transparent: true, opacity: 0 });
  const warnArc = mesh(g, new THREE.RingGeometry(duelRing - 3, duelRing + 3, 72, 1, 0, Math.PI),
    warnMat, arenaCenter.x, groundHeight + 1.6, arenaCenter.y);
  warnArc.rotation.x = -Math.PI / 2;

  function update(sim) {
    if (!sim) return;
    /* 读秒脉冲：读得越久越急促 */
    const t = Math.max(sim.ringT?.p || 0, sim.ringT?.e || 0);
    if (t > 0) {
      const pulse = 0.45 + 0.55 * Math.abs(Math.sin(sim.t * (2 + t * 1.6)));
      ringMat.color.setHex(0xd8453a);
      warnMat.opacity = pulse * 0.8;
      warnArc.rotation.z = sim.ringT.p >= sim.ringT.e ? Math.PI / 2 : -Math.PI / 2;
    } else {
      ringMat.color.setHex(0xe8c35a);
      warnMat.opacity = 0;
    }
    /* 战旗风感 */
    banner.rotation.y = Math.sin(sim.t * 1.8) * 0.18;
  }

  function reset() {
    ringMat.color.setHex(0xe8c35a);
    warnMat.opacity = 0;
    banner.rotation.y = 0;
  }

  return { update, reset };
}
