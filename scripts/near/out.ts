/** Collects what the builders make and writes public/data/near. */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { CUT_NONE, PAGE, VERSION, cellAt, cellName, pack, toCut, type NearIndex, type Page, type Surface } from '../../src/city/near/format.ts';
import { PLACES, type Core } from './site.ts';
import type { Out, Patch } from './types.ts';

const STEP = 0.5, GAP = 4, QUALITY = 86, BIGGEST = 5e6;
interface Item { surface: Omit<Surface, 'page'>; patch?: Patch; by: string }
interface Spot { page: number; x: number; y: number }

export class Collector implements Out {
  /** Name of the builder at work, for messages and sizes. */
  by = '';
  readonly cells = new Map<string, { column: number; row: number; items: Item[] }>();
  readonly cutAt: NearIndex['cut']; readonly cuts: Uint16Array; readonly heightsAt: NearIndex['heights']; readonly heights: Uint16Array;
  private readonly width: number; private readonly depth: number;

  constructor(site: Core) {
    const boxes = site.places.map((p) => PLACES[p].box), { width, depth } = site.info, cols = Math.ceil(width), low = (k: number) => Math.min(...boxes.map((b) => b[k])) - 10, high = (k: number) => Math.max(...boxes.map((b) => b[k])) + 10;
    this.width = width; this.depth = depth;
    this.cutAt = { x: low(0), z: low(1), step: STEP, columns: Math.ceil((high(2) - low(0)) / STEP), rows: Math.ceil((high(3) - low(1)) / STEP) };
    this.cuts = new Uint16Array(this.cutAt.columns * this.cutAt.rows * 2);
    for (let i = 0; i < this.cuts.length; i += 2) this.cuts.set(CUT_NONE, i);
    const column = Math.floor(low(0) + width / 2), row = Math.floor(low(1) + depth / 2);
    this.heightsAt = { column, row, columns: Math.ceil(high(2) + width / 2) - column, rows: Math.ceil(high(3) + depth / 2) - row };
    // Starts as the photo has it; the builders change what they rebuild.
    this.heights = new Uint16Array(this.heightsAt.columns * this.heightsAt.rows);
    for (let r = 0; r < this.heightsAt.rows; r++) for (let c = 0; c < this.heightsAt.columns; c++) this.heights[r * this.heightsAt.columns + c] = site.tops[(row + r) * cols + column + c];
  }

  add(surface: Omit<Surface, 'page'>, patch?: Patch) {
    const p = surface.position, n = p.length / 3;
    if (!surface.index.length) return;
    if (surface.normal.length !== p.length || (surface.uv && surface.uv.length !== n * 2) || (surface.tint && surface.tint.length !== n * 3) || (surface.open && surface.open.length !== n)) throw new Error(`${this.by}: lists of a ${surface.kind} surface do not match its ${n} points`);
    if (patch && !surface.uv) throw new Error(`${this.by}: a ${surface.kind} surface has a picture but no uv`);
    if (patch && (patch.w > PAGE - GAP * 2 || patch.h > PAGE - GAP * 2 || patch.rgb.length !== patch.w * patch.h * 3)) throw new Error(`${this.by}: a picture of ${patch.w} x ${patch.h} does not fit a page or its size is wrong`);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 2]); z1 = Math.max(z1, p[i + 2]); }
    if (!Number.isFinite(x0 + x1 + z0 + z1)) throw new Error(`${this.by}: a ${surface.kind} point is not a number`);
    const [column, row] = cellAt((x0 + x1) / 2, (z0 + z1) / 2), name = cellName(column, row);
    let cell = this.cells.get(name);
    if (!cell) this.cells.set(name, cell = { column, row, items: [] });
    cell.items.push({ surface, patch, by: this.by });
  }

  cut(x: number, z: number, low: number, high: number) {
    const c = Math.floor((x - this.cutAt.x) / STEP), r = Math.floor((z - this.cutAt.z) / STEP);
    if (c < 0 || r < 0 || c >= this.cutAt.columns || r >= this.cutAt.rows || !(low < high)) return;
    const i = (r * this.cutAt.columns + c) * 2;
    this.cuts[i] = Math.min(this.cuts[i], toCut(low)); this.cuts[i + 1] = Math.max(this.cuts[i + 1], toCut(high));
  }

  private readonly gates: NonNullable<NearIndex['gates']> = [];
  gate(gate: NonNullable<NearIndex['gates']>[number]) { this.gates.push(gate); }
  stand(x: number, z: number, y: number) {
    const { column, row, columns, rows } = this.heightsAt, c = Math.floor(x + this.width / 2) - column, r = Math.floor(z + this.depth / 2) - row;
    if (c >= 0 && r >= 0 && c < columns && r < rows) this.heights[r * columns + c] = Math.max(1, toCut(y)); // 0 means open water
  }

  /** Writes everything and returns the sizes. */
  async write(folder: URL) {
    await mkdir(folder, { recursive: true });
    for (const old of await readdir(folder)) if (old.endsWith('.near')) await rm(new URL(old, folder));
    const index: NearIndex = { version: VERSION, cells: [], cut: this.cutAt, heights: this.heightsAt, gates: this.gates }, sizes: { cell: string; bytes: number; pages: number; pictures: number; triangles: number; by: Record<string, number> }[] = [];
    for (const [name, { column, row, items }] of [...this.cells].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const { pages, spots } = await paint(items), by: Record<string, number> = {}; let low = Infinity, high = -Infinity, triangles = 0;
      const surfaces = items.map(({ surface, patch, by: who }): Surface => {
        for (let i = 1; i < surface.position.length; i += 3) { low = Math.min(low, surface.position[i]); high = Math.max(high, surface.position[i]); }
        triangles += surface.index.length / 3; by[who] = (by[who] ?? 0) + surface.index.length / 3;
        if (!patch) return { ...surface, uv: undefined };
        const spot = spots.get(patch)!, page = pages[spot.page], uv = surface.uv!.map((v, i) => { const t = Math.max(0, Math.min(1, v)); return i % 2 ? (spot.y + t * patch.h) / page.height : (spot.x + t * patch.w) / page.width; });
        return { ...surface, uv, page: spot.page };
      });
      const data = gzipSync(pack({ column, row, surfaces, pages }), { level: 9 }); // about half the size; the worker unzips
      if (data.length > BIGGEST) throw new Error(`Cell ${name} has ${(data.length / 1e6).toFixed(1)} MB, at most ${BIGGEST / 1e6} are allowed`);
      await writeFile(new URL(`${name}.near`, folder), data);
      index.cells.push({ column, row, bytes: data.length, low: +low.toFixed(2), high: +high.toFixed(2) });
      sizes.push({ cell: name, bytes: data.length, pages: pages.length, pictures: pages.reduce((s, p) => s + p.webp.length, 0), triangles, by });
    }
    const zip = async (file: string, data: Uint16Array) => { const packed = gzipSync(new Uint8Array(data.buffer), { level: 9 }); await writeFile(new URL(file, folder), packed); return packed.length; };
    const cut = await zip('cut.bin.gz', this.cuts), heights = await zip('heights.bin.gz', this.heights);
    await writeFile(new URL('near.json', folder), JSON.stringify(index));
    return { sizes, cut, heights };
  }
}

/** Lays the pictures of a cell side by side on pages. A picture used twice is stored once. */
async function paint(items: Item[]): Promise<{ pages: Page[]; spots: Map<Patch, Spot> }> {
  const patches = [...new Set(items.flatMap((i) => i.patch ?? []))].sort((a, b) => b.h - a.h || b.w - a.w), spots = new Map<Patch, Spot>(), shelves: { page: number; x: number; y: number; h: number }[] = [], used: number[] = [];
  for (const p of patches) {
    const w = p.w + GAP * 2, h = p.h + GAP * 2;
    // The lowest shelf that still has room and does not waste much.
    let shelf = shelves.filter((s) => s.x + w <= PAGE && h <= s.h && h > s.h * 0.6).sort((a, b) => a.h - b.h)[0];
    if (!shelf) {
      let page = used.findIndex((top) => top + h <= PAGE);
      if (page < 0) { const old = shelves.filter((s) => s.x + w <= PAGE && h <= s.h).sort((a, b) => a.h - b.h)[0]; if (old) shelf = old; else page = used.push(0) - 1; }
      if (!shelf) { shelves.push(shelf = { page, x: 0, y: used[page], h }); used[page] += h; }
    }
    spots.set(p, { page: shelf.page, x: shelf.x + GAP, y: shelf.y + GAP }); shelf.x += w;
  }
  const pages: Page[] = [];
  for (const [n, top] of used.entries()) {
    const mine = [...spots].filter(([, s]) => s.page === n), width = Math.min(PAGE, up4(Math.max(...mine.map(([p, s]) => s.x + p.w + GAP)))), height = Math.min(PAGE, up4(top)), rgb = new Uint8Array(width * height * 3).fill(110);
    // The border repeats the edge, so smaller versions of the page do not mix neighbours.
    for (const [p, s] of mine) for (let y = -GAP; y < p.h + GAP; y++) for (let x = -GAP; x < p.w + GAP; x++) { const from = (Math.max(0, Math.min(p.h - 1, y)) * p.w + Math.max(0, Math.min(p.w - 1, x))) * 3, to = ((s.y + y) * width + s.x + x) * 3; for (let k = 0; k < 3; k++) rgb[to + k] = p.rgb[from + k]; }
    pages.push({ width, height, webp: new Uint8Array(await sharp(rgb, { raw: { width, height, channels: 3 } }).webp({ quality: QUALITY, effort: 5, smartSubsample: true }).toBuffer()) });
  }
  return { pages, spots };
}
const up4 = (n: number) => (n + 3) & ~3;
