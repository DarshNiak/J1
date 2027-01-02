/** Off-road game: interfaces between modules. Only the manager edits this file, region.ts is the level designer's.
 *  Units SI, Y up. Vehicle local frame as in ../spec: origin on the ground under the middle of the wheelbase, +Z forward, +X LEFT.
 *  All positions are WORLD metres; the region is a square centred on the origin. */
import type { Bus, CameraMode, InputOptions, Listener, Perf, PropDef, PropState, Quat, Soil, Terrain, V3 } from '../contracts';

// ---------- the region (static map) ----------
export type PlaceKind = 'garage' | 'fuel' | 'pickup' | 'dropoff' | 'watchtower' | 'vehicle' | 'sign';
export interface Place { id: string; kind: PlaceKind; name: string; x: number; z: number; r: number; yaw?: number }
/** Square grids of (n x n) vertices: x = -size/2 + i*cell, z = -size/2 + k*cell, index k*n+i. Bilinear between. */
export interface Region {
  id: string; name: string; seed: number; size: number; n: number; cell: number;
  height: Float32Array;   // solid ground
  soil: Uint8Array;       // surface soil, index into SOILS
  mud: Float32Array;      // depth of soft mud lying in the ground here, 0..1.2 m. The top of the mud IS height.
  water: Float32Array;    // water surface level, NaN where dry
  flow: Float32Array;     // river push, pairs (x, z) in m/s, 2 per vertex
  road: Uint8Array;       // 0 none, 1 track, 2 gravel, 3 asphalt
  /** x, z, trunk radius, height, kind (0 pine, 1 birch, 2 bush, 3 dead) per tree, 5 floats each. Radius < 0.07 snaps under a truck. */
  trees: Float32Array;
  rocks: Float32Array;    // x, z, radius, yaw: 4 floats each; fixed
  props: PropDef[]; places: Place[];
  spawn: { x: number; z: number; yaw: number }; hour: number; weather: 'clear' | 'cloudy' | 'rain' | 'fog';
}
/** The detailed 80 m patch that follows the active vehicle. Same arrays as Terrain, but vertex (i,k) is x = ox - half + i*cell.
 *  Moving it keeps ruts: changed ground is remembered per region and comes back. heightAt and friends take world coordinates
 *  and fall back to the region map outside the patch. `epoch` rises whenever the patch moves: re-read everything. */
export interface Patch extends Terrain { readonly ox: number; readonly oz: number; readonly epoch: number }

// ---------- vehicles ----------
export interface AxleSpec { z: number; halfTrack: number; radius: number; width: number; dual?: boolean; steer: number /* max rad, 0 = fixed, < 0 = counter-steer */; driven: 'always' | 'awd' | 'never'; spring: number; damper: number; travel: number; /** hub height above the ground at rest = radius */ mass: number }
export interface VehicleSpec {
  id: string; name: string; class: 'scout' | 'truck' | 'heavy';
  mass: number; com: [number, number, number]; inertia: [number, number, number];
  /** collision boxes: centre, half extents */ boxes: { c: [number, number, number]; h: [number, number, number] }[];
  axles: AxleSpec[];
  engine: { power: number; torque: number; idle: number; max: number }; gears: number[] /* km/h at max rpm, L first */; reverse: number;
  tyre: { grip: number; mud: number /* 0 road .. 1 mud tyres */ };
  /** water above this height (vehicle frame) stalls the engine */ intake: number; tank: number; burn: number /* l/h flat out */;
  winch: { points: [number, number, number][]; length: number; pull: number };
  bed?: { c: [number, number, number]; h: [number, number, number]; slots: number }; hitch?: [number, number, number];
  cabEye: [number, number, number];
}
export interface OffControls {
  throttle: number; brake: number; steer: number /* +1 left */; direction: -1 | 0 | 1;
  range: 'auto' | 'low'; awd: boolean; diffLock: boolean; handbrake: boolean;
  winch: number; // +1 reel in, -1 pay out
  engineOn: boolean; horn: boolean; lights: boolean;
}
/** pos is in the truck's own frame, unlike everything else here */
export interface RigWheel { pos: V3; steer: number; /** how fast it turns, rad/s, + forward */ spin: number; /** how far it has turned, rad: draw the wheel at this angle */ roll: number; load: number; slip: number; sink: number; contact: boolean; surface: Soil; water: number }
export interface RigState {
  spec: VehicleSpec; pos: V3; quat: Quat; vel: V3; speed: number; wheels: RigWheel[]; // axle by axle, left then right
  rpm: number; engineLoad: number; engineOn: boolean; gear: number; // signed
  fuel: number; damage: number; // litres; 0..1
  tilt: { pitch: number; roll: number }; water: number /* depth at the hull, m */; mudOn: number /* 0..1 dirt on the body */;
  stuck: number; // 0..1: wheels turning, truck not
  winch: { on: boolean; from: V3; to: V3; length: number; tension: number /* N */; snapped: boolean };
  cargo: string[]; // ids of cargo props strapped on the bed
  cargoStrain?: number; // 0 tight .. 1 a strap lets go
}
export interface Anchor { id: string; kind: 'tree' | 'rock' | 'prop' | 'vehicle'; pos: V3; dist: number; strength: number /* N before it gives */ }

export interface OffEvents {
  'off:splash': { pos: V3; speed: number }; 'off:mud': { pos: V3; amount: number };
  'off:treeSnap': { pos: V3; index: number }; 'off:hit': { pos: V3; energy: number; what: 'tree' | 'rock' | 'prop' | 'ground' };
  'off:winch': { what: 'attach' | 'release' | 'snap' }; 'off:stall': { why: 'water' | 'fuel' | 'damage' }; 'off:rollover': Record<string, never>;
  'off:cargoLost': { id: string }; 'off:gear': { gear: number }; 'off:enter': { vehicle: string };
}
export interface OffBus { on<K extends keyof OffEvents>(t: K, f: (e: OffEvents[K]) => void): () => void; emit<K extends keyof OffEvents>(t: K, e: OffEvents[K]): void }

// ---------- modules ----------
export interface ParkedVehicle { id: string; spec: VehicleSpec; pos: V3; quat: Quat; fuel: number; damage: number; cargo: string[]; mudOn?: number; /** in the truck's own frame, as in RigState */ wheels?: RigWheel[] }
export interface OffSim {
  readonly region: Region; readonly patch: Patch; readonly state: RigState; readonly props: PropState[]; readonly vehicles: ParkedVehicle[]; // the others
  readonly clods: { count: number; max: number; pos: Float32Array; radius: Float32Array; soil: Uint8Array };
  readonly fallen: ReadonlySet<number>; // trees knocked over
  load(r: Region, fleet: { id: string; spec: VehicleSpec; x: number; z: number; yaw: number; fuel: number; damage: number }[], active: string, ground?: Uint8Array): void;
  /** Ruts and digging so far, packed for the save (aim for under 1 MB; drop the oldest first). */ packGround(): Uint8Array;
  step(dt: number, c: OffControls): void;
  enter(id: string): boolean; recover(at: { x: number; z: number; yaw: number }): void;
  setSpec(id: string, s: VehicleSpec): void; setFuel(l: number): void; setDamage(d: number): void;
  /** The active one works too, same as recover. */ moveVehicle(id: string, at: { x: number; z: number; yaw: number }): boolean;
  addProp(p: PropDef): void; removeProp(id: string): void;
  /** Put a cargo prop on the active vehicle's bed and strap it; false if full or out of reach. With a vehicle id: straps to that one wherever the two are, for restoring saves. */ strap(id: string, vehicle?: string): boolean; unstrap(id: string): void;
  anchors(max?: number): Anchor[]; // in winch reach, best first
  attachWinch(id: string): boolean; releaseWinch(): void;
}
export type OffCamera = 'chase' | 'cab' | 'hood' | 'orbit' | 'menu';
export interface OffView {
  readonly listener: Listener; readonly camera: OffCamera;
  load(r: Region, sim: OffSim): void; update(dt: number, sim: OffSim, c: OffControls, look: { dx: number; dy: number; zoom: number; cycleCamera: boolean }): void;
  setCamera(m: OffCamera): void; setTime(hour: number): void; setWeather(w: Region['weather']): void;
  setAnchors(list: Anchor[], picked: string | null): void; setGoal(p: { x: number; z: number; label: string } | null): void;
  setQuality(q: 'auto' | 'low' | 'medium' | 'high'): void; stats(): { drawCalls: number; triangles: number; quality: string };
  dispose(): void;
}
export interface OffInput {
  readonly controls: OffControls; update(dt: number, s: RigState): void; setEnabled(on: boolean): void; setOptions(o: Partial<InputOptions>): void; reset(): void;
  takeLook(): { dx: number; dy: number; zoom: number; cycleCamera: boolean };
  /** Buttons that belong to the game, not the truck: fired on tap. */ on(a: 'winch' | 'map' | 'pause' | 'action', f: () => void): void; dispose(): void;
}
export interface OffAudio { unlock(): void; update(dt: number, sim: OffSim, c: OffControls, cam: OffCamera, ears: Listener): void; setVolumes(v: { master: number; machine: number; effects: number; ambience: number; music: number }): void; setScene(s: 'menu' | 'drive' | 'paused'): void; /** clock and weather, for night sounds and rain */ setSky(hour: number, weather: Region['weather']): void; dispose(): void }
export interface OffDeps { bus: Bus; off: OffBus; sim: OffSim; input: OffInput; view: OffView; audio: OffAudio; root: HTMLElement; perf: Perf; /** back to the backhoe game */ leave(): void }
export interface OffGame { readonly paused: boolean; update(dt: number): void; dispose(): void }
export type { CameraMode };
