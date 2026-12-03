// The engine: a run's state and the commands that change it.
//
// A run is plain JSON: the seed and the generator's state, the world clock (seconds since the run
// began), the levels as generated (tiles, fixtures, items, what the player has seen), the player
// (stats, money, items, statuses), the actors, the board of services, the GlassBox state on the
// station's places, the event timers, the log, and the commands so far. Every random draw comes
// from the generator kept in it, so a run is the seed plus its commands: `load(save(st))` plays it
// again to the same fingerprint.
//
// Time: each command costs world seconds (a move costs the game's `turn`, times the tile's cost,
// statuses, luggage on stairs and the crowd). The world then runs up to the player's next turn in
// order of time: actors (only those on the player's level), the board (delays reaching the board
// after their lag; the service's phases), timed events, GlassBox ticks. Stats drift and auras act
// in proportion to the time that passed.
import { seedFrom, rand, randInt, weighted } from './rng.js';
import { generate } from './mapgen.js';
import { fovCells } from './fov.js';
import { flowField, stepDown, STEPS, INF } from './path.js';
import { newState as gbNewState, addUnit, step as gbStep } from './glassbox.js';
import { fingerprint } from './fingerprint.js';

export const VERSION = 1;
const LOG_KEEP = 80;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

// Caches that are not part of the state (flow fields, visible cells), per state object.
const CACHE = new WeakMap();
const cache = (st) => { let c = CACHE.get(st); if (!c) { c = {}; CACHE.set(st, c); } return c; };

export class CommandError extends Error {}

// ---------------------------------------------------------------------------------------------
// A new run

/**
 * A new run: { seed, cls (a class id), perks (the loyalty card's active perks), params }.
 */
export function newRun(G, opts = {}) {
  const seed = String(opts.seed ?? Date.now());
  const cls = G.index.classes.get(opts.cls || G.classes[0].id);
  if (!cls) throw new CommandError(`there is no class ${opts.cls}`);
  const st = {
    v: VERSION, game: G.id, seed, cls: cls.id, perks: [...new Set([...cls.perks, ...(opts.perks || [])])].filter((p) => G.index.perks.has(p)),
    rng: seedFrom(seed), time: 0, turn: 0, clock0: 0, vars: { ...G.vars }, tally: {}, log: [], out: [], end: null, cmds: [],
  };
  st.clock0 = (G.time.clock[0] + randInt(st, G.time.clock[1] - G.time.clock[0] + 1)) * 60;
  generate(G, st);
  // GlassBox on the places.
  st.gb = gbNewState(G.gb, st.places.length, 1);
  const unitRulesFor = G.gb.rulesByUnit();
  st.places.forEach((p, i) => {
    for (const u of p.units) { const d = G.gb.unit(u); if (d !== null) addUnit(G.gb, st.gb, d, i, 0); }
  });
  st.levels.forEach((L) => {
    for (const [k, f] of Object.entries(L.fix)) {
      const d = G.gb.unit(`fixture-${f.id}`);
      if (d !== null && unitRulesFor[d].length && L.place[k] >= 0) addUnit(G.gb, st.gb, d, L.place[k], 0);
    }
  });
  st.gbNext = G.time.gbEvery;
  // The player.
  const li = Math.max(0, G.levels.findIndex((l) => l.id === G.startLevel));
  const L = st.levels[li];
  let start = L.start;
  if (start === undefined) start = L.tiles.findIndex((t) => G.tiles[t].walk);
  const p = {
    lvl: li, x: start % L.w, y: Math.floor(start / L.w), px: start % L.w, py: Math.floor(start / L.w), dir: 2, stats: {}, max: {}, money: cls.money,
    items: {}, status: {}, next: 0, held: null, luggage: cls.luggage, moved: 0, linked: false,
  };
  for (const s of G.stats) {
    p.max[s.id] = cls.max[s.id] ?? s.max;
    p.stats[s.id] = clamp(cls.stats[s.id] ?? s.start, s.min, p.max[s.id]);
  }
  for (const [id, n] of Object.entries(cls.items)) p.items[id] = (p.items[id] || 0) + n;
  for (const s of cls.statuses) p.status[s] = -1;
  st.p = p;
  // The board.
  st.board = makeBoard(G, st);
  // Event timers.
  st.ev = {};
  for (const ev of G.events) {
    st.ev[ev.name] = { n: 0, next: ev.at !== null ? ev.at : ev.every ? ev.every + (ev.jitter ? randInt(st, ev.jitter + 1) : 0) : null };
  }
  // Actors from the levels' spawns and spawn tables; items scattered.
  st.actors = [];
  st.uid = 1;
  st.levels.forEach((Lv, i) => {
    for (const s of Lv.spawns) {
      if (s.actor) spawnActor(G, st, s.actor, i, s.k % Lv.w, Math.floor(s.k / Lv.w));
      if (s.loot) { const it = pickLoot(G, st, s.loot); if (it) (Lv.items[s.k] = Lv.items[s.k] || []).push(it); }
    }
    delete Lv.spawns;
    const def = G.levels[i];
    for (const [a, n] of Object.entries(def.spawn)) {
      for (let k = 0; k < n; k++) {
        const cell = freeCell(G, st, i, (x, y) => !(i === li && cheb(x, y, p.x, p.y) < 7));
        if (cell !== null) spawnGroup(G, st, a, i, cell % Lv.w, Math.floor(cell / Lv.w));
      }
    }
    if (def.loot && def.items[1] > 0) {
      const n = def.items[0] + randInt(st, def.items[1] - def.items[0] + 1);
      for (let k = 0; k < n; k++) {
        const cell = freeCell(G, st, i, () => true, true);
        const it = pickLoot(G, st, def.loot);
        if (cell !== null && it) (Lv.items[cell] = Lv.items[cell] || []).push(it);
      }
    }
  });
  for (const perkId of st.perks) for (const e of G.index.perks.get(perkId).start) apply(G, st, e);
  for (const e of cls.start) apply(G, st, e);
  updateSight(G, st);
  fire(G, st, 'start');
  fire(G, st, `level.${L.id}`, { first: 1 });
  st.seenLevels = [li];
  updateSight(G, st);
  return st;
}

function makeBoard(G, st) {
  const S = G.service;
  const dests = G.destinations;
  if (!dests.length) return { services: [], mine: -1 };
  const mk = (d, sched) => {
    const number = d.numbers[0] + randInt(st, d.numbers[1] - d.numbers[0] + 1);
    const platform = d.platforms.length ? d.platforms[randInt(st, d.platforms.length)] : 1;
    const coaches = d.coaches || S.coaches;
    return {
      dest: d.id, train: d.train, number, sched, platform, delay: 0, shown: 0, shownPlatform: platform, coaches, coach: 1 + randInt(st, coaches),
      reversed: false, shownReversed: false, cancelled: false, shownCancelled: false, phase: null, slips: 0, changes: 0, pending: [], prevPlatform: platform, replaced: 0,
    };
  };
  const d = dests[weighted(st, dests.map((x) => x.weight))];
  const lead = S.lead[0] + randInt(st, S.lead[1] - S.lead[0] + 1);
  const mine = mk(d, Math.round(lead / 60) * 60);
  const init = S.initialDelay[0] + randInt(st, S.initialDelay[1] - S.initialDelay[0] + 1);
  mine.delay = mine.shown = init;
  const services = [mine];
  for (let i = 0; i < G.board.others; i++) {
    const od = dests[weighted(st, dests.map((x) => x.weight))];
    const s = mk(od, Math.round((lead + (randInt(st, 90) - 30) * 60) / 300) * 300 + (i % 3) * 120);
    s.delay = s.shown = [0, 0, 0, 5, 10, 15, 25][randInt(st, 7)];
    s.coach = 0;
    services.push(s);
  }
  return { services, mine: 0, readStop: false };
}

// ---------------------------------------------------------------------------------------------
// Values, quantities, conditions, effects

const mine = (st) => st.board.services[st.board.mine];
const effDep = (s) => s.sched + s.delay * 60;
export const departure = effDep;

function appWorks(G, st, ctx) {
  const a = G.board.app;
  if (!a) return false;
  return (st.p.stats[a.stat] >= a.min && !anyCond(G, st, a.unless, ctx)) || anyCond(G, st, a.also, ctx);
}

/** The value of a quantity. */
export function quantity(G, st, name, ctx = {}) {
  const p = st.p;
  if (name in p.stats) return p.stats[name];
  switch (name) {
    case 'time': return st.time;
    case 'clock': return Math.floor((st.clock0 + st.time) / 60);
    case 'turn': return st.turn;
    case 'depth': return st.levels[p.lvl].depth;
    case 'money': return p.money;
    case 'luggage': return luggage(G, st);
    default: break;
  }
  const dot = name.indexOf('.');
  if (dot < 0) throw new Error(`unknown quantity ${name}`);
  const head = name.slice(0, dot); const key = name.slice(dot + 1);
  const s = mine(st);
  switch (head) {
    case 'service': {
      if (!s) return 0;
      switch (key) {
        case 'delay': return s.delay;
        case 'shown': return s.shown;
        case 'platform': return s.platform;
        case 'shown_platform': return s.shownPlatform;
        case 'coach': return s.coach;
        case 'coaches': return s.coaches;
        case 'stop': return s.reversed ? s.coaches + 1 - s.coach : s.coach;
        case 'reversed': return s.reversed ? 1 : 0;
        case 'cancelled': return s.cancelled ? 1 : 0;
        case 'minutes_left': return (effDep(s) - st.time) / 60;
        case 'slips': return s.slips;
        case 'changes': return s.changes;
        case 'replaced': return s.replaced;
        default: throw new Error(`unknown quantity ${name}`);
      }
    }
    case 'known': {
      if (!s) return 0;
      const app = appWorks(G, st, ctx);
      if (key === 'delay') return app && G.board.app.reveals.includes('delay') ? s.delay : s.shown;
      if (key === 'platform') return app && G.board.app.reveals.includes('platform') ? s.platform : s.shownPlatform;
      if (key === 'stop') return st.board.readStop ? (s.shownReversed ? s.coaches + 1 - s.coach : s.coach) : -1;
      if (key === 'cancelled') return (app && G.board.app.reveals.includes('cancelled') ? s.cancelled : s.shownCancelled) ? 1 : 0;
      throw new Error(`unknown quantity ${name}`);
    }
    case 'app': return appWorks(G, st, ctx) ? 1 : 0;
    case 'tile': {
      const d = ctx.tile !== undefined ? ctx.tile : st.levels[p.lvl].data[p.y * st.levels[p.lvl].w + p.x];
      const v = d ? d[key] : undefined;
      return typeof v === 'number' ? v : v === undefined ? -1 : 0;
    }
    case 'var': return st.vars[key] ?? 0;
    case 'ctx': return ctx[key] ?? 0;
    case 'item': return p.items[key] || 0;
    case 'kind': {
      let n = 0;
      for (const [id, c] of Object.entries(p.items)) if (G.index.items.get(id)?.kind === key) n += c;
      return n;
    }
    case 'status': { const v = p.status[key]; return v === undefined ? 0 : v < 0 ? 1e9 : v; }
    case 'perk': return st.perks.includes(key) ? 1 : 0;
    case 'class': return st.cls === key ? 1 : 0;
    case 'map': {
      const m = G.gb.map(key);
      const place = st.levels[p.lvl].place[p.y * st.levels[p.lvl].w + p.x];
      return m === null || place < 0 ? 0 : st.gb.maps[m][place];
    }
    case 'near': { const vis = cache(st).visible || new Set(); const L = st.levels[p.lvl]; return st.actors.filter((a) => a.lvl === p.lvl && a.mode !== 'gone' && (key === 'any' || a.def === key) && vis.has(a.y * L.w + a.x)).length; }
    case 'adjacent': return st.actors.filter((a) => a.lvl === p.lvl && a.mode !== 'gone' && a.mode !== 'calm' && (key === 'any' || a.def === key) && cheb(a.x, a.y, p.x, p.y) === 1).length;
    case 'tally': return st.tally[key] || 0;
    case 'phase': return s && s.phase === key ? 1 : 0;
    default: throw new Error(`unknown quantity ${name}`);
  }
}

export function luggage(G, st) {
  let w = st.p.luggage;
  for (const [id, n] of Object.entries(st.p.items)) w += (G.index.items.get(id)?.weight || 0) * n;
  return w;
}

function val(G, st, v, ctx) {
  switch (v.t) {
    case 'n': return v.v;
    case 'pick': return v.opts[randInt(st, v.opts.length)];
    case 'rand': return v.lo + randInt(st, v.hi - v.lo + 1);
    case 'q': { const x = quantity(G, st, v.q, ctx); return v.neg ? -x : x; }
    default: throw new Error(`bad value ${JSON.stringify(v)}`);
  }
}

const CMP = {
  atLeast: (a, b) => a >= b, atMost: (a, b) => a <= b, greater: (a, b) => a > b, less: (a, b) => a < b,
  is: (a, b) => Math.abs(a - b) < 1e-9, isNot: (a, b) => Math.abs(a - b) >= 1e-9,
};

function cond(G, st, c, ctx) {
  const p = st.p;
  switch (c.t) {
    case 'not': return !cond(G, st, c.c, ctx);
    case 'chance': return rand(st) < val(G, st, c.v, ctx);
    case 'cmp': return CMP[c.cmp](val(G, st, c.a, ctx), val(G, st, c.b, ctx));
    case 'phase': { const s = mine(st); return !!s && c.ids.includes(s.phase || 'none'); }
    case 'at': return c.ids.includes(st.levels[p.lvl].id);
    case 'on': {
      const L = st.levels[p.lvl]; const k = p.y * L.w + p.x;
      return c.ids.includes(G.tiles[L.tiles[k]].id) || (L.fix[k] && c.ids.includes(L.fix[k].id));
    }
    case 'has': return c.ids.some((id) => (p.items[id] || 0) > 0 || Object.entries(p.items).some(([i, n]) => n > 0 && G.index.items.get(i)?.kind === id));
    case 'status': return c.ids.some((id) => p.status[id] !== undefined);
    case 'perk': return c.ids.some((id) => st.perks.includes(id));
    case 'class': return c.ids.includes(st.cls);
    case 'flag': return c.ids.some((id) => (st.vars[id] || 0) !== 0);
    case 'actor': return !!ctx.actor && c.ids.includes(ctx.actor.def);
    case 'known': return c.ids.every((id) => (id === 'stop' ? st.board.readStop : id === 'app' ? appWorks(G, st, ctx) : false));
    default: throw new Error(`bad condition ${c.t}`);
  }
}

/** Whether every condition holds (an empty list holds; `empty` is returned for an empty list). */
function conds(G, st, list, ctx = {}, empty = true) {
  if (!list || !list.length) return empty;
  for (const c of list) if (!cond(G, st, c, ctx)) return false;
  return true;
}
export { conds as testConds };

/** Whether any condition holds (for `unless` and `ignores`: any one is enough). */
function anyCond(G, st, list, ctx = {}) {
  if (!list || !list.length) return false;
  for (const c of list) if (cond(G, st, c, ctx)) return true;
  return false;
}

function logMsg(st, k, a = {}) {
  st.log.push({ t: st.time, k, a });
  if (st.log.length > LOG_KEEP) st.log.splice(0, st.log.length - LOG_KEEP);
  st.out.push({ t: 'message', k, a });
}

function setStat(G, st, id, v) {
  const def = G.index.stats.get(id);
  st.p.stats[id] = clamp(v, def.min, st.p.max[id]);
}

/** Announcement values for the texts: the service as the board shows it. */
export function serviceVars(G, st, s = mine(st)) {
  if (!s) return {};
  const d = G.index.destinations.get(s.dest);
  const sched = st.clock0 + s.sched;
  const hh = Math.floor(sched / 3600) % 24; const mm = Math.floor(sched / 60) % 60;
  return {
    train: s.train, number: s.number, dest: d ? d.name : s.dest, time: `${hh}:${String(mm).padStart(2, '0')}`, hour: hh, minute: mm,
    delay: s.shown, platform: s.shownPlatform, old_platform: s.prevPlatform, coach: s.coach, coaches: s.coaches, via: d ? d.via.join(', ') : '',
  };
}

/** Applies one effect. `scale` multiplies what an `add` adds (for drifts and auras over time). */
export function apply(G, st, e, ctx = {}, scale = 1) {
  const p = st.p;
  switch (e.t) {
    case 'stat': {
      const v = val(G, st, e.v, ctx);
      if (e.stat === 'money') {
        const cur = p.money;
        p.money = Math.max(0, Math.round(e.op === 'add' ? cur + v * scale : e.op === 'set' ? v : cur * v));
      } else {
        const cur = p.stats[e.stat];
        setStat(G, st, e.stat, e.op === 'add' ? cur + v * scale : e.op === 'set' ? v : cur * v);
      }
      break;
    }
    case 'var': {
      const v = val(G, st, e.v, ctx); const cur = st.vars[e.name] || 0;
      st.vars[e.name] = e.op === 'add' ? cur + v * scale : e.op === 'set' ? v : cur * v;
      break;
    }
    case 'map': {
      const m = G.gb.map(e.map); const L = st.levels[p.lvl]; const place = L.place[p.y * L.w + p.x];
      if (m === null || place < 0) break;
      const v = val(G, st, e.v, ctx); const cur = st.gb.maps[m][place];
      st.gb.maps[m][place] = Math.max(G.gb.maps[m].min, e.op === 'add' ? cur + v * scale : e.op === 'set' ? v : cur * v);
      break;
    }
    case 'service': serviceEffect(G, st, e, ctx); break;
    case 'announce': {
      const vars = serviceVars(G, st);
      st.out.push({ t: 'announce', k: e.key, a: vars });
      st.log.push({ t: st.time, k: `announce.${e.key}`, a: vars, announce: true });
      if (st.log.length > LOG_KEEP) st.log.splice(0, st.log.length - LOG_KEEP);
      st.tally[`announce.${e.key}`] = (st.tally[`announce.${e.key}`] || 0) + 1;
      break;
    }
    case 'message': logMsg(st, e.key, { ...serviceVars(G, st), ...(ctx.msg || {}) }); break;
    case 'sound': st.out.push({ t: 'sound', k: e.key }); break;
    case 'status': {
      const def = G.index.statuses.get(e.id);
      const secs = e.v ? val(G, st, e.v, ctx) : def.seconds;
      p.status[e.id] = secs < 0 ? -1 : Math.max(p.status[e.id] > 0 ? p.status[e.id] : 0, secs);
      break;
    }
    case 'cure': if (p.status[e.id] !== undefined) endStatus(G, st, e.id, false); break;
    case 'give': { const n = val(G, st, e.v, ctx); p.items[e.id] = (p.items[e.id] || 0) + n; break; }
    case 'take': {
      let n = val(G, st, e.v, ctx);
      const ids = e.id ? [e.id] : Object.keys(p.items).filter((i) => G.index.items.get(i)?.kind === e.kind);
      for (const id of ids) {
        while (n > 0 && (p.items[id] || 0) > 0) { p.items[id]--; n--; if (!p.items[id]) delete p.items[id]; }
      }
      break;
    }
    case 'loot': {
      const it = pickLoot(G, st, e.table);
      if (it) { p.items[it] = (p.items[it] || 0) + 1; logMsg(st, 'got', { item: it }); st.out.push({ t: 'loot', item: it }); }
      break;
    }
    case 'spawn': {
      const n = val(G, st, e.n, ctx);
      for (let i = 0; i < n; i++) spawnWhere(G, st, e.id, e.where, e.at);
      break;
    }
    case 'end': endRun(G, st, e.id); break;
    case 'reveal': {
      if (e.what === 'stop') st.board.readStop = true;
      else if (e.what === 'map' || e.what === 'level') st.levels[p.lvl].seen.fill(1);
      else if (e.what === 'board') st.vars.board_read = 1;
      break;
    }
    case 'forget': {
      const f = val(G, st, e.v, ctx); const L = st.levels[p.lvl]; const vis = cache(st).visible || new Set();
      for (let k = 0; k < L.seen.length; k++) if (L.seen[k] && !vis.has(k) && rand(st) < f) L.seen[k] = 0;
      break;
    }
    case 'tally': st.tally[e.name] = (st.tally[e.name] || 0) + val(G, st, e.v, ctx); break;
    case 'yield': if (ctx.actor) yieldActor(G, st, ctx.actor); break;
    case 'push': p.x = p.px; p.y = p.py; break;
    default: throw new Error(`bad effect ${e.t}`);
  }
}

function serviceEffect(G, st, e, ctx) {
  const s = mine(st);
  if (!s) return;
  const lag = G.board.lag[0] + randInt(st, G.board.lag[1] - G.board.lag[0] + 1);
  const change = {};
  if (e.f === 'delay') {
    const v = val(G, st, e.v, ctx);
    s.delay = Math.max(0, e.op === 'add' ? s.delay + v : e.op === 'set' ? v : s.delay * v);
    s.slips++;
    change.delay = 1;
  } else if (e.f === 'platform') {
    const d = G.index.destinations.get(s.dest);
    const all = [...new Set(G.destinations.flatMap((x) => x.platforms))];
    let to;
    if (e.op === 'other') {
      const pool = (d && d.platforms.length > 1 ? d.platforms : all).filter((x) => x !== s.platform);
      to = pool.length ? pool[randInt(st, pool.length)] : s.platform;
    } else to = val(G, st, e.v, ctx);
    if (to === s.platform) return;
    s.platform = to; s.changes++;
    change.platform = 1;
  } else if (e.f === 'reverse') { s.reversed = !s.reversed; change.reverse = 1; }
  else if (e.f === 'cancel') { s.cancelled = true; change.cancel = 1; }
  else if (e.f === 'replace') {
    const m = val(G, st, e.v, ctx);
    s.sched = st.time + Math.round(m) * 60; s.delay = 0; s.cancelled = false; s.replaced++; s.number = s.number + 1000 * s.replaced;
    change.replace = 1;
  } else if (e.f === 'show') {
    syncShown(G, st, s, {});
    return;
  }
  st.board.seq = (st.board.seq || 0) + 1;
  s.pending.push({ at: st.time + (change.cancel || change.replace ? 0 : lag), seq: st.board.seq, change, v: { delay: s.delay, platform: s.platform, reversed: s.reversed, cancelled: s.cancelled } });
  fire(G, st, 'board.true', change);
}

function syncShown(G, st, s, change) {
  const oldPlat = s.shownPlatform;
  s.shown = s.delay; s.shownReversed = s.reversed; s.shownCancelled = s.cancelled;
  if (s.platform !== s.shownPlatform) { s.prevPlatform = oldPlat; s.shownPlatform = s.platform; }
  s.pending = [];
  return change;
}

// ---------------------------------------------------------------------------------------------
// Events

function eventsFor(G, hook) {
  const c = G._hooks || (G._hooks = new Map());
  if (!c.has(hook)) {
    const head = hook.split('.')[0];
    c.set(hook, G.events.filter((e) => e.on === hook || (e.on === head && hook !== head && !e.every && e.at === null)));
  }
  return c.get(hook);
}

/** Leading conditions of an event (those before its first `do`), with once/after. */
function eventReady(G, st, ev, ctx) {
  const rec = st.ev[ev.name];
  if (ev.once && rec.n > 0) return false;
  if (ev.after && !(st.ev[ev.after]?.n > 0)) return false;
  for (const s of ev.steps) {
    if (s.t === 'do') break;
    if (!cond(G, st, s.c, ctx)) return false;
  }
  return true;
}

function runEvent(G, st, ev, ctx) {
  st.ev[ev.name].n++;
  let started = false; let ok = true;
  for (const s of ev.steps) {
    if (s.t === 'do') { started = true; if (ok) apply(G, st, s.e, ctx); if (st.end && st.end.at === st.time && s.e.t === 'end') break; }
    else if (started) ok = ok && cond(G, st, s.c, ctx);
  }
}

/** Runs the events listening to a hook: ungrouped ones in order, one per group by weight. */
export function fire(G, st, hook, ctx = {}) {
  if (st.end && hook !== 'end') return;
  const evs = eventsFor(G, hook);
  if (!evs.length) return;
  const groups = new Map();
  for (const ev of evs) {
    if (st.end && hook !== 'end') return;
    if (ev.group) {
      if (!groups.has(ev.group)) groups.set(ev.group, []);
      groups.get(ev.group).push(ev);
      continue;
    }
    if (eventReady(G, st, ev, ctx)) runEvent(G, st, ev, ctx);
  }
  for (const list of groups.values()) {
    const ready = list.filter((ev) => eventReady(G, st, ev, ctx));
    if (!ready.length) continue;
    const ev = ready.length === 1 ? ready[0] : ready[weighted(st, ready.map((x) => x.weight))];
    runEvent(G, st, ev, ctx);
  }
}

function endRun(G, st, id) {
  if (st.end) return;
  const e = G.index.endings.get(id);
  st.end = { id, win: e.win, at: st.time, points: 0 };
  st.end.points = runPoints(G, st);
  st.out.push({ t: 'end', id, win: e.win });
  fire(G, st, 'end', { [id]: 1 });
}

/** The loyalty points a run earns: its ending's, plus so much for every minute in the station. */
export function runPoints(G, st) {
  if (!st.end) return 0;
  const e = G.index.endings.get(st.end.id);
  return Math.round(e.points + G.meta.perMinute * (st.time / 60));
}

// ---------------------------------------------------------------------------------------------
// Actors

export function spawnActor(G, st, id, lvl, x, y, extra = {}) {
  const d = G.index.actors.get(id);
  const a = { uid: st.uid++, def: id, lvl, x, y, hx: x, hy: y, resolve: d.resolve, next: st.time + randInt(st, d.speed), dir: 2, mode: 'idle', done: 0, until: 0, leader: 0, born: st.time, ...extra };
  st.actors.push(a);
  return a;
}

function spawnGroup(G, st, id, lvl, x, y) {
  const d = G.index.actors.get(id);
  const leader = spawnActor(G, st, id, lvl, x, y);
  if (!d.group) return leader;
  const n = d.group[0] + randInt(st, d.group[1] - d.group[0] + 1);
  leader.leader = leader.uid;
  for (let i = 1; i < n; i++) {
    const c = freeCell(G, st, lvl, (cx, cy) => cheb(cx, cy, x, y) <= 2);
    if (c === null) break;
    const L = st.levels[lvl];
    spawnActor(G, st, id, lvl, c % L.w, Math.floor(c / L.w), { leader: leader.uid });
  }
  return leader;
}

function spawnWhere(G, st, id, where, at) {
  const p = st.p; const L = st.levels[p.lvl];
  let pred;
  if (where === 'near') pred = (x, y) => { const d = cheb(x, y, p.x, p.y); return d >= 4 && d <= 10; };
  else if (where === 'far') pred = (x, y) => cheb(x, y, p.x, p.y) >= 12;
  else if (where === 'at') {
    const spots = Object.entries(L.fix).filter(([, f]) => f.id === at).map(([k]) => Number(k));
    if (!spots.length) return;
    spots.sort((a, b) => cheb(a % L.w, Math.floor(a / L.w), p.x, p.y) - cheb(b % L.w, Math.floor(b / L.w), p.x, p.y));
    const k = spots[0];
    pred = (x, y) => cheb(x, y, k % L.w, Math.floor(k / L.w)) <= 2 && !(x === p.x && y === p.y);
  } else pred = (x, y) => cheb(x, y, p.x, p.y) >= 3;
  const c = freeCell(G, st, p.lvl, pred);
  if (c === null) return;
  const a = spawnGroup(G, st, id, p.lvl, c % L.w, Math.floor(c / L.w));
  a.next = st.time + G.time.turn;
}

/** A random free floor cell of a level passing `pred`, or null. */
function freeCell(G, st, lvl, pred, items = false) {
  const L = st.levels[lvl];
  const cells = [];
  for (let k = 0; k < L.tiles.length; k++) {
    const t = G.tiles[L.tiles[k]];
    if (!t.walk || t.walkIf || t.conveyor || t.link || L.fix[k] || L.links[k] || (items && L.items[k])) continue;
    if (t.tags.includes('safe') || t.tags.includes('nospawn')) continue;
    const x = k % L.w; const y = (k - x) / L.w;
    if (lvl === st.p?.lvl && x === st.p.x && y === st.p.y) continue;
    if (!pred(x, y)) continue;
    if (st.actors && st.actors.some((a) => a.lvl === lvl && a.x === x && a.y === y && a.mode !== 'gone')) continue;
    cells.push(k);
  }
  return cells.length ? cells[randInt(st, cells.length)] : null;
}

function actorAt(st, lvl, x, y) {
  for (const a of st.actors) if (a.lvl === lvl && a.x === x && a.y === y && a.mode !== 'gone') return a;
  return null;
}

/** Whether a cell can be walked by the player (`who` = null) or an actor. */
export function walkable(G, st, lvl, x, y, who = null) {
  const L = st.levels[lvl];
  if (x < 0 || y < 0 || x >= L.w || y >= L.h) return false;
  const k = y * L.w + x;
  const t = G.tiles[L.tiles[k]];
  if (!t.walk) return false;
  if (t.walkIf && !conds(G, st, t.walkIf, { tile: L.data[k] || {} })) return false;
  const f = L.fix[k];
  if (f && !G.index.fixtures.get(f.id).walk) return false;
  if (who && (t.tags.includes('safe') || t.tags.includes('noactor'))) return false;
  if (who && L.links[k]) return false;
  return true;
}

function yieldActor(G, st, a) {
  const d = G.index.actors.get(a.def);
  if (a.mode === 'gone' || a.mode === 'calm') return;
  a.resolve = 0;
  if (st.p.held === a.uid) st.p.held = null;
  logMsg(st, `yield.${d.id}`, { actor: d.id });
  st.tally[`yield.${d.id}`] = (st.tally[`yield.${d.id}`] || 0) + 1;
  st.tally.yields = (st.tally.yields || 0) + 1;
  for (const e of d.yieldsTo) apply(G, st, e, { actor: a });
  if (d.loot && rand(st) < d.lootChance) {
    const it = pickLoot(G, st, d.loot);
    if (it) { const L = st.levels[a.lvl]; const k = a.y * L.w + a.x; (L.items[k] = L.items[k] || []).push(it); logMsg(st, 'dropped', { actor: d.id, item: it }); }
  }
  fire(G, st, `yield.${d.id}`, { actor: a });
  if (d.yields === 'leave' || d.yields === 'flee') {
    a.mode = 'gone';
  } else if (d.yields === 'step') {
    const p = st.p;
    let best = null; let bestScore = -1;
    for (const [dx, dy] of STEPS) {
      const X = a.x + dx; const Y = a.y + dy;
      if (!walkable(G, st, a.lvl, X, Y, a) || actorAt(st, a.lvl, X, Y) || (X === p.x && Y === p.y)) continue;
      const score = cheb(X, Y, p.x, p.y) * 2 + (dx !== 0 && dy !== 0 ? 0 : 1);
      if (score > bestScore) { bestScore = score; best = [X, Y]; }
    }
    if (best) { a.x = best[0]; a.y = best[1]; }
    a.mode = 'calm';
  } else a.mode = 'calm';
}

/** The field to the player, shared by every actor in a turn. */
function toPlayer(G, st) {
  const c = cache(st);
  const key = `${st.p.lvl},${st.p.x},${st.p.y},${st.turn}`;
  if (c.toPlayerKey === key) return c.toPlayer;
  const L = st.levels[st.p.lvl];
  c.toPlayer = flowField(L.w, L.h, [st.p.y * L.w + st.p.x], (x, y) => (walkable(G, st, st.p.lvl, x, y, true) || (x === st.p.x && y === st.p.y) ? 10 : 0), 400);
  c.toPlayerKey = key;
  return c.toPlayer;
}

function actorStep(G, st, a, dx, dy) {
  const X = a.x + dx; const Y = a.y + dy;
  if (!walkable(G, st, a.lvl, X, Y, a)) return false;
  if (X === st.p.x && Y === st.p.y && a.lvl === st.p.lvl) return false;
  if (actorAt(st, a.lvl, X, Y)) return false;
  a.x = X; a.y = Y;
  a.dir = dy > 0 ? 2 : dy < 0 ? 0 : dx > 0 ? 1 : 3;
  return true;
}

function wander(G, st, a, home = 0) {
  const d = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const keep = [[0, -1], [1, 0], [0, 1], [-1, 0]][a.dir];
  if (rand(st) < 0.6 && actorStep(G, st, a, keep[0], keep[1])) return;
  const order = [];
  for (let i = 0; i < 4; i++) order.push(d[(randInt(st, 4) + i) % 4]);
  for (const [dx, dy] of order) {
    if (home && cheb(a.x + dx, a.y + dy, a.hx, a.hy) > home) continue;
    if (actorStep(G, st, a, dx, dy)) return;
  }
}

function sees(G, st, a) {
  if (a.lvl !== st.p.lvl) return false;
  const d = G.index.actors.get(a.def);
  const L = st.levels[a.lvl];
  return cheb(a.x, a.y, st.p.x, st.p.y) <= d.sight && (cache(st).visible || new Set()).has(a.y * L.w + a.x);
}

function engage(G, st, a, d) {
  if (st.p.held) return;
  if (st.levels[st.p.lvl].fix[st.p.y * st.levels[st.p.lvl].w + st.p.x] && G.index.fixtures.get(st.levels[st.p.lvl].fix[st.p.y * st.levels[st.p.lvl].w + st.p.x].id).safe) return;
  a.mode = 'engaged';
  a.until = st.time + d.holds;
  a.done = 1;
  if (d.holds > 0) st.p.held = a.uid;
  logMsg(st, `engage.${d.id}`, { actor: d.id });
  st.tally[`engage.${d.id}`] = (st.tally[`engage.${d.id}`] || 0) + 1;
  for (const e of d.touch) apply(G, st, e, { actor: a });
  fire(G, st, `engage.${d.id}`, { actor: a });
}

function actorTurn(G, st, a) {
  const d = G.index.actors.get(a.def);
  const p = st.p;
  a.next = st.time + d.speed;
  if (a.mode === 'gone') return;
  const adj = a.lvl === p.lvl && cheb(a.x, a.y, p.x, p.y) === 1;
  if (d.lifetime && a.mode !== 'leaving' && a.mode !== 'engaged' && st.time - a.born > d.lifetime) a.mode = 'leaving';
  if (a.mode === 'engaged') {
    if (st.time >= a.until || !adj) {
      a.mode = 'leaving';
      if (p.held === a.uid) p.held = null;
      return;
    }
    for (const e of d.touch) apply(G, st, e, { actor: a }, 1);
    return;
  }
  if (a.mode === 'leaving') {
    // Walks away from the player, and is gone once out of sight.
    const f = toPlayer(G, st);
    const L = st.levels[a.lvl];
    let best = null; let bv = f[a.y * L.w + a.x];
    for (const [dx, dy] of STEPS) {
      const X = a.x + dx; const Y = a.y + dy;
      if (X < 0 || Y < 0 || X >= L.w || Y >= L.h) continue;
      const v = f[Y * L.w + X];
      if (v > bv && v < INF && walkable(G, st, a.lvl, X, Y, a) && !actorAt(st, a.lvl, X, Y)) { bv = v; best = [dx, dy]; }
    }
    if (best) actorStep(G, st, a, best[0], best[1]); else wander(G, st, a);
    if (!sees(G, st, a) && cheb(a.x, a.y, p.x, p.y) > 6) a.mode = 'gone';
    return;
  }
  if (a.mode === 'calm') { if (d.ai === 'wander' || d.ai === 'flock') wander(G, st, a, d.ai === 'flock' ? 4 : 0); return; }
  if (a.lvl !== p.lvl) return;
  // Steals: next to the player, a pigeon may take a sandwich.
  if (d.steals && adj && rand(st) < d.stealChance) {
    const owned = Object.keys(p.items).filter((i) => G.index.items.get(i)?.kind === d.steals && p.items[i] > 0);
    if (owned.length) {
      const it = owned[randInt(st, owned.length)];
      p.items[it]--; if (!p.items[it]) delete p.items[it];
      logMsg(st, `steal.${d.id}`, { actor: d.id, item: it });
      st.tally[`stolen.${it}`] = (st.tally[`stolen.${it}`] || 0) + 1;
      a.mode = 'gone';
      return;
    }
  }
  const ignores = anyCond(G, st, d.ignores, { actor: a });
  switch (d.ai) {
    case 'static':
      return;
    case 'queue':
      // Served, sooner or later.
      if (!a.until) a.until = st.time + 40 + randInt(st, 110);
      else if (st.time >= a.until) a.mode = 'gone';
      return;
    case 'wander':
      wander(G, st, a);
      return;
    case 'flock': {
      if (adj && rand(st) < 0.3 && d.flees) { wander(G, st, a, 5); return; }
      wander(G, st, a, 4);
      return;
    }
    case 'approach':
    case 'patrol': {
      if (!a.done && !ignores && sees(G, st, a)) {
        if (adj) { engage(G, st, a, d); return; }
        const f = toPlayer(G, st);
        const L = st.levels[a.lvl];
        const s = stepDown(f, L.w, L.h, a.x, a.y, (X, Y) => !actorAt(st, a.lvl, X, Y) && walkable(G, st, a.lvl, X, Y, a));
        if (s) { actorStep(G, st, a, s[0], s[1]); if (cheb(a.x, a.y, p.x, p.y) === 1) engage(G, st, a, d); }
        return;
      }
      wander(G, st, a, d.ai === 'patrol' ? 0 : 8);
      return;
    }
    case 'swarm': {
      if (a.leader && a.leader !== a.uid) {
        const l = st.actors.find((x) => x.uid === a.leader && x.mode !== 'gone');
        if (l && cheb(a.x, a.y, l.x, l.y) > 1) {
          const dx = Math.sign(l.x - a.x); const dy = Math.sign(l.y - a.y);
          if (actorStep(G, st, a, dx, dy) || actorStep(G, st, a, dx, 0) || actorStep(G, st, a, 0, dy)) return;
        }
        if (rand(st) < 0.4) wander(G, st, a);
      } else wander(G, st, a);
      if (adj && d.touch.length && !ignores) for (const e of d.touch) apply(G, st, e, { actor: a }, 1);
      return;
    }
    default: break;
  }
}

// ---------------------------------------------------------------------------------------------
// Items and loot

/** An item from a loot table: a rarity drawn by weight (the table's, else the game's), then an item of it. */
export function pickLoot(G, st, tableId) {
  const t = G.index.loot.get(tableId);
  if (!t) return null;
  const ids = Object.keys(t.items);
  if (!ids.length) return null;
  const rw = G.rarities.map((r) => (t.rarity ? t.rarity[r.id] ?? 0 : r.weight));
  const present = G.rarities.map((r) => ids.some((id) => G.index.items.get(id).rarity === r.id));
  const weights = rw.map((w, i) => (present[i] ? w : 0));
  if (weights.every((w) => w <= 0)) return ids[weighted(st, ids.map((id) => t.items[id]))];
  const r = G.rarities[weighted(st, weights)].id;
  const pool = ids.filter((id) => G.index.items.get(id).rarity === r);
  return pool[weighted(st, pool.map((id) => t.items[id]))];
}

// ---------------------------------------------------------------------------------------------
// The world running up to a time

function boardNext(G, st) {
  let t = Infinity;
  for (const s of st.board.services) {
    for (const pnd of s.pending) t = Math.min(t, pnd.at);
    if (s.cancelled) continue;
    const dep = effDep(s);
    for (const ph of G.phases) { const at = dep + ph.from; if (at > st.time) { t = Math.min(t, at); break; } }
  }
  return t;
}

function phaseOf(G, st, s) {
  if (s.cancelled) return 'cancelled';
  const rel = st.time - effDep(s);
  let ph = null;
  for (const x of G.phases) if (rel >= x.from) ph = x.id;
  return ph;
}

function boardUpdate(G, st) {
  st.board.services.forEach((s, i) => {
    const due = s.pending.filter((x) => x.at <= st.time);
    if (due.length) {
      // The newest change that has reached the board brings every older one with it (its snapshot
      // is the fuller): an older change that lagged more never undoes a newer one.
      const newest = due.reduce((a, b) => (b.seq > a.seq ? b : a));
      const change = {};
      for (const x of s.pending) if (x.seq <= newest.seq) Object.assign(change, x.change);
      const last = newest.v;
      s.pending = s.pending.filter((x) => x.seq > newest.seq);
      const oldPlat = s.shownPlatform;
      s.shown = last.delay; s.shownReversed = last.reversed; s.shownCancelled = last.cancelled;
      if (last.platform !== s.shownPlatform) { s.prevPlatform = oldPlat; s.shownPlatform = last.platform; }
      else delete change.platform;
      if (i === st.board.mine) fire(G, st, 'board.shown', change);
    }
    const ph = phaseOf(G, st, s);
    if (ph !== s.phase) {
      s.phase = ph;
      if (i === st.board.mine && ph) {
        // A train coming in shows its true delay and platform: the board catches up.
        if (ph !== 'cancelled' && s.pending.length && G.phases.find((x) => x.id === ph)?.board === 'sync') {
          const change = {};
          for (const x of s.pending) Object.assign(change, x.change);
          if (s.platform === s.shownPlatform) delete change.platform;
          syncShown(G, st, s, change);
          fire(G, st, 'board.shown', change);
        }
        fire(G, st, `phase.${ph}`);
      }
    }
  });
}

function drift(G, st, t) {
  const dt = t - st.lastDrift;
  if (dt <= 0) return;
  st.lastDrift = t;
  const p = st.p;
  const min = dt / 60;
  for (const s of G.stats) if (s.drift) setStat(G, st, s.id, p.stats[s.id] + s.drift * min);
  for (const id of Object.keys(p.status)) {
    const def = G.index.statuses.get(id);
    for (const e of def.tick) apply(G, st, e, {}, min);
    if (p.status[id] > 0) {
      p.status[id] -= dt;
      if (p.status[id] <= 0) endStatus(G, st, id, true);
    }
  }
  // Auras of actors near the player.
  const L = st.levels[p.lvl];
  const k = p.y * L.w + p.x;
  const safe = (L.fix[k] && G.index.fixtures.get(L.fix[k].id).safe) || G.tiles[L.tiles[k]].tags.includes('safe');
  if (safe) return;
  const vis = cache(st).visible || new Set();
  for (const a of st.actors) {
    if (a.lvl !== p.lvl || a.mode === 'gone' || a.mode === 'calm') continue;
    const d = G.index.actors.get(a.def);
    if (!d.aura || cheb(a.x, a.y, p.x, p.y) > d.aura.radius || !vis.has(a.y * L.w + a.x)) continue;
    if (anyCond(G, st, d.aura.unless, { actor: a })) continue;
    for (const e of d.aura.effects) apply(G, st, e, { actor: a }, dt / G.time.turn);
  }
}

function endStatus(G, st, id, expired) {
  const def = G.index.statuses.get(id);
  delete st.p.status[id];
  if (expired) for (const e of def.ends) apply(G, st, e);
}

/** Runs the world from st.time up to `until`. */
function advance(G, st, until) {
  if (st.lastDrift === undefined) st.lastDrift = st.time;
  let guard = 0;
  while (!st.end && guard++ < 100000) {
    let t = Infinity;
    for (const a of st.actors) if (a.lvl === st.p.lvl && a.mode !== 'gone' && a.next < t) t = a.next;
    for (const ev of G.events) { const r = st.ev[ev.name]; if (r.next !== null && r.next < t) t = r.next; }
    t = Math.min(t, boardNext(G, st), st.gbNext);
    if (t > until) break;
    t = Math.max(t, st.time);
    drift(G, st, t);
    st.time = t;
    if (st.gbNext <= t) { gbStep(G.gb, st.graph, st.gb); st.gbNext += G.time.gbEvery; }
    boardUpdate(G, st);
    for (const ev of G.events) {
      const r = st.ev[ev.name];
      if (r.next === null || r.next > t) continue;
      r.next = ev.every ? t + ev.every + (ev.jitter ? randInt(st, ev.jitter + 1) : 0) : null;
      if (eventReady(G, st, ev, {})) runEvent(G, st, ev, {});
      if (st.end) break;
    }
    const due = st.actors.filter((a) => a.lvl === st.p.lvl && a.mode !== 'gone' && a.next <= t).sort((a, b) => a.next - b.next || a.uid - b.uid);
    for (const a of due) { if (st.end) break; actorTurn(G, st, a); }
  }
  drift(G, st, until);
  if (!st.end) st.time = Math.max(st.time, until);
  // The gone are forgotten.
  if (st.actors.some((a) => a.mode === 'gone')) st.actors = st.actors.filter((a) => a.mode !== 'gone');
}

// ---------------------------------------------------------------------------------------------
// Sight

export function updateSight(G, st) {
  const p = st.p; const L = st.levels[p.lvl];
  const def = G.levels[p.lvl];
  const opaque = (x, y) => {
    const k = y * L.w + x;
    const t = G.tiles[L.tiles[k]];
    if (!t.see) return true;
    const f = L.fix[k];
    return !!(f && !G.index.fixtures.get(f.id).see);
  };
  const vis = fovCells(L.w, L.h, p.x, p.y, def.sight, opaque);
  for (const k of vis) L.seen[k] = 1;
  cache(st).visible = vis;
  return vis;
}

export const visible = (st) => cache(st).visible || new Set();

// ---------------------------------------------------------------------------------------------
// Commands

function costOfMove(G, st, x, y) {
  const p = st.p; const L = st.levels[p.lvl]; const k = y * L.w + x;
  const t = G.tiles[L.tiles[k]];
  let c = G.time.turn * t.cost;
  for (const id of Object.keys(p.status)) c *= G.index.statuses.get(id).costMul;
  if (t.tags.includes('stairs') && G.time.luggage) c *= 1 + luggage(G, st) * G.time.luggage;
  if (G.time.crowdMap) {
    const m = G.gb.map(G.time.crowdMap); const place = L.place[k];
    if (m !== null && place >= 0) c *= 1 + Math.min(1, st.gb.maps[m][place] * (G.time.crowdCost || 0));
  }
  return Math.max(1, Math.round(c));
}

function moveTo(G, st, x, y) {
  const p = st.p; const L = st.levels[p.lvl];
  p.px = p.x; p.py = p.y;
  p.x = x; p.y = y;
  p.moved++;
  const k = y * L.w + x;
  const t = G.tiles[L.tiles[k]];
  fire(G, st, `enter.${t.id}`, { tile: L.data[k] || {} });
  if (st.end) return;
  if (L.fix[k]) fire(G, st, `enter.${L.fix[k].id}`, { tile: L.data[k] || {} });
  // Items: those marked `auto` are picked up as they are stepped on.
  const here = L.items[k];
  if (here && here.length) {
    for (const id of [...here]) {
      if (!G.index.items.get(id).auto) continue;
      here.splice(here.indexOf(id), 1);
      pickUp(G, st, id);
    }
    if (!here.length) delete L.items[k];
    else logMsg(st, 'here', { item: here[0], n: here.length });
  }
  // Links to another level.
  const link = L.links[k];
  if (link && link.to && !p.linked) {
    const [lvl, idx] = link.to;
    const T = st.levels[lvl];
    p.lvl = lvl; p.x = idx % T.w; p.y = Math.floor(idx / T.w); p.px = p.x; p.py = p.y;
    p.linked = true;
    p.held = null;
    for (const a of st.actors) if (a.lvl === lvl && a.next < st.time) a.next = st.time + randInt(st, G.time.turn);
    const first = !st.seenLevels.includes(lvl);
    if (first) st.seenLevels.push(lvl);
    st.out.push({ t: 'level', id: T.id, first });
    logMsg(st, `level.${T.id}`, {});
    updateSight(G, st);
    fire(G, st, `level.${T.id}`, { first: first ? 1 : 0 });
  } else if (!link) p.linked = false;
}

function pickUp(G, st, id) {
  const it = G.index.items.get(id);
  if (it.kind === 'money') { for (const e of it.use) apply(G, st, e); }
  else st.p.items[id] = (st.p.items[id] || 0) + 1;
  logMsg(st, 'got', { item: id });
  st.out.push({ t: 'loot', item: id });
  st.tally[`got.${id}`] = (st.tally[`got.${id}`] || 0) + 1;
  st.tally[`rarity.${it.rarity}`] = (st.tally[`rarity.${it.rarity}`] || 0) + 1;
}

/** Conveyors (moving walkways, escalators) carry the player one cell after each command. */
function conveyor(G, st) {
  const p = st.p; const L = st.levels[p.lvl];
  const t = G.tiles[L.tiles[p.y * L.w + p.x]];
  if (!t.conveyor || st.end) return;
  const [dx, dy] = t.conveyor;
  const X = p.x + dx; const Y = p.y + dy;
  if (!walkable(G, st, p.lvl, X, Y)) return;
  if (actorAt(st, p.lvl, X, Y)) return;
  st.tally.carried = (st.tally.carried || 0) + 1;
  moveTo(G, st, X, Y);
}

function adjacentActor(st, at) {
  if (!at) return null;
  const p = st.p;
  const [x, y] = at;
  if (cheb(x, y, p.x, p.y) !== 1) return null;
  return actorAt(st, p.lvl, x, y);
}

/** The fixture a command means: under the player, else at `at` if adjacent, else the first adjacent one. */
function fixtureFor(G, st, at) {
  const p = st.p; const L = st.levels[p.lvl];
  const here = L.fix[p.y * L.w + p.x];
  if (!at && here) return { k: p.y * L.w + p.x, f: here };
  const cands = at ? [at] : STEPS.map(([dx, dy]) => [p.x + dx, p.y + dy]);
  for (const [x, y] of cands) {
    if (x < 0 || y < 0 || x >= L.w || y >= L.h || cheb(x, y, p.x, p.y) > 1) continue;
    const f = L.fix[y * L.w + x];
    if (f) return { k: y * L.w + x, f };
  }
  return here ? { k: p.y * L.w + p.x, f: here } : null;
}

/** Why a command cannot be done now (a message key), or null. */
export function check(G, st, cmd) {
  const p = st.p;
  if (st.end) return 'over';
  switch (cmd.t) {
    case 'move': {
      const [dx, dy] = cmd.d || [];
      if (![-1, 0, 1].includes(dx) || ![-1, 0, 1].includes(dy) || (!dx && !dy)) return 'bad';
      return null;
    }
    case 'wait': case 'quit': return null;
    case 'act': {
      const a = G.index.actions.get(cmd.a);
      if (!a) return 'bad';
      if (!conds(G, st, a.if)) return 'cannot';
      if (a.target === 'actor' && !adjacentActor(st, cmd.at)) return 'no-target';
      return null;
    }
    case 'use': {
      const it = G.index.items.get(cmd.item);
      if (!it || !(p.items[cmd.item] > 0)) return 'no-item';
      if (!conds(G, st, it.if)) return 'cannot';
      return null;
    }
    case 'interact': {
      const fx = fixtureFor(G, st, cmd.at);
      if (!fx) return 'no-fixture';
      const f = G.index.fixtures.get(fx.f.id);
      if (f.uses && fx.f.uses >= f.uses) return 'used-up';
      if (f.price && p.money < f.price) return 'no-money';
      if (!conds(G, st, f.if)) return `refused.${f.id}`;
      return null;
    }
    case 'buy': {
      const fx = fixtureFor(G, st, cmd.at);
      if (!fx) return 'no-fixture';
      const f = G.index.fixtures.get(fx.f.id);
      if (!f.shop.includes(cmd.item)) return 'not-sold';
      if (p.money < G.index.items.get(cmd.item).price) return 'no-money';
      if (!conds(G, st, f.if)) return `refused.${f.id}`;
      return null;
    }
    case 'pick': {
      const L = st.levels[p.lvl];
      return (L.items[p.y * L.w + p.x] || []).length ? null : 'nothing';
    }
    case 'toggle': {
      const s = G.index.statuses.get(cmd.status);
      if (!s || !s.toggle) return 'bad';
      if (p.status[cmd.status] === undefined && !conds(G, st, s.if)) return 'cannot';
      return null;
    }
    default: return 'bad';
  }
}

/**
 * Plays a command: { t: 'move', d: [dx, dy] } · { t: 'wait' } · { t: 'act', a, at: [x, y] } ·
 * { t: 'use', item } · { t: 'interact', at? } · { t: 'buy', item, at? } · { t: 'pick' } ·
 * { t: 'toggle', status } · { t: 'quit' }.
 * Returns { ok, why } and fills st.out with what the interface should show.
 */
export function act(G, st, cmd) {
  st.out = [];
  const why = check(G, st, cmd);
  if (why) return { ok: false, why };
  st.cmds.push(cmd);
  st.turn++;
  const p = st.p;
  const L = () => st.levels[p.lvl];
  let cost = G.time.turn;
  const tally = (k) => { st.tally[k] = (st.tally[k] || 0) + 1; };
  switch (cmd.t) {
    case 'move': {
      let [dx, dy] = cmd.d;
      // Stumbling: a status may send a step astray.
      for (const id of Object.keys(p.status)) {
        const s = G.index.statuses.get(id);
        if (s.stumble && rand(st) < s.stumble) { const d = STEPS[randInt(st, 8)]; dx = d[0]; dy = d[1]; tally('stumbles'); break; }
      }
      p.dir = dy > 0 ? 2 : dy < 0 ? 0 : dx > 0 ? 1 : 3;
      const X = p.x + dx; const Y = p.y + dy;
      const other = actorAt(st, p.lvl, X, Y);
      if (p.held) {
        const h = st.actors.find((a) => a.uid === p.held);
        if (h && h.mode === 'engaged' && cheb(h.x, h.y, p.x, p.y) === 1 && other !== h) {
          logMsg(st, `held.${h.def}`, { actor: h.def });
          tally('held');
          break;
        }
        p.held = null;
      }
      if (other && (other.mode === 'calm' || !G.index.actors.get(other.def).blocks) && walkable(G, st, p.lvl, X, Y)) {
        // Swaps places with someone who has made way.
        other.x = p.x; other.y = p.y;
        cost = costOfMove(G, st, X, Y);
        moveTo(G, st, X, Y);
        break;
      }
      if (other) {
        const bump = G.actions.find((a) => a.bump && conds(G, st, a.if));
        if (bump) { cost = doAction(G, st, bump, other); break; }
        logMsg(st, 'blocked', { actor: other.def });
        break;
      }
      if (!walkable(G, st, p.lvl, X, Y)) {
        const k = Y * L().w + X;
        const t = X >= 0 && Y >= 0 && X < L().w && Y < L().h ? G.tiles[L().tiles[k]] : null;
        if (t) fire(G, st, `bump.${t.id}`, { tile: L().data[k] || {} });
        logMsg(st, t && L().fix[k] ? `bump.${L().fix[k].id}` : t ? `bump.${t.id}` : 'bump', {});
        cost = 0;
        break;
      }
      if (dx && dy && (!walkable(G, st, p.lvl, p.x + dx, p.y) || !walkable(G, st, p.lvl, p.x, p.y + dy))) { cost = 0; logMsg(st, 'corner', {}); break; }
      cost = costOfMove(G, st, X, Y);
      tally('moves');
      moveTo(G, st, X, Y);
      break;
    }
    case 'wait': {
      tally('waits');
      const fx = L().fix[p.y * L().w + p.x];
      if (fx) {
        const f = G.index.fixtures.get(fx.id);
        if (f.sit && conds(G, st, f.if)) { for (const e of f.use) apply(G, st, e); tally(`sit.${f.id}`); tally('sits'); }
      }
      break;
    }
    case 'act': {
      const a = G.index.actions.get(cmd.a);
      cost = doAction(G, st, a, a.target === 'actor' ? adjacentActor(st, cmd.at) : null);
      break;
    }
    case 'use': {
      const it = G.index.items.get(cmd.item);
      if (!it.keep) { p.items[it.id]--; if (!p.items[it.id]) delete p.items[it.id]; }
      for (const e of it.use) apply(G, st, e);
      cost = it.cost;
      tally(`use.${it.id}`); tally('uses');
      logMsg(st, `use.${it.id}`, { item: it.id });
      fire(G, st, `use.${it.id}`);
      break;
    }
    case 'interact': {
      const fx = fixtureFor(G, st, cmd.at);
      const f = G.index.fixtures.get(fx.f.id);
      p.money -= f.price;
      fx.f.uses++;
      for (const e of f.use) apply(G, st, e, { tile: L().data[fx.k] || {} });
      cost = f.cost;
      tally(`fixture.${f.id}`);
      logMsg(st, `use.${f.id}`, {});
      fire(G, st, `use.${f.id}`, { tile: L().data[fx.k] || {} });
      break;
    }
    case 'buy': {
      const it = G.index.items.get(cmd.item);
      p.money -= it.price;
      p.items[it.id] = (p.items[it.id] || 0) + 1;
      tally(`buy.${it.id}`); tally('buys');
      logMsg(st, 'bought', { item: it.id, price: it.price });
      const fx = fixtureFor(G, st, cmd.at);
      fire(G, st, `use.${fx.f.id}`, { buy: 1 });
      break;
    }
    case 'pick': {
      const k = p.y * L().w + p.x;
      const id = L().items[k].shift();
      if (!L().items[k].length) delete L().items[k];
      pickUp(G, st, id);
      cost = Math.round(G.time.turn / 2);
      break;
    }
    case 'toggle': {
      if (p.status[cmd.status] !== undefined) { delete p.status[cmd.status]; logMsg(st, `off.${cmd.status}`, {}); }
      else { p.status[cmd.status] = -1; logMsg(st, `on.${cmd.status}`, {}); }
      cost = Math.round(G.time.turn / 2);
      tally(`toggle.${cmd.status}`);
      break;
    }
    case 'quit':
      if (G.quit) endRun(G, st, G.quit);
      cost = 0;
      break;
    default: break;
  }
  if (!st.end && cost > 0) {
    p.next = st.time + cost;
    advance(G, st, p.next);
    conveyor(G, st);
  }
  if (!st.end) fire(G, st, 'turn');
  updateSight(G, st);
  return { ok: true, cost };
}

/** A social action on an actor (or on oneself). Returns its cost in seconds. */
function doAction(G, st, a, target) {
  const p = st.p;
  st.tally[`act.${a.id}`] = (st.tally[`act.${a.id}`] || 0) + 1;
  st.tally.acts = (st.tally.acts || 0) + 1;
  for (const e of a.self) apply(G, st, e, { actor: target });
  let mul = 1; let chance = a.chance;
  for (const b of a.bonus) if (conds(G, st, b.if, { actor: target })) { mul *= b.mul; chance += b.chance; }
  if (!target) {
    if (rand(st) < chance) for (const e of a.success) apply(G, st, e); else for (const e of a.fail) apply(G, st, e);
    logMsg(st, `act.${a.id}`, {});
    fire(G, st, `act.${a.id}`);
    return a.cost;
  }
  const d = G.index.actors.get(target.def);
  if (target.mode === 'calm') { logMsg(st, 'calm', { actor: d.id }); return a.cost; }
  if (d.immune.includes(a.id) || a.tags.some((t) => d.immune.includes(t))) {
    logMsg(st, `immune.${d.id}`, { actor: d.id, action: a.id });
    st.tally[`immune.${a.id}`] = (st.tally[`immune.${a.id}`] || 0) + 1;
    for (const e of d.retort) apply(G, st, e, { actor: target });
    return a.cost;
  }
  const weak = d.weak[a.id] ?? 1;
  const ok = rand(st) < Math.min(1, chance * (weak >= 1 ? 1 : 0.5 + weak / 2));
  if (ok) {
    target.resolve -= a.power * weak * mul;
    for (const e of a.success) apply(G, st, e, { actor: target });
    logMsg(st, `hit.${a.id}`, { actor: d.id, action: a.id, left: Math.max(0, target.resolve) });
    if (a.frees && p.held === target.uid) { p.held = null; target.mode = 'leaving'; }
    if (a.passes) {
      // Slips past: the two swap places.
      const ox = p.x; const oy = p.y;
      if (walkable(G, st, p.lvl, target.x, target.y)) { const tx = target.x; const ty = target.y; target.x = ox; target.y = oy; moveTo(G, st, tx, ty); }
    }
    if (target.resolve <= 0) yieldActor(G, st, target);
  } else {
    for (const e of a.fail) apply(G, st, e, { actor: target });
    for (const e of d.retort) apply(G, st, e, { actor: target });
    logMsg(st, `miss.${a.id}`, { actor: d.id, action: a.id });
  }
  fire(G, st, `act.${a.id}`, { actor: target });
  return a.cost;
}

// ---------------------------------------------------------------------------------------------
// Saves and replays

export function save(st) {
  return { game: st.game, v: st.v, seed: st.seed, cls: st.cls, perks: st.perks, cmds: st.cmds.slice() };
}

export function load(G, data) {
  if (data.game !== G.id) throw new CommandError(`this save is of ${data.game}, not ${G.id}`);
  const st = newRun(G, { seed: data.seed, cls: data.cls, perks: data.perks });
  for (const c of data.cmds) {
    const r = act(G, st, c);
    if (!r.ok) throw new CommandError(`the save does not replay: ${JSON.stringify(c)} (${r.why}) at command ${st.turn}`);
  }
  return st;
}

export { fingerprint };
