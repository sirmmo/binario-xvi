# Binario XVI

*Si avvisano i signori passeggeri che il treno alta velocità per Venezia S. Lucia ha 25 minuti di ritardo.*

A roguelike set in the high-speed station of Bologna Centrale. You arrive from the street with a
ticket; your train is late, and then later, and later still: **the delay is the depth of the
dungeon**. Get from the square to the right platform, twenty-three metres down, to where your
coach stops, when the doors open, and board before they close. Turn-based; every action is about
ten seconds of station time. Permadeath, of a sort: run out of patience and you take a taxi home;
miss the train and you have missed it.

Play: https://ingmmo.com/binario-xvi/ · Italian by default, English selectable. Desktop
(keyboard and mouse) and phone (touch). Installable, and playable offline.

Built on [OpenRogue](https://github.com/sirmmo/openrogue), an engine made for it.

## How to play

- **The board lies, and catches up late.** A delay grows by 10, 15 or 20 minutes at a time, "ritardo
  in aumento"; the board and the announcer learn of it a few minutes after it happens. Platforms
  change ("anziché dal binario 16, partirà dal binario 19"), sometimes as the train is coming in.
  The announcer speaks Italian, with the browser's own voice (switch it off in the menu), and a
  subtitle (in English, when you play in English).
- **Your phone knows the true delay first**, if it has battery; the free Wi-Fi's captive portal
  makes it useless; a notification from the app (an item) or the information desk tells you anyway.
- **Where does your coach stop?** The "posizione carrozze" boards on the platforms say: sector A to
  H along the platform. Often at the far end. Some trains come in reversed composition.
- **Patience is your life.** It drains as you wait and every time the delay is announced; crowds,
  speakerphones and school trips cost more. Coffee helps (too much does not; and then the crash),
  food helps, a free bench helps a little, the Sala Club helps a lot. Hunger and your bladder get
  worse with time: the toilets cost one euro, so keep a coin.
- **Nobody gets hurt.** Your moves: *Permesso!* (also what bumping into someone does), *dodge*,
  *sigh*, *glare*, *ask for information*, and your *headphones* (some people cannot reach you; but
  you will not hear the announcements).
- **Keys:** arrows, WASD or hjklyun to move; space to wait, Z to wait until something happens; E to
  use what is here (a bar, a socket, a bench, a board); G to pick up; P, X, S, O, I for the moves;
  H the headphones; B the board; Tab the bag; M the menu. **Mouse and touch:** click or tap a cell
  to walk there, a neighbour to step or meet them (a menu of moves), yourself for what is here.

### The characters

| | |
|---|---|
| **The commuter** (from the start) | Knows every shortcut (service doors open) and every level by heart. Season ticket, earbuds, €3.20, and very little patience. |
| **The tourist** (60 loyalty points) | A big trolley (slow on escalators), more patience, €26, a booking to print at a ticket machine that works. Gets lost: steps go astray, the map fades. |
| **The out-of-town student** (150) | Forty cents, a phone at 24%, mum's tortellini. Fundraisers leave him alone; asking around sometimes brings a coffee. |
| **The manager on a call** (300) | €60 and a Sala Club pass, immune to speakerphones, but on a call that drains the laptop: without a socket he goes offline, and that costs. |
| **The nonna** (500) | Many bags, crescentine, slow and steady, an old phone; she knows everyone, so asking works four times as well. |

### The station, and who is in it

The levels: the square and the historic station (the board, the ticket machines, the bar at
platform 1, its pigeons), the underpass with its moving walkways, the high-speed hall fifteen
metres down (a bar, a bakery, a newsagent, the toilets, the Sala Club, the one socket that works),
the escalators to the platforms, and platforms 16-19 at minus twenty-three metres. Secrets: the
lift that is always out of service (once in a while it works), the Kiss & Ride, the passage to the
people mover for the airport.

The cast: tourists with trolleys, a school trip (a swarm), pigeons (they take sandwiches), the one
standing on the left of the escalator, the speakerphone caller, the bag on the only free seat, the
clipboard fundraiser, someone asking for change, the broken ticket machine, the free Wi-Fi's
captive portal, the bar queue, the ticket inspector (who fines you without a ticket, and, if you
ask nicely, tells you where your coach stops). And, rarely, **the strike**: the train is
cancelled; survive until the replacement, or go home with dignity.

Loot, with rarity colours (common white, magic blue, rare yellow, legendary orange): coffee, a
cappuccino, the legendary *ristretto*, a brioche, a mortadella sandwich, a crescentina, tortellini
in a box, water, a power bank, earbuds and noise-cancelling headphones, an umbrella (it rains
outside), coins, a Sala Club pass, the app's "true delay" notification, a map.

**The Carta Fedeltà** (loyalty card): every journey earns points (more for catching the train, and
some for every minute spent in the station); points unlock the other characters, and buy perks for
the card's two slots (a paid-forward coffee, a power bank, spare coins, a deep breath, a packed
lunch, the premium app). Kept in the browser.

**Achievements** (18, four of them secret) are listed in `achievements.json`, kept and reported by
[openachievements](https://ingmmo.com/openachievements/) (`vendor/openachievements/`): saved in
the browser, and sent to Wavedash when the game runs there. `js/achievements.js` decides what a
journey earns, from the run's state after each of the player's own commands, so replays, the
simulator and the tests earn nothing. *Caught it*, *Coach 8*, *Ristretto leggendario*, *Never left
the left*, *Sciopero survivor*, *Saint of patience*, *Cambio binario*, *Reversed composition*, one
per character, *Taxi!*, and the secret ones.

## The station: research

Binario XVI is a stylised station, not a map. Its levels follow what the real one has:

- The high-speed station ("Bologna Centrale AV", opened 9 June 2013, by Arata Isozaki and Andrea
  Maffei) is a cavern about 640 m long, 56 m wide and 23 m deep under the forecourt and the
  northern tracks, on **three levels**: the **Kiss & Ride** at −7 m (an underground road for taxis,
  cars dropping people off and services), the **hall** at −15 m (ticket machines, information,
  toilets, a café, a newsagent's and other shops), and the **platforms at −23 m**: four tracks, 16
  to 19, on two island platforms, 16-17 (mostly northbound: Milan, Turin, Venice) and 18-19 (mostly
  southbound: Florence, Rome, Naples).
- From the historic station's main hall (Piazza delle Medaglie d'Oro; the old platforms 1 to 11
  and the dead-end ones east and west) you go down into the **pedestrian underpasses** under the
  tracks (with moving walkways and lifts), to the far side, then down escalators or lifts past the
  drop-off level to the high-speed hall, then down again to the platforms: about ten minutes'
  walk. There are other entrances (Via de' Carracci, Ponte Matteotti).
- The **Marconi Express**, a people mover to the airport (about 7 minutes), has its terminal in
  the station complex, on the north side.

In the game: the street and the historic station (level 0), the underpass (−5 m) with moving
walkways and stairs up to platforms closed for works, the secret Kiss & Ride (−7 m) from the taxi
lane, the high-speed hall (−15 m), a mezzanine of escalators (−19 m) with a bank at each end of
each island, and the platforms (−23 m), each island a cap at either end with a coach-position board
and one segment per coach. Lengths and depths are squeezed to make a game of them.

Sources: [Bologna Centrale railway station (Wikipedia)](https://en.wikipedia.org/wiki/Bologna_Centrale_railway_station);
[RFI, Bologna Centrale AV](https://www.rfi.it/it/stazioni/pagine-stazioni/nodi-intermodali-e-poli-di-attrazione/architetture/bologna-centrale-av.html);
[FS Italiane, Bologna Central HS station](https://www.fsitaliane.it/en/innovation/transport-technology/main-hs-stations/bologna-central-hs-station.html);
[Seat61, Bologna Centrale](https://www.seat61.com/stations/bologna-centrale.htm);
[Wikivoyage, Stazione di Bologna Centrale](https://it.wikivoyage.org/wiki/Stazione_di_Bologna_Centrale);
[Comune di Bologna, Nuova stazione AV di Bologna (2013)](https://archivio-notizie.comune.bologna.it/wp-content/uploads/2013/06/NUOVA-STAZIONE-AV-DI-BOLOGNA.pdf);
[RFI, the north-south road and the Kiss & Ride access (2021)](https://www.rfi.it/it/news-e-media/comunicati-stampa-e-news/2021/6/15/rfi---bologna--nuovo-asse-nord-sud--aperto-il-tunnel-stradale-fr.html);
[Marconi Express (Wikipedia)](https://en.wikipedia.org/wiki/Marconi_Express).

### The station master's code

[Dirigente Movimento](https://ingmmo.com/dirigente-movimento/), the signal-box game by the same
author, ends every shift at Bologna Centrale with a short code (`XVI-` and ten characters): the
delays its high-speed trains left with, one per destination (Venezia, Milano, Torino, Roma,
Napoli, Firenze). Enter it from the title menu, **Codice del dirigente**, and the next journey's
board starts from those delays: every train on it is as late as the station master left it.
Only the base delays change: your train is still always late (if the code says it left on
time, the first slip comes as ever), never early, and the delay only grows. The run keeps the
code, its save carries it, and it replays the same (`js/dirigente.js`, `tests/dirigente.test.mjs`).

## The game folder

The rules are all in `game/`, on the OpenRogue engine (vendored in `vendor/openrogue/` by
`tools/vendor-openrogue.sh`; Binario XVI changes nothing there):

| | |
|---|---|
| `game.toml` | stats, tiles, GlassBox maps, the board and its trains (fictional: Saetta Rossa, Saetta Argento, Freccia del Sud), phases, endings, the bot's rules |
| `params.toml` | every number: delays, lags, chances, drifts |
| `people.toml` | the player's moves and the cast |
| `things.toml` | items, loot tables, statuses, fixtures (bars, sockets, benches, toilets, boards...) |
| `classes.toml` | the characters and the loyalty card's perks |
| `station/*.toml` | the levels and their modules, drawn in text |
| `station.gbx` | GlassBox: each module is a place; bars, halls and platforms emit the Crowd (slower walking, more people, less patience) and Crumbs (pigeons) |
| `board.rog`, `body.rog`, `people.rog`, `endings.rog` | the events: the delay and the board, the body, who turns up, how a journey ends |
| `i18n/it.toml`, `i18n/en.toml` | every text; the announcements always in Italian |

## Develop

Node 22; no build step for the game. Run Node in Docker on a machine with an older one:
`docker run --rm -u $(id -u):$(id -g) -v $PWD:/w -w /w node:22-slim npm test`.

```sh
npm test                                       # rules, station, cast, items, classes, replays, achievements, builds
npm run check                                  # the game folder loads and generates
node vendor/openrogue/tools/simulate.mjs game --runs 200 [--class pendolare] [--set slip_chance=0.4]
sh tools/vendor-openrogue.sh ../openrogue      # copy the engine in again
node tools/build-atlas.mjs [pack folder]       # art/atlas.png from the Omega Modern pack and tools/art/station.mjs
node tools/build-icons.mjs                     # icons/ from the atlas
sh tools/assemble.sh <folder>                  # a build: what the site, Wavedash and itch.io get
WAVEDASH_DRY_RUN=1 sh tools/wavedash.sh        # check the build (files, size, links); upload with the CLI
ITCH_DRY_RUN=1 sh tools/itch.sh                # the same, for itch.io with butler
```

`?seed=<anything>&play` starts a journey on that seed; the menu downloads a journey (its seed and
commands), which replays exactly to the same fingerprint. `window.__binario` lets tests and the
store's scripts drive the game.

The simulator plays the bot (the `[[bot]]` rules in `game.toml`, which knows the station but only
what the player could know of the board) many times per character; `docs/` of OpenRogue has the
latest numbers. The site is deployed to GitHub Pages by `.github/workflows/pages.yml` (tests, then
`tools/assemble.sh`, then `sw.js` stamped with the commit); Wavedash and itch.io builds are uploaded
by hand from the Actions tab (`wavedash.yml`, `itch.yml`), without the service worker.

## Credits and licences

- **Art:** the [Omega Modern Graphics Pack](https://finalbossblues.itch.io/omega-modern-graphics-pack)
  by **finalbossblues** (characters, floors, walls, some furniture, item icons), only the parts the
  game uses, cut into `art/atlas.png` (see `art/README.md`); everything station-specific (boards,
  escalators, tracks, trains, ticket machines, the bar...) is the game's own pixel art, drawn in
  code (`tools/art/station.mjs`, `js/art.js`, `js/board.js`).
- **Engine:** [OpenRogue](https://github.com/sirmmo/openrogue) (GPL-3.0-or-later), with
  [GlassBox](https://crates.io/crates/glassbox) ported to JavaScript.
- **Achievements:** [openachievements](https://github.com/sirmmo/openachievements) (MIT).
- **Fonts:** [Pixelify Sans](https://github.com/eifetx/Pixelify-Sans) and
  [VT323](https://fonts.google.com/specimen/VT323), SIL Open Font License (`fonts/`).
- **Sounds:** made in the browser (WebAudio): the chime is the game's own. The announcer is your
  browser's speech synthesis.

The code (and the game's own art) is GPL-3.0-or-later (see `LICENSE`), like the other games on
these engines. The bought pack's parts in the atlas are used under the pack's licence and are not
covered by the GPL.

**A parody, with affection.** Binario XVI is not affiliated with, endorsed by or connected to any
railway company, station operator or train brand; its trains, numbers and liveries are made up.
Bologna Centrale is a real place, drawn here with love and a lot of waiting.
