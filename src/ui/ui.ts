import './style.css';
import type { Input } from '../input/input';
import type { Stage } from '../render/stage';
import { clamp } from '../sim/math';
import { Ev, Phase, type World } from '../sim/world';
import { T } from '../strings';

export interface Settings { volume: number; quality: 'auto' | 'low' | 'mid' | 'high' }
type Sheet = 'title' | 'menu' | 'done' | null;
const svg = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

export class Ui {
  private readonly $ = <E extends HTMLElement>(s: string): E => this.root.querySelector<E>(s)!;
  private cursor = 0; private sayT = 0; private queue: [string, boolean, number][] = []; private nag = 0; private shown = '';
  constructor(private readonly root: HTMLElement, private readonly input: Input, act: { start(): void; again(): void; pause(on: boolean): void; settings(s: Settings): void }, s: Settings) {
    const q = Object.entries(T.q).map(([k, n]) => `<button data-q="${k}">${n}</button>`).join('');
    root.innerHTML = `<div id="hud"><div id="mark">${svg('<path d="M6 15l6-7 6 7"/>')}<div><b></b><span></span></div></div><div id="say" role="status"></div><div id="stick"><i></i></div>
<button class="ico" id="pause" aria-label="${T.pause}">${svg('<path d="M9 6v12M15 6v12"/>')}</button><button class="ico" id="horn" aria-label="${T.horn}">${svg('<path d="M4 10v4h4l7 4V6l-7 4z"/><path d="M18 9.5a4 4 0 0 1 0 5M20.4 7a7.4 7.4 0 0 1 0 10"/>')}</button></div>
<div class="sheet" id="title"><div><h1>${T.name}</h1><p>${T.intro}</p><button class="btn main" data-a="start">${T.start}</button><p class="note">${matchMedia('(pointer: coarse)').matches ? T.howTouch : T.howMouse}</p></div></div>
<div class="sheet" id="menu"><div><h2>${T.pause}</h2><label class="set">${T.sound}<input type="range" min="0" max="1" step="0.01" value="${s.volume}"></label><div class="set">${T.quality}<span class="opt">${q}</span></div><div class="row"><button class="btn main" data-a="resume">${T.resume}</button><button class="btn" data-a="again">${T.again}</button></div></div></div>
<div class="sheet" id="done"><div><h2>${T.done}</h2><p></p><button class="btn main" data-a="again">${T.again}</button></div></div>`;
    const mark = (): void => root.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => b.classList.toggle('sel', b.dataset.q === s.quality));
    mark();
    root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return;
      if (b.dataset.a === 'start') act.start(); else if (b.dataset.a === 'again') act.again(); else if (b.dataset.a === 'resume') act.pause(false); else if (b.id === 'pause') act.pause(true);
      if (b.dataset.q) { s.quality = b.dataset.q as Settings['quality']; mark(); act.settings(s); }
    });
    this.$<HTMLInputElement>('#menu input').oninput = (e) => { s.volume = +(e.target as HTMLInputElement).value; act.settings(s); };
    const h = this.$('#horn');
    h.addEventListener('pointerdown', (e) => { h.setPointerCapture(e.pointerId); input.horn = true; });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) h.addEventListener(n, () => { input.horn = false; });
  }
  show(s: Sheet): void { for (const n of ['title', 'menu', 'done']) this.$('#' + n).classList.toggle('on', n === s); this.$('#hud').classList.toggle('on', s === null); }
  attach(w: World): void { this.cursor = w.head; this.queue = [[T.goOut, false, 7]]; this.sayT = 0; this.nag = 0; this.$('#say').classList.remove('on'); }
  lost(on: boolean): void { this.root.querySelector('#lost')?.remove(); if (on) this.root.insertAdjacentHTML('beforeend', `<div id="lost">${T.lost}</div>`); }
  finish(w: World): void { const s = Math.round(w.time); this.$('#done p').textContent = T.doneText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, w.snaps); }
  private say(t: string, bad = false, sec = 5.5, now = false): void { if (now) { this.queue.length = 0; this.sayT = Math.min(this.sayT, 0.01); } if (!this.queue.some((q) => q[0] === t)) this.queue.push([t, bad, sec]); }

  update(dt: number, w: World, st: Stage): void {
    for (this.cursor = w.catchUp(this.cursor); this.cursor < w.head; this.cursor++) {
      const e = w.evType[w.slot(this.cursor)];
      if (e === Ev.Near) this.say(T.near, false, 6, true); else if (e === Ev.Line) this.say(T.line, false, 7, true); else if (e === Ev.Snap) this.say(T.snap, true, 6, true); else if (e === Ev.Free) this.say(T.light, false, 6); else if (e === Ev.Hit && w.evPower[w.slot(this.cursor)]! > 0.4) this.say(T.hit, true, 3, true);
    }
    this.nag -= dt;
    if (w.phase === Phase.Tow && w.tension > 0.98 && w.strain > 0.12 && this.nag <= 0) { this.nag = 9; this.say(T.strain, true, 3, true); }
    if (w.phase === Phase.Rig && this.nag <= 0 && w.reachable) { this.nag = 5; this.say(Math.abs(w.tug.v) > 3.4 ? T.slow : T.hold, false, 3); }
    const el = this.$('#say'); this.sayT -= dt;
    if (this.sayT <= 0) { el.classList.remove('on'); const q = this.queue[0]; if (q && this.sayT < -0.6) { this.queue.shift(); el.textContent = q[0]; el.classList.toggle('bad', q[1]); el.classList.add('on'); this.sayT = q[2]; } }

    // Указатель цели: у края кадра, пока цель за ним
    const W = innerWidth, H = innerHeight, g = st.goalAt, t = st.tugAt, dx = (g.x - t.x) * W, dy = -(g.y - t.y) * H, l = Math.hypot(dx, dy) || 1;
    const out = Math.abs(g.x) > 0.86 || g.y > 0.72 || g.y < -0.86, x0 = 46, x1 = W - 46, y0 = 120, y1 = H - 96, cx = (t.x * 0.5 + 0.5) * W, cy = (0.5 - t.y * 0.5) * H;
    const k = Math.min(dx > 0 ? (x1 - cx) / dx : dx < 0 ? (x0 - cx) / dx : 1e9, dy > 0 ? (y1 - cy) / dy : dy < 0 ? (y0 - cy) / dy : 1e9);
    const px = clamp(cx + dx * k, x0, x1), py = clamp(cy + dy * k, y0, y1), m = this.$('#mark');
    m.style.opacity = out ? '1' : '0'; m.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`;
    (m.firstElementChild as SVGElement).style.transform = `rotate(${(Math.atan2(dx, -dy) * 57.2958).toFixed(1)}deg)`;
    const lab = m.lastElementChild as HTMLElement, side = dy / l; lab.style.top = side > 0.3 ? '-56px' : '15px';
    lab.style.marginLeft = px > W - 60 ? '-88px' : px < 60 ? '-22px' : '-55px';
    const d = `${Math.max(10, Math.round(w.distance / 10) * 10)} ${T.m}`, n = w.phase < Phase.Tow ? T.trawler : T.harbor;
    if (this.shown !== d + n) { this.shown = d + n; lab.children[0]!.textContent = d; lab.children[1]!.textContent = n; }

    const p = this.input.pad, s = this.$('#stick'); s.classList.toggle('on', p.on);
    if (p.on) { s.style.transform = `translate(${p.x}px,${p.y}px)`; (s.firstElementChild as HTMLElement).style.transform = `translate(${p.dx}px,${p.dy}px)`; }
    this.$('#horn').classList.toggle('act', this.input.sounding);
  }
}
