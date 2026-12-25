// Снимки сцен: node scripts/look.mjs папка имя=ш×в:js [...]   js получает g = window.game
import { chromium } from 'playwright';
const [dir, ...shots] = process.argv.slice(2), base = process.env.BASE ?? 'http://localhost:4273';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
await Promise.all(shots.map(async (s) => {
  const [, name, w, h, wait, js] = s.match(/^([^=]+)=(\d+)x(\d+):([\d.]+):([\s\S]*)$/);
  const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +w < 600 ? 2 : 1 });
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(name, m.text().slice(0, 1500)); }); p.on('pageerror', (e) => console.log(name, e.message));
  await p.goto(`${base}/?debug=1&seed=5&q=${process.env.Q ?? 'high'}`);
  await p.waitForFunction(() => window.game?.stage.info.calls > 0, null, { timeout: 20000 });
  await p.evaluate(() => { document.querySelector('#debug').style.display = 'none'; });
  if (js) await p.evaluate((c) => new Function('g', c)(window.game), js);
  await p.waitForTimeout(+wait * 1000);
  await p.screenshot({ path: `${dir}/${name}.png` });
  console.log(name, JSON.stringify(await p.evaluate(() => { const i = window.game.stage.info; return { calls: i.calls, tris: i.triangles, fps: Math.round(window.game.fps) }; })));
}));
await b.close();
