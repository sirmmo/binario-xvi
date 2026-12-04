// The code from Dirigente Movimento (https://ingmmo.com/dirigente-movimento/): at the end of a
// shift at Bologna Centrale, that game gives a short code with the delays its high-speed trains
// left with, one per destination. Entered here (title menu, "Codice del dirigente"), it sets the
// base delays of this run's board: every service starts as late as the code says for its
// destination. Only the base delays change: your train is still always late (when the code says
// it left on time, the first slip comes as ever), never early, and the delay still only grows.
// The run keeps the code (st.dirigente) and its save carries it, so it replays the same.
// The same encoding lives in Dirigente Movimento's js/xvi.js; both games' tests check it.
//
//   payload: version (4 bits) + six delays (6 bits each, minutes 0..63) + a check (8 bits,
//   FNV-1a of the payload), in Crockford's base 32: "XVI-" and two groups of five characters.
export const DESTS = ['venezia', 'milano', 'torino', 'roma', 'napoli', 'firenze'];
const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const check = (bits) => {
  let h = 0x811c9dc5;
  for (const b of bits) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h & 0xff;
};

/** The code for delays { venezia: 12, roma: 25, ... } (minutes; missing ones are 0). */
export function encode(delays) {
  const bits = [];
  const push = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  push(1, 4);
  for (const d of DESTS) push(Math.max(0, Math.min(63, Math.round(delays[d] || 0))), 6);
  push(check(bits), 8);
  let s = '';
  for (let i = 0; i < bits.length; i += 5) {
    let v = 0;
    for (let k = 0; k < 5; k++) v = (v << 1) | (bits[i + k] ?? 0);
    s += ALPHA[v];
  }
  return `XVI-${s.slice(0, 5)}-${s.slice(5, 10)}`;
}

/** The delays in a code, or null when it is not one (a typo, a wrong check). */
export function decode(code) {
  const clean = String(code || '').toUpperCase().replace(/^XVI/, '').replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length !== 10) return null;
  const bits = [];
  for (const c of clean) {
    const v = ALPHA.indexOf(c);
    if (v < 0) return null;
    for (let i = 4; i >= 0; i--) bits.push((v >> i) & 1);
  }
  const read = (from, n) => bits.slice(from, from + n).reduce((a, b) => a * 2 + b, 0);
  if (read(0, 4) !== 1) return null;
  if (read(40, 8) !== check(bits.slice(0, 40))) return null;
  const out = {};
  DESTS.forEach((d, i) => { out[d] = read(4 + i * 6, 6); });
  return out;
}

/** Sets the board's base delays from a code's delays (the run just made, before any command). */
export function applyDelays(st, delays, code) {
  for (const s of st.board.services) {
    const d = delays[s.dest];
    if (d === undefined) continue;
    s.delay = s.shown = Math.max(0, d);
  }
  st.dirigente = code;
}

/** A new run with a code (or without, when the code is empty or wrong): the engine's newRun, then the delays. */
export function newRunWith(engine, opts, code) {
  const st = engine.newRun(opts);
  const delays = code ? decode(code) : null;
  if (delays) applyDelays(st, delays, encode(delays));
  return st;
}

/** The save of a run, with its code. */
export function saveWith(engine, st) {
  const s = engine.save(st);
  if (st.dirigente) s.dirigente = st.dirigente;
  return s;
}

/** A run from its save: the engine's load, or, with a code, the same run made again and its commands replayed. */
export function loadWith(engine, data) {
  if (!data.dirigente) return engine.load(data);
  if (data.game !== engine.game.id) throw new Error(`this save is of ${data.game}, not ${engine.game.id}`);
  const st = newRunWith(engine, { seed: data.seed, cls: data.cls, perks: data.perks }, data.dirigente);
  for (const c of data.cmds) {
    const r = engine.act(st, c);
    if (!r.ok) throw new Error(`the save does not replay: ${JSON.stringify(c)} (${r.why})`);
  }
  return st;
}
