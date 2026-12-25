/** Works out which flat faces of the simple city model can be rebuilt, and which of them anybody flying low can see. */
import type { HeightField } from '../../src/city/height-field.ts';
import type { Vec3 } from './types.ts';

export interface Face {
  kind: 'wall' | 'roof';
  /** Outward normal, `right` and `up` along the face as seen from outside, and distance of the plane from the origin. */
  n: Vec3; right: Vec3; up: Vec3; d: number;
  /** Corners of the triangles along `right` and `up`, in metres: u, v, u, v, ... */
  shape: Float32Array;
  /** Rectangle around the face. For a wall v0 is where it comes out of the ground or of a lower roof. */
  u0: number; v0: number; u1: number; v1: number;
  area: number;
}

const FLAT = 0.12, dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A point of a face in the world, `out` metres in front of it. */
export const at = (f: Pick<Face, 'n' | 'right' | 'up' | 'd'>, u: number, v: number, out = 0): Vec3 => [0, 1, 2].map((k) => f.right[k] * u + f.up[k] * v + f.n[k] * (f.d + out)) as Vec3;

/** Heights of the simple model on a grid of half metres. */
export class Roofs {
  readonly cell = 0.5; readonly x0: number; readonly z0: number; readonly columns: number; readonly rows: number; readonly data: Float32Array;
  constructor(box: [number, number, number, number], p: Float32Array) {
    this.x0 = box[0]; this.z0 = box[1]; this.columns = Math.ceil((box[2] - box[0]) / this.cell); this.rows = Math.ceil((box[3] - box[1]) / this.cell);
    this.data = new Float32Array(this.columns * this.rows).fill(-Infinity);
    for (let t = 0; t < p.length; t += 9) over(p, t, this.x0, this.z0, this.cell, this.columns, this.rows, (i, h) => { if (h > this.data[i]) this.data[i] = h; });
  }
  index(x: number, z: number) { const c = Math.floor((x - this.x0) / this.cell), r = Math.floor((z - this.z0) / this.cell); return c < 0 || r < 0 || c >= this.columns || r >= this.rows ? -1 : r * this.columns + c; }
  height(x: number, z: number) { const i = this.index(x, z); return i < 0 ? -Infinity : this.data[i]; }
}

/** Visits the squares whose middle a triangle covers, seen from above, with the height there. */
export function over(p: ArrayLike<number>, t: number, x0: number, z0: number, cell: number, columns: number, rows: number, visit: (i: number, height: number) => void) {
  const ax = (p[t] - x0) / cell, az = (p[t + 2] - z0) / cell, bx = (p[t + 3] - x0) / cell, bz = (p[t + 5] - z0) / cell, cx = (p[t + 6] - x0) / cell, cz = (p[t + 8] - z0) / cell, area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
  if (Math.abs(area) < 1e-3) return;
  for (let r = Math.max(0, Math.floor(Math.min(az, bz, cz) - 0.5)); r <= Math.min(rows - 1, Math.ceil(Math.max(az, bz, cz))); r++) for (let c = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)); c <= Math.min(columns - 1, Math.ceil(Math.max(ax, bx, cx))); c++) {
    const x = c + 0.5, z = r + 0.5, v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
    if (v < -1e-3 || w < -1e-3 || v + w > 1.001) continue;
    visit(r * columns + c, p[t + 1] * (1 - v - w) + p[t + 4] * v + p[t + 7] * w);
  }
}

export interface Plan { faces: Face[]; roofs: Roofs; /** Open ground that is joined to streets and squares; closed courtyards are not. */ street(x: number, z: number): boolean }

export function planFaces(solids: Float32Array, box: [number, number, number, number], heights: HeightField, wanted: (x: number, z: number) => boolean): Plan {
  const near: number[] = [], EDGE = 40, wide: [number, number, number, number] = [box[0] - EDGE, box[1] - EDGE, box[2] + EDGE, box[3] + EDGE];
  for (let t = 0; t < solids.length; t += 9) {
    const x = (solids[t] + solids[t + 3] + solids[t + 6]) / 3, z = (solids[t + 2] + solids[t + 5] + solids[t + 8]) / 3;
    if (x > wide[0] && z > wide[1] && x < wide[2] && z < wide[3]) for (let k = 0; k < 9; k++) near.push(solids[t + k]);
  }
  const pos = Float32Array.from(near), roofs = new Roofs(wide, pos), open = streets(roofs, heights), faces: Face[] = [];
  const street = (x: number, z: number) => { const i = roofs.index(x, z); return i < 0 || open[i] === 1; };
  for (const piece of flatPieces(pos)) {
    const { n, triangles } = piece; let d = piece.d;
    if (Math.abs(n[1]) < 0.12) {
      // Behind a wall there is a house, in front of it there is not. Turn it round where the model says otherwise.
      let front = 0, back = 0;
      for (const t of triangles) {
        const x = (pos[t] + pos[t + 3] + pos[t + 6]) / 3, y = (pos[t + 1] + pos[t + 4] + pos[t + 7]) / 3, z = (pos[t + 2] + pos[t + 5] + pos[t + 8]) / 3;
        if (roofs.height(x + n[0] * 0.8, z + n[2] * 0.8) > y) front++; if (roofs.height(x - n[0] * 0.8, z - n[2] * 0.8) > y) back++;
      }
      if (front > back) { n[0] *= -1; n[1] *= -1; n[2] *= -1; d *= -1; }
    }
    if (n[1] < -0.1) continue;
    const wall = n[1] < 0.12, flat = Math.hypot(n[0], n[2]);
    if (wall) { n[1] = 0; n[0] /= flat; n[2] /= flat; }
    const level = Math.hypot(n[0], n[2]), right: Vec3 = flat > 0.03 ? [n[2] / level, 0, -n[0] / level] : [1, 0, 0], up: Vec3 = [n[1] * right[2] - n[2] * right[1], n[2] * right[0] - n[0] * right[2], n[0] * right[1] - n[1] * right[0]];
    const shape = new Float32Array(triangles.length * 6); let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity, area = 0, plane = 0;
    triangles.forEach((t, i) => {
      for (let c = 0; c < 3; c++) {
        const q: Vec3 = [pos[t + c * 3], pos[t + c * 3 + 1], pos[t + c * 3 + 2]], u = dot(q, right), v = dot(q, up);
        shape[i * 6 + c * 2] = u; shape[i * 6 + c * 2 + 1] = v; plane += dot(q, n) / (triangles.length * 3);
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      }
      const s = i * 6; area += Math.abs((shape[s + 2] - shape[s]) * (shape[s + 5] - shape[s + 1]) - (shape[s + 4] - shape[s]) * (shape[s + 3] - shape[s + 1])) / 2;
    });
    if (area < 0.6 || u1 - u0 < 0.25 || v1 - v0 < 0.25) continue;
    const face: Face = { kind: wall ? 'wall' : 'roof', n, right, up, d: wall ? plane : d, shape, u0, v0, u1, v1, area }, middle = at(face, (u0 + u1) / 2, (v0 + v1) / 2);
    // Asked a little behind the wall, so that the outer walls of a building belong to whoever makes the building.
    if (!wanted(middle[0] - (wall ? n[0] * 0.8 : 0), middle[2] - (wall ? n[2] * 0.8 : 0))) continue;
    if (wall) {
      // Hidden behind a neighbour: only what shows above its roof counts. Walls of closed courtyards stay photographed.
      let low = Infinity, seen = 0, free = 0; const steps = Math.max(1, Math.ceil((u1 - u0) / 1.5));
      for (let i = 0; i < steps; i++) {
        const [x, , z] = at(face, u0 + ((i + 0.5) / steps) * (u1 - u0), 0, 0.9), roof = roofs.height(x, z), from = Math.max(v0, heights.ground(x, z) - 0.3, roof - 0.3);
        if (from < v1 - 0.6) { low = Math.min(low, from); seen++; if (roof > -Infinity || street(x, z)) free++; }
      }
      if (!seen || free < seen * 0.4) continue;
      face.v0 = low;
    } else if (triangles.every((t) => roofs.height((pos[t] + pos[t + 3] + pos[t + 6]) / 3, (pos[t + 2] + pos[t + 5] + pos[t + 8]) / 3) > (pos[t + 1] + pos[t + 4] + pos[t + 7]) / 3 + 1.5)) continue; // under another roof
    faces.push(face);
  }
  return { faces, roofs, street };
}

/** Marks open ground that is joined to the streets by ways at least two metres wide. */
function streets(roofs: Roofs, heights: HeightField): Uint8Array {
  const { columns: w, rows: h, data, cell } = roofs, free = new Uint8Array(w * h), group = new Int32Array(w * h).fill(-1), sizes: number[] = [], stack: number[] = [], R = 2;
  const house = Uint8Array.from(data, (v, i) => (v > heights.ground(roofs.x0 + ((i % w) + 0.5) * cell, roofs.z0 + (Math.floor(i / w) + 0.5) * cell) + 2 ? 1 : 0));
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { let ok = 1; for (let j = -R; j <= R && ok; j++) for (let i = -R; i <= R; i++) if (r + j >= 0 && c + i >= 0 && r + j < h && c + i < w && house[(r + j) * w + c + i]) { ok = 0; break; } free[r * w + c] = ok; }
  for (let s = 0; s < free.length; s++) {
    if (!free[s] || group[s] >= 0) continue;
    const id = sizes.length, take = (i: number) => { if (free[i] && group[i] < 0) { group[i] = id; stack.push(i); } }; let size = 0;
    take(s);
    while (stack.length) { const i = stack.pop()!, c = i % w; size++; if (c) take(i - 1); if (c < w - 1) take(i + 1); if (i >= w) take(i - w); if (i < w * h - w) take(i + w); }
    sizes.push(size);
  }
  // Streets are large: a courtyard rarely has more than 1500 square metres.
  const out = new Uint8Array(w * h), most = 1500 / (cell * cell);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const g = group[r * w + c]; if (g < 0 || sizes[g] < most) continue; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (r + j >= 0 && c + i >= 0 && r + j < h && c + i < w && !house[(r + j) * w + c + i]) out[(r + j) * w + c + i] = 1; }
  return out;
}

/** Joins neighbouring triangles that lie in one plane, the largest first so slivers follow them. */
function flatPieces(p: Float32Array): { n: Vec3; d: number; triangles: number[] }[] {
  const count = p.length / 9, normal: Vec3[] = [], size = new Float32Array(count), edges = new Map<string, number[]>(), key = (i: number) => `${Math.round(p[i] * 20)},${Math.round(p[i + 1] * 20)},${Math.round(p[i + 2] * 20)}`;
  for (let t = 0; t < count; t++) {
    const o = t * 9, a = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]], b = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]];
    // The solids are wound inwards, so the normal is turned round.
    const n: Vec3 = [a[2] * b[1] - a[1] * b[2], a[0] * b[2] - a[2] * b[0], a[1] * b[0] - a[0] * b[1]], l = Math.hypot(...n), keys = [key(o), key(o + 3), key(o + 6)];
    size[t] = l / 2; normal.push(l > 1e-6 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 0, 0]);
    for (let e = 0; e < 3; e++) { const x = keys[e], y = keys[(e + 1) % 3], k = x < y ? `${x}|${y}` : `${y}|${x}`, list = edges.get(k); if (list) list.push(t); else edges.set(k, [t]); }
  }
  const beside: number[][] = Array.from({ length: count }, () => []);
  for (const list of edges.values()) for (const a of list) for (const b of list) if (a !== b) beside[a].push(b);
  const order = Array.from(size.keys()).sort((a, b) => size[b] - size[a] || a - b), taken = new Uint8Array(count), out: { n: Vec3; d: number; triangles: number[] }[] = [];
  for (const first of order) {
    if (taken[first] || size[first] < 0.02) continue;
    const n = normal[first], d = dot(n, [p[first * 9], p[first * 9 + 1], p[first * 9 + 2]]), triangles: number[] = [], stack = [first]; taken[first] = 1;
    while (stack.length) {
      const t = stack.pop()!; triangles.push(t * 9);
      for (const o of beside[t]) {
        if (taken[o] || (size[o] > 1e-4 && Math.abs(dot(normal[o], n)) < (size[o] < 0.3 ? 0.5 : 0.996))) continue; // a few triangles are wound the wrong way
        let off = 0; for (let c = 0; c < 3; c++) off = Math.max(off, Math.abs(dot(n, [p[o * 9 + c * 3], p[o * 9 + c * 3 + 1], p[o * 9 + c * 3 + 2]]) - d));
        if (off < FLAT) { taken[o] = 1; stack.push(o); }
      }
    }
    out.push({ n: [...n] as Vec3, d, triangles });
  }
  return out;
}
