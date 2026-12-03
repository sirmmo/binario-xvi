// Meta-progression: a card kept between runs (the game saves it, in the browser's localStorage).
// A run's ending gives points (its `points`, plus [meta] per_minute for every minute played);
// classes unlock when the points earned in all reach their `unlock`; perks are bought with points
// and put in the card's slots ([meta] slots) to start each run with.

export function newCard(G) {
  return {
    v: 1, points: 0, total: 0, runs: 0, wins: 0, endings: {}, perks: [], active: [],
    classes: G.classes.filter((c) => c.unlock <= 0).map((c) => c.id), best: {},
  };
}

/** A card read back (from JSON), made whole for this game. */
export function cardFrom(G, data) {
  const c = { ...newCard(G), ...(data && typeof data === 'object' ? data : {}) };
  c.perks = c.perks.filter((p) => G.index.perks.has(p));
  c.active = c.active.filter((p) => c.perks.includes(p)).slice(0, G.meta.slots);
  for (const k of G.classes) if (k.unlock <= c.total && !c.classes.includes(k.id)) c.classes.push(k.id);
  return c;
}

/** Records a finished run; returns what it brought: { points, classes (newly unlocked) }. */
export function recordRun(G, card, st) {
  if (!st.end) return { points: 0, classes: [] };
  const points = st.end.points;
  card.points += points; card.total += points; card.runs++;
  if (st.end.win) card.wins++;
  card.endings[st.end.id] = (card.endings[st.end.id] || 0) + 1;
  const b = card.best[st.cls] || { wins: 0, fastest: null };
  if (st.end.win) { b.wins++; b.fastest = b.fastest === null ? st.time : Math.min(b.fastest, st.time); }
  card.best[st.cls] = b;
  const classes = [];
  for (const k of G.classes) if (k.unlock <= card.total && !card.classes.includes(k.id)) { card.classes.push(k.id); classes.push(k.id); }
  return { points, classes };
}

export function buyPerk(G, card, id) {
  const p = G.index.perks.get(id);
  if (!p || card.perks.includes(id) || card.points < p.cost) return false;
  card.points -= p.cost;
  card.perks.push(id);
  if (card.active.length < G.meta.slots) card.active.push(id);
  return true;
}

export function togglePerk(G, card, id) {
  if (!card.perks.includes(id)) return false;
  if (card.active.includes(id)) card.active = card.active.filter((x) => x !== id);
  else if (card.active.length < G.meta.slots) card.active.push(id);
  else return false;
  return true;
}
