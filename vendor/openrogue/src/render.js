// A renderer for tile atlases on a canvas, for the browser: the player's level, what they see and
// remember, fixtures, items and actors, lit by the level's ambient light and its fixtures' lamps,
// at an integer scale with crisp pixels. A game supplies its atlas (an image and the JSON written
// by its atlas builder) and may draw its own layers (`hooks.under`, `hooks.over`, `hooks.cell`).
//
// The atlas JSON: { tile: 16, sprites: { name: { x, y, w, h, frames?: [cols, rows] } } }. A sprite
// taller than a tile stands on its cell (its top over the cell above). `frames` are walking
// frames: `cols` per direction, one row per direction (down, left, right, up). A wall style is
// { wall: true, top: {x, y, w: 32, h: 48}, face: {x, y, w: 32, h: 32} }: RPG Maker A4-style
// autotiles, composed here from 8-pixel quarters. `name@level` overrides `name` on that level;
// `name_2`, `name_3`... are variants, chosen per actor.
import { lightMap } from './fov.js';

const DIR_ROW = [3, 2, 0, 1];   // engine dir (0 up, 1 right, 2 down, 3 left) -> sheet row

export function createRenderer(canvas, atlasImage, atlas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const T = atlas.tile || 16;
  const S = atlas.sprites;
  const hooks = opts.hooks || {};
  let lightCache = null;
  const variants = new Map();

  function sprite(name, level) {
    return (level && S[`${name}@${level}`]) || S[name] || null;
  }
  function variantOf(name, uid) {
    if (!variants.has(name)) {
      const v = [name];
      for (let i = 2; S[`${name}_${i}`]; i++) v.push(`${name}_${i}`);
      variants.set(name, v);
    }
    const v = variants.get(name);
    return v[uid % v.length];
  }

  function blit(sp, sx, sy, sw, sh, dx, dy, scale, dw = sw, dh = sh) {
    ctx.drawImage(atlasImage, sp.x + sx, sp.y + sy, sw, sh, Math.round(dx), Math.round(dy), dw * scale, dh * scale);
  }

  /** A wall cell, composed from quarters: its face where the cell below is open, else its top. */
  function drawWall(sp, isWall, isFace, x, y, dx, dy, scale) {
    const q = T / 2;
    if (isFace(x, y)) {
      const w = isFace(x - 1, y); const e = isFace(x + 1, y);
      const f = sp.face;
      const parts = [[w ? 1 : 0, 0, 0, 0], [e ? 2 : 3, 0, 1, 0], [w ? 1 : 0, 3, 0, 1], [e ? 2 : 3, 3, 1, 1]];
      for (const [qx, qy, ox, oy] of parts) blit(f, qx * q, qy * q, q, q, dx + ox * q * scale, dy + oy * q * scale, scale);
      return;
    }
    const same = (cx, cy) => isWall(cx, cy) && !isFace(cx, cy);
    const n = same(x, y - 1); const s = same(x, y + 1); const w = same(x - 1, y); const e = same(x + 1, y);
    const top = sp.top;
    const pick = (vert, hor, diag, corner) => {
      // corner: [outer, vertEdge, horEdge, centre, inner] as quarter coordinates
      if (!vert && !hor) return corner[0];
      if (vert && !hor) return corner[1];
      if (!vert && hor) return corner[2];
      return diag ? corner[3] : corner[4];
    };
    const tl = pick(n, w, same(x - 1, y - 1), [[0, 2], [0, 4], [2, 2], [2, 4], [2, 0]]);
    const tr = pick(n, e, same(x + 1, y - 1), [[3, 2], [3, 4], [1, 2], [1, 4], [3, 0]]);
    const bl = pick(s, w, same(x - 1, y + 1), [[0, 5], [0, 3], [2, 5], [2, 3], [2, 1]]);
    const br = pick(s, e, same(x + 1, y + 1), [[3, 5], [3, 3], [1, 5], [1, 3], [3, 1]]);
    blit(top, tl[0] * q, tl[1] * q, q, q, dx, dy, scale);
    blit(top, tr[0] * q, tr[1] * q, q, q, dx + q * scale, dy, scale);
    blit(top, bl[0] * q, bl[1] * q, q, q, dx, dy + q * scale, scale);
    blit(top, br[0] * q, br[1] * q, q, q, dx + q * scale, dy + q * scale, scale);
  }

  function lightsFor(G, L, levelDef) {
    if (lightCache && lightCache.L === L) return lightCache;
    const sources = [];
    for (const [k, f] of Object.entries(L.fix)) {
      const def = G.index.fixtures.get(f.id);
      if (!def.light) continue;
      sources.push({ x: Number(k) % L.w, y: Math.floor(Number(k) / L.w), radius: def.light.radius || 3, color: def.light.color || [1, 1, 1], strength: def.light.strength ?? 0.45 });
    }
    for (let k = 0; k < L.tiles.length; k++) {
      const t = G.tiles[L.tiles[k]];
      if (t.light) sources.push({ x: k % L.w, y: Math.floor(k / L.w), radius: t.light.radius || 2, color: t.light.color || [1, 1, 1], strength: t.light.strength ?? 0.3 });
    }
    const opaque = (x, y) => !G.tiles[L.tiles[y * L.w + x]].see;
    lightCache = { L, ...lightMap(L.w, L.h, levelDef.ambient ?? 1, sources, opaque) };
    return lightCache;
  }

  /**
   * Draws a view (engine.view(st)) of game G. Returns the camera { x0, y0, scale, cols, rows },
   * for turning pointer positions into cells.
   */
  function draw(G, view, o = {}) {
    const dpr = o.dpr || window.devicePixelRatio || 1;
    const cw = canvas.clientWidth; const ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    }
    ctx.imageSmoothingEnabled = false;
    const L = view.level; const def = view.levelDef; const p = view.player;
    const lvlId = L.id;
    // The scale: the largest integer that shows at least `minCols` columns (and `minRows` rows).
    const minCols = o.minCols || 15; const minRows = o.minRows || 11;
    const scale = Math.max(1, Math.min(Math.floor(canvas.width / (minCols * T)), Math.floor(canvas.height / (minRows * T))));
    const cols = Math.ceil(canvas.width / (T * scale)) + 1; const rows = Math.ceil(canvas.height / (T * scale)) + 1;
    const span = T * scale;
    // The camera centres the player, clamped to the level (or centred when the level is small).
    const fx = o.focus ? o.focus[0] : p.x; const fy = o.focus ? o.focus[1] : p.y;
    let cx = (fx + 0.5) * span - canvas.width / 2; let cy = (fy + 0.5) * span - canvas.height / 2;
    const maxX = L.w * span - canvas.width; const maxY = L.h * span - canvas.height;
    cx = maxX < 0 ? maxX / 2 : Math.max(0, Math.min(cx, maxX));
    cy = maxY < 0 ? maxY / 2 : Math.max(0, Math.min(cy, maxY));
    cx = Math.round(cx); cy = Math.round(cy);
    const x0 = Math.floor(cx / span); const y0 = Math.floor(cy / span);
    const cam = { cx, cy, x0, y0, scale, span, cols, rows, T };
    const sx = (x) => x * span - cx; const sy = (y) => y * span - cy;

    ctx.fillStyle = o.background || '#0b0b12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const vis = view.visible;
    const seen = (x, y) => x >= 0 && y >= 0 && x < L.w && y < L.h && L.seen[y * L.w + x];
    const tileAt = (x, y) => (x < 0 || y < 0 || x >= L.w || y >= L.h ? null : G.tiles[L.tiles[y * L.w + x]]);
    const isWall = (x, y) => { const t = tileAt(x, y); return !t || (t.autotile && t.autotile === 'wall'); };
    const isFace = (x, y) => isWall(x, y) && !isWall(x, y + 1) && y + 1 < L.h;

    // Tiles.
    for (let y = y0; y < y0 + rows; y++) {
      for (let x = x0; x < x0 + cols; x++) {
        if (!seen(x, y)) continue;
        const t = tileAt(x, y);
        const dx = sx(x); const dy = sy(y);
        if (t.autotile) {
          const sp = sprite(t.sprite, lvlId);
          if (sp && sp.wall) drawWall(sp, isWall, isFace, x, y, dx, dy, scale);
          else { ctx.fillStyle = '#222'; ctx.fillRect(dx, dy, span, span); }
          continue;
        }
        const floorUnder = hooks.floor ? hooks.floor(t, x, y, L) : null;
        if (floorUnder) { const fs = sprite(floorUnder, lvlId); if (fs) blit(fs, 0, 0, fs.w, fs.h, dx, dy, scale); }
        const sp = sprite(t.sprite, lvlId);
        if (sp) blit(sp, 0, 0, Math.min(sp.w, T), Math.min(sp.h, T), dx, dy, scale);
        else { ctx.fillStyle = t.color || '#555'; ctx.fillRect(dx, dy, span, span); }
        if (hooks.cell) hooks.cell(ctx, { x, y, dx, dy, t, L, cam, view });
      }
    }
    if (hooks.under) hooks.under(ctx, { G, view, cam, sx, sy, sprite: (n) => sprite(n, lvlId), blit });

    // Things that stand: fixtures, items, actors, the player, drawn from the top row down.
    const things = [];
    for (const [k, f] of Object.entries(L.fix)) {
      const x = Number(k) % L.w; const y = Math.floor(Number(k) / L.w);
      if (x < x0 - 1 || x > x0 + cols || y < y0 - 1 || y > y0 + rows + 1 || !seen(x, y)) continue;
      const fd = G.index.fixtures.get(f.id);
      things.push({ y, z: 0, draw: () => {
        const sp = sprite(fd.sprite, lvlId);
        if (!sp) return;
        const dw = sp.w; const dh = sp.h;
        blit(sp, 0, 0, dw, dh, sx(x) + ((T - dw) / 2) * scale, sy(y) + (T - dh) * scale, scale);
      } });
    }
    for (const [k, list] of Object.entries(L.items)) {
      const x = Number(k) % L.w; const y = Math.floor(Number(k) / L.w);
      if (!list.length || !vis.has(Number(k))) continue;
      const it = G.index.items.get(list[0]);
      things.push({ y, z: 1, draw: () => {
        if (hooks.item) hooks.item(ctx, { it, x, y, dx: sx(x), dy: sy(y), scale, cam });
        const sp = sprite(it.sprite, lvlId);
        if (sp) blit(sp, 0, 0, sp.w, sp.h, sx(x), sy(y), scale);
      } });
    }
    const now = o.time || 0;
    for (const a of view.actors) {
      if (!vis.has(a.y * L.w + a.x)) continue;
      const d = G.index.actors.get(a.def);
      if (d.hidden) continue;
      things.push({ y: a.y, z: 2, draw: () => drawCharacter(variantOf(d.sprite, a.uid), a, now, lvlId, sx, sy, scale, hooks.actor ? (fn) => hooks.actor(ctx, { a, d, dx: sx(a.x), dy: sy(a.y), scale, fn }) : null) });
    }
    things.push({ y: p.y, z: 3, draw: () => drawCharacter(o.playerSprite, { ...p, uid: 0, mode: 'player' }, now, lvlId, sx, sy, scale) });
    things.sort((a, b) => a.y - b.y || a.z - b.z);
    for (const t of things) t.draw();

    // Light and memory: what is not in sight is dimmed; the level's light falls on the rest.
    const lights = lightsFor(G, L, def);
    ctx.save();
    for (let y = y0; y < y0 + rows; y++) {
      for (let x = x0; x < x0 + cols; x++) {
        if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
        const k = y * L.w + x;
        if (!L.seen[k]) continue;
        const dx = sx(x); const dy = sy(y);
        if (!vis.has(k)) {
          ctx.fillStyle = 'rgba(8,10,28,0.62)';
          ctx.fillRect(dx, dy, span, span);
          continue;
        }
        const lum = lights.lum[k];
        if (lum < 1) { ctx.fillStyle = `rgba(6,8,20,${Math.min(0.85, (1 - lum) * 0.9).toFixed(3)})`; ctx.fillRect(dx, dy, span, span); }
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let y = y0; y < y0 + rows; y++) {
      for (let x = x0; x < x0 + cols; x++) {
        if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
        const k = y * L.w + x;
        if (!vis.has(k)) continue;
        const r = lights.tint[k * 3]; const g = lights.tint[k * 3 + 1]; const b = lights.tint[k * 3 + 2];
        if (r + g + b < 0.02) continue;
        ctx.fillStyle = `rgba(${Math.round(r * 90)},${Math.round(g * 80)},${Math.round(b * 60)},1)`;
        ctx.fillRect(sx(x), sy(y), span, span);
      }
    }
    ctx.restore();
    if (hooks.over) hooks.over(ctx, { G, view, cam, sx, sy, sprite: (n) => sprite(n, lvlId), blit });
    return cam;
  }

  function drawCharacter(name, a, now, lvlId, sx, sy, scale, extra) {
    const sp = sprite(name, lvlId);
    if (!sp) return;
    const [fc, fr] = sp.frames || [1, 1];
    const fw = sp.w / fc; const fh = sp.h / fr;
    const row = fr === 4 ? DIR_ROW[a.dir ?? 2] : 0;
    // The walking frame follows the moves made (or time, for those standing still).
    const step = a.moved !== undefined ? a.moved : Math.floor(now / 400) + (a.uid || 0);
    const col = fc === 3 ? [1, 0, 1, 2][step % 4] : 0;
    const dx = sx(a.x) + ((T - fw) / 2) * scale; const dy = sy(a.y) + (T - fh) * scale - (fh > T ? 2 * scale : 0);
    if (extra) extra(() => {});
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(sx(a.x) + (T / 2) * scale, sy(a.y) + (T - 2) * scale, 5 * scale, 2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    blit(sp, col * fw, row * fh, fw, fh, dx, dy, scale);
  }

  /** The cell under a canvas position (CSS pixels), given the last camera. */
  function cellAt(cam, px, py, dpr = window.devicePixelRatio || 1) {
    return [Math.floor((px * dpr + cam.cx) / cam.span), Math.floor((py * dpr + cam.cy) / cam.span)];
  }

  return { draw, cellAt, sprite, invalidate: () => { lightCache = null; } };
}
