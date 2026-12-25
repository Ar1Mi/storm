import { expect, it } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { Phase, World } from '../src/sim/world';

export const sail = (seed: number, limit = 1200): World => {
  const w = new World(seed), p = new Autopilot(w);
  for (let i = 0; i < limit * 60 && w.phase !== Phase.Done; i++) { p.step(); w.advance(1 / 60); }
  return w;
};
/** Рейсы разложены по файлам: vitest гонит файлы параллельно. */
export const voyages = (from: number, to: number): void => {
  it(`автопилот приводит траулер домой, seed ${from}–${to}`, () => {
    let lo = 1e9, hi = 0, snaps = 0, hits = 0;
    for (let s = from; s <= to; s++) { const w = sail(s); expect(w.phase, `seed ${s}`).toBe(Phase.Done); lo = Math.min(lo, w.time); hi = Math.max(hi, w.time); snaps += w.snaps; hits += w.hits; }
    console.log(`рейс ${(lo / 60).toFixed(1)}–${(hi / 60).toFixed(1)} мин, обрывов ${snaps}, ударов ${hits}`);
  }, 60000);
};
