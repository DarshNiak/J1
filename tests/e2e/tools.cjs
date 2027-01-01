/** Milestone 2 screens by real touch: tools in the garage and on site, hammering with two thumbs, contracts, the phone test. */
const { check, sleep } = require('./harness.cjs');
const { state, text, control, inJob, levers, savedGame } = require('./play.cjs');
const DONE = ['yard', 'lane', 'drain', 'ditch', 'stone', 'storm', 'footings', 'cable'];
const mid = (over = {}) => savedGame({ cash: 9000, rep: 420, licences: ['services'], jobs: Object.fromEntries(DONE.map((k) => [k, { stars: 5, best: 99, plays: 1 }])), ...over });
const saved = (s) => s.page.evaluate(() => JSON.parse(localStorage.getItem('backhoe-sim')));
const show = async (s, id) => { await s.page.locator(s.id(id)).first().scrollIntoViewIfNeeded(); await s.press(s.id(id)); };
const fitted = (s) => s.page.evaluate(() => ({ rear: window.__game.sim.tuning.rearTool ?? 'bucket', front: window.__game.sim.tuning.frontTool ?? 'bucket' }));
const openJob = async (s, id) => { await s.seen('screen-map'); await s.page.locator(s.id(`job-${id}`)).first().scrollIntoViewIfNeeded(); await s.press(s.id(`job-${id}`)); await s.press(s.id('btn-job')); await s.seen('screen-brief'); };

module.exports = async (r, url, boot) => {
  for (const d of ['phone-portrait', 'phone-small', 'desktop']) await r.run('tools', d, url, async (s) => {
    await boot(s); await s.press(s.id('btn-continue')); await s.seen('screen-map'); await s.look('1-map');
    await s.press(s.id('btn-garage')); await s.press(s.id('tab-fittings')); await s.look('2-fittings');
    const c0 = (await saved(s))?.cash ?? 9000; await show(s, 'btn-tool-breaker'); await sleep(300); await show(s, 'btn-tool-forks'); await sleep(400); const v = await saved(s);
    check(v.tools.includes('breaker') && v.tools.includes('forks') && v.cash === c0 - 2700, `bought tools: ${v.tools}, cash ${c0} to ${v.cash}`);
    await s.look('3-bought'); console.log('      after buying: fitted', JSON.stringify(v.kit)); if (v.kit.rear !== 'breaker') await show(s, 'btn-tool-breaker'); await s.page.reload(); await boot(s);
    const w = await saved(s); check(w.kit.rear === 'breaker' && w.tools.length === 2, `kit lost on reload: ${JSON.stringify(w.kit)}`);
    // wrong tool for a digging job
    await s.press(s.id('btn-continue')); await openJob(s, 'ditch'); await s.seen('kit-warning'); await s.look('4-wrong-tool'); await show(s, 'btn-fit'); await sleep(300);
    check(!(await s.page.locator(s.id('kit-warning')).count()), 'the warning stayed after fitting'); await s.press(s.id('btn-start')); await inJob(s); check((await fitted(s)).rear === 'bucket', 'fitted the wrong tool for the job'); await s.look('5-job');
    // swap on site, both ends
    await s.press(s.id('btn-pause')); await s.look('6-pause'); await show(s, 'btn-swap-rear'); await sleep(400); check((await fitted(s)).rear === 'breaker', 'swap on site did nothing'); await show(s, 'btn-swap-front'); await sleep(400); await s.press(s.id('btn-resume')); await inJob(s); await s.look('7-swapped'); console.log('      on site now', JSON.stringify(await fitted(s)));
  }, { timeout: 300000, save: mid() });

  await r.run('hire', 'phone-landscape', url, async (s) => {
    await boot(s); await s.press(s.id('btn-continue')); await s.press(s.id('btn-contracts')); await s.seen('screen-contracts'); await s.look('1-contracts');
    const n = await s.page.locator('.slip').count(); check(n >= 3, `only ${n} contracts`); const c0 = await text(s, 'cash');
    // look at every contract on the board, then walk the board forward until one needs a tool
    for (let i = 0; i < n; i++) { await show(s, `contract-${i}`); await s.seen('screen-brief'); await s.look(`2-contract-${i}`); await s.press(s.id('btn-back')); await s.seen('screen-contracts'); }
    await show(s, 'contract-0'); await s.press(s.id('btn-start')); await inJob(s); await s.look('3-in-contract'); await s.press(s.id('btn-pause')); await s.press(s.id('btn-quit')); await s.seen('screen-contracts'); check((await text(s, 'cash')) === c0, 'leaving a contract changed the money');
  }, { timeout: 300000, save: mid() });

  await r.run('locked-board', 'phone-portrait', url, async (s) => { await boot(s); await s.press(s.id('btn-continue')); await s.press(s.id('btn-contracts')); await s.seen('contracts-locked'); await s.look('1-locked'); }, { save: savedGame() });

  // One thumb holds the hammer, the other works the arm. The patio job lends the breaker.
  for (const d of ['phone-portrait', 'phone-landscape', 'phone-small']) await r.run('hammer', d, url, async (s) => {
    await boot(s); await s.press(s.id('btn-continue')); await openJob(s, 'patio'); await s.look('1-brief'); await s.press(s.id('btn-start')); await inJob(s);
    check((await fitted(s)).rear === 'breaker', 'the lent breaker is not fitted'); await s.press('[aria-label="Swap seat"]'); await s.until(() => window.__game.sim.state.seat === 'dig'); await sleep(900); await s.look('2-seat');
    const a = await control(s, 'stabLD'), b = await control(s, 'stabRD'); await s.touch.down(1, a.x + 20, a.y + 20); await s.touch.down(2, b.x + 20, b.y + 20); await s.until(() => window.__game.sim.state.stabL > 0.5, null, 60000); await s.touch.upAll();
    const rpm = await control(s, 'rpm'); await s.touch.tap(rpm.x + rpm.width / 2, rpm.y + rpm.height * 0.2);
    await levers(s, { dipper: -1.35, boom: 0.3, bucket: -0.1 }); await levers(s, { dipper: -1.35, bucket: -0.05 }, 40);
    const h = await control(s, 'hammer'), R = await control(s, 'stickR'), broken = () => s.page.evaluate(() => { const t = window.__game.sim.terrain; let n = 0; for (let k = 0; k < t.loose.length; k++) if (t.loose[k] > 0.05) n++; return n; }), n0 = await broken();
    // left thumb holds the hammer; the right thumb leans on the boom
    await s.touch.down(1, h.x + h.width / 2, h.y + h.height / 2); await s.touch.down(2, R.x + R.width / 2, R.y + R.height / 2); await s.touch.move(2, R.x + R.width / 2, R.y + R.height * 0.12); let rate = 0, bite = 0;
    for (let i = 0; i < 40; i++) { await sleep(300); const q = await s.page.evaluate(() => ({ ...window.__game.sim.state.hammer, aux: window.__game.input.controls.aux, boom: window.__game.input.controls.boom })); rate = Math.max(rate, q.rate); bite = Math.max(bite, q.bite); if (i === 12) { check(q.aux > 0.9 && q.boom < -0.3, `two thumbs: aux ${q.aux}, boom ${q.boom}`); await s.look('3-hammering'); } }
    await s.touch.up(1); await s.frames(3); const off = await s.page.evaluate(() => [window.__game.input.controls.aux, window.__game.input.controls.boom]); check(off[0] === 0 && off[1] < -0.3, `after lifting the hammer thumb: ${off}`); await s.touch.upAll(); await s.frames(3);
    const n1 = await broken(), d1 = await text(s, 'hud-objectives'); console.log(`      hammer rate ${rate.toFixed(1)}, bite ${bite.toFixed(2)}, broken cells ${n0} to ${n1}; ${d1.replace(/\n/g, ' ').slice(0, 120)}`); check(rate > 0 && bite > 0.1 && n1 > n0, 'hammering by touch broke nothing'); await levers(s, { boom: 0.5 }, 60); await s.look('4-broken');
    // turning the phone with the hammer held must not leave it running
    const h2 = await control(s, 'hammer'); await s.touch.down(1, h2.x + h2.width / 2, h2.y + h2.height / 2); await s.frames(2); await s.rotate(); await sleep(900); await s.touch.upAll(); await s.frames(3); check((await s.page.evaluate(() => window.__game.input.controls.aux)) === 0, 'the hammer kept running after turning the phone');
  }, { timeout: 420000, save: mid() });

  // The real thing runs 24 s of a fixed script and gives up after 60 s. Here every frame is drawn, as on a phone.
  const card = async (s, tag) => { await s.seen('screen-phonetest', 150000); await sleep(300); await s.look(tag); const t = await s.page.evaluate(() => { const c = document.querySelector('.test-card').getBoundingClientRect(), f = document.querySelector('.test-card .dim').getBoundingClientRect(); return { top: c.top, bottom: f.bottom, H: innerHeight, font: Math.min(...[...document.querySelectorAll('.test-card *')].filter((e) => e.children.length === 0 && e.textContent.trim()).map((e) => parseFloat(getComputedStyle(e).fontSize))) }; }); console.log(`      card ${t.top.toFixed(0)} to ${t.bottom.toFixed(0)} of ${t.H}, smallest text ${t.font}px: ${(await s.page.locator('.test-card').innerText()).replace(/\n+/g, ' ').slice(0, 330)}`); if (t.bottom > t.H + 1) s.fault(`the card does not fit one screenshot: ends at ${t.bottom.toFixed(0)} of ${t.H}`); };
  const settings = { input: { pattern: 'backhoe', invertBoom: true, leftHanded: false, size: 1.1, haptics: true, steering: 'buttons' }, quality: 'medium', tips: true, volumes: { master: 0.6, machine: 0.5, effects: 0.7, ambience: 0.2, music: 0.3 } };
  const snap = async (s) => ({ save: await s.page.evaluate(() => localStorage.getItem('backhoe-sim')), input: await s.page.evaluate(() => JSON.stringify(window.__game.input.settings ?? null)), stats: await s.page.evaluate(() => window.__game.view.stats().quality), tuning: await s.page.evaluate(() => JSON.stringify(window.__game.sim.tuning)) });
  const go = async (s) => { await s.page.waitForFunction(() => window.__game, null, { timeout: 60000 }); await s.seen('screen-title'); await s.press(s.id('btn-settings')); await s.seen('screen-settings'); await show(s, 'btn-phonetest'); await s.seen('screen-testing', 60000); };
  for (const d of ['phone-portrait', 'phone-landscape', 'phone-small', 'desktop']) await r.run('phonetest', d, url, async (s) => {
    await s.page.waitForFunction(() => window.__game, null, { timeout: 60000 }); await sleep(800); const before = await snap(s); await go(s); await sleep(3500); await s.page.screenshot({ path: `${s.shots}/${s.name}-running.png`, timeout: 60000 }).catch(() => {}); await card(s, 'card');
    await s.press(s.id('btn-test-done')); await s.seen('screen-settings'); await sleep(500); const after = await snap(s); for (const k of ['save', 'input', 'tuning', 'stats']) if (before[k] !== after[k]) s.fault(`${k} changed by the test: ${String(before[k]).slice(0, 200)} to ${String(after[k]).slice(0, 200)}`);
    await s.press(s.id('btn-back')); await s.seen('screen-title'); await boot(s); await s.press(s.id('btn-continue')); await openJob(s, 'ditch'); await s.press(s.id('btn-start')); await inJob(s); check((await s.page.evaluate(() => window.__game.sim.state.seat)) === 'drive', 'the next job starts in the wrong seat');
  }, { timeout: 400000, save: mid({ settings, tools: ['breaker', 'forks'], kit: { rear: 'breaker', front: 'forks' }, v: 3 }) });
  // Software WebGL is far too slow to reach the end, so this one skips the drawing: the whole script, the sums and the card.
  for (const d of ['phone-portrait', 'phone-landscape', 'desktop']) await r.run('testfull', d, url, async (s) => {
    await boot(s); const before = await snap(s), cam = await s.page.evaluate(() => window.__game.view.camera); await go(s); const t0 = Date.now(); let low = 0, dig = false; while (!(await s.page.locator(s.id('screen-phonetest')).count()) && Date.now() - t0 < 90000) { const q = await state(s); low = Math.min(low, q.boom); dig ||= q.seat === 'dig'; await sleep(150); }
    console.log(`      whole run took ${((Date.now() - t0) / 1000).toFixed(0)} s, dug ${dig}, boom down to ${(low * 57.3).toFixed(0)} deg`); check(dig, 'the script never reached the digging'); await card(s, 'card'); check(!/Stopped early/.test(await s.page.locator('.test-card').innerText()), 'stopped early without the drawing'); await s.press(s.id('btn-test-done')); await s.seen('screen-settings'); await sleep(300);
    const after = await snap(s); for (const k of ['save', 'input', 'tuning']) if (before[k] !== after[k]) s.fault(`${k} changed by the test: ${String(before[k]).slice(0, 200)} to ${String(after[k]).slice(0, 200)}`); const c2 = await s.page.evaluate(() => window.__game.view.camera); console.log('      camera', cam, 'then', c2);
  }, { timeout: 200000, save: mid({ settings, tools: ['breaker', 'forks'], kit: { rear: 'breaker', front: 'forks' }, v: 3 }) });
  await r.run('teststop', 'phone-portrait', url, async (s) => {
    await boot(s); const before = await snap(s); await go(s); await sleep(4000); await s.press(s.id('btn-stop-test')); await sleep(800); await s.shot('1-stopped'); const on = await s.page.evaluate(() => [...document.querySelectorAll('[data-testid^=screen-]')].map((e) => e.dataset.testid)); console.log('      after Stop:', on.join()); const after = await snap(s); for (const k of ['save', 'input', 'tuning', 'stats']) if (before[k] !== after[k]) s.fault(`${k} changed by stopping: ${before[k]} to ${after[k]}`);
    // turn the phone during a run
    if (!on.includes('screen-settings')) { await s.page.reload(); await go(s); } else { await show(s, 'btn-phonetest'); await s.seen('screen-testing'); } await sleep(5000); await s.rotate(); await sleep(500); await card(s, '2-turned'); await s.press(s.id('btn-again')); await s.seen('screen-testing'); await sleep(3000);
    // the phone goes to the home screen during a run
    await s.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(2500); await s.page.evaluate(() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); }); await sleep(2500); await s.shot('3-came-back'); console.log('      after the home screen:', (await s.page.evaluate(() => [...document.querySelectorAll('[data-testid^=screen-]')].map((e) => `${e.dataset.testid}: ${e.innerText.replace(/\n+/g, ' ').slice(0, 120)}`))).join(' / '));
  }, { timeout: 400000, save: mid({ settings }) });
};
