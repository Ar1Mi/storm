import { expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { sail } from './sail';

const haul = (power: number): number => {
  let snaps = 0;
  for (let s = 1; s <= 8; s++) {
    const w = new World(s); w.hitch(); w.storm = 1.12;
    for (let i = 0; i < 90 * 60; i++) { w.order.heading = Math.PI; w.order.power = power; w.advance(1 / 60); }
    snaps += w.snaps;
  }
  return snaps;
};
it('на полном ходу трос рвётся, на среднем держит', () => { expect(haul(1)).toBeGreaterThanOrEqual(4); expect(haul(0.5)).toBe(0); }, 60000);
it('одинаковый seed даёт одинаковый рейс', () => { const a = sail(5, 120), b = sail(5, 120); expect(a.tug.x).toBe(b.tug.x); expect(a.tug.z).toBe(b.tug.z); }, 60000);
