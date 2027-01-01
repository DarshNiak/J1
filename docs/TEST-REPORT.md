# Test report

Tested commit `51b56c7`, production build, in a frozen copy. No crash, console error or outside request was seen in any browser run.

## Bugs, most serious first

1. **Medium: "Burst Main" can stick at "99% at depth".** Owner: career.
   - Cause: a trench passes at 90% of its measuring stations. Each slot here is 1.8 m long and has 9 stations, so 90% rounds up to all 9. With 8 of 9 deep enough the screen says 99% and nothing shows which spot is shallow. It is the only job where every station must pass.
   - Evidence: `gauge()` in `src/career/objectives.ts`, and career's own logs (99% at 5:37, still open). My bot finished this job in both runs, in 6:55 and 8:23, so it is a trap and not a block.
   - Fix: allow one short station on short trenches, and point at the shallow spot.
2. **Medium: "Pipe in the Ground": the pipe can bridge the trench and not count.** Owner: career.
   - The pipe is 3.0 m long and the marked trench is 3.4 m, so 0.2 m of drift at either end leaves one end on the sloping rim. Seen with the pipe at x 0.0, z -8.44: centred across the trench, tilted, base 0.16 m down where 0.25 is needed.
   - A pipe pushed with an open bucket can also be carried right over the trench and end up at the map edge. Only that one pipe counts, so the job then has to be restarted.
   - Fix: lengthen the trench to about 4 m, and let any of the three pipes count.
3. **Medium: "Recovery truck" can leave the machine jammed in a fixed object.** Owner: mechanics, with career.
   - It puts the machine back on the same spot but turned to the job's starting direction, without checking fixed objects. 4 of 108 random spots beside fixed objects left it unable to move, after charging $60. Trying again repeats the same placement.
   - Reproduce: in "After the Gale" stand at x 8.1, z 24.9, heading 79 degrees, by the fence; pause, Recovery truck. Or in "Burst Main" at x 9.0, z -0.4, heading 281, by the truck.
   - Fix: keep the current heading, or move to the nearest clear spot.
4. **Low: the garage hides the machine on an upright phone.** Only the cab roof shows above the sheet, so paint cannot be judged. Sideways, tablet and desktop are fine. Owner: artist (menu camera), with career.
5. **Low: the pause list crosses out work not yet done.** In "Mrs Abara's Drain", pause at step 1: "Lift the stabilisers" is struck through. `pause()` in `src/career/index.ts` uses the reading of steps that have not started. Owner: career.
6. **Low: sideways on a phone the first tip covers the "Gravel heap" label** that the player is told to drive to. Owner: career.
7. **Low: job sheet on phones held sideways:** "Fuel star" touches "under 4.6 L", and on a 667 x 375 screen the facts wrap and slide under "Climb in" until scrolled. Owner: career.
8. **Low: "Crowd" on the loader stick is partly hidden by the knob.** Owner: mechanics.

## Can every job be finished?

Yes. My bot finished all 18 with a day-one machine, real site data, real physics and real scoring, using only the controls. It shares no code with career's bot.

| Job | Time | Time star | Stars | Job | Time | Time star | Stars |
|---|---|---|---|---|---|---|---|
| yard | 0:54 | 2:00 | 5 | hopper | 6:37 | 7:00 | 5 |
| lane | 8:02 | 3:30 | 3 | haul | 1:54 | 6:40 | 5 |
| drain | 3:00 | 4:30 | 5 | sump | 9:55 | 9:20 | 4 |
| ditch | 5:09 | 7:00 | 5 | main | 8:23 | 8:30 | 5 |
| stone | 4:38 | 5:30 | 5 | culvert | 4:04 | 12:00 | 5 |
| storm | 2:33 | 5:00 | 5 | reinstate | 0:56 | 3:30 | 5 |
| footings | 5:16 | 8:00 | 5 | seawall | 1:58 | 3:00 | 5 |
| cable | 2:49 | 7:30 | 5 | slip | 3:42 | 9:00 | 5 |
| septic | 5:37 | 7:00 | 5 | cut | 7:14 | 7:30 | 5 |

- **slip and reinstate:** the accuracy star can be earned. I got 0.83 and 0.71 against the 0.70 needed. Reinstate is tight; an earlier run signed off at once scored 0.69.
- **culvert:** 4:04, so the 12:00 time star is generous once the pipe drops in cleanly.
- **lane:** the 3:30 time star is not proven. My best was 8:02, and the bot's loader work there is clumsy, so this needs a human try.
- **main and cut** leave the bot only 7 and 16 seconds under the time star.

## Played through the real screens

Real touch (mouse on desktop).

- First job from first launch to results, upright and sideways: 4 stars, $269, saved and still there after a reload.
- Backhoe with two thumbs on three phone layouts: legs, dig, lift, swing, dump, turn the phone mid-job, pause, resume.
- Settings, garage purchases, save and reload, job sheet, pause and leaving a job on all five screens.
- "Sign it off", results, "Next job", job failed and "Try again". The ground state and the cable strike were set by hand there, and the rollover dialog was raised by hand.
- Sound: silent before the first tap, running after it, the level drops when paused, silent at volume zero. Something quiet still plays while paused.

## Physics under attack

- Held up: bucket forced down on 9 kinds of object, 8 kinds rammed at full throttle, a block crushed against a container, 8 headings into the map edge, a 2.5 m drop, 9 random-input runs of two minutes, and ragged frame times. Nothing exploded, fell through the ground or left the map.
- Digging under its own wheels: 14 cuts behind the rear axle did not upset the machine, and the cuts did not reach right under the tyres. It can drive into a 1.2 m pit with near-vertical sides and not get out, which seems fair.
- Cable strike fires on contact (teeth at 0.62 m) and not at 0.3 m. Rollover is reported once, and recovery stands the machine up.
- Four identical cuts at 15, 30, 60 and 120 fps gave 0.70, 0.79, 0.78 and 0.77 m3.
- An hour of mixed work over six sites: median step 0.2 to 0.6 ms on this computer, worst 21 ms once, no memory growth.

## Not verified

- Frame rate, heat and battery on a real phone. WebGL here is software-rendered, and for speed the play tests draw the 3D view only for screenshots.
- How the game sounds to a person, iOS Safari, vibration, tilt steering, gamepad.
- Jobs 2 to 18 by touch: proven by bot through the controls, not through the on-screen levers.
- Difficulty for a human. The bot reads exact positions.

## Running the tests

- `npm test`: unit tests, used by the deploy.
- `npm run e2e -- --build`: browser tests; `--only=first-job` picks some, `--shots=DIR` keeps the pictures, `--selftest` checks the harness.
- `npx vitest run --config tests/pending/vitest.config.ts`: real physics, attacks and all 18 jobs (several minutes). `JOB=main LOG=1` runs one job with its story. Two attack tests fail on purpose until bug 3 is fixed.
