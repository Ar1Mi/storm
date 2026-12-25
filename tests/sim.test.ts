import { describe, expect, it } from 'vitest';
import { STORY, TUG } from '../src/config';
import { Boat } from '../src/sim/boat';
import { Chart } from '../src/sim/map';
import { Sea } from '../src/sim/waves';

describe('море', () => {
  it('за молом тихо, в открытом море гребни выше четырёх метров', () => {
    const s = new Sea(); s.storm = 1; let near = 0, far = 0;
    for (let i = 0; i < 4000; i++) { s.t = i * 0.37; near = Math.max(near, Math.abs(s.at(0, -20))); far = Math.max(far, s.at(40, -700)); }
    expect(near).toBeLessThan(1); expect(far).toBeGreaterThan(4); expect(far).toBeLessThan(8);
  });
});
describe('буксир', () => {
  it('на тихой воде выходит на 16–17 узлов и держит курс', () => {
    const s = new Sea(); s.storm = 0; const b = new Boat({ ...TUG }, 0, 0, 0);
    for (let i = 0; i < 3600; i++) b.step(1 / 60, s, TUG.thrust, 0);
    expect(b.v).toBeCloseTo(Math.sqrt(TUG.thrust / TUG.drag), 1); expect(Math.abs(b.x)).toBeLessThan(1);
  });
  it('качается, но не переворачивается и не улетает с волны', () => {
    for (const h of [0, 0.8, 1.6, 2.4, 3.1]) {
      const s = new Sea(); s.storm = 1.15; const b = new Boat({ ...TUG }, 0, -700, h); b.settle(s); let roll = 0, gap = 0;
      for (let i = 0; i < 7200; i++) { s.t += 1 / 60; b.step(1 / 60, s, TUG.thrust, 0); roll = Math.max(roll, Math.abs(b.roll)); gap = Math.max(gap, Math.abs(b.y - s.at(b.x, b.z))); }
      expect(roll).toBeGreaterThan(0.08); expect(roll).toBeLessThan(0.7); expect(gap).toBeLessThan(3.2);
    }
  });
});
describe('карта', () => {
  it('путь чист на 200 seed', () => {
    for (let s = 1; s <= 200; s++) {
      const c = new Chart(s); let gap = 99;
      for (let z = -60; z > STORY.trawlerZ; z -= 5) { const x = c.route(z); for (const r of c.rocks) gap = Math.min(gap, Math.hypot(r.x - x, r.z - z) - r.r); }
      expect(gap, `seed ${s}`).toBeGreaterThan(11);
    }
  });
});
