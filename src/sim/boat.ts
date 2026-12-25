import { SEA } from '../config';
import { clamp } from './math';
import type { Sea } from './waves';

export interface Hull { half: number; beam: number; drag: number; slope?: number }

/** Судно на волне: корпус щупает воду в пяти точках, качка — пружины с затуханием. Нос смотрит в (sin h, −cos h). */
export class Boat {
  v = 0; s = 0; r = 0;
  y = 0; pitch = 0; roll = 0;
  private vy = 0; private vp = 0; private vr = 0;
  /** Подъём воды вдоль и поперёк корпуса. */
  slopeF = 0; slopeS = 0;
  /** Сила удара носом о волну в этом шаге, 0 — не было. */
  slam = 0;
  private rest = 0; private dip = 0;
  /** Положение шагом раньше: x, y, z, курс, дифферент, крен. */
  readonly prev = new Float64Array(6);
  constructor(readonly spec: Hull, public x: number, public z: number, public h: number) {}

  /** Точка корпуса (вправо, вперёд) на плоскости. */
  px(side: number, fwd: number): number { return this.x + Math.cos(this.h) * side + Math.sin(this.h) * fwd; }
  pz(side: number, fwd: number): number { return this.z + Math.sin(this.h) * side - Math.cos(this.h) * fwd; }

  settle(sea: Sea): void { this.y = sea.at(this.x, this.z); this.keep(); }
  keep(): void { const p = this.prev; p[0] = this.x; p[1] = this.y; p[2] = this.z; p[3] = this.h; p[4] = this.pitch; p[5] = this.roll; }

  step(dt: number, sea: Sea, push: number, yaw: number): void {
    const { half, beam, drag, slope = 0.26 } = this.spec, f = half * 0.82, b = beam * 1.1;
    const bow = sea.at(this.px(0, f), this.pz(0, f)), stern = sea.at(this.px(0, -f), this.pz(0, -f));
    const stb = sea.at(this.px(b, 0), this.pz(b, 0)), port = sea.at(this.px(-b, 0), this.pz(-b, 0)), mid = sea.at(this.x, this.z);
    this.slopeF = (bow - stern) / (2 * f); this.slopeS = (stb - port) / (2 * b);

    // Качка: килевая вязкая, бортовая раскачивается в такт волне.
    this.vy += (12.5 * ((bow + stern + stb + port + 2 * mid) / 6 - this.y) - 3.4 * this.vy) * dt;
    this.vp += (4.6 * (Math.atan(this.slopeF) - this.pitch) - 1.9 * this.vp) * dt;
    this.vr += (2.7 * (-Math.atan(this.slopeS) * 0.88 - this.roll) - 1.15 * this.vr + this.r * this.v * 0.05) * dt;
    this.y += this.vy * dt; this.pitch += this.vp * dt; this.roll = clamp(this.roll + this.vr * dt, -0.75, 0.75);

    // Ход: тяга, вода, склон волны.
    this.v += (push - drag * this.v * Math.abs(this.v) - SEA.g * slope * this.slopeF) * dt;
    this.s += (-SEA.g * slope * 0.55 * this.slopeS - 0.55 * this.s - 0.05 * this.s * Math.abs(this.s)) * dt;
    // Косая волна сбивает с курса.
    this.r += (yaw - this.r) * Math.min(1, dt / 1.1) + this.slopeS * (this.slopeF - 0.15) * 0.35 * dt;
    this.h += this.r * dt;
    this.x += (Math.sin(this.h) * this.v + Math.cos(this.h) * this.s) * dt;
    this.z += (-Math.cos(this.h) * this.v + Math.sin(this.h) * this.s) * dt;

    // Нос зарывается: вода выше скулы и продолжает подниматься.
    const dip = bow - (this.y + Math.sin(this.pitch) * f), rate = (dip - this.dip) / dt;
    this.dip = dip; this.rest -= dt; this.slam = 0;
    if (dip > 0.55 && rate > 0.5 && this.rest <= 0 && this.v > 1.5) {
      this.slam = clamp((dip - 0.35) * 0.55 + rate * 0.10 + this.v * 0.03, 0.15, 1);
      this.rest = 1.5;
      this.v *= 1 - 0.22 * this.slam;
    }
  }
}
