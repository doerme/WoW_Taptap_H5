import { arc, bar, drawGearParts, edge, gearPalette, gem, hook, kite, panel, pennon, pin, plate, point, ring } from './gear-parts.js';

const half = Math.PI / 2;
const sides = [-1, 1];
const symmetrical = build => sides.flatMap(build);
const kitShapes = (silhouette, detail) => ({ silhouette, detail });
const longGauntlets = new Set(['sunburst', 'spiked', 'totems', 'claws', 'petals']);

const helmetShells = {
  visor: [plate('base', 0, 0.74, -0.33, 5.54, 4.87, 4.64), panel('shade', 0, -0.67, 2.1, 4.22, 2.07, 0.82),
    bar('accent', 0, 0.54, 2.26, 3.16, 0.22, 0.32)],
  mask: [plate('shade', 0, 1.23, -0.5, 4.64, 3.02, 3.93), panel('base', 0, -1.13, 2.01, 4.29, 1.38, 1.35),
    ...symmetrical(s => panel('trim', s * 2.01, -0.32, 0.98, 0.73, 2.2, 2.16, 0, s * 0.31))],
  hood: [panel('shade', 0, 0.59, -1.24, 5.48, 4.83, 3.61), arc('base', 0, 0.68, 1.28, 5.66, 4.89, 2.24),
    arc('trim', 0, 0.83, 2.49, 4.44, 3.19, 0.38)],
  circlet: [gem('shade', 0, 0.81, -0.57, 2.55, 2.31, 1.99),
    arc('trim', 0, 1.41, 1.85, 4.66, 1.25, 0.91, 0, Math.PI)],
};

// Major silhouette features are visible even in the simplified battlefield view.
const crests = {
  plume: [edge('accent', 0, 3.7, -0.45, 1.38, 5.33, 4.25, -0.63),
    plate('trim', 0, 1.92, 1.77, 3.34, 0.71, 0.92)],
  battlement: [bar('trim', 0, 2.72, 0.44, 4.08, 0.76, 3.48),
    ...[-1, 0, 1].map(x => bar('base', x * 1.39, 3.64, 0.46, 0.8, 1.38, 2.98))],
  halo: [arc('trim', 0, 2.92, -0.57, 4.95, 4.82, 0.63),
    ring('accent', 0, 3.76, -0.67, 4.12, 4.02, 0.59)],
  radiant: [edge('accent', 0, 3.52, 1.27, 1.71, 4.41, 0.97, -0.24),
    ...symmetrical(s => point('trim', s * 1.76, 2.72, 0.86, 1.21, 3.55, 1.56, -0.34, -s * 0.54))],
  scope: [panel('base', 0, 1.54, 1.93, 4.71, 0.96, 1.26),
    ring('trim', 1.41, 0.79, 2.62, 1.78, 1.52, 0.78), gem('accent', 1.41, 0.79, 2.88, 0.49, 0.48, 0.41)],
  teeth: symmetrical(s => point('accent', s * 2.08, 1.83, 0.98, 1.46, 3.51, 2.23, -0.19, -s * 0.58)),
  antlers: [arc('base', 0, 2.27, -0.81, 5.7, 2.62, 2.48),
    ...symmetrical(s => [edge('trim', s * 2.67, 3.48, -1.42, 1.16, 3.82, 1.16, -0.29, -s * 0.58),
      point('accent', s * 3.3, 3.21, -1.44, 0.86, 2.29, 0.94, -0.22, -s * 0.91)])],
  respirator: symmetrical(s => [gem('accent', s * 1.32, -0.9, 2.62, 0.48, 0.72, 0.39, 0, s * 0.31),
    bar('shade', s * 0.67, -0.58, 2.78, 0.21, 0.26, 0.24)]),
  veil: [edge('shade', 0, 2.12, 0.85, 4.28, 3.68, 2.29, -0.27),
    arc('accent', 0, 1.32, 2.78, 3.36, 0.92, 0.37)],
  mitre: [kite('base', 0, 3.12, -0.21, 3.31, 4.83, 3.12),
    edge('trim', 0, 3.29, 1.49, 1.15, 3.26, 0.43), bar('accent', 0, 2.53, 1.77, 2.02, 0.34, 0.45)],
  eye: [kite('shade', 0, 2.83, 0.6, 3.15, 3.58, 1.53), ring('trim', 0, 2.62, 1.73, 2.83, 1.79, 0.69),
    gem('accent', 0, 2.62, 1.99, 0.53, 0.4, 0.45)],
  shell: [arc('base', 0, 2.05, 0.26, 5.37, 2.56, 2.64),
    arc('accent', -0.13, 2.63, 1.64, 3.7, 1.39, 0.58, 0, -0.24), gem('trim', 0.22, 1.69, 2.1, 0.58, 0.53, 0.52)],
  pylons: [edge('accent', 0, 3.14, 0.17, 1.01, 2.87, 1.34, 0, -0.22),
    ...symmetrical(s => bar('trim', s * 1.68, 3.12, -0.32, 0.92, 3.88, 1.43, -0.23, -s * 0.2))],
  stormhorns: symmetrical(s => hook('trim', s * 2.19, 2.12, -0.54, 1.76, 3.84, 2.14, -0.31, -s * 0.83)),
  flame: [hook('trim', 0.63, 3.36, -0.5, 2.66, 6.28, 3.4, -0.45, -0.11),
    point('accent', -0.48, 3.21, 0.91, 1.85, 3.22, 1.64, -0.24, -0.29)],
  ice: [edge('accent', 0, 2.96, 0.89, 1.49, 4.59, 1.23, -0.22),
    ...symmetrical(s => edge('trim', s * 1.62, 2.54, -0.24, 1.41, 3.18, 1.04, -0.15, -s * 0.48))],
  chain: [ring('trim', 0, 2.54, 1.62, 2.4, 2.51, 0.77, 0, 0.31),
    ring('accent', -0.56, 1.62, 1.91, 1.23, 1.71, 0.57, 0, 0.52)],
  infernal: symmetrical(s => [edge('shade', s * 2.27, 2.53, -0.6, 1.73, 4.31, 2.04, -0.26, -s * 0.59),
    point('trim', s * 2.96, 3.69, -0.75, 0.93, 2.46, 1.18, -0.3, -s * 0.86)]),
  headband: [bar('trim', 0, 1.28, 1.96, 4.14, 0.47, 0.78), edge('accent', -2.56, 0.22, -1.59, 0.78, 4.28, 0.38, 0.55, -0.29)],
  reedhat: [plate('trim', 0, 2.68, -0.13, 7.3, 0.57, 6.21, -0.13),
    gem('base', 0, 2.95, -0.76, 2.77, 1.64, 2.53), ring('accent', 0, 3.7, -0.55, 2.79, 2.3, 0.49, half)],
  oak: [kite('base', 0, 2.05, 0.64, 4.52, 2.54, 2.92),
    ...symmetrical(s => edge('trim', s * 2.19, 2.05, -0.58, 1.27, 3.44, 1.89, -0.46, -s * 0.72))],
  tuft: symmetrical(s => point('trim', s * 2.13, 2.91, -0.53, 1.48, 2.89, 1.35, -0.61, -s * 0.41)),
  bloom: [gem('accent', 0, 2.61, 1.72, 0.85, 1.14, 0.71),
    ...symmetrical(s => edge('trim', s * 1.49, 2.33, -0.12, 1.48, 3.69, 1.17, -0.2, -s * 0.62))],
  eclipse: [ring('trim', 0, 3.7, -0.48, 4.4, 4.4, 0.63),
    hook('base', -0.65, 3.29, 0.3, 3.01, 3.82, 0.67, 0, -0.58), gem('accent', 0.76, 3.99, -0.2, 0.65, 0.65, 0.65)],
  rime: [kite('trim', 0, 2.6, 0.17, 4.31, 2.45, 3.58),
    ...symmetrical(s => edge('accent', s * 2.01, 2.97, -0.31, 1.43, 3.92, 1.71, -0.68, -s * 0.31))],
  ribs: [bar('trim', 0, 1.48, 2.12, 4.19, 0.65, 0.7),
    ...symmetrical(s => edge('trim', s * 1.8, 2.62, -0.44, 2.15, 4.57, 2.97, 0.13, -s * 0.41)),
    point('accent', 0, 1.57, 2.62, 0.81, 1.22, 0.57, 0, Math.PI)],
  swept: [bar('accent', 0, 0.47, 1.96, 4.45, 0.64, 0.8),
    ...symmetrical(s => edge('base', s * 2.03, 2.62, -1.48, 1.22, 5.39, 1.52, -0.99, -s * 0.45))],
  ram: [panel('shade', 0, 0.44, 2.17, 4.39, 0.57, 0.5), ...symmetrical(s => [
    ring('trim', s * 2.38, 1.55, -0.47, 2.46, 2.97, 1.92, -0.61, -s * 0.45),
    point('base', s * 2.89, 1.55, 0.62, 1.51, 2.98, 1.69, 0.28, s * 0.85),
  ])],
  dragonfin: [edge('trim', 0, 2.6, 1.7, 1.57, 4.23, 0.94, -0.63),
    ...symmetrical(s => point('accent', s * 1.3, 1.94, 1.33, 0.63, 2.39, 1.11, -0.49, -s * 0.67))],
  clock: [ring('trim', 0, 2.52, 1.58, 3.08, 3.15, 0.88, -0.14),
    gem('accent', 0, 2.52, 1.93, 0.58, 0.95, 0.52)],
};

const shoulders = {
  bladed: kitShapes([plate('base', 0.56, -0.13, 0.02, 4.93, 2.69, 4.34, 0, 0.31),
    edge('trim', 1.77, 0.77, 0.04, 2.11, 4.12, 3.99, -0.23, -0.91)],
  [plate('shade', 0.92, -0.8, 1.88, 3.24, 1.13, 0.46, 0, 0.35), pin(1.74, -0.15, 2.11, 0.21)]),
  bulwark: kitShapes([kite('base', 0.95, -0.6, 0, 4.78, 4.29, 4.55, 0, 0.22),
    bar('trim', 1, 1.28, 0, 4.7, 0.85, 4.63, 0, 0.18)],
  [bar('shade', 1.15, 0.13, 2.37, 2.97, 0.26, 0.25), pin(-0.27, 0.69, 2.42, 0.23), pin(1.95, 0.69, 2.42, 0.23)]),
  winged: kitShapes([plate('base', 0.42, -0.46, 0, 3.04, 2.41, 3.52),
    ...[0, 1, 2].map(i => edge(i === 0 ? 'accent' : 'trim', 1.73 - i * 0.27, 0.56 - i * 0.69, 0.15 + i * 0.24,
      1.11, 4.18 - i * 0.45, 2.91 - i * 0.36, -0.28, -1.02 - i * 0.12))],
  [pin(0.1, -0.5, 1.97, 0.29), edge('base', 1.42, -0.14, 1.89, 0.32, 2.37, 0.24, 0, -1.05)]),
  sunburst: kitShapes([kite('base', 0.55, -0.12, 0.15, 4.03, 3.67, 4.21, 0, 0.45),
    ...[0, 1, 2].map(i => point(i === 1 ? 'accent' : 'trim', 0.48 + i * 1.11, 0.94 - i * 0.32, 0.14,
      1.17, 3.31, 2.87 - i * 0.15, -0.33, -0.4 - i * 0.52))],
  [gem('trim', 0.82, -0.25, 1.99, 0.5, 0.7, 0.42), pin(1.64, -0.64, 1.59, 0.24)]),
  rangefinder: kitShapes([plate('base', 0.58, -0.32, -0.03, 3.87, 2.3, 4.33, 0, 0.24),
    bar('trim', 0.82, 0.59, -0.26, 2.01, 0.52, 3.92, 0, 0.16),
    ring('accent', 1.04, 0.28, 2.18, 1.19, 1.18, 0.52)],
  [pin(0.08, -0.67, 2.23, 0.2), pin(1.73, -0.55, 2.27, 0.22)]),
  bramble: kitShapes([plate('base', 0.79, -0.55, 0, 3.89, 2.8, 3.99, 0, 0.37),
    hook('trim', 1.28, 0.44, -0.25, 2.41, 3.83, 2.52, -0.61, -0.49),
    point('accent', 2.43, -0.25, 0.23, 1.11, 3.18, 2.39, -0.37, -1.98)],
  [edge('trim', 0.49, -0.47, 1.96, 0.46, 2.33, 0.39, 0, -1.2), pin(0.19, -0.15, 2.05, 0.21)]),
  fur: kitShapes([gem('shade', 0.43, -0.52, -0.29, 2.45, 1.6, 2.38),
    pennon('base', 1.15, -1.16, 0.09, 3.11, 4.16, 4.48, 0, -0.18),
    point('trim', 1.61, -1.46, 0.75, 1.11, 2.62, 2.15, 0, 2.88)],
  [point('accent', 0.48, -1.31, 1.93, 0.48, 1.8, 0.33, 0, 2.95), pin(0.62, -0.2, 2.18, 0.25)]),
  alchemist: kitShapes([panel('base', 0.63, -0.4, 0, 3.46, 2.62, 3.41, 0, 0.3),
    ...[0, 1].map(i => gem('accent', 0.09 + i * 1.09, -0.6 - i * 0.29, 1.71, 0.37, 0.92, 0.57, 0, -0.33))],
  [bar('trim', 0.66, -0.26, 2.08, 2.34, 0.28, 0.34, 0, -0.22), pin(1.57, -0.6, 1.84, 0.21)]),
  mantle: kitShapes([pennon('base', 0.64, -0.93, 0.08, 3.9, 4.22, 3.91, 0, 0.53),
    panel('trim', 0.58, 0.46, 0.08, 3.46, 0.59, 4.11, 0, 0.49)],
  [edge('trim', 0.76, -1.49, 1.98, 0.52, 2.26, 0.29, 0, 0.43), pin(0.33, 0.27, 2.25, 0.21)]),
  tendrils: kitShapes([kite('shade', 0.57, -0.49, 0, 3.54, 2.98, 4.2, 0, 0.29),
    hook('trim', 1.7, 0.82, -0.37, 3.15, 4.15, 4.17, -0.41, -0.76),
    gem('accent', 1.8, 0.16, 1.59, 0.57, 1.04, 0.46, 0, -0.35)],
  [point('base', 0.78, -0.93, 2.05, 1.14, 1.4, 0.47), pin(1.74, 0.85, 1.73, 0.26)]),
  inferno: kitShapes([plate('shade', 0.8, -0.41, 0.02, 4.46, 3.26, 4.08, 0, 0.35),
    edge('base', 0.73, 1.34, -0.59, 2.24, 5.2, 2.74, -0.39, -0.35),
    edge('trim', 2.08, 0.52, 0.24, 1.73, 4.18, 2.7, -0.16, -0.94)],
  [edge('accent', 1.19, 0.06, 2.04, 0.43, 2.76, 0.37, 0, -0.88), pin(0.54, -0.74, 2.12, 0.27)]),
  shells: kitShapes([kite('base', 0.7, -0.54, 0.13, 4.19, 3.28, 4.42, 0, 0.51),
    arc('trim', 0.83, 0.29, -0.09, 4.1, 2.36, 4.75, 0.02, -0.18)],
  [arc('accent', 0.76, 0.05, 2.16, 2.85, 1.49, 0.48, 0, -0.23), pin(1.61, -0.37, 2.18, 0.25)]),
  totems: kitShapes([plate('base', 0.52, -0.5, 0, 3.47, 2.43, 3.75),
    bar('trim', 0.91, 1.06, -0.45, 1.77, 4.36, 2.32, -0.3, -0.27),
    gem('accent', 1.19, 3.06, -0.44, 0.8, 0.88, 1.23)],
  [ring('shade', 1.01, 1.05, -0.4, 1.96, 2.44, 0.45, half), pin(0.79, 0.1, 0.93, 0.28)]),
  shards: kitShapes([plate('base', 0.7, -0.54, 0, 4.42, 3.1, 4.16, 0, 0.35),
    edge('trim', 1.08, 1.02, -0.4, 1.75, 4.64, 2.25, -0.35, -0.53),
    edge('accent', 2.01, 0.48, 0.55, 1.54, 3.65, 1.56, -0.29, -0.95)],
  [edge('bright', 1.25, -0.46, 2, 0.47, 2.08, 0.36, 0, -0.52), pin(1.35, 0.43, 1.57, 0.19)]),
  shackles: kitShapes([panel('shade', 0.48, -0.66, 0.15, 3.48, 2.87, 3.49),
    ring('trim', 1.74, -0.96, 0.43, 2.19, 3.16, 1.44, -0.23, -0.36),
    ring('accent', 0.94, 0.51, -0.14, 2.1, 1.87, 1.53, 0.46, -0.22)],
  [pin(0.57, -0.41, 2, 0.27), plate('base', 0.98, -1.45, 1.76, 1.68, 0.64, 0.37, 0, 0.23)]),
  strapped: kitShapes([plate('base', 0.28, -0.58, 0, 2.8, 2.27, 3.14, 0, 0.18),
    panel('trim', 0.82, -0.29, 0, 0.64, 2.57, 3.55, 0, 0.31)],
  [ring('accent', 0.73, -0.49, 1.69, 0.72, 0.81, 0.27), pin(0.76, 0.32, 1.74, 0.17)]),
  claws: kitShapes([panel('shade', 0.42, -0.29, 0, 3.28, 2.6, 3.56, 0, 0.25),
    edge('trim', 0.8, -0.05, -0.39, 1.02, 3.73, 1.94, 0.15, -0.93),
    edge('accent', 1.45, -0.39, 0.71, 0.94, 3.46, 1.66, 0.3, -1.05)],
  [pin(0.29, 0.21, 1.83, 0.23), pin(0.7, -0.59, 1.78, 0.19)]),
  beaded: kitShapes([pennon('base', 0.72, -0.56, 0.02, 3.6, 3.07, 3.38, 0, 0.4),
    ...[-1, 0, 1].map(i => gem('trim', 0.67 + i * 0.67, 0.54 - Math.abs(i) * 0.23, 0.57 + i * 0.31, 0.59, 0.63, 0.58))],
  [gem('accent', 1.35, -0.44, 1.77, 0.37, 0.47, 0.38), pin(-0.16, -0.15, 1.75, 0.21)]),
  bark: kitShapes([kite('base', 0.77, -0.6, 0.08, 3.95, 3.19, 3.86, 0, 0.48),
    edge('trim', 1.1, -0.04, 0.17, 1.49, 3.71, 4.09, -0.18, -0.61)],
  [edge('accent', 1.26, -0.15, 1.91, 0.38, 2.52, 0.29, 0, -0.63), pin(0.27, -0.51, 2.06, 0.23)]),
  petals: kitShapes([kite('base', 0.65, -0.56, -0.13, 3.54, 3.22, 3.53, 0, 0.41),
    edge('trim', 1.3, 0.19, -0.33, 1.94, 4.02, 2.75, -0.23, -0.65),
    gem('accent', 1.35, 0.21, 1.12, 0.79, 0.98, 0.97)],
  [gem('bright', 1.35, 0.32, 1.96, 0.4, 0.52, 0.38), pin(0.15, -0.81, 1.66, 0.25)]),
  orrery: kitShapes([plate('base', 0.48, -0.61, 0.11, 3.33, 2.41, 3.19, 0, 0.19),
    ring('trim', 0.94, 0.69, -0.31, 3.66, 3.02, 0.8, -0.72, -0.49),
    gem('accent', 1.09, 0.82, -0.17, 0.66, 0.73, 0.7)],
  [ring('bright', 0.71, 0.67, -0.46, 2.55, 2.23, 0.43, 0.51, 0.21), pin(0.67, -0.32, 1.77, 0.23)]),
  spiked: kitShapes([plate('shade', 0.84, -0.43, 0, 5.12, 3.45, 4.52, 0, 0.34),
    ...[0, 1].map(i => edge('trim', 1 + i * 1.13, 0.71 - i * 0.48, i * 0.41, 1.38, 4.08, 3.42 - i * 0.55, -0.19, -0.53 - i * 0.73))],
  [gem('accent', 1.12, -0.71, 2.19, 0.6, 0.82, 0.49), pin(2.27, -0.81, 1.8, 0.31)]),
};

// Relief patterns use the same colors as the metal fittings and inlays.
const emblems = {
  sword: [edge('accent', 0, 0.18, 0, 0.64, 1.95, 0.23), bar('trim', 0, -0.48, 0.08, 1.31, 0.22, 0.23)],
  judgment: [arc('trim', 0, 0.36, 0, 1.65, 1.12, 0.23), edge('accent', 0, 0.05, 0, 0.62, 1.92, 0.25),
    ...symmetrical(s => point('trim', s * 0.51, -0.37, 0, 0.43, 0.99, 0.21, 0, -s * 0.82))],
  tower: [kite('trim', 0, -0.14, 0, 1.3, 1.71, 0.24),
    ...[-1, 0, 1].map(x => bar('accent', x * 0.52, 0.75, 0, 0.42, 0.62, 0.28))],
  sun: [ring('trim', 0, 0, 0, 1.82, 1.82, 0.23), gem('accent', 0, 0, 0, 0.44, 0.49, 0.26)],
  sight: [ring('trim', 0, 0, 0, 1.65, 1.61, 0.27), bar('accent', 0, 0.03, 0, 0.17, 1.98, 0.24),
    bar('accent', 0, 0.03, 0, 1.98, 0.17, 0.24)],
  fang: symmetrical(s => point('accent', s * 0.38, 0.14, 0, 0.6, 1.7, 0.32, 0, Math.PI + s * 0.37)),
  paw: [gem('accent', 0, -0.34, 0, 0.62, 0.48, 0.23), ...[-1, 0, 1].map(x =>
    gem('trim', x * 0.51, 0.63 - Math.abs(x) * 0.14, 0, 0.23, 0.34, 0.19))],
  vial: [gem('accent', 0, -0.24, 0, 0.62, 0.72, 0.28, 0, -0.2), bar('trim', -0.12, 0.65, 0, 0.49, 0.52, 0.31, 0, -0.2)],
  moon: [hook('accent', 0, 0, 0, 1.67, 1.99, 0.26, 0, -0.73)],
  scales: [bar('trim', 0, 0.42, 0, 1.9, 0.19, 0.22), bar('accent', 0, 0.02, 0, 0.18, 1.85, 0.22),
    ...symmetrical(s => arc('trim', s * 0.69, -0.31, 0, 0.85, 0.72, 0.26, 0, Math.PI))],
  eye: [ring('trim', 0, 0, 0, 1.94, 1.21, 0.3), gem('accent', 0, 0, 0, 0.25, 0.49, 0.26)],
  wave: [arc('trim', 0, -0.36, 0, 1.75, 0.76, 0.25, 0, -0.41), arc('accent', 0.06, 0.41, 0, 1.81, 0.8, 0.25, 0, -0.41)],
  bolt: [point('accent', 0.11, 0.42, 0, 0.64, 1.48, 0.28, 0, -0.39),
    point('trim', -0.01, -0.31, 0, 0.65, 1.4, 0.28, 0, Math.PI - 0.43)],
  axes: symmetrical(s => [bar('trim', 0, -0.12, 0, 0.22, 1.72, 0.26, 0, -s * 0.66),
    point('accent', s * 0.63, 0.49, 0, 0.77, 0.79, 0.24, 0, -s * 1.36)]),
  flame: [hook('trim', 0.13, 0.12, 0, 1.54, 2.11, 0.31, 0, -0.16), point('accent', -0.32, -0.01, 0, 0.81, 1.37, 0.3)],
  snow: [0, Math.PI / 3, 2 * Math.PI / 3].map((angle, i) => bar(i === 0 ? 'accent' : 'trim', 0, 0, 0, 0.23, 1.9, 0.24, 0, angle)),
  chain: [ring('trim', -0.23, 0.38, 0, 0.95, 1.33, 0.29, 0, 0.48), ring('accent', 0.29, -0.27, 0, 0.95, 1.33, 0.28, 0, 0.43)],
  portal: [ring('trim', 0, 0.03, 0, 1.61, 1.96, 0.32), point('accent', 0, 0, 0, 0.83, 1.15, 0.31, 0, 0.27)],
  claw: [-1, 0, 1].map(x => edge(x === 0 ? 'accent' : 'trim', x * 0.54, -x * 0.14, 0, 0.32, 1.72, 0.3, 0, -0.39)),
  moonclaw: [hook('trim', -0.37, -0.14, 0, 0.94, 1.75, 0.23, 0, -0.41),
    hook('accent', 0.36, 0.13, 0, 0.94, 1.71, 0.24, 0, -0.39)],
  lotus: [point('accent', 0, 0.24, 0, 0.83, 1.48, 0.28), ...symmetrical(s =>
    point('trim', s * 0.51, -0.09, 0, 0.65, 1.4, 0.24, 0, -s * 0.75))],
  bloom: [edge('trim', 0, -0.38, 0, 0.39, 1.11, 0.24), gem('accent', 0, 0.47, 0.06, 0.54, 0.52, 0.27),
    ...symmetrical(s => gem('accent', s * 0.45, 0.33, 0, 0.36, 0.4, 0.22))],
  leaf: [kite('trim', 0, 0, 0, 1.44, 1.91, 0.21, 0, -0.47), edge('accent', 0, 0, 0.12, 0.24, 1.59, 0.18, 0, -0.47)],
  eclipse: [ring('trim', 0, 0, 0, 1.79, 1.79, 0.22), gem('accent', 0.41, 0.17, 0, 0.42, 0.42, 0.36),
    hook('base', -0.37, -0.07, 0.05, 1.01, 1.43, 0.24, 0, -0.56)],
  rune: [edge('accent', 0.05, 0, 0, 0.4, 2.01, 0.27, 0, -0.24),
    bar('trim', 0.35, 0.24, 0, 0.84, 0.24, 0.26, 0, -0.76)],
  blood: [gem('accent', 0, -0.26, 0, 0.63, 0.74, 0.29), point('trim', 0, 0.31, 0, 0.81, 1.27, 0.26)],
  fel: [kite('trim', 0, -0.43, 0, 0.91, 0.94, 0.31), ...symmetrical(s =>
    arc('accent', s * 0.52, 0.28, 0, 0.75, 1.33, 0.25, 0, s * 0.6))],
  comet: [gem('accent', 0.34, 0.29, 0, 0.49, 0.52, 0.29), edge('trim', -0.29, -0.31, 0, 0.47, 1.59, 0.25, 0, 0.81)],
  hourglass: symmetrical(s => point(s === 1 ? 'accent' : 'trim', 0, s * 0.46, 0, 1.15, 0.89, 0.27, 0, s === 1 ? Math.PI : 0)),
};

export function drawSpecHelmet(rig, batch, anchor, item, dragon) {
  const { kit } = item;
  const materials = gearPalette(item);
  const crest = crests[kit.crest];
  if (dragon) {
    drawGearParts(rig, batch, anchor, materials, crest, 1, 0.81, 0, 0.05, 1.42);
    rig.drawPart(batch, anchor, 'panel', materials.base, 0, 1.45, 2.28, 3.58, 1.01, 1.08);
  } else {
    drawGearParts(rig, batch, anchor, materials, helmetShells[kit.helm]);
    drawGearParts(rig, batch, anchor, materials, crest);
  }
  if (rig.equipmentDetail) {
    for (const s of sides) rig.drawPart(batch, anchor, 'head', materials.bright, s * 1.69, dragon ? 1.49 : 1.17,
      dragon ? 2.69 : 2.48, 0.23, 0.24, 0.16);
  }
}

export function drawSpecShoulder(rig, batch, anchor, item, side, dragon) {
  const materials = gearPalette(item);
  const model = shoulders[item.kit.shoulder];
  const scale = dragon ? 0.72 : item.kit.shoulder === 'rangefinder' && side === -1 ? 0.83 : 1;
  const z = dragon ? 0.51 : 0;
  drawGearParts(rig, batch, anchor, materials, model.silhouette, side, scale, 0, 0, z);
  if (rig.equipmentDetail) drawGearParts(rig, batch, anchor, materials, model.detail, side, scale, 0, 0, z);
}

export function drawSpecChest(rig, batch, anchor, item, width, dragon) {
  const { armorType, kit } = item;
  const materials = gearPalette(item);
  const plateArmor = armorType === 'plate';
  const mail = armorType === 'mail';
  const rigid = plateArmor || mail;
  const y = dragon ? 19.35 : 19.3;
  const z = dragon ? 3.15 : 3.3;
  const span = width * (dragon ? 0.9 : rigid ? 1.02 : 0.85);
  const back = dragon ? -3.28 : -3.07;
  const piece = (shape, tone, x, dy, dz, w, h, d, pitch = 0, roll = 0) =>
    rig.drawPart(batch, anchor, shape, materials[tone], x, y + dy, z + dz, w, h, d, pitch, roll);
  if (plateArmor) {
    piece('gearKite', 'trim', 0, 0.08, 0, span, 6.72, 1.25);
    piece('gearKite', 'base', 0, 0.24, 0.48, span * 0.89, 6.05, 0.75);
    piece('gearPlate', 'shade', 0, -3.44, -0.16, span * 0.77, 2.34, 1.34, -0.19);
    piece('gearPlate', 'trim', 0, 3.08, -1.29, span * 0.58, 1.78, 2.25, 0.23);
  } else if (mail) {
    piece('gearKite', 'base', 0, 0.16, 0.21, span, dragon ? 5.35 : 5.98, 1.37);
    piece('gearPlate', 'trim', 0, 2.48, 0.01, span * 0.87, 0.61, 1.38, -0.15);
    for (const s of sides) {
      piece('gearKite', 'trim', s * span * 0.33, -0.4, 0.35, span * 0.28, 3.81, 0.72, 0, s * 0.24);
      piece('gearKite', 'shade', s * span * 0.21, -2.5, 0.53, span * 0.34, 1.91, 0.7, 0, s * 0.19);
    }
  } else if (armorType === 'leather') {
    piece('panel', 'base', 0, 0.02, 0, span, 6.31, 1.13, 0.08);
    piece('gearKite', 'shade', 0, 0.13, 0.53, span * 0.54, 4.53, 0.61);
    piece('panel', 'trim', -span * 0.29, -0.29, 0.75, span * 0.12, 6.48, 0.38, 0, -0.23);
    piece('panel', 'trim', span * 0.3, 0.77, 0.54, span * 0.095, 4.6, 0.37, 0, 0.35);
  } else {
    piece('gearPennon', 'shade', 0, -1.33, 0.21, span * 0.72, 8.18, 0.72, -0.08);
    for (const s of sides) {
      piece('gearPennon', 'base', s * span * 0.33, -0.11, 0, span * 0.38, 7.36, 1.17, 0, s * 0.28);
      piece('gearEdge', 'trim', s * span * 0.32, -0.24, 0.64, 0.54, 6.33, 0.42, 0, s * 0.29);
    }
  }
  rig.drawPart(batch, anchor, rigid ? 'gearKite' : 'panel', materials.shade, 0, y, back, span * 0.79, 5.4, 0.64);
  drawGearParts(rig, batch, anchor, materials, emblems[kit.emblem], 1, dragon ? 1.3 : 1.54, 0, y + 0.22, z + 0.98);
  if (dragon) drawGearParts(rig, batch, anchor, materials, emblems[kit.emblem], -1, 1.25, 0, y, back - 0.59);
  if (rig.equipmentDetail) {
    for (const s of sides) {
      piece(rigid ? 'gearEdge' : 'panel', 'bright', s * span * 0.35, -0.26, 0.72, rigid ? 0.4 : 0.27, 3.16, 0.22, 0, s * 0.29);
      piece('head', 'bright', s * span * 0.34, 1.87, 0.83, 0.24, 0.24, 0.18);
      piece('head', 'trim', s * span * 0.21, -2.15, 0.84, 0.23, 0.22, 0.16);
    }
  }
}

export function drawSpecLegs(rig, batch, hip, knee, item, dragon, robe) {
  const { kit } = item;
  const materials = gearPalette(item);
  const span = (dragon ? 2.21 : 2.94) * item.geometry.width;
  const height = kit.shoulder === 'sunburst' || kit.shoulder === 'claws' || kit.shoulder === 'petals' ? 4.39 : 3.94;
  const z = dragon ? 1.45 : robe ? 1.24 : 1.82;
  const y = robe ? -3.5 : -1.92;
  if (!robe) rig.drawPart(batch, hip, 'gearKite', materials.shade, 0, -2.41, z, span, 3.81, 0.71, -0.08);
  rig.drawPart(batch, knee, 'gearKite', item.color, 0, y, z, span * (robe ? 0.80 : 0.93), robe ? height * 0.51 : height, 0.93);
  if (rig.equipmentDetail) {
    drawGearParts(rig, batch, knee, materials, emblems[kit.emblem], 1, robe ? 0.47 : span * 0.36, 0, y + 0.45, z + 0.51);
    rig.drawPart(batch, knee, 'gearEdge', materials.trim, 0, y - (robe ? 0.61 : 1.16), z + 0.38,
      span * 0.57, 0.91, 0.37, 0, kit.cape === 'split' ? -0.16 : 0.12);
    if (!dragon) rig.drawPart(batch, knee, 'panel', materials.shade, 0, -4.12, 0.75,
      robe ? 2.36 : 2.9, 0.58, robe ? 2.65 : 3.7);
  }
}

export function drawSpecGlove(rig, batch, wrist, item, dragon) {
  const { kit } = item;
  const materials = gearPalette(item);
  const span = (dragon ? 1.72 : 2.3) * item.geometry.width;
  const z = dragon ? 0.93 : 1.27;
  const long = longGauntlets.has(kit.shoulder);
  rig.drawPart(batch, wrist, 'gearPlate', item.color, 0, 0.39, 0, span * 1.18, long ? 3.07 : 2.42, z * 1.94);
  rig.drawPart(batch, wrist, 'gearPlate', materials.trim, 0, long ? 1.69 : 1.38, 0, span * 1.02, 0.48, z * 2.03);
  if (rig.equipmentDetail) {
    drawGearParts(rig, batch, wrist, materials, emblems[kit.emblem], 1, span * 0.3, 0, 0.56, z + 0.06);
    for (const s of sides) rig.drawPart(batch, wrist, 'head', materials.bright, s * span * 0.31, -0.09, z,
      0.17, 0.17, 0.14);
  }
}

const drape = {
  split: { width: 1.03, drop: 0.94 }, banner: { width: 1.02, drop: 0.91 }, long: { width: 0.87, drop: 1.1 },
  short: { width: 1.14, drop: 0.52 }, sash: { width: 0.53, drop: 0.82 }, quiver: { width: 0.81, drop: 0.56 },
};
const quiver = [plate('shade', 1.71, -1.68, -0.86, 2.44, 7.3, 1.91, 0.08, -0.43),
  bar('trim', 2.96, 1.06, -0.87, 2.37, 0.61, 2.24, 0.08, -0.43),
  ...[-1, 0, 1].map(i => edge('accent', 3.21 + 0.56 * i, 2.76 + i * 0.38, -0.93, 0.5, 3.56, 0.54, 0.08, -0.43))];

export function drawSpecCloak(rig, batch, anchor, item, width, stride, mounted) {
  const { kit } = item;
  const materials = gearPalette(item);
  const cut = drape[kit.cape];
  const span = width * cut.width;
  const length = (mounted ? 7.6 : 15.1) * cut.drop;
  const swing = stride * 0.13;
  const split = kit.cape === 'split';
  if (split) {
    for (const s of sides) rig.drawPart(batch, anchor, 'gearPennon', item.color,
      s * span * 0.26, -length * 0.49, -0.31 - s * swing, span * 0.5, length, 0.7, 0, s * 0.1);
  } else {
    rig.drawPart(batch, anchor, 'gearPennon', item.color, 0, -length * 0.49, -0.31, span, length, 0.74, 0, swing * 0.25);
  }
  rig.drawPart(batch, anchor, 'panel', materials.trim, 0, -0.2, -0.5, span * 0.9, 1.12, 0.64);
  const crestY = -length * (split ? 0.28 : 0.42);
  if (kit.cape === 'quiver') drawGearParts(rig, batch, anchor, materials, quiver);
  drawGearParts(rig, batch, anchor, materials, emblems[kit.emblem], -1, Math.min(span * (split ? 0.19 : 0.27), length * 0.23),
    split ? -span * 0.26 : 0, crestY, -1.03);
  if (rig.equipmentDetail && length >= 5) {
    for (const s of sides) {
      const x = s * span * (split ? 0.31 : 0.27);
      rig.drawPart(batch, anchor, 'gearPennon', materials.shade, x + s * span * 0.04, -length * 0.54, -0.68 - s * swing,
        span * 0.14, length * 0.8, 0.27, 0, s * (split ? 0.12 : -0.04));
      rig.drawPart(batch, anchor, 'gearEdge', materials.trim, x, -length * 0.62, -0.85 - s * swing,
        span * 0.055, length * 0.52, 0.23, 0, s * (split ? 0.1 : -0.07));
      rig.drawPart(batch, anchor, 'head', materials.bright, s * span * 0.34, -0.27, -0.9, 0.3, 0.3, 0.17);
    }
  }
}
