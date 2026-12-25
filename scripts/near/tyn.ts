/**
 * Church of Our Lady before Tyn: west front with two towers of unequal width, and a simple nave. Outlines, heights and the places
 * of windows and turrets are measured in the photographed mesh; what is assumed is said in SOURCES-landmarks.md.
 * Frame: u runs along the nave to the east, v to the south.
 */
import type { Build, Vec3 } from './types.ts';
import { Mason, agedPatch, arch, away, cutRect, grow, inset, ngon, on, over, photograph, place, plane, rect, side, square, stonePatch, type Hole, type Look, type P2, type Paint, type Painter, type Plane, type RGB, type Side } from './masonry.ts';

export const TYN = { at: [620, -130] as P2, angle: (-18 * Math.PI) / 180 };
const WALL: RGB = [79, 78, 75], CLEAN: RGB = [102, 98, 90], BARE: RGB = [74, 71, 66], DARK: RGB = [54, 51, 48], TRIM: RGB = [78, 73, 66], SLATE: RGB = [42, 50, 62], TILE: RGB = [150, 84, 56], LEAD: RGB = [80, 85, 90], GOLD: RGB = [150, 112, 50], GLASS: RGB = [30, 34, 40];
const FRONT = -5.2, BACK = 3.7, NORTH = -13.6, SOUTH = 16, DECK = 43.9, FOOT = 8, MID = 0.95;

interface Tower { u0: number; u1: number; v0: number; v1: number; mid: P2; half: P2; tip: number; top: number; rail: number; corners: P2[] }
const TOWERS: Tower[] = [
  { u0: -5.05, u1: 3.68, v0: -13.5, v1: -4.4, mid: [-0.65, -8.9], half: [2.68, 2.88], tip: 82.8, top: 84.3, rail: 60.1, corners: [[-5, -13.3], [3.65, -13.5], [-5, -4.4], [3.75, -4.45]] },
  { u0: -5.1, u1: 3.75, v0: 6.08, v1: 16, mid: [-0.9, 10.9], half: [2.78, 3.2], tip: 84.2, top: 86, rail: 60.6, corners: [[-5.3, 6.05], [3.75, 6.2], [-5.35, 15.95], [3.6, 15.9]] },
];
const BAYS = [6.7, 14.1, 21.4, 28.6, 35.9], PIERS = [10.4, 17.5, 24.7, 32.1, 39.2];
/** Outlines of the walls behind the towers, south-west corner first. */
const NAVE: P2[] = [[BACK, 7.2], [44.7, 7.2], [48.6, 5.4], [50.2, 1], [48.6, -3.4], [44.7, -5.2], [BACK, -5.2]];
const AISLES: P2[][] = [[[BACK, 15.6], [42.4, 15.6], [45, 12.8], [45, 7], [BACK, 7]], [[BACK, -5], [45, -5], [45, -11.4], [42.4, -14.2], [BACK, -14.2]]];
const EAVES = 41.3, RIDGE = 51.1, LEAN = { top: 31.1, low: 26.4 };

export const build: Build = async (site, out) => {
  if (!site.wanted(TYN.at[0], TYN.at[1])) return;
  const windows: { face: string; at: number; hole: Hole }[] = [], see = (face: 'W' | 'E' | 'N' | 'S', at: number, hole: Hole) => { windows.push({ face, at, hole }); return hole; };
  // All openings first: the photo must not show its own windows beside the built ones.
  const great = see('W', FRONT, arch(MID, 3.75, 19.6, 35.1, 5.1, 10)), bell = (c: number, half: number) => arch(c, half, 48.3, 53.6, half * 1.65, 5);
  const low = { a: see('W', FRONT, arch(-9, 0.85, 33.6, 35.6, 1.15, 4)), b: see('W', FRONT, arch(-8.8, 0.45, 30, 31, 0.55, 3)), c: see('W', FRONT, square(-8.95, 0.55, 22, 24.4)), d: see('W', FRONT, square(10.95, 0.6, 37.75, 40)) };
  const belfry = TOWERS.map((t, i) => ({ W: see('W', t.u0, bell(i ? 11 : -8.65, i ? 1.2 : 1.02)), N: see('N', t.v0, bell(0.75, 1.05)), S: see('S', t.v1, bell(-0.8, 1.05)), E: see('E', t.u1, bell(i ? -10.9 : 8.9, 1.05)) }));
  const slit = see('W', TOWERS[0].u0, square(-10.8, 0.3, 50.2, 53.6)), hoods = [see('W', TOWERS[0].u0, arch(-9.35, 0.75, DECK, 44.6, 0.9, 4)), see('W', TOWERS[1].u0, arch(9.65, 0.8, DECK, 44.7, 0.95, 4))], five = [8.05, 9.45, 11, 12.55, 14.1].map((a) => see('W', TOWERS[1].u0, square(a, 0.38, 55.9, 57.05)));
  const high = (c: number) => arch(c, 1.35, 32.4, 36.9, 2.45, 6), deep = (c: number) => arch(c, 1.25, 15, 22.7, 2.6, 6);
  for (const u of BAYS) { see('S', 7.2, high(u)); see('N', -5.2, high(-u)); see('S', 15.6, deep(u)); see('N', -14.2, deep(-u)); }

  // What the photo shows of the walls, straight on, one picture for each plane.
  const age = { ledges: [29.4, 37.3, 41.8, 47.3, 57.2], blocks: 0.09, dirt: 0.6, rain: 0.5 }, bare = agedPatch(-17, 54, 8, 62, 0.15, BARE, { ...age, blocks: 0.17, ledges: [26.4, ...age.ledges] }), grim = agedPatch(-17, 19, 41, 62, 0.1, DARK, { ledges: [DECK, 45, 58.1, 60.1, 60.6], blocks: 0.18, dirt: 0.5, rain: 0.8, seed: 3 });
  const slates = agedPatch(-17, 19, 57, 85, 0.1, SLATE, { ledges: [], blocks: 0.17, dirt: 0, rain: 0.5, course: 0.3, seed: 5 }), tiles = agedPatch(-8, 54, 25, 52, 0.14, TILE, { ledges: [], blocks: 0.12, dirt: 0, rain: 0.35, course: 0.28, seed: 9 });
  const pictures: { face: string; at: number; a0: number; a1: number; y0: number; y1: number; paint: Paint }[] = [];
  const shoot = async (face: 'W' | 'E' | 'N' | 'S', at: number, a0: number, a1: number, y0: number, y1: number, texel: number) => {
    const s: Side = await photograph(site.photo, TYN, side(face, at), a0, a1, y0, y1, texel, 1.6, 2.6), mine = windows.filter((w) => w.face === face && Math.abs(w.at - at) < 0.4).map((w) => grow(w.hole.ring.map(([a, y]): P2 => [a, -y]), 0.01));
    const patch = stonePatch(s, face === 'W' ? WALL : CLEAN, { age, soft: 0, flat: 7, low: 0.16, high: 1.75, hide: (a, y, d) => Math.abs(d) > 1.1 || mine.some((ring) => away(ring, a, -y) < 0.4) });
    pictures.push({ face, at, a0, a1, y0, y1, paint: { patch, uv: place(s) } });
  };
  await shoot('W', FRONT, -14, 16.4, 12, 61, 0.1);
  await shoot('N', NORTH, -4.1, 5.6, 14, 61, 0.12); await shoot('S', SOUTH, -5.6, 4.1, 22, 61, 0.12);
  await shoot('E', BACK, -16.2, 13.8, 27, 60, 0.12); await shoot('S', TOWERS[0].v1, -5.4, 4, 44, 60, 0.12); await shoot('N', TOWERS[1].v0, -4, 5.4, 44, 60, 0.12);
  await shoot('S', 7.2, 3.6, 44.8, 31, 41.5, 0.12); await shoot('N', -5.2, -44.8, -3.6, 31, 41.5, 0.12); await shoot('S', 15.6, 3.6, 42.5, 12, 26.6, 0.14); await shoot('N', -14.2, -42.5, -3.6, 12, 26.6, 0.14);
  const flat: Record<string, RGB> = { slate: SLATE, metal: LEAD, rooftile: TILE, glass: GLASS, copper: [104, 128, 112], darkstone: DARK }, plain: Paint = { tint: BARE };
  const paint: Painter = (kind, p, n) => {
    if (kind === 'slate') return slates.along(n);
    if (kind === 'rooftile') return tiles.along(n);
    if (kind === 'darkstone' && Math.abs(n[1]) < 0.8) return grim.along(n);
    if (flat[kind]) return { tint: flat[kind] };
    if (Math.abs(n[1]) > 0.8) return plain;
    const along = Math.abs(n[0]) >= Math.abs(n[2]), face = along ? (n[0] > 0 ? 'E' : 'W') : n[2] > 0 ? 'S' : 'N', at = along ? p[0] : p[2], a = face === 'W' ? p[2] : face === 'E' ? -p[2] : face === 'N' ? -p[0] : p[0];
    if (Math.max(Math.abs(n[0]), Math.abs(n[2])) < 0.85) return bare.along(n);
    let best: Paint = bare.along(n), least = 3; for (const s of pictures) if (s.face === face && a > s.a0 && a < s.a1 && p[1] > s.y0 && p[1] < s.y1 && Math.abs(s.at - at) < least) { least = Math.abs(s.at - at); best = s.paint; }
    return best;
  };
  const m = new Mason(out, TYN, paint), stone: Look = { kind: 'sandstone' }, trim: Look = { kind: 'sandstone', tint: TRIM }, dark: Look = { kind: 'darkstone' }, slate: Look = { kind: 'slate' }, tile: Look = { kind: 'rooftile' }, lead: Look = { kind: 'metal' }, gold: Look = { kind: 'metal', tint: GOLD }, glass: Look = { kind: 'glass', open: 130 }, black: Look = { kind: 'wood', tint: [30, 27, 25], open: 95 };
  const from = (p: Plane, d: number): Plane => ({ ...p, o: on(p, 0, 0, d) });
  /** Buttress in steps that get thinner upwards, each with a slope on top. */
  const buttress = (p: Plane, a: number, half: number, y0: number, stages: [top: number, depth: number][], look = stone) => {
    let y = y0;
    stages.forEach(([top, d], i) => {
      const next = stages[i + 1]?.[1] ?? 0, up = top + (d - next) * 1.3, l = a - half, r = a + half, q = (b: number, h: number, t: number) => on(p, b, h, t);
      m.face([q(l, y, d), q(r, y, d), q(r, top, d), q(l, top, d)], look); m.face([q(l, y, 0), q(l, y, d), q(l, top, d), q(l, up, next), q(l, up, 0)], look); m.face([q(r, y, d), q(r, y, 0), q(r, up, 0), q(r, up, next), q(r, top, d)], look);
      m.face([q(l - 0.04, top - 0.02, d + 0.06), q(r + 0.04, top - 0.02, d + 0.06), q(r + 0.04, up, next), q(l - 0.04, up, next)], trim); m.face([q(r + 0.04, top - 0.02, d + 0.06), q(l - 0.04, top - 0.02, d + 0.06), q(l - 0.04, top - 0.14, d), q(r + 0.04, top - 0.14, d)], { ...trim, open: 150 });
      y = up;
    });
  };

  // Lower part of the front: one wall from side to side, with the great window between two pairs of buttresses.
  const block = rect(FRONT, BACK, NORTH, SOUTH), W = side('W', FRONT), N = side('N', NORTH), S = side('S', SOUTH), E = side('E', BACK);
  m.wall(W, NORTH, SOUTH, FOOT, DECK, [great, low.a, low.b, low.c, low.d], stone, [], [28]);
  m.window(W, great, { stone: { ...trim, open: 220 }, glass, steps: [[0.3, 0.25], [0.25, 0.25], [0.25, 0.2]], lights: 6, rows: [21.4, 23.2, 25, 26.8, 28.6, 30.4, 32.2, 34], bar: 0.17 });
  m.window(W, low.a, { stone: trim, glass, steps: [[0.25, 0.15], [0.2, 0.1]], lights: 2, bar: 0.1 });
  for (const h of [low.b, low.c, low.d]) m.window(W, h, { stone: trim, glass: { ...glass, open: 100 }, steps: [[0.4, 0.05]] });
  m.wall(N, -BACK, -FRONT, FOOT, DECK, [], stone); m.wall(S, FRONT, BACK, FOOT, DECK, [], stone);
  m.wall(E, -SOUTH, -7, 25, DECK, [], stone); m.wall(E, 5, -NORTH, 25, DECK, [], stone);
  for (const [a, half] of [[-12.2, 0.8], [-5.75, 0.76], [6.85, 0.76], [15.1, 0.8]]) { buttress(W, a, half, FOOT, [[29.3, 2.3], [37.2, 2.2], [40.9, 1.95]]); const at = on(W, 0, 0, 1.05)[0]; m.loft([{ path: rect(FRONT - 1.7, FRONT, a - half, a + half), y: 41.4 }, { path: rect(FRONT - 2.35, FRONT, a - half - 0.35, a + half + 0.35), y: 42.7 }, { path: rect(FRONT - 2.35, FRONT, a - half - 0.35, a + half + 0.35), y: DECK }], { ...dark, open: 225 }); if (Math.abs(a) < 10) m.pinnacle(at, a, 0.36, DECK, 45, 47, dark); }
  for (const [p, sign] of [[N, -1], [S, 1]] as [Plane, number][]) for (const u of [-4.4, 2.6]) buttress(p, u * sign, 0.85, FOOT, [[29.3, 2], [36.6, 1.85]]);
  // String courses on the two tower fields, cut short where buttresses stand.
  for (const y of [29.4, 37.3]) for (const [a, b] of [[-11.4, -6.51], [7.61, 14.3]]) m.course([[FRONT, a], [FRONT, b]], y, 0.16, 0.3, trim, false);
  for (const y of [29.4, 37.3]) { m.course([[-3.5, SOUTH], [1.75, SOUTH]], y, 0.16, 0.3, trim, false); m.course([[1.75, NORTH], [-3.5, NORTH]], y, 0.16, 0.3, trim, false); }
  // Cornice with a row of small consoles, and the walk on top of it.
  m.moulding(block, [[0, 41.75], [0.12, 41.9], [0.18, 42.5], [0.6, 43], [0.6, DECK]], { ...dark, open: 225 }); m.face(grow(block, 0.6).map(([u, v]): Vec3 => [u, DECK, v]), lead);
  for (let i = 0; i < 24; i++) { const a = -4.6 + i * 0.465; if (a > 5.95) break; const c = arch(a, 0.16, 43.12, 43.45, 0.2, 2), p = from(W, 0.6); m.rings(inset(c, -0.07, -0.05).ring.map((q) => on(p, q[0], q[1], 0)), inset(c, -0.07, -0.05).ring.map((q) => on(p, q[0], q[1], 0.05)), dark); m.rings(inset(c, -0.07, -0.05).ring.map((q) => on(p, q[0], q[1], 0.05)), c.ring.map((q) => on(p, q[0], q[1], 0.05)), dark); }

  // Gable between the towers: steep, dark, with a relief in a gilded ring and a staircase of pinnacles.
  const edge: [number, number][] = [[4.75, 45], [3.2, 49.4], [1.55, 53.7], [0.7, 57.3], [0.18, 58.6]], G = side('W', -5), slope = (a: number) => { const d = Math.abs(a - MID); if (d <= edge[4][0]) return edge[4][1]; for (let i = 1; i < 5; i++) if (d >= edge[i][0]) return edge[i][1] + ((edge[i - 1][1] - edge[i][1]) * (d - edge[i][0])) / (edge[i - 1][0] - edge[i][0]); return 45; };
  const corners = edge.flatMap(([d]) => [MID - d, MID + d]), panels = [-3.2, -2.4, 2.4, 3.2].map((d) => arch(MID + d, 0.27, 45.5, slope(MID + d) - 2.1, 0.5, 2)).concat([-1.6, 1.6].map((d) => arch(MID + d, 0.27, 45.5, 50.2, 0.5, 2)), [-0.72, 0.72].map((d) => arch(MID + d, 0.27, 45.5, 48.6, 0.5, 2)));
  m.wall(G, TOWERS[0].v1 - 0.05, TOWERS[1].v0 + 0.05, DECK, (a) => Math.max(45, slope(a)), panels, dark, corners);
  for (const h of panels) { const s = m.splay(G, h, [[0.16, 0.04]], dark, 0, 160); m.fill(G, s.hole, s.d, { ...dark, open: 155 }); }
  const rear = side('E', -4.35); m.wall(rear, -(TOWERS[1].v0 + 0.05), -(TOWERS[0].v1 - 0.05), DECK, (a) => Math.max(45, slope(-a)), [], dark, corners.map((a) => -a));
  for (const s of [-1, 1]) { const line = edge.map(([d, y]): P2 => [MID + s * d, y]), path = s > 0 ? line : [...line].reverse(); for (let i = 1; i < line.length; i++) { const [a, b] = [path[i - 1], path[i]], [l, r] = a[0] < b[0] ? [a, b] : [b, a]; m.face([on(G, l[0], l[1] + 0.05, 0.12), on(G, r[0], r[1] + 0.05, 0.12), on(G, r[0], r[1] + 0.05, -0.77), on(G, l[0], l[1] + 0.05, -0.77)], dark); m.bar(G, [l, r], 0.24, 0, 0.12, dark); } }
  for (const [d, tip, y0] of [[1.05, 57.9, 54.2], [2.15, 56.1, 50.9], [3.5, 54, 47.4]]) for (const s of [-1, 1]) m.pinnacle(-4.68, MID + s * d, 0.3, y0 - 0.8, tip - 2.1, tip, dark);
  m.pinnacle(-4.68, MID, 0.3, 57.4, 58.6, 60.9, dark); m.course([[-5, TOWERS[0].v1], [-5, TOWERS[1].v0]], 44.95, 0.15, 0.28, dark, false);
  const ring = (r: number) => Array.from({ length: 16 }, (_, i): P2 => [MID + r * Math.cos((i * Math.PI) / 8), 52.4 + r * 1.15 * Math.sin((i * Math.PI) / 8)]);
  m.face(ring(0.95).map((p) => on(G, p[0], p[1], 0.06)), { ...dark, tint: [84, 68, 40] }); m.rings(ring(1.0).map((p) => on(G, p[0], p[1], 0.02)), ring(0.95).map((p) => on(G, p[0], p[1], 0.13)), gold);
  { const at = on(G, MID, 0, 0.16); m.prism(ngon(at[0], at[2], 0.32, 6), 50.75, 51.1, trim); m.figure(at[0], at[2], 51.1, 2.5, { kind: 'sandstone', tint: [128, 112, 82] }); }

  // The towers above the walk.
  TOWERS.forEach((t, i) => {
    const path = rect(t.u0, t.u1, t.v0, t.v1), wood: Look = { ...black };
    const faces: ['W' | 'N' | 'S' | 'E', number, number, number, Hole[]][] = [['W', t.u0, t.v0, t.v1, [belfry[i].W, hoods[i], ...(i ? five : [slit])]], ['N', t.v0, -t.u1, -t.u0, i ? [] : [belfry[i].N]], ['S', t.v1, t.u0, t.u1, i ? [belfry[i].S] : []], ['E', t.u1, -t.v1, -t.v0, [belfry[i].E]]];
    for (const [f, at, a0, a1, holes] of faces) {
      const p = side(f, at); m.wall(p, a0, a1, DECK, 57.4, holes, stone);
      const main = holes.find((h) => h === belfry[i][f]); if (main) { m.window(p, main, { stone: trim, glass: wood, steps: [[0.22, 0.16], [0.25, 0.1]], lights: 2, bar: 0.13 }); m.bar(p, inset(main, -0.1, 0).ring.slice(2), 0.2, 0, 0.1, trim); }
      for (const h of holes) if (h !== main) { const s = m.splay(p, h, [[0.3, 0.04]], trim); m.fill(p, s.hole, s.d, h === hoods[i] ? { ...dark, open: 130 } : black); }
      m.course([[on(p, a0, 0)[0], on(p, a0, 0)[2]], [on(p, a1, 0)[0], on(p, a1, 0)[2]]], 47.3, 0.14, 0.28, trim, false);
    }
    // Gallery on a cornice, its parapet with a row of small sunk panels.
    const rail = grow(path, 0.55), inner = grow(path, 0.2), ringAt = (q: P2[], y: number) => q.map(([u, v]): Vec3 => [u, y, v]);
    m.moulding(path, [[0, 57.1], [0.14, 57.25], [0.2, 57.6], [0.55, 58.05], [0.62, 58.1], [0.62, 58.3], [0.55, 58.35]], { ...dark, open: 225 });
    for (let k = 0; k < 4; k++) { const a = rail[k], b = rail[(k + 1) % 4], p = plane(a, b), w = Math.hypot(b[0] - a[0], b[1] - a[1]), n = 9, hs = Array.from({ length: n }, (_, j) => arch(1.25 + ((w - 2.5) * (j + 0.5)) / n, 0.29, 58.7, t.rail - 0.7, 0.35, 2)); m.wall(p, 0, w, 58.35, t.rail, hs, dark); for (const h of hs) { const s = m.splay(p, h, [[0.14, 0]], dark, 0, 150); m.fill(p, s.hole, s.d, { ...dark, open: 130 }); } }
    m.course(rail, t.rail - 0.14, 0.07, 0.16, dark); m.rings(ringAt(rail, t.rail), ringAt(inner, t.rail), dark); m.rings(ringAt(inner, t.rail), ringAt(inner, 58.7), { ...dark, open: 150 }); m.face(ringAt(inner, 58.7), { ...lead, open: 150 });
    for (const [u, v] of t.corners) m.turret(u, v, 0.8, { foot: 56, shaft: 58, eaves: 61.3, tip: 68.3, top: 69.6 }, dark, slate, gold);
    // Main spire: square at the foot, soon eight sides, with four more turrets half way up.
    const [u, v] = t.mid, [hu, hv] = t.half, foot = cutRect(u, v, hu, hv, hu * 0.6);
    m.loft([{ path: cutRect(u, v, hu + 0.85, hv + 0.8, 0.45), y: 58.7 }, { path: cutRect(u, v, hu + 0.62, hv + 0.6, 0.55), y: 60 }, { path: foot, y: 63 }], slate, false); m.cone(foot, 63.12, [u, t.tip, v], slate, 0);
    const s = 1 - 6 / (t.tip - 63);
    for (const [du, dv] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { m.turret(u + du * 2.62, v + dv * 2.76, 0.66, { foot: 65.3, shaft: 66.9, eaves: 70.3, tip: 76.2, top: 77.5 }, slate, slate, gold, 6); const a: P2 = [u + du * 2.62, v + dv * 2.76], b: P2 = [u + du * hu * s * 0.7, v + dv * hv * s * 0.7]; m.saddle(a, b, 0.42, 69.4, 70.4, slate); }
    m.finial(u, v, t.tip - 0.25, t.top - t.tip + 0.25, 0.3, gold);
  });

  // Nave: clean walls with the measured rhythm of windows and buttresses.
  const tall = (path: P2[], i: number): Plane => plane(path[i], path[i + 1]), wide = (path: P2[], i: number) => Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  for (const [p, a0, a1, sign] of [[side('S', 7.2), BACK, 44.7, 1], [side('N', -5.2), -44.7, -BACK, -1]] as [Plane, number, number, number][]) {
    const hs = BAYS.map((u) => high(u * sign)); m.wall(p, a0, a1, 26, EAVES, hs, stone);
    for (const h of hs) m.window(p, h, { stone: trim, glass, steps: [[0.25, 0.18], [0.2, 0.1]], lights: 3, bar: 0.11 });
    for (const u of PIERS) buttress(p, u * sign, 0.42, 29, [[39.6, 0.8]]);
  }
  for (const [path, p, a0, a1, sign] of [[AISLES[0], side('S', 15.6), BACK, 42.4, 1], [AISLES[1], side('N', -14.2), -42.4, -BACK, -1]] as [P2[], Plane, number, number, number][]) {
    const hs = BAYS.map((u) => deep(u * sign)); m.wall(p, a0, a1, FOOT, LEAN.low, hs, stone);
    for (const h of hs) m.window(p, h, { stone: trim, glass, steps: [[0.25, 0.18], [0.2, 0.1]], lights: 3, bar: 0.11 });
    for (const u of PIERS.concat(42)) buttress(p, u * sign, 0.45, FOOT, [[23.6, 1.4]]);
    for (let i = 1; i < 3; i++) m.wall(tall(path, i), 0, wide(path, i), FOOT, LEAN.low, [], stone);
  }
  for (let i = 1; i < 5; i++) { const p = tall(NAVE, i), w = wide(NAVE, i), h = arch(w / 2, 0.95, 20, 37, 1.9, 5); m.wall(p, 0, w, FOOT, EAVES, [h], stone); m.window(p, h, { stone: trim, glass, steps: [[0.25, 0.15], [0.2, 0.08]], lights: 2, rows: [23, 26, 29, 32, 35], bar: 0.11 }); }
  for (let i = 1; i < 6; i++) { const [u, v] = NAVE[i], a = Math.atan2(v - MID, u - 43), t: P2 = [Math.cos(a), Math.sin(a)], q: P2 = [-t[1], t[0]], p = plane([u + q[0], v + q[1]], [u - q[0], v - q[1]]); buttress(p, 1, 0.42, FOOT, [[30, 1.9], [37.4, 1.6]]); }
  m.course(NAVE, EAVES - 0.45, 0.45, 0.5, trim, false);
  // Roofs in pieces, so that each part belongs to the cell it covers.
  const eave = grow(NAVE, 0.55, false), us = [-4.4, 4, 12, 20, 28, 36, 44.6];
  for (let i = 1; i < us.length; i++) { const [a, b] = [us[i - 1], us[i]]; m.face([[a, EAVES - 0.05, 7.75], [b, EAVES - 0.05, 7.75], [b, RIDGE, MID], [a, RIDGE, MID]], tile); m.face([[b, EAVES - 0.05, -5.75], [a, EAVES - 0.05, -5.75], [a, RIDGE, MID], [b, RIDGE, MID]], tile); }
  { const end: Vec3 = [44.6, RIDGE, MID], hip: Vec3[] = [[44.6, EAVES - 0.05, 7.75], ...eave.slice(2, 5).map(([u, v]): Vec3 => [u, EAVES - 0.05, v]), [44.6, EAVES - 0.05, -5.75]]; for (let i = 1; i < hip.length; i++) m.tri(hip[i - 1], hip[i], end, tile); }
  m.rib([[-4.3, RIDGE, MID], [20, RIDGE, MID], [44.6, RIDGE, MID]], [[0, 1, 0], [0, 1, 0], [0, 1, 0]], 0.3, 0.12, tile);
  for (const [v0, v1, turn] of [[7.2, 16.15, false], [-5.2, -14.75, true]] as const) {
    const q = (u: number, v: number, y: number): Vec3 => [u, y, v], flip = (c: Vec3[]) => (turn ? c.reverse() : c), bend = v1 + (turn ? 2.9 : -2.9), y = LEAN.low - 0.05;
    for (let i = 1; i < us.length; i++) { const a = Math.max(BACK, us[i - 1]), b = Math.min(42.5, us[i]); m.face(flip([q(a, v1, y), q(b, v1, y), q(b, v0, LEAN.top), q(a, v0, LEAN.top)]), tile); }
    m.face(flip([q(42.5, v1, y), q(45.5, bend, y), q(42.5, v0, LEAN.top)]), tile); m.face(flip([q(45.5, bend, y), q(45.5, v0, y), q(42.5, v0, LEAN.top)]), tile);
  }
  // Two rows of small dormers on the main roof.
  for (const s of [1, -1]) for (const y of [44, 48.8]) for (const u of [6.8, 14, 21.9, 29, 36.2, 41.4]) {
    const p = side(s > 0 ? 'S' : 'N', 0), a = u * s, d = (RIDGE - y) / ((RIDGE - EAVES) / 6.8) + s * MID + 0.05, h = 0.62, back = d - h / 0.95, q = (x: number, t: number, z: number) => on(p, x, t, z);
    m.face([q(a - 0.36, y, d), q(a + 0.36, y, d), q(a + 0.36, y + h, d), q(a - 0.36, y + h, d)], { ...black, open: 150 }); m.face([q(a - 0.42, y + h, d + 0.1), q(a + 0.42, y + h, d + 0.1), q(a + 0.42, y + h * 1.5, back), q(a - 0.42, y + h * 1.5, back)], tile);
    m.tri(q(a - 0.36, y, d), q(a - 0.36, y + h, d), q(a - 0.36, y + h * 1.5, back), tile); m.tri(q(a + 0.36, y + h, d), q(a + 0.36, y, d), q(a + 0.36, y + h * 1.5, back), tile);
  }
  m.turret(34.3, 1.05, 0.85, { foot: 49, shaft: 50.9, eaves: 54.4, tip: 56.7, top: 57.7 }, { kind: 'copper' }, { kind: 'copper' }, gold);
  m.finish();

  // The photo gives way. Houses lean against the front and the south side, so there it goes only above their roofs.
  const cut = (path: P2[], reach: number, low_: number | ((u: number, v: number) => number)) => over(TYN, path, reach, 0.5, (x, z, u, v) => out.cut(x, z, typeof low_ === 'number' ? low_ : low_(u, v), 95));
  cut(rect(FRONT + 0.3, BACK, NORTH + 0.3, SOUTH - 0.3), 0, 9); cut(NAVE.concat([[FRONT, -5.2], [FRONT, 7.2]]), 0.2, 9); for (const a of AISLES) cut(a, 0.2, 9);
  cut(rect(FRONT - 2.4, FRONT, NORTH, SOUTH), 1.2, (_u, v) => (v > 5.8 ? 28.8 : 22.5)); cut(block, 2.6, (u, v) => (v > 15 ? (u < -5 ? 29 : 24) : 23)); cut(block, 4, 40);
  cut(NAVE, 3.4, (u) => (u > 45.2 ? 9.6 : 27)); cut(AISLES[0], 1.7, (u) => (u > 41.5 ? 10.4 : u > 30 ? 28.6 : 23)); cut(AISLES[1], 2.6, 12);

  // Heights to stand on.
  const nave = (u: number, v: number) => { const over_ = RIDGE - (Math.max(Math.abs(v - MID), u > 44.6 ? Math.hypot(u - 44.6, v - MID) : 0) * (RIDGE - EAVES)) / 6.8; return Math.max(EAVES, over_); };
  for (const path of AISLES) over(TYN, path, 0.4, 1, (x, z, _u, v) => { const t = v > 0 ? (v - 7.2) / 9 : (-5.2 - v) / 9.5; out.stand(x, z, LEAN.top + (LEAN.low - LEAN.top) * Math.max(0, Math.min(1, t))); });
  over(TYN, NAVE, 0.4, 1, (x, z, u, v) => out.stand(x, z, nave(u, v)));
  over(TYN, grow(block, 0.6), 0, 1, (x, z, u, v) => {
    const t = TOWERS.find((q) => u > q.u0 - 1 && u < q.u1 + 1 && v > q.v0 - 1 && v < q.v1 + 1);
    if (!t) return out.stand(x, z, u < -4.2 ? Math.max(DECK, u > -5.2 ? slope(v) : 0) : nave(u, v));
    if (t.corners.some(([a, b]) => Math.hypot(a - u, b - v) < 0.9)) return out.stand(x, z, 63);
    const [a, b] = t.mid, d = Math.max(Math.abs(u - a) / t.half[0], Math.abs(v - b) / t.half[1]);
    out.stand(x, z, d < 1 ? 63 + (1 - d) * (t.tip - 63) : u < t.u0 - 0.05 || u > t.u1 + 0.05 || v < t.v0 - 0.05 || v > t.v1 + 0.05 ? t.rail : 58.8);
  });
};
