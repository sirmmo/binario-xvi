// Binario XVI's own layers on top of OpenRogue's renderer: the trains (drawn in code, in liveries
// of the game's fictional trains), the platforms' numbers and sector letters, where your coach
// stops once you know it, the escalator banks' signs, a glow under loot by rarity, the tourists'
// trolleys. Pixels are "art pixels": one is `scale` screen pixels, as for the atlas's sprites.

const MINI = {   // 3×5 digits and a few letters, for in-world signs
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111',
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', '-': '000000111000000', X: '101101010101101', V: '101101101101010',
  I: '111010010010111',
};

function mini(ctx, text, ax, ay, scale, color) {
  ctx.fillStyle = color;
  let x = ax;
  for (const ch of String(text)) {
    const g = MINI[ch];
    if (g) for (let i = 0; i < 15; i++) if (g[i] === '1') ctx.fillRect(x + (i % 3) * scale, ay + Math.floor(i / 3) * scale, scale, scale);
    x += 4 * scale;
  }
  return x - ax;
}
const miniWidth = (text, scale) => String(text).length * 4 * scale - scale;

const LIVERY = {
  'Saetta Rossa': { body: '#efe9dc', stripe: '#c22a36', bolt: '#ffcd3a', nose: '#c22a36' },
  'Saetta Argento': { body: '#d4d8de', stripe: '#2f5fbf', bolt: '#f4f4f4', nose: '#2f5fbf' },
  'Freccia del Sud': { body: '#efe9dc', stripe: '#1f8a5a', bolt: '#ffcd3a', nose: '#1f8a5a' },
};

/** Per level: each platform's track rows, door cells and coach extents. Cached by level object. */
const layoutCache = new WeakMap();
function platformsOf(G, L) {
  if (layoutCache.has(L)) return layoutCache.get(L);
  const out = {};
  for (let k = 0; k < L.tiles.length; k++) {
    const t = G.tiles[L.tiles[k]].id;
    if (t !== 'track' && t !== 'train_door') continue;
    const d = L.data[k];
    if (!d || !d.platform) continue;
    const x = k % L.w; const y = Math.floor(k / L.w);
    const P = out[d.platform] || (out[d.platform] = { rows: new Set(), doors: [], coaches: {}, xmin: Infinity, xmax: -Infinity });
    P.rows.add(y);
    if (t === 'train_door') P.doors.push({ x, y, coach: d.coach });
    if (d.coach > 0) {
      const c = P.coaches[d.coach] || (P.coaches[d.coach] = { x0: x, x1: x });
      c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x);
    }
    P.xmin = Math.min(P.xmin, x); P.xmax = Math.max(P.xmax, x);
  }
  const edges = {};
  for (let k = 0; k < L.tiles.length; k++) {
    if (G.tiles[L.tiles[k]].id !== 'edge') continue;
    const d = L.data[k];
    if (d && d.platform) (edges[d.platform] = edges[d.platform] || []).push({ x: k % L.w, y: Math.floor(k / L.w), coach: d.coach });
  }
  for (const [p, P] of Object.entries(out)) {
    P.rows = [...P.rows].sort((a, b) => a - b);
    P.edges = edges[p] || [];
    P.doorRow = P.doors.length ? P.doors[0].y : P.rows[0];
    P.sideTop = P.doorRow === P.rows[0];          // the platform is above the train: its side faces up
  }
  layoutCache.set(L, out);
  return out;
}

const slideStart = new Map();

/** The hooks for createRenderer: trains under the actors, signs and highlights over them. */
export function gameHooks(getState) {
  return {
    under(ctx, { G, view, cam, sx, sy }) {
      const L = view.level;
      if (L.id !== 'binari') return;
      const plats = platformsOf(G, L);
      const s = cam.scale; const T = 16;
      const st = getState();
      // Trains: every service on the board standing at its platform.
      for (const svc of st ? st.board.services : []) {
        const P = plats[svc.platform];
        if (!P || svc.cancelled) continue;
        if (!['arriving', 'open', 'closing'].includes(svc.phase)) continue;
        const key = `${svc.number}-${svc.sched}`;
        if (!slideStart.has(key)) slideStart.set(key, performance.now());
        const t = Math.min(1, (performance.now() - slideStart.get(key)) / 2600);
        const ease = 1 - (1 - t) ** 3;
        const lv = LIVERY[svc.train] || LIVERY['Saetta Rossa'];
        const coachList = Object.keys(P.coaches).map(Number).sort((a, b) => a - b);
        const x0 = P.coaches[coachList[0]].x0 - 2; const x1 = P.coaches[coachList[coachList.length - 1]].x1 + 2;
        const top = Math.min(...P.rows); const len = (x1 - x0 + 1) * T;
        const off = svc.phase === 'arriving' ? Math.round((1 - ease) * (len + 200)) : 0;
        const ox = sx(x0) + off * s; const oy = sy(top);
        const px = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(ox + x * s, oy + y * s, w * s, h * s); };
        const W = len; const H = 2 * T;
        const sideY = P.sideTop ? 0 : T; const roofY = P.sideTop ? T : 0;
        // Body.
        px(2, 1, W - 4, H - 2, '#1a1c2c');
        px(3, roofY + 1, W - 6, T - 2, '#b9bec6');
        for (let x = 10; x < W - 10; x += 12) px(x, roofY + 4, 6, 3, '#8d939c');
        px(3, sideY + 1, W - 6, T - 2, lv.body);
        // The windows band, the livery stripe and its bolt.
        const wy = P.sideTop ? sideY + 3 : sideY + 3;
        px(6, wy, W - 12, 4, '#22304f');
        for (let x = 8; x < W - 8; x += 7) px(x, wy, 1, 4, lv.body);
        px(3, sideY + 9, W - 6, 3, lv.stripe);
        for (let x = 20; x < W - 20; x += 48) { px(x, sideY + 8, 4, 1, lv.bolt); px(x + 3, sideY + 9, 4, 1, lv.bolt); px(x + 6, sideY + 10, 4, 1, lv.bolt); px(x + 9, sideY + 11, 4, 1, lv.bolt); }
        // The noses.
        px(0, 4, 6, H - 8, lv.nose); px(W - 6, 4, 6, H - 8, lv.nose);
        px(1, sideY + 3, 3, 4, '#22304f'); px(W - 4, sideY + 3, 3, 4, '#22304f');
        // Coaches: gaps, numbers, doors.
        const n = coachList.length;
        for (const c of coachList) {
          const C = P.coaches[c];
          const cx0 = (C.x0 - x0) * T; const cx1 = (C.x1 - x0 + 1) * T;
          px(cx0 - 1, 1, 2, H - 2, '#1a1c2c');
          const num = svc.reversed ? n + 1 - c : c;
          if (svc === st.board.services[st.board.mine] || true) {
            const label = String(num);
            const lw = miniWidth(label, 1);
            px(Math.round((cx0 + cx1) / 2 - lw / 2) - 1, roofY + 5, lw + 2, 7, '#1a1c2c');
            mini(ctx, label, ox + (Math.round((cx0 + cx1) / 2 - lw / 2)) * s, oy + (roofY + 6) * s, s, '#f4f4f4');
          }
        }
        const open = svc.phase === 'open' || svc.phase === 'closing';
        for (const d of P.doors) {
          const dx = (d.x - x0) * T + 4;
          if (open) { px(dx, sideY + 2, 8, T - 3, '#0e0f16'); px(dx + 1, sideY + 3, 6, 2, '#ffe9a8'); }
          else { px(dx, sideY + 2, 8, T - 3, '#1a1c2c'); px(dx + 1, sideY + 3, 6, T - 5, lv.body); px(dx + 4, sideY + 3, 1, T - 5, '#8d939c'); }
        }
        if (svc.phase === 'closing' && Math.floor(performance.now() / 300) % 2) {
          for (const d of P.doors) px((d.x - x0) * T + 4, sideY + 1, 8, 1, '#ff4040');
        }
      }
      // Your coach's stop, once you know it: a glow on the yellow line, under whoever stands there.
      const svcV = view.service;
      const knownPlatU = svcV ? (svcV.truePlatform ?? svcV.platform) : null;
      for (const [p, P] of Object.entries(plats)) {
        if (!(svcV && svcV.stop > 0 && Number(p) === knownPlatU)) continue;
        const pulse = 0.35 + 0.25 * Math.sin(performance.now() / 260);
        ctx.fillStyle = `rgba(255,214,58,${pulse.toFixed(2)})`;
        for (const e of P.edges) if (e.coach === svcV.stop && L.seen[e.y * L.w + e.x]) ctx.fillRect(sx(e.x), sy(e.y) + 2 * s, 16 * s, 12 * s);
      }
    },
    over(ctx, { G, view, cam, sx, sy }) {
      const L = view.level;
      const s = cam.scale;
      const seen = (x, y) => L.seen[y * L.w + x];
      if (L.id === 'binari') {
        const plats = platformsOf(G, L);
        const svc = view.service;
        const knownPlat = svc ? (svc.truePlatform ?? svc.platform) : null;
        for (const [p, P] of Object.entries(plats)) {
          // Platform numbers, every dozen cells along the yellow line, and sector letters.
          const byX = new Map(P.edges.map((e) => [e.x, e]));
          for (const e of P.edges) {
            if (!seen(e.x, e.y)) continue;
            if ((e.x - P.xmin) % 12 === 3) {
              const label = String(p);
              const w = miniWidth(label, s) + 4 * s;
              const X = sx(e.x) + 8 * s - w / 2; const Y = sy(e.y) + 4 * s;
              ctx.fillStyle = '#1a1c2c'; ctx.fillRect(X - s, Y - s, w + 2 * s, 9 * s);
              ctx.fillStyle = '#2f5fbf'; ctx.fillRect(X, Y, w, 7 * s);
              mini(ctx, label, X + 2 * s, Y + s, s, '#f4f4f4');
            }
            if (e.coach > 0) {
              const C = P.coaches[e.coach];
              if (C && e.x === Math.round((C.x0 + C.x1) / 2) && byX.has(e.x)) {
                const letter = 'ABCDEFGHIJKL'[e.coach - 1];
                const X = sx(e.x) + 4 * s; const Y = sy(e.y) + (P.sideTop ? 9 : 1) * s;
                ctx.fillStyle = '#1a1c2c'; ctx.fillRect(X - s, Y - s, 9 * s, 7 * s);
                ctx.fillStyle = '#f4f4f4'; ctx.fillRect(X, Y, 7 * s, 5 * s);
                mini(ctx, letter, X + 2 * s, Y, s, '#22304f');
              }
            }
          }
        }
      }
      // Signs held in the tiles' data (the escalator banks: "16-17").
      for (const [k, d] of Object.entries(L.data)) {
        if (!d || !d.sign) continue;
        const x = Number(k) % L.w; const y = Math.floor(Number(k) / L.w);
        if (!seen(x, y)) continue;
        const label = String(d.sign);
        const w = miniWidth(label, s) + 4 * s;
        const X = sx(x) + 8 * s - w / 2; const Y = sy(y) - 4 * s;
        ctx.fillStyle = '#1a1c2c'; ctx.fillRect(X - s, Y - s, w + 2 * s, 9 * s);
        ctx.fillStyle = '#2f5fbf'; ctx.fillRect(X, Y, w, 7 * s);
        mini(ctx, label, X + 2 * s, Y + s, s, '#f4f4f4');
      }
    },
    item(ctx, { it, dx, dy, scale }) {
      const col = { common: 'rgba(244,244,244,0.25)', magic: 'rgba(90,160,255,0.45)', rare: 'rgba(255,216,74,0.5)', legendary: 'rgba(255,154,42,0.7)' }[it.rarity];
      const pulse = it.rarity === 'legendary' ? 1 + 0.15 * Math.sin(performance.now() / 200) : 1;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(dx + 8 * scale, dy + 9 * scale, 7 * scale * pulse, 5 * scale * pulse, 0, 0, Math.PI * 2);
      ctx.fill();
    },
    actor(ctx, { a, d, dx, dy, scale }) {
      if (d.id === 'turista') {
        // The trolley, beside them.
        ctx.fillStyle = '#1a1c2c'; ctx.fillRect(dx + 11 * scale, dy + 3 * scale, 6 * scale, 11 * scale);
        ctx.fillStyle = a.uid % 2 ? '#e04050' : '#3b5dc9'; ctx.fillRect(dx + 12 * scale, dy + 4 * scale, 4 * scale, 9 * scale);
        ctx.fillStyle = '#1a1c2c'; ctx.fillRect(dx + 13 * scale, dy, 2 * scale, 3 * scale);
      }
    },
    floor(t) {
      // Under fixtures drawn with transparency, the right floor.
      return null;
    },
  };
}

/**
 * A train on its own (for the title and the store's art): `w` art pixels long, two tiles high,
 * its side (doors, stripe) along the bottom, at screen position (x, y), `scale` screen pixels a
 * pixel; `open` doors; `mark` a coach to outline.
 */
export function paintTrain(ctx, x, y, w, scale, train = 'Saetta Rossa', open = false, coaches = 8, mark = 0, labels = true) {
  const lv = LIVERY[train] || LIVERY['Saetta Rossa'];
  const T = 16; const H = 2 * T; const s = scale;
  const px = (a, b, c, d, col) => { ctx.fillStyle = col; ctx.fillRect(x + a * s, y + b * s, c * s, d * s); };
  px(2, 1, w - 4, H - 2, '#1a1c2c');
  px(3, 2, w - 6, T - 3, '#b9bec6');
  for (let i = 10; i < w - 10; i += 12) px(i, 5, 6, 3, '#8d939c');
  px(3, T, w - 6, T - 1, lv.body);
  px(6, T + 2, w - 12, 4, '#22304f');
  for (let i = 8; i < w - 8; i += 7) px(i, T + 2, 1, 4, lv.body);
  px(3, T + 8, w - 6, 3, lv.stripe);
  for (let i = 20; i < w - 20; i += 48) { px(i, T + 7, 4, 1, lv.bolt); px(i + 3, T + 8, 4, 1, lv.bolt); px(i + 6, T + 9, 4, 1, lv.bolt); px(i + 9, T + 10, 4, 1, lv.bolt); }
  px(0, 4, 6, H - 8, lv.nose); px(w - 6, 4, 6, H - 8, lv.nose);
  px(1, T + 2, 3, 4, '#22304f'); px(w - 4, T + 2, 3, 4, '#22304f');
  const cw = (w - 16) / coaches;
  for (let c = 0; c < coaches; c++) {
    const cx0 = Math.round(8 + c * cw); const cx1 = Math.round(8 + (c + 1) * cw);
    if (c > 0) px(cx0 - 1, 1, 2, H - 2, '#1a1c2c');
    if (labels) {
      const label = String(c + 1); const lw = miniWidth(label, 1);
      px(Math.round((cx0 + cx1) / 2 - lw / 2) - 1, 5, lw + 2, 7, '#1a1c2c');
      mini(ctx, label, x + Math.round((cx0 + cx1) / 2 - lw / 2) * s, y + 6 * s, s, '#f4f4f4');
    }
    for (const dd of [Math.round(cx0 + cw * 0.2), Math.round(cx0 + cw * 0.7)]) {
      if (open) { px(dd, T + 1, 8, T - 3, '#0e0f16'); px(dd + 1, T + 2, 6, 2, '#ffe9a8'); }
      else { px(dd, T + 1, 8, T - 3, '#1a1c2c'); px(dd + 1, T + 2, 6, T - 5, lv.body); px(dd + 4, T + 2, 1, T - 5, '#8d939c'); }
    }
    if (mark === c + 1) { ctx.strokeStyle = '#ffd63a'; ctx.lineWidth = s; ctx.strokeRect(x + cx0 * s, y + s, (cx1 - cx0) * s, (H - 2) * s); }
  }
}
