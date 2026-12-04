import { Vector3 } from '../lib/three/three.module.min.js';
import { unitModelHeight } from './unit-forms.js';

const CAST_COLORS = { attack: '#f0c96a', heal: '#8fe4a6', channel: '#c9a2ff', mount: '#a8dbef' };
const CAST_OFFSETS = [[0, 0], [0, -21], [0, -42], [-38, -21], [38, -21], [-38, -42], [38, -42]];
const SKILL_OFFSETS = [[0, 0], [0, -18]];
const SKILL_LABEL_MS = 760;

export class CastHud {
  constructor(container) {
    const canvas = container.ownerDocument.createElement('canvas');
    canvas.className = 'cast-hud';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.pointerEvents = 'none';
    container.appendChild(canvas);
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.projected = new Vector3();
    this.seen = new WeakSet();
    this.recent = [];
  }

  resize(width, height, pixelRatio) {
    this.width = width;
    this.height = height;
    this.canvas.width = Math.max(1, Math.round(width * pixelRatio));
    this.canvas.height = Math.max(1, Math.round(height * pixelRatio));
    this.context.setTransform(this.canvas.width / width, 0, 0, this.canvas.height / height, 0, 0);
  }

  reset() {
    this.recent.length = 0;
    this.seen = new WeakSet();
    this.context.clearRect(0, 0, this.width, this.height);
  }

  render(sim, camera, now, elevationAt, visible) {
    const ctx = this.context;
    ctx.clearRect(0, 0, this.width, this.height);
    this.occupied = [];
    const fontSize = this.width < 500 ? 10 : 11;
    ctx.font = `700 ${fontSize}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.battle !== sim.nodes) {
      this.battle = sim.nodes;
      this.recent.length = 0;
      this.seen = new WeakSet();
    }
    this.recent = this.recent.filter(label => label.until > now);
    for (const event of sim.fx) {
      if (event.kind !== 'skill' || !event.text || this.seen.has(event)) continue;
      this.seen.add(event);
      this.recent.push({ event, until: now + SKILL_LABEL_MS });
    }
    // 活跃的读条优先占用空间，其次是刚结算的技能名。
    const casters = [];
    for (const unit of sim.units) {
      if (unit.dead || !visible(unit)) continue;
      if (unit.castKind && unit.castName) {
        casters.push({ unit, until: unit.castT, duration: unit.castDur || 1, name: unit.castName, kind: unit.castKind });
      } else if (unit.mountCastUntil > sim.t) {
        casters.push({ unit, until: unit.mountCastUntil, duration: sim.mountCastTime, name: '召唤坐骑', kind: 'mount' });
      }
    }
    casters.sort((a, b) => a.until - b.until);
    for (const { unit, until, duration, name, kind } of casters) {
      const progress = 1 - (until - sim.t) / duration;
      const height = unitModelHeight(unit, sim.t) + (unit.hp < unit.maxHp - 0.5 ? 17 : 7);
      const point = this.project(unit.x, elevationAt(unit.x, unit.y, unit) + height, unit.y, camera);
      const bounds = point && this.place(name, point, 19, CAST_OFFSETS);
      if (!bounds) continue;
      const { x, y, w } = bounds;
      const color = CAST_COLORS[kind] ?? CAST_COLORS.attack;
      if (point.y > y + 26) {
        ctx.strokeStyle = unit.side === 'p' ? 'rgba(115,195,245,.65)' : 'rgba(240,131,97,.65)';
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y + 19);
        ctx.lineTo(point.x, point.y);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(9,12,9,.48)';
      ctx.fillRect(x, y, w, 19);
      ctx.fillStyle = 'rgba(72,71,58,.6)';
      ctx.fillRect(x + 3, y + 15, w - 6, 2);
      ctx.fillStyle = color;
      ctx.fillRect(x + 3, y + 15, (w - 6) * Math.max(0, Math.min(1, progress)), 2);
      ctx.fillStyle = '#f6f2df';
      ctx.fillText(name, x + w / 2, y + 7);
    }
    for (let i = this.recent.length - 1; i >= 0; i--) {
      const { event, until } = this.recent[i];
      if (!visible(event)) continue;
      // 旧的技能飘字 y 已带平面画布偏移，3D 需要从地面位置单独抬高。
      const z = event.worldY ?? event.y + 18;
      if (casters.some(({ unit, name }) => name === event.text && Math.hypot(unit.x - event.x, unit.y - z) < 10)) continue;
      const point = this.project(event.x, elevationAt(event.x, z, event) + 45, z, camera);
      const bounds = point && this.place(event.text, point, 15, SKILL_OFFSETS);
      if (!bounds) continue;
      const { x, y, w } = bounds;
      ctx.globalAlpha = Math.min(1, (until - now) / 180);
      ctx.fillStyle = 'rgba(10,13,10,.38)';
      ctx.fillRect(x, y, w, 15);
      ctx.fillStyle = '#e8dfbc';
      ctx.fillText(event.text, x + w / 2, y + 7.5);
      ctx.globalAlpha = 1;
    }
  }

  project(x, elevation, z, camera) {
    const point = this.projected.set(x, elevation, z).project(camera);
    if (!(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1)) return null;
    return { x: (point.x + 1) * this.width / 2, y: (1 - point.y) * this.height / 2 };
  }

  place(text, point, height, offsets) {
    const width = Math.max(42, Math.ceil(this.context.measureText(text).width) + 10);
    for (const [dx, dy] of offsets) {
      const x = Math.max(2, Math.min(this.width - width - 2, Math.round(point.x + dx - width / 2)));
      const y = Math.round(point.y + dy - height - 3);
      if (y < 2 || y + height > this.height - 2 || x + width > this.width) continue;
      if (this.occupied.some(other => x < other.x + other.w + 2 && x + width + 2 > other.x
          && y < other.y + other.h + 2 && y + height + 2 > other.y)) continue;
      const box = { x, y, w: width, h: height };
      this.occupied.push(box);
      return box;
    }
    return null;
  }
}
