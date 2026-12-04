import { createFrame, clearFrame, createFx, composite } from '../lib/pixelfx/core/fx.js';
import * as THREE from '../lib/three/three.module.min.js';

export function pixelWorldScale(definition, event) {
  const range = event.kind === 'aoe' && event.r ? Math.min(1.25, Math.max(0.65, event.r / 70)) : 1;
  return definition[1] * range;
}

export function createPixelAnimation(definition, { seed, flip = false } = {}) {
  const [module, , speed, options, life = module.meta.duration / speed] = definition;
  const { size: [width, height], origin } = module.meta;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const frame = createFrame(width, height);
  const fx = createFx(module, { x: origin[0], y: origin[1], flip, seed, ...options });
  let elapsed = 0;
  let nextFrame = 0;
  return {
    canvas, origin,
    get done() { return elapsed >= life; },
    get opacity() { return Math.max(0, Math.min(1, (life - elapsed) / 0.18)); },
    advance(dt, paint = true) {
      elapsed += dt;
      if (this.done) return false;
      fx.update(dt * speed);
      if (!paint || elapsed < nextFrame) return false;
      nextFrame = elapsed + 1 / 30;
      clearFrame(frame);
      fx.draw(frame);
      composite(frame, img.data);
      ctx.putImageData(img, 0, 0);
      return true;
    },
  };
}

export function createPixelSprite(definition, event, seed) {
  const animation = createPixelAnimation(definition, { seed, flip: Boolean(event.flip) });
  const { canvas, origin: [x, y] } = animation;
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthWrite: false, fog: false,
  }));
  const scale = pixelWorldScale(definition, event);
  sprite.scale.set(canvas.width * scale, canvas.height * scale, 1);
  sprite.center.set(x / canvas.width, 1 - y / canvas.height);
  sprite.renderOrder = 20;
  return { animation, texture, sprite };
}
