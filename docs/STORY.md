# Story and career

## Name: three candidates

1. **Good Ground**. What every digger hopes for and what Nora calls an honest day. Warm, short, works for a series. My pick.
2. **Old Biscuit**. The name of the machine. Odd enough to remember, and the game is really about her.
3. **Backhoe Simulator**. Says exactly what it is and matches what people search for. Plainest, least ownable. In use as the working title.

The title lives in one place: `TITLE` in `src/career/story.ts`. The title screen draws it in its own lettering, so any name works. I have not checked trademarks or app stores.

## The story in a paragraph

Nora Quill dug half the drains in the valley. Her hip has finished with her, and her twenty-nine-year-old backhoe, Old Biscuit, nearly has too. She hands you the keys and keeps the radio. You start with one machine, a yard lease due in autumn, and a rival, Grant Pell, who wants to buy the yard and scrap the machine. You end up as the first number the county calls. Nora calls you "kid" until the last job, when she calls you "boss".

## Who is on the radio

| Who | What they are like |
|---|---|
| **Nora Quill**, Quill Groundworks | Dry, patient, teaches by understatement. She does the paperwork and regrets it. |
| **Tomasz Wilk**, tipper driver | Flask, crossword, new paint job. Your first believer outside the yard. |
| **Imani Osei**, county engineer | Checks everything with a stick. Wins you the big work by writing down that you did it right. |
| **Dev Rastogi**, mechanic | Fixes what you break. Owes Nora a favour, so a broke player is never stuck. |
| **Grant Pell**, Pell Civil | Polite, bigger, in a hurry. Not a villain: he shows up on the last night with lights and eleven men. |

Clients speak for themselves, one or two lines each. Radio lines are one or two sentences, never block play, and teach something or are funny, ideally both.

## Six chapters, twenty-three jobs

| | Chapter | Place | What happens | Jobs |
|---|---|---|---|---|
| 1 | Old Biscuit | Hollin Ferry, village | You earn the keys, then the first invoice. | Round the Yard, Mud on the Lane, Mrs Abara's Drain |
| 2 | Wet Ground | Abara Farm | Mrs Abara's brother has a wetter problem. Pell arrives with a surveyor. | The Long Ditch, Six Tonnes of Stone, After the Gale, Feed Day |
| 3 | What Lies Under | Larch Close, suburb | Imani tests you on depth and live cables. | Two Footings, Mind the Cable, The Septic Pit, The Old Patio |
| 4 | Stone | Gannet Quarry | Hard money by the tonne. Nora pays off the lease. Pell wins Route 9. | By the Tonne, The Haul Road, Dewatering, The Hard Rib |
| 5 | Night Shift | Route 9, highway | Pell hits a main and walks off. You put the road back and get the contract. | Burst Main, Pipe in the Ground, Put It Back, Night Delivery |
| 6 | The Cut | Saltmere, coast | Surge tide. The road falls, the lagoon rises on the school. Everyone turns up. | Blocks for the Wall, The Only Road Out, The Cut, then Low Tide as the epilogue |

Each job adds one skill: drive, loader, stabilisers and trench, moving along a trench, truck loading, pushing, exact depth, working round a cable, deep pits, fast loading, slopes, mud, the clock, pipe laying, grading, heavy placing, then all of it under pressure.

## The breaker and the forks

The breaker ($1,600) takes the place of the digging bucket, the pallet forks ($1,100) the place of the loader bucket. An owned tool is swapped in the garage, or from the pause menu on any site when the machine is standing still.

| Job id | Chapter | Tool | How you get it | What it teaches |
|---|---|---|---|---|
| `feed` Feed Day | 2 | forks | lent by Dev | tines flat, all the way in, tip back, carry low |
| `patio` The Old Patio | 3 | breaker | lent by Dev | point upright, press, then hammer, move along; then scoop the rubble |
| `rib` The Hard Rib | 4 | breaker, then digging bucket | hire $120 or own | breaking wider than the bucket, changing tools on site |
| `pipes` Night Delivery | 5 | forks | hire $80 or own | three-metre loads between barriers |
| `slipway` Low Tide | 6 | both | hire or own | both tools on one job |

- A lent or hired tool arrives on the machine. Hire comes off the invoice, never up front, so an empty purse can take any job.
- The other eighteen jobs need neither tool.
- The wrong tool is named on the job sheet, with a button to change it, and again on site.

## The contract board

Opens with chapter 3, beside the garage on the map. Four contracts at a time, new every calendar day. Finish one and another goes up. They are made on the device from the date, so the same day gives the same board.

- **Work:** trenches, footings, pits, sumps, loading, clearing, grading, logs, blocks, slips, old slabs (breaker) and pallets (forks). About fifty short story lines over all six places, with weather and hours to match.
- **Level** follows reputation and is fixed for the day. Each board has one easier, two at the player's level and one harder. Harder means deeper, longer or heavier, and a better rate.
- **Reputation** is 2 a star, against 10 for new stars in the career.
- **Every contract is checked before it is shown:** depth within reach, room to stand, room for the spoil, a drivable way there, enough soil in the heap, nothing in the dig, a fair time.

## Phone test

In Settings from the title screen. Half a minute of scripted driving, digging and camera turning on a wet evening site, then one card to screenshot: a verdict, frame rates, physics and picture times, detail, resolution, draw calls, screen, browser and system. Nothing is sent anywhere, and the save and settings are not touched.

**Free dig** is six sandbox sites, one per place, with heaps, a truck and things to knock over. Always open.

## How the career works

- **Five stars a job**, one each: finished, accuracy, time, care, fuel. The results page says what each one needed.
- **Levelling jobs** do not end the moment they pass. A "Sign it off" button appears, so you can take the pay or keep tidying for the accuracy star.
- **Pay** is the fee, plus 8% per extra star, plus a bonus for your reputation, minus diesel and damage. Finished work never pays less than 30% of the fee. Repeat jobs pay 45%.
- **Reputation** comes from new stars. Five levels, Unknown to First call, worth up to 20% more pay.
- **Tickets** open chapters 3 to 6 and cost $250 to $900.
- **Two finished jobs in a chapter open the next one**, so no single job ends a career, and adding jobs never locks anyone out.
- **The garage** sells engine, pump and pressure upgrades, buckets, tyres and paint. A neglected machine loses at most 18% of its power. Dev patches her to 60% for nothing if you cannot pay.
- **Failing** (a cable strike, the clock) costs time, never money.
