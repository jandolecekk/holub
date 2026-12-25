/** Turns daylight photos into plain surface colour: takes the midday sun of summer 2023 and the blue light of the shade out. */
import { readGrid, type Picture } from './windows.ts';
import type { Vec3 } from './types.ts';

export const linear = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
export const encode = (v: number) => Math.max(0, Math.min(255, Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255)));
export const luma = (c: ArrayLike<number>) => 0.25 * c[0] + 0.6 * c[1] + 0.15 * c[2];
const step = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Towards the sun when the photos were taken: read from shadows on the ground, south-east and 40 degrees high. */
const OLD: Vec3 = [Math.sin(2.1817) * Math.cos(0.698), Math.sin(0.698), -Math.cos(2.1817) * Math.cos(0.698)];

/** The game lights the photo tiles with less than their true reflectance. Clean walls stand beside them, so they come down as well; dark stone hardly. */
const dim = (value: number) => value * (0.43 + 0.3 * (1 - step(0.1, 0.35, value)));

/** Surface colour (reflectance, linear) of a spot photographed as `c` (linear) on a surface facing `n`. */
export function plain(c: Vec3, n: Vec3): Vec3 {
  const bright = Math.max(luma(c), 0.002), blue = Math.log(Math.max(c[2], 0.001) / Math.max(c[0], 0.001));
  // Turned to the sun is not enough: the shade of other houses gives itself away by being dark or blue.
  const lit = Math.max(n[0] * OLD[0] + n[1] * OLD[1] + n[2] * OLD[2] + 0.05, 0) * step(0.05, 0.16, bright) * (1 - step(0.2, 0.6, blue)), warm = step(0.05, 0.35, lit);
  let value = (0.25 * bright) / (0.042 + 0.165 * lit); value /= 1 + 0.75 * value; value = dim(Math.min(value, 0.72));
  const out = [0, 1, 2].map((k) => (0.08 + (0.92 * c[k]) / bright) * ([1.2, 0.98, 0.84][k] * (1 - warm) + [1.02, 1, 0.95][k] * warm)) as Vec3;
  // Hardly any wall or roof here is bluer than grey.
  const left = out[2] / out[0] / 0.9;
  if (left > 1) { const f = left ** 0.8; out[2] /= f ** 0.6; out[0] *= f ** 0.4; }
  const l = luma(out);
  return out.map((v) => (v / l) * value) as Vec3;
}

export interface Evened { /** Factors per coarse square, three each. */ gain: Float32Array; cols: number; rows: number; /** The usual colour of the plain wall. */ wall: Vec3 }

/** Works out, square by square, what turns the photo of a wall into its plain colour. Squares of one wall are drawn together a little; the dirt of the wall stays. */
export function evenOut(p: Picture, rgb: Uint8Array, grid: { cols: number; rows: number; data: Float32Array }, n: Vec3, use?: Uint8Array): Evened {
  const { cols, rows } = grid, sum = new Float32Array(cols * rows * 4), all = [0, 0, 0, 0];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const i = y * p.w + x; if (!p.known[i] || (use && !use[i])) continue;
    const local = readGrid(grid, (x + 0.5) / p.w, (y + 0.5) / p.h), l = p.light[i];
    if (l < local * 0.8 || l > local * 1.3) continue;
    const g = (Math.min(rows - 1, Math.floor((y / p.h) * rows)) * cols + Math.min(cols - 1, Math.floor((x / p.w) * cols))) * 4;
    for (let k = 0; k < 3; k++) { const v = linear[rgb[i * 3 + k]]; sum[g + k] += v; all[k] += v; } sum[g + 3]++; all[3]++;
  }
  const usual: Vec3 = all[3] ? [all[0] / all[3], all[1] / all[3], all[2] / all[3]] : [0.3, 0.28, 0.25], colours: (Vec3 | null)[] = [], factors: (Vec3 | null)[] = [];
  for (let g = 0; g < cols * rows; g++) {
    if (sum[g * 4 + 3] < 8) { colours.push(null); factors.push(null); continue; }
    const c = [0, 1, 2].map((k) => Math.max(0.002, sum[g * 4 + k] / sum[g * 4 + 3])) as Vec3, to = plain(c, n);
    colours.push(to); factors.push([to[0] / c[0], to[1] / c[1], to[2] / c[2]]);
  }
  const seen = colours.filter((c) => c !== null).sort((a, b) => luma(a) - luma(b)), wall = seen.length ? seen[Math.floor(seen.length * 0.55)] : plain(usual, n), whole = plain(usual, n).map((v, k) => v / Math.max(0.002, usual[k])), gain = new Float32Array(cols * rows * 3);
  const mean = [0, 1, 2].map((k) => (seen.length ? seen.slice(Math.floor(seen.length * 0.3), Math.ceil(seen.length * 0.8)).reduce((s, c) => s + c[k], 0) / (Math.ceil(seen.length * 0.8) - Math.floor(seen.length * 0.3)) : wall[k])) as Vec3;
  for (let g = 0; g < cols * rows; g++) { const f = factors[g], c = colours[g], pull = c ? Math.max(0.6, Math.min(1.7, (luma(mean) / luma(c)) ** 0.35)) : 1; for (let k = 0; k < 3; k++) gain[g * 3 + k] = Math.min(24, (f ?? whole)[k] * pull); }
  return { gain, cols, rows, wall: mean };
}

/** Factors at a place given as 0 to 1, smooth between squares. */
export function gainAt(e: Evened, x: number, y: number, out: Vec3) {
  const u = Math.min(e.cols - 1, Math.max(0, x * e.cols - 0.5)), v = Math.min(e.rows - 1, Math.max(0, y * e.rows - 0.5)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, i1 = Math.min(e.cols - 1, i + 1), j1 = Math.min(e.rows - 1, j + 1);
  for (let k = 0; k < 3; k++) out[k] = (e.gain[(j * e.cols + i) * 3 + k] * (1 - a) + e.gain[(j * e.cols + i1) * 3 + k] * a) * (1 - b) + (e.gain[(j1 * e.cols + i) * 3 + k] * (1 - a) + e.gain[(j1 * e.cols + i1) * 3 + k] * a) * b;
}

/** Fills dots with weight 0 from their surroundings: first from close by, then from wider and wider means. `rgb` is linear. */
export function fillHoles(rgb: Float32Array, weight: Uint8Array, w: number, h: number) {
  const levels = [{ w, h, c: rgb, a: Float32Array.from(weight) }];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const f = levels[levels.length - 1], W = Math.max(1, (f.w + 1) >> 1), H = Math.max(1, (f.h + 1) >> 1), c = new Float32Array(W * H * 3), a = new Float32Array(W * H);
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) { const i = y * f.w + x, o = (y >> 1) * W + (x >> 1), q = f.a[i]; a[o] += q; for (let k = 0; k < 3; k++) c[o * 3 + k] += f.c[i * 3 + k] * q; }
    for (let i = 0; i < a.length; i++) if (a[i] > 0) { for (let k = 0; k < 3; k++) c[i * 3 + k] /= a[i]; a[i] = Math.min(1, a[i]); }
    levels.push({ w: W, h: H, c, a });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const f = levels[l], g = levels[l + 1];
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = y * f.w + x, keep = l === 0 ? (f.a[i] > 0 ? 1 : 0) : f.a[i]; if (keep >= 1) continue;
      const u = Math.max(0, Math.min(g.w - 1, (x + 0.5) / 2 - 0.5)), v = Math.max(0, Math.min(g.h - 1, (y + 0.5) / 2 - 0.5)), p = Math.floor(u), q = Math.floor(v), a = u - p, b = v - q, p1 = Math.min(g.w - 1, p + 1), q1 = Math.min(g.h - 1, q + 1);
      for (let k = 0; k < 3; k++) { const m = (g.c[(q * g.w + p) * 3 + k] * (1 - a) + g.c[(q * g.w + p1) * 3 + k] * a) * (1 - b) + (g.c[(q1 * g.w + p) * 3 + k] * (1 - a) + g.c[(q1 * g.w + p1) * 3 + k] * a) * b; f.c[i * 3 + k] = f.c[i * 3 + k] * keep + m * (1 - keep); }
    }
  }
}
