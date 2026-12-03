// Binario XVI's rules: the delay grows by 10, 15 or 20 minutes at a time; platforms change; the
// board lags; the doors, your coach, winning and every way of losing; the strike; every member of
// the cast and every item; the classes; replays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { engine, botPlay, levelIndex, teleport } from './load.mjs';
import { spawnActor, walkable } from '../vendor/openrogue/src/engine.js';

const adjacentFree = (e, st) => {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = st.p.x + dx; const y = st.p.y + dy;
    if (walkable(e.game, st, st.p.lvl, x, y) && !st.actors.some((a) => a.lvl === st.p.lvl && a.x === x && a.y === y)) return [x, y];
  }
  throw new Error('no free cell');
};
const clearActors = (st) => { st.actors = st.actors.filter((a) => a.lvl !== st.p.lvl); };
const put = (e, st, id) => { const [x, y] = adjacentFree(e, st); return spawnActor(e.game, st, id, st.p.lvl, x, y); };
const onFloor = (id) => (L, k) => L.id === id && L.tiles[k] !== undefined;
const galleria = (e, st) => teleport(st, 'galleria', (L, k) => walkable(e.game, st, levelIndex(st, 'galleria'), k % L.w, Math.floor(k / L.w)) && !L.fix[k] && !L.links[k]);

// ---------------------------------------------------------------------------------------------
// The delay and the board

test('the delay only ever grows, by 10, 15 or 20 minutes at a time', async () => {
  const e = await engine({ strike_chance: 0 });
  let slips = 0;
  for (let i = 0; i < 24; i++) {
    const st = e.newRun({ seed: `slip-${i}` });
    const s = st.board.services[st.board.mine];
    let last = s.delay;
    assert.equal(last, 0);
    botPlay(e, st, (x) => {
      const d = x.board.services[x.board.mine].delay;
      if (d !== last) { assert.ok([10, 15, 20].includes(d - last), `${x.seed}: ${last} → ${d}`); slips++; last = d; }
      return false;
    });
  }
  assert.ok(slips > 10, `only ${slips} slips in 24 runs`);
});

test('the board lags behind the true delay, and the app does not (with battery)', async () => {
  const e = await engine({ strike_chance: 0, slip_chance: 1 });
  const st = e.newRun({ seed: 'lag' });
  const s = st.board.services[st.board.mine];
  while (s.delay === 0 && st.time < 3000) e.act(st, { t: 'wait' });
  assert.ok(s.delay > 0);
  assert.equal(s.shown, 0, 'not yet on the board');
  st.p.stats.battery = 80;
  assert.equal(e.quantity(st, 'known.delay'), s.delay, 'the app knows');
  st.p.stats.battery = 5;
  assert.equal(e.quantity(st, 'known.delay'), 0, 'a dead phone does not');
  st.p.status.informed = 300;
  assert.equal(e.quantity(st, 'known.delay'), s.delay, 'a notification does');
  const changedAt = st.time;
  let heard = null;
  while (s.shown !== s.delay && st.time < changedAt + 400) { e.act(st, { t: 'wait' }); heard = heard || st.out.find((o) => o.t === 'announce' && o.k === 'delay'); }
  assert.equal(s.shown, s.delay);
  assert.ok(heard, 'the announcer says it when the board shows it');
  assert.match(e.texts('it')(`announce.${heard.k}`, heard.a), /^Si avvisano i signori passeggeri che il treno .* delle ore \d+:\d\d per .* è in ritardo di \d+ minuti\. Ci scusiamo per il disagio\.$/);
});

test('platforms change to another of the destination\'s, and are announced as a change', async () => {
  const e = await engine({ strike_chance: 0, slip_chance: 1, platform_change: 1 });
  const st = e.newRun({ seed: 'plat' });
  const s = st.board.services[st.board.mine];
  const d = e.game.index.destinations.get(s.dest);
  const first = s.platform;
  let ann = null;
  while (!ann && st.time < 4000) { e.act(st, { t: 'wait' }); ann = st.out.find((o) => o.t === 'announce' && o.k === 'platform'); }
  assert.ok(ann, 'announced');
  assert.ok(s.changes >= 1);
  assert.ok(d.platforms.includes(s.platform));
  assert.equal(ann.a.old_platform, first);
  assert.notEqual(ann.a.platform, first);
  assert.match(e.texts('it')('announce.platform', ann.a), /anziché dal binario \d+, partirà dal binario \d+/);
});

test('a train coming in brings the board up to date', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'sync' });
  st.p.max.patience = st.p.stats.patience = 1000;
  const s = st.board.services[st.board.mine];
  while (s.phase !== 'approach' && !st.end) e.act(st, { t: 'wait' });
  assert.equal(s.shown, s.delay);
  assert.equal(s.shownPlatform, s.platform);
  assert.ok(st.out.some((o) => o.t === 'announce' && o.k === 'approach'));
});

// ---------------------------------------------------------------------------------------------
// Doors, coaches, winning and losing

function toDoors(e, st) {
  const s = st.board.services[st.board.mine];
  // Waiting it out: the test keeps the player's patience up, so a long delay doesn't send them home.
  while (!['open'].includes(s.phase) && !st.end) { st.p.stats.patience = 100; e.act(st, { t: 'wait' }); }
  const l = levelIndex(st, 'binari');
  const L = st.levels[l];
  const doors = [];
  for (let k = 0; k < L.tiles.length; k++) if (e.game.tiles[L.tiles[k]].id === 'train_door' && L.data[k].platform === s.platform) doors.push(k);
  return { s, l, L, doors };
}
/** Stands the player on the platform cell next to door k (the edge), on level l. */
function standBy(st, L, l, k) {
  const x = k % L.w; const y = Math.floor(k / L.w);
  for (const dy of [-1, 1]) {
    const j = (y + dy) * L.w + x;
    if (L.tiles[j] !== undefined && L.data[j] && L.data[j].platform !== undefined && !L.links[j]) {
      const tile = L.tiles[j];
      if (tile !== L.tiles[k]) { st.p.lvl = l; st.p.x = x; st.p.y = y + dy; st.p.px = x; st.p.py = y + dy; return [0, -dy]; }
    }
  }
  throw new Error('no edge by the door');
}

test('your coach\'s door, open, takes you on board: a win', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'win' });
  const { s, l, L, doors } = toDoors(e, st);
  const stop = e.quantity(st, 'service.stop');
  const k = doors.find((d) => L.data[d].coach === stop);
  const d = standBy(st, L, l, k);
  clearActors(st);
  e.act(st, { t: 'move', d });
  assert.equal(st.end?.id, 'boarded');
  assert.ok(st.end.win);
  assert.equal(s.phase, 'open');
});

test('the wrong coach\'s door sends you back; closed doors do not open', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'wrong' });
  const l = levelIndex(st, 'binari'); const L = st.levels[l];
  const s = st.board.services[st.board.mine];
  const closed = [...L.tiles.keys()].find((k) => e.game.tiles[L.tiles[k]].id === 'train_door' && L.data[k].platform === s.platform);
  assert.equal(walkable(e.game, st, l, closed % L.w, Math.floor(closed / L.w)), false, 'closed before the train comes');
  const { doors } = toDoors(e, st);
  const stop = e.quantity(st, 'service.stop');
  const k = doors.find((d) => L.data[d].coach !== stop);
  const d = standBy(st, L, l, k);
  clearActors(st);
  const before = [st.p.x, st.p.y];
  e.act(st, { t: 'move', d });
  assert.equal(st.end, null);
  assert.deepEqual([st.p.x, st.p.y], before, 'pushed back onto the platform');
  assert.ok(st.log.some((m) => m.k === 'wrong_coach'));
});

test('a reversed train stops your coach at the other end', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'rev' });
  const s = st.board.services[st.board.mine];
  s.coach = 2;
  assert.equal(e.quantity(st, 'service.stop'), 2);
  s.reversed = true;
  assert.equal(e.quantity(st, 'service.stop'), s.coaches - 1);
});

test('the train leaves without you: missed', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'miss' });
  st.p.stats.patience = 1000; st.p.max.patience = 1000;
  while (!st.end) e.act(st, { t: 'wait' });
  assert.equal(st.end.id, 'missed');
  assert.equal(st.end.win, false);
});

test('patience at nothing: a taxi home; giving up: home with dignity', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'taxi' });
  st.p.stats.patience = 0;
  e.act(st, { t: 'wait' });
  assert.equal(st.end?.id, 'taxi');
  const st2 = e.newRun({ seed: 'quit' });
  e.act(st2, { t: 'quit' });
  assert.equal(st2.end.id, 'resa');
});

test('the people mover takes you to the airport, for the price of a ticket', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'air' });
  const l = levelIndex(st, 'marconi'); const L = st.levels[l];
  const pm = Number(Object.keys(L.fix).find((k) => L.fix[k].id === 'people_mover'));
  teleport(st, 'marconi', (LL, k) => k === pm - 1);
  st.p.money = 500;
  assert.equal(e.act(st, { t: 'interact', at: [pm % L.w, Math.floor(pm / L.w)] }).why, 'no-money');
  st.p.money = 2000;
  e.act(st, { t: 'interact', at: [pm % L.w, Math.floor(pm / L.w)] });
  assert.equal(st.end.id, 'aeroporto');
  assert.equal(st.p.money, 2000 - 920);
});

test('the strike cancels the train; a replacement comes; boarding it is the strike ending', async () => {
  const e = await engine({ strike_chance: 1 });
  const st = e.newRun({ seed: 'strike' });
  const s = st.board.services[st.board.mine];
  while (st.vars.strike !== 1 && st.time < 600) e.act(st, { t: 'wait' });
  assert.equal(st.vars.strike, 1);
  assert.ok(s.cancelled);
  assert.ok(st.p.status.sciopero !== undefined);
  assert.equal(e.quantity(st, 'phase.cancelled'), 1);
  st.p.stats.patience = 1000; st.p.max.patience = 1000;
  while (st.vars.strike !== 2 && !st.end) e.act(st, { t: 'wait' });
  assert.equal(st.vars.strike, 2);
  assert.equal(s.cancelled, false);
  assert.ok(s.replaced >= 1);
  const { L, l, doors } = toDoors(e, st);
  const stop = e.quantity(st, 'service.stop');
  const d = standBy(st, L, l, doors.find((k) => L.data[k].coach === stop));
  clearActors(st);
  e.act(st, { t: 'move', d });
  assert.equal(st.end.id, 'boarded_strike');
  assert.ok(st.end.win);
});

test('strikes are rare', async () => {
  const e = await engine();
  let n = 0;
  for (let i = 0; i < 150; i++) {
    const st = e.newRun({ seed: `rare-${i}` });
    while (st.time < 400) e.act(st, { t: 'wait' });
    if (st.vars.strike) n++;
  }
  assert.ok(n <= 12, `${n} strikes in 150 runs`);
});

// ---------------------------------------------------------------------------------------------
// The cast

async function meet(id, seed = `meet-${id}`, params = {}) {
  const e = await engine({ strike_chance: 0, ...params });
  const st = e.newRun({ seed });
  galleria(e, st);
  clearActors(st);
  const a = put(e, st, id);
  return { e, st, a };
}

test('every member of the cast makes way to some moves, and shrugs off others', async () => {
  const e = await engine();
  for (const d of e.game.actors) {
    if (d.id === 'wifi') continue;   // nobody argues with the Wi-Fi: you walk away
    const { st, a } = await meet(d.id);
    const best = Object.entries(d.weak).sort((x, y) => y[1] - x[1])[0]?.[0] || 'permesso';
    for (let i = 0; i < 40 && st.actors.includes(a) && a.mode !== 'calm' && a.mode !== 'gone' && !st.end; i++) {
      st.p.stats.patience = 50;
      if (Math.max(Math.abs(a.x - st.p.x), Math.abs(a.y - st.p.y)) !== 1) { const [x, y] = adjacentFree(e, st); a.x = x; a.y = y; }
      e.act(st, { t: 'act', a: best, at: [a.x, a.y] });
    }
    assert.ok(!st.actors.includes(a) || a.mode === 'calm' || a.mode === 'gone' || a.resolve <= 0, `${d.id} never made way to ${best}`);
    assert.ok((st.tally[`yield.${d.id}`] || 0) >= 1, `${d.id} yielded`);
    for (const imm of d.immune) {
      if (!e.game.index.actions.has(imm)) continue;
      const m = await meet(d.id, `imm-${d.id}-${imm}`);
      const r0 = m.a.resolve;
      m.e.act(m.st, { t: 'act', a: imm, at: [m.a.x, m.a.y] });
      assert.equal(m.a.resolve, r0, `${d.id} is immune to ${imm}`);
    }
  }
});

test('pigeons take your sandwich', async () => {
  const { e, st, a } = await meet('piccione', 'pigeon', {});
  st.p.items.panino = 1;
  st.p.stats.patience = 60;
  for (let i = 0; i < 60 && st.p.items.panino; i++) { e.act(st, { t: 'wait' }); if (!st.actors.includes(a) && st.p.items.panino) break; a.x = st.p.x + 1; a.y = st.p.y; }
  assert.equal(st.p.items.panino, undefined, 'the pigeon has it');
  assert.equal(st.tally['stolen.panino'], 1);
});

test('the fundraiser holds you; a dodge frees you; earbuds keep them away', async () => {
  const { e, st, a } = await meet('dialogatore', 'fund');
  e.act(st, { t: 'wait' }); e.act(st, { t: 'wait' });
  assert.equal(st.p.held, a.uid, 'held');
  const p0 = st.p.stats.patience;
  e.act(st, { t: 'move', d: [a.x > st.p.x ? -1 : 1, 0] });
  assert.ok(st.log.some((m) => m.k === 'held.dialogatore'));
  for (let i = 0; i < 10 && st.p.held; i++) e.act(st, { t: 'act', a: 'schiva', at: [a.x, a.y] });
  assert.equal(st.p.held, null, 'free');
  assert.ok(st.p.stats.patience < p0);
  const m = await meet('dialogatore', 'fund2');
  m.e.act(m.st, { t: 'toggle', status: 'cuffie' });
  for (let i = 0; i < 4; i++) m.e.act(m.st, { t: 'wait' });
  assert.equal(m.st.p.held, null, 'they do not stop someone with earbuds in');
});

test('the speakerphone caller costs patience nearby, unless you wear headphones', async () => {
  const run = async (phones) => {
    const { e, st } = await meet('vivavoce', 'call');
    if (phones) e.act(st, { t: 'toggle', status: 'cuffie' });
    st.p.stats.patience = 50;
    st.vars.peak = 0;
    for (let i = 0; i < 6; i++) e.act(st, { t: 'wait' });
    return st.p.stats.patience;
  };
  assert.ok(await run(true) > await run(false) + 1);
});

test('the free Wi-Fi catches the app', async () => {
  const { e, st } = await meet('wifi', 'wifi');
  st.p.stats.battery = 90;
  e.act(st, { t: 'wait' }); e.act(st, { t: 'wait' });
  assert.ok(st.p.status.captive !== undefined);
  assert.equal(e.quantity(st, 'app.works'), 0);
});

test('the bar queue is served and goes', async () => {
  const { e, st, a } = await meet('coda', 'queue');
  for (let i = 0; i < 40 && st.actors.includes(a); i++) e.act(st, { t: 'wait' });
  assert.ok(!st.actors.includes(a));
});

test('the inspector fines you without a ticket, and tells you where your coach stops if asked', async () => {
  const { e, st, a } = await meet('controllore', 'insp');
  delete st.p.items.abbonamento;
  st.p.money = 6000;
  for (let i = 0; i < 4 && !st.tally.fined; i++) e.act(st, { t: 'wait' });
  assert.equal(st.tally.fined, 1);
  assert.equal(st.p.money, 1000);
  assert.equal(e.quantity(st, 'known.stop'), -1);
  for (let i = 0; i < 6 && e.quantity(st, 'known.stop') < 1; i++) { a.x = st.p.x + 1; a.y = st.p.y; e.act(st, { t: 'act', a: 'chiedi', at: [a.x, a.y] }); }
  assert.equal(e.quantity(st, 'known.stop'), e.quantity(st, 'service.stop'));
});

test('the broken ticket machine, worn down, prints a ticket', async () => {
  const { e, st, a } = await meet('macchinetta', 'mach');
  for (let i = 0; i < 30 && a.mode !== 'calm'; i++) e.act(st, { t: 'act', a: 'sospiro', at: [a.x, a.y] });
  assert.equal(a.mode, 'calm');
  assert.equal(st.p.items.biglietto, 1);
});

test('the one on the left of the escalator blocks the walking lane until they move', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'left' });
  const l = levelIndex(st, 'scale'); const L = st.levels[l];
  const esc = [...L.tiles.keys()].find((k) => e.game.tiles[L.tiles[k]].id === 'esc_down' && e.game.tiles[L.tiles[k - L.w]].id !== 'esc_down');
  clearActors(st);
  teleport(st, 'scale', (LL, k) => k === esc);
  const a = spawnActor(e.game, st, 'sinistra', l, esc % L.w, Math.floor(esc / L.w) + 1);
  const pass = e.act(st, { t: 'move', d: [0, 1] });
  assert.ok(pass.ok);
  assert.equal(st.p.y, Math.floor(esc / L.w), 'blocked: the bump is a "permesso!"');
  for (let i = 0; i < 10 && a.mode !== 'calm'; i++) { st.p.x = esc % L.w; st.p.y = Math.floor(esc / L.w); e.act(st, { t: 'act', a: 'permesso', at: [a.x, a.y] }); }
  assert.equal(a.mode, 'calm');
  assert.equal(st.tally.left_cleared, 1);
  assert.notEqual(a.x, esc % L.w, 'moved over to the right');
});

test('a school trip swarms, and goes', async () => {
  const { e, st } = await meet('gita', 'trip');
  const n = st.actors.filter((a) => a.def === 'gita').length;
  assert.ok(n >= 1);
  for (let i = 0; i < 40; i++) e.act(st, { t: 'wait' });
  assert.ok(st.actors.filter((a) => a.def === 'gita' && a.lvl === st.p.lvl).length < n || n === 1);
});

// ---------------------------------------------------------------------------------------------
// Items and fixtures

test('every item does what it says', async () => {
  const e = await engine({ strike_chance: 0 });
  const fresh = () => { const st = e.newRun({ seed: 'items' }); galleria(e, st); clearActors(st); for (const s of Object.keys(st.p.stats)) st.p.stats[s] = 30; st.p.stats.hunger = 90; st.p.stats.battery = 30; st.p.max.laptop = 100; return st; };
  const use = (id) => { const st = fresh(); st.p.items[id] = 1; const before = { ...st.p.stats }; const r = e.act(st, { t: 'use', item: id }); return { st, before, r }; };
  let x = use('caffe'); assert.ok(x.st.p.stats.patience > x.before.patience + 4 && x.st.p.stats.caffeine > x.before.caffeine + 30);
  x = use('ristretto'); assert.ok(x.st.p.stats.patience > x.before.patience + 30); assert.ok(x.st.p.status.illuminato > 0);
  x = use('panino'); assert.ok(x.st.p.stats.hunger < x.before.hunger - 40);
  x = use('tortellini'); assert.ok(x.st.p.stats.hunger < 31 && x.st.p.stats.patience > x.before.patience + 20);
  x = use('crescentina'); assert.ok(x.st.p.stats.hunger < x.before.hunger - 30);
  x = use('brioche'); assert.ok(x.st.p.stats.hunger < x.before.hunger - 15);
  x = use('cappuccino'); assert.ok(x.st.p.stats.bladder > x.before.bladder + 10);
  x = use('acqua'); assert.ok(x.st.p.stats.bladder > x.before.bladder + 10);
  x = use('powerbank'); assert.ok(x.st.p.stats.battery > x.before.battery + 40);
  x = use('notifica'); assert.ok(x.st.p.status.informed > 0);
  x = use('cartina'); assert.ok(x.st.levels[x.st.p.lvl].seen.every((v) => v === 1)); assert.equal(x.st.p.items.cartina, 1, 'kept');
  x = use('ombrello'); assert.ok(x.st.p.status.ombrello_aperto > 0);
  const st = fresh();
  st.p.items.moneta = 0;
  const m0 = st.p.money;
  const L = st.levels[st.p.lvl]; const k = st.p.y * L.w + st.p.x;
  L.items[k] = ['moneta', 'monete'];
  e.act(st, { t: 'move', d: [0, 0] });
  e.act(st, { t: 'pick' }); e.act(st, { t: 'pick' });
  assert.equal(st.p.money, m0 + 360, 'coins are money');
});

test('caffeine: faster, then the crash', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'crash' });
  galleria(e, st); clearActors(st);
  st.p.items.caffe = 2;
  st.board.services[st.board.mine].delay += 60; // the train far off, so the wait outlasts the coffee
  e.act(st, { t: 'use', item: 'caffe' }); e.act(st, { t: 'use', item: 'caffe' });
  assert.ok(st.p.status.caffeinated !== undefined);
  let crashed = false;
  for (let i = 0; i < 400 && !crashed && !st.end; i++) { st.p.stats.patience = 60; e.act(st, { t: 'wait' }); crashed = st.p.status.crash !== undefined; }
  assert.ok(crashed);
});

test('the toilet takes a euro; hunger and the bladder cost patience when high', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'wc' });
  const l = levelIndex(st, 'galleria'); const L = st.levels[l];
  const wc = Number(Object.keys(L.fix).find((k) => L.fix[k].id === 'bagno'));
  clearActors(st);
  teleport(st, 'galleria', (LL, k) => k === wc + L.w || k === wc - 1 || k === wc + 1);
  st.p.stats.bladder = 90;
  st.p.money = 50;
  assert.equal(e.act(st, { t: 'interact', at: [wc % L.w, Math.floor(wc / L.w)] }).why, 'no-money');
  st.p.money = 150;
  e.act(st, { t: 'interact', at: [wc % L.w, Math.floor(wc / L.w)] });
  assert.ok(st.p.stats.bladder < 5);
  assert.equal(st.p.money, 50);
  const hungry = e.newRun({ seed: 'hungry' });
  hungry.p.stats.hunger = 95; hungry.p.stats.bladder = 100;
  e.act(hungry, { t: 'wait' });
  assert.ok(hungry.p.status.hungry !== undefined && hungry.p.status.emergency !== undefined);
});

test('the one working socket charges the phone; the Sala Club wants a pass; a bench rests', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'socket' });
  const l = levelIndex(st, 'galleria'); const L = st.levels[l];
  const sockets = Object.keys(L.fix).map(Number).filter((k) => L.fix[k].id === 'presa');
  assert.ok(sockets.length >= 1);
  const pub = sockets.find((k) => e.game.tiles[L.tiles[k + L.w]].id !== 'carpet') ?? sockets[0];
  clearActors(st);
  st.p.lvl = l; st.p.x = pub % L.w; st.p.y = Math.floor(pub / L.w) + 1;
  st.p.stats.battery = 10;
  e.act(st, { t: 'interact', at: [pub % L.w, Math.floor(pub / L.w)] });
  assert.ok(st.p.stats.battery > 20);
  const door = [...L.tiles.keys()].find((k) => e.game.tiles[L.tiles[k]].id === 'club_door');
  assert.equal(walkable(e.game, st, l, door % L.w, Math.floor(door / L.w)), false, 'no pass, no club');
  st.p.items.pass_club = 1;
  assert.equal(walkable(e.game, st, l, door % L.w, Math.floor(door / L.w)), true);
  const bench = Number(Object.keys(L.fix).find((k) => L.fix[k].id === 'panchina' && !st.actors.some((a) => a.lvl === l && a.y * L.w + a.x === Number(k))));
  st.p.x = bench % L.w; st.p.y = Math.floor(bench / L.w);
  st.p.stats.patience = 20;
  for (let i = 0; i < 6; i++) e.act(st, { t: 'wait' });
  assert.ok(st.p.stats.patience > 20);
});

// ---------------------------------------------------------------------------------------------
// The classes

test('five distinct classes', async () => {
  const e = await engine({ strike_chance: 0 });
  const runs = e.game.classes.map((c) => e.newRun({ seed: 'cls', cls: c.id }));
  const sig = runs.map((st) => JSON.stringify([st.p.max.patience, st.p.money, st.p.luggage, Object.keys(st.p.items).sort(), st.perks, Object.keys(st.p.status).sort()]));
  assert.equal(new Set(sig).size, 5);
  const [pendolare, turista, studente, manager, nonna] = runs;
  assert.ok(pendolare.p.max.patience < turista.p.max.patience);
  assert.ok(turista.p.luggage > pendolare.p.luggage && turista.p.items.prenotazione === 1 && !turista.p.items.biglietto);
  assert.ok(studente.p.money < 100);
  assert.ok(manager.p.max.laptop > 0 && manager.p.items.pass_club === 1);
  assert.ok(nonna.perks.includes('conosce_tutti') && nonna.p.items.crescentina === 2);
  // The commuter's shortcuts: service doors open; for others they do not.
  const door = (st) => { for (const [l, L] of st.levels.entries()) for (let k = 0; k < L.tiles.length; k++) if (e.game.tiles[L.tiles[k]].id === 'service_door') return walkable(e.game, st, l, k % L.w, Math.floor(k / L.w)); return null; };
  const d1 = door(pendolare); const d2 = door(turista);
  if (d1 !== null) { assert.equal(d1, true); assert.equal(d2, false); }
  // The commuter knows the station; the tourist does not.
  assert.ok(pendolare.levels[pendolare.p.lvl].seen.every((v) => v === 1));
  assert.ok(!turista.levels[turista.p.lvl].seen.every((v) => v === 1));
});

test('the tourist prints the booking at a working machine', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'print', cls: 'turista' });
  const L = st.levels[st.p.lvl];
  const m = Number(Object.keys(L.fix).find((k) => L.fix[k].id === 'biglietteria'));
  clearActors(st);
  st.p.x = m % L.w; st.p.y = Math.floor(m / L.w) + 1;
  e.act(st, { t: 'interact', at: [m % L.w, Math.floor(m / L.w)] });
  assert.equal(st.p.items.biglietto, 1);
  assert.equal(st.p.items.prenotazione, undefined);
});

test('the nonna knows everyone: asking works four times as well', async () => {
  const run = async (cls) => {
    const e = await engine({ strike_chance: 0 });
    const st = e.newRun({ seed: 'ask', cls });
    galleria(e, st); clearActors(st);
    const a = put(e, st, 'coda');
    let n = 0;
    while (a.mode !== 'calm' && n < 20) { e.act(st, { t: 'act', a: 'chiedi', at: [a.x, a.y] }); n++; }
    return n;
  };
  assert.ok(await run('nonna') < await run('pendolare'));
});

test('the manager without a socket goes offline, and it costs', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'mgr', cls: 'manager' });
  st.p.stats.laptop = 0;
  e.act(st, { t: 'wait' });
  assert.ok(st.p.status.offline !== undefined);
});

// ---------------------------------------------------------------------------------------------
// Replays

test('a journey replays from its seed and commands to the same fingerprint', async () => {
  const e = await engine();
  for (const cls of ['pendolare', 'nonna']) {
    const st = e.newRun({ seed: `replay-${cls}`, cls });
    botPlay(e, st, (x) => x.turn > 150);
    const again = e.load(JSON.parse(JSON.stringify(e.save(st))));
    assert.equal(e.fingerprint(again), e.fingerprint(st), cls);
  }
});
