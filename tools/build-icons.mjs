// Builds the app's icons (icons/*.png) and the achievements' icons (icons/achievements/*.png,
// 256 × 256) from the game's atlas (art/atlas.png): pixel art, scaled up by whole numbers. The
// app icon is the game's platform sign, "XVI" in yellow on blue; each achievement is a badge with
// one of the atlas's sprites.
//   node tools/build-icons.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { read, write, blank, blit, scale } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const atlas = read(join(ROOT, 'art/atlas.png'));
const A = JSON.parse(readFileSync(join(ROOT, 'art/atlas.json'), 'utf8')).sprites;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
function rect(img, x, y, w, h, col) {
  const c = hex(col);
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i >= 0 && j >= 0 && i < img.width && j < img.height) img.data.set(c, (j * img.width + i) * 4);
}
function disc(img, cx, cy, r, col) {
  const c = hex(col);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) img.data.set(c, (y * img.width + x) * 4);
}
const BIG = { X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'], V: ['10001', '10001', '10001', '10001', '01010', '01010', '00100'], I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'] };
function text(img, s, x, y, k, col) {
  for (const ch of s) {
    const g = BIG[ch];
    g.forEach((row, j) => [...row].forEach((b, i) => { if (b === '1') rect(img, x + i * k, y + j * k, k, k, col); }));
    x += 6 * k;
  }
}

/** The platform sign: a blue plate, white edge, XVI. `n` art pixels square. */
function sign(n, pad = 0) {
  const img = blank(n, n);
  rect(img, 0, 0, n, n, '#0b0d1a');
  const p = pad;
  rect(img, p, p, n - 2 * p, n - 2 * p, '#f0ebe0');
  rect(img, p + 2, p + 2, n - 2 * p - 4, n - 2 * p - 4, '#1f3f9a');
  const k = Math.max(1, Math.floor((n - 2 * p - 10) / 18));
  const tw = 17 * k; const th = 7 * k;
  text(img, 'XVI', Math.round((n - tw) / 2), Math.round((n - th) / 2) - k, k, '#ffcd3a');
  // A thin red stripe and a yellow bolt under the letters: the platform's train.
  rect(img, p + 4, Math.round((n + th) / 2) + k, n - 2 * p - 8, Math.max(1, k), '#c22a36');
  return img;
}

mkdirSync(join(ROOT, 'icons/achievements'), { recursive: true });
write(join(ROOT, 'icons/icon-192.png'), scale(sign(64), 3));
write(join(ROOT, 'icons/icon-512.png'), scale(sign(64), 8));
write(join(ROOT, 'icons/maskable-512.png'), scale(sign(64, 8), 8));
write(join(ROOT, 'icons/apple-touch-icon.png'), scale(sign(60), 3));
write(join(ROOT, 'icons/favicon-32.png'), sign(32));

// Achievements: a badge, a ring of its colour, the sprite in the middle.
const BADGES = {
  PRESO: ['board', '#ffcd3a'], CARROZZA_8: ['coach_board', '#41a6f6'], RISTRETTO_LEGGENDARIO: ['ristretto', '#ff9a2a'],
  MAI_A_SINISTRA: ['esc_down', '#38b764'], SCIOPERO: ['stairs_closed', '#e04050'], SANTO_PAZIENZA: ['clock', '#ffe9a8'],
  CAMBIO_BINARIO: ['way_down', '#73eff7'], COMPOSIZIONE_INVERTITA: ['tapis_e', '#a7f070'],
  CLASSE_PENDOLARE: ['pendolare', '#ffcd3a'], CLASSE_TURISTA: ['turista_p', '#ff9a2a'], CLASSE_STUDENTE: ['studente', '#41a6f6'],
  CLASSE_MANAGER: ['manager', '#94b0c2'], CLASSE_NONNA: ['nonna', '#e04050'],
  TAXI: ['taxi', '#f4f4f4'], VOLO: ['people_mover', '#73eff7'], ASCENSORE: ['lift_button', '#c2c3c7'], KISS_AND_RIDE: ['ramp', '#5d275d'],
  PICCIONE: ['piccione', '#94b0c2'],
};
for (const [id, [name, ring]] of Object.entries(BADGES)) {
  const img = blank(32, 32);
  disc(img, 16, 16, 15.5, '#1a1c2c');
  disc(img, 16, 16, 14.5, ring);
  disc(img, 16, 16, 12.5, '#161b38');
  const sp = A[name];
  const [fc, fr] = sp.frames || [1, 1];
  const fw = sp.w / fc; const fh = sp.h / fr;
  const crop = Math.min(fh, 24); const w = Math.min(fw, 24);
  blit(img, atlas, sp.x + (fc === 3 ? fw : 0) + Math.floor((fw - w) / 2), sp.y + (fh > 24 ? 0 : 0), w, crop, Math.round(16 - w / 2), Math.round(16 - crop / 2));
  write(join(ROOT, `icons/achievements/${id.toLowerCase().replace(/_/g, '-')}.png`), scale(img, 8));
}
console.log(`icons: 5 app icons, ${Object.keys(BADGES).length} achievements`);
