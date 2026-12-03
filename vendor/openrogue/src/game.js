// Loading a game folder, the way Lilienstern, OpenColumns and OpenCurator load one:
//
//   game.toml     the world: stats, tiles, fixtures, items and loot, statuses, the player's
//                 actions, the actors, the endings, the classes and perks, the board and its
//                 services, GlassBox maps, the levels and their modules (prefabs with
//                 connectors); `include` adds more files of the same kind
//   params.toml   its numbers, used as $name in game.toml, the included files and the scripts
//   *.gbx         GlassBox rules (unitRule, mapRule, agentRule) run on the station's places
//   *.rog         event scripts (src/script.js)
//   i18n/<lang>.toml  the texts, one table per language (src/i18n.js)
//
// `loadGame(read, opts)` takes a function that reads a file of the folder by name (from disk in
// Node, by fetch in a browser) and gives back the game, checked: every error names its file and
// the key. `opts.params` overrides parameters.
import { parseToml, TomlError } from './toml.js';
import { readParams, applyParams, substitute } from './params.js';
import { Rules, compile, GlassBoxError } from './glassbox.js';
import { parseConds, parseEffects, ExprError } from './expr.js';
import { compileEvents } from './script.js';

export class GameError extends Error {
  constructor(errors) {
    super(errors.length === 1 ? errors[0] : `${errors.length} problems:\n  ${errors.join('\n  ')}`);
    this.errors = errors;
  }
}

const ID = /^[a-z0-9_][a-z0-9_-]{0,47}$/i;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

/** What a game.toml may leave out. */
export const DEFAULTS = {
  time: { turn: 10, gb_every: 60, clock: [1080, 1080], sight: 8 },
  board: { lag: [60, 240], app: null, others: 5 },
  service: { lead: [1200, 1800], coaches: 8, initial_delay: [0, 0] },
  legend: {
    '#': { tile: 'wall' },
    '.': { tile: 'floor' },
    '+': { connector: true },
    ' ': { tile: null },
  },
  rarities: [
    { id: 'common', weight: 60, color: '#f4f4f4' },
    { id: 'magic', weight: 25, color: '#5aa0ff' },
    { id: 'rare', weight: 12, color: '#ffd84a' },
    { id: 'legendary', weight: 3, color: '#ff9a2a' },
  ],
};

const AIS = ['static', 'wander', 'approach', 'swarm', 'flock', 'patrol', 'queue'];
const YIELDS = ['step', 'leave', 'flee', 'calm'];
const TARGETS = ['self', 'actor', 'tile'];

/** Reads a game folder. `read(name)` gives a file's text (or a promise of it). */
export async function loadGame(read, opts = {}) {
  const errors = [];
  const at = (file, line) => (line ? `${file}:${line}` : file);
  const bad = (file, lines, key, msg) => errors.push(`${at(file, lines?.get(key))}: ${key}: ${msg}`);

  // Parameters, then game.toml and its includes with them filled in.
  let params = {};
  try { params = readParams(await read('params.toml'), 'params.toml'); } catch (e) {
    if (!/ENOENT|404/.test(String(e.message))) throw e;
  }
  params = applyParams(params, opts.params || {});
  const docs = [];
  const readToml = async (file) => {
    const text = substitute(params, file, await read(file));
    const { value, lines } = parseToml(text, file);
    docs.push({ file, value, lines });
    for (const inc of list(value.include)) if (inc) await readToml(inc);
  };
  await readToml('game.toml');
  const root = docs[0].value;

  // Arrays of tables from every file, each item remembering where it came from.
  const all = (key) => docs.flatMap((d) => list(d.value[key]).map((x, i) => ({ x, file: d.file, lines: d.lines, key: `${key}.${i}` })));
  const table = (key) => {
    const out = {};
    for (const d of docs) if (isObj(d.value[key])) Object.assign(out, d.value[key]);
    return out;
  };
  const num = (v, d) => (v === undefined ? d : v);
  const range = (v, d) => (v === undefined ? d : Array.isArray(v) ? [v[0], v[v.length - 1]] : [v, v]);

  const G = {
    id: root.id || 'game', name: root.name || 'Untitled', version: root.version || '0.0.0', description: root.description || '',
    params, languages: list(root.languages || ['en']), language: root.default_language || list(root.languages || ['en'])[0],
    startLevel: root.start_level || null,
  };
  const time = { ...DEFAULTS.time, ...table('time') };
  G.time = {
    turn: time.turn, gbEvery: time.gb_every, clock: range(time.clock, DEFAULTS.time.clock), sight: time.sight,
    luggage: num(time.luggage_stairs, 0), crowdMap: time.crowd_map || null, crowdCost: num(time.crowd_cost, 0),
  };

  // Declarations by id, checked for duplicates.
  const declare = (key, fn) => {
    const out = [];
    const ids = new Set();
    for (const it of all(key)) {
      const { x, file, lines } = it;
      if (!isObj(x) || typeof x.id !== 'string' || !ID.test(x.id)) { bad(file, lines, it.key, 'needs an id (letters, digits, - and _)'); continue; }
      if (ids.has(x.id)) { bad(file, lines, `${it.key}.id`, `${x.id} is declared twice`); continue; }
      ids.add(x.id);
      try { const d = fn(x, it); if (d) out.push(d); } catch (e) { errors.push(e instanceof ExprError || e instanceof TomlError ? e.message : `${at(file, lines.get(it.key))}: ${it.key} (${x.id}): ${e.message}`); }
    }
    return out;
  };

  G.stats = declare('stat', (s) => ({ id: s.id, min: num(s.min, 0), max: num(s.max, 100), start: num(s.start, 0), drift: num(s.drift, 0), hud: s.hud || 'bar', color: s.color || '#ccc', bad: s.bad === true, icon: s.icon || s.id }));
  G.tiles = declare('tile', (t) => ({
    id: t.id, glyph: t.glyph || '?', walk: t.walk !== false, see: t.see !== false, cost: num(t.cost, 1), tags: list(t.tags),
    conveyor: t.conveyor || null, walkIfSrc: t.walk_if || null, light: t.light || null, sprite: t.sprite || t.id, autotile: t.autotile || null, link: t.link === true, color: t.color || null,
  }));
  G.rarities = all('rarity').length ? declare('rarity', (r) => ({ id: r.id, weight: num(r.weight, 1), color: r.color || '#fff' })) : DEFAULTS.rarities.map((r) => ({ ...r }));
  G.kinds = new Set();
  const itemSrc = all('item');
  for (const { x } of itemSrc) if (isObj(x) && x.kind) G.kinds.add(x.kind);
  G.endings = declare('ending', (e) => ({ id: e.id, win: e.win === true, points: num(e.points, 0) }));
  G.maps = declare('map', (m) => ({ id: m.id, decay: num(m.decay, 0), diffuse: num(m.diffuse, 0), min: num(m.min, 0), max: m.max === undefined ? Infinity : m.max }));

  // Names the effects may use, so that a typo is an error when the game loads.
  const names = {
    stats: new Set(G.stats.map((s) => s.id)),
    items: new Set(itemSrc.filter((i) => isObj(i.x)).map((i) => i.x.id)),
    kinds: G.kinds,
    actors: new Set(all('actor').filter((i) => isObj(i.x)).map((i) => i.x.id)),
    statuses: new Set(all('status').filter((i) => isObj(i.x)).map((i) => i.x.id)),
    endings: new Set(G.endings.map((e) => e.id)),
    maps: new Set(G.maps.map((m) => m.id)),
    loot: new Set(all('loot').filter((i) => isObj(i.x)).map((i) => i.x.id)),
    fixtures: new Set(all('fixture').filter((i) => isObj(i.x)).map((i) => i.x.id)),
  };
  G.names = names;
  const conds = (src, file, lines, key) => parseConds(src, file, lines?.get(key) || 0);
  const effects = (src, file, lines, key) => parseEffects(src, file, lines?.get(key) || 0, names);

  for (const t of G.tiles) {
    const it = all('tile').find((i) => i.x.id === t.id);
    t.walkIf = t.walkIfSrc ? conds(t.walkIfSrc, it.file, it.lines, `${it.key}.walk_if`) : null;
  }
  G.tileIndex = new Map(G.tiles.map((t, i) => [t.id, i]));

  G.items = declare('item', (x, { file, lines, key }) => {
    if (!x.kind) throw new Error('needs a kind');
    if (!G.rarities.some((r) => r.id === (x.rarity || G.rarities[0].id))) throw new Error(`rarity ${x.rarity} is not declared`);
    return {
      id: x.id, kind: x.kind, rarity: x.rarity || G.rarities[0].id, weight: num(x.weight, 0), price: num(x.price, 0), keep: x.keep === true,
      use: effects(x.use, file, lines, `${key}.use`), if: conds(x.if, file, lines, `${key}.if`), cost: num(x.cost, G.time.turn), sprite: x.sprite || x.id,
      auto: x.auto === true, tags: list(x.tags),
    };
  });
  G.loot = declare('loot', (x) => {
    const picks = isObj(x.items) ? x.items : {};
    for (const id of Object.keys(picks)) if (!names.items.has(id)) throw new Error(`there is no item ${id}`);
    return { id: x.id, items: picks, rarity: isObj(x.rarity) ? x.rarity : null };
  });
  G.statuses = declare('status', (x, { file, lines, key }) => ({
    id: x.id, seconds: num(x.seconds, 600), costMul: num(x.cost_mul, 1), stumble: num(x.stumble, 0), immune: list(x.immune),
    if: conds(x.if, file, lines, `${key}.if`), tick: effects(x.tick, file, lines, `${key}.tick`), ends: effects(x.ends, file, lines, `${key}.ends`), hud: x.hud !== false, toggle: x.toggle === true,
  }));
  G.fixtures = declare('fixture', (x, { file, lines, key }) => {
    for (const s of list(x.shop)) if (!names.items.has(s)) throw new Error(`shop: there is no item ${s}`);
    return {
      id: x.id, sprite: x.sprite || x.id, walk: x.walk === true, see: x.see !== false, use: effects(x.use, file, lines, `${key}.use`),
      if: conds(x.if, file, lines, `${key}.if`), price: num(x.price, 0), cost: num(x.cost, G.time.turn), uses: num(x.uses, 0),
      shop: list(x.shop), safe: x.safe === true, light: x.light || null, hidden: x.hidden === true, sit: x.sit === true,
    };
  });
  G.actions = declare('action', (x, { file, lines, key }) => {
    const target = x.target || 'actor';
    if (!TARGETS.includes(target)) throw new Error(`target is one of ${TARGETS.join(', ')}`);
    return {
      id: x.id, key: x.key || null, target, cost: num(x.cost, G.time.turn), power: num(x.power, 0), chance: num(x.chance, 1),
      self: effects(x.self, file, lines, `${key}.self`), success: effects(x.success, file, lines, `${key}.success`), fail: effects(x.fail, file, lines, `${key}.fail`),
      if: conds(x.if, file, lines, `${key}.if`), tags: list(x.tags), bump: x.bump === true, frees: x.frees === true, passes: x.passes === true,
      bonus: list(x.bonus).map((b, i) => ({ if: conds(b.if, file, lines, `${key}.bonus.${i}.if`), mul: num(b.mul, 1), chance: num(b.chance, 0) })),
      sprite: x.sprite || x.id,
    };
  });
  const actionIds = new Set(G.actions.map((a) => a.id));
  G.actors = declare('actor', (x, { file, lines, key }) => {
    const ai = x.ai || 'wander';
    if (!AIS.includes(ai)) throw new Error(`ai is one of ${AIS.join(', ')}`);
    const yields = x.yields || 'step';
    if (!YIELDS.includes(yields)) throw new Error(`yields is one of ${YIELDS.join(', ')}`);
    const weak = isObj(x.weak) ? x.weak : {};
    for (const a of Object.keys(weak)) if (!actionIds.has(a)) throw new Error(`weak: there is no action ${a}`);
    if (x.loot && !names.loot.has(x.loot)) throw new Error(`there is no loot table ${x.loot}`);
    const aura = isObj(x.aura) ? { radius: num(x.aura.radius, 2), effects: effects(x.aura.effects, file, lines, `${key}.aura.effects`), unless: conds(x.aura.unless, file, lines, `${key}.aura.unless`) } : null;
    return {
      id: x.id, sprite: x.sprite || x.id, resolve: num(x.resolve, 10), speed: num(x.speed, G.time.turn), ai, sight: num(x.sight, 6), blocks: x.blocks !== false,
      touch: effects(x.touch, file, lines, `${key}.touch`), aura, weak, immune: list(x.immune), yields, loot: x.loot || null, lootChance: num(x.loot_chance, 0),
      holds: num(x.holds, 0), steals: x.steals || null, stealChance: num(x.steal_chance, 0.3), group: isObj(x.group) ? range([x.group.min, x.group.max], [1, 1]) : null,
      ignores: conds(x.ignores, file, lines, `${key}.ignores`), once: x.once !== false, retort: effects(x.retort, file, lines, `${key}.retort`),
      yieldsTo: effects(x.on_yield, file, lines, `${key}.on_yield`), lifetime: num(x.lifetime, 0), hidden: x.hidden === true, home: x.home || null, flees: x.flees === true,
    };
  });
  G.perks = declare('perk', (x, { file, lines, key }) => ({ id: x.id, cost: num(x.cost, 0), start: effects(x.start, file, lines, `${key}.start`), hidden: x.hidden === true, card: x.card !== false }));
  const perkIds = new Set(G.perks.map((p) => p.id));
  G.classes = declare('class', (x, { file, lines, key }) => {
    for (const k of Object.keys(x.stats || {})) if (!names.stats.has(k)) throw new Error(`stats: there is no stat ${k}`);
    for (const k of Object.keys(x.max || {})) if (!names.stats.has(k)) throw new Error(`max: there is no stat ${k}`);
    for (const k of Object.keys(x.items || {})) if (!names.items.has(k)) throw new Error(`items: there is no item ${k}`);
    return {
      id: x.id, sprite: x.sprite || x.id, stats: x.stats || {}, max: x.max || {}, money: num(x.money, 0), items: x.items || {}, perks: list(x.perks),
      luggage: num(x.luggage, 0), unlock: num(x.unlock, 0), start: effects(x.start, file, lines, `${key}.start`), statuses: list(x.statuses),
    };
  });
  if (!G.classes.length) errors.push('game.toml: needs at least one [[class]]');
  G.destinations = declare('destination', (x) => ({
    id: x.id, name: x.name || x.id, weight: num(x.weight, 1), platforms: list(x.platforms), train: x.train || 'Train', numbers: range(x.numbers, [100, 999]), coaches: num(x.coaches, 0), via: list(x.via),
  }));
  G.phases = declare('phase', (x) => ({ id: x.id, from: num(x.from, 0), board: x.board || null })).sort((a, b) => a.from - b.from);

  const board = { ...DEFAULTS.board, ...table('board') };
  G.board = { lag: range(board.lag, DEFAULTS.board.lag), others: board.others, app: null };
  if (isObj(board.app)) {
    const it = docs.find((d) => isObj(d.value.board?.app)) || docs[0];
    G.board.app = { stat: board.app.stat, min: num(board.app.min, 1), unless: conds(board.app.unless, it.file, it.lines, 'board.app.unless'), also: conds(board.app.also, it.file, it.lines, 'board.app.also'), reveals: list(board.app.reveals || ['delay', 'platform', 'cancelled']), lag: num(board.app.lag, 0) };
    if (!names.stats.has(G.board.app.stat)) bad(it.file, it.lines, 'board.app.stat', `there is no stat ${board.app.stat}`);
  }
  const svc = { ...DEFAULTS.service, ...table('service') };
  G.service = { lead: range(svc.lead, DEFAULTS.service.lead), coaches: svc.coaches, initialDelay: range(svc.initial_delay, [0, 0]) };

  const meta = table('meta');
  G.meta = { perMinute: num(meta.per_minute, 0), slots: num(meta.slots, 1), key: meta.key || `${G.id}:card` };
  G.vars = table('vars');

  // Levels and modules.
  const legendDefault = { ...DEFAULTS.legend, ...table('legend') };
  G.legend = legendDefault;
  G.modules = declare('module', (x, { file, lines, key }) => {
    if (typeof x.map !== 'string') throw new Error('needs a map (a multi-line string)');
    const rows = x.map.replace(/^\n/, '').replace(/\n$/, '').split('\n');
    const w = Math.max(...rows.map((r) => r.length));
    const lvl = all('level').find((l) => isObj(l.x) && list(x.levels)[0] === l.x.id);
    const legend = { ...legendDefault, ...(lvl && isObj(lvl.x.legend) ? lvl.x.legend : {}), ...(isObj(x.legend) ? x.legend : {}) };
    for (const r of rows) for (const ch of r) if (!(ch in legend)) throw new Error(`map: ${JSON.stringify(ch)} is not in the legend`);
    for (const [ch, l] of Object.entries(legend)) {
      if (!isObj(l)) throw new Error(`legend ${JSON.stringify(ch)} is not a table`);
      if (l.tile && !G.tileIndex.has(l.tile)) throw new Error(`legend ${JSON.stringify(ch)}: there is no tile ${l.tile}`);
      if (l.fixture && !names.fixtures.has(l.fixture)) throw new Error(`legend ${JSON.stringify(ch)}: there is no fixture ${l.fixture}`);
      if (l.actor && !names.actors.has(l.actor)) throw new Error(`legend ${JSON.stringify(ch)}: there is no actor ${l.actor}`);
      if (l.item && !names.items.has(l.item)) throw new Error(`legend ${JSON.stringify(ch)}: there is no item ${l.item}`);
      if (l.loot && !names.loot.has(l.loot)) throw new Error(`legend ${JSON.stringify(ch)}: there is no loot table ${l.loot}`);
    }
    // Every connector must open onto a cell one can walk: not a wall, nor a fixture in the way.
    const walkCell = (ch) => {
      const l = legend[ch];
      if (!l || l.connector) return false;
      const t = l.tile && G.tiles[G.tileIndex.get(l.tile)];
      const f = l.fixture && all('fixture').find((i) => i.x.id === l.fixture)?.x;
      return !!t && t.walk && (!f || f.walk === true);
    };
    rows.forEach((r, y) => [...r].forEach((ch, cx) => {
      if (!legend[ch] || !legend[ch].connector) return;
      const inner = y === 0 ? rows[1]?.[cx] : y === rows.length - 1 ? rows[y - 1]?.[cx] : cx === 0 ? r[1] : cx === w - 1 ? r[cx - 1] : null;
      if (inner === null) throw new Error(`map: the connector at row ${y + 1}, column ${cx + 1} is not on the module's edge`);
      if (!walkCell(inner)) throw new Error(`map: the connector at row ${y + 1}, column ${cx + 1} opens onto ${JSON.stringify(inner)}, which cannot be walked`);
    }));
    const repeat = isObj(x.repeat) ? { cols: x.repeat.cols, times: range(x.repeat.times, [1, 1]), var: x.repeat.var || 'i' } : null;
    if (repeat && (!Array.isArray(repeat.cols) || repeat.cols.length !== 2)) throw new Error('repeat.cols is [first, last] column');
    return {
      id: x.id, levels: list(x.levels), weight: num(x.weight, 1), rows: rows.map((r) => r.padEnd(w, ' ')), w, h: rows.length, legend, repeat,
      unique: x.unique === true, vars: x.vars || {}, units: list(x.units), max: num(x.max, Infinity), name: x.name || x.id,
      if: conds(x.if, file, lines, `${key}.if`),
    };
  });
  const moduleIds = new Set(G.modules.map((m) => m.id));
  G.levels = declare('level', (x) => {
    for (const r of list(x.required)) if (!moduleIds.has(r)) throw new Error(`required: there is no module ${r}`);
    for (const p of list(x.place)) if (!moduleIds.has(p.module)) throw new Error(`place: there is no module ${p.module}`);
    for (const a of Object.keys(x.spawn || {})) if (!names.actors.has(a)) throw new Error(`spawn: there is no actor ${a}`);
    if (x.fill && !G.tileIndex.has(x.fill)) throw new Error(`fill: there is no tile ${x.fill}`);
    return {
      id: x.id, depth: num(x.depth, 0), width: num(x.width, 60), height: num(x.height, 30), fill: x.fill || 'wall', modules: range(x.modules, [6, 10]),
      required: list(x.required), place: list(x.place), first: x.first || null, spawn: x.spawn || {}, ambient: num(x.ambient, 1), sight: num(x.sight, G.time.sight),
      secret: x.secret === true, tint: x.tint || null, loot: x.loot || null, items: range(x.items, [0, 0]),
      floor: (isObj(x.legend) && isObj(x.legend['.']) && x.legend['.'].tile) || legendDefault['.']?.tile || 'floor',
    };
  });
  if (!G.levels.length) errors.push('game.toml: needs at least one [[level]]');
  G.startLevel = G.startLevel || G.levels[0]?.id;

  // Endings reached by the player giving up, endings for the board's phases.
  G.quit = root.quit || null;
  if (G.quit && !names.endings.has(G.quit)) errors.push(`game.toml: quit: there is no ending ${G.quit}`);

  // The bot's rules, for the simulator.
  G.bot = declare('bot', (x, { file, lines, key }) => ({
    id: x.id, if: conds(x.if, file, lines, `${key}.if`), go: x.go ? parseTarget(x.go, `${file}:${lines.get(`${key}.go`) || 0}`, G, names) : null,
    use: x.use ? list(x.use) : null, act: x.act || null, interact: x.interact === true, wait: x.wait === true, buy: x.buy ? list(x.buy) : null, then: x.then || null,
  }));

  // GlassBox and the event scripts.
  const gb = new Rules();
  for (const m of G.maps) gb.declareMap(m.id, { decay: m.decay, diffuse: m.diffuse, min: m.min, max: m.max });
  for (const m of G.modules) for (const u of m.units) gb.declareUnit(u, u);
  for (const f of G.fixtures) gb.declareUnit(`fixture-${f.id}`, f.id);
  G.events = [];
  G.warnings = [];
  for (const file of list(root.scripts)) {
    let text;
    try { text = substitute(params, file, await read(file)); } catch (e) { errors.push(`${file}: ${e.message}`); continue; }
    try {
      const { warnings, rest } = compile(gb, file, text, ['event']);
      G.warnings.push(...warnings);
      G.events.push(...compileEvents(file, rest, names));
    } catch (e) {
      if (e instanceof GlassBoxError || e instanceof ExprError) errors.push(e.message); else throw e;
    }
  }
  const evNames = new Set();
  for (const ev of G.events) {
    if (evNames.has(ev.name)) errors.push(`${ev.file}:${ev.line}: event ${ev.name} is declared twice`);
    evNames.add(ev.name);
  }
  for (const ev of G.events) if (ev.after && !evNames.has(ev.after)) errors.push(`${ev.file}:${ev.line}: event ${ev.name}: after: there is no event ${ev.after}`);
  G.gb = gb;

  // The texts.
  G.texts = {};
  for (const lang of G.languages) {
    try {
      const { value } = parseToml(await read(`i18n/${lang}.toml`), `i18n/${lang}.toml`);
      G.texts[lang] = flatten(value);
    } catch (e) {
      if (/ENOENT|404/.test(String(e.message))) G.texts[lang] = {}; else errors.push(e.message);
    }
  }

  for (const p of G.classes.flatMap((c) => c.perks)) if (!perkIds.has(p)) errors.push(`game.toml: a class names the perk ${p}, which is not declared`);
  if (errors.length) throw new GameError(errors);
  G.index = {};
  for (const k of ['stats', 'items', 'statuses', 'fixtures', 'actions', 'actors', 'classes', 'perks', 'endings', 'levels', 'modules', 'loot', 'destinations', 'rarities']) {
    G.index[k] = new Map(G[k].map((x) => [x.id, x]));
  }
  return G;
}

/** A tile selector for the bot: `fixture <id>`, `tile <kind>`, `item`, plus `where <conds>` on the tile's data. */
export function parseTarget(src, where, G, names) {
  const [head, ...rest] = String(src).split(/\s+where\s+/);
  const w = head.trim().split(/\s+/);
  const out = { kind: w[0], id: w[1] || null, where: rest.length ? parseConds(rest.join(' where '), where) : [] };
  if (!['fixture', 'tile', 'item', 'link'].includes(out.kind)) throw new ExprError(where, 0, `go: expected fixture, tile, item or link, found ${JSON.stringify(w[0])}`);
  if (out.kind === 'fixture' && out.id && !out.id.split('|').every((f) => names.fixtures.has(f))) throw new ExprError(where, 0, `go: there is no fixture ${out.id}`);
  if (out.kind === 'tile' && out.id && !out.id.split('|').every((t) => G.tileIndex.has(t))) throw new ExprError(where, 0, `go: there is no tile ${out.id}`);
  return out;
}

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (isObj(v)) flatten(v, key, out); else out[key] = v;
  }
  return out;
}
