/** Answers "what is under the pigeon": terrain, roofs and bridge decks on a 1 m grid. */
export class HeightField {
  readonly width: number; readonly depth: number;
  readonly nx: number; readonly nz: number; readonly terrain: Float32Array;
  private readonly cols: number; private readonly rows: number;
  private readonly roofs: Float32Array; private readonly decks: Float32Array;

  constructor(width: number, depth: number, nx: number, nz: number, terrain: Float32Array) {
    this.width = width; this.depth = depth; this.nx = nx; this.nz = nz; this.terrain = terrain;
    this.cols = Math.ceil(width); this.rows = Math.ceil(depth);
    this.roofs = new Float32Array(this.cols * this.rows).fill(-Infinity);
    this.decks = new Float32Array(this.cols * this.rows).fill(-Infinity);
  }

  addBuildings(positions: Float32Array, indices: Uint32Array) { this.raster(this.roofs, positions, indices); }
  addBridges(positions: Float32Array, indices: Uint32Array) { this.raster(this.decks, positions, indices); }

  ground(x: number, z: number): number {
    const gx = clamp((x / this.width + 0.5) * (this.nx - 1), 0, this.nx - 1.001);
    const gz = clamp((z / this.depth + 0.5) * (this.nz - 1), 0, this.nz - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, at = j * this.nx + i, t = this.terrain;
    return (t[at] * (1 - u) + t[at + 1] * u) * (1 - v) + (t[at + this.nx] * (1 - u) + t[at + this.nx + 1] * u) * v;
  }

  /** Highest surface at a point. Bridges count only from above, so flying under them works. */
  surface(x: number, z: number, y = Infinity): number {
    let top = this.ground(x, z);
    const c = Math.floor(x + this.width / 2), r = Math.floor(z + this.depth / 2);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return top;
    const at = r * this.cols + c;
    top = Math.max(top, this.roofs[at]);
    if (y > this.decks[at] - 1.5) top = Math.max(top, this.decks[at]);
    return top;
  }

  /** Top of a bridge at a point, or -Infinity where there is none. */
  deck(x: number, z: number): number {
    const c = Math.floor(x + this.width / 2), r = Math.floor(z + this.depth / 2);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? -Infinity : this.decks[r * this.cols + c];
  }

  /** Heights of roofs (red) and bridges (green) as a picture, `step` metres per pixel, 255 = `max` metres. */
  picture(step: number, max: number) {
    const width = Math.floor(this.cols / step), height = Math.floor(this.rows / step), data = new Uint8Array(width * height * 2);
    const byte = (v: number) => Math.max(0, Math.min(255, Math.round((v / max) * 255)));
    for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
      const x = (c + 0.5) * step - this.width / 2, z = (r + 0.5) * step - this.depth / 2, at = (r * width + c) * 2;
      data[at] = byte(this.surface(x, z, -Infinity)); data[at + 1] = byte(Math.max(this.deck(x, z), this.deck(x + step, z), this.deck(x - step, z), this.deck(x, z + step), this.deck(x, z - step)));
    }
    return { width, height, data };
  }

  private raster(grid: Float32Array, p: Float32Array, indices: Uint32Array) {
    const ox = this.width / 2, oz = this.depth / 2;
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
      const ax = p[a] + ox, az = p[a + 2] + oz, bx = p[b] + ox, bz = p[b + 2] + oz, cx = p[c] + ox, cz = p[c + 2] + oz;
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-4) continue; // a wall: its roof edge covers it
      const c0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), c1 = Math.min(this.cols - 1, Math.floor(Math.max(ax, bx, cx)));
      const r0 = Math.max(0, Math.floor(Math.min(az, bz, cz))), r1 = Math.min(this.rows - 1, Math.floor(Math.max(az, bz, cz)));
      for (let r = r0; r <= r1; r++) for (let q = c0; q <= c1; q++) {
        const x = q + 0.5, z = r + 0.5;
        const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
        const w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (v < 0 || w < 0 || v + w > 1) continue;
        const h = p[a + 1] * (1 - v - w) + p[b + 1] * v + p[c + 1] * w, at = r * this.cols + q;
        if (h > grid[at]) grid[at] = h;
      }
    }
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
