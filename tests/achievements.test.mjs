// The achievements: what a journey earns (js/achievements.js), every id and stat in
// achievements.json, every icon on disk; the tracker reports to a fake library and never changes
// the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { engine, botPlay } from './load.mjs';
import { earned, trackAchievements } from '../js/achievements.js';

const ROOT = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('achievements.json', ROOT), 'utf8'));
const ids = new Set(manifest.achievements.map((a) => a.id));
const stats = new Set(manifest.stats.map((s) => s.id));

test('every achievement has an icon on disk, and the manifest is well formed', () => {
  assert.equal(manifest.game, 'binario-xvi');
  for (const a of manifest.achievements) {
    assert.match(a.id, /^[A-Z0-9_]+$/);
    assert.ok(existsSync(new URL(a.icon, ROOT)), a.icon);
    if (a.stat) assert.ok(stats.has(a.stat), a.stat);
  }
  for (const c of ['PENDOLARE', 'TURISTA', 'STUDENTE', 'MANAGER', 'NONNA']) assert.ok(ids.has(`CLASSE_${c}`));
});

function fake() {
  const got = { unlocked: new Set(), stats: {} };
  const api = {
    unlock(id) { assert.ok(ids.has(id), `unknown achievement ${id}`); got.unlocked.add(id); },
    add(id, n) { assert.ok(stats.has(id), `unknown stat ${id}`); got.stats[id] = (got.stats[id] || 0) + n; },
    set(id, v) { assert.ok(stats.has(id), `unknown stat ${id}`); got.stats[id] = Math.max(got.stats[id] || 0, v); },
  };
  return { got, sink: () => api };
}

test('a won journey earns "Caught it" and its class; the tracker does not touch the run', async () => {
  const e = await engine({ strike_chance: 0 });
  let won = null;
  for (let i = 0; i < 12 && !won; i++) {
    const st = botPlay(e, e.newRun({ seed: `ach-${i}` }));
    if (st.end.win) won = st;
  }
  assert.ok(won, 'the bot won one of twelve');
  const before = e.fingerprint(won);
  const { got, sink } = fake();
  const ach = trackAchievements(sink);
  ach.after(won);
  ach.ended(won);
  assert.equal(e.fingerprint(won), before);
  assert.ok(got.unlocked.has('CLASSE_PENDOLARE'));
  assert.equal(got.stats.trains_caught, 1);
  assert.equal(got.stats.journeys, 1);
  assert.ok(got.stats.minutes_waited > 0);
});

test('special journeys earn their achievements', async () => {
  const e = await engine({ strike_chance: 0 });
  const st = e.newRun({ seed: 'special' });
  st.tally['use.ristretto'] = 1; st.tally.left_cleared = 3; st.tally['stolen.panino'] = 1; st.tally.lift_ride = 1;
  st.seenLevels.push(st.levels.findIndex((L) => L.id === 'kissride'));
  const s = st.board.services[st.board.mine];
  s.coach = s.coaches; s.delay = 65; s.reversed = true;
  st.end = { id: 'boarded_strike', win: true, at: 100, points: 1 };
  const u = new Set(earned(st, true).unlock);
  for (const id of ['RISTRETTO_LEGGENDARIO', 'MAI_A_SINISTRA', 'PICCIONE', 'ASCENSORE', 'KISS_AND_RIDE', 'CARROZZA_8', 'SCIOPERO', 'SANTO_PAZIENZA', 'COMPOSIZIONE_INVERTITA', 'CLASSE_PENDOLARE']) assert.ok(u.has(id), id);
  st.end = { id: 'aeroporto', win: false, at: 100, points: 1 };
  assert.ok(earned(st, true).unlock.includes('VOLO'));
  st.end = { id: 'taxi', win: false, at: 100, points: 1 };
  assert.ok(earned(st, true).unlock.includes('TAXI'));
  for (const id of earned(st, true).unlock) assert.ok(ids.has(id), id);
});
