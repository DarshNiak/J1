# Test report

Tested commit `ed1947f`, production build, in a frozen copy. Nothing found is serious enough to hold it back, compared with the live `51b56c7`. No crash, console error or outside request was seen in any browser run.

## The eight bugs from `51b56c7`: all fixed

| Bug | Retest |
|---|---|
| 1. "Burst Main" stuck at 99% | One short station no longer blocks a slot. The purple ring and its tip appear on all three phone layouts (slots cut by hand, one plug left). |
| 2. Pipe not counting | Each of the three pipes counts, level or tilted. Bridging, lying skew across, lying beside or no trench: does not count. |
| 3. Recovery jams | 0 of 108 spots jammed (was 4). Both named spots and the two others drive away forwards and back. In 144 random spots the machine moved 1.5 m at most, in under 10 ms. |
| 4. Garage hides the machine | Whole machine visible on an upright phone, also after garage, title, garage, and after turning the phone both ways. |
| 5. Pause list strikes out later steps | Nothing struck out at step 1 of "Mrs Abara's Drain". |
| 6. Tip covers "Gravel heap" | Label clear. |
| 7. Job sheet crowding sideways | Facts and "Climb in" are clear of each other at 844 x 390 and 667 x 375. |
| 8. "Crowd" hidden by the knob | Fully readable on all three phone layouts. |

## Open, most serious first

1. **Low to medium: a pipe with one end sticking out still counts.** Owner: career.
   - If the pipe lies 0.8 to 1.2 m off centre along the trench, one end rests on the end bank. Its middle is deep enough, so it passes with that end 0.5 to 0.6 m above the ground, and the backfill step never looks at the pipe.
   - Fix: also require the highest point of the pipe to be at or below the old ground.
   - By reading the code, the live version accepts this too.
2. **Low, new: on a 667 x 375 phone the tip covers the top of the left controls.** Owner: career.
   - In 5 of 18 jobs the first tip hides 10 to 19 px of the wheel, the F button and the left stick. In a sixth, "Dewatering", it hides 50 to 60 px, about 40%. On 844 x 390 the worst is 5 px. Touches still go through and the tip goes away.
   - Fix: two-line tips, or smaller objectives, on screens under 740 px wide.
3. **Low, new: the "10 m" scale on the site plan is too small to read** on the sideways job sheet (about 8 px high). `first-job@phone-landscape` in `npm run e2e` fails on this alone. Owner: career.
4. **Low: sideways, the garage cuts off the rear of the machine** on phones. Owner: artist.
5. **Low: sideways, some marker labels sit behind the gauges or tip** ("Mud", "Truck bed"). The arrows in the objectives still point the way. Owner: career.

## Can unfinished work pass?

Ground was set by hand to find the longest untouched, full-height plug that still passes.

- In the middle of a trench: 0.1 m on most jobs, 0.3 m on "Burst Main", "Pipe in the Ground" and the cut, 0.5 m on the 5.2 m ditch.
- At one end: at most about 0.45 m inside the marked line.
- A 1.2 m plug never passes. Only trenches under 10 stations got looser, which means "Burst Main" alone, by one 0.2 m station. That looks fair.

## Can every job be finished?

Yes. My bot finished all 18 with a day-one machine, real site data, real physics and real scoring, using only the controls. It shares no code with career's bot.

| Job | Time | Time star | Stars | Job | Time | Time star | Stars |
|---|---|---|---|---|---|---|---|
| yard | 0:54 | 2:00 | 5 | hopper | 6:37 | 7:00 | 5 |
| lane | 8:02 | 5:30 | 3 | haul | 1:54 | 6:40 | 5 |
| drain | 3:00 | 4:30 | 5 | sump | 9:55 | 11:00 | 5 |
| ditch | 5:09 | 7:00 | 5 | main | 8:23 | 10:00 | 5 |
| stone | 4:38 | 5:30 | 5 | culvert | 4:26 | 8:00 | 5 |
| storm | 2:33 | 5:00 | 5 | reinstate | 0:56 | 3:30 | 5 |
| footings | 5:16 | 8:00 | 5 | seawall | 1:58 | 3:00 | 5 |
| cable | 2:49 | 7:30 | 5 | slip | 3:42 | 9:00 | 5 |
| septic | 5:37 | 7:00 | 5 | cut | 7:14 | 7:30 | 5 |

- **lane:** the 5:30 time star is still not proven. The bot's loader work there is clumsy, so this needs a human try.
- **slip and reinstate:** accuracy 0.83 and 0.72 against the 0.70 needed. Reinstate is still tight.
- **cut** leaves the bot 16 seconds under the time star. Main now has 97 seconds to spare and sump 65.

## Played through the real screens

Real touch (mouse on desktop).

- First job from first launch to results, upright and sideways: 4 stars, $269, saved and still there after a reload.
- Backhoe with two thumbs on three phone layouts: legs, dig, lift, swing, dump, turn the phone mid-job, pause, resume.
- Settings, garage purchases, save and reload, job sheet, pause and leaving a job on all five screens.
- "Sign it off", results, "Next job", job failed and "Try again". The ground state and the cable strike were set by hand there, and the rollover dialog was raised by hand.
- Sound: silent before the first tap, running after it, the level drops when paused, silent at volume zero. Something quiet still plays while paused.

## Physics under attack

- Held up: bucket forced down on 9 kinds of object, 8 kinds rammed at full throttle, a block crushed against a container, 8 headings into the map edge, a 2.5 m drop, 9 random-input runs of two minutes, and ragged frame times. Nothing exploded, fell through the ground or left the map.
- **Undermining.** By digging, the bucket reaches about 0.3 m in under the back of the rear tyres, and the machine stays up. With the legs down, 16 hard pulls also dragged it about 1.3 m backwards. Bigger holes were cut in the ground by hand, both at once and over six seconds:
  - Both rear wheels over a hole: drops 0.2 to 0.3 m onto its belly, nose up 9 to 16 degrees.
  - One rear wheel: leans 13 to 15 degrees, or 9 with the legs down. Front wheels: nose down 16 to 17.
  - Left side 0.8 m down: leans 27 to 29 degrees. Left side 1.5 m down: rolls over, reported once.
  - Whole machine in a 1.5 m shaft: drops level. Nothing jumped, shook or sank, and recovery stood it up every time.
  - It usually cannot drive out by wheels alone, so the player needs the arm or the recovery truck.
- It can drive into a 1.2 m pit with near-vertical sides and not get out, which seems fair.
- Cable strike fires on contact (teeth at 0.62 m) and not at 0.3 m. Rollover is reported once, and recovery stands the machine up.
- Four identical cuts at 15, 30, 60 and 120 fps gave 0.70, 0.78, 0.78 and 0.77 m3.
- An hour of mixed work over six sites: median step 0.2 to 0.6 ms on this computer, worst 5 ms, no memory growth.

## Not verified

- Frame rate, heat and battery on a real phone. WebGL here is software-rendered, and for speed the play tests draw the 3D view only for screenshots.
- How the game sounds to a person, iOS Safari, vibration, tilt steering, gamepad.
- Jobs 2 to 18 by touch: proven by bot through the controls, not through the on-screen levers.
- Difficulty for a human. The bot reads exact positions.

## Running the tests

- `npm test`: unit tests, used by the deploy.
- `npm run e2e -- --build`: browser tests; `--only=first-job` picks some, `--shots=DIR` keeps the pictures, `--selftest` checks the harness.
- `npx vitest run --config tests/pending/vitest.config.ts`: real physics, attacks, scoring, undermining and all 18 jobs (several minutes). `JOB=main LOG=1` runs one job with its story.
