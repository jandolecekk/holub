/**
 * Shapes that old stone buildings share: walls with real openings, mouldings, ribs, pinnacles, battlements, slate spires.
 * A building is made in its own frame: u and v lie on the ground, y is the height; the frame is turned by `angle` like a claim.
 * Everything is wound so that its outside is its front.
 */
import type { Kind } from '../../src/city/near/format.ts';
import type { Out, Patch, Photo, Shot, Vec3 } from './types.ts';

export type P2 = [a: number, b: number];
export type RGB = [number, number, number];
export interface Frame { at: P2; angle: number }
/** Where a face gets its colour: a picture with a place for every point, or one flat colour. */
export type Paint = { patch: Patch; uv(p: Vec3): P2; tint?: RGB } | { tint: RGB };
export type Painter = (kind: Kind, middle: Vec3, normal: Vec3) => Paint;
/** How much sky reaches a point, 0 to 255. */
export type Open = number | ((p: Vec3) => number);
export interface Look { kind: Kind; tint?: RGB; open?: Open; /** Instead of asking the painter. */ paint?: Paint; /** A colour for every point, over all others. */ tints?(p: Vec3): RGB }

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const along = (p: Vec3, d: Vec3, t: number): Vec3 => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];

export const toWorld = ({ at, angle }: Frame, u: number, v: number): P2 => [at[0] + u * Math.cos(angle) - v * Math.sin(angle), at[1] + u * Math.sin(angle) + v * Math.cos(angle)];
export const toLocal = ({ at, angle }: Frame, x: number, z: number): P2 => [(x - at[0]) * Math.cos(angle) + (z - at[1]) * Math.sin(angle), (z - at[1]) * Math.cos(angle) - (x - at[0]) * Math.sin(angle)];

/** An upright plane. `r` points right for someone looking at it from outside, `n` towards them. */
export interface Plane { o: Vec3; r: Vec3; n: Vec3 }
/** The plane through two spots, seen with `from` on the left. */
export function plane(from: P2, to: P2): Plane { const r = unit([to[0] - from[0], 0, to[1] - from[1]]); return { o: [from[0], 0, from[1]], r, n: [-r[2], 0, r[0]] }; }
/** Plane of one side; positions along it are then u or v of the frame, with the sign that makes them run to the right. */
export const side = (face: 'W' | 'E' | 'N' | 'S', at: number): Plane => face === 'W' ? { o: [at, 0, 0], r: [0, 0, 1], n: [-1, 0, 0] } : face === 'E' ? { o: [at, 0, 0], r: [0, 0, -1], n: [1, 0, 0] } : face === 'N' ? { o: [0, 0, at], r: [-1, 0, 0], n: [0, 0, -1] } : { o: [0, 0, at], r: [1, 0, 0], n: [0, 0, 1] };
export const on = (p: Plane, a: number, y: number, d = 0): Vec3 => [p.o[0] + p.r[0] * a + p.n[0] * d, y, p.o[2] + p.r[2] * a + p.n[2] * d];

/** An opening: ring of points, bottom left, bottom right, up and over to the left again. */
export interface Hole { ring: P2[]; low: number }
/** Pointed arch. `half` is half its width, `rise` the height from the springing to the point. */
export function arch(c: number, half: number, sill: number, spring: number, rise: number, n = 6): Hole {
  const r = (half * half + rise * rise) / (2 * half), end = Math.atan2(rise, r - half), right: P2[] = [];
  for (let i = 0; i <= n; i++) { const t = (end * i) / n; right.push([half - r + r * Math.cos(t), spring + r * Math.sin(t)]); }
  right[n] = [0, spring + rise];
  return { low: sill, ring: [[c - half, sill], [c + half, sill], ...right.map(([a, y]): P2 => [c + a, y]), ...right.slice(0, n).reverse().map(([a, y]): P2 => [c - a, y])] };
}
export const square = (c: number, half: number, low: number, high: number): Hole => ({ low, ring: [[c - half, low], [c + half, low], [c + half, high], [c - half, high]] });
/** Same opening, smaller all round by d; the sill rises by `sill`. */
export function inset({ ring, low }: Hole, d: number, sill = d): Hole {
  const n = ring.length;
  return { low: low + sill, ring: ring.map((p, i): P2 => {
    const a = ring[(i + n - 1) % n], b = ring[(i + 1) % n], e = (p0: P2, p1: P2): P2 | null => { const x = p1[0] - p0[0], y = p1[1] - p0[1], l = Math.hypot(x, y); return l < 1e-6 ? null : [-y / l, x / l]; };
    const m = e(a, p) ?? e(p, b)!, q = e(p, b) ?? m, f = 1 + m[0] * q[0] + m[1] * q[1], x = p[0] + ((m[0] + q[0]) / f) * d;
    return i < 2 ? [x, low + sill] : [x, p[1] + ((m[1] + q[1]) / f) * d];
  }) };
}

// Outlines on the ground run so that the outside is on the left hand seen from above with v pointing down: south, east, north, west side.
export const rect = (u0: number, u1: number, v0: number, v1: number): P2[] => [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
/** Regular outline; `half` is measured to the middle of a side, so 8 sides fit a square of that size. */
export const ngon = (u: number, v: number, half: number, sides = 8, turn = 0): P2[] => Array.from({ length: sides }, (_, i): P2 => { const t = turn + Math.PI / sides + Math.PI / 2 - (i * 2 * Math.PI) / sides, r = half / Math.cos(Math.PI / sides); return [u + r * Math.cos(t), v + r * Math.sin(t)]; });
/** Rectangle with cut corners. */
export const cutRect = (u: number, v: number, hu: number, hv: number, c: number): P2[] => [[u - hu + c, v + hv], [u + hu - c, v + hv], [u + hu, v + hv - c], [u + hu, v - hv + c], [u + hu - c, v - hv], [u - hu + c, v - hv], [u - hu, v - hv + c], [u - hu, v + hv - c]];
/** The outline moved outwards by d. */
export function grow(path: P2[], d: number, closed = true): P2[] {
  const n = path.length, normal = (i: number, j: number): P2 => { const x = path[j][0] - path[i][0], y = path[j][1] - path[i][1], l = Math.hypot(x, y) || 1; return [-y / l, x / l]; };
  return path.map((p, i) => {
    const a = closed || i > 0 ? normal((i + n - 1) % n, i) : normal(i, i + 1), b = closed || i < n - 1 ? normal(i, (i + 1) % n) : a, f = Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + ((a[0] + b[0]) / f) * d, p[1] + ((a[1] + b[1]) / f) * d];
  });
}

interface Pile { kind: Kind; patch?: Patch; seen: Map<string, number>; position: number[]; normal: number[]; uv: number[]; tint: number[]; open: number[]; index: number[] }

export class Mason {
  triangles = 0;
  private readonly piles = new Map<string, Pile>(); private readonly names = new Map<Patch, number>();
  private readonly out: Out; readonly frame: Frame; private readonly paint: Painter;
  constructor(out: Out, frame: Frame, paint: Painter) { this.out = out; this.frame = frame; this.paint = paint; }

  /** Flat convex face, corners against the clock seen from outside. */
  face(corners: Vec3[], look: Look) { for (let i = 2; i < corners.length; i++) this.tri(corners[0], corners[i - 1], corners[i], look); }

  tri(a: Vec3, b: Vec3, c: Vec3, look: Look) {
    const w = cross(sub(b, a), sub(c, a)), l = Math.hypot(...w);
    if (l < 1e-5) return;
    // Long pieces are halved at their longest edge; neighbours share that edge, so they are halved in the same place.
    const edges = [Math.hypot(b[0] - a[0], b[2] - a[2]), Math.hypot(c[0] - b[0], c[2] - b[2]), Math.hypot(a[0] - c[0], a[2] - c[2])], long = Math.max(...edges);
    if (long > 12) {
      const [p, q, r] = long === edges[0] ? [a, b, c] : long === edges[1] ? [b, c, a] : [c, a, b], h: Vec3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      this.tri(p, h, r, look); this.tri(h, q, r, look); return;
    }
    const n: Vec3 = [w[0] / l, w[1] / l, w[2] / l], m: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], { angle } = this.frame;
    const paint: Paint = look.paint ?? (look.tint ? { tint: look.tint } : this.paint(look.kind, m, n)), patch = 'patch' in paint ? paint.patch : undefined;
    if (patch && !this.names.has(patch)) this.names.set(patch, this.names.size);
    // In pieces of 16 m, so that each lands in the cell it stands in.
    const [x, z] = toWorld(this.frame, m[0], m[2]), key = `${look.kind},${patch ? this.names.get(patch) : -1},${Math.floor(x / 16)},${Math.floor(z / 16)}`;
    let pile = this.piles.get(key);
    if (!pile) this.piles.set(key, pile = { kind: look.kind, patch, seen: new Map(), position: [], normal: [], uv: [], tint: [], open: [], index: [] });
    for (const p of [a, b, c]) {
      const open = Math.round(Math.max(0, Math.min(255, typeof look.open === 'function' ? look.open(p) : look.open ?? 255))), colour = look.tints ? look.tints(p) : paint.tint ?? [255, 255, 255];
      const id = `${p.map((v) => Math.round(v * 1000))},${n.map((v) => Math.round(v * 100))},${colour},${open}`;
      let at = pile.seen.get(id);
      if (at === undefined) {
        pile.seen.set(id, at = pile.position.length / 3);
        const [px, pz] = toWorld(this.frame, p[0], p[2]);
        pile.position.push(px, p[1], pz); pile.normal.push(n[0] * Math.cos(angle) - n[2] * Math.sin(angle), n[1], n[0] * Math.sin(angle) + n[2] * Math.cos(angle));
        if ('patch' in paint) pile.uv.push(...paint.uv(p));
        pile.tint.push(...colour); pile.open.push(open);
      }
      pile.index.push(at);
    }
    this.triangles++;
  }

  finish() {
    for (const p of this.piles.values()) this.out.add({ kind: p.kind, position: Float32Array.from(p.position), normal: Float32Array.from(p.normal), index: Uint32Array.from(p.index), tint: Uint8Array.from(p.tint), open: Uint8Array.from(p.open), ...(p.patch ? { uv: Float32Array.from(p.uv) } : {}) }, p.patch);
    this.piles.clear();
  }

  /** Joins two rings of the same length; `a` is the outer or lower one. */
  rings(a: Vec3[], b: Vec3[], look: Look, closed = true) { const n = a.length; for (let i = closed ? 0 : 1; i < n; i++) { const p = closed ? i : i - 1, q = closed ? (i + 1) % n : i; this.face([a[p], a[q], b[q], b[p]], look); } }

  /** Wall with holes. Its top may slope: `corners` names the positions where the slope changes. */
  wall(on_: Plane, a0: number, a1: number, y0: number, top: number | ((a: number) => number), holes: Hole[], look: Look, corners: number[] = [], rows: number[] = []) {
    const high = typeof top === 'number' ? () => top : top, tidy = (v: number) => Math.round(v * 1e4) / 1e4;
    const xs = [...new Set([a0, a1, ...corners, ...holes.flatMap((h) => h.ring.map((p) => p[0]))].map(tidy))].filter((a) => a >= a0 - 1e-4 && a <= a1 + 1e-4).sort((a, b) => a - b);
    const above = (h: Hole, a: number) => { let y = h.low; for (let i = 1; i < h.ring.length; i++) { const p = h.ring[i], q = h.ring[(i + 1) % h.ring.length], lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]); if (a < lo - 1e-3 || a > hi + 1e-3) continue; y = Math.max(y, hi - lo < 1e-4 ? Math.min(p[1], q[1]) : p[1] + (q[1] - p[1]) * Math.max(0, Math.min(1, (a - p[0]) / (q[0] - p[0])))); } return y; };
    // First all solid pieces, then every upright line gets the heights of both its neighbours: no cracks.
    const pieces: [i: number, l0: number, l1: number, r0: number, r1: number][] = [], marks = xs.map(() => new Set<number>());
    for (let i = 0; i + 1 < xs.length; i++) {
      const l = xs[i], r = xs[i + 1], mid = (l + r) / 2, cut = holes.filter((h) => { const all = h.ring.map((p) => p[0]); return mid > Math.min(...all) && mid < Math.max(...all); }).sort((a, b) => a.low - b.low);
      let lo = y0, ro = y0;
      const put = (l1: number, r1: number) => { if (l1 - lo > 1e-3 || r1 - ro > 1e-3) { pieces.push([i, lo, l1, ro, r1]); marks[i].add(tidy(lo)).add(tidy(l1)); marks[i + 1].add(tidy(ro)).add(tidy(r1)); } };
      for (const h of cut) { if (h.low > y0) put(h.low, h.low); lo = above(h, l); ro = above(h, r); }
      put(high(l), high(r));
    }
    for (const m of marks) for (const y of rows) m.add(tidy(y));
    for (const [i, l0, l1, r0, r1] of pieces) {
      const line = (m: Set<number>, from: number, to: number) => [from, ...[...m].filter((y) => y > from + 2e-3 && y < to - 2e-3).sort((a, b) => a - b), ...(to > from + 1e-3 ? [to] : [])];
      const L = line(marks[i], l0, l1), R = line(marks[i + 1], r0, r1), share = (list: number[], k: number) => (list.length < 2 ? 1 : (list[k] - list[0]) / (list[list.length - 1] - list[0]));
      for (let p = 0, q = 0; p + 1 < L.length || q + 1 < R.length;) {
        const right = p + 1 >= L.length || (q + 1 < R.length && share(R, q + 1) <= share(L, p + 1)), a = on(on_, xs[i], L[p]), b = on(on_, xs[i + 1], R[q]);
        if (right) this.tri(a, b, on(on_, xs[i + 1], R[++q]), look); else this.tri(a, b, on(on_, xs[i], L[++p]), look);
      }
    }
  }

  /** Steps of a splayed opening: each goes `deep` metres in, then `narrow` metres towards the middle. Returns what is left open and how deep it lies. */
  splay(on_: Plane, hole: Hole, steps: [deep: number, narrow: number][], look: Look, start = 0, dark = 130, sill = 0.12): { hole: Hole; d: number } {
    let d = start, h = hole; const all = steps.reduce((s, [q]) => s + q, 0) || 1, shade = (deep: number) => 235 - (235 - dark) * Math.min(1, (start - deep) / all);
    for (const [deep, narrow] of steps) {
      const a = h.ring.map((p) => on(on_, p[0], p[1], d)), b = h.ring.map((p) => on(on_, p[0], p[1], d - deep)), from = shade(d), to = shade(d - deep), n = on_.n, o = on_.o, here = d;
      this.rings(a, b, { ...look, open: (p) => { const q = (p[0] - o[0]) * n[0] + (p[2] - o[2]) * n[2]; return from + (to - from) * Math.max(0, Math.min(1, (here - q) / deep)); } });
      d -= deep;
      if (narrow > 0) { const next = inset(h, narrow, Math.min(narrow, sill)); this.rings(b, next.ring.map((p) => on(on_, p[0], p[1], d)), { ...look, open: to }); h = next; }
    }
    return { hole: h, d };
  }
  /** Closes an opening at a depth, for glass or the back of a niche. */
  fill(on_: Plane, hole: Hole, d: number, look: Look) { const [a, b, ...rest] = hole.ring.map((p) => on(on_, p[0], p[1], d)); this.face([b, ...rest, a], look); }

  /** Bar with three visible sides along a line of points; `out` says for each point where its front looks. */
  rib(points: Vec3[], out: Vec3[], width: number, thick: number, look: Look) {
    const rows = points.map((p, i) => { const t = unit(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)])), b = unit(cross(out[i], t)), top = along(p, out[i], thick); return [along(p, b, -width / 2), along(top, b, -width / 2), along(top, b, width / 2), along(p, b, width / 2)]; });
    for (let i = 1; i < rows.length; i++) for (let k = 0; k < 3; k++) this.face([rows[i - 1][k], rows[i][k], rows[i][k + 1], rows[i - 1][k + 1]], look);
  }
  /** A rib that lies on an upright plane. */
  bar(on_: Plane, path: P2[], width: number, d: number, thick: number, look: Look) { this.rib(path.map(([a, y]) => on(on_, a, y, d)), path.map(() => on_.n), width, thick, look); }

  /** Pointed window: splay, glass, upright bars and arches between them. Bars end where the arch begins to close. */
  window(on_: Plane, hole: Hole, { stone, glass, steps, lights = 1, rows = [], bar = 0.16 }: { stone: Look; glass: Look; steps: [number, number][]; lights?: number; rows?: number[]; bar?: number }) {
    const { hole: h, d } = this.splay(on_, hole, steps, stone), l = h.ring[0][0], r = h.ring[1][0], w = (r - l) / lights, spring = h.ring[2][1], head = h.ring.length > 4;
    this.fill(on_, h, d, glass);
    const inner = { ...stone, open: 170 }, under = (a: number) => { let y = spring; for (let i = 2; i < h.ring.length - 1; i++) { const p = h.ring[i], q = h.ring[i + 1]; if ((a - p[0]) * (a - q[0]) <= 0 && p[0] !== q[0]) y = p[1] + ((q[1] - p[1]) * (a - p[0])) / (q[0] - p[0]); } return y; };
    for (let i = 1; i < lights; i++) this.bar(on_, [[l + w * i, h.low], [l + w * i, head ? Math.min(under(l + w * i), spring + w * 0.2) : spring]], bar, d, bar, inner);
    for (const y of rows) this.bar(on_, [[r, y], [l, y]], bar * 0.6, d, bar * 0.6, inner);
    if (head && lights > 1) {
      for (let i = 0; i < lights; i++) { const small = arch(l + w * (i + 0.5), w / 2, spring - 0.01, spring + w * 0.1, w * 0.75, 3).ring.slice(2); this.bar(on_, small, bar * 0.8, d, bar * 0.8, inner); }
      // Each half has its own arch, with a ring in the middle above.
      if (lights >= 4) for (const s of [-1, 1]) this.bar(on_, arch((l + r) / 2 + (s * (r - l)) / 4, (r - l) / 4, spring, spring + w * 0.2, (r - l) * 0.38, 5).ring.slice(2), bar, d, bar, inner);
      const c = (l + r) / 2, top = under(c), size = (r - l) * 0.15, mid = top - size * 2.1;
      if (size > 0.2) this.bar(on_, Array.from({ length: 13 }, (_, i): P2 => [c + size * Math.cos((i * Math.PI) / 6), mid + size * Math.sin((i * Math.PI) / 6)]), bar * 0.8, d, bar * 0.8, inner);
    }
  }

  /** Profile swept along an outline: points [out, height] from below to above. */
  moulding(path: P2[], profile: P2[], look: Look, closed = true) {
    const rows = profile.map(([d, y]) => grow(path, d, closed).map(([u, v]): Vec3 => [u, y, v]));
    for (let i = 1; i < rows.length; i++) this.rings(rows[i - 1], rows[i], profile[i][0] > profile[i - 1][0] + 0.02 && typeof look.open !== 'function' ? { ...look, open: (look.open ?? 255) * 0.65 } : look, closed);
    if (!closed) for (const [k, flip] of [[0, false], [path.length - 1, true]] as const) { const end = rows.map((r) => r[k]); this.face(flip ? end : end.reverse(), look); }
  }
  /** String course: slope below, slope above that lets the rain off. */
  course(path: P2[], y: number, out: number, high: number, look: Look, closed = true) { this.moulding(path, [[0, y], [out * 0.45, y + high * 0.2], [out, y + high * 0.45], [out, y + high * 0.65], [0, y + high]], look, closed); }
  /** Outlines of the same length on top of each other, with a lid when `lid` is set. */
  loft(levels: { path: P2[]; y: number }[], look: Look, lid = true) {
    const rows = levels.map(({ path, y }) => path.map(([u, v]): Vec3 => [u, y, v]));
    for (let i = 1; i < rows.length; i++) this.rings(rows[i - 1], rows[i], look);
    if (lid) this.face(rows[rows.length - 1], look);
  }
  prism(path: P2[], y0: number, y1: number, look: Look) { this.loft([{ path, y: y0 }, { path, y: y1 }], look); }
  /** Slate spire over an outline, up to a point. A slight kick at the eaves throws the rain clear. */
  cone(path: P2[], y: number, tip: Vec3, look: Look, kick = 0.12) {
    const h = tip[1] - y, foot = grow(path, kick), at = (t: number) => path.map(([u, v]): Vec3 => [u + (tip[0] - u) * t, y + h * t, v + (tip[2] - v) * t]), low = foot.map(([u, v]): Vec3 => [u, y - 0.05, v]), one = at(0.09);
    this.rings(path.map(([u, v]): Vec3 => [u, y - 0.12, v]), low, { ...look, open: 120 }); this.rings(low, one, look);
    for (let i = 0; i < path.length; i++) this.tri(one[i], one[(i + 1) % path.length], tip, look);
  }
  /** Pole of dark iron with a small ball, which alone has the given look. */
  finial(u: number, v: number, y: number, high: number, ball: number, gilt: Look) {
    ball *= 0.75; const look: Look = { kind: 'metal', tint: [44, 44, 46] }, thin = ball * 0.3, mid = y + high * 0.45;
    this.loft([{ path: ngon(u, v, thin * 1.6, 4), y: y - 0.3 }, { path: ngon(u, v, thin, 4), y: mid - ball }], look, false);
    this.loft([[thin, -1], [ball * 0.85, -0.5], [ball, 0], [ball * 0.85, 0.5], [thin, 1]].map(([r, t]) => ({ path: ngon(u, v, r, 6), y: mid + ball * t })), gilt, false);
    this.cone(ngon(u, v, thin, 4), mid + ball, [u, y + high, v], look, 0);
  }
  /** Small turret: corbel, shaft with dark slits, eaves, spire. */
  turret(u: number, v: number, half: number, y: { foot: number; shaft: number; eaves: number; tip: number; top: number }, stone: Look, roof: Look, metal: Look, sides = 8) {
    const path = ngon(u, v, half, sides);
    this.loft([{ path: ngon(u, v, half * 0.25, sides), y: y.foot }, { path: ngon(u, v, half * 0.6, sides), y: y.foot + (y.shaft - y.foot) * 0.45 }, { path: ngon(u, v, half * 1.1, sides), y: y.shaft - 0.12 }, { path: ngon(u, v, half * 1.1, sides), y: y.shaft }, { path, y: y.shaft + 0.08 }], { ...stone, open: 150 }, false);
    const tall = y.eaves - y.shaft;
    for (let i = 0; i < sides; i++) {
      const p = plane(path[i], path[(i + 1) % sides]), w = Math.hypot(path[(i + 1) % sides][0] - path[i][0], path[(i + 1) % sides][1] - path[i][1]), slit = arch(w / 2, w * 0.27, y.shaft + tall * 0.3, y.shaft + tall * 0.68, w * 0.4, 2);
      if (tall > 1 && w > 0.4) { this.wall(p, 0, w, y.shaft + 0.08, y.eaves, [slit], stone); const s = this.splay(p, slit, [[0.1, 0]], stone); this.fill(p, s.hole, s.d, { kind: stone.kind, tint: [24, 22, 21], open: 90 }); } else this.wall(p, 0, w, y.shaft + 0.08, y.eaves, [], stone);
    }
    this.course(path, y.eaves - 0.18, 0.1, 0.2, stone);
    this.cone(path, y.eaves, [u, y.tip, v], roof, 0.12);
    if (y.top > y.tip) this.finial(u, v, y.tip, y.top - y.tip, Math.min(0.16, half * 0.2), metal);
  }
  /** Square pinnacle with a gable on each side and a slim stone spire. */
  pinnacle(u: number, v: number, half: number, y0: number, shaft: number, tip: number, look: Look) {
    const path = rect(u - half, u + half, v - half, v + half); this.loft([{ path, y: y0 }, { path, y: shaft }], look, false);
    for (let i = 0; i < 4; i++) { const a = path[i], b = path[(i + 1) % 4], p = plane(a, b), w = half * 2; this.face([on(p, -0.05, shaft, 0.07), on(p, w + 0.05, shaft, 0.07), on(p, w / 2, shaft + half * 2.4, 0.07)], look); this.face([on(p, -0.05, shaft, 0.07), on(p, w / 2, shaft + half * 2.4, 0.07), on(p, w / 2, shaft + half * 2.4, -half)], look); this.face([on(p, w / 2, shaft + half * 2.4, 0.07), on(p, w + 0.05, shaft, 0.07), on(p, w / 2, shaft + half * 2.4, -half)], look); }
    this.course(path, shaft - 0.12, 0.07, 0.14, look);
    this.cone(rect(u - half * 0.72, u + half * 0.72, v - half * 0.72, v + half * 0.72), shaft + half * 0.4, [u, tip, v], look, 0);
    const knob = half * 0.3, at = shaft + (tip - shaft) * 0.88; this.loft([[0.4, -1], [1, 0], [0.4, 1]].map(([r, t]) => ({ path: ngon(u, v, knob * r, 4), y: at + knob * t })), look);
  }
  /** Battlements along a closed outline, standing inwards from it by `thick`. */
  battlement(path: P2[], y: number, { merlon, gap, high, thick }: { merlon: number; gap: number; high: number; thick: number }, look: Look, skip: (u: number, v: number) => boolean = () => false) {
    for (let i = 0; i < path.length; i++) {
      const a = path[i], b = path[(i + 1) % path.length], p = plane(a, b), w = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round((w + gap) / (merlon + gap))), each = (w + gap) / n;
      for (let k = 0; k < n; k++) {
        const s = k * each, e = s + each - gap, c = on(p, (s + e) / 2, 0); if (skip(c[0], c[2])) continue;
        const foot = [on(p, s, 0, 0), on(p, e, 0, 0), on(p, e, 0, -thick), on(p, s, 0, -thick)].map((q): P2 => [q[0], q[2]]);
        this.loft([{ path: foot, y }, { path: foot, y: y + high - 0.16 }, { path: grow(foot, 0.06), y: y + high - 0.13 }, { path: grow(foot, 0.06), y: y + high - 0.06 }, { path: grow(foot, -thick * 0.3), y: y + high }], look);
      }
    }
  }
  /** Plain standing figure in a long robe: a silhouette, no portrait. */
  figure(u: number, v: number, y: number, high: number, look: Look) {
    const level = (t: number, r: number, q = r * 0.75) => ({ path: cutRect(u, v, r * high, q * high, Math.min(r, q) * high * 0.6), y: y + t * high });
    this.loft([level(0, 0.16), level(0.35, 0.125), level(0.62, 0.13), level(0.78, 0.15), level(0.83, 0.06), level(0.87, 0.065), level(0.95, 0.07), level(1, 0.03)], look);
  }
  /** Small gabled roof from one spot to another, closed below. */
  saddle(from: P2, to: P2, half: number, eaves: number, ridge: number, look: Look) {
    const p = plane(from, to), w = Math.hypot(to[0] - from[0], to[1] - from[1]), a = on(p, 0, eaves, half), b = on(p, w, eaves, half), c = on(p, w, eaves, -half), d = on(p, 0, eaves, -half), e = on(p, 0, ridge), f = on(p, w, ridge);
    this.face([a, b, f, e], look); this.face([c, d, e, f], look); this.face([b, c, f], look); this.face([d, a, e], look); this.face([d, c, b, a], { ...look, open: 90 });
  }
}

/** Calls `visit` for every square of `step` metres whose middle lies in the outline (corner points in the frame) moved out by `reach`. */
export function over(frame: Frame, path: P2[], reach: number, step: number, visit: (x: number, z: number, u: number, v: number) => void) {
  const all = path.map(([u, v]) => toWorld(frame, u, v)), low = [0, 1].map((k) => Math.min(...all.map((p) => p[k])) - reach), high = [0, 1].map((k) => Math.max(...all.map((p) => p[k])) + reach);
  for (let z = Math.floor(low[1] / step) * step + step / 2; z < high[1]; z += step) for (let x = Math.floor(low[0] / step) * step + step / 2; x < high[0]; x += step) { const [u, v] = toLocal(frame, x, z); if (away(path, u, v) <= reach) visit(x, z, u, v); }
}
/** Distance from an outline, 0 inside. */
export function away(path: P2[], u: number, v: number): number {
  let inside = false, best = Infinity;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const [ax, ay] = path[j], [bx, by] = path[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy)));
    if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
    best = Math.min(best, Math.hypot(ax + dx * t - u, ay + dy * t - v));
  }
  return inside ? 0 : best;
}

/** What the photo shows of one side, straight on, and how to find a point of the building in it. */
export interface Side { shot: Shot; plane: Plane; a0: number; y1: number; wide: number; tall: number; texel: number }
export async function photograph(photo: Photo, frame: Frame, on_: Plane, a0: number, a1: number, y0: number, y1: number, texel: number, behind: number, before: number): Promise<Side> {
  const c = Math.cos(frame.angle), s = Math.sin(frame.angle), turn = (d: Vec3): Vec3 => [d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c], o = on(on_, a0, y0), [x, z] = toWorld(frame, o[0], o[2]);
  const shot = await photo.look({ origin: [x, y0, z], right: turn(on_.r), up: [0, 1, 0], n: turn(on_.n), width: a1 - a0, height: y1 - y0, texel, behind, before });
  return { shot, plane: on_, a0, y1, wide: a1 - a0, tall: y1 - y0, texel };
}
export const place = ({ plane: p, a0, y1, wide, tall }: Side) => (q: Vec3): P2 => [((q[0] - p.o[0]) * p.r[0] + (q[2] - p.o[2]) * p.r[2] - a0) / wide, (y1 - q[1]) / tall];

/** Fills what is not known from its surroundings: halves the picture until there are no holes, then comes back. */
export function mend(data: Float32Array, known: Uint8Array, w: number, h: number, depth = 3): void {
  if (w < 2 && h < 2) return;
  const W = Math.max(1, (w + 1) >> 1), H = Math.max(1, (h + 1) >> 1), small = new Float32Array(W * H * depth), some = new Uint8Array(W * H), count = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (known[y * w + x]) { const to = (y >> 1) * W + (x >> 1); count[to]++; for (let k = 0; k < depth; k++) small[to * depth + k] += data[(y * w + x) * depth + k]; }
  for (let i = 0; i < count.length; i++) if (count[i]) { some[i] = 1; for (let k = 0; k < depth; k++) small[i * depth + k] /= count[i]; }
  mend(small, some, W, H, depth);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!known[y * w + x]) {
    const fx = Math.max(0, Math.min(W - 1, x / 2 - 0.25)), fy = Math.max(0, Math.min(H - 1, y / 2 - 0.25)), i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, i1 = Math.min(W - 1, i + 1), j1 = Math.min(H - 1, j + 1);
    for (let k = 0; k < depth; k++) data[(y * w + x) * depth + k] = (small[(j * W + i) * depth + k] * (1 - a) + small[(j * W + i1) * depth + k] * a) * (1 - b) + (small[(j1 * W + i) * depth + k] * (1 - a) + small[(j1 * W + i1) * depth + k] * a) * b;
  }
}
/** Average over a square of 2r + 1 dots, twice, which looks round enough. */
export function blur(data: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (from: Float32Array, n: number, m: number, step: number, next: number) => { const to = new Float32Array(from.length); for (let j = 0; j < m; j++) { let sum = 0; const at = (i: number) => from[Math.max(0, Math.min(n - 1, i)) * step + j * next]; for (let i = -r; i <= r; i++) sum += at(i); for (let i = 0; i < n; i++) { to[i * step + j * next] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); } } return to; };
  let d = data; for (let k = 0; k < 2; k++) d = pass(pass(d, w, h, 1, w), h, w, w, 1);
  return d;
}
export const toLinear = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const toBytes = (v: number) => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));

/** Fixed noise: the same place always gives the same number, 0 to 1. */
export const chance = (a: number, b: number, seed: number) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(seed, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); h = Math.imul(h ^ (h >>> 16), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
export function noise(x: number, y: number, seed: number) { const i = Math.floor(x), j = Math.floor(y), s = (t: number) => t * t * (3 - 2 * t), a = s(x - i), b = s(y - j); return (chance(i, j, seed) * (1 - a) + chance(i + 1, j, seed) * a) * (1 - b) + (chance(i, j + 1, seed) * (1 - a) + chance(i + 1, j + 1, seed) * a) * b; }

/** What time does to a wall. Shares are 0 to 1; `ledges` are heights that water runs down from and soot gathers under. */
export interface Age { ledges: number[]; /** Difference between blocks. */ blocks: number; /** Dirt under ledges. */ dirt: number; /** Fine upright streaks and slow clouds. */ rain: number; /** Height of a course of stones. */ course?: number; seed?: number }
export function aged(a: number, y: number, texel: number, { ledges, blocks, dirt, rain, course = 0.4, seed = 1 }: Age): number {
  const row = Math.floor(y / course), long = course * (1.6 + 1.1 * chance(row, 0, seed)), at = a / long + chance(row, 1, seed), stone = chance(row, Math.floor(at), seed + 2), fine = y - row * course < texel || (at - Math.floor(at)) * long < texel;
  let t = Math.exp((stone - 0.5) * 2 * blocks) * (stone > 0.95 ? 1 + blocks * 1.6 : 1) * (fine ? 1 - blocks * 0.4 : 1);
  t *= Math.exp((noise(a * 4.5, y * 0.35, seed + 3) - 0.5) * 1.1 * rain + (noise(a * 0.45, y * 0.22, seed + 4) - 0.5) * 1.2 * rain);
  let worst = 0;
  for (const l of ledges) {
    const d = l - y; if (d < 0 || d > 5) continue;
    const n = noise(a * 2.6, l, seed + 5) * 0.6 + noise(a * 0.8, l, seed + 6) * 0.4, reach = 0.5 + 6.5 * n * n;
    worst = Math.max(worst, Math.max(0, 1 - d / reach) * (0.45 + 0.55 * n), d < 0.45 ? 0.75 - d : 0);
  }
  return t * (1 - Math.min(0.85, worst * dirt));
}
/** Aged stone, slate or tiles where the photo shows nothing useful. One picture serves all sides: across is u or v, whichever runs along the face. */
export function agedPatch(a0: number, a1: number, y0: number, y1: number, texel: number, mean: RGB, age: Age): { patch: Patch; uv(p: Vec3): P2; along(n: Vec3): Paint } {
  const w = Math.round((a1 - a0) / texel), h = Math.round((y1 - y0) / texel), rgb = new Uint8Array(w * h * 3), base = mean.map(toLinear);
  for (let i = 0; i < w * h; i++) { const t = aged(a0 + ((i % w) + 0.5) * texel, y1 - (Math.floor(i / w) + 0.5) * texel, texel, age); for (let k = 0; k < 3; k++) rgb[i * 3 + k] = toBytes(base[k] * t); }
  const patch = { w, h, rgb }, by = (k: 0 | 2) => ({ patch, uv: (p: Vec3): P2 => [(p[k] - a0) / (a1 - a0), (y1 - p[1]) / (y1 - y0)] }), u = by(0), v = by(2);
  return { ...u, along: (n) => (Math.abs(n[0]) > Math.abs(n[2]) ? v : u) };
}

/**
 * Colour of a stone wall without the light of that day. Each side was lit evenly, by sun or by sky, so its own middle brightness
 * stands for the `mean` colour. Slow changes over `flat` metres are light and mostly go; `soft` is the smallest detail kept, in metres.
 */
export function stonePatch(side: Side, mean: RGB, { soft = 0, flat = 0, keep = 1, low = 0.35, high = 1.7, hide = () => false, age }: { age?: Age; soft?: number; flat?: number; keep?: number; low?: number; high?: number; hide?(a: number, y: number, depth: number): boolean }): Patch {
  const { shot: { w, h, rgb, depth, known }, a0, y1, texel } = side, light = new Float32Array(w * h * 3), good = new Uint8Array(w * h), grey: number[] = [];
  for (let i = 0; i < w * h; i++) if (known[i] && !hide(a0 + ((i % w) + 0.5) * texel, y1 - (Math.floor(i / w) + 0.5) * texel, depth[i])) { good[i] = 1; for (let k = 0; k < 3; k++) light[i * 3 + k] = toLinear(rgb[i * 3 + k]); grey.push(light[i * 3] * 0.3 + light[i * 3 + 1] * 0.6 + light[i * 3 + 2] * 0.1); }
  if (!grey.length) return { w: 1, h: 1, rgb: Uint8Array.from(mean) };
  grey.sort((a, b) => a - b); mend(light, good, w, h);
  const usual = grey[grey.length >> 1], sum = [0, 0, 0]; for (let i = 0; i < w * h; i++) if (good[i]) for (let k = 0; k < 3; k++) sum[k] += light[i * 3 + k];
  let tone = new Float32Array(w * h); for (let i = 0; i < w * h; i++) tone[i] = Math.log(Math.max(0.05, (light[i * 3] * 0.3 + light[i * 3 + 1] * 0.6 + light[i * 3 + 2] * 0.1) / usual));
  if (soft) tone = Float32Array.from(blur(tone, w, h, Math.max(1, Math.round(soft / texel / 2))));
  if (flat) { const slow = blur(tone, w, h, Math.round(flat / texel / 2)); for (let i = 0; i < tone.length; i++) tone[i] -= slow[i] * 0.45; }
  const out = new Uint8Array(w * h * 3), all = sum[0] + sum[1] + sum[2];
  for (let i = 0; i < w * h; i++) {
    const t = Math.max(low, Math.min(high, Math.exp(tone[i] * keep))) * (age ? aged(a0 + ((i % w) + 0.5) * texel, y1 - (Math.floor(i / w) + 0.5) * texel, texel, age) : 1), own = light[i * 3] + light[i * 3 + 1] + light[i * 3 + 2] + 1e-4;
    // A little of the photo's own hue against the usual hue of this side.
    for (let k = 0; k < 3; k++) out[i * 3 + k] = toBytes(toLinear(mean[k]) * t * Math.max(0.85, Math.min(1.15, ((light[i * 3 + k] / own) * all) / sum[k])));
  }
  return { w, h, rgb: out };
}
