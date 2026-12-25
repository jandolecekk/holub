/** Turns a cell file into what the graphics card takes. Runs in the worker; no three.js, so it also runs in tests. */
import { KINDS, type Packed } from './format.ts';

/** One size of a picture. The first is the picture itself. */
export interface Level { width: number; height: number; data: Uint8Array<ArrayBuffer> }
/** Triangles drawn with one call, with a ball around them in world metres. */
export interface Part { page: number; leaves: boolean; casts: boolean; index: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>; centre: [number, number, number]; radius: number }
export interface Prepared {
  column: number; row: number; low: [number, number, number]; size: [number, number, number];
  position: Uint16Array<ArrayBuffer>; normal: Int8Array<ArrayBuffer>; uv: Uint16Array<ArrayBuffer>; tint: Uint8Array<ArrayBuffer>;
  /** Number of the kind, column and row in the map of shown cells, and a number of the window pane or leaf corner. */
  kind: Uint8Array<ArrayBuffer>;
  parts: Part[]; pages: Level[][];
}

/** Smaller sizes than this mix neighbours on the page: the builder leaves only a few dots between them. */
const LEVELS = 6;
/** Parts of a window that are at most this far apart belong together: panes between glazing bars, metres. */
const BAR = 0.35;
/** Leaves that are not a card of four points and two triangles. */
export const NO_CARD = 255;

const GLASS = KINDS.indexOf('glass'), LEAVES = KINDS.indexOf('leaves');

/** `column` and `row` are the first ones of the map of shown cells. */
export function prepare(p: Packed, pages: Level[], column: number, row: number): Prepared {
  // Copies, because all lists of the file share one block of memory with the packed pictures.
  const position = p.position.slice(), kind = p.kind.slice(), points = kind.length / 4;
  for (let i = 0; i < points; i++) { kind[i * 4 + 1] = p.column - column; kind[i * 4 + 2] = p.row - row; }
  number(p, kind);
  const parts = p.groups.map(({ page, leaves, casts, start, count }): Part => {
    const from = p.index.subarray(start, start + count), index = points > 65535 ? from.slice() : Uint16Array.from(from);
    return { page, leaves, casts, index, ...ball(p, from) };
  });
  return { column: p.column, row: p.row, low: p.low, size: p.size, position, normal: p.normal.slice(), uv: p.uv.slice(), tint: p.tint.slice(), kind, parts, pages: pages.map(shrink) };
}

/** Middle of the box and the way to its farthest point. */
function ball(p: Packed, index: Uint32Array): Pick<Part, 'centre' | 'radius'> {
  const low = [65535, 65535, 65535], high = [0, 0, 0];
  for (const i of index) for (let k = 0; k < 3; k++) { const v = p.position[i * 4 + k]; if (v < low[k]) low[k] = v; if (v > high[k]) high[k] = v; }
  const centre = low.map((v, k) => (v + high[k]) / 2);
  let most = 0;
  for (const i of index) { let away = 0; for (let k = 0; k < 3; k++) away += (((p.position[i * 4 + k] - centre[k]) / 65535) * p.size[k]) ** 2; if (away > most) most = away; }
  return { centre: centre.map((v, k) => (v / 65535) * p.size[k] + p.low[k]) as [number, number, number], radius: Math.sqrt(most) };
}

/** Gives every window one number, so it is lit or dark as a whole, and every leaf card its corners. */
function number(p: Packed, kind: Uint8Array) {
  const points = kind.length / 4, up = new Int32Array(points).fill(-1), corners = new Uint8Array(points), index = p.index;
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const wanted = (i: number) => kind[i * 4] === GLASS || kind[i * 4] === LEAVES;
  for (let t = 0; t < index.length; t += 3) {
    if (!wanted(index[t])) continue;
    for (let k = 0; k < 3; k++) { const i = index[t + k]; if (up[i] < 0) up[i] = i; }
    const a = root(index[t]);
    for (let k = 1; k < 3; k++) up[root(index[t + k])] = a;
    corners[index[t]]++; corners[index[t + 1]]++; corners[index[t + 2]]++;
  }
  const pieces = new Map<number, number[]>();
  for (let i = 0; i < points; i++) if (up[i] >= 0) { const r = root(i), list = pieces.get(r); if (list) list.push(i); else pieces.set(r, [i]); }
  const at = (i: number, k: number) => (p.position[i * 4 + k] / 65535) * p.size[k] + p.low[k];
  const panes: { list: number[]; low: number[]; high: number[]; home: number }[] = [];
  for (const list of pieces.values()) {
    const low = [0, 1, 2].map((k) => list.reduce((v, i) => Math.min(v, at(i, k)), Infinity));
    if (kind[list[0] * 4] === GLASS) { panes.push({ list, low, high: [0, 1, 2].map((k) => list.reduce((v, i) => Math.max(v, at(i, k)), -Infinity)), home: panes.length }); continue; }
    // Two triangles that share a side: the shared points have two corners each and lie opposite each other.
    const shared = list.filter((i) => corners[i] === 2), single = list.filter((i) => corners[i] === 1), spray = scatter(low) & 3;
    if (list.length === 4 && shared.length === 2 && single.length === 2) [shared[0], single[0], shared[1], single[1]].forEach((i, corner) => { kind[i * 4 + 3] = spray * 4 + corner; });
    else for (const i of list) kind[i * 4 + 3] = NO_CARD;
  }
  panes.sort((a, b) => a.low[0] - b.low[0]);
  panes.forEach((pane, i) => { pane.home = i; });
  const home = (i: number): number => { while (panes[i].home !== i) i = panes[i].home = panes[panes[i].home].home; return i; };
  let reach = 0; // widest pane so far: nothing further left than that can touch
  for (let i = 0; i < panes.length; i++) {
    const a = panes[i];
    for (let j = i - 1; j >= 0 && a.low[0] - panes[j].low[0] <= reach + BAR; j--) { const b = panes[j]; if ([0, 1, 2].every((k) => a.low[k] <= b.high[k] + BAR && b.low[k] <= a.high[k] + BAR)) panes[home(i)].home = home(j); }
    reach = Math.max(reach, a.high[0] - a.low[0]);
  }
  panes.forEach((pane, i) => { const lot = scatter(panes[home(i)].low) & 255; for (const q of pane.list) kind[q * 4 + 3] = lot; });
}

/** Always the same number for the same place. */
function scatter(at: number[]): number {
  let h = 2166136261;
  for (const v of at) { h = Math.imul(h ^ Math.round(v * 10), 16777619); h ^= h >>> 13; }
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const STEPS = 8191, BYTES = Uint8Array.from({ length: STEPS + 1 }, (_, i) => { const v = i / STEPS; return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255); });

/**
 * Smaller sizes for the distance, made here and not on the graphics card: there the average would be taken from sRGB bytes, because
 * the picture is uploaded as plain numbers, and turn out too dark; here it costs the flight nothing.
 */
export function shrink(page: Level): Level[] {
  const levels = [page];
  while (levels.length < LEVELS) {
    const { width: w, height: h, data: from } = levels[levels.length - 1], width = w >> 1, height = h >> 1;
    if (!width || !height) break;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0, to = 0; y < height; y++) for (let x = 0; x < width; x++, to += 4) {
      const a = (y * 2 * w + x * 2) * 4, b = a + w * 4;
      for (let k = 0; k < 3; k++) data[to + k] = BYTES[((LINEAR[from[a + k]] + LINEAR[from[a + 4 + k]] + LINEAR[from[b + k]] + LINEAR[from[b + 4 + k]]) * STEPS * 0.25 + 0.5) | 0];
      data[to + 3] = 255;
    }
    levels.push({ width, height, data });
  }
  return levels;
}

/** A detail file holds four grey pictures below each other; the graphics card wants them as the four channels of one. */
export function braid(sheet: Uint8Array | Uint8ClampedArray, side: number, out: Uint8Array, offset: number) {
  const n = side * side;
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) out[offset + i * 4 + k] = sheet[(k * n + i) * 4];
}
