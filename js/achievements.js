// Binario XVI's achievements: what the player's own journeys earn. achievements.json (at the root)
// lists them; the openachievements library (vendor/openachievements) keeps the progress and
// reports it (to Wavedash, when the game runs there). This module only decides what to report,
// from the run's state after each of the player's own commands: replays, the simulator and the
// tests earn nothing, and it never changes the run.
//
//   const ach = trackAchievements(engine, () => window.openachievements);
//   ach.after(st)        // after each live command
//   ach.ended(st)        // once, when the run ends

const ISLAND = (p) => (p === 16 || p === 17 ? 'A' : p === 18 || p === 19 ? 'B' : String(p));

/** What a finished (or running) run has earned: { unlock: [ids], add: {stat: n}, set: {stat: v} }. */
export function earned(st, ended) {
  const out = { unlock: [], add: {}, set: {} };
  const t = st.tally || {};
  const s = st.board.services[st.board.mine];
  if ((t['use.ristretto'] || 0) > 0) out.unlock.push('RISTRETTO_LEGGENDARIO');
  if ((t.left_cleared || 0) >= 3) out.unlock.push('MAI_A_SINISTRA');
  if ((t['stolen.panino'] || 0) > 0) out.unlock.push('PICCIONE');
  if (st.seenLevels && st.levels.some((L, i) => L.id === 'kissride' && st.seenLevels.includes(i))) out.unlock.push('KISS_AND_RIDE');
  if ((t.lift_ride || 0) > 0) out.unlock.push('ASCENSORE');
  if (!ended || !st.end) return out;
  const win = st.end.win;
  out.add.journeys = 1;
  out.add.minutes_waited = Math.round(st.time / 60);
  out.add.coffees = (t['use.caffe'] || 0) + (t['use.cappuccino'] || 0) + (t['use.ristretto'] || 0);
  if (win) {
    out.add.trains_caught = 1;
    out.set.longest_delay = s.delay;
    out.unlock.push(`CLASSE_${st.cls.toUpperCase()}`);
    if (s.coach === s.coaches) out.unlock.push('CARROZZA_8');
    if (st.end.id === 'boarded_strike') out.unlock.push('SCIOPERO');
    if (s.delay >= 60) out.unlock.push('SANTO_PAZIENZA');
    if (s.changes > 0 && (t.changes_heard || 0) > 0 && ISLAND(s.prevPlatform) !== ISLAND(s.platform)) out.unlock.push('CAMBIO_BINARIO');
    if (s.reversed) out.unlock.push('COMPOSIZIONE_INVERTITA');
  }
  if (st.end.id === 'taxi') out.unlock.push('TAXI');
  if (st.end.id === 'aeroporto') out.unlock.push('VOLO');
  return out;
}

export function trackAchievements(sink) {
  const done = new Set();
  const report = (fn) => {
    const oa = sink();
    if (!oa) return;
    try { fn(oa); } catch (e) { console.warn('achievements:', e); }
  };
  return {
    after(st) {
      for (const id of earned(st, false).unlock) if (!done.has(id)) { done.add(id); report((oa) => oa.unlock(id)); }
    },
    ended(st) {
      const e = earned(st, true);
      for (const id of e.unlock) if (!done.has(id)) { done.add(id); report((oa) => oa.unlock(id)); }
      for (const [k, v] of Object.entries(e.add)) if (v) report((oa) => oa.add(k, v));
      for (const [k, v] of Object.entries(e.set)) report((oa) => oa.set(k, v));
      return e.unlock;
    },
    reset() { done.clear(); },
  };
}
