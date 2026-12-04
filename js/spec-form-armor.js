import { arc, bar, drawGearParts, edge, gearPalette, gem, hook, kite, pin, plate, ring } from './gear-parts.js';

const sides = [-1, 1];
const slots = ['head', 'shoulder', 'chest'];

// Head pieces use the animated skull as their origin. Harnesses use the torso.
const formArmor = {
  bear: {
    head: {
      silhouette: [kite('base', 0, 3, 3.68, 5.5, 4.16, 1.94, -0.59),
        edge('trim', 0, 3.41, 4.45, 1.99, 3.68, 0.85, -0.56)],
      detail: [pin(-1.64, 3.57, 4.44, 0.34), pin(1.64, 3.57, 4.44, 0.34)],
    },
    shoulder: {
      silhouette: sides.flatMap(s => [
        kite('shade', s * 5.29, 15.15, 4.8, 6.93, 5.68, 6.99, 0.31, s * 0.66),
        edge('trim', s * 6.47, 16.3, 4.27, 2.36, 5.41, 5.67, 0.42, -s * 0.72),
      ]),
      detail: sides.map(s => edge('accent', s * 6.13, 15.02, 7.53, 0.64, 2.67, 0.71, 0.16, -s * 0.76)),
    },
    chest: {
      silhouette: [kite('base', 0, 17.24, -1.79, 9.46, 10.15, 1.67, Math.PI / 2 + 0.12),
        ...sides.map(s => kite('shade', s * 4.26, 15.46, -1.63, 3.02, 7.57, 1.18, Math.PI / 2 + 0.18, s * 0.45)),
        edge('trim', 0, 18.14, -2.29, 2.72, 7.96, 0.85, Math.PI / 2 + 0.12),
        kite('accent', 0, 18.37, -3.51, 3.41, 3.85, 0.69, Math.PI / 2 + 0.28)],
      detail: sides.map(s => pin(s * 2.93, 17.98, -3.44, 0.42)),
    },
  },
  cat: {
    head: {
      silhouette: [arc('shade', 0, 2.3, 2.53, 6.41, 2.65, 1.62, -0.49, Math.PI),
        gem('accent', 0, 3.63, 3.16, 0.76, 0.8, 0.69)],
      detail: [pin(-1.94, 2.6, 3.36, 0.27), pin(1.94, 2.6, 3.36, 0.27)],
    },
    shoulder: {
      silhouette: sides.flatMap(s => [
        kite('base', s * 3.27, 12.83, 4.4, 3.1, 3.78, 3.74, 0.44, s * 0.68),
        edge('trim', s * 3.94, 13.09, 3.19, 1.52, 4.26, 0.78, -1.03, -s * 0.66),
      ]),
      detail: sides.map(s => pin(s * 3.93, 13.33, 5.68, 0.28)),
    },
    chest: {
      silhouette: [bar('shade', 0, 13.61, -3.6, 6.86, 0.86, 2.24, 0, -0.31),
        ...[-1, 0, 1].map(i => edge(i === 0 ? 'accent' : 'trim', 0.87 * i, 14.26, -4.36 - i * 0.58,
          0.62, 3.87, 0.56, -1.05, -0.37))],
      detail: [pin(-2.1, 14.2, -3.77, 0.3), pin(2.3, 13.35, -2.97, 0.25)],
    },
  },
  moonkin: {
    head: {
      silhouette: [ring('trim', 0, 5.38, -5.22, 7.48, 7.48, 0.93),
        hook('base', -1.41, 5.87, -4.76, 4.6, 5.84, 0.74, 0, -0.46),
        gem('accent', 1.33, 6.12, -4.86, 0.99, 1, 0.78)],
      detail: [pin(2.6, 6.91, -5.73, 0.42), pin(-3.03, 5.52, -5.56, 0.37)],
    },
    shoulder: {
      silhouette: sides.flatMap(s => [kite('base', s * 7.88, 23.65, -1.43, 5.72, 3.64, 6.63, 0.27, -s * 0.47),
        ring('trim', s * 9.05, 24.27, -4.02, 2.64, 2.66, 0.69, 0.21, s * 0.35)]),
      detail: sides.map(s => gem('accent', s * 9.05, 24.27, -4.24, 0.6, 0.6, 0.53)),
    },
    chest: {
      silhouette: [kite('shade', 0, 19.82, 8.24, 6.54, 7.52, 1.12, 0.1),
        ring('trim', 0, 20.11, 8.93, 4.47, 4.47, 0.61), gem('accent', 0.83, 20.54, 9.16, 0.83, 0.83, 0.59)],
      detail: [arc('bright', -0.7, 19.68, 9.1, 2.38, 2.4, 0.26, 0, -0.92), pin(0, 17.73, 8.78, 0.33)],
    },
  },
  tree: {
    head: {
      silhouette: [arc('trim', 0, 3.82, 2.09, 8.29, 3.57, 2.42, 0.51),
        gem('accent', 0, 5.75, 2.94, 1.25, 1.38, 1.17),
        ...sides.map(s => gem('accent', s * 2.59, 4.47, 2.56, 0.73, 0.87, 0.78))],
      detail: [pin(0, 5.99, 3.91, 0.48), pin(-2.68, 4.67, 3.16, 0.29), pin(2.62, 4.69, 3.16, 0.29)],
    },
    shoulder: {
      silhouette: sides.flatMap(s => [ring('trim', s * 5.09, 25.21, -1.22, 3.84, 4.37, 1.48, 0.51, s * 0.39),
        kite('base', s * 6.28, 24.6, -2.46, 3.7, 4.6, 2.14, 0.34, -s * 0.35),
        gem('accent', s * 6.5, 24.18, -3.74, 1.08, 1.14, 0.79)]),
      detail: sides.map(s => pin(s * 6.55, 24.16, -4.37, 0.33)),
    },
    chest: {
      silhouette: [plate('base', 0, 19.73, 4.06, 6.07, 7.19, 2.86, 0.03, 0.27),
        edge('trim', 0.18, 19.66, 5.66, 1.32, 7.52, 0.68, 0.03, 0.34),
        gem('accent', 0.04, 19.81, 6.17, 1.03, 1.36, 0.71)],
      detail: [ring('bright', 0.03, 19.78, 6.1, 2.65, 3.22, 0.38, 0.02, 0.27)],
    },
  },
};

export function hasSpecFormGear(outfit, form) {
  return Boolean(formArmor[form] && slots.some(slot => outfit?.[slot]?.kit?.form === form));
}

export function drawSpecFormGear(rig, batch, form, outfit, headY, headZ) {
  const models = formArmor[form];
  if (!outfit || !models) return;
  for (const slot of slots) {
    const item = outfit[slot];
    if (item?.kit?.form !== form) continue;
    const model = models[slot];
    const materials = gearPalette(item);
    const y = slot === 'head' ? headY : 0;
    const z = slot === 'head' ? headZ : 0;
    drawGearParts(rig, batch, rig.root.matrix, materials, model.silhouette, 1, 1, 0, y, z);
    if (rig.equipmentDetail) drawGearParts(rig, batch, rig.root.matrix, materials, model.detail, 1, 1, 0, y, z);
  }
}
