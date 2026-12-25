/** Clean roofs in the planes of the simple model, painted from straight above each plane. Chimneys and dormers stay photographed. */
import type { Kind } from '../../src/city/near/format.ts';
import { encode, evenOut, fillHoles, gainAt, linear, luma } from './colour.ts';
import { at, over, type Face, type Roofs } from './plan.ts';
import { chance, noise } from './masonry.ts';
import { Mesh } from './solid.ts';
import type { Out, Patch, Site, Vec3 } from './types.ts';
import { wallLight, type Picture } from './windows.ts';

const TEXEL = 0.09, PART = 22, HIGH = 0.7;

/** Returns false when the photo does not show this roof, or something else than the model has. */
export async function buildRoof(site: Site, out: Out, f: Face, roofs: Roofs, gables: Set<string>): Promise<boolean> {
  const wide = f.u1 - f.u0, tall = f.v1 - f.v0, W = Math.max(1, Math.ceil(wide / PART)), H = Math.max(1, Math.ceil(tall / PART));
  // First a quick look whether photo and model agree, over the whole plane.
  const quick = await site.photo.look({ origin: at(f, f.u0, f.v0), right: f.right, up: f.up, n: f.n, width: wide, height: tall, texel: Math.max(0.2, Math.max(wide, tall) / 400), behind: 1.2, before: 4 }), inner = new Uint8Array(quick.w * quick.h);
  const flat = Float32Array.from({ length: f.shape.length * 1.5 }, (_, i) => (i % 3 === 0 ? f.shape[(i / 3) * 2] - f.u0 : i % 3 === 1 ? 0 : f.shape[((i - 2) / 3) * 2 + 1] - f.v0)), cell = wide / quick.w;
  for (let t = 0; t < flat.length; t += 9) over(flat, t, 0, 0, cell, quick.w, quick.h, (i) => { inner[(quick.h - 1 - Math.floor(i / quick.w)) * quick.w + (i % quick.w)] = 1; });
  let all = 0, close = 0; const offsets: number[] = [];
  for (let i = 0; i < inner.length; i++) if (inner[i]) { all++; if (quick.known[i] && Math.abs(quick.depth[i]) < 0.7) { close++; offsets.push(quick.depth[i]); } }
  if (!all || close / all < 0.4) return false;
  offsets.sort((a, b) => a - b);
  // Domes bulge over the flat sides of the model: there the band has to be thicker. Chimneys never cover a tenth of a roof.
  const over_: number[] = []; for (let i = 0; i < inner.length; i++) if (inner[i] && quick.known[i]) over_.push(quick.depth[i]);
  over_.sort((a, b) => a - b); const bulge = over_[Math.floor(over_.length * 0.9)], high = bulge < 1.7 ? Math.max(HIGH, bulge + 0.3) : HIGH, off = Math.max(-0.4, Math.min(0.4, offsets[offsets.length >> 1]));

  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u0 = f.u0 + (wide * i) / W, u1 = f.u0 + (wide * (i + 1)) / W, v0 = f.v0 + (tall * j) / H, v1 = f.v0 + (tall * (j + 1)) / H, shapes = clip(f.shape, u0, v0, u1, v1);
    if (!shapes.length) continue;
    const texel = Math.max(TEXEL, (u1 - u0) / 1000, (v1 - v0) / 1000), shot = await site.photo.look({ origin: at(f, u0, v0), right: f.right, up: f.up, n: f.n, width: u1 - u0, height: v1 - v0, texel, behind: 0.8 - off, before: 0.55 + off }), n = shot.w * shot.h;
    const light = new Float32Array(n), p: Picture = { w: shot.w, h: shot.h, texel, light, known: shot.known };
    for (let k = 0; k < n; k++) light[k] = (shot.rgb[k * 3] * 0.25 + shot.rgb[k * 3 + 1] * 0.6 + shot.rgb[k * 3 + 2] * 0.15) / 255;
    const e = evenOut(p, shot.rgb, wallLight(p), f.n), paint = new Float32Array(n * 3), weight = Uint8Array.from(shot.known), g: Vec3 = [1, 1, 1], limit = luma(e.wall);
    for (let k = 0; k < n; k++) {
      if (!weight[k]) continue;
      gainAt(e, ((k % shot.w) + 0.5) / shot.w, (Math.floor(k / shot.w) + 0.5) / shot.h, g);
      for (let c = 0; c < 3; c++) paint[k * 3 + c] = linear[shot.rgb[k * 3 + c]] * g[c];
      const l = luma([paint[k * 3], paint[k * 3 + 1], paint[k * 3 + 2]]);
      // Sheet metal in the sun, skylights and dark gaps under dormers.
      if (l > limit * 2.2 || l < limit * 0.3) weight[k] = 0;
    }
    fillHoles(paint, weight, shot.w, shot.h);
    const kind = kindOf(e.wall, f.n[1]); if (kind === 'rooftile' || kind === 'slate') withoutRows(paint, shot.w, shot.h);
    const mesh = new Mesh(kind), white: Vec3 = [1, 1, 1];
    for (const s of shapes) for (let k = 1; k + 1 < s.length; k++) { const q = [s[0], s[k], s[k + 1]].map(([u, v]) => mesh.point(at(f, u, v), f.n, white, 255, [(u - u0) / (u1 - u0), 1 - (v - v0) / (v1 - v0)])); mesh.triangle(q[0], q[1], q[2]); }
    mesh.hand(out, { w: shot.w, h: shot.h, rgb: Uint8Array.from(paint, encode) });
  }

  // The photo goes in a band around the plane. Where a chimney or dormer stands on it, it only goes below, so nothing floats.
  const p = Float32Array.from({ length: f.shape.length * 1.5 }, () => 0);
  for (let i = 0; i < f.shape.length / 2; i++) p.set(at(f, f.shape[i * 2], f.shape[i * 2 + 1]), i * 3);
  const standing = new Map<number, { y: number; up: number }>(), thick = Math.min(2.5, high / Math.max(0.25, f.n[1]));
  for (let t = 0; t < p.length; t += 9) over(p, t, roofs.x0, roofs.z0, roofs.cell, roofs.columns, roofs.rows, (i, y) => {
    if (y < roofs.data[i] - 0.4) return;
    const x = roofs.x0 + ((i % roofs.columns) + 0.5) * roofs.cell, z = roofs.z0 + (Math.floor(i / roofs.columns) + 0.5) * roofs.cell;
    let most = -9;
    for (const [a, b] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
      const q: Vec3 = [x + a, y, z + b], u = q[0] * f.right[0] + q[1] * f.right[1] + q[2] * f.right[2] - f.u0, v = q[0] * f.up[0] + q[1] * f.up[1] + q[2] * f.up[2] - f.v0, c = Math.floor((u / wide) * quick.w), r = quick.h - 1 - Math.floor((v / tall) * quick.h);
      if (c >= 0 && r >= 0 && c < quick.w && r < quick.h && quick.known[r * quick.w + c]) most = Math.max(most, quick.depth[r * quick.w + c]);
    }
    out.cut(x, z, y - thick - 0.4, y + 0.12);
    if (most > high) standing.set(i, { y, up: most / Math.max(0.35, f.n[1]) }); else { out.cut(x, z, y, y + thick); out.stand(x, z, y); }
  });
  chimneys(out, f, roofs, standing, gables);
  return true;
}

/** What stands on a roof: low lumps go, slim blocks become clean chimneys, large dormers stay photographed. */
function chimneys(out: Out, f: Face, roofs: Roofs, cells: Map<number, { y: number; up: number }>, gables: Set<string>) {
  const place = (i: number): [number, number] => [roofs.x0 + ((i % roofs.columns) + 0.5) * roofs.cell, roofs.z0 + (Math.floor(i / roofs.columns) + 0.5) * roofs.cell], left = new Set(cells.keys());
  const across: Vec3 = [-f.right[2], 0, f.right[0]];
  while (left.size) {
    const group: number[] = [], stack = [left.values().next().value!]; left.delete(stack[0]);
    while (stack.length) { const i = stack.pop()!; group.push(i); for (const k of [i - 1, i + 1, i - roofs.columns, i + roofs.columns, i - roofs.columns - 1, i - roofs.columns + 1, i + roofs.columns - 1, i + roofs.columns + 1]) if (left.delete(k)) stack.push(k); }
    const ups = group.map((i) => cells.get(i)!.up).sort((a, b) => a - b), peak = ups[Math.floor(ups.length * 0.8)], area = group.length * roofs.cell ** 2;
    // The back of a gable is not a chimney: the clean gable has one of its own.
    const back = group.filter((i) => gables.has(place(i).map(Math.floor).join())).length > group.length * 0.3;
    if (back) for (const i of group) { const [x, z] = place(i), { y } = cells.get(i)!; out.cut(x, z, y, y + Math.min(9, ups[ups.length - 1] + 1.5)); out.stand(x, z, y); }
    if (back) continue;
    if (peak < 1.25 || area < 1) { for (const i of group) { const [x, z] = place(i), { y } = cells.get(i)!; out.cut(x, z, y, y + 2.1); out.stand(x, z, y); } continue; }
    if (area > 7 || peak > 6) continue;
    const spread = (axis: Vec3) => { const v = group.map((i) => { const [x, z] = place(i); return x * axis[0] + z * axis[2]; }); return Math.max(...v) - Math.min(...v); }, sides = [spread(f.right), spread(across)];
    if (Math.max(...sides) > 3 || Math.min(...sides) > 1.8) continue;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity, low = Infinity, sum = 0;
    for (const i of group) {
      const [x, z] = place(i), a = x * f.right[0] + z * f.right[2], b = x * across[0] + z * across[2], { y } = cells.get(i)!; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); low = Math.min(low, y); sum += y / group.length;
      out.cut(x, z, y, y + peak + 2.5);
    }
    // The cells reach a little past the block itself.
    const m = (a0 + a1) / 2, k = (b0 + b1) / 2, ra = Math.max(0.3, (a1 - a0 - 0.3) / 2), rb = Math.max(0.3, (b1 - b0 - 0.3) / 2), y1 = sum + peak, at_ = (a: number, b: number, y: number): Vec3 => [f.right[0] * a + across[0] * b, y, f.right[2] * a + across[2] * b];
    const seed = Math.round(m * 7.3 + k * 131.7), picture = chimneyPicture(chance(seed, 1, 5) < 0.55), mesh = new Mesh('plaster'), slab = new Mesh('sandstone'), white: Vec3 = [1, 1, 1], stone: Vec3 = [0.15, 0.135, 0.115], slip = chance(seed, 2, 5) * 0.4;
    const box = (to: Mesh, x: number, z: number, y0: number, top: number, tint: Vec3, uv?: (wide: number) => [number, number][]) => {
      for (const s of [1, -1]) { to.quad([at_(m - x, k + s * z, y0), at_(m + x, k + s * z, y0), at_(m + x, k + s * z, top), at_(m - x, k + s * z, top)], [across[0] * s, 0, across[2] * s], tint, 255, uv?.(x * 2)); to.quad([at_(m + s * x, k - z, y0), at_(m + s * x, k + z, y0), at_(m + s * x, k + z, top), at_(m + s * x, k - z, top)], [f.right[0] * s, 0, f.right[2] * s], tint, 255, uv?.(z * 2)); }
      if (!uv) for (const [y, up] of [[top, 1], [y0, -1]]) to.quad([at_(m - x, k - z, y), at_(m + x, k - z, y), at_(m + x, k + z, y), at_(m - x, k + z, y)], [0, up, 0], tint, up > 0 ? 255 : 130);
    };
    const tall_ = y1 - 0.3 - low + 0.4, deep = Math.min(1, tall_ / CHIMNEY.high);
    box(mesh, ra, rb, low - 0.4, y1 - 0.3, white, (w) => { const a = slip, b = Math.min(1, slip + w / CHIMNEY.wide); return [[a, deep], [b, deep], [b, 0], [a, 0]]; }); mesh.hand(out, picture);
    // Slab, and the flues on top of it.
    box(slab, ra + 0.08, rb + 0.08, y1 - 0.3, y1 - 0.18, stone); const flues = Math.max(1, Math.round(Math.max(ra, rb) / 0.4)); slab.hand(out);
    const pots = new Mesh('metal'), long = ra > rb; for (let n = 0; n < flues; n++) { const c = ((n + 0.5) / flues - 0.5) * 2 * Math.max(ra, rb) * 0.85, [a, b] = long ? [m + c, k] : [m, k + c], r = 0.11; for (let i = 0; i < 6; i++) { const t = (i * Math.PI) / 3, u = t + Math.PI / 3, g = (v: number, y: number) => at_(a + r * Math.cos(v), b + r * Math.sin(v), y), h = t + Math.PI / 6, face = [0, 1, 2].map((q) => f.right[q] * Math.cos(h) + across[q] * Math.sin(h)) as Vec3; pots.quad([g(t, y1 - 0.18), g(u, y1 - 0.18), g(u, y1 + 0.12), g(t, y1 + 0.12)], face, [0.09, 0.055, 0.042]); } } pots.hand(out);
    const [cx, , cz] = at_(m, k, 0); out.stand(cx, cz, y1);
  }
}

/** The game draws rows of tiles of its own. Those of the photo, coarser and blurred, would beat against them: a mean over five dots (45 cm, one row of the photo), twice each way, takes them out and leaves patches and stains. */
function withoutRows(paint: Float32Array, w: number, h: number, reach = 2) {
  const line = new Float32Array(Math.max(w, h)), pass = (count: number, length: number, next: number, step: number) => {
    for (let l = 0; l < count; l++) for (let k = 0; k < 3; k++) {
      const at_ = (i: number) => (l * next + Math.max(0, Math.min(length - 1, i)) * step) * 3 + k; let sum = 0;
      for (let i = -reach; i <= reach; i++) sum += paint[at_(i)];
      for (let i = 0; i < length; i++) { line[i] = sum / (reach * 2 + 1); sum += paint[at_(i + reach + 1)] - paint[at_(i - reach)]; }
      for (let i = 0; i < length; i++) paint[at_(i)] = line[i];
    }
  };
  for (let n = 0; n < 2; n++) { pass(h, w, w, 1); pass(w, h, 1, w); }
}

const CHIMNEY = { wide: 3.4, high: 5 }, drawn = new Map<boolean, Patch>();
/** Bricks or old plaster, sooty towards the top. One picture of each does for all chimneys. */
function chimneyPicture(brick: boolean): Patch {
  const old = drawn.get(brick); if (old) return old;
  const T = 0.025, w = Math.round(CHIMNEY.wide / T), h = Math.round(CHIMNEY.high / T), rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x * T, v = y * T, course = Math.floor(v / 0.075), shift = course % 2 ? 0.125 : 0, part = Math.floor((u + shift) / 0.25), joint = brick && (y % 3 === 0 || Math.abs(((u + shift) / 0.25) % 1) < 0.08), soot = 0.62 + 0.38 * Math.min(1, v / 1.6 + (noise(u * 2, v * 1.5, 7) - 0.5) * 0.5), cloud = 0.8 + 0.4 * noise(u * 1.3, v * 0.9, 9), bare = !brick && noise(u * 1.1 + 4, v * 0.8, 12) > 0.74;
    const c: Vec3 = joint ? [0.16, 0.145, 0.125] : brick || bare ? [0.15, 0.075, 0.052].map((q) => q * (0.7 + 0.6 * chance(part, course, 3))) as Vec3 : [0.21, 0.185, 0.15];
    for (let k = 0; k < 3; k++) rgb[(y * w + x) * 3 + k] = encode(c[k] * soot * cloud);
  }
  const patch = { w, h, rgb }; drawn.set(brick, patch); return patch;
}

function kindOf(c: Vec3, up: number): Kind {
  if (c[1] > c[0] * 1.12 && c[1] > 0.05) return 'copper';
  if (c[0] > c[2] * 1.7 && c[0] > c[1] * 1.22) return 'rooftile';
  return up > 0.985 || luma(c) > 0.14 ? 'metal' : 'slate';
}

/** Parts of the triangles inside a rectangle, as rounds of corners. */
function clip(shape: Float32Array, u0: number, v0: number, u1: number, v1: number): [number, number][][] {
  const out: [number, number][][] = [];
  for (let t = 0; t < shape.length; t += 6) {
    let s: [number, number][] = [[shape[t], shape[t + 1]], [shape[t + 2], shape[t + 3]], [shape[t + 4], shape[t + 5]]];
    for (const [k, edge, sign] of [[0, u0, 1], [0, u1, -1], [1, v0, 1], [1, v1, -1]] as const) {
      const next: [number, number][] = [];
      s.forEach((a, i) => { const b = s[(i + 1) % s.length], da = (a[k] - edge) * sign, db = (b[k] - edge) * sign; if (da >= 0) next.push(a); if (da >= 0 !== db >= 0) { const f = da / (da - db); next.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); } });
      s = next; if (s.length < 3) break;
    }
    if (s.length >= 3) out.push(s);
  }
  return out;
}
