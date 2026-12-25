import { CAMERA } from '../config';
import { clamp } from '../sim/math';

/**
 * Одна рука: палец в любом месте — плавающий рычаг, судно идёт туда, куда он отклонён.
 * Короткое касание или второй палец наводят прожектор. Мышь: указатель водит прожектор, зажатая кнопка ведёт судно к нему.
 */
export class Input {
  enabled = false;
  /** Куда идти на экране: x вправо, y вверх; длина 0…1 — ход. */
  readonly stick = { x: 0, y: 0, on: false };
  aim: { x: number; y: number } | null = null;
  zoom = 1;
  horn = false;
  /** Рычаг на экране для подсказки интерфейсу. */
  readonly pad = { on: false, x: 0, y: 0, dx: 0, dy: 0 };
  private readonly keys = new Set<string>();
  private drag = -1; private second = -1; private x0 = 0; private y0 = 0; private at = 0; private moved = false; private aimT = 0; private mouse = false;
  constructor(private readonly el: HTMLElement, private readonly tug: () => { x: number; y: number }, act: { pause(): void }) {
    el.addEventListener('pointerdown', (e) => this.down(e)); el.addEventListener('pointermove', (e) => this.move(e));
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(n, (e) => this.up(e));
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.0011), CAMERA.zoomMin, CAMERA.zoomMax); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => { if (e.repeat) return; if (e.code === 'Escape' || e.code === 'KeyP') act.pause(); if (!this.enabled) return; this.keys.add(e.code); if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.release());
  }
  release(): void { this.keys.clear(); this.drag = this.second = -1; this.pad.on = false; this.stick.on = false; this.stick.x = this.stick.y = 0; this.horn = false; }
  private ndc(e: PointerEvent): { x: number; y: number } { return { x: (e.clientX / innerWidth) * 2 - 1, y: 1 - (e.clientY / innerHeight) * 2 }; }
  private down(e: PointerEvent): void {
    if (!this.enabled) return;
    try { this.el.setPointerCapture(e.pointerId); } catch { /* касание уже закончилось */ }
    this.mouse = e.pointerType === 'mouse';
    if (this.drag >= 0) { this.second = e.pointerId; this.aim = this.ndc(e); this.aimT = 6; return; }
    this.drag = e.pointerId; this.x0 = e.clientX; this.y0 = e.clientY; this.at = e.timeStamp; this.moved = false;
    if (this.mouse) { this.aim = this.ndc(e); this.aimT = 1e9; } else Object.assign(this.pad, { on: true, x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
  }
  private move(e: PointerEvent): void {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse') { this.aim = this.ndc(e); this.aimT = 1e9; return; }
    if (e.pointerId === this.second) { this.aim = this.ndc(e); this.aimT = 6; return; }
    if (e.pointerId !== this.drag) return;
    let dx = e.clientX - this.x0, dy = e.clientY - this.y0; const l = Math.hypot(dx, dy), R = 64;
    if (l > 9) this.moved = true;
    if (l > R) { this.x0 += dx * (1 - R / l); this.y0 += dy * (1 - R / l); dx *= R / l; dy *= R / l; } // рычаг тянется за пальцем
    Object.assign(this.pad, { x: this.x0, y: this.y0, dx, dy });
  }
  private up(e: PointerEvent): void {
    if (e.pointerId === this.second) { this.second = -1; return; }
    if (e.pointerId !== this.drag) return;
    if (!this.mouse && !this.moved && e.timeStamp - this.at < 350 && e.type === 'pointerup') { this.aim = this.ndc(e); this.aimT = 7; }
    this.drag = -1; this.pad.on = false;
  }
  update(dt: number): void {
    this.aimT -= dt; if (this.aimT <= 0) this.aim = null;
    const k = this.keys, has = (...c: string[]): number => (c.some((q) => k.has(q)) ? 1 : 0), s = this.stick;
    let x = has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft'), y = has('KeyW', 'ArrowUp') - has('KeyS', 'ArrowDown');
    if (x || y) { const l = Math.hypot(x, y) / (has('ShiftLeft', 'ShiftRight') ? 0.5 : 1); x /= l; y /= l; } else if (this.drag >= 0 && this.mouse && this.aim) {
      const t = this.tug(), a = innerWidth / innerHeight; x = (this.aim.x - t.x) * a; y = this.aim.y - t.y; const l = Math.hypot(x, y) || 1, p = clamp((l - 0.05) / 0.5, 0, 1); x *= p / l; y *= p / l;
    } else if (this.pad.on && this.moved) { x = this.pad.dx / 64; y = -this.pad.dy / 64; }
    const l = Math.hypot(x, y); s.on = l > 0.12; s.x = s.on ? x : 0; s.y = s.on ? y : 0;
    this.hornKey = !!has('Space', 'KeyH');
  }
  private hornKey = false;
  get sounding(): boolean { return this.horn || this.hornKey; }
}
