// OpenRogue: an engine for turn-based roguelikes played against a clock, configured GlassBox-style.
//
//   const engine = createEngine(game);              // a game from loadGame (src/game.js)
//   const st = engine.newRun({ seed: 'x', cls: 'pendolare', perks: [] });
//   engine.act(st, { t: 'move', d: [1, 0] });        // see src/engine.js for every command
//   engine.view(st);                                 // what an interface draws
//   const again = engine.load(engine.save(st));      // the same run, replayed from its seed and commands
//   engine.fingerprint(st) === engine.fingerprint(again);
import * as E from './engine.js';
import { simulate, playRun, Bot, summary, aggregate, againstConveyor } from './simulate.js';
import { newCard, cardFrom, recordRun, buyPerk, togglePerk } from './meta.js';
import { makeTexts, euros } from './i18n.js';
import { flowField, stepDown, pathDown, STEPS, INF } from './path.js';

export { loadGame, GameError } from './game.js';
export { fingerprint } from './fingerprint.js';
export { makeTexts, euros } from './i18n.js';

/** What an interface needs of a run, in one object. */
export function view(G, st) {
  const p = st.p;
  const L = st.levels[p.lvl];
  const vis = E.visible(st);
  const svc = st.board.services[st.board.mine];
  const board = st.board.services.map((s, i) => ({
    mine: i === st.board.mine, ...E.serviceVars(G, st, s), shownCancelled: s.shownCancelled, phase: s.phase,
    eff: s.sched + s.shown * 60, shownReversed: s.shownReversed, platformChanged: s.prevPlatform !== s.shownPlatform && s.changes > 0,
  })).sort((a, b) => a.eff - b.eff);
  const app = E.quantity(G, st, 'app.works') === 1;
  return {
    level: L, levelDef: G.levels[p.lvl], visible: vis, player: p, actors: st.actors.filter((a) => a.lvl === p.lvl), board, app,
    service: svc ? { ...E.serviceVars(G, st, svc), trueDelay: app ? E.quantity(G, st, 'known.delay') : null, truePlatform: app ? E.quantity(G, st, 'known.platform') : null, phase: svc.phase, readStop: st.board.readStop,
      stop: E.quantity(G, st, 'known.stop'), minutesLeft: (E.departure(svc) - st.time) / 60, cancelled: svc.shownCancelled, reversed: svc.shownReversed } : null,
    clock: st.clock0 + st.time, time: st.time, end: st.end, log: st.log, out: st.out, luggage: E.luggage(G, st),
  };
}

export function createEngine(G) {
  return {
    game: G,
    newRun: (opts) => E.newRun(G, opts),
    act: (st, cmd) => E.act(G, st, cmd),
    check: (st, cmd) => E.check(G, st, cmd),
    view: (st) => view(G, st),
    quantity: (st, q) => E.quantity(G, st, q),
    walkable: (st, x, y) => E.walkable(G, st, st.p.lvl, x, y),
    save: (st) => E.save(st),
    load: (data) => E.load(G, data),
    fingerprint: (st) => E.fingerprint(st),
    simulate: (opts) => simulate(G, opts),
    playRun: (opts) => playRun(G, opts),
    bot: (opts) => new Bot(G, opts),
    summary: (st) => summary(G, st),
    aggregate,
    texts: (lang) => makeTexts(G, lang),
    card: { new: () => newCard(G), from: (d) => cardFrom(G, d), record: (c, st) => recordRun(G, c, st), buy: (c, id) => buyPerk(G, c, id), toggle: (c, id) => togglePerk(G, c, id) },
    /** The path the player would walk to (x, y) on their level, through what they have seen. */
    pathTo(st, x, y) {
      const p = st.p; const L = st.levels[p.lvl];
      if (x < 0 || y < 0 || x >= L.w || y >= L.h) return [];
      const field = flowField(L.w, L.h, [y * L.w + x], (cx, cy) => {
        const k = cy * L.w + cx;
        if (!L.seen[k] || !E.walkable(G, st, p.lvl, cx, cy)) return 0;
        return Math.round(10 * G.tiles[L.tiles[k]].cost);
      }, INF, againstConveyor(G, L));
      if (field[p.y * L.w + p.x] >= INF) return [];
      return pathDown(field, L.w, L.h, p.x, p.y, 400).map((k) => [k % L.w, Math.floor(k / L.w)]);
    },
    euros,
    STEPS,
  };
}

export { E as engine, stepDown, flowField };
