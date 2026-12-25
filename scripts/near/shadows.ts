/**
 * Reads the ground under the town: its true height, what stands on it, and its colour without people, stalls and the midday
 * shadows of the photo flight. Shared by the builders of ground, bridge and trees. Works in squares of 192 m plus a margin.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import type { Point } from '../../src/city/load.ts';
import type { Site, Vec3 } from './types.ts';

export const CORE = 192;
/** Joined stalls that reach the height of a monument here and there. Seen in the photo, read by hand: x0, z0, x1, z1. They go like every other stall. */
const STALLS: [number, number, number, number][] = [[449, -19, 475, 1]];
export const stall = (x: number, z: number) => STALLS.some((b) => x > b[0] && z > b[1] && x < b[2] && z < b[3]);
const MARGIN = 12, SIDE = CORE + MARGIN * 2, DOTS = SIDE * 8, CELLS = SIDE * 4, COARSE = SIDE * 2, TILE = 27, MAX_STALL = 4.6;
/** The sun of the photo flight. Fitted to the shadows on the Old Town Square and at the bridge: 94 and 95 degrees, 34 degrees high at both. */
const SUN = { azimuth: (94 * Math.PI) / 180, elevation: (34 * Math.PI) / 180 };
/** How much brighter sunlit paving is than shaded, as measured at the same two places. Used where a square has too few edges of shadow of its own. */
const GAIN = [8.4, 6.4, 5.2].map(Math.log);
/** Usual brightness of setts on this scale before step 8, as a logarithm: comes out near 0.14 of the light. */
const SETTS = Math.log(0.158);

export interface Ground {
  /** Metres to the nearest open ground, at most 12. */
  toOpen(x: number, z: number): number;
  /** Bare ground; on a bridge the roadway as photographed. */
  height(x: number, z: number): number;
  /** Metres from the bridge model up to the photographed roadway. */
  lift(x: number, z: number): number;
  /** Highest photographed point above `height`. */
  above(x: number, z: number): number;
  /** Dry ground outside houses and bridges. */
  open(x: number, z: number): boolean;
  /** Inside a house of the simple model, and metres to the nearest one, at most 12. */
  house(x: number, z: number): boolean; toHouse(x: number, z: number): number;
  /** Something tall that stays as photographed: a monument, a kiosk. */
  keep(x: number, z: number): boolean;
  tree(x: number, z: number): boolean; bridge(x: number, z: number): boolean; water(x: number, z: number): boolean;
  /** Reflectance as sRGB bytes. */
  colour(x: number, z: number, out: number[]): void;
}

const linear = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const toByte = (v: number) => clamp((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255, 0, 255);
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const known = new WeakMap<Site, Map<string, Promise<Ground>>>();
/** The square that holds a point; every square is read once per run. */
export function groundAt(site: Site, x: number, z: number): Promise<Ground> {
  let squares = known.get(site); if (!squares) known.set(site, squares = new Map());
  const c = Math.floor(x / CORE), r = Math.floor(z / CORE), name = `${c},${r}`; let square = squares.get(name);
  if (!square) squares.set(name, square = remembered(site, c * CORE - MARGIN, r * CORE - MARGIN).then((found) => ground(found, c * CORE - MARGIN, r * CORE - MARGIN)));
  return square;
}

/** What a survey finds out, as plain lists. `flags`: 1 open, 2 house, 4 keep, 8 tree, 16 bridge, 32 water. Distances in quarter metres. */
interface Found { flags: Uint8Array; toHouse: Uint8Array; toOpen: Uint8Array; level: Float32Array; deck: Float32Array; lift: Float32Array; height: Float32Array; albedo: Uint8Array }
const LISTS: [keyof Found, new (b: ArrayBuffer) => Uint8Array | Float32Array, number][] = [['flags', Uint8Array, CELLS ** 2], ['toHouse', Uint8Array, CELLS ** 2], ['toOpen', Uint8Array, CELLS ** 2], ['level', Float32Array, COARSE ** 2 * 4], ['deck', Float32Array, CELLS ** 2 * 4], ['lift', Float32Array, CELLS ** 2 * 4], ['height', Float32Array, CELLS ** 2 * 4], ['albedo', Uint8Array, DOTS ** 2 * 3]];
const CACHE = new URL('../../.cache/near/ground/', import.meta.url);

/** A square takes many seconds to read and seldom changes, so the result is kept until this file or the city data changes. Made-up sites of tests are not kept. */
async function remembered(site: Site, x0: number, z0: number): Promise<Found> {
  if (!('places' in site)) return survey(site, x0, z0);
  const id = createHash('sha1').update(readFileSync(new URL(import.meta.url))).update(new Uint8Array(site.bridges.buffer, site.bridges.byteOffset, site.bridges.byteLength)).update(new Uint8Array(site.buildings.buffer, site.buildings.byteOffset, site.buildings.byteLength)).update(JSON.stringify([site.map.water, site.map.points.trees, site.map.points.statues]));
  let wanted = ''; for (let z = z0 + 1.5; z < z0 + SIDE; z += 3) for (let x = x0 + 1.5; x < x0 + SIDE; x += 3) wanted += site.wanted(x, z) ? 1 : 0;
  const file = new URL(`${x0}_${z0}_${id.update(wanted).digest('hex').slice(0, 16)}.bin`, CACHE);
  if (existsSync(file)) { const data = await readFile(file); let from = 0; return Object.fromEntries(LISTS.map(([name, make, bytes]) => { const part = new Uint8Array(data.subarray(from, from += bytes)); return [name, new make(part.buffer)]; })) as unknown as Found; }
  const found = await survey(site, x0, z0);
  await mkdir(CACHE, { recursive: true });
  // 20 MB each: of every square only the last two results stay, one place alone and both together ask for different edges.
  const old = (await readdir(CACHE)).filter((name) => name.startsWith(`${x0}_${z0}_`)).map((name) => new URL(name, CACHE)), age = await Promise.all(old.map(async (url) => ({ url, time: (await stat(url)).mtimeMs })));
  for (const { url } of age.sort((a, b) => b.time - a.time).slice(1)) await rm(url);
  await writeFile(file, Buffer.concat(LISTS.map(([name]) => { const list = found[name]; return Buffer.from(list.buffer, list.byteOffset, list.byteLength); })));
  return found;
}

function ground(found: Found, x0: number, z0: number): Ground {
  const { flags, level, deck, lift, height, albedo, toHouse, toOpen } = found, cell = SIDE / CELLS, dot = SIDE / DOTS;
  const at = (x: number, z: number) => clamp(Math.floor((z - z0) / cell), 0, CELLS - 1) * CELLS + clamp(Math.floor((x - x0) / cell), 0, CELLS - 1), is = (bit: number) => (x: number, z: number) => (flags[at(x, z)] & bit) !== 0;
  return {
    height: (x, z) => { const i = at(x, z); return flags[i] & 16 ? deck[i] : sampled(level, COARSE, x0, z0, x, z); }, lift: (x, z) => lift[at(x, z)], above: (x, z) => height[at(x, z)],
    open: is(1), house: is(2), keep: is(4), tree: is(8), bridge: is(16), water: is(32), toHouse: (x, z) => toHouse[at(x, z)] / 4, toOpen: (x, z) => toOpen[at(x, z)] / 4,
    colour(x, z, out) { const i = (clamp(Math.floor((z - z0) / dot), 0, DOTS - 1) * DOTS + clamp(Math.floor((x - x0) / dot), 0, DOTS - 1)) * 3; out[0] = albedo[i]; out[1] = albedo[i + 1]; out[2] = albedo[i + 2]; },
  };
}
/** Smooth reading of a grid over a square. */
function sampled(grid: ArrayLike<number>, m: number, x0: number, z0: number, x: number, z: number) {
  const u = clamp(((x - x0) / SIDE) * m - 0.5, 0, m - 1.001), v = clamp(((z - z0) / SIDE) * m - 0.5, 0, m - 1.001), c = Math.floor(u), r = Math.floor(v), a = u - c, b = v - r, i = r * m + c;
  return (grid[i] * (1 - a) + grid[i + 1] * a) * (1 - b) + (grid[i + m] * (1 - a) + grid[i + m + 1] * a) * b;
}

/** Corners of all blocks of `step` metres that touch something wanted. */
export function blocks(site: Site, step: number): [x: number, z: number][] {
  const { width, depth } = site.heights, out: [number, number][] = [];
  for (let z = Math.floor(-depth / 2 / step) * step; z < depth / 2; z += step) for (let x = Math.floor(-width / 2 / step) * step; x < width / 2; x += step) {
    let any = false;
    for (let j = 0; j <= 6 && !any; j++) for (let i = 0; i <= 6; i++) if (site.wanted(x + (i * step) / 6, z + (j * step) / 6)) { any = true; break; }
    if (any) out.push([x, z]);
  }
  return out;
}

/** Calls `visit` for each dot of an n x n grid that a triangle covers when seen from above, with the height there. */
export function fromAbove(p: ArrayLike<number>, a: number, x0: number, z0: number, step: number, n: number, visit: (at: number, y: number) => void) {
  const ax = (p[a] - x0) / step, az = (p[a + 2] - z0) / step, bx = (p[a + 3] - x0) / step, bz = (p[a + 5] - z0) / step, cx = (p[a + 6] - x0) / step, cz = (p[a + 8] - z0) / step, area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
  if (Math.abs(area) < 1e-5) return;
  const c0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), c1 = Math.min(n - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), r0 = Math.max(0, Math.ceil(Math.min(az, bz, cz) - 0.5)), r1 = Math.min(n - 1, Math.floor(Math.max(az, bz, cz) - 0.5));
  for (let r = r0; r <= r1; r++) for (let q = c0; q <= c1; q++) {
    const x = q + 0.5, z = r + 0.5, v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
    if (v >= -1e-4 && w >= -1e-4 && v + w <= 1.0002) visit(r * n + q, p[a + 1] * (1 - v - w) + p[a + 4] * v + p[a + 7] * w);
  }
}

/** Mean over a square window, `passes` times; weights say which dots count. Row by row, columns would be slow to reach in memory. */
function blur(data: Float32Array, weight: Float32Array, n: number, radius: number, passes = 2) {
  let d = Float32Array.from(weight), w = Float32Array.from(weight); for (let i = 0; i < d.length; i++) d[i] *= data[i];
  const all = 1 / (2 * radius + 1) ** 2, sums = new Float64Array(n);
  const mean = (from: Float32Array) => {
    const a = new Float32Array(from.length), b = new Float32Array(from.length);
    for (let k = 0; k < from.length; k += n) {
      let sum = 0; for (let i = 0; i < Math.min(radius, n); i++) sum += from[k + i];
      for (let i = 0; i < n; i++) { if (i + radius < n) sum += from[k + i + radius]; if (i > radius) sum -= from[k + i - radius - 1]; a[k + i] = sum; }
    }
    sums.fill(0); for (let r = 0; r < Math.min(radius, n); r++) for (let c = 0; c < n; c++) sums[c] += a[r * n + c];
    for (let r = 0; r < n; r++) {
      if (r + radius < n) for (let c = 0, k = (r + radius) * n; c < n; c++) sums[c] += a[k + c];
      if (r > radius) for (let c = 0, k = (r - radius - 1) * n; c < n; c++) sums[c] -= a[k + c];
      for (let c = 0, k = r * n; c < n; c++) b[k + c] = Math.abs(sums[c]) < 1e-7 ? 0 : sums[c] * all;
    }
    return b;
  };
  for (let k = 0; k < passes; k++) { d = mean(d); w = mean(w); }
  for (let i = 0; i < d.length; i++) { if (w[i] < 0) w[i] = 0; d[i] = w[i] > 1e-5 ? d[i] / w[i] : 0; }
  return { value: d, weight: w };
}

/** Fills what is missing from the nearest known surroundings, wider and wider. */
function fill(data: Float32Array, weight: Float32Array, n: number, radii: number[]) {
  const out = Float32Array.from(data), seen = Uint8Array.from(weight, (w) => (w > 0 ? 1 : 0));
  for (const r of radii) { const b = blur(data, weight, n, r, 1); for (let i = 0; i < out.length; i++) if (!seen[i] && b.weight[i] > 0.02) { out[i] = b.value[i]; seen[i] = 1; } }
  return out;
}

/**
 * Fills what was taken out: the broad colour comes from the surroundings, from wide to narrow without steps, the grain of the stones from
 * clean paving a few metres away, so that a repaired place does not look wiped.
 */
function repair(color: Float32Array, use: Float32Array, plain: Float32Array): Float32Array[] {
  const logs = [0, 1, 2].map((j) => Float32Array.from(use, (u, i) => (u ? Math.log(Math.max(1e-4, color[i * 3 + j])) : 0))), out = logs.map(() => new Float32Array(use.length)), told = new Uint8Array(use.length);
  const floor = logs.map((log) => blur(log, use, DOTS, 28, 2).value);
  for (const r of [120, 56, 26, 12, 6, 3]) logs.forEach((log, j) => {
    const { value, weight } = blur(log, use, DOTS, r, 3), to = out[j];
    for (let i = 0; i < to.length; i++) if (weight[i] > 0.004) { const t = told[i] ? smooth(0.02, 0.3, weight[i]) : 1; to[i] += (value[i] - to[i]) * t; if (j === 2) told[i] = 1; }
  });
  const near = logs.map((log) => blur(log, use, DOTS, 12, 2).value), shifts = [[37, 11], [-41, 17], [13, -43], [-19, -47], [71, 29], [-67, 53], [31, 83], [-97, -23], [103, -61], [59, -109]], ways = shifts.map(([x, z]) => z * DOTS + x);
  for (let i = 0; i < use.length; i++) {
    if (use[i]) { for (let j = 0; j < 3; j++) out[j][i] = logs[j][i]; continue; }
    if (!told[i]) { for (let j = 0; j < 3; j++) out[j][i] = Math.log(0.14 / 3); continue; } // under trees and roofs nothing was seen
    // A place that is only guessed is never much darker than its wider surroundings.
    for (let j = 0; j < 3; j++) if (floor[j][i]) out[j][i] = Math.max(out[j][i], floor[j][i] - 0.2);
    const c = i % DOTS, k = ways.findIndex((w, n) => c + shifts[n][0] >= 0 && c + shifts[n][0] < DOTS && use[i + w] && plain[i + w] < 0.075);
    if (k >= 0) for (let j = 0; j < 3; j++) { const from = i + ways[k]; out[j][i] += clamp(logs[j][from] - near[j][from], -0.5, 0.5); }
  }
  return out.map((o) => o.map(Math.exp));
}

/** Smallest (-1) or largest (1) value in a square window. */
function extreme(data: Float32Array, n: number, radius: number, sign: 1 | -1) {
  const queue = new Int32Array(n);
  /** Largest along rows, with the corners swapped, so that doing it twice covers both directions. */
  const pass = (from: Float32Array) => {
    const to = new Float32Array(from.length);
    for (let r = 0; r < n; r++) {
      let head = 0, tail = 0, next = 0; const k = r * n;
      for (let i = 0; i < n; i++) {
        for (; next < n && next <= i + radius; next++) { while (tail > head && from[k + queue[tail - 1]] <= from[k + next]) tail--; queue[tail++] = next; }
        while (queue[head] < i - radius) head++;
        to[i * n + r] = from[k + queue[head]];
      }
    }
    return to;
  };
  const out = pass(pass(sign > 0 ? data : data.map((v) => -v)));
  return sign > 0 ? out : out.map((v) => -v);
}

/** Distance in cells to the nearest marked cell. */
function distance(marked: ArrayLike<number>, n: number) {
  const d = Float32Array.from(marked, (m) => (m ? 0 : 1e6)), D = Math.SQRT2;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const i = r * n + c; if (c) d[i] = Math.min(d[i], d[i - 1] + 1); if (r) { d[i] = Math.min(d[i], d[i - n] + 1); if (c) d[i] = Math.min(d[i], d[i - n - 1] + D); if (c < n - 1) d[i] = Math.min(d[i], d[i - n + 1] + D); } }
  for (let r = n - 1; r >= 0; r--) for (let c = n - 1; c >= 0; c--) { const i = r * n + c; if (c < n - 1) d[i] = Math.min(d[i], d[i + 1] + 1); if (r < n - 1) { d[i] = Math.min(d[i], d[i + n] + 1); if (c) d[i] = Math.min(d[i], d[i + n - 1] + D); if (c < n - 1) d[i] = Math.min(d[i], d[i + n + 1] + D); } }
  return d;
}

/** Connected groups of marked cells; `reach` joins cells that far apart. */
export function groups(marked: Uint8Array, n: number, reach: number): number[][] {
  const seen = new Uint8Array(marked.length), out: number[][] = [];
  for (let i = 0; i < marked.length; i++) {
    if (!marked[i] || seen[i]) continue;
    const group = [i]; seen[i] = 1;
    for (let k = 0; k < group.length; k++) { const c = group[k] % n, r = (group[k] - c) / n; for (let v = -reach; v <= reach; v++) for (let u = -reach; u <= reach; u++) { const j = (r + v) * n + c + u; if (c + u >= 0 && c + u < n && r + v >= 0 && r + v < n && marked[j] && !seen[j]) { seen[j] = 1; group.push(j); } } }
    out.push(group);
  }
  return out;
}

function fillRings(rings: Point[][], grid: Uint8Array, n: number, x0: number, z0: number, step: number, value: number) {
  for (const ring of rings) for (let r = 0; r < n; r++) {
    const z = z0 + (r + 0.5) * step, cuts: number[] = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[i], [bx, bz] = ring[j]; if (az > z !== bz > z) cuts.push((((bx - ax) * (z - az)) / (bz - az) + ax - x0) / step); }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) for (let c = Math.max(0, Math.ceil(cuts[k] - 0.5)); c < Math.min(n, cuts[k + 1] - 0.5); c++) grid[r * n + c] = value;
  }
}

/** Top of the bridge models per cell, and the roadway without the parapets: narrow and about a metre higher than what lies beside them. */
export function roadway(bridges: Float32Array, x0: number, z0: number, step: number, n: number) {
  const top = new Float32Array(n * n).fill(-Infinity), road = new Float32Array(n * n).fill(-Infinity);
  for (let t = 0; t < bridges.length; t += 9) if (bridges[t] > x0 - 60 && bridges[t] < x0 + n * step + 60 && bridges[t + 2] > z0 - 60 && bridges[t + 2] < z0 + n * step + 60) fromAbove(bridges, t, x0, z0, step, n, (i, y) => { if (y > top[i]) top[i] = y; });
  const reach = Math.ceil(0.7 / step), least = extreme(top.map((v) => (v === -Infinity ? 1e3 : v)), n, reach, -1), back = extreme(least.map((v, i) => (v > 900 || top[i] === -Infinity ? -1e3 : v)), n, reach, 1);
  for (let i = 0; i < road.length; i++) if (top[i] > -Infinity) road[i] = back[i] > -900 && top[i] - back[i] > 0.45 && top[i] - back[i] < 2 ? back[i] : top[i];
  return { top, road };
}

async function survey(site: Site, x0: number, z0: number): Promise<Found> {
  const { heights } = site, cell = SIDE / CELLS, dot = SIDE / DOTS;
  const X = (i: number, n: number) => x0 + ((i % n) + 0.5) * (SIDE / n), Z = (i: number, n: number) => z0 + (Math.floor(i / n) + 0.5) * (SIDE / n);

  // 1. What the simple data says: houses, water, bridges.
  const house = new Uint8Array(CELLS ** 2), water = new Uint8Array(CELLS ** 2), solid = site.buildings;
  for (let t = 0; t < solid.length; t += 9) if (Math.abs(solid[t] - x0 - SIDE / 2) < SIDE && Math.abs(solid[t + 2] - z0 - SIDE / 2) < SIDE) fromAbove(solid, t, x0, z0, cell, CELLS, (at) => { house[at] = 1; });
  fillRings(site.map.water.outer, water, CELLS, x0, z0, cell, 1); fillRings(site.map.water.inner, water, CELLS, x0, z0, cell, 0);
  const { road } = roadway(site.bridges, x0, z0, cell, CELLS), highest = extreme(road, CELLS, Math.round(8 / cell), 1);
  // Heads of piers are part of the model too, but nobody walks on them: they lie far below the roadway next to them.
  const bridge = Uint8Array.from(road, (y, i) => (y > highest[i] - 3.5 && (y > heights.ground(X(i, CELLS), Z(i, CELLS)) + 0.8 || (y > -Infinity && water[i])) ? 1 : 0));
  const toHouse = distance(house, CELLS);

  // 2. The photo from above: once everything, once only what lies near the ground, so that awnings do not hide it.
  const top = new Float32Array(CELLS ** 2).fill(-1e6), foliage = new Float32Array(CELLS ** 2), low = new Float32Array(DOTS ** 2).fill(-1e6), color = new Float32Array(DOTS ** 2 * 3), right: Vec3 = [1, 0, 0], up: Vec3 = [0, 0, -1], n: Vec3 = [0, 1, 0];
  const put = async (r: number, q: number) => {
    const x = x0 + q * TILE, z = z0 + r * TILE, levels: number[] = []; let decks = 0, deck = 0, any = false;
    for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { const u = x + (i + 0.5) * 3, v = z + (j + 0.5) * 3, at = Math.floor((v - z0) / cell) * CELLS + Math.floor((u - x0) / cell); levels.push(heights.ground(u, v)); if (bridge[at]) { decks++; deck += road[at]; } if (site.wanted(u, v)) any = true; }
    if (!any) return;
    levels.sort((a, b) => a - b);
    const middle = levels[levels.length >> 1], view = { right, up, n, width: TILE, height: TILE };
    const all = await site.photo.look({ ...view, origin: [x, middle, z + TILE], texel: cell, behind: 12, before: 110 });
    for (let j = 0; j < all.h; j++) for (let i = 0; i < all.w; i++) { const k = j * all.w + i, at = (r * all.h + j) * CELLS + q * all.w + i; if (!all.known[k]) continue; top[at] = middle + all.depth[k]; const R = all.rgb[k * 3], G = all.rgb[k * 3 + 1], B = all.rgb[k * 3 + 2]; foliage[at] = G > R * 0.88 && G > B * 1.08 + 2 && R > B * 0.9 ? 1 : 0; }
    for (const [plane, onDeck] of [[middle, 0], ...(decks ? [[deck / decks, 1]] : [])]) {
      const shot = await site.photo.look({ ...view, origin: [x, plane, z + TILE], texel: dot, behind: 5, before: onDeck ? 2.2 : 4.5 });
      for (let j = 0; j < shot.h; j++) for (let i = 0; i < shot.w; i++) { const k = j * shot.w + i, at = (r * shot.h + j) * DOTS + q * shot.w + i, c = ((r * shot.h + j) >> 1) * CELLS + ((q * shot.w + i) >> 1); if (!shot.known[k] || bridge[c] !== onDeck) continue; low[at] = plane + shot.depth[k]; for (let m = 0; m < 3; m++) color[at * 3 + m] = linear[shot.rgb[k * 3 + m]]; }
    }
  };
  for (let r = 0; r < SIDE / TILE; r++) await Promise.all(Array.from({ length: SIDE / TILE }, (_, q) => put(r, q)));

  // 3. Height of the bare ground: the terrain, corrected by the photographed ground wherever that is clean. Bridges are corrected the same way.
  const land = Float32Array.from({ length: COARSE ** 2 }, (_, i) => heights.ground(X(i, COARSE), Z(i, COARSE))), sure = new Float32Array(COARSE ** 2), delta = new Float32Array(COARSE ** 2).fill(9), per = CELLS / COARSE, off = new Float32Array(CELLS ** 2), told = new Float32Array(CELLS ** 2);
  for (let i = 0; i < off.length; i++) if (bridge[i]) { const y = low[Math.floor(i / CELLS) * 2 * DOTS + (i % CELLS) * 2] - road[i]; if (y > -0.6 && y < 0.5) { off[i] = y; told[i] = 1; } }
  const lift = fill(blur(off, told, CELLS, 10, 2).value, told, CELLS, [10, 40]);
  for (let r = 0; r < COARSE; r++) for (let c = 0; c < COARSE; c++) {
    let least = 1e6, bad = 0;
    for (let v = 0; v < per; v++) for (let u = 0; u < per; u++) { const i = (r * per + v) * CELLS + c * per + u; bad += house[i] || water[i] || bridge[i]; const d = (r * per + v) * 2 * DOTS + (c * per + u) * 2; for (const k of [d, d + 1, d + DOTS, d + DOTS + 1]) if (low[k] > -1e5) least = Math.min(least, low[k]); }
    const at = r * COARSE + c, d = least - land[at];
    if (!bad && Math.abs(d) < 1.2) { delta[at] = d; sure[at] = 1; }
  }
  // People and tables are narrower than 3 m, tables under an awning reach 8: take the lowest around, then grow back.
  const opened = extreme(extreme(delta, COARSE, 3, -1), COARSE, 3, 1), wide = extreme(extreme(delta, COARSE, 8, -1), COARSE, 8, 1);
  for (let i = 0; i < sure.length; i++) { if (sure[i] && (delta[i] > opened[i] + 0.12 || (delta[i] > 0.35 && delta[i] > wide[i] + 0.2))) sure[i] = 0; if (!sure[i]) delta[i] = 0; }
  const even = fill(blur(delta, sure, COARSE, 2, 2).value, sure, COARSE, [2, 5, 10, 20, 40]), level = land.map((v, i) => v + even[i]);
  const sample = (grid: ArrayLike<number>, m: number, x: number, z: number) => sampled(grid, m, x0, z0, x, z);
  const at = (x: number, z: number) => clamp(Math.floor((z - z0) / cell), 0, CELLS - 1) * CELLS + clamp(Math.floor((x - x0) / cell), 0, CELLS - 1);
  const base = (i: number) => (bridge[i] ? road[i] + lift[i] : sample(level, COARSE, X(i, CELLS), Z(i, CELLS)));

  // 4. Every cell: bare, covered by something low, wall, or something tall.
  const height = new Float32Array(CELLS ** 2), open = new Uint8Array(CELLS ** 2), bare = new Uint8Array(CELLS ** 2), keep = new Uint8Array(CELLS ** 2), tree = new Uint8Array(CELLS ** 2);
  for (let i = 0; i < height.length; i++) { height[i] = top[i] < -1e5 ? 0 : top[i] - base(i); open[i] = !house[i] && !water[i] && !bridge[i] ? 1 : 0; }
  for (let i = 0; i < bare.length; i++) { const y = low[Math.floor(i / CELLS) * 2 * DOTS + (i % CELLS) * 2]; bare[i] = (open[i] || bridge[i]) && y > -1e5 && Math.abs(y - base(i)) < (bridge[i] ? 0.22 : 0.16) ? 1 : 0; }
  const toOpen = distance(open, CELLS);
  // Trees are tall, uneven and green; other tall things in the open are monuments and stay as photographed.
  const every = new Float32Array(CELLS ** 2).fill(1), calm = blur(height, every, CELLS, 3, 1).value, uneven = blur(height.map((h, i) => Math.min(9, (h - calm[i]) ** 2)), every, CELLS, 3, 1).value, green = blur(foliage, every, CELLS, 4, 1).value;
  const spots = (list: Point[], reach: number) => { const marked = new Uint8Array(CELLS ** 2); for (const [x, z] of list) if (x > x0 - 5 && z > z0 - 5 && x < x0 + SIDE + 5 && z < z0 + SIDE + 5) for (let v = -reach; v <= reach; v += cell) for (let u = -reach; u <= reach; u += cell) if (Math.hypot(u, v) < reach && x + u > x0 && z + v > z0 && x + u < x0 + SIDE && z + v < z0 + SIDE) marked[at(x + u, z + v)] = 1; return marked; };
  const statue = spots(site.map.points.statues.map((s) => s.at), 4), mapped = spots(site.map.points.trees, 4.5);
  const tall = Uint8Array.from(height, (h, i) => (h > 2.4 && !statue[i] && !house[i] && !bridge[i] && toHouse[i] * cell > 0.9 ? 1 : 0)), leafy = Uint8Array.from(tall, (t, i) => (t && (green[i] > 0.42 || (green[i] > 0.25 && uneven[i] > 0.12) || (mapped[i] && uneven[i] > 0.1)) ? 1 : 0)); // in the shade leaves are hardly green, there the map helps
  for (const group of groups(leafy, CELLS, 2)) {
    let leaves = 0, highest = 0; for (const i of group) { leaves += mapped[i] ? 1 : green[i]; highest = Math.max(highest, height[i]); }
    // Cranes and scaffolds are uneven too, but hardly green, and no tree here is higher than 28 m.
    if (group.length * cell * cell > 4 && leaves / group.length > 0.4 && highest < 28) for (const i of group) tree[i] = 1;
  }
  const toTree = distance(tree, CELLS);
  for (let i = 0; i < tree.length; i++) if (tall[i] && toTree[i] * cell < 1.2) tree[i] = 1;
  // Lumps are green on one side only, or not at all in the shade: whatever hangs together with leaves and is uneven belongs to the tree.
  const grow: number[] = []; for (let i = 0; i < tree.length; i++) if (tree[i]) grow.push(i);
  while (grow.length) { const i = grow.pop()!; for (const k of [i - 2, i + 2, i - 2 * CELLS, i + 2 * CELLS, i - 1, i + 1, i - CELLS, i + CELLS]) if (k >= 0 && k < tree.length && !tree[k] && tall[k] && uneven[k] > 0.03) { tree[k] = 1; grow.push(k); } }
  // Parapets and walls beside a tree are narrow strips, no crown is.
  const rim = distance(tree.map((t) => 1 - t), CELLS), inner = distance(rim.map((d) => (d > 3.2 ? 1 : 0)), CELLS);
  for (let i = 0; i < tree.length; i++) if (inner[i] > 4.4) tree[i] = 0;
  const queue: number[] = [];
  for (let i = 0; i < keep.length; i++) if (open[i] && !tree[i] && height[i] >= MAX_STALL && toHouse[i] * cell > 2.5 && !stall(X(i, CELLS), Z(i, CELLS))) { keep[i] = 1; queue.push(i); }
  while (queue.length) { const i = queue.pop()!; for (const k of [i - 1, i + 1, i - CELLS, i + CELLS]) if (k >= 0 && k < keep.length && !keep[k] && open[k] && !tree[k] && height[k] > 0.35 && toHouse[k] * cell > 1.5 && !stall(X(k, CELLS), Z(k, CELLS))) { keep[k] = 1; queue.push(k); } }

  // 5. Colour counts only where bare ground was seen, away from the edges of lumps.
  const ratio = DOTS / CELLS, cellOf = (i: number) => Math.floor(Math.floor(i / DOTS) / ratio) * CELLS + Math.floor((i % DOTS) / ratio), lumpy = distance(bare.map((b) => (b ? 0 : 1)), CELLS), seen = new Uint8Array(DOTS ** 2);
  for (let i = 0; i < seen.length; i++) { const c = cellOf(i); seen[i] = low[i] > -1e5 && bare[c] && lumpy[c] > 1.5 && height[c] < 0.35 ? 1 : 0; }

  // 6. Old shadows. Far from their edges the computed shadow decides, near them the photo itself.
  const loud = new Float32Array(CELLS ** 2), some = new Float32Array(CELLS ** 2), means = [0, 1, 2].map(() => new Float32Array(CELLS ** 2));
  for (let i = 0; i < seen.length; i++) if (seen[i]) { const c = cellOf(i); some[c]++; for (let j = 0; j < 3; j++) means[j][c] += color[i * 3 + j]; }
  for (let c = 0; c < some.length; c++) if (some[c]) { for (let j = 0; j < 3; j++) means[j][c] = Math.log(Math.max(1e-4, means[j][c] / some[c])); loud[c] = 0.25 * means[0][c] + 0.6 * means[1][c] + 0.15 * means[2][c]; }
  const weight = Float32Array.from(some, (v) => (v ? 1 : 0)), dx = Math.sin(SUN.azimuth), dz = -Math.cos(SUN.azimuth), rise = Math.tan(SUN.elevation);
  const flag = new Uint8Array(CELLS ** 2), light = new Uint8Array(CELLS ** 2), person = new Uint8Array(CELLS ** 2);
  for (let i = 0; i < flag.length; i++) {
    if (!weight[i]) continue;
    const x = X(i, CELLS), z = Z(i, CELLS), y = base(i) + 0.1; let shaded = false, small = false;
    for (let t = 0.75; t < 110; t += t < 12 ? 0.5 : 1) {
      const u = x + dx * t, v = z + dz * t, k = t < 12 && u > x0 && v > z0 && u < x0 + SIDE && v < z0 + SIDE ? at(u, v) : -1, inside = k >= 0 && top[k] > -1e5, h = inside ? top[k] : heights.surface(u, v);
      if (h > y + t * rise) { shaded = true; small = inside && t < 5 && h - y < 3.2; break; }
    }
    if (shaded) { flag[i] = 1; if (small) person[i] = 1; } else light[i] = 1;
  }
  const toDark = distance(flag, CELLS), toLight = distance(light, CELLS), SURE = 1.5 / cell, R = Math.round(4 / cell);
  const lit = Float32Array.from(weight, (w, i) => (w && toDark[i] > SURE ? 1 : 0)), dim = Float32Array.from(weight, (w, i) => (w && toLight[i] > SURE ? 1 : 0)), bright = blur(loud, lit, CELLS, R), dark = blur(loud, dim, CELLS, R), sunny = means.map((m) => blur(m, lit, CELLS, R));
  const gain = means.map((m, j) => {
    const d = blur(m, dim, CELLS, R), steps: number[] = [];
    for (let i = 0; i < m.length; i += 7) if (weight[i] && sunny[j].weight[i] > 0.12 && d.weight[i] > 0.12) steps.push(sunny[j].value[i] - d.value[i]);
    steps.sort((a, b) => a - b);
    return steps.length > 1500 ? clamp(steps[steps.length >> 1], GAIN[j] - 0.5, GAIN[j] + 0.4) : GAIN[j];
  });
  // Light also falls through gates and gaps that the heights do not know. There "shade" is as bright as sunlit paving and stays as it is.
  const usual = (list: Float32Array) => { const v: number[] = []; for (let i = 0; i < loud.length; i += 3) if (list[i]) v.push(loud[i]); v.sort((a, b) => a - b); return v.length > 300 ? v[v.length >> 1] : NaN; }, day = usual(lit), night = day - (0.25 * gain[0] + 0.6 * gain[1] + 0.15 * gain[2]);
  const soft = new Float32Array(CELLS ** 2), still = blur(loud, weight, CELLS, 1, 1).value;
  for (let i = 0; i < soft.length; i++) if (weight[i]) {
    const edge = flag[i] ? toLight[i] : toDark[i]; let s = flag[i];
    if (edge < 3 / cell && bright.weight[i] > 0.02 && dark.weight[i] > 0.02 && bright.value[i] - dark.value[i] > 0.25) { const own = 1 - smooth(0.25, 0.75, (still[i] - dark.value[i]) / (bright.value[i] - dark.value[i])); s = own + (flag[i] - own) * smooth(1.8 / cell, 3 / cell, edge); }
    if (day === day) s *= 1 - smooth(night + (day - night) * 0.6, night + (day - night) * 0.82, still[i]);
    soft[i] = s;
  }
  const shade = blur(soft, weight, CELLS, 1, 1).value, toPerson = distance(person, CELLS), toLump = distance(height.map((h, i) => ((open[i] || bridge[i]) && h > 0.3 ? 1 : 0)), CELLS);
  for (let i = 0; i < DOTS ** 2; i++) {
    const c = cellOf(i);
    // Shadows of people and tables are too ragged to repair: that ground is filled in from around, like the people themselves.
    if (seen[i] && (toPerson[c] < 1.6 || toLump[c] < 2.6)) seen[i] = 0;
    if (!seen[i]) continue;
    const s = sample(shade, CELLS, X(i, DOTS), Z(i, DOTS));
    if (s < 0.02) continue;
    const k = [0, 1, 2].map((j) => color[i * 3 + j] * Math.exp(s * gain[j])), now = 0.25 * k[0] + 0.6 * k[1] + 0.15 * k[2], close = bright.weight[c] > 0.01;
    // Never brighter than the sunlit paving nearby, and most of its hue comes from there as well.
    const cap = close ? Math.exp(bright.value[c] + 0.4) : 0.5, l = now > cap ? cap * (now / cap) ** 0.15 : now;
    for (let j = 0; j < 3; j++) color[i * 3 + j] = l * ((k[j] / Math.max(now, 1e-4)) * (1 - 0.7 * s) + (close ? clamp(Math.exp(sunny[j].value[c] - bright.value[c]), 0.6, 1.5) : 1) * 0.7 * s);
  }

  // What was shaded should now be as bright as the sunlit paving beside it; the rest of the difference goes over a few metres.
  const after = new Float32Array(CELLS ** 2), mended = new Float32Array(CELLS ** 2);
  for (let i = 0; i < DOTS ** 2; i++) if (seen[i]) { const c = cellOf(i); after[c] += 0.25 * color[i * 3] + 0.6 * color[i * 3 + 1] + 0.15 * color[i * 3 + 2]; mended[c]++; }
  for (let c = 0; c < after.length; c++) { if (mended[c]) after[c] = Math.log(Math.max(1e-4, after[c] / mended[c])); mended[c] = mended[c] && shade[c] > 0.5 ? 1 : 0; }
  const now = blur(after, mended, CELLS, 8, 2), beside = blur(loud, lit, CELLS, 12, 2), shift = new Float32Array(CELLS ** 2);
  for (let c = 0; c < shift.length; c++) if (now.weight[c] > 0.01) shift[c] = clamp(beside.value[c] - now.value[c], -0.6, 0.6) * smooth(0.02, 0.15, beside.weight[c]);
  for (let i = 0; i < DOTS ** 2; i++) if (seen[i]) { const s = sample(shade, CELLS, X(i, DOTS), Z(i, DOTS)); if (s > 0.02) { const k = Math.exp(s * sample(shift, CELLS, X(i, DOTS), Z(i, DOTS))); for (let j = 0; j < 3; j++) color[i * 3 + j] *= k; } }

  // 7. Small spots that stand out are people the shape did not show. Larger ones are stripes and fields of the pavement and stay.
  const use = Float32Array.from(seen), lum = new Float32Array(DOTS ** 2);
  for (let i = 0; i < lum.length; i++) if (seen[i]) lum[i] = Math.log(Math.max(1e-4, 0.25 * color[i * 3] + 0.6 * color[i * 3 + 1] + 0.15 * color[i * 3 + 2]));
  const around = blur(lum, use, DOTS, 26, 1).value, spread = blur(lum.map((v, i) => (v - around[i]) ** 2), use, DOTS, 60, 1).value, fine = blur(lum, use, DOTS, 1, 1).value, odd = new Uint8Array(DOTS ** 2);
  for (let i = 0; i < use.length; i++) if (use[i] && Math.abs(fine[i] - around[i]) > Math.max(bridge[cellOf(i)] ? 0.17 : 0.27, (bridge[cellOf(i)] ? 1.1 : spread[i] > 0.12 ? 1.8 : 1.45) * Math.sqrt(Math.max(0, spread[i])))) odd[i] = 1;
  const thick = distance(odd.map((v) => 1 - v), DOTS);
  for (const group of groups(odd, DOTS, 2)) {
    // People with their long shadows touch each other but stay thin; stripes and fields are broad, and patterns of thin lines go on and on.
    const area = group.length * dot * dot; let broad = 0; for (const i of group) broad = Math.max(broad, thick[i] * 2 * dot);
    if (area > 14 || (!bridge[cellOf(group[0])] && area > 3 && broad > 0.9)) for (const i of group) odd[i] = 0;
  }
  const toSpot = distance(odd, DOTS);
  for (let i = 0; i < use.length; i++) if (toSpot[i] < 3.5) use[i] = 0;
  // Again in a soft view, where the stone is plain: blots of up to 4 m that are a little darker or lighter are what is left of people, stalls and shadows.
  const mild = blur(lum, use, DOTS, 3, 2).value, broader = blur(lum, use, DOTS, 28, 2).value, plain = blur(lum.map((v, i) => Math.min(1, (v - broader[i]) ** 2)), use, DOTS, 40, 1).value, blot = new Uint8Array(DOTS ** 2);
  for (let i = 0; i < use.length; i++) if (use[i] && plain[i] < 0.075 && Math.abs(mild[i] - broader[i]) > (bridge[cellOf(i)] ? 0.08 : 0.15)) blot[i] = 1;
  for (const group of groups(blot, DOTS, 1)) if (group.length * dot * dot > 16) for (const i of group) blot[i] = 0;
  const toBlot = distance(blot, DOTS);
  for (let i = 0; i < use.length; i++) if (toBlot[i] < 4) use[i] = 0;
  // Scraps of ground seen between tables or under a roof tell nothing about the pavement around them.
  for (const group of groups(Uint8Array.from(use), DOTS, 1)) if (group.length * dot * dot < 8) for (const i of group) use[i] = 0;
  // Corners that saw neither sun nor much sky come out of the shade too dark. They are lifted towards the paving around them.
  const region = blur(lum, use, DOTS, 80, 2).value;
  for (let i = 0; i < use.length; i++) if (use[i] && broader[i] < region[i] - 0.06 && shade[cellOf(i)] > 0.7) { const k = Math.exp(region[i] - 0.06 - broader[i]); for (let j = 0; j < 3; j++) color[i * 3 + j] *= k; }
  // The roadway of a bridge is one kind of stone all along: broad differences are old light, near towers above all.
  const bed = blur(lum, use, DOTS, 20, 2), all: number[] = [];
  for (let i = 0; i < use.length; i += 11) if (use[i] && bridge[cellOf(i)]) all.push(lum[i]);
  if (all.length > 500) { all.sort((a, b) => a - b); const usual = all[Math.floor(all.length * 0.55)]; for (let i = 0; i < use.length; i++) if (use[i] && bridge[cellOf(i)] && bed.weight[i] > 0.02) { const k = Math.exp(clamp(usual - bed.value[i], -0.7, 0.9) * 0.9); for (let j = 0; j < 3; j++) color[i * 3 + j] *= k; } }
  // Streets between high houses lay in deep shade from end to end, with no sunlit stone beside them to compare with; where the heights promise sun but the photo is dark, the photo is right. They get the usual tone of setts (an estimate, `SETTS`), and only what is smaller than a few metres stays of the photo.
  const middle = extreme(toHouse.map((d) => Math.min(d, 99)), CELLS, Math.round(10 / cell), 1), gloom = blur(Float32Array.from(flag, (f, c) => (f || still[c] < SETTS - 1 ? 1 : 0)), weight, CELLS, R, 2).value, narrow = blur(middle.map((d, c) => (1 - smooth(7, 9, d * cell)) * smooth(0.6, 0.85, gloom[c])), weight, CELLS, 4, 2).value;
  for (let i = 0; i < lum.length; i++) if (use[i]) lum[i] = Math.log(Math.max(1e-4, 0.25 * color[i * 3] + 0.6 * color[i * 3 + 1] + 0.15 * color[i * 3 + 2]));
  const street = blur(lum, use, DOTS, 14, 2).value;
  for (let i = 0; i < use.length; i++) if (use[i]) { const s = narrow[cellOf(i)]; if (s < 0.01) continue; const k = Math.exp(s * (SETTS + clamp((lum[i] - street[i]) * 0.8, -0.5, 0.4) - lum[i])); for (let j = 0; j < 3; j++) color[i * 3 + j] *= k; }
  const clean = repair(color, use, plain);

  // 8. From photographed brightness to reflectance. The scale is an estimate: ordinary setts come out near 0.12, light mosaic near 0.3.
  const albedo = new Uint8Array(DOTS ** 2 * 3);
  for (let i = 0; i < DOTS ** 2; i++) {
    let r = clean[0][i], g = clean[1][i], b = clean[2][i];
    // Granite is grey; the camera saw the blue of the sky in it. Grass and flowers keep their colour.
    const l = 0.25 * r + 0.6 * g + 0.15 * b, plain = 0.8 * (1 - smooth(0.5, 0.9, (Math.max(r, g, b) - Math.min(r, g, b)) / (Math.max(r, g, b) + 1e-4)));
    r += (l * 1.08 - r) * plain; g += (l * 0.99 - g) * plain; b += (l * 0.86 - b) * plain;
    const c = cellOf(i), k = ((tree[c] ? 0.42 : 0.58) * l ** 0.77) / Math.max(l, 0.002); // bare soil and roots under trees
    albedo[i * 3] = toByte(Math.min(0.38, r * k)); albedo[i * 3 + 1] = toByte(Math.min(0.38, g * k)); albedo[i * 3 + 2] = toByte(Math.min(0.38, b * k));
  }
  const near = (d: Float32Array) => Uint8Array.from(d, (v) => Math.min(48, v)), deck = new Float32Array(CELLS ** 2);
  for (let i = 0; i < deck.length; i++) if (bridge[i]) deck[i] = base(i);
  return { flags: Uint8Array.from(open, (o, i) => o | (house[i] << 1) | (keep[i] << 2) | (tree[i] << 3) | (bridge[i] << 4) | (water[i] << 5)), toHouse: near(toHouse), toOpen: near(toOpen), level, deck, lift, height, albedo };
}
