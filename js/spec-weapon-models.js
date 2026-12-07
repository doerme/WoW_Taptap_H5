import { arc, bar, drawGearParts, edge, gearPalette, gem, hook, kite, panel, pin, plate, point, ring } from './gear-parts.js';

// Local +Y runs from the grip to the weapon head. Crossbows point along the
// same axis so the two-handed rig can share its wrists and aiming pose.
const haft = (y, length, width = 0.92) => bar('shade', 0, y, 0, width, length, width);
const collar = (y, width, tone = 'trim') => plate(tone, 0, y, 0, width, 0.63, width);
const ridge = (y, length, z, width = 0.44) => edge('accent', 0, y, z, width, length, 0.22);
const binding = (width = 1.12, spacing = 0.61) => [-1, 0, 1].map(index =>
  plate('base', 0, index * spacing - 0.12, 0, width, 0.24, width));
const weapon = (silhouette, detail) => ({ silhouette, detail });

const models = {
  breaksword: weapon([
    haft(-0.2, 6.9, 1.27), collar(-3.56, 1.86),
    panel('shade', 0, 2.46, 0, 6.23, 1.24, 1.26, 0, -0.09),
    edge('trim', 0, 11.5, 0, 4.31, 18, 0.89),
    edge('base', 0, 11.1, 0, 2.68, 16.5, 1.12),
  ], [ridge(10.86, 13.21, 0.64), ridge(10.86, 13.21, -0.64),
    kite('accent', 0, 3.15, 0.84, 1.74, 2.47, 0.29), pin(2.2, 2.33, 0.72, 0.24), ...binding(1.37)]),
  gladius: weapon([
    haft(-0.32, 4.64), collar(-2.67, 1.36), plate('base', 0, 1.61, 0, 3.4, 0.91, 1.2),
    edge('trim', 0, 6.36, 0, 2.63, 9.36, 0.66),
  ], [edge('shade', 0, 5.76, 0.42, 0.88, 6.85, 0.38), pin(0, 1.55, 0.72, 0.38), ...binding()]),
  towerShield: weapon([
    kite('trim', 0, -0.1, 0, 7.42, 10.8, 1.02), kite('base', 0, -0.36, 0.53, 6.36, 9.3, 0.65),
    ...[-1, 0, 1].map(side => plate('trim', side * 2.15, 4.51, 0.06, 1.72, 1.84, 1.14)),
    bar('accent', 0, 0.3, 0.92, 0.56, 6.1, 0.25),
  ], [...[-1, 1].flatMap(side => [
    panel('shade', side * 1.86, 0.08, 0.96, 0.79, 5.2, 0.2, 0, -side * 0.15),
    pin(side * 2.72, 2.73, 0.99, 0.26), pin(side * 1.91, -2.47, 0.99, 0.24),
  ]), gem('trim', 0, 1.38, 1.02, 0.93, 1.14, 0.39)]),
  votive: weapon([
    haft(2.61, 10.85), collar(6.15, 1.57),
    ring('trim', 0, 8.3, 0, 3.76, 4.37, 1.53), gem('accent', 0, 8.41, 0, 0.91, 1.31, 1.02),
    kite('base', 0, 10.48, 0, 2.19, 1.25, 1.65),
  ], [...[-1, 1].map(side => bar('base', side * 1.37, 8.26, 0.13, 0.36, 2.51, 0.8, 0, side * 0.23)),
    ring('bright', 0, 6.69, 0, 1.76, 1.62, 0.43, Math.PI / 2), ...binding()]),
  sunShield: weapon([
    ring('trim', 0, 0, 0, 7.34, 7.34, 0.89), plate('base', 0, 0, 0.19, 6.38, 6.38, 0.68),
    gem('accent', 0, 0, 0.64, 1.58, 1.58, 0.95),
    ...[-1, 1].map(side => point('trim', side * 2.9, 0, 0.46, 1.47, 2.98, 0.68, 0, -side * Math.PI / 2)),
  ], [ring('bright', 0, 0, 0.68, 3.83, 3.83, 0.4),
    ...[-1, 1].flatMap(side => [point('trim', 0, side * 2.12, 0.65, 0.62, 1.5, 0.33, 0, side < 0 ? Math.PI : 0),
      pin(side * 1.74, 1.74, 0.71, 0.24), pin(side * 1.74, -1.74, 0.71, 0.24)])]),
  sunMaul: weapon([
    haft(3.8, 17.8, 1.24), collar(-4.81, 1.83),
    plate('base', 0, 11.93, 0, 4.55, 4.57, 3.14),
    ...[-1, 1].map(side => kite('trim', side * 3.52, 11.92, 0, 3.79, 5.27, 2.57, 0, -side * Math.PI / 2)),
    gem('accent', 0, 11.93, 1.66, 1.43, 1.43, 1.01),
  ], [ring('bright', 0, 11.93, 1.79, 3.39, 3.35, 0.45), ring('trim', 0, 11.93, -1.79, 3.33, 3.33, 0.4),
    pin(2.94, 12.8, 1.14, 0.31), pin(-2.94, 11.04, 1.14, 0.31), ...binding(1.42)]),
  sightbow: weapon([
    panel('base', 0, -2.04, 0.45, 2.25, 10.56, 2.69), bar('shade', 0, 2.92, 0, 1.22, 11.18, 1.57),
    ...[-1, 1].flatMap(side => [edge('trim', side * 3.48, 4.23, -0.24, 1.6, 7.47, 0.84, 0, side * 1.41),
      bar('accent', side * 3.25, 2.24, -0.19, 0.2, 6.87, 0.22, 0, side * 1.26)]),
    ring('shade', 0, 0.54, -1.35, 1.64, 1.8, 2.66, Math.PI / 2),
  ], [ring('accent', 0, 1.94, -1.35, 1.61, 1.61, 0.21, Math.PI / 2),
    edge('bright', 0, 4.72, -0.95, 0.43, 6.51, 0.33), collar(-5.77, 2.18),
    pin(0.73, -3.25, 1.69, 0.23), pin(-0.73, -3.25, 1.69, 0.23)]),
  harpoon: weapon([
    haft(-0.63, 26, 1.09), collar(10.72, 1.75), edge('trim', 0, 15.57, 0, 2.6, 9.25, 0.8),
    hook('base', 0.97, 12.69, 0, 2.81, 5.62, 0.73, 0, -0.16),
    hook('trim', -0.57, 10.67, 0.17, 1.77, 4.02, 0.59, 0, Math.PI - 0.21),
  ], [ridge(15.2, 5.74, 0.48), collar(-12.8, 1.45, 'base'), ...binding(1.48, 1.03)]),
  antlerBow: weapon([
    haft(0, 4.94, 1.02),
    ...[-1, 1].flatMap(end => [
      panel('base', -0.64, end * 3.51, 0, 1.46, 3.04, 1.3, 0, end * 0.56),
      edge('trim', -2.42, end * 5.69, 0, 1.32, 5.84, 0.86, 0, end * 0.75 + (end < 0 ? Math.PI : 0)),
      point('trim', -4.02, end * 6.98, 0, 0.86, 2.32, 0.79, 0, -end * 0.33 + (end < 0 ? Math.PI : 0)),
    ]), bar('accent', -4.46, 0, 0, 0.19, 14.35, 0.19),
  ], [...[-1, 1].flatMap(end => [plate('accent', -1.52, end * 4.53, 0, 1.45, 0.52, 1.09, 0, end * 0.66),
    pin(-0.62, end * 2.78, 0.63, 0.31)]), ...binding(1.26)]),
  venom: weapon([
    haft(-0.26, 3.55, 0.81), collar(1.58, 2),
    hook('trim', 0.43, 4.48, 0, 2.11, 6.47, 0.64), hook('shade', 0.49, 4.27, 0, 1.3, 5.1, 0.81),
    gem('accent', 0.5, 3.16, 0.46, 0.45, 1.05, 0.32),
  ], [edge('accent', 0.05, 5.12, 0.4, 0.41, 3.1, 0.23, 0, 0.23), pin(0.46, 1.94, 0.56, 0.23), ...binding(0.99)]),
  shade: weapon([
    haft(-0.15, 3.87, 0.82), edge('base', 0, 1.69, 0, 1.08, 3.16, 0.92, 0, 1.1),
    edge('trim', -0.21, 5.75, 0, 1.7, 8.79, 0.67, 0, 0.12),
    point('accent', 0.75, 4.27, 0, 1.22, 4.88, 0.48, 0, -0.25),
  ], [ridge(5.67, 5.39, 0.38, 0.28), gem('bright', 0, -2.17, 0, 0.48, 0.7, 0.48), ...binding(0.96)]),
  scales: weapon([
    haft(0.3, 23), collar(10.32, 1.51), ring('trim', 0, 12.19, 0, 2.48, 2.78, 0.76),
    bar('trim', 0, 11.97, 0, 7.32, 0.37, 0.51),
    ...[-1, 1].flatMap(side => [ring('base', side * 3.05, 10.14, 0, 1.53, 3.68, 0.45),
      plate('accent', side * 3.05, 8.68, 0, 2.41, 0.56, 1.55)]),
  ], [gem('accent', 0, 12.25, 0.05, 0.49, 0.63, 0.48), collar(8.97, 1.22), ...binding(1.14, 0.88)]),
  mindWand: weapon([
    haft(1.57, 7.16, 0.66), arc('trim', 0, 5.64, 0, 2.68, 2.47, 0.96, 0, Math.PI),
    gem('accent', 0, 6.65, 0, 0.7, 1.47, 0.6),
  ], [ridge(6.42, 2.03, 0.4, 0.23), collar(4.27, 1.01, 'base'), ...binding(0.83)]),
  voidEye: weapon([
    plate('shade', 0, -0.06, 0, 2.4, 1.29, 2.16),
    ring('trim', 0, 2.21, 0.05, 4.16, 2.74, 0.88), gem('accent', 0, 2.21, 0.27, 1.03, 0.94, 0.79),
    point('base', 0, 3.5, 0.05, 1.19, 1.43, 0.63),
  ], [bar('shade', 0, 2.2, 0.98, 0.23, 1.24, 0.21), pin(1.58, 2.21, 0.49, 0.21), pin(-1.58, 2.21, 0.49, 0.21)]),
  tideMace: weapon([
    haft(2.58, 10.49), collar(5.86, 1.5, 'base'),
    arc('trim', 0, 8.32, 0, 4.24, 3.47, 2.0, 0, Math.PI),
    gem('accent', 0.05, 8.92, 0, 0.9, 1.35, 0.88), point('base', 0.17, 10.28, 0, 1.65, 1.22, 0.87),
  ], [ring('bright', 0, 7.07, 0, 2.78, 2.78, 0.46, Math.PI / 2), collar(-2.4, 1.28), ...binding()]),
  tideShield: weapon([
    kite('trim', 0, -0.25, 0, 6.59, 8.24, 1), kite('base', 0, -0.11, 0.48, 5.28, 6.83, 0.85),
    arc('accent', 0, 0.86, 1.03, 4.91, 2.17, 0.35, 0, -0.31),
    gem('accent', 0.35, 2.54, 0.83, 0.67, 0.8, 0.45),
  ], [arc('trim', 0, -0.71, 0.99, 3.81, 1.47, 0.29, 0, -0.31),
    arc('bright', 0, -1.98, 0.93, 2.69, 1.14, 0.25, 0, -0.31), pin(-2.06, 1.78, 0.83, 0.25)]),
  stormStaff: weapon([
    haft(0.27, 22.2, 1.17), plate('base', 0, 10.81, 0, 2.63, 5.15, 1.73),
    edge('accent', 0.36, 13.18, 0.34, 1.19, 5.97, 0.98, 0, -0.25),
    ...[-1, 1].map(side => bar('trim', side * 1.98, 11.26, 0.09, 1.03, 5.37, 1.22, 0, -side * 0.14)),
  ], [...[-1, 1].map(side => ring('accent', side * 2.24, 13.05, 0, 1.16, 1.16, 0.43, Math.PI / 2)),
    ridge(10.46, 3.56, 0.94), collar(7.4, 1.68), ...binding(1.39, 0.93)]),
  stormAxe: weapon([
    haft(2.25, 10.85, 1.08), collar(5.78, 1.47),
    hook('trim', 2.42, 7.73, 0, 4.87, 5.36, 0.97, 0, -0.62),
    point('base', -1.12, 8.07, 0, 2.78, 3.04, 1.05, 0, 0.78),
    edge('accent', 1.25, 7.61, 0.6, 1.12, 3.91, 0.42, 0, 0.6),
  ], [plate('shade', 0.03, 7.6, 0.65, 1.42, 2.63, 0.42), pin(0.32, 7.36, 0.94, 0.32), ...binding(1.22)]),
  flameStaff: weapon([
    haft(0.47, 22, 1.04), collar(10.15, 1.55),
    hook('trim', 0.77, 13.07, 0, 4.12, 7.94, 1.39, 0, -0.13),
    point('accent', -0.51, 13.72, 0.18, 2.43, 5.54, 0.98, 0, -0.24),
    point('base', -1.5, 11.71, 0, 1.92, 4.59, 0.79, 0, 0.43),
  ], [gem('bright', 0.14, 12.98, 0.73, 0.55, 1.64, 0.43, 0, -0.36),
    ring('trim', 0, 8.94, 0, 1.51, 1.44, 0.72, Math.PI / 2), ...binding(1.23, 0.84)]),
  frostStaff: weapon([
    haft(0.12, 22.8), collar(10.36, 1.48),
    edge('accent', 0, 13.74, 0, 2.01, 6.81, 1.22),
    ...[-1, 1].map(side => edge('trim', side * 2.11, 12.87, 0, 1.24, 5.53, 1.01, 0, -side * 0.68)),
    ring('base', 0, 12.93, 0, 4.72, 4.72, 0.68),
  ], [pin(0, 13.46, 0.72, 0.42), collar(-8.98, 1.23),
    ...[-1, 1].map(side => ridge(11.73, 1.64, side * 0.63, 0.23)), ...binding()]),
  curseWand: weapon([
    haft(1.42, 7.14, 0.7), gem('trim', 0, 4.64, 0, 0.82, 1.25, 0.68),
    hook('accent', -0.31, 5.84, 0, 1.73, 3.44, 0.84, 0, 0.22), collar(2.85, 0.99),
  ], [ring('base', 0.81, 4.16, 0.5, 0.88, 1.23, 0.52), pin(0, 5.16, 0.45, 0.26), ...binding(0.85)]),
  grimoire: weapon([
    panel('base', 0, 1.97, 0.17, 3.75, 4.56, 1.47, -0.19, -0.19),
    panel('trim', 0, 2.12, 0.26, 3.28, 3.97, 1.67, -0.19, -0.19),
    panel('shade', 0, 2.06, 1.03, 3.49, 4.25, 0.34, -0.19, -0.19),
    bar('trim', 0.04, 1.45, 1.42, 3.45, 0.68, 0.29, -0.19, -0.19),
  ], [ring('accent', 0.11, 2.37, 1.12, 1.57, 1.76, 0.31, -0.19, -0.19),
    pin(1.26, 3.75, 0.97, 0.23), pin(-1.8, 2.77, 1.17, 0.23), pin(-0.94, 0.54, 1.55, 0.23)]),
  infernalStaff: weapon([
    haft(0.48, 22.7, 1.28), collar(9.15, 1.84),
    ring('shade', 0, 13.18, 0, 5.93, 7.84, 2.1), ring('trim', 0, 13.18, 0.61, 5.53, 7.43, 1.19),
    gem('accent', 0, 13.28, 0.33, 1.18, 2.35, 1.05),
    ...[-1, 1].map(side => point('base', side * 2.43, 15.18, 0, 1.66, 3.56, 1.61, 0, side * 0.32)),
  ], [edge('bright', 0.05, 13.06, 1.22, 0.36, 3.03, 0.24, 0, -0.16),
    pin(1.83, 10.96, 1.19, 0.28), pin(-1.83, 10.96, 1.19, 0.28), ...binding(1.48, 0.89)]),
  tiger: weapon([
    plate('base', 0, 0.62, 1.14, 3.42, 2.48, 1.52), plate('trim', 0, 1.38, 1.48, 3.64, 1.1, 1.37),
    ...[-1, 0, 1].map(claw => point('accent', claw * 1.02 + 0.11, 2.71 - Math.abs(claw) * 0.35,
      1.76, 0.93, 2.52, 0.91, 0.39, -0.12 + claw * 0.12)),
  ], [pin(-1.11, 0.51, 1.95, 0.24), pin(1.11, 0.51, 1.95, 0.24),
    bar('shade', 0, -0.28, 1.28, 2.44, 0.44, 1.98)]),
  incense: weapon([
    haft(0.2, 23.6), collar(8.92, 1.44, 'base'),
    hook('trim', 1.09, 12.04, 0, 3.7, 5.59, 1.36, 0, -0.34),
    ring('trim', 2.26, 11.57, 0.13, 0.93, 2.11, 0.44),
    kite('base', 2.26, 9.76, 0.13, 2.15, 2.58, 1.59), gem('accent', 2.26, 9.88, 0.45, 0.71, 0.85, 0.71),
  ], [ring('bright', 2.26, 9.51, 0.13, 1.63, 1.63, 0.41, Math.PI / 2),
    collar(4.75, 1.18), collar(-5.91, 1.18), ...binding(1.19, 0.83)]),
  ironwood: weapon([
    haft(0.46, 23.9, 1.32),
    ...[-1, 1].map(side => edge('base', side * 1.13, 11.35 + side * 0.8, 0.07, 1.53, 7.73, 1.61, 0, -side * 0.33)),
    kite('trim', 0, 13.52, 0.03, 3.81, 4.61, 1.42, 0, -0.22),
  ], [edge('accent', 0.08, 13.56, 1.05, 1.36, 3.27, 0.3, 0, -0.22),
    gem('base', -1.27, 11.58, 0.71, 0.71, 1.14, 0.54), ...binding(1.53, 0.91)]),
  moonClaws: weapon([
    panel('shade', 0.03, 0.55, 1.06, 2.95, 2.08, 1.39),
    hook('trim', -0.92, 2.04, 1.34, 1.19, 4.47, 0.69, 0.34, 0.2),
    hook('accent', 0.82, 2.65, 1.38, 1.23, 4.65, 0.74, 0.27, -0.05),
  ], [arc('base', 0, 0.89, 1.84, 2.24, 1.19, 0.39, 0, Math.PI), pin(0, 0.29, 2, 0.27)]),
  bloomStaff: weapon([
    haft(0.11, 23.09, 0.96),
    ...[-1, 1].flatMap(side => [edge('trim', side * 1.1, 11.62, 0, 1.57, 6.37, 0.89, 0, -side * 0.47),
      gem('base', side * 2.1, 12.96, 0.21, 1.08, 1.94, 0.92, 0, -side * 0.43)]),
    gem('accent', 0, 15.15, 0.19, 2.22, 1.84, 1.73),
  ], [pin(0, 15.46, 1.47, 0.61), gem('accent', -2.21, 13.52, 0.52, 0.61, 0.82, 0.53),
    gem('accent', 2.19, 13.47, 0.52, 0.61, 0.82, 0.53), ...binding(1.21, 0.88)]),
  eclipseStaff: weapon([
    haft(0.39, 23.17), collar(10.75, 1.52, 'base'),
    hook('trim', -0.4, 13.89, 0, 4.59, 6.36, 1.16, 0, -0.66),
    ring('base', 0, 13.92, 0.19, 4.38, 4.38, 0.59), gem('accent', 0.87, 14.39, 0.37, 1.03, 1.03, 0.88),
  ], [pin(0.44, 16.11, 0.57, 0.33), pin(-1.61, 13.75, 0.68, 0.22),
    ring('bright', 0, 12.14, 0.05, 2.14, 1.41, 0.57, 0.86), ...binding(1.19, 0.9)]),
  runeSword: weapon([
    haft(-0.18, 4.67, 0.91), collar(-2.69, 1.48), arc('trim', 0, 1.9, 0, 4.5, 1.91, 1.21),
    edge('base', 0.05, 8.21, 0, 2.26, 12.79, 0.82), edge('accent', 0.28, 8.85, 0.08, 1.02, 12.91, 0.79),
  ], [edge('trim', -0.49, 8.1, 0.53, 0.44, 9.6, 0.26),
    ...[3.76, 5.2, 6.65].map(y => plate('bright', -0.31, y, 0.66, 0.56, 0.65, 0.18, 0, Math.PI / 4)), ...binding(1.14)]),
  bloodAxe: weapon([
    haft(3.25, 20.2, 1.22), collar(-6.37, 1.82),
    hook('base', 3.27, 12.77, 0, 8.59, 10.67, 1.66, 0, -0.55),
    hook('trim', 4.4, 13.26, 0.04, 6.79, 10.72, 0.87, 0, -0.62),
    edge('shade', -1.77, 12.31, 0, 2.38, 5.91, 1.73, 0, 0.97), gem('accent', 0.72, 12.65, 0.96, 1, 1.5, 0.63),
  ], [ring('shade', 0.72, 12.65, 0.95, 2.48, 3.16, 0.51),
    pin(4.45, 14.27, 0.91, 0.31), pin(2.94, 10.95, 0.8, 0.29), ...binding(1.46, 0.99)]),
  felGlaive: weapon([
    haft(0, 4.67, 1.52), plate('shade', 0, 0, 0, 3.01, 2.79, 1.17),
    hook('trim', 0.74, 4.59, 0, 3.86, 9.98, 0.86, 0, -0.42),
    hook('trim', 0.14, -4.47, 0, 3.86, 9.98, 0.86, 0, Math.PI + 0.43),
    gem('accent', 0.31, 0.07, 0.61, 0.77, 0.93, 0.61),
  ], [edge('accent', 1.69, 4.46, 0.46, 0.58, 5.85, 0.25, 0, -0.39),
    edge('accent', 1.14, -4.33, 0.46, 0.58, 5.85, 0.25, 0, 0.37), ...binding(1.62, 0.91)]),
  wardenGlaive: weapon([
    haft(0, 4.12, 1.55), kite('base', 0.66, 0, 0, 5.21, 7.63, 1.43, 0, -0.1),
    ...[-1, 1].map(end => hook('trim', 1.05, end * 3.94, 0, 4.08, 6.24, 1.25, 0, end < 0 ? 2.57 : 0.18)),
    ring('accent', 0.86, -0.09, 0.75, 2.52, 3.2, 0.47),
  ], [plate('shade', 0.96, -0.03, 0.94, 1.68, 2.94, 0.37),
    pin(1.19, 2.47, 0.89, 0.31), pin(0.1, -2.33, 0.89, 0.29), ...binding(1.59, 0.94)]),
  breathStaff: weapon([
    haft(0.32, 22.17, 1.12), collar(9.94, 1.76),
    kite('base', 0, 11.96, 0, 3.04, 3.69, 1.47),
    ...[-1, 1].map(side => edge('trim', side * 1.51, 13.94, 0.07, 1.63, 6.79, 1.08, 0, -side * 0.48)),
    edge('accent', 0, 15.17, 0, 1.24, 4.26, 1.14),
  ], [ring('accent', 0, 12.11, 0.93, 2.81, 2.17, 0.39),
    pin(-0.9, 11.77, 0.84, 0.25), pin(0.9, 11.77, 0.84, 0.25), ...binding(1.31, 0.87)]),
  timeStaff: weapon([
    haft(0.39, 22.87, 1.04), collar(10.09, 1.77, 'base'),
    ...[-1, 1].map(side => arc('trim', side * 1.61, 13.19, 0.04, 6.46, 1.46, 1.26, 0, -side * Math.PI / 2)),
    ...[-1, 1].map(end => point('accent', 0, 13.17 + 1.12 * end, 0.14, 2.38, 2.18, 1.28, 0, end > 0 ? Math.PI : 0)),
  ], [...[-1, 1].map(end => ring('bright', 0, 13.17 + 2.37 * end, 0.07, 3.5, 3.05, 0.57, Math.PI / 2)),
    gem('accent', 0.02, 13.17, 0.88, 0.36, 0.54, 0.36), ...binding(1.29, 0.89)]),
  furyBlade: weapon([
    haft(-0.1, 7.4, 1.34), collar(-3.2, 1.92),
    panel('shade', 0, 2.9, 0, 6.6, 1.1, 1.3, 0, -0.07),
    edge('trim', 0, 12.1, 0, 4.6, 18.6, 0.92),
    edge('base', 0, 11.6, 0, 2.9, 17, 1.16),
  ], [ridge(11.2, 13.8, 0.68), ridge(11.2, 13.8, -0.68),
    kite('accent', 0, 3.5, 0.88, 1.8, 2.6, 0.3), pin(2.4, 2.6, 0.75, 0.26), ...binding(1.4)]),
  aegisBlade: weapon([
    haft(-0.3, 4.9), collar(-2.5, 1.42), plate('base', 0, 1.75, 0, 3.6, 0.98, 1.26),
    edge('trim', 0, 6.8, 0, 2.75, 10.1, 0.7),
  ], [edge('shade', 0, 6.1, 0.45, 0.92, 7.3, 0.4), gem('accent', 0, 1.7, 0.76, 0.4, 0.5, 0.4), ...binding()]),
  aegisShield: weapon([
    kite('trim', 0, -0.2, 0, 7.0, 10.2, 1.06), kite('base', 0, -0.42, 0.5, 6.0, 8.7, 0.7),
    ...[-1, 0, 1].map(side => plate('trim', side * 2.0, 4.2, 0.06, 1.6, 1.7, 1.1)),
    bar('accent', 0, 0.2, 0.9, 0.52, 5.8, 0.28),
  ], [...[-1, 1].flatMap(side => [
    panel('shade', side * 1.75, 0.0, 0.92, 0.75, 4.9, 0.22, 0, -side * 0.13),
    pin(side * 2.6, 2.5, 0.95, 0.25), pin(side * 1.8, -2.3, 0.95, 0.23),
  ]), gem('trim', 0, 1.2, 0.98, 0.9, 1.1, 0.4)]),
  sabreBlade: weapon([
    haft(-0.28, 4.5, 0.88), collar(-2.4, 1.3), plate('base', 0, 1.5, 0, 3.2, 0.85, 1.14, 0, 0.12),
    edge('trim', 0.3, 6.2, 0, 2.4, 9.8, 0.62, 0, -0.2),
  ], [edge('shade', 0.3, 5.6, 0.4, 0.8, 6.6, 0.36, 0, -0.2), pin(0, 1.42, 0.7, 0.36), ...binding()]),
  anthemStaff: weapon([
    haft(0.24, 22.6, 0.9), collar(10.1, 1.46),
    ring('trim', 0, 12.4, 0, 2.6, 2.9, 0.8), bar('trim', 0, 12.1, 0, 7.6, 0.4, 0.55),
    ...[-1, 1].map(side => ring('base', side * 3.2, 10.6, 0, 1.6, 3.8, 0.48)),
  ], [gem('accent', 0, 12.5, 0.06, 0.52, 0.66, 0.5), collar(9.2, 1.28), ...binding(1.18, 0.9)]),
  brewStaff: weapon([
    haft(0.15, 23.2, 0.94), collar(8.7, 1.4, 'base'),
    hook('trim', 1.2, 11.7, 0, 3.8, 5.4, 1.3, 0, -0.3),
    ring('trim', 2.4, 11.2, 0.15, 1.0, 2.2, 0.48),
    kite('base', 2.4, 9.4, 0.15, 2.2, 2.6, 1.55), gem('accent', 2.4, 9.5, 0.5, 0.75, 0.9, 0.75),
  ], [ring('bright', 2.4, 9.15, 0.15, 1.7, 1.7, 0.44, Math.PI / 2),
    collar(4.5, 1.15), collar(-5.7, 1.15), ...binding(1.16, 0.86)]),
  arcaneStaff: weapon([
    haft(0.35, 22.9, 0.98), collar(10.4, 1.48, 'base'),
    hook('trim', -0.5, 13.4, 0, 4.4, 6.1, 1.1, 0, -0.62),
    ring('base', 0, 13.5, 0.2, 4.5, 4.5, 0.62), gem('accent', 0.9, 14.0, 0.4, 1.1, 1.1, 0.92),
  ], [pin(0.5, 15.6, 0.6, 0.35), pin(-1.7, 13.3, 0.7, 0.24),
    ring('bright', 0, 11.9, 0.06, 2.2, 1.5, 0.6, 0.9), ...binding(1.17, 0.91)]),
  legionStaff: weapon([
    haft(0.44, 22.4, 1.24), collar(9.0, 1.8),
    ring('shade', 0, 12.9, 0, 5.7, 7.5, 2.0), ring('trim', 0, 12.9, 0.58, 5.3, 7.1, 1.15),
    gem('accent', 0, 13.0, 0.35, 1.15, 2.25, 1.0),
    ...[-1, 1].map(side => point('base', side * 2.3, 14.8, 0, 1.6, 3.4, 1.55, 0, side * 0.3)),
  ], [edge('bright', 0.05, 12.8, 1.18, 0.34, 2.9, 0.24, 0, -0.15),
    pin(1.75, 10.7, 1.15, 0.27), pin(-1.75, 10.7, 1.15, 0.27), ...binding(1.44, 0.9)]),
  echoStaff: weapon([
    haft(0.42, 22.6, 1.0), collar(9.9, 1.72, 'base'),
    ...[-1, 1].map(side => arc('trim', side * 1.5, 12.9, 0.05, 6.2, 1.4, 1.2, 0, -side * Math.PI / 2)),
    ...[-1, 1].map(end => point('accent', 0, 12.9 + 1.05 * end, 0.16, 2.3, 2.1, 1.22, 0, end > 0 ? Math.PI : 0)),
  ], [...[-1, 1].map(end => ring('bright', 0, 12.9 + 2.25 * end, 0.08, 3.4, 2.95, 0.55, Math.PI / 2)),
    gem('accent', 0.02, 12.9, 0.85, 0.34, 0.5, 0.34), ...binding(1.26, 0.9)]),
};

export function drawSpecWeapon(rig, batch, anchor, item) {
  const model = models[item?.modelKey];
  if (!model) return false;
  const materials = gearPalette(item);
  const side = item.mirrored ? -1 : 1;
  drawGearParts(rig, batch, anchor, materials, model.silhouette, side);
  if (rig.equipmentDetail) drawGearParts(rig, batch, anchor, materials, model.detail, side);
  return true;
}
