// The departures board: yellow dots on black, drawn on a canvas with the game's own 5×7 dot font
// (original; not a copy of any real board's lettering). Rows: time, train, destination, delay,
// platform, notes. The player's train blinks when its delay or platform changes.

// 5×7 glyphs, one string of 7 rows of 5 bits per character.
const GLYPHS = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111', 3: '11111 00010 00100 00010 00001 10001 01110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00010 01100',
  ' ': '00000 00000 00000 00000 00000 00000 00000', ':': '00000 01100 01100 00000 01100 01100 00000',
  '.': '00000 00000 00000 00000 00000 01100 01100', '-': '00000 00000 00000 11111 00000 00000 00000',
  '+': '00000 00100 00100 11111 00100 00100 00000', '/': '00001 00010 00010 00100 01000 01000 10000',
  "'": '00100 00100 01000 00000 00000 00000 00000', ',': '00000 00000 00000 00000 01100 00100 01000',
  '!': '00100 00100 00100 00100 00100 00000 00100', '>': '01000 00100 00010 00001 00010 00100 01000',
  '(': '00010 00100 01000 01000 01000 00100 00010', ')': '01000 00100 00010 00010 00010 00100 01000',
  '&': '01100 10010 10100 01000 10101 10010 01101', '?': '01110 10001 00001 00010 00100 00000 00100',
};
const PLAIN = { À: 'A', Á: 'A', È: 'E', É: 'E', Ì: 'I', Ò: 'O', Ó: 'O', Ù: 'U', '′': "'", '·': '.' };

/** Draws `text` in dots at (x, y), one dot `d` pixels, gap 1 px between columns of a glyph. */
export function dots(ctx, text, x, y, d, on = '#ffc82a', off = 'rgba(255,200,42,0.07)', maxChars = 99) {
  const step = d + Math.max(1, Math.round(d / 3));
  let cx = x;
  const s = String(text).toUpperCase().slice(0, maxChars);
  for (const raw of s) {
    const ch = PLAIN[raw] || raw;
    const g = (GLYPHS[ch] || GLYPHS['?']).split(' ');
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 5; c++) {
        ctx.fillStyle = g[r][c] === '1' ? on : off;
        ctx.fillRect(cx + c * step, y + r * step, d, d);
      }
    }
    cx += 6 * step;
  }
  return cx - x;
}
export const glyphWidth = (d) => 6 * (d + Math.max(1, Math.round(d / 3)));

/**
 * The whole board on a canvas: `rows` from engine.view(st).board, `t` the texts, `opts.compact`
 * for a phone (fewer columns), `opts.blink` true on the frames the player's line blinks.
 */
export function drawBoard(canvas, rows, t, opts = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(canvas.clientWidth * dpr); const H = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  ctx.fillStyle = '#07070a';
  ctx.fillRect(0, 0, W, H);
  const compact = opts.compact;
  // Columns, in characters.
  const cols = compact
    ? [['time', 5], ['dest', opts.destChars || 11], ['delay', 3], ['platform', 3]]
    : [['time', 5], ['train', 11], ['dest', 16], ['delay', 4], ['platform', 3], ['info', 15]];
  const chars = cols.reduce((s, c) => s + c[1] + 1, 0);
  const maxRows = Math.max(2, opts.rows || 7);
  const d = Math.max(1, Math.floor(Math.min(W / (chars * 6 * 1.34), H / ((maxRows + 1.6) * 7 * 1.34 + 4))));
  const step = d + Math.max(1, Math.round(d / 3));
  const lineH = 9 * step;
  const gw = glyphWidth(d);
  let y = Math.round(step * 1.2);
  // The header, in amber, with the clock.
  let x = Math.round(step);
  ctx.fillStyle = '#16130a';
  ctx.fillRect(0, 0, W, lineH + step);
  const heads = { time: t('ui.board_time'), train: t('ui.board_train'), dest: t('ui.board_dest'), delay: t('ui.board_delay'), platform: t('ui.board_platform'), info: t('ui.board_info') };
  if (compact) heads.dest = t('ui.board_title');
  for (const [k, n] of cols) { dots(ctx, heads[k], x, y, d, '#ff9a2a', 'rgba(255,154,42,0.05)', n); x += (n + 1) * gw; }
  y += lineH + step;
  for (const r of rows.slice(0, maxRows)) {
    x = Math.round(step);
    const late = r.delay > 0;
    let info = '';
    if (r.shownCancelled) info = t('ui.cancelled');
    else if (r.phase === 'departed') info = t('ui.departed');
    else if (r.phase === 'open' || r.phase === 'closing') info = t('ui.boarding');
    else if (r.phase === 'approach' || r.phase === 'arriving') info = t('ui.arriving');
    else if (r.mine && opts.rising) info = t('ui.rising');
    else if (r.shownReversed) info = t('ui.reversed');
    const vals = {
      time: r.time, train: `${r.train.split(' ').map((w) => w[0]).join('')} ${r.number}`, dest: r.dest,
      delay: r.shownCancelled ? '--' : late ? `+${r.delay}` : '', platform: r.shownCancelled ? '' : String(r.platform), info,
    };
    if (compact && r.mine && (opts.rising || r.shownCancelled)) vals.delay = r.shownCancelled ? 'X' : '+?';
    const blinkOff = r.mine && opts.blink;
    const on = r.mine ? '#ffe05a' : '#ffc82a';
    if (r.mine) { ctx.fillStyle = 'rgba(255,200,42,0.10)'; ctx.fillRect(0, y - step, W, lineH); }
    for (const [k, n] of cols) {
      const v = vals[k];
      const col = k === 'delay' && late ? '#ff7a3a' : k === 'platform' && r.platformChanged ? '#7affd0' : on;
      if (!(blinkOff && (k === 'delay' || k === 'platform'))) dots(ctx, v, x, y, d, col, 'rgba(255,200,42,0.06)', n);
      x += (n + 1) * gw;
    }
    y += lineH;
  }
}
