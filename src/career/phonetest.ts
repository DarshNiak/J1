/** The phone test: a fixed site, a fixed script and a verdict. No DOM in here, and nothing ever leaves the device. */
import type { CameraMode, Controls, MachineState, PerfReport, SiteDef } from '../contracts';
import { sandboxSite } from './jobs';

const DEG = Math.PI / 180;
/** Warm-up lets shaders compile and the automatic detail settle; only the run after it is measured. */
export const WARM = 4, RUN = 20, GIVE_UP = 60;
/** Rain, lamps, a truck, heaps, trees and two dozen loose things, the same on every phone. */
export function testSite(): SiteDef {
  const s = sandboxSite('highway'), Q = Math.PI / 2;
  return {
    ...s, id: 'phone-test', name: 'Test ground', seed: 404, weather: 'rain', wetness: 0.5, hour: 19.5,
    ground: [...s.ground, { type: 'pile', shape: { type: 'circle', x: 0, z: 9.5, r: 3 }, height: 1.3, soil: 'topsoil' }],
    props: [...s.props.map((p) => (p.id === 'truck' ? { ...p, x: 9, z: 11 } : p)),
      { id: 'lp1', kind: 'lamp', x: -8, z: 18 }, { id: 'lp2', kind: 'lamp', x: 9, z: 18 }, { id: 'lp3', kind: 'lamp', x: -9, z: -12 }, { id: 'hs', kind: 'house', x: -24, z: 30, yaw: 0.1 }, { id: 'hs2', kind: 'house', x: 26, z: -30, yaw: Q },
      ...[[-14, -14], [-20, 26], [14, 27], [22, 2], [-33, 4], [12, -24], [-12, -28], [33, -12]].map(([x, z], i) => ({ id: `xt${i}`, kind: 'tree' as const, x, z, yaw: i }))],
  };
}
/** Arm poses for the digging part: when it starts, then swing, boom, dipper, bucket in degrees. */
const DIG: [number, number, number, number, number][] = [
  [0, 0, 20, -50, 20], [1.6, 0, -12, -45, 10], [3, 0, -18, -95, -30], [4.6, 0, 10, -105, -110], [5.9, 55, 25, -80, -110], [7.3, 55, 20, -60, 20],
  [8.3, 0, 15, -50, 15], [9.6, 0, -16, -50, 0],
];
const DRIVE = 7;
/** Writes the controls for second `t` of the script (negative during warm-up) and says where the camera should be and how far it should turn this frame. */
export function drive(t: number, dt: number, c: Controls, s: MachineState): { camera: CameraMode; turn: number } {
  c.throttle = c.brake = c.steer = c.loaderArm = c.loaderBucket = c.swing = c.boom = c.dipper = c.bucket = c.stabL = c.stabR = 0; c.parkBrake = false; c.lights = true; c.beacon = true; c.engineOn = true;
  const to = (key: 'loaderArm' | 'loaderBucket' | 'swing' | 'boom' | 'dipper' | 'bucket', deg: number, sign = 1) => { c[key] = sign * Math.max(-1, Math.min(1, (deg * DEG - s[key]) * 6)); };
  if (t < 0) { c.seat = 'drive'; to('loaderArm', -41); to('loaderBucket', 41); return { camera: 'chase', turn: 0 }; }
  if (t < DRIVE) { // into the heap, crowd back, reverse away on a curve
    c.seat = 'drive';
    if (t < 3.4) { c.direction = 1; c.throttle = 0.75; to('loaderArm', -41); to('loaderBucket', t > 2.6 ? 75 : 41); }
    else { c.direction = -1; c.throttle = 0.6; c.steer = 0.6; to('loaderArm', -15); to('loaderBucket', 60); }
    return { camera: 'chase', turn: t > 3.4 ? dt * 260 : 0 };
  }
  const u = t - DRIVE; c.seat = 'dig'; c.brake = 1; c.parkBrake = true; c.stabL = c.stabR = u < 2.5 ? 1 : 0; c.rpm = 1;
  const k = [...DIG].reverse().find((p) => u >= p[0])!;
  to('swing', k[1]); to('boom', k[2]); to('dipper', k[3]); to('bucket', k[4], -1);
  return { camera: u > 10.2 ? 'orbit' : 'chase', turn: u > 10.2 ? dt * 420 : 0 };
}

/** Collects frame times. `worst` is the slowest whole second of the run, which is what a stutter feels like. */
export class Frames {
  private at: number[] = [];
  add(ms: number) { this.at.push(ms); }
  get average(): number { const a = this.at, n = a.length - 1; return n > 0 && a[n] > a[0] ? (n * 1000) / (a[n] - a[0]) : 0; }
  get worst(): number {
    const a = this.at; let low = Infinity, j = 0;
    for (let i = 0; i < a.length; i++) { while (j < a.length && a[j] - a[i] < 1000) j++; if (j >= a.length) break; low = Math.min(low, ((j - i) * 1000) / (a[j] - a[i])); }
    return Number.isFinite(low) ? low : this.average;
  }
}
export type Verdict = 'Smooth' | 'Playable' | 'Struggling';
export const verdict = (average: number, worst: number): Verdict => (average >= 50 && worst >= 36 ? 'Smooth' : average >= 27 && worst >= 18 ? 'Playable' : 'Struggling');
export const ADVICE: Record<Verdict, string> = { Smooth: 'This device runs the game well.', Playable: 'It runs, with room to improve. Lower the detail in Settings if it bothers you.', Struggling: 'Too slow to play comfortably. Close other apps, set the detail to Low if it is not already, and try again.' };

/** Browser and system, as far as the user agent admits. */
export function device(ua: string): { browser: string; system: string } {
  const v = (re: RegExp) => { const m = re.exec(ua); return m ? (m[1] ?? '').replace(/_/g, '.') : null; }, major = (s: string) => s.split('.')[0];
  const ios = v(/(?:iPhone )?OS (\d+[_.\d]*) like Mac/), android = v(/Android (\d+[.\d]*)/), mac = v(/Mac OS X (\d+[_.\d]*)/), win = v(/Windows NT (\d+[.\d]*)/);
  const system = ios ? `${/iPad/.test(ua) ? 'iPadOS' : 'iOS'} ${ios}` : android ? `Android ${android}` : win ? `Windows ${win === '10.0' ? '10 or 11' : win}` : mac ? `macOS ${mac}` : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown';
  for (const [name, re] of [['Samsung Internet', /SamsungBrowser\/([\d.]+)/], ['Edge', /Edg(?:A|iOS)?\/([\d.]+)/], ['Opera', /OPR\/([\d.]+)/], ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/], ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/], ['Safari', /Version\/([\d.]+).*Safari/]] as const) { const q = v(re); if (q) return { browser: `${name} ${name === 'Safari' ? q : major(q)}`, system }; }
  return { browser: 'Unknown', system };
}
export interface TestResult { average: number; worst: number; verdict: Verdict; perf: PerfReport | null; stats: { drawCalls: number; triangles: number; quality: string }; canvas: string; screen: string; window: string; ratio: number; browser: string; system: string; when: string; cut: boolean }
