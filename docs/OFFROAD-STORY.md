# Off-road game: story, valley and work

## Name: three candidates

1. **Hollin Valley**. The place is the game: you learn it, and it remembers your ruts. Ties in with Hollin Ferry in the backhoe game. My pick, in use now.
2. **Low Range**. Short, and every off-road driver knows what it means. Says "slow and strong".
3. **The Hard Way Over**. How everything crosses the river now. Funniest, longest.

The title lives in one place: `OFF_TITLE` in `src/offroad/game/story.ts`. I have not checked trademarks or app stores.

## Story

It is the winter after the tide in the backhoe game. The river took the valley bridge, so the sawmill, the high farm and the survey camp can only be reached the hard way. The county asked Nora Quill for a driver. She gave them you, and an old Pike. You end up as the valley's only bridge until the real one is built, with timber you carried.

On the radio: **Nora Quill** (now Quill Haulage), **Dev Rastogi** (fixes and recovers), **Tomasz Wilk** (runs the road depot), **Imani Osei** (surveys for the bridge), and two people from up here: **Kola Abara** at High Farm and **Greta Lund** at the sawmill.

## The valley (640 m, north is up)

| Way | Kind | What it is like |
|---|---|---|
| Valley Road | tarmac | Yard, depot, fuel. Safe, goes nowhere near the work |
| Mill Road | gravel | The direct way south, through the **Stone Ford** |
| Low Track | dirt | Shortest to the camp: two bogs, then the **Deep Ford** |
| East Road | gravel | Long, dry and safe over the **Causeway** |
| Back Road | dirt | Sawmill to camp, one bog, firm on the hill side |
| Larch Climb / The Nose | dirt | Up Larch Top: winding, or straight at it |
| Sump Cut | dirt | Short cut between Mill Road and Low Track, through the worst bog |
| Farm Lane / Meadow Line | dirt | To High Farm: round and firm, or quick and soft |
| Tower Track | dirt | First mud, first climb |

**Rules a player can learn:** birches stand on firm ground, dead trees stand in bog. Pale water is shallow. Every bog has a firm side, and big trees stand where a winch will want them. Every bog that lies across a track has a clear, firm way round it (`FIRM` in `region.ts`), never marked on the map.

**Stone Ford:** the road runs straight into water over a metre deep, which stalls a stock Pike. A gravel bar, 35 cm deep, starts to the right of the road (going south) and bends back to it.

## Work

| | Job | Teaches |
|---|---|---|
| 1 | First Gear | driving, fuel, the map |
| 2 | Look First | low range, scouting from a tower |
| 3 | The Sump | deep mud, the winch. You earn the Moose |
| 4 | Strapped Down | loading and carrying |
| 5 | Stone Ford | reading water |
| 6 | Winter Feed | choosing a route with a load |
| 7 | Larch Top | steep ground |
| 8 | The County Pike | rescuing another truck |
| 9 | Timber for the Bridge | everything, two trips |

After job 4 the board also has four **deliveries** at a time from a list of seven, paid by distance.

## Money and recovery

Start with $200. Fuel is $1.60 a litre. Each truck has its own tyres (road, all terrain, mud) and parts (snorkel, long winch, turbo kit, long range tank); parts for the Moose cost half as much again.

Nobody is ever stranded. Recovery to the nearest firm track is $30, a tow to the Yard $80, and with no money left it costs hours instead. If the truck is low, recovery brings just enough fuel to reach the pump or the Yard by road, at pump price (free when broke). A broke player still gets a fifth of a tank at the pump and a patch-up at the Yard. A lost load can be sent again.

## Saving

Keys `offroad-valley` (progress) and `offroad-valley-ground` (ruts and fallen trees), both apart from the backhoe save. If the phone is out of space the ruts go first; if progress still does not fit, the player is told once and the pause page says so.
