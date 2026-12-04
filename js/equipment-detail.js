
import { Vector3 } from '../lib/three/three.module.min.js';

const ENTER_HEIGHT = 85;
const EXIT_HEIGHT = 72;
const DETAIL_LIMIT = 16;
const RANK_MARGIN = 5;

export class EquipmentDetail {
  constructor() {
    this.detailUnits = new Set();
    this.feet = new Vector3();
    this.head = new Vector3();
  }

  projectedHeight(camera, viewportHeight, unit, floor, height) {
    const feet = this.feet.set(unit.x, floor, unit.y).project(camera);
    const head = this.head.set(unit.x, floor + height, unit.y).project(camera);
    if (Math.abs(feet.z) > 1 && Math.abs(head.z) > 1) return 0;
    const span = Math.abs(head.y - feet.y) * 0.5;
    const horizontalMargin = span / camera.aspect;
    if (Math.min(feet.x, head.x) > 1 + horizontalMargin || Math.max(feet.x, head.x) < -1 - horizontalMargin
      || Math.min(feet.y, head.y) > 1 || Math.max(feet.y, head.y) < -1) return 0;
    return Math.hypot(head.y - feet.y, (head.x - feet.x) * camera.aspect) * viewportHeight * 0.5;
  }

  update(units, view, sample) {
    const next = new Set();
    if (view) {
      const { camera, viewportHeight, followed } = view;
      camera.updateMatrixWorld();
      const candidates = [];
      for (const unit of units) {
        const model = sample(unit);
        if (!model) continue;
        if (unit === followed) {
          next.add(unit);
          continue;
        }
        const height = this.projectedHeight(camera, viewportHeight, unit, model.floor, model.height);
        const previous = this.detailUnits.has(unit);
        if (height >= (previous ? EXIT_HEIGHT : ENTER_HEIGHT)) {
          candidates.push({ unit, rank: height + (previous ? RANK_MARGIN : 0) });
        }
      }
      candidates.sort((a, b) => b.rank - a.rank || a.unit.id - b.unit.id);
      for (const { unit } of candidates.slice(0, DETAIL_LIMIT)) next.add(unit);
    }
    this.detailUnits = next;
    return next;
  }
}
