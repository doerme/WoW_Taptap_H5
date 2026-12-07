// Run with NODE_PATH pointing to an installed Playwright and FFMPEG/FFPROBE set.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const work = path.join(root, 'dist', 'battle-video-check');
const assets = path.join(root, 'dist', 'taptap-store-assets');
const maps = [
  ['arathi', '18-battle-arathi-15s.mp4'],
  ['canyon', '19-battle-canyon-15s.mp4'],
  ['frostpass', '20-battle-frostpass-15s.mp4'],
  ['duel', '21-battle-duel-15s.mp4'],
].filter(([id]) => process.argv.length === 2 || process.argv.slice(2).includes(id));
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const ffprobe = process.env.FFPROBE || 'ffprobe';
function probe(file) {
  return JSON.parse(execFileSync(ffprobe, [
    '-v', 'error', '-show_format', '-show_streams', '-of', 'json', file,
  ], { encoding: 'utf8' }));
}

(async () => {
  fs.mkdirSync(work, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const [id, filename] of maps) {
      const errors = [];
      const context = await browser.newContext({
        viewport: { width: 1600, height: 900 },
        recordVideo: { dir: work, size: { width: 1600, height: 900 } },
      });
      await context.addInitScript(() => {
        localStorage.setItem('battlefield_training_v1', JSON.stringify({
          completed: ['basics', 'arathi', 'canyon', 'frostpass', 'commander'], skipped: true,
        }));
        localStorage.setItem('battleground_music_v1', 'off');
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto('http://127.0.0.1:8129/', { waitUntil: 'networkidle' });
      await page.selectOption('#battlefield', id);
      await page.waitForFunction(id => mode?.id === id && phase === 'prep', id);
      if (id === 'duel') {
        await page.selectOption('#entry-spec', 'pwar');
        await page.locator('#entry-join').click();
        await page.keyboard.press('Escape');
      } else {
        await page.locator('#entry-watch').click();
      }
      await page.waitForFunction(() => phase === 'fight');
      // Advance the unmodified AI simulation until opposing forces meet.
      const start = await page.evaluate(() => {
        Engine.speed = 0;
        const clashRange = mode.id === 'duel' ? 180 : 80;
        let pair, distance = Infinity;
        for (let tick = 0; tick < 3600 && !Sim.over; tick++) {
          const allies = Sim.units.filter(u => u.side === 'p' && !u.dead && !u.npc);
          const enemies = Sim.units.filter(u => u.side === 'e' && !u.dead && !u.npc);
          distance = Infinity;
          for (const p of allies) for (const e of enemies) {
            const gap = Math.hypot(p.x - e.x, p.y - e.y);
            if (gap < distance) { distance = gap; pair = [p, e]; }
          }
          if (pair && distance < clashRange && Sim.t > 3 && pair.some(u => u.tgt || u.engaged > 0)) break;
          Sim.step(0.05);
        }
        if (!pair || distance >= clashRange || Sim.over) throw new Error('No active clash found');
        const x = (pair[0].x + pair[1].x) / 2;
        const y = (pair[0].y + pair[1].y) / 2;
        V3.focusPoint(x, y, Sim.elevationAt(x, y, pair[0]), mode.id === 'arathi' ? 1.25 : 0.9);
        // Keep this explicit battle view throughout the clip.
        V3.battleCamera.idleSince = performance.now() + 60000;
        if (mode.id !== 'arathi') {
          let aim = { x, y }, nextSearch = 0;
          const track = now => {
            if (now >= nextSearch) {
              nextSearch = now + 500;
              const alive = Sim.units.filter(u => !u.dead && !u.npc);
              let best, bestScore = Infinity;
              for (const p of alive.filter(u => u.side === 'p')) {
                for (const e of alive.filter(u => u.side === 'e')) {
                  const gap = Math.hypot(p.x - e.x, p.y - e.y);
                  if (gap > 200 || !(p.tgt || e.tgt || p.engaged > 0 || e.engaged > 0)) continue;
                  const center = { x: (p.x + e.x) / 2, y: (p.y + e.y) / 2 };
                  const nearby = alive.filter(u => Math.hypot(u.x - center.x, u.y - center.y) < 180).length;
                  const score = Math.hypot(center.x - aim.x, center.y - aim.y) * 0.25 + gap - nearby * 15;
                  if (score < bestScore) { best = center; bestScore = score; }
                }
              }
              if (best) aim = best;
            }
            const target = V3.controls.target;
            const dx = (aim.x - target.x) * 0.025;
            const dz = (aim.y - target.z) * 0.025;
            target.x += dx; target.z += dz;
            V3.camera.position.x += dx; V3.camera.position.z += dz;
            V3.camera.lookAt(target);
            V3.battleCamera.rememberPose();
            window.__battleCaptureTracking = requestAnimationFrame(track);
          };
          window.__battleCaptureTracking = requestAnimationFrame(track);
        }
        Engine.speed = 1;
        return { simulationTime: Sim.t, x, y, distance, units: pair.map(u => ({ id: u.id, cls: u.cls, side: u.side })) };
      });
      console.log('CLASH', id, JSON.stringify(start));
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(work, `${id}-start.png`) });
      const samples = [];
      for (let second = 0; second < 16; second++) {
        await page.waitForTimeout(1000);
        samples.push(await page.evaluate(() => ({
          time: Sim.t, phase, over: !!Sim.over,
          fighting: Sim.units.filter(u => !u.dead && (u.tgt || u.engaged > 0)).length,
          events: Sim.events?.slice(-3),
        })));
      }
      await page.screenshot({ path: path.join(work, `${id}-end.png`) });
      const video = page.video();
      await context.close();
      const source = await video.path();
      const sourceDuration = Number(probe(source).format.duration);
      const output = path.join(assets, filename);
      execFileSync(ffmpeg, [
        '-y', '-v', 'error', '-ss', String(Math.max(0, sourceDuration - 15.2)),
        '-i', source, '-t', '15', '-vf', 'fps=30,scale=1600:900,setsar=1',
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '20',
        '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', output,
      ]);
      const metadata = probe(output);
      const stream = metadata.streams.find(s => s.codec_type === 'video');
      const duration = Number(metadata.format.duration);
      const bytes = fs.statSync(output).size;
      if (stream.codec_name !== 'h264' || Math.abs(duration - 15) > 0.05 ||
          Math.min(stream.width, stream.height) < 540 ||
          stream.width / stream.height < 9 / 21 || stream.width / stream.height > 21 / 9 ||
          bytes >= 5_000_000_000 || errors.length ||
          samples.some(s => s.phase !== 'fight' || s.over) ||
          samples.filter(s => s.fighting > 0).length < 12) {
        throw new Error(`Recording failed verification: ${id} ${JSON.stringify({ errors, samples })}`);
      }
      fs.writeFileSync(path.join(work, `${id}-results.json`), JSON.stringify({
        id, filename, start, samples, errors,
        codec: stream.codec_name, width: stream.width, height: stream.height,
        frameRate: stream.avg_frame_rate, duration, bytes, audio: false,
      }, null, 2));
      console.log('VERIFIED', filename, JSON.stringify({ duration, bytes, codec: stream.codec_name }));
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
