
import { Color, MathUtils, Object3D, Vector3 } from '../lib/three/three.module.min.js';
import { gearPalette } from './gear-parts.js';
import { drawDracthyr, dracthyrSkin } from './unit-forms.js';
import {
  drawChestArmor, drawCloak, drawGlove, drawHeldWeapon, drawHelmet, drawLegArmor, drawPauldron,
} from './unit-wearables.js';

const FACE = 0xdab389;
const LEATHER = 0x514131;
const BELT = 0x76604a;
const DOWN = new Vector3(0, -1, 0);
const EMPTY_OUTFIT = {};

export function isWearableForm(form) {
  return form === 'humanoid' || form === 'robe' || form === 'dracthyr';
}

export class BipedPose {
  constructor() {
    this.bones = Object.fromEntries(['head', 'shoulder', 'elbow', 'wrist', 'hip', 'knee', 'back', 'weapon'].map(
      name => [name, new Object3D()],
    ));
    this.shoulder = new Vector3();
    this.grip = new Vector3();
    this.direction = new Vector3();
    this.elbow = new Vector3();
    this.bend = new Vector3();
    this.underlayer = new Color();
    this.trousers = new Color();
  }

  place(name, parent, x, y, z, pitch = 0, roll = 0, yaw = 0) {
    const bone = this.bones[name];
    bone.position.set(x, y, z);
    bone.rotation.set(pitch, yaw, roll, 'YXZ');
    bone.updateMatrix();
    return bone.matrixWorld.multiplyMatrices(parent, bone.matrix);
  }

  aim(name, root, start, end) {
    const bone = this.bones[name];
    bone.position.copy(start);
    bone.quaternion.setFromUnitVectors(DOWN, this.direction.subVectors(end, start).normalize());
    bone.updateMatrix();
    return bone.matrixWorld.multiplyMatrices(root, bone.matrix);
  }

  gripPoint(side, ranged) {
    return this.grip.set(ranged ? side * 0.35 : 0,
      ranged ? (side === 1 ? -2.55 : 2.65) : side * 1.28, 0).applyMatrix4(this.bones.weapon.matrix);
  }

  fitWeapon(root, shoulderX, shoulderY, reach, ranged) {
    const weapon = this.bones.weapon;
    // Pull the weapon toward the chest if an animated swing outruns either wrist.
    for (let attempt = 0; attempt < 5; attempt++) {
      const left = this.gripPoint(-1, ranged).distanceTo(this.shoulder.set(-shoulderX, shoulderY, 0.04));
      const right = this.gripPoint(1, ranged).distanceTo(this.shoulder.set(shoulderX, shoulderY, 0.04));
      if (Math.max(left, right) <= reach - 0.025) break;
      const chest = this.shoulder.set(0, shoulderY - 2.5, 2.25);
      weapon.position.lerp(chest, attempt < 4 ? 0.36 : 1);
      weapon.updateMatrix();
    }
    return weapon.matrixWorld.multiplyMatrices(root, weapon.matrix);
  }

  gripArm(root, side, x, y, z, upper, lower, ranged) {
    this.shoulder.set(x, y, z);
    this.gripPoint(side, ranged);
    const axis = this.direction.subVectors(this.grip, this.shoulder);
    const distance = Math.max(0.4, Math.min(axis.length(), upper + lower - 0.025));
    axis.normalize();
    this.grip.copy(this.shoulder).addScaledVector(axis, distance);
    const along = (upper * upper + distance * distance - lower * lower) / (2 * distance);
    this.bend.set(side * 0.88, -0.52, -0.24);
    this.bend.addScaledVector(axis, -this.bend.dot(axis)).normalize();
    this.elbow.copy(this.shoulder).addScaledVector(axis, along)
      .addScaledVector(this.bend, Math.sqrt(Math.max(0, upper * upper - along * along)));
    this.aim('shoulder', root, this.shoulder, this.elbow);
    this.aim('elbow', root, this.elbow, this.grip);
  }
}

function drawHumanCore(rig, batch, body, head, width, color, wearingHelmet, team, face = FACE) {
  rig.drawPart(batch, body, 'panel', color, 0, 19.4, 0, width, 7.7, 5.85, 0.06);
  rig.drawPart(batch, body, 'panel', color, 0, 21.65, 0.04, width * 1.04, 2.2, 4.94, 0.03);
  rig.drawPart(batch, body, 'panel', color, 0, 14.15, 0, width * 0.78, 4.0, 4.7, -0.06);
  rig.drawPart(batch, body, 'panel', LEATHER, 0, 11.9, 0, width * 0.81, 1.48, 5.25);
  rig.drawPart(batch, body, 'panel', team, 0, 12.04, 2.71, 1.62, 0.95, 0.36);
  rig.drawPart(batch, body, 'taper', face, 0, 23.58, 0.17, 1.34, 2.3, 1.36);
  rig.drawPart(batch, head, 'head', face, 0, 0, 0.10, 2.33, 2.67, 2.0);
  rig.drawPart(batch, head, 'panel', face, 0, -0.84, 0.45, 3.25, 1.67, 3.0);
  rig.drawPart(batch, head, 'head', face, 0, -0.06, 1.91, 0.54, 0.65, 0.58);
  for (const side of [-1, 1]) {
    rig.drawPart(batch, head, 'block', 0x3c332b, side * 0.83, 0.44, 1.58, 0.49, 0.2, 0.29);
  }
  if (!wearingHelmet) rig.drawPart(batch, head, 'head', LEATHER, 0, 0.77, -0.3, 2.37, 2.53, 2.06);
}

function drawDemonFeatures(rig, batch, head, stride, casting, color) {
  const membrane = 0x34333f;
  const horn = 0x544a5a;
  for (const side of [-1, 1]) {
    rig.drawPart(batch, head, 'taper', horn, side * 1.81, 3.22, -0.37, 1.48, 4.45, 1.4, -0.41, -side * 0.44);
    rig.drawPart(batch, head, 'blade', color, side * 3.17, 5.75, -1.55, 1.05, 3.82, 0.74, -0.52, -side * 0.63);
    rig.drawPart(batch, head, 'block', color, side * 0.83, 0.46, 1.73, 0.57, 0.26, 0.22);
    const wing = rig.setPivot(side * 2.6, 20.5, -3.1, -0.34 - Number(casting) * 0.29, -side * (0.36 + stride * 0.07));
    rig.drawPart(batch, wing, 'blade', membrane, side * 7.2, 2.7, -0.6, 8.3, 17.4, 1.2, 0.42, side * 0.75);
    rig.drawPart(batch, wing, 'blade', membrane, side * 5.5, -3.1, -1.6, 6.5, 12.6, 1.1, 0.25, -side * 0.38);
    rig.drawPart(batch, wing, 'taper', horn, side * 5.2, 5.6, 0.1, 1.3, 14, 1.2, 0.33, -side * 0.96);
    rig.drawPart(batch, wing, 'taper', color, side * 10.2, 9.3, -0.6, 0.66, 4.2, 0.65, 0.14, -side * 1.04);
  }
}

function drawRobe(rig, batch, root, side, width, item, clothing, stride, mounted, sitting) {
  const span = width * (mounted ? 0.38 : 0.45);
  const folded = mounted || sitting;
  const length = folded ? 5.35 : 9.3;
  const pitch = folded ? -0.74 : -0.13 + side * stride * 0.17;
  const x = side * width * (mounted ? 0.25 : 0.19);
  rig.drawPart(batch, root, 'panel', item?.color ?? clothing, x, 11.48 - length / 2, folded ? 2.5 : 2.0,
    span, length, folded ? 3.55 : 5.55, pitch, -side * 0.11);
  rig.drawPart(batch, root, 'panel', item?.trim ?? BELT, x, 11.73 - length * 0.83, folded ? 4.05 : 4.64,
    span * 0.72, 0.73, 0.46, pitch, -side * 0.11);
  if (item?.kit) {
    const front = folded ? 4.06 : 4.9;
    rig.drawPart(batch, root, 'gearPennon', gearPalette(item).shade, x + side * span * 0.13,
      11.48 - length * 0.44, front, span * 0.58, length * 0.75, 0.35, pitch, -side * 0.08);
    if (rig.equipmentDetail) rig.drawPart(batch, root, 'gearEdge', item.trim, x + side * span * 0.11,
      11.48 - length * 0.57, front + 0.24, 0.3, length * 0.47, 0.22, pitch, -side * 0.12);
  }
}

function drawLeg(rig, batch, pose, root, side, stride, mounted, eatingTime, width, clothing, skin, outfit, robe) {
  const dragon = Boolean(skin);
  const sitting = eatingTime > 0;
  const swing = mounted ? -0.62 : sitting ? (dragon ? -0.8 : -1.45) : side * stride * 0.43;
  const kneePitch = mounted ? 0.83 : sitting ? (dragon ? 0.6 : 0.83) : Math.max(0, side * -stride) * 0.53;
  const hipHeight = dragon ? 11.5 : 11.8;
  const hipX = dragon ? 2.2 : mounted ? 5.05 : width * 0.23;
  const thigh = dragon ? 4.1 : 5.08;
  const shin = dragon ? 4.3 : 4.63;
  const hip = pose.place('hip', root, side * hipX, hipHeight, 0, swing, mounted ? side * 0.22 : 0);
  const knee = pose.place('knee', hip, 0, -thigh, dragon ? 0.23 : 0, kneePitch);
  const trousers = outfit.legs ? pose.trousers.set(outfit.legs.color).multiplyScalar(0.72) : clothing;
  const legColor = dragon ? skin.scale : trousers;
  const shinColor = dragon ? skin.scaleDark : trousers;
  if (!robe || sitting || mounted) {
    rig.drawPart(batch, hip, 'panel', legColor, 0, -thigh * 0.43, 0, dragon ? 2.65 : 3.4, thigh + 0.38, dragon ? 2.43 : 3.55);
  }
  rig.drawPart(batch, knee, 'panel', shinColor, 0, -shin * 0.42, 0.23,
    dragon ? 1.97 : 2.72, shin + 0.1, dragon ? 2.16 : 2.94, dragon ? 0.24 : 0);
  rig.drawPart(batch, knee, 'panel', dragon ? skin.scaleDark : LEATHER, 0, -shin - 0.65, 0.86,
    dragon ? 1.85 : 2.92, dragon ? 1.46 : 2.4, dragon ? 3.1 : 3.8, mounted ? -0.16 : 0);
  if (dragon) {
    for (const toe of [-1, 0, 1]) {
      rig.drawPart(batch, knee, 'blade', skin.claw, toe * 0.56, -shin - 0.72, 2.38, 0.42, 0.9, 0.39, Math.PI / 2);
    }
  }
  if (outfit.legs) drawLegArmor(rig, batch, hip, knee, outfit.legs, dragon, robe && !mounted);
  if (robe) drawRobe(rig, batch, root, side, width, outfit.chest, clothing, stride, mounted, sitting);
}

function drawStowedWeapon(rig, batch, pose, root, type, item, side, width, backDepth, mounted, heavy, team) {
  if (!type || type === 'fists') return;
  let anchor;
  if (type === 'shield') {
    anchor = pose.place('weapon', root, 0, 19.3, backDepth - 0.55, mounted ? -0.45 : -0.18, 0, Math.PI);
  } else if (type === 'staff' || type === 'polearm' || type === 'bow' || type === 'crossbow' || type === 'gun') {
    anchor = pose.place('weapon', root, -1.35, 17.8, backDepth, -0.04, -0.67);
  } else if (heavy) {
    anchor = pose.place('weapon', root, -4.25, 24.1, backDepth, 0, mounted ? -2.27 : -2.46);
  } else {
    const long = type === 'sword' || type === 'axe' || type === 'mace' || type === 'glaive';
    const tilt = long ? (mounted ? 1.13 : 0.94) : 0.58;
    const hipX = mounted ? Math.max(width * 0.5 + 1.0, 6.1) : width * 0.5 + 0.9;
    anchor = pose.place('weapon', root, side * hipX, 12.2, -1.12, Math.PI + tilt, side * 0.13, -side * 0.32);
  }
  drawHeldWeapon(rig, batch, anchor, type, item, heavy, team);
}

function drawArm(rig, batch, pose, root, side, stride, loadout, motion, mounted, stowed,
  eatLift, eatingTime, width, color, team, skin, outfit, twoHanded, ranged, mainType, handGlow, release) {
  const dragon = Boolean(skin);
  const upper = dragon ? 4.22 : 4.24;
  const lower = dragon ? 4.28 : 4.0;
  const shoulderX = side * (dragon ? 4.05 : width * 0.55 + 0.45);
  const shoulderY = dragon ? 20.65 : 22.0;
  const lead = loadout.grip === 'dual' ? motion.hand : 1;
  const striking = side === lead && mainType !== 'bow';
  const attack = striking ? motion.reach : 0;
  const arc = striking ? motion.arc : 0;
  const pitch = mounted ? -0.88
    : eatingTime ? (side === 1 ? -0.58 - eatLift * 0.52 : -0.25)
      : -side * stride * 0.36 * (1 - attack) - attack * 1.10;
  const bend = mounted ? -0.60 : eatingTime ? -0.65 - eatLift * 0.42
    : -0.12 - attack * 0.36 - Math.max(0, side * stride) * 0.16 * (1 - attack);
  const charge = release?.charge ?? (stowed && !mounted ? 1 : 0);
  const lift = side === 1 ? release?.lift ?? 0 : 0;
  if (twoHanded) {
    pose.gripArm(root, side, shoulderX, shoulderY, 0.04, upper, lower, ranged);
  } else {
    const upperArm = pose.place('shoulder', root, shoulderX, shoulderY, attack * 0.8,
      MathUtils.lerp(MathUtils.lerp(pitch, -0.82, charge), -1.93, lift),
      side * (0.14 + arc * 0.31) + 0.16 * lift, side * arc * 0.92 - 0.15 * lift);
    pose.place('elbow', upperArm, 0, -upper, 0, MathUtils.lerp(MathUtils.lerp(bend, -0.88, charge), -0.96, lift));
  }
  const arm = pose.bones.shoulder.matrixWorld;
  const forearm = pose.bones.elbow.matrixWorld;
  const wrist = pose.place('wrist', forearm, 0, -lower, 0);
  rig.drawPart(batch, arm, 'panel', dragon ? skin.scale : color,
    0, -1.95, 0, dragon ? 2.19 : 2.79, 4.32, dragon ? 2.1 : 2.86);
  rig.drawPart(batch, forearm, 'panel', dragon ? skin.scaleDark : LEATHER, 0, -1.82, 0,
    dragon ? 1.72 : 2.09, 4.04, dragon ? 1.78 : 2.23);
  rig.drawPart(batch, wrist, 'panel', dragon ? skin.scale : FACE, 0, twoHanded ? 0 : -0.32, 0,
    dragon ? 1.57 : 1.93, 1.61, dragon ? 1.4 : 1.82);
  if (dragon) {
    for (const claw of [-1, 0, 1]) {
      rig.drawPart(batch, wrist, 'blade', skin.claw, claw * 0.48, -1.28, 0.18, 0.29, 0.8, 0.34, 0.26);
    }
  }
  if (outfit.shoulder) drawPauldron(rig, batch, arm, outfit.shoulder, side, dragon);
  else rig.drawPart(batch, arm, 'panel', dragon ? skin.gold : team, side * 0.19, 0.03, 0.12,
    dragon ? 2.37 : 2.82, 1.64, dragon ? 2.67 : 3.25, 0, side * 0.18);
  if (outfit.hands) drawGlove(rig, batch, wrist, outfit.hands, dragon);
  if (handGlow && (!release || side === 1)) rig.drawHandGlow(wrist, handGlow, 0, dragon ? -1.25 : -0.87, 0.65);
  if (stowed || twoHanded || eatingTime) return;
  if (side === -1 && loadout.grip === 'shield') {
    const anchor = pose.place('weapon', forearm, -0.49, -2.28, 1.71);
    drawHeldWeapon(rig, batch, anchor, 'shield', loadout.off, false, team);
  } else if (side === -1 && loadout.off?.grip === 'focus') {
    const anchor = pose.place('weapon', wrist, 0, -0.54, 0.81, Math.PI);
    drawHeldWeapon(rig, batch, anchor, 'focus', loadout.off);
  } else if (side === 1 || loadout.grip === 'dual') {
    const item = side === 1 ? loadout.main : loadout.off;
    const type = item?.model ?? mainType;
    if (type === 'bow' || type === 'staff') {
      const pitch = type === 'bow' ? -0.05 : -0.21;
      const anchor = pose.place('weapon', wrist, 0.64, -0.24, 0.67, pitch);
      drawHeldWeapon(rig, batch, anchor, type, item);
    } else if (type && type !== 'fists') {
      const roll = type === 'sword' && item?.spec && loadout.grip === 'dual' ? -side * 0.14 : side * 0.2;
      const anchor = pose.place('weapon', wrist, side * 0.27, -0.22, 0.41,
        type === 'fist' ? Math.PI : -2.55 - 0.43 * attack, roll + side * 0.25 * arc);
      drawHeldWeapon(rig, batch, anchor, type, item);
    }
  }
}

export function drawBiped(rig, batch, unit, form, stride, casting, loadout, motion, team, color,
  outfit = EMPTY_OUTFIT, mounted = false, eatingTime = 0, mounting = false, handGlow = null, release = null) {
  const pose = rig.biped;
  const root = rig.root.matrix;
  const dragon = form === 'dracthyr';
  const demon = form === 'demon';
  const robe = form === 'robe';
  const variant = unit.cls === 'devastation' ? 'red' : 'teal';
  const skin = dragon ? dracthyrSkin(variant, color) : null;
  const width = dragon ? 6.55 : demon ? 10.8 : robe ? 8.25 : unit.role === 'melee' ? 9.55 : unit.role === 'scout' ? 7.9 : 8.65;
  const clothing = color ?? globalThis.CLASSES?.[unit.cls]?.color ?? 0x687582;
  const undershirt = outfit.chest ? pose.underlayer.set(outfit.chest.color).multiplyScalar(0.72) : clothing;
  const eatLift = eatingTime ? Math.max(0, Math.sin(eatingTime * 2.4 + unit.id * 0.9)) : 0;
  const head = pose.place('head', root, 0, (dragon ? 26.0 : 26.8) - eatLift * 0.55,
    dragon ? 1.5 : 0.15, eatLift * 0.17);

  if (dragon) drawDracthyr(rig, batch, head, stride, casting, team, skin, outfit.chest);
  else drawHumanCore(rig, batch, root, head, width, undershirt, outfit.head || demon, team, demon ? 0x675a70 : FACE);
  if (demon) drawDemonFeatures(rig, batch, head, stride, casting, clothing);
  if (outfit.head) drawHelmet(rig, batch, head, outfit.head, dragon);
  if (outfit.chest) drawChestArmor(rig, batch, root, outfit.chest, width, dragon);
  if (outfit.back && !dragon) {
    const back = pose.place('back', root, 0, 21.55, -3.15, (mounted ? 0.46 : 0.17) + stride * 0.05);
    drawCloak(rig, batch, back, outfit.back, width, stride, mounted);
  }

  const mainType = loadout.main?.model ?? loadout.weapon ?? loadout.grip;
  const heavy = loadout.grip === 'twoHanded';
  const stowed = casting || release || mounting || mounted;
  const twoHanded = !stowed && !eatingTime && (heavy || mainType === 'staff' && motion.reach > 0);
  const ranged = mainType === 'crossbow' || mainType === 'gun';
  if (stowed) {
    const backDepth = dragon ? -5.35 : outfit.back ? -5.0 : -3.75;
    drawStowedWeapon(rig, batch, pose, root, mainType, loadout.main, 1, width, backDepth, mounted, heavy, team);
    const offType = loadout.off?.model ?? (loadout.grip === 'shield' ? 'shield' : loadout.grip === 'dual' ? mainType : undefined);
    drawStowedWeapon(rig, batch, pose, root, offType, loadout.off, -1, width, backDepth, mounted, false, team);
  } else if (twoHanded) {
    if (ranged) pose.place('weapon', root, 0.42, 17.6, 4.8, 1.87, -0.12);
    else pose.place('weapon', root, 0.64 + motion.arc * 1.75, 16.8 + motion.reach * 2.15,
      3.62 + motion.reach * 1.45, 0.28 + motion.reach * 0.94, -0.34 - motion.arc * 0.73, motion.arc * 0.83);
    const held = pose.fitWeapon(root, dragon ? 4.05 : width * 0.55 + 0.45, dragon ? 20.65 : 22,
      dragon ? 8.5 : 8.24, ranged);
    drawHeldWeapon(rig, batch, held, mainType, loadout.main, heavy);
  }
  for (const side of [-1, 1]) {
    drawLeg(rig, batch, pose, root, side, stride, mounted, eatingTime, width, clothing, skin, outfit, robe);
    drawArm(rig, batch, pose, root, side, stride, loadout, motion, mounted, stowed,
      eatLift, eatingTime, width, undershirt, team, skin, outfit, twoHanded, ranged, mainType, handGlow, release);
  }
}
