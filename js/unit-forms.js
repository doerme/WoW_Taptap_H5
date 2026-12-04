import { MathUtils } from '../lib/three/three.module.min.js';
import { modelOverride, skillModelAppearance } from './visual-config.js';
import { drawSpecFormGear } from './spec-form-armor.js';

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

export function unitForm(unit, time, appearance = modelOverride(unit.cls)) {
  if (time < (unit.ghostWolfUntil || 0)) return 'wolf';
  if (!unit.mounted && time < (unit.demonFormUntil || 0)) return 'demon';
  const form = appearance?.form ?? CLASS_FORMS[unit.cls] ?? 'humanoid';
  if (unit.mounted && !unit.dead && form !== 'humanoid' && form !== 'robe') {
    return unit.role === 'ranged' ? 'robe' : 'humanoid';
  }
  return form;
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
    coat: 0x8a5941, mane: 0x644631, muzzle: 0xc19a70,
    torso: [8.7, 7.5, 10.2], chest: [7.5, 7, 7], chestY: 13, noseZ: 16,
    head: [5.9, 5.5, 5.6], muzzleSize: [3.6, 2.6, 3.8],
    legs: [4.6, 4.1, 5.1], hipY: 10, pawX: 5.3, gait: 0.33,
  },
  cat: {
    coat: 0xa77946, mane: 0x76513a, muzzle: 0xe5be8b,
    torso: [5.4, 4.8, 11.2], chest: [5.4, 4.9, 6.2], chestY: 10.2, noseZ: 15,
    head: [4.4, 4.1, 4.6], muzzleSize: [2.75, 2.15, 3.0],
    legs: [2.6, 2.8, 3.3], hipY: 8.1, pawX: 3.45, gait: 0.50,
  },
  wolf: {
    coat: 0x76c8e6, mane: 0x4385a9, muzzle: 0xc4efff,
    torso: [5.5, 5.5, 10.5], chest: [6.0, 6.4, 7], chestY: 11.6, noseZ: 19,
    head: [4.25, 4, 5.25], muzzleSize: [2.6, 2.1, 4.7],
    legs: [2.8, 3.05, 3.55], hipY: 8.8, pawX: 3.7, gait: 0.56,
  },
};

export function drawQuadruped(rig, batch, form, stride, team, attack = 0, color, outfit, handGlow, release) {
  const shape = ANIMALS[form];
  const { mane, muzzle, torso, chest, chestY, noseZ, head, muzzleSize, legs, hipY, pawX, gait } = shape;
  const coat = color ?? shape.coat;
  const body = rig.root.matrix;
  rig.drawPart(batch, body, 'head', coat, 0, hipY + 1, -3, ...torso);
  rig.drawPart(batch, body, 'head', mane, 0, chestY, 5, ...chest);
  const headZ = noseZ - (form === 'wolf' ? 6.6 : 5.6) + attack * 2.0;
  const headY = chestY + 2 - attack * 1.7;
  rig.drawPart(batch, body, 'head', coat, 0, headY, headZ, ...head);
  rig.drawPart(batch, body, 'head', muzzle, 0, headY - 1.9, noseZ + attack * 2.0, ...muzzleSize);
  rig.drawPart(batch, body, 'head', form === 'wolf' ? 0x22445d : 0x322520,
    0, headY - 1.05, noseZ + muzzleSize[2] * 0.72 + attack * 2, 1.4, 1.1, 1.0);
  for (const side of [-1, 1]) {
    const ears = form === 'bear' ? 'head' : 'taper';
    rig.drawPart(batch, body, ears, mane, side * head[0] * 0.62, headY + head[1] * 0.86,
      headZ - 1.8, form === 'bear' ? 1.85 : 1.25, form === 'bear' ? 1.8 : 3.6, 1.35, 0, -side * 0.24);
    rig.drawPart(batch, body, 'block', form === 'wolf' ? 0xe5ffff : 0x352821,
      side * head[0] * 0.57, headY + 0.8, headZ + head[2] * 0.65, 1.05, 0.9, 0.60);
    for (const end of [-1, 1]) {
      const frontRight = end === 1 && side === 1;
      const lift = frontRight ? release?.lift ?? 0 : 0;
      const pitch = MathUtils.lerp(stride * gait * side * end, -1.08, lift);
      const leg = rig.setPivot(side * pawX, hipY, end * 6.3, pitch);
      rig.drawPart(batch, leg, 'block', coat, 0, -(hipY - 2) / 2, 0, legs[0], hipY - 1, legs[1]);
      rig.drawPart(batch, leg, 'block', mane, 0, 1.4 - hipY, 0.85, legs[0] + 0.6, 2.8, legs[2]);
      if (handGlow && end === 1 && (!release || frontRight)) rig.drawHandGlow(leg, handGlow, 0, 2.1 - hipY, 1.5);
    }
  }
  rig.drawPart(batch, body, 'block', team, 0, chestY + 5.3, 8, 6.3, 1.5, 2.4, -0.26);
  if (form === 'bear') {
    rig.drawPart(batch, body, 'head', mane, 0, 10, -13, 2.3, 2.1, 2.4);
  } else if (form === 'cat') {
    rig.drawPart(batch, body, 'block', team, 0, 12.8, -4.5, 4.8, 1.2, 1.6);
    rig.drawPart(batch, body, 'block', coat, 0, 9.8, -14.5, 1.8, 1.8, 7.1, 0.32, stride * 0.2);
    rig.drawPart(batch, body, 'block', mane, stride * 1.0, 12, -19.2, 1.7, 1.7, 4.8, 0.62);
    rig.drawPart(batch, body, 'block', mane, stride * 1.35, 15.1, -21.2, 1.65, 1.65, 4.8, 1.09);
  } else {
    rig.drawPart(batch, body, 'head', mane, 0, 8.5, -14.5, 2.4, 2.7, 6.5, -0.45);
    rig.drawPart(batch, body, 'head', muzzle, stride, 6.3, -17.4, 1.42, 1.5, 3.1, -0.45);
  }
  drawSpecFormGear(rig, batch, form, outfit, headY, headZ);
}

export function drawMoonkin(rig, batch, stride, casting, team, flare, phase, color, outfit, handGlow, release) {
  const body = rig.root.matrix;
  const headY = 27.5;
  const headZ = 2;
  rig.drawPart(batch, body, 'head', color ?? 0x775b98, 0, 17, 0, 10.6, 12.6, 7.8);
  rig.drawPart(batch, body, 'head', 0xd0b9db, 0, 17.5, 4.4, 7.1, 9.4, 4.4);
  rig.drawPart(batch, body, 'head', 0x9f80ba, 0, headY, headZ, 6.3, 6.2, 5.7);
  rig.drawPart(batch, body, 'taper', 0xe2ab59, 0, 25.7, 7.9, 2.25, 3.1, 2.25, Math.PI / 2);
  for (const side of [-1, 1]) {
    rig.drawPart(batch, body, 'head', 0xf5dca3, side * 2.3, 28.3, 6.45, 1.5, 1.5, 1.1);
    rig.drawPart(batch, body, 'block', 0x3f2d55, side * 2.3, 28.4, 7.32, 0.9, 0.95, 0.55);
    rig.drawPart(batch, body, 'taper', 0xad90cd, side * 3.3, 31.8, 0.9, 1.45, 7.1, 1.5, -0.27, -side * 0.38);
    const foot = rig.setPivot(side * 3.6, 7, 0, side * stride * 0.35);
    rig.drawPart(batch, foot, 'block', 0x8b674c, 0, -3.6, 0, 3.6, 7, 3);
    rig.drawPart(batch, foot, 'head', 0xd3a664, 0, -5.5, 1.5, 2.6, 1.5, 3.6);
    const charge = release?.charge ?? Number(casting);
    const lift = side === 1 ? release?.lift ?? 0 : 0;
    const pitch = MathUtils.lerp(-side * stride * 0.3, -0.75, charge);
    const wing = rig.setPivot(side * 8.3, 22.6, 0, MathUtils.lerp(pitch, -1.84, lift),
      side * MathUtils.lerp(0.22, 0.69, Math.max(charge, lift)));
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

export function drawDracthyr(rig, batch, head, stride, casting, team, skin, chestArmor) {
  const body = rig.root.matrix;
  const { scale, scaleDark, belly, gold, horn: hornC, membrane, eye } = skin;
  const tailSwing = stride * 0.5;

  /* ---- 颈：分节圆柱，前倾 0.35 ---- */
  rig.drawPart(batch, body, 'taper', scale, 0, 22.5, 0.5, 3.6, 4.0, 3.6, 0.35);

  // 头角和长吻与头盔共用头部挂点。
  rig.drawPart(batch, head, 'block', scale, 0, 0.00, 0.00, 4.2, 3.6, 5.0);      // 颅骨
  rig.drawPart(batch, head, 'block', scaleDark, 0, 2.50, -0.50, 3.0, 1.4, 3.0);  // 头冠
  rig.drawPart(batch, head, 'block', scale, 0, -1.00, 4.00, 2.4, 2.0, 4.2);      // 长吻
  rig.drawPart(batch, head, 'block', scaleDark, 0, -2.40, 3.80, 2.0, 0.8, 3.6);  // 下颌
  rig.drawPart(batch, head, 'block', scaleDark, 0, 0.10, 6.10, 1.0, 0.5, 0.6);  // 鼻
  /* 双角：两段后掠弯角（深色）+ 金角尖 + 金颊刺；发光黄眼 */
  for (const side of [-1, 1]) {
    rig.drawPart(batch, head, 'taper', hornC, side * 1.4, 2.95, -2.09, 1.4, 3.4, 1.4, -0.55, -side * 0.25);
    rig.drawPart(batch, head, 'taper', hornC, side * 1.4, 5.51, -4.57, 1.0, 3.0, 1.0, -1.15, -side * 0.25);
    rig.drawPart(batch, head, 'taper', gold, side * 1.4, 6.69, -6.38, 0.5, 1.4, 0.5, -1.3, -side * 0.25);
    rig.drawPart(batch, head, 'taper', gold, side * 2.0, 0.00, 0.50, 0.7, 2.0, 0.7, 0, side * (Math.PI / 2 + 0.3));
    rig.drawPart(batch, head, 'block', eye, side * 1.4, 0.50, 2.60, 0.7, 0.6, 0.5);
  }

  /* ---- 躯干：龙胸 + 深色背块 + 米色腹甲（微倾）---- */
  rig.drawPart(batch, body, 'block', scale, 0, 19.5, 0.5, 6.2, 5.0, 4.2);
  rig.drawPart(batch, body, 'block', belly, 0, 15.0, 1.3, 4.4, 5.0, 3.0, 0.06);
  rig.drawPart(batch, body, 'block', scaleDark, 0, 15.0, -1.2, 5.0, 3.0, 3.0);
  /* 金胸边 + 腰带 + 阵营色胸带 */
  if (!chestArmor) rig.drawPart(batch, body, 'block', gold, 0, 21.8, 0.5, 6.4, 0.8, 4.4);
  rig.drawPart(batch, body, 'block', gold, 0, 12.2, 0.8, 5.0, 1.0, 3.4);
  if (!chestArmor) rig.drawPart(batch, body, 'block', team, 0, 20.4, 2.45, 4.0, 1.2, 0.5);
  /* 腹甲鳞片板：4 层叠片 */
  for (let i = 0; i < 4; i++) {
    rig.drawPart(batch, body, 'block', belly, 0, 16.8 - i * 2.0, chestArmor ? 2.67 : 3.0, 4.0 - i * 0.5, 0.9, 0.6);
  }
  /* 背部金鬃刺：5 根后掠 */
  for (let i = 0; i < 5; i++) {
    rig.drawPart(batch, body, 'taper', gold, 0, 21.0 - i * 1.6, -2.8, 0.8, 2.2, 0.8, -0.7, 0);
  }
  /* ---- 背翼：翼骨两段 + 翼膜薄片；读条张开扇动，平时收拢 ---- */
  for (const side of [-1, 1]) {
    const wing = rig.setPivot(side * 3.0, 21.0, -1.8,
      casting ? -0.9 : -0.25, side * (casting ? 0.95 + Math.sin(stride * 6) * 0.08 : 0.5));
    rig.drawPart(batch, wing, 'taper', scaleDark, 0, -3.0, -1.0, 1.4, 6.0, 1.4, 0.2, side * 0.55);
    rig.drawPart(batch, wing, 'taper', scale, side * 2.2, -6.5, -2.0, 1.1, 4.5, 1.1, 0.15, side * 0.8);
    rig.drawPart(batch, wing, 'block', membrane, side * 3.4, -5.5, -1.8, 0.5, 9.0, 9.0, 0, -side * 0.62);
  }

  /* ---- 长尾：链式 6 节 S 形（预计算全局位姿）+ 尾尖金箭簇 ---- */
  for (let i = 0; i < DRACTHYR_TAIL.length; i++) {
    const s = DRACTHYR_TAIL[i];
    rig.drawPart(batch, body, 'taper', i % 2 ? scaleDark : scale,
      s.x, s.y, s.z, s.w, s.h, s.w, s.rx, tailSwing * (0.25 + i * 0.12));
  }
  const fin = DRACTHYR_TAIL[4];
  rig.drawPart(batch, body, 'block', gold, fin.x, fin.y + 1.1, fin.z - 0.6, 0.2, 2.2, 1.2, 0, tailSwing * 0.9);
}

export function drawTree(rig, batch, stride, casting, team, color, outfit, handGlow, release) {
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
    const root = rig.setPivot(side * 3.8, 9, 0, side * stride * 0.35);
    rig.drawPart(batch, root, 'taper', dark, 0, -4.2, 0, 3, 9, 3, -0.14, side * 0.21);
    rig.drawPart(batch, root, 'head', bark, side * 0.8, -7.6, 2.6, 3.2, 1.55, 3.6);
    const charge = release?.charge ?? Number(casting);
    const lift = side === 1 ? release?.lift ?? 0 : 0;
    const pitch = MathUtils.lerp(-side * stride * 0.37, -1.0, charge);
    const branch = rig.setPivot(side * 5.6, 24.3, 0, MathUtils.lerp(pitch, -1.86, lift), side * 0.59);
    rig.drawPart(batch, branch, 'taper', bark, 0, -5.5, 0, 2.55, 12, 2.15, 0, side * 0.12);
    rig.drawPart(batch, branch, 'block', bark, side * 2.5, -8.1, 0.7, 1.6, 6.2, 1.45, 0, side * 0.85);
    rig.drawPart(batch, branch, 'head', newLeaf, side * 2.5, -11.2, 0.9, 3.1, 2.8, 2.5);
    if (handGlow && (!release || side === 1)) rig.drawHandGlow(branch, handGlow, side * 2.5, -11.4, 1.8);
    rig.drawPart(batch, branch, 'head', team, side * 1.0, -0.8, 1.8, 2.55, 1.7, 2.05);
  }
  drawSpecFormGear(rig, batch, 'tree', outfit, headY, headZ);
}
