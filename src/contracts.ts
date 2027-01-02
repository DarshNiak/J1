/** Interfaces between the team's modules. Only the manager edits this file and spec.ts / main.ts. */
import type { V3 } from './spec';
export type { V3 };
export interface Quat { x: number; y: number; z: number; w: number }

// ---------- controls ----------
export type Seat = 'drive' | 'dig'; // dig = seat swivelled to the backhoe
export interface Controls {
  seat: Seat;
  throttle: number; brake: number; // 0..1
  steer: number;                   // -1 right .. +1 left
  direction: -1 | 0 | 1;           // shuttle lever R/N/F
  gear: 1 | 2 | 3 | 4; autoGear: boolean; parkBrake: boolean; fourWheelDrive: boolean; diffLock: boolean;
  /** Valve spool positions, -1..1. + raises / crowds the loader; swing + = left; boom + = up;
   *  dipper + = out (away); bucket + = curl IN. stab + = down. */
  loaderArm: number; loaderBucket: number;
  swing: number; boom: number; dipper: number; bucket: number;
  stabL: number; stabR: number;
  rpm: number;                     // hand throttle 0..1 used in dig seat
  /** Auxiliary hydraulics, 0..1: runs the breaker when it is fitted. */
  aux?: number;
  engineOn: boolean; horn: boolean; lights: boolean; beacon: boolean;
}

// ---------- simulation state ----------
export type Soil = 'topsoil' | 'clay' | 'sand' | 'gravel' | 'rock' | 'asphalt' | 'concrete' | 'mud';
export interface WheelState { // order: frontLeft, frontRight, rearLeft, rearRight
  pos: V3; steer: number; spin: number; // pos = hub, machine frame; spin = accumulated roll angle
  load: number; slip: number; sink: number; contact: boolean; surface: Soil;
}
export interface Payload { volume: number; mass: number; soil: Soil; fill: number } // loose m3, kg, dominant soil, 0..1+ heaped
export interface MachineState {
  pos: V3; quat: Quat; vel: V3; speed: number; // speed = signed forward m/s
  wheels: WheelState[];
  loaderArm: number; loaderBucket: number;
  swing: number; boom: number; dipper: number; bucket: number; // radians, SPEC conventions
  stabL: number; stabR: number;                                // 0..1 extension
  rpm: number; engineLoad: number; engineOn: boolean; gear: number; // gear signed, 0 = neutral
  /** Hydraulics for sound/HUD: pressure and flow 0..1; relief = valve is squealing. rates = actual joint velocity rad/s */
  hyd: { pressure: number; flow: number; relief: boolean; rates: Record<'loaderArm' | 'loaderBucket' | 'swing' | 'boom' | 'dipper' | 'bucket' | 'stabL' | 'stabR', number> };
  front: Payload; rear: Payload;
  /** Breaker: blows per second now, and how hard the point bites (0 = blank firing in air, 1 = solid). */
  hammer?: { rate: number; bite: number };
  /** Props resting on the forks: ids and total kg. */
  forks?: { ids: string[]; mass: number };
  digForce: number; // N at whichever cutting edge is working
  tilt: { pitch: number; roll: number }; tipRisk: number; // 0..1
  seat: Seat;
}

/** Square deformable heightfield centred on the world origin. Vertex (i,k) is x=-half+i*cell, z=-half+k*cell, index k*n+i. */
export interface Terrain {
  readonly n: number; readonly cell: number; readonly half: number;
  readonly height: Float32Array;   // current surface
  readonly original: Float32Array; // at site load
  readonly loose: Float32Array;    // thickness of loose spoil on top, m
  readonly wet: Float32Array;      // 0..1, moisture for looks/traction
  readonly compact: Float32Array;  // 0..1 compaction / tyre marks
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number): V3;
  soilAt(x: number, z: number, y?: number): Soil;
  soilIndexAt(index: number): Soil; // surface soil of a vertex
  /** Vertex rects changed since last call; the renderer drains this once per frame. */
  drainDirty(): { i0: number; k0: number; i1: number; k1: number }[];
}

// ---------- site data: authored by career, consumed by physics + render ----------
export type PropKind =
  | 'truck' | 'cone' | 'barrier' | 'pipe' | 'pallet' | 'boulder' | 'barrel' | 'log' | 'trench_box'
  | 'concrete_block' | 'house' | 'shed' | 'tree' | 'fence' | 'portaloo' | 'sign' | 'lamp' | 'hydrant'
  | 'car' | 'buried_pipe' | 'buried_cable' | 'bricks' | 'container' | 'wall';
/** half = half extents; mass 0 = static. cyl = cylinder along local X. Physics and models must both match these. Origin = centre of base. */
export const PROPS: Record<PropKind, { half: [number, number, number]; mass: number; shape: 'box' | 'cyl' | 'ball' }> = {
  truck: { half: [1.25, 1.6, 3.9], mass: 0, shape: 'box' }, // tipper; open bed, see TRUCK_BED. Front = +Z
  cone: { half: [0.2, 0.37, 0.2], mass: 5, shape: 'box' },
  barrier: { half: [1.0, 0.5, 0.25], mass: 90, shape: 'box' },
  pipe: { half: [1.5, 0.25, 0.25], mass: 320, shape: 'cyl' },
  pallet: { half: [0.6, 0.45, 0.5], mass: 500, shape: 'box' },
  boulder: { half: [0.45, 0.45, 0.45], mass: 850, shape: 'ball' },
  barrel: { half: [0.45, 0.3, 0.3], mass: 60, shape: 'cyl' },
  log: { half: [1.6, 0.2, 0.2], mass: 300, shape: 'cyl' },
  trench_box: { half: [1.2, 0.8, 0.5], mass: 700, shape: 'box' },
  concrete_block: { half: [0.75, 0.375, 0.375], mass: 980, shape: 'box' },
  house: { half: [5, 3.5, 4], mass: 0, shape: 'box' },
  shed: { half: [1.5, 1.2, 1.25], mass: 0, shape: 'box' },
  tree: { half: [0.25, 3, 0.25], mass: 0, shape: 'box' }, // trunk only
  fence: { half: [1.25, 0.6, 0.05], mass: 0, shape: 'box' },
  portaloo: { half: [0.55, 1.15, 0.55], mass: 110, shape: 'box' },
  sign: { half: [0.4, 1.0, 0.05], mass: 15, shape: 'box' },
  lamp: { half: [0.1, 3, 0.1], mass: 0, shape: 'box' },
  hydrant: { half: [0.15, 0.4, 0.15], mass: 0, shape: 'box' },
  car: { half: [0.9, 0.72, 2.1], mass: 1300, shape: 'box' },
  buried_pipe: { half: [3, 0.15, 0.15], mass: 0, shape: 'cyl' },  // placed by absolute y; striking it raises utilityStrike
  buried_cable: { half: [3, 0.06, 0.06], mass: 0, shape: 'cyl' },
  bricks: { half: [0.5, 0.4, 0.5], mass: 900, shape: 'box' },
  container: { half: [1.2, 1.3, 3.0], mass: 0, shape: 'box' },
  wall: { half: [2, 1.0, 0.15], mass: 0, shape: 'box' },
};
/** Truck bed interior, prop-local (Y from the base). Soil landing inside counts as loaded. */
export const TRUCK_BED = { x: [-1.15, 1.15], z: [-3.8, 1.2], floor: 1.15, rim: 2.35, capacity: 9 } as const;
export interface PropDef { id: string; kind: PropKind; x: number; z: number; yaw?: number; y?: number; /** pinned even if it has mass */ fixed?: boolean }
export interface PropState { def: PropDef; pos: V3; quat: Quat; loadVolume: number; loadMass: number }

export type Shape =
  | { type: 'rect'; x: number; z: number; hx: number; hz: number; yaw?: number }
  | { type: 'circle'; x: number; z: number; r: number };
/** Initial ground features, applied in order. height/depth in metres, soft = blend width. */
export type GroundFeature =
  | { type: 'noise'; amp: number; scale: number }
  | { type: 'pile'; shape: Shape; height: number; soil: Soil }      // loose heap
  | { type: 'hole'; shape: Shape; depth: number; soft?: number }
  | { type: 'plateau'; shape: Shape; height: number; soft?: number }
  | { type: 'slope'; dirX: number; dirZ: number; grade: number }
  | { type: 'paint'; shape: Shape; soil: Soil; thickness: number }; // e.g. a road
export interface SiteDef {
  id: string; name: string; seed: number;
  biome: 'village' | 'farm' | 'suburb' | 'quarry' | 'highway' | 'coast';
  hour: number; weather: 'clear' | 'cloudy' | 'rain' | 'fog'; wetness: number;
  layers: { soil: Soil; thickness: number }[]; // top to bottom, last is infinite
  ground: GroundFeature[]; props: PropDef[];
  spawn: { x: number; z: number; yaw: number };
  markers: Marker[];
}
export interface Marker { id: string; shape: Shape; kind: 'dig' | 'dump' | 'park' | 'place' | 'grade'; label?: string; depth?: number; level?: number }

// ---------- events ----------
export interface GameEvents {
  dig: { pos: V3; soil: Soil; volume: number; force: number; tool: 'front' | 'rear' };
  spill: { pos: V3; soil: Soil; volume: number; tool: 'front' | 'rear' };
  land: { pos: V3; soil: Soil; volume: number; on: 'ground' | 'truck' };
  impact: { pos: V3; energy: number; a: 'machine' | 'bucket' | 'prop'; b: 'ground' | 'prop' | 'static'; propId?: string; kind?: PropKind };
  /** One breaker blow. energy 0..1; broke = volume of hard ground turned to loose rubble, m3. */
  hammer: { pos: V3; soil: Soil; energy: number; broke: number };
  scrape: { pos: V3; soil: Soil; speed: number };      // metal on hard surface
  stabTouch: { side: 'L' | 'R' };
  cylinderStop: { joint: string; speed: number };      // hit end of stroke
  utilityStrike: { propId: string; kind: PropKind; pos: V3 };
  rollover: Record<string, never>;
  gear: { gear: number }; engine: { on: boolean }; seat: { seat: Seat };
  ui: { sound: 'tap' | 'open' | 'close' | 'buy' | 'error' | 'success' | 'levelup' | 'star' | 'radio' };
  jobStart: { siteId: string }; jobDone: { stars: number }; jobFail: { reason: string };
  objectiveDone: { id: string };
}
export interface Bus {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, e: GameEvents[K]): void;
}

// ---------- modules ----------
/** Upgrades bought in the career; 1 = stock. */
export interface Tuning { enginePower: number; hydFlow: number; hydPressure: number; rearBucket: 'narrow' | 'standard' | 'wide'; tyres: 'road' | 'industrial' | 'mud';
  /** What is pinned on each end. Default 'bucket'. Changing it mid-site empties that bucket onto the ground first. */
  rearTool?: 'bucket' | 'breaker'; frontTool?: 'bucket' | 'forks' }
export interface Sim {
  readonly state: MachineState; readonly terrain: Terrain; readonly props: PropState[];
  /** Airborne clods: xyz triplets + per-clod radius and Soil index (SOILS order). Render as instances. */
  readonly clods: { count: number; max: number; pos: Float32Array; radius: Float32Array; soil: Uint8Array };
  loadSite(site: SiteDef): void;
  setTuning(t: Partial<Tuning>): void;
  /** Fitted upgrades, for the renderer to show. */
  readonly tuning?: Readonly<Tuning>;
  step(dt: number, c: Controls): void; // variable frame dt; fixed substeps inside
  /** Put the machine upright at the spawn, or here. */
  recover(at?: { x: number; z: number; yaw: number }): void;
}
export const SOILS: Soil[] = ['topsoil', 'clay', 'sand', 'gravel', 'rock', 'asphalt', 'concrete', 'mud'];
export interface Input {
  readonly controls: Controls;
  update(dt: number, s: MachineState): void;
  setEnabled(on: boolean): void; // hides the touch controls and zeroes axes while menus are open
  setOptions(o: Partial<InputOptions>): void;
  reset(): void;
  /** Look/zoom input gathered since last call, for the camera. */
  takeLook(): { dx: number; dy: number; zoom: number; cycleCamera: boolean };
}
export interface InputOptions { pattern: 'excavator' | 'backhoe'; invertBoom: boolean; leftHanded: boolean; size: number; haptics: boolean; steering: 'wheel' | 'buttons' | 'tilt' }
export type CameraMode = 'chase' | 'cab' | 'bucket' | 'orbit' | 'menu';
/** Ears: camera world position and unit right vector, updated in place each frame. */
export interface Listener { pos: V3; right: V3 }
export interface View {
  readonly listener?: Listener;
  loadSite(site: SiteDef, sim: Sim): void;
  update(dt: number, sim: Sim, c: Controls, look: { dx: number; dy: number; zoom: number; cycleCamera: boolean }): void; // also renders
  setCamera(m: CameraMode): void; readonly camera: CameraMode;
  setPaint(hex: string): void;
  /** Shares (0..1) of the screen a menu sheet covers from below and from the right; the menu camera frames the machine in the rest. */
  setMenuInset?(bottom: number, right?: number): void;
  setMarkers(active: string[]): void; // ids of SiteDef.markers to highlight
  setQuality(q: 'auto' | 'low' | 'medium' | 'high'): void;
  stats(): { drawCalls: number; triangles: number; quality: string };
}
export interface AudioSys {
  unlock(): void; // call from a user gesture
  update(dt: number, sim: Sim, c: Controls, camera: CameraMode, listener?: Listener): void;
  setVolumes(v: { master: number; machine: number; effects: number; ambience: number; music: number }): void;
  setScene(s: 'menu' | 'job' | 'paused', site?: SiteDef): void;
}
/** Career + menus + HUD. Owns the save. main.ts calls update each frame and obeys `paused`. */
export interface Game {
  readonly paused: boolean;
  update(dt: number): void;
}
/** Milliseconds unless named otherwise; medians and 95th percentiles over about the last 600 frames. */
export interface PerfReport { frames: number; fps: number; frameP95: number; simMs: number; simP95: number; viewMs: number; viewP95: number; restMs: number }
export interface Perf { reset(): void; report(): PerfReport }
export interface Deps { bus: Bus; sim: Sim; input: Input; view: View; audio: AudioSys; root: HTMLElement; perf?: Perf }
