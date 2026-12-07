import { MathUtils } from '../lib/three/three.module.min.js';
import { modelOverride, randomAppearanceIndex, skillModelAppearance } from './visual-config.js';
import { drawSpecFormGear } from './spec-form-armor.js';
import { drawDracthyrWings } from './dracthyr-wings.js';
import { drawMouth } from './animal-mouths.js';

const CLASS_FORMS = {
  gdruid: 'bear', fdruid: 'cat', bdruid: 'moonkin', rdruid: 'tree', druid: 'tree',
  mage: 'robe', firemage: 'robe', frostmage: 'robe',
  priest: 'robe', discpriest: 'robe', shadowpriest: 'robe',
  warlock: 'robe', affwarlock: 'robe', deswarlock: 'robe',
  shaman: 'robe', elsham: 'robe', rstsham: 'robe',
  evoker: 'dracthyr', devastation: 'dracthyr', preservation: 'dracthyr',
};

const FORM_HEIGHT = { humanoid: 30, robe: 30, dracthyr: 33, bear: 22, cat: 17, moonkin: 35, tree: 39, wolf: 19, demon: 40 };
const MOUNT_SADDLE_HEIGHT = 22;
const RIDER_HIP_HEIGHT = 11.8;

export function isHumanForm(form) {
  return form === 'humanoid' || form === 'robe';
}

export function unitForm(unit, time, appearance = modelOverride(unit.cls)) {
  if (time < (unit.ghostWolfUntil || 0)) return 'wolf';
  if (!unit.mounted && time < (unit.demonFormUntil || 0)) return 'demon';
  const form = appearance?.form ?? CLASS_FORMS[unit.cls] ?? 'humanoid';
  if (unit.mounted && !unit.dead && !isHumanForm(form)) {
    return unit.role === 'ranged' ? 'robe' : 'humanoid';
  }
  return form;
}

export function assignBattleModelGenders(units, time, chooseIndex = randomAppearanceIndex) {
  const femalePercent = 30 + chooseIndex(41);
  for (const side of ['p', 'e']) {
    const human = [];
    for (const unit of units) {
      if (unit.side !== side || unit.npc) continue;
      if (isHumanForm(unitForm(unit, time))) human.push(unit);
      // Non-human forms can still use the human rig while riding.
      else unit.modelGender = chooseIndex(100) < femalePercent ? 'female' : 'male';
    }
    // Fill the same share on both sides, sampling who gets each model without reordering the roster.
    let remaining = human.length;
    let female = remaining === 1 ? Number(chooseIndex(100) < femalePercent) : Math.round(remaining * femalePercent / 100);
    if (remaining > 1) female = MathUtils.clamp(female, 1, remaining - 1);
    for (const unit of human) {
      const selected = chooseIndex(remaining) < female;
      unit.modelGender = selected ? 'female' : 'male';
      female -= Number(selected);
      remaining--;
    }
  }
}

export function formAppearance(unit, form, appearance, settings) {
  if ((form !== 'wolf' && form !== 'demon') || appearance?.form === form) return appearance;
  return { form, ...skillModelAppearance('transformation-models', unit.cls, form, settings) };
}

export function modelScale(form, appearance) {
  if ((form === 'wolf' || form === 'demon') && appearance?.form !== form) return 1;
  return appearance?.scale ?? 1;
}

export function formHeight(form, appearance) {
  return FORM_HEIGHT[form] * modelScale(form, appearance);
}

export function riderLift(form, appearance) {
  return MOUNT_SADDLE_HEIGHT - RIDER_HIP_HEIGHT * modelScale(form, appearance);
}

export function unitModelHeight(unit, time, appearance = modelOverride(unit.cls), form = unitForm(unit, time, appearance)) {
  const active = formAppearance(unit, form, appearance);
  return formHeight(form, active) + (unit.mounted && !unit.dead ? riderLift(form, active) : 0);
}

const ANIMALS = {
  bear: {
    coat: 0x8a5941, mane: 0x644631, muzzle: 0xa47759,
    torso: [8.7, 7.5, 10.2], chest: [7.5, 7, 7], chestY: 13, headZ: 10.4,
    head: [5.9, 5.5, 5.6], mouth: [-2.13, 1.28, 6.18, 4.85, 6.8], nose: 0x322520,
    legs: [4.6, 4.1, 5.1], hipY: 10, pawX: 5.3, gait: 0.33,
  },
  cat: {
    coat: 0xa77946, mane: 0x76513a, muzzle: 0xc69c6e,
    torso: [5.4, 4.8, 11.2], chest: [5.4, 4.9, 6.2], chestY: 10.2, headZ: 9.4,
    head: [4.4, 4.1, 4.6], mouth: [-1.84, 1.19, 4.45, 3.75, 5.10], nose: 0x624041,
    legs: [2.6, 2.8, 3.3], hipY: 8.1, pawX: 3.45, gait: 0.50,
  },
  wolf: {
    coat: 0x76c8e6, mane: 0x4385a9, muzzle: 0xc4efff,
    torso: [5.5, 5.5, 10.5], chest: [6.0, 6.4, 7], chestY: 11.6, headZ: 12.4,
    head: [4.25, 4, 5.25], mouth: [-2.16, 1.85, 4.85, 3.65, 8.30], nose: 0x22445d,
    legs: [2.8, 3.05, 3.55], hipY: 8.8, pawX: 3.7, gait: 0.56,
  },
};

export function drawQuadruped(rig, batch, form, stride, team, attack = 0, color, outfit, handGlow, release, run = 0, phase = 0, jump = null) {
  const shape = ANIMALS[form];
  const { mane, muzzle, torso, chest, chestY, head, mouth, nose, legs, hipY, pawX, gait } = shape;
  const coat = color ?? shape.coat;
  const body = rig.root.matrix;
  rig.drawPart(batch, body, 'head', coat, 0, hipY + 1, -3, ...torso);
  rig.drawPart(batch, body, 'head', mane, 0, chestY, 5, ...chest);
  const headZ = shape.headZ + attack * 2.0;
  const headY = chestY + 2 - attack * 1.7;
  rig.drawPart(batch, body, 'head', coat, 0, headY, headZ, ...head);
  const [lipY, hingeZ, width, height, length] = mouth;
  const mouthY = headY + lipY;
  const mouthZ = headZ + hingeZ;
  drawMouth(rig, batch, body, 'mammal', muzzle, coat, mouthY, mouthZ, width, height, length, 0, attack * 0.39);
  if (form === 'cat') {
    rig.drawPart(batch, body, 'gearEdge', nose, 0, mouthY + 0.66, mouthZ + length * 0.947, 1.29, 0.72, 0.44, -0.20, Math.PI);
  } else {
    rig.drawPart(batch, body, 'head', nose, 0, mouthY + height * 0.18, mouthZ + length * 0.945,
      width * 0.24, height * 0.145, length * 0.085, -0.25);
  }
  for (const side of [-1, 1]) {
    if (form === 'cat') {
      rig.drawPart(batch, body, 'head', 0xe0bd92, side * 0.66, mouthY + 0.26, mouthZ + length * 0.848, 0.84, 0.66, 0.96);
    }
    if (attack > 0.20) {
      rig.drawPart(batch, body, 'taper', 0xd6ceb7, side * width * 0.27, mouthY - height * 0.094,
        mouthZ + length * 0.72, width * 0.038, height * 0.21, width * 0.037, Math.PI - 0.22);
    }
    const ears = form === 'bear' ? 'head' : 'taper';
    rig.drawPart(batch, body, ears, mane, side * head[0] * 0.62, headY + head[1] * 0.86,
      headZ - 1.8, form === 'bear' ? 1.85 : 1.25, form === 'bear' ? 1.8 : 3.6, 1.35, 0, -side * 0.24);
    rig.drawPart(batch, body, 'head', form === 'wolf' ? 0xe5ffff : 0x352821,
      side * head[0] * 0.57, headY + 0.8, headZ + head[2] * 0.65, 0.61, 0.42, 0.38);
    for (const end of [-1, 1]) {
      const frontRight = end === 1 && side === 1;
      const lift = frontRight ? release?.lift ?? 0 : 0;
      const legPhase = phase + (end < 0 ? 2.8 : 0) + side * (form === 'bear' ? 0.59 : 0.31);
      const lope = Math.sin(legPhase) * (gait + 0.24);
      const pawLift = Math.max(0, -Math.cos(legPhase)) * run * (form === 'bear' ? 0.60 : 1.18);
      const jumpPitch = jump ? end * (0.92 * jump.tuck - 0.58 * jump.takeoff - 0.39 * jump.reach + 0.38 * jump.land) : 0;
      const pitch = MathUtils.lerp(MathUtils.lerp(stride * gait * side * end, lope, run) + jumpPitch, -1.08, lift);
      const leg = rig.setPivot(side * pawX, hipY + pawLift, end * 6.3, pitch);
      const pullIn = jump ? jump.tuck * (end > 0 ? 1.9 : 1.2) + jump.land * 0.38 : 0;
      rig.drawPart(batch, leg, 'limb', coat, 0, 1 - (hipY - pullIn) / 2, 0, legs[0], hipY + 0.6 - pullIn, legs[1]);
      rig.drawPart(batch, leg, 'foot', mane, 0, 1.32 - hipY + pullIn, 0.94, legs[0] + 0.45, 2.66, legs[2] * 1.06);
      if (handGlow && end === 1 && (!release || frontRight)) rig.drawHandGlow(leg, handGlow, 0, 2.1 - hipY, 1.5);
    }
  }
  rig.drawPart(batch, body, 'block', team, 0, chestY + 5.3, 8, 6.3, 1.5, 2.4, -0.26);
  if (form === 'bear') {
    rig.drawPart(batch, body, 'head', mane, 0, 10, -13, 2.3, 2.1, 2.4);
  } else if (form === 'cat') {
    rig.drawPart(batch, body, 'block', team, 0, 12.8, -4.5, 4.8, 1.2, 1.6);
    rig.drawPart(batch, body, 'head', coat, 0, 9.8, -14.2, 1.19, 1.16, 4.88, 0.32, stride * 0.2);
    rig.drawPart(batch, body, 'head', mane, stride * 0.76, 11.8, -18.6, 1.07, 1.08, 3.54, 0.62);
    rig.drawPart(batch, body, 'head', mane, stride * 1.16, 14.7, -21.3, 0.97, 0.99, 3.22, 0.93);
  } else {
    rig.drawPart(batch, body, 'head', mane, 0, 8.5, -14.5, 2.4, 2.7, 6.5, -0.45);
    rig.drawPart(batch, body, 'head', muzzle, stride, 6.3, -17.4, 1.42, 1.5, 3.1, -0.45);
  }
  drawSpecFormGear(rig, batch, form, outfit, headY, headZ);
}

export function drawMoonkin(rig, batch, stride, casting, team, flare, phase, color, outfit, handGlow, release, run = 0, jump = null) {
  const body = rig.root.matrix;
  const headY = 27.5;
  const headZ = 2;
  rig.drawPart(batch, body, 'head', color ?? 0x775b98, 0, 17, 0, 10.6, 12.6, 7.8);
  rig.drawPart(batch, body, 'head', 0xd0b9db, 0, 17.5, 4.4, 7.1, 9.4, 4.4);
  rig.drawPart(batch, body, 'head', 0x9f80ba, 0, headY, headZ, 6.3, 6.2, 5.7);
  drawMouth(rig, batch, body, 'bird', 0xdda859, 0xa6713e, 26.12, 5.47,
    2.85, 3.3, 4.45, 0, (release?.lift ?? Number(casting)) * 0.12);
  for (const side of [-1, 1]) {
    rig.drawPart(batch, body, 'head', 0xf5dca3, side * 2.3, 28.3, 6.45, 1.5, 1.5, 1.1);
    rig.drawPart(batch, body, 'block', 0x3f2d55, side * 2.3, 28.4, 7.32, 0.9, 0.95, 0.55);
    rig.drawPart(batch, body, 'taper', 0xad90cd, side * 3.3, 31.8, 0.9, 1.45, 7.1, 1.5, -0.27, -side * 0.38);
    const step = side * stride;
    const jumpPitch = jump ? side * 0.21 * jump.takeoff - (0.71 + side * 0.19) * jump.tuck - 0.17 * jump.reach - 0.44 * jump.land : 0;
    const foot = rig.setPivot(side * 3.6, 7 + Math.max(0, -step) * run * 1.1, 0, step * (0.35 + 0.25 * run) + jumpPitch);
    rig.drawPart(batch, foot, 'block', 0x8b674c, 0, -3.6, 0, 3.6, 7, 3);
    rig.drawPart(batch, foot, 'head', 0xd3a664, 0, -5.5, 1.5, 2.6, 1.5, 3.6);
    const charge = release?.charge ?? Number(casting);
    const lift = side === 1 ? release?.lift ?? 0 : 0;
    const balance = jump ? 0.46 * jump.takeoff + 0.65 * jump.tuck + 0.54 * jump.reach : 0;
    const pitch = MathUtils.lerp(-side * stride * 0.3 - 0.32 * balance, -0.75, charge);
    const wing = rig.setPivot(side * 8.3, 22.6, 0, MathUtils.lerp(pitch, -1.84, lift),
      side * MathUtils.lerp(0.22 + balance * 0.60, 0.69, Math.max(charge, lift)));
    rig.drawPart(batch, wing, 'head', 0x554175, 0, -4.7, -1.1, 3.4, 7.8, 4.4);
    rig.drawPart(batch, wing, 'head', team, 0, 0, 0.55, 3.7, 2.3, 3.7);
    rig.drawPart(batch, wing, 'head', 0xb395ce, side * 1.9, -8.75, 0.35, 1.0, 4.7, 2.65, -0.2, side * 0.17);
    if (handGlow && (!release || side === 1)) rig.drawHandGlow(wing, handGlow, side * 1.9, -9.15, 1.3);
  }
  if (flare) {
    for (let i = 0; i < 3; i++) {
      const angle = phase * 7 + i * Math.PI * 2 / 3;
      rig.drawPart(batch, body, 'head', 0xf4dcff, Math.sin(angle) * 12, 25 + Math.sin(angle * 2) * 2,
        Math.cos(angle) * 8, 1.6, 3, 1.6, 0, angle);
    }
  }
  drawSpecFormGear(rig, batch, 'moonkin', outfit, headY, headZ);
}

/* 龙人（唤魔师真身）—— 对齐 dracthyr_demo.html 低模形象：
   青绿鳞 + 米色腹甲 + 金色饰件（胸带/腰带/肩甲/鬃刺/角尖/尾簇），
   有手臂爪指、S 形长尾、扇形背翼；读条时张翼。配色随阵营标记。
   variant：'teal' 恩护（青绿）/ 'red' 湮灭（赤红） */
const DRACTHYR_PALETTES = {
  teal: { scale: 0x2fa89a, scaleDark: 0x1f7f74, belly: 0xd9cfa8, gold: 0xc9a13b,
          claw: 0xe8dfc0, membrane: 0xbfe3c0, eye: 0xffd54f, horn: 0x5a4632 },
  red:  { scale: 0xb03a2e, scaleDark: 0x7e241d, belly: 0xe0b98a, gold: 0xd4a53c,
          claw: 0xf0e2c2, membrane: 0xe8a08a, eye: 0xffcf5e, horn: 0x5a4632 },
};
/* 链式尾巴：6 节、每节累计俯仰角（演示 tailAngles [1.05,1.25,1.45,1.7,2.0,2.3]）。
   预计算各节全局中心与朝向（rx = π + 累计角，taper 细端指向尾尖），不穿地、尾尖上翘。 */
const DRACTHYR_TAIL = (() => {
  const angles = [1.05, 1.25, 1.45, 1.7, 2.0, 2.3];
  const segs = [];
  let py = 11.0, pz = -2.2;   // 尾根（演示 seg0 位置 ×10）
  let cum = 0;
  for (let i = 0; i < 6; i++) {
    const len = 4.2 - i * 0.45, r = 0.12 - i * 0.017;
    cum += angles[i];
    const dirY = -Math.cos(cum), dirZ = -Math.sin(cum);
    segs.push({ x: 0, y: py + dirY * len / 2, z: pz + dirZ * len / 2,
      w: 2 * r * 10, h: len, rx: Math.PI + cum });
    py += dirY * len; pz += dirZ * len;
  }
  return segs;
})();
export function dracthyrSkin(variant, color) {
  const palette = DRACTHYR_PALETTES[variant] || DRACTHYR_PALETTES.teal;
  return color == null ? palette : { ...palette, scale: color };
}

export function drawDracthyr(rig, batch, head, stride, casting, team, skin, chestArmor, release, jump = null) {
  const body = rig.root.matrix;
  const { scale, scaleDark, belly, gold, horn: hornC, eye } = skin;
  const tailSwing = stride * 0.5;

  rig.drawPart(batch, body, 'limb', scale, 0, 23.52, 0.89, 3.78, 5.4, 3.54, 0.24);

  // 头角和长吻与头盔共用头部挂点。
  rig.drawPart(batch, head, 'head', scale, 0, 0.02, 0.14, 2.57, 2.25, 3.38, 0.15);
  rig.drawPart(batch, head, 'head', scaleDark, 0, 1.65, -0.68, 1.81, 1.09, 2.21, -0.15);
  const jawOpening = casting ? 0.12 : (release?.lift ?? 0) * 0.23;
  drawMouth(rig, batch, head, 'dragon', scale, scaleDark, -1.59, 1.16, 3.65, 3.03, 4.89, 0, jawOpening);
  /* 双角：两段后掠弯角（深色）+ 金角尖 + 金颊刺；发光黄眼 */
  for (const side of [-1, 1]) {
    rig.drawPart(batch, head, 'taper', hornC, side * 1.4, 2.95, -2.09, 1.4, 3.4, 1.4, -0.55, -side * 0.25);
    rig.drawPart(batch, head, 'taper', hornC, side * 1.4, 5.51, -4.57, 1.0, 3.0, 1.0, -1.15, -side * 0.25);
    rig.drawPart(batch, head, 'taper', gold, side * 1.4, 6.69, -6.38, 0.5, 1.4, 0.5, -1.3, -side * 0.25);
    rig.drawPart(batch, head, 'taper', gold, side * 2.0, 0.00, 0.50, 0.7, 2.0, 0.7, 0, side * (Math.PI / 2 + 0.3));
    rig.drawPart(batch, head, 'head', scaleDark, side * 1.63, 0.78, 1.99, 0.76, 0.51, 0.78, 0, side * 0.29);
    rig.drawPart(batch, head, 'head', eye, side * 1.76, 0.52, 2.21, 0.44, 0.24, 0.49, 0, side * 0.24);
    rig.drawPart(batch, head, 'head', scaleDark, side * 0.76, -0.81, 5.38, 0.22, 0.095, 0.39, 0.22, -side * 0.44);
    if (jawOpening > 0.07) {
      rig.drawPart(batch, head, 'taper', skin.claw, side * 0.99, -1.86, 4.91, 0.15, 0.64, 0.14, Math.PI - 0.18);
    }
  }

  rig.drawPart(batch, body, 'torso', scale, 0, 17.01, 0.1, 6.87, 12.5, 5.92);
  rig.drawPart(batch, body, 'head', belly, 0, 15.8, 1.65, 2.67, 4.51, 1.79, 0.02);
  /* 金胸边 + 腰带 + 阵营色胸带 */
  if (!chestArmor) rig.drawPart(batch, body, 'block', gold, 0, 21.8, 0.5, 6.4, 0.8, 4.4);
  rig.drawPart(batch, body, 'block', gold, 0, 12.2, 0.8, 5.0, 1.0, 3.4);
  if (!chestArmor) rig.drawPart(batch, body, 'block', team, 0, 20.4, 2.45, 4.0, 1.2, 0.5);
  /* 腹甲鳞片板：4 层叠片 */
  for (let i = 0; i < 4; i++) {
    rig.drawPart(batch, body, 'head', belly, 0, 17.3 - i * 1.6, 3.02 - i * 0.15, 2.34 - i * 0.27, 0.64, 0.44);
  }
  /* 背部金鬃刺：5 根后掠 */
  for (let i = 0; i < 5; i++) {
    rig.drawPart(batch, body, 'taper', gold, 0, 21.0 - i * 1.6, -2.8, 0.8, 2.2, 0.8, -0.7, 0);
  }
  const jumpSpread = jump ? 0.46 * jump.takeoff + 0.34 * jump.tuck + 0.62 * jump.reach : 0;
  const wingSpread = casting ? 1 : release ? Math.max(release.charge, release.lift * 0.65) : jumpSpread;
  drawDracthyrWings(rig, batch, skin, stride, wingSpread);

  /* ---- 长尾：链式 6 节 S 形（预计算全局位姿）+ 尾尖金箭簇 ---- */
  for (let i = 0; i < DRACTHYR_TAIL.length; i++) {
    const s = DRACTHYR_TAIL[i];
    rig.drawPart(batch, body, 'taper', i % 2 ? scaleDark : scale,
      s.x, s.y, s.z, s.w, s.h, s.w, s.rx, tailSwing * (0.25 + i * 0.12));
  }
  const fin = DRACTHYR_TAIL[4];
  rig.drawPart(batch, body, 'block', gold, fin.x, fin.y + 1.1, fin.z - 0.6, 0.2, 2.2, 1.2, 0, tailSwing * 0.9);
}

export function drawTree(rig, batch, stride, casting, team, color, outfit, handGlow, release, run = 0, jump = null) {
  const body = rig.root.matrix;
  const headY = 27;
  const headZ = 1.7;
  const bark = color ?? 0x90643e, dark = 0x665035, leaf = 0x5c9c48, newLeaf = 0x9dcb62;
  rig.drawPart(batch, body, 'taper', bark, 0, 17.3, 0, 7.0, 18.7, 6.4);
  rig.drawPart(batch, body, 'block', dark, 0, 18, 5.15, 2.3, 12, 1.9, -0.05, -0.18);
  rig.drawPart(batch, body, 'head', bark, 0, headY, headZ, 4.9, 5.7, 4.8);
  rig.drawPart(batch, body, 'head', leaf, 0, 34, 0, 7.8, 5.5, 6.3);
  for (const side of [-1, 1]) {
    rig.drawPart(batch, body, 'head', side < 0 ? newLeaf : leaf, side * 5.9, 31.7, -1.6, 4.7, 3.8, 4.1);
    rig.drawPart(batch, body, 'block', 0xb8df7d, side * 2.15, 27.9, 5.6, 1.25, 1.08, 0.9);
    const step = side * stride;
    const jumpPitch = jump ? side * 0.18 * jump.takeoff - (0.61 + side * 0.13) * jump.tuck - 0.20 * jump.reach - 0.43 * jump.land : 0;
    const root = rig.setPivot(side * 3.8, 9 + Math.max(0, -step) * run * 0.9, 0, step * (0.35 + 0.23 * run) + jumpPitch);
    rig.drawPart(batch, root, 'taper', dark, 0, -4.2, 0, 3, 9, 3, -0.14, side * 0.21);
    rig.drawPart(batch, root, 'head', bark, side * 0.8, -7.6, 2.6, 3.2, 1.55, 3.6);
    const charge = release?.charge ?? Number(casting);
    const lift = side === 1 ? release?.lift ?? 0 : 0;
    const balance = jump ? 0.41 * jump.takeoff + 0.55 * jump.tuck + 0.39 * jump.reach : 0;
    const pitch = MathUtils.lerp(-side * stride * 0.37 - balance, -1.0, charge);
    const branch = rig.setPivot(side * 5.6, 24.3, 0, MathUtils.lerp(pitch, -1.86, lift), side * (0.59 + balance * 0.52));
    rig.drawPart(batch, branch, 'taper', bark, 0, -5.5, 0, 2.55, 12, 2.15, 0, side * 0.12);
    rig.drawPart(batch, branch, 'block', bark, side * 2.5, -8.1, 0.7, 1.6, 6.2, 1.45, 0, side * 0.85);
    rig.drawPart(batch, branch, 'head', newLeaf, side * 2.5, -11.2, 0.9, 3.1, 2.8, 2.5);
    if (handGlow && (!release || side === 1)) rig.drawHandGlow(branch, handGlow, side * 2.5, -11.4, 1.8);
    rig.drawPart(batch, branch, 'head', team, side * 1.0, -0.8, 1.8, 2.55, 1.7, 2.05);
  }
  drawSpecFormGear(rig, batch, 'tree', outfit, headY, headZ);
}
