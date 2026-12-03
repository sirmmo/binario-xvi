# Store art and text

What Binario XVI's store pages use, on Wavedash and on itch.io. None of it is part of the game's
builds (`tools/wavedash.sh` and `tools/itch.sh` copy only the game's own folders).

| File | Size | What it shows |
|---|---|---|
| `cover.png` | 1920 × 1080 (16:9) | The cover: the title, its only words, over the high-speed platforms at night: a Saetta Rossa in with its doors open, a Saetta Argento across, and on the island the commuter, the tourist with her trolley, the nonna, a school trip, the inspector, the one standing on the left, pigeons, a bag on a bench, a legendary ristretto on the floor. |
| `itch-cover.png` | 630 × 500 | The same scene, closer. |
| `itch-banner.png` | 1920 × 600 (960 × 300 at 2×) | The page banner: the title over the platform. `itch-banner-960.png` is the same at 960 × 300. |
| `preview.webm` | 1280 × 720, 26 s, VP8, no sound | A journey played by the game's own bot on the seed `demo-1`: the title, the characters, the street and the old station, the underpass, the high-speed hall, announcements with their subtitles, the escalators, a platform change as the train comes in, the train arriving, the doors, the end. |
| `screenshot-1-title.png` | 1920 × 1080 | The title: the board scrolling the subtitle, the platform scene, the menu. |
| `screenshot-2-hall.png` | 1920 × 1080 | The high-speed hall: the Sala Club, the board, an announcement with its subtitle, the HUD (your train, coach, the app's true delay, patience and the body). |
| `screenshot-3-platform.png` | 1920 × 1080 | Platform 17: the train coming in, your coach's stop (sector H) glowing on the yellow line, "in arrivo al binario 17". |
| `screenshot-4-encounter.png` | 1920 × 1080 | A clipboard fundraiser: "Hai un minuto per i panda?", the moves (dodge works best, a glare does nothing), the nonna's bag. |
| `screenshot-5-phone.png` | 1920 × 1080 | Three phone screens (390 × 844 at 2×, touch): the title, the platforms as the train comes in, boarding. |
| `listing.md` | | The store text in Italian and English: title, tagline, short and long description, credits and licence, and the classification for each store. |

## Where each goes

**Wavedash** (Developer Portal, the game's page): cover art `cover.png`; preview video
`preview.webm` (16:9, its first ten seconds are the title, the characters and the street);
screenshots `screenshot-1-title.png` to `screenshot-5-phone.png`, in that order; description,
genre and tags from `listing.md`.

**itch.io** (Edit game): cover image `itch-cover.png`; banner (Edit theme → Banner image)
`itch-banner.png`; the five screenshots; the trailer only as a YouTube or Vimeo link, so
`preview.webm` would have to be uploaded there first; the long description and the credits; the
classification from `listing.md`; the HTML5 build pushed by `tools/itch.sh`
(`sirmmo/binario-xvi:html5`), marked "This file will be played in the browser"; embed options:
viewport 1280 × 720, "Fullscreen button" on, "Mobile friendly" on (portrait), "Automatically start
on page load" off.

## How they were made

From the game served locally, with Playwright (Chromium) in Docker,
`mcr.microsoft.com/playwright:v1.49.1-noble`:

```sh
python3 -m http.server 8770 --bind 127.0.0.1 &      # from the repository's root
docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble sh -c '
  npm i --no-save playwright@1.49.1 >/dev/null &&
  node tools/store/render-art.mjs http://127.0.0.1:8770/ store &&   # the covers and banners
  node tools/store/stills.mjs store &&                              # the five screenshots
  node tools/store/video.mjs store/preview.webm'                    # the preview
```

- The covers are drawn by `tools/store/art/scene.html` and `scene.js` from the game's own atlas and
  train painter (`js/art.js`), with the title in Pixelify Sans: nothing on them is text but the
  title (the trains carry no numbers there).
- The screenshots and the video drive the game through `window.__binario`, with the simulator's bot
  choosing the moves on the seeds `demo-0` and `demo-1`. `BASE` (environment) points them at another
  copy of the game.
