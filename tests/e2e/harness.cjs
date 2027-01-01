/** Browser test harness: static server, device profiles, real touch, error capture, page audits, summary. */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { execFileSync } = require('node:child_process');

function loadPlaywright() {
  try { return require('playwright'); } catch { /* installed globally on the team machine */ }
  const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
  return require(path.join(root, 'playwright'));
}
const { chromium } = loadPlaywright();

const phone = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
/** insets = notch and home-bar areas, applied to env(safe-area-inset-*). */
const DEVICES = {
  'phone-portrait': { ...phone, viewport: { width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } },
  'phone-landscape': { ...phone, viewport: { width: 844, height: 390 }, insets: { top: 0, bottom: 21, left: 47, right: 47 } },
  'phone-small': { ...phone, viewport: { width: 667, height: 375 } },
  tablet: { ...phone, deviceScaleFactor: 1, viewport: { width: 1180, height: 820 } },
  desktop: { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } },
};

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.png': 'image/png', '.ico': 'image/x-icon',
};
/** Serves `root` (a folder, or {path: html}) under /J1/ like GitHub Pages, so absolute asset paths fail here too. */
function serve(root, port = 0) {
  const base = '/J1/';
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const miss = () => { res.writeHead(404); res.end('not found'); };
    if (url === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (!url.startsWith(base)) return miss();
    const rel = url.slice(base.length) || 'index.html';
    if (typeof root !== 'string') {
      if (!(rel in root)) return miss();
      res.writeHead(200, { 'content-type': 'text/html' }); return res.end(root[rel]);
    }
    const file = path.resolve(root, rel);
    if (!file.startsWith(path.resolve(root) + path.sep)) return miss();
    fs.readFile(file, (err, data) => {
      if (err) return miss();
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' }); res.end(data);
    });
  });
  return new Promise((ok, no) => {
    server.once('error', no);
    server.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}${base}`, close: () => new Promise((d) => { server.close(d); server.closeAllConnections(); }) }));
  });
}

/** Any number of simultaneous fingers, sent as real browser touch input. Coordinates are CSS pixels. */
class Touch {
  constructor(cdp) { this.cdp = cdp; this.fingers = new Map(); }
  #send(type, fingers = this.fingers) {
    const touchPoints = [...fingers].map(([id, p]) => ({ id, x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1 }));
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  }
  async down(id, x, y) { this.fingers.set(id, { x, y }); await this.#send('touchStart'); }
  async move(id, x, y) {
    if (!this.fingers.has(id)) throw new Error(`finger ${id} is not down`);
    this.fingers.set(id, { x, y }); await this.#send('touchMove');
  }
  /** Lifts one finger; the others stay down. Chromium ends exactly the points named in touchEnd. */
  async up(id) { const p = this.fingers.get(id); this.fingers.delete(id); if (p) await this.#send('touchEnd', [[id, p]]); }
  async upAll() { for (const id of [...this.fingers.keys()]) await this.up(id); }
  async tap(x, y, hold = 60) { await this.down(9, x, y); await sleep(hold); await this.up(9); }
  /** Move several fingers together. paths: [{id, from:[x,y], to:[x,y]}]. They stay down; call up or upAll. */
  async drag(paths, { steps = 8, ms = 200 } = {}) {
    for (const p of paths) if (!this.fingers.has(p.id)) await this.down(p.id, ...p.from);
    for (let i = 1; i <= steps; i++) {
      for (const p of paths) this.fingers.set(p.id, { x: p.from[0] + ((p.to[0] - p.from[0]) * i) / steps, y: p.from[1] + ((p.to[1] - p.from[1]) * i) / steps });
      await this.#send('touchMove'); await sleep(ms / steps);
    }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One page on one device, with everything that went wrong on it recorded. */
class Session {
  constructor(name, device, shots) { Object.assign(this, { name, device, shots, problems: [], warnings: [] }); }
  async open(browser, url) {
    const { insets, ...opt } = this.device;
    this.ctx = await browser.newContext(opt);
    await this.attach(await this.ctx.newPage(), url);
  }
  async attach(page, url) {
    this.page = page;
    const origin = new URL(url).origin;
    page.on('console', (m) => {
      if (m.type() === 'error') this.problems.push(`console error: ${m.text()} ${m.location().url ?? ''}`.trim());
      else if (m.type() === 'warning') this.warnings.push(m.text());
    });
    page.on('pageerror', (e) => this.problems.push(`uncaught: ${e.stack ?? e.message}`));
    page.on('crash', () => this.problems.push('the page crashed'));
    page.on('request', (r) => { if (/^(https?|wss?):/.test(r.url()) && new URL(r.url()).origin !== origin) this.problems.push(`outside request: ${r.url()}`); });
    page.on('response', (r) => { if (r.status() >= 400) this.problems.push(`HTTP ${r.status()}: ${r.url()}`); });
    page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') this.problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`); });
    this.cdp = await this.ctx.newCDPSession(page);
    this.touch = new Touch(this.cdp);
    if (this.device.insets) await this.cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: this.device.insets });
    await page.goto(url, { waitUntil: 'load' });
  }
  /** Turn the phone. */
  async rotate() {
    const v = this.page.viewportSize();
    await this.page.setViewportSize({ width: v.height, height: v.width });
    await this.frames(3);
  }
  frames(n = 2) {
    return this.page.evaluate((k) => new Promise((ok) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : ok()); f(); }), n);
  }
  async shot(label) {
    const file = path.join(this.shots, `${this.name}-${label}.png`);
    return { file, png: await this.page.screenshot({ path: file, timeout: 60000 }) };
  }
  /** Fraction of a coarse sample taken by the single most common colour. 1 = a blank picture. */
  async blankness(png) {
    return this.page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const c = new OffscreenCanvas(64, 64), g = c.getContext('2d'); g.drawImage(bmp, 0, 0, 64, 64);
      const d = g.getImageData(0, 0, 64, 64).data, m = new Map();
      for (let i = 0; i < d.length; i += 4) { const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3); m.set(k, (m.get(k) ?? 0) + 1); }
      return Math.max(...m.values()) / 4096;
    }, png.toString('base64'));
  }
  /** Layout faults among visible controls and text: off screen, overlapping, covered, tiny, clipped. */
  audit() { return this.page.evaluate(auditPage, this.device.hasTouch); }
  /** Centre of a visible element, by selector or visible text. */
  async centre(target) {
    const l = typeof target === 'string' ? this.page.locator(target).first() : this.page.getByText(target).first();
    const b = await l.boundingBox({ timeout: 10000 });
    if (!b) throw new Error(`not visible: ${target}`);
    return [b.x + b.width / 2, b.y + b.height / 2];
  }
  /** Press like the person would: a finger on touch devices, otherwise the mouse. */
  async press(target) {
    const [x, y] = await this.centre(target);
    if (this.device.hasTouch) await this.touch.tap(x, y); else await this.page.mouse.click(x, y);
    await this.frames(2);
  }
  async close() { await this.ctx?.close(); }
}

/** Runs in the page. */
function auditPage(touch) {
  const W = innerWidth, H = innerHeight, out = [];
  const shown = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
  const label = (e) => `<${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : ''}> "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24)}"`;
  const scrolls = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflow + getComputedStyle(p).overflowX + getComputedStyle(p).overflowY)) return true; return false; };
  const ctl = [...document.querySelectorAll('button,a[href],input,select,[role=button],[role=slider],[data-control]')].filter((e) => shown(e) && getComputedStyle(e).pointerEvents !== 'none');
  const box = ctl.map((e) => e.getBoundingClientRect());
  ctl.forEach((e, i) => {
    const r = box[i];
    if (!scrolls(e)) {
      if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push(`off screen: ${label(e)}`);
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (top && top !== e && !e.contains(top) && !top.contains(e) && !(top.closest('label')?.control === e)) out.push(`covered: ${label(e)} by ${label(top)}`);
    }
    if (touch && Math.min(r.width, r.height) < 36 && e.type !== 'range') out.push(`small touch target ${Math.round(r.width)}x${Math.round(r.height)}: ${label(e)}`);
    for (let k = i + 1; k < ctl.length; k++) {
      if (e.contains(ctl[k]) || ctl[k].contains(e)) continue;
      const q = box[k], ox = Math.min(r.right, q.right) - Math.max(r.left, q.left), oy = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
      if (ox > 4 && oy > 4) out.push(`overlap: ${label(e)} and ${label(ctl[k])}`);
    }
  });
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), seen = new Set();
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || seen.has(e) || !shown(e) || /SCRIPT|STYLE/.test(e.tagName)) continue;
    seen.add(e);
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    if (parseFloat(cs.fontSize) < 11) out.push(`text ${cs.fontSize}: ${label(e)}`);
    if (e.scrollWidth > e.clientWidth + 2 && cs.overflowX !== 'visible' && !/auto|scroll/.test(cs.overflowX)) out.push(`clipped text: ${label(e)}`);
    if (!scrolls(e) && (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1)) out.push(`text off screen: ${label(e)}`);
  }
  if (document.documentElement.scrollWidth > W + 1) out.push('the page scrolls sideways');
  return out;
}

/** Collects results. A scenario fails if it throws or its page recorded a problem. */
class Runner {
  constructor({ shots, filter }) {
    this.shots = shots; this.filter = filter; this.results = [];
    fs.mkdirSync(shots, { recursive: true });
  }
  async start() {
    this.browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'] });
  }
  async run(name, device, url, fn, { timeout = 120000 } = {}) {
    const id = `${name}@${device}`;
    if (this.filter && !id.includes(this.filter)) return;
    const s = new Session(`${name}-${device}`, DEVICES[device], this.shots), t0 = Date.now(), fails = [];
    let timer;
    try {
      await Promise.race([
        (async () => { await s.open(this.browser, url); await fn(s); })(),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error(`timed out after ${timeout / 1000} s`)), timeout); }),
      ]);
    } catch (e) { fails.push(e.message); await s.shot('failure').catch(() => {}); }
    clearTimeout(timer);
    fails.push(...new Set(s.problems));
    await s.close().catch(() => {});
    this.results.push({ id, fails, warnings: [...new Set(s.warnings)], ms: Date.now() - t0 });
    console.log(`${fails.length ? 'FAIL' : 'pass'}  ${id}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    for (const f of fails) console.log(`      ${f.split('\n').slice(0, 4).join('\n      ')}`);
  }
  /** Prints totals and returns the exit code. Running nothing is a failure. */
  async finish() {
    await this.browser?.close();
    const bad = this.results.filter((r) => r.fails.length).length;
    console.log(`\n${this.results.length - bad} passed, ${bad} failed. Screenshots: ${this.shots}`);
    if (!this.results.length) console.log('No scenario matched.');
    return bad || !this.results.length ? 1 : 0;
  }
}
const check = (ok, msg) => { if (!ok) throw new Error(msg); };
const defaultShots = () => path.join(process.env.E2E_SHOTS ?? path.join(os.tmpdir(), 'backhoe-e2e'));
module.exports = { DEVICES, Runner, check, defaultShots, serve, sleep };
