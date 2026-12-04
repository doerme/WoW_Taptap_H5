import * as THREE from '../lib/three/three.module.min.js';
import { SceneSpellEffects } from './scene-spell-fx.js';

export function createSceneSpellPreview(panel) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111810);
  scene.add(new THREE.GridHelper(360, 18, 0x4e5a3f, 0x283326));
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 1600);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.domElement.setAttribute('aria-label', '技能范围特效预览');
  panel.append(renderer.domElement);
  const spells = new SceneSpellEffects(scene, () => 0);
  const viewDirection = new THREE.Vector3(0.5, 0.75, 1).normalize();
  let request, width, height;

  function stop() {
    cancelAnimationFrame(request);
    spells.clear();
  }

  function play(effect, { r, knock, short, duration }, legacyPixel) {
    stop();
    width = height = 0;
    const source = { effect, key: {}, point: { x: 0, y: 0 }, r, knock, dx: 1, dy: 0, short, until: duration, start: 0 };
    const legacyDuration = legacyPixel ? legacyPixel[4] ?? legacyPixel[0].meta.duration / legacyPixel[2] : 0;
    const nativeTail = effect.original && effect.effect === 'model/starfall' ? 1.35 : 0;
    const replayAt = Math.max(duration + nativeTail, (short ? 0 : duration - 1) + legacyDuration) + 0.55;
    const target = new THREE.Vector3(short ? r * 0.22 : 0, 26, 0);
    let began, pulses = [], nextPulse = short ? 0 : 1;

    function frame(timestamp) {
      const w = panel.clientWidth, h = panel.clientHeight;
      if (w && h && (w !== width || h !== height)) {
        width = w;
        height = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        const extent = Math.max(r + (knock ?? 0) - target.x, 85);
        const distance = extent * 1.15 / (Math.tan(camera.fov * Math.PI / 360) * Math.min(1, camera.aspect));
        camera.position.copy(target).addScaledVector(viewDirection, distance);
        camera.lookAt(target);
        renderer.setSize(w, h, false);
      }
      began ??= timestamp;
      let time = (timestamp - began) / 1000;
      if (time >= replayAt) {
        began = timestamp;
        time = 0;
        spells.clear();
        pulses = [];
        nextPulse = short ? 0 : 1;
      }
      if (legacyPixel && time >= nextPulse && nextPulse < duration) {
        pulses.push({ ...source, key: {}, effect: { pixel: legacyPixel }, short: true,
          start: nextPulse, until: nextPulse + legacyDuration });
        nextPulse = short ? Infinity : Math.floor(time) + 1;
      }
      pulses = pulses.filter(pulse => time < pulse.until);
      spells.sync(time, [source, ...pulses]);
      renderer.render(scene, camera);
      request = requestAnimationFrame(frame);
    }
    request = requestAnimationFrame(frame);
  }

  return { play, stop };
}
