
import { Color, Euler, MathUtils, Object3D, Quaternion, Vector3 } from '../lib/three/three.module.min.js';
import { FEMALE_SKIN, MALE_SKIN } from './human-faces.js';
import { drawDracthyr, dracthyrSkin, isHumanForm } from './unit-forms.js';
import { createRobeMorph, ROBE_WIDTH, updateRobeMorph } from './unit-robe.js';
import {
  drawChestArmor, drawCloak, drawGlove, drawHeldWeapon, drawHelmet, drawLegArmor, drawPauldron,
} from './unit-wearables.js';

const DEMON_FACE = 0x675a70;
const HAIR = 0x3e3028;
const CHESTNUT = 0x513629;
const LEATHER = 0x514131;
const BELT = 0x76604a;
const SIDE_GRIP_YAW = Math.PI / 3;
const READY_WEAPON_PITCH = Math.PI / 3;
const READY_WEAPON_INWARD_YAW = 0.12;
const READY_WEAPON_FACE_TURN = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
const DOWN = new Vector3(0, -1, 0);
const EMPTY_OUTFIT = {};

export function isWearableForm(form) {
  return isHumanForm(form) || form === 'dracthyr';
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
    this.faceTint = new Color();
    this.weaponAngles = new Euler(0, 0, 0, 'YXZ');
    this.readyWeaponRotation = new Quaternion();
    this.strikeWeaponRotation = new Quaternion();
    this.robeAnkles = [new Vector3(), new Vector3()];
    this.robeMorph = createRobeMorph();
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

  placeOneHandedWeapon(wristMatrix, side, attack, pitch, roll, yaw) {
    const { shoulder, elbow, wrist } = this.bones;
    const angles = this.weaponAngles;
    const resting = this.readyWeaponRotation
      .setFromEuler(angles.set(READY_WEAPON_PITCH, -side * READY_WEAPON_INWARD_YAW, 0))
      .multiply(READY_WEAPON_FACE_TURN);
    // Convert the body-relative ready angle to wrist space before blending.
    const bodyToWrist = this.strikeWeaponRotation.copy(shoulder.quaternion)
      .multiply(elbow.quaternion).multiply(wrist.quaternion).invert();
    resting.premultiply(bodyToWrist);
    const striking = this.strikeWeaponRotation.setFromEuler(angles.set(pitch, yaw, roll));
    angles.setFromQuaternion(resting.slerp(striking, attack));
    return this.place('weapon', wristMatrix, side * 0.27, -0.22, 0.41, angles.x, angles.z, angles.y);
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

function drawHumanCore(rig, batch, body, head, width, color, coveredHead, team, face, female) {
  const hair = female ? CHESTNUT : HAIR;
  rig.drawPart(batch, body, female ? 'femaleTorso' : 'torso', color, 0, 17.53, 0, width, 13.7, female ? 6.10 : 6.4);
  rig.drawPart(batch, body, 'head', LEATHER, 0, 12.88, 0.12, width * 0.52, 0.72, female ? 3.16 : 3.28);
  rig.drawPart(batch, body, 'panel', team, 0, 12.9, female ? 2.87 : 2.99, 1.42, 0.78, 0.31);
  rig.drawPart(batch, body, 'head', face, 0, 24.03, 0.13, female ? 1.22 : 1.39, 2.04, 1.43, 0.10);
  if (face !== DEMON_FACE) {
    // The skin color is baked into the texture, so brighten it with the hit flash.
    const tint = rig.biped.faceTint.setScalar(1 + rig.hitFlash * 2.8);
    rig.drawPart(batch, head, female ? 'femaleFace' : 'maleFace', tint, 0, 0, 0.02, 1, 1, 1);
  }
  if (!coveredHead) {
    rig.drawPart(batch, head, female ? 'femaleHair' : 'maleHair', hair, 0, 0, 0, 1, 1, 1);
    for (const side of [-1, 1]) {
      rig.drawPart(batch, head, 'head', face, side * (female ? 1.77 : 1.84), -0.13, -0.14, 0.35, 0.66, 0.39);
    }
  }
  if (female) {
    rig.drawPart(batch, head, 'head', hair, 1.17, -0.46, -1.61, 0.95, 1.05, 0.75, 0, 0.30);
    rig.drawPart(batch, head, 'head', hair, 1.61, -2.12, -1.80, 0.78, 1.77, 0.74, 0.22, 0.27);
    rig.drawPart(batch, head, 'head', hair, 1.99, -3.52, -2.24, 0.58, 1.31, 0.68, 0.27, 0.19);
  }
}

function drawDemonFeatures(rig, batch, head, stride, casting, color) {
  const membrane = 0x34333f;
  const horn = 0x544a5a;
  rig.drawPart(batch, head, 'face', DEMON_FACE, 0, 0, 0.02, 4.15, 4.94, 3.95);
  rig.drawPart(batch, head, 'head', 0x89574d, 0, -1.25, 1.98, 0.49, 0.074, 0.13);
  for (const side of [-1, 1]) {
    const eyeX = side * 0.78;
    rig.drawPart(batch, head, 'head', HAIR, eyeX, 0.32, 1.80, 0.49, 0.15, 0.17, 0, side * 0.08);
    if (rig.equipmentDetail) {
      rig.drawPart(batch, head, 'head', 0xd6c6b5, eyeX, 0.30, 1.90, 0.33, 0.091, 0.084);
      rig.drawPart(batch, head, 'head', 0x57564c, eyeX, 0.30, 1.97, 0.115, 0.091, 0.047);
    }
    rig.drawPart(batch, head, 'head', HAIR, eyeX, 0.63, 1.84, 0.53, 0.10, 0.13, 0, side * 0.11);
    rig.drawPart(batch, head, 'taper', horn, side * 1.81, 3.22, -0.37, 1.48, 4.45, 1.4, -0.41, -side * 0.44);
    rig.drawPart(batch, head, 'blade', color, side * 3.17, 5.75, -1.55, 1.05, 3.82, 0.74, -0.52, -side * 0.63);
    rig.drawPart(batch, head, 'head', color, side * 0.78, 0.31, 1.94, 0.48, 0.17, 0.14);
    const wing = rig.setPivot(side * 2.6, 20.5, -3.1, -0.34 - Number(casting) * 0.29, -side * (0.36 + stride * 0.07));
    rig.drawPart(batch, wing, 'blade', membrane, side * 7.2, 2.7, -0.6, 8.3, 17.4, 1.2, 0.42, side * 0.75);
    rig.drawPart(batch, wing, 'blade', membrane, side * 5.5, -3.1, -1.6, 6.5, 12.6, 1.1, 0.25, -side * 0.38);
    rig.drawPart(batch, wing, 'taper', horn, side * 5.2, 5.6, 0.1, 1.3, 14, 1.2, 0.33, -side * 0.96);
    rig.drawPart(batch, wing, 'taper', color, side * 10.2, 9.3, -0.6, 0.66, 4.2, 0.65, 0.14, -side * 1.04);
  }
}

function drawRobe(rig, batch, pose, root, width, item, clothing, stride, mounted, sitting) {
  const [left, right] = pose.robeAnkles;
  const morph = pose.robeMorph;
  updateRobeMorph(morph, left, right, stride, mounted, sitting);
  const widthScale = mounted ? 1 : width / ROBE_WIDTH;
  rig.drawPart(batch, root, 'robeCloth', item?.color ?? clothing, 0, 0, 0, widthScale, 1, 1);
  rig.drawPart(batch, root, 'robeTrim', item?.trim ?? BELT, 0, 0, 0, widthScale, 1, 1);
  batch.robeCloth.setMorphAt(batch.robeCloth.count - 1, morph);
  batch.robeTrim.setMorphAt(batch.robeTrim.count - 1, morph);
}

function drawLeg(rig, batch, pose, root, side, stride, run, recovery, mounted, sitting, width, clothing, skin, outfit, robe, female, jump) {
  const dragon = Boolean(skin);
  const step = side * stride;
  const sweep = robe ? 0.34 + 0.15 * run : 0.43 + 0.30 * run;
  let swing = mounted ? -0.62 : sitting ? (dragon ? -0.8 : -1.45) : step * sweep;
  const forward = Math.max(0, -step);
  const runningKnee = forward * 0.16 + Math.max(0, step) * (robe ? 0.29 : 0.48)
    + Math.max(0, -side * recovery) * (robe ? 0.49 : 1.34);
  let kneePitch = mounted ? 0.83 : sitting ? (dragon ? 0.6 : 0.83)
    : MathUtils.lerp(forward * (robe ? 0.41 : 0.53), runningKnee, run);
  if (jump && !mounted && !sitting) {
    const { takeoff, tuck, reach, land } = jump;
    swing += side * 0.24 * takeoff - (side > 0 ? 1.05 : 0.66) * tuck - 0.25 * reach - 0.61 * land;
    kneePitch += (side > 0 ? 0.12 : 0.34) * takeoff + 1.50 * tuck + 0.20 * reach + 1.12 * land;
  }
  const hipHeight = dragon ? 11.5 : 11.8;
  const hipX = dragon ? 2.2 : mounted ? 5.05 : width * (female ? 0.26 : 0.23);
  const legBuild = female ? 0.93 : 1;
  const thigh = dragon ? 4.1 : 5.08;
  const shin = dragon ? 4.3 : 4.63;
  const hip = pose.place('hip', root, side * hipX, hipHeight, 0, swing, mounted ? side * 0.22 : 0);
  const knee = pose.place('knee', hip, 0, -thigh, dragon ? 0.23 : 0, kneePitch);
  if (robe && !mounted && !sitting) {
    pose.robeAnkles[side > 0 ? 1 : 0].set(0, -shin, 0)
      .applyMatrix4(pose.bones.knee.matrix).applyMatrix4(pose.bones.hip.matrix);
  }
  const trousers = outfit.legs ? pose.trousers.set(outfit.legs.color).multiplyScalar(0.72) : clothing;
  const legColor = dragon ? skin.scale : trousers;
  const shinColor = dragon ? skin.scaleDark : trousers;
  if (!robe || sitting || mounted) {
    rig.drawPart(batch, hip, 'limb', legColor, 0, -thigh * 0.42, 0,
      dragon ? 2.65 : 3.62 * legBuild, thigh + 1.45, dragon ? 2.65 : 3.85 * legBuild);
    rig.drawPart(batch, knee, 'head', shinColor, 0, -0.03, 0.04,
      dragon ? 0.96 : 1.22 * legBuild, 0.94, dragon ? 1.11 : 1.29 * legBuild);
  }
  rig.drawPart(batch, knee, 'limb', shinColor, 0, -shin * 0.44, 0.12,
    dragon ? 2.34 : 2.91 * legBuild, shin + 0.92, dragon ? 2.51 : 3.02 * legBuild, dragon ? 0.19 : 0);
  rig.drawPart(batch, knee, 'foot', dragon ? skin.scaleDark : LEATHER, 0, -shin - (dragon ? 0.58 : 0.82), 0.91,
    dragon ? 2.18 : 2.72 * legBuild, dragon ? 1.83 : 2.53, dragon ? 3.62 : 4.50 * legBuild, mounted ? -0.16 : 0);
  if (dragon) {
    for (const toe of [-1, 0, 1]) {
      rig.drawPart(batch, knee, 'blade', skin.claw, toe * 0.56, -shin - 0.72, 2.38, 0.42, 0.9, 0.39, Math.PI / 2);
    }
  }
  if (outfit.legs) drawLegArmor(rig, batch, hip, knee, outfit.legs, dragon, robe && !mounted);
}

function drawStowedWeapon(rig, batch, pose, root, type, item, side, width, backDepth, mounted, sitting, heavy, team) {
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
    const tilt = sitting ? 1.66 : long ? (mounted ? 1.13 : 0.94) : 0.58;
    const hipX = mounted ? Math.max(width * 0.5 + 1.0, 6.1) : width * 0.5 + 0.9;
    anchor = pose.place('weapon', root, side * hipX, 12.2, -1.12, Math.PI + tilt, side * 0.13, -side * 0.32);
  }
  drawHeldWeapon(rig, batch, anchor, type, item, heavy, team);
}

function drawArm(rig, batch, pose, root, side, stride, run, loadout, motion, mounted, stowed, staffOnBack,
  eatLift, eatingTime, shoulderSpan, shoulderY, color, team, skin, face, outfit, twoHanded, ranged, mainType, handGlow, release, swim, female, jump) {
  const dragon = Boolean(skin);
  const upper = dragon ? 4.22 : 4.24;
  const lower = dragon ? 4.28 : 4.0;
  const armBuild = female ? 0.88 : 1;
  const shoulderX = side * shoulderSpan;
  const lead = loadout.grip === 'dual' ? motion.hand : 1;
  const striking = side === lead && mainType !== 'bow';
  const attack = striking ? motion.reach : 0;
  const arc = striking ? motion.arc : 0;
  let pitch = mounted ? -0.88
    : eatingTime ? (side === 1 ? -0.58 - eatLift * 0.52 : -0.25)
      : -side * stride * (0.36 + 0.20 * run) * (1 - attack) - attack * 1.10;
  let bend = mounted ? -0.60 : eatingTime ? -0.65 - eatLift * 0.42
    : -0.12 - attack * 0.36 - (0.62 * run + Math.max(0, side * stride) * 0.16) * (1 - attack);
  let balance = 0;
  if (jump) {
    const { takeoff, tuck, reach, land } = jump;
    pitch -= mounted ? 0.12 * (takeoff + tuck) : 0.50 * takeoff + (0.46 - side * 0.16) * tuck + 0.38 * reach + 0.22 * land;
    bend -= mounted ? 0.13 * tuck : 0.32 * takeoff + 0.57 * tuck + 0.37 * land;
    if (!mounted) balance = 0.15 * takeoff + 0.24 * tuck + 0.29 * reach;
  }
  const charge = release?.charge ?? (stowed && !mounted && !eatingTime && !swim ? 1 : 0);
  const lift = side === 1 ? release?.lift ?? 0 : 0;
  if (twoHanded) {
    pose.gripArm(root, side, shoulderX, shoulderY, 0.04, upper, lower, ranged);
  } else {
    const armPitch = MathUtils.lerp(pitch, -0.62 - side * stride * 1.08, swim);
    const elbowPitch = MathUtils.lerp(bend, -0.52 + side * stride * 0.37, swim);
    const upperArm = pose.place('shoulder', root, shoulderX, shoulderY, attack * 0.8,
      MathUtils.lerp(MathUtils.lerp(armPitch, -0.82, charge), -1.93, lift),
      side * (0.14 + swim * 0.33 + arc * 0.31 + balance) + 0.16 * lift, side * arc * 0.92 - 0.15 * lift);
    pose.place('elbow', upperArm, 0, -upper, 0, MathUtils.lerp(MathUtils.lerp(elbowPitch, -0.88, charge), -0.96, lift));
  }
  const arm = pose.bones.shoulder.matrixWorld;
  const forearm = pose.bones.elbow.matrixWorld;
  const wrist = pose.place('wrist', forearm, 0, -lower, 0);
  rig.drawPart(batch, arm, 'limb', dragon ? skin.scale : color,
    0, -upper * 0.43, 0, dragon ? 2.35 : 2.86 * armBuild, upper + 1.35, dragon ? 2.38 : 2.95 * armBuild);
  rig.drawPart(batch, forearm, 'limb', dragon ? skin.scaleDark : LEATHER,
    0, -lower * 0.45, 0, dragon ? 1.97 : 2.20 * armBuild, lower + 1.10, dragon ? 2.07 : 2.25 * armBuild);
  const palmY = twoHanded ? 0 : -0.32;
  rig.drawPart(batch, wrist, 'head', dragon ? skin.scale : outfit.hands?.color ?? face,
    0, palmY, 0, dragon ? 0.95 : 0.90 * armBuild, 1.01, dragon ? 0.81 : 0.72 * armBuild);
  if (!dragon && !outfit.hands) {
    rig.drawPart(batch, wrist, 'head', face, -side * 0.50, palmY + 0.10, 0.36, 0.40, 0.58, 0.39, 0.15, -side * 0.26);
  }
  if (dragon) {
    for (const claw of [-1, 0, 1]) {
      rig.drawPart(batch, wrist, 'blade', skin.claw, claw * 0.48, -1.28, 0.18, 0.29, 0.8, 0.34, 0.26);
    }
  }
  if (outfit.shoulder) drawPauldron(rig, batch, arm, outfit.shoulder, side, dragon);
  else rig.drawPart(batch, arm, 'head', dragon ? skin.gold : team, side * 0.19, 0.03, 0.12,
    dragon ? 1.49 : 1.61, 1.01, dragon ? 1.57 : 1.85, 0, side * 0.18);
  if (outfit.hands) drawGlove(rig, batch, wrist, outfit.hands, dragon);
  if (handGlow && (!release || side === 1)) rig.drawHandGlow(wrist, handGlow, 0, dragon ? -1.25 : -0.87, 0.65);
  if (stowed || twoHanded || eatingTime) return;
  const shieldGrip = loadout.grip === 'shield';
  if (side === -1 && shieldGrip) {
    const anchor = pose.place('weapon', forearm, -1.14, -2.28, 1.4, 0, 0, -SIDE_GRIP_YAW);
    drawHeldWeapon(rig, batch, anchor, 'shield', loadout.off, false, team);
  } else if (side === -1 && loadout.off?.grip === 'focus') {
    const anchor = pose.place('weapon', wrist, 0, -0.54, 0.81, Math.PI);
    drawHeldWeapon(rig, batch, anchor, 'focus', loadout.off);
  } else if (side === 1 || loadout.grip === 'dual') {
    if (side === 1 && staffOnBack) return;
    const item = side === 1 ? loadout.main : loadout.off;
    const type = item?.model ?? mainType;
    if (type === 'bow' || type === 'staff') {
      const pitch = type === 'bow' ? -0.05 : -0.21;
      const anchor = pose.place('weapon', wrist, 0.64, -0.24, 0.67, pitch);
      drawHeldWeapon(rig, batch, anchor, type, item);
    } else if (type && type !== 'fists') {
      let pitch = type === 'fist' ? Math.PI : -2.55 - 0.43 * attack;
      let roll = type === 'sword' && item?.spec && loadout.grip === 'dual' ? -side * 0.14 : side * 0.2;
      let yaw = 0;
      if (shieldGrip) {
        pitch = MathUtils.lerp(0.53, 2.60, attack);
        roll = MathUtils.lerp(-0.14, -0.24, attack);
        yaw = SIDE_GRIP_YAW * (1 - attack);
      } else if (type !== 'fist') {
        roll += side * 0.12 * (1 - attack);
      }
      roll += side * 0.25 * arc;
      const anchor = type === 'fist'
        ? pose.place('weapon', wrist, side * 0.27, -0.22, 0.41, pitch, roll, yaw)
        : pose.placeOneHandedWeapon(wrist, side, attack, pitch, roll, yaw);
      drawHeldWeapon(rig, batch, anchor, type, item);
    }
  }
}

export function drawBiped(rig, batch, unit, form, stride, casting, loadout, motion, team, color,
  outfit = EMPTY_OUTFIT, mounted = false, eatingTime = 0, mounting = false, handGlow = null, release = null,
  swim = 0, run = 0, phase = 0, jump = null) {
  const pose = rig.biped;
  const root = rig.root.matrix;
  const dragon = form === 'dracthyr';
  const demon = form === 'demon';
  const robe = form === 'robe';
  const female = unit.modelGender === 'female' && isHumanForm(form);
  const variant = unit.cls === 'devastation' ? 'red' : 'teal';
  const skin = dragon ? dracthyrSkin(variant, color) : null;
  const face = demon ? DEMON_FACE : female ? FEMALE_SKIN : MALE_SKIN;
  const baseWidth = dragon ? 6.55 : demon ? 10.8 : robe ? ROBE_WIDTH : unit.role === 'melee' ? 9.55 : unit.role === 'scout' ? 7.9 : 8.65;
  const width = baseWidth * (female ? 0.90 : 1);
  const shoulderSpan = dragon ? 4.05 : width * 0.44 + 0.36;
  const shoulderY = dragon ? 20.65 : 21.85;
  const clothing = color ?? globalThis.CLASSES?.[unit.cls]?.color ?? 0x687582;
  const undershirt = outfit.chest ? pose.underlayer.set(outfit.chest.color).multiplyScalar(0.72) : clothing;
  const eatLift = eatingTime ? Math.max(0, Math.sin(eatingTime * 2.4 + unit.id * 0.9)) : 0;
  const head = pose.place('head', root, 0, (dragon ? 26.0 : 26.8) - eatLift * 0.55,
    dragon ? 1.5 : 0.15, eatLift * 0.17);

  if (dragon) drawDracthyr(rig, batch, head, stride, casting, team, skin, outfit.chest, release, jump);
  else drawHumanCore(rig, batch, root, head, width, undershirt, outfit.head || demon, team, face, female);
  if (demon) drawDemonFeatures(rig, batch, head, stride, casting, clothing);
  if (outfit.head) drawHelmet(rig, batch, head, outfit.head, dragon);
  if (outfit.chest) drawChestArmor(rig, batch, root, outfit.chest, width, dragon);
  if (outfit.back && !dragon) {
    const back = pose.place('back', root, 0, 21.55, -3.15, (mounted ? 0.46 : 0.17) + stride * 0.05);
    drawCloak(rig, batch, back, outfit.back, width, stride, mounted);
  }

  const mainType = loadout.main?.model ?? loadout.weapon ?? loadout.grip;
  const spec = typeof CLASSES === 'undefined' ? undefined : CLASSES[unit.cls];
  const staffOnBack = mainType === 'staff'
    && ((spec?.role ?? unit.role) === 'ranged' || Boolean(spec?.skills?.heal));
  const heavy = loadout.grip === 'twoHanded';
  const sitting = eatingTime > 0;
  const stowed = casting || release || mounting || mounted || swim > 0.45 || (sitting && loadout.grip === 'shield');
  const twoHanded = !stowed && !staffOnBack && !eatingTime && (heavy || mainType === 'staff' && motion.reach > 0);
  const ranged = mainType === 'crossbow' || mainType === 'gun';
  const balance = casting || release || motion.force > 0 ? null : jump;
  if (stowed || staffOnBack) {
    const backDepth = dragon ? -5.35 : outfit.back ? -5.0 : -3.75;
    drawStowedWeapon(rig, batch, pose, root, mainType, loadout.main, 1, width, backDepth, mounted, sitting, heavy, team);
    if (stowed) {
      const offType = loadout.off?.model ?? (loadout.grip === 'shield' ? 'shield' : loadout.grip === 'dual' ? mainType : undefined);
      drawStowedWeapon(rig, batch, pose, root, offType, loadout.off, -1, width, backDepth, mounted, sitting, false, team);
    }
  } else if (twoHanded) {
    if (ranged) pose.place('weapon', root, 0.42, 17.6, 4.8, 1.87, -0.12);
    else pose.place('weapon', root, 0.64 + motion.arc * 1.75, 16.8 + motion.reach * 2.15 + (balance?.tuck ?? 0) * 1.2,
      3.62 + motion.reach * 1.45, 0.28 + motion.reach * 0.94, -0.34 - motion.arc * 0.73, motion.arc * 0.83);
    const held = pose.fitWeapon(root, shoulderSpan, shoulderY, dragon ? 8.5 : 8.24, ranged);
    drawHeldWeapon(rig, batch, held, mainType, loadout.main, heavy);
  }
  const armRun = casting || release || motion.force > 0 ? 0 : run;
  const recovery = Math.cos(phase);
  for (const side of [-1, 1]) {
    drawLeg(rig, batch, pose, root, side, stride, run, recovery, mounted, sitting, width, clothing, skin, outfit, robe, female, jump);
    drawArm(rig, batch, pose, root, side, stride, armRun, loadout, motion, mounted, stowed, staffOnBack,
      eatLift, eatingTime, shoulderSpan, shoulderY, undershirt, team, skin, face, outfit, twoHanded, ranged, mainType, handGlow, release, swim, female, balance);
  }
  if (robe) drawRobe(rig, batch, pose, root, width, outfit.chest, clothing, stride, mounted, sitting);
}
