import type { Controls, InputOptions, MachineState } from '../contracts';
import { SPEC } from '../spec';
import type { JobRun } from './run';
import { wrongKit, type Kit } from './types';

/** `touch` and `keys` are two wordings of the same advice. A tip goes away when `ok` turns true. */
export interface Ctx { s: MachineState; c: Controls; run: JobRun | null; /** what is pinned on */ kit?: Kit; input: InputOptions; /** seconds this tip has been up */ t: number; /** scratch numbers reset per tip */ m: Record<string, number> }
export interface Tip { title: string; touch: string; keys: string; ok: (c: Ctx) => boolean }

const moved = (c: Ctx, key: string, v: number, need: number) => { const k0 = (c.m[key] ??= v); return Math.abs(v - k0) > need; };
export const TIPS: Record<string, Tip> = {
  go: { title: 'Get rolling', touch: 'Hold Go to move. Let go of it to slow down.', keys: 'Hold W to go, S to brake and reverse.', ok: (c) => Math.abs(c.s.speed) > 1 && c.t > 2 },
  steer: { title: 'Steer', touch: 'Turn the wheel. She turns tightest at a crawl.', keys: 'A and D steer. She turns tightest at a crawl.', ok: (c) => Math.abs(c.c.steer) > 0.5 && c.t > 2 },
  look: { title: 'Look around', touch: 'Drag on the open view to look around. The camera button changes the view.', keys: 'Drag the mouse to look. C changes camera.', ok: (c) => c.t > 9 },
  reverse: { title: 'Back into the bay', touch: 'Stop, tap R, then hold Go.', keys: 'Stop, then hold S to reverse.', ok: (c) => c.s.speed < -0.4 },
  loaderDown: { title: 'Bucket on the road', touch: 'Push the loader stick up until the bucket sits on the road.', keys: 'Hold the down arrow until the bucket sits on the road.', ok: (c) => c.s.loaderArm < -0.5 && c.t > 1 },
  loaderScoop: { title: 'Fill the bucket', touch: 'Drive into the heap. Stick left to crowd the bucket back, then down to lift.', keys: 'Drive into the heap. Left arrow crowds the bucket back, up arrow lifts.', ok: (c) => c.s.front.volume > 0.25 },
  loaderTip: { title: 'Tip it out', touch: 'Drive to the marked patch and push the stick right to dump.', keys: 'Drive to the marked patch and hold the right arrow to dump.', ok: (c) => { c.m.had = Math.max(c.m.had ?? 0, c.s.front.volume); return c.m.had > 0.25 && c.s.front.volume < c.m.had * 0.3; } },
  seat: { title: 'Swap ends', touch: 'Tap the button with two curved arrows to face the backhoe.', keys: 'Press Q to face the backhoe.', ok: (c) => c.s.seat === 'dig' },
  stabs: { title: 'Legs down', touch: 'Hold both leg buttons down until the back wheels go light.', keys: 'Hold Z until the back wheels go light.', ok: (c) => c.s.stabL > 0.5 && c.s.stabR > 0.5 },
  digReach: { title: 'Reach out', touch: '{out} stick up to reach out, {boom} stick up to lower the boom.', keys: 'W reaches out, down arrow lowers the boom.', ok: (c) => moved(c, 'd', c.s.dipper, 0.4) },
  digCurl: { title: 'Pull and curl', touch: 'Lower until the teeth bite, {out} stick down to pull in, then right stick left to curl.', keys: 'Lower until the teeth bite, S to pull in, then left arrow to curl.', ok: (c) => c.s.rear.volume > 0.05 },
  digSwing: { title: 'Swing and dump', touch: 'Lift clear of the trench, left stick sideways to swing, right stick right to drop it.', keys: 'Lift clear of the trench, A or D to swing, then right arrow to drop it.', ok: (c) => { c.m.had = Math.max(c.m.had ?? 0, c.s.rear.volume); return Math.abs(c.s.swing) > 0.45 && c.m.had > 0.05 && c.s.rear.volume < 0.02; } },
  digMove: { title: 'Out of reach?', touch: 'Legs up, turn the seat, roll forward a little, and set up again.', keys: 'Legs up, turn the seat, roll forward a little, and set up again.', ok: (c) => c.t > 14 },
  spoilBack: { title: 'Mind the edge', touch: 'Dump well to the side. Spoil on the lip falls back in.', keys: 'Dump well to the side. Spoil on the lip falls back in.', ok: (c) => c.t > 10 },
  stabsUp: { title: 'Legs up', touch: 'Hold both leg buttons up before you drive.', keys: 'Hold X before you drive.', ok: (c) => c.s.stabL + c.s.stabR < 0.1 },
  truckHigh: { title: 'Over the side', touch: 'Lift fully before you reach the truck, roll in slowly, then tip.', keys: 'Lift fully before you reach the truck, roll in slowly, then tip.', ok: (c) => c.s.loaderArm > 0.5 && c.s.front.volume > 0.3 },
  push: { title: 'Push square', touch: 'Bucket just off the ground, then a slow, steady push.', keys: 'Bucket just off the ground, then a slow, steady push.', ok: (c) => c.t > 12 },
  staff: { title: 'Read the staff', touch: 'The pointer is your teeth. Stop when it meets the line.', keys: 'The pointer is your teeth. Stop when it meets the line.', ok: (c) => c.t > 14 },
  cable: { title: 'Live cable', touch: 'It runs between the cones, 0.55 m down. Never drag the bucket through that gap.', keys: 'It runs between the cones, 0.55 m down. Never drag the bucket through that gap.', ok: (c) => c.t > 16 },
  strips: { title: 'Work in strips', touch: 'Dig one strip to depth, swing a little, dig the next beside it.', keys: 'Dig one strip to depth, swing a little, dig the next beside it.', ok: (c) => c.t > 14 },
  vee: { title: 'Short V', touch: 'Fill, back off, turn to the truck. Keep the load low until you are close.', keys: 'Fill, back off, turn to the truck. Keep the load low until you are close.', ok: (c) => c.t > 12 },
  slope: { title: 'On a slope', touch: 'Low gear, bucket low, straight up and down.', keys: 'Low gear, bucket low, straight up and down.', ok: (c) => c.t > 12 },
  mud: { title: 'Soft ground', touch: 'Four wheel drive and diff lock are behind the sliders button. If the wheels spin, ease off.', keys: 'F is four wheel drive, G locks the diff. If the wheels spin, ease off.', ok: (c) => c.c.fourWheelDrive && c.t > 4 },
  asphalt: { title: 'Through the tarmac', touch: 'Teeth straight down, then short hard pulls.', keys: 'Teeth straight down, then short hard pulls.', ok: (c) => c.t > 12 },
  spoilLeft: { title: 'Two sides', touch: 'Pile the spoil on the side away from the pipe.', keys: 'Pile the spoil on the side away from the pipe.', ok: (c) => c.t > 12 },
  rollPipe: { title: 'Roll it in', touch: 'Seat forward, go round, and nudge the pipe square with a low bucket.', keys: 'Seat forward, go round, and nudge the pipe square with a low bucket.', ok: (c) => c.t > 14 },
  backfill: { title: 'Cover it', touch: 'Stop short of the trench, lift a little, and tip the bucket over the pipe.', keys: 'Stop short of the trench, lift a little, and tip the bucket over the pipe.', ok: (c) => c.t > 14 },
  forksIn: { title: 'Tines under', touch: 'Push the loader stick up until the tines lie flat on the ground, then creep in until the load meets the rack.', keys: 'Hold the down arrow until the tines lie flat, then creep in until the load meets the rack.', ok: (c) => (c.s.forks?.ids.length ?? 0) > 0 },
  forksLift: { title: 'Tip back, then lift', touch: 'Stick left a little to tip back, then down to lift. Knee high is enough.', keys: 'Left arrow a little to tip back, then up arrow to lift. Knee high is enough.', ok: (c) => (c.s.forks?.ids.length ?? 0) > 0 && c.t > 5 },
  forksDown: { title: 'Set it down', touch: 'Stop over the patch, lower until it stands, level the tines, and back straight out.', keys: 'Stop over the patch, lower until it stands, level the tines, and back straight out.', ok: (c) => { c.m.had = Math.max(c.m.had ?? 0, c.s.forks?.ids.length ?? 0); return c.m.had > 0 && !c.s.forks?.ids.length && c.s.speed < -0.2; } },
  forksLong: { title: 'Long load', touch: 'Aim for the middle. Tines flat, drive in square, tip back, then lift.', keys: 'Aim for the middle. Tines flat, drive in square, tip back, then lift.', ok: (c) => (c.s.forks?.ids.length ?? 0) > 0 },
  breakStand: { title: 'Point upright', touch: 'Face the backhoe, legs down, and stand the point straight up on the slab.', keys: 'Q to face the backhoe, Z for legs, and stand the point straight up on the slab.', ok: (c) => c.s.seat === 'dig' && c.s.stabL > 0.4 && Math.abs(c.s.boom + c.s.dipper + c.s.bucket + Math.PI / 2) < 0.4 },
  breakPress: { title: 'Lean, then hammer', touch: 'Lower the boom until she leans on the point, then hold the Hammer button.', keys: 'Lower the boom until she leans on the point, then hold Space.', ok: (c) => (c.s.hammer?.bite ?? 0) > 0.3 },
  breakMove: { title: 'Move along', touch: 'When a piece drops, lift, shift about 0.4 m and press again.', keys: 'When a piece drops, lift, shift about 0.4 m and press again.', ok: (c) => c.t > 14 },
  swapTool: { title: 'Change tools', touch: 'Stop, tap Pause, and fit the digging bucket.', keys: 'Stop, press Esc, and fit the digging bucket.', ok: (c) => c.kit?.rear === 'bucket' },
  backdrag: { title: 'Back-drag', touch: 'Fill it slightly proud. Then rest the bucket edge down and reverse over it.', keys: 'Fill it slightly proud. Then rest the bucket edge down and reverse over it.', ok: (c) => c.t > 16 },
};

/** The wording for the player's own device and stick pattern. */
export function tipText(t: Tip, touch: boolean, o: InputOptions): string {
  const iso = o.pattern === 'excavator', text = touch ? t.touch : t.keys;
  return text.replace('{out}', iso ? 'Left' : 'Right').replace('{boom}', iso ? 'right' : 'left').replace(/, Left/, ', left').replace(/, Right/, ', right');
}

/** Coaching that appears only when the player is doing the thing wrong. First match wins; each has its own cooldown. */
export interface Nag { id: string; hold: number; text: string; when: (c: Ctx, speed: number) => boolean; level: 'warn' | 'hint' }
const joints = (c: Controls) => Math.abs(c.boom) + Math.abs(c.dipper) + Math.abs(c.bucket) + Math.abs(c.swing);
type Joint = 'boom' | 'dipper' | 'bucket' | 'loaderArm' | 'loaderBucket';
/** Lifting or curling hard with room left to move, and none of these joints turning. */
function stuck(c: Ctx, all: Joint[], lift: 'boom' | 'loaderArm', curl: 'bucket' | 'loaderBucket'): boolean {
  const front = lift === 'loaderArm', B = SPEC.backhoe, L = SPEC.loader, top = front ? L.arm.max : B.boom.max, slack = 0.05;
  const lifting = c.c[lift] > 0.5 && c.s[lift] < top - slack, curling = c.c[curl] > 0.5 && (front ? c.s.loaderBucket < L.bucket.max - slack : c.s.bucket > B.bucket.min + slack);
  return c.s.engineOn && (lifting || curling) && all.every((k) => Math.abs(c.s.hyd.rates[k]) < 0.02);
}
/** What the steps still open need that is not on her. */
const missing = (c: Ctx): Partial<Kit> => (c.kit && c.run ? wrongKit(c.kit, c.run.rows.filter((r) => r.active && !r.read.done).map((r) => r.o), c.run.job) : {});
export const NAGS: Nag[] = [
  { id: 'tip', hold: 0.1, level: 'warn', text: 'Tipping. Lower the load and steer downhill.', when: (c) => c.s.tipRisk > 0.75 },
  { id: 'wantBreaker', hold: 1, level: 'warn', text: 'The bucket will not touch this. Stop, pause, and fit the breaker.', when: (c) => missing(c).rear === 'breaker' },
  { id: 'wantHoe', hold: 1, level: 'warn', text: 'That is the breaker on the back. Stop, pause, and fit the digging bucket.', when: (c) => missing(c).rear === 'bucket' },
  { id: 'wantForks', hold: 1, level: 'warn', text: 'This is a job for the forks. Stop, pause, and fit them.', when: (c) => missing(c).front === 'forks' },
  { id: 'wantLoader', hold: 1, level: 'warn', text: 'Those are the forks. Stop, pause, and fit the loader bucket.', when: (c) => missing(c).front === 'bucket' },
  { id: 'blank', hold: 1.6, level: 'hint', text: 'Hitting air. Press the point down hard first, then run the breaker.', when: (c) => (c.s.hammer?.rate ?? 0) > 2 && c.s.hammer!.bite < 0.06 },
  { id: 'heavy', hold: 1, level: 'hint', text: 'Too much on the forks. Keep it low, or take less.', when: (c) => (c.s.forks?.mass ?? 0) > 1400 && c.s.loaderArm > -0.1 },
  { id: 'engine', hold: 3, level: 'hint', text: 'The engine is off.', when: (c) => !c.s.engineOn },
  { id: 'park', hold: 1.2, level: 'hint', text: 'The parking brake is on.', when: (c) => c.s.seat === 'drive' && c.c.parkBrake && c.c.throttle > 0.4 },
  { id: 'legs', hold: 0.8, level: 'hint', text: 'Stabilisers are still down. Lift them before you drive.', when: (c) => c.s.seat === 'drive' && c.c.throttle > 0.4 && Math.max(c.s.stabL, c.s.stabR) > 0.5 },
  { id: 'nolegs', hold: 2.5, level: 'hint', text: 'Put the stabilisers down first, or she will hop about.', when: (c) => c.s.seat === 'dig' && joints(c.c) > 0.5 && c.s.digForce > 4000 && Math.min(c.s.stabL, c.s.stabR) < 0.4 },
  // hooked under an edge: pulling on it with everything and nothing gives
  { id: 'caught', hold: 3, level: 'warn', text: 'The bucket is caught under the edge. Open it, or lift the legs. If nothing helps, pause and call the recovery truck.', when: (c, v) => c.s.seat === 'dig' && c.kit?.rear !== 'breaker' && v < 0.1 && stuck(c, ['boom', 'bucket', 'dipper'], 'boom', 'bucket') },
  { id: 'caughtFront', hold: 3, level: 'warn', text: 'The bucket is caught under something. Tip it open and back out. If nothing helps, pause and call the recovery truck.', when: (c, v) => c.s.seat === 'drive' && v < 0.1 && stuck(c, ['loaderArm', 'loaderBucket'], 'loaderArm', 'loaderBucket') },
  { id: 'relief', hold: 1.6, level: 'hint', text: 'She is stalling. Curl out a little and take a thinner bite.', when: (c) => c.s.hyd.relief && joints(c.c) + Math.abs(c.c.loaderArm) + Math.abs(c.c.loaderBucket) > 0.5 && c.s.digForce > 8000 },
  { id: 'high', hold: 1.5, level: 'hint', text: 'Carry the bucket low. High loads tip machines.', when: (c, v) => c.s.seat === 'drive' && v > 2.2 && c.s.loaderArm > 0.15 && c.s.front.mass > 400 },
  { id: 'spin', hold: 2, level: 'hint', text: 'Wheels are spinning. Ease off, or switch on four wheel drive.', when: (c, v) => v < 0.5 && c.c.throttle > 0.6 && c.s.wheels.filter((w) => w.slip > 0.6).length >= 2 },
];
