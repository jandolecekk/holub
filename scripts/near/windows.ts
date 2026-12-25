/**
 * Finds windows in the straightened picture of a wall: dark, upright, box-shaped spots in rows and columns.
 * Plain numbers only. Rows of the picture go from the bottom up, brightness is 0 to 1 as stored in a jpeg.
 */
export interface Picture { w: number; h: number; /** Metres per pixel. */ texel: number; light: Float32Array; known: Uint8Array }
/** In metres from the lower left corner of the picture. */
export interface Window { u0: number; v0: number; u1: number; v1: number; /** Height of a rounded top, 0 when it is straight. */ arch: number }

const CELL = 1.2;

/** Brightness of the plain wall around each spot: the upper part of what is seen within a few metres, so windows do not count. */
export function wallLight(p: Picture): { cols: number; rows: number; data: Float32Array; usual: number } {
  const cols = Math.max(1, Math.round((p.w * p.texel) / CELL)), rows = Math.max(1, Math.round((p.h * p.texel) / CELL)), data = new Float32Array(cols * rows).fill(-1);
  const reach = 1.7 / p.texel, step = Math.max(1, Math.floor(0.12 / p.texel)), all: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = ((c + 0.5) / cols) * p.w, y = ((r + 0.5) / rows) * p.h, seen: number[] = [];
    for (let j = Math.max(0, Math.floor(y - reach)); j < Math.min(p.h, y + reach); j += step) for (let i = Math.max(0, Math.floor(x - reach)); i < Math.min(p.w, x + reach); i += step) if (p.known[j * p.w + i]) seen.push(p.light[j * p.w + i]);
    if (seen.length < 12) continue;
    seen.sort((a, b) => a - b);
    data[r * cols + c] = seen[Math.floor(seen.length * 0.72)]; all.push(data[r * cols + c]);
  }
  all.sort((a, b) => a - b);
  const usual = all.length ? all[Math.floor(all.length * 0.55)] : 0.4;
  for (let i = 0; i < data.length; i++) if (data[i] < 0) data[i] = usual;
  return { cols, rows, data, usual };
}

/** Smooth reading of the coarse grid at a place given as 0..1. */
export function readGrid(g: { cols: number; rows: number; data: Float32Array }, x: number, y: number): number {
  const u = Math.min(g.cols - 1, Math.max(0, x * g.cols - 0.5)), v = Math.min(g.rows - 1, Math.max(0, y * g.rows - 0.5)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  const i1 = Math.min(g.cols - 1, i + 1), j1 = Math.min(g.rows - 1, j + 1), d = g.data;
  return (d[j * g.cols + i] * (1 - a) + d[j * g.cols + i1] * a) * (1 - b) + (d[j1 * g.cols + i] * (1 - a) + d[j1 * g.cols + i1] * a) * b;
}

/** `limit`: a spot counts as dark below this share of the wall around it. Curtains in the sun need a higher one. */
export function findWindows(p: Picture, wall = wallLight(p), limit = 0.66): Window[] {
  const { w, h, texel } = p, n = w * h;
  let dark: Uint8Array = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (p.known[i] && p.light[i] < limit * readGrid(wall, (x + 0.5) / w, (y + 0.5) / h)) dark[i] = 1; }
  // Glazing bars cut a window into panes: join them, then drop thin lines.
  const bar = Math.max(1, Math.round(0.11 / texel)), thin = Math.max(1, Math.round(0.13 / texel));
  dark = grow(grow(dark, w, h, bar, 1), w, h, bar, 0);
  dark = grow(grow(dark, w, h, thin, 0), w, h, thin, 1);
  const seen = new Uint8Array(n), found: Window[] = [], stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (!dark[s] || seen[s]) continue;
    const xs = new Uint32Array(w), ys = new Uint32Array(h);
    let count = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i - x) / w;
      count++; xs[x]++; ys[y]++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const k of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (k >= 0 && dark[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
    }
    // Trim shadows that hang on a window: keep the columns and rows that are dark most of the way.
    const tall = Math.max(...xs), wide = Math.max(...ys);
    while (x0 < x1 && xs[x0] < tall * 0.45) x0++; while (x1 > x0 && xs[x1] < tall * 0.45) x1--;
    while (y0 < y1 && ys[y0] < wide * 0.45) y0++; while (y1 > y0 && ys[y1] < wide * 0.45) y1--;
    const W = (x1 - x0 + 1) * texel, H = (y1 - y0 + 1) * texel;
    if (W < 0.45 || W > 2.3 || H < 0.6 || H > 3.4 || H / W < 0.75 || H / W > 3.6) continue;
    let inside = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) inside += dark[y * w + x];
    if (inside < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.72 || count > inside * 1.6) continue;
    if (x0 < 2 || x1 > w - 3) continue;
    found.push({ u0: x0 * texel, v0: y0 * texel, u1: (x1 + 1) * texel, v1: (y1 + 1) * texel, arch: rounded(p, wall, x0, x1, y0, y1) });
  }
  // Windows of one floor share their sill, top and width; windows above each other share their middle.
  const middle = (o: Window) => (o.u0 + o.u1) / 2, rows = groups(found, (o) => (o.v0 + o.v1) / 2, 0.45);
  for (const row of rows) for (const size of groups(row, (o) => o.v1 - o.v0, 0.45)) {
    if (size.length < 2) continue;
    const v0 = median(size.map((o) => o.v0)), v1 = median(size.map((o) => o.v1));
    const arch = median(size.map((o) => o.arch));
    for (const o of size) { o.v0 = v0; o.v1 = v1; o.arch = arch; }
    for (const same of groups(size, (o) => o.u1 - o.u0, 0.3)) if (same.length > 1) { const half = median(same.map((o) => o.u1 - o.u0)) / 2; for (const o of same) { const m = middle(o); o.u0 = m - half; o.u1 = m + half; } }
  }
  for (const column of groups(found, middle, 0.22)) if (column.length > 1) { const m = median(column.map(middle)); for (const o of column) { const half = (o.u1 - o.u0) / 2; o.u0 = m - half; o.u1 = m + half; } }
  // A window missing from a regular row, where the picture is at least somewhat dark, was lost to a curtain or a reflection.
  const columns = groups(found, middle, 0.22).filter((c) => c.length > 1).map((c) => median(c.map(middle))), overlaps = (a: Window, b: Window) => a.u0 < b.u1 && b.u0 < a.u1 && a.v0 < b.v1 && b.v0 < a.v1;
  for (const row of groups(found, (o) => (o.v0 + o.v1) / 2, 0.45)) {
    if (row.length < 2 || columns.length > row.length * 2.5) continue;
    const half = median(row.map((o) => o.u1 - o.u0)) / 2, v0 = median(row.map((o) => o.v0)), v1 = median(row.map((o) => o.v1));
    for (const m of columns) {
      const o = { u0: m - half, v0, u1: m + half, v1, arch: median(row.map((r) => r.arch)) };
      if (found.some((f) => overlaps(f, o))) continue;
      let sum = 0, count = 0;
      for (let y = Math.max(0, Math.floor(v0 / texel)); y < Math.min(h, v1 / texel); y++) for (let x = Math.max(0, Math.floor(o.u0 / texel)); x < Math.min(w, o.u1 / texel); x++) if (p.known[y * w + x]) { sum += p.light[y * w + x] / readGrid(wall, x / w, y / h); count++; }
      if (count > ((v1 - v0) * half * 2) / texel ** 2 * 0.8 && sum / count < 0.8) found.push(o);
    }
  }
  // A dark box all on its own is more often a shadow, a sign or a door.
  return found.filter((o) => found.some((f) => f !== o && (Math.abs(middle(f) - middle(o)) < 0.3 || Math.abs(f.v0 - o.v0) < 0.2)));
}

/**
 * All windows of a wall. Curtains and glass that mirrors the sky hide many from a single measure, so three are tried. The one that finds
 * clearly most is the base; windows missing from its rows are then looked for under and over the others: darker than their own surround is enough.
 */
export function allWindows(p: Picture, wall = wallLight(p)): Window[] {
  const lists = [0.66, 0.76, 0.85].map((limit) => findWindows(p, wall, limit)), useful = (l: Window[]) => l.filter((o) => o.v1 - o.v0 > 1).length;
  let base = lists[0]; for (const l of lists.slice(1)) if (useful(l) > useful(base) * 1.4 + 1) base = l;
  const middle = (o: Window) => (o.u0 + o.u1) / 2, out = [...base], big = base.filter((o) => o.v1 - o.v0 > 1);
  if (big.length < 3) return raise(p, wall, out);
  const width = median(big.map((o) => o.u1 - o.u0)), tall = median(big.map((o) => o.v1 - o.v0));
  const columns = groups(lists.flat().filter((o) => Math.abs(o.u1 - o.u0 - width) < 0.35 && o.v1 - o.v0 < tall * 1.35), middle, 0.25).map((g) => median(g.map(middle)));
  // A gap twice or three times as wide as the usual step hides one or two axes.
  const steps = columns.slice(1).map((m, i) => m - columns[i]).filter((v) => v > width + 0.4); if (steps.length > 1) { const step = [...steps].sort((a, b) => a - b)[Math.floor(steps.length * 0.3)]; for (let i = columns.length - 1; i > 0; i--) { const gap = columns[i] - columns[i - 1], n = Math.round(gap / step); if (n > 1 && n < 4 && Math.abs(gap / n - step) < 0.35) for (let k = 1; k < n; k++) columns.push(columns[i - 1] + (gap * k) / n); } }
  const mean = (u0: number, v0: number, u1: number, v1: number) => { let sum = 0, n = 0, all = 0; for (let y = Math.floor(v0 / p.texel); y < v1 / p.texel; y++) for (let x = Math.floor(u0 / p.texel); x < u1 / p.texel; x++) { all++; if (x < 0 || y < 0 || x >= p.w || y >= p.h || !p.known[y * p.w + x]) continue; sum += p.light[y * p.w + x]; n++; } return n > all * 0.7 ? sum / n : NaN; };
  for (const row of groups(big, (o) => (o.v0 + o.v1) / 2, 0.45)) {
    if (row.length < 2) continue;
    const half = median(row.map((o) => o.u1 - o.u0)) / 2, v0 = median(row.map((o) => o.v0)), v1 = median(row.map((o) => o.v1)), arch = median(row.map((o) => o.arch));
    for (const m of columns) {
      // Pairs of narrow windows may stand closer than the wide ones of this row.
      const room = Math.min(...columns.filter((c) => c !== m).map((c) => Math.abs(c - m) / 2 - 0.1), half), o = { u0: m - Math.max(0.35, room), v0, u1: m + Math.max(0.35, room), v1, arch };
      let lost = 0, all = 0; for (let y = Math.floor(v0 / p.texel); y < v1 / p.texel; y++) for (let x = Math.max(0, Math.floor(o.u0 / p.texel)); x < Math.min(p.w, o.u1 / p.texel); x++) { all++; if (y >= 0 && y < p.h && !p.known[y * p.w + x]) lost++; }
      if (out.some((f) => f.u0 < o.u1 + 0.08 && o.u0 < f.u1 + 0.08 && f.v0 < o.v1 + 0.1 && o.v0 < f.v1 + 0.1)) continue;
      const inner = mean(o.u0, v0, o.u1, v1), left = mean(o.u0 - 0.35, v0, o.u0 - 0.08, v1), right = mean(o.u1 + 0.08, v0, o.u1 + 0.35, v1);
      // Where the photo has a hole, the row and the axis are all there is to go by.
      const beside = Math.min(...[left, right].filter((v) => v === v));
      if ((beside < 9 && inner < beside * 0.93) || (lost > all * 0.4 && row.length > 1 && m > half + 0.3 && m < p.w * p.texel - half - 0.3)) out.push(o);
    }
  }
  return raise(p, wall, out);
}

/** Upper lights often sit above a thick rail and are missed: a window goes on up while its middle is dark and the wall beside it is not. */
function raise(p: Picture, wall: ReturnType<typeof wallLight>, all: Window[]): Window[] {
  // Upper and lower lights found apart are one window.
  const list: Window[] = [];
  for (const o of [...all].sort((a, b) => a.v0 - b.v0)) {
    const under = list.find((q) => Math.abs(q.u0 + q.u1 - o.u0 - o.u1) < 0.5 && o.v0 - q.v1 < 0.45 && o.v1 - q.v0 < 3.6);
    if (under) { under.v1 = Math.max(under.v1, o.v1); under.u0 = Math.min(under.u0, o.u0); under.u1 = Math.max(under.u1, o.u1); under.arch = o.arch; } else list.push({ ...o });
  }
  const { w, h, texel } = p, up = list.map((o) => {
    const x0 = Math.floor(o.u0 / texel), x1 = Math.ceil(o.u1 / texel), inset = Math.round((x1 - x0) * 0.12), side = Math.round(0.3 / texel), most = Math.min(h - 1, (o.v1 + 1.5) / texel, (o.v0 + 3.5) / texel, ...list.filter((q) => q !== o && q.v0 > o.v1 && q.u0 < o.u1 && q.u1 > o.u0).map((q) => (q.v0 - 0.3) / texel));
    const share = (y: number, a: number, b: number) => { let n = 0, all = 0; for (let x = Math.max(0, a); x < Math.min(w, b); x++) { all++; if (p.known[y * w + x] && p.light[y * w + x] < 0.74 * readGrid(wall, x / w, y / h)) n++; } return all ? n / all : 0; };
    let last = -1, run = 0, gap = 0;
    for (let y = Math.ceil(o.v1 / texel); y < most; y++) {
      const dark = share(y, x0 + inset, x1 - inset) > 0.42 && share(y, x0 - side, x0) + share(y, x1, x1 + side) < 1.1;
      if (dark) { run++; gap = 0; last = y; } else if (++gap * texel > 0.5) break;
    }
    return run * texel > 0.28 && last > 0 ? (last + 1) * texel - o.v1 : 0;
  });
  // One floor, one height: the row decides, not the single window.
  for (const row of groups(list.map((o, i) => ({ o, i })), ({ o }) => o.v1, 0.2)) { const more = row.map(({ i }) => up[i]).filter((v) => v > 0); if (more.length * 2 < row.length || !more.length) continue; const add = median(more); for (const { o } of row) { o.v1 += add; o.arch = 0; } }
  return list;
}

/** A window whose upper corners are wall and whose upper middle is not has a round top. */
function rounded(p: Picture, wall: ReturnType<typeof wallLight>, x0: number, x1: number, y0: number, y1: number): number {
  const w = x1 - x0 + 1, h = y1 - y0 + 1, mean = (a: number, b: number) => { let sum = 0, n = 0; for (let y = Math.floor(y1 - h * 0.09); y <= y1; y++) for (let x = Math.floor(x0 + w * a); x <= x0 + w * b; x++) { sum += p.light[y * p.w + x] / readGrid(wall, x / p.w, y / p.h); n++; } return n ? sum / n : 1; };
  if (h * p.texel < 1.3 || w * p.texel < 0.7) return 0;
  const corners = Math.min(mean(0, 0.14), mean(0.86, 1)), middle = mean(0.35, 0.65);
  return corners > 0.8 && middle < corners - 0.22 ? (w * p.texel) / 2 : 0;
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

function groups<T>(list: T[], value: (t: T) => number, gap: number): T[][] {
  const out: T[][] = [];
  let last = -Infinity;
  for (const item of [...list].sort((a, b) => value(a) - value(b))) { if (value(item) - last > gap) out.push([]); out[out.length - 1].push(item); last = value(item); }
  return out;
}

/** Spreads `value` by `reach` pixels in both directions. */
export function grow(from: Uint8Array, w: number, h: number, reach: number, value: 0 | 1): Uint8Array {
  const pass = (src: Uint8Array, count: number, length: number, step: number, line: number) => {
    const out = new Uint8Array(src.length);
    for (let l = 0; l < count; l++) {
      let near = -1e9;
      for (let i = 0; i < length + reach; i++) {
        if (i < length && src[l * line + i * step] === value) near = i;
        const at = i - reach;
        if (at >= 0) out[l * line + at * step] = i - near <= reach * 2 ? value : (1 - value);
      }
    }
    return out;
  };
  return pass(pass(from, h, w, 1, w), w, h, w, 1);
}
