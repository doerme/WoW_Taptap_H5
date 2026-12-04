import { AdditiveBlending, MathUtils, Mesh, MeshBasicMaterial, Vector3 } from '../lib/three/three.module.min.js';
import { projectileColors } from './combat-fx.js';

const UP = new Vector3(0, 1, 0);
const STYLES = {
  light: { speed: 420, min: 0.18, max: 0.38, width: 2.0, tail: 19 },
  slash: { speed: 525, min: 0.16, max: 0.28, width: 2.4, tail: 15 },
  missile: { speed: 540, min: 0.22, max: 0.32, width: 2.6, tail: 17 },
  link: { speed: 540, min: 0.12, max: 0.24, width: 1.9, tail: 13 },
};

export function skillPointVisible(point, viewer, sim, canSee, unit = point.unit) {
  return canSee(point) && (!unit || unit.side === viewer.side || !unit.stealth || !sim.isHidden(unit, viewer));
}

export function skillLegVisible({ from, to }, viewer, sim, canSee) {
  return skillPointVisible(from, viewer, sim, canSee) && skillPointVisible(to, viewer, sim, canSee)
    && sim.projectileSight({ origin: from, originX: from.x, originY: from.y, originHeight: from.height }, to);
}

export function skillTrailLeg(from, to, curve = false) {
  const start = new Vector3(from.x, from.height, from.y);
  const end = new Vector3(to.x, to.height, to.y);
  const points = [start, end];
  if (curve || start.distanceToSquared(end) < 0.01) {
    const mid = start.clone().lerp(end, 0.5);
    mid.y += MathUtils.clamp(start.distanceTo(end) * 0.19, 4, 8);
    points.splice(1, 0, mid);
  }
  return { from, to, points };
}

export class SkillTrails {
  constructor(root, geometry) {
    this.root = root;
    this.geometry = geometry;
    this.playing = new Map();
    this.head = new Vector3();
    this.tail = new Vector3();
    this.direction = new Vector3();
  }

  add(event, school, legs, visible) {
    if (this.playing.has(event) || !legs.some(visible)) return;
    const style = STYLES[event.travelStyle] || STYLES.link;
    const path = [];
    let end = 0;
    for (const leg of legs) {
      const { points } = leg;
      const length = points[0].distanceTo(points.at(-1));
      if (length < 0.1 && points.length === 2) continue;
      const duration = MathUtils.clamp(length / style.speed, style.min, style.max);
      end += duration;
      path.push({ leg, duration, end, length });
    }
    if (!path.length) return;
    const material = new MeshBasicMaterial({
      color: projectileColors[school] ?? projectileColors.physical,
      transparent: true, opacity: 1, depthWrite: false, blending: AdditiveBlending,
    });
    const streak = new Mesh(this.geometry, material);
    streak.name = 'skill-trail';
    streak.visible = false;
    streak.renderOrder = 20;
    this.root.add(streak);
    this.playing.set(event, { streak, style, path, age: 0, duration: end });
    return end;
  }

  has(event) {
    return this.playing.has(event);
  }

  update(dt, visible) {
    for (const [event, trail] of this.playing) {
      const { streak, style } = trail;
      const current = trail.path.find(part => trail.age < part.end);
      if (!current) {
        this.remove(event, trail);
        continue;
      }
      trail.age += dt;
      streak.visible = visible(current.leg);
      if (!streak.visible) continue;
      const p = MathUtils.clamp(1 - (current.end - trail.age) / current.duration, 0, 1);
      const tailFraction = Math.min(0.68, style.tail / Math.max(1, current.length));
      this.pointAt(this.head, current.leg.points, p);
      this.pointAt(this.tail, current.leg.points, Math.max(0, p - tailFraction));
      streak.position.copy(this.head).lerp(this.tail, 0.5);
      const length = this.direction.subVectors(this.head, this.tail).length();
      if (length > 0.01) streak.quaternion.setFromUnitVectors(UP, this.direction.divideScalar(length));
      streak.scale.set(style.width, Math.max(style.width, length / 2), style.width);
      streak.material.opacity = Math.min(1, Math.max(0.2, (trail.duration - trail.age) * 24));
    }
  }

  pointAt(out, points, progress) {
    const position = progress * (points.length - 1);
    const index = Math.min(points.length - 2, Math.floor(position));
    return out.lerpVectors(points[index], points[index + 1], position - index);
  }

  remove(event, { streak }) {
    streak.removeFromParent();
    streak.material.dispose();
    this.playing.delete(event);
  }

  clear() {
    for (const [event, trail] of this.playing) this.remove(event, trail);
  }
}
