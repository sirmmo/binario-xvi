// Builds the game's tile atlas, art/atlas.png and art/atlas.json, from two sources:
//
//   * the Omega Modern graphics pack by finalbossblues (bought; not in this repository): only the
//     parts listed in CUTS below are copied, from the pack's folder outside the repository
//     (OMEGA_MODERN, default /srv/games/assets/humble/omegamoderngraphicspack/graphics/1x);
//   * the game's own pixel art, drawn in code in tools/art/station.mjs.
//
//   node tools/build-atlas.mjs [pack folder]
//
// atlas.json maps each sprite's name to { x, y, w, h } in the atlas, and for characters to
// { x, y, w: 48, h: 128, frames: [3, 4] } (three walking frames for each of four directions:
// down, left, right, up), for wall styles to { top: {x, y}, face: {x, y} } (RPG Maker A4-style
// autotiles, composed by the renderer). Never commit the pack itself: only the atlas, which holds
// the parts the game uses and nothing else. art/README.md lists them.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { read, write, blank, blit } from './lib/png.mjs';
import { render as renderStation } from './art/station.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACK = process.argv[2] || process.env.OMEGA_MODERN || '/srv/games/assets/humble/omegamoderngraphicspack/graphics/1x';
if (!existsSync(PACK)) { console.error(`no Omega Modern pack at ${PACK} (set OMEGA_MODERN)`); process.exit(1); }

const T = 16;
const tile = (file, tx, ty, w = 1, h = 1) => ({ file, x: tx * T, y: ty * T, w: w * T, h: h * T });
const chara = (sheet, i) => ({ file: `chara/${sheet}.png`, x: (i % 4) * 48, y: Math.floor(i / 4) * 128, w: 48, h: 128, frames: [3, 4] });
const animal = (sheet, i) => ({ file: `chara/${sheet}.png`, x: (i % 4) * 48, y: Math.floor(i / 4) * 64, w: 48, h: 64, frames: [3, 4] });
const icon = (ix, iy) => tile('system/icons_1_16.png', ix, iy);
const wall = (tx, ty) => ({ wall: true, top: tile('tileset/tileA4_walls.png', tx, ty, 2, 3), face: tile('tileset/tileA4_walls.png', tx, ty + 3, 2, 2) });

/** The parts of the pack the game uses, by the name the game gives them. */
export const CUTS = {
  // People: the player's classes.
  pendolare: chara('character1', 0),
  turista_p: chara('character10', 2),
  studente: chara('character1', 4),
  manager: chara('character3', 7),
  nonna: chara('character8', 0),
  // The cast.
  turista: chara('character13', 4),
  turista_2: chara('character13', 5),
  gita: chara('character2', 3),
  gita_2: chara('character3', 1),
  gita_3: chara('character9', 2),
  gita_4: chara('character11', 0),
  sinistra: chara('character5', 1),
  vivavoce: chara('character3', 6),
  dialogatore: chara('character6', 1),
  spicci: chara('character11', 1),
  coda: chara('character4', 1),
  coda_2: chara('character6', 3),
  coda_3: chara('character7', 2),
  coda_4: chara('character12', 4),
  controllore: chara('character10', 1),
  piccione: animal('animal2', 7),
  // Floors.
  floor_hall: tile('tileset/tileA5_inside.png', 1, 2),
  floor_old: tile('tileset/tileA5_inside.png', 3, 2),
  floor_under: tile('tileset/tileA5_inside.png', 2, 2),
  floor_av: tile('tileset/tileA5_inside.png', 0, 2),
  carpet: tile('tileset/tileA5_inside.png', 5, 0),
  // Walls, one style per level (autotiles: top and face).
  'wall@strada': wall(2, 10),
  'wall@sottopasso': wall(8, 10),
  'wall@galleria': wall(4, 0),
  'wall@scale': wall(0, 5),
  'wall@binari': wall(12, 5),
  'wall@kissride': wall(0, 10),
  'wall@marconi': wall(10, 5),
  // Furniture.
  vending: tile('tileset/tileB_inside4.png', 11, 3, 1, 2),
  toilet: tile('tileset/tileB_inside3.png', 0, 8, 1, 2),
  sofa: tile('tileset/tileB_inside1.png', 11, 7, 1, 2),
  bin: tile('tileset/tileB_inside1.png', 0, 12),
  plant: tile('tileset/tileB_tech.png', 5, 14, 1, 2),
  lamp: tile('tileset/tileB_town.png', 1, 5, 1, 2),
  taxi: { file: 'chara/cars.png', x: 432, y: 64, w: 48, h: 32 },
  // Items.
  caffe: icon(4, 4),
  cappuccino: icon(5, 4),
  ristretto: icon(4, 4),
  brioche: icon(8, 4),
  acqua: icon(1, 4),
  panino: icon(2, 3),
  crescentina: icon(9, 4),
  tortellini: icon(11, 3),
  powerbank: icon(3, 4),
  moneta: icon(6, 6),
  monete: icon(7, 6),
  biglietto: icon(8, 6),
  abbonamento: icon(12, 6),
  prenotazione: icon(10, 6),
  cartina: icon(9, 6),
};

// ---------------------------------------------------------------------------------------------
// Packing: a shelf packer in rows, every sprite at its own place.

const parts = [];
const cache = new Map();
const src = (file) => { if (!cache.has(file)) cache.set(file, read(join(PACK, file))); return cache.get(file); };
for (const [name, c] of Object.entries(CUTS)) {
  if (c.wall) {
    parts.push({ name, sub: 'top', img: src(c.top.file), ...c.top });
    parts.push({ name, sub: 'face', img: src(c.face.file), ...c.face });
  } else parts.push({ name, img: src(c.file), ...c, sx: c.x, sy: c.y });
}
for (const [name, img] of Object.entries(renderStation())) parts.push({ name, img, x: 0, y: 0, w: img.width, h: img.height, own: true });
for (const p of parts) { p.sx = p.x; p.sy = p.y; }

const WIDTH = 512;
let x = 0; let y = 0; let rowH = 0;
const sorted = [...parts].sort((a, b) => b.h - a.h || b.w - a.w || (a.name < b.name ? -1 : 1));
for (const p of sorted) {
  if (x + p.w > WIDTH) { x = 0; y += rowH; rowH = 0; }
  p.ax = x; p.ay = y;
  x += p.w; rowH = Math.max(rowH, p.h);
}
const H = y + rowH;
const atlas = blank(WIDTH, H);
const json = {};
for (const p of parts) {
  blit(atlas, p.img, p.sx, p.sy, p.w, p.h, p.ax, p.ay);
  const at = { x: p.ax, y: p.ay, w: p.w, h: p.h };
  if (p.sub) { json[p.name] = json[p.name] || { wall: true }; json[p.name][p.sub] = at; continue; }
  if (p.frames) at.frames = p.frames;
  json[p.name] = at;
}
mkdirSync(join(ROOT, 'art'), { recursive: true });
write(join(ROOT, 'art/atlas.png'), atlas);
writeFileSync(join(ROOT, 'art/atlas.json'), `${JSON.stringify({ tile: T, width: WIDTH, height: H, sprites: json }, null, 0).replace(/},"/g, '},\n"')}\n`);
console.log(`art/atlas.png ${WIDTH}×${H}, ${Object.keys(json).length} sprites (${Object.keys(CUTS).length} cut from the pack, ${parts.filter((p) => p.own).length} drawn)`);
