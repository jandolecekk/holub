/**
 * What the detail pass knows about the place, as plain arrays, so it could be handed to a worker once:
 * height of the bare ground, footprints and outer walls of the simple building model, level of bridge decks.
 */
export interface SiteSource {
  width: number; depth: number;
  terrain: { nx: number; nz: number; heights: Float32Array };
  /** Triangles without index, nine numbers each. */
  buildings: ArrayLike<number>; bridges: ArrayLike<number>;
}
/** A vertical plane: nx * x + nz * z = d. */
export interface Wall { nx: number; nz: number; d: number }

const WALL_CELL = 3, NONE = -1000;

export class Site {
  readonly cols: number; readonly rows: number;
  /** 1 inside a building, 2 up to a metre around it. */
  private readonly built: Uint8Array;
  private readonly deckTop: Float32Array;
  private readonly walls = new Map<number, Wall[]>();
  private readonly from: SiteSource;

  constructor(from: SiteSource) {
    this.from = from;
    this.cols = Math.ceil(from.width); this.rows = Math.ceil(from.depth);
    const built = new Uint8Array(this.cols * this.rows), deck = new Float32Array(this.cols * this.rows).fill(NONE);
    this.raster(from.buildings, (at) => { built[at] = 1; });
    this.raster(from.bridges, (at, y) => { if (y > deck[at]) deck[at] = y; });
    this.built = Uint8Array.from(built);
    for (let r = 1; r < this.rows - 1; r++) for (let c = 1; c < this.cols - 1; c++) {
      const at = r * this.cols + c;
      if (!built[at] && (built[at - 1] || built[at + 1] || built[at - this.cols] || built[at + this.cols])) this.built[at] = 2;
    }
    this.deckTop = deck;
    this.collectWalls(from.buildings);
  }

  private at(x: number, z: number) {
    const c = Math.floor(x + this.from.width / 2), r = Math.floor(z + this.from.depth / 2);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? -1 : r * this.cols + c;
  }
  ground(x: number, z: number): number {
    const { nx, nz, heights: t } = this.from.terrain;
    const gx = Math.min(nx - 1.001, Math.max(0, (x / this.from.width + 0.5) * (nx - 1))), gz = Math.min(nz - 1.001, Math.max(0, (z / this.from.depth + 0.5) * (nz - 1)));
    const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, at = j * nx + i;
    return (t[at] * (1 - u) + t[at + 1] * u) * (1 - v) + (t[at + nx] * (1 - u) + t[at + nx + 1] * u) * v;
  }
  /** 0 open, 1 building, 2 right next to one. */
  near(x: number, z: number) { const at = this.at(x, z); return at < 0 ? 0 : this.built[at]; }
  /** Top of the simple bridge model, or -1000. */
  deck(x: number, z: number) { const at = this.at(x, z); return at < 0 ? NONE : this.deckTop[at]; }

  /** The wall of the building model that lies closest to a piece of facade and faces the same way. */
  wall(x: number, z: number, nx: number, nz: number): Wall | null {
    let best: Wall | null = null, miss = 1.6;
    for (const w of this.walls.get(this.key(x, z)) ?? []) {
      if (w.nx * nx + w.nz * nz < 0.97) continue;
      const off = Math.abs(w.nx * x + w.nz * z - w.d);
      if (off < miss) { miss = off; best = w; }
    }
    return best;
  }

  private key(x: number, z: number) { return (Math.floor(x / WALL_CELL) + 4096) * 8192 + Math.floor(z / WALL_CELL) + 4096; }

  private collectWalls(p: ArrayLike<number>) {
    for (let t = 0; t < p.length; t += 9) {
      const ux = p[t + 3] - p[t], uy = p[t + 4] - p[t + 1], uz = p[t + 5] - p[t + 2], vx = p[t + 6] - p[t], vy = p[t + 7] - p[t + 1], vz = p[t + 8] - p[t + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, flat = Math.hypot(x, z);
      if (flat < 2 || Math.abs(y) > 0.05 * flat) continue; // under one square metre, or not a wall
      const nx = x / flat, nz = z / flat, d = nx * p[t] + nz * p[t + 2];
      // Walk along the longest side seen from above and note the wall in every cell around.
      let ax = p[t], az = p[t + 2], bx = ax, bz = az, long = 0;
      for (const [i, j] of [[0, 3], [3, 6], [6, 0]]) { const l = Math.hypot(p[t + i] - p[t + j], p[t + i + 2] - p[t + j + 2]); if (l > long) { long = l; ax = p[t + i]; az = p[t + i + 2]; bx = p[t + j]; bz = p[t + j + 2]; } }
      const steps = Math.ceil(long / 1.5);
      for (let s = 0; s <= steps; s++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const key = this.key(ax + ((bx - ax) * s) / steps + a * 1.6, az + ((bz - az) * s) / steps + b * 1.6);
        let list = this.walls.get(key);
        if (!list) this.walls.set(key, list = []);
        if (!list.some((w) => w.nx * nx + w.nz * nz > 0.9995 && Math.abs(w.d - d) < 0.1)) list.push({ nx, nz, d });
      }
    }
  }

  private raster(p: ArrayLike<number>, visit: (at: number, y: number) => void) {
    const ox = this.from.width / 2, oz = this.from.depth / 2;
    for (let t = 0; t < p.length; t += 9) {
      const ax = p[t] + ox, az = p[t + 2] + oz, bx = p[t + 3] + ox, bz = p[t + 5] + oz, cx = p[t + 6] + ox, cz = p[t + 8] + oz, area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-3) continue;
      const c0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), c1 = Math.min(this.cols - 1, Math.floor(Math.max(ax, bx, cx))), r0 = Math.max(0, Math.floor(Math.min(az, bz, cz))), r1 = Math.min(this.rows - 1, Math.floor(Math.max(az, bz, cz)));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const x = c + 0.5, z = r + 0.5, v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (v >= 0 && w >= 0 && v + w <= 1) visit(r * this.cols + c, p[t + 1] * (1 - v - w) + p[t + 4] * v + p[t + 7] * w);
      }
    }
  }
}
