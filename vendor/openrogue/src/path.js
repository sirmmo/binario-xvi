// Pathfinding with flow fields: Dijkstra from one or more goals over a level's grid, giving every
// cell its cost to the nearest goal; an actor (or the bot, or the player's travel) steps to the
// neighbour with the lowest cost. Costs are integers and ties break in a fixed order, so every
// browser takes the same steps. Eight directions; a diagonal costs 14 where a straight step costs
// 10, and may not cut a corner past a wall.

export const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];
export const INF = 0x3fffffff;

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const { k, v } = this;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] < key || (k[p] === key && v[p] <= val)) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const { k, v } = this;
    const top = v[0]; const key = k.pop(); const val = v.pop();
    if (k.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= k.length) break;
        if (c + 1 < k.length && (k[c + 1] < k[c] || (k[c + 1] === k[c] && v[c + 1] < v[c]))) c++;
        if (key < k[c] || (key === k[c] && val <= v[c])) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = key; v[i] = val;
    }
    return top;
  }
}

/**
 * A flow field: cost[y*w+x] to reach the nearest of `goals` (indices), moving through cells where
 * `cost(x, y)` is a positive step cost (10 for an ordinary cell) or Infinity/0 for blocked.
 * `limit` stops the search beyond that cost; `edge(fromX, fromY, toX, toY)`, if given, may forbid a
 * step (against an escalator, say).
 */
export function flowField(w, h, goals, cost, limit = INF, edge = null) {
  const dist = new Int32Array(w * h).fill(INF);
  const heap = new Heap();
  for (const g of goals) { dist[g] = 0; heap.push(0, g); }
  while (heap.size) {
    const i = heap.pop();
    const d = dist[i];
    if (d > limit) break;
    const x = i % w; const y = (i - x) / w;
    for (let s = 0; s < 8; s++) {
      const [dx, dy] = STEPS[s];
      const X = x + dx; const Y = y + dy;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const c = cost(X, Y);
      if (!(c > 0) || c === Infinity) continue;
      if (s >= 4 && (!(cost(x + dx, y) > 0) || cost(x + dx, y) === Infinity || !(cost(x, y + dy) > 0) || cost(x, y + dy) === Infinity)) continue;
      // `edge(fromX, fromY, toX, toY)`: whether one may step from the neighbour into this cell (the
      // search runs from the goals outwards, so the step it stands for goes the other way).
      if (edge && !edge(X, Y, x, y)) continue;
      const nd = d + (s >= 4 ? Math.round(c * 1.4) : c);
      const j = Y * w + X;
      if (nd < dist[j]) { dist[j] = nd; heap.push(nd, j); }
    }
  }
  return dist;
}

/** The step [dx, dy] down the field from (x, y), or null at a goal or where nothing is lower. `free(x, y)` may veto a cell. */
export function stepDown(field, w, h, x, y, free = () => true) {
  let best = field[y * w + x]; let out = null;
  for (let s = 0; s < 8; s++) {
    const [dx, dy] = STEPS[s];
    const X = x + dx; const Y = y + dy;
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const v = field[Y * w + X];
    // A diagonal step may not cut a corner: both cells beside it must be reachable.
    if (s >= 4 && (field[y * w + X] >= INF || field[Y * w + x] >= INF)) continue;
    if (v < best && free(X, Y)) { best = v; out = [dx, dy]; }
  }
  return out;
}

/** The whole path from (x, y) down the field, as indices (without the start). */
export function pathDown(field, w, h, x, y, max = 10000) {
  const out = [];
  for (let n = 0; n < max; n++) {
    const s = stepDown(field, w, h, x, y);
    if (!s) break;
    x += s[0]; y += s[1];
    out.push(y * w + x);
  }
  return out;
}
