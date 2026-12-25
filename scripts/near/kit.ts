/**
 * Invented house fronts in the manner of the old town, for streets the aerial photo cannot see into. Every house is put together from
 * the same parts by its seed: windows with stone frames, portals, shop fronts, cornices, pipes. None of them copies a real house.
 */
import { KINDS, type Kind } from '../../src/city/near/format.ts';
import type { Patch, Vec3 } from './types.ts';
import { chance, inset, ngon, noise, on, square, toBytes, type Hole, type Look, type Mason, type P2, type Plane, type RGB } from './masonry.ts';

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
  /** Shops built before this house, so that neighbours do not trade in the same things. */
  trade?: number;
  /** How much wider or narrower than usual the window over each axis is. */
  widths?: number[];
  /** Only a ground floor, up to `eave`: the storeys above are somebody else's. Keeps to quiet colours of paint. */
  low?: boolean;
}
/** Walls and ceiling of the room behind a shop window, lit from inside. There is no pane in front, so the kind should not mirror. Plain glass until the game knows this kind. */
export const SHOPGLASS = ((KINDS as readonly string[]).includes('shopglass') ? 'shopglass' : 'glass') as Kind;
/** Its colour; also marks these surfaces while they are plain glass. */
export const SHOPLIGHT: RGB = [92, 67, 43];
type Manner = 'plain' | 'framed' | 'baroque';

const bytes = (c: ArrayLike<number>, f = 1): RGB => [toBytes(c[0] * f), toBytes(c[1] * f), toBytes(c[2] * f)];
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Vec3;
const STONE: Vec3 = [0.3, 0.27, 0.225], CREAM: Vec3 = [0.42, 0.375, 0.3], IRON: RGB = [38, 38, 40];
/** Painted wood of shops and doors: bottle green, brown, oxblood, near black, oak, grey blue. */
const PAINTS: Vec3[] = [[0.02, 0.045, 0.032], [0.07, 0.037, 0.02], [0.08, 0.018, 0.015], [0.018, 0.018, 0.02], [0.13, 0.075, 0.036], [0.05, 0.065, 0.08]];
/** Only kinds of trade, no names. */
export const TRADES = ['KNIHY', 'PAPIR', 'SKLO', 'KAVA', 'PIVNICE', 'GALERIE', 'VINO', 'PEKARNA', 'KLENOTY', 'HRACKY'];

/** Low arch: a part of an ellipse over the springing. `arch` in masonry.ts makes the pointed ones. */
export function bow(c: number, half: number, low: number, spring: number, rise: number, n = 8): Hole {
  return { low, ring: [[c - half, low], [c + half, low], ...Array.from({ length: n + 1 }, (_, i): P2 => { const t = (Math.PI * i) / n; return [c + half * Math.cos(t), spring + rise * Math.sin(t)]; })] };
}
const topOf = (h: Hole) => Math.max(...h.ring.map((p) => p[1]));

/** Water that ran down once: where it starts, how far it got, how wide and how dark it is. */
interface Drip { a: number; y: number; long: number; wide: number; dark: number }
/** Starts at random places under a ledge. Most are short, a few long; many places stay clean. */
function dripsFrom(l: number, r: number, y: number, each: number, longest: number, seed: number): Drip[] {
  return Array.from({ length: Math.ceil((r - l) / each) }, (_, i) => { const u = (q: number) => chance(i, q + Math.round(y * 10), seed), t = u(1); return { a: l + (r - l) * u(2), y, long: 0.15 + longest * t * t * t, wide: 0.03 + 0.11 * u(3), dark: u(4) < 0.35 ? 0 : 0.1 + 0.26 * u(5) }; }).filter((d) => d.dark > 0);
}
/** How much light the drips take at a place: they fade downwards, wander a little and have soft sides. */
function wet(drips: Drip[], a: number, y: number, texel: number, seed: number): number {
  let t = 1;
  for (const d of drips) { const down = d.y - y; if (down < 0 || down > d.long) continue; const side = Math.abs(a - d.a - (noise(down * 1.3, d.a * 3, seed) - 0.5) * 0.12), half = d.wide * (0.6 + 0.4 * noise(down * 2, d.a, seed + 1)) + texel * 0.5; if (side < half) t *= 1 - d.dark * (1 - down / d.long) * (1 - side / half); }
  return t;
}
/** Clouds, grain and mended places, without any direction. */
function patina(a: number, y: number, c: number, r: number, seed: number): number { return 1 + (noise(a * 0.35, y * 0.4, seed + 20) - 0.5) * 0.3 + (noise(a * 1.4, y * 1.2, seed + 11) - 0.5) * 0.16 + (noise(a * 5, y * 5, seed + 13) - 0.5) * 0.08 + (chance(c, r, seed) - 0.5) * 0.05; }

/** One small picture per house: its plaster with what rain, splashes and repairs did to it, and the joints of a rusticated ground floor. */
export function plaster(f: Front, base: number, field: Vec3, below: Vec3, rustic: boolean, sills: { l: number; r: number; y: number }[], lamp?: { a: number; y: number }): Patch {
  const texel = Math.max(0.07, f.wide / 420), w = Math.round(f.wide / texel), h = Math.round((f.eave - base) / texel), rgb = new Uint8Array(w * h * 3), { seed } = f;
  const mends = Array.from({ length: 6 }, (_, i) => ({ a: chance(i, 1, seed) * f.wide, y: base + chance(i, 2, seed) * (f.eave - base), ra: 0.4 + chance(i, 3, seed) * 1.5, ry: 0.3 + chance(i, 4, seed) * 1.0, by: (chance(i, 5, seed) - 0.45) * 0.2 }));
  const drips = [...dripsFrom(0, f.wide, f.eave - 0.55, 0.42, 3.2, seed), ...dripsFrom(0, f.wide, f.ground - 0.03, 0.5, 1.5, seed + 1), ...sills.flatMap(({ l, r, y }, i) => [...dripsFrom(l, r, y, 0.4, 1.3, seed + 2 + i), ...[l + 0.03, r - 0.03].filter((_, k) => chance(i, 8 + k, seed) < 0.6).map((a, k): Drip => ({ a, y, long: 0.3 + 1.2 * chance(i, 10 + k, seed), wide: 0.06, dark: 0.3 }))])];
  const near: Drip[][] = Array.from({ length: Math.ceil(f.wide) + 1 }, () => []); for (const d of drips) for (let k = Math.max(0, Math.floor(d.a - 0.3)); k <= Math.min(near.length - 1, d.a + 0.3); k++) near[k].push(d);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const a = (c + 0.5) * texel, y = f.eave - (r + 0.5) * texel, up = y - f.foot(a), low = y < f.ground; let t = patina(a, y, c, r, seed) * wet(near[Math.floor(a)], a, y, texel, seed);
    for (const m of mends) { const d = Math.max(Math.abs(a - m.a) / m.ra, Math.abs(y - m.y) / m.ry) + (noise(a * 3, y * 3, seed + 9) - 0.5) * 0.35; if (d < 1) t *= 1 + m.by * Math.min(1, (1 - d) * 6); }
    // Soot just under the ledges, dirt right under the sills, splashes and damp at the foot.
    for (const l of [f.eave - 0.55, f.ground - 0.03]) { const d = l - y; if (d > 0 && d < 0.7) t *= 1 - 0.3 * (1 - d / 0.7) * (0.3 + 0.7 * noise(a * 1.7, l, seed + 5)); }
    for (const q of sills) { const d = q.y - y; if (d > 0 && d < 0.4 && a > q.l - 0.05 && a < q.r + 0.05) t *= 1 - 0.28 * (1 - d / 0.4) * (0.3 + 0.7 * noise(a * 4, q.y, seed + 6)); }
    t *= 1 - 0.45 * Math.max(0, 1 - up / (0.35 + 1.3 * noise(a * 0.9, 0, seed + 12)));
    if (low && rustic && up > 0.7) { const k = (y - f.ground + 40) / 0.46, row = Math.floor(k), q = a / 0.95 + (row % 2) * 0.5; if ((k - row) * 0.46 < texel) t *= 0.62; else if ((q - Math.floor(q)) * 0.95 < texel) t *= 0.72; t *= 1 + (chance(row, Math.floor(q), seed) - 0.5) * 0.12; }
    // The patch of light behind a lamp is part of the colour: there are no real lights in the street.
    const glow = lamp ? 1.9 * Math.exp(-(((a - lamp.a) / 0.85) ** 2) - ((y - lamp.y + 0.15) / (y < lamp.y ? 1.25 : 0.7)) ** 2) : 0;
    const own = low ? below : field; for (let k = 0; k < 3; k++) rgb[(r * w + c) * 3 + k] = toBytes(Math.min(0.88, own[k] * Math.max(0.25, t) * (k === 2 ? 1 - 0.08 * (1 - Math.min(1, t)) : 1) * (1 + glow * [1.15, 0.85, 0.5][k])));
  }
  return { w, h, rgb };
}

/** Weather for everything that stands out of the wall, shared by all houses; its colour comes as a tint. Bright places are 0.95 at most. */
let grimeOnce: Patch | null = null;
function grime(): Patch {
  if (grimeOnce) return grimeOnce;
  const texel = 0.06, w = 200, h = 300, rgb = new Uint8Array(w * h * 3), drips = Array.from({ length: 9 }, (_, i) => dripsFrom(0, w * texel, h * texel - i * 2, 0.45, 1.2, 60 + i)).flat();
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const a = (c + 0.5) * texel, y = (h - r - 0.5) * texel, spot = noise(a * 2.3, y * 2.3, 71), t = 0.86 * patina(a, y, c, r, 70) * wet(drips, a, y, texel, 70) * (spot > 0.72 ? 1 - (spot - 0.72) * 1.4 : 1); rgb.fill(toBytes(Math.min(0.95, t)), (r * w + c) * 3, (r * w + c) * 3 + 3); }
  return grimeOnce = { w, h, rgb };
}

/** Old outer walls nobody dressed up: party walls and backs. Drips from the top, patches where plaster fell off, bricked-up places. A tint gives the colour. */
let backOnce: Patch | null = null;
export const BACK = { wide: 16, high: 20 };
export function backWall(): Patch {
  if (backOnce) return backOnce;
  const texel = 0.08, w = Math.round(BACK.wide / texel), h = Math.round(BACK.high / texel), rgb = new Uint8Array(w * h * 3), drips = dripsFrom(0, BACK.wide, BACK.high - 0.1, 0.3, 5, 81);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const a = (c + 0.5) * texel, y = BACK.high - (r + 0.5) * texel, bare = noise(a * 0.55, y * 0.55, 83) + (noise(a * 3, y * 3, 84) - 0.5) * 0.25; let t = 0.8 * patina(a, y, c, r, 82) * wet(drips, a, y, texel, 82) * (1 - 0.35 * Math.max(0, 1 - (BACK.high - y) / 0.8) * noise(a * 1.5, 0, 85)), red = 0;
    if (bare > 0.81) { const row = Math.floor(y / 0.16), joint = y - row * 0.16 < 0.05; t *= joint ? 0.8 : 0.62 + 0.2 * chance(row, Math.floor(a / 0.3 + (row % 2) * 0.5), 86); red = joint ? 0.1 : 0.4; } else if (bare > 0.78) t *= 0.85;
    const v = Math.max(0.12, Math.min(0.95, t)); for (let k = 0; k < 3; k++) rgb[(r * w + c) * 3 + k] = toBytes(v * (1 - red * [0, 0.35, 0.55][k]));
  }
  return backOnce = { w, h, rgb };
}

/** Builds one front. Heights are world metres, places along the wall are metres from its left end. */
export function buildFront(m: Mason, f: Front) {
  const { plane: p, wide, eave, seed } = f, pick = (n: number) => chance(n, 77, seed), manner: Manner = pick(1) < 0.36 ? 'plain' : pick(1) < 0.72 ? 'framed' : 'baroque', rustic = pick(2) < 0.45, round = pick(3) < 0.62;
  const base = Math.min(f.foot(0), f.foot(wide)) - 0.5, below = rustic ? mix(f.colour, STONE, 0.55) : pick(4) < 0.4 ? mix(f.colour, STONE, 0.35) : f.colour;
  // Frames are painted plaster near the colour of the wall, or weathered stone.
  const trim = mix(pick(16) < 0.35 ? mix(STONE, f.colour, 0.25) : mix(f.colour, CREAM, 0.3 + 0.25 * pick(21)), f.colour, manner === 'baroque' ? 0.25 : 0), slip = pick(22) * 0.4;
  /** Weathered part in a colour. `f` makes it lighter or darker. */
  const weathered = (kind: Kind, c: Vec3, by = 1, open = 255): Look => ({ kind, open, paint: { patch: grime(), uv: (q) => [slip + (((q[0] - p.o[0]) * p.r[0] + (q[2] - p.o[2]) * p.r[2]) / Math.max(12, wide)) * 0.6, Math.max(0, Math.min(1, (eave + 1 - q[1]) / 26))], tint: bytes(c, by / 0.86) } });
  const dressed = weathered('plaster', trim), edgeOf = weathered('plaster', trim, 1.14), dirty = weathered('plaster', trim, 0.72), stone = weathered('sandstone', mix(STONE, f.colour, 0.2), 0.78), paintWood = f.low ? PAINTS[[0, 1, 3, 5][Math.floor(pick(5) * 4)]] : PAINTS[Math.floor(pick(5) * PAINTS.length)], wood: Look = { kind: 'wood', tint: bytes(paintWood), open: 190 };
  const frames = pick(6) < 0.62 ? mix([0.33, 0.31, 0.27], [0.24, 0.21, 0.17], pick(23)) : pick(6) < 0.85 ? ([0.085, 0.045, 0.026] as Vec3) : ([0.05, 0.07, 0.06] as Vec3), frame: Look = { kind: 'wood', tint: bytes(frames), open: 200 };
  const plate = (l: number, y0: number, r: number, y1: number, d: number, look: Look) => { if (r - l > 0.005 && y1 - y0 > 0.005) m.face([on(p, l, y0, d), on(p, r, y0, d), on(p, r, y1, d), on(p, l, y1, d)], look); };
  /** Block on the wall: front, upper side, under side and, when asked for, its ends. */
  const block = (l: number, y0: number, r: number, y1: number, d: number, look: Look, ends = true, back = 0) => {
    plate(l, y0, r, y1, d, look); m.face([on(p, l, y1, d), on(p, r, y1, d), on(p, r, y1, back), on(p, l, y1, back)], look); m.face([on(p, l, y0, back), on(p, r, y0, back), on(p, r, y0, d), on(p, l, y0, d)], { ...look, open: 120 });
    if (ends) { m.face([on(p, l, y0, 0), on(p, l, y0, d), on(p, l, y1, d), on(p, l, y1, 0)], look); m.face([on(p, r, y0, d), on(p, r, y0, 0), on(p, r, y1, 0), on(p, r, y1, d)], look); }
  };
  const chain = (h: Hole, d: number) => [...h.ring.slice(1), h.ring[0]].map(([a, y]) => on(p, a, y, d));
  /** Flat stone frame around an opening, open below. */
  const border = (h: Hole, wideness: number, d: number, look: Look) => { const o = inset(h, -wideness, 0); m.rings(chain(o, 0), chain(o, d), look === dressed ? edgeOf : look, false); m.rings(chain(o, d), chain(h, d), look, false); m.rings(chain(h, d), chain(h, 0), look, false); };
  const sides = (h: Hole, deep: number, look: Look, inner = 140, floor = false) => { const at0 = p.o, n = p.n; m.rings(chain(h, 0), chain(h, -deep), { ...look, open: (q) => 225 - (225 - inner) * Math.min(1, -((q[0] - at0[0]) * n[0] + (q[2] - at0[2]) * n[2]) / deep) }, floor); };

  // Openings of the ground floor stand under the windows above, joined where those are close together.
  const holes: Hole[] = [], doors: { hole: Hole; what: 'portal' | 'shop' | 'passage' | 'small' }[] = [], clearTop = (a: number) => Math.min(f.ground - 0.5, f.foot(a) + 3.6);
  const spots: number[] = []; for (const a of f.axes) if (!spots.length || a - spots[spots.length - 1] > 2.35) spots.push(a);
  if (!spots.length && wide > 2.4) spots.push(wide / 2);
  const gate = f.entrance && wide > 3.4 ? Math.floor(pick(7) * spots.length) : -1;
  spots.forEach((a, i) => {
    const room = Math.min(a, wide - a, i ? (a - spots[i - 1]) / 2 : 9, i < spots.length - 1 ? (spots[i + 1] - a) / 2 : 9) - 0.26, top = clearTop(a), foot = f.foot(a); if (room < 0.42 || top - foot < 1.9) return;
    const what = i === gate ? (wide > 9 && pick(8) < 0.3 ? 'passage' : 'portal') : room > 0.75 && pick(60 + i) < 0.8 ? 'shop' : 'small', half = Math.min(room, what === 'passage' ? 1.35 : what === 'portal' ? 0.95 : what === 'shop' ? 1.75 : 0.5);
    const low = what === 'small' ? foot + 1.05 : base, curved = what !== 'small' && round, rise = curved ? Math.min(half, 0.95) * (pick(9) < 0.5 ? 1 : 0.6) : 0, high = what === 'small' ? Math.min(top, foot + 2.6) : top;
    const hole = curved ? bow(a, half, low, high - rise, rise) : square(a, half, low, high); holes.push(hole); doors.push({ hole, what });
  });

  const halfAt = (r: Row, i: number) => r.half * (f.widths?.[i] ?? 1);
  // A lantern on an arm, one on every second house or so. It is lit.
  const lamp = f.entrance && wide > 5 && pick(17) < 0.55 ? (() => { const a = wide * (0.3 + 0.4 * pick(18)); return { a: f.axes.every((q) => Math.abs(q - a) > (f.rows[0]?.half ?? 1.2) + 0.3) ? a : f.axes.length > 1 ? (f.axes[0] + f.axes[1]) / 2 : 0.35, y: f.ground + 0.42 }; })() : null;

  // Upper windows. The storey above the ground floor is the finest one and gets the richest hoods.
  const upper: { a: number; row: number; half: number; hole: Hole }[] = [];
  f.rows.forEach((r, row) => { const curved = row === f.rows.length - 1 && pick(10) < (manner === 'baroque' ? 0.4 : 0.22); f.axes.forEach((a, i) => { const half = halfAt(r, i), hole = curved ? bow(a, half, r.low, r.high - half * 0.35, half * 0.35, 6) : square(a, half, r.low, r.high); upper.push({ a, row, half, hole }); holes.push(hole); }); });
  const patch = plaster(f, base, f.colour, below, rustic, upper.map(({ a, half, hole }) => ({ l: a - half - 0.16, r: a + half + 0.16, y: hole.low - 0.08 })), lamp ? { a: lamp.a, y: lamp.y - 0.42 } : undefined);
  const wallPaint = { patch, uv: (q: Vec3): P2 => [((q[0] - p.o[0]) * p.r[0] + (q[2] - p.o[2]) * p.r[2]) / wide, (eave - q[1]) / (eave - base)] };
  const sky = (q: Vec3) => 165 + 85 * Math.min(1, Math.max(0, (q[1] - base) / 5)), field: Look = { kind: 'plaster', paint: wallPaint, open: sky };
  m.wall(p, 0, wide, base, eave, holes, field, [], [base + 2, base + 5]);

  const edge = 0.12 + 0.06 * pick(24), thick = 0.025 + 0.015 * pick(25), order = pick(11) < 0.5, sash = -(0.09 + 0.13 * pick(26)), bars = pick(27), blinds = pick(28) < 0.4, tight = Math.min(...f.axes.slice(1).map((a, i) => a - f.axes[i]), 9) / 2 - (f.rows[0]?.half ?? 0.5) - edge;
  // About every third house has shutters, where they fit between the windows.
  const shutters = manner !== 'baroque' && pick(29) < 0.42 && tight > 0.42, leafColour = [[0.05, 0.085, 0.06], [0.1, 0.06, 0.035], [0.12, 0.13, 0.125], [0.06, 0.08, 0.1]][Math.floor(pick(30) * 4)] as Vec3; let boxes = 0;
  for (const { a, row, half, hole } of upper) {
    const r = { ...f.rows[row], half }, top = topOf(hole), curved = hole.ring.length > 4, u = (q: number) => chance(Math.round(a * 20) + q * 131, row + 3, seed); sides(hole, 0.01 - sash + 0.05, dressed, 140, true);
    // Mostly dark behind the glass, sometimes with a trace of a lit room further in.
    const lit = u(1) < 0.12; m.fill(p, hole, sash - 0.05, { kind: 'glass', tint: lit ? [74, 54, 34] : u(1) < 0.3 ? [40, 40, 42] : [22, 24, 27], open: 200 });
    const cloth = (l: number, y0: number, q: number, y1: number, c: Vec3) => plate(l, y0, q, y1, sash - 0.035, { kind: 'cloth', tint: bytes(c), open: 150 }), pale: Vec3 = mix([0.36, 0.33, 0.28], [0.3, 0.22, 0.15], u(2)), l = a - r.half, q = a + r.half, spring = curved ? hole.ring[2][1] : top, high = spring - hole.low, inside = u(3);
    if (blinds && inside < 0.45) cloth(l, spring - high * (0.2 + 0.75 * u(4)), q, spring, pale);
    else if (inside < 0.35) { const w = r.half * (0.25 + 0.35 * u(4)); cloth(l, hole.low, l + w, spring, pale); cloth(q - w * (0.7 + 0.5 * u(5)), hole.low, q, spring, pale); }
    else if (inside < 0.5) cloth(l, hole.low, q, hole.low + high * (0.35 + 0.15 * u(4)), pale);
    else if (inside < 0.56) cloth(l, hole.low, q, spring, mix(pale, [0.2, 0.17, 0.13], 0.4));
    const rim = inset(hole, 0.06); m.rings(hole.ring.map((t) => on(p, t[0], t[1], sash)), rim.ring.map((t) => on(p, t[0], t[1], sash)), frame);
    const tall = r.high - r.low, cross = r.low + tall * (tall > 1.35 ? 0.68 : 0.62), wing = !curved && u(6) < 0.07 ? (u(7) < 0.5 ? -1 : 1) : 0;
    plate(a - 0.035, rim.low, a + 0.035, top - 0.05, sash + 0.006, frame); if (tall > 1.1) plate(l + 0.06, cross - 0.035, q - 0.06, cross + 0.035, sash + 0.01, frame);
    if (tall > 1.4 && bars < 0.7) for (const t of bars < 0.35 ? [0.5] : [0.34, 0.67]) plate(l + 0.06, rim.low + (cross - rim.low) * t - 0.013, q - 0.06, rim.low + (cross - rim.low) * t + 0.013, sash + 0.003, frame);
    if (wing) {
      // One wing stands open to the street: dark room behind it, the leaf itself seen from both sides.
      const x0 = wing < 0 ? l + 0.06 : a + 0.035, x1 = wing < 0 ? a - 0.035 : q - 0.06, y0 = rim.low, y1 = cross - 0.035, long = x1 - x0, turn = 0.9 + 0.7 * u(8), hinge = wing < 0 ? x0 : x1, far = hinge + (wing < 0 ? 1 : -1) * long * Math.cos(turn), out = long * Math.sin(turn);
      plate(x0, y0, x1, y1, sash + 0.012, { kind: 'cloth', tint: [16, 15, 14], open: 60 });
      const leaf = (s: number, e: number, v0: number, v1: number, lift: number, look: Look) => { const at0 = (t: number, y: number) => on(p, hinge + (far - hinge) * t, y, sash + 0.02 + out * t), n = p.r.map((v, k) => (v * -out * (wing < 0 ? 1 : -1) + p.n[k] * long * Math.cos(turn)) / long) as Vec3, move = (c: Vec3, k: number): Vec3 => [c[0] + n[0] * k, c[1], c[2] + n[2] * k], c = [at0(s, v0), at0(e, v0), at0(e, v1), at0(s, v1)]; const front = c.map((v) => move(v, lift)), back = c.map((v) => move(v, -lift)); m.face(wing < 0 ? front : [...front].reverse(), look); m.face(wing < 0 ? [...back].reverse() : back, look); };
      leaf(0, 1, y0, y1, 0.012, // not glass: the game would put a lamp behind it
        { kind: 'metal', tint: [34, 37, 42] }); for (const [s, e, v0, v1] of [[0, 0.12, y0, y1], [0.88, 1, y0, y1], [0.12, 0.88, y0, y0 + 0.06], [0.12, 0.88, y1 - 0.06, y1]]) leaf(s, e, v0, v1, 0.02, frame);
    }
    border(hole, edge, thick, dressed); block(l - edge - 0.03, r.low - 0.08, q + edge + 0.03, r.low, 0.1, dirty);
    if (shutters && row < f.rows.length - (pick(31) < 0.4 ? 1 : 0)) for (const s of [-1, 1]) {
      const w = r.half * 0.98, x0 = s < 0 ? l - edge - 0.02 - w : q + edge + 0.02, shut = u(9) < 0.08, look: Look = { kind: 'wood', tint: bytes(leafColour, 0.85 + 0.3 * u(10 + s)) }; if (x0 < 0.06 || x0 + w > wide - 0.06) continue;
      const [s0, d] = shut ? [s < 0 ? l : a, thick + 0.012] : [x0, 0.05]; block(s0, r.low + 0.02, s0 + w, spring - 0.01, d, look); for (const [t0, t1] of [[0.08, 0.46], [0.54, 0.92]]) plate(s0 + 0.07, r.low + tall * t0, s0 + w - 0.07, r.low + tall * t1, d + 0.004, { ...look, tint: bytes(leafColour, 0.55) });
    }
    if (!wing && boxes < 3 && row < 3 && u(12) < 0.07) {
      boxes++; block(l + 0.04, r.low, q - 0.04, r.low + 0.15, 0.24, { kind: 'wood', tint: [74, 50, 36] });
      for (let k = 0, n = Math.round(r.half * 9); k < n; k++) { const c = on(p, l + 0.1 + ((q - l - 0.2) * (k + 0.5)) / n, 0, 0.13 + 0.07 * (u(20 + k) - 0.5)), y = r.low + 0.12, high = 0.13 + 0.16 * u(30 + k), wide_ = 0.08 + 0.04 * u(40 + k), bloom = u(50 + k) < 0.4; m.loft([{ path: ngon(c[0], c[2], wide_ * 0.6, 5), y }, { path: ngon(c[0], c[2], wide_, 5, u(k)), y: y + high * 0.6 }, { path: ngon(c[0], c[2], wide_ * 0.35, 5), y: y + high }], { kind: 'cloth', tint: bloom ? (u(14) < 0.5 ? [138, 40, 44] : [150, 92, 104]) : [44 + Math.round(24 * u(60 + k)), 66 + Math.round(20 * u(60 + k)), 36], open: 220 }, false); }
    }
    if (manner === 'plain') continue;
    if (row === 0 || (manner === 'baroque' && row === 1 && order)) {
      const x0 = l - edge - 0.03, x1 = q + edge + 0.03, y = top + edge + 0.08; block(x0, y, x1, y + 0.08, 0.13, dressed); if (manner === 'baroque') block(x0 + 0.05, y - 0.05, x1 - 0.05, y, 0.07, dirty, false);
      if (manner === 'baroque' && row === 0 && y + 0.45 < (f.rows[1]?.low ?? eave - 0.8) - 0.15) {
        const crown = y + 0.08 + (x1 - x0) * 0.17; m.face([on(p, x0, y + 0.08, 0.05), on(p, x1, y + 0.08, 0.05), on(p, a, crown, 0.05)], dressed);
        for (const [s, e] of [[[x0, y + 0.08], [a, crown]], [[a, crown], [x1, y + 0.08]]] as [P2, P2][]) { m.face([on(p, s[0], s[1], 0.12), on(p, e[0], e[1], 0.12), on(p, e[0], e[1] + 0.055, 0.12), on(p, s[0], s[1] + 0.055, 0.12)], dressed); m.face([on(p, s[0], s[1] + 0.055, 0.12), on(p, e[0], e[1] + 0.055, 0.12), on(p, e[0], e[1] + 0.055, 0), on(p, s[0], s[1] + 0.055, 0)], edgeOf); }
      }
    }
  }
  // Flat pilaster strips, close to the colour of the wall: at the ends of the house, on some houses between the windows too.
  if (manner === 'baroque' && f.rows.length) for (let i = 0; i <= f.axes.length; i++) { if (i && i < f.axes.length && pick(32) < 0.6) continue; const l = i ? f.axes[i - 1] + f.rows[0].half + edge + 0.1 : 0.04, r = i < f.axes.length ? f.axes[i] - f.rows[0].half - edge - 0.1 : wide - 0.04, end = !i || i === f.axes.length, half = Math.min(0.17, (r - l) / 2 - 0.08), c = end ? (i ? r - half : l + half) : (l + r) / 2; if (half > 0.1) block(c - half, f.ground + 0.2, c + half, eave - 0.62, 0.035, weathered('plaster', mix(f.colour, trim, 0.55))); }

  // Ledge over the ground floor, now and then another one higher up, and the main cornice.
  const line: P2[] = [on(p, 0.01, 0), on(p, wide - 0.01, 0)].map((q): P2 => [q[0], q[2]]);
  m.moulding(line, [[0, f.ground - 0.06], [0.05, f.ground - 0.03], [0.14, f.ground + 0.07], [0.14, f.ground + 0.13], [0, f.ground + 0.19]], dressed, false);
  if (!f.low) {
  if (manner !== 'plain' && f.rows.length > 2) { const y = (f.rows[f.rows.length - 2].high + f.rows[f.rows.length - 1].low) / 2; if (f.rows[f.rows.length - 1].low - f.rows[f.rows.length - 2].high > 1) m.course(line, y - 0.08, 0.09, 0.16, dressed, false); }
  const deep = manner === 'plain' ? 0.34 : 0.48; m.moulding(line, [[0, eave - 0.62], [0.06, eave - 0.58], [0.08, eave - 0.42], [deep * 0.6, eave - 0.27], [deep * 0.9, eave - 0.22], [deep * 0.9, eave - 0.1], [deep, eave - 0.05], [deep, eave + 0.02], [0, eave + 0.05]], dressed, false);
  // Gutter and pipe.
  m.moulding(line, [[deep - 0.02, eave - 0.02], [deep + 0.1, eave - 0.01], [deep + 0.13, eave + 0.08], [deep, eave + 0.06]], { kind: 'copper', tint: [92, 84, 74] }, false);
  }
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
    const deepIn = what === 'shop' ? 0.16 : 0.38, d = -deepIn + 0.06, rail = Math.min(spring, top - 0.32); sides(hole, deepIn, stone);
    if (what === 'portal') m.fill(p, hole, -deepIn, { kind: 'glass', tint: [30, 31, 33], open: 180 });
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
    const trade = TRADES[(((f.trade ?? 0) + shops) * 3) % TRADES.length], door = pick(30 + shops) < 0.45 || r - l < 1.7, split = door && r - l > 1.7 ? l + (r - l) * (pick(40 + shops) < 0.5 ? 0.36 : 0.64) : 0;
    // Painted wooden front: riser, posts, rail, panes above.
    for (const [x0, x1, isDoor] of (split ? (split < c ? [[l, split, true], [split, r, false]] : [[l, split, false], [split, r, true]]) : [[l, r, door]]) as [number, number, boolean][]) {
      const riser = foot + (isDoor ? 0.45 : 0.32 + 0.2 * pick(33)), g = 0.06; plate(x0, base, x1, riser, d, wood); plate(x0 + 0.12, foot + 0.1, x1 - 0.12, riser - 0.06, d + 0.02, panel);
      for (const x of [x0, x1 - g]) plate(x, riser, x + g, rail, d + 0.03, wood);
      if (isDoor) { plate(x0 + g, riser, x1 - g, rail, d - 0.02, { kind: 'glass', tint: [52, 42, 32], open: 170 }); plate(x0 + g, foot + 1.05, x1 - g, foot + 1.13, d + 0.01, wood); continue; }
      // Behind the frame a real room of a window: floor, a shelf, lit walls (along the street one sees the sides, hardly the back) and plain shapes for goods.
      const back = -(0.75 + 0.35 * pick(34)), a0 = x0 + 0.02, a1 = x1 - 0.02, inner: Look = { kind: SHOPGLASS, tint: SHOPLIGHT, open: 120 }, q = (a: number, y: number, e: number) => on(p, a, y, e), u = (k: number) => chance(k, Math.round(x0 * 50), seed + 3);
      m.face([q(a0, riser, back), q(a1, riser, back), q(a1, rail, back), q(a0, rail, back)], inner);
      m.face([q(a0, riser, d), q(a1, riser, d), q(a1, riser, back), q(a0, riser, back)], { kind: 'wood', tint: bytes([0.12, 0.08, 0.045]), open: 90 }); m.face([q(a0, rail, back), q(a1, rail, back), q(a1, rail, d), q(a0, rail, d)], inner);
      m.face([q(a0, riser, d), q(a0, riser, back), q(a0, rail, back), q(a0, rail, d)], inner); m.face([q(a1, riser, back), q(a1, riser, d), q(a1, rail, d), q(a1, rail, back)], inner);
      const shelf = riser + (rail - riser) * (0.42 + 0.14 * u(1)), wares = (y: number, near: number, room: number, n: number) => stock(m, p, trade, a0 + 0.08, a1 - 0.08, y, near, room, (k) => chance(k, n, seed + 4));
      wares(riser, -0.36, Math.min(0.75, shelf - riser - 0.08), Math.round(x0 * 50));
      if (rail - riser > 1.5 && u(2) < 0.8) { const front = back + 0.38, look: Look = { kind: 'wood', tint: bytes([0.12, 0.08, 0.045]) }; plate(a0, shelf - 0.03, a1, shelf, front, look); m.face([q(a0, shelf, front), q(a1, shelf, front), q(a1, shelf, back), q(a0, shelf, back)], look); m.face([q(a0, shelf - 0.03, back), q(a1, shelf - 0.03, back), q(a1, shelf - 0.03, front), q(a0, shelf - 0.03, front)], { ...look, open: 60 }); wares(shelf, back + 0.2, Math.min(0.5, rail - shelf - 0.15), Math.round(x0 * 50) + 1); }
      if (x1 - x0 > 1.9) plate((x0 + x1) / 2 - 0.02, riser, (x0 + x1) / 2 + 0.02, rail, d + 0.02, wood);
    }
    // Panes above the rail.
    if (top - rail > 0.12) { const upperPart: Hole = { low: rail, ring: hole.ring.map(([x, y]): P2 => [x, Math.max(rail, y)]) }; m.fill(p, upperPart, d - 0.02, { kind: 'glass', tint: [40, 36, 31], open: 170 }); }
    plate(l, rail - 0.07, r, rail + 0.07, d + 0.04, wood); if (curved) for (const t of [0.33, 0.67]) plate(l + (r - l) * t - 0.02, rail + 0.07, l + (r - l) * t + 0.02, rail + (top - rail) * 0.86, d + 0.02, wood);
    if (pick(50 + shops) < 0.75) {
      const word = trade, wideness = Math.min(r - l + 0.3, 0.34 * word.length + 0.5), y = Math.min(top + 0.22, f.ground - 0.52), pict = lettering(word, PAINTS.indexOf(paintWood));
      block(c - wideness / 2, y, c + wideness / 2, y + 0.38, 0.09, wood);
      m.face([on(p, c - wideness / 2, y, 0.093), on(p, c + wideness / 2, y, 0.093), on(p, c + wideness / 2, y + 0.38, 0.093), on(p, c - wideness / 2, y + 0.38, 0.093)], { kind: 'wood', open: 230, paint: { patch: pict, uv: (q) => [(((q[0] - p.o[0]) * p.r[0] + (q[2] - p.o[2]) * p.r[2]) - c) / wideness + 0.5, 1 - (q[1] - y) / 0.38] } });
    }
  }
  const iron: Look = { kind: 'metal', tint: IRON }, arm = (a: number, y: number, far: number) => { m.rib([on(p, a, y, 0), on(p, a, y, far)], [[0, 1, 0], [0, 1, 0]], 0.03, 0.03, iron); m.rib([on(p, a, y - 0.38, 0.01), on(p, a, y, far * 0.6)], [p.r, p.r], 0.02, 0.02, iron); };
  // Now and then a small dark sign on an iron arm, square to the wall, without a name.
  if (shops && pick(13) < 0.3 && wide > 4) { const a = pick(14) < 0.5 ? 0.5 : wide - 0.6, y = f.ground - 0.3, s: Vec3[] = Array.from({ length: 10 }, (_, i) => on(p, a, y - 0.36 + 0.26 * Math.sin((i * Math.PI) / 5), 0.5 + 0.26 * Math.cos((i * Math.PI) / 5))), look: Look = { kind: 'wood', tint: bytes(PAINTS[Math.floor(pick(15) * PAINTS.length)]) }; arm(a, y, 0.8); m.face(s, look); m.face([...s].reverse(), look); }
  const lamps: Vec3[] = [];
  if (lamp) {
    const { a, y } = lamp, c = on(p, a, 0, 0.75), box = (half: number, h: number) => ({ path: ngon(c[0], c[2], half, 6), y: h }); arm(a, y, 0.78);
    // A kind that is always lit: warm, brighter towards the top.
    m.loft([box(0.09, y - 0.62), box(0.15, y - 0.24)], { kind: 'lamp', tint: [255, 214, 150], open: 255 }, false); m.loft([box(0.03, y - 0.7), box(0.1, y - 0.61)], iron, false); m.loft([box(0.18, y - 0.25), box(0.16, y - 0.2), box(0.04, y - 0.06), box(0.02, y)], iron);
    lamps.push([c[0], y - 0.45, c[2]]);
  }
  return { windows: upper.length, doors: doors.length, shops, lamps };
}

/** Colours of covers, toys and boxes, linear. */
const COVERS: Vec3[] = [[0.2, 0.03, 0.025], [0.03, 0.07, 0.17], [0.04, 0.12, 0.06], [0.36, 0.25, 0.06], [0.3, 0.27, 0.2], [0.09, 0.04, 0.09], [0.12, 0.07, 0.04]];
/**
 * Goods on a shelf from `l` to `r`, standing on height `y` around `mid` metres behind the wall, at most `room` high. Every trade has two or
 * three simple shapes one knows from afar, made of few triangles; `lot` gives its numbers.
 */
function stock(m: Mason, p: Plane, trade: string, l: number, r: number, y: number, mid: number, room: number, lot: (k: number) => number) {
  let n = 0; const u = () => lot(++n), look = (c: Vec3, by = 1, kind: Kind = 'cloth'): Look => ({ kind, tint: bytes(c, by), open: 190 }), q = (a: number, h: number, e: number) => on(p, a, y + h, e), any = () => COVERS[Math.floor(u() * COVERS.length)];
  /** Block without back and bottom, which nobody sees. `e` is the middle of its depth. */
  const box = (a: number, b: number, h0: number, h1: number, e: number, deep: number, c: Look) => { const f = e + deep / 2, k = e - deep / 2; m.face([q(a, h0, f), q(b, h0, f), q(b, h1, f), q(a, h1, f)], c); m.face([q(a, h1, f), q(b, h1, f), q(b, h1, k), q(a, h1, k)], c); m.face([q(a, h0, k), q(a, h0, f), q(a, h1, f), q(a, h1, k)], c); m.face([q(b, h0, f), q(b, h0, k), q(b, h1, k), q(b, h1, f)], c); };
  /** Round thing standing upright: radius and height from below to above. */
  const turned = (a: number, e: number, shape: [r: number, h: number][], c: Look, sides = 6) => { const o = on(p, a, 0, e); m.loft(shape.map(([w, h]) => ({ path: ngon(o[0], o[2], w, sides), y: y + h })), c, shape[shape.length - 1][0] > 0.012); };
  /** Round thing lying along the shelf. */
  const lying = (a: number, b: number, h: number, e: number, w: number, c: Look, ends: Look = c, taper = 1) => { const ring = (x: number, s: number) => Array.from({ length: 6 }, (_, i) => { const t = (i * Math.PI) / 3 + 0.5; return q(x, h + w * s * Math.sin(t), e + w * s * Math.cos(t)); }), one = ring(a, taper), two = ring((a + b) / 2, 1), three = ring(b, taper); if (taper < 1) { m.rings(two, one, c); m.rings(three, two, c); } else m.rings(three, one, c); m.face([...one].reverse(), ends); m.face(three, ends); };
  const bottle = (a: number, e: number, h: number, c: Look) => turned(a, e, [[0.036, 0], [0.038, h * 0.58], [0.014, h * 0.75], [0.015, h]], c), glass = look([0.32, 0.36, 0.36], 1, 'metal'), shapes: Record<string, () => number> = {
    KNIHY: () => {
      if (u() < 0.6) { let a = 0; for (let k = 0, all = 4 + Math.floor(u() * 4); k < all; k++) { const w = 0.025 + 0.035 * u(); box(at0 + a, at0 + a + w, 0, Math.min(room, 0.19 + 0.12 * u()), mid, 0.16, look(any(), 0.8 + 0.5 * u())); a += w + 0.004; } return a; }
      for (let k = 0, h = 0; k < 3 + Math.floor(u() * 3) && h < room - 0.05; k++) { const w = 0.03 + 0.025 * u(), s = 0.03 * u(); box(at0 + s, at0 + 0.21 + s, h, h + w, mid, 0.17, look(any(), 0.8 + 0.5 * u())); h += w; } return 0.25;
    },
    PAPIR: () => {
      if (u() < 0.5) { const w = 0.035; for (const [x, h] of [[0, w], [2 * w, w], [w, 2.73 * w]]) lying(at0, at0 + 0.34, h, mid + x - w, w, look(mix([0.42, 0.39, 0.33], any(), 0.35 * u())), look([0.5, 0.47, 0.4])); return 0.38; }
      if (u() < 0.6) { for (let k = 0; k < 4; k++) turned(at0 + 0.04 + 0.065 * k, mid + 0.05 * (u() - 0.5), [[0.028, 0], [0.028, Math.min(room, 0.3 + 0.2 * u())]], look(mix(any(), [0.42, 0.38, 0.3], 0.5))); return 0.28; }
      for (let k = 0; k < 3; k++) box(at0 + 0.01 * k, at0 + 0.22, k * 0.035, (k + 1) * 0.035, mid, 0.3, look(k % 2 ? any() : [0.45, 0.42, 0.35])); return 0.25;
    },
    SKLO: () => {
      const t = u(); if (t < 0.4) { const h = Math.min(room, 0.26 + 0.2 * u()), c = look(mix([0.1, 0.2, 0.26], [0.3, 0.1, 0.08], u() < 0.5 ? 0 : 0.8), 1.3, 'metal'); turned(at0 + 0.09, mid, [[0.045, 0], [0.085, h * 0.35], [0.075, h * 0.6], [0.03, h * 0.82], [0.055, h]], c); return 0.2; }
      if (t < 0.8) { for (let k = 0; k < 3; k++) turned(at0 + 0.05 + 0.1 * k, mid + 0.06 * (k % 2), [[0.034, 0], [0.007, 0.02], [0.007, 0.09], [0.038, 0.13], [0.032, 0.2]], glass, 5); return 0.32; }
      turned(at0 + 0.13, mid, [[0.05, 0], [0.06, 0.03], [0.13, 0.12], [0.12, 0.13]], glass, 8); return 0.28;
    },
    KAVA: () => {
      if (u() < 0.6) { for (let k = 0; k < 2; k++) { const c = at0 + 0.08 + 0.17 * k, pale = look([0.5, 0.47, 0.42]); turned(c, mid, [[0.035, 0], [0.075, 0.015]], pale, 7); turned(c, mid, [[0.025, 0.015], [0.045, 0.045], [0.048, 0.085]], pale); box(c + 0.045, c + 0.07, 0.035, 0.07, mid, 0.012, pale); } return 0.36; }
      const c = look([0.12, 0.06, 0.03]); if (u() < 0.5) { turned(at0 + 0.08, mid, [[0.07, 0], [0.075, 0.06], [0.05, 0.16], [0.055, 0.2], [0.02, 0.23]], look([0.3, 0.3, 0.3], 1, 'metal')); box(at0 + 0.14, at0 + 0.21, 0.07, 0.1, mid, 0.02, look([0.03, 0.03, 0.03])); return 0.25; }
      for (let k = 0; k < 2; k++) { box(at0 + 0.13 * k, at0 + 0.11 + 0.13 * k, 0, 0.2, mid, 0.08, k ? c : look(any())); } return 0.28;
    },
    PIVNICE: () => {
      const t = u(); if (t < 0.55) { for (let k = 0; k < 3; k++) { const c = at0 + 0.06 + 0.17 * k; turned(c, mid, [[0.045, 0], [0.043, 0.13]], look([0.42, 0.24, 0.05], 1, 'metal')); turned(c, mid, [[0.044, 0.13], [0.047, 0.165]], look([0.55, 0.52, 0.45])); box(c + 0.044, c + 0.08, 0.03, 0.045, mid, 0.015, glass); box(c + 0.07, c + 0.082, 0.03, 0.12, mid, 0.015, glass); box(c + 0.04, c + 0.08, 0.105, 0.12, mid, 0.015, glass); } return 0.52; }
      if (t < 0.8) { const w = Math.min(0.17, room * 0.4), wood = look([0.16, 0.09, 0.04]); lying(at0, at0 + w * 2.4, w, mid, w, wood, look([0.2, 0.12, 0.06]), 0.8); return w * 2.4 + 0.05; }
      for (let k = 0; k < 4; k++) bottle(at0 + 0.05 + 0.09 * k, mid, Math.min(room, 0.25), look([0.07, 0.035, 0.012], 1, 'metal')); return 0.38;
    },
    VINO: () => {
      if (u() < 0.65) { const c = u() < 0.6 ? look([0.02, 0.05, 0.025], 1, 'metal') : look([0.09, 0.012, 0.015], 1, 'metal'); for (let k = 0; k < 4; k++) bottle(at0 + 0.05 + 0.095 * k, mid + 0.05 * (k % 2), Math.min(room, 0.32), c); return 0.4; }
      turned(at0 + 0.06, mid, [[0.036, 0], [0.007, 0.02], [0.007, 0.1], [0.043, 0.15], [0.03, 0.21]], look([0.12, 0.015, 0.02], 1.4, 'metal')); bottle(at0 + 0.17, mid, Math.min(room, 0.32), look([0.02, 0.05, 0.025], 1, 'metal')); return 0.25;
    },
    PEKARNA: () => {
      const crust: Vec3 = mix([0.5, 0.29, 0.12], [0.34, 0.17, 0.06], u()), t = u();
      if (t < 0.4) { turned(at0 + 0.14, mid, [[0.12, 0], [0.14, 0.035], [0.11, 0.085], [0.04, 0.11]], look(crust), 8); return 0.31; }
      if (t < 0.7) { for (let k = 0; k < 3; k++) lying(at0 + 0.02, at0 + 0.4, 0.035 + (k === 2 ? 0.055 : 0), mid + (k === 2 ? 0 : k ? 0.045 : -0.045), 0.038, look(crust, 0.9 + 0.2 * u()), look(crust), 0.45); return 0.45; }
      box(at0, at0 + 0.36, 0, 0.09, mid, 0.24, look([0.2, 0.12, 0.05])); for (let k = 0; k < 6; k++) turned(at0 + 0.07 + 0.11 * (k % 3), mid + (k < 3 ? 0.055 : -0.055), [[0.05, 0.08], [0.05, 0.11], [0.02, 0.145]], look(crust, 0.85 + 0.3 * u()), 5); return 0.4;
    },
    GALERIE: () => {
      if (u() < 0.7) { const w = 0.24 + 0.3 * u(), h = Math.min(room, 0.26 + 0.3 * u()), e = mid - 0.05; box(at0, at0 + w, 0, h, e, 0.03, look(u() < 0.5 ? [0.26, 0.17, 0.05] : [0.06, 0.04, 0.025])); const f = e + 0.018, i = 0.035, sky = mix(any(), [0.4, 0.38, 0.32], 0.55), land = mix(any(), [0.16, 0.13, 0.07], 0.4), line = h * (0.35 + 0.25 * u()); m.face([q(at0 + i, i, f), q(at0 + w - i, i, f), q(at0 + w - i, line, f), q(at0 + i, line * (0.8 + 0.3 * u()), f)], look(land)); m.face([q(at0 + i, line, f - 0.001), q(at0 + w - i, line * 0.9, f - 0.001), q(at0 + w - i, h - i, f - 0.001), q(at0 + i, h - i, f - 0.001)], look(sky)); return w + 0.06; }
      const h = Math.min(room, 0.4); turned(at0 + 0.1, mid, [[0.08, 0], [0.08, h * 0.3], [0.03, h * 0.36], [0.055, h * 0.55], [0.03, h * 0.74], [0.05, h * 0.88], [0.015, h]], look([0.4, 0.38, 0.34])); return 0.24;
    },
    KLENOTY: () => {
      const velvet = look(u() < 0.5 ? [0.05, 0.012, 0.03] : [0.015, 0.02, 0.06]), gold = look([0.5, 0.33, 0.08], 1, 'metal');
      if (u() < 0.5) { turned(at0 + 0.08, mid, [[0.07, 0], [0.05, 0.03], [0.085, 0.12], [0.03, 0.18], [0.03, 0.22]], velvet); const o: Vec3[] = Array.from({ length: 6 }, (_, i) => q(at0 + 0.08 + 0.05 * Math.cos(Math.PI * (1 + i / 5)), 0.15 + 0.07 * Math.sin(Math.PI * (1 + i / 5)), mid + 0.092)); m.rib(o, o.map(() => p.n), 0.012, 0.006, gold); return 0.19; }
      box(at0, at0 + 0.2, 0, 0.05, mid, 0.15, velvet); for (let k = 0; k < 3; k++) turned(at0 + 0.04 + 0.06 * k, mid + 0.02, [[0.012, 0.05], [0.014, 0.066], [0.004, 0.08]], gold, 5); return 0.24;
    },
    HRACKY: () => {
      const t = u(); if (t < 0.3) { const w = 0.07 + 0.05 * u(), a = look(any(), 1.8), b = look([0.5, 0.45, 0.36]); turned(at0 + w, mid, [[w * 0.45, w * 0.1], [w * 0.88, w * 0.55], [w, w]], a, 8); turned(at0 + w, mid, [[w, w], [w * 0.88, w * 1.45], [w * 0.45, w * 1.9]], b, 8); return w * 2 + 0.03; }
      if (t < 0.65) { // a wooden horse on a board
        const c = look(mix([0.3, 0.17, 0.07], any(), 0.3), 1.2), k = look([0.05, 0.03, 0.02]), s = Math.min(1, room / 0.34); box(at0, at0 + 0.3 * s, 0, 0.025 * s, mid, 0.1 * s, look(any(), 1.6)); for (const a of [0.05, 0.2]) for (const e of [-0.025, 0.025]) box(at0 + a * s, at0 + (a + 0.03) * s, 0.025 * s, 0.13 * s, mid + e * s, 0.022 * s, c);
        box(at0 + 0.04 * s, at0 + 0.24 * s, 0.12 * s, 0.2 * s, mid, 0.075 * s, c); const neck = (e: number): Vec3[] => [q(at0 + 0.18 * s, 0.18 * s, e), q(at0 + 0.245 * s, 0.18 * s, e), q(at0 + 0.285 * s, 0.32 * s, e), q(at0 + 0.225 * s, 0.32 * s, e)]; m.face(neck(mid + 0.022 * s), c); m.rings(neck(mid - 0.022 * s), neck(mid + 0.022 * s), c); box(at0 + 0.23 * s, at0 + 0.345 * s, 0.26 * s, 0.32 * s, mid, 0.05 * s, c); box(at0 + 0.17 * s, at0 + 0.225 * s, 0.22 * s, 0.33 * s, mid, 0.015 * s, k); box(at0 + 0.015 * s, at0 + 0.04 * s, 0.07 * s, 0.19 * s, mid, 0.02 * s, k); return 0.37 * s;
      }
      const w = 0.075; for (const [a, h] of [[0, 0], [1.1, 0], [2.2, 0], [0.5, 1], [1.6, 1], [1.05, 2]]) if ((h + 1) * w < room) box(at0 + a * w, at0 + (a + 1) * w, h * w, (h + 1) * w, mid + 0.02 * (u() - 0.5), w, look(any(), 1.9)); return 0.28;
    },
  };
  let at0 = l + 0.12 * u();
  for (let k = 0; k < 9 && at0 < r - 0.45; k++) at0 += (shapes[trade] ?? shapes.KNIHY)() + 0.05 + 0.22 * u();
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
