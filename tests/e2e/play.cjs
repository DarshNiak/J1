/** Plays the game through its real screens with real touches (mouse on desktop). */
const path = require('node:path');
const { bundle, check, sleep } = require('./harness.cjs');

const state = (s) => s.page.evaluate(() => {
  const g = window.__game, m = g.sim.state, c = g.input.controls, q = m.quat;
  return { x: m.pos.x, y: m.pos.y, z: m.pos.z, yaw: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)), speed: m.speed, seat: m.seat, stabL: m.stabL, stabR: m.stabR,
    swing: m.swing, boom: m.boom, dipper: m.dipper, bucket: m.bucket, arm: m.loaderArm, lb: m.loaderBucket, rear: m.rear.volume, front: m.front.volume, paused: g.game.paused, camera: g.view.camera, steer: c.steer, throttle: c.throttle, direction: c.direction };
});
const text = (s, id) => s.page.locator(s.id(id)).first().innerText();
const control = async (s, name) => { const b = await s.page.locator(`[data-control="${name}"]`).boundingBox({ timeout: 10000 }); check(b, `control ${name} is not shown`); return b; };
const inJob = async (s) => { await s.seen('hud'); await s.until(() => !window.__game.game.paused && !document.querySelector('.veil.on')); await s.frames(3); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Drives with thumbs on the steering wheel and the throttle, like a player. */
class Thumbs {
  constructor(s) { this.s = s; this.turn = 0; }
  async wheel(steer) {
    const b = await this.box('wheel'), R = b.width * 0.38, cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const want = -Math.sign(steer) * 1.9 * Math.abs(steer) ** 0.8, at = (t) => [cx + Math.sin(t) * R, cy - Math.cos(t) * R];
    if (!this.holding) { await this.s.touch.down(1, ...at(0)); this.holding = true; this.turn = 0; }
    while (Math.abs(want - this.turn) > 0.02) { this.turn += Math.max(-0.7, Math.min(0.7, want - this.turn)); await this.s.touch.move(1, ...at(this.turn)); }
  }
  async go(v) {
    const b = await this.box('throttle'), y = b.y + b.height * (0.9 - 0.78 * v), x = b.x + b.width / 2;
    if (v <= 0) { if (this.gas) { await this.s.touch.up(2); this.gas = false; } return; }
    if (this.gas) await this.s.touch.move(2, x, y); else { await this.s.touch.down(2, x, y); this.gas = true; }
  }
  async shuttle(dir) { const b = await this.box('shuttle'); await this.s.touch.tap(b.x + b.width / 2, b.y + b.height * (dir > 0 ? 1 / 6 : dir < 0 ? 5 / 6 : 0.5)); }
  async box(n) { const c = (this.boxes ??= {}); return (c[n] ??= await control(this.s, n)); }
  async stop() {
    await this.go(0); const b = await this.box('brake'); await this.s.touch.down(3, b.x + b.width / 2, b.y + b.height / 2);
    for (let i = 0; i < 100 && Math.abs((await state(this.s)).speed) > 0.05; i++) await sleep(50);
    await this.s.touch.up(3);
  }
  async release() { if (this.holding) await this.s.touch.up(1); this.holding = false; await this.go(0); }
  /** Follow planner legs; stop early when `done`. */
  async follow(legs, done) {
    for (const leg of legs) {
      await this.stop(); await this.shuttle(leg.dir); let i = 0; const end = leg.pts.at(-1);
      for (let n = 0; n < 900; n++) {
        if (await done()) { await this.stop(); return true; }
        const p = await state(this.s), ax = p.x - Math.sin(p.yaw) * 1.085, az = p.z - Math.cos(p.yaw) * 1.085;
        while (i < leg.pts.length - 1 && Math.hypot(leg.pts[i].x - ax, leg.pts[i].z - az) < 2) i++;
        if (i === leg.pts.length - 1 && ((end.x - ax) * Math.sin(end.yaw) + (end.z - az) * Math.cos(end.yaw)) * leg.dir < 0.2) break;
        const over = i === leg.pts.length - 1 ? 1.7 : 0, q = leg.pts[i], tx = q.x + Math.sin(end.yaw) * leg.dir * over - ax, tz = q.z + Math.cos(end.yaw) * leg.dir * over - az;
        const left = tx * Math.cos(p.yaw) - tz * Math.sin(p.yaw);
        await this.wheel(Math.max(-1, Math.min(1, Math.atan((2 * left * 2.17) / Math.max(1.5, tx * tx + tz * tz)) / 0.698)));
        const rem = (leg.pts.length - 1 - i) * 0.7, want = Math.min(2, 0.6 + rem * 0.4);
        await this.go(Math.abs(p.speed) < want ? 0.55 : 0);
        await this.s.frames(1);
      }
    }
    await this.stop(); return done();
  }
}

/** Hold joysticks until the joints reach a goal. Excavator pattern, found by watching which way each joint moves. */
async function levers(s, goal, frames = 130) {
  const L = await control(s, 'stickL'), R = await control(s, 'stickR'), c = (b) => [b.x + b.width / 2, b.y + b.height / 2];
  const sp = (e) => (Math.abs(e) < 0.08 ? 0 : Math.max(-1, Math.min(1, e * 2 + Math.sign(e) * 0.2)));
  await s.touch.down(1, ...c(L)); await s.touch.down(2, ...c(R));
  let p;
  for (let i = 0; i < frames; i++) {
    p = await state(s);
    const e = Object.fromEntries(Object.entries(goal).map(([k, v]) => [k, v - p[k]]));
    if (Object.values(e).every((v) => Math.abs(v) < 0.1)) break;
    // left stick: x swings (the operator faces the rear), y up = reach out. right stick: y up = boom down, x left = curl in
    const lx = sp(e.swing ?? 0), ly = sp(e.dipper ?? 0), rx = sp(e.bucket ?? 0), ry = -sp(e.boom ?? 0), r = L.width * 0.34;
    await s.touch.move(1, c(L)[0] + lx * r, c(L)[1] - ly * r); await s.touch.move(2, c(R)[0] + rx * r, c(R)[1] - ry * r);
    await s.frames(1);
  }
  await s.touch.up(1); await s.touch.up(2);
  const off = Object.entries(goal).filter(([k, v]) => Math.abs(v - p[k]) > 0.15).map(([k, v]) => `${k} ${p[k].toFixed(2)} wanted ${v.toFixed(2)}`);
  return off;
}
const savedGame = (over = {}) => ({ v: 2, started: true, cash: 20000, rep: 60, condition: 70, seconds: 0, jobs: { yard: { stars: 5, best: 60, plays: 1 }, lane: { stars: 3, best: 300, plays: 1 } }, ...over });

module.exports = async (r, url, boot) => {
  const planner = await bundle(path.resolve(__dirname, '../bot/plan.ts'));

  for (const d of ['phone-portrait', 'phone-landscape']) await r.run('first-job', d, url, async (s) => {
    await boot(s); await s.seen('screen-title'); await s.look('1-title');
    await s.press(s.id('btn-continue')); await s.seen('screen-map'); await s.look('2-map');
    await s.press(s.id('job-yard')); await s.press(s.id('btn-job')); await s.seen('screen-brief'); await s.look('3-brief');
    await s.press(s.id('btn-start')); await inJob(s); await s.page.evaluate(() => window.__game.view.setQuality('low')); await s.look('4-start');
    const tips = new Set(), t = new Thumbs(s), HALF = Math.PI / 2, t0 = Date.now();
    const goals = [['cp1', { x: 1.5, z: -8, yaw: HALF }], ['cp2', { x: 16.5, z: 4, yaw: 0.3 }], ['cp3', { x: -4, z: 12, yaw: -HALF }], ['bay', { x: -17.5, z: 12, yaw: HALF }]];
    for (let i = 0; i < goals.length; i++) {
      const done = async () => { tips.add((await text(s, 'hud-message')).slice(0, 60)); return s.page.evaluate((n) => { const o = document.querySelector(`[data-testid="objective-${'abcd'[n]}"]`); return !o || o.classList.contains('done') || !!document.querySelector('[data-testid=screen-result]'); }, i); };
      let ok = false;
      for (let tries = 0; tries < 4 && !ok; tries++) {
        const p = await state(s), blocks = planner.blocksFrom(await s.page.evaluate(() => window.__game.sim.props.map((q) => ({ def: q.def, pos: { ...q.pos }, quat: { ...q.quat } }))));
        const legs = planner.plan(p, goals[i][1], blocks.filter((q) => q.hx > 0.25), 80000); // cones may be brushed check(legs, `no way to ${goals[i][0]} from ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        ok = await t.follow(legs, done); if (!ok && i === 3) { await t.release(); await sleep(1500); ok = await done(); }
      }
      await t.release();
      if (!ok) { await s.shot(`stuck-${goals[i][0]}`); throw new Error(`could not finish step ${i + 1}: ${JSON.stringify(await state(s))}`); }
      if (i === 0) await s.look('5-driving');
      if (i < 3) await s.seen(`objective-${'abcd'[i + 1]}`);
    }
    await s.seen('screen-result', 60000); await sleep(1500); await s.look('6-result');
    console.log(`      first job by touch: ${await s.page.getAttribute(s.id('result-stars'), 'data-stars')} stars, paid ${await text(s, 'pay-total')}, ${((Date.now() - t0) / 1000).toFixed(0)}s real time; tips: ${[...tips].filter(Boolean).join(' | ')}`);
    const cash = await s.page.evaluate(() => JSON.parse(localStorage.getItem('backhoe-sim')));
    check(cash.jobs.yard?.stars >= 1, 'the finished job was not saved');
    await s.page.reload(); await boot(s); await s.seen('screen-title'); await s.press(s.id('btn-continue')); await s.seen('screen-map');
    check((await text(s, 'cash')).replace(/\D/g, '') === String(cash.cash), `cash after reload ${await text(s, 'cash')}, saved ${cash.cash}`);
    await s.look('7-map-after-reload');
  }, { timeout: 480000 });

  for (const d of ['phone-landscape', 'phone-portrait', 'phone-small']) await r.run('backhoe', d, url, async (s) => {
    await boot(s); await s.press(s.id('btn-sandbox')); await s.seen('screen-sandbox'); await s.look('1-sandbox');
    await s.press(s.id('sandbox-village')); await inJob(s); await s.page.evaluate(() => window.__game.view.setQuality('low'));
    await s.press('[aria-label="Swap seat"]'); await s.until(() => window.__game.sim.state.seat === 'dig'); await sleep(800); await s.look('2-dig-seat');
    // both legs at once, one thumb each
    const a = await control(s, 'stabLD'), b = await control(s, 'stabRD');
    await s.touch.down(1, a.x + 20, a.y + 20); await s.touch.down(2, b.x + 20, b.y + 20);
    await s.until(() => window.__game.sim.state.stabL > 0.6 && window.__game.sim.state.stabR > 0.6, null, 60000); await s.touch.up(1); await s.touch.up(2);
    const rpm = await control(s, 'rpm'); await s.touch.tap(rpm.x + rpm.width / 2, rpm.y + rpm.height * 0.2);
    const step = async (what, g) => { const off = await levers(s, g); if (off.length) s.fault(`levers, ${what}: ${off.join(', ')}`); };
    await step('reach out', { dipper: -1.2, boom: 0.6, bucket: -0.6 }); await step('lower', { boom: 0.25, dipper: -1.1 });
    await levers(s, { boom: -0.15, dipper: -1.2 }, 30); await s.look('3-digging');
    await levers(s, { dipper: -1.9, bucket: -1.5 }, 40); await levers(s, { bucket: -2.1, boom: 0.7 }, 70); await s.look('4-lifted');
    const got = (await state(s)).rear; if (got < 0.03) s.fault(`one scoop by touch held only ${got.toFixed(3)} m3`);
    await step('raise', { boom: 0.9 }); await step('swing', { swing: 1 }); await levers(s, { bucket: 0.4 }, 60); await s.until(() => window.__game.sim.state.rear.volume < 0.02, null, 20000).catch(() => s.fault('bucket did not empty')); await s.look('5-dumped');
    // turn the phone in the middle of work, then pause
    await s.rotate(); await s.until(() => { const c = document.getElementById('view'); return Math.abs(c.getBoundingClientRect().width - innerWidth) < 2; }); await sleep(900); await s.look('6-rotated');
    check((await state(s)).seat === 'dig', 'turning the phone changed the seat');
    await step('after turning', { swing: 0.5, bucket: -0.5 });
    await s.press(s.id('btn-pause')); await s.seen('screen-pause'); await s.look('7-paused');
    const p0 = await state(s); await sleep(700); const p1 = await state(s); check(p0.boom === p1.boom && p0.y === p1.y, 'the machine moved while paused');
    await s.press(s.id('btn-resume')); await inJob(s);
    console.log(`      scooped ${got.toFixed(2)} m3 by touch`);
  }, { timeout: 400000 });

  for (const d of ['phone-portrait', 'phone-landscape', 'phone-small', 'tablet', 'desktop']) await r.run('menus', d, url, async (s) => {
    await boot(s); await s.seen('screen-title'); await s.look('1-title');
    await s.press(s.id('btn-settings')); await s.seen('screen-settings'); await s.look('2-settings');
    await s.press(s.id('set-pattern-backhoe')); await s.press(s.id('btn-back')); await s.press(s.id('btn-continue')); await s.seen('screen-map'); await s.look('3-map');
    await s.press(s.id('btn-garage')); await s.seen('screen-garage'); await s.look('4-garage');
    const money = async () => Number((await text(s, 'cash')).replace(/\D/g, '')), c0 = await money();
    await s.press(s.id('btn-upgrade-engine')); const c1 = await money(); check(c1 < c0, `buying an engine step did not cost anything: ${c0} to ${c1}`);
    await s.press(s.id('btn-repair')); check((await money()) < c1, 'repair did not cost anything');
    await s.press(s.id('tab-fittings')); await s.look('5-fittings'); await s.page.locator(s.id('btn-bucket-wide')).scrollIntoViewIfNeeded(); await s.press(s.id('btn-bucket-wide')); await s.press(s.id('tab-paint')); await s.page.locator('.paint').first().scrollIntoViewIfNeeded(); await s.look('6-paint');
    const paint = s.page.locator('.paint:not(.on):not([disabled])').first(), pid = await paint.getAttribute('data-testid'); await paint.scrollIntoViewIfNeeded(); await s.press(s.id(pid));
    const c2 = await money(); await s.page.reload(); await boot(s); await s.press(s.id('btn-continue')); await s.press(s.id('btn-garage')); await s.seen('screen-garage');
    check((await money()) === c2, `money after reload ${await money()}, before ${c2}`);
    const sv = await s.page.evaluate(() => JSON.parse(localStorage.getItem('backhoe-sim')));
    check(sv.upgrades.engine === 1 && sv.bucket === 'wide' && sv.settings.input.pattern === 'backhoe' && `btn-paint-${sv.paint}` === pid && sv.condition === 100, `save lost something: ${JSON.stringify(sv).slice(0, 300)}`);
    await s.press(s.id('btn-back')); await s.press(s.id('job-drain')); await s.press(s.id('btn-job')); await s.seen('screen-brief'); await s.look('7-brief');
    await s.press(s.id('btn-start')); await inJob(s); await s.look('8-job');
    // synthetic endings: real dialogs, event raised by hand
    await s.page.evaluate(() => window.__game.bus.emit('rollover', {})); await s.seen('screen-rollover'); await s.look('9-rollover');
    await s.press(s.id('btn-recover')); await inJob(s);
    if (!s.device.hasTouch) await s.page.keyboard.press('Escape'); else await s.press(s.id('btn-pause'));
    await s.seen('screen-pause'); await s.look('10-pause'); await s.press(s.id('btn-settings')); await s.seen('screen-settings'); await s.press(s.id('btn-back')); await s.seen('screen-pause');
    await s.press(s.id('btn-quit')); await s.seen('screen-map');
  }, { timeout: 300000, save: savedGame() });

  for (const d of ['phone-portrait', 'phone-small']) await r.run('signoff', d, url, async (s) => {
    const start = async (id) => { await s.seen('screen-map'); await s.page.locator(s.id(`job-${id}`)).first().scrollIntoViewIfNeeded(); await s.press(s.id(`job-${id}`)); await s.press(s.id('btn-job')); await s.press(s.id('btn-start')); await inJob(s); };
    await boot(s); await s.press(s.id('btn-continue')); await start('lane');
    // Shortcut: the ground is set by hand to "good enough, not tidy". The button, scoring and screens are real.
    await s.page.evaluate(() => { const t = window.__game.sim.terrain; for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) { const x = i * t.cell - t.half, z = k * t.cell - t.half, n = k * t.n + i; if (Math.abs(x - 4) < 2.5 && Math.abs(z) < 2.5) t.height[n] = 0.12; if (Math.abs(x - 5) < 3 && Math.abs(z - 9.5) < 2) t.height[n] = t.original[n] + 0.2; } });
    await s.seen('btn-signoff'); await s.look('1-ready'); await s.press(s.id('btn-signoff')); await s.seen('screen-result'); await sleep(1500); await s.look('2-result');
    await s.press(s.id('btn-next')); await s.seen('screen-brief'); await s.press(s.id('btn-back'));
    await start('cable'); const c0 = await s.page.evaluate(() => localStorage.getItem('backhoe-sim'));
    await s.page.evaluate(() => window.__game.bus.emit('utilityStrike', { propId: 'cab1', kind: 'buried_cable', pos: { x: 0, y: 0, z: 0 } }));
    await s.seen('screen-failed'); await s.look('3-failed'); check(JSON.parse(c0).cash === (await s.page.evaluate(() => JSON.parse(localStorage.getItem('backhoe-sim')).cash)), 'a failed job changed the money');
    await s.press(s.id('btn-restart')); await inJob(s); check((await text(s, 'hud-objectives')).includes('Mind the Cable'), 'Try again did not restart the job');
  }, { timeout: 200000, save: savedGame({ jobs: Object.fromEntries(['yard', 'drain', 'ditch', 'stone', 'storm', 'footings'].map((k) => [k, { stars: 5, best: 99, plays: 1 }])), licences: ['services','quarry','street','emergency'] }) });

  await r.run('sound', 'phone-portrait', url, async (s) => {
    await boot(s); await sleep(500);
    check((await s.page.evaluate(() => window.__audio.every((c) => c.state !== 'running'))) && (await s.loudness()) === 0, 'sound before any tap');
    await s.press(s.id('btn-sandbox')); await s.until(() => window.__audio.some((c) => c.state === 'running'), null, 15000);
    await s.press(s.id('sandbox-village')); await inJob(s); await sleep(4000);
    const idle = await s.loudness(); check(idle > 0.001, `no sound in a running job (${idle})`);
    const t = new Thumbs(s); await t.shuttle(1); await t.go(0.9); await sleep(2500); const work = await s.loudness(); await t.release();
    await s.press(s.id('btn-pause')); await s.seen('screen-pause'); const fade = []; for (let i = 0; i < 6; i++) { await sleep(900); fade.push((await s.loudness()).toFixed(4)); } const paused = Number(fade.at(-1));
    await s.press(s.id('btn-quit')); await s.seen('screen-title'); await sleep(2500); const menu = await s.loudness();
    await s.press(s.id('btn-settings')); const m = s.page.locator(s.id('set-master')); await m.scrollIntoViewIfNeeded(); await m.fill('0'); await sleep(1200); const mute = await s.loudness();
    console.log(`      loudness (RMS): idle ${idle.toFixed(4)}, driving ${work.toFixed(4)}, paused ${fade.join(' ')}, title ${menu.toFixed(4)}, volume zero ${mute.toFixed(5)}`);
    check(paused < idle * 0.5, 'the machine is still loud while paused'); check(mute < 1e-4, 'volume zero is not silent');
  }, { timeout: 200000 });
};
Object.assign(module.exports, { state, text, control, inJob, levers, savedGame });
