/** The renderer. Reads the simulation each frame and draws it; never writes to it. */
import * as THREE from 'three';
import type { Bus, CameraMode, Controls, Sim, SiteDef, View } from '../contracts';
import { SPEC, backhoeFK } from '../spec';
import { lerp } from './geo';
import { Cameras } from './cameras';
import { Effects } from './effects';
import { Foliage, Grass } from './foliage';
import { Machine } from './machine';
import { Markers } from './markers';
import { MAX_LAMPS, SOIL_HEX, makeDecals, makeNoise, shared } from './materials';
import { Props } from './props';
import { Ground } from './terrain';
import { World } from './world';

type Tier = 'low' | 'medium' | 'high';
const TIERS: Record<Tier, { pr: number; shadow: number; range: number; grid: number; grass: number; grassR: number; fx: number; scenery: number; env: boolean; lite: boolean }> = {
  low: { pr: 1, shadow: 1024, range: 10, grid: 40, grass: 0, grassR: 18, fx: 0.5, scenery: 0.45, env: false, lite: true },
  medium: { pr: 1.5, shadow: 1536, range: 12, grid: 48, grass: 1900, grassR: 22, fx: 0.8, scenery: 0.75, env: true, lite: true },
  high: { pr: 2, shadow: 2048, range: 14, grid: 88, grass: 7000, grassR: 30, fx: 1, scenery: 1, env: true, lite: false },
};
/** Clumpy soil for heaps, loads and flying clods. Colour comes from material.color or the instance. */
function soilMaterial(normal: THREE.Texture, noise: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ color: SOIL_HEX.topsoil, roughness: 0.97, envMapIntensity: 0.9 });
  m.onBeforeCompile = (s) => { s.uniforms.tDN = { value: normal }; s.uniforms.tDT = { value: noise }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON; uniform sampler2D tDN, tDT;')
    .replace('#include <map_fragment>', 'vec2 suv = abs(vON.y) > .5 ? vOP.xz : abs(vON.x) > .5 ? vOP.zy : vOP.xy; vec4 sn = texture2D(tDT, suv*.9), sn2 = texture2D(tDT, suv*2.6+.3); diffuseColor.rgb *= .5 + .45*sn.g + .3*sn2.g + .3*sn2.r;').replace('#include <normal_fragment_maps>', 'vec2 sb = (texture2D(tDN, suv*.9).xy*2.-1.)*1.1 + (texture2D(tDN, suv*2.6+.3).xy*2.-1.)*.7; normal = normalize(normal + (viewMatrix * vec4(sb.x, 0., sb.y, 0.)).xyz);'); };
  m.customProgramCacheKey = () => 'soil'; return m;
}

export function createView(canvas: HTMLCanvasElement, bus: Bus): View & { setMenuInset(bottom: number, right?: number): void } {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(innerWidth, innerHeight) < 900);
  const R = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false }); R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.shadowMap.autoUpdate = false; R.debug.checkShaderErrors = !!(globalThis as { DEBUG_GL?: boolean }).DEBUG_GL; // reading the logs back stalls start-up
  const scene = new THREE.Scene(), noise = makeNoise(), decals = makeDecals(); shared.uNoise.value = noise.noise; const soilMat = () => soilMaterial(noise.normal, noise.noise);
  const ground = new Ground(noise), world = new World(), fol = new Foliage(), props = new Props(decals, fol, soilMat), mach = new Machine(decals, soilMat), cams = new Cameras(), grass = new Grass(ground), marks = new Markers(ground);
  const clodMat = soilMat(); clodMat.color.set(0xffffff); const fx = new Effects(bus, ground, clodMat, (x, z, s) => { if (live) props.landed(x, z, s, live.props); }, 2048);
  scene.add(world.group, ground.group, props.group, mach.root, grass.mesh, marks.group, fx.group); scene.fog = world.fog; mach.root.visible = false;
  // draw near, solid things first so the costly ground shader is skipped behind them
  mach.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m.material as THREE.Material).transparent) m.renderOrder = -2; });
  // work lights: front pair on the cab roof, rear pair over the trench. Off = not in the scene, so day shaders stay cheap.
  const spot = (z: number, tz: number, y: number, i: number) => { const l = new THREE.SpotLight(0xfff1d6, i, 34, 0.72, 0.65, 0.5); l.position.set(0, 2.8, z); l.target.position.set(0, y, tz); l.visible = false; mach.root.add(l, l.target); return l; }; const lf = spot(0.6, 9, 0, 8), lr = spot(-1.5, -5.2, -0.6, 3.6);
  let live: Sim | null = null, site: SiteDef | null = null, tier: Tier = mobile ? 'medium' : 'high', auto = true, scale = 1, time = 0, W = 0, H = 0, lost = false, lastLights = false, calls = 0, tris = 0, active: string[] = [], dirt = 0.3, hideT = 0;
  const focus = new THREE.Vector3(), fwd = new THREE.Vector3(), tip = new THREE.Vector3(), mq = new THREE.Quaternion();

  function size(force = false) { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight; if (!force && w === W && h === H) return; W = w; H = h; R.setPixelRatio(Math.min(devicePixelRatio || 1, TIERS[tier].pr) * scale); R.setSize(w, h, false); cams.resize(w, h); }
  function bake() { scene.environment = TIERS[tier].env && site ? world.bakeEnv(R, TIERS[tier].lite ? 128 : 256) : null; scene.environmentIntensity = 0.55; world.hemi.intensity = TIERS[tier].env ? 0.5 : 1.35; }
  function applyTier(rebuild = true) {
    const t = TIERS[tier], s = world.sun.shadow; if (s.mapSize.x !== t.shadow) { s.mapSize.set(t.shadow, t.shadow); s.map?.dispose(); s.map = null; } const c = s.camera; c.left = c.bottom = -t.range; c.right = c.top = t.range; c.near = 5; c.far = 90; c.updateProjectionMatrix();
    ground.setLite(t.lite); ground.setDetail(t.grid); grass.set(t.grass, t.grassR); fx.rate = t.fx; size(true); if (rebuild && site) { world.load(site, ground, props, fol, t.scenery); R.toneMappingExposure = world.exposure; bake(); warm(); } hist.length = 0; cool = 2;
  }
  // ---- shader warm-up. Where the browser can compile in the background, hold the picture until the programs are ready rather than freeze on first use.
  const parallel = !!R.getContext().getExtension('KHR_parallel_shader_compile'); let holding = false, holdT = 0, turn = 0, lampsDue = false;
  function warm() { const id = ++turn; lampsDue = true; shadowAge = 99; if (!parallel) return; holding = true; holdT = performance.now(); const done = () => { if (id === turn) holding = false; }; R.compileAsync(scene, cams.cam).then(done, done); }
  /** Compile the lights-on versions ahead of time, so the switch does not hitch. */
  function warmLamps() { lampsDue = false; const v = !lf.visible; lf.visible = lr.visible = v; if (parallel) R.compileAsync(scene, cams.cam).catch(() => {}); else R.compile(scene, cams.cam); lf.visible = lr.visible = !v; }
  // ---- shadow pass on demand for phones: every frame while driving, every other while only the arms move, rarely when nothing does
  let shadowAge = 99, sig = 0, frames = 0;
  function shadowDue(sim: Sim, changed: boolean) {
    const s = sim.state, q = s.loaderArm * 3.1 + s.loaderBucket * 5.3 + s.swing * 7.7 + s.boom * 11.3 + s.dipper * 13.9 + s.bucket * 17.1 + s.stabL * 19.7 + s.stabR * 23.3 + s.pos.x * 1.7 + s.pos.y * 29.1 + s.pos.z * 2.3; const moved = changed || Math.abs(q - sig) > 0.004 || sim.clods.count > 0; shadowAge++;
    if (!TIERS[tier].lite || Math.abs(s.speed) > 0.5 || shadowAge >= (moved ? 2 : 15)) { sig = q; shadowAge = 0; return true; } return false;
  }
  // ---- automatic quality: drop resolution first, then the tier; climb back only after a long calm spell
  const hist: number[] = []; let cool = 3, good = 0;
  function tune(dt: number) {
    if (!auto || document.hidden) return; if (cool > 0) { cool -= dt; return; } hist.push(dt); if (hist.length < 75) return; hist.sort((a, b) => a - b); const med = hist[37]; hist.length = 0;
    if (med > 1 / 45) { good = 0; if (scale > 0.72) { scale = Math.max(0.7, scale - 0.15); size(true); cool = 1; } else if (tier !== 'low') { tier = tier === 'high' ? 'medium' : 'low'; scale = 1; applyTier(); downs++; } else if (scale > 0.56) { scale = 0.55; size(true); } }
    else if (med < 1 / 57) { if (++good > 8) { good = 0; if (scale < 1) { scale = Math.min(1, scale + 0.1); size(true); cool = 1; } else if (!downs && tier === 'medium' && !mobile) { tier = 'high'; applyTier(); } } } else good = 0;
  }
  let downs = 0;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; }); canvas.addEventListener('webglcontextrestored', () => { lost = false; world.lostContext(); ground.reupload(); world.sun.shadow.map?.dispose(); world.sun.shadow.map = null; bake(); size(true); });
  addEventListener('resize', () => size()); addEventListener('orientationchange', () => setTimeout(() => size(true), 250));
  bus.on('impact', (e) => { if (e.a !== 'prop') cams.shake = Math.min(2, cams.shake + e.energy / 2500); }); bus.on('hammer', (e) => { cams.shake = Math.max(cams.shake, 0.38 * e.energy); }); bus.on('cylinderStop', (e) => { cams.shake = Math.min(1, cams.shake + Math.abs(e.speed) * 0.25); });

  const listener = { pos: { x: 0, y: 2, z: 0 }, right: { x: 1, y: 0, z: 0 } };
  return {
    listener,
    get camera() { return cams.mode; },
    setMenuInset(bottom: number, right: number = 0) { cams.setMenuInset(bottom, right); },
    setCamera(m: CameraMode) { cams.set(m); },
    setPaint(hex) { mach.setPaint(hex); },
    setMarkers(ids) { active = ids; marks.setActive(ids); },
    setQuality(q) { auto = q === 'auto'; const t: Tier = q === 'auto' ? (mobile ? 'medium' : 'high') : q; scale = 1; downs = 0; if (t !== tier) { tier = t; applyTier(); } else size(true); },
    stats() { return { drawCalls: calls, triangles: tris, quality: `${auto ? 'auto ' : ''}${tier} ${Math.round(R.getPixelRatio() * 100) / 100}x` }; },
    loadSite(s, sim) {
      site = s; live = sim; ground.load(s, sim.terrain); mach.root.visible = true; props.load(sim.props, s.biome, sim.terrain); marks.load(s); marks.setActive(active); fx.reset(); fx.raining = s.weather === 'rain'; frames = 0; const first = s.layers[0]?.soil ?? 'topsoil'; mach.surf.u.uDirtCol.value.set(SOIL_HEX[first]).lerp(new THREE.Color(0x8a7355), 0.35); props.surf.u.uDirtCol.value.copy(mach.surf.u.uDirtCol.value); dirt = 0.26 + s.wetness * 0.12; applyTier(); cams.cut();
      for (let i = 0; i < MAX_LAMPS; i++) { const l = props.lamps[i]; if (l) shared.uLamp.value[i].set(l.x, l.y, l.z, 1.35); else shared.uLamp.value[i].set(0, -100, 0, 0); } const em = props.surf.u.uEm.value, n = shared.uNight.value; em[1].setRGB(1, 0.8, 0.5).multiplyScalar(0.05 + 7 * n); em[7].setRGB(1, 0.66, 0.3).multiplyScalar(n * 0.9);
    },
    update(dt, sim, c: Controls, look) {
      if (lost || !site || document.hidden) return; if (holding) { if (performance.now() - holdT < 5000) return; holding = false; } dt = Math.min(dt, 0.1); if (sim !== live) live = sim; time += dt; shared.uTime.value = time % 3600; size(); tune(dt);
      const s = sim.state, inCab = cams.mode === 'cab'; const dug = ground.sync(R); hideT = inCab ? Math.min(1, hideT + dt * 2) : 0;
      dirt = Math.min(0.9, dirt + dt * (Math.abs(s.speed) * 0.00045 * (1 + 2 * shared.uWet.value) + (s.digForce > 2000 ? 0.0006 : 0))); mach.surf.u.uDirt.value = dirt; mach.surf.u.uBaseY.value = s.pos.y;
      if (sim.tuning) mach.setTools(sim.tuning);
      mach.update(dt, sim, c, inCab && hideT > 0.9); const moved = props.update(sim.props, dt, sim.terrain); cams.update(dt, sim, ground, sim.props, look); const cam = cams.cam, me = cam.matrixWorld.elements; listener.pos.x = me[12]; listener.pos.y = me[13]; listener.pos.z = me[14]; listener.right.x = me[0]; listener.right.y = me[1]; listener.right.z = me[2];
      const on = c.lights; if (on !== lastLights) { lastLights = on; lf.visible = lr.visible = on; } if (on) { const k = 0.35 + 0.65 * world.night; lf.intensity = 24 * k; lr.intensity = 11 * k; }
      cam.getWorldDirection(fwd); const g = Math.hypot(fwd.x, fwd.z) || 1; focus.set(cam.position.x + fwd.x / g * 6.5, 0, cam.position.z + fwd.z / g * 6.5); grass.centre(cam.position.x + fwd.x / g * TIERS[tier].grassR * 0.34, cam.position.z + fwd.z / g * TIERS[tier].grassR * 0.34);
      mq.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w); const fk = backhoeFK(s), f = fk.tip, r0 = fk.wrist, tk = sim.tuning?.rearTool === 'breaker' ? SPEC.breaker.length / SPEC.backhoe.bucketLength : 1; tip.set(lerp(r0.x, f.x, tk), lerp(r0.y, f.y, tk), lerp(r0.z, f.z, tk)).applyQuaternion(mq); tip.x += s.pos.x; tip.y += s.pos.y; tip.z += s.pos.z; marks.aim(s.seat === 'dig' && cams.mode !== 'menu', tip.x, tip.y, tip.z); marks.update(cam, mach.root.position, cams.mode === 'menu', cams.w, cams.h);
      // finest ground cells go where the work is: around the machine, pulled towards the working end
      { const W = ground.u.uWheel.value as THREE.Vector4[]; for (let i = 0; i < 4; i++) { const w = s.wheels[i]; fwd.set(w.pos.x, w.pos.y, w.pos.z).applyQuaternion(mq); W[i].set(s.pos.x + fwd.x, s.pos.z + fwd.z, 0.16, w.contact ? 0.75 : 0); } } const wz = s.seat === 'dig' ? -2.6 : 1.2; fwd.set(0, 0, wz).applyQuaternion(mq); ground.focus(s.pos.x + fwd.x, s.pos.z + fwd.z); focus.set(s.pos.x + fwd.x, s.pos.y + 0.6, s.pos.z + fwd.z); world.update(cam.position, focus, TIERS[tier].range, TIERS[tier].shadow);
      fx.parts.light.copy(world.hemi.color).multiplyScalar(0.55).addScalar(0.02); fx.parts.light.r += world.sun.color.r * world.sun.intensity * 0.16; fx.parts.light.g += world.sun.color.g * world.sun.intensity * 0.16; fx.parts.light.b += world.sun.color.b * world.sun.intensity * 0.16; if (on) fx.parts.light.addScalar(0.15 * world.night);
      fx.update(dt, sim, c, mach, world.night); R.shadowMap.needsUpdate = shadowDue(sim, dug || moved); R.render(scene, cam); if (lampsDue && ++frames > 20) { frames = 0; warmLamps(); } calls = R.info.render.calls; tris = R.info.render.triangles;
    },
  };
}
