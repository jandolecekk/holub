/** Builds surfaces point by point, and flat walls with openings of any outline without gaps between their triangles. */
import type { Kind, Surface } from '../../src/city/near/format.ts';
import { encode } from './colour.ts';
import { at, type Face } from './plan.ts';
import type { Out, Patch, Vec3 } from './types.ts';

/** One surface that is still growing. */
export class Mesh {
  private readonly position: number[] = []; private readonly normal: number[] = []; private readonly uv: number[] = []; private readonly tint: number[] = []; private readonly open: number[] = []; private readonly index: number[] = []; private readonly known = new Map<string, number>();
  readonly kind: Kind; readonly casts: boolean;
  constructor(kind: Kind, casts = true) { this.kind = kind; this.casts = casts; }

  /** Adds a corner, or finds it when the same one is here already. `tint` is linear. */
  point(p: Vec3, n: Vec3, tint: Vec3, open = 255, uv: [number, number] = [0, 0]): number {
    const key = `${p.map((v) => Math.round(v * 500))}|${n.map((v) => Math.round(v * 50))}|${uv.map((v) => Math.round(v * 4000))}|${open | 0}|${tint.map(encode)}`, old = this.known.get(key);
    if (old !== undefined) return old;
    const i = this.position.length / 3; this.known.set(key, i);
    this.position.push(...p); this.normal.push(...n); this.uv.push(...uv); this.tint.push(...tint.map(encode)); this.open.push(Math.max(0, Math.min(255, Math.round(open)))); return i;
  }
  /** Turned so that its front looks along the normal of its first corner. */
  triangle(a: number, b: number, c: number) {
    if (a === b || b === c || a === c) return;
    const p = this.position, x = (i: number, k: number) => p[i * 3 + k], u = [0, 1, 2].map((k) => x(b, k) - x(a, k)), v = [0, 1, 2].map((k) => x(c, k) - x(a, k)), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (n[0] * this.normal[a * 3] + n[1] * this.normal[a * 3 + 1] + n[2] * this.normal[a * 3 + 2] >= 0) this.index.push(a, b, c); else this.index.push(a, c, b);
  }
  /** Four corners in order around the edge. `open` for each, or one for all. */
  quad(p: [Vec3, Vec3, Vec3, Vec3], n: Vec3, tint: Vec3, open: number | number[] = 255, uv?: [number, number][]) {
    const i = p.map((q, k) => this.point(q, n, tint, typeof open === 'number' ? open : open[k], uv?.[k]));
    this.triangle(i[0], i[1], i[2]); this.triangle(i[0], i[2], i[3]);
  }
  get triangles() { return this.index.length / 3; }
  /** The same surface in pieces, by squares of `side` metres, so that each piece lies in one cell. */
  split(side: number): Mesh[] {
    const parts = new Map<string, Mesh>(), take = (list: number[], i: number, n: number) => list.slice(i * n, i * n + n), back = (v: number) => (v <= 10.3 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    for (let t = 0; t < this.index.length; t += 3) {
      const p = this.position, i = this.index[t], key = `${Math.floor(p[i * 3] / side)},${Math.floor(p[i * 3 + 2] / side)}`; let m = parts.get(key); if (!m) parts.set(key, m = new Mesh(this.kind, this.casts));
      const c = [0, 1, 2].map((k) => { const j = this.index[t + k]; return m.point(take(p, j, 3) as Vec3, take(this.normal, j, 3) as Vec3, take(this.tint, j, 3).map(back) as Vec3, this.open[j]); }); m.triangle(c[0], c[1], c[2]);
    }
    return [...parts.values()];
  }
  hand(out: Out, patch?: Patch) {
    if (!this.index.length) return;
    const s: Omit<Surface, 'page'> = { kind: this.kind, position: Float32Array.from(this.position), normal: Float32Array.from(this.normal), index: Uint32Array.from(this.index), tint: Uint8Array.from(this.tint), open: Uint8Array.from(this.open) };
    if (patch) s.uv = Float32Array.from(this.uv); if (!this.casts) s.casts = false;
    out.add(s, patch);
  }
}

/** A line over the wall from left to right: u, v, u, v, ... Two points with the same u make a step. */
export type Line = number[];
/** Something cut out of a wall: from `low` up to the line. */
export interface Hole { low: number; top: Line }

/** Height of a line just right (`side` 1) or left (-1) of u. */
export function lineAt(line: Line, u: number, side: 1 | -1): number {
  const n = line.length / 2, e = side * 1e-6;
  if (u + e <= line[0]) return line[1];
  for (let i = 1; i < n; i++) if (u + e <= line[i * 2]) { const a = line[i * 2 - 2], b = line[i * 2]; return b - a < 1e-6 ? line[i * 2 + 1] : line[i * 2 - 1] + ((line[i * 2 + 1] - line[i * 2 - 1]) * (u - a)) / (b - a); }
  return line[n * 2 - 1];
}
export const straight = (u0: number, u1: number, v: number): Line => [u0, v, u1, v];
/** Round or pointed-looking top over an opening: starts at `spring`, highest at `top`. */
export function archLine(u0: number, u1: number, spring: number, top: number, steps = 8): Line {
  const m = (u0 + u1) / 2, r = (u1 - u0) / 2, line: Line = [];
  for (let i = 0; i <= steps; i++) { const a = Math.PI * (1 - i / steps); line.push(m + r * Math.cos(a), spring + (top - spring) * Math.sin(a)); }
  return line;
}

/**
 * Cuts the flat piece of wall between two places into upright strips at every corner of its outline and holes, and joins neighbouring
 * strips point to point. `place` turns u and v into a corner of the mesh.
 */
export function fillWall(mesh: Mesh, u0: number, u1: number, low: number, top: Line, holes: Hole[], place: (u: number, v: number) => number) {
  const cuts = new Set<number>([u0, u1]), round = (v: number) => Math.round(v * 1000) / 1000;
  for (const line of [top, ...holes.map((h) => h.top)]) for (let i = 0; i < line.length; i += 2) if (line[i] > u0 + 0.002 && line[i] < u1 - 0.002) cuts.add(round(line[i]));
  const us = [...cuts].sort((a, b) => a - b), pieces: { a: number; b: number; low: [number, number]; high: [number, number] }[] = [], points = new Map<number, Set<number>>(us.map((u) => [u, new Set()]));
  for (let i = 1; i < us.length; i++) {
    const a = us[i - 1], b = us[i], end: [number, number] = [lineAt(top, a, 1), lineAt(top, b, -1)];
    let from: [number, number] = [low, low];
    const across = holes.filter((h) => h.top[0] < (a + b) / 2 && h.top[h.top.length - 2] > (a + b) / 2).sort((x, y) => x.low - y.low);
    const add = (l: [number, number], h: [number, number]) => {
      const lows = l.map(round) as [number, number], highs = h.map((v, k) => Math.max(lows[k], round(v))) as [number, number];
      if (Math.max(highs[0] - lows[0], highs[1] - lows[1]) < 0.003) return;
      pieces.push({ a, b, low: lows, high: highs }); points.get(a)!.add(lows[0]).add(highs[0]); points.get(b)!.add(lows[1]).add(highs[1]);
    };
    for (const h of across) { add(from, [Math.min(h.low, end[0]), Math.min(h.low, end[1])]); from = [Math.max(from[0], lineAt(h.top, a, 1)), Math.max(from[1], lineAt(h.top, b, -1))]; }
    add(from, end);
  }
  const sorted = new Map([...points].map(([u, set]) => [u, [...set].sort((x, y) => x - y)]));
  for (const { a, b, low: l, high: h } of pieces) {
    const left = sorted.get(a)!.filter((v) => v >= l[0] && v <= h[0]).map((v) => place(a, v)), right = sorted.get(b)!.filter((v) => v >= l[1] && v <= h[1]).map((v) => place(b, v)), lv = sorted.get(a)!.filter((v) => v >= l[0] && v <= h[0]), rv = sorted.get(b)!.filter((v) => v >= l[1] && v <= h[1]);
    let i = 0, j = 0;
    while (i < left.length - 1 || j < right.length - 1) {
      if (j >= right.length - 1 || (i < left.length - 1 && lv[i + 1] <= rv[j + 1])) { mesh.triangle(left[i], right[j], left[i + 1]); i++; } else { mesh.triangle(left[i], right[j], right[j + 1]); j++; }
    }
  }
}

/** The sides of an opening: from the wall `depth` metres in, darker inside. Follows the outline from the lower left corner over the top. */
export function reveal(mesh: Mesh, f: Face, hole: Hole, depth: number, tint: Vec3, floor: boolean, inner = 110, from = 0) {
  const t = hole.top, n = t.length / 2, line: [number, number][] = [[t[0], hole.low]];
  for (let i = 0; i < n; i++) line.push([t[i * 2], t[i * 2 + 1]]);
  line.push([t[n * 2 - 2], hole.low]); if (floor) line.push(line[0]);
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1], [c, d] = line[i], l = Math.hypot(c - a, d - b); if (l < 1e-3) continue;
    const normal = [0, 1, 2].map((k) => (f.right[k] * (d - b) - f.up[k] * (c - a)) / l) as Vec3;
    mesh.quad([at(f, a, b, from), at(f, c, d, from), at(f, c, d, -depth), at(f, a, b, -depth)], normal, tint, [225, 225, inner, inner]);
  }
}

/** Keeps the points of a stepped line that matter: nothing moves by more than `slack`. */
export function simplify(line: Line, slack: number): Line {
  const n = line.length / 2, keep = new Uint8Array(n), stack: [number, number][] = [[0, n - 1]]; keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop()!, ax = line[a * 2], ay = line[a * 2 + 1], dx = line[b * 2] - ax, dy = line[b * 2 + 1] - ay, l = Math.hypot(dx, dy) || 1; let far = slack, at_ = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((line[i * 2] - ax) * dy - (line[i * 2 + 1] - ay) * dx) / l; if (d > far) { far = d; at_ = i; } }
    if (at_ > 0) { keep[at_] = 1; stack.push([a, at_], [at_, b]); }
  }
  const out: Line = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(line[i * 2], line[i * 2 + 1]); return out;
}
