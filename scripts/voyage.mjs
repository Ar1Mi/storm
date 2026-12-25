// Полный рейс автопилотом в браузере: node scripts/voyage.mjs [папка]. Ускорение ×8, два размера сразу.
import { chromium } from 'playwright';
const base = process.env.BASE ?? 'http://localhost:4273', dir = process.argv[2];
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
const bad = [];
await Promise.all([[390, 844, 3], [1440, 900, 11]].map(async ([w, h, seed]) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: w < 600 ? 2 : 1 }), n = `${w}×${h}`;
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') bad.push(`${n} ${m.text().slice(0, 300)}`); }); p.on('pageerror', (e) => bad.push(`${n} ${e.message}`));
  await p.goto(`${base}/?debug=1&seed=${seed}&q=high`);
  await p.waitForFunction(() => window.game?.stage.info.calls > 0);
  await p.evaluate(() => { document.querySelector('#debug').style.display = 'none'; const g = window.game; window.stat = { calls: 0, tris: 0, said: new Set() }; document.querySelector('[data-a=start]').click(); g.pilot(true); g.speed(8);
    setInterval(() => { const s = window.stat, i = g.stage.info; s.calls = Math.max(s.calls, i.calls); s.tris = Math.max(s.tris, i.triangles); const t = document.querySelector('#say.on'); if (t) s.said.add(t.textContent.slice(0, 22)); }, 60); });
  await p.waitForFunction(() => window.game.state === 'done', null, { timeout: 110000 }).catch(() => bad.push(`${n}: рейс не закончен`));
  await p.waitForTimeout(1500);
  if (dir) await p.screenshot({ path: `${dir}/done-${w}.png` });
  console.log(n, await p.evaluate(() => { const g = window.game, s = window.stat; return JSON.stringify({ время: Math.round(g.world.time), обрывов: g.world.snaps, ударов: g.world.hits, вызовов: s.calls, треугольников: s.tris, сообщения: [...s.said], итог: document.querySelector('#done p').textContent }); }));
}));
await b.close();
console.log(bad.length ? `ОШИБКИ\n${[...new Set(bad)].join('\n')}` : 'консоль чистая'); process.exit(bad.length ? 1 : 0);
