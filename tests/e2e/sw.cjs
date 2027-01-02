/** Updates and offline play: one address whose files change under the browser, as on GitHub Pages.
 *   node tests/e2e/sw.cjs --live=DIR --new=DIR --later=DIR [--shots=DIR] */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { DEVICES, Runner, check, sleep } = require('./harness.cjs');
const a = Object.fromEntries(process.argv.slice(2).map((x) => x.replace(/^--/, '').split('=')));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
class Pages {
  log = []; root = ''; mode = 'ok'; sockets = new Set();
  constructor() { this.s = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), rel = u.replace(/^\/J1\//, '') || 'index.html'; this.log.push(`${rel}`);
    if (this.mode === 'hang') return; if (this.mode === '503') { r.writeHead(503); return r.end('busy'); } if (this.mode === 'noassets' && rel.startsWith('assets/')) { r.writeHead(404); return r.end('nope'); }
    const f = path.join(this.root, rel); if (!u.startsWith('/J1/') || !fs.existsSync(f)) { r.writeHead(404); return r.end('not found'); } const d = fs.readFileSync(f), tag = `"${d.length}-${require('node:crypto').createHash('md5').update(d).digest('hex').slice(0, 8)}"`, h = { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'max-age=600', etag: tag };
    if (q.headers['if-none-match'] === tag) { r.writeHead(304, h); return r.end(); } r.writeHead(200, h); r.end(d); }); this.s.on('connection', (c) => { this.sockets.add(c); c.on('close', () => this.sockets.delete(c)); }); }
  up(port = 0) { return new Promise((ok) => this.s.listen(port, '127.0.0.1', () => { this.port = this.s.address().port; this.url = `http://127.0.0.1:${this.port}/J1/`; ok(); })); }
  down() { const d = new Promise((ok) => this.s.close(ok)); for (const c of this.sockets) c.destroy(); return d; }
}
const js = (d) => fs.readdirSync(path.join(d, 'assets')).find((f) => f.endsWith('.js'));
(async () => {
  const r = new Runner({ shots: a.shots ?? '/tmp', filter: a.only }); await r.start(); const P = (n) => `${n}@phone-portrait`; void P;
  const run = (name, f) => r.run(name, 'phone-portrait', 'about:blank', async (s) => { const w = new Pages(); await w.up(); s.page.removeAllListeners('response'); s.page.removeAllListeners('requestfailed'); s.page.removeAllListeners('console'); s.page.removeAllListeners('request'); const logs = []; s.page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
    const ver = async () => { await s.page.waitForFunction(() => window.__game, null, { timeout: 40000 }); await s.page.evaluate(() => { const v = window.__game.view, d = v.update.bind(v); v.setQuality('low'); window.__draw = 2; v.update = (...a) => { if (window.__draw > 0) { window.__draw--; d(...a); } }; }); await sleep(300); const src = await s.page.evaluate(() => document.querySelector('script[src]').src.split('/').pop()); return src === js(a.live) ? 'live' : src === js(a.new) ? 'new' : src === js(a.later) ? 'later' : src; };
    const ready = () => s.page.evaluate(async () => { await navigator.serviceWorker.ready; await new Promise((ok) => setTimeout(ok, 1500)); }), kept = () => s.page.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) out.push(`${k}:${q.url.split('/J1/')[1]}`); return out; });
    try { await f(s, w, { ver, ready, kept, logs, go: (x = '') => s.page.goto(w.url + x, { waitUntil: 'load' }), eq: (g, want, t) => { console.log(`      ${t}: ${JSON.stringify(g)}`); check(g === want, `${t}: wanted ${want}, got ${g}`); } }); } finally { await w.down().catch(() => {}); } }, { timeout: 150000 });
  const SAVE = { v: 2, started: true, cash: 4321, rep: 410, condition: 66, seconds: 5000, jobs: { yard: { stars: 5, best: 90, plays: 2 }, lane: { stars: 3, best: 290, plays: 1 }, drain: { stars: 3, best: 300, plays: 1 }, ditch: { stars: 4, best: 400, plays: 1 }, stone: { stars: 5, best: 200, plays: 1 }, footings: { stars: 2, best: 500, plays: 3 } }, licences: ['services'], upgrades: { engine: 1, flow: 2, pressure: 0 }, buckets: ['standard', 'wide'], bucket: 'wide', tyresOwned: ['industrial', 'mud'], tyres: 'mud', paints: ['biscuit', 'plum'], paint: 'plum', seenTips: ['staff'], seenChapters: [1, 2, 3], settings: { input: { pattern: 'backhoe', invertBoom: true, leftHanded: true, size: 1.2, haptics: false, steering: 'buttons' }, quality: 'low', tips: false, volumes: { master: 0.4, machine: 0.7, effects: 0.3, ambience: 0.1, music: 0 } } };
  await run('upgrade', async (s, w, t) => {
    w.root = a.live; await t.go(); await s.page.evaluate((v) => localStorage.setItem('backhoe-sim', v), JSON.stringify(SAVE)); await s.page.reload(); t.eq(await t.ver(), 'live', 'old page');
    // let the live build itself change and write the save: buy a paint job and repairs
    await s.press(s.id('btn-continue')); await s.press(s.id('btn-garage')); await s.press(s.id('btn-repair')); await sleep(300); const was = JSON.parse(await s.page.evaluate(() => localStorage.getItem('backhoe-sim'))); console.log('      written by the live build: cash', was.cash, 'condition', was.condition, 'v', was.v);
    w.root = a.new; await s.page.reload(); t.eq(await t.ver(), 'new', 'after the release, on a normal refresh'); await s.shot('upgraded-title');
    await s.press(s.id('btn-continue')); await s.seen('screen-map'); await s.shot('upgraded-map'); console.log('      shown:', await s.page.locator(s.id('cash')).first().innerText()); await s.press(s.id('btn-garage')); await s.seen('screen-garage'); await s.shot('upgraded-garage');
    await s.press(s.id('tab-fittings')); await s.shot('upgraded-fittings'); await s.press(s.id('tab-paint')); const other = s.page.locator('.paint:not(.on):not([disabled])').first(); await other.scrollIntoViewIfNeeded(); const pid = await other.getAttribute('data-testid'); await s.press(s.id(pid)); await sleep(300); const now = JSON.parse(await s.page.evaluate(() => localStorage.getItem('backhoe-sim')));
    const lost = []; for (const k of Object.keys(was)) if (!['v', 'cash', 'paint', 'paints'].includes(k) && JSON.stringify(was[k]) !== JSON.stringify(now[k])) lost.push(`${k}: ${JSON.stringify(was[k])} to ${JSON.stringify(now[k])}`); check(!lost.length, `changed by the upgrade: ${lost}`); check(was.paints.every((x) => now.paints.includes(x)) && now.cash <= was.cash && now.cash >= was.cash - 200 && now.v === 3, `cash or paint wrong: ${now.cash} ${now.paints}`); console.log('      written by the new build: cash', now.cash, 'paints', now.paints.join(), 'tools', JSON.stringify(now.tools));
  });
  await run('offline', async (s, w, t) => {
    w.root = a.new; await t.go(); await t.ver(); await t.ready(); console.log('      cached:', (await t.kept()).join(', ')); console.log('      requests on a first visit:', w.log.join(', ')); await w.down(); await s.page.reload(); t.eq(await t.ver(), 'new', 'offline refresh'); await s.press(s.id('btn-sandbox')); await s.press(s.id('sandbox-farm')); await s.seen('hud'); await s.shot('offline-playing');
    for (const u of ['index.html', '?from=home', '#x']) { await t.go(u); t.eq(await t.ver(), 'new', `offline at ${u}`); } console.log('      errors offline:', t.logs.length, t.logs[0] ?? '');
  });
  await run('update', async (s, w, t) => {
    w.root = a.new; await t.go(); await t.ver(); await t.ready(); w.root = a.later; await s.page.reload(); t.eq(await t.ver(), 'later', 'one normal refresh after an update'); await sleep(2500); const k = await t.kept(); console.log('      cached:', k.join(', ')); check(!k.some((x) => x.includes(js(a.new))) || js(a.new) === js(a.later), 'the old build stayed in the cache');
    const port = w.port; await w.down(); await s.page.reload(); t.eq(await t.ver(), 'later', 'offline after the update'); const w2 = new Pages(); w2.root = a.new; await w2.up(port); await s.page.reload(); t.eq(await t.ver(), 'new', 'rolled back'); await sleep(2000); await w2.down(); await s.page.reload(); t.eq(await t.ver(), 'new', 'offline after the roll-back');
  });
  await run('two-tabs', async (s, w, t) => {
    w.root = a.new; await t.go(); await t.ver(); await t.ready(); const two = await s.ctx.newPage(); w.root = a.later; await two.goto(w.url); await two.waitForFunction(() => window.__game); await sleep(2500); await s.press(s.id('btn-sandbox')); await s.press(s.id('sandbox-farm')); await s.seen('hud'); console.log('      the old tab still plays'); await s.page.reload(); t.eq(await t.ver(), 'later', 'old tab after refresh');
  });
  await run('half-deployed', async (s, w, t) => {
    w.root = a.new; await t.go(); await t.ver(); await t.ready(); w.root = a.later; w.mode = 'noassets'; await s.page.reload(); await sleep(4000); const dead = !(await s.page.evaluate(() => !!window.__game)); console.log('      new page, its files still missing on the server: game started', !dead, '; cached', (await t.kept()).join(', ')); await s.shot('half-deployed'); w.mode = 'ok'; await s.page.reload(); t.eq(await t.ver(), 'later', 'refresh once the files are there'); await sleep(2000);
    w.root = a.new; w.mode = 'noassets'; await s.page.reload(); await sleep(2500); await w.down(); await s.page.reload(); const v = await t.ver(); console.log('      offline right after a half deploy:', v); check(v === 'new' || v === 'later', 'no whole version left');
  });
  await run('bad-server', async (s, w, t) => {
    w.root = a.new; await t.go(); await t.ver(); await t.ready(); w.mode = '503'; await s.page.reload({ waitUntil: 'load' }).catch(() => {}); await sleep(1500); console.log('      server answers 503: page shows', JSON.stringify((await s.page.evaluate(() => document.body.innerText)).slice(0, 60)), 'game', await s.page.evaluate(() => !!window.__game));
    w.mode = 'hang'; const t0 = Date.now(); const got = await s.page.goto(w.url, { timeout: 45000 }).then(() => 'loaded', () => 'nothing'); console.log(`      server never answers: ${got} after ${((Date.now() - t0) / 1000).toFixed(0)} s`); w.mode = 'ok'; await t.go(); t.eq(await t.ver(), 'new', 'server well again');
  });
  await run('first-visit-cut', async (s, w, t) => {
    w.root = a.new; w.mode = 'ok'; await t.go(); await w.down(); await sleep(3000); console.log('      network lost right after the page loaded; cached:', (await t.kept()).join(', ') || 'nothing'); await s.page.reload().catch(() => {}); await sleep(2500); console.log('      offline refresh then starts the game:', await s.page.evaluate(() => !!window.__game).catch(() => false));
  });
  process.exit(await r.finish());
})();

