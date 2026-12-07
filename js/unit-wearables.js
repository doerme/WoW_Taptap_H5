
import { drawClassicGear, hasClassicGear } from './classic-gear-models.js';
import { drawSpecChest, drawSpecCloak, drawSpecGlove, drawSpecHelmet, drawSpecLegs, drawSpecShoulder } from './spec-armor-models.js';
import { drawSpecWeapon } from './spec-weapon-models.js';

const PLATE = 0xbecbd0;
const GRIP = 0x594737;

export function hasDetailedEquipment(outfit) {
  return hasClassicGear(outfit) || Object.values(outfit).some(item => item?.kit);
}

export function drawHelmet(rig, batch, anchor, item, dragon) {
  if (item.kit) return drawSpecHelmet(rig, batch, anchor, item, dragon);
  if (drawClassicGear(rig, batch, anchor, item, dragon)) return;
  const { width, length, trim } = item.geometry;
  if (!dragon) {
    const hood = item.armorType === 'cloth';
    const full = trim === 'split' || trim === 'point';
    rig.drawPart(batch, anchor, hood ? 'panel' : 'head', item.color,
      0, 0.95, -0.58, (hood ? 7.6 : 3.8) * width, (hood ? 4.4 : 2.8) * length, hood ? 3 : 3.3);
    rig.drawPart(batch, anchor, 'panel', item.trim, 0, 1.65, 2.3, 5.9 * width, 0.52 * length, 0.63);
    if (full && !hood) {
      rig.drawPart(batch, anchor, 'panel', item.color, 0, -0.65, 2.9, 4.3 * width, 1.1 * length, 0.68);
    }
  } else {
    rig.drawPart(batch, anchor, 'panel', item.trim, 0, 1.88, 2.83, 3.13 * width, 0.63 * length, 0.55);
  }
  for (const side of [-1, 1]) {
    const x = side * (dragon ? 2.35 : 2.65) * width;
    rig.drawPart(batch, anchor, 'panel', item.color, x, dragon ? 0.6 : 0, dragon ? 2.55 : 0.45,
      dragon ? 0.68 : 1.1, (dragon ? 1.85 : 3.35) * length, dragon ? 1.4 : 3.3, 0, -side * 0.17);
  }
  if (trim === 'point' || trim === 'inlay') {
    rig.drawPart(batch, anchor, 'blade', item.trim, 0, 2.2, dragon ? 2.9 : 2.67,
      0.97 * width, 1.15 * length, 0.4);
  }
}

export function drawChestArmor(rig, batch, anchor, item, width, dragon) {
  if (item.kit) return drawSpecChest(rig, batch, anchor, item, width, dragon);
  const { width: cut, length, trim } = item.geometry;
  const depth = dragon ? 3.08 : 3.55;
  const middle = dragon ? 19 : 18.6;
  const heavy = item.armorType === 'plate' || item.armorType === 'mail';
  const span = width * cut * (dragon ? 0.87 : 0.91);
  rig.drawPart(batch, anchor, 'panel', item.color, 0, middle, depth, span, 5.4 * length, heavy ? 1.2 : 0.75);
  if (heavy || trim === 'scale' || trim === 'band') {
    for (let row = 0; row < (trim === 'scale' ? 3 : 2); row++) {
      rig.drawPart(batch, anchor, 'panel', row ? item.color : item.trim,
        0, middle - 2.25 - row * 1.18, depth + 0.25, span * (0.76 - row * 0.08), 1.4 * length, 0.65, 0.1);
    }
  } else {
    for (const side of [-1, 1]) {
      rig.drawPart(batch, anchor, 'panel', item.trim, side * span * 0.25, middle, depth + 0.64,
        trim === 'inlay' ? 1.15 : 0.6, 4.28 * length, 0.35, 0, side * (trim === 'lapel' ? 0.48 : 0.22));
    }
  }
  if (!dragon) {
    rig.drawPart(batch, anchor, 'panel', item.color, 0, middle - 0.4, -2.98, span * 0.93, 5.6 * length, 0.77);
  }
}

export function drawPauldron(rig, batch, arm, item, side, dragon) {
  if (item.kit) return drawSpecShoulder(rig, batch, arm, item, side, dragon);
  if (drawClassicGear(rig, batch, arm, item, dragon, side)) return;
  const { width, length, trim } = item.geometry;
  const rigid = item.armorType === 'plate' || item.armorType === 'mail';
  const span = (dragon ? 2.28 : rigid ? 4.2 : 3.35) * width;
  const depth = dragon ? 2.5 : 3.9;
  const forward = dragon ? 0.65 : 0;
  rig.drawPart(batch, arm, 'panel', item.color, side * 0.35, 0.06, forward,
    span, (rigid ? 3 : 2) * length, depth, 0, side * (trim === 'point' ? 0.49 : 0.24));
  const lames = trim === 'scale' || trim === 'split' ? 2 : 1;
  for (let i = 0; i < lames; i++) {
    rig.drawPart(batch, arm, 'panel', i === 0 ? item.trim : item.color, side * (0.52 + i * 0.16),
      -0.68 - i * 1.05, forward + depth * 0.43, span * (0.83 - i * 0.2), 0.88 * length, 0.48,
      0, side * (trim === 'lapel' ? 0.5 : 0.22));
  }
}

export function drawLegArmor(rig, batch, hip, knee, item, dragon, robe) {
  if (item.kit) return drawSpecLegs(rig, batch, hip, knee, item, dragon, robe);
  const { width, length, trim } = item.geometry;
  const depth = dragon ? 1.35 : 1.92;
  const span = (dragon ? 2.24 : 3.12) * width;
  if (!robe) {
    rig.drawPart(batch, hip, 'panel', item.color, 0, -2.38, depth, span, 3.9 * length, 0.85, -0.08);
    if (trim === 'lapel' || trim === 'split') {
      rig.drawPart(batch, hip, 'panel', item.trim, 0.5, -2.24, depth + 0.49, 0.58, 3.1 * length, 0.39, 0, -0.23);
    }
  }
  // For robes only the lower edges extend beyond the hem.
  rig.drawPart(batch, knee, 'panel', item.color, 0, robe ? -3.55 : -1.86, depth * (robe ? 0.66 : 0.8),
    span * 0.85, (robe ? 1.74 : 3.71) * length, 0.75);
  if (!robe) {
    rig.drawPart(batch, knee, trim === 'point' ? 'blade' : 'panel', item.trim,
      0, -0.68, depth + 0.25, span * 0.46, (trim === 'band' ? 0.85 : 1.55) * length, 0.49);
  }
}

export function drawGlove(rig, batch, wrist, item, dragon) {
  if (item.kit) return drawSpecGlove(rig, batch, wrist, item, dragon);
  const { width, length, trim } = item.geometry;
  const span = (dragon ? 1.78 : 2.34) * width;
  rig.drawPart(batch, wrist, 'panel', item.color, 0, 0.46, 0, span,
    (dragon ? 1.65 : 2.14) * length, dragon ? 1.6 : 2.42);
  rig.drawPart(batch, wrist, trim === 'point' || trim === 'inlay' ? 'blade' : 'panel', item.trim,
    0, 0.68, dragon ? 0.94 : 1.4, span * 0.66, (trim === 'band' ? 0.58 : 1.26) * length, 0.46);
  if (trim === 'split' || trim === 'scale') {
    rig.drawPart(batch, wrist, 'panel', item.color, 0, 1.57, dragon ? 0.78 : 1.21,
      span * 0.92, 0.69 * length, 0.49);
  }
}

export function drawCloak(rig, batch, anchor, item, width, stride, mounted) {
  if (item.kit) return drawSpecCloak(rig, batch, anchor, item, width, stride, mounted);
  const { width: cut, length: drop, trim } = item.geometry;
  const span = width * 0.85 * cut;
  const length = (mounted ? 7.3 : 15.8) * drop;
  const split = trim === 'split';
  rig.drawPart(batch, anchor, 'panel', item.trim, 0, -0.25, -0.14, span * 0.89, 0.82, 0.61);
  for (const side of [-1, 1]) {
    const swing = stride * 0.095;
    const x = side * span * (split ? 0.28 : 0.244);
    const y = -length * 0.49 + (trim === 'point' ? 0.54 : 0);
    rig.drawPart(batch, anchor, 'panel', item.color, x, y, -0.23 - side * swing,
      span * (split ? 0.43 : 0.51), length, 0.63, 0, side * (split ? 0.085 : -0.035));
    rig.drawPart(batch, anchor, trim === 'point' ? 'blade' : 'panel', item.trim,
      x, trim === 'point' ? -length * 0.91 : -length * 0.88, -0.61 - side * swing,
      span * (trim === 'inlay' ? 0.29 : 0.38), trim === 'point' ? 2.55 : 0.78, 0.29, 0, side * 0.09);
    if (trim === 'scale') {
      rig.drawPart(batch, anchor, 'panel', item.trim, x, -length * 0.51, -0.67, span * 0.31, 2.1, 0.25);
    }
  }
}

export function drawHeldWeapon(rig, batch, anchor, type, item, heavy = false, team = PLATE) {
  if (drawSpecWeapon(rig, batch, anchor, item) || drawClassicGear(rig, batch, anchor, item)) return;
  const cut = item?.geometry.cut ?? 0;
  const body = item?.color ?? GRIP;
  const metal = item?.trim ?? PLATE;
  const scale = heavy ? 1.4 : 1;
  const part = (shape, color, x, y, z, w, h, d, rx = 0, rz = 0) =>
    rig.drawPart(batch, anchor, shape, color, x, y, z, w, h, d, rx, rz);

  switch (type) {
    case 'sword':
    case 'dagger': {
      const length = (type === 'dagger' ? 6.0 : 10.7 * scale) * [1, 0.83, 1.17][cut];
      const width = (type === 'dagger' ? 1.25 : 1.65 * scale) * [1, 1.55, 1.19][cut];
      part('block', body, 0, -0.25, 0, 0.85, 4.1 * scale, 0.9);
      part('panel', body, 0, 1.83 * scale, 0, (4.1 + cut * 0.5) * scale, 0.7, 1, 0, cut === 1 ? -0.2 : 0);
      part('blade', metal, 0, 1.88 * scale + length / 2, 0, width, length, 0.64, 0, cut === 1 ? -0.11 : 0);
      if (cut === 2) {
        for (const side of [-1, 1]) part('blade', metal, side * width * 0.62, length * 0.47, 0.04,
          width * 0.45, length * 0.62, 0.54, 0, side * 0.2);
      }
      break;
    }
    case 'axe':
    case 'mace': {
      const reach = (type === 'axe' ? 8.5 : 8.1) * scale * [1, 0.92, 1.13][cut];
      part('block', body, 0, (reach - 2.8) / 2, 0, 1.06, reach + 2.8, 1.06);
      if (type === 'axe') {
        const width = (3.7 + cut * 0.42) * scale;
        part('blade', metal, width * 0.44, reach, 0, width, (4.2 + cut * 0.85) * scale, 0.78, 0, -0.36);
        if (cut) part('blade', cut === 2 ? metal : body, -width * 0.42, reach + 0.25, 0,
          width * (cut === 2 ? 0.8 : 0.58), 3.5 * scale, 0.8, 0, 0.53);
      } else {
        part(cut === 1 ? 'panel' : 'head', metal, 0, reach, 0, (2.32 + cut * 0.46) * scale, 2.65 * scale, 2.31 * scale);
        if (cut === 2) {
          for (const side of [-1, 1]) part('blade', metal, side * 2.65 * scale, reach, 0,
            1.52 * scale, 3.4 * scale, 1.4, 0, -side * 1.15);
        }
      }
      break;
    }
    case 'glaive':
      part('block', body, 0, 0, 0, 1.4, 3.4, 1.2);
      for (const end of [-1, 1]) {
        const curve = cut === 3 ? -1 : 1;
        const rotation = (end < 0 ? Math.PI : 0) - end * curve * (0.29 + cut * 0.055);
        part('panel', body, curve * 0.61, end * 2.48, 0, 1.29, 4.65, 0.86, 0, rotation);
        part('blade', metal, curve * (1.58 + cut * 0.17), end * (4.17 + cut * 0.37), 0,
          1.72 + cut * 0.28, 6.65 + cut * 0.31, 0.84, 0, rotation);
        if (cut >= 2) part('blade', metal, curve * 2.15, end * 3.2, 0,
          1.21, 3.8, 0.58, 0, rotation + end * curve * 0.29);
      }
      break;
    case 'shield': {
      const height = [7.8, 8.35, 9.1][cut];
      const width = [6.3, 5.55, 7.1][cut];
      part(cut === 0 ? 'shield' : 'panel', body, 0, 0, 0, cut === 0 ? width / 2 : width,
        cut === 0 ? 0.75 : height, cut === 0 ? height / 2 : 0.75, cut === 0 ? Math.PI / 2 : 0);
      part('head', item ? metal : team, 0, cut === 1 ? 1.25 : 0.2, 0.54, 1.48 + cut * 0.24, 1.38, 0.63);
      for (const side of [-1, 1]) {
        if (cut) part('blade', metal, side * width * 0.38, 0.4, 0.42, 0.58, height * 0.74, 0.42, 0, side * 0.11);
      }
      break;
    }
    case 'bow': {
      const reach = [6.06, 5.65, 6.68, 7.3][cut];
      const bend = [1.6, 2.65, 2.36, 2.97][cut];
      part('block', body, 0, 0, 0, 0.9, reach, 1.12);
      for (const side of [-1, 1]) {
        part('panel', body, -bend * 0.48, side * reach * 0.79, 0, 1.12, reach * 0.85, 0.96, 0, -side * 0.41);
        part('blade', metal, -bend, side * reach * 1.19, 0, 0.8, reach * 0.44, 0.63, 0, -side * (cut === 3 ? 0.62 : 0.3));
      }
      part('block', item ? metal : 0xdac497, -bend, 0, 0, 0.22, reach * 2.29, 0.22);
      break;
    }
    case 'staff':
    case 'polearm':
    case 'wand': {
      const length = type === 'wand' ? 7.15 : type === 'polearm' ? 25 : [18.8, 17.4, 20][cut];
      const head = length * (type === 'staff' ? 0.58 : 0.53);
      part('block', body, 0, type === 'wand' ? 1.45 : 0, 0, type === 'wand' ? 0.66 : 0.97, length, 0.93);
      if (type === 'polearm') {
        part('blade', metal, 0, head, 0, 2.55, 5.4, 0.85);
        part('blade', metal, 1.48, head - 1.25, 0, 0.77, 2.53, 0.59, 0, -0.3);
      } else if (type === 'wand') {
        part('blade', metal, 0, length * 0.7, 0, 1.15, 1.95, 1.05);
      } else {
        part(cut === 1 ? 'blade' : 'head', metal, 0, head, 0, 1.51 + cut * 0.22, 1.78 + cut * 0.36, 1.39);
        if (cut === 2) {
          for (const side of [-1, 1]) part('blade', body, side * 1.37, head - 0.51, 0, 1.07, 3.4, 0.69, 0, side * 0.32);
        }
      }
      break;
    }
    case 'focus':
      part('panel', body, 0, 0.52, 0, 2.36, 0.83, 1.86);
      part('head', metal, 0, 1.65, 0, 1.35, 1.45, 1.25);
      break;
    case 'fist':
      part('panel', body, 0, 0.25, 1.08, 3.02, 2.25, 1.25);
      for (let i = -1; i <= 1; i++) {
        const curve = cut === 3 ? -0.16 : 0.16;
        part('blade', metal, i * 1.04, 1.78 + (i === 0 ? 0.58 : 0), 1.42,
          0.64, 2.95 + cut * 0.14, 0.67, 0.26, curve + i * 0.11);
      }
      break;
    case 'crossbow':
    case 'gun':
      part('panel', body, 0, -0.5, 0, 1.75, 10.3, 1.91);
      part('panel', body, 0, -5.18, 0.67, 1.83, 3.09, 2.79, 0.2);
      if (type === 'gun') {
        part('block', metal, 0, 4.18, -0.51, 1.68, 8.7, 1.71);
        part('head', body, 0, 8.32, -0.5, 1.42, 0.74, 1.39);
      } else {
        for (const side of [-1, 1]) {
          part('panel', metal, side * 2.65, 3.75, 0, 5.42, 1.08, 1.3, 0, -side * 0.28);
          part('block', body, side * 2.9, 2.05, 0.08, 5.2, 0.27, 0.27, 0, side * 0.33);
        }
      }
      break;
  }
}
