import { contactAt, type Contact, type Segment } from './ballistics.ts';

const CELL = 4;

/** Exact hits on roofs, walls and bridges. The height field is too coarse for a splat on a sloping roof. */
export class CityTrace {
  private readonly width: number; private readonly depth: number;
  private readonly cols: number; private readonly rows: number;
  private readonly start: Uint32Array; private readonly list: Uint32Array; private readonly top: Float32Array;
  private readonly corners: Float32Array;
  private readonly ground: (x: number, z: number) => number;
  private readonly water: (x: number, z: number) => boolean;

  /** `meshes` hold nine numbers per triangle. */
  constructor(width: number, depth: number, meshes: Float32Array[], ground: (x: number, z: number) => number, water: (x: number, z: number) => boolean) {
    this.width = width; this.depth = depth; this.ground = ground; this.water = water;
    this.cols = Math.ceil(width / CELL); this.rows = Math.ceil(depth / CELL);
    const p = new Float32Array(meshes.reduce((sum, m) => sum + m.length, 0));
    let at = 0;
    for (const mesh of meshes) { p.set(mesh, at); at += mesh.length; }
    this.corners = p;
    const cells = this.cols * this.rows;
    this.top = new Float32Array(cells).fill(-Infinity);
    this.start = new Uint32Array(cells + 1);
    this.each((cell, t) => { this.start[cell + 1]++; this.top[cell] = Math.max(this.top[cell], p[t + 1], p[t + 4], p[t + 7]); });
    for (let i = 0; i < cells; i++) this.start[i + 1] += this.start[i];
    this.list = new Uint32Array(this.start[cells]);
    const next = this.start.slice();
    this.each((cell, t) => { this.list[next[cell]++] = t; });
  }

  private column(x: number) { return Math.min(this.cols - 1, Math.max(0, Math.floor((x + this.width / 2) / CELL))); }
  private row(z: number) { return Math.min(this.rows - 1, Math.max(0, Math.floor((z + this.depth / 2) / CELL))); }

  private each(visit: (cell: number, triangle: number) => void) {
    const p = this.corners;
    for (let t = 0; t < p.length; t += 9) {
      const c0 = this.column(Math.min(p[t], p[t + 3], p[t + 6])), c1 = this.column(Math.max(p[t], p[t + 3], p[t + 6]));
      const r0 = this.row(Math.min(p[t + 2], p[t + 5], p[t + 8])), r1 = this.row(Math.max(p[t + 2], p[t + 5], p[t + 8]));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) visit(r * this.cols + c, t);
    }
  }

  readonly trace = (s: Segment): Contact | null => {
    const low = Math.min(s.y0, s.y1);
    let best = Infinity, hit = -1;
    const c0 = this.column(Math.min(s.x0, s.x1)), c1 = this.column(Math.max(s.x0, s.x1));
    const r0 = this.row(Math.min(s.z0, s.z1)), r1 = this.row(Math.max(s.z0, s.z1));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const cell = r * this.cols + c;
      if (low > this.top[cell]) continue;
      for (let i = this.start[cell]; i < this.start[cell + 1]; i++) {
        const t = this.triangle(s, this.list[i]);
        if (t < best) { best = t; hit = this.list[i]; }
      }
    }
    const above = s.y0 - this.ground(s.x0, s.z0), below = s.y1 - this.ground(s.x1, s.z1);
    if (below <= 0) {
      const t = above <= 0 ? 0 : above / (above - below);
      if (t < best) {
        const x = s.x0 + (s.x1 - s.x0) * t, z = s.z0 + (s.z1 - s.z0) * t, g = this.ground;
        const nx = (g(x - 1, z) - g(x + 1, z)) / 2, nz = (g(x, z - 1) - g(x, z + 1)) / 2, length = Math.hypot(nx, 1, nz);
        return contactAt(s, t, nx / length, 1 / length, nz / length, this.water(x, z));
      }
    }
    if (hit < 0) return null;
    const p = this.corners, ux = p[hit + 3] - p[hit], uy = p[hit + 4] - p[hit + 1], uz = p[hit + 5] - p[hit + 2];
    const vx = p[hit + 6] - p[hit], vy = p[hit + 7] - p[hit + 1], vz = p[hit + 8] - p[hit + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const towards = nx * (s.x1 - s.x0) + ny * (s.y1 - s.y0) + nz * (s.z1 - s.z0);
    const length = (Math.hypot(nx, ny, nz) || 1) * (towards > 0 ? -1 : 1);
    nx /= length; ny /= length; nz /= length;
    return contactAt(s, best, nx, ny, nz);
  };

  /** Möller–Trumbore, both sides. Returns Infinity on a miss. */
  private triangle(s: Segment, t: number): number {
    const p = this.corners, dx = s.x1 - s.x0, dy = s.y1 - s.y0, dz = s.z1 - s.z0;
    const ux = p[t + 3] - p[t], uy = p[t + 4] - p[t + 1], uz = p[t + 5] - p[t + 2];
    const vx = p[t + 6] - p[t], vy = p[t + 7] - p[t + 1], vz = p[t + 8] - p[t + 2];
    const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx;
    const det = ux * hx + uy * hy + uz * hz;
    if (Math.abs(det) < 1e-10) return Infinity;
    const ox = s.x0 - p[t], oy = s.y0 - p[t + 1], oz = s.z0 - p[t + 2];
    const a = (ox * hx + oy * hy + oz * hz) / det;
    if (a < 0 || a > 1) return Infinity;
    const qx = oy * uz - oz * uy, qy = oz * ux - ox * uz, qz = ox * uy - oy * ux;
    const b = (dx * qx + dy * qy + dz * qz) / det;
    if (b < 0 || a + b > 1) return Infinity;
    const at = (vx * qx + vy * qy + vz * qz) / det;
    return at >= 0 && at <= 1 ? at : Infinity;
  }
}
