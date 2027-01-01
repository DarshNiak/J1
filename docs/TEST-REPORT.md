# Test report

## Plan

| Area | How | Where | Status |
|---|---|---|---|
| Kinematics and bot logic | Unit tests on a kinematic stand-in, no physics | `tests/integration-bot.test.ts` (in `npm test`) | Ready |
| Harness self-check | Fixture pages, one with planted faults | `npm run e2e -- --selftest` | Ready |
| Physics: rest, drive, reach, dig, load truck, soil balance | Bot on the real Sim using only `Controls` | `tests/pending/sim.pending.ts` | Written, never run on real physics |
| Abuse: random input, ragged frames, map edge, rollover, recover | Same | Same | Written, never run on real physics |
| Step cost and memory | Ten simulated minutes of digging | Same | Written, never run on real physics |
| Wedging under objects, digging under own wheels | Same | To add | After integration |
| Every career job can be completed | Bot on real site data and objectives | To add | Needs career job data |
| Start-up, layout, rotation on 5 device profiles | Production build in Chromium | `npm run e2e` | Written, fails until modules exist |
| Tutorial, a whole job, garage, settings, pause, save and reload, rotate mid-job | Same, with real touch | `tests/e2e/run.cjs` | After integration |
| Looks: overlap, camera in ground, detached parts | Reading the screenshots by eye | `--shots=DIR` | After integration |

Pending tests run with `npx vitest run --config tests/pending/vitest.config.ts`. They are named `*.pending.ts`, so `npm test` and the deploy workflow skip them.

Cannot be verified here: frame rate on a real phone (WebGL here is software-rendered), how the game sounds, iOS Safari, vibration, tilt steering.

## Findings

Integrated build: not tested yet. From the specification alone:

1. **High, spec: a level backhoe bucket cannot pass over the truck's side.** The rim is 2.35 m up. With `bucket.min` at -125 degrees, clearing it tips the load 47 degrees (54 with 10 cm to spare), so soil should slide out. At -170 degrees the load stays level. Owner: manager (`src/spec.ts`).
2. **High, spec: the loader cannot lie flat on the ground.** At `arm.min` of -36 degrees the cutting edge of a level bucket is 0.14 m above the ground, so grading and scooping at ground level need the bucket tipped down. Level at ground needs -39.6 degrees; 0.1 m below needs -42.4. Owner: manager (`src/spec.ts`).
