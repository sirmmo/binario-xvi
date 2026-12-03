// The game on its engine, for the tests: the folder game/ on vendor/openrogue.
import { engineFromDir } from '../vendor/openrogue/src/node.js';

const DIR = new URL('../game/', import.meta.url).pathname;
const cache = new Map();
export async function engine(params = {}) {
  const key = JSON.stringify(params);
  if (!cache.has(key)) cache.set(key, await engineFromDir(DIR, { params }));
  return cache.get(key);
}

/** Plays the bot until `stop(st)` or the end. */
export function botPlay(e, st, stop = () => false, max = 4000) {
  const bot = e.bot({ seed: `${st.seed}:bot` });
  for (let i = 0; i < max && !st.end && !stop(st); i++) {
    const before = st.time;
    const r = e.act(st, bot.decide(st));
    if (!r.ok || st.time === before) e.act(st, { t: 'wait' });
  }
  return st;
}

export const levelIndex = (st, id) => st.levels.findIndex((L) => L.id === id);

/** Puts the player at the first cell of a level that passes `pred(L, k)`. */
export function teleport(st, id, pred) {
  const l = levelIndex(st, id);
  const L = st.levels[l];
  for (let k = 0; k < L.tiles.length; k++) {
    if (pred(L, k)) { st.p.lvl = l; st.p.x = k % L.w; st.p.y = Math.floor(k / L.w); st.p.px = st.p.x; st.p.py = st.p.y; return k; }
  }
  throw new Error(`no such cell on ${id}`);
}
