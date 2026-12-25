import * as THREE from 'three';

/** Answers "what is under the pigeon": terrain, roofs and bridge decks on a 1 m grid. */
export class HeightField {
  readonly width: number; readonly depth: number;
  readonly nx: number; readonly nz: number; readonly terrain: Float32Array;
  private readonly cols: number; private readonly rows: number;
  private readonly roofs: Float32Array; private readonly decks: Float32Array;
  /** Height of the roadway. Whoever is below it flies under the bridge. */
  private under: Float32Array;
  private vaults: Float32Array | null = null; private model = new Uint8Array(0);

  constructor(width: number, depth: number, nx: number, nz: number, terrain: Float32Array) {
    this.width = width; this.depth = depth; this.nx = nx; this.nz = nz; this.terrain = terrain;
    this.cols = Math.ceil(width); this.rows = Math.ceil(depth);
    this.roofs = new Float32Array(this.cols * this.rows).fill(-Infinity);
    this.decks = new Float32Array(this.cols * this.rows).fill(-Infinity);
    this.under = this.decks;
  }

  addBuildings(positions: Float32Array, indices: Uint32Array) { this.raster(this.roofs, positions, indices); }
  addBridges(positions: Float32Array, indices: Uint32Array) {
    this.raster(this.decks, positions, indices);
    // The lowest surface over a spot: the vault of an arch, or the foot of a pier.
    const upsideDown = positions.map((v, i) => (i % 3 === 1 ? -v : v)), low = new Float32Array(this.cols * this.rows).fill(-Infinity);
    this.raster(low, upsideDown, indices);
    // Bridges cover little of the map, so everything below looks only at their squares.
    const { cols, rows, decks } = this, vaults = new Float32Array(low.length).fill(-Infinity), squares: number[] = [], model = new Uint8Array(low.length);
    for (let i = 0; i < low.length; i++) if (low[i] > -Infinity || decks[i] > -Infinity) squares.push(i);
    const bed = (i: number) => this.ground((i % cols) + 0.5 - this.width / 2, Math.floor(i / cols) + 0.5 - this.depth / 2);
    for (const i of squares) {
      if (decks[i] > -Infinity) model[i] = 1;
      // Only where there is a real thickness of bridge above, and room below: piers have a top but no modelled floor.
      if (low[i] > -Infinity && decks[i] + low[i] > 0.8 && -low[i] > bed(i) + 1.2) vaults[i] = -low[i];
    }
    // The model's cornice and parapet have no floor below; the arch goes on under them.
    for (let n = 0; n < 3; n++) {
      const known = vaults.slice();
      for (const i of squares) if (i >= cols && i < cols * (rows - 1) && known[i] === -Infinity && decks[i] > -Infinity)
        for (const k of [i - 1, i + 1, i - cols, i + cols]) if (known[k] > -Infinity && known[k] > bed(k) + 4) vaults[i] = Math.max(vaults[i], known[k]);
    }
    this.vaults = vaults; this.model = model;
  }

  /**
   * Takes over the heights measured on the photographed mesh, so the pigeon stands on what it sees: roofs, trees,
   * statues, boats. Centimetres above -50 m, 0 is open water. Call after addBridges.
   */
  setPhoto(grid: Uint16Array) {
    // The photographed bridge is a little wider than the modelled one.
    const { cols, rows } = this, under = new Float32Array(this.decks), REACH = 3;
    for (let r = REACH; r < rows - REACH; r++) for (let c = REACH; c < cols - REACH; c++) {
      const at = r * cols + c, deck = this.decks[at];
      if (deck > -Infinity) for (let v = -REACH; v <= REACH; v++) for (let u = -REACH; u <= REACH; u++) { const to = at + v * cols + u; if (deck > under[to]) under[to] = deck; }
    }
    this.under = under;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const at = r * cols + c, height = grid[at] ? grid[at] / 100 - 50 : -Infinity;
      const bridge = under[at] > this.ground(c + 0.5 - this.width / 2, r + 0.5 - this.depth / 2) + 1.5;
      // Where the photographed deck dips below the modelled one, the lower one is the floor. Otherwise a landing pigeon falls through.
      if (bridge && height > -Infinity && height < under[at]) under[at] = height;
      this.decks[at] = bridge ? height : -Infinity; this.roofs[at] = bridge ? -Infinity : height;
    }
  }

  /** White where the river is open, black where land, a boat or a pier stands in it. */
  openWater(): THREE.Texture {
    const data = new Uint8Array(this.cols * this.rows);
    for (let i = 0; i < data.length; i++) data[i] = this.roofs[i] === -Infinity && this.decks[i] === -Infinity ? 255 : 0;
    const texture = new THREE.DataTexture(data, this.cols, this.rows, THREE.RedFormat);
    texture.unpackAlignment = 1; texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
    return texture;
  }

  /** Height of the vault over a spot where a bridge can be passed under, otherwise -Infinity. */
  vault(x: number, z: number): number {
    const at = this.cell(x, z);
    return at < 0 || !this.vaults ? -Infinity : this.vaults[at];
  }

  /**
   * Up to which height the photographed mesh has to go: it closes the arches of bridges with a dark crust.
   * Reaches a little past the bridge, because the crust bulges out.
   */
  arches(): THREE.Texture {
    const { cols, rows, vaults, model } = this, none = -4, REACH = 7; // below any water, so blending with a neighbour still gives a clean edge
    const half = THREE.DataUtils.toHalfFloat, data = new Uint16Array(cols * rows).fill(half(none));
    if (vaults) {
      const cut = new Float32Array(cols * rows).fill(none), known = new Uint8Array(cols * rows), used: number[] = [];
      let edge: number[] = [];
      for (let i = 0; i < cut.length; i++) { if (vaults[i] > -Infinity) { cut[i] = vaults[i] - 0.3; used.push(i); } if (model[i]) { known[i] = 1; edge.push(i); } }
      // Grows outwards square by square from the last ones reached.
      for (let n = 0; n < REACH; n++) {
        const next = new Set<number>();
        for (const k of edge) for (const i of [k - 1, k + 1, k - cols, k + cols]) if (i >= cols && i < cols * (rows - 1) && !known[i]) { cut[i] = Math.max(cut[i], cut[k]); next.add(i); }
        edge = [...next];
        for (const i of edge) { known[i] = 1; used.push(i); }
      }
      for (const i of used) data[i] = half(cut[i]);
    }
    const texture = new THREE.DataTexture(data, cols, rows, THREE.RedFormat, THREE.HalfFloatType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
    return texture;
  }

  private cell(x: number, z: number): number {
    const c = Math.floor(x + this.width / 2), r = Math.floor(z + this.depth / 2);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? -1 : r * this.cols + c;
  }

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
    if (y > this.under[at] - 1.5) top = Math.max(top, this.decks[at]);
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
