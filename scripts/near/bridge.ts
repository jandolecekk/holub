/**
 * Bridges and river walls. The city model has the bridge as a clean solid with parapets, kerbs, arches and piers; it gets photographed
 * paving on top, weathered stone at the sides, and cap stones. It is lifted a little, so that its roadway lies where the photo has it.
 * The vaults are part of it: src/city/meshes.ts must not draw its own where the near city stands.
 */
import { blocks, clamp, groundAt, roadway, smooth, type Ground } from './shadows.ts';
import type { Kind } from '../../src/city/near/format.ts';
import { agedPatch, type RGB } from './masonry.ts';
import { KNIGHT } from './statues.ts';
import type { Build, Out, Patch, Site, Vec3 } from './types.ts';

const LONG = 24, SHARP = 8, TALL = 18, FLOOR = -2;
type Look = (x: number, z: number) => Ground;

export const build: Build = async (site, out) => {
  const squares = new Map<string, Ground>(), name = (x: number, z: number) => `${Math.floor(x / 192)},${Math.floor(z / 192)}`;
  for (const [x, z] of blocks(site, 24)) if (!squares.has(name(x, z))) squares.set(name(x, z), await groundAt(site, x + 1, z + 1));
  const first = [...squares.values()][0];
  if (!first) return;
  const ground: Look = (x, z) => squares.get(name(x, z)) ?? first;
  stone(site, out, ground); clear(site, out, ground); quays(site, out, ground); banks(site, out, ground);
};

// --- Weathered stone ---------------------------------------------------------------------------------------------------------

/** The dark tone of the bridge tower, which is of the same stone and age. */
const STONE: RGB = [62, 62, 60], CAP: RGB = [96, 97, 96];
/** Weathered stone for 24 m of wall, from TALL metres down to FLOOR: courses, blocks, streaks from the ledges, and a dark wet foot. */
function weathered(seed: number, ledges: number[]): Patch {
  const { patch } = agedPatch(0, LONG, FLOOR, TALL, 0.1, STONE, { ledges, blocks: 0.24, dirt: 0.55, rain: 0.6, course: 0.42, seed });
  for (let r = 0; r < patch.h; r++) { const y = TALL - ((r + 0.5) / patch.h) * (TALL - FLOOR), wet = 1 - smooth(1.4, 3.2, y); if (wet > 0) for (let c = 0; c < patch.w * 3; c++) { const k = r * patch.w * 3 + c; patch.rgb[k] = Math.round(patch.rgb[k] * (1 - (c % 3 === 1 ? 0.22 : 0.34) * wet)); } }
  return patch;
}

// --- The solid ---------------------------------------------------------------------------------------------------------------

/** Cuts a convex polygon at x = `at` and keeps the side from there on (1) or up to there (-1). */
function clip(poly: Vec3[], at: number, side: 1 | -1): Vec3[] {
  const out: Vec3[] = [];
  poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], u = (a[0] - at) * side, v = (b[0] - at) * side; if (u >= 0) out.push(a); if (u >= 0 !== v >= 0) { const t = u / (u - v); out.push([at, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); } });
  return out;
}
const normalOf = ([a, b, c]: Vec3[]): Vec3 => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); return l < 1e-9 ? [0, 0, 0] : [n[0] / l, n[1] / l, n[2] / l]; };

/** Tells whether a point lies inside a set of closed solids, by counting surfaces above it. */
function insider(p: Float32Array) {
  const CELL = 4, map = new Map<number, number[]>(), key = (x: number, z: number) => (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(z / CELL) + 5000;
  for (let t = 0; t < p.length; t += 9) for (let x = Math.floor(Math.min(p[t], p[t + 3], p[t + 6]) / CELL); x * CELL <= Math.max(p[t], p[t + 3], p[t + 6]); x++) for (let z = Math.floor(Math.min(p[t + 2], p[t + 5], p[t + 8]) / CELL); z * CELL <= Math.max(p[t + 2], p[t + 5], p[t + 8]); z++) { const k = key(x * CELL, z * CELL), list = map.get(k); if (list) list.push(t); else map.set(k, [t]); }
  return (x: number, y: number, z: number) => {
    let over = 0;
    for (const t of map.get(key(x, z)) ?? []) {
      const area = (p[t + 3] - p[t]) * (p[t + 8] - p[t + 2]) - (p[t + 6] - p[t]) * (p[t + 5] - p[t + 2]);
      if (Math.abs(area) < 1e-7) continue;
      const v = ((x - p[t]) * (p[t + 8] - p[t + 2]) - (p[t + 6] - p[t]) * (z - p[t + 2])) / area, w = ((p[t + 3] - p[t]) * (z - p[t + 2]) - (x - p[t]) * (p[t + 5] - p[t + 2])) / area;
      if (v >= 0 && w >= 0 && v + w < 1 && p[t + 1] * (1 - v - w) + p[t + 4] * v + p[t + 7] * w > y) over++;
    }
    return over % 2 === 1;
  };
}

class Pile {
  readonly position: number[] = []; readonly normal: number[] = []; readonly uv: number[] = []; readonly open: number[] = []; readonly tint: number[] = [];
  polygon(poly: Vec3[], n: Vec3, uv: (p: Vec3) => [number, number], open: (p: Vec3) => number, tint = 255) {
    for (let i = 2; i < poly.length; i++) for (const p of [poly[0], poly[i - 1], poly[i]]) { this.position.push(...p); this.normal.push(...n); this.uv.push(...uv(p)); this.open.push(Math.round(clamp(open(p), 0.05, 1) * 255)); this.tint.push(tint, tint, tint); }
  }
  give(out: Out, kind: Kind, patch: Patch) { const n = this.position.length / 3; if (n) out.add({ kind, position: Float32Array.from(this.position), normal: Float32Array.from(this.normal), uv: Float32Array.from(this.uv), open: Uint8Array.from(this.open), tint: Uint8Array.from(this.tint), index: Uint32Array.from({ length: n }, (_, i) => i) }, patch); }
}

function stone(site: Site, out: Out, ground: Look) {
  const inside = insider(site.bridges), sections = new Map<number, { deck: Vec3[][]; wall: Vec3[][]; cap: Vec3[][] }>(), p = site.bridges;
  for (let t = 0; t < p.length; t += 9) {
    let poly: Vec3[] = [0, 3, 6].map((k) => [p[t + k], p[t + k + 1], p[t + k + 2]]);
    const mid: Vec3 = [0, 1, 2].map((k) => (poly[0][k] + poly[1][k] + poly[2][k]) / 3) as Vec3, high = Math.max(...poly.map((v) => v[1]));
    if (!poly.some((v) => site.wanted(v[0], v[2])) && !site.wanted(mid[0], mid[2])) continue;
    let n = normalOf(poly);
    if (!n[0] && !n[1] && !n[2]) continue;
    const within = [1, -1].map((s) => inside(mid[0] + n[0] * 0.04 * s + 0.0013, mid[1] + n[1] * 0.04 * s, mid[2] + n[2] * 0.04 * s + 0.0007));
    const near = ground(mid[0], mid[2]), top = near.height(mid[0], mid[2]) - near.lift(mid[0], mid[2]), way = Math.abs(n[1]) > 0.85 && near.bridge(mid[0], mid[2]) && Math.abs(mid[1] - top) < 0.45;
    // Gutters and strips of the roadway are thin solids that touch others, there the test fails: a roadway looks up.
    if (way ? n[1] < 0 : within[0] && !within[1]) { poly = [poly[0], poly[2], poly[1]]; n = [-n[0], -n[1], -n[2]]; }
    else if (!way && within[0] && within[1] && high - Math.min(...poly.map((v) => v[1])) > 0.4) continue; // between two solids that touch
    // The bed of the river hides what lies below it.
    if (high < Math.min(0.5, site.heights.ground(mid[0], mid[2]) - 0.1)) continue;
    const g = ground(mid[0], mid[2]), over = mid[1] + g.lift(mid[0], mid[2]) - g.height(mid[0], mid[2]), road = g.bridge(mid[0], mid[2]);
    const sort = n[1] > 0.85 && road && over > 0.5 && over < 2 ? 'cap' : n[1] > 0.85 && road && Math.abs(over) < 0.45 ? 'deck' : 'wall';
    // Kerbs of the model are slivers with holes; every piece of roadway gets a short skirt instead, see below.
    if (Math.abs(n[1]) < 0.3 && road && over > -0.3 && over < 0.4 && high - Math.min(...poly.map((v) => v[1])) < 0.4) continue;
    for (let s = Math.floor(Math.min(...poly.map((v) => v[0])) / LONG); s * LONG < Math.max(...poly.map((v) => v[0])); s++) {
      const part = clip(clip(poly, s * LONG, 1), (s + 1) * LONG, -1).map((v): Vec3 => [v[0], v[1] + ground(v[0], v[2]).lift(v[0], v[2]) * smooth(4, 9, v[1]), v[2]]);
      if (part.length < 3 || !part.some((v) => site.wanted(v[0], v[2]))) continue;
      let section = sections.get(s); if (!section) sections.set(s, section = { deck: [], wall: [], cap: [] });
      section[sort].push(part);
    }
  }
  const caps = [...sections.values()].flatMap((s) => s.cap);
  for (const [s, { deck, wall, cap }] of [...sections].sort(([a], [b]) => a - b)) {
    const x0 = s * LONG, old = weathered(s + 100, [12.4]), walls = new Pile(), tops = new Pile(), zs = wall.concat(deck).flatMap((q) => q.map((v) => v[2])), middle = (Math.min(...zs) + Math.max(...zs)) / 2;
    const high = (v: Vec3) => (TALL - v[1]) / (TALL - FLOOR);
    for (const q of wall) {
      const n = normalOf(q), flat = Math.abs(n[1]) > 0.7, turned = Math.abs(n[0]) > Math.abs(n[2]);
      // Light reaches in from the sides of an arch; under the middle of the bridge it is dark.
      walls.polygon(q, n, (v) => (flat ? [(v[0] - x0) / LONG, clamp((v[2] - middle) / 30 + 0.5, 0, 1)] : turned ? [clamp((v[2] - middle) / LONG + 0.5, 0, 1), high(v)] : [(v[0] - x0) / LONG, high(v)]), (v) => {
        const g = ground(v[0], v[2]); let depth = 0; if (g.bridge(v[0], v[2]) && v[1] < g.height(v[0], v[2]) - 0.6) for (depth = 5; depth > 0; depth--) if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => !g.bridge(v[0] + i * (5 - depth + 1), v[2] + j * (5 - depth + 1)))) continue; else break;
        return depth ? mixOpen(5 - depth) : n[1] < -0.3 ? 0.3 : 0.88;
      });
    }
    walls.give(out, 'sandstone', old);
    crown(tops, cap, caps, x0); tops.give(out, 'sandstone', slabs(s));

    if (!deck.length) continue;
    const z0 = Math.min(...deck.flatMap((q) => q.map((v) => v[2]))), z1 = Math.max(...deck.flatMap((q) => q.map((v) => v[2]))), w = LONG * SHARP, h = Math.min(1000, Math.ceil((z1 - z0) * SHARP)), rgb = new Uint8Array(w * h * 3), dot = [0, 0, 0], road = new Pile();
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      let x = x0 + (c + 0.5) / SHARP, z = z0 + ((r + 0.5) / h) * (z1 - z0); let g = ground(x, z);
      // Beside the roadway the nearest paving goes on, so that its edge has no foreign colour.
      for (let k = 1; k <= 6 && !g.bridge(x, z); k++) for (const d of [k * 0.5, -k * 0.5]) if (g.bridge(x, z + d)) { z += d; g = ground(x, z); break; }
      g.colour(x, z, dot); rgb.set(dot, (r * w + c) * 3);
    }
    // In low sun every small tilt of a model face would show, so the roadway is lit as one smooth sheet.
    for (const q of deck) road.polygon(q, [0, 1, 0], (v) => [(v[0] - x0) / LONG, (v[2] - z0) / (z1 - z0)], () => 0.93);
    road.give(out, 'cobble', { w, h, rgb });
    const edges = new Pile(), y = (v: Vec3, d: number): Vec3 => [v[0], v[1] - d, v[2]];
    for (const q of deck) q.forEach((a, i) => {
      const b = q[(i + 1) % q.length]; if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 0.03) return;
      for (const side of [[a, y(a, 0.28), y(b, 0.28), b], [b, y(b, 0.28), y(a, 0.28), a]] as Vec3[][]) edges.polygon(side, normalOf(side), (v) => [(v[0] - x0) / LONG, 0.5], () => 0.75);
    });
    edges.give(out, 'slab', slabs(s));
  }
}
/** Cap stones and kerbs of 24 m: one stone a metre, a dark joint between them. */
function slabs(seed: number): Patch {
  const w = 1008, h = 4, rgb = new Uint8Array(w * h * 3), per = w / LONG;
  for (let c = 0; c < w; c++) {
    const x = c / per + 0.37, stone = Math.floor(x / 1.05), edge = Math.min(x / 1.05 - stone, stone + 1 - x / 1.05) * 1.05 * per, v = (0.84 + 0.16 * Math.sin(stone * 12.9 + seed * 7.3)) * (0.96 + 0.07 * Math.sin(x * 9 + seed)) * (edge < 0.75 ? 0.6 : 1);
    for (let r = 0; r < h; r++) for (let k = 0; k < 3; k++) rgb[(r * w + c) * 3 + k] = Math.round(CAP[k] * v);
  }
  return { w, h, rgb };
}
const mixOpen = (from: number) => [0.75, 0.55, 0.42, 0.33, 0.27, 0.22][clamp(from, 0, 5)];

/** Cap stones: the tops of the parapets, a little higher and wider than the wall, with a slope that sheds the rain. */
function crown(pile: Pile, mine: Vec3[][], all: Vec3[][], x0: number) {
  const OUT = 0.07, LOW = 0.07, UP = 0.08, near = all.filter((q) => q.some((v) => v[0] > x0 - 2 && v[0] < x0 + LONG + 2)), id = (v: Vec3) => `${Math.round(v[0] * 40)},${Math.round(v[2] * 40)}`;
  const covered = (x: number, z: number) => near.some((q) => { let sign = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], c = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]); if (Math.abs(c) < 1e-6) continue; if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); } return sign !== 0; });
  const edges: { a: Vec3; b: Vec3; n: [number, number] }[] = [], push = new Map<string, [number, number][]>();
  for (const q of mine) q.forEach((a, i) => {
    const b = q[(i + 1) % q.length], l = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (l < 0.02) return;
    // Seen from above the corners run against the clock around +y, so outside is on this side of the edge.
    const n: [number, number] = [-(b[2] - a[2]) / l, (b[0] - a[0]) / l], x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2;
    if (covered(x + n[0] * 0.03, z + n[1] * 0.03)) { if (covered(x - n[0] * 0.03, z - n[1] * 0.03)) return; n[0] *= -1; n[1] *= -1; }
    edges.push({ a, b, n }); for (const v of [a, b]) push.set(id(v), [...(push.get(id(v)) ?? []), n]);
  });
  const moved = (v: Vec3, y: number): Vec3 => { const list = push.get(id(v))!, m = list.reduce((s, n) => [s[0] + n[0], s[1] + n[1]], [0, 0]), l = Math.hypot(m[0], m[1]) || 1, u = [m[0] / l, m[1] / l], k = OUT / Math.max(0.5, u[0] * list[0][0] + u[1] * list[0][1]); return [v[0] + u[0] * k, v[1] + y, v[2] + u[1] * k]; };
  const uv = (v: Vec3): [number, number] => [clamp((v[0] - x0) / LONG, 0, 1), 0.5];
  for (const q of mine) pile.polygon(q.map((v): Vec3 => [v[0], v[1] + UP, v[2]]), [0, 1, 0], uv, () => 1);
  for (const { a, b, n } of edges) {
    const up = (v: Vec3, y: number): Vec3 => [v[0], v[1] + y, v[2]];
    for (let quad of [[up(b, -LOW), up(a, -LOW), moved(a, -LOW), moved(b, -LOW)], [moved(a, -LOW), moved(b, -LOW), moved(b, UP - 0.03), moved(a, UP - 0.03)], [moved(a, UP - 0.03), moved(b, UP - 0.03), up(b, UP), up(a, UP)]] as Vec3[][]) {
      let m = normalOf(quad); if (!m[0] && !m[1] && !m[2]) m = normalOf([quad[0], quad[2], quad[3]]);
      const outward = m[0] * n[0] + m[2] * n[1], under = quad[2][1] === quad[3][1] && Math.abs(m[1]) > 0.98 && quad[0][1] < a[1];
      if (under ? m[1] > 0 : outward < 0) { quad = [...quad].reverse(); m = [-m[0], -m[1], -m[2]]; }
      pile.polygon(quad, m, uv, () => (under ? 0.4 : 0.95));
    }
  }
}

// --- What goes, and where one can stand --------------------------------------------------------------------------------------

function clear(site: Site, out: Out, ground: Look) {
  // Statues that stand beside the bridge on their own stay in the photo.
  const alone = site.map.points.statues.filter(({ at: [x, z], name }) => { const g = ground(x, z); if (!site.wanted(x, z) || name === KNIGHT) return false; for (let d = 0; d < 4.5; d += 0.5) for (let a = 0; a < 16; a++) if (g.bridge(x + Math.cos(a * 0.3927) * d, z + Math.sin(a * 0.3927) * d)) return false; return true; }).map((s) => s.at);
  for (const [bx, bz] of blocks(site, 24)) {
    const { top } = roadway(site.bridges, bx, bz, 1, 24), wide = roadway(site.bridges, bx - 4, bz - 4, 1, 32).top;
    for (let r = 0; r < 48; r++) for (let c = 0; c < 48; c++) {
      const x = bx + (c + 0.5) / 2, z = bz + (r + 0.5) / 2, g = ground(x, z), on = g.bridge(x, z);
      if (!site.wanted(x, z) || g.house(x, z)) continue;
      let deck = on ? g.height(x, z) : -Infinity;
      for (let d = 1; d <= 3.5 && deck === -Infinity; d += 0.5) for (let a = 0; a < 12; a++) { const u = x + Math.cos(a * 0.5236) * d, v = z + Math.sin(a * 0.5236) * d; if (g.bridge(u, v)) { deck = g.height(u, v); break; } }
      // Heads of piers reach further out than that; the photographed ones are a little larger than those of the model.
      if (deck === -Infinity && g.water(x, z)) { const c0 = Math.floor(x - bx) + 4, r0 = Math.floor(z - bz) + 4; let head = -Infinity; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) head = Math.max(head, wide[(r0 + v) * 32 + c0 + u]); if (head > 1 && head < 9) out.cut(x, z, -49, 13); }
      if (deck === -Infinity || (!on && alone.some(([u, v]) => Math.hypot(u - x, v - z) < 2.5))) continue;
      // The photographed bridge is wider than the model and its arches are closed by a crust.
      out.cut(x, z, !on && !g.water(x, z) ? g.height(x, z) - 0.3 : -49, on ? deck + 20 : deck + 1.7);
      if (r % 2 || c % 2) continue;
      const model = top[(r >> 1) * 24 + (c >> 1)];
      if (on) out.stand(x, z, model - (deck - g.lift(x, z)) > 0.45 ? model + g.lift(x, z) + 0.08 : deck);
      else if (g.water(x, z)) out.stand(x, z, model > 1 ? model : -50); // the head of a pier, or open river
    }
  }
}

// --- River walls -------------------------------------------------------------------------------------------------------------

/** Walls along the water wherever the land behind stands clearly above the river, with a parapet where the photo shows one. */
function quays(site: Site, out: Out, ground: Look) {
  interface Post { x: number; z: number; inX: number; inZ: number; top: number; rail: boolean }
  const looks = new Map<number, Patch>(), old = (top: number) => { const k = Math.round(top * 2) / 2; let p = looks.get(k); if (!p) looks.set(k, p = weathered(7 + k, [k])); return p; };
  const wall = (posts: Post[]) => {
    // A parapet does not stop and start again: what most neighbours have counts.
    const rails = posts.map((_, i) => { const some = posts.slice(Math.max(0, i - 3), i + 4); return some.filter((p) => p.rail).length * 5 >= some.length * 2; }); posts.forEach((p, i) => { p.rail = rails[i]; });
    for (let from = 0; from < posts.length - 1; from += 8) {
      const run = posts.slice(from, from + 9), pile = new Pile(); let length = 0;
      for (let i = 1; i < run.length; i++) {
        const a = run[i - 1], b = run[i], step = Math.hypot(b.x - a.x, b.z - a.z), rail = a.rail && b.rail;
        const section: [number, number][] = [[-0.2, -1e3], [-0.2, -0.22], [-0.3, -0.18], [-0.3, 0.04], ...(rail ? [[0.1, 0.06], [0.1, 0.88], [0.04, 0.92], [0.04, 1.02], [0.34, 1.08], [0.64, 1.02], [0.64, 0.92], [0.58, 0.88], [0.58, 0.04]] as [number, number][] : []), [1.1, 0.01]];
        const at = (p: Post, [o, y]: [number, number]): Vec3 => [p.x + p.inX * o, y < -100 ? -1.5 : p.top + y, p.z + p.inZ * o];
        for (let k = 1; k < section.length; k++) {
          const quad = [at(a, section[k - 1]), at(b, section[k - 1]), at(b, section[k]), at(a, section[k])], u = length;
          let n = normalOf(quad); const s = section[k][0] - section[k - 1][0], rise = section[k][1] - section[k - 1][1], want = [a.inX * -rise, Math.min(1, s), a.inZ * -rise];
          if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) { quad.reverse(); n = [-n[0], -n[1], -n[2]]; }
          pile.polygon(quad, n, (v) => [clamp((u + (Math.hypot(v[0] - a.x, v[2] - a.z) > step / 2 ? step : 0)) / LONG, 0, 1), clamp((TALL - v[1]) / (TALL - FLOOR), 0, 1)], () => (n[1] < -0.3 ? 0.4 : 0.9));
        }
        length += step;
      }
      pile.give(out, 'sandstone', old(run[0].top));
    }
    for (let i = 1; i < posts.length; i++) for (let t = 0; t < 1; t += 0.1) for (let o = -2.4; o <= 1.2; o += 0.3) {
      const p = posts[i - 1], q = posts[i], x = p.x + (q.x - p.x) * t + p.inX * o, z = p.z + (q.z - p.z) * t + p.inZ * o, g = ground(x, z);
      if (g.house(x, z)) continue;
      out.cut(x, z, o < 0 ? -49 : p.top - 3, g.tree(x, z) ? p.top + 0.2 : p.top + 1.7); out.stand(x, z, o < -0.3 ? -50 : p.rail && o > 0 && o < 0.7 ? p.top + 1.06 : p.top);
    }
  };
  for (const ring of [...site.map.water.outer, ...site.map.water.inner]) {
    let posts: Post[] = [];
    const end = () => { if (posts.length > 1) wall(posts); posts = []; };
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], length = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(length / 3));
      if (length < 0.05) continue;
      for (let k = 0; k < n; k++) {
        const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n; let nx = -(bz - az) / length, nz = (bx - ax) / length;
        if (!site.wanted(x, z)) { end(); continue; }
        const g = ground(x, z);
        if (g.water(x + nx * 0.8, z + nz * 0.8)) { nx *= -1; nz *= -1; }
        const land = [1.5, 2.5].map((d) => [x + nx * d, z + nz * d] as const), river = site.heights.ground(x - nx * 4, z - nz * 4);
        if (g.water(...land[0]) || g.bridge(x, z) || g.bridge(...land[0])) { end(); continue; }
        // A house at the water: its own wall goes down, here only the foot is closed.
        const top = Math.max(...land.map(([u, v]) => (g.house(u, v) ? site.heights.ground(u, v) : g.height(u, v))));
        if (top < river + 0.35) { end(); continue; }
        const lift = [0.3, 0.6, 0.9, 1.2].map((d) => g.height(x + nx * d, z + nz * d) + g.above(x + nx * d, z + nz * d) - top), rail = !g.house(...land[0]) && Math.max(...lift) > 0.65 && Math.max(...lift) < 1.7;
        const last = posts[posts.length - 1]; if (last && Math.abs(last.top - top) > 0.6) { end(); posts.push({ ...last, top, rail: false }); } // a step in the wall, without a gap
        posts.push({ x, z, inX: nx, inZ: nz, top, rail });
      }
    }
    end();
  }
}

// --- River banks -------------------------------------------------------------------------------------------------------------

/**
 * The terrain of the city model rises towards the walls a few metres early, so the game shows a bare slope in the river in front of them.
 * It gets a cover of rough stone that ends in a clean line where the water begins. The slope is the coarse sheet that src/city/water.ts
 * draws; if that sheet ever stays flat, this has to go.
 */
function banks(site: Site, out: Out, ground: Look) {
  const { heights } = site, { nx, nz, terrain, width, depth } = heights, sx = (width / (nx - 1)) * 2, sz = (depth / (nz - 1)) * 2, UP = 0.14, STEP = 1.5;
  /** Height of that sheet: every second point of the terrain, two triangles per square, dry points a little lower. */
  const point = (c: number, r: number) => { const i = clamp(c * 2, 0, nx - 1), j = clamp(r * 2, 0, nz - 1), x = (i / (nx - 1) - 0.5) * width, z = (j / (nz - 1) - 0.5) * depth; return terrain[j * nx + i] - (ground(x, z).water(x, z) ? 0 : 1.8); };
  const sheet = (x: number, z: number) => { const u = (x + width / 2) / sx, v = (z + depth / 2) / sz, c = Math.floor(u), r = Math.floor(v), a = u - c, b = v - r, p = point(c, r), q = point(c, r + 1), s = point(c + 1, r + 1), t = point(c + 1, r); return a + b < 1 ? p + (t - p) * a + (q - p) * b : s + (q - s) * (1 - a) + (t - s) * (1 - b); };
  for (const [bx, bz] of blocks(site, LONG)) {
    const levels: number[] = []; for (let z = bz - 24; z < bz + 48; z += 4) for (let x = bx - 24; x < bx + 48; x += 4) if (ground(x, z).water(x, z)) levels.push(heights.ground(x, z));
    if (levels.length < 12) continue;
    levels.sort((a, b) => a - b);
    const line = levels[Math.floor(levels.length * 0.3)] + 0.22, pile = new Pile(); let any = false;
    for (let z = bz; z < bz + LONG; z += STEP) for (let x = bx; x < bx + LONG; x += STEP) {
      const g = ground(x + STEP / 2, z + STEP / 2); if (!g.water(x + STEP / 2, z + STEP / 2) || !site.wanted(x, z)) continue;
      const p = (i: number, j: number): Vec3 => [x + i * STEP, sheet(x + i * STEP, z + j * STEP), z + j * STEP];
      for (const corners of [[p(0, 0), p(0, 1), p(1, 0)], [p(1, 0), p(0, 1), p(1, 1)]]) {
        // Only what stands out of the water, cut along the waterline.
        const part: Vec3[] = [];
        corners.forEach((a, i) => { const b = corners[(i + 1) % 3], u = a[1] - line, v = b[1] - line; if (u >= 0) part.push(a); if (u >= 0 !== v >= 0) { const t = u / (u - v); part.push([a[0] + (b[0] - a[0]) * t, line, a[2] + (b[2] - a[2]) * t]); } });
        if (part.length < 3) continue;
        const n = normalOf(part); if (n[1] < 0.05) continue;
        any = true; pile.polygon(part.map((v): Vec3 => [v[0], v[1] + UP * smooth(line, line + 0.5, v[1]) + 0.02, v[2]]), n, (v) => [(v[0] - bx) / LONG, (v[2] - bz) / LONG], (v) => 0.55 + 0.35 * smooth(line, line + 2, v[1]));
      }
    }
    if (!any) continue;
    // Boulders and moss: darker and greener close to the water.
    const { patch } = agedPatch(0, LONG, 0, LONG, 0.15, [66, 70, 62], { ledges: [], blocks: 0.35, dirt: 0, rain: 0.8, course: 0.7, seed: Math.round(bx * 3 + bz) });
    pile.give(out, 'slab', patch);
  }
}
