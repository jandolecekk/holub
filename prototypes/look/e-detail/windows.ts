import type { WallGrid } from './detail.ts';

/** A window on a wall: centre along the wall and in height, size, all in metres. */
export interface FacadeWindow {
  s: number; y: number; width: number; height: number;
  /** Size as the shader reads it: steps of WIDTHS in the upper four bits, of HEIGHTS in the lower four. */
  code: number;
  /** 1 to 255, decides what is behind the glass. Its lowest bit says that the top is round. */
  number: number;
}
export const WIDTHS = { from: 0.5, step: 0.14 }, HEIGHTS = { from: 0.65, step: 0.2 };

const TRY_WIDTHS = [0.7, 0.85, 1.0, 1.2, 1.4, 1.65], TRY_HEIGHTS = [1.2, 1.45, 1.7, 2.0, 2.3, 2.7, 3.1];
/** How much darker than the plaster around a window has to be, on its own and in a row with others. */
const ALONE = 0.42, IN_ROW = 0.25;

interface Spot { s: number; y: number; w: number; h: number; score: number }

/**
 * Finds windows by sliding upright boxes of common sizes over the wall: the inside has to be dark in all four
 * quarters and a narrow ring around it light. Totals of boxes come from running sums, so size does not matter for speed.
 */
export function findWindows(grid: WallGrid): FacadeWindow[] {
  const { s0, y0 } = grid, step = grid.cell < 0.1 ? 2 : 1, cols = Math.floor(grid.cols / step), rows = Math.floor(grid.rows / step), cell = grid.cell * step, all = cols * rows;
  if (cols < 6 || rows < 8) return [];
  const light = new Float32Array(all), has = new Uint8Array(all);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let sum = 0, n = 0;
    for (let v = 0; v < step; v++) for (let u = 0; u < step; u++) { const i = (r * step + v) * grid.cols + c * step + u; if (grid.has[i]) { sum += 0.25 * grid.color[i * 3] + 0.6 * grid.color[i * 3 + 1] + 0.15 * grid.color[i * 3 + 2]; n++; } }
    if (n) { has[r * cols + c] = 1; light[r * cols + c] = Math.sqrt(sum / n); }
  }
  // Brightness of the plaster around: mean of the brighter part within 1.4 m.
  const reach = Math.round(1.4 / cell), mean = boxMean(light, has, cols, rows, reach), brighter = new Uint8Array(all);
  for (let i = 0; i < all; i++) if (has[i] && light[i] > mean[i]) brighter[i] = 1;
  const plaster = boxMean(light, brighter, cols, rows, reach), dim = new Float32Array(all);
  for (let i = 0; i < all; i++) if (has[i] && plaster[i] > 0.13) dim[i] = Math.min(1, Math.max(0, (0.93 - light[i] / (plaster[i] || 1)) / 0.22));
  const black = Float32Array.from(dim, (v) => (v > 0.75 ? 1 : 0)), { sum, n } = running(dim, has, cols, rows), { sum: core } = running(black, has, cols, rows), w1 = cols + 1;
  const total = (t: Float64Array, c0: number, c1: number, r0: number, r1: number) => t[r1 * w1 + c1] - t[r0 * w1 + c1] - t[r1 * w1 + c0] + t[r0 * w1 + c0];

  const rim = Math.max(1, Math.round(0.2 / cell));
  /** How much a box looks like a window, 0 to about 1. Corners in cells. */
  const score = (c0: number, r0: number, cw: number, rh: number, enough: number) => {
    const c1 = c0 + cw, r1 = r0 + rh;
    if (c0 < 0 || r0 < 0 || c1 > cols || r1 > rows) return 0;
    const inside = total(sum, c0, c1, r0, r1) / (cw * rh);
    if (inside < enough || total(core, c0, c1, r0, r1) < cw * rh * enough * 0.85) return 0;
    const a = Math.max(0, c0 - rim), b = Math.min(cols, c1 + rim), d = Math.max(0, r0 - rim), e = Math.min(rows, r1 + rim);
    const cells = total(n, c0, c1, r0, r1), ringCells = total(n, a, b, d, e) - cells;
    if (cells < cw * rh * 0.85 || ringCells < ((cw + 2 * rim) * (rh + 2 * rim) - cw * rh) * 0.5) return 0;
    const ring = (total(sum, a, b, d, e) - total(sum, c0, c1, r0, r1)) / ringCells;
    if (inside - ring < enough * 0.6) return 0;
    const cm = c0 + (cw >> 1), rm = r0 + (rh >> 1), least = inside * 0.6;
    if (total(sum, c0, cm, r0, rm) < least * (cm - c0) * (rm - r0) || total(sum, cm, c1, r0, rm) < least * (c1 - cm) * (rm - r0) || total(sum, c0, cm, rm, r1) < least * (cm - c0) * (r1 - rm) || total(sum, cm, c1, rm, r1) < least * (c1 - cm) * (r1 - rm)) return 0;
    // No light side: each strip along the edge inside has to be darker than the one outside.
    if (c0 > 0 && total(sum, c0, c0 + 1, r0, r1) < total(sum, c0 - 1, c0, r0, r1)) return 0;
    if (c1 < cols && total(sum, c1 - 1, c1, r0, r1) < total(sum, c1, c1 + 1, r0, r1)) return 0;
    if (r0 > 0 && total(sum, c0, c1, r0, r0 + 1) < total(sum, c0, c1, r0 - 1, r0)) return 0;
    if (r1 < rows && total(sum, c0, c1, r1 - 1, r1) < total(sum, c0, c1, r1, r1 + 1)) return 0;
    return inside - ring * 1.35;
  };

  const found: Spot[] = [], here = new Float32Array(all);
  for (const w of TRY_WIDTHS) for (const h of TRY_HEIGHTS) {
    if (h < w * 1.12 || h > w * 3.1) continue;
    const cw = Math.round(w / cell), rh = Math.round(h / cell), bonus = (w * h) ** 0.2;
    if (cw < 3) continue;
    here.fill(0);
    for (let r = 0; r + rh <= rows; r++) for (let c = 0; c + cw <= cols; c++) {
      const a = r * w1 + c, b = a + rh * w1;
      if (sum[b + cw] - sum[a + cw] - sum[b] + sum[a] >= cw * rh * ALONE) here[r * cols + c] = score(c, r, cw, rh, ALONE);
    }
    // Only the best place among its neighbours.
    for (let r = 0; r + rh <= rows; r++) for (let c = 0; c + cw <= cols; c++) {
      const i = r * cols + c, v = here[i];
      if (v < ALONE * 0.7 || (c && here[i - 1] > v) || here[i + 1] > v || (r && here[i - cols] > v) || here[i + cols] > v) continue;
      found.push({ s: s0 + (c + cw / 2) * cell, y: y0 + (r + rh / 2) * cell, w: cw * cell, h: rh * cell, score: v * bonus });
    }
  }
  const out: Spot[] = [];
  const free = (s: number, y: number, w: number, h: number, but?: Spot) => !out.some((x) => x !== but && Math.abs(x.y - y) < (x.h + h) / 2 + 0.12 && Math.abs(x.s - s) < (x.w + w) / 2 + 0.1);
  for (const spot of found.sort((a, b) => b.score - a.score)) if (free(spot.s, spot.y, spot.w, spot.h)) out.push(spot);

  // Rows: the same height above the street and about the same size become equal; then weaker ones are looked for in line.
  const groups: Spot[][] = [];
  for (const spot of out) {
    const home = groups.find(([g]) => Math.abs(g.y - spot.y) < 0.35 && spot.h > g.h * 0.7 && spot.h < g.h * 1.4 && spot.w > g.w * 0.68 && spot.w < g.w * 1.45);
    if (home) home.push(spot); else groups.push([spot]);
  }
  for (const group of groups) {
    if (group.length < 2) continue;
    const y = middle(group.map((g) => g.y)), w = middle(group.map((g) => g.w)), h = middle(group.map((g) => g.h)), cw = Math.round(w / cell), rh = Math.round(h / cell), r = Math.round((y - h / 2 - y0) / cell);
    for (const g of group) { g.y = y; if (free(g.s, y, w, h, g)) g.w = w; g.h = h; }
    const weak: { c: number; v: number }[] = [];
    for (let c = 0; c + cw <= cols; c++) { const v = Math.max(score(c, r, cw, rh, IN_ROW), score(c, r - 1, cw, rh, IN_ROW), score(c, r + 1, cw, rh, IN_ROW)); if (v > IN_ROW * 0.6) weak.push({ c, v }); }
    for (const { c, v } of weak.sort((a, b) => b.v - a.v)) { const s = s0 + (c + cw / 2) * cell; if (free(s, y, w, h)) { const spot = { s, y, w, h, score: v }; out.push(spot); group.push(spot); } }
  }

  // One lonely dark box is more often a sign, a door or a shadow than a window.
  // Weak narrow boxes beside a clearly better row are ornament between its windows.
  const worth = (g: Spot[]) => middle(g.map((x) => x.score)), best = Math.max(0.01, ...groups.filter((g) => g.length > 1).map(worth));
  const kept = groups.flatMap((g) => {
    if (g.length < 2) return g[0].score > 0.75 && g[0].h > g[0].w * 1.2 ? g : [];
    if (worth(g) < best * 0.5) return [];
    return groups.some((x) => x !== g && x.length > 1 && Math.abs(x[0].y - g[0].y) < (x[0].h + g[0].h) * 0.4 && worth(x) > worth(g) * 1.15 && g[0].w * g[0].h < x[0].w * x[0].h * 0.8) ? [] : g;
  });
  const arches = new Map(groups.map((g) => [g, g.filter((x) => roundTop(x)).length * 2 > g.length]));
  function roundTop(x: Spot) {
    const c0 = Math.round((x.s - x.w / 2 - s0) / cell), c1 = Math.round((x.s + x.w / 2 - s0) / cell), r1 = Math.round((x.y + x.h / 2 - y0) / cell), a = Math.max(1, Math.round((c1 - c0) * 0.2)), b = Math.max(1, Math.round(0.16 * x.w / cell));
    const part = (p: number, q: number) => { let d = 0, m = 0; for (let r = r1 - b; r < r1; r++) for (let c = p; c < q; c++) if (r >= 0 && c >= 0 && r < rows && c < cols) { d += dim[r * cols + c]; m++; } return m ? d / m : 0; };
    return part(c0, c0 + a) < 0.3 && part(c1 - a, c1) < 0.3 && part(c0 + a, c1 - a) > 0.55;
  }
  return kept.map((g) => {
    const arch = groups.find((x) => x.includes(g))!, wi = Math.min(15, Math.max(0, Math.round((g.w - WIDTHS.from) / WIDTHS.step))), hi = Math.min(15, Math.max(0, Math.round((g.h - HEIGHTS.from) / HEIGHTS.step)));
    const mix = Math.sin(Math.round(g.s * 2) * 12.9898 + Math.round(g.y * 2) * 78.233) * 43758.5453;
    return { s: g.s, y: g.y, width: WIDTHS.from + wi * WIDTHS.step, height: HEIGHTS.from + hi * HEIGHTS.step, code: wi * 16 + hi, number: 2 + Math.floor((mix - Math.floor(mix)) * 126) * 2 + (arches.get(arch) ? 1 : 0) };
  });
}

const middle = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** Running sums of `v` and of the cells that count, for the total of any box in four reads. */
function running(v: Float32Array, use: Uint8Array, cols: number, rows: number) {
  const w = cols + 1, sum = new Float64Array(w * (rows + 1)), n = new Float64Array(w * (rows + 1));
  for (let r = 0; r < rows; r++) { let a = 0, b = 0; for (let c = 0; c < cols; c++) { const i = r * cols + c; if (use[i]) { a += v[i]; b++; } sum[(r + 1) * w + c + 1] = sum[r * w + c + 1] + a; n[(r + 1) * w + c + 1] = n[r * w + c + 1] + b; } }
  return { sum, n };
}

/** Mean of the cells that count within a square. */
function boxMean(v: Float32Array, use: Uint8Array, cols: number, rows: number, reach: number) {
  const w = cols + 1, { sum, n } = running(v, use, cols, rows), out = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = Math.max(0, r - reach) * w, b = Math.min(rows, r + reach + 1) * w, d = Math.max(0, c - reach), e = Math.min(cols, c + reach + 1), many = n[b + e] - n[a + e] - n[b + d] + n[a + d];
    out[r * cols + c] = many ? (sum[b + e] - sum[a + e] - sum[b + d] + sum[a + d]) / many : 0;
  }
  return out;
}
