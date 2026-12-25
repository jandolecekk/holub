/**
 * Houses of a narrow street. The aerial photo looks into it only from above, so each wall is measured first: how far down is the
 * picture sharp? Fronts it shows well are left to the facade builder. The others are invented, see kit.ts, around what can still be
 * read from the upper storeys: colour, places and sizes of windows, height of a storey. Roofs are those of the facade builder.
 */
import { evenOut, luma, type Evened } from './colour.ts';
import { build as buildPhotographed, landmark } from './facades.ts';
import { BACK, backWall, buildFront, type Front, type Row } from './kit.ts';
import { Mason, away, chance, on, plane, toBytes, toLinear, type Look, type P2, type Plane, type RGB } from './masonry.ts';
import { at, planFaces, type Face } from './plan.ts';
import { buildRoof } from './roofs.ts';
import { groundAt } from './shadows.ts';
import { PLACES, STREET } from './site.ts';
import type { Build, Site, Vec3 } from './types.ts';
import { allWindows, wallLight, type Picture, type Window } from './windows.ts';

/** Places made here. */
const HERE = ['karlova'];
/** The Clementinum with its churches along the north side, an outline on the ground. Nothing is invented there: walls the photo shows well enough are rebuilt from it, the rest stays the photographed mesh. */
const MONUMENT: P2[] = [[40, -20], [236, -20], [236, 36], [222, 44], [150, 43.5], [146, 49], [138, 52.5], [118, 54.2], [52, 52.5]];
const monument = (x: number, z: number) => landmark(x, z) || away(MONUMENT, x, z) === 0;
/** Metres per dot for measuring; height of the bands the sharpness is measured in. */
const TEXEL = 0.09, BAND = 1.2;
/** Share of edges that run level or upright. Windows and cornices do; smears run aslant. Read from 16 walls that were also judged by eye. */
const UPRIGHT = 0.735;
/** A photographed front has to be sharp over this share of its height; over more of it where the house opposite is near and one sees it from close by. */
const ENOUGH = 0.78, CLOSE = 0.82, WIDE = 10;

export interface Seen {
  /** Share of the wall the mesh shows close to its plane, and lowest height above which the picture is sharp all the way up. */
  known: number; clear: number; /** Share of the height that is sharp. */ share: number;
  colour: Vec3; windows: Window[];
}

/** What the photo is good for on one wall. Heights are world metres. */
export async function measure(site: Site, f: Face): Promise<Seen> {
  const wide = f.u1 - f.u0, tall = f.v1 - f.v0, s = await site.photo.look({ origin: at(f, f.u0, f.v0), right: f.right, up: f.up, n: f.n, width: wide, height: tall, texel: TEXEL, behind: 0.9, before: 0.6 }), n = s.w * s.h;
  const light = new Float32Array(n), known = new Uint8Array(n), rgb = new Uint8Array(n * 3); let seen = 0;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const from = (s.h - 1 - y) * s.w + x, to = y * s.w + x; known[to] = s.known[from]; seen += s.known[from]; for (let k = 0; k < 3; k++) rgb[to * 3 + k] = s.rgb[from * 3 + k]; light[to] = luma([s.rgb[from * 3], s.rgb[from * 3 + 1], s.rgb[from * 3 + 2]]) / 255; }
  const bands: number[] = [], high = Math.round(BAND / TEXEL);
  for (let y0 = 0; y0 + high <= s.h; y0 += high) {
    let straight = 0, all = 0, some = 0;
    for (let y = Math.max(1, y0); y < Math.min(s.h - 1, y0 + high); y++) for (let x = 1; x < s.w - 1; x++) { const i = y * s.w + x; if (!known[i] || !known[i - 1] || !known[i + 1] || !known[i - s.w] || !known[i + s.w]) continue; const gx = light[i + 1] - light[i - 1], gy = light[i + s.w] - light[i - s.w]; straight += Math.abs(gx * gx - gy * gy); all += gx * gx + gy * gy; some++; }
    bands.push(some > s.w * high * 0.4 && all > 0 ? straight / all : 0);
  }
  // Down from the top as long as two bands together are sharp. The topmost one often shows the eaves and does not count against it.
  let row = bands.length; while (row > 0 && ((bands[row - 1] + (bands[row - 2] ?? bands[row - 1])) / 2 > UPRIGHT || (row === bands.length && (bands[row - 2] ?? 0) > UPRIGHT))) row--;
  const pairs = bands.slice(1).map((b, i) => (b + bands[i]) / 2), clear = f.v0 + row * BAND, p: Picture = { w: s.w, h: s.h, texel: TEXEL, light, known }, grid = wallLight(p), use = new Uint8Array(n);
  const windows = wide > 1.8 ? allWindows(p, grid).filter((o) => o.v0 + f.v0 > clear - 0.6) : [];
  for (let i = 0; i < n; i++) if (Math.floor(i / s.w) * TEXEL + f.v0 >= Math.min(clear, f.v1 - 2.5)) use[i] = 1;
  for (const o of windows) for (let y = Math.max(0, Math.floor((o.v0 - 0.2) / TEXEL)); y < Math.min(s.h, (o.v1 + 0.2) / TEXEL); y++) for (let x = Math.max(0, Math.floor((o.u0 - 0.2) / TEXEL)); x < Math.min(s.w, (o.u1 + 0.2) / TEXEL); x++) use[y * s.w + x] = 0;
  const even: Evened = evenOut(p, rgb, grid, f.n, use);
  return { known: seen / n, clear, share: pairs.filter((b) => b > UPRIGHT).length / Math.max(1, pairs.length), colour: even.wall, windows };
}

/** Lime paint is never loud. Where the photo gives a glaring colour, from a few dots in the last sun, it goes back towards grey. */
function calm(c: Vec3): Vec3 { const l = luma(c), least = Math.min(...c) / Math.max(...c); if (least > 0.4) return c; let t = 1; while (t > 0 && Math.min(...c.map((v) => l + (v - l) * t)) / Math.max(...c.map((v) => l + (v - l) * t)) < 0.4) t -= 0.02; return c.map((v) => l + (v - l) * t) as Vec3; }
const middleOf = (f: Face): P2 => { const q = at(f, (f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2); return [q[0], q[2]]; };
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };

/** Middles of windows that stand over each other, from all sharp storeys together; only a rhythm that covers the wall counts. */
export function axesOf(windows: Window[], wide: number, seed: number): number[] {
  const groups: number[][] = [];
  for (const m of windows.map((o) => (o.u0 + o.u1) / 2).sort((a, b) => a - b)) { const last = groups[groups.length - 1]; if (last && m - median(last) < 0.55) last.push(m); else groups.push([m]); }
  let axes = groups.map(median).filter((a) => a > 0.75 && a < wide - 0.75);
  const gaps = axes.slice(1).map((a, i) => a - axes[i]), usual = [...gaps].sort((a, b) => a - b)[(gaps.length - 1) >> 1] ?? 0; // of two, the smaller: the other one may hide a missed window
  // One missed between two others.
  if (usual > 1.5) axes = axes.flatMap((a, i) => { const gap = (axes[i + 1] ?? a) - a, n = Math.round(gap / usual); return n > 1 && Math.abs(gap / n - usual) < 0.35 ? Array.from({ length: n }, (_, k) => a + (gap * k) / n) : [a]; });
  const holes = [axes[0] ?? wide, ...axes.slice(1).map((a, i) => a - axes[i]), wide - (axes[axes.length - 1] ?? 0)];
  if (axes.length > 1 && Math.max(...holes.slice(1, -1)) < 4.4 && holes[0] < 3.2 && holes[holes.length - 1] < 3.2) return axes;
  // Nothing usable: evenly, 2.2 to 3 m apart, or as far apart as the few windows seen.
  const each = usual > 1.7 && usual < 3.4 ? usual : 2.25 + 0.7 * chance(1, 9, seed), n = Math.max(1, Math.round((wide - 0.5) / each)), step = wide / n;
  if (wide < 1.7) return [];
  // Real fronts are seldom even: a wide middle and narrow ends, or windows in pairs. The spaces keep their sum.
  const kind = chance(6, 9, seed), space = Array.from({ length: n + 1 }, (_, i) => { const end = !i || i === n, mid = Math.abs(i - n / 2) / (n / 2); return end ? 0.5 : kind < 0.4 && n > 2 ? 1.16 - 0.3 * mid : kind < 0.65 && n > 3 && n % 2 === 0 ? (i % 2 ? 0.84 : 1.2) : 1; }), sum = space.reduce((a, b) => a + b, 0); let at0 = 0;
  return Array.from({ length: n }, (_, i) => (at0 += (space[i] / sum) * wide));
}
/** How wide the window over each axis is: wider ones in a wide middle, one odd one now and then. */
export const widthsOf = (axes: number[], wide: number, seed: number) => {
  const to = (i: number, k: number) => (axes[k] === undefined ? (k < i ? axes[i] : wide - axes[i]) : Math.abs(axes[k] - axes[i]) / 2), room = axes.map((_, i) => (to(i, i - 1) + to(i, i + 1)) / 2), usual = room.reduce((a, b) => a + b, 0) / Math.max(1, room.length);
  return axes.map((_, i) => Math.max(0.84, Math.min(1.16, 1 + (room[i] / usual - 1) * 0.9 + 0.1 * (chance(7, i, seed) - 0.5))));
};

/** Storeys from below: those seen stay where they are, the rest follow at the same distance. Returns also where the ground floor ends. */
export function storeys(windows: Window[], v0: number, foot: number, eave: number, seed: number): { rows: Row[]; ground: number } {
  const seen: { low: number; high: number; half: number; n: number }[] = [];
  for (const o of [...windows].sort((a, b) => a.v0 - b.v0)) { const low = o.v0 + v0, high = o.v1 + v0, last = seen[seen.length - 1]; if (last && low < (last.low + last.high) / 2) { last.low = (last.low * last.n + low) / (last.n + 1); last.high = (last.high * last.n + high) / (last.n + 1); last.half = (last.half * last.n + (o.u1 - o.u0) / 2) / (last.n + 1); last.n++; } else seen.push({ low, high, half: (o.u1 - o.u0) / 2, n: 1 }); }
  const rows: Row[] = seen.filter((r) => r.n > 1 && r.high < eave - 0.7 && r.high - r.low > 0.8).map((r) => ({ low: r.low, high: Math.max(r.high, r.low + 1.1), half: Math.max(0.42, Math.min(0.62, r.half + 0.04)) }));
  const between = rows.slice(1).map((r, i) => r.low - rows[i].low).filter((d) => d > 2.6 && d < 5), room = eave - 0.75 - foot, count = Math.max(1, Math.round((room - 4.1) / 3.45)), each = between.length ? median(between) : Math.max(2.9, Math.min(4, (room - 4.1) / count)), half = rows.length ? median(rows.map((r) => r.half)) : 0.43 + 0.17 * chance(2, 9, seed);
  if (!rows.length) { const high = eave - 0.95 - 0.25 * chance(3, 9, seed); rows.push({ low: high - Math.min(1.75, each * 0.46), high, half }); }
  // Upwards the storeys get lower, and so do their windows; downwards both get taller. How much, differs from house to house.
  const fall = between.length ? 1.02 : 1.03 + 0.05 * chance(8, 9, seed);
  for (let top = rows[rows.length - 1], step = each / fall; top.low + step + 1 < eave - 0.8; step /= fall) { const low = top.low + step; top = { low, high: Math.min(low + (top.high - top.low) / fall, eave - 0.85), half: half * 0.96 }; rows.push(top); }
  for (let low = rows[0], step = each * fall; low.low - step > foot + 4.1; step *= fall) { const tall = Math.min(2.35, (low.high - low.low) * fall * 1.03), at0 = low.low - step; low = { low: at0, high: at0 + tall, half }; rows.unshift(low); }
  return { rows, ground: Math.max(foot + 2.9, Math.min(rows[0].low - 0.55, foot + 5.2)) };
}

export const build: Build = async (site, out) => {
  for (const name of HERE) {
    const place = PLACES[name]; if (!STREET.some(([x, z]) => place.edge(x, z) < -5 && site.wanted(x, z))) continue;
    const plan = planFaces(site.buildings, place.box, site.heights, (x, z) => place.edge(x, z) < 0 && !site.claimed(x, z)), ground = (f: Face, u: number) => { const p = at(f, f.u0 + u, 0, 0.9); return site.heights.ground(p[0], p[2]); };
    const walls = plan.faces.filter((f) => f.kind === 'wall'), photographed: Face[] = [], rest: Face[] = [], fronts: { f: Face; seen: Seen; left: P2; right: P2; seed: number }[] = [], notes: string[] = [], lamps: Vec3[] = []; let kept = 0;
    const across = (f: Face) => { let d = 1.5; while (d < WIDE) { const [x, , z] = at(f, (f.u0 + f.u1) / 2, 0, d); if (plan.roofs.height(x, z) > site.heights.ground(x, z) + 3) break; d += 0.5; } return d; };
    for (const f of walls) {
      const wide = f.u1 - f.u0, foot = median([0.1, 0.5, 0.9].map((t) => ground(f, wide * t))), [mx, , mz] = at(f, (f.u0 + f.u1) / 2, 0, 1.2), whole = f.area > wide * (f.v1 - Math.max(f.v0, foot)) * 0.88;
      const stays = monument(mx - f.n[0] * 1.8, mz - f.n[2] * 1.8);
      if (stays && (f.v0 > foot + 1.5 || wide < 6 || f.v1 - foot > 22 || !plan.street(mx, mz))) { kept++; continue; }
      if (f.v0 > foot + 1.5 || f.v1 - foot < 6 || !plan.street(mx, mz)) { rest.push(f); continue; }
      const seen = await measure(site, f), good = f.area > 25 && (stays ? seen.share > 0.5 && seen.known > 0.75 : seen.share >= (across(f) < WIDE ? CLOSE : ENOUGH) && seen.known > 0.8);
      notes.push(`street: wall at ${mx.toFixed(0)}, ${mz.toFixed(0)}: ${wide.toFixed(1)} m wide, ${(f.v1 - foot).toFixed(1)} m high, seen ${(seen.known * 100).toFixed(0)} %, sharp ${(seen.share * 100).toFixed(0)} % of the height, ${seen.windows.length} windows found: ${good ? 'photographed' : stays ? 'left as it is' : whole ? 'invented' : 'plain'}`);
      if (good) photographed.push(f); else if (stays) kept++; else if (whole && wide > 0.8) { const a = at(f, f.u0, 0), b = at(f, f.u1, 0); fronts.push({ f, seen, left: [a[0], a[2]], right: [b[0], b[2]], seed: Math.abs(Math.round(a[0] * 7.3 + a[2] * 131.7)) }); } else rest.push(f);
    }
    for (const n of notes) console.log(n);

    // Fronts of one corner house: ends meet and the walls look different ways. The widest one decides.
    const near = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.7;
    for (const a of [...fronts].sort((x, y) => y.f.area - x.f.area)) for (const b of fronts) if (b.f.area < a.f.area && (near(a.left, b.right) || near(a.right, b.left)) && a.f.n[0] * b.f.n[0] + a.f.n[2] * b.f.n[2] < 0.88) { b.seed = a.seed; if (b.seen.share < a.seen.share || b.f.u1 - b.f.u0 < 2.5) b.seen.colour = a.seen.colour; }
    const m = new Mason(out, { at: [0, 0], angle: 0 }, () => ({ tint: [128, 120, 108] })); let count = 0, windows = 0, read = 0, shops = 0; const used = new Set<number>(), painted: { ends: P2[]; colour: Vec3 }[] = [];
    // Slivers beside a house come last and take its colour.
    const sliver = (f: Face) => +(f.u1 - f.u0 < 2);
    let before: Vec3 | null = null;
    for (const { f, seen, left, right, seed } of fronts.sort((a, b) => sliver(a.f) - sliver(b.f) || a.left[0] - b.left[0] || a.left[1] - b.left[1])) {
      const wide = f.u1 - f.u0, base: Plane = plane(left, right), foot = (a: number) => ground(f, Math.max(0, Math.min(wide, a))), lowest = Math.min(foot(0), foot(wide)), axes = axesOf(seen.windows, wide, seed), { rows, ground: end } = storeys(seen.windows, f.v0, lowest, f.v1, seed);
      if (axes.some((a) => seen.windows.some((o) => Math.abs((o.u0 + o.u1) / 2 - a) < 0.3)) && rows.some((r) => seen.windows.some((o) => Math.abs(o.v0 + f.v0 - r.low) < 0.4))) read++;
      // Long walls are several houses. They part where two windows are furthest from each other near the even places.
      const parts = Math.max(1, wide > 15.5 ? Math.round(wide / 10.5) : 1), cuts = [0];
      for (let i = 1; i < parts; i++) { const even = (wide * i) / parts; let best = even, most = -Infinity; for (let k = 1; k < axes.length; k++) { const c = (axes[k - 1] + axes[k]) / 2, v = axes[k] - axes[k - 1] - Math.abs(c - even) * 0.35; if (v > most) { most = v; best = c; } } cuts.push(best); }
      cuts.push(wide);
      for (let i = 1; i < cuts.length; i++) {
        const a0 = cuts[i - 1], a1 = cuts[i], own = seed + (i - 1) * 977; if (a1 - a0 < 0.4) continue;
        let colour = calm(seen.colour.map((v) => Math.max(0.05, Math.min(0.62, v))) as Vec3);
        // Neighbours in the same colour would read as one house.
        if (before && Math.abs(luma(before) - luma(colour)) < 0.06 && !used.has(own)) { const lift = chance(4, 9, own) < 0.5 ? 0.78 : 1.2, warm = (chance(5, 9, own) - 0.5) * 0.3; colour = [colour[0] * lift * (1 + warm * 0.4), colour[1] * lift, colour[2] * lift * (1 - warm)].map((v) => Math.min(0.62, v)) as Vec3; }
        if (sliver(f)) { const gap = (q: { ends: P2[] }) => Math.min(...q.ends.flatMap((e) => [left, right].map((s) => Math.hypot(e[0] - s[0], e[1] - s[1])))); const by = [...painted].sort((x, y) => gap(x) - gap(y))[0]; if (by && gap(by) < 2) colour = by.colour; }
        before = colour; painted.push({ ends: [left, right], colour });
        const p: Plane = { ...base, o: on(base, a0, 0) }, front: Front = { plane: p, wide: a1 - a0, foot: (a) => foot(a0 + a), eave: f.v1, axes: axes.filter((a) => a > a0 + 0.6 && a < a1 - 0.6).map((a) => a - a0), rows, ground: end, colour, seed: own, entrance: !used.has(own), pipe: a1 - a0 > 3 };
        used.add(own); front.trade = shops; front.widths = widthsOf(front.axes, a1 - a0, own); const made = buildFront(m, front); windows += made.windows; shops += made.shops; lamps.push(...made.lamps); count++;
      }
      // The photographed wall goes, with everything that bulges out of it.
      for (let u = -0.2; u <= wide + 0.2; u += 0.3) for (let o = -1.05; o <= 1.95; o += 0.3) { const q = on(base, u, 0, o); out.cut(q[0], q[2], f.v0 - 0.6, f.v1 + 0.9); }
    }
    // Party walls, backs and what looks over a lower roof: weathered plaster in the colour the photo has there, with a coping on top.
    for (const f of rest) {
      if (f.area < 1.2) continue;
      const seen = await measure(site, f), lift = 0.88 + 0.3 * chance(Math.round(f.d * 10), 3, 41), tint = seen.colour.map((v) => toBytes(Math.max(0.05, Math.min(0.42, v)) * lift * 1.2)) as RGB, s = f.shape, start = chance(Math.round(f.u0 * 10), 4, 41), wideness = Math.max(BACK.wide, f.u1 - f.u0), slide = start * (1 - (f.u1 - f.u0) / wideness), high = Math.max(BACK.high, f.v1 - f.v0);
      const look: Look = { kind: 'plaster', open: 225, paint: { patch: backWall(), tint, uv: (q) => [slide + (q[0] * f.right[0] + q[2] * f.right[2] - f.u0) / wideness, (f.v1 - q[1]) / high] } }, edges = new Map<string, [P2, P2, P2]>(), key = (a: P2, b: P2) => [a, b].map((q) => q.map((v) => Math.round(v * 20)).join()).sort().join('|');
      for (let t = 0; t < s.length; t += 6) {
        const c = [0, 2, 4].map((k): P2 => [s[t + k], s[t + k + 1]]), q = c.map(([u, v]) => at(f, u, v)), turn = (c[1][0] - c[0][0]) * (c[2][1] - c[0][1]) - (c[2][0] - c[0][0]) * (c[1][1] - c[0][1]); m.face(turn > 0 ? q : [q[0], q[2], q[1]], look);
        for (let k = 0; k < 3; k++) { const a = c[k], b = c[(k + 1) % 3], id = key(a, b); if (edges.has(id)) edges.delete(id); else edges.set(id, [a, b, c[(k + 2) % 3]]); }
      }
      // Outer edges with the wall below them carry a row of tiles or sheet metal.
      const cap: Look = { kind: chance(Math.round(f.d * 10), 5, 41) < 0.6 ? 'rooftile' : 'metal', tint: chance(Math.round(f.d * 10), 5, 41) < 0.6 ? [128, 76, 56] : [84, 82, 78] };
      for (const [a, b, inner] of edges.values()) {
        const [l, r] = a[0] < b[0] ? [a, b] : [b, a], long = Math.hypot(r[0] - l[0], r[1] - l[1]), slope = (r[1] - l[1]) / Math.max(1e-6, r[0] - l[0]); if (r[0] - l[0] < 0.4 || Math.abs(slope) > 2.2 || inner[1] > l[1] + slope * (inner[0] - l[0])) continue;
        const out_ = [0, 1, 2].map((k) => (-f.right[k] * (r[1] - l[1]) + f.up[k] * (r[0] - l[0])) / long) as Vec3, ends = [at(f, l[0], l[1], -0.1), at(f, r[0], r[1], -0.1)], sheet = ends.map((q) => q.map((v, k) => v + out_[k] * 0.02) as Vec3); m.rib(sheet, [out_, out_], 0.42, 0.06, cap);
      }
      for (let u = f.u0; u <= f.u1; u += 0.3) for (let o = -0.6; o <= 0.9; o += 0.3) { const q = at(f, u, 0, o); out.cut(q[0], q[2], f.v0 - 0.2, f.v1 + 0.4); }
    }
    // Under every lamp a pool of light on the paving: its own colour, brighter and warmer towards the middle, a centimetre above it.
    for (const [x, , z] of lamps) {
      const g = await groundAt(site, x, z), R = [0, 0.45, 0.9, 1.35, 1.8], n = 12, dot: number[] = [], spot = (r: number, i: number): Vec3 => { const a = (-i / n) * 2 * Math.PI, px = x + r * Math.cos(a), pz = z + r * Math.sin(a); return [px, g.height(px, pz) + 0.012, pz]; };
      const tints = (q: Vec3): RGB => { g.colour(q[0], q[2], dot); const d = Math.hypot(q[0] - x, q[2] - z) / R[4], glow = 2.1 * Math.max(0, 1 - d * d) ** 2; return dot.map((v, k) => toBytes(Math.min(0.8, toLinear(v) * (1 + glow * [1.2, 0.8, 0.42][k])))) as RGB; }, look: Look = { kind: 'cobble', tints, open: 235 };
      if ([...Array(n).keys()].every((i) => { const q = spot(R[4], i); return g.open(q[0], q[2]); })) for (let k = 1; k < R.length; k++) for (let i = 0; i < n; i++) m.face(k === 1 ? [spot(0, 0), spot(R[1], i), spot(R[1], i + 1)] : [spot(R[k - 1], i), spot(R[k], i), spot(R[k], i + 1), spot(R[k - 1], i + 1)], look);
    }
    m.finish();

    // Signs, lanterns and awnings of the photo hang in front of the walls as torn cloth; everything as far as an arm of them goes, all the way up.
    for (const f of [...photographed, ...fronts.map((q) => q.f)]) for (let u = f.u0; u <= f.u1; u += 0.4) for (let o = 1.8; o <= 3.5; o += 0.4) { const q = at(f, u, 0, o), g = site.heights.ground(q[0], q[2]); if (!monument(q[0], q[2]) && away(MONUMENT, q[0], q[2]) > 1 && plan.roofs.height(q[0], q[2]) < g + 2) out.cut(q[0], q[2], g + 0.3, f.v1 + 0.6); }

    // The facade builder makes the walls that are good enough: to him everything else in this place belongs to somebody.
    const spots = photographed.map((f) => { const q = at(f, (f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2); return [q[0] - f.n[0] * 0.8, q[2] - f.n[2] * 0.8]; });
    if (spots.length) await buildPhotographed({ ...site, wanted: () => true, claimed: (x, z) => (spots.some(([a, b]) => Math.hypot(a - x, b - z) < 0.6) ? null : 'street') }, out);
    let roofs = 0; for (const f of plan.faces) if (f.kind === 'roof' && !monument(...middleOf(f)) && await buildRoof(site, out, f, plan.roofs, new Set())) roofs++;
    console.log(`street: ${name}: ${count} fronts invented with ${windows} windows (${read} of ${fronts.length} walls follow windows seen in the photo), ${photographed.length} walls photographed, ${kept} walls of the monuments left as they are, ${rest.length} plain pieces, ${lamps.length} lamps, ${roofs} roofs, ${m.triangles} triangles for the walls`);
  }
};
