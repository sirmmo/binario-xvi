// OpenRogue's event scripts (`.rog`), in the family of Lilienstern's .lil, OpenColumns' .col and
// OpenCurator's .cur: blocks from `event <name>` to `end`, one statement per line. GlassBox's own
// blocks (unitRule, mapRule, agentRule) may sit in the same files; src/glassbox.js compiles those
// and hands these back.
//
//   event slip                      # its name: unique in the game
//       on clock                    # when it is looked at: a hook (below), or every turn
//       every 300 jitter 120        # ...or on a timer: every so many world seconds
//       at 600                      # ...or once, so many seconds into the run
//       after first-slip            # only once that event has fired
//       once                        # at most once a run
//       group board                 # of the events in a group that pass at once, one fires:
//       weight 3                    #   drawn by weight
//       if service.minutes_left greater 12
//       chance 0.4                  # a draw, only when the conditions before it hold
//       do service delay add pick 10 15 20
//       do announce slip
//   end
//
// Hooks: start, turn (after every action: the default), clock (every `every`), level.<id> (the
// player enters a level), enter.<tile>, use.<fixture>, use.<item>, yield.<actor>, engage.<actor>,
// board.true (the true delay or platform changed), board.shown (the board caught up),
// phase.<id> (the player's service entered a phase), act.<action>, end.
import { GlassBoxError, tokenize, splitBlocks, parseNumber } from './glassbox.js';
import { parseCond, parseEffect, ExprError } from './expr.js';

export const HOOKS = ['start', 'turn', 'clock', 'level', 'enter', 'use', 'yield', 'engage', 'board', 'phase', 'act', 'end'];

/** The `event` blocks of a script (already split by GlassBox), compiled. */
export function compileEvents(file, blocks, names) {
  const out = [];
  for (const b of blocks) {
    if (b.kind !== 'event') continue;
    const ev = { name: b.name, file, line: b.no, on: null, every: 0, jitter: 0, at: null, after: null, once: false, group: null, weight: 1, steps: [] };
    for (const l of b.lines) {
      const w = l.words;
      const err = (m) => new ExprError(file, l.no, `event ${b.name}: ${m}`);
      const num = (i) => {
        const v = parseNumber(w[i]);
        if (v === null || !Number.isFinite(v)) throw err(`expected a number after ${JSON.stringify(w.slice(0, i).join(' '))}`);
        return v;
      };
      switch (w[0]) {
        case 'on': {
          if (!w[1]) throw err('on needs a hook');
          const head = w[1].split('.')[0];
          if (!HOOKS.includes(head)) throw err(`unknown hook ${JSON.stringify(w[1])} (hooks: ${HOOKS.join(', ')})`);
          ev.on = w[1];
          break;
        }
        case 'every':
          ev.every = num(1);
          if (ev.every <= 0) throw err('every must be above 0');
          if (w[2] === 'jitter') ev.jitter = num(3);
          ev.on = ev.on || 'clock';
          break;
        case 'at': ev.at = num(1); ev.on = ev.on || 'clock'; ev.once = true; break;
        case 'after': if (!w[1]) throw err('after needs an event'); ev.after = w[1]; break;
        case 'once': ev.once = true; break;
        case 'group': if (!w[1]) throw err('group needs a name'); ev.group = w[1]; break;
        case 'weight': ev.weight = num(1); break;
        case 'if': ev.steps.push({ t: 'if', c: parseCond(w.slice(1), err) }); break;
        case 'chance': ev.steps.push({ t: 'if', c: parseCond(w, err) }); break;
        case 'do': ev.steps.push({ t: 'do', e: parseEffect(w.slice(1), err, names) }); break;
        default: throw err(`unknown statement ${JSON.stringify(w.join(' '))}`);
      }
    }
    ev.on = ev.on || 'turn';
    out.push(ev);
  }
  return out;
}

/** Splits a script's blocks into GlassBox ones and events, without compiling (for the loader). */
export function eventBlocks(file, text) {
  return splitBlocks(file, tokenize(text), ['event', 'rule', 'unitRule', 'mapRule', 'agentRule', 'zoneRule']).filter((b) => b.kind === 'event');
}

export { GlassBoxError };
