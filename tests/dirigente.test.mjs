// The code from Dirigente Movimento: it round-trips, it refuses typos, it sets the board's base
// delays (and only those), the player's train is still late, never early, and a run with a code
// replays to the same fingerprint from its save.
import test from 'node:test';
import assert from 'node:assert/strict';
import { engine, botPlay } from './load.mjs';
import { encode, decode, DESTS, newRunWith, saveWith, loadWith } from '../js/dirigente.js';

test('the code round-trips every delay, and refuses what is not a code', () => {
  const d = { venezia: 12, milano: 0, torino: 63, roma: 25, napoli: 7, firenze: 40 };
  const code = encode(d);
  assert.match(code, /^XVI-[0-9A-Z]{5}-[0-9A-Z]{5}$/);
  assert.deepEqual(decode(code), d);
  assert.deepEqual(decode(code.toLowerCase().replace(/-/g, ' ')), d, 'spaces and lower case are fine');
  assert.deepEqual(decode(encode({ roma: 99 })).roma, 63, 'capped at 63 minutes');
  assert.equal(decode('XVI-00000-00000'), null);
  const typo = code.slice(0, 6) + (code[6] === 'A' ? 'B' : 'A') + code.slice(7);
  assert.equal(decode(typo), null, 'a typo fails the check');
  assert.equal(decode(''), null);
  assert.equal(DESTS.length, 6);
});

test('the code sets the base delays of the board, and the run stays always late', async () => {
  const e = await engine();
  const delays = { venezia: 20, milano: 5, torino: 30, roma: 15, napoli: 45, firenze: 10 };
  const code = encode(delays);
  for (let i = 0; i < 6; i++) {
    const plain = e.newRun({ seed: `code-${i}` });
    const st = newRunWith(e, { seed: `code-${i}` }, code);
    assert.equal(st.dirigente, code);
    // The same run otherwise: the same journey, the same services, other delays.
    assert.equal(st.board.services.length, plain.board.services.length);
    for (const s of st.board.services) {
      assert.equal(s.delay, delays[s.dest], `${s.dest}: the code's delay`);
      assert.equal(s.shown, delays[s.dest]);
    }
    // Played on: the player's train never runs earlier than the code said, and is late.
    const mine = st.board.services[st.board.mine];
    const base = mine.delay;
    botPlay(e, st, (x) => { assert.ok(x.board.services[x.board.mine].delay >= base); return false; }, 600);
    assert.ok(st.board.services[st.board.mine].delay > 0, 'always late');
  }
  // A code that says on time: the first slip comes as ever.
  const st = newRunWith(e, { seed: 'code-zero' }, encode({}));
  const mine = st.board.services[st.board.mine];
  assert.equal(mine.delay, 0);
  botPlay(e, st, (x) => x.board.services[x.board.mine].delay > 0, 2000);
  assert.ok(mine.delay > 0, 'the first slip still makes it late');
});

test('a run with a code replays from its save to the same fingerprint; without one, nothing changes', async () => {
  const e = await engine();
  const code = encode({ venezia: 14, milano: 22, torino: 8, roma: 31, napoli: 5, firenze: 18 });
  const st = newRunWith(e, { seed: 'code-replay', cls: 'pendolare' }, code);
  // Stopped before the end (a command after the end leaves nothing in the save, only in st.out).
  botPlay(e, st, (x) => x.time > 1200, 400);
  assert.ok(!st.end);
  const save = saveWith(e, st);
  assert.equal(save.dirigente, code);
  const again = loadWith(e, JSON.parse(JSON.stringify(save)));
  assert.equal(e.fingerprint(again), e.fingerprint(st));
  // No code: the engine's own save and load, unchanged.
  const plain = e.newRun({ seed: 'code-replay', cls: 'pendolare' });
  botPlay(e, plain, (x) => x.time > 1200, 400);
  assert.equal(saveWith(e, plain).dirigente, undefined);
  assert.equal(e.fingerprint(loadWith(e, e.save(plain))), e.fingerprint(plain));
  assert.equal(e.fingerprint(newRunWith(e, { seed: 'x' }, '')), e.fingerprint(e.newRun({ seed: 'x' })), 'an empty code is no code');
});
