import { clamp } from './math';
import { Phase, type World } from './world';

/** Проходит рейс сам: для тестов и показа. */
export class Autopilot {
  constructor(private readonly w: World) {}
  step(): void {
    const { tug: g, trawler: t, chart: c, order: o, phase } = this.w;
    let x: number, z: number, p = 1;
    if (phase === Phase.Rig || (phase === Phase.Out && g.z < t.z + 110)) {
      x = t.px(0, 24); z = t.pz(0, 24);
      const d = Math.hypot(x - g.x, z - g.z);
      p = d < 9 ? 0 : clamp((d - 6) / 34 - (g.v - 2) * 0.10, 0.12, 1);
      if (this.w.reachable) p = g.v > 2.2 ? -0.5 : 0;
    } else if (phase === Phase.Out) { z = g.z - 42; x = c.route(z); } else {
      z = Math.min(g.z + 42, -16); x = g.z > -85 ? 0 : c.route(z);
      // На сильном рывке сбросить ход
      p = clamp(1.05 - Math.max(0, this.w.tension - 0.75) * 0.9 - this.w.strain * 0.8, 0.15, 0.9);
    }
    o.heading = Math.atan2(x - g.x, -(z - g.z)); o.power = p;
  }
}
