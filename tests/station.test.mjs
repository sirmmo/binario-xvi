// The station: every level generates in one piece, the levels join up, and every high-speed
// platform can be reached from the street in the time before a train with no delay leaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { engine } from './load.mjs';
import { walkable } from '../vendor/openrogue/src/engine.js';

const SEEDS = Array.from({ length: 25 }, (_, i) => `station-${i}`);

test('the game loads, with every level, class, actor and item it promises', async () => {
  const e = await engine();
  const G = e.game;
  assert.deepEqual(G.levels.map((l) => l.id), ['strada', 'sottopasso', 'kissride', 'galleria', 'scale', 'binari', 'marconi']);
  assert.deepEqual(G.classes.map((c) => c.id), ['pendolare', 'turista', 'studente', 'manager', 'nonna']);
  for (const a of ['turista', 'gita', 'piccione', 'sinistra', 'vivavoce', 'borsa', 'dialogatore', 'spicci', 'macchinetta', 'wifi', 'coda', 'controllore']) assert.ok(G.index.actors.has(a), a);
  for (const a of ['permesso', 'schiva', 'sospiro', 'occhiataccia', 'chiedi']) assert.ok(G.index.actions.has(a), a);
  for (const r of ['common', 'magic', 'rare', 'legendary']) assert.ok(G.items.some((i) => i.rarity === r), r);
  assert.deepEqual(G.warnings, []);
});

/** A cell one could walk if every door were open (doors, the lift and the shortcuts count as open). */
function passable(G, st, l, x, y) {
  const L = st.levels[l];
  if (x < 0 || y < 0 || x >= L.w || y >= L.h) return false;
  const k = y * L.w + x;
  const t = G.tiles[L.tiles[k]];
  const f = L.fix[k];
  return t.walk && (!f || G.index.fixtures.get(f.id).walk) && t.id !== 'train_door';
}

/** Cells reached from the start, across links, with every door open. */
function reach(G, st) {
  const seen = st.levels.map((L) => new Uint8Array(L.w * L.h));
  const q = [[st.p.lvl, st.p.y * st.levels[st.p.lvl].w + st.p.x]];
  seen[q[0][0]][q[0][1]] = 1;
  while (q.length) {
    const [l, k] = q.pop();
    const L = st.levels[l];
    const x = k % L.w; const y = Math.floor(k / L.w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx; const Y = y + dy;
      if (!passable(G, st, l, X, Y)) continue;
      const j = Y * L.w + X;
      if (!seen[l][j]) { seen[l][j] = 1; q.push([l, j]); }
    }
    const link = L.links[k];
    if (link && link.to && !seen[link.to[0]][link.to[1]]) {
      seen[link.to[0]][link.to[1]] = 1; q.push(link.to);
    }
  }
  return seen;
}

test('every level is one piece and reached from the street (but for the lift, the doors and the shortcuts)', async () => {
  const e = await engine();
  const G = e.game;
  for (const seed of SEEDS) {
    const st = e.newRun({ seed });
    const seen = reach(G, st);
    st.levels.forEach((L, l) => {
      let total = 0; let got = 0;
      for (let k = 0; k < L.tiles.length; k++) {
        const x = k % L.w; const y = Math.floor(k / L.w);
        if (!passable(G, st, l, x, y)) continue;
        total++; if (seen[l][k]) got++;
      }
      assert.ok(total > 0, `${seed} ${L.id} has floor`);
      assert.equal(got, total, `${seed}: ${L.id} has ${total - got} walkable cells out of reach`);
    });
  }
});

test('each link joins two levels, both ways', async () => {
  const e = await engine();
  const st = e.newRun({ seed: 'links' });
  const keys = new Map();
  st.levels.forEach((L, l) => { for (const [k, v] of Object.entries(L.links)) keys.set(v.key, [...(keys.get(v.key) || []), l]); });
  for (const k of ['sotto-atrio', 'sotto-b1', 'kiss', 'av-1', 'lift', 'marconi', 'kiss-av', 'scale-1', 'scale-2', 'A1', 'A2', 'B1', 'B2']) {
    assert.equal(keys.get(k)?.length, 2, k);
  }
});

/** The fewest seconds from the start to any cell passing `goal`, walking at the game's turn. */
function secondsTo(e, st, goal) {
  const G = e.game;
  const dist = st.levels.map((L) => new Float64Array(L.w * L.h).fill(Infinity));
  const start = [st.p.lvl, st.p.y * st.levels[st.p.lvl].w + st.p.x];
  dist[start[0]][start[1]] = 0;
  const heap = [[0, ...start]];
  const pop = () => { let b = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[b][0]) b = i; return heap.splice(b, 1)[0]; };
  while (heap.length) {
    const [d, l, k] = pop();
    if (d > dist[l][k]) continue;
    const L = st.levels[l];
    if (goal(L, k)) return d;
    const x = k % L.w; const y = Math.floor(k / L.w);
    const t = G.tiles[L.tiles[k]];
    const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of steps) {
      const X = x + dx; const Y = y + dy;
      if (X < 0 || Y < 0 || X >= L.w || Y >= L.h || !walkable(G, st, l, X, Y)) continue;
      const nt = G.tiles[L.tiles[Y * L.w + X]];
      if (nt.conveyor && nt.conveyor[0] * dx + nt.conveyor[1] * dy < 0) continue;   // not against an escalator
      let c = G.time.turn * nt.cost;
      if (nt.tags.includes('stairs')) c *= 1 + 2 * G.time.luggage;
      if (t.conveyor) c = Math.min(c, G.time.turn);
      const j = Y * L.w + X;
      if (d + c < dist[l][j]) { dist[l][j] = d + c; heap.push([d + c, l, j]); }
    }
    const link = L.links[k];
    if (link && link.to && d < dist[link.to[0]][link.to[1]]) { dist[link.to[0]][link.to[1]] = d; heap.push([d, ...link.to]); }
  }
  return Infinity;
}

test('every platform, 16 to 19, is reached from the start before a train with no delay leaves', async () => {
  const e = await engine();
  const G = e.game;
  for (const seed of SEEDS.slice(0, 12)) {
    const st = e.newRun({ seed });
    const lead = st.board.services[st.board.mine].sched;
    for (const p of [16, 17, 18, 19]) {
      // The far end of the platform, the worst place a coach can stop.
      const far = (L, k) => L.id === 'binari' && G.tiles[L.tiles[k]].id === 'edge' && L.data[k]?.platform === p && L.data[k]?.coach === G.service.coaches;
      const near = (L, k) => L.id === 'binari' && G.tiles[L.tiles[k]].id === 'edge' && L.data[k]?.platform === p && L.data[k]?.coach === 1;
      const s = Math.max(secondsTo(e, st, far), secondsTo(e, st, near));
      assert.ok(s < Infinity, `${seed}: platform ${p} unreachable`);
      assert.ok(s <= lead - 150, `${seed}: platform ${p} takes ${Math.round(s / 60)} min, the train leaves in ${Math.round(lead / 60)}`);
    }
  }
});

test('the same seed makes the same station, and another seed another', async () => {
  const e = await engine();
  const a = e.newRun({ seed: 'same' }); const b = e.newRun({ seed: 'same' }); const c = e.newRun({ seed: 'other' });
  assert.equal(e.fingerprint(a), e.fingerprint(b));
  assert.notEqual(e.fingerprint(a), e.fingerprint(c));
});
