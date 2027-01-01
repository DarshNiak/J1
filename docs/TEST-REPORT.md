# Test report

Tested commit `6a0571d` (Milestone 2), production build, in a frozen copy. **Nothing found is worse than the live `2e489a5`.** No crash, console error or outside request in any browser run of the game itself.

One thing to know before publishing: **going back to `2e489a5` later would cost players their tools.** The old build reads a new save without loss of anything it knows, but drops the breaker, the forks and the contract record the next time it saves.

## Open bugs, most serious first

1. **Low to medium: leaning on the breaker tips the machine 31 to 35 degrees.** Owner: mechanics.
   - "The Old Patio", legs down, hold Hammer and push the right stick to "Boom down". Within seconds the slope gauge shows 31 degrees and the rear is up to 0.7 m off the ground. It never rolled over in ten minutes and drops back level on release, but it looks wrong and it is what the tip tells players to do.
2. **Low: a curled bucket can lock under the edge of unbroken rock, and nothing says how to get out.** Owner: mechanics or career.
   - "The Hard Rib": break only to the exact line, then dig and curl under the remaining edge. Holding the boom up for 20 s, or reaching out first, does nothing.
   - Opening the bucket, raising the legs or the recovery truck each free it at once. A tip would be enough.
3. **Low: garage tabs keep the scroll position.** Owner: career. Phone sideways, Fittings, scroll to the bucket sizes, tap Paint: the first row of colours is hidden above the edge. The longer Fittings list makes this easy to hit.
4. **Low: the last line of the phone test card is cut off** on an upright phone when the verdict is "Struggling" ("Take a screenshot to share it"). All the figures are visible. Owner: career.
5. **Low: service worker corners.** Owner: whoever owns `public/sw.js`. None is worse than the live build, which has no offline play.
   - If the server answers with an error such as 503, the player sees that error although a good copy is stored.
   - If the connection hangs without failing, nothing shows (waited 45 s), for the same reason.
   - The icon and manifest are stored once and by reading the code never refreshed until the cache name changes.
6. **Low: tines held at ground level slide 1.1 m into a house, container, shed or truck.** Owner: mechanics. At 0.3 m they stop at the face.
7. **Low: with two loads stacked on the forks, only the lower one is weighed** (500 kg shown, not 1400). Owner: mechanics.

## Save upgrade

- **Real builds, same address.** A mid-career save was changed and written by the live build, then opened by the new one after a normal refresh. Cash, condition, stars, licences, upgrades, buckets, tyres, paint, tips, chapters and every setting were identical.
- **6,000 generated saves** read by both builds side by side, two thirds of them damaged (missing, wrong or absurd values, some cut off in the middle). Every shared field matched. All 36,493 jobs that were open stayed open. The one difference is a limit: the live build caps reputation at 900, the new one does not.
- 4,000 odd new-format saves: none threw, and all read the same the second time.
- A save cut off in the middle starts a fresh career in both builds.

## Updates and offline

One address whose files change, as on the real host (`tests/e2e/sw.cjs`).

- Live to new: one normal refresh. New to a later build: one normal refresh, and the old files are deleted. Rolling back works the same way.
- Offline after one visit: refresh, other addresses of the page, and playing free dig all work. If the network drops in the first seconds of the first visit, before the copy is stored, offline does not work yet.
- An old tab left open keeps playing, and gets the new build on refresh.
- New page up but its script still missing: blank page, then fine on the next refresh. Offline afterwards, a whole build started. No mixed version was ever seen.

## Phone test

- The full script ran on upright, sideways and desktop in 24 s, with the 3D drawing skipped. With drawing on, software graphics gave 2 frames a second and it gave up with "Struggling", as designed, on all four screens.
- Save, settings, fitted tools and picture detail were the same afterwards. The next job started normally.
- Stop, and sending the phone to the home screen, both return to Settings without a card. Turning the phone mid-run finishes normally.
- The card fits one screenshot, smallest text 14 px (see bug 4).

## Jobs and contracts

My bot finished **all 23 jobs** with a day-one machine, real physics and real scoring, 22 with five stars. "Pipes" took 7:41 against a time star of 5:20 and got four.

| Job | Time | Time star | Job | Time | Time star | Job | Time | Time star |
|---|---|---|---|---|---|---|---|---|
| yard | 0:52 | 2:00 | feed | 1:33 | 4:20 | main | 8:23 | 10:00 |
| lane | 4:37 | 5:30 | patio | 6:10 | 7:00 | culvert | 4:29 | 8:00 |
| drain | 3:00 | 4:30 | rib | 6:52 | 8:00 | reinstate | 0:58 | 3:30 |
| ditch | 5:09 | 7:00 | pipes | 7:41 | 5:20 | seawall | 2:02 | 3:00 |
| stone | 4:38 | 5:30 | slipway | 4:53 | 7:00 | slip | 4:35 | 9:00 |
| storm | 1:51 | 5:00 | hopper | 6:37 | 7:00 | cut | 7:14 | 7:30 |
| footings | 5:16 | 8:00 | haul | 1:58 | 6:40 | cable | 2:49 | 7:30 |
| septic | 5:37 | 7:00 | sump | 9:55 | 11:00 | | | |

- **218 different contracts**, all 12 kinds, all 5 levels, from boards dated May 2027 to January 2031. 214 were finished at the first try.
- The other four were the bot's fault, not blocked sites: a route search that gave up early (finished after the fix), the machine beached on its own heap (finished after calling the recovery truck), and two where it dropped a pallet upside down. One of those finished on a second run. The other, `c-2028-03-08-9`, my bot never finished, because it kept shoving one pallet out with the other. An upside-down pallet can still be pushed into the patch.
- Breaking at the 0.4 m spacing the tip suggests gives five stars on patio and rib. A 0.2 m grid misses the time star. The marks on unbroken ground are enough to finish from 99%.

## Tools by real touch

- Buying both tools, reload, wrong-tool warning, "Fit", and swapping front and rear from the pause menu: upright phone, small phone and desktop. Contract board, four contract sheets, starting and leaving: sideways phone.
- Lent breaker with two thumbs, one holding Hammer and one on the boom: three phone layouts. Lifting one thumb leaves the other working, and turning the phone does not leave the hammer running.
- Hired tools were proven by bot, not through the screens.
- Pallet, bricks and pipe lifted at 1280 x 720 on high: tines sit in the pockets and under the pipe, and the picture is clean.

## Physics under attack

- **Logs:** pushed squarely they stay ahead and roll 0.1 to 0.3 m after stopping. Believable. "Storm" failing earlier was my route planner refusing to brush past a loose log.
- **Carrying pipes and logs:** safe at 1.8 m/s with the tines tilted 8 degrees or more. At 2.5 m/s they fall off below about 16 degrees.
- **Swapping** tools loaded, moving, buried, overlapping and every frame: calm, soil balance within 7e-6 m3.
- **Breaking** under its own wheels, and ten minutes flat out: no rollover, nothing sank. One spot goes 0.44 to 0.48 m deep in rock, not the 0.3 m in the notes. The point never passes through fixed objects.
- **Jamming** tines under nine kinds of object at full throttle: pitches up to 58 degrees, and always came free by lever work and reversing. Loose things are only flung when crushed against the edge of the map, and the live build does that too.
- **Step time** with 24 loose things, on this computer: median up to 0.65 ms, 99% under 3.1 ms, worst 5.2 ms. A phone five times slower would see about 15 ms now and then, which can cost a frame.
- Milestone 1 attacks, undermining and scoring all pass, and so do all Milestone 1 browser scenarios.

## Not verified

- Frame rate, heat and battery on a real phone. Software WebGL says nothing about them. The phone test card is the way to find out.
- How it sounds to a person, iOS Safari, vibration, tilt steering, gamepad.
- Whole jobs by touch beyond the first one, and difficulty for a human. The bot reads exact positions.

## Running the tests

- `npm test`: unit tests, used by the deploy.
- `npm run e2e -- --build`: browser tests; `--only=first-job` picks some, `--shots=DIR` keeps the pictures, `--selftest` checks the harness.
- `node tests/e2e/sw.cjs --live=DIR --new=DIR --later=DIR`: updates and offline, from three built folders.
- `npx vitest run --config tests/pending/vitest.config.ts`: real physics, attacks, tools, scoring, all 23 jobs and a contract sample (many minutes). `JOB=main LOG=1` runs one job with its story. `SEED=3 N=8 TRADE=slab,pallets` picks contracts.
