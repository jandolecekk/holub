/**
 * Invented house fronts in the manner of the old town, for streets the aerial photo cannot see into. Every house is put together from
 * the same parts by its seed: windows with stone frames, portals, shop fronts, cornices, pipes. None of them copies a real house.
 */
import type { Patch, Vec3 } from './types.ts';
import { aged, chance, inset, ngon, noise, on, square, toBytes, type Hole, type Look, type Mason, type P2, type Plane, type RGB } from './masonry.ts';

export interface Row { low: number; high: number; half: number }
export interface Front {
  plane: Plane; wide: number;
  /** Height of the pavement at a place along the wall. */
  foot(a: number): number;
  eave: number;
  /** Middles of the upper windows from left to right, and their storeys from below. Measured in the photo where it shows them. */
  axes: number[]; rows: Row[];
  /** Where the ground floor ends. */
  ground: number;
  /** Plain colour of the plaster, linear. */
  colour: Vec3;
  /** Same seed, same manner; the fronts of a corner house share it. */
  seed: number;
  /** No portal on the second front of a corner house. */
  entrance: boolean;
  pipe: boolean;
}
type Manner = 'plain' | 'framed' | 'baroque';

const bytes = (c: ArrayLike<number>, f = 1): RGB => [toBytes(c[0] * f), toBytes(c[1] * f), toBytes(c[2] * f)];
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Vec3;
const STONE: Vec3 = [0.3, 0.27, 0.225], CREAM: Vec3 = [0.5, 0.45, 0.365], IRON: RGB = [38, 38, 40];
/** Painted wood of shops and doors: bottle green, brown, oxblood, near black, oak, grey blue. */
const PAINTS: Vec3[] = [[0.02, 0.045, 0.032], [0.07, 0.037, 0.02], [0.08, 0.018, 0.015], [0.018, 0.018, 0.02], [0.13, 0.075, 0.036], [0.05, 0.065, 0.08]];
/** Only kinds of trade, no names. */
export const TRADES = ['KNIHY', 'PAPIR', 'SKLO', 'KAVA', 'PIVNICE', 'GALERIE', 'VINO', 'PEKARNA', 'KLENOTY', 'HRACKY'];

/** Low arch: a part of an ellipse over the springing. `arch` in masonry.ts makes the pointed ones. */
export function bow(c: number, half: number, low: number, spring: number, rise: number, n = 8): Hole {
  return { low, ring: [[c - half, low], [c + half, low], ...Array.from({ length: n + 1 }, (_, i): P2 => { const t = (Math.PI * i) / n; return [c + half * Math.cos(t), spring + rise * Math.sin(t)]; })] };
}
const topOf = (h: Hole) => Math.max(...h.ring.map((p) => p[1]));

/** One small picture per house: its plaster with what rain, splashes and repairs did to it, and the joints of a rusticated ground floor. */
export function plaster(f: Front, base: number, field: Vec3, below: Vec3, rustic: boolean, sills: P2[]): Patch {
  const texel = Math.max(0.07, f.wide / 420), w = Math.round(f.wide / texel), h = Math.round((f.eave - base) / texel), rgb = new Uint8Array(w * h * 3), { seed } = f;
  const age = { ledges: [f.eave - 0.55, f.ground - 0.05], blocks: 0, dirt: 0.42, rain: 0.34, seed };
  // A few repaired places, slightly lighter or darker, with soft edges.
  const mends = Array.from({ length: 5 }, (_, i) => ({ a: chance(i, 1, seed) * f.wide, y: base + chance(i, 2, seed) * (f.eave - base), ra: 0.5 + chance(i, 3, seed) * 1.6, ry: 0.4 + chance(i, 4, seed) * 1.1, by: (chance(i, 5, seed) - 0.45) * 0.22 }));
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const a = (c + 0.5) * texel, y = f.eave - (r + 0.5) * texel, up = y - f.foot(a), low = y < f.ground; let t = aged(a, y, texel, age);
    t *= 1 + (noise(a * 1.1, y * 0.9, seed + 11) - 0.5) * 0.16 + (chance(c, r, seed) - 0.5) * 0.05;
    for (const m of mends) { const d = Math.max(Math.abs(a - m.a) / m.ra, Math.abs(y - m.y) / m.ry); if (d < 1) t *= 1 + m.by * Math.min(1, (1 - d) * 6); }
    // Streaks where water leaves the ends of a window sill.
    for (const [s, v] of sills) { const d = v - y; if (d > 0 && d < 1.6 && Math.abs(a - s) < 0.16) t *= 1 - 0.3 * (1 - d / 1.6) * (1 - Math.abs(a - s) / 0.16) * (0.4 + noise(a * 9, v, seed)); }
    // Splashed dirt and damp at the foot.
    t *= 1 - 0.45 * Math.max(0, 1 - up / (0.7 + 0.9 * noise(a * 0.9, 0, seed + 12)));
    if (low && rustic && up > 0.7) { const k = (y - f.ground + 40) / 0.46, row = Math.floor(k), q = a / 0.95 + (row % 2) * 0.5; if ((k - row) * 0.46 < texel) t *= 0.55; else if ((q - Math.floor(q)) * 0.95 < texel) t *= 0.68; }
    const own = low ? below : field; for (let k = 0; k < 3; k++) rgb[(r * w + c) * 3 + k] = toBytes(own[k] * Math.max(0.25, t) * (k === 2 ? 1 - 0.06 * (1 - Math.min(1, t)) : 1));
  }
  return { w, h, rgb };
}

/** Builds one front. Heights are world metres, places along the wall are metres from its left end. */
export function buildFront(m: Mason, f: Front) {
  const { plane: p, wide, eave, seed } = f, pick = (n: number) => chance(n, 77, seed), manner: Manner = pick(1) < 0.3 ? 'plain' : pick(1) < 0.65 ? 'framed' : 'baroque', rustic = pick(2) < 0.45, round = pick(3) < 0.62;
  const base = Math.min(f.foot(0), f.foot(wide)) - 0.5, light = f.colour[1] > 0.3, trim = manner === 'plain' ? STONE : mix(f.colour, CREAM, (light ? 0.4 : 0.5) + 0.2 * pick(16)), below = rustic ? mix(f.colour, STONE, 0.55) : pick(4) < 0.4 ? mix(f.colour, STONE, 0.35) : f.colour;
  const dressed: Look = { kind: 'plaster', tint: bytes(trim) }, stone: Look = { kind: 'sandstone', tint: bytes(mix(STONE, f.colour, 0.2), 0.85) }, paintWood = PAINTS[Math.floor(pick(5) * PAINTS.length)], wood: Look = { kind: 'wood', tint: bytes(paintWood), open: 190 };
  const frames = pick(6) < 0.7 ? ([0.36, 0.34, 0.3] as Vec3) : ([0.085, 0.045, 0.026] as Vec3), frame: Look = { kind: 'wood', tint: bytes(frames), open: 200 };
  const plate = (l: number, y0: number, r: number, y1: number, d: number, look: Look) => { if (r - l > 0.005 && y1 - y0 > 0.005) m.face([on(p, l, y0, d), on(p, r, y0, d), on(p, r, y1, d), on(p, l, y1, d)], look); };
  /** Block on the wall: front, upper side, under side and, when asked for, its ends. */
  const block = (l: number, y0: number, r: number, y1: number, d: number, look: Look, ends = true, back = 0) => {
    plate(l, y0, r, y1, d, look); m.face([on(p, l, y1, d), on(p, r, y1, d), on(p, r, y1, back), on(p, l, y1, back)], look); m.face([on(p, l, y0, back), on(p, r, y0, back), on(p, r, y0, d), on(p, l, y0, d)], { ...look, open: 120 });
    if (ends) { m.face([on(p, l, y0, 0), on(p, l, y0, d), on(p, l, y1, d), on(p, l, y1, 0)], look); m.face([on(p, r, y0, d), on(p, r, y0, 0), on(p, r, y1, 0), on(p, r, y1, d)], look); }
  };
  const chain = (h: Hole, d: number) => [...h.ring.slice(1), h.ring[0]].map(([a, y]) => on(p, a, y, d));
  /** Flat stone frame around an opening, open below. */
  const border = (h: Hole, wideness: number, d: number, look: Look) => { const o = inset(h, -wideness, 0); m.rings(chain(o, 0), chain(o, d), look, false); m.rings(chain(o, d), chain(h, d), look, false); m.rings(chain(h, d), chain(h, 0), look, false); };
  const sides = (h: Hole, deep: number, look: Look, inner = 140, floor = false) => { const at0 = p.o, n = p.n; m.rings(chain(h, 0), chain(h, -deep), { ...look, open: (q) => 225 - (225 - inner) * Math.min(1, -((q[0] - at0[0]) * n[0] + (q[2] - at0[2]) * n[2]) / deep) }, floor); };

  // Openings of the ground floor stand under the windows above, joined where those are close together.
  const holes: Hole[] = [], doors: { hole: Hole; what: 'portal' | 'shop' | 'passage' | 'small' }[] = [], clearTop = (a: number) => Math.min(f.ground - 0.62, f.foot(a) + 3.35);
  const spots: number[] = []; for (const a of f.axes) if (!spots.length || a - spots[spots.length - 1] > 2.35) spots.push(a);
  if (!spots.length && wide > 2.4) spots.push(wide / 2);
  const gate = f.entrance && wide > 3.4 ? Math.floor(pick(7) * spots.length) : -1;
  spots.forEach((a, i) => {
    const room = Math.min(a, wide - a, i ? (a - spots[i - 1]) / 2 : 9, i < spots.length - 1 ? (spots[i + 1] - a) / 2 : 9) - 0.32, top = clearTop(a), foot = f.foot(a); if (room < 0.42 || top - foot < 1.9) return;
    const what = i === gate ? (wide > 9 && pick(8) < 0.3 ? 'passage' : 'portal') : room > 0.75 && pick(20 + i) < 0.8 ? 'shop' : 'small', half = Math.min(room, what === 'passage' ? 1.35 : what === 'portal' ? 0.95 : what === 'shop' ? 1.3 : 0.5);
    const low = what === 'small' ? foot + 1.05 : base, curved = what !== 'small' && round, rise = curved ? Math.min(half, 0.95) * (pick(9) < 0.5 ? 1 : 0.6) : 0, high = what === 'small' ? Math.min(top, foot + 2.6) : top;
    const hole = curved ? bow(a, half, low, high - rise, rise) : square(a, half, low, high); holes.push(hole); doors.push({ hole, what });
  });

  // Upper windows. The storey above the ground floor is the finest one and gets the richest hoods.
  const upper: { a: number; row: number; hole: Hole }[] = [];
  f.rows.forEach((r, row) => { const curved = manner === 'baroque' && row === f.rows.length - 1 && pick(10) < 0.4; for (const a of f.axes) { const hole = curved ? bow(a, r.half, r.low, r.high - r.half * 0.35, r.half * 0.35, 6) : square(a, r.half, r.low, r.high); upper.push({ a, row, hole }); holes.push(hole); } });
  const patch = plaster(f, base, f.colour, below, rustic, upper.flatMap(({ a, hole }) => [[a - f.rows[0].half - 0.14, hole.low], [a + f.rows[0].half + 0.14, hole.low]] as P2[]));
  const wallPaint = { patch, uv: (q: Vec3): P2 => [((q[0] - p.o[0]) * p.r[0] + (q[2] - p.o[2]) * p.r[2]) / wide, (eave - q[1]) / (eave - base)] };
  const sky = (q: Vec3) => 165 + 85 * Math.min(1, Math.max(0, (q[1] - base) / 5)), field: Look = { kind: 'plaster', paint: wallPaint, open: sky };
  m.wall(p, 0, wide, base, eave, holes, field, [], [base + 2, base + 5]);

  const edge = manner === 'plain' ? 0.13 : 0.17, order = pick(11) < 0.5;
  for (const { a, row, hole } of upper) {
    const r = f.rows[row], top = topOf(hole), n = a * 31 + row * 7; sides(hole, 0.17, dressed, 140, true);
    // Curtains or a dark room behind the glass.
    const lot = chance(Math.round(n * 10), 5, seed), room: RGB = lot < 0.3 ? [92, 86, 76] : lot < 0.42 ? [58, 48, 40] : [32, 34, 37]; m.fill(p, hole, -0.17, { kind: 'glass', tint: room, open: 200 });
    const rim = inset(hole, 0.07); m.rings(hole.ring.map((q) => on(p, q[0], q[1], -0.13)), rim.ring.map((q) => on(p, q[0], q[1], -0.13)), frame);
    const cross = r.low + (r.high - r.low) * (r.high - r.low > 1.35 ? 0.68 : 0.62); plate(a - 0.04, rim.low, a + 0.04, top - 0.06, -0.125, frame); if (r.high - r.low > 1.1) plate(a - r.half + 0.07, cross - 0.04, a + r.half - 0.07, cross + 0.04, -0.12, frame);
    if (r.high - r.low > 1.5) plate(a - r.half + 0.07, (rim.low + cross) / 2 - 0.016, a + r.half - 0.07, (rim.low + cross) / 2 + 0.016, -0.128, frame);
    border(hole, edge, 0.045, dressed); block(a - r.half - edge - 0.05, r.low - 0.11, a + r.half + edge + 0.05, r.low, 0.13, dressed);
    if (manner === 'plain') continue;
    if (row === 0 || (manner === 'baroque' && row === 1 && order)) {
      const l = a - r.half - edge - 0.06, q = a + r.half + edge + 0.06, y = top + edge + 0.1; block(l, y, q, y + 0.12, 0.17, dressed);
      if (manner === 'baroque' && row === 0 && y + 0.55 < (f.rows[1]?.low ?? eave - 0.8) - 0.15) {
        const crown = y + 0.12 + (q - l) * 0.2; m.face([on(p, l, y + 0.12, 0.09), on(p, q, y + 0.12, 0.09), on(p, a, crown, 0.09)], dressed);
        for (const [s, e] of [[[l, y + 0.12], [a, crown]], [[a, crown], [q, y + 0.12]]] as [P2, P2][]) { m.face([on(p, s[0], s[1], 0.17), on(p, e[0], e[1], 0.17), on(p, e[0], e[1] + 0.09, 0.17), on(p, s[0], s[1] + 0.09, 0.17)], dressed); m.face([on(p, s[0], s[1] + 0.09, 0.17), on(p, e[0], e[1] + 0.09, 0.17), on(p, e[0], e[1] + 0.09, 0), on(p, s[0], s[1] + 0.09, 0)], dressed); }
      }
    }
    // Sunk panel between two storeys.
    if (manner === 'baroque' && row > 0 && r.low - f.rows[row - 1].high > 1.3) block(a - r.half + 0.1, r.low - 0.72, a + r.half - 0.1, r.low - 0.26, 0.035, dressed);
  }
  // Pilaster strips between the axes.
  if (manner === 'baroque' && f.rows.length) for (let i = 0; i <= f.axes.length; i++) { const l = i ? f.axes[i - 1] + f.rows[0].half + edge + 0.1 : 0.05, r = i < f.axes.length ? f.axes[i] - f.rows[0].half - edge - 0.1 : wide - 0.05, c = (l + r) / 2, half = Math.min(0.24, (r - l) / 2 - 0.08); if (half > 0.12) block(c - half, f.ground + 0.2, c + half, eave - 0.7, 0.06, dressed); }

  // Ledge over the ground floor, now and then another one higher up, and the main cornice.
  const line: P2[] = [on(p, 0.01, 0), on(p, wide - 0.01, 0)].map((q): P2 => [q[0], q[2]]);
  m.moulding(line, [[0, f.ground - 0.06], [0.05, f.ground - 0.03], [0.14, f.ground + 0.07], [0.14, f.ground + 0.13], [0, f.ground + 0.19]], dressed, false);
  if (manner !== 'plain' && f.rows.length > 2) { const y = (f.rows[f.rows.length - 2].high + f.rows[f.rows.length - 1].low) / 2; if (f.rows[f.rows.length - 1].low - f.rows[f.rows.length - 2].high > 1) m.course(line, y - 0.08, 0.09, 0.16, dressed, false); }
  const deep = manner === 'plain' ? 0.34 : 0.48; m.moulding(line, [[0, eave - 0.62], [0.06, eave - 0.58], [0.08, eave - 0.42], [deep * 0.6, eave - 0.27], [deep * 0.9, eave - 0.22], [deep * 0.9, eave - 0.1], [deep, eave - 0.05], [deep, eave + 0.02], [0, eave + 0.05]], dressed, false);
  // Gutter and pipe.
  m.moulding(line, [[deep - 0.02, eave - 0.02], [deep + 0.1, eave - 0.01], [deep + 0.13, eave + 0.08], [deep, eave + 0.06]], { kind: 'copper', tint: [92, 84, 74] }, false);
  if (f.pipe) { const c = on(p, wide - 0.16, 0, 0.13), y0 = f.foot(wide) + 0.15; m.loft([{ path: ngon(c[0], c[2], 0.055, 5), y: y0 }, { path: ngon(c[0], c[2], 0.055, 5), y: eave - 0.5 }], { kind: 'copper', tint: [84, 74, 64], open: 215 }, false); for (let y = y0 + 1.6; y < eave - 1; y += 3.4) m.loft([{ path: ngon(c[0], c[2], 0.075, 5), y }, { path: ngon(c[0], c[2], 0.075, 5), y: y + 0.09 }], { kind: 'metal', tint: IRON }, false); }

  // Foot of the wall, between the openings.
  const gaps = doors.filter((d) => d.what !== 'small').map((d) => [d.hole.ring[0][0], d.hole.ring[1][0]] as P2).sort((a, b) => a[0] - b[0]), tall = 0.5 + 0.35 * pick(12); let from = 0;
  for (const [l, r] of [...gaps, [wide, wide] as P2]) { const e = l - (l === wide ? 0 : 0.24); if (e - from > 0.2) { const y0 = f.foot(from) + tall, y1 = f.foot(e) + tall; m.face([on(p, from, base, 0.05), on(p, e, base, 0.05), on(p, e, y1, 0.05), on(p, from, y0, 0.05)], { ...stone, open: 170 }); m.face([on(p, from, y0, 0.05), on(p, e, y1, 0.05), on(p, e, y1 + 0.03, 0), on(p, from, y0 + 0.03, 0)], stone); } from = r + 0.24; }

  let shops = 0;
  for (const { hole, what } of doors) {
    const l = hole.ring[0][0], r = hole.ring[1][0], c = (l + r) / 2, foot = Math.max(f.foot(l), f.foot(r)), top = topOf(hole), spring = hole.ring[2][1], curved = hole.ring.length > 4;
    if (what === 'small') { sides(hole, 0.22, stone, 140, true); m.fill(p, hole, -0.22, { kind: 'glass', tint: [30, 31, 33], open: 170 }); border(hole, 0.14, 0.04, stone); block(l - 0.18, hole.low - 0.1, r + 0.18, hole.low, 0.1, stone); for (let i = 1; i < 4; i++) plate(l + ((r - l) * i) / 4 - 0.012, hole.low, l + ((r - l) * i) / 4 + 0.012, top, -0.06, { kind: 'metal', tint: IRON }); for (const y of [0.33, 0.66]) plate(l, hole.low + (top - hole.low) * y - 0.012, r, hole.low + (top - hole.low) * y + 0.012, -0.055, { kind: 'metal', tint: IRON }); continue; }
    border(hole, what === 'shop' ? 0.18 : 0.26, what === 'shop' ? 0.05 : 0.08, stone);
    if (what !== 'shop') { if (curved) m.face([on(p, c - 0.1, top - 0.02, 0.14), on(p, c + 0.1, top - 0.02, 0.14), on(p, c + 0.15, top + 0.36, 0.14), on(p, c - 0.15, top + 0.36, 0.14)], stone); else block(l - 0.34, top + 0.28, r + 0.34, top + 0.42, 0.2, stone); }
    if (what === 'passage') { sides(hole, 3.6, { ...stone, tint: bytes(mix(f.colour, STONE, 0.5), 0.8) }, 45); m.fill(p, hole, -3.6, { ...wood, tint: bytes(paintWood, 0.6), open: 45 }); continue; }
    const deepIn = what === 'shop' ? 0.24 : 0.38, d = -deepIn + 0.06, rail = Math.min(spring, top - 0.32); sides(hole, deepIn, stone);
    m.fill(p, hole, -deepIn, { kind: 'glass', tint: what === 'shop' ? [58, 50, 42] : [30, 31, 33], open: 180 });
    const panel: Look = { ...wood, tint: bytes(paintWood, 1.5) };
    if (what === 'portal') {
      // Two leaves with panels, a light with bars above them.
      plate(l, foot - 0.1, c - 0.012, rail, d, wood); plate(c + 0.012, foot - 0.1, r, rail, d, wood);
      for (const s of [-1, 1]) for (const [y0, y1] of [[0.16, 0.62], [0.74, 1.36], [1.48, rail - foot - 0.16]]) if (y1 - y0 > 0.15) { const x0 = s < 0 ? l + 0.1 : c + 0.1, x1 = s < 0 ? c - 0.1 : r - 0.1; plate(x0, foot + y0, x1, foot + y1, d + 0.03, panel); }
      block(l, rail - 0.06, r, rail + 0.06, d + 0.08, wood, false, d);
      for (let i = 1; i < 4; i++) { const t = (Math.PI * i) / 4, end: P2 = curved ? [c + (r - c) * Math.cos(t) * 0.97, rail + 0.06 + (top - rail - 0.06) * Math.sin(t) * 0.97] : [l + ((r - l) * i) / 4, top]; m.bar(p, [[curved ? c : end[0], rail + 0.05], end], 0.045, d, 0.03, wood); }
      m.face([on(p, l - 0.2, foot + 0.02, 0.42), on(p, r + 0.2, foot + 0.02, 0.42), on(p, r + 0.2, foot + 0.12, 0.02), on(p, l - 0.2, foot + 0.12, 0.02)], { ...stone, open: 200 });
      continue;
    }
    shops++;
    const door = pick(30 + shops) < 0.45 || r - l < 1.7, split = door && r - l > 1.7 ? l + (r - l) * (pick(40 + shops) < 0.5 ? 0.36 : 0.64) : 0;
    // Painted wooden front: riser, posts, rail, panes above.
    for (const [x0, x1, isDoor] of (split ? (split < c ? [[l, split, true], [split, r, false]] : [[l, split, false], [split, r, true]]) : [[l, r, door]]) as [number, number, boolean][]) {
      const riser = foot + (isDoor ? 0.45 : 0.55); plate(x0, base, x1, riser, d, wood); plate(x0 + 0.12, foot + 0.12, x1 - 0.12, riser - 0.08, d + 0.025, panel);
      for (const x of [x0, x1 - 0.07]) plate(x, riser, x + 0.07, rail, d + 0.03, wood);
      // What stands in the window, as plain shapes right behind the glass.
      if (!isDoor) for (let k = 0, x = x0 + 0.16; k < 5 && x < x1 - 0.3; k++) { const u = (q: number) => chance(k * 7 + q, Math.round(x0 * 50), seed + 3), wideness = 0.14 + 0.3 * u(1), e = Math.min(x1 - 0.12, x + wideness), c0 = PAINTS[Math.floor(u(2) * PAINTS.length)]; if (u(3) < 0.75) plate(x, riser, e, Math.min(rail - 0.3, riser + 0.18 + 0.55 * u(4)), -deepIn + 0.015, { kind: 'cloth', tint: bytes(mix(c0, [0.3, 0.24, 0.16], u(5)), 0.8), open: 130 }); x = e + 0.05 + 0.12 * u(6); }
      if (!isDoor && x1 - x0 > 1.5) plate((x0 + x1) / 2 - 0.025, riser, (x0 + x1) / 2 + 0.025, rail, d + 0.02, wood);
    }
    plate(l, rail - 0.07, r, rail + 0.07, d + 0.04, wood); if (curved) for (const t of [0.33, 0.67]) plate(l + (r - l) * t - 0.02, rail + 0.07, l + (r - l) * t + 0.02, rail + (top - rail) * 0.86, d + 0.02, wood);
    if (pick(50 + shops) < 0.75) {
      const word = TRADES[(Math.floor(pick(19) * TRADES.length) + shops * 3) % TRADES.length], wideness = Math.min(r - l + 0.3, 0.34 * word.length + 0.5), y = Math.min(top + 0.22, f.ground - 0.52), pict = lettering(word, PAINTS.indexOf(paintWood));
      block(c - wideness / 2, y, c + wideness / 2, y + 0.38, 0.09, wood);
      m.face([on(p, c - wideness / 2, y, 0.093), on(p, c + wideness / 2, y, 0.093), on(p, c + wideness / 2, y + 0.38, 0.093), on(p, c - wideness / 2, y + 0.38, 0.093)], { kind: 'wood', open: 230, paint: { patch: pict, uv: (q) => [(((q[0] - p.o[0]) * p.r[0] + (q[2] - p.o[2]) * p.r[2]) - c) / wideness + 0.5, 1 - (q[1] - y) / 0.38] } });
    }
  }
  const iron: Look = { kind: 'metal', tint: IRON }, arm = (a: number, y: number, far: number) => { m.rib([on(p, a, y, 0), on(p, a, y, far)], [[0, 1, 0], [0, 1, 0]], 0.03, 0.03, iron); m.rib([on(p, a, y - 0.38, 0.01), on(p, a, y, far * 0.6)], [p.r, p.r], 0.02, 0.02, iron); };
  // Now and then a small dark sign on an iron arm, square to the wall, without a name.
  if (shops && pick(13) < 0.3 && wide > 4) { const a = pick(14) < 0.5 ? 0.5 : wide - 0.6, y = f.ground - 0.3, s: Vec3[] = Array.from({ length: 10 }, (_, i) => on(p, a, y - 0.36 + 0.26 * Math.sin((i * Math.PI) / 5), 0.5 + 0.26 * Math.cos((i * Math.PI) / 5))), look: Look = { kind: 'wood', tint: bytes(PAINTS[Math.floor(pick(15) * PAINTS.length)]) }; arm(a, y, 0.8); m.face(s, look); m.face([...s].reverse(), look); }
  // A lantern on an arm, one on every second house or so. It is off.
  if (f.entrance && wide > 5 && pick(17) < 0.5) {
    const a = wide * (0.3 + 0.4 * pick(18)), y = f.ground + 0.42, free = f.axes.every((q) => Math.abs(q - a) > f.rows[0].half + 0.3) ? a : f.axes.length > 1 ? (f.axes[0] + f.axes[1]) / 2 : 0.35, c = on(p, free, 0, 0.75), box = (half: number, h: number) => ({ path: ngon(c[0], c[2], half, 6), y: h });
    arm(free, y, 0.78); m.loft([box(0.09, y - 0.62), box(0.15, y - 0.24)], { kind: 'glass', tint: [120, 112, 96], open: 220 }, false); m.loft([box(0.03, y - 0.7), box(0.1, y - 0.61)], iron, false); m.loft([box(0.18, y - 0.25), box(0.16, y - 0.2), box(0.04, y - 0.06), box(0.02, y)], iron);
  }
  return { windows: upper.length, doors: doors.length };
}

/** Strokes of the letters in use, on a field 4 wide and 6 high. */
const LETTERS: Record<string, number[][]> = { A: [[0, 0, 2, 6], [2, 6, 4, 0], [0.8, 2.2, 3.2, 2.2]], C: [[4, 5.4, 2.6, 6], [2.6, 6, 0.6, 5], [0.6, 5, 0, 3], [0, 3, 0.6, 1], [0.6, 1, 2.6, 0], [2.6, 0, 4, 0.6]], E: [[0, 0, 0, 6], [0, 6, 3.6, 6], [0, 3, 3, 3], [0, 0, 3.6, 0]], G: [[4, 5.3, 2.6, 6], [2.6, 6, 0.6, 5], [0.6, 5, 0, 3], [0, 3, 0.6, 1], [0.6, 1, 2.6, 0], [2.6, 0, 4, 0.8], [4, 0.8, 4, 2.8], [4, 2.8, 2.4, 2.8]], H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]], I: [[2, 0, 2, 6]], K: [[0, 0, 0, 6], [0, 2.4, 3.8, 6], [1.3, 3.6, 4, 0]], L: [[0, 6, 0, 0], [0, 0, 3.6, 0]], N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]], O: [[2, 6, 0.5, 5], [0.5, 5, 0, 3], [0, 3, 0.5, 1], [0.5, 1, 2, 0], [2, 0, 3.5, 1], [3.5, 1, 4, 3], [4, 3, 3.5, 5], [3.5, 5, 2, 6]], P: [[0, 0, 0, 6], [0, 6, 2.8, 6], [2.8, 6, 3.9, 4.6], [3.9, 4.6, 2.8, 3], [2.8, 3, 0, 3]], R: [[0, 0, 0, 6], [0, 6, 2.8, 6], [2.8, 6, 3.9, 4.6], [3.9, 4.6, 2.8, 3], [2.8, 3, 0, 3], [2, 3, 4, 0]], S: [[3.8, 5.2, 2.2, 6], [2.2, 6, 0.4, 5], [0.4, 5, 1, 3.4], [1, 3.4, 3.2, 2.6], [3.2, 2.6, 3.7, 1.1], [3.7, 1.1, 2, 0], [2, 0, 0, 0.8]], T: [[2, 0, 2, 6], [0, 6, 4, 6]], V: [[0, 6, 2, 0], [2, 0, 4, 6]], Y: [[0, 6, 2, 3], [4, 6, 2, 3], [2, 3, 2, 0]] };
const drawn = new Map<string, Patch>();
/** Board with one word in plain capitals. The same word on the same paint is one picture. */
export function lettering(word: string, paint: number): Patch {
  const key = `${word},${paint}`, old = drawn.get(key); if (old) return old;
  const h = 32, unit = 2.6, step = 5.9 * unit, w = Math.round(word.length * step + 22), rgb = new Uint8Array(w * h * 3), ground = PAINTS[Math.max(0, paint)], ink: Vec3 = [0.5, 0.41, 0.24];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let near = 9; const u = x + 0.5 - 11, i = Math.floor(u / step), strokes = LETTERS[word[i]] ?? [];
    for (const [ax, ay, bx, by] of strokes) { const px = (u - i * step) / unit - 0.6, py = (h - y - 0.5 - 8) / unit, dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))); near = Math.min(near, Math.hypot(ax + dx * t - px, ay + dy * t - py)); }
    const t = Math.max(0, Math.min(1, (0.62 - near) * unit + 0.5)), rim = x < 2 || y < 2 || x >= w - 2 || y >= h - 2 ? 0.6 : 0; for (let k = 0; k < 3; k++) rgb[(y * w + x) * 3 + k] = toBytes(ground[k] * (1 + noise(x * 0.12, y * 0.3, 3) * 0.3) * (1 - Math.max(t, rim)) + ink[k] * Math.max(t, rim) * (rim > t ? 0.5 : 1));
  }
  const patch = { w, h, rgb }; drawn.set(key, patch); return patch;
}
