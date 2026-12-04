import * as THREE from '../lib/three/three.module.min.js';
import { Rng } from '../lib/pixelfx/core/math.js';
import { createPixelSprite } from './pixel-animation.js';

export const TYPHOON_DURATION = 0.7;
export const FREEZE_ZONE = { effect: 'freeze-zone' };
const MAX_FALLING_STARS = 36;
const MAX_PIXEL_SPRITES = 40;

function fitElapsed(elapsed, duration, window) {
  if (duration <= window) return elapsed;
  // 需要压缩到瞬发窗口时，较慢的设置仍让前半段动作更慢。
  const progress = Math.min(1, elapsed / window);
  return duration * progress ** Math.sqrt(duration / window);
}

function dispose(object) {
  object.removeFromParent();
  object.traverse(child => {
    if (!child.isSprite) child.geometry?.dispose();
    child.material?.map?.dispose();
    child.material?.dispose();
  });
}

function meshFor(group, geometry, color, opacity, order) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, opacity, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.renderOrder = order;
  group.add(mesh);
  return mesh;
}

function groundMesh(group, geometry, color, opacity, order) {
  geometry.rotateX(-Math.PI / 2);
  const vertices = geometry.attributes.position;
  const flat = vertices.array.slice();
  vertices.setUsage(THREE.DynamicDrawUsage);
  const mesh = meshFor(group, geometry, color, opacity, order);
  mesh.frustumCulled = false;
  let x, y, floor, ramp, angle, size;
  return {
    mesh,
    place(point, elevationAt, heading = 0, scale = 1) {
      if (point.x === x && point.y === y && point.floor === floor && point.ramp === ramp && heading === angle && scale === size) return;
      ({ x, y, floor, ramp } = point);
      angle = heading;
      size = scale;
      const cos = Math.cos(angle) * size, sin = Math.sin(angle) * size;
      for (let i = 0; i < vertices.count; i++) {
        const vx = flat[i * 3], vz = flat[i * 3 + 2];
        const dx = vx * cos + vz * sin, dz = vz * cos - vx * sin;
        vertices.setXYZ(i, dx, elevationAt(x + dx, y + dz, point) + 0.7, dz);
      }
      vertices.needsUpdate = true;
      mesh.position.set(x, 0, y);
    },
  };
}

function createGroundZone(world, group, effect, { r, short }, start) {
  const freeze = effect === FREEZE_ZONE;
  const color = effect.color ?? (freeze ? 0x9fd8ff : 0x9dff8a);
  const size = effect.scale ?? 1, speed = effect.speed ?? 1;
  const disk = groundMesh(group, new THREE.CircleGeometry(r, 48), color, 0.15, 15);
  const rim = groundMesh(group, new THREE.RingGeometry(r * 0.93, r, 64), color, 0.55, 15);
  const beam = freeze ? null : meshFor(group,
    new THREE.CylinderGeometry(r * 0.14 * size, r * 0.30 * size, 110 * size, 20, 1, true), color, 0.12, 15);
  return {
    update(source, time) {
      if (!source) return false;
      const { point, until } = source;
      group.visible = world.canSee(point);
      if (!group.visible) return;
      disk.place(point, world.elevationAt);
      rim.place(point, world.elevationAt);
      const fadeWindow = short ? Math.min(0.8, (until - start) / 2) : 0.8;
      const fade = Math.min(1, (until - time) / fadeWindow);
      disk.mesh.material.opacity = 0.15 * fade;
      rim.mesh.material.opacity = 0.55 * fade;
      if (beam) {
        beam.position.set(point.x, world.elevationAt(point.x, point.y, point) + 55 * size, point.y);
        beam.material.opacity = 0.12 * fade * (0.75 + 0.25 * Math.sin((time - start) * speed / 0.11));
      }
    },
  };
}

function createWind(world, group, effect, { r, knock, short, until }, start) {
  const len = r + (knock ?? 0);
  const angle = Math.PI / 4;
  const from = -Math.PI / 2 - angle / 2;
  const inner = len * (1 - 0.1 * (effect.scale ?? 1));
  const disk = groundMesh(group, new THREE.CircleGeometry(len, 24, from, angle), effect.color ?? 0xbfe6ff, 0.20, 17);
  const rim = groundMesh(group, new THREE.RingGeometry(inner, len, 24, 1, from, angle), effect.color ?? 0xe6f6ff, 0.55, 17);
  const period = TYPHOON_DURATION / (effect.speed ?? 1);
  return {
    update(source, time) {
      if (!source) return false;
      const elapsed = time - start;
      const progress = short ? Math.min(1, fitElapsed(elapsed, period, until - start) / period) : (elapsed / period) % 1;
      const { point, dx, dy } = source;
      group.visible = progress < 1 && world.canSee(point);
      if (!group.visible) return;
      const heading = Math.atan2(dx, dy);
      const growth = 0.4 + 0.6 * progress;
      disk.place(point, world.elevationAt, heading, growth);
      rim.place(point, world.elevationAt, heading, growth);
      disk.mesh.material.opacity = 0.20 * (1 - progress);
      rim.mesh.material.opacity = 0.55 * (1 - progress);
    },
  };
}

function createStarfall(world, group, effect) {
  const stars = [];
  const scale = effect.scale ?? 1, speed = effect.speed ?? 1;
  const gold = effect.color ?? 0xffe9a8, purple = effect.color ?? 0xc9a6ff;
  let next = -Infinity;

  function drop(source, time) {
    const { point, short, r } = source;
    const angle = short ? Math.atan2(source.dy, source.dx) : world.random.range(0, 2 * Math.PI);
    const distance = r * (short ? 0.5 : Math.sqrt(world.random.next()));
    const target = { x: point.x + Math.cos(angle) * distance, y: point.y + Math.sin(angle) * distance,
      floor: point.floor, ramp: point.ramp };
    if (!world.canSee(target)) return;
    const fall = world.random.range(0.6, 0.9) / speed, ripple = 0.45 / speed;
    const window = short ? source.until - time : Infinity;
    const star = meshFor(group, new THREE.SphereGeometry(3.2, 10, 10), world.random.chance(0.7) ? gold : purple, 0, 18);
    star.scale.setScalar(scale);
    meshFor(star, new THREE.ConeGeometry(1.8, 24, 6, 1, true), purple, 0.45, 18).position.y = 15;
    const ground = world.elevationAt(target.x, target.y, target);
    stars.push({ star, point: target, ground, start: time, fall, ripple, window, ring: null });
    world.falling++;
  }

  return {
    update(source, time) {
      if (!source && !effect.original) return false;
      if (source && time >= next && world.canSee(source.point) && world.falling < MAX_FALLING_STARS) {
        drop(source, time);
        next = source.short ? Infinity : time + world.random.range(0.16, 0.28) / speed;
      }
      for (let i = stars.length - 1; i >= 0; i--) {
        const particle = stars[i];
        const { point, ground, start, fall, ripple, window } = particle;
        const elapsed = fitElapsed(time - start, fall + ripple, window);
        const visible = world.canSee(point);
        if (elapsed < fall) {
          const progress = elapsed / fall;
          const descent = 0.3 * progress + 0.7 * progress * progress;
          particle.star.visible = visible;
          particle.star.position.set(point.x, ground + 72 - 70.5 * descent, point.y);
          particle.star.material.opacity = Math.min(1, progress * 5) * 0.95;
          continue;
        }
        if (particle.star) {
          dispose(particle.star);
          particle.star = null;
          world.falling--;
        }
        const progress = (elapsed - fall) / ripple;
        if (progress >= 1) {
          if (particle.ring) dispose(particle.ring.mesh);
          stars.splice(i, 1);
          continue;
        }
        const ring = particle.ring ??= groundMesh(group, new THREE.RingGeometry(1.4, 2.6, 32), gold, 0.65, 16);
        ring.mesh.visible = visible;
        ring.place(point, world.elevationAt, 0, (1 + 5.5 * progress) * scale);
        ring.mesh.material.opacity = 0.65 * (1 - progress);
      }
      return stars.length > 0;
    },
    release() {
      for (const particle of stars) if (particle.star) world.falling--;
    },
  };
}

function createScenePixel(world, group, effect, { short, until }, start) {
  const definition = effect.pixel;
  const life = definition[4] ?? definition[0].meta.duration / definition[2];
  const window = until - start;
  let playback, used = false, last = 0;
  return {
    update(source, time) {
      if (!source) return false;
      const elapsed = short ? fitElapsed(time - start, life, window) : time - start;
      const dt = elapsed - last;
      last = elapsed;
      if (playback) {
        const { animation, texture, sprite } = playback;
        if (animation.advance(dt)) texture.needsUpdate = true;
        sprite.material.opacity = animation.opacity;
        if (animation.done) {
          dispose(sprite);
          playback = null;
          world.pixels--;
        }
      }
      const { point, r } = source;
      group.visible = world.canSee(point);
      if (!group.visible) return;
      if (!playback && (!short || !used && elapsed < life) && world.pixels < MAX_PIXEL_SPRITES) {
        playback = createPixelSprite(definition, { kind: 'aoe', r }, ++world.seed);
        group.add(playback.sprite);
        playback.animation.advance(short ? elapsed : 0);
        playback.sprite.material.opacity = playback.animation.opacity;
        playback.texture.needsUpdate = true;
        world.pixels++;
        used = true;
      }
      playback?.sprite.position.set(point.x, world.elevationAt(point.x, point.y, point) + 7, point.y);
    },
    release() {
      if (playback) world.pixels--;
    },
  };
}

const builders = {
  'model/starfall': createStarfall, 'model/solar-beam': createGroundZone,
  'model/typhoon': createWind, [FREEZE_ZONE.effect]: createGroundZone,
};

export class SceneSpellEffects {
  constructor(root, elevationAt, canSee = () => true) {
    this.root = root;
    this.elevationAt = elevationAt;
    this.canSee = canSee;
    this.random = new Rng(12);
    this.playing = new Map();
    this.falling = 0;
    this.pixels = 0;
    this.seed = 0;
  }

  sync(time, sources) {
    const live = new Set();
    for (const source of sources) {
      const { key, point, until, effect } = source;
      if (!effect || time >= until) continue;
      live.add(key);
      let playback = this.playing.get(key);
      if (!playback && this.canSee(point)) {
        const build = effect.pixel ? createScenePixel : builders[effect.effect];
        if (!build) continue;
        const group = new THREE.Group();
        group.name = effect.effect;
        const start = source.start ?? time;
        playback = { group, ...build(this, group, effect, source, start) };
        this.playing.set(key, playback);
        this.root.add(group);
      }
      playback?.update(source, time);
    }
    for (const [key, playback] of this.playing) {
      if (!live.has(key) && !playback.update(null, time)) this.remove(key, playback);
    }
  }

  remove(key, playback) {
    playback.release?.();
    dispose(playback.group);
    this.playing.delete(key);
  }

  clear() {
    for (const [key, playback] of this.playing) this.remove(key, playback);
  }
}
