/**
 * The near city: clean surfaces rebuilt by scripts/build-near.mjs, drawn instead of the photographed mesh close to the pigeon.
 * This file is the only thing the script and the game share. No three.js here, so it runs in Node.
 *
 * Coordinates are game metres. The area is cut into square cells of CELL metres; one cell is one gzipped file, `near/<column>_<row>.near`.
 */
export const CELL = 48;
export const VERSION = 1;

/** What a surface is made of. Chooses the detail texture and how light meets it. The number is stored in the file, so new ones go to the end. */
export const KINDS = ['plaster', 'sandstone', 'darkstone', 'cobble', 'slab', 'rooftile', 'slate', 'copper', 'wood', 'metal', 'cloth', 'glass', 'leaves', 'shopglass', 'lamp'] as const;
export type Kind = (typeof KINDS)[number];

/** Triangles in world metres, as the builders make them. Every list has one entry per corner point; `index` joins them. */
export interface Surface {
  kind: Kind;
  position: Float32Array; normal: Float32Array; index: Uint32Array;
  /** Where the colour comes from: place on a page of the cell (0 to 1, v down) or none. */
  uv?: Float32Array; page?: number;
  /** Flat colour as reflectance in sRGB bytes; multiplied with the page when there is one. */
  tint?: Uint8Array;
  /** 0 to 255 per point: how much sky reaches it. 255 where nothing shades it. */
  open?: Uint8Array;
  /** Sent to the shadow map. Default true. */
  casts?: boolean;
}

/** A picture with the plain surface colour, old light taken out. PAGE x PAGE at most, WebP, no transparency. */
export interface Page { width: number; height: number; webp: Uint8Array }
export const PAGE = 1024;
/** Steps per metre for all points, about 2 mm. */
const STEPS = 512;

export interface Cell { column: number; row: number; surfaces: Surface[]; pages: Page[] }

/** One run of triangles that can be drawn with one call: same page, same shadow behaviour, leaves apart from solid. */
export interface Group { page: number; leaves: boolean; casts: boolean; start: number; count: number }

/** A cell as the game uses it: packed numbers, ready for the graphics card. */
export interface Packed {
  column: number; row: number;
  /** World = position / 65535 * size + low, per axis. */
  low: [number, number, number]; size: [number, number, number];
  position: Uint16Array<ArrayBuffer>; // 4 per point, the last is unused
  normal: Int8Array<ArrayBuffer>; // 4 per point, the last is unused
  uv: Uint16Array<ArrayBuffer>; // 2 per point
  tint: Uint8Array<ArrayBuffer>; // 4 per point: red, green, blue, openness
  kind: Uint8Array<ArrayBuffer>; // 4 per point: number of the kind, rest unused
  index: Uint32Array<ArrayBuffer>;
  groups: Group[]; pages: Page[];
}

export const cellAt = (x: number, z: number): [column: number, row: number] => [Math.floor(x / CELL), Math.floor(z / CELL)];
export const cellName = (column: number, row: number) => `${column}_${row}`;

/** Written next to the cells as near.json. */
export interface NearIndex {
  version: number;
  cells: { column: number; row: number; bytes: number; low: number; high: number }[];
  /** Where the photographed mesh gives way, see Cut. File near/cut.bin.gz. */
  cut: { x: number; z: number; step: number; columns: number; rows: number };
  /** New heights for what the pigeon stands on, same squares and code as photo/heights.bin.gz. File near/heights.bin.gz. */
  heights: { column: number; row: number; columns: number; rows: number };
  /** Passages one can fly through under a building. */
  gates?: {
    /** Middle of the passage on the ground, and how far its direction is turned from east towards south, radians. */
    x: number; z: number; angle: number;
    /** From mouth to mouth, as far as the new heights of the building reach, metres. */
    length: number;
    /** A thin slab at the point of the arch: its two sides, at most half a metre apart. One can fly up to about a metre below it. */
    top: number; bottom: number;
  }[];
}

/**
 * The photo is hidden between two heights over every spot: two Uint16 per square, `step` metres wide, low then high,
 * in centimetres above -50 m. low >= high hides nothing. What the clean surfaces do not replace (a chimney, a tree) stays.
 */
export const CUT_NONE: [number, number] = [65535, 0];
export const toCut = (y: number) => Math.max(0, Math.min(65535, Math.round((y + 50) * 100)));

export function pack(cell: Cell): Uint8Array<ArrayBuffer> {
  const order = cell.surfaces.map((s) => ({ s, page: s.page ?? -1, leaves: s.kind === 'leaves', casts: s.casts !== false })).filter(({ s }) => s.index.length)
    .sort((a, b) => a.page - b.page || +a.leaves - +b.leaves || +a.casts - +b.casts);
  const points = order.reduce((n, { s }) => n + s.position.length / 3, 0), corners = order.reduce((n, { s }) => n + s.index.length, 0);
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const { s } of order) for (let i = 0; i < s.position.length; i++) { const v = s.position[i], k = i % 3; if (!Number.isFinite(v)) throw new Error(`Cell ${cellName(cell.column, cell.row)}: a ${s.kind} point is not a number`); if (v < low[k]) low[k] = v; if (v > high[k]) high[k] = v; }
  // Every cell uses the same steps: a point on the border of two cells lands in the same place in both, and no gap shows.
  const size = low.map(() => 65535 / STEPS);
  low.forEach((v, k) => { if (!points) return; low[k] = Math.floor(v * STEPS) / STEPS; if (high[k] - low[k] > size[k]) throw new Error(`Cell ${cellName(cell.column, cell.row)} is ${(high[k] - low[k]).toFixed(1)} m ${['wide', 'high', 'deep'][k]}, at most ${Math.floor(size[k])} m fit`); });
  const position = new Uint16Array(points * 4), normal = new Int8Array(points * 4), uv = new Uint16Array(points * 2), tint = new Uint8Array(points * 4).fill(255), kind = new Uint8Array(points * 4), index = new Uint32Array(corners), groups: Group[] = [];
  let at = 0, to = 0;
  for (const { s, page, leaves, casts } of order) {
    const n = s.position.length / 3, last = groups[groups.length - 1];
    if (last && last.page === page && last.leaves === leaves && last.casts === casts) last.count += s.index.length; else groups.push({ page, leaves, casts, start: to, count: s.index.length });
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { position[(at + i) * 4 + k] = Math.round((s.position[i * 3 + k] - low[k]) * STEPS); normal[(at + i) * 4 + k] = Math.round(s.normal[i * 3 + k] * 127); if (s.tint) tint[(at + i) * 4 + k] = s.tint[i * 3 + k]; }
      if (s.uv) for (let k = 0; k < 2; k++) uv[(at + i) * 2 + k] = Math.round(Math.max(0, Math.min(1, s.uv[i * 2 + k])) * 65535);
      if (s.open) tint[(at + i) * 4 + 3] = s.open[i];
      kind[(at + i) * 4] = KINDS.indexOf(s.kind);
    }
    for (const i of s.index) { if (i >= n) throw new Error(`Cell ${cellName(cell.column, cell.row)}: a ${s.kind} surface points past its end`); index[to++] = at + i; }
    at += n;
  }
  const head = new TextEncoder().encode(JSON.stringify({ version: VERSION, column: cell.column, row: cell.row, low: points ? low : [0, 0, 0], size, points, corners, groups, pages: cell.pages.map((p) => ({ width: p.width, height: p.height, bytes: p.webp.length })) }));
  const parts: Uint8Array[] = [...[position, normal, uv, tint, kind, index].map((a) => new Uint8Array(a.buffer)), ...cell.pages.map((p) => p.webp)];
  const start = align(4 + head.length), out = new Uint8Array(parts.reduce((n, p) => align(n + p.length), start));
  new DataView(out.buffer).setUint32(0, head.length, true); out.set(head, 4);
  let offset = start;
  for (const p of parts) { out.set(p, offset); offset = align(offset + p.length); }
  return out;
}

export function unpack(data: ArrayBuffer): Packed {
  const length = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
  if (head.version !== VERSION) throw new Error(`Near city: file version ${head.version}, the game reads ${VERSION}`);
  let offset = align(4 + length);
  const take = <T>(make: new (buffer: ArrayBuffer, offset: number, length: number) => T, count: number, bytes: number) => { const part = new make(data, offset, count); offset = align(offset + count * bytes); return part; };
  const n: number = head.points;
  return {
    column: head.column, row: head.row, low: head.low, size: head.size, groups: head.groups,
    position: take(Uint16Array<ArrayBuffer>, n * 4, 2), normal: take(Int8Array<ArrayBuffer>, n * 4, 1), uv: take(Uint16Array<ArrayBuffer>, n * 2, 2),
    tint: take(Uint8Array<ArrayBuffer>, n * 4, 1), kind: take(Uint8Array<ArrayBuffer>, n * 4, 1), index: take(Uint32Array<ArrayBuffer>, head.corners, 4),
    pages: head.pages.map((p: { width: number; height: number; bytes: number }) => ({ width: p.width, height: p.height, webp: take(Uint8Array<ArrayBuffer>, p.bytes, 1) })),
  };
}

const align = (n: number) => (n + 3) & ~3;
