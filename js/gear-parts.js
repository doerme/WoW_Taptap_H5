import { Color } from '../lib/three/three.module.min.js';

export const part = (shape, tone, x, y, z, w, h, d, rx = 0, rz = 0) =>
  ({ shape, tone, x, y, z, w, h, d, rx, rz });
export const plate = (...args) => part('gearPlate', ...args);
export const arc = (...args) => part('gearArc', ...args);
export const panel = (...args) => part('panel', ...args);
export const point = (...args) => part('blade', ...args);
export const gem = (...args) => part('head', ...args);
export const bar = (...args) => part('block', ...args);
export const ring = (...args) => part('gearRing', ...args);
export const edge = (...args) => part('gearEdge', ...args);
export const hook = (...args) => part('gearHook', ...args);
export const kite = (...args) => part('gearKite', ...args);
export const pennon = (...args) => part('gearPennon', ...args);
export const pin = (x, y, z, size = 0.14) => gem('bright', x, y, z, size, size, size * 0.6);

const palettes = new WeakMap();
const white = new Color(0xffffff);

export function gearPalette(item) {
  if (!palettes.has(item)) {
    palettes.set(item, {
      base: item.color, trim: item.trim, accent: item.accent ?? item.trim,
      shade: new Color(item.color).multiplyScalar(0.49),
      bright: new Color(item.trim).lerp(white, 0.28),
    });
  }
  return palettes.get(item);
}

export function drawGearParts(rig, batch, anchor, materials, parts, side = 1, scale = 1, x = 0, y = 0, z = 0) {
  for (const p of parts) {
    const shape = side === -1 && p.shape === 'gearHook' ? 'gearHookLeft' : p.shape;
    rig.drawPart(batch, anchor, shape, materials[p.tone], x + p.x * side * scale, y + p.y * scale, z + p.z * scale,
      p.w * scale, p.h * scale, p.d * scale, p.rx, p.rz * side);
  }
}
