/**
 * Houses of a narrow street. The aerial photo looks into it only from above, so each wall is measured first: how far down is the
 * picture sharp? Fronts it shows well are left to the facade builder. The others are invented, see kit.ts, around what can still be
 * read from the upper storeys: colour, places and sizes of windows, height of a storey. Roofs are those of the facade builder.
 */
import { evenOut, luma, type Evened } from './colour.ts';
import { build as buildPhotographed } from './facades.ts';
import { BACK, backWall, buildFront, type Front, type Row } from './kit.ts';
import { Mason, chance, on, plane, toBytes, type Look, type P2, type Plane, type RGB } from './masonry.ts';
import { at, planFaces, type Face } from './plan.ts';
import { buildRoof } from './roofs.ts';
import { PLACES } from './site.ts';
import type { Build, Site, Vec3 } from './types.ts';
import { allWindows, wallLight, type Picture, type Window } from './windows.ts';

/** Places made here. */
const HERE = ['karlova'];
/** Metres per dot for measuring; height of the bands the sharpness is measured in. */
const TEXEL = 0.09, BAND = 1.2;
/** Share of edges that run level or upright. Windows and cornices do; smears run aslant. Read from 16 walls that were also judged by eye. */
const UPRIGHT = 0.735;
/** A photographed front has to be sharp over this share of its height. */
const ENOUGH = 0.78;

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
  return wide < 1.7 ? [] : Array.from({ length: n }, (_, i) => step * (i + 0.5));
}

/** Storeys from below: those seen stay where they are, the rest follow at the same distance. Returns also where the ground floor ends. */
export function storeys(windows: Window[], v0: number, foot: number, eave: number, seed: number): { rows: Row[]; ground: number } {
  const seen: { low: number; high: number; half: number; n: number }[] = [];
  for (const o of [...windows].sort((a, b) => a.v0 - b.v0)) { const low = o.v0 + v0, high = o.v1 + v0, last = seen[seen.length - 1]; if (last && low < (last.low + last.high) / 2) { last.low = (last.low * last.n + low) / (last.n + 1); last.high = (last.high * last.n + high) / (last.n + 1); last.half = (last.half * last.n + (o.u1 - o.u0) / 2) / (last.n + 1); last.n++; } else seen.push({ low, high, half: (o.u1 - o.u0) / 2, n: 1 }); }
  const rows: Row[] = seen.filter((r) => r.n > 1 && r.high < eave - 0.7 && r.high - r.low > 0.8).map((r) => ({ low: r.low, high: Math.max(r.high, r.low + 1.1), half: Math.max(0.42, Math.min(0.62, r.half + 0.04)) }));
  const between = rows.slice(1).map((r, i) => r.low - rows[i].low).filter((d) => d > 2.6 && d < 5), room = eave - 0.75 - foot, count = Math.max(1, Math.round((room - 4.1) / 3.45)), each = between.length ? median(between) : Math.max(2.9, Math.min(4, (room - 4.1) / count)), half = rows.length ? median(rows.map((r) => r.half)) : 0.47 + 0.1 * chance(2, 9, seed);
  if (!rows.length) { const high = eave - 0.95 - 0.25 * chance(3, 9, seed); rows.push({ low: high - Math.min(1.75, each * 0.46), high, half }); }
  // Upwards, lower windows where the eaves are near; then downwards, each storey a little taller than the one above it.
  for (let top = rows[rows.length - 1]; top.low + each + 1 < eave - 0.8;) { top = { low: top.low + each, high: Math.min(top.high + each, eave - 0.85), half }; rows.push(top); }
  for (let low = rows[0]; low.low - each > foot + 4.1;) { const tall = Math.min(2.25, (low.high - low.low) * 1.07); low = { low: low.low - each, high: low.low - each + tall, half }; rows.unshift(low); }
  return { rows, ground: Math.max(foot + 2.9, Math.min(rows[0].low - 0.55, foot + 5.2)) };
}

export const build: Build = async (site, out) => {
  for (const name of HERE) {
    const place = PLACES[name]; if (!site.wanted((place.box[0] + place.box[2]) / 2, (place.box[1] + place.box[3]) / 2)) continue;
    const plan = planFaces(site.buildings, place.box, site.heights, (x, z) => place.edge(x, z) < 0 && !site.claimed(x, z)), ground = (f: Face, u: number) => { const p = at(f, f.u0 + u, 0, 0.9); return site.heights.ground(p[0], p[2]); };
    const walls = plan.faces.filter((f) => f.kind === 'wall'), photographed: Face[] = [], rest: Face[] = [], fronts: { f: Face; seen: Seen; left: P2; right: P2; seed: number }[] = [], notes: string[] = [];
    for (const f of walls) {
      const wide = f.u1 - f.u0, foot = median([0.1, 0.5, 0.9].map((t) => ground(f, wide * t))), [mx, , mz] = at(f, (f.u0 + f.u1) / 2, 0, 1.2), whole = f.area > wide * (f.v1 - Math.max(f.v0, foot)) * 0.88;
      if (f.v0 > foot + 1.5 || f.v1 - foot < 6 || !plan.street(mx, mz)) { rest.push(f); continue; }
      const seen = await measure(site, f), good = seen.share >= ENOUGH && seen.known > 0.8 && f.area > 25;
      notes.push(`street: wall at ${mx.toFixed(0)}, ${mz.toFixed(0)}: ${wide.toFixed(1)} m wide, ${(f.v1 - foot).toFixed(1)} m high, seen ${(seen.known * 100).toFixed(0)} %, sharp ${(seen.share * 100).toFixed(0)} % of the height, ${seen.windows.length} windows found: ${good ? 'photographed' : whole ? 'invented' : 'plain'}`);
      if (good) photographed.push(f); else if (whole && wide > 0.8) { const a = at(f, f.u0, 0), b = at(f, f.u1, 0); fronts.push({ f, seen, left: [a[0], a[2]], right: [b[0], b[2]], seed: Math.abs(Math.round(a[0] * 7.3 + a[2] * 131.7)) }); } else rest.push(f);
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
        let colour = seen.colour.map((v) => Math.max(0.05, Math.min(0.62, v))) as Vec3;
        // Neighbours in the same colour would read as one house.
        if (before && Math.abs(luma(before) - luma(colour)) < 0.06 && !used.has(own)) { const lift = chance(4, 9, own) < 0.5 ? 0.78 : 1.2, warm = (chance(5, 9, own) - 0.5) * 0.3; colour = [colour[0] * lift * (1 + warm * 0.4), colour[1] * lift, colour[2] * lift * (1 - warm)].map((v) => Math.min(0.62, v)) as Vec3; }
        if (sliver(f)) { const gap = (q: { ends: P2[] }) => Math.min(...q.ends.flatMap((e) => [left, right].map((s) => Math.hypot(e[0] - s[0], e[1] - s[1])))); const by = [...painted].sort((x, y) => gap(x) - gap(y))[0]; if (by && gap(by) < 2) colour = by.colour; }
        before = colour; painted.push({ ends: [left, right], colour });
        const p: Plane = { ...base, o: on(base, a0, 0) }, front: Front = { plane: p, wide: a1 - a0, foot: (a) => foot(a0 + a), eave: f.v1, axes: axes.filter((a) => a > a0 + 0.6 && a < a1 - 0.6).map((a) => a - a0), rows, ground: end, colour, seed: own, entrance: !used.has(own), pipe: a1 - a0 > 3 };
        used.add(own); front.trade = shops; const made = buildFront(m, front); windows += made.windows; shops += made.shops; count++;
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
    m.finish();

    // The facade builder makes the walls that are good enough: to him everything else in this place belongs to somebody.
    const spots = photographed.map((f) => { const q = at(f, (f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2); return [q[0] - f.n[0] * 0.8, q[2] - f.n[2] * 0.8]; });
    if (spots.length) await buildPhotographed({ ...site, wanted: (x, z) => place.edge(x, z) < 0, claimed: (x, z) => (spots.some(([a, b]) => Math.hypot(a - x, b - z) < 0.6) ? null : 'street') }, out);
    let roofs = 0; for (const f of plan.faces) if (f.kind === 'roof' && await buildRoof(site, out, f, plan.roofs, new Set())) roofs++;
    console.log(`street: ${name}: ${count} fronts invented with ${windows} windows (${read} of ${fronts.length} walls follow windows seen in the photo), ${photographed.length} walls photographed, ${rest.length} plain pieces, ${roofs} roofs, ${m.triangles} triangles for the walls`);
  }
};
