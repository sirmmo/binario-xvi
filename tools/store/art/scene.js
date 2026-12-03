// Binario XVI's store art: the platforms at night, drawn from the game's own atlas and train
// painter, with the title as the only words. ?w=1920&h=1080&tile=6&logo=0.1 (the logo's top, as a
// share of the height) &size=0.16 (its size). window.ready turns true once drawn.
import { paintTrain } from '../../../js/art.js';

const q = new URLSearchParams(location.search);
const W = Number(q.get('w') || 1920); const H = Number(q.get('h') || 1080);
const S = Number(q.get('tile') || 6);            // screen pixels per art pixel
const T = 16 * S;
const c = document.getElementById('c');
c.width = W; c.height = H; c.style.width = `${W}px`; c.style.height = `${H}px`;
const ctx = c.getContext('2d');
ctx.imageSmoothingEnabled = false;
const logo = document.getElementById('logo');
logo.style.top = `${Math.round(H * Number(q.get('logo') || 0.08))}px`;
logo.style.fontSize = `${Math.round(H * Number(q.get('size') || 0.16))}px`;

const [atlas, img] = await Promise.all([
  fetch('../../../art/atlas.json').then((r) => r.json()),
  new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = '../../../art/atlas.png'; }),
]);
await document.fonts.ready;
const A = atlas.sprites;
const cols = Math.ceil(W / T) + 1; const rows = Math.ceil(H / T) + 1;
const ox = Math.round((W - cols * T) / 2);
const tile = (name, x, y) => { const sp = A[name]; if (sp) ctx.drawImage(img, sp.x, sp.y, 16, 16, ox + x * T, y * T, T, T); };
const stand = (name, x, y, frame = [1, 0], flip = false) => {
  const sp = A[name]; if (!sp) return;
  const [fc, fr] = sp.frames || [1, 1]; const fw = sp.w / fc; const fh = sp.h / fr;
  if (!sp.frames) frame = [0, 0];
  const dx = ox + x * T + ((16 - fw) / 2) * S; const dy = (y + 1) * T - fh * S - (fh > 16 ? 2 * S : 0);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(ox + x * T + 8 * S, (y + 1) * T - 2 * S, 5 * S, 2 * S, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  if (flip) { ctx.translate(dx + fw * S, dy); ctx.scale(-1, 1); ctx.drawImage(img, sp.x + frame[0] * fw, sp.y + frame[1] * fh, fw, fh, 0, 0, fw * S, fh * S); }
  else ctx.drawImage(img, sp.x + frame[0] * fw, sp.y + frame[1] * fh, fw, fh, dx, dy, fw * S, fh * S);
  ctx.restore();
};
const face = (x, y) => { const sp = A['wall@binari']; ctx.drawImage(img, sp.face.x + 8, sp.face.y + 8, 16, 16, ox + x * T, y * T, T, T); };

// The cavern: a wall, a track with a train, the island, another track, the far wall.
const mid = Math.max(4, Math.floor(rows / 2) - 1);
const top = mid - 3;          // first track row
ctx.fillStyle = '#050610'; ctx.fillRect(0, 0, W, H);
for (let x = 0; x < cols; x++) {
  for (let y = 0; y < top; y++) face(x, y);
  tile('track', x, top); tile('track', x, top + 1);
  tile('platform_edge', x, top + 2);
  for (let y = top + 3; y < top + 6; y++) tile('floor_platform', x, y);
  // The far edge, drawn the other way up.
  const sp = A.platform_edge;
  ctx.save(); ctx.translate(ox + x * T, (top + 7) * T); ctx.scale(1, -1); ctx.drawImage(img, sp.x, sp.y, 16, 16, 0, 0, T, T); ctx.restore();
  tile('track', x, top + 7); tile('track', x, top + 8);
  for (let y = top + 9; y < rows; y++) face(x, y);
}
// The trains: the Saetta Rossa in, doors open; the Saetta Argento across.
paintTrain(ctx, ox + T, top * T, (cols - 2) * 16, S, 'Saetta Rossa', true, 8, 0, false);
paintTrain(ctx, ox - 4 * T, (top + 7) * T, (cols - 1) * 16, S, 'Saetta Argento', false, 8, 0, false);
// The island: pillars, benches, boards, and the people.
const at = (f) => Math.round(cols * f);
stand('pillar', at(0.18), top + 4); stand('pillar', at(0.62), top + 4);
stand('coach_board', at(0.09), top + 3);
stand('board', at(0.86), top + 3);
stand('bench', at(0.3), top + 4); stand('bench', at(0.74), top + 4);
tile('bag', at(0.74), top + 4);
stand('pendolare', at(0.44), top + 3, [0, 2]);
stand('turista_p', at(0.34), top + 5, [1, 2]);
ctx.fillStyle = '#1a1c2c'; ctx.fillRect(ox + (at(0.34) + 0.7) * T, (top + 5.2) * T, 6 * S, 11 * S);
ctx.fillStyle = '#e04050'; ctx.fillRect(ox + (at(0.34) + 0.7) * T + S, (top + 5.2) * T + S, 4 * S, 9 * S);
stand('nonna', at(0.55), top + 5, [1, 1]);
stand('controllore', at(0.8), top + 5, [1, 1]);
stand('sinistra', at(0.68), top + 3, [1, 0]);
stand('gita', at(0.2) + 1, top + 5, [0, 2]); stand('gita_2', at(0.2) + 2, top + 5, [2, 2]); stand('gita_3', at(0.2), top + 5, [1, 2]);
stand('piccione', at(0.5), top + 5, [0, 0]); stand('piccione', at(0.9), top + 4, [2, 1]);
tile('ristretto', at(0.48), top + 4);
// Light: a warm glow from the open doors, the cavern's dark at the edges.
const g = ctx.createLinearGradient(0, top * T, 0, (top + 3) * T);
g.addColorStop(0, 'rgba(255,233,168,0.0)'); g.addColorStop(1, 'rgba(255,233,168,0.10)');
ctx.fillStyle = g; ctx.fillRect(0, top * T, W, 3 * T);
const v = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.25, W / 2, H * 0.55, W * 0.75);
v.addColorStop(0, 'rgba(5,6,16,0)'); v.addColorStop(1, 'rgba(5,6,16,0.82)');
ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
const band = ctx.createLinearGradient(0, 0, 0, H * 0.42);
band.addColorStop(0, 'rgba(5,6,16,0.85)'); band.addColorStop(1, 'rgba(5,6,16,0)');
ctx.fillStyle = band; ctx.fillRect(0, 0, W, H * 0.42);
window.ready = true;
