/**
 * Old Town Bridge Tower at the east end of Charles Bridge. Outline, heights and rhythm of the openings are measured in the
 * photographed mesh; what is assumed is said in SOURCES-landmarks.md. Frame: u runs along the bridge to the east, v to the south.
 */
import type { Build, Vec3 } from './types.ts';
import { Mason, agedPatch, arch, away, cutRect, grow, inset, ngon, on, over, photograph, place, rect, side, square, stonePatch, toWorld, type Hole, type Look, type P2, type Painter, type Plane, type RGB } from './masonry.ts';

export const TOWER = { at: [-10, 37] as P2, angle: (15.6 * Math.PI) / 180 };
/** The town side is far lighter in the photo than the three others, even without its sun. */
const STONE: RGB = [54, 51, 47], TOWN: RGB = [112, 106, 96], CARVED: RGB = [124, 117, 105], SLATE: RGB = [47, 56, 69], LEAD: RGB = [84, 90, 96], IRON: RGB = [44, 44, 46], GOLD: RGB = [150, 112, 50], DARK: RGB = [20, 19, 18];
/** Middle of the passage and half its width inside; floor, start and point of the arch. */
const PASS = { v: -0.1, half: 3.45, spring: 14.6, outer: 4.05, rise: 5.45 };
/** Floors of the three stages. Each stands back a little: the measured body narrows by 0.2 to 0.3 m on its way up. */
const STAGE = [21.7, 30, 35.6], GALLERY = 37.4, PARAPET = 38.15, TOP = 39.3;
const BODY = [rect(-5.55, 5.45, -5.82, 5.5), rect(-5.45, 5.35, -5.76, 5.48), rect(-5.35, 5.18, -5.62, 5.42)];
const BAY = 1.17;
/** Paving in the passage, measured every few metres: [u, height]. Its ends lie a little lower, under the paving of the neighbours. */
const FLOOR: P2[] = [[-6.2, 11.2], [-5.8, 11.22], [-3, 11.1], [0, 11.02], [2, 10.92], [4, 10.66], [5.7, 10.6], [6.1, 10.54]];
const TURRET = rect(-1.8, 2.12, 5.3, 8.72);
const floorAt = (u: number) => { let y = FLOOR[0][1]; for (let i = 1; i < FLOOR.length; i++) if (u >= FLOOR[i - 1][0]) y = FLOOR[i - 1][1] + ((FLOOR[i][1] - FLOOR[i - 1][1]) * Math.min(1, (u - FLOOR[i - 1][0]) / (FLOOR[i][0] - FLOOR[i - 1][0]))); return y; };

export const build: Build = async (site, out) => {
  if (!site.wanted(...TOWER.at)) return;
  // Every side: courses of stone darkened by rain and soot, with the larger light and dark places of the photo underneath.
  const age = { ledges: [14, STAGE[0], STAGE[1], 35, 36.7, TOP], blocks: 0.2, dirt: 0.6, rain: 0.75, course: 0.36 };
  const look = async (face: 'W' | 'E' | 'N' | 'S', at: number, a0: number, a1: number) => { const s = await photograph(site.photo, TOWER, side(face, at), a0, a1, 9, 40.5, 0.1, 5, 1.6); return { patch: stonePatch(s, face === 'E' ? TOWN : STONE, { age: { ...age, seed: face.charCodeAt(0) }, soft: 0.3, flat: 5, keep: 0.55, low: 0.45, high: 1.45, hide: (a, _y, d) => d < (Math.abs(a) > 5.8 ? -5 : -2) }), uv: place(s) }; };
  const sides = { W: await look('W', -5.5, -6.5, 9), E: await look('E', 5.4, -9, 6.5), N: await look('N', -5.8, -6.5, 6.5), S: await look('S', 5.5, -6.5, 6.5), turret: await look('S', TURRET[0][1], -2.4, 2.8) };
  const slates = agedPatch(-9, 9, 36, 56, 0.08, SLATE, { ledges: [], blocks: 0.16, dirt: 0, rain: 0.5, course: 0.26, seed: 7 });
  const paint: Painter = (kind, p, n) => {
    if (kind === 'slate') return slates.along(n);
    if (kind === 'metal') return { tint: LEAD };
    if (kind === 'cobble') return { tint: [116, 110, 102] };
    return Math.abs(n[0]) >= Math.abs(n[2]) ? (n[0] > 0 ? sides.E : sides.W) : n[2] > 0 ? (p[2] > 6.5 ? sides.turret : sides.S) : sides.N;
  };
  const m = new Mason(out, TOWER, paint), stone: Look = { kind: 'darkstone' }, pale: Look = { kind: 'sandstone', tint: CARVED }, dark: Look = { kind: 'darkstone', tint: DARK, open: 90 }, slate: Look = { kind: 'slate' }, lead: Look = { kind: 'metal' }, gold: Look = { kind: 'metal', tint: GOLD };

  // Stage 1 with the gate. The arch steps back in several orders towards the bridge and more towards the town.
  const [low, mid, high] = BODY, W1 = side('W', low[0][0]), E1 = side('E', low[1][0]), N1 = side('N', low[2][1]), S1 = side('S', low[0][1]);
  const gate = (c: number, y: number): Hole => arch(c, PASS.outer, y, PASS.spring, PASS.rise, 9), west = gate(PASS.v, floorAt(-5.8) - 0.3), east = gate(-PASS.v, floorAt(5.7) - 0.3), foot = 8.6;
  // Below the paving the wall goes on into the ground beside the gate.
  for (const [p, a0, a1, hole] of [[W1, low[3][1], low[0][1], west], [E1, -low[0][1], -low[3][1], east]] as [Plane, number, number, Hole][]) {
    m.wall(p, a0, a1, foot, STAGE[0], [{ ring: hole.ring, low: hole.low }], { ...stone, open: (q) => (q[1] < 13 ? 150 + (q[1] - 9) * 26 : 255) }, [], [13, 17]);
  }
  m.wall(N1, -low[1][0], -low[0][0], foot, STAGE[0], [], stone, [], [13]);
  m.wall(S1, low[0][0], low[1][0], 4, STAGE[0], [], { ...stone, open: 235 }, [], [13]);
  const inW = m.splay(W1, west, [[0.3, 0.2], [0.3, 0.2], [0.35, 0.2]], stone, 0, 150, 0), inE = m.splay(E1, east, [[0.28, 0.15], [0.28, 0.15], [0.28, 0.15], [0.3, 0.15]], stone, 0, 150, 0);
  // Rounded moulding around the gate, springing from the wall.
  for (const [p, h, w] of [[W1, west, 0.2], [E1, east, 0.32]] as [Plane, Hole, number][]) m.bar(p, inset(h, -w * 0.55, 0).ring.slice(1).concat([inset(h, -w * 0.55, 0).ring[0]]), w, 0, 0.17, stone);

  // Vault of the passage: the pointed barrel and, on it, ribs crossing each other.
  const uW = low[0][0] - inW.d, uE = low[1][0] + inE.d, ring = inW.hole.ring, vault = ring.slice(1).concat([ring[0]]), parts = 8, shade = (p: Vec3) => { const t = Math.min(p[0] - uW, uE - p[0]) / (uE - uW); return 150 - 85 * Math.min(1, t * 2.4); };
  for (let k = 0; k < parts; k++) { const a = uW + ((uE - uW) * k) / parts, b = uW + ((uE - uW) * (k + 1)) / parts, y = (v: P2, u: number) => (v[1] < 12 ? floorAt(u) - 0.05 : v[1]); m.rings(vault.map((q): Vec3 => [a, y(q, a), q[0]]), vault.map((q): Vec3 => [b, y(q, b), q[0]]), { ...stone, open: shade }, false); }
  const bow = ring.slice(2), onVault = (s: number, u: number): [Vec3, Vec3] => { const t = Math.max(0, Math.min(bow.length - 1.001, s * (bow.length - 1))), i = Math.floor(t), f = t - i, a = bow[i], b = bow[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [[u, a[1] + (b[1] - a[1]) * f, a[0] + (b[0] - a[0]) * f], [0, (b[0] - a[0]) / l, -(b[1] - a[1]) / l]]; };
  const rib = (from: [number, number], to: [number, number], width: number, thick: number) => { const n = 10, pts = Array.from({ length: n + 1 }, (_, i) => onVault(from[0] + ((to[0] - from[0]) * i) / n, uW + (uE - uW) * (from[1] + ((to[1] - from[1]) * i) / n))); m.rib(pts.map((p) => p[0]), pts.map((p) => p[1]), width, thick, { ...pale, tint: [62, 57, 50], open: shade }); };
  for (const u of [0.02, 0.5, 0.98]) rib([0, u], [1, u], 0.3, 0.22);
  for (const [a, b] of [[0.02, 0.5], [0.5, 0.98]]) { const c = (a + b) / 2; for (const [p, q] of [[a, b], [b, a]]) rib([0, p], [1, q], 0.2, 0.16); for (const [p, q] of [[a, c], [b, c]]) { rib([0.25, c], [0.5, p], 0.16, 0.13); rib([0.75, q], [0.5, p], 0.16, 0.13); } }
  rib([0.5, 0.02], [0.5, 0.98], 0.18, 0.15);
  for (const [a, b, u0, u1] of FLOOR.slice(1).map((q, i) => [FLOOR[i], q, FLOOR[i][0], q[0]] as [P2, P2, number, number])) { const inside = (u: number) => (Math.abs(u) < 4.2 ? 95 : 170), l = -PASS.outer, r = PASS.outer + 2 * PASS.v; m.face([[u0, a[1], r], [u1, b[1], r], [u1, b[1], l - 0.05], [u0, a[1], l - 0.05]], { kind: 'cobble', open: (p) => inside(p[0]) }); }

  // Ten coats of arms above the gate on the town side: blank shields.
  for (let i = 0; i < 10; i++) { const c = 0.15 + (i - 4.5) * 0.98, a0 = c - 0.33, a1 = c + 0.33, r: P2[] = [[c, 20.58], [a1, 20.95], [a1, 21.45], [a0, 21.45], [a0, 20.95]]; m.rings(r.map((p) => on(E1, p[0], p[1], 0)), r.map((p) => on(E1, p[0], p[1], 0.14)), { ...pale, open: 200 }); m.face(r.map((p) => on(E1, p[0], p[1], 0.14)), pale); }

  // Stage 2. Towards the town a gable of ribs with niches; the other sides are plain, as the photo shows them.
  const W2 = side('W', mid[0][0]), E2 = side('E', mid[1][0]), N2 = side('N', mid[2][1]), S2 = side('S', mid[0][1]), y1 = STAGE[0], y2 = STAGE[1], c = 0.25;
  const niches: [number, number, number][] = [[c - 2.05, 22.75, 0.4], [c - 1, 23, 0.42], [c, 23.6, 0.42], [c + 1, 23, 0.42], [c + 2.05, 22.75, 0.4]], holes = niches.map(([a, y, w]) => arch(a, w, y, y + 2.15, 0.6, 3)), slits = [-3.15, 3.6].map((a) => square(a, 0.27, 23.7, 24.55));
  m.wall(E2, -mid[0][1], -mid[3][1], y1, y2, [...holes, ...slits], stone);
  m.wall(W2, mid[3][1], mid[0][1], y1, y2, [square(-0.1, 0.95, 23, 25.6)], stone); m.wall(N2, -mid[1][0], -mid[0][0], y1, y2, [square(-1.6, 0.85, 23.4, 25.3), square(2.3, 0.85, 23.4, 25.3)], stone); m.wall(S2, mid[0][0], mid[1][0], y1, y2, [], stone);
  for (const [p, h] of [[W2, square(-0.1, 0.95, 23, 25.6)], [N2, square(-1.6, 0.85, 23.4, 25.3)], [N2, square(2.3, 0.85, 23.4, 25.3)]] as [Plane, Hole][]) { const s = m.splay(p, h, [[0.12, 0.06]], stone, 0, 190); m.fill(p, s.hole, s.d, { ...stone, open: 200 }); }
  for (const h of slits) { const s = m.splay(E2, h, [[0.35, 0]], stone); m.fill(E2, s.hole, s.d, dark); }
  holes.forEach((h, i) => { const s = m.splay(E2, h, [[0.5, 0]], stone, 0, 120), [a, y] = niches[i]; m.fill(E2, s.hole, s.d, { ...stone, open: 110 }); const q = on(E2, a, 0, -0.1); m.prism(ngon(q[0], q[2], 0.3, 6), y - 0.45, y + 0.05, pale); m.figure(q[0], q[2], y + 0.05, 1.75, { ...pale, open: 200 }); m.bar(E2, inset(h, -0.07, 0).ring.slice(2), 0.12, 0, 0.12, pale); });
  const ogee = (s: number): P2[] => [[c + s * 4.75, 22.6], [c + s * 3.6, 24.7], [c + s * 2.5, 26.1], [c + s * 1.4, 27.1], [c + s * 0.6, 27.9], [c, 29.1]];
  for (const s of [-1, 1]) { const path = s > 0 ? ogee(s) : ogee(s).reverse(); m.bar(E2, path, 0.26, 0, 0.24, pale); ogee(s).slice(1, 5).forEach(([a, y]) => { const q = on(E2, a, 0, 0.16); m.loft([[0.05, -0.16], [0.15, 0.02], [0.05, 0.24]].map(([r, t]) => ({ path: ngon(q[0], q[2], r, 4), y: y + 0.2 + t })), pale); }); }

  // Stage 3: blind arcade of eight bays on every side, windows in some of them, figures in two towards the town.
  const y3 = STAGE[2], upper = (face: 'W' | 'E' | 'N' | 'S', at: number, a0: number, a1: number, middle: number, open: number[], figures: number[], use: number[]) => {
    const p = side(face, at), bays = use.map((i) => ({ i, a: middle + (i - 3.5) * BAY })), hs = bays.map((b) => arch(b.a, 0.44, 30.75, 33.55, 0.85, 4));
    m.wall(p, a0, a1, y2, y3, hs, stone);
    bays.forEach(({ i, a }, k) => {
      const s = m.splay(p, hs[k], [[0.14, 0.05], [0.16, 0]], stone, 0, 170);
      if (open.includes(i)) { const h = arch(a, 0.27, 31.2, 32.95, 0.42, 3); m.wall({ ...p, o: on(p, 0, 0, s.d) }, a - 0.39, a + 0.39, s.hole.low, (q) => archTop(s.hole, q), [h], { ...stone, open: 170 }, s.hole.ring.map((q) => q[0])); const back = { ...p, o: on(p, 0, 0, s.d) }, t = m.splay(back, h, [[0.4, 0]], { ...stone, open: 120 }); m.fill(back, t.hole, t.d, dark); }
      else { m.fill(p, s.hole, s.d, { ...stone, open: 165 }); if (figures.includes(i)) { const q = on(p, a, 0, 0.02); m.prism(ngon(q[0], q[2], 0.3, 6), 30.75, 31.2, pale); m.figure(q[0], q[2], 31.2, 1.95, { ...pale, open: 215 }); } else m.bar(p, [[a, 30.8], [a, 33.6]], 0.08, s.d, 0.1, { ...stone, open: 190 }); }
      if (k) m.bar(p, [[a - BAY / 2, 30.4], [a - BAY / 2, 34.9]], 0.16, 0, 0.13, stone);
    });
  };
  const all = [0, 1, 2, 3, 4, 5, 6, 7];
  upper('E', high[1][0], -high[0][1], -high[3][1], 0.2, [1, 2, 5, 6], [3, 4], all); upper('W', high[0][0], high[3][1], high[0][1], -0.1, [1, 2, 5, 6], [], all);
  upper('N', high[2][1], -high[1][0], -high[0][0], 0.15, [2, 5], [], all); upper('S', high[0][1], high[0][0], high[1][0], -0.1, [6], [], [0, 1, 6, 7]);

  // String courses hide the small steps between the stages.
  const step = (a: P2[], y: number) => m.moulding(a, [[0, y - 0.25], [0.12, y - 0.12], [0.24, y], [0.24, y + 0.08], [-0.12, y + 0.3], [-0.25, y + 0.32]], stone);
  step(low, y1); step(mid, y2); m.course(high, 34.95, 0.1, 0.2, stone);
  // The gallery leans out on a cornice with corbels.
  const rail = rect(-5.8, 5.62, -6.02, 5.82);
  m.moulding(high, [[0, y3 - 0.05], [0.12, y3 + 0.1], [0.16, y3 + 0.5], [0.42, y3 + 0.95], [0.42, y3 + 1.1]], stone); m.loft([{ path: rail, y: y3 + 1.05 }, { path: rail, y: PARAPET }], stone, false); m.course(rail, y3 + 1.1, 0.08, 0.18, stone);
  for (const [p, a0, a1] of [[side('W', high[0][0]), -5.1, 4.9], [side('E', high[1][0]), -4.9, 5.1], [side('N', high[2][1]), -4.6, 4.8], [side('S', high[0][1]), -4.8, 4.6]] as [Plane, number, number][]) for (let i = 0, n = 15; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n, q = [on(p, a - 0.13, 0, 0), on(p, a + 0.13, 0, 0), on(p, a + 0.13, 0, -0.1), on(p, a - 0.13, 0, -0.1)].map((t): P2 => [t[0], t[2]]), far = [on(p, a - 0.13, 0, 0.36), on(p, a + 0.13, 0, 0.36), on(p, a + 0.13, 0, -0.1), on(p, a - 0.13, 0, -0.1)].map((t): P2 => [t[0], t[2]]); m.loft([{ path: q, y: y3 + 0.3 }, { path: far, y: y3 + 0.7 }, { path: far, y: y3 + 0.98 }], { ...stone, open: 170 }, false); }
  const inner = grow(rail, -0.45); m.rings(up(rail, PARAPET), up(inner, PARAPET), stone); m.rings(up(inner, PARAPET), up(inner, GALLERY), { ...stone, open: 150 }); m.face(up(inner, GALLERY), { ...lead, open: 150 });
  m.battlement(rail, PARAPET, { merlon: 1.15, gap: 1.1, high: TOP - PARAPET, thick: 0.45 }, stone, (u, v) => (v > 5 && u > -2.1 && u < 2.4));

  // Corner turrets, joined to the main roof by low saddle roofs as the mesh shows.
  const corners: P2[] = [[-5.4, 5.45], [5.2, 5.45], [5.2, -5.65], [-5.4, -5.65]];
  for (const [u, v] of corners) { m.turret(u, v, 0.8, { foot: 34.7, shaft: 36.4, eaves: 39.75, tip: 43.4, top: 44.5 }, stone, slate, gold); m.saddle([u * 0.9, v * 0.9], [u * 0.5, v * 0.55], 0.52, 39.35, 40.06, slate); }

  // Main roof: steep hip with cut corners and a short ridge from north to south.
  const roof = [{ path: cutRect(-0.15, -0.2, 4.1, 4.35, 1.5), y: GALLERY }, { path: cutRect(-0.15, -0.2, 3.95, 4.3, 1.5), y: 38.1 }, { path: cutRect(-0.12, -0.15, 3.05, 3.72, 1.25), y: 40 }, { path: cutRect(-0.1, -0.1, 2.12, 3.22, 0.9), y: 44 }, { path: cutRect(-0.1, -0.08, 1.18, 2.55, 0.5), y: 48 }, { path: cutRect(-0.1, -0.05, 0.18, 1.85, 0.08), y: 52 }];
  m.loft(roof, slate);
  for (let i = 0; i < 8; i++) { const pts = roof.slice(1).map(({ path, y }): Vec3 => [path[i][0], y, path[i][1]]), n = pts.map((p): Vec3 => { const x = p[0] + 0.1, z = p[2] + 0.1, l = Math.hypot(x, z) || 1; return [(x / l) * 0.97, 0.24, (z / l) * 0.97]; }); m.rib(pts, n, 0.16, 0.05, lead); }
  m.rib([[-0.1, 52, 1.8], [-0.1, 52, -1.9]], [[0, 1, 0], [0, 1, 0]], 0.34, 0.12, lead);
  for (const s of [1, -1]) { const p = side(s > 0 ? 'E' : 'W', s > 0 ? 1.3 : -1.5), a = s > 0 ? -0.2 : 0.2; const h = square(a, 0.3, 47.1, 47.8); m.rings(h.ring.map((q) => on(p, q[0], q[1], -0.7)), h.ring.map((q) => on(p, q[0], q[1], 0.12)), lead); m.fill(p, h, 0.12, { ...dark, open: 160 }); }
  for (const v of [1.4, -1.6]) { m.finial(-0.1, v, 52.1, 3.1, 0.2, gold); m.face([[-0.1, 53.9, v], [-0.1, 53.9, v + 0.75], [-0.1, 54.3, v + 0.75], [-0.1, 54.3, v]], { kind: 'metal', tint: IRON }); m.face([[-0.1, 53.9, v + 0.75], [-0.1, 53.9, v], [-0.1, 54.3, v], [-0.1, 54.3, v + 0.75]], { kind: 'metal', tint: IRON }); }

  // Stair turret on the south side, on the pier.
  const shaft = 37.15, T = side('S', TURRET[0][1]);
  m.wall(T, TURRET[0][0], TURRET[1][0], 4, shaft, [18, 24.5, 31].map((y) => square(0.15, 0.14, y, y + 1.1)), stone); for (const y of [18, 24.5, 31]) { const s = m.splay(T, square(0.15, 0.14, y, y + 1.1), [[0.35, 0]], stone); m.fill(T, s.hole, s.d, dark); }
  m.wall(side('W', TURRET[0][0]), TURRET[3][1], TURRET[0][1], 4, shaft, [], stone); m.wall(side('E', TURRET[1][0]), -TURRET[0][1], -TURRET[3][1], 4, shaft, [], stone);
  const three = [TURRET[3], TURRET[0], TURRET[1], TURRET[2]]; for (const y of [14.05, 21.6, 31.6]) m.course(three, y, 0.13, 0.28, stone, false);
  m.course(three, shaft - 0.15, 0.2, 0.35, stone, false);
  const eight = cutRect(0.18, 6.85, 1.78, 1.72, 0.55); m.loft([{ path: TURRET, y: shaft }, { path: TURRET, y: shaft + 0.16 }], stone); m.loft([{ path: eight, y: shaft + 0.1 }, { path: eight, y: 39.7 }], stone, false); m.course(eight, 39.5, 0.14, 0.25, stone); m.cone(eight, 39.75, [0.15, 46.7, 6.85], slate, 0.15); m.finial(0.15, 6.85, 46.6, 1.8, 0.15, gold);
  m.saddle([0.1, 5.9], [0.1, 2.7], 1.3, 39.6, 41.55, slate); for (const s of [-1, 1]) { const p = side(s > 0 ? 'E' : 'W', 0.1 + s * 1.15); m.wall(p, s > 0 ? -6 : 3, s > 0 ? -3 : 6, GALLERY, 39.7, [], stone); }
  // Small box standing out of the south wall next to it.
  const box = rect(2.45, 3.95, 5.4, 6.2); m.loft([{ path: rect(2.7, 3.7, 5.4, 5.55), y: 21.95 }, { path: box, y: 22.5 }, { path: box, y: 24.6 }], pale, false); m.face([[2.35, 24.55, 6.3], [4.05, 24.55, 6.3], [4.05, 25.1, 5.4], [2.35, 25.1, 5.4]], slate);
  m.finish();

  // The photo gives way: inside all of it, around it above the roadway and the parapets, and further out where only crumbs are.
  const whole: [P2[], number, number][] = [[BODY[0], 10.2, 0.1], [rect(-5.55, 5.45, -5, 5), 11.5, 1], [rect(-5.55, 5.45, -5.82, 0), 10.9, 0.8], [rect(-5.4, 5.3, 4, 5.5), 8.5, 0.5], [TURRET, 6.5, 0.6]];
  for (const [path, y, reach] of whole) over(TOWER, path, reach, 0.5, (x, z) => out.cut(x, z, y, 58));
  for (const path of [BODY[0], TURRET]) { over(TOWER, path, 1.7, 0.5, (x, z) => out.cut(x, z, 12.75, 58)); over(TOWER, path, 3, 0.5, (x, z) => out.cut(x, z, 27, 58)); }
  over(TOWER, rect(-5.8, 5.7, PASS.v - PASS.half, PASS.v + PASS.half), 0, 0.5, (x, z) => out.cut(x, z, 9.8, 58));

  // Heights are those of the top everywhere; the gate lets the pigeon pass below the arch, see src/city/near/gates.ts.
  const [gx, gz] = toWorld(TOWER, -0.05, PASS.v), point = PASS.spring + PASS.rise;
  out.gate({ x: gx, z: gz, angle: TOWER.angle, length: 11.9, top: point + 0.45, bottom: point });
  over(TOWER, BODY[0], 0.45, 1, (x, z, u, v) => {
    const a = Math.abs(u + 0.1), b = Math.abs(v + 0.1); out.stand(x, z, a > 4.6 && b > 4.6 ? 40.5 : a > 4.95 || b > 5.05 ? TOP : GALLERY);
  });
  over(TOWER, rect(TURRET[0][0], TURRET[1][0], 5.9, TURRET[0][1]), 0.3, 1, (x, z, u, v) => out.stand(x, z, 40 + Math.max(0, 1 - away([[0.05, 6.8], [0.25, 6.8], [0.25, 6.9]], u, v) / 1.8) * 5));
};

const up = (path: P2[], y: number) => path.map(([u, v]): Vec3 => [u, y, v]);
const grow2 = (p: P2[], d: number): P2[] => [[p[0][0] - d, p[0][1] + d], [p[1][0] + d, p[1][1] + d], [p[2][0] + d, p[2][1] - d], [p[3][0] - d, p[3][1] - d]];
/** Height of an arched opening at a place across it. */
function archTop({ ring }: Hole, a: number): number { let y = ring[2][1]; for (let i = 2; i < ring.length - 1; i++) { const p = ring[i], q = ring[i + 1]; if ((a - p[0]) * (a - q[0]) <= 1e-9 && Math.abs(p[0] - q[0]) > 1e-6) y = Math.max(y, p[1] + ((q[1] - p[1]) * (a - p[0])) / (q[0] - p[0])); } return y; }
