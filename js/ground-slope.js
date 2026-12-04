const MAX_WALK_GRADE = 0.75;
const SAMPLE_SIZE = 4;

// Terrain and the authored passages are static. Cache the classification shared by
// short movement steps and by the longer segments the route planners test.
export function groundSlope(w, h, elevationAt, inPassage, sampleSize = SAMPLE_SIZE) {
  const cols = Math.ceil(w / sampleSize);
  const rows = Math.ceil(h / sampleSize);
  const cells = new Uint8Array(cols * rows);
  const riseSpan = sampleSize * 2;

  return (x, y) => {
    const col = Math.max(0, Math.min(cols - 1, Math.floor(x / sampleSize)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor(y / sampleSize)));
    const index = row * cols + col;
    if (cells[index]) return cells[index] === 2;
    const cx = (col + 0.5) * sampleSize;
    const cy = (row + 0.5) * sampleSize;
    const dx = elevationAt(cx + sampleSize, cy) - elevationAt(cx - sampleSize, cy);
    const dy = elevationAt(cx, cy + sampleSize) - elevationAt(cx, cy - sampleSize);
    const limit = MAX_WALK_GRADE * riseSpan;
    const steep = dx * dx + dy * dy > limit * limit && !inPassage(cx, cy);
    cells[index] = steep ? 2 : 1;
    return steep;
  };
}

export function groundSamplesClear(a, b, clear, spacing = SAMPLE_SIZE) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const samples = Math.max(1, Math.ceil(Math.hypot(dx, dy) / spacing));
  for (let i = 0; i <= samples; i++) {
    const fraction = i / samples;
    if (!clear(a.x + dx * fraction, a.y + dy * fraction)) return false;
  }
  return true;
}
