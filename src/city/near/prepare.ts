/** Turns a cell file into what the graphics card takes. Runs in the worker; no three.js, so it also runs in tests. */
import { packBc1 } from '../photo/picture.ts';
import { packTrue } from './blocks.ts';
import { KINDS, type Packed } from './format.ts';

/** One size of a picture. The first is the picture itself. */
export interface Level { width: number; height: number; data: Uint8Array<ArrayBuffer> }
/** Triangles drawn with one call, with a ball around them in world metres. */
export interface Part { page: number; leaves: boolean; casts: boolean; index: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>; centre: [number, number, number]; radius: number }
export interface Prepared {
  column: number; row: number; low: [number, number, number]; size: [number, number, number];
  /** From where to where its surfaces really go, world metres: lowest and highest x, lowest and highest z. `size` is only the scale of the numbers. */
  reach: [number, number, number, number];
  position: Uint16Array<ArrayBuffer>; normal: Int8Array<ArrayBuffer>; uv: Uint16Array<ArrayBuffer>; tint: Uint8Array<ArrayBuffer>;
  /** Number of the kind, column and row in the map of shown cells, and a number of the window pane or leaf corner. */
  kind: Uint8Array<ArrayBuffer>;
  parts: Part[]; pages: Level[][];
  /** The pictures are BC1 blocks, an eighth of the size, and not plain bytes. */
  packed: boolean;
  /** Where the time went, milliseconds. Only for measuring. */
  times: Times;
}
export interface Times { unzip: number; bitmap: number; read: number; shape: number; shrink: number; pack: number }

function reachOf(p: Packed): Prepared['reach'] {
  const least = [65535, 65535], most = [0, 0], AXES = [0, 2];
  for (let i = 0; i < p.position.length; i += 4) for (let n = 0; n < 2; n++) { const v = p.position[i + AXES[n]]; if (v < least[n]) least[n] = v; if (v > most[n]) most[n] = v; }
  const metres = (v: number, n: number) => p.low[AXES[n]] + (v / 65535) * p.size[AXES[n]];
  return [metres(least[0], 0), metres(most[0], 0), metres(least[1], 1), metres(most[1], 1)];
}

/** Smaller sizes than this mix neighbours on the page: the builder leaves only a few dots between them. */
const LEVELS = 6;
/** Panes at most this far apart belong together, metres: between the bars of a window, and between the windows of a shop. */
const BAR = 0.35, SHOP = 1.5;
/** Leaves that are not a card of four points and two triangles. */
export const NO_CARD = 255;

const GLASS = KINDS.indexOf('glass'), LEAVES = KINDS.indexOf('leaves'), SHOPGLASS = KINDS.indexOf('shopglass'), PAVING = [KINDS.indexOf('cobble'), KINDS.indexOf('slab')];

/** `column` and `row` are the first ones of the map of shown cells. Without `careful` the pictures are packed the quick way, and paving may get a slight tint. */
export function prepare(p: Packed, pages: Level[], column: number, row: number, packed = false, careful = true): Prepared {
  // Copies, because all lists of the file share one block of memory with the packed pictures.
  const times: Times = { unzip: 0, bitmap: 0, read: 0, shape: 0, shrink: 0, pack: 0 }, begun = performance.now();
  const position = p.position.slice(), kind = p.kind.slice(), uv = p.uv.slice(), points = kind.length / 4;
  for (let i = 0; i < points; i++) { kind[i * 4 + 1] = p.column - column; kind[i * 4 + 2] = p.row - row; }
  number(p, kind, uv);
  const parts = p.groups.map(({ page, leaves, casts, start, count }): Part => {
    const from = p.index.subarray(start, start + count), index = points > 65535 ? from.slice() : Uint16Array.from(from);
    return { page, leaves, casts, index, ...ball(p, from) };
  });
  const reach = reachOf(p);
  times.shape = performance.now() - begun;
  const sizes = pages.map((page, n) => {
    const from = performance.now(), levels = shrink(page), shrunk = performance.now();
    times.shrink += shrunk - from;
    if (!packed) return levels;
    const paved = careful ? pavedBlocks(p, n, page) : null, all = levels.map((level, i) => blocks(level, paved && coarser(paved, i, level)));
    times.pack += performance.now() - shrunk;
    return all;
  });
  return { column: p.column, row: p.row, low: p.low, size: p.size, reach, position, normal: p.normal.slice(), uv, tint: p.tint.slice(), kind, parts, packed, pages: sizes, times };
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

interface Grid { across: number; down: number; data: Uint8Array }

/** The 4 x 4 blocks of a page that paving takes its colour from, with one block around them. Only there a wrong tint is seen: dark, even and near the eye. */
function pavedBlocks(p: Packed, page: number, { width, height }: Level): Grid {
  const across = (width + 3) >> 2, down = (height + 3) >> 2, data = new Uint8Array(across * down), x = [0, 0, 0], y = [0, 0, 0];
  for (const g of p.groups) if (g.page === page && !g.leaves) for (let t = g.start; t < g.start + g.count; t += 3) {
    if (!PAVING.includes(p.kind[p.index[t] * 4])) continue;
    for (let k = 0; k < 3; k++) { const i = p.index[t + k] * 2; x[k] = ((p.uv[i] / 65535) * width) / 4; y[k] = ((p.uv[i + 1] / 65535) * height) / 4; }
    const c0 = Math.max(0, Math.floor(Math.min(x[0], x[1], x[2])) - 1), c1 = Math.min(across - 1, Math.floor(Math.max(x[0], x[1], x[2])) + 1), r0 = Math.max(0, Math.floor(Math.min(y[0], y[1], y[2])) - 1), r1 = Math.min(down - 1, Math.floor(Math.max(y[0], y[1], y[2])) + 1);
    // Paving comes in small triangles, so their boxes are close enough.
    for (let r = r0; r <= r1; r++) data.fill(1, r * across + c0, r * across + c1 + 1);
  }
  return { across, down, data };
}
/** The same for a smaller size of the page, `steps` halvings down. */
function coarser({ across, down, data }: Grid, steps: number, { width, height }: Level): Uint8Array {
  if (!steps) return data;
  const w = (width + 3) >> 2, h = (height + 3) >> 2, out = new Uint8Array(w * h);
  for (let r = 0; r < down; r++) for (let c = 0; c < across; c++) if (data[r * across + c]) out[Math.min(h - 1, r >> steps) * w + Math.min(w - 1, c >> steps)] = 1;
  return out;
}

/** Gives every window and every shop one number, so it is lit or dark as a whole, and every leaf card its corners. */
function number(p: Packed, kind: Uint8Array, uv: Uint16Array) {
  const points = kind.length / 4, up = new Int32Array(points).fill(-1), corners = new Uint8Array(points), index = p.index;
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const pane = (i: number) => kind[i * 4] === GLASS || kind[i * 4] === SHOPGLASS, wanted = (i: number) => pane(i) || kind[i * 4] === LEAVES;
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
  const windows: Pane[] = [], shops: Pane[] = [];
  for (const list of pieces.values()) {
    const low = [0, 1, 2].map((k) => list.reduce((v, i) => Math.min(v, at(i, k)), Infinity));
    if (pane(list[0])) { (kind[list[0] * 4] === GLASS ? windows : shops).push({ list, low, high: [0, 1, 2].map((k) => list.reduce((v, i) => Math.max(v, at(i, k)), -Infinity)), home: 0 }); continue; }
    // Two triangles that share a side: the shared points have two corners each and lie opposite each other.
    const shared = list.filter((i) => corners[i] === 2), single = list.filter((i) => corners[i] === 1), spray = scatter(low) & 3;
    if (list.length === 4 && shared.length === 2 && single.length === 2) [shared[0], single[0], shared[1], single[1]].forEach((i, corner) => { kind[i * 4 + 3] = spray * 4 + corner; });
    else for (const i of list) kind[i * 4 + 3] = NO_CARD;
  }
  for (const [panes, gap] of [[windows, BAR], [shops, SHOP]] as const) for (const { list, lot } of together(panes, gap)) for (const i of list) kind[i * 4 + 3] = lot;
  // A shop window has no picture, so its place on the page is free to say how high a point is in its shop.
  const plain = new Set<number>();
  if (shops.length) for (const g of p.groups) if (g.page < 0) for (let t = g.start; t < g.start + g.count; t++) if (kind[index[t] * 4] === SHOPGLASS) plain.add(index[t]);
  for (const { list, low, high } of shops) for (const i of list) if (plain.has(i)) uv[i * 2 + 1] = Math.round(((at(i, 1) - low[1]) / Math.max(0.01, high[1] - low[1])) * 65535);
}

interface Pane { list: number[]; low: number[]; high: number[]; home: number }
/** Joins panes at most `gap` apart, gives each the box of all and one number from 0 to 255. */
function together(panes: Pane[], gap: number): (Pane & { lot: number })[] {
  panes.sort((a, b) => a.low[0] - b.low[0]);
  panes.forEach((pane, i) => { pane.home = i; });
  const home = (i: number): number => { while (panes[i].home !== i) i = panes[i].home = panes[panes[i].home].home; return i; };
  let reach = 0; // widest pane so far: nothing further left than that can touch
  for (let i = 0; i < panes.length; i++) {
    const a = panes[i];
    for (let j = i - 1; j >= 0 && a.low[0] - panes[j].low[0] <= reach + gap; j--) { const b = panes[j]; if ([0, 1, 2].every((k) => a.low[k] <= b.high[k] + gap && b.low[k] <= a.high[k] + gap)) panes[home(i)].home = home(j); }
    reach = Math.max(reach, a.high[0] - a.low[0]);
  }
  const boxes = panes.map(({ low, high }) => ({ low: [...low], high: [...high] }));
  panes.forEach((pane, i) => { const all = boxes[home(i)]; for (let k = 0; k < 3; k++) { all.low[k] = Math.min(all.low[k], pane.low[k]); all.high[k] = Math.max(all.high[k], pane.high[k]); } });
  const lots = panes.map((_, i) => (home(i) === i ? scatter(boxes[i].low) & 255 : 0));
  return panes.map((pane, i) => { const h = home(i); pane.low = boxes[h].low; pane.high = boxes[h].high; return Object.assign(pane, { lot: lots[h] }); });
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
    for (let y = 0; y < height; y++) halveRow(from, y * 2 * w * 4, w * 4, data, y * width * 4, width);
    levels.push({ width, height, data });
  }
  return levels;
}

/**
 * One row of the smaller size out of two. A function of its own, called hundreds of times per page: the browser speeds up functions by
 * how often they are called, while a single long loop is translated in the middle, left and translated again.
 */
function halveRow(from: Uint8Array, at: number, line: number, to: Uint8Array, out: number, width: number) {
  for (let x = 0; x < width; x++) {
    const a = at + x * 8, b = a + line, o = out + x * 4;
    to[o] = BYTES[((LINEAR[from[a]] + LINEAR[from[a + 4]] + LINEAR[from[b]] + LINEAR[from[b + 4]]) * STEPS * 0.25 + 0.5) | 0];
    to[o + 1] = BYTES[((LINEAR[from[a + 1]] + LINEAR[from[a + 5]] + LINEAR[from[b + 1]] + LINEAR[from[b + 5]]) * STEPS * 0.25 + 0.5) | 0];
    to[o + 2] = BYTES[((LINEAR[from[a + 2]] + LINEAR[from[a + 6]] + LINEAR[from[b + 2]] + LINEAR[from[b + 6]]) * STEPS * 0.25 + 0.5) | 0];
    to[o + 3] = 255;
  }
}

/** Blocks are 4 x 4 dots; where a small size ends inside one, its last dots are repeated. */
function blocks({ width, height, data }: Level, only: Uint8Array | null): Level {
  const w = (width + 3) & ~3, h = (height + 3) & ~3;
  let whole = data;
  if (w !== width || h !== height) {
    whole = new Uint8Array(w * h * 4);
    const from = new Uint32Array(data.buffer, data.byteOffset, width * height), to = new Uint32Array(whole.buffer);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) to[y * w + x] = from[Math.min(y, height - 1) * width + Math.min(x, width - 1)];
  }
  return { width, height, data: only ? packTrue(whole, w, h, only) : packBc1(whole, w, h) };
}

/** A detail file holds four grey pictures below each other; the graphics card wants them as the four channels of one. */
export function braid(sheet: Uint8Array | Uint8ClampedArray, side: number, out: Uint8Array, offset: number) {
  const n = side * side;
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) out[offset + i * 4 + k] = sheet[(k * n + i) * 4];
}
