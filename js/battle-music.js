const MUSIC_TRACK = 'audio/warsong-gulch.mp3';
const MUSIC_KEY = 'battleground_music_v1';

export function bindBattleMusic(button) {
  let enabled = true;
  try { enabled = localStorage.getItem(MUSIC_KEY) !== 'off'; } catch {}
  let context;
  let volume;
  let pending;
  let source;
  const status = button.querySelector('i');

  function updateButton() {
    button.setAttribute('aria-pressed', String(Boolean(source || pending)));
    status.textContent = source ? '开' : pending ? '加载中' : enabled ? '待播放' : '关';
  }

  async function play() {
    if (!enabled || context?.state !== 'running' || source || pending) return;
    const request = new AbortController();
    pending = request;
    updateButton();
    try {
      const response = await fetch(MUSIC_TRACK, { signal: request.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.arrayBuffer();
      if (request.signal.aborted) return;
      const buffer = await context.decodeAudioData(data);
      if (request.signal.aborted) return;

      const next = context.createBufferSource();
      next.buffer = buffer;
      next.loop = true;
      next.connect(volume);
      next.start();
      source = next;
    } catch (error) {
      if (!request.signal.aborted) console.warn('战场音乐加载失败', error);
    } finally {
      if (pending === request) {
        pending = null;
        updateButton();
      }
    }
  }

  function stop() {
    pending?.abort();
    pending = null;
    if (source) {
      source.stop();
      source.disconnect();
      source = null;
    }
  }

  // 在用户操作的事件中开启音频，整页共用一首循环配乐。
  async function playFromGesture() {
    if (!enabled || button.disabled) return;
    try {
      if (!context) {
        context = new AudioContext();
        volume = context.createGain();
        volume.gain.value = 0.55;
        volume.connect(context.destination);
      }
      if (context.state !== 'running') await context.resume();
      await play();
    } catch (error) {
      console.warn('战场音乐播放失败', error);
    }
  }

  function activate(event) {
    if (event.isTrusted && !button.contains(event.target)) playFromGesture();
  }

  document.addEventListener('click', activate, true);
  document.addEventListener('keydown', activate, true);
  button.addEventListener('click', () => {
    enabled = !source && !pending;
    if (enabled) playFromGesture();
    else stop();
    try { localStorage.setItem(MUSIC_KEY, enabled ? 'on' : 'off'); } catch {}
    updateButton();
  });
  updateButton();
}
