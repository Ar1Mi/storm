import { SEA, STORY, TOW, TRAWLER, TUG } from '../config';
import { Boat } from './boat';
import { Chart } from './map';
import { clamp, lerp, smooth, turn } from './math';
import { Sea } from './waves';

export enum Phase { Out, Rig, Tow, Done }
export enum Ev { Slam, Hit, Flare, Line, Snap, Free, Near, Home, Horn, Thunder }
const RING = 64, DT = 1 / 60;

/** Мир без картинки: 60 шагов в секунду, повторяем по seed. */
export class World {
  readonly sea = new Sea();
  readonly chart: Chart;
  readonly tug: Boat;
  readonly trawler: Boat;
  phase = Phase.Out;
  /** Куда идти и как быстро: угол курса и тяга −1…1. Рулевой сам доворачивает. */
  readonly order = { heading: 0, power: 0, horn: false };
  time = 0; travelled = 0; hits = 0; snaps = 0;
  /** Трос: ход подачи 0…1, натяжение (доля предела), износ 0…1. */
  rig = 0; tension = 0; strain = 0;
  readonly flare = { x: 0, y: -99, z: 0, life: 0 };
  /** Вспышка молнии за тучами, 0…1. */
  flash = 0;
  storm: number = STORY.storm[0];
  private flareIn = 4; private stun = 0; private flashIn = 38; private sayNear = false; private horn = false;
  private acc = 0;
  private readonly tx: number; private readonly tz: number;
  // События: кольцо без выделений
  head = 0;
  readonly evType = new Uint8Array(RING); readonly evPower = new Float32Array(RING); readonly evX = new Float32Array(RING); readonly evZ = new Float32Array(RING);

  constructor(readonly seed: number) {
    this.chart = new Chart(seed);
    this.tug = new Boat({ ...TUG }, 0, -8, 0);
    this.tz = STORY.trawlerZ; this.tx = this.chart.route(this.tz);
    this.trawler = new Boat({ ...TRAWLER, slope: 0.10 }, this.tx, this.tz, 2.2 + (seed % 7) * 0.2);
    this.sea.t = 40 + (seed % 97);
    this.sea.storm = this.storm;
    this.tug.settle(this.sea); this.trawler.settle(this.sea);
  }
  emit(t: Ev, p = 1, x = this.tug.x, z = this.tug.z): void { const i = this.head++ % RING; this.evType[i] = t; this.evPower[i] = p; this.evX[i] = x; this.evZ[i] = z; }
  slot(i: number): number { return i % RING; }
  /** Не отстать от кольца, если событий было слишком много. */
  catchUp(c: number): number { return Math.max(c, this.head - RING); }

  /** Куда идти сейчас. */
  get goalX(): number { return this.phase < Phase.Tow ? this.trawler.x : 0; }
  get goalZ(): number { return this.phase < Phase.Tow ? this.trawler.z : -30; }
  get distance(): number { return Math.hypot(this.goalX - this.tug.x, this.goalZ - this.tug.z); }

  advance(dt: number): number {
    this.acc = Math.min(this.acc + dt, 0.12);
    while (this.acc >= DT) { this.step(DT); this.acc -= DT; }
    return this.acc / DT;
  }

  /** Заставка: море дышит, судно качается у причала, время рейса стоит. */
  idle(dt: number): number {
    this.acc = Math.min(this.acc + dt, 0.12);
    while (this.acc >= DT) { this.acc -= DT; this.sea.t += DT; for (const b of [this.tug, this.trawler]) { b.keep(); const { x, z, h } = b; b.step(DT, this.sea, 0, 0); b.x = x; b.z = z; b.h = h; b.v = b.s = b.r = 0; } }
    return this.acc / DT;
  }
  private step(dt: number): void {
    const g = this.tug, w = this.trawler, sea = this.sea;
    g.keep(); w.keep();
    if (this.phase !== Phase.Done) this.time += dt;
    sea.t += dt;
    const far = smooth(120, 850, Math.hypot(g.x, g.z));
    const want = this.phase < Phase.Tow ? lerp(STORY.storm[0], STORY.storm[1], far) : lerp(STORY.storm[0], STORY.storm[2], smooth(60, 420, Math.hypot(g.x, g.z)));
    this.storm += (want - this.storm) * dt * 0.08;
    sea.storm = this.storm;

    // Рулевой: доворот на заданный курс, на малой скорости помогает струя винта.
    this.stun = Math.max(0, this.stun - dt);
    const pw = this.phase === Phase.Done ? 0 : this.order.power * (this.stun > 0 ? 0.35 : 1);
    const grip = clamp(0.22 + Math.abs(g.v) / 6 + Math.max(pw, 0) * 0.25, 0, 1);
    const err = pw === 0 ? 0 : turn(this.order.heading, g.h);
    const load = this.phase === Phase.Tow ? 0.72 : 1;
    g.step(dt, sea, pw * TUG.thrust * (pw < 0 ? TUG.asternFactor : 1) * (Math.abs(err) > 1.4 ? 0.55 : 1), clamp(err * 1.3, -1, 1) * TUG.yawMax * grip * load);
    this.travelled += Math.abs(g.v) * dt;
    if (g.slam > 0) this.emit(Ev.Slam, g.slam, g.px(0, 11), g.pz(0, 11));

    // Траулер дрейфует на плавучем якоре, пока его не взяли.
    let ty = 0;
    if (this.phase !== Phase.Tow) {
      const home = this.phase === Phase.Done;
      if (!home) { w.x += (this.tx - w.x) * dt * 0.05; w.z += (this.tz - w.z) * dt * 0.05; ty = Math.sin(this.time * 0.13) * 0.03; }
    }
    this.pull(dt);
    w.step(dt, sea, 0, ty + this.towYaw);
    if (w.slam > 0) this.emit(Ev.Slam, w.slam * 0.6, w.px(0, 13), w.pz(0, 13));

    this.solid(g, 4.6, true); this.solid(w, 5, false);
    if (this.phase !== Phase.Tow) this.bump();
    this.edge(g, dt);
    this.story(dt);
    if (this.order.horn !== this.horn) { this.horn = this.order.horn; if (this.horn) this.emit(Ev.Horn); }
  }

  private towYaw = 0;
  /** Трос: пружина, которая только тянет. Рывки копят износ, покой его снимает. */
  private pull(dt: number): void {
    this.towYaw = 0;
    if (this.phase !== Phase.Tow) { this.tension += (0 - this.tension) * Math.min(1, dt * 4); return; }
    const g = this.tug, w = this.trawler;
    const ax = g.px(0, -6), az = g.pz(0, -6), bx = w.px(0, 13), bz = w.pz(0, 13);
    const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
    const vx = Math.sin(g.h) * g.v + Math.cos(g.h) * g.s - Math.sin(w.h) * w.v - Math.cos(w.h) * w.s, vz = -Math.cos(g.h) * g.v + Math.sin(g.h) * g.s + Math.cos(w.h) * w.v - Math.sin(w.h) * w.s;
    const f = d > TOW.length ? Math.max(0, TOW.stiffness * (d - TOW.length) + TOW.damping * (vx * nx + vz * nz)) : 0;
    const F = Math.min(f, 4);
    g.v -= F * (nx * Math.sin(g.h) - nz * Math.cos(g.h)) * dt * 0.8; g.s -= F * (nx * Math.cos(g.h) + nz * Math.sin(g.h)) * dt * 0.25;
    w.v += (F / TRAWLER.mass) * (nx * Math.sin(w.h) - nz * Math.cos(w.h)) * dt; w.s += (F / TRAWLER.mass) * (nx * Math.cos(w.h) + nz * Math.sin(w.h)) * dt * 0.4;
    this.towYaw = clamp(turn(Math.atan2(nx, -nz), w.h) * 0.5, -0.4, 0.4) * clamp(F * 2 + Math.abs(w.v) * 0.25, 0, 1);
    this.tension += (F / TOW.limit - this.tension) * Math.min(1, dt * 9);
    this.strain = clamp(this.strain + (this.tension > 1 ? (this.tension - 1) / TOW.life : -0.10) * dt, 0, 1);
    // Нос траулера не должен догнать корму буксира.
    if (d < 9) { w.v *= 1 - dt * 2; g.v += dt * 0.6; }
    if (this.strain >= 1) { this.phase = Phase.Rig; this.rig = 0; this.strain = 0; this.snaps++; this.emit(Ev.Snap); }
  }

  /** Скалы и берег: выталкивают и гасят ход. */
  private solid(b: Boat, rad: number, own: boolean): void {
    for (let e = -1; e <= 1; e += 2) {
      const cx = b.px(0, e * b.spec.half * 0.62), cz = b.pz(0, e * b.spec.half * 0.62);
      for (const list of [this.chart.rocks, this.chart.shore]) for (const q of list) {
        const dx = cx - q.x, dz = cz - q.z, m = q.r + rad;
        if (Math.abs(dx) > m || Math.abs(dz) > m) continue;
        const d = Math.hypot(dx, dz);
        if (d >= m) continue;
        this.shove(b, dx / (d || 1), dz / (d || 1), m - d, e, own);
      }
      if (cz > 20) this.shove(b, 0, -1, cz - 20, e, own);
    }
  }
  private hitRest = 0;
  private shove(b: Boat, nx: number, nz: number, depth: number, end: number, own: boolean): void {
    b.x += nx * depth; b.z += nz * depth;
    const vn = (Math.sin(b.h) * b.v + Math.cos(b.h) * b.s) * nx + (-Math.cos(b.h) * b.v + Math.sin(b.h) * b.s) * nz;
    if (vn >= 0) return;
    const f = nx * Math.sin(b.h) - nz * Math.cos(b.h), s = nx * Math.cos(b.h) + nz * Math.sin(b.h);
    b.v -= vn * f * 1.25; b.s -= vn * s * 1.1; b.r += s * end * 0.05 * -vn;
    if (own && vn < -1.2 && this.time > this.hitRest) {
      this.hitRest = this.time + 2; this.hits++;
      if (vn < -3) this.stun = 1.2;
      this.emit(Ev.Hit, clamp(-vn / 6, 0.2, 1), b.px(0, end * 9), b.pz(0, end * 9));
    }
  }
  /** Борт о борт с траулером. */
  private bump(): void {
    const g = this.tug, w = this.trawler;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const ax = g.px(0, i * 7.5), az = g.pz(0, i * 7.5), dx = ax - w.px(0, j * 9), dz = az - w.pz(0, j * 9), d = Math.hypot(dx, dz);
      if (d < 9.2) this.shove(g, dx / (d || 1), dz / (d || 1), (9.2 - d) * 0.5, i || 1, true);
    }
  }
  /** За краем карты течение мягко возвращает. */
  private edge(b: Boat, dt: number): void {
    const o = b.x - this.chart.route(b.z), k = Math.max(0, Math.abs(o) - 215) * 0.03;
    b.x -= Math.sign(o) * k * dt * 4;
    if (b.z < STORY.trawlerZ - 170) b.z += (STORY.trawlerZ - 170 - b.z) * dt * 0.3;
  }

  private story(dt: number): void {
    const g = this.tug, w = this.trawler;
    if (this.phase === Phase.Out && Math.hypot(w.x - g.x, w.z - g.z) < 95) { this.phase = Phase.Rig; this.emit(Ev.Near); }
    if (this.phase === Phase.Rig) {
      const ok = this.reachable && Math.abs(g.v) < TOW.reachSpeed;
      this.rig = clamp(this.rig + (ok ? dt / TOW.rigTime : -dt * 0.35), 0, 1);
      if (this.rig >= 1) { this.phase = Phase.Tow; this.strain = 0; this.emit(Ev.Line); }
    }
    if (this.phase === Phase.Tow) {
      const d = Math.hypot(w.x, w.z + 30);
      if (d < 240 && !this.sayNear) { this.sayNear = true; this.emit(Ev.Free); }
      if (d < STORY.home) { this.phase = Phase.Done; this.emit(Ev.Home); }
    }
    // Ракеты бедствия: пока не подошли.
    const fl = this.flare;
    fl.life = Math.max(0, fl.life - dt / STORY.flareLife);
    if (fl.life > 0) { const a = 1 - fl.life; fl.y = 6 + 74 * (1 - (1 - Math.min(1, a / 0.28)) ** 2) - Math.max(0, a - 0.28) * 45; fl.x += SEA.dir[0] * 3.2 * dt; fl.z += SEA.dir[1] * 3.2 * dt; }
    this.flareIn -= dt;
    if (this.flareIn <= 0 && this.phase === Phase.Out) { this.flareIn = STORY.flareEvery; fl.x = w.x; fl.z = w.z; fl.y = 6; fl.life = 1; this.emit(Ev.Flare, 1, w.x, w.z); }
    // Гроза в снегопад: редко, далеко.
    this.flashIn -= dt; this.flash = Math.max(0, this.flash - dt * 2.4);
    if (this.flashIn <= 0) { this.flashIn = 34 + ((this.head * 37) % 40); if (this.storm > 0.85) { this.flash = 1; this.emit(Ev.Thunder); } }
    else if (this.flash > 0.45 && this.flash < 0.5) this.flash = 0.85 * (this.flash > 0.47 ? 1 : 0.6);
  }
  /** Нос траулера в пределах броска. */
  get reachable(): boolean { const w = this.trawler; return Math.hypot(w.px(0, 11) - this.tug.x, w.pz(0, 11) - this.tug.z) < TOW.reach; }

  teleport(z: number): void {
    const g = this.tug, x = this.chart.route(z), w = this.trawler;
    if (this.phase === Phase.Tow) { w.x += x - g.x; w.z += z - g.z; }
    g.x = x; g.z = z; g.v = 3; g.s = g.r = 0;
    this.storm = this.phase < Phase.Tow ? lerp(STORY.storm[0], STORY.storm[1], smooth(120, 850, -z)) : STORY.storm[2];
    this.sea.storm = this.storm; g.settle(this.sea); w.settle(this.sea);
  }
  /** Сразу на буксире (для проверок). */
  hitch(): void {
    const g = this.tug, w = this.trawler;
    g.x = this.tx; g.z = this.tz + 30; g.h = Math.PI; w.h = Math.PI; w.x = g.x; w.z = g.z - 52;
    g.v = w.v = 3; this.phase = Phase.Tow; this.strain = 0; this.emit(Ev.Line);
  }
}
