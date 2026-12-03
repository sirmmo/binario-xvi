// Field of view by recursive shadowcasting (Björn Bergström's algorithm), in eight octants, on a
// level's grid: `opaque(x, y)` says what blocks sight. Integer and comparison arithmetic only, so
// every browser sees the same cells. Also the light a level's sources cast, for the renderer.

const OCTANTS = [
  [1, 0, 0, 1], [0, 1, 1, 0], [0, -1, 1, 0], [-1, 0, 0, 1],
  [-1, 0, 0, -1], [0, -1, -1, 0], [0, 1, -1, 0], [1, 0, 0, -1],
];

/** The cells seen from (ox, oy) within `radius`, as a Set of indices y*w+x. */
export function fovCells(w, h, ox, oy, radius, opaque) {
  const seen = new Set([oy * w + ox]);
  const r2 = radius * radius + radius;
  for (const [xx, xy, yx, yy] of OCTANTS) {
    const scan = (row, start, end) => {
      if (start < end) return;
      let newStart = start;
      for (let j = row; j <= radius; j++) {
        let blocked = false;
        for (let dx = -j, dy = -j; dx <= 0; dx++) {
          const l = (dx - 0.5) / (dy + 0.5);
          const r = (dx + 0.5) / (dy - 0.5);
          if (start < r) continue;
          if (end > l) break;
          const X = ox + dx * xx + dy * xy;
          const Y = oy + dx * yx + dy * yy;
          const inside = X >= 0 && Y >= 0 && X < w && Y < h;
          if (inside && dx * dx + dy * dy <= r2) seen.add(Y * w + X);
          const op = !inside || opaque(X, Y);
          if (blocked) {
            if (op) { newStart = r; continue; }
            blocked = false;
            start = newStart;
          } else if (op && j < radius) {
            blocked = true;
            scan(j + 1, start, l);
            newStart = r;
          }
        }
        if (blocked) break;
      }
    };
    scan(1, 1, 0);
  }
  return seen;
}

/**
 * Light on every cell of a level: `ambient` everywhere (0..1), plus each source's light falling off
 * with distance, stopped by opaque cells. Returns a Float32Array of brightness (0..1+) and of
 * tint (r, g, b per cell, 0..1) for the renderer.
 */
export function lightMap(w, h, ambient, sources, opaque) {
  const lum = new Float32Array(w * h).fill(ambient);
  const tint = new Float32Array(w * h * 3).fill(0);
  for (const s of sources) {
    const cells = fovCells(w, h, s.x, s.y, s.radius, opaque);
    for (const k of cells) {
      const x = k % w; const y = (k - x) / w;
      const d = Math.sqrt((x - s.x) ** 2 + (y - s.y) ** 2);
      const f = Math.max(0, 1 - d / (s.radius + 0.5)) * (s.strength ?? 0.6);
      lum[k] += f;
      tint[k * 3] += f * s.color[0]; tint[k * 3 + 1] += f * s.color[1]; tint[k * 3 + 2] += f * s.color[2];
    }
  }
  return { lum, tint };
}

export const fov = fovCells;
