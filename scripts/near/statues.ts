/**
 * Statues of Charles Bridge. No free scan of the originals exists, so three places carry scans of other statues of the same saint,
 * and all others plain draped figures made from formulas. Both are stand-ins; see SOURCES-ground.md. Places come from the map,
 * height and width of every group from the photographed mesh.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import type { Kind } from '../../src/city/near/format.ts';
import { simplify } from '../simplify.mjs';
import { Mason } from './column.ts';
import { clamp, groundAt, smooth, type Ground } from './shadows.ts';
import type { Build, Out, Site, Vec3 } from './types.ts';

type V2 = [number, number];
interface Shape { position: number[]; deep: number[]; index: number[] }

// --- Draped figures ----------------------------------------------------------------------------------------------------------

export type FigureKind = 'veiled' | 'bishop' | 'monk' | 'knight';
export interface Figure { kind: FigureKind; seed: number; at: Vec3; height: number; facing: V2; tint: Vec3; stone: Kind }

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Smooth value along a list of [place, value]. */
const along = (list: V2[], t: number) => { let i = 0; while (i < list.length - 2 && list[i + 1][0] < t) i++; const [a, b] = [list[i], list[i + 1]]; return mix(a[1], b[1], smooth(a[0], b[0], t)); };
/** A fold: round on top, narrow in the valley. */
const fold = (x: number) => 1 - 2 * Math.abs(Math.sin(x)) ** 0.6;

class Clay implements Shape {
  position: number[] = []; deep: number[] = []; index: number[] = [];
  /** A skin of rings; `at` gives place and sky for the ring at t and the turn, both 0 to 1. Turning goes from front to left hand. */
  skin(rings: number, sides: number, at: (t: number, turn: number) => { p: Vec3; deep: number }) {
    const first = this.position.length / 3;
    for (let r = 0; r <= rings; r++) for (let s = 0; s < sides; s++) { const { p, deep } = at(r / rings, s / sides); this.position.push(...p); this.deep.push(clamp(deep, 0, 1)); }
    for (let r = 0; r < rings; r++) for (let s = 0; s < sides; s++) { const a = first + r * sides + s, b = first + r * sides + ((s + 1) % sides); this.index.push(a, b, a + sides, b, b + sides, a + sides); }
  }
  ball(c: Vec3, r: Vec3, deep = 0.9, sides = 9) { this.skin(5, sides, (t, turn) => { const v = -Math.cos(t * Math.PI), w = Math.sin(t * Math.PI), a = turn * Math.PI * 2; return { p: [c[0] + Math.sin(a) * w * r[0], c[1] + v * r[1], c[2] + Math.cos(a) * w * r[2]], deep: deep * (0.75 + 0.25 * v) }; }); }
  /** Sleeve or staff: a tube through points with a radius each; `pleats` give it folds. */
  tube(points: Vec3[], radius: number[], sides = 7, pleats = 0) {
    const place = (t: number): Vec3 => {
      const f = clamp(t, 0, 1) * (points.length - 1), i = Math.min(points.length - 2, Math.floor(f)), u = f - i, q = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]];
      return [0, 1, 2].map((k) => 0.5 * (2 * q[1][k] + (q[2][k] - q[0][k]) * u + (2 * q[0][k] - 5 * q[1][k] + 4 * q[2][k] - q[3][k]) * u * u + (3 * q[1][k] - q[0][k] - 3 * q[2][k] + q[3][k]) * u * u * u)) as Vec3;
    };
    this.skin((points.length - 1) * 3, sides, (t, turn) => {
      const p = place(t), b = place(t + 0.01), o = place(t - 0.01), w = unit([b[0] - o[0], b[1] - o[1], b[2] - o[2]]), up = unit(cross(w, Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), side = cross(up, w);
      const a = turn * Math.PI * 2, f = pleats ? fold(t * pleats + Math.sin(a) * 1.3) : 0, i = Math.min(radius.length - 2, Math.floor(t * (radius.length - 1))), r = mix(radius[i], radius[i + 1], t * (radius.length - 1) - i) * (1 + 0.13 * f) * (t < 0.02 || t > 0.98 ? 0.3 : 1);
      return { p: [0, 1, 2].map((k) => p[k] + (side[k] * Math.cos(a) + up[k] * Math.sin(a)) * r) as Vec3, deep: 0.75 + 0.25 * f };
    });
  }
}
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Height 1, feet at 0, looking along +z. The seed changes how the robe falls and which arm is raised. */
function draped(kind: FigureKind, seed: number): Shape {
  if (kind === 'knight') return knight();
  const c = new Clay(), sway = (y: number) => 0.022 * Math.sin(y * 3.4 + seed) - 0.022 * Math.sin(seed), hand = Math.sin(seed * 7) > 0 ? 1 : -1;
  const wide: V2[] = [[0, 0.185], [0.12, 0.165], [0.35, 0.15], [0.52, 0.142], [0.62, 0.125], [0.74, 0.148], [0.8, 0.138], [0.835, 0.075], [0.86, 0.036], [0.9, 0.032]];
  const thick: V2[] = [[0, 0.165], [0.12, 0.14], [0.35, 0.125], [0.52, 0.118], [0.62, 0.1], [0.74, 0.108], [0.8, 0.082], [0.835, 0.055], [0.86, 0.036], [0.9, 0.032]];
  // Long folds that gather at the belt, a cloak drawn across, one knee pushing forward.
  c.skin(15, 26, (t, turn) => {
    const y = t * 0.9, a = turn * Math.PI * 2, front = Math.cos(a), low = 1 - clamp(y / 0.62, 0, 1), high = clamp((y - 0.62) / 0.1, 0, 1) * (1 - clamp((y - 0.76) / 0.08, 0, 1));
    const long = fold(a * 3.5 + Math.sin(a * 2 + seed) * 1.5 + y * 1.2 + seed), across = fold(a * 1.5 + y * 15 + seed * 2), cloak = clamp((front * 0.6 + Math.sin(a + seed) * 0.5 + 0.35 - y * 0.5) * 4, 0, 1);
    const f = mix(long, across, cloak * 0.55 * (1 - low * 0.55)), size = 0.011 + 0.026 * low + 0.007 * high, knee = 0.035 * Math.exp(-(((a > Math.PI ? a - 2 * Math.PI : a) - 0.55 * hand) ** 2) / 0.16 - (y - 0.33) ** 2 / 0.02);
    const neck = 1 - clamp((y - 0.78) / 0.05, 0, 1), r = f * size * neck + knee + cloak * 0.008 * neck;
    return { p: [Math.sin(a) * (along(wide, y) + r) + sway(y), y, front * (along(thick, y) + r) + 0.01], deep: 0.55 + 0.45 * f * neck + (1 - neck) * 0.1 };
  });
  c.skin(3, 12, (t, turn) => { const a = turn * Math.PI * 2, i = Math.round(t * 3), r = [0.205, 0.215, 0.205, 0][i]; return { p: [Math.sin(a) * r, [-0.012, 0.005, 0.026, 0.026][i], Math.cos(a) * r], deep: 0.7 }; });
  const x = sway(0.92);
  c.ball([x, 0.93, 0.018], [0.04, 0.055, 0.048], 0.9, 10); c.ball([x, 0.925, 0.066], [0.009, 0.014, 0.01], 0.9, 4);
  const hood = (from: number, list: V2[], open: number) => c.skin(7, 14, (t, turn) => { const y = mix(from, 0.995, t), a = turn * Math.PI * 2, gap = clamp(Math.cos(a) * 2.3 - 1.3, 0, 1), f = fold(a * 3.5 + y * 9), r = along(list, y) + 0.005 * f; return { p: [x + Math.sin(a) * r, y, Math.cos(a) * r * (1 - open * gap * (y < 0.975 ? 1 : 0)) * 0.95 - 0.008], deep: 0.72 + 0.25 * f }; });
  if (kind === 'veiled') {
    hood(0.765, [[0.765, 0.128], [0.82, 0.098], [0.87, 0.066], [0.93, 0.057], [0.97, 0.044], [0.995, 0.004]], 0.42);
    for (const s of [-1, 1]) { c.tube([[s * 0.13 + x, 0.765, 0], [s * 0.185, 0.64, 0.045], [s * 0.1, 0.625, 0.125], [s * 0.022, 0.7, 0.158]], [0.044, 0.05, 0.047, 0.026], 7, 6); c.ball([s * 0.011 + x * 0.5, 0.735, 0.165], [0.011, 0.034, 0.014], 0.95, 6); }
    return c;
  }
  c.ball([x, 0.885, 0.042], [0.028, 0.042, 0.024], 0.8, 8); // beard
  if (kind === 'bishop') c.skin(5, 14, (t, turn) => { const a = turn * Math.PI * 2; return { p: [x + Math.sin(a) * along([[0, 0.043], [0.45, 0.05], [1, 0.003]], t), 0.955 + t * 0.105, Math.cos(a) * along([[0, 0.046], [0.5, 0.034], [1, 0.004]], t) + 0.008], deep: 0.92 }; });
  else hood(0.8, [[0.8, 0.09], [0.86, 0.06], [0.94, 0.057], [0.995, 0.006]], 0.5);
  // One arm is raised, the other holds a staff or a book.
  const s = hand, lift = 0.05 * Math.sin(seed * 3);
  c.tube([[-0.13 * s + x, 0.765, 0], [-0.205 * s, 0.665, 0.05], [-0.175 * s, 0.72 + lift, 0.135], [-0.155 * s, 0.785 + lift, 0.165]], [0.044, 0.054, 0.045, 0.019], 7, 6); c.ball([-0.15 * s, 0.815 + lift, 0.17], [0.014, 0.034, 0.012], 0.95, 6);
  c.tube([[0.13 * s + x, 0.765, 0], [0.2 * s, 0.63, 0.04], [0.175 * s, 0.6, 0.125], [0.165 * s, 0.625, 0.155]], [0.044, 0.056, 0.048, 0.024], 7, 6); c.ball([0.165 * s, 0.64, 0.162], [0.02, 0.024, 0.018], 0.95, 6);
  if (kind === 'bishop') c.tube([[0.172 * s, 0, 0.165], [0.166 * s, 0.98, 0.163], [0.17 * s, 1.05, 0.165], [0.2 * s, 1.08, 0.168], [0.215 * s, 1.045, 0.168]], [0.009, 0.009, 0.01, 0.01, 0.006], 6);
  else c.skin(1, 4, (t, turn) => { const a = (turn + 0.125) * Math.PI * 2; return { p: [0.165 * s + Math.sign(Math.sin(a)) * 0.045, 0.615 + (Math.cos(a) > 0 ? 0.105 : 0), 0.15 + t * 0.035], deep: 0.85 }; });
  return c;
}

/** A man in armour: tunic, helmet, shield at his side, sword upright. Only an outline, not a copy of a real figure. */
function knight(): Shape {
  const c = new Clay();
  for (const s of [-1, 1]) { c.tube([[s * 0.075, 0, s > 0 ? 0.05 : -0.01], [s * 0.07, 0.25, 0.02], [s * 0.055, 0.47, 0]], [0.038, 0.045, 0.062], 5); c.ball([s * 0.08, 0.018, s > 0 ? 0.085 : 0.025], [0.032, 0.022, 0.07], 0.8, 5); }
  const wide: V2[] = [[0.34, 0.155], [0.46, 0.13], [0.56, 0.105], [0.66, 0.135], [0.76, 0.15], [0.8, 0.12], [0.835, 0.045], [0.87, 0.036]], thick: V2[] = [[0.34, 0.125], [0.46, 0.105], [0.56, 0.085], [0.66, 0.112], [0.76, 0.1], [0.8, 0.075], [0.835, 0.042], [0.87, 0.036]];
  c.skin(8, 12, (t, turn) => { const y = 0.34 + t * 0.53, a = turn * Math.PI * 2, skirt = clamp((0.54 - y) / 0.16, 0, 1), f = fold(a * 4 + 0.4) * skirt; return { p: [Math.sin(a) * (along(wide, y) + 0.016 * f), y, Math.cos(a) * (along(thick, y) + 0.016 * f)], deep: 0.75 + 0.25 * f }; });
  c.ball([0, 0.915, 0.012], [0.05, 0.062, 0.058], 0.95, 7); c.tube([[0, 0.9, 0.066], [0, 0.93, 0.074], [0, 0.965, 0.045]], [0.012, 0.02, 0.01], 5); c.tube([[0, 0.955, 0.03], [0, 1, -0.012], [0, 0.96, -0.075], [0, 0.87, -0.1]], [0.012, 0.02, 0.026, 0.01], 5);
  for (const s of [-1, 1]) c.ball([s * 0.148, 0.765, 0], [0.056, 0.05, 0.056], 0.9, 5);
  c.tube([[-0.15, 0.75, 0], [-0.215, 0.62, 0.02], [-0.18, 0.6, 0.13]], [0.042, 0.038, 0.028], 5); c.ball([-0.178, 0.605, 0.145], [0.025, 0.03, 0.025], 0.9, 5);
  c.tube([[-0.178, 0.5, 0.15], [-0.178, 1.12, 0.15]], [0.013, 0.005], 4); c.tube([[-0.24, 0.65, 0.15], [-0.116, 0.65, 0.15]], [0.01, 0.01], 4);
  c.tube([[0.15, 0.75, 0], [0.215, 0.6, 0.01], [0.215, 0.47, 0.07]], [0.042, 0.038, 0.028], 5);
  // The shield stands on the ground, pointed below and curved a little.
  c.skin(4, 8, (t, turn) => { const y = 0.02 + t * 0.44, half = 0.115 * Math.min(1, Math.sqrt(t * 1.9 + 0.01)), a = turn * Math.PI * 2, u = Math.sin(a) * half * (t > 0.99 ? 0.96 : 1); return { p: [0.23 + u, y, 0.11 - (u / 0.115) ** 2 * 0.03 + Math.cos(a) * 0.012], deep: 0.95 }; });
  return c;
}

const cachedFigures = new Map<string, Shape>();
export function figure(out: Out, f: Figure) {
  const name = `${f.kind},${f.seed}`; let shape = cachedFigures.get(name);
  if (!shape) cachedFigures.set(name, shape = draped(f.kind, f.seed));
  place(out, shape, f.at, f.height, Math.atan2(f.facing[0], f.facing[1]), f.tint, f.stone);
}

/** Puts a shape of height 1 into the world: smooth normals, dirt where rain does not reach. */
function place(out: Out, { position: p, deep, index }: Shape, at: Vec3, size: number, turn: number, tint: Vec3, stone: Kind) {
  const n = p.length / 3, c = Math.cos(turn), s = Math.sin(turn), position = new Float32Array(n * 3), normal = new Float32Array(n * 3), open = new Uint8Array(n), color = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) { const x = p[i * 3] * size, z = p[i * 3 + 2] * size; position.set([at[0] + x * c + z * s, at[1] + p[i * 3 + 1] * size, at[2] - x * s + z * c], i * 3); }
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, d] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], m = cross([position[b] - position[a], position[b + 1] - position[a + 1], position[b + 2] - position[a + 2]], [position[d] - position[a], position[d + 1] - position[a + 1], position[d + 2] - position[a + 2]]);
    for (const v of [a, b, d]) for (let k = 0; k < 3; k++) normal[v + k] += m[k];
  }
  for (let i = 0; i < n; i++) {
    const m = unit([normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]]); normal.set(m, i * 3);
    // Black crust sits in folds and under ledges, rain keeps the upper sides lighter. Slow waves stand in for old repairs.
    const wave = Math.sin(position[i * 3] * 3.1 + position[i * 3 + 1] * 1.7) * Math.sin(position[i * 3 + 2] * 2.7 - position[i * 3 + 1] * 2.3), light = clamp(0.38 + 0.62 * deep[i] + 0.2 * m[1] + 0.1 * wave, 0.28, 1.2);
    open[i] = Math.round(255 * clamp((0.35 + 0.65 * deep[i]) * (0.82 + 0.18 * m[1]), 0.2, 1)); for (let k = 0; k < 3; k++) color[i * 3 + k] = Math.min(255, Math.round(tint[k] * light));
  }
  out.add({ kind: stone, position, normal, open, tint: color, index: Uint32Array.from(index) });
}

// --- Scans -------------------------------------------------------------------------------------------------------------------

interface Scan { record: number; file: string; md5: string; /** Turn that makes it look along +z, in radians. */ turn: number; /** Has its own pedestal. */ whole: boolean }
/** Name on the map -> scan of the same saint. */
const SCANS: Record<string, Scan> = {
  'svatý Jan Nepomucký': { record: 21569632, file: '6dc31be7710c45d9a9075f4cf89d3efe_normalized-0.250.glb', md5: '759a0f2146fbedbc72372f78cb6c80dd', turn: 0, whole: true },
  'svatý František Xaverský': { record: 21646406, file: '073d70971465494bb7f48d51c4846f7a_normalized-0.250.glb', md5: 'dc47e8bef8af4a1f12febad5ef59b53b', turn: 0, whole: false },
  'svatý Antonín Paduánský': { record: 21489222, file: '3a9e6927c57345a6a7f335e3709496ae_normalized-0.250.glb', md5: '3d053517c62ffab55bef1a36d14038e3', turn: 0, whole: false },
};
const CACHE = new URL('../../.cache/near/scans/', import.meta.url), TRIANGLES = 3800;

/** Downloads a scan once, reduces it once, and returns it with height 1, feet at 0 and its middle over 0. */
export async function scan({ record, file, md5 }: Scan): Promise<Shape> {
  await mkdir(CACHE, { recursive: true });
  const small = new URL(`${file}.${TRIANGLES}.json`, CACHE), raw = new URL(file, CACHE);
  if (existsSync(small)) return JSON.parse(await readFile(small, 'utf8'));
  if (!existsSync(raw)) {
    const response = await fetch(`https://zenodo.org/api/records/${record}/files/${file}/content`);
    if (!response.ok) throw new Error(`Zenodo ${record}: HTTP ${response.status}`);
    await writeFile(raw, Buffer.from(await response.arrayBuffer()));
  }
  const data = await readFile(raw);
  if (createHash('md5').update(data).digest('hex') !== md5) throw new Error(`${file} is not the file that was checked`);
  const { position, index } = await readGlb(data), same = new Map<string, number>(), points: number[] = [];
  const low: Vec3 = [Infinity, Infinity, Infinity], high: Vec3 = [-Infinity, -Infinity, -Infinity];
  position.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], v); high[i % 3] = Math.max(high[i % 3], v); });
  const size = high[1] - low[1], weld = (i: number) => { const p = [(position[i * 3] - (low[0] + high[0]) / 2) / size, (position[i * 3 + 1] - low[1]) / size, (position[i * 3 + 2] - (low[2] + high[2]) / 2) / size].map((v) => Math.round(v * 2000) / 2000), key = p.join(); let at = same.get(key); if (at === undefined) { same.set(key, at = points.length / 3); points.push(...p); } return at; };
  const triangles: number[][][] = [];
  for (let t = 0; t < index.length; t += 3) { const c = [weld(index[t]), weld(index[t + 1]), weld(index[t + 2])]; if (c[0] !== c[1] && c[1] !== c[2] && c[0] !== c[2]) triangles.push(c.map((v) => [v, 0])); }
  const kept: number[][][] = simplify(Float64Array.from(points), triangles, TRIANGLES), used = new Map<number, number>(), out: Shape = { position: [], deep: [], index: [] };
  for (const t of kept) for (const [v] of t) { let at = used.get(v); if (at === undefined) { used.set(v, at = out.position.length / 3); out.position.push(points[v * 3], points[v * 3 + 1], points[v * 3 + 2]); out.deep.push(1); } out.index.push(at); }
  hollows(out);
  await writeFile(small, JSON.stringify(out));
  return out;
}

/** How deep a point lies between its neighbours: folds see little sky. */
function hollows({ position: p, deep, index }: Shape) {
  const n = p.length / 3, mean = new Float64Array(n * 3), count = new Float64Array(n), normal = new Float64Array(n * 3);
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]], at = (i: number): Vec3 => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], [a, b, c] = v.map(at), m = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    v.forEach((i, k) => { for (const o of [v[(k + 1) % 3], v[(k + 2) % 3]]) { count[i]++; for (let j = 0; j < 3; j++) mean[i * 3 + j] += p[o * 3 + j]; } for (let j = 0; j < 3; j++) normal[i * 3 + j] += m[j]; });
  }
  for (let i = 0; i < n; i++) { const m = unit([normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]]); let d = 0; for (let k = 0; k < 3; k++) d += (mean[i * 3 + k] / count[i] - p[i * 3 + k]) * m[k]; deep[i] = clamp(0.85 - d * 60, 0.15, 1); }
}

/** The first mesh of a GLB with Draco inside, turned as its nodes say. */
async function readGlb(data: Buffer): Promise<{ position: Float32Array; index: Uint32Array }> {
  const length = data.readUInt32LE(12), gltf = JSON.parse(data.subarray(20, 20 + length).toString()), body = data.subarray(28 + length), packed = gltf.meshes[0].primitives[0].extensions.KHR_draco_mesh_compression, view = gltf.bufferViews[packed.bufferView];
  const require = createRequire(import.meta.url), box: Record<string, any> = { module: { exports: {} }, exports: {}, require, __dirname: '.', __filename: 'draco.js', process, console, performance, WebAssembly, TextDecoder };
  vm.runInNewContext(readFileSync(new URL('../../node_modules/three/examples/jsm/libs/draco/draco_decoder.js', import.meta.url), 'utf8') + ';module.exports = DracoDecoderModule;', box);
  const draco = await box.module.exports({}), buffer = new draco.DecoderBuffer(), decoder = new draco.Decoder(), mesh = new draco.Mesh(), bytes = body.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  buffer.Init(new Int8Array(bytes), bytes.length);
  const status = decoder.DecodeBufferToMesh(buffer, mesh); if (!status.ok()) throw new Error(status.error_msg());
  const values = new draco.DracoFloat32Array(), position = new Float32Array(mesh.num_points() * 3), face = new draco.DracoInt32Array(), index = new Uint32Array(mesh.num_faces() * 3);
  decoder.GetAttributeFloatForAllPoints(mesh, decoder.GetAttributeByUniqueId(mesh, packed.attributes.POSITION), values);
  for (let i = 0; i < position.length; i++) position[i] = values.GetValue(i);
  for (let f = 0; f < mesh.num_faces(); f++) { decoder.GetFaceFromMesh(mesh, f, face); for (let k = 0; k < 3; k++) index[f * 3 + k] = face.GetValue(k); }
  // From the mesh up to the root: scale, turn, move.
  for (let node = gltf.nodes.findIndex((n: any) => n.mesh === 0); node >= 0; node = gltf.nodes.findIndex((n: any) => n.children?.includes(node))) {
    const { scale: s = [1, 1, 1], rotation: [x, y, z, w] = [0, 0, 0, 1], translation: t = [0, 0, 0], matrix } = gltf.nodes[node];
    for (let i = 0; i < position.length; i += 3) {
      const v: Vec3 = [position[i] * s[0], position[i + 1] * s[1], position[i + 2] * s[2]];
      if (matrix) { for (let k = 0; k < 3; k++) position[i + k] = matrix[k] * v[0] + matrix[4 + k] * v[1] + matrix[8 + k] * v[2] + matrix[12 + k]; continue; }
      const a = cross([x, y, z], v), b = cross([x, y, z], [a[0] + w * v[0], a[1] + w * v[1], a[2] + w * v[2]]);
      for (let k = 0; k < 3; k++) position[i + k] = v[k] + 2 * b[k] + t[k];
    }
  }
  return { position, index };
}

// --- The bridge --------------------------------------------------------------------------------------------------------------

/** Old sandstone, black from the air of the city. Cooler than it looks by day, because the game lights it with an orange evening sun. */
const STONE: Vec3 = [72, 76, 78], PEDESTAL: Vec3 = [78, 81, 83], FOOT = 2.35;

/** Name on the map of the knight who stands on a pillar of his own beside the bridge. */
export const KNIGHT = 'Bruncvík';
/** Middle, size and top of that pillar, read from the photographed heights: the lump ends about 14.7 m high. */
const PILLAR = { x: -313, z: -16.1, turn: 0.245, half: [1.55, 1.3], top: 12.1, tip: 14.8 };

function pillar(site: Site, out: Out, g: Ground) {
  const { x, z, turn, half: [u, v], top, tip } = PILLAR, foot = site.heights.ground(x, z) - 0.6, high = top - foot, stand = new Mason('sandstone', PEDESTAL);
  stand.block(x, z, turn, u, v, foot, [[0.35, 0], [0.35, 1.4], [0.18, 1.6], [0.12, high - 2.6], [0.3, high - 2.3], [0.3, high - 2.05], [0.05, high - 1.9], [-0.35, high - 1.85], [-0.35, high - 0.35], [-0.18, high - 0.2], [-0.18, high - 0.05], [-0.3, high]]);
  stand.give(out);
  figure(out, { kind: 'knight', seed: 1, at: [x, top, z], height: tip - top, facing: [Math.sin(turn), -Math.cos(turn)], tint: STONE, stone: 'darkstone' });
  for (let i = -3.75; i <= 3.75; i += 0.5) for (let j = -3.75; j <= 3.75; j += 0.5) if (Math.hypot(i, j) < 3.6 && !g.bridge(x + i, z + j)) out.cut(x + i, z + j, foot + 0.4, tip + 3);
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const a = Math.abs(i * Math.cos(turn) + j * Math.sin(turn)), b = Math.abs(j * Math.cos(turn) - i * Math.sin(turn)); if (!g.bridge(x + i, z + j) && !g.water(x + i, z + j)) out.stand(x + i, z + j, a < 0.6 && b < 0.6 ? tip : a < u + 0.2 && b < v + 0.2 ? top - 1.85 : g.height(x + i, z + j)); }
}

export const build: Build = async (site, out) => {
  let number = 0;
  for (const { at: [mx, mz], name } of site.map.points.statues) {
    if (!site.wanted(mx, mz)) continue;
    const g = await groundAt(site, mx, mz);
    if (name === KNIGHT) { pillar(site, out, g); continue; }
    // Inwards is where most of the deck lies.
    let cx = 0, cz = 0, count = 0, close = Infinity;
    for (let i = -10; i <= 10; i += 0.5) for (let j = -10; j <= 10; j += 0.5) if (Math.hypot(i, j) < 10 && g.bridge(mx + i, mz + j)) { cx += i; cz += j; count++; close = Math.min(close, Math.hypot(i, j)); }
    if (count < 60 || close > 4.5) continue;
    const l = Math.hypot(cx, cz) || 1, inward: V2 = [cx / l, cz / l], side: V2 = [-inward[1], inward[0]], turn = Math.atan2(side[1], side[0]);
    let edge = 0; while (edge < 6 && !g.bridge(mx + inward[0] * edge, mz + inward[1] * edge)) edge += 0.25;
    const deck = g.height(mx + inward[0] * (edge + 1.5), mz + inward[1] * (edge + 1.5));

    // Where the photographed group really stands, how wide and how high it is.
    let sx = 0, sz = 0, cells = 0, tip = -Infinity; const us: number[] = [];
    for (let i = -3.5; i <= 3.5; i += 0.25) for (let j = -3.5; j <= 3.5; j += 0.25) {
      const x = mx + i, z = mz + j, y = g.height(x, z) + g.above(x, z);
      if (Math.hypot(i, j) > 3.5 || g.tree(x, z) || y < deck + 2.4 || y > deck + 9.5) continue;
      sx += i; sz += j; cells++; tip = Math.max(tip, y); us.push(i * side[0] + j * side[1]);
    }
    number++;
    const seen = cells > 8, x = mx + (seen ? sx / cells : 0), z = mz + (seen ? sz / cells : 0), around = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => site.heights.surface(x + i, z + j))).filter((y) => y > deck + 2.4 && y < deck + 9.5); us.sort((a, b) => a - b);
    // The heights the game has used so far decide, not a stray peak of the fine mesh.
    const top = around.length ? Math.max(...around) : seen ? tip : deck + 5;
    const width = seen ? clamp(us[Math.floor(us.length * 0.95)] - us[Math.floor(us.length * 0.05)], 0.9, 4.2) : 1.4, half = clamp(width / 2 + 0.15, 0.75, 1.9), depth = 0.78;
    const found = SCANS[name ?? ''], stand = new Mason('sandstone', PEDESTAL), below = g.water(x, z) || g.bridge(x, z) ? -9 : Math.min(-1, site.heights.ground(x, z) - deck - 0.5);
    // Head of the pier, wide enough to reach the parapet, then the moulded pedestal.
    const reach = Math.max(depth + 0.35, edge + 0.2 - ((x - mx) * inward[0] + (z - mz) * inward[1])), back = depth + 0.35, mid = (reach - back) / 2;
    stand.block(x + inward[0] * mid, z + inward[1] * mid, turn, half + 0.55, (reach + back) / 2, deck + below, [[-0.12, 0], [-0.12, -0.75 - below], [0.06, -0.55 - below], [0.06, 0.06 - below], [0, 0.12 - below]]);
    if (found?.whole) place(out, await scan(found), [x, deck + 0.1, z], Math.max(3.5, top - deck - 0.1), Math.atan2(inward[0], inward[1]) + found.turn, STONE, 'darkstone');
    else {
      stand.block(x, z, turn, half, depth, deck, [[0.2, 0.1], [0.2, 0.36], [0.05, 0.52], [0, 0.56], [0, FOOT - 0.55], [0.05, FOOT - 0.5], [0.18, FOOT - 0.34], [0.2, FOOT - 0.18], [0.08, FOOT - 0.12], [0, FOOT - 0.1], [0, FOOT]]);
      const tall = clamp(top - deck - FOOT, 1.7, 4.8), y = deck + FOOT;
      if (found) place(out, await scan(found), [x, y, z], tall, Math.atan2(inward[0], inward[1]) + found.turn, STONE, 'darkstone');
      else {
        const kinds: FigureKind[] = ['bishop', 'monk', 'veiled'], n = width > 2.6 ? 3 : width > 1.7 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const u = n === 1 ? 0 : n === 2 ? (k ? 0.42 : -0.4) * width * 0.8 : [0, -0.36, 0.37][k] * width, h = k ? tall * (0.62 + 0.09 * ((number + k) % 3)) : tall, look: V2 = [inward[0] - side[0] * u * 0.25, inward[1] - side[1] * u * 0.25];
          figure(out, { kind: kinds[(number + k * 2) % 3], seed: 0.7 + number * 1.31 + k * 2.17, at: [x + side[0] * u - inward[0] * 0.1, y, z + side[1] * u - inward[1] * 0.1], height: kinds[(number + k * 2) % 3] === 'bishop' ? h / 1.06 : h, facing: look, tint: STONE, stone: 'darkstone' });
        }
      }
    }
    stand.give(out);

    // The photo goes; the pigeon and its hits keep the old outline: tip in the middle, pedestal around.
    for (let i = -3.75; i <= 3.75; i += 0.5) for (let j = -3.75; j <= 3.75; j += 0.5) if (Math.hypot(i, j) < 3.6) out.cut(x + i, z + j, deck - 0.8, Math.max(top, deck + 3) + 1.2);
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      const u = Math.abs(i * side[0] + j * side[1]), v = i * inward[0] + j * inward[1], px = x + i, pz = z + j;
      if (u < half + 0.4 && v > -back - 0.3 && v < reach && !g.bridge(px, pz)) out.stand(px, pz, u < half && Math.abs(v) < depth ? deck + FOOT : deck + 0.1);
    }
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const px = Math.floor(x) + i + 0.5, pz = Math.floor(z) + j + 0.5; if (Math.hypot(px - x, pz - z) < 0.75) out.stand(px, pz, top); }
  }
};
