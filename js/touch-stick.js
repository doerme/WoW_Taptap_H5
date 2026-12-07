const DEAD_ZONE = 0.15;

export function touchStickOffset(x, y, radius) {
  const distance = Math.hypot(x, y);
  const tilt = Math.min(distance / radius, 1);
  const strength = Math.max(0, (tilt - DEAD_ZONE) / (1 - DEAD_ZONE));
  const scale = strength / (distance || 1);
  const travel = Math.max(1, distance / radius);
  return { x: x * scale, y: y * scale, thumbX: x / travel, thumbY: y / travel };
}
