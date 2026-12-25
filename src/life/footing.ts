/** Where one can stand: dry, outside buildings, on level ground or a bridge deck. Pure logic. */
import type { Point } from '../city/load.ts';

export interface Heights { width: number; depth: number; ground(x: number, z: number): number; surface(x: number, z: number, y?: number): number }

/** Anything lower than this over the ground is uneven paving, anything higher is in the way: walls, parked cars, trees. */
const CURB = 0.6;
const WATER = 1, TAKEN = 2, TRACK = 4;

export class Footing {
  private readonly heights: Heights;
  private readonly cols: number; private readonly rows: number; private readonly cells: Uint8Array;

  constructor(heights: Heights, water: { outer: Point[][]; inner: Point[][] }) {
    this.heights = heights;
    this.cols = Math.ceil(heights.width); this.rows = Math.ceil(heights.depth);
    this.cells = new Uint8Array(this.cols * this.rows);
    for (const ring of water.outer) this.fill(ring, (v) => v | WATER);
    for (const ring of water.inner) this.fill(ring, (v) => v & ~WATER);
  }

  private index(x: number, z: number) {
    const c = Math.floor(x + this.heights.width / 2), r = Math.floor(z + this.heights.depth / 2);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? -1 : r * this.cols + c;
  }

  private fill(ring: Point[], change: (value: number) => number) {
    const ox = this.heights.width / 2, oz = this.heights.depth / 2;
    // Each edge is walked once and leaves its crossing in every row it passes.
    const crossings = new Map<number, number[]>();
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[j], first = Math.max(0, Math.floor(Math.min(az, bz) + oz - 1)), last = Math.min(this.rows - 1, Math.ceil(Math.max(az, bz) + oz));
      for (let r = first; r <= last; r++) {
        const z = r + 0.5 - oz;
        if (az > z === bz > z) continue;
        const row = crossings.get(r), x = ax + ((z - az) / (bz - az)) * (bx - ax);
        if (row) row.push(x); else crossings.set(r, [x]);
      }
    }
    for (const [r, cuts] of crossings) {
      cuts.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const from = Math.max(0, Math.ceil(cuts[k] + ox - 0.5)), to = Math.min(this.cols - 1, Math.floor(cuts[k + 1] + ox - 0.5));
        for (let c = from; c <= to; c++) this.cells[r * this.cols + c] = change(this.cells[r * this.cols + c]);
      }
    }
  }

  private mark(x: number, z: number, radius: number, bit: number) {
    for (let dz = -Math.ceil(radius); dz <= radius; dz++) for (let dx = -Math.ceil(radius); dx <= radius; dx++) {
      if (dx * dx + dz * dz > radius * radius) continue;
      const at = this.index(x + dx, z + dz);
      if (at >= 0) this.cells[at] |= bit;
    }
  }
  /** Reserves a place so nothing else is put there and nobody walks through. */
  take(x: number, z: number, radius: number) { this.mark(x, z, radius, TAKEN); }
  /** Keeps a strip free for trams. */
  track(path: Point[], radius: number) { along(path, 1, (x, z) => this.mark(x, z, radius, TRACK)); }

  water(x: number, z: number): boolean { const at = this.index(x, z); return at >= 0 && (this.cells[at] & WATER) !== 0; }

  /** Bridge deck if there is one, otherwise the terrain. Ignores roofs. */
  floor(x: number, z: number): number {
    const below = this.heights.surface(x, z, -Infinity), top = this.heights.surface(x, z), ground = this.heights.ground(x, z);
    return top > below + 0.01 ? top : below - ground > CURB ? ground : below;
  }
  building(x: number, z: number): boolean {
    const below = this.heights.surface(x, z, -Infinity);
    return below - this.heights.ground(x, z) > CURB && this.heights.surface(x, z) <= below + 0.01;
  }
  /** The bare terrain, under bridges too. */
  shore(x: number, z: number): number { return this.heights.ground(x, z); }
  /** Over water or land, on a bridge. */
  deck(x: number, z: number): boolean { return this.heights.surface(x, z) > this.heights.surface(x, z, -Infinity) + 0.01; }

  private dry(x: number, z: number, y: number): boolean {
    const at = this.index(x, z);
    if (at < 0 || this.building(x, z)) return false;
    if ((this.cells[at] & WATER) && !this.deck(x, z)) return false;
    return Math.abs(this.floor(x, z) - y) < 0.6;
  }
  /** Room for a person: this spot and a step around it. The height limit keeps people off parapets. */
  open(x: number, z: number, margin = 0.8): boolean {
    const at = this.index(x, z);
    if (at < 0 || (this.cells[at] & (TAKEN | TRACK))) return false;
    const y = this.floor(x, z);
    return this.dry(x, z, y) && this.dry(x + margin, z, y) && this.dry(x - margin, z, y) && this.dry(x, z + margin, y) && this.dry(x, z - margin, y);
  }
  /** Room for a rectangle, for cars and tables. */
  openBox(x: number, z: number, yaw: number, halfWidth: number, halfLength: number): boolean {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    for (const u of [-1, 0, 1]) for (const v of [-1, -0.5, 0, 0.5, 1]) {
      const a = u * halfWidth, b = v * halfLength;
      if (!this.open(x + a * cos - b * sin, z + a * sin + b * cos, 0.2)) return false;
    }
    return true;
  }
}

/** Visits points along a line, about `step` metres apart. */
export function along(path: Point[], step: number, visit: (x: number, z: number, distance: number) => void) {
  let distance = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i], length = Math.hypot(bx - ax, bz - az), count = Math.max(1, Math.ceil(length / step));
    for (let k = i === 1 ? 0 : 1; k <= count; k++) visit(ax + ((bx - ax) * k) / count, az + ((bz - az) * k) / count, distance + (length * k) / count);
    distance += length;
  }
}

export function insideRing(x: number, z: number, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
  }
  return inside;
}
