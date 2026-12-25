/**
 * Clean houses: walls and roofs in the planes of the simple city model, painted with plain colour taken straight on from the photo.
 * Windows, arcades, shop fronts, awnings, cornices and gables are real shapes. Runs once for all sides; nothing depends on a camera.
 */
import type { Kind } from '../../src/city/near/format.ts';
import { buildChurchWall, churchWall } from './church-wall.ts';
import { buildKnownFront, knownFront } from './known-front.ts';
import { SHOPGLASS, SHOPLIGHT, buildFront } from './kit.ts';
import { Mason, chance, plane } from './masonry.ts';
import { encode, evenOut, fillHoles, gainAt, linear, luma, plain, type Evened } from './colour.ts';
import { at, planFaces, type Face, type Plan } from './plan.ts';
import { buildRoof } from './roofs.ts';
import { Mesh, archLine, fillWall, lineAt, reveal, simplify, straight, type Hole, type Line } from './solid.ts';
import { PLACES } from './site.ts';
import type { Build, Out, Shot, Site, Vec3 } from './types.ts';
import { allWindows, grow, readGrid, wallLight, type Picture, type Window } from './windows.ts';

/** Metres per dot of the painted wall and of the picture used for measuring; longest piece of wall in one surface. */
const PAINT = 0.035, MEASURE = 0.09, PART = 22;
/** How far behind and in front of the wall the photo still belongs to it. */
const BEHIND = 0.9, BEFORE = 0.6;
/** Gables and balustrades reach at most this far above the model. */
const ABOVE = 5;
const THICK = 0.35;

/**
 * Domes and churches the simple model gets wrong: boxes around them, x0, z0, x1, z1. They stay photographed, roofs and towers and all;
 * only a broad low wall is rebuilt, and only where photo and model agree well.
 */
const LANDMARKS: [number, number, number, number][] = [[23, -15, 56, 25] /* St Francis */, [58, -28, 127, 47] /* St Salvator */, [416, -187, 462, -138] /* St Nicholas, Old Town */];
export const landmark = (x: number, z: number) => LANDMARKS.some((b) => x > b[0] && z > b[1] && x < b[2] && z < b[3]);

/** Churches and the Clementinum keep no shops: what hides their foot is cleared away and nothing put in its place. */
const quiet = (x: number, z: number) => landmark(x, z) || (x > 40 && x < 236 && z > -60 && z < 43) || (x > 40 && x < 150 && z >= 43 && z < 53.5);

export const build: Build = async (site, out) => {
  // The narrow street has a builder of its own, which calls this one for single walls and says so by claiming the rest.
  const boxes = Object.entries(PLACES).filter(([name, { box }]) => name !== 'karlova' || site.claimed((box[0] + box[2]) / 2, (box[1] + box[3]) / 2) === 'street').map(([, p]) => p), count = { walls: 0, wallsLeft: 0, roofs: 0, roofsLeft: 0, windows: 0, arcades: 0, shops: 0, kits: 0, awnings: 0, churches: 0 };
  for (const place of boxes) {
    const [x, z] = [(place.box[0] + place.box[2]) / 2, (place.box[1] + place.box[3]) / 2];
    // A place takes part when this run wants its middle; places never overlap.
    if (!site.wanted(x, z)) continue;
    const plan = planFaces(site.buildings, place.box, site.heights, (a, b) => place.edge(a, b) < 0 && !site.claimed(a, b));
    const gables = new Set<string>();
    // Walls first: roofs have to know where gables rise above them.
    for (const f of [...plan.faces].sort((a, b) => +(a.kind === 'roof') - +(b.kind === 'roof'))) {
      // Pinnacles and ledges that hang over the edge of a claimed building belong to it.
      if (f.area < 25) { const [px, , pz] = at(f, (f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2); if ([[1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]].some(([i, j]) => site.claimed(px + i, pz + j))) continue; }
      const middle = at(f, (f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2, f.kind === 'wall' ? -0.5 : 0), church = landmark(middle[0], middle[2]);
      const known = churchWall(f); if (known) { count.walls++; count.windows += buildChurchWall(site, out, f, known); continue; }
      const read = knownFront(f); if (read) { const made = buildKnownFront(site, out, f, read); count.walls++; count.windows += made.windows; count.shops += made.shops; continue; }
      if (church && (f.kind === 'roof' || f.u1 - f.u0 < 6 || f.v1 - site.heights.ground(middle[0], middle[2]) > 18)) { count.churches++; continue; }
      if (f.kind === 'roof') { if (await buildRoof(site, out, f, plan.roofs, gables)) count.roofs++; else count.roofsLeft++; continue; }
      const made = await buildWall(site, out, f, plan, church ? 0.6 : 0.24, gables, quiet(middle[0], middle[2]));
      if (!made) { count.wallsLeft++; continue; }
      count.walls++; count.windows += made.windows; count.arcades += made.arcades; count.shops += made.shops; count.kits += made.kits; count.awnings += made.awnings;
    }
  }
  console.log(`facades: ${Object.entries(count).map(([k, v]) => `${k} ${v}`).join(', ')}`);
};

/** What the photo shows of a wall, rows from the bottom up. */
interface View extends Picture { rgb: Uint8Array; depth: Float32Array }
function upright(s: Shot, texel: number): View {
  const n = s.w * s.h, v: View = { w: s.w, h: s.h, texel, light: new Float32Array(n), known: new Uint8Array(n), rgb: new Uint8Array(n * 3), depth: new Float32Array(n) };
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const from = (s.h - 1 - y) * s.w + x, to = y * s.w + x; v.known[to] = s.known[from]; v.depth[to] = s.depth[from];
    for (let k = 0; k < 3; k++) v.rgb[to * 3 + k] = s.rgb[from * 3 + k];
    v.light[to] = (s.rgb[from * 3] * 0.25 + s.rgb[from * 3 + 1] * 0.6 + s.rgb[from * 3 + 2] * 0.15) / 255;
  }
  return v;
}
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };

interface Door { u0: number; u1: number; spring: number; top: number; arcade: boolean; /** Only its upper part is seen. */ partly?: boolean }
interface Awning { u0: number; u1: number; high: number; low: number; out: number; colour: Vec3 }

async function buildWall(site: Site, out: Out, f: Face, plan: Plan, least: number, gables: Set<string>, sacred: boolean) {
  const { heights } = site, model = f.v1, wide = f.u1 - f.u0, v0 = f.v0, tall = f.v1 - v0 + (f.v1 - v0 > 3 && wide > 1.2 ? ABOVE : 0.3), origin = at(f, f.u0, v0), base = { origin, right: f.right, up: f.up, n: f.n, width: wide, height: tall };
  const texel = Math.max(MEASURE, wide / 1400), all = upright(await site.photo.look({ ...base, texel, behind: 6, before: 4 }), texel), { w, h } = all, su = wide / w, sv = tall / h, n = w * h;
  const near: number[] = []; for (let i = 0; i < n; i++) if (all.known[i] && Math.abs(all.depth[i]) < 0.95) near.push(all.depth[i]);
  const off = near.length > 20 ? Math.max(-0.6, Math.min(0.6, median(near))) : 0, view = upright(await site.photo.look({ ...base, texel, behind: BEHIND - off, before: BEFORE + off }), texel);

  // 1. Which part is wall, according to the model, and does the photo agree?
  const solid = inside(f, v0, su, sv, w, h), ground = Float32Array.from({ length: w }, (_, x) => { const p = at(f, f.u0 + (x + 0.5) * su, 0, 0.6); return heights.ground(p[0], p[2]) - v0; });
  let part = 0, shown = 0, behind = 0;
  for (let i = 0; i < n; i++) if (solid[i]) { part++; shown += view.known[i]; if (all.known[i] && all.depth[i] > 1.2) behind++; }
  if (!part || shown / part < least || behind > part * 0.45) return null;
  const onGround = median(Array.from(ground)) > -0.6 && f.v1 - v0 > 2.6;

  // 2. Awnings first: what they hide is not wall.
  const awnings = onGround && !sacred ? alike(findAwnings(all, ground, su, sv, off, f.n)) : [], hidden = new Uint8Array(n);
  for (const a of awnings) for (let x = Math.max(0, Math.floor(a.u0 / su)); x < Math.min(w, a.u1 / su); x++) for (let y = 0; y < Math.min(h, (a.high + 0.15) / sv); y++) hidden[y * w + x] = 1;
  const whole = Uint8Array.from(view.known);
  for (let i = 0; i < n; i++) if (hidden[i]) view.known[i] = 0;
  let grid = wallLight(view);
  // Parasols and vans in the sun in front of a shaded wall.
  if (onGround && f.v1 - v0 > 7) { for (let y = 0; y < Math.min(h, 5 / sv); y++) for (let x = 0; x < w; x++) if (view.light[y * w + x] > grid.usual * 1.45) view.known[y * w + x] = 0; grid = wallLight(view); }

  // Rims of large holes show scraps of whatever stood there.
  const sure = new Uint8Array(n); if (texel < 0.15 && wide > 1.8) for (const o of allWindows({ ...view, known: whole }, grid)) for (let y = Math.max(0, Math.floor((o.v0 - 0.2) / sv)); y < Math.min(h, (o.v1 + 0.2) / sv); y++) for (let x = Math.max(0, Math.floor((o.u0 - 0.2) / su)); x < Math.min(w, (o.u1 + 0.2) / su); x++) if (whole[y * w + x]) sure[y * w + x] = 1;
  widenHoles(view, sure, grid, onGround ? Math.max(...ground) + 3.2 : 0, su, sv);

  // 3. Outline, openings, windows.
  const top = outline(view, all, solid, w, h, su, sv, f.v1 - v0), light = evenOut(view, view.rgb, grid, f.n), doors = onGround ? findDoors(view, all, grid, hidden, ground, su, sv, off) : [];
  const look = () => (f.v1 - v0 > 3 && wide > 1.8 && texel < 0.15 ? allWindows(view, grid) : []).map((o) => ({ ...o, u0: o.u0 - 0.03, u1: o.u1 + 0.03, v0: o.v0 - 0.03, v1: o.v1 + 0.03 })).filter((o) => o.u0 > 0.2 && o.u1 < wide - 0.2 && o.v0 > (onGround ? Math.max(...ground) + 0.35 : 0.3) && [o.u0, (o.u0 + o.u1) / 2, o.u1].every((u) => lineAt(top, u, 1) > o.v1 + 0.25));
  let windows = look();
  const blank = blankFoot(view, ground, w, h, sv), level = onGround ? newFoot(blank, ground, windows, doors, awnings, w) : 0;
  if (level) {
    // Too little is left of the ground floor: it is built anew as a whole, from the openings that can still be made out.
    for (let y = 0; y < Math.min(h, level / sv); y++) hidden.fill(1, y * w, y * w + w);
    // Above it an awning hides nothing any more, and the lowest windows are looked for once more.
    for (let i = Math.ceil(level / sv) * w; i < n; i++) if (hidden[i]) { hidden[i] = 0; view.known[i] = whole[i]; }
    windows = look();
    windows = windows.filter((o) => o.v0 > level + 0.05);
    doors.splice(0, doors.length, ...(sacred ? [] : rebuildDoors(doors, windows, ground, level, su, wide)));
    for (const a of awnings) { const under = doors.filter((d) => d.u0 < a.u1 && d.u1 > a.u0), lift = Math.max(0, ...under.map((d) => d.top + 0.12 - a.high)); if (lift < 0.7) { a.high += lift; a.low += lift; } } // parasols before tall arches stay lower
  }
  const size = (d: Door) => (d.u1 - d.u0) * d.top, fits: Door[] = [];
  for (const d of doors.filter((o) => o.u0 > 0.25 && o.u1 < wide - 0.25 && [o.u0, o.u1].every((u) => lineAt(top, u, 1) > o.top + 0.4)).sort((x, y) => size(y) - size(x))) if (!fits.some((q) => d.u0 < q.u1 + 0.2 && d.u1 > q.u0 - 0.2)) fits.push(d);
  windows = windows.filter((o) => !fits.some((d) => o.u0 < d.u1 + 0.1 && o.u1 > d.u0 - 0.1 && o.v0 < d.top + 0.15)).sort((a, b) => a.u0 - b.u0 || a.v0 - b.v0);
  windows = windows.filter((o, i) => !windows.some((q, j) => j < i && o.u0 < q.u1 + 0.05 && q.u0 < o.u1 + 0.05 && o.v0 < q.v1 + 0.12 && q.v0 < o.v1 + 0.12));

  // 4. Shapes, piece by piece.
  // A new ground floor without arches of its own comes from the kit of the narrow streets: shop rooms, portals, signs. Arches seen in the photo stay.
  const kit = !sacred && level > 0 && wide > 2.4 && f.v1 - v0 > level + 1.5 && !fits.some((d) => d.arcade || d.spring < d.top - 0.15);
  if (kit) shopFloor(out, f, fits.map((d) => (d.u0 + d.u1) / 2), ground, v0, level, light.wall, wide);
  const L = luma(light.wall), kind: Kind = L < 0.075 ? 'darkstone' : L < 0.15 && light.wall[0] > light.wall[2] * 1.45 && windows.length < 3 ? 'sandstone' : 'plaster';
  const glass = new Mesh('glass', false), wood = new Mesh('wood', false), trim = new Mesh(kind, false), dark = new Mesh('plaster', false), shop = new Mesh(SHOPGLASS, false), cloth = new Mesh('cloth'), holes: Hole[] = [];
  const shift = (o: { u0: number; u1: number; v0?: number }) => [o.u0 + f.u0, o.u1 + f.u0] as const, near_ = light.wall.map((v) => v * 0.92) as Vec3;
  for (const o of windows) {
    const [a, b] = shift(o), low = o.v0 + v0, high = o.v1 + v0, hole: Hole = { low, top: o.arch > 0 ? archLine(a, b, high - o.arch, high) : straight(a, b, high) };
    holes.push(hole); reveal(trim, f, hole, 0.2, near_, false, 150); makeWindow(glass, wood, f, hole, high, frameColour(view, o, light, su, sv)); sill(trim, f, a, b, low, near_);
  }
  // Every house gets one house door: the narrowest opening, the one nearest the middle among equals. The rest are shop windows.
  const style = SHOPS[Math.floor(Math.abs(Math.sin(f.d * 12.9898 + f.u0 * 78.233)) * 9973) % SHOPS.length], fronts = fits.filter((d) => !d.arcade), entry = [...fronts].sort((a, b) => Math.round((a.u1 - a.u0 - b.u1 + b.u0) * 2) || Math.abs(a.u0 + a.u1 - wide) - Math.abs(b.u0 + b.u1 - wide))[0];
  if (!kit) for (const d of fits) {
    const [a, b] = shift(d), foot = v0 - 0.1, high = d.top + v0, hole: Hole = { low: foot, top: d.spring < d.top - 0.15 ? archLine(a, b, d.spring + v0, high, 10) : straight(a, b, high) }; holes.push(hole);
    if (d.arcade) makeArcade(trim, dark, shop, f, hole, near_, heights); else { reveal(trim, f, hole, 0.35, near_, false, 140); makeShop(glass, wood, shop, f, hole, high, d === entry ? 'door' : 'window', style, Math.max(ground[Math.min(w - 1, Math.floor(d.u0 / su))], ground[Math.min(w - 1, Math.floor(d.u1 / su))]) + v0); }
  }
  const outlineWorld: Line = top.map((v, i) => (i % 2 ? v + v0 : v + f.u0)), pieces = Math.max(1, Math.ceil(wide / PART)), edges = [f.u0, f.u1];
  for (let i = 1; i < pieces; i++) {
    // Never through a window or door.
    let u = f.u0 + (wide * i) / pieces; for (let k = 0; k < 40 && holes.some((o) => u > o.top[0] - 0.1 && u < o.top[o.top.length - 2] + 0.1); k++) u += (k % 2 ? -1 : 1) * 0.25 * (k + 1);
    edges.push(Math.round(u * 1000) / 1000);
  }
  edges.sort((a, b) => a - b);
  const highest = Math.max(...outlineWorld.filter((_, i) => i % 2)), bands = findCornices(view, solid, windows, fits, off, su, sv, top).filter((c) => !level || c.low > level + 0.3);
  if (level && !kit) bands.push({ low: level - 0.08, high: level + 0.1, out: 0.07, runs: [[0, wide]] });
  for (let i = 1; i < edges.length; i++) {
    const a = edges[i - 1], b = edges[i]; if (b - a < 0.02) continue;
    const dot = Math.max(PAINT, (b - a) / 1000, (highest - v0) / 1000), paint = upright(await site.photo.look({ ...base, origin: at(f, a, v0), width: b - a, height: highest - v0, texel: dot, behind: BEHIND - off, before: BEFORE + off }), dot), patch = paintWall(paint, view, light, hidden, blank, level, onGround ? ground : null, bands, a - f.u0, su, sv), mesh = new Mesh(kind);
    const uv = (u: number, v: number): [number, number] => [(u - a) / (b - a), 1 - (v - v0) / (highest - v0)], white: Vec3 = [1, 1, 1];
    // Little sky reaches the foot of a wall.
    const sky = (v: number) => (onGround ? 150 + 105 * Math.min(1, Math.max(0, (v - v0) / 3)) : 255);
    fillWall(mesh, a, b, kit ? v0 + level : v0, outlineWorld, holes.filter((o) => o.top[0] < b && o.top[o.top.length - 2] > a), (u, v) => mesh.point(at(f, u, v), f.n, white, sky(v), uv(u, v)));
    for (const c of bands) for (const [p, q] of c.runs) {
      const s = Math.max(a, p + f.u0), e = Math.min(b, q + f.u0), l = c.low + v0, t = c.high + v0; if (e - s < 0.3) continue;
      mesh.quad([at(f, s, l, c.out), at(f, e, l, c.out), at(f, e, t, c.out), at(f, s, t, c.out)], f.n, white, 255, [uv(s, l), uv(e, l), uv(e, t), uv(s, t)]);
      mesh.quad([at(f, s, t, c.out), at(f, e, t, c.out), at(f, e, t), at(f, s, t)], f.up, white, 255, [uv(s, t), uv(e, t), uv(e, t), uv(s, t)]);
      mesh.quad([at(f, s, l), at(f, e, l), at(f, e, l, c.out), at(f, s, l, c.out)], f.up.map((k) => -k) as Vec3, white, 120, [uv(s, l), uv(e, l), uv(e, l), uv(s, l)]);
      for (const [u, side] of [[s, -1], [e, 1]]) mesh.quad([at(f, u, l), at(f, u, l, c.out), at(f, u, t, c.out), at(f, u, t)], f.right.map((k) => k * side) as Vec3, white, 220, [uv(u, l), uv(u, l), uv(u, t), uv(u, t)]);
    }
    mesh.hand(out, patch);
  }
  backs(trim, f, outlineWorld, plan, near_);
  if (onGround && wide > 2.5 && !kit) plinth(trim, f, fits, ground, v0, near_.map((v) => v * 0.62) as Vec3, wide);
  const metal = new Mesh('metal');
  for (const a of awnings) makeAwning(cloth, metal, heights, f, { ...a, u0: a.u0 + f.u0, u1: a.u1 + f.u0, high: a.high + v0, low: a.low + v0 });
  for (const m of [glass, wood, trim, dark, shop, cloth, metal]) handParts(m, out);

  // 5. The photo gives way.
  for (let u = -0.2; u <= wide + 0.2; u += 0.3) {
    // The photographed edge of a gable is fatter than the clean one: scraps beside a curve go as high as the curve beside them.
    const edge = (x: number) => lineAt(top, Math.max(0.01, Math.min(wide - 0.01, x)), 1) + v0, t = Math.max(...[-1.4, -0.7, 0, 0.7, 1.4].map((d) => edge(u + d)));
    for (let o = -0.75; o <= (onGround ? 1.95 : 1.05); o += 0.3) { const p = at(f, f.u0 + u, 0, o); out.cut(p[0], p[2], v0 - 0.6, t + 0.9); }
    // People, stalls and what is left of awnings in front of the wall. The ground itself is not ours to take away.
    if (onGround) for (let o = 1.95; o <= 3.3; o += 0.3) { const p = at(f, f.u0 + u, 0, o), g = heights.ground(p[0], p[2]); if (!site.claimed(p[0], p[2])) out.cut(p[0], p[2], g + 0.1, Math.max(g + 4.4, level ? level + v0 + 0.9 : 0)); }
    if (t > model + 0.3) for (let o = -2.6; o <= 0.5; o += 0.4) { const p = at(f, f.u0 + u, 0, o); gables.add(`${Math.floor(p[0])},${Math.floor(p[2])}`); }
    if (t > model + 0.4) for (let o = -2.6; o < -0.75; o += 0.3) { const p = at(f, f.u0 + u, 0, o); out.cut(p[0], p[2], model - 0.8, t + 1.2); }
  }
  for (const a of awnings) for (let u = a.u0 - 0.4; u <= a.u1 + 0.4; u += 0.3) for (let o = 0; o <= a.out + 0.8; o += 0.3) { const p = at(f, f.u0 + u, 0, o); out.cut(p[0], p[2], heights.ground(p[0], p[2]) - 0.6, a.high + v0 + 0.6); }
  for (const d of fits) if (d.arcade) for (let u = d.u0; u <= d.u1; u += 0.3) for (let o = -3.6; o <= 0; o += 0.3) { const p = at(f, f.u0 + u, 0, o); out.cut(p[0], p[2], heights.ground(p[0], p[2]) - 0.6, d.top + v0 + 0.6); }
  return { windows: windows.length, arcades: fits.filter((d) => d.arcade).length, shops: kit ? 0 : fits.filter((d) => !d.arcade).length, kits: kit ? 1 : 0, awnings: awnings.length };
}

/** Which dots lie in the triangles of the face. */
function inside(f: Face, v0: number, su: number, sv: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h), s = f.shape;
  for (let t = 0; t < s.length; t += 6) {
    const ax = (s[t] - f.u0) / su, ay = (s[t + 1] - v0) / sv, bx = (s[t + 2] - f.u0) / su, by = (s[t + 3] - v0) / sv, cx = (s[t + 4] - f.u0) / su, cy = (s[t + 5] - v0) / sv, area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-6) continue;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y < Math.min(h, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x < Math.min(w, Math.max(ax, bx, cx)); x++) {
      const v = ((x + 0.5 - ax) * (cy - ay) - (cx - ax) * (y + 0.5 - ay)) / area, u = ((bx - ax) * (y + 0.5 - ay) - (x + 0.5 - ax) * (by - ay)) / area;
      if (v >= -1e-3 && u >= -1e-3 && v + u <= 1.001) out[y * w + x] = 1;
    }
  }
  return out;
}

/**
 * The upper edge of the wall as a smooth line. Where the photo shows an upright gable above the model it goes up with it; where
 * there is only sky it comes down. Small differences keep the straight edge of the model.
 */
function outline(view: View, all: View, solid: Uint8Array, w: number, h: number, su: number, sv: number, model: number): Line {
  const tops = new Float32Array(w), given = new Float32Array(w), stack: number[] = [], extra = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) { let y = h - 1; while (y > 0 && !solid[y * w + x]) y--; given[x] = y + 1; }
  /** Upright surface in the plane of the wall; a roof that rises behind the eaves leans back as it goes up. */
  const stands = (x: number, y: number) => { const i = y * w + x, k = Math.max(0, y - 6) * w + x; return view.known[i] === 1 && !(view.known[k] && view.depth[k] - view.depth[i] > 0.3); };
  for (let x = 0; x < w; x++) if (given[x] < h && stands(x, given[x])) { extra[given[x] * w + x] = 1; stack.push(given[x] * w + x); }
  while (stack.length) { const i = stack.pop()!, x = i % w, y = (i - x) / w; for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y + 1]]) if (a >= 0 && a < w && b < h && b >= given[a] && !extra[b * w + a] && stands(a, b)) { extra[b * w + a] = 1; stack.push(b * w + a); } }
  for (let x = 0; x < w; x++) {
    let y = given[x]; while (y < h && extra[y * w + x]) y++;
    // Down through sky, at most 7 m and never into what may be a hole in the photo further below.
    if (y === given[x]) while (y > 1 && (given[x] - y) * sv < 7 && !view.known[(y - 1) * w + x] && !all.known[(y - 1) * w + x]) y--;
    tops[x] = y;
  }
  // Spikes and notches narrower than about 50 cm go: rods, single dots, gaps between pieces of photo.
  const R = Math.max(1, Math.round(0.24 / su)), run = (from: Float32Array, pick: (...v: number[]) => number) => Float32Array.from(from, (_, x) => pick(...from.subarray(Math.max(0, x - R), Math.min(w, x + R + 1))));
  const even = run(run(run(run(tops, Math.min), Math.max), Math.max), Math.min), smooth = Float32Array.from(even, (_, x) => median(Array.from(even.subarray(Math.max(0, x - R), Math.min(w, x + R + 1)))));
  const line: Line = [0, 0];
  for (let x = 0; x < w; x++) { const v = Math.abs(smooth[x] - given[x]) * sv < 0.3 ? given[x] : smooth[x]; line.push((x + 0.5) * su, Math.min(v * sv, given[x] >= model / sv - 1 && Math.abs(v - given[x]) < 1 ? model : v * sv)); }
  line[1] = line[3]; line.push(w * su, line[line.length - 1]);
  return simplify(line, 0.11);
}

const CLOTHS: Vec3[] = [[0.17, 0.062, 0.05], [0.07, 0.115, 0.078], [0.33, 0.29, 0.21], [0.15, 0.148, 0.14], [0.2, 0.145, 0.085]];
/** Colour of an awning: that of the photo as long as it says something. Black and grey ones get a quiet colour, and none is darker than worn cloth. */
function clothColour(c: Vec3, seed: number): Vec3 {
  const l = luma(c), rich = (Math.max(...c) - Math.min(...c)) / Math.max(...c, 1e-3), from: Vec3 = l < 0.05 || rich < 0.12 ? CLOTHS[Math.floor(chance(seed, 3, 17) * CLOTHS.length)] : c, m = luma(from), to = Math.max(0.085, Math.min(0.34, m));
  // Half way to grey: sun and rain take the colour out.
  return from.map((v) => Math.max(0.062, ((v * 0.7 + m * 0.3) / m) * to)) as Vec3;
}

/** Cloth in front of the wall, two to five metres above the ground. */
function findAwnings(all: View, ground: Float32Array, su: number, sv: number, off: number, n: Vec3): Awning[] {
  const { w, h } = all, high = new Float32Array(w), far = new Float32Array(w), low = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const from = Math.max(0, Math.floor((ground[x] + 1.9) / sv)), to = Math.min(h, Math.ceil((ground[x] + 5) / sv)); let count = 0, top = 0, most = 0, above = 0;
    for (let y = from; y < Math.min(h, to + 25); y++) { const i = y * w + x; if (!all.known[i] || all.depth[i] - off < 0.65) continue; if (y >= to) { above++; continue; } count++; top = y; most = Math.max(most, all.depth[i] - off); }
    if (count * sv < 0.12 || above > 6) continue; // a tree or a neighbour's wall goes on higher
    let edge = top; for (let y = from; y <= top; y++) if (all.known[y * w + x] && all.depth[y * w + x] - off > most - 0.35) { edge = y; }
    high[x] = (top + 1) * sv; far[x] = most; low[x] = (edge + 1) * sv;
  }
  const out: Awning[] = [], gap = Math.ceil(0.5 / su); let start = -1, last = -1;
  const close = () => {
    if (start < 0) return;
    const xs: number[] = []; for (let x = start; x <= last; x++) if (high[x]) xs.push(x);
    const u0 = start * su, u1 = (last + 1) * su, parts = Math.max(1, Math.round((u1 - u0) / 5));
    if (u1 - u0 > 1.4 && xs.length > (last - start) * 0.6) for (let p = 0; p < parts; p++) {
      const a = u0 + ((u1 - u0) * p) / parts, b = u0 + ((u1 - u0) * (p + 1)) / parts, mine = xs.filter((x) => (x + 0.5) * su > a && (x + 0.5) * su < b); if (mine.length < 4) continue;
      const top = median(mine.map((x) => high[x])), away = Math.min(3.6, median(mine.map((x) => far[x]))), edge = Math.min(top - 0.35, Math.max(top - 1.1, median(mine.map((x) => low[x])))), dots: Vec3[] = [];
      for (const x of mine) for (let y = Math.floor((top - 0.9) / sv); y < top / sv; y += 2) { const i = y * w + x; if (y >= 0 && all.known[i] && all.depth[i] - off > 0.65) dots.push([linear[all.rgb[i * 3]], linear[all.rgb[i * 3 + 1]], linear[all.rgb[i * 3 + 2]]]); }
      if (away < 0.8 || !dots.length) continue;
      dots.sort((p1, p2) => luma(p1) - luma(p2));
      out.push({ u0: a + 0.06, u1: b - 0.06, high: top, low: edge, out: away, colour: clothColour(plain(dots[Math.floor(dots.length * 0.6)], [n[0] * 0.4, 0.9, n[2] * 0.4]), Math.round(a * 13 + n[0] * 997)) });
    }
    start = last = -1;
  };
  for (let x = 0; x < w; x++) { if (high[x]) { if (start >= 0 && Math.abs(high[x] - high[last]) > 0.8) close(); if (start < 0) start = x; last = x; } else if (start >= 0 && x - last > gap) close(); }
  close(); return out;
}

/** Large dark or deep openings that stand on the ground. What an awning hides goes on down the way it starts above. */
function findDoors(view: View, all: View, grid: ReturnType<typeof wallLight>, hidden: Uint8Array, ground: Float32Array, su: number, sv: number, off: number): Door[] {
  const { w, h } = view, H = Math.min(h, Math.ceil((Math.max(...ground) + 8) / sv)), n = w * H; let dark: Uint8Array = new Uint8Array(n); const deep = new Uint8Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (hidden[i]) continue;
    if (all.known[i] && all.depth[i] - off < -BEHIND) deep[i] = 1;
    if (deep[i] || (view.known[i] && view.light[i] < 0.6 * readGrid(grid, (x + 0.5) / w, (y + 0.5) / h))) dark[i] = 1;
  }
  const join = Math.max(1, Math.round(0.14 / su)), thin = Math.max(1, Math.round(0.3 / su)); dark = grow(grow(dark, w, H, join, 1), w, H, join, 0); dark = grow(grow(dark, w, H, thin, 0), w, H, thin, 1);
  const seen = new Uint8Array(n), out: Door[] = [], stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (!dark[s] || seen[s]) continue;
    const tops = new Float32Array(w), lows = new Float32Array(w).fill(1e9); let x0 = w, x1 = 0, y0 = H, size = 0, holes = 0; stack.push(s); seen[s] = 1;
    while (stack.length) { const i = stack.pop()!, x = i % w, y = (i - x) / w; size++; holes += deep[i]; tops[x] = Math.max(tops[x], y + 1); lows[x] = Math.min(lows[x], y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); for (const k of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y ? i - w : -1, y < H - 1 ? i + w : -1]) if (k >= 0 && dark[k] && !seen[k]) { seen[k] = 1; stack.push(k); } }
    // Shadows and gutters that run up the wall join neighbours: columns that reach higher than any opening split the spot.
    const g = ground[(x0 + x1) >> 1], runs: [number, number][] = []; let from = -1;
    for (let x = x0; x <= x1 + 1; x++) { const ok = x <= x1 && tops[x] > 0 && tops[x] * sv < g + 6.2; if (ok && from < 0) from = x; if (!ok && from >= 0) { runs.push([from, x - 1]); from = -1; } }
    for (let [a, b] of runs) {
      const top = Math.max(...tops.subarray(a, b + 1)) * sv;
      while (a < b && tops[a] * sv < g + (top - g) * 0.45) a++; while (b > a && tops[b] * sv < g + (top - g) * 0.45) b--;
      const u0 = a * su, u1 = (b + 1) * su, wide = u1 - u0, low = Math.min(...lows.subarray(a, b + 1)) * sv - g; let under = 0; for (let x = a; x <= b; x++) { const y = lows[x]; if (y <= 1 || hidden[(y - 1) * w + x] || !view.known[(y - 2) * w + x]) under++; }
      // What starts higher up is either an arch behind a parasol or no opening at all.
      const partly = low > 0.9;
      if (wide < 0.9 || wide > 6.5 || top - g < 2.1 || (partly && (low > 3.8 || top - g < 3 || top - g - low < 0.7 || wide < 1.3 || (under < (b - a) * 0.4 && low > 3.1)))) continue;
      const height = (t: number) => tops[Math.round(a + (b - a) * t)] * sv, side = (height(0.06) + height(0.94)) / 2, spring = top - side > 0.3 ? Math.max(g + 0.8, top - Math.min(wide * 0.62, (top - side) * 1.35)) : top;
      out.push({ u0, u1, spring, top, arcade: holes > size * 0.25 && wide > 1.4, partly });
    }
  }
  // Arches of one arcade are alike. Of those seen only in part the middle is right, the rest comes from the widest one.
  const plainOnes = out.map((d) => ({ ...d }));
  for (const d of out) {
    const like = plainOnes.filter((o) => Math.abs(o.top - d.top) < 0.7 && (d.partly || o.partly || Math.abs(o.u1 - o.u0 - d.u1 + d.u0) < 0.9)); if (like.length < 2) continue;
    const curved = like.filter((o) => o.spring < o.top), rise = curved.length * 2 >= like.length ? Math.max(0.5, median(curved.map((o) => o.top - o.spring))) : 0, m = (d.u0 + d.u1) / 2, mids = like.map((o) => (o.u0 + o.u1) / 2).sort((x, y) => x - y), step = Math.min(...mids.slice(1).map((v, i) => v - mids[i]).filter((v) => v > 1.5), 99), r = Math.min(Math.max(...like.map((o) => o.u1 - o.u0)), step * 0.72) / 2;
    d.top = median(like.map((o) => o.top)); d.spring = d.top - rise; d.u0 = m - r; d.u1 = m + r; d.arcade = like.some((o) => o.arcade) || (rise > 0 && r > 1.2 && like.length > 2);
  }
  return out;
}

/** Up to which height the ground floor has to be made anew, or 0 when the photo shows most of it. */
function newFoot(blank: Float32Array, ground: Float32Array, windows: Window[], doors: Door[], awnings: Awning[], w: number): number {
  const gone = blank.map((v, x) => v - ground[x]), bad = Array.from(gone).filter((v) => v > 1.2);
  if (bad.length < w * 0.35) return 0;
  const base = Math.max(...ground), tops = [...doors.map((d) => d.top + 0.35), ...awnings.map((a) => a.high + 0.25)], first = Math.min(Infinity, ...windows.filter((o) => o.v0 - base > 2.7).map((o) => o.v0 - 0.2));
  bad.sort((a, b) => a - b);
  return Math.min(first, base + 5.8, Math.max(base + 3.1, base + bad[Math.floor(bad.length * 0.85)] + 0.15, ...tops));
}

/** Openings of a ground floor made anew: those still seen, repeated in the same step, then one under each column of windows. */
function rebuildDoors(seen: Door[], windows: Window[], ground: Float32Array, level: number, su: number, wide: number): Door[] {
  const g = (u: number) => ground[Math.max(0, Math.min(ground.length - 1, Math.floor(u / su)))], good = seen.filter((d) => d.u1 - d.u0 > 1.4 && d.top - g(d.u0) > 2.3).map((d) => ({ ...d, top: Math.min(d.top, level - 0.25) })), out: Door[] = [], columns: number[] = [];
  for (const m of windows.map((o) => (o.u0 + o.u1) / 2).sort((a, b) => a - b)) if (!columns.length || m - columns[columns.length - 1] > 0.8) columns.push(m);
  const free = (u: number, r: number) => u - r > 0.45 && u + r < wide - 0.45 && out.every((d) => u + r < d.u0 - 0.4 || u - r > d.u1 + 0.4), put = (u: number, r: number, like: Door | null) => {
    if (!free(u, r)) return false;
    const low = g(u), top = like ? like.top : Math.min(level - 0.65, low + 3.1), spring = like ? like.spring < like.top ? Math.min(like.spring, top - 0.4) : top : top; if (top - low < 2.1) return false;
    out.push({ u0: u - r, u1: u + r, spring, top, arcade: like?.arcade ?? false }); return true;
  };
  for (const d of [...good].sort((a, b) => b.u1 - b.u0 - a.u1 + a.u0)) put((d.u0 + d.u1) / 2, (d.u1 - d.u0) / 2, d);
  const like = good.length ? good.reduce((a, b) => (b.u1 - b.u0 > a.u1 - a.u0 ? b : a)) : null, mids = out.map((d) => (d.u0 + d.u1) / 2).sort((a, b) => a - b), step = Math.min(Infinity, ...mids.slice(1).map((m, i) => m - mids[i]));
  if (like && step < 9) for (const m of mids) for (const s of [-step, step]) for (let k = 1; k < 9 && put(m + s * k, (like.u1 - like.u0) / 2, like); k++);
  // Without anything to repeat, the axes of the windows above give the rhythm.
  const gap = Math.min(4.2, ...columns.slice(1).map((m, i) => m - columns[i])), r = Math.min(like ? (like.u1 - like.u0) / 2 : 1.45, Math.max(0.65, gap * 0.38));
  if (!like && wide < 4.5) return out; // too narrow to guess at
  for (const m of columns) put(m, r, like && like.u1 - like.u0 < gap - 0.5 ? like : null);
  if (!out.length && wide > 3) for (let k = 0, n = Math.floor(wide / 3.6); k < n; k++) put((wide * (k + 0.5)) / n, 1.05, null);
  return out;
}

/** Awnings of one house hang in one line; small gaps close. */
function alike(list: Awning[]): Awning[] {
  const out: Awning[] = [];
  for (const a of [...list].sort((x, y) => x.u0 - y.u0)) {
    const like = list.filter((o) => Math.abs(o.high - a.high) < 0.9), high = median(like.map((o) => o.high)), away_ = median(like.map((o) => o.out)), low = Math.max(high - 1.2, Math.min(high - 0.4, high - away_ * 0.27, median(like.map((o) => o.low)))), away = away_, last = out[out.length - 1];
    if (last && a.u0 - last.u1 < 1 && last.high === high && a.u1 - last.u0 < 6) { last.u1 = a.u1; continue; }
    out.push({ ...a, high, low, out: away });
  }
  return out.filter((a) => a.u1 - a.u0 > 1.6);
}

/** Large holes in the photo of a wall grow a little, above `from` only: what is left at their edge does not belong to the wall. */
function widenHoles(view: View, sure: Uint8Array, grid: ReturnType<typeof wallLight>, from: number, su: number, sv: number) {
  const { w, h, known } = view, seen = new Uint8Array(known.length), stack: number[] = [], R = Math.max(1, Math.round(0.45 / su)), bad: number[] = [];
  for (let s = Math.floor(from / sv) * w; s < known.length; s++) {
    if (known[s] || seen[s]) continue;
    const all: number[] = []; let edge = false; stack.push(s); seen[s] = 1;
    while (stack.length) { const i = stack.pop()!, x = i % w, y = (i - x) / w; all.push(i); if (x === 0 || x === w - 1 || y >= h - 1) edge = true; for (const k of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (k >= 0 && k < known.length && !known[k] && !seen[k]) { seen[k] = 1; stack.push(k); } }
    if (!edge && all.length * su * sv > 0.4) for (const i of all) bad.push(i);
  }
  // Dark smears that touch the hole go with it, up to a metre and a half: the photo had nothing to put there.
  let front = [...bad]; const far = Math.round(1.5 / su), start = Math.floor(from / sv);
  for (let k = 0; k < far && front.length; k++) {
    const next: number[] = [];
    for (const i of front) { const x = i % w, y = (i - x) / w; for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { const q = b * w + a; if (a < 0 || b < start || a >= w || b >= h || !known[q] || sure[q] || view.light[q] > 0.72 * readGrid(grid, (a + 0.5) / w, (b + 0.5) / h)) continue; known[q] = 0; next.push(q); } }
    front = next; for (const i of next) bad.push(i);
  }
  for (const i of bad) { const x = i % w, y = (i - x) / w; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (x + a >= 0 && x + a < w && y + b >= 0 && y + b < h && !sure[(y + b) * w + x + a]) known[(y + b) * w + x + a] = 0; }
}

/** Bands that stick out along most of the wall: cornices and ledges. */
function findCornices(view: View, solid: Uint8Array, windows: Window[], doors: Door[], off: number, su: number, sv: number, top: Line) {
  const { w, h } = view, rows = new Float32Array(h), bands: { low: number; high: number; out: number; runs: [number, number][] }[] = [];
  if (w * su < 3) return bands;
  for (let y = 0; y < h; y++) {
    const list: number[] = []; let part = 0;
    for (let x = 0; x < w; x++) { const i = y * w + x; if (!solid[i] && lineAt(top, (x + 0.5) * su, 1) < (y + 1) * sv) continue; part++; if (view.known[i]) list.push(view.depth[i] - off); }
    if (part * su > 2.5 && list.length > part * 0.55) { list.sort((a, b) => a - b); rows[y] = list[Math.floor(list.length * 0.4)]; }
  }
  for (let y = 1; y < h && bands.length < 6; y++) {
    if (rows[y] < 0.13) continue;
    let e = y; while (e < h && rows[e] > 0.1) e++;
    const low = y * sv, high = Math.min(e * sv, low + 1.3), out = Math.min(0.55, median(Array.from(rows.subarray(y, e)))); y = e;
    if (high - low < 0.14 || (e * sv - low) > 1.6 || windows.some((o) => o.v0 < high && o.v1 > low) || doors.some((d) => d.top > low)) continue;
    const runs: [number, number][] = []; let from = -1;
    for (let x = 0; x <= w; x++) { const ok = x < w && lineAt(top, (x + 0.5) * su, 1) >= high - 0.15; if (ok && from < 0) from = x; if (!ok && from >= 0) { runs.push([from * su, x * su]); from = -1; } }
    bands.push({ low, high, out, runs });
  }
  return bands;
}

/** Height in every column below which the photo shows no wall, up to six metres. */
function blankFoot(view: View, ground: Float32Array, w: number, h: number, sv: number): Float32Array {
  return Float32Array.from({ length: w }, (_, x) => { let last = 0; for (let y = 0; y < Math.min(h, (ground[x] + 6) / sv); y++) if (!view.known[y * w + x]) last = y + 1; return last * sv; });
}

/** The picture of a piece of wall: evened out, sharpened a little, holes closed with plain wall colour. */
function paintWall(p: View, view: View, e: Evened, hidden: Uint8Array, blank: Float32Array, level: number, ground: Float32Array | null, bands: { low: number }[], from: number, su: number, sv: number) {
  const { w, h } = p, paint = new Float32Array(w * h * 3), weight = new Uint8Array(w * h), g: Vec3 = [1, 1, 1], wall = luma(e.wall), wide = view.w * su, tall = view.h * sv;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = from + (x + 0.5) * p.texel, v = (y + 0.5) * p.texel, c = Math.min(view.w - 1, Math.floor(u / su)), r = Math.min(view.h - 1, Math.floor(v / sv));
    if (!p.known[i] || hidden[r * view.w + c] || !view.known[r * view.w + c]) continue;
    gainAt(e, u / wide, v / tall, g);
    for (let k = 0; k < 3; k++) paint[i * 3 + k] = linear[p.rgb[i * 3 + k]] * g[k];
    let l = luma([paint[i * 3], paint[i * 3 + 1], paint[i * 3 + 2]]);
    // Shadows under ledges were black at midday. On plaster they become soft dirt.
    if (wall > 0.075 && l < wall * 0.6) { const to = wall * 0.6 * Math.max(0.45, (l / (wall * 0.6)) ** 0.4), f = to / Math.max(l, 1e-4); for (let k = 0; k < 3; k++) paint[i * 3 + k] = Math.min(paint[i * 3 + k] * f, to * 1.35); l = to; }
    // Low down, what differs much from the wall is people, cars and their shadows.
    if (l > wall * 2.4 || (v < blank[c] + 0.3 && blank[c] > 0.8 && (l < wall * 0.45 || l > wall * 1.5))) continue;
    weight[i] = 1;
  }
  const sharp = Float32Array.from(paint);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!weight[i] || !weight[i - 1] || !weight[i + 1] || !weight[i - w] || !weight[i + w]) continue;
    for (let k = 0; k < 3; k++) { const m = paint[i * 3 + k], around = (paint[i * 3 - 3 + k] + paint[i * 3 + 3 + k] + paint[(i - w) * 3 + k] + paint[(i + w) * 3 + k]) / 4; sharp[i * 3 + k] = Math.max(m * 0.6, m + (m - around) * 0.45); }
  }
  // Holes take plain wall colour only, not that of the windows and shadows beside them.
  const even = Float32Array.from(paint), clean = Uint8Array.from(weight); for (let i = 0; i < clean.length; i++) if (clean[i]) { const l = luma([paint[i * 3], paint[i * 3 + 1], paint[i * 3 + 2]]); if (l < wall * 0.7 || l > wall * 1.35) clean[i] = 0; }
  if (!clean.some((v) => v)) { clean[0] = 1; even.set(e.wall, 0); }
  fillHoles(even, clean, w, h);
  const rgb = new Uint8Array(w * h * 3), L = Math.min(h - 1, Math.ceil(level / p.texel)), span = Math.max(1, Math.min(h - L - 1, Math.round(3 / p.texel)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // A new ground floor goes on in the plaster of the floor above, mirrored, without its windows and mouldings.
    const turn = (L - y) % (span * 2), row = y >= L || !level ? y : L + Math.min(span, turn < span ? turn : span * 2 - turn), i = row * w + x, fresh = row !== y, o = ((h - 1 - y) * w + x) * 3, source = weight[i] && (!fresh || clean[i]) ? sharp : even;
    const u = from + (x + 0.5) * p.texel, v = (y + 0.5) * p.texel, g = ground ? v - ground[Math.max(0, Math.min(view.w - 1, Math.floor(u / su)))] : 99, patchy = ripple(u * 0.9, v * 0.9) * 0.6 + ripple(u * 3.1 + 7, v * 3.1) * 0.4;
    // Splashes at the foot, soot under ledges.
    let dirt = 1 - 0.26 * Math.max(0, 1 - g / 1.7) * (0.5 + patchy); for (const b of bands) if (v < b.low && v > b.low - 0.6) dirt *= 1 - 0.2 * (1 - (b.low - v) / 0.6) * (0.5 + patchy);
    if (fresh || !weight[i]) dirt *= 0.84 + 0.3 * patchy;
    for (let k = 0; k < 3; k++) rgb[o + k] = encode(Math.min(0.6, (fresh ? source[i * 3 + k] * 0.7 + e.wall[k] * 0.3 : source[i * 3 + k]) * dirt));
  }
  return { w, h, rgb };
}

/** Smooth noise from 0 to 1, the same every time. */
function ripple(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), s = (t: number) => t * t * (3 - 2 * t), a = s(x - i), b = s(y - j), at_ = (p: number, q: number) => { const v = Math.sin(p * 127.1 + q * 311.7) * 43758.5453; return v - Math.floor(v); };
  return (at_(i, j) * (1 - a) + at_(i + 1, j) * a) * (1 - b) + (at_(i, j + 1) * (1 - a) + at_(i + 1, j + 1) * a) * b;
}

/** Frames are light or dark wood: the brighter dots inside the window tell. */
function frameColour(view: View, o: Window, e: Evened, su: number, sv: number): Vec3 {
  const dots: Vec3[] = [], g: Vec3 = [1, 1, 1];
  for (let y = Math.ceil(o.v0 / sv) + 1; y < o.v1 / sv - 1; y++) for (let x = Math.ceil(o.u0 / su) + 1; x < o.u1 / su - 1; x++) { const i = y * view.w + x; if (!view.known[i]) continue; gainAt(e, x / view.w, y / view.h, g); dots.push([0, 1, 2].map((k) => linear[view.rgb[i * 3 + k]] * g[k]) as Vec3); }
  if (dots.length < 10) return [0.28, 0.265, 0.24];
  dots.sort((a, b) => luma(a) - luma(b)); const c = dots[Math.floor(dots.length * 0.9)], l = luma(c);
  return l > luma(e.wall) * 0.42 || l > 0.1 ? [0.30, 0.285, 0.255] : c[0] > c[1] * 1.25 ? [0.085, 0.06, 0.045] : [0.08, 0.066, 0.052];
}

/** The light of a shop room, as in the kit of the streets. */
const LAMP = SHOPLIGHT.map((v) => linear[v]) as Vec3, GOODS: Vec3[] = [[0.2, 0.15, 0.09], [0.09, 0.05, 0.035], [0.05, 0.07, 0.06], [0.26, 0.23, 0.18], [0.12, 0.04, 0.035], [0.06, 0.07, 0.09]];
/** Ground floor from the kit of the narrow streets, between the ground and `level`. */
function shopFloor(out: Out, f: Face, axes: number[], ground: Float32Array, v0: number, level: number, colour: Vec3, wide: number) {
  const a = at(f, f.u0, 0), b = at(f, f.u1, 0), m = new Mason(out, { at: [0, 0], angle: 0 }, () => ({ tint: [128, 120, 108] })), seed = Math.abs(Math.round(a[0] * 7.3 + a[2] * 131.7)), foot = (u: number) => v0 + ground[Math.max(0, Math.min(ground.length - 1, Math.floor((u / wide) * ground.length)))];
  buildFront(m, { plane: plane([a[0], a[2]], [b[0], b[2]]), wide, foot, eave: v0 + level, axes: axes.filter((u) => u > 0.7 && u < wide - 0.7), rows: [], ground: v0 + level - 0.22, colour, seed, entrance: true, pipe: false, trade: seed % 10, low: true });
  m.finish();
}

const PANE: Vec3 = [0.02, 0.022, 0.025];
/** Glass and a cross of wood at the back of a hole. */
function makeWindow(glass: Mesh, wood: Mesh, f: Face, hole: Hole, high: number, colour: Vec3) {
  const t = hole.top, a = t[0], b = t[t.length - 2], low = hole.low, wide = b - a, tall = high - low, IN = -0.2, BAR = -0.155;
  sheet(glass, f, hole, IN, PANE);
  const bar = (u0: number, v0: number, u1: number, v1: number) => {
    // Under a round top a bar ends at the curve.
    const m = (u0 + u1) / 2, end = u1 - u0 < 0.12 ? Math.min(v1, Math.max(v0, lineAt(t, m, 1) - 0.02)) : v1; wood.quad([at(f, u0, v0, BAR), at(f, u1, v0, BAR), at(f, u1, end, BAR), at(f, u0, end, BAR)], f.n, colour, 205);
  };
  const s = 0.075; bar(a, low, b, low + s); if (t.length === 4) bar(a, high - s, b, high);
  const spring = t[1]; for (const u of [a, b - s]) wood.quad([at(f, u, low, BAR), at(f, u + s, low, BAR), at(f, u + s, Math.max(low, spring), BAR), at(f, u, Math.max(low, spring), BAR)], f.n, colour, 205);
  if (wide > 0.7) bar((a + b) / 2 - 0.045, low, (a + b) / 2 + 0.045, high);
  if (tall > 1.2) { const v = t.length === 4 ? low + tall * 0.68 : spring; bar(a, v - 0.04, b, v + 0.04); }
}

/** A flat sheet of the outline of a hole, `out` metres before the wall. */
function sheet(mesh: Mesh, f: Face, hole: Hole, out: number, tint: Vec3, open = 200) {
  const t = hole.top; for (let i = 2; i < t.length; i += 2) if (t[i] - t[i - 2] > 1e-4) mesh.quad([at(f, t[i - 2], hole.low, out), at(f, t[i], hole.low, out), at(f, t[i], t[i + 1], out), at(f, t[i - 2], t[i - 1], out)], f.n, tint, open);
}

function sill(mesh: Mesh, f: Face, a: number, b: number, v: number, tint: Vec3) {
  const l = a - 0.08, r = b + 0.08, o = 0.1, low = v - 0.09, light = tint.map((c) => Math.min(0.7, c * 1.06)) as Vec3;
  mesh.quad([at(f, l, low, o), at(f, r, low, o), at(f, r, v, o), at(f, l, v, o)], f.n, light);
  mesh.quad([at(f, l, v, o), at(f, r, v, o), at(f, r, v), at(f, l, v)], f.up, light);
  mesh.quad([at(f, l, low), at(f, r, low), at(f, r, low, o), at(f, l, low, o)], f.up.map((k) => -k) as Vec3, light, 110);
}

/** Behind an arch of an arcade: a walk four metres deep. Light falls in at the front, so its back wall is dim and not black. */
function makeArcade(trim: Mesh, dark: Mesh, shop: Mesh, f: Face, hole: Hole, tint: Vec3, heights: Site['heights']) {
  const DEPTH = 4.2, inner = tint.map((v) => v * 0.95) as Vec3; reveal(trim, f, hole, 0.65, tint, false, 200);
  reveal(dark, f, hole, DEPTH, inner, false, 95, -0.65); sheet(dark, f, hole, -DEPTH, inner, 120);
  const t = hole.top, m = (t[0] + t[t.length - 2]) / 2, p = at(f, m, 0, -3), g = heights.ground(p[0], p[2]), z = 0.05 - DEPTH, side = (t[t.length - 2] - t[0]) / 2;
  // A door in its stone frame, and a lit shop window beside it where there is room.
  const plate = (u0: number, v0: number, u1: number, v1: number, out: number, c: Vec3, open: number) => dark.quad([at(f, u0, v0, out), at(f, u1, v0, out), at(f, u1, v1, out), at(f, u0, v1, out)], f.n, c, open);
  const o = side > 1.3 ? -side * 0.45 : 0; plate(m + o - 0.65, g - 0.1, m + o + 0.65, g + 2.45, z, tint.map((v) => v * 0.7) as Vec3, 120); plate(m + o - 0.5, g - 0.1, m + o + 0.5, g + 2.3, z + 0.02, [0.06, 0.035, 0.022], 110);
  if (side > 1.3) { const c = m + side * 0.42; plate(c - 0.62, g + 0.6, c + 0.62, g + 2.35, z, [0.07, 0.045, 0.03], 120); shop.quad([at(f, c - 0.54, g + 0.68, z + 0.02), at(f, c + 0.54, g + 0.68, z + 0.02), at(f, c + 0.54, g + 2.27, z + 0.02), at(f, c - 0.54, g + 2.27, z + 0.02)], f.n, LAMP, 160); }
}

/** Quiet colours of painted shop fronts: bottle green, brown, grey, near black, worn cream. */
const SHOPS: Vec3[] = [[0.022, 0.045, 0.034], [0.055, 0.037, 0.026], [0.06, 0.063, 0.066], [0.03, 0.032, 0.033], [0.15, 0.135, 0.108]];

/** A shop window with a panel below and a sign board above it, or a house door with two leaves and a light over them. */
function makeShop(glass: Mesh, wood: Mesh, shop: Mesh, f: Face, hole: Hole, high: number, what: 'door' | 'window', colour: Vec3, ground: number) {
  const t = hole.top, a = t[0], b = t[t.length - 2], IN = -0.32, BAR = -0.24, flat = t.length === 4, n = Math.max(1, Math.round((b - a) / 1.15)), rail = Math.min(t[1], ground + 2.4), light = colour.map((v) => Math.min(0.3, v * 1.5 + 0.004)) as Vec3;
  const plate = (u0: number, v0: number, u1: number, v1: number, out = BAR, c = colour, open = 195) => { if (v1 > v0 + 0.01 && u1 > u0) wood.quad([at(f, u0, v0, out), at(f, u1, v0, out), at(f, u1, v1, out), at(f, u0, v1, out)], f.n, c, open); };
  const top = (u: number) => Math.min(high, lineAt(t, Math.max(a + 0.01, Math.min(b - 0.01, u)), 1));
  if (what === 'door') sheet(glass, f, hole, IN, PANE, 170);
  else {
    // Glass only above the rail. Below it one looks into a lit room with a few plain things on its floor and on a shelf.
    const lights: Line = []; for (let i = 0; i < t.length; i += 2) lights.push(t[i], Math.max(rail, t[i + 1])); sheet(glass, f, { low: rail, top: lights }, IN, PANE, 170);
    const low = ground + 0.55, D = -1.25, q = (u: number, v: number, o: number) => at(f, u, v, o), back = (v: Vec3) => v.map((k) => -k) as Vec3, seed = Math.round(a * 37 + ground * 11);
    shop.quad([q(a, low, D), q(b, low, D), q(b, rail, D), q(a, rail, D)], f.n, LAMP, 130); shop.quad([q(a, rail, IN), q(b, rail, IN), q(b, rail, D), q(a, rail, D)], back(f.up), LAMP, 130);
    shop.quad([q(a, low, IN), q(a, low, D), q(a, rail, D), q(a, rail, IN)], f.right, LAMP, 130); shop.quad([q(b, low, IN), q(b, low, D), q(b, rail, D), q(b, rail, IN)], back(f.right), LAMP, 130);
    wood.quad([q(a, low, IN), q(b, low, IN), q(b, low, D), q(a, low, D)], f.up, [0.12, 0.08, 0.045], 100);
    const thing = (u0: number, u1: number, v0: number, v1: number, o: number, c: Vec3) => { wood.quad([q(u0, v0, o), q(u1, v0, o), q(u1, v1, o), q(u0, v1, o)], f.n, c, 150); wood.quad([q(u0, v1, o), q(u1, v1, o), q(u1, v1, o - 0.16), q(u0, v1, o - 0.16)], f.up, c, 170); for (const [u, s] of [[u0, -1], [u1, 1]]) wood.quad([q(u, v0, o), q(u, v0, o - 0.16), q(u, v1, o - 0.16), q(u, v1, o)], f.right.map((k) => k * s) as Vec3, c, 130); };
    const shelf = low + (rail - low) * 0.52; thing(a, b, shelf - 0.03, shelf, -0.8, [0.12, 0.08, 0.045]);
    for (const [v, o, high_] of [[low, -0.5, 0.6], [shelf, -0.85, 0.5]]) for (let u = a + 0.15, k = 0; u < b - 0.3 && k < 12; k++) { const w = 0.12 + 0.26 * chance(k, 1, seed + Math.round(v * 10)), c = GOODS[Math.floor(chance(k, 2, seed + Math.round(v * 10)) * GOODS.length)]; if (chance(k, 3, seed) < 0.85) thing(u, Math.min(b - 0.05, u + w), v, v + 0.12 + high_ * chance(k, 4, seed + Math.round(v * 10)), o, c); u += w + 0.06 + 0.2 * chance(k, 5, seed); }
  }
  plate(a, rail - 0.07, b, rail + 0.07);
  for (const u of [a, b - 0.1]) plate(u, hole.low, u + 0.1, Math.min(top(u), top(u + 0.1)));
  if (flat) plate(a, high - 0.1, b, high);
  if (what === 'door') {
    const m = (a + b) / 2, half = Math.min(0.95, (b - a) / 2 - 0.1);
    // Narrow side lights where the opening is wider than a door.
    for (const s of [-1, 1]) {
      const u0 = s < 0 ? m - half : m + 0.012, u1 = s < 0 ? m - 0.012 : m + half; plate(u0, hole.low, u1, rail - 0.07, BAR - 0.02);
      for (const [v0, v1] of [[0.18, 0.85], [1.0, 2.1]]) if (ground + v1 < rail - 0.12) { plate(u0 + 0.1, ground + v0, u1 - 0.1, ground + v1, BAR, light); }
    }
    if (half * 2 < b - a - 0.4) for (const s of [-1, 1]) plate(m + s * half - 0.05, hole.low, m + s * half + 0.05, rail);
    plate(a, hole.low, b, ground + 0.12);
  } else {
    plate(a, hole.low, b, ground + 0.55); for (let i = 0; i < n; i++) plate(a + ((b - a) * i) / n + 0.13, ground + 0.12, a + ((b - a) * (i + 1)) / n - 0.13, ground + 0.44, BAR + 0.02, light);
    for (let i = 1; i < n; i++) { const m = a + ((b - a) * i) / n; plate(m - 0.045, ground + 0.55, m + 0.045, top(m)); }
    if (flat) {
      // The sign board stands before the wall.
      const l = a - 0.12, r = b + 0.12, v0 = high + 0.02, v1 = high + 0.46, o = 0.09, box = (p: [Vec3, Vec3, Vec3, Vec3], m: Vec3, open: number) => wood.quad(p, m, colour, open);
      box([at(f, l, v0, o), at(f, r, v0, o), at(f, r, v1, o), at(f, l, v1, o)], f.n, 235); box([at(f, l, v1, o), at(f, r, v1, o), at(f, r, v1), at(f, l, v1)], f.up, 235); box([at(f, l, v0), at(f, r, v0), at(f, r, v0, o), at(f, l, v0, o)], f.up.map((k) => -k) as Vec3, 100);
      plate(l + 0.08, v0 + 0.07, r - 0.08, v1 - 0.07, o + 0.012, light, 235);
    }
  }
}

/** A foot of darker stone along the wall, open at the doors. */
function plinth(mesh: Mesh, f: Face, doors: Door[], ground: Float32Array, v0: number, tint: Vec3, wide: number) {
  const HIGH = 0.55, OUT = 0.05, gaps = [...doors].sort((a, b) => a.u0 - b.u0); let from = 0;
  const level = (u: number) => v0 + ground[Math.max(0, Math.min(ground.length - 1, Math.floor((u / wide) * ground.length)))], piece = (p: number, q: number) => {
    const n = Math.max(1, Math.ceil((q - p) / 3));
    for (let i = 0; i < n; i++) { const a = p + ((q - p) * i) / n, b = p + ((q - p) * (i + 1)) / n, l = level(a) + HIGH, r = level(b) + HIGH, U = f.u0; mesh.quad([at(f, a + U, v0 - 0.1, OUT), at(f, b + U, v0 - 0.1, OUT), at(f, b + U, r, OUT), at(f, a + U, l, OUT)], f.n, tint, [150, 150, 190, 190]); mesh.quad([at(f, a + U, l, OUT), at(f, b + U, r, OUT), at(f, b + U, r), at(f, a + U, l)], f.up, tint, 200); }
    for (const [u, s] of [[p, -1], [q, 1]]) mesh.quad([at(f, u + f.u0, v0 - 0.1), at(f, u + f.u0, v0 - 0.1, OUT), at(f, u + f.u0, level(u) + HIGH, OUT), at(f, u + f.u0, level(u) + HIGH)], f.right.map((k) => k * s) as Vec3, tint, 170);
  };
  for (const d of gaps) { if (d.u0 - from > 0.15) piece(from, d.u0); from = Math.max(from, d.u1); }
  if (wide - from > 0.15) piece(from, wide);
}

/** Sloping cloth with a hanging edge, on two arms; far-reaching ones stand on posts like the parasols they were. */
function makeAwning(mesh: Mesh, metal: Mesh, heights: Site['heights'], f: Face, a: Awning) {
  const { u0, u1, high, low, out, colour } = a, drop = 0.3, fall = high - low, l = Math.hypot(out, fall), n = [0, 1, 2].map((k) => (f.n[k] * fall + f.up[k] * out) / l) as Vec3, under = n.map((k) => -k) as Vec3, iron: Vec3 = [0.03, 0.03, 0.032];
  // In widths of cloth: every other one a shade darker, as the seams make them look.
  const parts = Math.max(2, Math.round((u1 - u0) / 0.8)), deep = colour.map((v) => v * 0.8) as Vec3;
  for (let i = 0; i < parts; i++) {
    const s = u0 + ((u1 - u0) * i) / parts, e = u0 + ((u1 - u0) * (i + 1)) / parts, c = i % 2 ? deep : colour, m = (s + e) / 2, p: [Vec3, Vec3, Vec3, Vec3] = [at(f, s, low, out), at(f, e, low, out), at(f, e, high, 0.03), at(f, s, high, 0.03)];
    mesh.quad(p, n, c); mesh.quad(p, under, c, 130);
    for (const w of [1, -1]) { const o = out + w * 0.005, q = f.n.map((k) => k * w) as Vec3, open = w > 0 ? 240 : 120; mesh.quad([at(f, s, low - drop * 0.72, o), at(f, m, low - drop, o), at(f, m, low, o), at(f, s, low, o)], q, c, open); mesh.quad([at(f, m, low - drop, o), at(f, e, low - drop * 0.72, o), at(f, e, low, o), at(f, m, low, o)], q, c, open); }
  }
  for (const [u, side] of [[u0, -1], [u1, 1]]) for (const s of [side, -side]) { const m = f.right.map((k) => k * s) as Vec3, i = [at(f, u, low, out), at(f, u, high, 0.03), at(f, u, low, 0.03)].map((q) => mesh.point(q, m, colour, 200)); mesh.triangle(i[0], i[1], i[2]); }
  const rod = (p: Vec3, q: Vec3, x: Vec3, y: Vec3) => { for (const [side, face] of [[x, y], [y, x]]) for (const s of [1, -1]) mesh_(p, q, side, face.map((k) => k * s) as Vec3); }, mesh_ = (p: Vec3, q: Vec3, side: Vec3, face: Vec3) => { const m = (v: Vec3, s: number) => v.map((k, i) => k + side[i] * s * 0.022) as Vec3; metal.quad([m(p, -1), m(p, 1), m(q, 1), m(q, -1)], face, iron, 190); };
  for (const u of [u0 + 0.12, u1 - 0.12]) {
    rod(at(f, u, low - 0.55, 0.02), at(f, u, low + 0.02, out - 0.05), f.right, f.up);
    if (out > 2.4) { const foot = at(f, u, 0, out - 0.08); rod([foot[0], heights.ground(foot[0], foot[2]), foot[2]], at(f, u, low, out - 0.08), f.right, f.n); }
  }
}

/** Gables get a thickness: a cap along their edge and a back, wherever they stand higher than the roof behind them. */
function backs(mesh: Mesh, f: Face, top: Line, plan: Plan, tint: Vec3) {
  for (let i = 2; i < top.length; i += 2) {
    const a = top[i - 2], b = top[i], va = top[i - 1], vb = top[i + 1], parts = Math.max(1, Math.ceil((b - a) / 2)), l = Math.hypot(b - a, vb - va); if (l < 0.02) continue;
    const n = [0, 1, 2].map((k) => (f.up[k] * (b - a) - f.right[k] * (vb - va)) / l) as Vec3;
    for (let k = 0; k < parts; k++) {
      const s = a + ((b - a) * k) / parts, e = a + ((b - a) * (k + 1)) / parts, vs = va + ((vb - va) * k) / parts, ve = va + ((vb - va) * (k + 1)) / parts, p = at(f, (s + e) / 2, 0, -0.75), roof = plan.roofs.height(p[0], p[2]);
      if (Math.max(vs, ve) < roof + 0.2 || roof === -Infinity) continue;
      mesh.quad([at(f, s, vs), at(f, e, ve), at(f, e, ve, -THICK), at(f, s, vs, -THICK)], n, tint);
      const low = Math.min(vs, ve, roof - 0.3); if (e - s > 0.02) mesh.quad([at(f, s, low, -THICK), at(f, e, low, -THICK), at(f, e, ve, -THICK), at(f, s, vs, -THICK)], f.n.map((q) => -q) as Vec3, tint, 220);
    }
  }
}

/** Long walls are wider than one cell: hands small parts over cell by cell. */
function handParts(mesh: Mesh, out: Out) { for (const part of mesh.split(24)) part.hand(out); }
