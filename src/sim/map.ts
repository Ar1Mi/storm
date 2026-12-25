import { STORY } from '../config';
import { rng } from './math';

export interface Rock { x: number; z: number; r: number; kind: number; turn: number; size: number }
export interface Buoy { x: number; z: number; phase: number }

/** Скалы, буи и путь. Путь всегда чист, гряды пересекают его с проходом между двумя буями. */
export class Chart {
  readonly rocks: Rock[] = [];
  readonly buoys: Buoy[] = [];
  /** Круги, в которые нельзя зайти: остров маяка, мол, причал. */
  readonly shore: readonly { x: number; z: number; r: number }[] = [{ x: -52, z: -26, r: 17 }, { x: 47, z: -14, r: 11 }, { x: 58, z: -2, r: 13 }, { x: -64, z: -8, r: 14 }, { x: 15, z: 4, r: 5 }, { x: 15, z: 14, r: 5 }];
  private readonly a: number; private readonly b: number; private readonly c: number;

  constructor(readonly seed: number) {
    const R = rng(seed);
    this.a = (R() - 0.5) * 90; this.b = (R() - 0.5) * 60; this.c = R() * 6.28;
    const add = (x: number, z: number, r: number): void => { this.rocks.push({ x, z, r, kind: Math.floor(R() * 5), turn: R() * 6.28, size: r }); };
    const free = (x: number, z: number, r: number, gap: number): boolean => this.rocks.every((q) => Math.hypot(q.x - x, q.z - z) > q.r + r + gap);
    for (const z of STORY.reefs) {
      const cx = this.route(z);
      for (const s of [-1, 1]) {
        this.buoys.push({ x: cx + s * (STORY.gate - 6), z: z + 4, phase: s > 0 ? 0.5 : 0 });
        let d = STORY.gate + 7 + R() * 4;
        for (let k = 0; k < 7; k++) { const r = 6.5 + R() * 8 * Math.min(1, 0.4 + k * 0.2); d += r * 0.9; add(cx + s * d, z + (R() - 0.5) * 34, r); d += r * 0.9 + 3 + R() * 12; }
      }
    }
    for (let k = 0; k < 400 && this.rocks.length < 58; k++) {
      const z = -130 - R() * 960, x = this.route(z) + (R() - 0.5) * 400, r = 4 + R() * R() * 12;
      const off = Math.abs(x - this.route(z));
      if (off < 34 + r || !free(x, z, r, 14) || Math.hypot(x - this.route(STORY.trawlerZ), z - STORY.trawlerZ) < 75) continue;
      add(x, z, r);
    }
    // Буи-одиночки ведут от гряды к гряде.
    for (const z of [-120, -230, -500, -800]) this.buoys.push({ x: this.route(z) + (z % 100 ? -15 : 15), z, phase: R() });
  }
  route(z: number): number {
    const t = Math.min(1, Math.max(0, (-z - 60) / 200));
    return t * (this.a * Math.sin(-z / 210 + this.c) + this.b * Math.sin(-z / 97 + this.c * 2) * 0.5);
  }
}
