import type { City, Point } from '../../../src/city/load.ts';
import { GATE, gateHeight, inGate, onBridge, roadway, toBridge } from './bridge.ts';

/** One photographed tile as plain numbers. `reach` is its radius: the smaller, the finer. */
export interface Piece {
  position: Float32Array; index: ArrayLike<number>; uv: Float32Array; x: number; y: number; z: number; reach: number;
  picture: { width: number; height: number; data: ArrayLike<number>; step: number };
}
export interface Area { x0: number; z0: number; side: number }
/** Something with a clean replacement: the photo is cut out around it, from `low` metres above the ground up. */
export interface Hole { x: number; z: number; radius: number; low: number; bridge: boolean }

/** Dots of the picture of the ground, of the grid of shapes, and of the grid of heights. */
export const DOTS = 1728, CELLS = 864, COARSE = 432;
const MAX_STALL = 4.6;

export interface Survey {
  area: Area;
  /** Clean ground, metres. */
  ground(x: number, z: number): number;
  /** Highest photographed point above the clean ground. */
  above(x: number, z: number): number;
  open(x: number, z: number): boolean;
  /** Colour of the bare ground without sunlight (sRGB), alpha: how much sky it sees. */
  albedo: Uint8Array<ArrayBuffer>;
  /** Per cell: cut below, but not below, mosaic, draw ground. */
  cut: Float32Array;
  notes: Record<string, unknown>;
}

const linear = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const encode = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Calls `visit` for each dot of an n x n grid that a triangle covers when seen from above. */
export function fromAbove(p: ArrayLike<number>, a: number, b: number, c: number, x0: number, z0: number, step: number, n: number, visit: (at: number, u: number, v: number, w: number) => void) {
  const ax = (p[a] - x0) / step, az = (p[a + 2] - z0) / step, bx = (p[b] - x0) / step, bz = (p[b + 2] - z0) / step, cx = (p[c] - x0) / step, cz = (p[c + 2] - z0) / step;
  const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
  if (Math.abs(area) < 1e-6) return;
  const c0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), c1 = Math.min(n - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
  const r0 = Math.max(0, Math.ceil(Math.min(az, bz, cz) - 0.5)), r1 = Math.min(n - 1, Math.floor(Math.max(az, bz, cz) - 0.5));
  for (let r = r0; r <= r1; r++) for (let q = c0; q <= c1; q++) {
    const x = q + 0.5, z = r + 0.5, v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
    if (v < -1e-4 || w < -1e-4 || v + w > 1.0002) continue;
    visit(r * n + q, 1 - v - w, v, w);
  }
}

/** Mean over a square window, `passes` times; weights say which dots count. */
function blur(data: Float32Array, weight: Float32Array, n: number, radius: number, passes = 2) {
  let d = Float32Array.from(data, (v, i) => v * weight[i]), w = Float32Array.from(weight);
  const line = (from: Float32Array, stride: number, jump: number) => {
    const to = new Float32Array(from.length);
    for (let k = 0; k < n; k++) {
      let sum = 0; const s = k * jump;
      for (let i = 0; i < Math.min(radius, n); i++) sum += from[s + i * stride];
      for (let i = 0; i < n; i++) { if (i + radius < n) sum += from[s + (i + radius) * stride]; if (i - radius - 1 >= 0) sum -= from[s + (i - radius - 1) * stride]; to[s + i * stride] = sum; }
    }
    return to;
  };
  for (let k = 0; k < passes; k++) { d = line(line(d, 1, n), n, 1); w = line(line(w, 1, n), n, 1); const all = (2 * radius + 1) ** 2; for (let i = 0; i < d.length; i++) { d[i] /= all; w[i] = Math.max(0, w[i] / all); } }
  return { value: d.map((v, i) => (w[i] > 1e-5 ? v / w[i] : 0)), weight: w };
}

/** Fills what is missing from the nearest known surroundings, wider and wider. */
function fill(data: Float32Array, weight: Float32Array, n: number, radii: number[]) {
  const out = Float32Array.from(data), known = Float32Array.from(weight, (w) => (w > 0 ? 1 : 0));
  for (const r of radii) {
    const b = blur(data, weight, n, r, 1);
    for (let i = 0; i < out.length; i++) if (!known[i] && b.weight[i] > 0.02) { out[i] = b.value[i]; known[i] = 1; }
  }
  return out;
}

/** Smallest or largest value in a square window. */
function extreme(data: Float32Array, n: number, radius: number, sign: 1 | -1) {
  const pass = (from: Float32Array, stride: number, jump: number) => {
    const to = new Float32Array(from.length);
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      let best = -Infinity;
      for (let j = Math.max(0, i - radius); j <= Math.min(n - 1, i + radius); j++) best = Math.max(best, sign * from[k * jump + j * stride]);
      to[k * jump + i * stride] = sign * best;
    }
    return to;
  };
  return pass(pass(data, 1, n), n, 1);
}

/** Distance in cells to the nearest marked cell. */
function distance(marked: Uint8Array, n: number) {
  const d = Float32Array.from(marked, (m) => (m ? 0 : 1e6)), D = Math.SQRT2;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const i = r * n + c; if (c) d[i] = Math.min(d[i], d[i - 1] + 1); if (r) { d[i] = Math.min(d[i], d[i - n] + 1); if (c) d[i] = Math.min(d[i], d[i - n - 1] + D); if (c < n - 1) d[i] = Math.min(d[i], d[i - n + 1] + D); } }
  for (let r = n - 1; r >= 0; r--) for (let c = n - 1; c >= 0; c--) { const i = r * n + c; if (c < n - 1) d[i] = Math.min(d[i], d[i + 1] + 1); if (r < n - 1) { d[i] = Math.min(d[i], d[i + n] + 1); if (c) d[i] = Math.min(d[i], d[i + n - 1] + D); if (c < n - 1) d[i] = Math.min(d[i], d[i + n + 1] + D); } }
  return d;
}

function fillRings(rings: Point[][], grid: Uint8Array, n: number, { x0, z0, side }: Area, value: number) {
  const step = side / n;
  for (const ring of rings) for (let r = 0; r < n; r++) {
    const z = z0 + (r + 0.5) * step, cuts: number[] = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[i], [bx, bz] = ring[j]; if (az > z !== bz > z) cuts.push((((bx - ax) * (z - az)) / (bz - az) + ax - x0) / step); }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) for (let c = Math.max(0, Math.ceil(cuts[k] - 0.5)); c < Math.min(n, cuts[k + 1] - 0.5); c++) grid[r * n + c] = value;
  }
}

/** Reads the clean ground, its colour and everything that has to go out of the photographed tiles around the camera. */
export function survey(city: City, pieces: Piece[], area: Area, holes: Hole[], parapets = true): Survey {
  const { x0, z0, side } = area, { heights } = city, dot = side / DOTS, cell = side / CELLS, notes: Record<string, unknown> = {};
  const X = (i: number, n: number) => x0 + ((i % n) + 0.5) * (side / n), Z = (i: number, n: number) => z0 + (Math.floor(i / n) + 0.5) * (side / n);

  // 1. What the simple data says: buildings, water, bridge, height of the land.
  const house = new Uint8Array(CELLS ** 2), water = new Uint8Array(CELLS ** 2), bridge = new Uint8Array(CELLS ** 2), gate = new Uint8Array(CELLS ** 2);
  const solid = city.buildings.attributes.position.array;
  for (let t = 0; t < solid.length; t += 9) if (Math.abs(solid[t] - x0 - side / 2) < side && Math.abs(solid[t + 2] - z0 - side / 2) < side) fromAbove(solid, t, t + 3, t + 6, x0, z0, cell, CELLS, (at) => { house[at] = 1; });
  fillRings(city.map.water.outer, water, CELLS, area, 1); fillRings(city.map.water.inner, water, CELLS, area, 0);
  for (let i = 0; i < bridge.length; i++) { const x = X(i, CELLS), z = Z(i, CELLS); if (onBridge(x, z, 0.1)) bridge[i] = 1; if (inGate(x, z)) gate[i] = 1; }
  const toWater = distance(water.map((v, i) => (v && !bridge[i] ? 1 : 0)), CELLS), toHouse = distance(house, CELLS);

  // 2. The photographed surface seen from above, finest tiles last so that they win.
  const top = new Float32Array(CELLS ** 2).fill(-1e6), topLevel = new Uint8Array(CELLS ** 2), low = new Float32Array(DOTS ** 2).fill(-1e6), lowLevel = new Uint8Array(DOTS ** 2), color = new Float32Array(DOTS ** 2 * 3);
  const levels = (p: Piece) => Math.max(1, Math.round(20 - Math.log2(p.reach) * 2));
  const land = new Float32Array(COARSE ** 2);
  for (let i = 0; i < land.length; i++) land[i] = heights.ground(X(i, COARSE), Z(i, COARSE));
  const sorted = [...pieces].sort((a, b) => levels(a) - levels(b));
  const p = new Float32Array(9), t2 = new Float32Array(6);
  const eachTriangle = (visit: (piece: Piece, level: number, bottom: number) => void) => {
    for (const piece of sorted) {
      if (Math.max(Math.abs(piece.x - x0 - side / 2), Math.abs(piece.z - z0 - side / 2)) > side / 2 + piece.reach) continue;
      const level = levels(piece), { position, index, uv } = piece;
      for (let t = 0; t < index.length; t += 3) {
        for (let k = 0; k < 3; k++) { const v = index[t + k]; p[k * 3] = position[v * 3] + piece.x; p[k * 3 + 1] = position[v * 3 + 1] + piece.y; p[k * 3 + 2] = position[v * 3 + 2] + piece.z; t2[k * 2] = uv[v * 2]; t2[k * 2 + 1] = uv[v * 2 + 1]; }
        visit(piece, level, Math.min(p[1], p[4], p[7]));
      }
    }
  };
  eachTriangle((_, level) => fromAbove(p, 0, 3, 6, x0, z0, cell, CELLS, (at, u, v, w) => {
    const y = p[1] * u + p[4] * v + p[7] * w;
    if (level > topLevel[at]) { topLevel[at] = level; top[at] = y; } else if (y > top[at]) top[at] = y;
  }));

  // 3. Height of the bare ground: the land, corrected by the photographed ground wherever that is clean. On the bridge the roadway itself.
  const known = new Float32Array(COARSE ** 2), delta = new Float32Array(COARSE ** 2).fill(9), per = CELLS / COARSE;
  for (let r = 0; r < COARSE; r++) for (let c = 0; c < COARSE; c++) {
    const at = r * COARSE + c; let least = 1e6, deck = 0, bad = 0;
    for (let v = 0; v < per; v++) for (let u = 0; u < per; u++) { const i = (r * per + v) * CELLS + c * per + u; least = Math.min(least, top[i]); deck += bridge[i]; bad += house[i] || (water[i] && !bridge[i]) ? 1 : 0; }
    if (bad || least < -100) continue;
    if (deck) land[at] = 12.6; // about the roadway; corrected below
    const d = least - land[at];
    if (Math.abs(d) < (deck ? 1.8 : 1.2)) { delta[at] = d; known[at] = 1; }
  }
  // People and tables are narrower than 3 m: take the lowest around, then grow back.
  const REACH = 3, opened = extreme(extreme(delta, COARSE, REACH, -1), COARSE, REACH, 1);
  // Steps of the land are wide; tables under an awning reach 4 m at most.
  const flat = extreme(extreme(delta, COARSE, 8, -1), COARSE, 8, 1);
  for (let i = 0; i < known.length; i++) if (known[i] && delta[i] > 0.35 && delta[i] > flat[i] + 0.2) known[i] = 0;
  for (let i = 0; i < known.length; i++) { if (known[i] && delta[i] > opened[i] + 0.12) known[i] = 0; if (!known[i]) delta[i] = 0; }
  const even = fill(blur(delta, known, COARSE, 2, 2).value, known, COARSE, [2, 5, 10, 20, 40]);
  const level = land.map((v, i) => v + even[i]);
  const sample = (grid: ArrayLike<number>, n: number, x: number, z: number) => {
    const u = clamp((x - x0) / side * n - 0.5, 0, n - 1.001), v = clamp((z - z0) / side * n - 0.5, 0, n - 1.001), c = Math.floor(u), r = Math.floor(v), a = u - c, b = v - r, i = r * n + c;
    return (grid[i] * (1 - a) + grid[i + 1] * a) * (1 - b) + (grid[i + n] * (1 - a) + grid[i + n + 1] * a) * b;
  };
  // Beside the bridge lies the river: there the edge of the roadway counts.
  const ground = (x: number, z: number) => { if (onBridge(x, z, 3.5)) [x, z] = roadway(x, z); return sample(level, COARSE, x, z); };

  // 4. Every cell: bare, covered by something low, wall, or something tall that stays.
  const height = new Float32Array(CELLS ** 2), open = new Uint8Array(CELLS ** 2), cut = new Float32Array(CELLS ** 2 * 4), bare = new Uint8Array(CELLS ** 2);
  for (let i = 0; i < height.length; i++) height[i] = top[i] < -1e5 ? 0 : top[i] - ground(X(i, CELLS), Z(i, CELLS));
  for (let i = 0; i < open.length; i++) {
    const usable = bridge[i] || gate[i] || (!house[i] && !water[i] && top[i] > -1e5 && height[i] > -0.5 && (toWater[i] * cell > 3 || height[i] < 0.35));
    open[i] = usable ? 1 : 0; bare[i] = usable && !gate[i] && height[i] < 0.16 ? 1 : 0;
  }
  const toOpen = distance(open, CELLS);
  // Tall things away from houses stay as photographed, together with their lower parts: monuments, trees.
  const keep = new Uint8Array(CELLS ** 2), queue: number[] = [];
  const replaced = (i: number) => holes.some((h) => Math.hypot(X(i, CELLS) - h.x, Z(i, CELLS) - h.z) < h.radius);
  for (let i = 0; i < keep.length; i++) if (open[i] && !bridge[i] && height[i] >= MAX_STALL && toHouse[i] * cell > 2.5 && !replaced(i)) { keep[i] = 1; queue.push(i); }
  while (queue.length) { const i = queue.pop()!; for (const k of [i - 1, i + 1, i - CELLS, i + CELLS]) if (k >= 0 && k < keep.length && !keep[k] && open[k] && !bridge[k] && height[k] > 0.35 && toHouse[k] * cell > 1.5) { keep[k] = 1; queue.push(k); } }
  for (let i = 0; i < open.length; i++) {
    const x = X(i, CELLS), z = Z(i, CELLS), g = ground(x, z), tall = height[i] >= MAX_STALL;
    let upTo = g - 6, notBelow = g - 9;
    if (gate[i]) { upTo = g + gateHeight(toBridge(x, z)[1] - GATE.o); notBelow = g - 1; }
    else if (onBridge(x, z, 0.8)) {
      const [ix, iz] = roadway(x, z), deck = ground(ix, iz), rim = !onBridge(x, z, -1.1);
      if (parapets || !rim) { upTo = deck + 40; notBelow = bridge[i] ? deck - 0.5 : deck - 0.12; }
    }
    else if (open[i]) { upTo = tall || keep[i] ? g + 0.12 : g + MAX_STALL + 0.6; notBelow = g - 3; }
    for (const h of holes) if (Math.hypot(x - h.x, z - h.z) < h.radius) { const [ix, iz] = h.bridge ? roadway(x, z) : [x, z], from = ground(ix, iz); upTo = from + 40; notBelow = bridge[i] ? from - 0.5 : from + h.low; }
    cut[i * 4] = upTo; cut[i * 4 + 1] = notBelow;
    // The ground goes on a little under the walls, so that no gap shows.
    cut[i * 4 + 3] = open[i] || (toOpen[i] * cell < 0.8 && house[i]) ? 1 : 0;
  }

  // 5. Colour of the ground: the photo of whatever lies flat on it.
  eachTriangle((piece, lvl, bottom) => {
    const g = ground(p[0], p[2]);
    if (bottom > g + 0.6) return;
    const { width, height: tallness, data, step } = piece.picture;
    fromAbove(p, 0, 3, 6, x0, z0, dot, DOTS, (at, u, v, w) => {
      const y = p[1] * u + p[4] * v + p[7] * w;
      if (lvl < lowLevel[at] || (lvl === lowLevel[at] && y <= low[at])) return;
      const px = clamp(Math.floor((t2[0] * u + t2[2] * v + t2[4] * w) * width), 0, width - 1), py = clamp(Math.floor((t2[1] * u + t2[3] * v + t2[5] * w) * tallness), 0, tallness - 1), k = (py * width + px) * step;
      if (data[k] + data[k + 1] + data[k + 2] < 9) return; // black gap between pieces of photo
      lowLevel[at] = lvl; low[at] = y; for (let j = 0; j < 3; j++) color[at * 3 + j] = linear[data[k + j]];
    });
  });
  const seen = new Uint8Array(DOTS ** 2), ratio = DOTS / CELLS, cellOf = (i: number) => Math.floor(Math.floor(i / DOTS) / ratio) * CELLS + Math.floor((i % DOTS) / ratio);
  const lumpy = distance(height.map((h, i) => (open[i] && h < 0.16 ? 0 : 1)) as unknown as Uint8Array, CELLS);
  for (let i = 0; i < seen.length; i++) { const c = cellOf(i); seen[i] = lowLevel[i] && bare[c] && lumpy[c] > 1.5 ? 1 : 0; }

  // 6. The midday sun of the photos: the direction whose shadows explain the dark ground best.
  const loud = new Float32Array(CELLS ** 2), some = new Float32Array(CELLS ** 2), means = [0, 1, 2].map(() => new Float32Array(CELLS ** 2));
  for (let i = 0; i < seen.length; i++) if (seen[i]) { const c = cellOf(i); some[c]++; for (let j = 0; j < 3; j++) means[j][c] += color[i * 3 + j]; }
  for (let c = 0; c < some.length; c++) if (some[c]) { for (let j = 0; j < 3; j++) means[j][c] = Math.log(Math.max(1e-4, means[j][c] / some[c])); loud[c] = 0.25 * means[0][c] + 0.6 * means[1][c] + 0.15 * means[2][c]; }
  const weight = Float32Array.from(some, (v) => (v ? 1 : 0));
  let lowBlock = false;
  /** How far the way to the sun is blocked, in metres of height; positive is shadow. */
  const blocked = (x: number, z: number, y: number, dx: number, dz: number, rise: number, near: number, limit = 1e9) => {
    let most = -1e9; lowBlock = false;
    for (let t = near; t < 110; t += t < 12 ? 0.5 : 1) {
      const u = x + dx * t, v = z + dz * t, c = Math.floor((u - x0) / cell), r = Math.floor((v - z0) / cell);
      const inside = t < 12 && c >= 0 && r >= 0 && c < CELLS && r < CELLS && top[r * CELLS + c] > -1e5;
      const over = (inside ? top[r * CELLS + c] : heights.surface(u, v)) - y - t * rise;
      if (over > 0 && over > most) lowBlock = inside && t < 5 && over + t * rise < 3.2;
      most = Math.max(most, over);
      if (most > limit) break;
    }
    return most;
  };
  const points: number[] = [];
  for (let i = 0, state = 11; points.length < 1400 && i < 60000; i++) { state = (state * 16807) % 2147483647; const c = state % loud.length; if (some[c] && toHouse[c] > 6) points.push(c); }
  const fit = (azimuth: number, elevation: number) => {
    const dx = Math.sin(azimuth), dz = -Math.cos(azimuth), rise = Math.tan(elevation); let n = 0, s = 0, l = 0, ll = 0, sl = 0;
    for (const c of points) { const x = X(c, CELLS), z = Z(c, CELLS), shade = blocked(x, z, top[c] + 0.2, dx, dz, rise, 2, 0) > 0 ? 1 : 0, v = -loud[c]; n++; s += shade; l += v; ll += v * v; sl += shade * v; }
    const cov = sl / n - (s / n) * (l / n);
    return cov / (Math.sqrt(Math.max(1e-6, (s / n) * (1 - s / n))) * Math.sqrt(Math.max(1e-6, ll / n - (l / n) ** 2)));
  };
  let best = { score: -1, azimuth: 0, elevation: 0 };
  const attempt = (a: number, e: number) => { const score = fit(a, e); if (score > best.score) best = { score, azimuth: a, elevation: e }; };
  // Pictures from the air are taken between morning and afternoon.
  for (let a = 60; a <= 300; a += 10) for (const e of [25, 35, 45, 57]) attempt((a * Math.PI) / 180, (e * Math.PI) / 180);
  for (let size = 6; size > 0.6; size /= 2) { const { azimuth, elevation } = best; for (let a = -1; a <= 1; a++) for (let e = -1; e <= 1; e++) attempt(azimuth + (a * size * Math.PI) / 180, elevation + (e * size * Math.PI) / 180); }
  notes.photoSun = { azimuth: Math.round((best.azimuth * 180) / Math.PI), elevation: Math.round((best.elevation * 180) / Math.PI), fit: +best.score.toFixed(2) };

  // 7. Take the old shadows out. Far from their edges the computed shadow decides, near them the photo itself.
  const shade = new Float32Array(CELLS ** 2), person = new Uint8Array(CELLS ** 2);
  if (best.score > 0.3) {
    const dx = Math.sin(best.azimuth), dz = -Math.cos(best.azimuth), rise = Math.tan(best.elevation), flag = new Uint8Array(CELLS ** 2), light = new Uint8Array(CELLS ** 2);
    for (let i = 0; i < flag.length; i++) if (weight[i]) { if (blocked(X(i, CELLS), Z(i, CELLS), top[i] + 0.1, dx, dz, rise, 0.75, 0) > 0) { flag[i] = 1; if (lowBlock) person[i] = 1; } else light[i] = 1; }
    const toDark = distance(flag, CELLS), toLight = distance(light, CELLS), SURE = 1.5 / cell, R = Math.round(4 / cell);
    const lit = Float32Array.from(weight, (w, i) => (w && toDark[i] > SURE ? 1 : 0)), dim = Float32Array.from(weight, (w, i) => (w && toLight[i] > SURE ? 1 : 0));
    const bright = blur(loud, lit, CELLS, R), dark = blur(loud, dim, CELLS, R), gain = [0, 1, 2].map((j) => {
      const l = blur(means[j], lit, CELLS, R), d = blur(means[j], dim, CELLS, R), steps: number[] = [];
      for (let i = 0; i < l.value.length; i += 7) if (weight[i] && l.weight[i] > 0.12 && d.weight[i] > 0.12) steps.push(l.value[i] - d.value[i]);
      steps.sort((a, b) => a - b);
      return steps.length > 50 ? clamp(steps[steps.length >> 1], 0, 2.4) : 0;
    });
    notes.shadowGain = gain.map((g) => +Math.exp(g).toFixed(2));
    const hues = [0, 1, 2].map((j) => { const m = blur(means[j], lit, CELLS, R).value; return m.map((v, i) => clamp(Math.exp(v - bright.value[i]), 0.6, 1.5)); });
    const calm = blur(loud, weight, CELLS, 1, 1).value;
    for (let i = 0; i < shade.length; i++) if (weight[i]) {
      const edge = flag[i] ? toLight[i] : toDark[i]; let s = flag[i];
      if (edge < 3 / cell && bright.weight[i] > 0.02 && dark.weight[i] > 0.02 && bright.value[i] - dark.value[i] > 0.25) {
        const own = 1 - smooth(0.25, 0.75, (calm[i] - dark.value[i]) / (bright.value[i] - dark.value[i]));
        s = own + (flag[i] - own) * smooth(1.8 / cell, 3 / cell, edge);
      }
      shade[i] = s;
    }
    const soft = blur(shade, weight, CELLS, 1, 1).value;
    for (let i = 0; i < DOTS ** 2; i++) if (seen[i]) { const s = sample(soft, CELLS, X(i, DOTS), Z(i, DOTS)); 
      if (s < 0.02) continue;
      const c = cellOf(i), k = [0, 1, 2].map((j) => color[i * 3 + j] * Math.exp(s * gain[j])), now = 0.25 * k[0] + 0.6 * k[1] + 0.15 * k[2];
      // Never brighter than the sunlit paving nearby, and most of its hue comes from there as well.
      const near = bright.weight[c] > 0.01, cap = near ? Math.exp(bright.value[c] + 0.4) : 0.5, l = now > cap ? cap * (now / cap) ** 0.15 : now;
      const hue = near ? hues.map((h) => h[c]) : [1, 1, 1];
      for (let j = 0; j < 3; j++) color[i * 3 + j] = l * ((k[j] / Math.max(now, 1e-4)) * (1 - 0.7 * s) + hue[j] * 0.7 * s);
    }
  }

  // Shadows of people and tables are too ragged to repair: that ground is filled in from around, like the people themselves.
  const toPerson = distance(person, CELLS), toLump = distance(height.map((h, i) => (open[i] && h > 0.3 ? 1 : 0)) as unknown as Uint8Array, CELLS);
  for (let i = 0; i < seen.length; i++) { const c = cellOf(i); if (toPerson[c] < 1.6 || toLump[c] < 2.6) seen[i] = 0; }

  // 8. Small dark or light spots on plain paving are people and litter the shape did not show: leave them out.
  const lum = new Float32Array(DOTS ** 2), use = Float32Array.from(seen);
  for (let i = 0; i < lum.length; i++) if (seen[i]) lum[i] = Math.log(Math.max(1e-4, 0.25 * color[i * 3] + 0.6 * color[i * 3 + 1] + 0.15 * color[i * 3 + 2]));
  const around = blur(lum, use, DOTS, 26, 1).value, spread = blur(lum.map((v, i) => (v - around[i]) ** 2), use, DOTS, 60, 1).value, fine = blur(lum, use, DOTS, 1, 1).value;
  const spots = new Uint8Array(DOTS ** 2);
  for (let i = 0; i < use.length; i++) if (use[i] && Math.abs(fine[i] - around[i]) > Math.max(0.27, 1.45 * Math.sqrt(Math.max(0, spread[i])))) spots[i] = 1;
  // People are small. What is larger than 3 square metres or longer than 4 m is a stripe or field of the pavement and stays.
  const most = 3 / (dot * dot), long = 4 / dot, stack: number[] = [], reached = new Uint8Array(DOTS ** 2);
  for (let i = 0; i < spots.length; i++) {
    if (!spots[i] || reached[i]) continue;
    const group = [i]; let c0 = DOTS, c1 = 0, r0 = DOTS, r1 = 0; stack.push(i); reached[i] = 1;
    while (stack.length) {
      const k = stack.pop()!, c = k % DOTS, r = (k - c) / DOTS; c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, r); r1 = Math.max(r1, r);
      for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const j = k + v * DOTS + u; if (c + u >= 0 && c + u < DOTS && j >= 0 && j < spots.length && spots[j] && !reached[j]) { reached[j] = 1; stack.push(j); group.push(j); } }
    }
    if (group.length > most || Math.hypot(c1 - c0, r1 - r0) > long) for (const j of group) spots[j] = 0;
  }
  const toSpot = distance(spots, DOTS);
  for (let i = 0; i < use.length; i++) if (toSpot[i] < 3.5) use[i] = 0;
  const clean = [0, 1, 2].map((j) => fill(Float32Array.from(use, (u, i) => (u ? color[i * 3 + j] : 0)), use, DOTS, [2, 6, 16, 40, 90]));

  // 9. Same curve from photo to surface colour as the rest of the city, so near and far agree.
  const albedo = new Uint8Array(DOTS ** 2 * 4), tone = new Float32Array(CELLS ** 2), count = ratio * ratio;
  const shut = distance(house.map((h, i) => (h && !gate[i] ? 1 : 0)), CELLS);
  for (let i = 0; i < DOTS ** 2; i++) {
    let r = clean[0][i], g = clean[1][i], b = clean[2][i];
    // Granite is grey; the camera saw the blue of the sky in it. Grass and flowers keep their colour.
    const l = 0.25 * r + 0.6 * g + 0.15 * b, plain = 0.65 * (1 - smooth(0.5, 0.9, (Math.max(r, g, b) - Math.min(r, g, b)) / (Math.max(r, g, b) + 1e-4)));
    r += (l * 1.05 - r) * plain; g += (l * 0.995 - g) * plain; b += (l * 0.93 - b) * plain;
    const bright = Math.max(0.25 * r + 0.6 * g + 0.15 * b, 0.003), k = (0.54 * bright ** 0.77) / bright;
    const away = sample(shut, CELLS, X(i, DOTS), Z(i, DOTS)) * cell, c = cellOf(i);
    albedo[i * 4] = clamp(encode(r * k), 0, 255); albedo[i * 4 + 1] = clamp(encode(g * k), 0, 255); albedo[i * 4 + 2] = clamp(encode(b * k), 0, 255);
    albedo[i * 4 + 3] = 255 * (1 - 0.5 * Math.exp(-away / 0.35) - 0.28 * Math.exp(-away / 2.5));
    tone[c] += (0.54 * bright ** 0.77) / count;
  }
  // No photo of the ground anywhere near: leave the place alone.
  for (let c = 0; c < tone.length; c++) if (tone[c] < 0.008 && !bridge[c] && !gate[c]) { open[c] = 0; cut[c * 4 + 3] = 0; const g = cut[c * 4 + 1]; if (cut[c * 4] < g + 20) cut[c * 4] = g - 3; }
  // Light patterned pavements are laid from small stones, the rest from big setts.
  const all = new Float32Array(CELLS ** 2).fill(1), calmTone = blur(tone, all, CELLS, 3, 2).value, rough = blur(tone.map((v, i) => (v - calmTone[i]) ** 2), all, CELLS, 5, 2).value;
  for (let i = 0; i < tone.length; i++) cut[i * 4 + 2] = bridge[i] || gate[i] ? 0 : smooth(0.235, 0.275, calmTone[i] + Math.sqrt(Math.max(0, rough[i])) * 1.5);
  notes.tone = [0.1, 0.5, 0.9].map((q) => +Float32Array.from(calmTone.filter((_, i) => weight[i])).sort()[Math.floor(q * (weight.reduce((a, b) => a + b, 0) - 1))]?.toFixed(3));

  const at = (x: number, z: number) => { const c = Math.floor((x - x0) / cell), r = Math.floor((z - z0) / cell); return c < 0 || r < 0 || c >= CELLS || r >= CELLS ? -1 : r * CELLS + c; };
  return { area, ground, above: (x, z) => { const i = at(x, z); return i < 0 ? 0 : height[i]; }, open: (x, z) => { const i = at(x, z); return i >= 0 && open[i] === 1; }, albedo, cut, notes };
}
