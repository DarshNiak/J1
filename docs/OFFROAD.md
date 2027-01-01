# Off-road game

The owner's words: "It have amazing physics so keep what we have now and convert entire game into snowrunner type game with offroading."

**What that means here**
- The physics style stays: real weight, real soil, real ruts. That is the selling point.
- The finished backhoe game is kept (commit a2aeea1, its own mode) and must keep working.
- The off-road game is a new mode on the same foundations. It becomes the main game once the owner is happy with it.
- The genre is the inspiration: slow heavy trucks against mud, water, hills and distance. Names, vehicles, maps, missions, text and looks are all our own. No real brands, and nothing copied from another game.

**The fun to protect:** reading the ground, choosing a line, getting stuck, and getting yourself out.

## Milestone 3: first valley (now)
Done when a player on a phone can:
1. Drive a light scout and a heavy 6x6 through one 640 m valley: asphalt, gravel, tracks, mud, hills, forest and a river.
2. Feel the difference: mud pulls wheels down and keeps ruts, deep water floats and stalls, low range, all-wheel drive and diff lock matter, tyres and weight matter.
3. Get stuck, and winch out from a tree, rock or the other truck.
4. Load cargo, strap it, lose it on a bad slope, and deliver it.
5. Uncover a fogged map from watchtowers, set a route, refuel, repair, swap trucks.
6. Finish a handful of missions that tell the start of a story, with progress saved, ruts included.
7. It runs on the phone budget in TEAM.md. The backhoe game still passes its tests.

## Later
- **M4:** the backhoe joins as a vehicle that digs out landslides and fills crossings; trailers; more trucks, tyres and upgrades; a second region with snow and ice.
- **M5:** bigger regions, weather that changes the ground, contracts, whatever the owner asks for after playing.

## Who owns what
| Folder | Owner |
|---|---|
| `src/offroad/contracts.ts`, `boot.ts`, `src/main.ts` | manager |
| `src/offroad/physics/`, `src/offroad/input/` | mechanics |
| `src/offroad/region.ts`, `src/offroad/game/` | career (level design, missions, UI) |
| `src/offroad/render/` | artist |
| `src/offroad/audio/` | sound |
| `src/offroad/vehicles.ts` | mechanics tunes numbers; tell the artist if dimensions change |

Open it with `#offroad` in the address. Tests get it as `window.__off`.
