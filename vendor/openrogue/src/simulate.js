// The simulator: a bot plays whole runs, and the runs are summarised, to balance a game's numbers.
//
// The bot follows the game's [[bot]] rules, in order: the first whose `if` holds and that can do
// something now gives the command. A rule may `go` somewhere (`fixture <id>`, `tile <id>`, `item`,
// each with `where <conditions>` on the tile's data), then `interact`, `wait`, `use` an item (by
// id or kind), `buy` at a shop, or `act` (an action on itself). On its way it deals with whoever
// is in the way, with the action that does most to them, and breaks free when held. It knows the
// map (as a commuter knows the station) but only what the player knows of the board.
import { newRun, act, quantity, testConds, walkable, check, visible } from './engine.js';
import { flowField, stepDown, STEPS, INF } from './path.js';
import { seedFrom, rand, randInt } from './rng.js';

const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** An edge test for flow fields: no step against a conveyor (it would carry one straight back). */
export function againstConveyor(G, L) {
  return (fx, fy, tx, ty) => {
    const c = G.tiles[L.tiles[ty * L.w + tx]].conveyor;
    if (!c) return true;
    return (tx - fx) * c[0] + (ty - fy) * c[1] >= 0;
  };
}

function matches(G, st, L, k, target) {
  switch (target.kind) {
    case 'fixture': return !!L.fix[k] && (!target.id || target.id.split('|').includes(L.fix[k].id));
    case 'tile': return !target.id || target.id.split('|').includes(G.tiles[L.tiles[k]].id);
    case 'item': return !!(L.items[k] && L.items[k].length);
    case 'link': return !!L.links[k];
    default: return false;
  }
}

/** The cells of a level that a target names (with its `where` conditions on their data). */
const CANDIDATES = new WeakMap();   // target -> state -> level -> cells (tiles and fixtures do not move)
function candidates(G, st, lvl, target) {
  const L = st.levels[lvl];
  if (target.kind === 'item') return Object.keys(L.items).map(Number);
  let byState = CANDIDATES.get(target);
  if (!byState) { byState = new WeakMap(); CANDIDATES.set(target, byState); }
  let byLevel = byState.get(st);
  if (!byLevel) { byLevel = []; byState.set(st, byLevel); }
  if (!byLevel[lvl]) {
    const scan = target.kind === 'fixture' ? Object.keys(L.fix).map(Number) : L.tiles.map((_, k) => k);
    byLevel[lvl] = scan.filter((k) => matches(G, st, L, k, target));
  }
  return byLevel[lvl];
}

function targetCells(G, st, lvl, target) {
  const L = st.levels[lvl];
  const out = [];
  for (const k of candidates(G, st, lvl, target)) {
    if (!matches(G, st, L, k, target)) continue;
    if (target.where.length && !testConds(G, st, target.where, { tile: L.data[k] || {} })) continue;
    out.push(k);
  }
  return out;
}

export class Bot {
  constructor(G, opts = {}) {
    this.G = G;
    this.rngState = { rng: seedFrom(opts.seed ?? 'bot') };
    this.memo = {};
    this.stuck = 0;
  }

  r() { return rand(this.rngState); }

  /** The command the bot plays next. */
  decide(st) {
    const G = this.G;
    const p = st.p;
    // Held: break free.
    if (p.held) {
      const h = st.actors.find((a) => a.uid === p.held);
      if (h) {
        const free = G.actions.find((a) => a.frees && a.target === 'actor' && !check(G, st, { t: 'act', a: a.id, at: [h.x, h.y] }));
        const best = this.bestAction(st, h) || free;
        if (best) return { t: 'act', a: best.id, at: [h.x, h.y] };
      }
    }
    for (const rule of G.bot) {
      if (!testConds(G, st, rule.if)) continue;
      const cmd = this.ruleCommand(st, rule);
      if (cmd) { this.last = rule.id; return cmd; }
    }
    return { t: 'wait' };
  }

  ruleCommand(st, rule) {
    const G = this.G; const p = st.p;
    let at;
    if (rule.go) {
      const step = this.goStep(st, rule.go);
      if (!step) return null;
      if (!step.there) return step;
      at = step.at || undefined;   // arrived: the fixture next to us, if that is what we came for
    }
    if (rule.use) {
      for (const u of rule.use) {
        const ids = G.index.items.has(u) ? [u] : Object.keys(p.items).filter((i) => G.index.items.get(i).kind === u);
        for (const id of ids) if (!check(G, st, { t: 'use', item: id })) return { t: 'use', item: id };
      }
      if (!rule.go) return null;
    }
    if (rule.buy) {
      for (const id of rule.buy) if (!check(G, st, { t: 'buy', item: id, at })) return { t: 'buy', item: id, at };
      if (!rule.go) return null;
    }
    if (rule.interact) {
      if (!check(G, st, { t: 'interact', at })) return { t: 'interact', at };
      return null;
    }
    if (rule.act) {
      if (!check(G, st, { t: 'act', a: rule.act })) return { t: 'act', a: rule.act };
      return null;
    }
    if (rule.wait) return { t: 'wait' };
    if (rule.go) return { t: 'wait' };
    return null;
  }

  /**
   * A step toward the nearest cell a target names, on any level (the way runs through the links:
   * stairs, escalators, lifts that work); { there, at } when on it (or next to it, for a fixture
   * one cannot stand on: `at` is that fixture's cell); null when it cannot be reached.
   */
  goStep(st, target) {
    const G = this.G; const p = st.p;
    const L = st.levels[p.lvl];
    const here = p.y * L.w + p.x;
    const goals = st.levels.map(() => []);
    let any = false;
    for (let l = 0; l < st.levels.length; l++) {
      const Lv = st.levels[l];
      for (const k of targetCells(G, st, l, target)) {
        any = true;
        const x = k % Lv.w; const y = (k - x) / Lv.w;
        if (l === p.lvl && k === here) return { there: true, at: null };
        if (walkable(G, st, l, x, y)) goals[l].push(k);
        else {
          if (l === p.lvl && cheb(x, y, p.x, p.y) === 1 && target.kind === 'fixture') return { there: true, at: [x, y] };
          for (const [dx, dy] of STEPS) if (walkable(G, st, l, x + dx, y + dy)) goals[l].push((y + dy) * Lv.w + x + dx);
        }
      }
    }
    if (!any) return null;
    const field = this.field(st, goals)[p.lvl];
    if (field[here] >= INF) return null;
    const s = stepDown(field, L.w, L.h, p.x, p.y);
    if (!s) return null;
    const X = p.x + s[0]; const Y = p.y + s[1];
    const other = st.actors.find((a) => a.lvl === p.lvl && a.x === X && a.y === Y && a.mode !== 'gone');
    if (other && other.mode !== 'calm' && G.index.actors.get(other.def).blocks) {
      // Someone in the way: around them if it costs little, else deal with them.
      const alt = stepDown(field, L.w, L.h, p.x, p.y, (x, y) => !st.actors.some((a) => a.lvl === p.lvl && a.x === x && a.y === y && a.mode !== 'gone' && a.mode !== 'calm'));
      if (alt && field[(p.y + alt[1]) * L.w + p.x + alt[0]] <= field[Y * L.w + X] + 20) return { t: 'move', d: alt };
      const best = this.bestAction(st, other);
      if (best) return { t: 'act', a: best.id, at: [other.x, other.y] };
    }
    return { t: 'move', d: s };
  }

  /** Flow fields on every level at once toward `goals` (cells per level), joined by the links. Cached while nothing changes. */
  field(st, goals) {
    const G = this.G;
    const s = st.board.services[st.board.mine];
    const key = `${goals.map((g) => g.join(',')).join('|')}#${s ? s.phase : ''}#${JSON.stringify(st.vars)}#${Object.keys(st.p.items).join(',')}`;
    if (this.fieldKey === key && this.fieldState === st) return this.fieldCache;
    const dist = st.levels.map((L) => new Int32Array(L.w * L.h).fill(INF));
    const heap = [];
    const push = (d, l, k) => {
      heap.push([d, l, k]);
      let i = heap.length - 1;
      while (i > 0) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; }
    };
    const pop = () => {
      const top = heap[0]; const last = heap.pop();
      if (heap.length) {
        heap[0] = last; let i = 0;
        for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[i], heap[c]] = [heap[c], heap[i]]; i = c; }
      }
      return top;
    };
    goals.forEach((g, l) => { for (const k of g) { dist[l][k] = 0; push(0, l, k); } });
    const edges = st.levels.map((L) => againstConveyor(G, L));
    while (heap.length) {
      const [d, l, k] = pop();
      if (d > dist[l][k]) continue;
      const L = st.levels[l];
      const x = k % L.w; const y = (k - x) / L.w;
      const link = L.links[k];
      if (link && link.to) {
        const [l2, k2] = link.to; const L2 = st.levels[l2];
        if (d < dist[l2][k2] && walkable(G, st, l2, k2 % L2.w, Math.floor(k2 / L2.w))) { dist[l2][k2] = d; push(d, l2, k2); }
      }
      for (let i = 0; i < 8; i++) {
        const [dx, dy] = STEPS[i];
        const X = x + dx; const Y = y + dy;
        if (X < 0 || Y < 0 || X >= L.w || Y >= L.h) continue;
        if (!walkable(G, st, l, X, Y)) continue;
        if (i >= 4 && (!walkable(G, st, l, x + dx, y) || !walkable(G, st, l, x, y + dy))) continue;
        if (!edges[l](X, Y, x, y)) continue;
        const c = Math.round(10 * G.tiles[L.tiles[k]].cost) * (i >= 4 ? 1.4 : 1);
        const nd = d + Math.round(c);
        const j = Y * L.w + X;
        if (nd < dist[l][j]) { dist[l][j] = nd; push(nd, l, j); }
      }
    }
    this.fieldKey = key; this.fieldState = st; this.fieldCache = dist;
    return dist;
  }

  /** The action that does most to an actor, for what it costs. */
  bestAction(st, actor) {
    const G = this.G;
    const d = G.index.actors.get(actor.def);
    let best = null; let bv = 0;
    for (const a of G.actions) {
      if (a.target !== 'actor') continue;
      if (check(G, st, { t: 'act', a: a.id, at: [actor.x, actor.y] })) continue;
      if (d.immune.includes(a.id) || a.tags.some((t) => d.immune.includes(t))) continue;
      const weak = d.weak[a.id] ?? 1;
      let mul = 1; let chance = a.chance;
      for (const b of a.bonus) if (testConds(G, st, b.if, { actor })) { mul *= b.mul; chance += b.chance; }
      const v = (Math.min(1, chance) * (a.power * weak * mul + (a.frees && st.p.held ? 20 : 0) + (a.passes ? 6 : 0))) / a.cost;
      if (v > bv) { bv = v; best = a; }
    }
    return best;
  }
}

/** Plays one run with the bot; returns its state. */
export function playRun(G, opts = {}) {
  const st = newRun(G, { seed: opts.seed, cls: opts.cls, perks: opts.perks });
  const bot = new Bot(G, { seed: `${opts.seed}:bot` });
  const max = opts.maxTurns || 5000;
  let fails = 0;
  while (!st.end && st.turn < max) {
    const cmd = bot.decide(st);
    const before = st.time;
    const r = act(G, st, cmd);
    // A command that fails or takes no time (a bump) too often: wait instead, so time goes on.
    if (!r.ok || st.time === before) {
      fails++;
      if (fails > 3) { act(G, st, { t: 'wait' }); fails = 0; }
    } else fails = 0;
  }
  return st;
}

/** Plays `runs` runs per class and sums them up. */
export function simulate(G, opts = {}) {
  const runs = opts.runs || 100;
  const classes = opts.classes || G.classes.map((c) => c.id);
  const out = {};
  for (const cls of classes) {
    const rows = [];
    for (let i = 0; i < runs; i++) {
      const seed = `${opts.seed || 'sim'}-${cls}-${i}`;
      const st = playRun(G, { seed, cls, perks: opts.perks || [] });
      rows.push(summary(G, st));
    }
    out[cls] = aggregate(rows);
  }
  return out;
}

/** What a finished run says about the balance. */
export function summary(G, st) {
  const s = st.board.services[st.board.mine];
  const uses = {}; const buys = {}; const acts = {}; const yields = {};
  for (const [k, v] of Object.entries(st.tally)) {
    if (k.startsWith('use.')) uses[k.slice(4)] = v;
    else if (k.startsWith('buy.')) buys[k.slice(4)] = v;
    else if (k.startsWith('act.')) acts[k.slice(4)] = v;
    else if (k.startsWith('yield.')) yields[k.slice(6)] = v;
  }
  return {
    seed: st.seed, cls: st.cls, end: st.end ? st.end.id : 'unfinished', win: !!(st.end && st.end.win), minutes: st.time / 60, turns: st.turn,
    delay: s ? s.delay : 0, slips: s ? s.slips : 0, changes: s ? s.changes : 0, strike: (st.vars.strike || 0) > 0, reversed: s ? s.reversed : false,
    patience: st.p.stats.patience ?? null, points: st.end ? st.end.points : 0, uses, buys, acts, yields, tally: st.tally, vars: st.vars,
  };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

export function aggregate(rows) {
  const endings = {};
  for (const r of rows) endings[r.end] = (endings[r.end] || 0) + 1;
  const per = (field) => {
    const o = {};
    for (const r of rows) for (const [k, v] of Object.entries(r[field])) o[k] = (o[k] || 0) + v;
    for (const k of Object.keys(o)) o[k] = Math.round((o[k] / rows.length) * 100) / 100;
    return o;
  };
  const strikes = rows.filter((r) => r.strike);
  return {
    runs: rows.length, winRate: mean(rows.map((r) => (r.win ? 1 : 0))), endings,
    minutes: { mean: mean(rows.map((r) => r.minutes)), median: median(rows.map((r) => r.minutes)) },
    turns: { mean: mean(rows.map((r) => r.turns)), median: median(rows.map((r) => r.turns)) },
    delay: { mean: mean(rows.map((r) => r.delay)), max: Math.max(...rows.map((r) => r.delay)) },
    slips: mean(rows.map((r) => r.slips)), changes: mean(rows.map((r) => r.changes)), reversed: mean(rows.map((r) => (r.reversed ? 1 : 0))),
    strikes: { share: strikes.length / rows.length, survived: strikes.length ? mean(strikes.map((r) => (r.win ? 1 : 0))) : null },
    points: mean(rows.map((r) => r.points)),
    usesPerRun: per('uses'), buysPerRun: per('buys'), actsPerRun: per('acts'), yieldsPerRun: per('yields'),
  };
}

export { randInt };
