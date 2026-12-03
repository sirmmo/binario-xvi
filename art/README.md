# The art

`atlas.png` and `atlas.json` are the game's tile atlas, built by `tools/build-atlas.mjs` from two
sources. Nothing else of either source is in this repository.

## Omega Modern Graphics Pack, by finalbossblues

<https://finalbossblues.itch.io/omega-modern-graphics-pack> · <http://finalbossblues.com>

A bought pixel-art pack (16 px: modern characters, faces, tilesets, animals, icons; bought in a
Humble Bundle). Its terms, as its author states them on the pack's page: copies from a Humble
Bundle carry "the general license and there are no restrictions"; "there's no engine restrictions
on the license"; "the terms allow edits". The pack's own README names the author and his sites and
states no other terms. This game follows the rules kept for every bought pack: only the tiles and
sprites the game uses are cut from the pack, into this atlas, by a script that reads the pack from
a folder outside the repository; the pack itself, its original sheets and every unused part stay
out of the repository and out of the game's builds. Credit to finalbossblues is given here, in the
game's README and in the store listing.

The parts used (pack paths under `graphics/1x/`, in 16-pixel cells; `tools/build-atlas.mjs`, `CUTS`):

| In the game | From the pack |
|---|---|
| The commuter, the tourist, the student, the manager, the nonna | `chara/character1.png` #0 and #4, `character10.png` #2, `character3.png` #7, `character8.png` #0 (walking sheets, 3 frames × 4 directions) |
| Tourists, a school trip, the one on the left, the speakerphone caller, the fundraiser, the one asking for change, the bar queue, the inspector | `character13.png` #4, #5; `character2.png` #3, `character3.png` #1, `character9.png` #2, `character11.png` #0; `character5.png` #1; `character3.png` #6; `character6.png` #1; `character11.png` #1; `character4.png` #1, `character6.png` #3, `character7.png` #2, `character12.png` #4; `character10.png` #1 |
| Pigeons | `chara/animal2.png` #7 |
| Floors of the halls, the underpass, the high-speed hall, the Sala Club's carpet | `tileset/tileA5_inside.png` (1,2), (3,2), (2,2), (0,2), (5,0) |
| Walls, one style per level (autotile tops and faces) | `tileset/tileA4_walls.png` at (2,10), (8,10), (4,0), (0,5), (12,5), (0,10), (10,5) |
| A vending machine, a toilet, an armchair, a bin, a potted plant, a street lamp | `tileB_inside4.png` (11,3), `tileB_inside3.png` (0,8), `tileB_inside1.png` (11,7), `tileB_inside1.png` (0,12), `tileB_tech.png` (5,14), `tileB_town.png` (1,5) |
| The taxi | `chara/cars.png`, the white car, side view (432, 64, 48 × 32) |
| Items: coffee, cappuccino, the ristretto, brioche, water, sandwich, crescentina, tortellini, power bank, coins, ticket, season ticket, booking, map | `system/icons_1_16.png` (4,4), (5,4), (4,4), (8,4), (1,4), (2,3), (9,4), (11,3), (3,4), (6,6), (7,6), (8,6), (12,6), (10,6), (9,6) |

## The game's own pixel art

Drawn in code in `tools/art/station.mjs`, in the pack's style, for what a station needs and the
pack does not have: the departures board, the coach-position board, ticket machines (working and
broken), escalators (the walking lane, the standing lane, the way up), moving walkways, stairs (and
stairs closed for works), the platform floor and its yellow line, tracks, paving and asphalt, the
bar counter, the bakery and newsagent counters, benches, sockets (the one that works and the
others), a coffee machine, the information desk, the lift's button and doors, ticket gates, the
people mover, pillars, a clock, lights, signs for the way up and down, the Kiss & Ride ramp, the
Sala Club's door, a service door, glass, a bag on a seat, the free Wi-Fi totem, earbuds,
noise-cancelling headphones, an umbrella, the Sala Club pass, the app's notification. The trains
(the fictional Saetta Rossa, Saetta Argento and Freccia del Sud liveries), the platform numbers,
the sector letters and the departures board's 5 × 7 dot font are drawn in code at run time
(`js/art.js`, `js/board.js`). All of it is original work under the game's licence
(GPL-3.0-or-later), and copies no real railway's livery, board or lettering.

## Rebuilding

```sh
node tools/build-atlas.mjs [path to the pack's graphics/1x]   # or OMEGA_MODERN=...; default /srv/games/assets/humble/omegamoderngraphicspack/graphics/1x
node tools/build-icons.mjs                                    # icons/ and icons/achievements/, from the atlas
```
