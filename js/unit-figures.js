import * as THREE from '../lib/three/three.module.min.js';
import { projectileColors, spellSchool } from './combat-fx.js';
import { drawMoonkin, drawQuadruped, drawTree, formAppearance, formHeight, modelScale, riderLift, unitForm, unitModelHeight } from './unit-forms.js';
import { meleeLoadout, strikeMotion } from './melee-loadouts.js';
import { BipedPose, drawBiped, isWearableForm } from './unit-biped.js';
import { hasDetailedEquipment } from './unit-wearables.js';
import { hasSpecFormGear } from './spec-form-armor.js';
import { EquipmentDetail } from './equipment-detail.js';
import { companionLunge } from './summon-models.js';

import { modelOverride, skillModelAppearance } from './visual-config.js';

const HUNTERS = new Set(['hunter', 'markhunter', 'survhunter', 'bmhunter']);
const TEAM = { p: 0x73c3f5, e: 0xf08361 };
// Per-unit capacity includes detailed armor, a mount, and dragon claws.
const MAX_PARTS = {
  block: 56, head: 56, shield: 2, taper: 24, panel: 60, blade: 32,
  gearPlate: 28, gearArc: 26, gearRing: 24, gearEdge: 30, gearHook: 12, gearHookLeft: 8, gearKite: 20, gearPennon: 12, ring: 1,
};
const BODY_SHAPES = Object.keys(MAX_PARTS).filter(shape => shape !== 'ring');
const EYE_HEIGHT = {
  humanoid: 27.1, robe: 27.1, dracthyr: 28.2, bear: 15.8,
  cat: 13, wolf: 14.4, moonkin: 28.4, tree: 27.9, demon: 27.1,
};
const STEED_COATS = {
  p: { coat: 0x926749, mane: 0x4a3028, muzzle: 0xc69a70, metal: 0xe9b54d },
  e: { coat: 0x60535b, mane: 0x30282e, muzzle: 0x997d7c, metal: 0xd49e83 },
};
const HOOK_PROFILE = [[-0.34, -0.5], [0.31, -0.46], [0.49, -0.17], [0.45, 0.16], [0.23, 0.38], [-0.38, 0.5],
  [-0.15, 0.34], [0.09, 0.14], [0.14, -0.07], [0.02, -0.24], [-0.4, -0.37]];
function handGlowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 glowUv;
      varying vec3 glowColor;
      void main() {
        glowUv = uv;
        glowColor = instanceColor;
        vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        center.xy += position.xy * length(instanceMatrix[0].xyz);
        gl_Position = projectionMatrix * center;
      }`,
    fragmentShader: `
      varying vec2 glowUv;
      varying vec3 glowColor;
      void main() {
        float halo = max(0.0, 1.0 - length(glowUv - 0.5) * 2.0);
        float core = smoothstep(0.52, 0.96, halo);
        gl_FragColor = vec4(glowColor * (1.12 + core), halo * halo * 0.94);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function spellReleaseMotion(unit, time) {
  const start = unit.spellPoseAt ?? unit.spellPoseUntil - 0.30;
  const progress = THREE.MathUtils.clamp((time - start) / (unit.spellPoseUntil - start), 0, 1);
  const falling = 1 - THREE.MathUtils.smoothstep(progress, 0.32, 1);
  return {
    lift: THREE.MathUtils.smoothstep(progress, 0, 0.30) * falling,
    charge: unit.spellPoseFromCast ? 1 - THREE.MathUtils.smoothstep(progress, 0, 0.78) : 0,
    fade: falling,
  };
}

function castingHandGlow(unit, time, release) {
  const skill = unit.castSkill;
  const school = spellSchool({ school: unit.castKind
    ? skill?.handGlowSchool || skill?.fxSchool || skill?.style || unit.castStyle || (unit.castKind === 'heal' ? 'holy' : 'arcane')
    : unit.handGlowSchool || 'arcane' });
  const charge = unit.castKind && unit.castDur > 0
    ? 1 - THREE.MathUtils.clamp((unit.castT - time) / unit.castDur, 0, 1) : 0;
  const fade = release?.fade ?? 1;
  const flash = release ? release.lift * 0.46 + fade * 0.14 : 0;
  const pulse = Math.sin(time * 17 + (unit.id || 0)) * 0.09;
  return {
    color: projectileColors[school] ?? projectileColors.arcane,
    size: (7.4 + charge * 2.0 + pulse * 5 + flash * 2.4) * (0.65 + 0.35 * fade),
    strength: (0.95 + charge * 0.26 + pulse + flash) * fade * (unit.stealth ? 0.5 : 1),
  };
}

function extrudedPart(points, bevel = 0) {
  const outline = new THREE.Shape();
  outline.moveTo(...points[0]);
  for (const point of points.slice(1)) outline.lineTo(...point);
  outline.closePath();
  const geometry = new THREE.ExtrudeGeometry(outline, {
    depth: 1, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  });
  return geometry.translate(0, 0, -0.5).scale(1, 1, 1 / (1 + bevel * 2));
}

function makeHealthBar() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 10;
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(40, 6, 1);
  sprite.renderOrder = 10;
  sprite.visible = false;
  return { sprite, texture, context: canvas.getContext('2d'), lastFill: -1 };
}

function updateHealthBar(bar, unit, floor, height, enemyHud = false) {
  bar.sprite.visible = !unit.dead && (enemyHud || unit.hp < unit.maxHp - 0.5);
  if (!bar.sprite.visible) return;
  bar.sprite.position.set(unit.x, floor + height + 7, unit.y);
  bar.sprite.material.depthTest = enemyHud;
  const color = enemyHud ? '#e56752' : unit.side === 'e' ? '#d06a4c' : '#66b0e6';
  const fill = Math.round(62 * THREE.MathUtils.clamp(unit.hp / unit.maxHp, 0, 1));
  if (fill === bar.lastFill && color === bar.lastColor) return;
  bar.lastFill = fill;
  bar.lastColor = color;
  const ctx = bar.context;
  ctx.clearRect(0, 0, 64, 10);
  ctx.fillStyle = 'rgba(0,0,0,.70)';
  ctx.fillRect(0, 0, 64, 10);
  ctx.fillStyle = color;
  ctx.fillRect(1, 1, fill, 8);
  bar.texture.needsUpdate = true;
}

/* 开旗进度条：每个正在读条的人头顶一条，颜色用他自己的阵营色。
   和白字血条分开画（血条 +7，这条 +13），同时出现也不打架。 */
function makeCapBar() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 8;
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(30, 4.2, 1);
  sprite.renderOrder = 11;
  sprite.visible = false;
  return { sprite, texture, context: canvas.getContext('2d'), lastFill: -1, lastSide: '' };
}

function updateCapBar(bar, unit, floor, height) {
  const active = !unit.dead && !!unit.capNode && unit.capNeed > 0;
  bar.sprite.visible = active;
  if (!active) return;
  bar.sprite.position.set(unit.x, floor + height + 13, unit.y);
  const fill = Math.round(62 * THREE.MathUtils.clamp(unit.capT / unit.capNeed, 0, 1));
  const side = unit.side;
  if (fill === bar.lastFill && side === bar.lastSide) return;
  bar.lastFill = fill;
  bar.lastSide = side;
  const ctx = bar.context;
  ctx.clearRect(0, 0, 64, 8);
  ctx.fillStyle = 'rgba(0,0,0,.74)';
  ctx.fillRect(0, 0, 64, 8);
  ctx.fillStyle = side === 'p' ? '#5b9bd8' : '#c4553c';
  ctx.fillRect(1, 1, fill, 6);
  bar.texture.needsUpdate = true;
}

/* 专精资源条（怒气/集中值/真气/漩涡/符文…）：贴在血条下沿的细条。
   2D 时代有，3D 迁移时漏了 —— 按 2D 的画法还原：攒过半亮色、
   不足半暗色，颜色用各专精自己的资源色。 */
function makeResBar() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 6;
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(36, 3.6, 1);
  sprite.renderOrder = 10;
  sprite.visible = false;
  return { sprite, texture, context: canvas.getContext('2d'), lastFill: -1, lastColor: '' };
}

function updateResBar(bar, unit, floor, height) {
  const res = CLASSES[unit.cls]?.skills?.resource;
  const active = !unit.dead && res && unit.rageMax > 0;
  bar.sprite.visible = !!active;
  if (!active) return;
  bar.sprite.position.set(unit.x, floor + height + 2.6, unit.y);
  const frac = unit.rage / unit.rageMax;
  const fill = Math.round(62 * THREE.MathUtils.clamp(frac, 0, 1));
  const full = unit.rage >= unit.rageMax;
  const flash = typeof Sim !== 'undefined' && Sim.t < (unit.essenceFlashT || 0);
  /* 满仓末端高亮闪烁；迸发瞬间整条闪光 */
  const pulse = full ? 0.72 + 0.28 * Math.abs(Math.sin((typeof Sim !== 'undefined' ? Sim.t : 0) * 9)) : 1;
  const key = fill + '|' + (flash ? 1 : 0) + '|' + Math.round(pulse * 10);
  if (key === bar.lastKey && res.color === bar.lastColor) return;
  bar.lastKey = key;
  bar.lastColor = res.color;
  const ctx = bar.context;
  ctx.clearRect(0, 0, 64, 6);
  ctx.fillStyle = 'rgba(0,0,0,.62)';
  ctx.fillRect(0, 0, 64, 6);
  if (res.color2) {
    const grad = ctx.createLinearGradient(0, 0, 64, 0);
    grad.addColorStop(0, res.color);
    grad.addColorStop(1, res.color2);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = res.color || '#ef5a42';
  }
  ctx.globalAlpha = frac >= 0.5 ? pulse : 0.5;
  ctx.fillRect(1, 1, fill, 4);
  ctx.globalAlpha = 1;
  if (flash) { ctx.globalAlpha = 0.55; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 64, 6); ctx.globalAlpha = 1; }
  bar.texture.needsUpdate = true;
}

/* 蓄力进度条（触发式）：只对正在蓄力（charge/chargeHeal）的人显示。
   三段颜色对应低/中/满三档（0.5s / 1.0s 两个刻度），满蓄段高亮发光；
   大招窗口内直接填满并显示【满蓄力】；被打断时红闪 0.5 秒再消失。 */
function makeChargeBar() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 12;
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(30, 5.6, 1);
  sprite.renderOrder = 12;
  sprite.visible = false;
  return { sprite, texture, context: canvas.getContext('2d'), lastKey: '' };
}

function updateChargeBar(bar, unit, floor, height) {
  const s = unit.castSkill;
  const active = !unit.dead && unit.castKind && s && (s.charge || s.chargeHeal);
  bar.sprite.visible = !!active;
  if (!active) return;
  bar.sprite.position.set(unit.x, floor + height + 17, unit.y);
  const simT = typeof Sim !== 'undefined' ? Sim.t : 0;
  const tier = Math.min(3, Math.max(1, unit.chargeTier || 1));
  const burstOn = simT < (unit.burstT || 0);
  const broken = simT < (unit.chargeBreakT || 0);
  const prog = burstOn ? 1 : Math.max(0, Math.min(1, 1 - (unit.castT - simT) / (unit.castDur || 1.5)));
  const key = Math.round(prog * 24) + '|' + tier + '|' + (burstOn ? 1 : 0) + '|' + (broken ? 1 : 0);
  if (key === bar.lastKey) return;
  bar.lastKey = key;
  const ctx = bar.context;
  ctx.clearRect(0, 0, 64, 12);
  ctx.fillStyle = 'rgba(0,0,0,.74)';
  ctx.fillRect(0, 0, 64, 12);
  const fire = unit.castStyle === 'fire';
  const cols = broken ? ['#ff5544', '#ff5544', '#ff5544']
    : ['#9adfca', fire ? '#ffb35c' : '#67E8C8', fire ? '#ff7a3c' : '#aef2c9'];
  for (let i = 0; i < 3; i++) {
    const segFull = burstOn || prog >= (i + 1) / 3;
    ctx.globalAlpha = i === 2 ? (burstOn || segFull ? 1 : 0.35) : (segFull ? (i === 0 ? 0.55 : 0.85) : 0.3);
    ctx.fillStyle = cols[i];
    if (segFull) ctx.fillRect(2 + i * 20, 2, 19, 8);
    else if (prog > i / 3) ctx.fillRect(2 + i * 20, 2, Math.max(1, Math.round((prog - i / 3) * 60)), 8);
  }
  ctx.globalAlpha = 1;
  /* 0.5s / 1.0s 两个档位刻度 */
  ctx.fillStyle = 'rgba(255,255,255,.5)';
  ctx.fillRect(21, 2, 1, 8);
  ctx.fillRect(41, 2, 1, 8);
  if (broken) { ctx.globalAlpha = 0.45; ctx.fillStyle = '#ff5544'; ctx.fillRect(0, 0, 64, 12); ctx.globalAlpha = 1; }
  if (burstOn) {
    ctx.fillStyle = '#ffe98a';
    ctx.font = 'bold 9px ui-monospace,monospace';
    ctx.textAlign = 'center';
    ctx.fillText('满蓄力', 32, 10);
  }
  bar.texture.needsUpdate = true;
}

/* 范围圈：治疗职业的治疗射程圈（绿，读条治疗时加亮）+ 远程的攻击射程圈
   （淡，常驻）。2D 的 drawHealRange 迁移时漏了，这里按同样的视觉语言还原。
   几何按单位懒创建：半径恒定，建一次就够。 */
function makeRangeRing(radius, color, opacity) {
  const r = Math.max(10, radius);
  const geometry = new THREE.RingGeometry(r - 1.6, r, 56).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 12;
  mesh.visible = false;
  return { mesh, geometry, material, radius: r };
}

function poseState(unit, time) {
  return {
    x: unit.x, z: unit.y, time, yaw: unit.side === 'p' ? 0.9 : 0.9 - Math.PI,
    stride: 0, gait: 0, revivedAt: -Infinity, wasDead: unit.dead,
  };
}

const BOW = { grip: 'bow' };
const STAFF = { grip: 'staff' };
const UNARMED = { grip: 'fists' };

export function defaultEquipment(unit, form) {
  if (form === 'dracthyr') return UNARMED;
  const loadout = meleeLoadout(unit);
  if (loadout.grip === 'twoHanded') return loadout;
  if (unit.role === 'ranged' || form === 'robe') return HUNTERS.has(unit.cls) ? BOW : STAFF;
  return loadout;
}

export class UnitFigures {
  constructor(scene, capacity, { modelFor = modelOverride, equipmentFor, summonFor, showIndicators = true, forceEquipmentDetail = false } = {}) {
    this.modelFor = modelFor;
    this.equipmentFor = equipmentFor;
    this.summonFor = summonFor ?? ((cls, id) => skillModelAppearance('summon-models', cls, id));
    this.forceEquipmentDetail = forceEquipmentDetail;
    this.gearDetail = new EquipmentDetail();
    this.showIndicators = showIndicators;
    this.scene = scene;
    this.views = new Map();
    this.geometries = {
      block: new THREE.BoxGeometry(1, 1, 1),
      head: new THREE.IcosahedronGeometry(1, 0),
      shield: new THREE.CylinderGeometry(1, 1, 1, 6),
      taper: new THREE.CylinderGeometry(0.51, 1, 1, 6),
      panel: extrudedPart([[-0.30, 0.5], [0.30, 0.5], [0.46, 0.28], [0.50, -0.32],
        [0.35, -0.5], [-0.35, -0.5], [-0.50, -0.32], [-0.46, 0.28]]),
      blade: extrudedPart([[0, 0.5], [0.50, 0.16], [0.44, -0.33], [0.26, -0.5],
        [-0.26, -0.5], [-0.44, -0.33], [-0.50, 0.16]]),
      gearPlate: extrudedPart([[-0.27, 0.45], [0.27, 0.45], [0.45, 0.25], [0.45, -0.23],
        [0.27, -0.45], [-0.27, -0.45], [-0.45, -0.23], [-0.45, 0.25]], 0.05),
      gearArc: extrudedPart([[-0.5, -0.39], [-0.47, 0.1], [-0.32, 0.37], [0, 0.5], [0.32, 0.37],
        [0.47, 0.1], [0.5, -0.39], [0.26, -0.5], [0.22, -0.04], [0, 0.13], [-0.22, -0.04], [-0.26, -0.5]]),
      gearRing: new THREE.TorusGeometry(0.38, 0.12, 4, 12).scale(1, 1, 4.16),
      gearEdge: extrudedPart([[-0.36, -0.48], [0.36, -0.48], [0.46, -0.27], [0.38, 0.23], [0, 0.48],
        [-0.38, 0.23], [-0.46, -0.27]], 0.025),
      gearHook: extrudedPart(HOOK_PROFILE, 0.025),
      gearHookLeft: extrudedPart(HOOK_PROFILE.map(([x, y]) => [-x, y]), 0.025),
      gearKite: extrudedPart([[-0.34, 0.46], [0.34, 0.46], [0.47, 0.24], [0.37, -0.17], [0.09, -0.46],
        [-0.09, -0.46], [-0.37, -0.17], [-0.47, 0.24]], 0.035),
      gearPennon: extrudedPart([[-0.45, 0.5], [0.45, 0.5], [0.5, -0.22], [0.39, -0.43], [0.17, -0.39],
        [0, -0.5], [-0.24, -0.48], [-0.46, -0.33], [-0.5, 0.14]]),
      ring: new THREE.RingGeometry(8.8, 10.1, 24).rotateX(-Math.PI / 2),
      handGlow: new THREE.PlaneGeometry(1, 1),
    };
    this.opaqueMaterial = new THREE.MeshLambertMaterial();
    this.stealthMaterial = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.42, depthWrite: false });
    this.spiritMaterial = new THREE.MeshLambertMaterial({
      transparent: true, opacity: 0.64, depthWrite: false, emissive: 0x1f7899, emissiveIntensity: 0.45,
    });
    this.ringMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.88, depthWrite: false });
    this.handGlowMaterial = handGlowMaterial();
    this.root = new THREE.Object3D();
    this.pivot = new THREE.Object3D();
    this.part = new THREE.Object3D();
    this.biped = new BipedPose();
    this.matrix = new THREE.Matrix4();
    this.color = new THREE.Color();
    this.white = new THREE.Color(0xffffff);
    this.configureBatches(capacity);
  }

  configureBatches(capacity) {
    for (const mesh of this.meshes || []) {
      this.scene.remove(mesh);
      mesh.dispose();
    }
    this.meshes = [];
    this.capacity = capacity;
    const add = (shape, material, label, partsPerUnit = MAX_PARTS[shape]) => {
      const mesh = new THREE.InstancedMesh(this.geometries[shape], material, capacity * partsPerUnit);
      mesh.name = `unit-figure-${label}-${shape}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = material === this.opaqueMaterial;
      mesh.receiveShadow = shape !== 'ring';
      this.meshes.push(mesh);
      this.scene.add(mesh);
      return mesh;
    };
    const solid = {}, stealth = {}, spirit = {};
    for (const shape of BODY_SHAPES) {
      solid[shape] = add(shape, this.opaqueMaterial, 'solid');
      stealth[shape] = add(shape, this.stealthMaterial, 'stealth');
      if (shape === 'block' || shape === 'head' || shape === 'taper') spirit[shape] = add(shape, this.spiritMaterial, 'spirit');
    }
    this.solid = solid;
    this.stealth = stealth;
    this.spirit = spirit;
    this.rings = add('ring', this.ringMaterial, 'team');
    this.handGlows = add('handGlow', this.handGlowMaterial, 'spell', 2);
    this.handGlows.receiveShadow = false;
  }

  append(mesh, matrix, color) {
    const index = mesh.count++;
    mesh.setMatrixAt(index, matrix);
    mesh.setColorAt(index, color);
  }

  drawPart(batch, parent, shape, tint, x, y, z, w, h, d, rx = 0, rz = 0) {
    this.part.position.set(x, y, z);
    this.part.scale.set(w, h, d);
    this.part.rotation.set(rx, 0, rz);
    this.part.updateMatrix();
    this.matrix.multiplyMatrices(parent, this.part.matrix);
    this.color.set(tint).lerp(this.white, this.hitFlash).multiplyScalar(this.shade);
    this.append(batch[shape], this.matrix, this.color);
  }

  drawHandGlow(parent, glow, x, y, z) {
    this.part.position.set(x, y, z);
    this.part.rotation.set(0, 0, 0);
    this.part.scale.setScalar(glow.size);
    this.part.updateMatrix();
    this.matrix.multiplyMatrices(parent, this.part.matrix);
    this.color.set(glow.color).multiplyScalar(glow.strength);
    this.append(this.handGlows, this.matrix, this.color);
  }

  setPivot(x, y, z, swing, spread = 0, turn = 0) {
    this.pivot.position.set(x, y, z);
    this.pivot.rotation.set(swing, turn, spread);
    this.pivot.scale.setScalar(1);
    this.pivot.updateMatrix();
    this.pivot.matrixWorld.multiplyMatrices(this.root.matrix, this.pivot.matrix);
    return this.pivot.matrixWorld;
  }

  updatePose(unit, state, time) {
    const elapsed = Math.max(0, time - state.time);
    const dx = unit.x - state.x, dz = unit.y - state.z;
    const distance = Math.hypot(dx, dz);
    const reviving = state.wasDead && !unit.dead;
    if (reviving) {
      state.revivedAt = time;
      state.gait = state.stride = 0;
    }
    const target = unit.castTgt || unit.castFriends?.find(friend => friend !== unit && !friend.dead) || unit.tgt;
    const aim = target && !target.dead && (unit.kiting || unit.castKind || unit.state === 'fight');
    const move = !unit.dead && !reviving && distance >= 0.12 && distance < 40;
    if (!unit.dead) {
      const tx = aim ? target.x - unit.x : dx, tz = aim ? target.y - unit.y : dz;
      if (unit.manualYaw !== undefined) {
        state.yaw = unit.manualYaw;
      } else if ((aim || move) && tx * tx + tz * tz > 0.01) {
        const difference = Math.atan2(tx, tz) - state.yaw;
        state.yaw += Math.atan2(Math.sin(difference), Math.cos(difference)) * Math.min(1, elapsed * 18);
      }
      if (move) {
        const forward = dx * Math.sin(state.yaw) + dz * Math.cos(state.yaw);
        state.stride += distance * (forward < 0 ? -0.27 : 0.27);
      }
      state.gait = THREE.MathUtils.lerp(state.gait, move ? 1 : 0, Math.min(1, elapsed * 16));
    }
    Object.assign(state, {
      x: unit.x, z: unit.y, time, wasDead: unit.dead,
    });
  }

  drawUnit(unit, state, time, floor, appearance, outfit, chase, detailed = this.forceEquipmentDetail) {
    this.equipmentDetail = detailed;
    if (unit.dead && unit.deadT >= 1.6) return;
    const team = TEAM[unit.side];
    const form = state.form;
    const batch = unit.illusion || unit.stealth && !unit.dead ? this.stealth : form === 'wolf' ? this.spirit : this.solid;
    const fall = unit.dead ? THREE.MathUtils.smoothstep(unit.deadT, 0, 0.38) : 0;
    const revive = THREE.MathUtils.smoothstep(time - state.revivedAt, 0, 0.22);
    const stride = unit.dead ? 0 : Math.sin(state.stride) * state.gait;
    const mounted = unit.mounted && !unit.dead;
    const mounting = !unit.dead && unit.mountCastUntil > time;
    const canShowCast = !unit.dead && !mounted && !mounting;
    const casting = canShowCast && Boolean(unit.castKind);
    const release = canShowCast && !casting && unit.spellPoseUntil > time ? spellReleaseMotion(unit, time) : null;
    const handGlow = casting || release ? castingHandGlow(unit, time, release) : null;
    /* 坐姿吃喝：state='food' 时强制原地坐姿 —— 禁止站立进食，
       并绑定轻微休闲动画（呼吸起伏），杜绝僵硬静止。
       任何战斗/位移/开旗都会让 unit.state 变掉，姿态下一帧自动切走。 */
    const eating = !unit.dead && unit.state === 'food';
    const loadout = (isWearableForm(form) && (outfit?.weaponLoadout || appearance?.equipment)) || defaultEquipment(unit, form);
    const color = appearance?.color;
    const strike = unit.dead || casting || release || mounting || mounted || eating ? null : unit.weaponStrike;
    const motion = strikeMotion(strike, time, loadout.grip);
    this.hitFlash = !unit.dead && unit.hitFlash > 0 ? 0.63 : 0;
    this.shade = unit.dead ? 1 - fall * 0.52 : 1;
    this.root.position.set(unit.x, floor + fall * 3.6, unit.y);
    const yaw = unit.manualYaw ?? (motion.force > 0 ? strike.yaw : state.yaw);
    this.root.rotation.set(-fall * Math.PI / 2, yaw, -0.15 * motion.sweep, 'YXZ');
    if (eating) {
      /* 重心下坐 + 轻微呼吸起伏；人形坐得深（腿折向前），异形浅坐趴歇 */
      const breathe = Math.sin(time * 2.1 + unit.id * 1.7) * 0.45;
      const sitDepth = form === 'bear' || form === 'cat' || form === 'wolf'
        || form === 'moonkin' || form === 'dracthyr' || form === 'tree' ? 3.2 : 7.4;
      this.root.position.y -= sitDepth - breathe * 0.4;
      this.root.rotation.set(-0.14, yaw, 0, 'YXZ');
    }
    const scale = modelScale(form, appearance);
    if (mounted) {
      const bounce = Math.cos(state.stride * 2) * state.gait * 1.15;
      this.root.position.y += bounce;
      this.root.scale.setScalar(1);
      this.root.updateMatrix();
      this.drawMount(batch, unit.side, team, state.stride, state.gait);
      this.root.position.y += riderLift(form, appearance);
    }
    const rise = 0.72 + 0.28 * revive;
    this.root.scale.set(scale, scale * rise, scale);
    this.root.updateMatrix();
    switch (form) {
      case 'bear':
      case 'cat':
      case 'wolf':
        drawQuadruped(this, batch, form, stride, team, motion.force, color, outfit, handGlow, release);
        break;
      case 'moonkin': {
        const duration = CLASSES.bdruid.skills.burst.burstT;
        const flare = !unit.dead && unit.burstT - time > duration - 0.85;
        drawMoonkin(this, batch, stride, casting, team, flare, time, color, outfit, handGlow, release);
        break;
      }
      case 'tree':
        drawTree(this, batch, stride, casting, team, color, outfit, handGlow, release);
        break;
      default:
        drawBiped(this, batch, unit, form, mounted ? 0 : stride, casting, loadout, motion, team,
          color, form === 'demon' ? undefined : outfit, mounted, eating ? time : 0, mounting, handGlow, release);
    }
    if (chase) {
      const top = this.root.position.y + formHeight(form, appearance) * rise;
      return { x: unit.x, y: this.root.position.y + EYE_HEIGHT[form] * this.root.scale.y, z: unit.y,
        yaw, height: top - floor, top };
    }
  }

  drawMount(batch, side, team, phase, gait) {
    const { coat, mane, muzzle, metal } = STEED_COATS[side];
    const body = this.root.matrix;
    this.drawPart(batch, body, 'head', coat, 0, 15.2, -1, 6.8, 6.2, 14.5);
    this.drawPart(batch, body, 'head', coat, 0, 17.8, 8.7, 5.0, 6.6, 6.2);
    this.drawPart(batch, body, 'head', coat, 0, 22.0, 11.4, 3.65, 7.25, 4.45, 0.43);
    this.drawPart(batch, body, 'head', mane, 0, 23, 8.9, 2.65, 7.1, 3.25, 0.54);
    this.drawPart(batch, body, 'head', coat, 0, 27, 15.2, 3.65, 4.1, 5.4, -0.55);
    this.drawPart(batch, body, 'head', muzzle, 0, 24.5, 19.1, 3.0, 2.45, 3.4);
    this.drawPart(batch, body, 'block', team, 0, 20.1, -3, 11.1, 1.5, 11);
    this.drawPart(batch, body, 'block', mane, 0, 21.8, -3, 7.8, 2, 8.2);
    this.drawPart(batch, body, 'head', mane, 0, 13.3, -15.4, 1.9, 6.0, 2.35, 0.66, Math.sin(phase) * gait * 0.32);
    for (const flank of [-1, 1]) {
      this.drawPart(batch, body, 'taper', mane, flank * 1.95, 31, 13.2, 1.12, 4.1, 1.45, -0.18, -flank * 0.24);
      this.drawPart(batch, body, 'block', 0x241a18, flank * 3.3, 27.9, 17.2, 0.58, 0.95, 1.25);
      this.drawPart(batch, body, 'block', mane, flank * 3.1, 25.7, 17.1, 0.55, 0.85, 7.2, -0.54);
      this.drawPart(batch, body, 'block', team, flank * 5.6, 16.7, -3.7, 0.8, 5.8, 10.3, 0, flank * 0.18);
      this.drawPart(batch, body, 'head', metal, flank * 5.95, 17.2, -3.65, 0.6, 1.3, 1.3);
      for (const end of [-1, 1]) {
        const swing = Math.sin(phase * 0.84 + flank * 1.2 + end * 1.9) * gait;
        const leg = this.setPivot(flank * 4.05, 13.4, end * 8.5, swing * 0.67);
        this.drawPart(batch, leg, 'taper', coat, 0, -3.3, 0, 3.5, 7, 3.3, 0, Math.PI);
        this.drawPart(batch, leg, 'block', mane, 0, -9.2, -0.35 + swing * 0.7, 1.9, 6.0, 2.1, -swing * 0.24);
        this.drawPart(batch, leg, 'block', 0x28232a, 0, -12.2, 0.45, 2.9, 2.1, 3.4);
      }
    }
  }

  drawTeamRing(unit, floor, team, elevationAt) {
    const xSlope = (elevationAt(unit.x + 4, unit.y, unit) - elevationAt(unit.x - 4, unit.y, unit)) / 8;
    const zSlope = (elevationAt(unit.x, unit.y + 4, unit) - elevationAt(unit.x, unit.y - 4, unit)) / 8;
    this.part.position.set(unit.x, floor + 0.8, unit.y);
    this.part.scale.set(1, 1, 1);
    this.part.rotation.set(Math.atan(THREE.MathUtils.clamp(-zSlope, -0.65, 0.65)), 0,
      Math.atan(THREE.MathUtils.clamp(xSlope, -0.65, 0.65)));
    this.part.updateMatrix();
    this.color.set(team).multiplyScalar(unit.stealth ? 0.5 : 1);
    this.append(this.rings, this.part.matrix, this.color);
  }

  /* 范围圈逐帧：治疗圈 + 远程攻击圈，懒创建、跟着单位贴地。 */
  updateRangeRings(view, unit, floor, time) {
    const cls = CLASSES[unit.cls] || CLASSES.warrior;
    const heal = cls.skills && cls.skills.heal;
    /* 治疗射程圈：官方 40 码；正在读条治疗时加亮闪烁 */
    if (heal && !view.healRing) {
      view.healRing = makeRangeRing(heal.range || HEAL_RANGE, 0x8fe4a6, 0.10);
      this.scene.add(view.healRing.mesh);
    }
    if (view.healRing) {
      const casting = !unit.dead && unit.castKind === 'heal';
      view.healRing.mesh.visible = !unit.dead;
      if (!unit.dead) {
        view.healRing.mesh.position.set(unit.x, floor + 0.9, unit.y);
        view.healRing.material.opacity = casting ? 0.30 + Math.sin(time / 200) * 0.08 : 0.10;
      }
    }
    /* 远程攻击射程圈：淡白常驻，让「够不够得着」一眼可见 */
    if (unit.role === 'ranged' && !view.atkRing) {
      view.atkRing = makeRangeRing(unit.range, 0xf0e6c8, 0.085);
      this.scene.add(view.atkRing.mesh);
    }
    if (view.atkRing) {
      view.atkRing.mesh.visible = !unit.dead;
      if (!unit.dead) view.atkRing.mesh.position.set(unit.x, floor + 0.9, unit.y);
    }
  }

  drawWolfPack(totem, time, elevationAt, canSee) {
    const { color, scale } = this.summonFor(totem.ownerCls, 'wolves');
    this.hitFlash = 0;
    this.shade = 1;
    for (const wolf of totem.members) {
      if (canSee && !canSee(wolf)) continue;
      const phase = time * 15 + wolf.id;
      const lunge = companionLunge(time - wolf.strike?.time);
      const yaw = lunge ? wolf.strike.yaw : wolf.yaw;
      const x = wolf.x + Math.sin(yaw) * lunge * 5;
      const z = wolf.y + Math.cos(yaw) * lunge * 5;
      this.root.position.set(x, elevationAt(wolf.x, wolf.y, wolf) + lunge * 3 + Math.sin(phase * 0.22) * 0.7, z);
      this.root.rotation.set(-lunge * 0.16, yaw, 0, 'YXZ');
      this.root.scale.setScalar(scale ?? 0.75);
      this.root.updateMatrix();
      drawQuadruped(this, this.spirit, 'wolf', wolf.moving ? Math.sin(phase) : 0, TEAM[totem.side], lunge, color);
      for (let i = 0; i < 2; i++) {
        const wisp = (time * 2 + wolf.id + i / 2) % 1;
        this.drawPart(this.spirit, this.root.matrix, 'taper', color ?? 0x76c8e6,
          (i ? 1 : -1) * (1.5 + wisp * 3), 6 + wisp * 4, -11 - wisp * 11, 0.9, 3.2 - wisp * 2, 0.8, -0.8);
      }
    }
  }

  drawClones(unit, state, time, elevationAt, outfit) {
    const { color, scale } = this.summonFor(unit.cls, 'clones');
    const fire = new THREE.Color(color ?? '#75d4b0').lerp(new THREE.Color('#ff9b66'), 0.68);
    const idleYaw = unit.manualYaw ?? state.yaw;
    const clone = { ...unit, mounted: false, illusion: true, castKind: '', spellPoseUntil: 0 };
    for (const [index, side] of [-1, 1].entries()) {
      const echo = unit.cloneStrikes?.[index];
      const strike = echo?.strike ?? (unit.cloneT === Infinity ? unit.weaponStrike : null);
      const lunge = companionLunge(time - strike?.time);
      const yaw = lunge ? strike.yaw : idleYaw;
      const origin = lunge && echo ? echo : unit;
      const x = origin.x + (origin === unit ? Math.cos(yaw) * side * 13 - Math.sin(yaw) * 6 : 0) + Math.sin(yaw) * lunge * 6;
      const y = origin.y - (origin === unit ? Math.sin(yaw) * side * 13 + Math.cos(yaw) * 6 : 0) + Math.cos(yaw) * lunge * 6;
      clone.x = x;
      clone.y = y;
      clone.manualYaw = yaw;
      clone.weaponStrike = lunge ? { ...strike, hand: side } : null;
      this.drawUnit(clone, state, time, elevationAt(x, y, origin) + lunge * 2,
        { color: index ? fire : color, scale }, outfit, false, false);
    }
  }

  sync(units, time, elevationAt, totems = [], chaseUnit = null, chaseLift = 0, detailView) {
    const wolfPacks = totems.filter(totem => totem.kind === 'wolves' && totem.hp > 0 && time < totem.until);
    const cloneCount = units.filter(unit => !unit.dead && time < unit.cloneT).length;
    const capacity = units.length + (wolfPacks.length + cloneCount) * 2;
    if (capacity > this.capacity) this.configureBatches(Math.max(capacity, this.capacity * 2));
    for (const mesh of this.meshes) mesh.count = 0;
    const active = new Set(units);
    for (const [unit, view] of this.views) {
      if (active.has(unit)) continue;
      this.scene.remove(view.bar.sprite);
      view.bar.texture.dispose();
      view.bar.sprite.material.dispose();
      if (view.capBar) {
        this.scene.remove(view.capBar.sprite);
        view.capBar.texture.dispose();
        view.capBar.sprite.material.dispose();
      }
      if (view.resBar) {
        this.scene.remove(view.resBar.sprite);
        view.resBar.texture.dispose();
        view.resBar.sprite.material.dispose();
      }
      if (view.chargeBar) {
        this.scene.remove(view.chargeBar.sprite);
        view.chargeBar.texture.dispose();
        view.chargeBar.sprite.material.dispose();
      }
      for (const key of ['healRing', 'atkRing']) {
        const ring = view[key];
        if (ring) {
          this.scene.remove(ring.mesh);
          ring.geometry.dispose();
          ring.material.dispose();
        }
      }
      this.views.delete(unit);
    }
    const detailUnits = this.gearDetail.update(units, detailView, unit => {
      if (unit.dead) return null;
      const outfit = this.equipmentFor?.(unit);
      if (!outfit) return null;
      const appearance = this.modelFor(unit.cls);
      const form = unitForm(unit, time, appearance);
      if (!(isWearableForm(form) ? hasDetailedEquipment(outfit) : hasSpecFormGear(outfit, form))) return null;
      return {
        floor: elevationAt(unit.x, unit.y, unit),
        height: unitModelHeight(unit, time, appearance, form),
      };
    });
    let chasePose = null;
    for (const unit of units) {
      let view = this.views.get(unit);
      if (!view) {
        view = { state: poseState(unit, time), bar: makeHealthBar(), capBar: makeCapBar(), resBar: makeResBar(), chargeBar: makeChargeBar() };
        this.scene.add(view.bar.sprite);
        this.scene.add(view.capBar.sprite);
        this.scene.add(view.resBar.sprite);
        this.scene.add(view.chargeBar.sprite);
        this.views.set(unit, view);
      }
      const floor = elevationAt(unit.x, unit.y, unit);
      this.updatePose(unit, view.state, time);
      const base = this.modelFor(unit.cls);
      if (!unit.dead || !view.state.form) view.state.form = unitForm(unit, time, base);
      const appearance = formAppearance(unit, view.state.form, base);
      const chase = unit === chaseUnit;
      const outfit = this.equipmentFor?.(unit);
      const pose = this.drawUnit(unit, view.state, time, floor + (chase ? chaseLift : 0),
        appearance, outfit, chase, this.forceEquipmentDetail || detailUnits.has(unit));
      if (!unit.dead && time < unit.cloneT) this.drawClones(unit, view.state, time, elevationAt, outfit);
      if (chase) chasePose = pose;
      if (!this.showIndicators) continue;
      const height = unitModelHeight(unit, time, appearance, view.state.form);
      if (chaseUnit) {
        if (unit.side !== chaseUnit.side) updateHealthBar(view.bar, unit, floor, height, true);
        else view.bar.sprite.visible = false;
        view.capBar.sprite.visible = view.resBar.sprite.visible = view.chargeBar.sprite.visible = false;
        if (view.healRing) view.healRing.mesh.visible = false;
        if (view.atkRing) view.atkRing.mesh.visible = false;
        continue;
      }
      if (!unit.dead) this.drawTeamRing(unit, floor, TEAM[unit.side], elevationAt);
      updateHealthBar(view.bar, unit, floor, height);
      updateCapBar(view.capBar, unit, floor, height);
      updateResBar(view.resBar, unit, floor, height);
      updateChargeBar(view.chargeBar, unit, floor, height);
      this.updateRangeRings(view, unit, floor, time);
    }
    for (const pack of wolfPacks) this.drawWolfPack(pack, time, elevationAt, detailView?.canSee);
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    return chasePose;
  }
}
