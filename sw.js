// Service worker: makes Binario XVI installable and playable offline.
//
// The page, its code, the engine, the game folder, the atlas, the fonts and the icons are kept
// when the worker installs, and fetched from the network first afterwards, so a new deploy shows
// up on the next load (and the copy is used when offline); images and fonts are served from the
// cache. Only caches whose names start with this game's prefix are ever deleted. Other sites and
// non-GET requests are never touched. The Pages workflow stamps __BUILD__ with the commit; the
// Wavedash and itch.io builds have no service worker at all.

const BUILD = '__BUILD__';            // replaced with the commit id when deploying
const PREFIX = 'binario-xvi-';
const CACHE = `${PREFIX}${BUILD}`;
const ENGINE = ['index.js', 'engine.js', 'game.js', 'mapgen.js', 'fov.js', 'path.js', 'expr.js', 'script.js', 'glassbox.js', 'toml.js', 'params.js',
  'rng.js', 'fingerprint.js', 'i18n.js', 'meta.js', 'simulate.js', 'render.js', 'browser.js'].map((f) => `vendor/openrogue/src/${f}`);
const GAME = ['game.toml', 'params.toml', 'people.toml', 'things.toml', 'classes.toml', 'station.gbx', 'board.rog', 'body.rog', 'people.rog', 'endings.rog',
  'i18n/it.toml', 'i18n/en.toml', 'station/strada.toml', 'station/sottopasso.toml', 'station/kissride.toml', 'station/galleria.toml',
  'station/scale.toml', 'station/binari.toml', 'station/marconi.toml'].map((f) => `game/${f}`);
const ACHIEVEMENTS = ['preso', 'carrozza-8', 'ristretto-leggendario', 'mai-a-sinistra', 'sciopero', 'santo-pazienza', 'cambio-binario',
  'composizione-invertita', 'classe-pendolare', 'classe-turista', 'classe-studente', 'classe-manager', 'classe-nonna', 'taxi', 'volo',
  'ascensore', 'kiss-and-ride', 'piccione'].map((a) => `icons/achievements/${a}.png`);
const CORE = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'achievements.json',
  'js/main.js', 'js/board.js', 'js/sound.js', 'js/art.js', 'js/achievements.js', 'js/dirigente.js', 'js/install.js', 'js/wavedash.js',
  'art/atlas.png', 'art/atlas.json', 'fonts/pixelify-sans.woff2', 'fonts/vt323.woff2',
  'vendor/openachievements/openachievements.js', 'vendor/openachievements/openachievements.wasm',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  ...ENGINE, ...GAME, ...ACHIEVEMENTS,
];
const STATIC = /\.(png|woff2?|wasm)$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

const inScope = (url) => {
  const scope = new URL(self.registration.scope);
  return url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
};

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || !inScope(url)) return;
  event.respondWith(STATIC.test(url.pathname) ? cacheFirst(req) : networkFirst(req));
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  return hit || refresh(req);
}

async function networkFirst(req) {
  try {
    return await refresh(req);
  } catch (err) {
    const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    throw err;
  }
}

async function refresh(req) {
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}
