/**
 * Works out which flat faces of the simple city model are worth painting and where each lands in an atlas.
 * Plain numbers only, no three.js, so it can be tried out in Node.
 */
export type Vec3 = [number, number, number];

export interface Face {
  kind: 'wall' | 'roof';
  /** Outward normal, `right` and `up` along the face (seen from outside), and distance of the plane from the origin. */
  n: Vec3; right: Vec3; up: Vec3; d: number;
  /** Corners of the triangles along `right` and `up`, in metres: u, v, u, v, ... */
  shape: Float32Array;
  /** Painted rectangle in metres. For a wall it reaches above the model, where gables and statues may stand. */
  u0: number; v0: number; u1: number; v1: number;
  /** Top of the model itself. */
  top: number;
  /** Metres per pixel, atlas number, and corner of the rectangle in pixels. */
  texel: number; atlas: number; x: number; y: number; w: number; h: number;
  area: number;
  /** Part of a bridge: always drawn, even where the photo shows little of it. */
  bridge: boolean;
  /** Passages right through the building, filled in while painting: metres along the wall, top, and length. */
  tunnels: Tunnel[];
}
export interface Tunnel { u0: number; u1: number; top: number; depth: number }

export interface PlanInput {
  /** Triangles, nine numbers each. Wound inwards, as city.buildings and city.bridges are. */
  solids: Float32Array[];
  /** The same for bridges. Their wide tops are returned as `decks`: they are paved, not painted. */
  bridges?: Float32Array;
  centre: Vec3; radius: number;
  /** Bare ground at a spot. */
  ground(x: number, z: number): number;
  /** False leaves a face out, for example because no photo of it is loaded. */
  wanted?(centre: Vec3, reach: number, n: Vec3): boolean;
  finest?: number;
}

export const ATLAS = 4096, GAP = 12, ABOVE = 4;
const FLAT = 0.12;

export interface Deck { n: Vec3; triangles: Float32Array }

export function planFaces(input: PlanInput): { faces: Face[]; decks: Deck[]; atlases: number; roofs: Roofs } {
  const { centre, radius, ground } = input, near: number[] = [], decks: Deck[] = [];
  let bridgeFrom = Infinity;
  for (const p of [...input.solids, input.bridges ?? new Float32Array()]) { if (p === input.bridges) bridgeFrom = near.length; for (let t = 0; t < p.length; t += 9) {
    const x = (p[t] + p[t + 3] + p[t + 6]) / 3, z = (p[t + 2] + p[t + 5] + p[t + 8]) / 3;
    if (Math.hypot(x - centre[0], z - centre[2]) < radius + 25) for (let k = 0; k < 9; k++) near.push(p[t + k]);
  } }
  const pos = Float32Array.from(near), roofs = new Roofs(centre, radius + 30, pos), faces: Face[] = [];
  // Kerbs and other narrow strips level with the roadway of a bridge are paved with it; only parapets stand out.
  const pieces = flatPieces(pos), road = new Map<string, number[]>(), spots = (t: number) => [[1 / 3, 1 / 3, 1 / 3], [0.7, 0.15, 0.15], [0.15, 0.7, 0.15], [0.15, 0.15, 0.7]].map((w) => [0, 1, 2].map((k) => pos[t + k] * w[0] + pos[t + 3 + k] * w[1] + pos[t + 6 + k] * w[2]));
  const wide = (triangles: number[]) => { let area = 0; const box = [Infinity, Infinity, -Infinity, -Infinity]; for (const t of triangles) { area += Math.abs((pos[t + 3] - pos[t]) * (pos[t + 8] - pos[t + 2]) - (pos[t + 6] - pos[t]) * (pos[t + 5] - pos[t + 2])) / 2; for (let k = 0; k < 9; k += 3) { box[0] = Math.min(box[0], pos[t + k]); box[1] = Math.min(box[1], pos[t + k + 2]); box[2] = Math.max(box[2], pos[t + k]); box[3] = Math.max(box[3], pos[t + k + 2]); } } return area / Math.max(0.01, Math.hypot(box[2] - box[0], box[3] - box[1])) > 0.65; };
  for (const { n, triangles } of pieces) if (triangles[0] >= bridgeFrom && n[1] > 0.9 && wide(triangles)) for (const t of triangles) for (let k = 0; k < 9; k += 3) for (let m = 0; m <= 6; m++) {
    const o = t + ((k + 3) % 9), x = pos[t + k] + (pos[o] - pos[t + k]) * m / 6, y = pos[t + k + 1] + (pos[o + 1] - pos[t + k + 1]) * m / 6, z = pos[t + k + 2] + (pos[o + 2] - pos[t + k + 2]) * m / 6, id = `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
    road.set(id, [...(road.get(id) ?? []), y]);
  }
  const level = (t: number) => spots(t).some(([x, y, z]) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (road.get(`${Math.floor(x / 2) + i},${Math.floor(z / 2) + j}`)?.some((h) => Math.abs(h - y) < 0.5)) return true; return false; });
  for (const piece of pieces) {
    const { n, triangles } = piece;
    let d = piece.d;
    if (Math.abs(n[1]) < 0.12) {
      // Behind a wall there is a house, in front of it there is not. Turn it round where the model says otherwise.
      let front = 0, back = 0;
      for (const t of triangles) {
        const x = (pos[t] + pos[t + 3] + pos[t + 6]) / 3, y = (pos[t + 1] + pos[t + 4] + pos[t + 7]) / 3, z = (pos[t + 2] + pos[t + 5] + pos[t + 8]) / 3;
        front += roofs.height(x + n[0] * 0.8, z + n[2] * 0.8) > y ? 1 : 0; back += roofs.height(x - n[0] * 0.8, z - n[2] * 0.8) > y ? 1 : 0;
      }
      // The two sides of a parapet are wound at random and too thin for that test: there the side towards the middle counts.
      if (triangles[0] >= bridgeFrom) { front = (centre[0] - pos[triangles[0]]) * n[0] + (centre[2] - pos[triangles[0] + 2]) * n[2] < 0 ? 1 : 0; back = 0; }
      if (front > back) { n[0] *= -1; n[1] *= -1; n[2] *= -1; d *= -1; }
    }
    if (n[1] < -0.1) continue;
    const wall = n[1] < 0.12, flat = Math.hypot(n[0], n[2]);
    if (wall) { n[1] = 0; n[0] /= flat; n[2] /= flat; }
    const right: Vec3 = flat > 0.03 ? [n[2] / Math.hypot(n[0], n[2]), 0, -n[0] / Math.hypot(n[0], n[2])] : [1, 0, 0];
    const up: Vec3 = [n[1] * right[2] - n[2] * right[1], n[2] * right[0] - n[0] * right[2], n[0] * right[1] - n[1] * right[0]];
    const shape = new Float32Array(triangles.length * 6);
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity, area = 0, plane = 0;
    triangles.forEach((t, i) => {
      for (let c = 0; c < 3; c++) {
        const q: Vec3 = [pos[t + c * 3], pos[t + c * 3 + 1], pos[t + c * 3 + 2]], u = dot(q, right), v = dot(q, up);
        shape[i * 6 + c * 2] = u; shape[i * 6 + c * 2 + 1] = v; plane += dot(q, n) / (triangles.length * 3);
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      }
      const s = i * 6; area += Math.abs((shape[s + 2] - shape[s]) * (shape[s + 5] - shape[s + 1]) - (shape[s + 4] - shape[s]) * (shape[s + 3] - shape[s + 1])) / 2;
    });
    if (triangles[0] >= bridgeFrom && n[1] > 0.9 && (area / Math.max(u1 - u0, v1 - v0) > 0.65 || triangles.some(level))) { decks.push({ n, triangles: Float32Array.from(triangles.flatMap((t) => Array.from(pos.subarray(t, t + 9)))) }); continue; }
    if (triangles[0] >= bridgeFrom && wall && v1 - v0 < 0.45 && triangles.some(level)) continue; // the paving has its own kerbs
    if (area < (triangles[0] >= bridgeFrom ? 0.1 : 0.6) || u1 - u0 < 0.25 || v1 - v0 < 0.25) continue;
    const middle = at({ n, right, up, d: wall ? plane : d }, (u0 + u1) / 2, (v0 + v1) / 2), reach = Math.hypot(u1 - u0, v1 - v0) / 2;
    const away = Math.max(4, Math.hypot(middle[0] - centre[0], middle[2] - centre[2]) - reach);
    if (away > radius) continue;
    const face: Face = { kind: wall ? 'wall' : 'roof', n, right, up, d: wall ? plane : d, shape, u0, v0, u1, v1, top: v1, texel: 0, atlas: 0, x: 0, y: 0, w: 0, h: 0, area, bridge: triangles[0] >= bridgeFrom, tunnels: [] };
    if (wall) {
      // Hidden behind a neighbour: only what shows above its roof counts.
      let low = Infinity, seen = 0, steps = Math.max(1, Math.ceil((u1 - u0) / 1.5));
      for (let i = 0; i < steps; i++) {
        const q = at(face, u0 + ((i + 0.5) / steps) * (u1 - u0), 0), x = q[0] + n[0] * 0.9, z = q[2] + n[2] * 0.9;
        const from = Math.max(v0, ground(x, z) - 0.3, roofs.height(x, z) - 0.3);
        if (from < v1 - 0.6) { low = Math.min(low, from); seen++; }
      }
      if (!seen) continue;
      face.v0 = low; face.v1 = v1 + (face.bridge ? 0.05 : v1 - v0 > 3 && u1 - u0 > 1.2 ? ABOVE : 0.3);
    }
    // A floor inside a tower or under another roof is never seen.
    if (!wall && triangles.every((t) => { const x = (pos[t] + pos[t + 3] + pos[t + 6]) / 3, y = (pos[t + 1] + pos[t + 4] + pos[t + 7]) / 3, z = (pos[t + 2] + pos[t + 5] + pos[t + 8]) / 3; return roofs.height(x, z) > y + 1.5; })) continue;
    if (input.wanted && !input.wanted(middle, reach + 2, n)) continue;
    face.texel = Math.min(0.12, Math.max((input.finest ?? 0.03) * (wall ? 1 : 1.8), away * (wall ? 0.0005 : 0.0012)));
    faces.push(face);
  }
  return { faces, decks, atlases: pack(faces), roofs };
}

/** A point of a face in the world. */
export function at(f: Pick<Face, 'n' | 'right' | 'up' | 'd'>, u: number, v: number, out = 0): Vec3 {
  return [0, 1, 2].map((k) => f.right[k] * u + f.up[k] * v + f.n[k] * (f.d + out)) as Vec3;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Shelves: tall faces first, side by side. */
function pack(faces: Face[]): number {
  let atlas = 0, x = GAP, y = GAP, shelf = 0;
  const most = ATLAS - GAP * 2 - 4;
  for (const f of faces) {
    if (f.bridge) continue; // built of drawn stone, needs no picture
    f.texel = Math.max(f.texel, (f.u1 - f.u0) / most, (f.v1 - f.v0) / most);
    // Multiples of four, so the coarser working pictures line up.
    f.w = Math.max(4, Math.ceil((f.u1 - f.u0) / f.texel / 4) * 4); f.h = Math.max(4, Math.ceil((f.v1 - f.v0) / f.texel / 4) * 4);
  }
  for (const f of faces.filter((o) => !o.bridge).sort((a, b) => b.h - a.h)) {
    if (x + f.w + GAP > ATLAS) { x = GAP; y += shelf + GAP; shelf = 0; }
    if (y + f.h + GAP > ATLAS) { atlas++; x = y = GAP; shelf = 0; }
    f.atlas = atlas; f.x = x; f.y = y; x += f.w + GAP; shelf = Math.max(shelf, f.h);
  }
  return faces.length ? atlas + 1 : 0;
}

/** Joins neighbouring triangles that lie in one plane, the largest first so slivers follow them. */
function flatPieces(p: Float32Array): { n: Vec3; d: number; triangles: number[] }[] {
  const count = p.length / 9, normal: Vec3[] = [], size = new Float32Array(count), edges = new Map<string, number[]>();
  const key = (i: number) => `${Math.round(p[i] * 20)},${Math.round(p[i + 1] * 20)},${Math.round(p[i + 2] * 20)}`;
  for (let t = 0; t < count; t++) {
    const o = t * 9, a = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]], b = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]];
    // The solids are wound inwards, so the normal is turned round.
    const n: Vec3 = [a[2] * b[1] - a[1] * b[2], a[0] * b[2] - a[2] * b[0], a[1] * b[0] - a[0] * b[1]], l = Math.hypot(...n);
    size[t] = l / 2; normal.push(l > 1e-6 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 0, 0]);
    const keys = [key(o), key(o + 3), key(o + 6)];
    for (let e = 0; e < 3; e++) { const x = keys[e], y = keys[(e + 1) % 3], k = x < y ? `${x}|${y}` : `${y}|${x}`, list = edges.get(k); if (list) list.push(t); else edges.set(k, [t]); }
  }
  const beside: number[][] = Array.from({ length: count }, () => []);
  for (const list of edges.values()) for (const a of list) for (const b of list) if (a !== b) beside[a].push(b);
  const order = Array.from(size.keys()).sort((a, b) => size[b] - size[a]), taken = new Uint8Array(count), out = [];
  for (const first of order) {
    if (taken[first] || size[first] < 0.02) continue;
    const n = normal[first], d = dot(n, [p[first * 9], p[first * 9 + 1], p[first * 9 + 2]]), triangles: number[] = [], stack = [first];
    taken[first] = 1;
    while (stack.length) {
      const t = stack.pop()!; triangles.push(t * 9);
      for (const o of beside[t]) {
        if (taken[o]) continue;
        const same = size[o] < 0.3 ? 0.5 : 0.996;
        if (size[o] > 1e-4 && Math.abs(dot(normal[o], n)) < same) continue; // a few triangles of the model are wound the wrong way
        let off = 0;
        for (let c = 0; c < 3; c++) off = Math.max(off, Math.abs(dot(n, [p[o * 9 + c * 3], p[o * 9 + c * 3 + 1], p[o * 9 + c * 3 + 2]]) - d));
        if (off < FLAT) { taken[o] = 1; stack.push(o); }
      }
    }
    out.push({ n: [...n] as Vec3, d, triangles });
  }
  return out;
}

/** Heights of the simple model on a fine grid around the middle. */
export class Roofs {
  readonly cell = 0.5; readonly side: number; readonly x0: number; readonly z0: number; readonly data: Float32Array;
  constructor(centre: Vec3, reach: number, p: Float32Array) {
    this.side = Math.ceil((reach * 2) / this.cell); this.x0 = centre[0] - reach; this.z0 = centre[2] - reach;
    this.data = new Float32Array(this.side ** 2).fill(-Infinity);
    for (let t = 0; t < p.length; t += 9) {
      const X = (i: number) => (p[t + i * 3] - this.x0) / this.cell, Z = (i: number) => (p[t + i * 3 + 2] - this.z0) / this.cell;
      const ax = X(0), az = Z(0), bx = X(1), bz = Z(1), cx = X(2), cz = Z(2), area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-3) continue;
      const c0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)), c1 = Math.min(this.side - 1, Math.ceil(Math.max(ax, bx, cx))), r0 = Math.max(0, Math.floor(Math.min(az, bz, cz) - 0.5)), r1 = Math.min(this.side - 1, Math.ceil(Math.max(az, bz, cz)));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const x = c + 0.5, z = r + 0.5, v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (v < -1e-3 || w < -1e-3 || v + w > 1.001) continue;
        const h = p[t + 1] * (1 - v - w) + p[t + 4] * v + p[t + 7] * w, i = r * this.side + c;
        if (h > this.data[i]) this.data[i] = h;
      }
    }
  }
  height(x: number, z: number): number {
    const c = Math.floor((x - this.x0) / this.cell), r = Math.floor((z - this.z0) / this.cell);
    return c < 0 || r < 0 || c >= this.side || r >= this.side ? -Infinity : this.data[r * this.side + c];
  }
}
