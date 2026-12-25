import tugAo from './assets/tug-ao.webp'; import tugLamp from './assets/tug-lamp.webp'; import tugWear from './assets/tug-wear.webp'; import tugBin from './assets/tug.bin?url';
import trAo from './assets/trawler-ao.webp'; import trLamp from './assets/trawler-lamp.webp'; import trWear from './assets/trawler-wear.webp'; import trBin from './assets/trawler.bin?url';
import hAo from './assets/harbor-ao.webp'; import hLamp from './assets/harbor-lamp.webp'; import hWear from './assets/harbor-wear.webp'; import hBin from './assets/harbor.bin?url';
import rAo from './assets/rocks-ao.webp'; import rWear from './assets/rocks-wear.webp'; import rBin from './assets/rocks.bin?url';
import { AudioEngine } from './audio/engine';
import { AUDIO, AUTO_QUALITY, QUALITY, type QualityPreset } from './config';
import { Input } from './input/input';
import { loadModel } from './render/model';
import { Stage, type Assets } from './render/stage';
import { Autopilot } from './sim/autopilot';
import { Phase, World } from './sim/world';
import { T } from './strings';
import { load, save } from './ui/store';
import { Ui, type Settings } from './ui/ui';

const params = new URLSearchParams(location.search), debug = params.get('debug') === '1', seedParam = Number(params.get('seed'));
const newSeed = (): number => Math.floor(Math.random() * 1e6) + 1;
const canvas = document.querySelector<HTMLCanvasElement>('#gl')!, uiRoot = document.querySelector<HTMLElement>('#ui')!;

function boot(assets: Assets): void {
  let stage: Stage;
  try { stage = new Stage(canvas, assets); } catch (e) { console.error(e); uiRoot.innerHTML = `<div id="lost">${T.noWebgl}</div>`; return; }
  const settings: Settings = { volume: AUDIO.volume, quality: 'auto', ...load<Partial<Settings>>('settings', {}) };
  const q = params.get('q'); if (q === 'low' || q === 'mid' || q === 'high') settings.quality = q;
  const audio = new AudioEngine();
  let world = new World(seedParam || newSeed()), state: 'title' | 'run' | 'pause' | 'done' = 'title', pilot: Autopilot | null = null, speed = 1;
  const input = new Input(canvas, () => stage.tugAt, { pause: () => { if (state === 'run') pause(true); else if (state === 'pause') pause(false); } });
  const ui = new Ui(uiRoot, input, { start: begin, again: () => { reset(); begin(); }, pause, settings: (s) => { save('settings', s); audio.volume(s.volume); applyQuality(); } }, settings);

  function reset(): void { world = new World(debug && seedParam ? seedParam : newSeed()); pilot = null; stage.fade = 0; stage.setWorld(world); audio.attach(world); ui.attach(world); }
  function begin(): void { if (state === 'title') ui.attach(world); state = 'run'; stage.title = false; input.enabled = true; ui.show(null); audio.start(settings.volume); audio.pause(false); }
  function pause(on: boolean): void { if (on && state === 'run') { state = 'pause'; input.release(); input.enabled = false; ui.show('menu'); audio.pause(true); } else if (!on && state === 'pause') begin(); }

  // Телефон начинает со среднего; найденный уровень запоминается.
  const coarse = matchMedia('(pointer: coarse)').matches;
  let auto = Math.min(QUALITY.length - 1, Math.max(0, load('auto', coarse ? 1 : QUALITY.length - 1))), slow = 0, warm = 0, fps = 60;
  const preset = (): QualityPreset => (settings.quality === 'auto' ? QUALITY[auto]! : QUALITY.find((p) => p.name === settings.quality)!);
  function applyQuality(): void { if (stage.quality !== preset()) { stage.setQuality(preset()); slow = warm = 0; } }
  stage.setWorld(world);
  const resize = (): void => stage.resize(innerWidth, innerHeight);
  resize(); stage.setQuality(preset());
  addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250));
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); audio.hidden(document.hidden); });
  document.addEventListener('pointerdown', () => { if (state !== 'title' && !audio.running) audio.start(settings.volume); });
  let lost = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; pause(true); ui.lost(true); });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; stage.restore(); ui.lost(false); });
  ui.show('title');

  /** Рычаг задан в осях экрана: переводим в курс. Без рычага у траулера буксир сам гасит ход. */
  function steer(): void {
    const s = input.stick, o = world.order; o.horn = input.sounding;
    if (s.on) { const c = Math.cos(stage.yaw), n = Math.sin(stage.yaw), y = s.y / 0.75, x = s.x * c - n * y, z = -s.x * n - c * y; o.heading = Math.atan2(x, -z); o.power = Math.min(1, Math.hypot(s.x, s.y)); } else o.power = world.phase === Phase.Rig && world.tug.v > 1.5 ? -0.6 : 0;
  }
  let prev = performance.now(), dbg: (() => void) | null = null;
  function tick(now: number): void {
    requestAnimationFrame(tick);
    const raw = (now - prev) / 1000; prev = now;
    if (lost) return;
    const dt = Math.min(raw, 0.1); let alpha = 1;
    if (state !== 'pause') {
      input.update(dt);
      if (state === 'run' && !pilot) steer(); else if (!pilot) world.order.power = 0;
      if (state === 'title') alpha = world.idle(dt); else for (let i = 0; i < speed; i++) { pilot?.step(); alpha = world.advance(dt); }
      if (state === 'run') {
        audio.update(dt, world); ui.update(dt, world, stage);
        if (world.phase === Phase.Done) { state = 'done'; input.release(); input.enabled = false; ui.finish(world); ui.show('done'); }
      } else if (state === 'done') audio.update(dt, world);
    }
    stage.frame(state === 'pause' ? 0 : dt, input, alpha);
    if (raw > 0 && raw < 0.5) fps += (1 / raw - fps) * 0.05;
    if (settings.quality === 'auto' && state === 'run' && !document.hidden) {
      warm += dt; slow = warm > AUTO_QUALITY.warmup && fps < AUTO_QUALITY.minFps ? slow + dt : 0;
      if (slow > AUTO_QUALITY.seconds && auto > 0) { auto--; save('auto', auto); applyQuality(); }
    }
    dbg?.();
  }
  if (debug) {
    const box = document.createElement('div'); box.id = 'debug';
    box.innerHTML = '<div></div><input type="range" min="0" max="940" value="0" aria-label="Телепорт"><button>автопилот</button><button>на буксире</button><button>×8</button>';
    document.body.append(box);
    const out = box.firstElementChild as HTMLElement, [bp, bh, bs] = [...box.querySelectorAll('button')];
    box.querySelector('input')!.oninput = (e) => world.teleport(-(e.target as HTMLInputElement).value - 10);
    bp!.onclick = () => { pilot = pilot ? null : new Autopilot(world); bp!.classList.toggle('sel', !!pilot); };
    bh!.onclick = () => world.hitch(); bs!.onclick = () => { speed = speed === 1 ? 8 : 1; bs!.classList.toggle('sel', speed > 1); };
    let n = 0;
    dbg = () => { if (n++ % 15) return; const i = stage.info, s = world.tug; out.textContent = `fps ${fps.toFixed(0)}  ${stage.quality.name}\ncalls ${i.calls}  tris ${(i.triangles / 1000).toFixed(0)}k\nseed ${world.seed}  шторм ${world.storm.toFixed(2)}\nz ${s.z.toFixed(0)}  ход ${s.v.toFixed(1)}\nтрос ${world.tension.toFixed(2)} / ${world.strain.toFixed(2)}`; };
    Object.assign(window, { game: { stage, input, audio, get world() { return world; }, get fps() { return fps; }, get state() { return state; }, pilot: (on: boolean) => { pilot = on ? new Autopilot(world) : null; }, speed: (k: number) => { speed = k; } } });
  }
  requestAnimationFrame(tick);
}
Promise.all([
  loadModel(tugBin, { ao: tugAo, lamp: tugLamp, wear: tugWear }), loadModel(trBin, { ao: trAo, lamp: trLamp, wear: trWear }),
  loadModel(hBin, { ao: hAo, lamp: hLamp, wear: hWear }), loadModel(rBin, { ao: rAo, wear: rWear }),
]).then(([tug, trawler, harbor, rocks]) => boot({ tug, trawler, harbor, rocks }), (e: unknown) => { console.error(e); uiRoot.innerHTML = `<div id="lost">${T.loadFail}</div>`; });
