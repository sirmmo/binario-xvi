// Map generation from modules: prefabs drawn in text, joined at their connectors, level by level.
//
// A [[module]] is a small map in characters; its legend says what each character is (a tile, a
// fixture on it, an actor or an item that may start there, a link to another level, data such as
// a platform's number). `+` on a module's edge is a connector. A level starts from its fixed
// placements (`place`) or its first module, then attaches modules at open connectors: the new
// module's connector on the opposite side lands on the same cell, the two may overlap only where
// both are wall, and the joined connector becomes floor. Required modules are placed first; then
// modules are drawn by weight until the level holds its count. A level that cannot hold its
// required modules is drawn again. Connectors left open become wall. So a level is always one
// piece: every module was attached to one already placed.
//
// Links (a legend entry with `link = "<key>"`) join levels: the tile with a key on one level leads
// to the tile with the same key on another. Each module placed is a GlassBox place; places are
// neighbours where modules were joined, and across links.
import { rand, randInt, weighted } from './rng.js';

const DIRS = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };
const OPP = { n: 's', s: 'n', w: 'e', e: 'w' };

/** A module's rows with its repeated columns repeated `n` times, and each cell's repeat index. */
export function expandModule(m, n) {
  if (!m.repeat) return { rows: m.rows, rep: m.rows.map((r) => [...r].map(() => 0)) };
  const [a, b] = m.repeat.cols;
  const rows = []; const rep = [];
  for (const r of m.rows) {
    const head = r.slice(0, a); const mid = r.slice(a, b + 1); const tail = r.slice(b + 1);
    rows.push(head + mid.repeat(n) + tail);
    const idx = [...head].map(() => 0);
    for (let k = 1; k <= n; k++) for (let c = 0; c < mid.length; c++) idx.push(k);
    for (let c = 0; c < tail.length; c++) idx.push(0);
    rep.push(idx);
  }
  return { rows, rep };
}

/** The connectors of expanded rows: cells whose legend entry is a connector, with the side they face. */
function connectors(rows, legend) {
  const out = [];
  const h = rows.length; const w = rows[0].length;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = legend[rows[y][x]];
      if (!l || !l.connector) continue;
      const side = y === 0 ? 'n' : y === h - 1 ? 's' : x === 0 ? 'w' : x === w - 1 ? 'e' : null;
      if (side) out.push({ x, y, side });
    }
  }
  return out;
}

const fill = (s, vars) => (typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`)) : s);
const value = (v) => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);

/**
 * Generates every level of the game into `st.levels` (and the GlassBox graph into `st.graph`),
 * drawing from the run's generator.
 */
export function generate(G, st) {
  st.levels = [];
  st.places = [];
  const edges = new Set();
  const linkTiles = new Map();
  for (const def of G.levels) {
    let level = null;
    for (let attempt = 0; attempt < 60 && !level; attempt++) level = tryLevel(G, st, def, st.places.length, edges);
    if (!level) throw new Error(`level ${def.id}: could not place its required modules (${def.required.join(', ')}) in ${def.width}×${def.height}`);
    for (const p of level.mods) st.places.push({ level: st.levels.length, module: p.id, x: p.x, y: p.y, w: p.w, h: p.h, units: p.units });
    for (const [idx, l] of Object.entries(level.links)) {
      if (!linkTiles.has(l.key)) linkTiles.set(l.key, []);
      linkTiles.get(l.key).push({ level: st.levels.length, idx: Number(idx) });
    }
    st.levels.push(level);
  }
  // Links: each key joins exactly two tiles on two levels.
  for (const [key, ends] of linkTiles) {
    if (ends.length !== 2) throw new Error(`link ${key}: ${ends.length} tile(s) have it; a link joins two`);
    const [a, b] = ends;
    st.levels[a.level].links[a.idx].to = [b.level, b.idx];
    st.levels[b.level].links[b.idx].to = [a.level, a.idx];
    const pa = st.levels[a.level].place[a.idx]; const pb = st.levels[b.level].place[b.idx];
    if (pa >= 0 && pb >= 0) edges.add(pa < pb ? `${pa},${pb}` : `${pb},${pa}`);
  }
  st.graph = st.places.map(() => []);
  for (const e of [...edges].sort()) {
    const [a, b] = e.split(',').map(Number);
    if (a === b) continue;
    st.graph[a].push(b);
    st.graph[b].push(a);
  }
}

function tryLevel(G, st, def, placeBase, edges) {
  const W = def.width; const H = def.height;
  const fillTile = G.tileIndex.get(def.fill);
  const used = new Array(W * H).fill(null);         // { ch, mod } per cell while placing
  const mods = [];
  const open = [];                                   // open connectors: { x, y, side, mod }
  const counts = {};
  const localEdges = [];

  const modsFor = G.modules.filter((m) => m.levels.includes(def.id));
  const place = (m, ox, oy, vars, check = true) => {
    const n = m.repeat ? m.repeat.times[0] + randInt(st, m.repeat.times[1] - m.repeat.times[0] + 1) : 1;
    return placeExpanded(m, expandModule(m, n), ox, oy, vars, check);
  };
  const fits = (rows, ox, oy, join) => {
    const h = rows.length; const w = rows[0].length;
    if (ox < 0 || oy < 0 || ox + w > W || oy + h > H) return false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = rows[y][x];
        if (ch === ' ') continue;
        const u = used[(oy + y) * W + ox + x];
        if (!u) continue;
        if (join && ox + x === join.x && oy + y === join.y) continue;
        const wallish = (c, legend) => legend[c] && (legend[c].connector || legend[c].tile === def.fill || legend[c].tile === 'wall');
        if (!(wallish(ch, rows.legend) && wallish(u.ch, u.legend))) return false;
      }
    }
    return true;
  };
  function placeExpanded(m, ex, ox, oy, vars, check, join = null) {
    const rows = ex.rows;
    rows.legend = m.legend;
    if (check && !fits(rows, ox, oy, join)) return null;
    const id = mods.length;
    const h = rows.length; const w = rows[0].length;
    mods.push({ id: m.id, x: ox, y: oy, w, h, rows, rep: ex.rep, vars, legend: m.legend, units: m.units });
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = rows[y][x];
        if (ch === ' ') continue;
        const k = (oy + y) * W + ox + x;
        const prev = used[k];
        // A cell shared by two modules stays the first's wall, unless it is the joint.
        if (prev && !(join && ox + x === join.x && oy + y === join.y)) continue;
        used[k] = { ch, mod: id, legend: m.legend, rep: ex.rep[y][x] };
      }
    }
    for (const c of connectors(rows, m.legend)) {
      const cx = ox + c.x; const cy = oy + c.y;
      if (join && cx === join.x && cy === join.y) continue;
      open.push({ x: cx, y: cy, side: c.side, mod: id });
    }
    counts[m.id] = (counts[m.id] || 0) + 1;
    return id;
  }
  /** Attaches module m at the open connector `c`, trying each of its matching connectors. */
  function attach(m, c) {
    const n = m.repeat ? m.repeat.times[0] + randInt(st, m.repeat.times[1] - m.repeat.times[0] + 1) : 1;
    const ex = expandModule(m, n);
    const cons = connectors(ex.rows, m.legend).filter((k) => k.side === OPP[c.side]);
    if (!cons.length) return null;
    const start = randInt(st, cons.length);
    for (let i = 0; i < cons.length; i++) {
      const k = cons[(start + i) % cons.length];
      const ox = c.x - k.x; const oy = c.y - k.y;
      const ci = c.y * W + c.x;
      const before = used[ci];
      const id = placeExpanded(m, ex, ox, oy, { ...m.vars }, true, { x: c.x, y: c.y });
      if (id !== null) {
        const tileOf = (u) => (u && u.legend[u.ch] ? u.legend[u.ch].tile : undefined);
        used[ci] = { ...used[ci], joint: true, jointTile: tileOf(before) || tileOf(used[ci]) };
        localEdges.push([c.mod, id]);
        return id;
      }
    }
    return null;
  }

  // Fixed placements, or the first module in the middle.
  for (const p of def.place) {
    const m = G.index.modules.get(p.module);
    const ex = expandModule(m, p.times ?? (m.repeat ? m.repeat.times[1] : 1));
    if (placeExpanded(m, ex, p.at[0], p.at[1], { ...m.vars, ...(p.vars || {}) }, true) === null) {
      throw new Error(`level ${def.id}: the fixed module ${p.module} does not fit at ${p.at}`);
    }
  }
  if (!mods.length) {
    const first = G.index.modules.get(def.first || def.required[0]) || modsFor[weighted(st, modsFor.map((m) => m.weight))];
    const ex = expandModule(first, first.repeat ? first.repeat.times[0] : 1);
    placeExpanded(first, ex, Math.floor((W - ex.rows[0].length) / 2), Math.floor((H - ex.rows.length) / 2), { ...first.vars }, true);
  }
  const target = def.modules[0] + randInt(st, def.modules[1] - def.modules[0] + 1);
  const required = def.required.filter((r) => !counts[r]);
  // Shuffle the required ones (all but the first).
  for (let i = required.length - 1; i > 0; i--) { const j = randInt(st, i + 1); [required[i], required[j]] = [required[j], required[i]]; }

  let guard = 0;
  while ((required.length || mods.length < target) && open.length && guard++ < 400) {
    const ci = randInt(st, open.length);
    const c = open[ci];
    let m;
    if (required.length) m = G.index.modules.get(required[0]);
    else {
      const pool = modsFor.filter((x) => !(x.unique && counts[x.id]) && (counts[x.id] || 0) < x.max && !def.required.includes(x.id));
      if (!pool.length) break;
      m = pool[weighted(st, pool.map((x) => x.weight))];
    }
    const id = attach(m, c);
    if (id !== null) {
      open.splice(open.indexOf(c), 1);
      if (required.length) required.shift();
    } else if (!required.length && rand(st) < 0.35) {
      open.splice(ci, 1);            // a connector nothing fits: leave it shut
    }
  }
  if (required.length) return null;

  // The level's tiles, fixtures, data and spawns.
  const L = {
    id: def.id, depth: def.depth, w: W, h: H, tiles: new Array(W * H).fill(fillTile), place: new Array(W * H).fill(-1),
    fix: {}, data: {}, links: {}, items: {}, seen: new Array(W * H).fill(0), spawns: [],
  };
  const floor = G.tileIndex.get('floor');
  for (let k = 0; k < W * H; k++) {
    const u = used[k];
    if (!u) continue;
    const m = mods[u.mod];
    const l = u.legend[u.ch];
    L.place[k] = placeBase + u.mod;
    if (l.connector) { L.tiles[k] = u.joint ? (G.tileIndex.get(u.jointTile || def.floor) ?? floor) : fillTile; continue; }
    if (l.tile) L.tiles[k] = G.tileIndex.get(l.tile);
    const vars = { ...m.vars, [G.index.modules.get(m.id).repeat?.var || 'i']: u.rep };
    if (l.data) {
      const d = {};
      for (const [dk, dv] of Object.entries(l.data)) d[dk] = value(fill(dv, vars));
      L.data[k] = d;
    }
    if (l.fixture) L.fix[k] = { id: l.fixture, uses: 0 };
    if (l.link) L.links[k] = { key: fill(l.link, vars), to: null };
    if (l.item && (l.chance === undefined || rand(st) < l.chance)) (L.items[k] = L.items[k] || []).push(l.item);
    if (l.loot && (l.chance === undefined || rand(st) < l.chance)) L.spawns.push({ k, loot: l.loot });
    if (l.actor && (l.chance === undefined || rand(st) < l.chance)) L.spawns.push({ k, actor: l.actor });
    if (l.start) L.start = k;
  }
  L.mods = mods.map((m) => ({ id: m.id, x: m.x, y: m.y, w: m.w, h: m.h, units: m.units }));
  for (const [a, b] of localEdges) edges.add(`${Math.min(placeBase + a, placeBase + b)},${Math.max(placeBase + a, placeBase + b)}`);
  return L;
}

export { DIRS };
