// OpenRogue's small language of conditions, values and effects, shared by the `.rog` scripts
// (`if` and `do` lines) and by the TOML files (an item's `use`, an action's `self`, a fixture's
// `if`, the bot's rules...). Everything is parsed once, when the game loads, into plain objects;
// src/engine.js evaluates them against a run's state. Every error names its file and line.
//
//   patience less 20                 a quantity compared with a value
//   service.minutes_left atMost 3    quantities have dotted names (see QUANTITIES)
//   phase open|closing               keyword conditions: phase, at, on, has, status, perk, class
//   not status headphones            any condition negated
//   chance 0.25                      a draw from the run's generator (only when reached)
//
//   patience add -5                  effects: a stat (or money) add, set or mul a value
//   service delay add pick 10 15 20  values: numbers, pick a b c, rand lo hi, or a quantity
//   give caffe 2 · take kind food · status headphones 600 · spawn piccione 3 near
//   announce delay · message bar.closed · end taxi · reveal stop · map Crowd add 2
import { parseNumber, isCmp } from './glassbox.js';

export class ExprError extends Error {
  constructor(file, line, message) {
    super(line > 0 ? `${file}:${line}: ${message}` : `${file}: ${message}`);
    this.file = file;
    this.line = line;
    this.reason = message;
  }
}

export const CMPS = ['atLeast', 'atMost', 'greater', 'less', 'is', 'isNot'];

/** Quantities a condition or a value can read. `<stat>` (any declared stat) and `money` too. */
export const QUANTITIES = {
  time: 'seconds since the run began',
  clock: 'the station clock, in minutes since midnight',
  turn: 'the player\'s actions so far',
  depth: 'the depth of the player\'s level (the [[level]]\'s `depth`)',
  money: 'the player\'s money, in cents',
  luggage: 'the weight the player carries (the class\'s luggage plus every item\'s weight)',
  'service.delay': 'the true delay of the player\'s service, in minutes',
  'service.shown': 'the delay the board shows, in minutes',
  'service.platform': 'the true platform',
  'service.shown_platform': 'the platform the board shows',
  'service.coach': 'the player\'s coach',
  'service.coaches': 'the coaches of the train',
  'service.stop': 'the slot along the platform where the player\'s coach stops (reversed trains count from the other end)',
  'service.reversed': '1 when the train runs in reversed composition',
  'service.cancelled': '1 once cancelled (and not yet replaced)',
  'service.minutes_left': 'minutes until the effective departure (scheduled plus true delay); negative after it',
  'service.slips': 'how many times the delay has grown',
  'service.changes': 'how many times the platform has changed',
  'known.delay': 'the delay the player knows of: the app\'s, if it works, else the board\'s',
  'known.platform': 'the platform the player knows of, the same way',
  'known.stop': 'the slot where the coach stops, once read on a coach-position board (else -1)',
  'app.works': '1 while the phone app can be read (see [board.app])',
  'tile.<key>': 'a value of the tile under the player (its module\'s data, as `platform` or `coach`)',
  'var.<name>': 'a run variable set by `do var`',
  'item.<id>': 'how many of an item the player carries',
  'kind.<kind>': 'how many items of a kind the player carries',
  'status.<id>': 'seconds left of a status (0 if not under it)',
  'perk.<id>': '1 if the class or the loyalty card gives the perk',
  'class.<id>': '1 if the player plays that class',
  'map.<Map>': 'a GlassBox map\'s value at the player\'s place (the module instance under them)',
  'near.<actor>': 'actors of that kind the player can see',
  'adjacent.<actor>': 'actors of that kind next to the player (any: `adjacent.any`)',
  'tally.<name>': 'a counter of the run (actions used, items used, ...), for achievements and the simulator',
  'phase.<id>': '1 while the player\'s service is in that phase',
};

const word = (w) => (w === undefined ? '' : String(w));

/** A value: a number, `pick a b ...`, `rand lo hi`, a quantity, `-quantity`. Returns [value, next index]. */
export function parseValue(words, i, err) {
  const w = words[i];
  if (w === undefined) throw err('expected a value');
  if (w === 'pick') {
    const opts = [];
    let j = i + 1;
    while (j < words.length && parseNumber(words[j]) !== null) { opts.push(parseNumber(words[j])); j++; }
    if (!opts.length) throw err('pick needs numbers');
    return [{ t: 'pick', opts }, j];
  }
  if (w === 'rand') {
    const lo = parseNumber(words[i + 1]); const hi = parseNumber(words[i + 2]);
    if (lo === null || hi === null) throw err('rand needs two numbers');
    return [{ t: 'rand', lo, hi }, i + 3];
  }
  const n = parseNumber(w);
  if (n !== null) {
    if (!Number.isFinite(n)) throw err(`${w} is not a finite number`);
    return [{ t: 'n', v: n }, i + 1];
  }
  if (/^-?[a-z_][\w.]*$/i.test(w)) {
    const neg = w.startsWith('-');
    return [{ t: 'q', q: neg ? w.slice(1) : w, neg }, i + 1];
  }
  throw err(`${JSON.stringify(w)} is not a value`);
}

const KEYWORD_CONDS = ['phase', 'at', 'on', 'has', 'status', 'perk', 'class', 'flag', 'known', 'actor'];

/** One condition from its words. */
export function parseCond(words, err) {
  if (!words.length) throw err('an empty condition');
  if (words[0] === 'not') return { t: 'not', c: parseCond(words.slice(1), err) };
  if (words[0] === 'chance') {
    const [v] = parseValue(words, 1, err);
    return { t: 'chance', v };
  }
  if (KEYWORD_CONDS.includes(words[0])) {
    if (!words[1]) throw err(`${words[0]} needs a name`);
    if (words.length > 2) throw err(`unexpected ${JSON.stringify(words.slice(2).join(' '))}`);
    return { t: words[0], ids: words[1].split('|') };
  }
  const [a, i] = parseValue(words, 0, err);
  const cmp = words[i];
  if (!CMPS.includes(cmp)) throw err(`expected one of ${CMPS.join(', ')} after ${JSON.stringify(words.slice(0, i).join(' '))}, found ${JSON.stringify(word(cmp))}`);
  const [b, j] = parseValue(words, i + 1, err);
  if (j < words.length) throw err(`unexpected ${JSON.stringify(words.slice(j).join(' '))}`);
  return { t: 'cmp', a, cmp, b };
}

/** Conditions joined with ` and ` in one string (TOML), or a list of such strings. */
export function parseConds(src, file, line = 0) {
  if (src === undefined || src === null || src === '') return [];
  const list = Array.isArray(src) ? src : [src];
  const out = [];
  for (const s of list) {
    if (typeof s !== 'string') throw new ExprError(file, line, `a condition is a string, found ${JSON.stringify(s)}`);
    for (const part of s.split(/\s+and\s+/)) {
      const words = part.trim().split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      out.push(parseCond(words, (m) => new ExprError(file, line, `${m} (in ${JSON.stringify(s)})`)));
    }
  }
  return out;
}

const OPS = ['add', 'set', 'mul'];
const SERVICE_FIELDS = ['delay', 'platform'];

/** One effect from its words (those after `do`). `names` checks ids: { stats, items, kinds, actors, statuses, endings, maps, loot, fixtures }. */
export function parseEffect(words, err, names = null) {
  const w0 = words[0];
  const val = (i) => { const [v, j] = parseValue(words, i, err); if (j < words.length) throw err(`unexpected ${JSON.stringify(words.slice(j).join(' '))}`); return v; };
  const known = (kind, id) => {
    if (!names || !names[kind]) return id;
    if (!names[kind].has(id)) throw err(`there is no ${kind.replace(/s$/, '')} ${JSON.stringify(id)}`);
    return id;
  };
  if (!w0) throw err('an empty effect');
  if (w0 === 'money' || (names && names.stats.has(w0)) || (!names && OPS.includes(words[1]) && !['var', 'map', 'service'].includes(w0))) {
    if (!OPS.includes(words[1])) throw err(`${w0}: expected add, set or mul, found ${JSON.stringify(word(words[1]))}`);
    return { t: 'stat', stat: w0, op: words[1], v: val(2) };
  }
  switch (w0) {
    case 'var':
      if (!words[1] || !OPS.includes(words[2])) throw err('expected `var <name> add|set|mul <value>`');
      return { t: 'var', name: words[1], op: words[2], v: val(3) };
    case 'map':
      if (!words[1] || !OPS.includes(words[2])) throw err('expected `map <Map> add|set|mul <value>`');
      return { t: 'map', map: known('maps', words[1]), op: words[2], v: val(3) };
    case 'service': {
      const f = words[1];
      if (SERVICE_FIELDS.includes(f)) {
        if (f === 'platform' && words[2] === 'other') return { t: 'service', f, op: 'other' };
        if (!OPS.includes(words[2])) throw err(`service ${f}: expected add, set or mul`);
        return { t: 'service', f, op: words[2], v: val(3) };
      }
      if (f === 'reverse' || f === 'cancel' || f === 'show') return { t: 'service', f };
      if (f === 'replace') return { t: 'service', f, v: val(2) };
      throw err('expected `service delay|platform add|set <value>`, `service platform other`, `service reverse`, `service cancel`, `service show` or `service replace <minutes>`');
    }
    case 'announce':
    case 'message':
    case 'sound':
      if (!words[1]) throw err(`${w0} needs a key`);
      return { t: w0, key: words[1], args: words.slice(2) };
    case 'status': {
      if (!words[1]) throw err('status needs a status');
      return { t: 'status', id: known('statuses', words[1]), v: words[2] === undefined ? null : val(2) };
    }
    case 'cure':
      if (!words[1]) throw err('cure needs a status');
      return { t: 'cure', id: known('statuses', words[1]) };
    case 'give':
      if (!words[1]) throw err('give needs an item');
      if (words[1] === 'loot') return { t: 'loot', table: known('loot', words[2]) };
      return { t: 'give', id: known('items', words[1]), v: words[2] === undefined ? { t: 'n', v: 1 } : val(2) };
    case 'take':
      if (words[1] === 'kind') return { t: 'take', kind: known('kinds', words[2]), v: words[3] === undefined ? { t: 'n', v: 1 } : val(3) };
      if (!words[1]) throw err('take needs an item');
      return { t: 'take', id: known('items', words[1]), v: words[2] === undefined ? { t: 'n', v: 1 } : val(2) };
    case 'spawn': {
      const id = known('actors', words[1]);
      let n = { t: 'n', v: 1 }; let where = 'near'; let at = null;
      let i = 2;
      if (words[i] !== undefined && !['near', 'far', 'at', 'anywhere'].includes(words[i])) { const [v, j] = parseValue(words, i, err); n = v; i = j; }
      if (words[i] !== undefined) {
        where = words[i];
        if (!['near', 'far', 'at', 'anywhere'].includes(where)) throw err('spawn: where is near, far, anywhere or at <fixture>');
        if (where === 'at') at = known('fixtures', words[i + 1]);
      }
      return { t: 'spawn', id, n, where, at };
    }
    case 'end':
      return { t: 'end', id: known('endings', words[1]) };
    case 'reveal':
      if (!['map', 'stop', 'board', 'level'].includes(words[1])) throw err('reveal map, level, stop or board');
      return { t: 'reveal', what: words[1] };
    case 'forget':
      return { t: 'forget', v: val(1) };
    case 'tally':
      if (!words[1]) throw err('tally needs a name');
      return { t: 'tally', name: words[1], v: words[2] === undefined ? { t: 'n', v: 1 } : val(2) };
    case 'flag':
      if (!words[1]) throw err('flag needs a name');
      return { t: 'var', name: words[1], op: 'set', v: { t: 'n', v: 1 } };
    case 'yield':
      return { t: 'yield' };
    case 'push':
      return { t: 'push' };
    default:
      throw err(`unknown effect ${JSON.stringify(words.join(' '))}`);
  }
}

/** Effects from TOML: a string or a list of strings, each one effect. */
export function parseEffects(src, file, line = 0, names = null) {
  if (src === undefined || src === null) return [];
  const list = Array.isArray(src) ? src : [src];
  return list.map((s) => {
    if (typeof s !== 'string') throw new ExprError(file, line, `an effect is a string, found ${JSON.stringify(s)}`);
    const words = s.trim().split(/\s+/).filter(Boolean);
    return parseEffect(words, (m) => new ExprError(file, line, `${m} (in ${JSON.stringify(s)})`), names);
  });
}

/** The source of a parsed condition, for the docs and messages. */
export function condText(c) {
  if (c.t === 'not') return `not ${condText(c.c)}`;
  if (c.t === 'chance') return `chance ${valText(c.v)}`;
  if (c.t === 'cmp') return `${valText(c.a)} ${c.cmp} ${valText(c.b)}`;
  return `${c.t} ${c.ids.join('|')}`;
}
export function valText(v) {
  if (v.t === 'n') return String(v.v);
  if (v.t === 'pick') return `pick ${v.opts.join(' ')}`;
  if (v.t === 'rand') return `rand ${v.lo} ${v.hi}`;
  return `${v.neg ? '-' : ''}${v.q}`;
}
export { isCmp };
