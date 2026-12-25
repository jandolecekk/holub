/**
 * The round chapel between the two churches of the Clementinum, its annexe and portico, and the long side of St Clement behind it. The photo is
 * melted here from close by. Outline, heights and places of windows are measured in the mesh and in straight-on pictures of it, to about
 * 20 cm; see SOURCES-chapel.md for what is made up.
 */
import type { Build, Out, Site, Vec3 } from './types.ts';
import { block, bytes, chain, churchWindow, IRON, plate } from './church-kit.ts';
import { bow } from './kit.ts';
import { Mason, agedPatch, grow, ngon, on, plane, rect, type Hole, type Look, type P2, type Plane } from './masonry.ts';

/** Oval of the nave: middle and half axes. Heights of the wall, the lantern and its cap. */
export const NAVE = { at: [134, 42.2] as P2, half: [8.85, 7.9] as P2, foot: 5.6, eave: 20.05, lantern: 24.8, cap: 27.5 };
const LANTERN: P2 = [134.15, 42.2], DEG = Math.PI / 180;
/** Windows of the nave in degrees from south towards east, and half the width of the flat piece of wall around each. */
const LIGHTS = [-32, 5, 42, 79], FLAT = 1.95;
const oval = (t: number, by = 1): P2 => [NAVE.at[0] + NAVE.half[0] * by * Math.sin(t), NAVE.at[1] + NAVE.half[1] * by * Math.cos(t)];
const ring = (at: P2, a: number, b: number, n: number): P2[] => Array.from({ length: n }, (_, i) => { const t = (i * 2 * Math.PI) / n; return [at[0] + a * Math.sin(t), at[1] + b * Math.cos(t)]; });
/** Outline of the portico from the wall of the nave round to the church, and its openings: piece, half width, crown. */
const PORTICO: P2[] = [[142.5, 44.6], [144.6, 44.5], [145.3, 43.9], [145.3, 41.6], [145.9, 40.95], [149, 40.9], [149.7, 40.3], [149.7, 38.5]], TERRACE = 13.7;
const GATES: [piece: number, half: number, crown: number][] = [[0, 0.62, 11.6], [2, 0.8, 12], [4, 1.05, 12.4], [6, 0.55, 11.6]];
/** Side of St Clement: both ends, eaves, and in metres along it the middles of windows and of the tall pilasters. */
export const CLEMENT = { from: [139.8, 38.3] as P2, to: [188.7, 39.7] as P2, foot: 5.2, eave: 27, windows: [7.25, 18.7, 31.05, 42.4], pilasters: [3.2, 10.55, 15, 22.2, 27.4, 34.6, 39.2, 45.3, 47.9] };

// Light lime wash and sandstone, a guess: at noon the photo is burnt out to plain white here.
const WASH: Vec3 = [0.4, 0.365, 0.3], STONE: Vec3 = [0.3, 0.265, 0.21], dressed: Look = { kind: 'plaster', tint: bytes(STONE, 1.15) }, footing: Look = { kind: 'sandstone', tint: bytes(STONE, 0.7), open: 185 };
/** Old tiles, some darker than others; round and flat roofs read the same picture. */
const roof = agedPatch(0, 60, 0, 12, 0.1, [112, 74, 58], { ledges: [], blocks: 0.18, dirt: 0, rain: 0.6, course: 0.4, seed: 83 }).patch, tilesOn = (uv: (q: Vec3) => P2): Look => ({ kind: 'rooftile', paint: { patch: roof, uv } });
const copper: Look = { kind: 'copper', tint: [98, 112, 105] }, dark: Look = { kind: 'glass', tint: [20, 22, 25], open: 150 }, wood: Look = { kind: 'wood', tint: [58, 42, 30], open: 120 };

/** Plaster with rain and soot; `along` metres of wall share one picture. */
function wash(long: number, y0: number, y1: number, ledges: number[], seed: number) {
  const { patch } = agedPatch(0, long, y0, y1, Math.max(0.07, long / 900), bytes(WASH), { ledges, blocks: 0.02, dirt: 0.45, rain: 0.3, course: 40, seed });
  return (p: Plane, start: number): Look => ({ kind: 'plaster', open: (q) => 165 + 90 * Math.min(1, Math.max(0, (q[1] - y0 - 0.6) / 7)), paint: { patch, uv: (q) => [(start + (q[0] - p.o[0]) * p.r[0] + (q[2] - p.o[2]) * p.r[2]) / long, (y1 - q[1]) / (y1 - y0)] } });
}

function nave(m: Mason) {
  const { foot, eave } = NAVE, speed = (t: number) => Math.hypot(NAVE.half[0] * Math.cos(t), NAVE.half[1] * Math.sin(t)), corners: { t: number; light: boolean }[] = [];
  for (const d of LIGHTS) { const t = d * DEG, w = FLAT / speed(t); corners.push({ t: t - w, light: true }, { t: t + w, light: false }); }
  const last = corners[corners.length - 1].t, rest = corners[0].t + 2 * Math.PI - last, n = 20; for (let i = 1; i < n; i++) corners.push({ t: last + (rest * i) / n, light: false });
  const path = corners.map(({ t }) => oval(t)), look = wash(54, foot, eave, [13.8, eave - 0.8], 31); let start = 0, windows = 0;
  corners.forEach(({ light }, i) => {
    const a = path[i], b = path[(i + 1) % path.length], wide = Math.hypot(b[0] - a[0], b[1] - a[1]), p = plane(a, b), holes: Hole[] = light ? [bow(wide / 2, 1.5, 15.2, 17.4, 1.5, 12)] : [];
    m.wall(p, 0, wide, foot, eave, holes, look(p, start), [], [7.3, 13.8]); start += wide;
    for (const h of holes) { churchWindow(m, p, h, dressed); windows++; for (const side of [-1, 1]) { const u = wide / 2 + side * 0.55; block(m, { ...p, o: on(p, 0, 0, -0.42) }, u - 0.1, h.low, u + 0.1, 18.72, 0.24, dressed); } }
    // One flat pilaster in every gap between two windows.
    if (!light && i < LIGHTS.length * 2) { const c = i === LIGHTS.length * 2 - 1 ? 0.5 : wide / 2; block(m, p, c - 0.4, 7.4, c + 0.4, 18.9, 0.12, { ...dressed, tint: bytes(WASH, 1.05) }); block(m, p, c - 0.5, 7.4, c + 0.5, 7.8, 0.17, dressed); block(m, p, c - 0.52, 18.55, c + 0.52, 18.95, 0.2, dressed); }
  });
  m.moulding(path, [[0.12, foot], [0.12, 7.15], [0.18, 7.2], [0.18, 7.32], [0, 7.42]], footing);
  m.moulding(path, [[0, 13.6], [0.1, 13.68], [0.2, 13.84], [0.2, 13.94], [0, 14.06]], dressed);
  m.moulding(path, [[0, eave - 0.95], [0.1, eave - 0.88], [0.12, eave - 0.55], [0.34, eave - 0.32], [0.55, eave - 0.24], [0.55, eave - 0.08], [0.3, eave + 0.02]], dressed);
  // Bell shaped roof, measured from the outline against the sky.
  const smooth = (by: number) => ring(NAVE.at, NAVE.half[0] * by, NAVE.half[1] * by, 48);
  m.loft([[1.08, 20], [0.95, 20.35], [0.81, 20.95], [0.72, 21.6], [0.63, 22.5], [0.52, 23.4], [0.4, 24.2], [0.27, 24.95]].map(([by, y]) => ({ path: smooth(by), y })), tilesOn(([x, y, z]) => [0.5 + Math.atan2(x - NAVE.at[0], NAVE.at[1] - z) / (2 * Math.PI) * 0.98, (25 - y) / 5.2]), false);
  // Lantern: dark windows between posts under a copper cap.
  const [x, z] = LANTERN, body = ring(LANTERN, 2.1, 1.5, 12);
  m.loft([{ path: grow(body, 0.35), y: 24.4 }, { path: grow(body, 0.3), y: 24.95 }, { path: body, y: 25.05 }, { path: body, y: NAVE.cap + 0.05 }], { ...copper, tint: [74, 86, 80] }, false);
  body.forEach((a, i) => { const b = body[(i + 1) % body.length], p = plane(a, b), wide = Math.hypot(b[0] - a[0], b[1] - a[1]); plate(m, p, 0.14, 25.3, wide - 0.14, 27.05, 0.03, dark); plate(m, p, wide / 2 - 0.025, 25.3, wide / 2 + 0.025, 27.05, 0.05, IRON); });
  m.loft([[1, 27.45], [1.02, 27.6], [0.97, 27.95], [0.87, 28.5], [0.72, 29.1], [0.5, 29.65], [0.22, 30], [0.06, 30.15]].map(([by, y]) => ({ path: ring(LANTERN, 2.65 * by, 1.98 * by, 24), y })), copper);
  m.finial(x, z, 30.1, 1.3, 0.2, { kind: 'metal', tint: [150, 112, 50] });
  return windows;
}

/** Small belfry over the east end, with a low curved wall to both sides. */
function belfry(m: Mason) {
  const at: P2 = [140.6, 42], half = 1.5, y0 = 19.4, y1 = 24, box = rect(at[0] - half, at[0] + half, at[1] - half, at[1] + half), look: Look = { ...dressed, tint: bytes(WASH) };
  box.forEach((a, i) => {
    const p = plane(a, box[(i + 1) % 4]), h = bow(half, 0.55, 21.1, 22.7, 0.55, 8);
    m.wall(p, 0, half * 2, y0, y1, [h], look); m.rings(chain(p, h, 0), chain(p, h, -0.3), { ...dressed, open: 150 }, true); m.fill(p, h, -0.3, { kind: 'metal', tint: [22, 21, 20], open: 90 });
    for (const [l, r] of [[0, 0.4], [half * 2 - 0.4, half * 2]]) plate(m, p, l, 20.4, r, y1 - 0.5, 0.06, dressed);
  });
  m.moulding(box, [[0, y1 - 0.45], [0.1, y1 - 0.38], [0.12, y1 - 0.2], [0.32, y1 - 0.06], [0.32, y1 + 0.06], [0.1, y1 + 0.12]], dressed);
  m.loft([[1.85, 24.05], [1.7, 24.3], [1.25, 24.75], [0.85, 25.3], [0.5, 25.8], [0.12, 26.2]].map(([r, y]) => ({ path: cut8(at, r), y })), copper);
  m.finial(at[0], at[1], 26.15, 1, 0.13, { kind: 'metal', tint: [150, 112, 50] });
  const slope = (t: number) => 20.35 + 1.7 * (1 - t) ** 2, n = 8;
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const ends = [i / n, (i + 1) / n].map((t) => ({ t, a: (90 + s * (12 + 32 * t)) * DEG })), [l, r] = s > 0 ? ends : [ends[1], ends[0]], at = (e: { t: number; a: number }, by: number, y: number): Vec3 => { const [x, z] = oval(e.a, by); return [x, y, z]; };
    for (const [e, f, by] of [[l, r, 0.99], [r, l, 0.94]] as const) m.face([at(e, by, 19.9), at(f, by, 19.9), at(f, by, slope(f.t)), at(e, by, slope(e.t))], look);
    m.face([at(l, 0.99, slope(l.t)), at(r, 0.99, slope(r.t)), at(r, 0.94, slope(r.t)), at(l, 0.94, slope(l.t))], dressed);
  }
}
const cut8 = (at: P2, r: number) => ngon(at[0], at[1], r, 8);

/** Low building between the chapel and the tower of St Salvator, straight along the street, with a lean-to roof. */
function annexe(m: Mason) {
  const a: P2 = [121.62, 51.8], b: P2 = [130.95, 50.45], c: P2 = [130.6, 48.6], foot = 5.7, eave = 14.45, look = wash(12, foot, eave, [eave - 0.4], 47), p = plane(a, b), wide = Math.hypot(b[0] - a[0], b[1] - a[1]), holes = [2.45, 6.95].map((u) => bow(u, 0.75, 9.7, 11.6, 0.75, 10));
  m.wall(p, 0, wide, foot, eave, holes, look(p, 0), [], [7.1]); for (const h of holes) churchWindow(m, p, h, dressed);
  const q = plane(b, c), short = Math.hypot(c[0] - b[0], c[1] - b[1]); m.wall(q, 0, short, foot, eave, [], look(q, wide), [], [7.1]);
  const line = [a, b, c]; m.moulding(line, [[0.1, foot], [0.1, 6.95], [0.16, 7], [0.16, 7.1], [0, 7.2]], footing, false);
  m.moulding(line, [[0, eave - 0.5], [0.08, eave - 0.44], [0.1, eave - 0.24], [0.3, eave - 0.1], [0.3, eave + 0.02]], dressed, false);
  const low = grow(line, 0.42, false), back: [P2, P2] = [[121.62, 46.2], [130.2, 45.2]], y = eave + 0.03, lean = tilesOn(([x, , z]) => [(x - 121) / 60, (z - 45) / 12]);
  m.face([[low[0][0], y, low[0][1]], [low[1][0], y, low[1][1]], [back[1][0], 17.6, back[1][1]], [back[0][0], 17.2, back[0][1]]], lean);
  m.face([[low[1][0], y, low[1][1]], [low[2][0], y, low[2][1]], [back[1][0], 17.6, back[1][1]]], lean);
  return holes.length;
}

function portico(m: Mason, site: Site) {
  const inner = grow(PORTICO, -0.45, false), long = 14, look = wash(long, 5.6, TERRACE, [TERRACE - 0.5], 59), shade: Look = { ...dressed, tint: bytes(WASH, 0.8), open: 110 }; let start = 0;
  for (let i = 0; i + 1 < PORTICO.length; i++) {
    const a = PORTICO[i], b = PORTICO[i + 1], wide = Math.hypot(b[0] - a[0], b[1] - a[1]), p = plane(a, b), gate = GATES.find((g) => g[0] === i), back = plane(inner[i + 1], inner[i]), length = Math.hypot(inner[i + 1][0] - inner[i][0], inner[i + 1][1] - inner[i][1]);
    const make = (c: number): Hole[] => (gate ? [bow(c, gate[1], 5.6, gate[2] - gate[1], gate[1], 10)] : []), holes = make(wide / 2), mid = on(p, wide / 2, 0), c = (mid[0] - back.o[0]) * back.r[0] + (mid[2] - back.o[2]) * back.r[2];
    m.wall(p, 0, wide, 5.6, TERRACE, holes, look(p, start)); m.wall(back, 0, length, 5.6, TERRACE - 0.5, make(c), shade); start += wide;
    for (const h of holes) { m.rings(chain(p, h, 0), chain(p, h, -0.45), { ...dressed, open: 160 }, false); const w = gate![1]; for (const s of [-1, 1]) block(m, p, wide / 2 + s * (w + 0.14) - 0.13, gate![2] - w - 0.2, wide / 2 + s * (w + 0.14) + 0.13, gate![2] - w, 0.1, dressed); }
  }
  m.moulding(PORTICO, [[0, TERRACE - 0.7], [0.08, TERRACE - 0.62], [0.1, TERRACE - 0.34], [0.28, TERRACE - 0.14], [0.28, TERRACE + 0.02], [0, TERRACE + 0.06]], dressed, false);
  m.moulding(PORTICO, [[0.08, 5.6], [0.08, 6.9], [0, 7]], { ...footing, open: 170 }, false);
  // Paving inside, ceiling and terrace: two rectangles.
  const slab: Look = { kind: 'slab', tint: [128, 120, 108] };
  for (const [x0, x1, z0, z1] of [[141.6, 145.1, 38.3, 44.45], [145.1, 149.6, 38.4, 40.8]]) {
    const at = (x: number, y: number, z: number): Vec3 => [x, y, z], floor = (x: number, z: number): Vec3 => [x, site.heights.ground(x, Math.max(z, 41)) + 0.03, z];
    m.face([at(x0, TERRACE, z1), at(x1, TERRACE, z1), at(x1, TERRACE, z0), at(x0, TERRACE, z0)], slab); m.face([floor(x0, z1), floor(x1, z1), floor(x1, z0), floor(x0, z0)], { ...slab, open: 110 }); m.face([at(x0, 13.2, z0), at(x1, 13.2, z0), at(x1, 13.2, z1), at(x0, 13.2, z1)], { ...shade, open: 80 });
  }
  // Balustrade with a small stone cone on every other corner.
  const rail = grow(PORTICO, -0.18, false);
  for (let i = 0; i + 1 < rail.length; i++) {
    const [a, b] = [rail[i], rail[i + 1]], wide = Math.hypot(b[0] - a[0], b[1] - a[1]), at = (u: number): P2 => [a[0] + ((b[0] - a[0]) * u) / wide, a[1] + ((b[1] - a[1]) * u) / wide], quad = (h: number): P2[] => { const s = grow([a, b], h, false), t = grow([a, b], -h, false); return [s[0], s[1], t[1], t[0]]; };
    m.prism(quad(0.13), TERRACE, TERRACE + 0.16, dressed); m.prism(quad(0.15), TERRACE + 0.95, TERRACE + 1.13, dressed);
    const n = Math.max(1, Math.round((wide - 0.4) / 0.3)); for (let k = 0; k < n; k++) { const [x, z] = at(0.2 + ((wide - 0.4) * (k + 0.5)) / n); m.loft([[0.05, 0.16], [0.095, 0.4], [0.05, 0.8], [0.07, 0.95]].map(([r, y]) => ({ path: ngon(x, z, r, 5), y: TERRACE + y })), dressed, false); }
  }
  rail.forEach(([x, z], i) => { m.prism(ngon(x, z, 0.19, 4), TERRACE, TERRACE + 1.22, dressed); if (i % 3 === 1) m.cone(ngon(x, z, 0.16, 6), TERRACE + 1.24, [x, TERRACE + 2.15, z], dressed, 0.05); });
}

function clement(m: Mason) {
  const { from, to, foot, eave } = CLEMENT, wide = Math.hypot(to[0] - from[0], to[1] - from[1]), p = plane(from, to), line: P2[] = [from, to], look = wash(wide, foot, eave, [12.5, 16.1, 25], 73);
  const windows = CLEMENT.windows.map((c) => bow(c, 1.4, 16.2, 22, 1.4, 14)), door = bow(CLEMENT.windows[0], 1.2, foot, 11.1, 1.2, 12), shaft: Look = { ...dressed, tint: bytes(WASH, 1.06) };
  m.wall(p, 0, wide, foot, eave, [...windows, door], look(p, 0), [], [8.6, 12.5]);
  for (const h of windows) churchWindow(m, p, h, dressed);
  m.rings(chain(p, door, 0), chain(p, door, -0.4), { ...dressed, open: 130 }, false); m.fill(p, door, -0.4, wood);
  for (const c of CLEMENT.pilasters) {
    block(m, p, c - 0.85, 8.75, c + 0.85, 12.3, 0.16, shaft); block(m, p, c - 0.78, 12.75, c + 0.78, 13.15, 0.24, dressed); block(m, p, c - 0.68, 13.15, c + 0.68, 23, 0.16, shaft);
    // Capital, only its broad shape.
    block(m, p, c - 0.74, 23, c + 0.74, 23.14, 0.22, dressed); m.face([on(p, c - 0.68, 23.14, 0.18), on(p, c + 0.68, 23.14, 0.18), on(p, c + 0.95, 24.3, 0.4), on(p, c - 0.95, 24.3, 0.4)], dressed);
    for (const s of [-1, 1]) { const low = on(p, c + s * 0.68, 23.14, 0.18), high = on(p, c + s * 0.95, 24.3, 0.4), wall0 = on(p, c + s * 0.68, 23.14), wall1 = on(p, c + s * 0.95, 24.3); m.face(s > 0 ? [low, wall0, wall1, high] : [wall0, low, high, wall1], dressed); }
    block(m, p, c - 1, 24.3, c + 1, 24.5, 0.44, dressed);
  }
  m.moulding(line, [[0.14, foot], [0.14, 8.4], [0.24, 8.46], [0.24, 8.6], [0, 8.74]], footing, false);
  m.moulding(line, [[0, 12.25], [0.2, 12.36], [0.3, 12.5], [0.3, 12.6], [0, 12.76]], dressed, false);
  m.moulding(line, [[0, 24.5], [0.2, 24.52], [0.2, 25], [0.3, 25.08], [0.3, 25.2], [0.12, 25.26], [0.12, 26.1], [0.34, 26.3], [0.7, 26.52], [0.7, 26.72], [0.82, 26.84], [0.82, eave], [0, eave + 0.08]], dressed, false);
  return windows.length;
}

/** Foot of the south tower of St Salvator up to its first ledge; above that the photo is good. */
export const TOWER = { from: [115.7, 52.1] as P2, to: [121.6, 51.8] as P2, foot: 5.6, top: 18.6 };
function towerFoot(m: Mason) {
  const { from, to, foot, top } = TOWER, p = plane(from, to), wide = Math.hypot(to[0] - from[0], to[1] - from[1]), back: P2 = [121.45, 48.9], q = plane(to, back), deep = Math.hypot(back[0] - to[0], back[1] - to[1]), look = wash(wide + deep, foot, top, [top - 0.5], 91), h = bow(3.2, 0.78, 12.9, 15.6, 0.78, 12), line = [from, to, back];
  m.wall(p, 0, wide, foot, top, [h], look(p, 0), [], [7.6]); churchWindow(m, p, h, dressed); m.wall(q, 0, deep, foot, top, [], look(q, wide), [], [7.6]);
  for (const c of [0.5, wide - 0.5]) { block(m, p, c - 0.42, 7.75, c + 0.42, top - 0.75, 0.1, { ...dressed, tint: bytes(WASH, 1.05) }); block(m, p, c - 0.5, top - 1, c + 0.5, top - 0.7, 0.18, dressed); }
  m.moulding(line, [[0.1, foot], [0.1, 7.45], [0.18, 7.5], [0.18, 7.62], [0, 7.74]], footing, false);
  m.moulding(line, [[0, top - 0.6], [0.12, top - 0.5], [0.14, top - 0.3], [0.42, top - 0.12], [0.42, top + 0.02], [-0.3, top + 0.12]], dressed, false);
  return 1;
}

/** What the photo had there goes. A square hides one range of heights. */
function clear(site: Site, out: Out) {
  const ground = (x: number, z: number) => site.heights.ground(x, z), within = (x: number, z: number, more: number) => Math.hypot((x - NAVE.at[0]) / (NAVE.half[0] + more), (z - NAVE.at[1]) / (NAVE.half[1] + more)) < 1;
  // The choir of St Salvator ends in a slanted corner beside the chapel and stays.
  const choir = (x: number, z: number) => x < 126.6 && z < 46.6 && (x - 123.7) * 2.8 + (z - 45.9) * 2.3 < 0.6;
  for (let x = 121.75; x < 151.5; x += 0.5) for (let z = 37.75; z < 54; z += 0.5) {
    if (choir(x, z)) continue;
    const g = ground(x, z);
    if (within(x, z, 0.9)) out.cut(x, z, g - 0.5, 32); else if (within(x, z, 3)) { if (z > 44 && x > 128) out.cut(x, z, g + 0.1, 22); else if (x < 131.6 && z > 45.8 && z < 53.6) out.cut(x, z, g - 0.5, 18.8); }
    if (x < 131.6 && z > 45.8 && z < 51.8 + (121.6 - x) * 0.145 + 1.9) out.cut(x, z, g - 0.5, 18.8);
    if (x > 142.4 && x < 150.9 && z > 37.9 && z < (x < 146.6 ? 45.8 : 42.2)) out.cut(x, z, g - 0.5, 17);
  }
  for (let x = 115.75; x < 122; x += 0.5) for (let z = 48.75; z < 55.5; z += 0.5) if (z > 51.1 || x > 120.8) out.cut(x, z, ground(x, z) - (z < 54 ? 0.5 : -0.1), z < 54 ? TOWER.top - 0.15 : 13);
  const { from, to, foot, eave } = CLEMENT, p = plane(from, to), wide = Math.hypot(to[0] - from[0], to[1] - from[1]);
  for (let u = 0; u <= wide + 0.2; u += 0.3) { for (let o = -0.7; o <= 2; o += 0.3) { const q = on(p, u, 0, o); out.cut(q[0], q[2], foot, eave + 0.35); } for (let o = 2; o <= 3.6; o += 0.3) { const q = on(p, u, 0, o), g = ground(q[0], q[2]); out.cut(q[0], q[2], g + 0.1, g + 5); } }
}

export const build: Build = async (site, out) => {
  if (!site.wanted(...NAVE.at)) return;
  const m = new Mason(out, { at: [0, 0], angle: 0 }, () => ({ tint: [128, 120, 108] })), windows = nave(m) + annexe(m) + clement(m) + towerFoot(m);
  belfry(m); portico(m, site); m.finish(); clear(site, out);
  console.log(`chapel: ${windows} windows, ${m.triangles} triangles`);
};
