/** The off-road renderer. Reads the simulation each frame and draws it; never writes to it. */
import * as THREE from 'three';
import type { PropState } from '../../contracts';
import type { Anchor, OffBus, OffCamera, OffControls, OffSim, OffView, Region } from '../contracts';
import { Foliage } from '../../render/foliage';
import { makeDecals, makeNoise, shared } from '../../render/materials';
import { Props } from '../../render/props';
import { OffCams } from './cams';
import { Forest, type ForestTier } from './forest';
import { Fx } from './fx';
import { Land } from './land';
import { Marks, Places } from './places';
import { River } from './river';
import { Sky } from './sky';
import { Trucks } from './trucks';

type Tier = 'low' | 'medium' | 'high';
const TIERS: Record<Tier, { pr: number; shadow: number; range: number; grid: number; far: number; env: boolean; lite: boolean; fx: number; forest: ForestTier }> = {
  low: { pr: 1, shadow: 1024, range: 11, grid: 32, far: 0.6, env: false, lite: true, fx: 0.5, forest: { near: 18, mid: 55, tufts: 450, tuftR: 15, ferns: 120, shadow: 15 } },
  medium: { pr: 1.5, shadow: 1536, range: 14, grid: 40, far: 1, env: true, lite: true, fx: 0.8, forest: { near: 28, mid: 85, tufts: 1700, tuftR: 20, ferns: 420, shadow: 20 } },
  high: { pr: 2, shadow: 2048, range: 20, grid: 72, far: 1.6, env: true, lite: false, fx: 1, forest: { near: 42, mid: 130, tufts: 6000, tuftR: 30, ferns: 1100, shadow: 30 } },
};

export function createOffView(canvas: HTMLCanvasElement, off: OffBus): OffView {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(innerWidth, innerHeight) < 900);
  const R = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false }); R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.shadowMap.autoUpdate = false; R.debug.checkShaderErrors = !!(globalThis as { DEBUG_GL?: boolean }).DEBUG_GL;
  const scene = new THREE.Scene(), noise = makeNoise(); shared.uNoise.value = noise.noise; for (const l of shared.uLamp.value) l.set(0, -100, 0, 0);
  const land = new Land(noise), sky = new Sky(), trucks = new Trucks(), cams = new OffCams(), forest = new Forest(land), river = new River(land), places = new Places(land), marks = new Marks(land), fx = new Fx(off, land), props = new Props(makeDecals(), new Foliage(), () => new THREE.MeshStandardMaterial({ color: 0x5d4329, roughness: 1 })); scene.add(sky.group, land.group, forest.group, places.group, marks.group, fx.group, props.group, trucks.group); scene.fog = sky.fog;
  const head = new THREE.SpotLight(0xfff0d8, 0, 75, 0.62, 0.7, 0.9); head.visible = false; trucks.main.root.add(head, head.target);
  let region: Region | null = null, tier: Tier = mobile ? 'medium' : 'high', auto = true, scale = 1, time = 0, W = 0, H = 0, lost = false, fallen: ReadonlySet<number> = new Set(), calls = 0, tris = 0, hour = 9, weather: Region['weather'] = 'clear', envDue = false, lastV = 1, propSig = '', lastOn = false;
  const focus = new THREE.Vector3(), fwd = new THREE.Vector3(), eye = new THREE.Vector3(), mid = new THREE.Vector3(), q = new THREE.Quaternion(), fr = new THREE.Frustum(), pm = new THREE.Matrix4();

  function size(force = false) { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight; if (!force && w === W && h === H) return; W = w; H = h; R.setPixelRatio(Math.min(devicePixelRatio || 1, TIERS[tier].pr) * scale); R.setSize(w, h, false); cams.resize(w, h); }
  function light() { sky.set(hour, weather, TIERS[tier].env); R.toneMappingExposure = sky.exposure; envDue = true; if (region) { land.shadows(sky.sunDir, sky.sun.shadow.intensity * (sky.night > 0.6 ? 0.6 : 1), fallen); } forest.u.uAmb.value.copy(sky.amb); river.u.uLight.value.copy(sky.amb); river.u.uSunL.value.copy(sky.sun.color).multiplyScalar(sky.sun.intensity); river.u.uRain.value = weather === 'rain' ? 1 : 0; forest.u.uSunL.value.copy(sky.sun.color).multiplyScalar(sky.sun.intensity); places.night(); forest.u.uWind.value = weather === 'rain' ? 1.7 : weather === 'fog' ? 0.4 : 1; }
  function bake() { envDue = false; scene.environment = TIERS[tier].env ? sky.bakeEnv(R, TIERS[tier].lite ? 128 : 256) : null; scene.environmentIntensity = 0.55; }
  function applyTier() {
    const t = TIERS[tier], s = sky.sun.shadow; if (s.mapSize.x !== t.shadow) { s.mapSize.set(t.shadow, t.shadow); s.map?.dispose(); s.map = null; } const c = s.camera; c.left = c.bottom = -t.range; c.right = c.top = t.range; c.near = 5; c.far = 100; c.updateProjectionMatrix();
    land.setLite(t.lite); land.setDetail(t.grid); forest.setTier(t.forest); fx.rate = t.fx; size(true); if (region) { light(); bake(); forest.prepare(R); warm(); } hist.length = 0; cool = 2;
  }
  // ---- shader warm-up: where the browser compiles in the background, hold the picture until the programs are ready
  const parallel = !!R.getContext().getExtension('KHR_parallel_shader_compile'); let holding = false, holdT = 0, turn = 0, lampsDue = false, frames = 0;
  function warm() { const id = ++turn; lampsDue = true; frames = 0; shadowAge = 99; if (!parallel) return; holding = true; holdT = performance.now(); const done = () => { if (id === turn) holding = false; }; R.compileAsync(scene, cams.cam).then(done, done); }
  function warmLamps() { lampsDue = false; const v = !head.visible; head.visible = v; if (parallel) R.compileAsync(scene, cams.cam).catch(() => {}); else R.compile(scene, cams.cam); head.visible = !v; }
  // ---- shadows on demand
  let shadowAge = 99, sig = 0;
  function shadowDue(sim: OffSim, changed: boolean) { const s = sim.state, n = s.pos.x * 1.7 + s.pos.y * 29 + s.pos.z * 2.3 + s.quat.x * 90 + s.quat.z * 90, moved = changed || Math.abs(n - sig) > 0.004; shadowAge++; if (!TIERS[tier].lite || Math.abs(s.speed) > 0.5 || shadowAge >= (moved ? 2 : 15)) { sig = n; shadowAge = 0; return true; } return false; }
  // ---- automatic quality: resolution first, then the tier; climb back only after a long calm spell
  const hist: number[] = []; let cool = 3, good = 0, downs = 0;
  function tune(dt: number) {
    if (!auto || document.hidden) return; if (cool > 0) { cool -= dt; return; } hist.push(dt); if (hist.length < 75) return; hist.sort((a, b) => a - b); const med = hist[37]; hist.length = 0;
    if (med > 1 / 45) { good = 0; if (scale > 0.72) { scale = Math.max(0.7, scale - 0.15); size(true); cool = 1; } else if (tier !== 'low') { tier = tier === 'high' ? 'medium' : 'low'; scale = 1; applyTier(); downs++; } else if (scale > 0.56) { scale = 0.55; size(true); } }
    else if (med < 1 / 57) { if (++good > 8) { good = 0; if (scale < 1) { scale = Math.min(1, scale + 0.1); size(true); cool = 1; } else if (!downs && tier === 'medium' && !mobile) { tier = 'high'; applyTier(); } } } else good = 0;
  }
  const onLost = (e: Event) => { e.preventDefault(); lost = true; }, onBack = () => { lost = false; sky.lost(); forest.lost(); forest.prepare(R); land.reupload(); sky.sun.shadow.map?.dispose(); sky.sun.shadow.map = null; bake(); size(true); }, onSize = () => size(), onTurn = () => setTimeout(() => size(true), 250);
  canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onBack); addEventListener('resize', onSize); addEventListener('orientationchange', onTurn);
  const subs = [off.on('off:treeSnap', (e) => { forest.snap(e.index, fwd.x * lastV || fwd.x, fwd.z * lastV || fwd.z); cams.shake = Math.min(2, cams.shake + 0.5); }), off.on('off:hit', (e) => { cams.shake = Math.min(2.5, cams.shake + e.energy / 6000); }), off.on('off:enter', () => cams.cut()), off.on('off:rollover', () => { cams.shake = 2; })];
  const listener = { pos: { x: 0, y: 2, z: 0 }, right: { x: 1, y: 0, z: 0 } };

  return {
    listener, get camera() { return cams.mode; },
    load(r, sim) { region = r; fallen = sim.fallen; hour = r.hour; weather = r.weather; land.load(r, sim.patch); forest.load(r, sim); river.load(r); places.load(r); fx.reset(); propSig = ''; cams.load(r); applyTier(); cams.cut(); },
    setCamera(m: OffCamera) { cams.set(m); },
    setTime(h) { if (Math.abs(h - hour) < 0.01) return; hour = h; if (region) { const n = sky.night > 0.02; light(); if (n !== sky.night > 0.02) lampsDue = true; } },
    setWeather(w) { if (w === weather) return; weather = w; if (region) light(); },
    setAnchors(list: Anchor[], picked: string | null) { marks.anchors(list, picked); },
    setGoal(p) { marks.goal(p); },
    setQuality(v) { auto = v === 'auto'; const t: Tier = v === 'auto' ? (mobile ? 'medium' : 'high') : v; scale = 1; downs = 0; if (t !== tier) { tier = t; applyTier(); } else size(true); },
    stats() { return { drawCalls: calls, triangles: tris, quality: `${auto ? 'auto ' : ''}${tier} ${Math.round(R.getPixelRatio() * 100) / 100}x` }; },
    update(dt, sim, c: OffControls, look) {
      if (lost || !region || document.hidden) return; if (holding) { if (performance.now() - holdT < 6000) return; holding = false; } dt = Math.min(dt, 0.1); time += dt; shared.uTime.value = time % 3600; size(); tune(dt); if (envDue && frames % 20 === 0) bake();
      const s = sim.state, inCab = cams.mode === 'cab', changed = land.sync(R), cam = cams.cam;
      trucks.update(dt, sim, c, cam.position, inCab, sky.night); cams.update(dt, sim, trucks.main.md.hood, look); const me = cam.matrixWorld.elements; listener.pos.x = me[12]; listener.pos.y = me[13]; listener.pos.z = me[14]; listener.right.x = me[0]; listener.right.y = me[1]; listener.right.z = me[2];
      { let k = ''; for (const p of sim.props) k += p.def.id + ' '; if (k !== propSig) { propSig = k; props.load(sim.props, 'forest', sim.patch); } } const nudged = props.update(sim.props, dt, sim.patch); places.update(dt, cam.position, 420 * TIERS[tier].far); marks.update(cam.position, cam.aspect);
      fx.parts.light.copy(sky.hemi.color).multiplyScalar(0.55).addScalar(0.02); { const l = sky.sun, i = l.intensity * 0.16; fx.parts.light.r += l.color.r * i; fx.parts.light.g += l.color.g * i; fx.parts.light.b += l.color.b * i; } fx.update(dt, sim, c, trucks.main);
      const on = c.lights && s.engineOn; if (on !== lastOn) { lastOn = on; head.visible = on; } if (on) { const l = trucks.main.md.lamps[0]; head.position.set(0, l[1] + 0.25, l[2] + 0.05); head.target.position.set(0, l[1] - 2.2, l[2] + 18); head.intensity = 55 * (0.25 + 0.75 * sky.night); }
      q.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w); fwd.set(0, 0, 1).applyQuaternion(q); { const w = land.u.uWheel.value as THREE.Vector4[], n = s.wheels.length, r = s.spec.axles[0].radius; for (let i = 0; i < 6; i++) { const p = trucks.main.worldWheels[i]; w[i].set(p.x, p.z, r * r * 0.9, i < n && s.wheels[i].contact ? 0.7 : 0); } }
      { const w = river.u.uW.value, n = s.wheels.length, r = s.spec.axles[0].radius; for (let i = 0; i < 6; i++) { const p = trucks.main.worldWheels[i]; w[i].set(p.x, p.z, r, i < n ? Math.min(1, s.wheels[i].water * 4) : 0); } river.u.uMove.value.set(s.vel.x, s.vel.z); }
      land.focus(s.pos.x + fwd.x * 3, s.pos.z + fwd.z * 3); focus.set(s.pos.x + fwd.x * 2, s.pos.y + 0.8, s.pos.z + fwd.z * 2); sky.update(cam.position, focus, TIERS[tier].range, TIERS[tier].shadow);
      (land.u.uBox.value as THREE.Vector4).set(focus.x, focus.z, TIERS[tier].range * 0.96, 0); fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); land.cull(fr, cam.position, TIERS[tier].far);
      lastV = s.speed < -0.3 ? -1 : 1; cam.getWorldDirection(eye); mid.set(s.pos.x, s.pos.y + 1.3, s.pos.z); const fell = forest.update(dt, cam, mid, eye);
      R.shadowMap.needsUpdate = shadowDue(sim, changed || fell || nudged); R.render(scene, cam); if (++frames > 20 && lampsDue) warmLamps(); calls = R.info.render.calls; tris = R.info.render.triangles;
    },
    dispose() { for (const f of subs) f(); fx.dispose(); canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onBack); removeEventListener('resize', onSize); removeEventListener('orientationchange', onTurn); R.dispose(); },
  };
}
export type { PropState };
