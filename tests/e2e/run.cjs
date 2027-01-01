/** Browser tests against the production build. Needs Playwright (global install is fine).
 *   npm run e2e                        test dist/ (fails if missing or older than src/)
 *   npm run e2e -- --build             build into a private temp folder first and test that
 *   npm run e2e -- --only=boot@tablet  scenarios whose id contains the text
 *   npm run e2e -- --selftest          check the harness itself on a fixture page, no game needed
 *   --dist=DIR  --port=N  --shots=DIR (or E2E_SHOTS) */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { execFileSync } = require('node:child_process');
const { DEVICES, Runner, check, defaultShots, serve } = require('./harness.cjs');

const ROOT = path.resolve(__dirname, '../..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const ALL = Object.keys(DEVICES);

function newest(dir) {
  return Math.max(...fs.readdirSync(dir, { recursive: true }).map((f) => fs.statSync(path.join(dir, f)).mtimeMs));
}
function findDist() {
  if (args.build) {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'backhoe-dist-'));
    execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], { cwd: ROOT, stdio: 'inherit' });
    return { dir: out, done: () => fs.rmSync(out, { recursive: true, force: true }) };
  }
  const dir = args.dist ? path.resolve(args.dist) : path.join(ROOT, 'dist');
  const index = path.join(dir, 'index.html');
  if (!fs.existsSync(index)) throw new Error(`${index} is missing. Run npm run build, or pass --build.`);
  if (!args.dist && newest(path.join(ROOT, 'src')) > fs.statSync(index).mtimeMs) throw new Error('dist/ is older than src/. Rebuild, or pass --build.');
  return { dir, done: () => {} };
}

// ---------- the game ----------
async function boot(s) {
  await s.page.waitForFunction(() => window.__game || document.body.innerText.includes('could not start'), null, { timeout: 60000 });
  check(await s.page.evaluate(() => !!window.__game), 'the game did not start');
  // Software WebGL takes 0.4 to 1.2 s a frame, which turns play into slow motion. Draw the 3D view only when asked;
  // the real loop, input, physics, career, HUD and sound still run every frame.
  await s.page.evaluate(() => {
    const v = window.__game.view, draw = v.update.bind(v); v.setQuality('low'); window.__draw = 4;
    v.update = (...a) => { if (window.__draw > 0) { window.__draw--; draw(...a); } };
  });
  await s.frames(5);
}
async function gameScenarios(r, url) {
  for (const d of ALL) await r.run('boot', d, url, async (s) => {
    await boot(s);
    const { png } = await s.shot('first-screen');
    check((await s.blankness(png)) < 0.95, 'the first screen is blank');
    const faults = await s.audit();
    check(!faults.length, `layout:\n${faults.join('\n')}`);
  });
  for (const d of ['phone-portrait', 'phone-landscape', 'tablet']) await r.run('rotate', d, url, async (s) => {
    await boot(s);
    await s.rotate(); await s.shot('turned');
    const fit = await s.page.evaluate(() => { const c = document.getElementById('view').getBoundingClientRect(); return [c.width - innerWidth, c.height - innerHeight]; });
    check(fit.every((v) => Math.abs(v) < 2), `canvas does not fill the screen after turning: off by ${fit}`);
    const faults = await s.audit();
    check(!faults.length, `layout after turning:\n${faults.join('\n')}`);
  });
  await require('./play.cjs')(r, url, boot);
  await require('./tools.cjs')(r, url, boot);
}

// ---------- the harness ----------
const FIXTURE = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>body{margin:0;height:100vh;touch-action:none;background:linear-gradient(90deg,red,blue);overflow:hidden}#i{padding-left:env(safe-area-inset-left)}button{position:fixed;width:60px;height:60px;bottom:10px;left:60px}</style>
<div id=i></div><button id=b onclick="window.hits=(window.hits||0)+1">Go</button>
<script>window.log=[];window.most=0;const live=new Set;for(const t of ['pointerdown','pointermove','pointerup','pointercancel'])addEventListener(t,e=>{
 if(t==='pointerdown')live.add(e.pointerId);if(t==='pointerup'||t==='pointercancel')live.delete(e.pointerId);
 most=Math.max(most,live.size);log.push([t,e.pointerId,Math.round(e.clientX),e.pointerType,live.size])})</script>`;
const BROKEN = `<!doctype html><meta name=viewport content="width=device-width"><style>button{position:fixed;width:60px;height:60px;top:0}</style>
<button style="left:0">One</button><button style="left:30px">Two</button><button style="left:-30px;top:200px">Off</button>
<button style="left:200px;width:20px;height:20px">S</button><button style="left:100px;top:300px">Under</button><div style="position:fixed;left:80px;top:280px;width:150px;height:150px;background:#000"></div>
<p style="font-size:8px;margin-top:400px">tiny</p><script>console.error('planted error');fetch('missing.json');setTimeout(()=>{throw new Error('planted throw')})</script>`;

async function selftest(r, url) {
  for (const d of ALL) await r.run('self-input', d, url, async (s) => {
    await s.press('#b');
    check((await s.page.evaluate(() => window.hits)) === 1, 'one press should give one click');
    check((await s.audit()).length === 0, `audit found faults on a good page: ${await s.audit()}`);
    const { png } = await s.shot('fixture');
    check((await s.blankness(png)) < 0.5, 'a gradient was judged blank');
    if (!s.device.hasTouch) return;
    await s.page.evaluate(() => { log.length = 0; most = 0; });
    await s.touch.drag([{ id: 1, from: [80, 150], to: [80, 90] }, { id: 2, from: [300, 150], to: [340, 150] }]);
    let v = await s.page.evaluate(() => ({ most, log }));
    check(v.most === 2, `wanted two thumbs at once, page saw ${v.most}`);
    check(v.log.every((e) => e[3] === 'touch'), 'events were not touch');
    await s.touch.up(1); await s.touch.move(2, 320, 150); await s.touch.move(2, 310, 150); await s.frames(2);
    v = await s.page.evaluate(() => ({ log }));
    check(v.log.filter((e) => e[0] === 'pointerup').length === 1, 'lifting one thumb should end exactly one pointer');
    check(v.log.at(-1)[2] === 310 && v.log.at(-1)[4] === 1, 'the other thumb should keep moving');
    await s.touch.upAll();
    check((await s.page.evaluate(() => log.at(-1)[4])) === 0, 'all thumbs should be up');
    if (s.device.insets) check((await s.page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('i')).paddingLeft))) === s.device.insets.left, 'safe-area inset not applied');
    const w = s.device.viewport.height;
    await s.rotate(); check((await s.page.evaluate(() => innerWidth)) === w, 'rotate did not swap the sides');
  });
  // Planted faults must be caught, so these scenarios are inverted here.
  const inner = new Runner({ shots: r.shots });
  inner.browser = r.browser;
  let faults = [];
  const log = console.log; console.log = () => {};
  await inner.run('planted', 'phone-portrait', url + 'broken.html', async (s) => { await s.page.waitForTimeout(300); faults = await s.audit(); throw new Error('planted failure'); });
  console.log = log;
  const got = [...inner.results[0].fails, ...faults].join('\n');
  await r.run('self-catches', 'desktop', url, async () => {
    for (const want of ['planted failure', 'planted error', 'planted throw', 'HTTP 404', 'overlap:', 'off screen:', 'small touch target', 'covered:', 'text 8px'])
      check(got.includes(want), `missed a planted fault: ${want}\n${got}`);
  });
}

(async () => {
  const r = new Runner({ shots: args.shots ? path.resolve(args.shots) : defaultShots(), filter: args.only });
  let dist, server, code = 1;
  try {
    if (!args.selftest) dist = findDist();
    server = await serve(args.selftest ? { 'index.html': FIXTURE, 'broken.html': BROKEN } : dist.dir, Number(args.port ?? 0));
    await r.start();
    await (args.selftest ? selftest : gameScenarios)(r, server.url);
  } catch (e) { console.error(`e2e: ${e.message}`); r.broken = true; }
  finally {
    code = await r.finish(); if (r.broken) code = 1;
    await server?.close(); dist?.done();
  }
  process.exit(code);
})();
