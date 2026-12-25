// Крайние случаи и скорость: node scripts/edge.mjs
import { chromium, devices } from 'playwright';
const base = process.env.BASE ?? 'http://localhost:4273', bad = [];
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
const ok = (n, v, x = '') => { console.log(v ? '✓' : '✗', n, x); if (!v) bad.push(n); };
const open = async (o, q = 'high', seed = 5) => { const c = await b.newContext(o), p = await c.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => ok('нет исключений', false, e.message)); p.on('console', (m) => { if (m.type() === 'error') ok('нет ошибок в консоли', false, m.text().slice(0, 300)); }); await p.goto(`${base}/?debug=1&seed=${seed}&q=${q}`); await p.waitForFunction(() => window.game?.stage.info.calls > 0); await p.evaluate(() => { document.querySelector('#debug').style.display = 'none'; }); return p; };
const G = (p, f) => p.evaluate(`(() => { const g = window.game, w = g.world; return ${f}; })()`);

await Promise.all([
  (async () => { // касания
    const p = await open({ ...devices['iPhone 13'], defaultBrowserType: undefined }, 'mid'), cdp = await p.context().newCDPSession(p);
    await p.tap('[data-a=start]'); await G(p, '(w.teleport(-420), g.stage.yaw = 0.44)'); await p.waitForTimeout(600);
    const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const go = async (dx, dy) => { await T('touchStart', [{ x: 200, y: 560, id: 1 }]); for (let i = 1; i <= 6; i++) await T('touchMove', [{ x: 200 + (dx * i) / 6, y: 560 + (dy * i) / 6, id: 1 }]); await p.waitForTimeout(150); const r = JSON.parse(await G(p, 'JSON.stringify([w.order.heading, w.order.power, g.stage.yaw])')); await T('touchEnd', []); return r; };
    const up = await go(0, -70), rt = await go(70, 0);
    ok('палец вверх — курс от камеры, полный ход', Math.abs(Math.sin(up[0] + up[2])) < 0.05 && Math.cos(up[0] + up[2]) > 0.99 && up[1] > 0.95, JSON.stringify(up.map((x) => +x.toFixed(2))));
    ok('палец вправо — поворот на 90°', Math.abs(Math.sin(rt[0] + rt[2]) - 1) < 0.02, JSON.stringify(rt.map((x) => +x.toFixed(2))));
    await p.waitForTimeout(100); ok('отпустили — ход сброшен', (await G(p, 'w.order.power')) === 0);
    await p.touchscreen.tap(90, 300); await p.waitForTimeout(1600);
    ok('касание наводит прожектор', await G(p, '(() => { const s = g.stage, V = s.focus.constructor, t = s.pick(90 / innerWidth * 2 - 1, 1 - 300 / innerHeight * 2, new V()), L = s.lampYaw.getWorldPosition(new V()), d = new V(0, 0, -1).transformDirection(s.lampYaw.matrixWorld), q = t.sub(L); return Math.abs(Math.atan2(q.x * d.z - q.z * d.x, q.x * d.x + q.z * d.z)) < 0.12; })()'));
    await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(400);
    ok('поворот экрана', await G(p, 'Math.abs(g.stage.camera.aspect - innerWidth / innerHeight) < 0.01')); await p.close();
  })(),
  (async () => { // клавиатура, пауза, трос, потеря контекста
    const p = await open({ viewport: { width: 1000, height: 700 } });
    await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); ok('старт с клавиатуры', (await G(p, 'g.state')) === 'run');
    await p.keyboard.down('KeyW'); await p.keyboard.down('Space'); await p.waitForTimeout(2500); ok('W — ход, пробел — гудок', await G(p, 'w.tug.v > 1 && w.order.horn')); await p.keyboard.up('KeyW'); await p.keyboard.up('Space');
    await p.keyboard.press('Escape'); const t0 = await G(p, 'w.time'); await p.waitForTimeout(500); ok('пауза останавливает время', (await G(p, 'w.time')) === t0 && (await G(p, 'g.state')) === 'pause');
    await p.click('[data-q=low]'); ok('смена качества', (await G(p, 'g.stage.quality.name')) === 'low'); await p.click('[data-q=high]'); await p.click('[data-a=resume]');
    await G(p, '(w.hitch(), w.teleport(-600), w.strain = 0.999, w.storm = 1.12)'); await p.evaluate(() => { window.game.world.tension = 3; }); await p.keyboard.down('ArrowDown'); await p.waitForTimeout(500);
    ok('обрыв возвращает к подаче троса', await G(p, 'w.snaps === 1 && w.phase === 1')); await p.keyboard.up('ArrowDown');
    await p.evaluate(() => { const e = document.querySelector('#gl').getContext('webgl2').getExtension('WEBGL_lose_context'); window.ext = e; e.loseContext(); }); await p.waitForTimeout(400); ok('потеря контекста — заставка', await p.isVisible('#lost'));
    await p.evaluate(() => window.ext.restoreContext()); await p.waitForTimeout(900); ok('контекст вернулся', !(await p.isVisible('#lost')) && (await G(p, 'g.stage.info.calls > 10')));
    await p.click('[data-a=again]'); await p.waitForTimeout(300); ok('новый рейс', await G(p, 'g.state === "run" && w.phase === 0 && w.time < 2')); await p.close();
  })(),
]);
// Скорость меряется отдельно, чтобы ничто не мешало
for (const [q, cpu, sc] of [['high', 1, 'w.teleport(-660)'], ['mid', 4, 'w.teleport(-660)'], ['mid', 4, '(w.hitch(), w.teleport(-110))']]) {
  const p = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 }, q), cdp = await p.context().newCDPSession(p);
  await p.click('[data-a=start]'); await G(p, `(${sc}, g.pilot(true), g.stage.yaw = w.phase > 1 ? 3.58 : 0.44)`); await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu }); await p.waitForTimeout(2000);
  const r = await p.evaluate(() => new Promise((done) => { const t = [], h0 = performance.memory?.usedJSHeapSize ?? 0; let a = performance.now(); const f = (n) => { t.push(n - a); a = n; if (t.length < 420) requestAnimationFrame(f); else { const h = ((performance.memory?.usedJSHeapSize ?? 0) - h0) / 420 / 1024; t.sort((x, y) => x - y); done({ медиана: +t[210].toFixed(1), p95: +t[399].toFixed(1), p99: +t[415].toFixed(1), кБ_на_кадр: +h.toFixed(1), вызовов: window.game.stage.info.calls, треуг: window.game.stage.info.triangles }); } }; requestAnimationFrame(f); }));
  ok(`скорость ${q}, процессор ÷${cpu}`, r.p95 < 17.5, JSON.stringify(r)); await p.close();
}
await b.close(); console.log(bad.length ? `НЕ ПРОШЛО: ${bad.join('; ')}` : 'всё прошло'); process.exit(bad.length ? 1 : 0);
