
import { arc, bar, drawGearParts, gearPalette, gem as disc, panel as visor, part, pin, plate, point, ring } from './gear-parts.js';

// The catalog supplies item identity and colors. Each model below is an original
// assembly in the local coordinates of the head, shoulder, or weapon socket.
function mirror(parts, side = -1) {
  return parts.map(piece => ({ ...piece, x: side * piece.x, rz: side * piece.rz }));
}

function pair(...parts) {
  return [...parts, ...mirror(parts)];
}

function helmet(shell, crest, cheek, seam) {
  const dragonCrest = { ...crest, x: 0, y: 2.16 + crest.y * 0.14, z: 2.54,
    w: crest.w * 0.72, h: crest.h * 0.56, d: Math.min(crest.d, 0.7) };
  const dragonCheek = { ...cheek, x: 2.36 + (cheek.x - 2.25) * 0.5,
    y: 1.15 + cheek.y * 0.5, z: 2.58, w: Math.min(cheek.w * 0.56, 0.98),
    h: Math.min(cheek.h, 3.04) * 0.61, d: 1.2 };
  return {
    silhouette: [...shell, crest, ...pair(cheek)],
    detail: [seam, ...pair(pin(cheek.x, cheek.y + cheek.h * 0.24, cheek.z + cheek.d * 0.48))],
    dragon: {
      silhouette: [dragonCrest, ...pair(dragonCheek)],
      detail: [plate('shade', 0, dragonCrest.y - 0.31, 2.81, dragonCrest.w * 0.69, 0.2, 0.31),
        ...pair(pin(dragonCheek.x, dragonCheek.y + 0.4, 3.2))],
    },
  };
}

const helmets = {
  'wrath-head': helmet(
    [plate('base', 0, 1.02, -0.43, 4.95, 4.65, 4.49),
      arc('shade', 0, 0.12, 2.09, 4.25, 1.68, 0.81)],
    plate('trim', 0, 2.41, 2.14, 2.76, 1.91, 0.66),
    plate('base', 2.36, -0.62, 0.68, 0.98, 3.94, 3.38, 0, -0.12),
    bar('bright', 0, 0.43, 2.61, 1.67, 0.18, 0.18)),
  'judgement-head': helmet(
    [plate('base', 0, 1.28, -0.52, 4.24, 4.0, 3.78),
      visor('shade', 0, -0.82, 1.74, 3.49, 1.49, 0.86)],
    arc('trim', 0, 1.64, 1.73, 4.5, 2.45, 0.95),
    point('base', 2.15, -0.12, 0.78, 0.89, 3.16, 1.52, Math.PI, -0.2),
    point('bright', 0, 2.55, 2.32, 0.65, 1.46, 0.32)),
  'dragonstalker-head': helmet(
    [plate('base', 0, 0.94, -0.81, 3.95, 3.5, 4.67),
      visor('shade', 0, 0.46, 2.25, 2.34, 1.39, 1.12, -0.25)],
    point('trim', 0, 2.53, 1.19, 1.56, 3.45, 1.2, -0.37),
    point('base', 2.08, 0.18, 0.17, 1.25, 3.9, 2.87, -0.52, 0.43),
    visor('bright', 0, 0.28, 2.91, 1.06, 0.42, 0.2)),
  'bloodfang-head': helmet(
    [plate('base', 0, 0.78, -1.17, 4.93, 4.85, 3.75),
      arc('shade', 0, 0.83, 1.24, 4.83, 2.03, 1.03),
      visor('shade', 0, -1.44, 1.98, 3.65, 1.22, 0.5)],
    point('trim', 0, 1.72, 1.88, 1.12, 1.93, 0.37, Math.PI),
    arc('base', 2.15, -0.13, 0.54, 0.94, 3.55, 2.55, 0, -0.3),
    visor('trim', 0, -1.7, 2.27, 1.96, 0.21, 0.13)),
  'transcendence-head': helmet(
    [arc('base', 0, 1.42, -1.16, 4.59, 2.52, 3.26)],
    ring('trim', 0, 2.18, 0.91, 3.69, 3.04, 0.72, -0.17),
    visor('trim', 2.18, 1.0, 0.15, 0.27, 2.14, 1.63, 0, -0.34),
    disc('bright', 0, 2.27, 1.36, 0.37, 0.48, 0.23)),
  'ten-storms-head': helmet(
    [plate('base', 0, 0.5, -0.8, 4.41, 3.29, 4.16),
      arc('shade', 0, -0.37, 1.97, 2.83, 1.41, 1.02, Math.PI)],
    arc('trim', 0, 2.36, 0.88, 5.57, 1.55, 0.76),
    plate('trim', 2.22, -0.13, 0.54, 0.84, 2.9, 2.08, 0, 0.37),
    point('bright', 0, 2.2, 1.42, 0.61, 0.82, 0.21)),
  'netherwind-head': helmet(
    [arc('base', 0, 0.99, -1.05, 5.43, 4.37, 3.5)],
    point('trim', 0, 2.84, 1.29, 2.42, 3.18, 0.72, -0.23),
    arc('base', 2.17, 0.22, 0.33, 1.18, 2.24, 2.38, 0, 0.29),
    ring('bright', 0, 2.32, 1.83, 0.79, 1.19, 0.27)),
  'nemesis-head': helmet(
    [plate('base', 0, 1.02, -0.62, 4.3, 3.6, 4.45),
      point('shade', 0, -0.36, 2.15, 3.04, 1.68, 0.91, Math.PI)],
    visor('trim', 0, 1.63, 2.31, 2.05, 1.79, 0.77),
    point('trim', 2.13, 0.75, 0.54, 1.11, 4.84, 1.53, -0.12, -0.28),
    ring('shade', 0, 1.64, 2.75, 0.98, 0.95, 0.19)),
  'stormrage-head': helmet(
    [plate('base', 0, 0.52, -0.98, 4.67, 3.61, 3.47)],
    arc('trim', 0, 1.58, 1.18, 4.58, 1.5, 2.76, -0.23),
    point('base', 2.04, 1.16, -0.39, 1.33, 4.21, 2.26, -0.59, -0.48),
    point('bright', 0, 1.68, 2.63, 0.72, 1.38, 0.35)),
  'pale-rider-head': helmet(
    [plate('base', 0, 0.82, -0.55, 5.15, 4.0, 4.49),
      plate('shade', 0, -0.82, 1.72, 4.0, 1.72, 1.23)],
    point('trim', 0, 2.86, 1.46, 2.5, 2.79, 0.8, 0.28),
    arc('base', 2.31, -0.29, 0.42, 0.86, 2.93, 2.55, 0, 0.22),
    bar('bright', 0, 0.42, 2.6, 2.08, 0.2, 0.18)),
  'netherwalker-head': helmet(
    [plate('base', 0, 0.77, -1.1, 4.27, 3.51, 2.74),
      bar('shade', 0, 0.25, 1.66, 3.48, 0.64, 0.56)],
    arc('trim', 0, 1.7, 1.99, 3.37, 2.77, 0.47, Math.PI),
    point('base', 2.15, 0.68, 0.83, 0.76, 3.89, 1.34, 0.08, 0.51),
    bar('bright', 0, 0.97, 2.35, 1.41, 0.18, 0.23, 0, 0.19)),
  'earth-warder-head': helmet(
    [plate('base', 0, 0.93, -0.65, 4.91, 3.53, 4.08)],
    plate('trim', 0, 1.94, 2.02, 2.36, 1.75, 1.02, 0, Math.PI / 4),
    plate('base', 2.21, 0.01, 0.92, 1.29, 2.62, 2.58, 0, -0.25),
    disc('bright', 0, 1.91, 2.66, 0.49, 0.65, 0.24)),
  'august-acolyte-head': helmet(
    [plate('base', 0, 0.81, -0.99, 4.76, 4.0, 3.89)],
    arc('trim', 0, 1.59, 0.91, 5.32, 1.54, 1.8),
    visor('base', 2.24, -0.4, -0.39, 0.69, 3.02, 2.38, 0, -0.18),
    plate('bright', 0, 1.82, 1.77, 1.35, 0.47, 0.19)),
};

function pauldron(shell, hanging, badge, joints) {
  const silhouette = [shell, hanging, badge];
  const detail = [joints, pin(shell.x - 0.45, shell.y + 0.04, shell.z + shell.d / 2),
    pin(shell.x + 0.54, shell.y - 0.22, shell.z + shell.d / 2)];
  function fitDragon(piece) {
    return { ...piece, x: piece.x * 0.74 + 0.18, y: piece.y * 0.77, z: Math.max(0.47, piece.z * 0.60 + 0.65),
      w: piece.w * 0.71, h: piece.h * 0.75, d: piece.d * 0.62 };
  }
  return { silhouette, detail, dragon: { silhouette: silhouette.map(fitDragon), detail: detail.map(fitDragon) } };
}

const shoulders = {
  'wrath-shoulder': pauldron(plate('base', 0.4, 0.75, 0.03, 4.8, 3.45, 4.09, 0, -0.31),
    plate('shade', 0.99, -1.06, 0.24, 3.6, 1.7, 3.69, 0, -0.33),
    point('trim', 1.54, 1.65, 1.74, 1.87, 2.53, 1.0, 0, -0.52),
    visor('bright', 0.92, -0.51, 2.14, 2.67, 0.31, 0.29, 0, -0.31)),
  'judgement-shoulder': pauldron(arc('base', 0.36, 0.72, 0.07, 4.69, 2.69, 4.31),
    plate('shade', 0.58, -0.99, 0.57, 3.53, 2.18, 3.08, 0, -0.24),
    disc('trim', 0.35, 0.39, 2.30, 0.82, 0.96, 0.42),
    ring('bright', 0.35, 0.39, 2.59, 1.41, 1.57, 0.25)),
  'dragonstalker-shoulder': pauldron(plate('base', 0.31, 0.26, 0.27, 4.4, 2.66, 4.19, 0, -0.18),
    arc('shade', 1.04, -0.95, 0.37, 2.93, 1.78, 3.96, 0, -0.39),
    point('trim', 1.22, 1.39, 0.51, 2.42, 3.19, 2.17, -0.2, -0.66),
    arc('bright', 0.54, 0.28, 2.48, 2.31, 0.53, 0.35, 0, -0.34)),
  'bloodfang-shoulder': pauldron(plate('base', 0.49, 0.21, 0.08, 3.73, 2.07, 3.28, 0.15, -0.42),
    point('shade', 1.0, -1.17, 0.53, 2.52, 2.73, 2.36, Math.PI, 0.22),
    point('trim', 1.02, 0.58, 1.62, 1.04, 2.03, 0.54, Math.PI, 0.46),
    bar('bright', 0.72, -0.46, 1.86, 1.57, 0.18, 0.19, 0, -0.42)),
  'transcendence-shoulder': pauldron(arc('base', 0.24, 0.61, 0.28, 3.77, 1.93, 3.17, 0, 0.31),
    visor('shade', 0.36, -1.56, 1.05, 2.29, 3.73, 1.18, -0.18, 0.19),
    ring('trim', 0.72, 0.46, 2.01, 1.83, 1.72, 0.54),
    disc('bright', 0.73, 0.46, 1.99, 0.39, 0.5, 0.29)),
  'ten-storms-shoulder': pauldron(arc('base', 0.27, 0.52, 0.13, 4.59, 2.67, 3.63, 0, -0.35),
    plate('shade', 1.19, -0.88, 0.34, 3.01, 1.77, 3.21, 0, -0.29),
    arc('trim', 1.19, 1.24, 1.68, 2.61, 2.7, 0.78, 0, -0.41),
    point('bright', 1.46, 0.67, 2.19, 0.71, 1.27, 0.23, 0, -0.47)),
  'netherwind-shoulder': pauldron(point('base', 0.53, 1.02, 0.04, 3.76, 3.96, 3.02, -0.31, -0.60),
    arc('shade', 0.61, -0.55, 0.63, 2.88, 1.69, 2.48),
    disc('trim', 0.61, 0.22, 1.84, 0.68, 1.15, 0.48, 0, -0.42),
    arc('bright', 0.56, 0.24, 2.19, 1.42, 1.07, 0.22)),
  'nemesis-shoulder': pauldron(plate('base', 0.5, 0.3, 0.05, 4.25, 2.61, 3.81, 0, 0.21),
    point('shade', 0.57, -1.04, 0.9, 2.93, 2.6, 2.13, Math.PI, -0.2),
    arc('trim', 1.24, 1.04, 0.34, 2.98, 3.6, 1.69, -0.26, 0.26),
    bar('bright', 0.43, -0.56, 2.04, 2.05, 0.29, 0.24, 0, 0.22)),
  'stormrage-shoulder': pauldron(arc('base', 0.36, 0.39, 0.05, 4.66, 2.39, 3.44, 0, -0.2),
    point('shade', 1.18, -0.61, 0.58, 2.47, 3.11, 2.05, Math.PI, -0.58),
    point('trim', 1.22, 1.06, 1.36, 2.45, 2.92, 1.34, 0, -0.78),
    point('bright', 1.22, 0.78, 2.17, 0.44, 1.81, 0.22, 0, -0.76)),
  'pale-rider-shoulder': pauldron(plate('base', 0.47, 0.32, 0.08, 5.18, 2.6, 3.95, 0, -0.22),
    plate('shade', 0.95, -1.22, 0.47, 3.91, 1.89, 3.48, 0, -0.32),
    plate('trim', 1.12, 0.87, 1.64, 2.38, 1.92, 1.2, 0, -0.74),
    bar('bright', 0.63, -0.89, 2.25, 2.87, 0.34, 0.23, 0, -0.21)),
  'netherwalker-shoulder': pauldron(point('base', 0.51, 0.51, 0.16, 4.22, 3.44, 3.51, 0, -0.71),
    plate('shade', 0.72, -0.54, 0.52, 3.43, 1.81, 2.57, 0, 0.43),
    arc('trim', 1.43, 0.91, 1.47, 2.31, 2.32, 0.77, 0, -0.86),
    bar('bright', 0.94, 0.56, 2.01, 1.89, 0.25, 0.21, 0, -0.65)),
  'earth-warder-shoulder': pauldron(plate('base', 0.38, 0.38, 0.18, 4.41, 2.66, 3.69, 0, -0.38),
    plate('shade', 0.84, -0.86, 0.69, 2.96, 1.56, 2.31, 0, -0.16),
    plate('trim', 0.57, 0.34, 2.05, 1.45, 1.33, 0.42, 0, 0.76),
    disc('bright', 0.57, 0.34, 2.29, 0.42, 0.44, 0.23)),
  'august-acolyte-shoulder': pauldron(arc('base', 0.39, 0.4, 0.04, 3.67, 2.45, 3.91, 0, -0.27),
    visor('shade', 0.76, -1.24, 0.72, 2.29, 2.8, 1.52, 0, -0.31),
    visor('trim', 0.63, 0.25, 1.83, 2.81, 0.71, 0.36, 0, -0.19),
    arc('bright', 0.49, -0.63, 1.57, 1.64, 0.59, 0.19, 0, -0.28)),
};

const weapon = (silhouette, detail) => ({ silhouette, detail });
const shaft = (y, h, w = 0.95) => bar('shade', 0, y, 0, w, h, w);
function wraps(y, span, w) {
  return [-1, 0, 1].map(step => bar('trim', 0, y + step * span, 0, w, 0.24, w, 0, 0.18));
}

function pairedWeapon(parts, detail, handedness) {
  return weapon(mirror(parts, handedness), mirror(detail, handedness));
}

const glaive = [
  shaft(0, 3.0, 1.25),
  arc('base', 1.46, 3.92, 0, 3.65, 8.2, 0.86, 0, -0.44),
  arc('base', 1.98, -3.57, 0, 3.0, 6.94, 0.81, 0, Math.PI + 0.51),
  point('trim', 3.25, 5.09, 0.1, 1.34, 5.15, 0.67, 0, -0.35),
  point('trim', 3.4, -4.67, 0.1, 1.34, 4.34, 0.65, 0, Math.PI + 0.35),
];
const glaiveDetail = [arc('bright', 2.28, 2.72, 0.45, 1.45, 2.61, 0.26, 0, -0.42),
  arc('shade', 2.2, -2.47, 0.43, 1.62, 2.74, 0.26, 0, Math.PI + 0.5), ...wraps(0, 0.53, 1.28)];
const claw = [
  plate('base', 0.13, 0.24, 1.0, 3.08, 2.48, 1.09, 0, -0.17),
  point('trim', 0.67, 2.5, 1.46, 1.38, 4.72, 0.69, 0.29, -0.24),
  point('trim', -0.79, 1.98, 1.42, 0.85, 3.71, 0.6, 0.35, 0.08),
];
const clawDetail = [plate('shade', 1.27, -0.27, 1.28, 0.63, 1.59, 0.42, 0, -0.26),
  bar('bright', 0.68, 2.23, 1.89, 0.27, 2.17, 0.25, 0.29, -0.24), pin(-0.51, 0.42, 1.71, 0.23)];

const weapons = {
  19019: weapon([shaft(0, 3.5), plate('base', 0.07, 1.69, 0, 4.75, 0.81, 1.14, 0, -0.28),
    point('trim', 0, 7.6, 0, 1.69, 11.57, 0.61)],
  [bar('base', 0, 7.11, 0.34, 0.27, 9.34, 0.22), arc('bright', 1.36, 1.99, 0.68, 1.69, 0.57, 0.21, 0, -0.29),
    ...wraps(-0.1, 0.65, 1.03)]),
  17182: weapon([shaft(4.95, 19.1, 1.28), plate('base', 0, 13.88, 0, 5.55, 4.68, 4.5),
    plate('trim', 0, 12.02, 0, 5.77, 0.88, 4.67), plate('trim', 0, 15.43, 0, 4.43, 1.02, 4.72)],
  [plate('shade', 0, 13.75, 2.44, 3.39, 2.51, 0.5), ...pair(pin(1.84, 12.02, 2.43, 0.27),
    pin(1.55, 15.46, 2.44, 0.26)), ...wraps(0.2, 0.94, 1.42)]),
  22631: weapon([shaft(-0.34, 19, 1.05), arc('base', 0.56, 10.52, 0, 3.04, 3.76, 0.81, 0, -0.37),
    disc('trim', -0.44, 11.6, 0.16, 0.9, 1.19, 0.67)],
  [plate('bright', -0.41, 11.41, 0.62, 0.8, 0.8, 0.29, 0, -0.21),
    bar('trim', 0, 8.4, 0, 1.36, 0.37, 1.38), ...wraps(0, 0.68, 1.16)]),
  18713: weapon([bar('shade', 0, 0, 0, 0.84, 4.3, 0.94),
    arc('base', -0.99, 4.08, 0, 1.87, 6.17, 0.81, 0, 0.33),
    arc('base', -1.5, -4.38, 0, 1.65, 6.56, 0.76, 0, Math.PI - 0.28),
    bar('trim', -2.46, -0.25, 0, 0.18, 13.6, 0.19)],
  [point('trim', -1.54, 4.97, 0.46, 0.75, 2.98, 0.25, 0, 0.37),
    point('trim', -1.9, -5.41, 0.45, 0.65, 2.66, 0.24, 0, Math.PI - 0.26),
    ...wraps(0, 0.67, 0.93)]),
  22691: weapon([shaft(0, 5.0, 1.16), arc('base', 0, 2.55, 0, 6.21, 1.64, 1.36, Math.PI),
    plate('trim', 0, 9.35, 0, 3.65, 13.3, 0.9), point('trim', -0.55, 15.42, 0, 2.46, 3.18, 0.84, 0, 0.21)],
  [plate('shade', 0, 8.66, 0.51, 1.41, 10.67, 0.23),
    pin(0, 3.62, 0.69, 0.36), ...wraps(-0.47, 0.77, 1.31)]),
  18816: weapon([shaft(0, 2.76, 0.85), plate('base', 0.23, 1.37, 0, 2.83, 0.78, 1.06),
    arc('trim', 0.78, 4.0, 0, 2.42, 4.87, 0.56, 0, -0.32)],
  [point('shade', 0.62, 3.84, 0.34, 0.54, 2.75, 0.16, 0, -0.38), pin(0.23, 1.36, 0.63, 0.22),
    ...wraps(-0.05, 0.43, 0.96)]),
  17068: weapon([shaft(3.49, 10.48), arc('trim', 1.65, 7.23, 0, 3.99, 4.68, 0.72, 0, -0.47),
    plate('base', -0.46, 6.82, 0, 2.13, 2.58, 1.14, 0, 0.27)],
  [arc('shade', 1.39, 7.26, 0.39, 1.51, 2.72, 0.25, 0, -0.46), pin(-0.22, 7.12, 0.62, 0.24),
    ...wraps(0, 0.57, 1.06)]),
  32837: pairedWeapon(glaive, glaiveDetail, 1),
  32838: pairedWeapon(glaive, glaiveDetail, -1),
  32375: weapon([arc('base', 0, 0, 0, 6.06, 8.78, 0.84),
    plate('shade', 0, -1.19, 0.45, 5.11, 4.74, 0.48),
    ring('trim', 0.39, 1.28, 0.65, 2.61, 2.26, 0.74)],
  [...pair(arc('trim', 2.04, -0.26, 0.61, 0.72, 4.93, 0.24, 0, -0.12),
    pin(1.97, -2.17, 0.79, 0.24)), disc('bright', 0.39, 1.28, 0.8, 0.48, 0.61, 0.29)]),
  34334: weapon([bar('shade', 0, 0, 0, 0.93, 3.86, 0.94),
    ...[-1, 1].map(end => arc('trim', -1.66, end * 4.36, 0, 2.26, 6.74, 0.88, 0, end * 0.57)),
    bar('bright', -3.67, 0, 0, 0.18, 13.57, 0.18)],
  [...[-1, 1].map(end => disc('base', -2.26, end * 4.1, 0.4, 0.63, 1.1, 0.25, 0, end * 0.44)),
    ring('base', -0.38, 0, 0.44, 1.17, 2.27, 0.32), ...wraps(0, 0.56, 1.03)]),
  49623: weapon([shaft(4.46, 15.97, 1.17), point('trim', 2.79, 10.74, 0, 5.93, 7.63, 0.94, 0, -0.55),
    plate('base', -0.93, 10.61, 0, 3.86, 2.99, 1.32, 0, 0.27)],
  [point('shade', 2.55, 10.57, 0.55, 1.79, 4.55, 0.25, 0, -0.55),
    ring('bright', 0.37, 10.52, 0.75, 1.31, 1.33, 0.29), ...wraps(0.15, 0.85, 1.31)]),
  46017: weapon([shaft(2.73, 9.21), disc('base', 0, 7.95, 0, 1.43, 2.06, 1.37),
    arc('trim', 0, 8.83, 0.28, 3.77, 2.3, 2.01, Math.PI)],
  [ring('bright', 0, 8.37, 1.38, 1.52, 1.77, 0.29),
    bar('trim', 0, 5.83, 0, 1.41, 0.47, 1.42), ...wraps(0.11, 0.62, 1.05)]),
  19106: weapon([shaft(-0.05, 24.94, 1.12), point('trim', 0, 14.05, 0, 2.08, 6.18, 0.68),
    arc('base', 0, 10.65, 0, 2.66, 1.28, 1.31, Math.PI)],
  [bar('bright', 0, 13.8, 0.4, 0.26, 4.17, 0.21), bar('trim', 0, -11.38, 0, 1.35, 0.54, 1.38),
    ...wraps(0.22, 1.05, 1.26)]),
  18203: pairedWeapon(claw, clawDetail, 1),
  18202: pairedWeapon(claw, clawDetail, -1),
  19361: weapon([plate('base', 0, -1.09, 0, 1.83, 11.11, 2.74),
    arc('trim', 0, 4.08, 0.28, 11.08, 2.99, 1.29),
    bar('shade', 0, 2.75, 0.59, 10.34, 0.21, 0.21)],
  [bar('bright', 0, 2.3, 1.18, 0.39, 5.78, 0.37), ...pair(pin(2.94, 3.92, 0.96, 0.29)),
    plate('shade', 0, -4.1, 1.38, 1.18, 3.1, 0.31)]),
  19368: weapon([plate('base', 0, -2.33, 0.54, 2.02, 10.19, 2.9),
    bar('shade', 0, 4.12, -0.44, 1.69, 8.63, 1.75),
    plate('trim', 0, 7.91, -0.43, 2.45, 1.25, 2.3)],
  [bar('trim', 0, 3.86, -0.4, 1.99, 0.64, 2.01), ...pair(pin(0.72, -3.46, 2.04, 0.2)),
    bar('bright', 0, 0.53, 1.58, 0.48, 1.78, 0.33)]),
  19861: weapon([shaft(1.46, 6.84, 0.71), disc('trim', 0, 5.53, 0, 0.81, 1.47, 0.74),
    arc('base', 0.31, 4.84, 0, 1.83, 1.69, 1.23, 0, -0.45)],
  [point('bright', 0, 5.52, 0.63, 0.41, 1.4, 0.19), ...wraps(0.19, 0.5, 0.86)]),
  19366: weapon([plate('base', 0, 0.39, 0, 2.33, 0.83, 1.88),
    ring('trim', 0, 1.68, 0.14, 2.77, 2.48, 0.76, 0, -0.42),
    disc('shade', 0, 1.63, 0.09, 0.86, 0.94, 0.81)],
  [disc('bright', 0.23, 1.94, 0.71, 0.36, 0.41, 0.23),
    bar('bright', 0, 0.31, 1.01, 1.32, 0.17, 0.19)]),
};

export function classicGearModel(item) {
  if (!item?.source) return undefined;
  if (item.grip) return weapons[item.source.itemId];
  if (item.geometry?.slot === 'head') return helmets[item.id];
  if (item.geometry?.slot === 'shoulder') return shoulders[item.id];
  return undefined;
}

export function hasClassicGear(outfit) {
  return !!(classicGearModel(outfit?.head) || classicGearModel(outfit?.shoulder)
    || classicGearModel(outfit?.mainHand) || classicGearModel(outfit?.offHand));
}

export function drawClassicGear(rig, batch, anchor, item, dragon = false, side = 1) {
  const model = classicGearModel(item);
  if (!model) return false;
  const mesh = dragon ? model.dragon : model;
  const materials = gearPalette(item);
  drawGearParts(rig, batch, anchor, materials, mesh.silhouette, side);
  if (rig.equipmentDetail) drawGearParts(rig, batch, anchor, materials, mesh.detail, side);
  return true;
}
