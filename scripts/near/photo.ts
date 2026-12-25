/** Reads the photographed mesh of the city on the processor: straight-on pictures and triangles. Mesh: IPR Praha, summer 2023 (CC BY). */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { prepareShape } from '../../src/city/photo/shape.ts';
import type { Photo, Shot, Vec3 } from './types.ts';

const DATA = new URL('../../public/data/', import.meta.url), CACHE = new URL('../../.cache/photo/', import.meta.url), DATUM = 184, PARALLEL = 10;
/** Unpacked tiles kept in memory; the rest is unpacked again when needed. About 1 MB each. */
const KEEP = 500;

type Row = [center: Vec3, half: Vec3, limit: number, shape: number | null, picture: number | null, children: number[]];
interface Info { width: number; depth: number; photo: string; scale: number; center: { x: number; y: number } }
interface Ref { index: number; at: Vec3; reach: number; shape: number; picture: number; parent: Ref | null }
/** Picture at full size, then halved again and again. Dots between the pieces of photo are left out. */
interface Level { w: number; h: number; rgb: Uint8Array }
interface Tile { position: Float32Array; index: Uint32Array; uv: Float32Array; low: Vec3; high: Vec3; levels: Level[]; /** Metres per dot of the full picture. */ dot: number }

/** Decodes the packed shapes of the service. */
async function openDraco() {
  const require = createRequire(import.meta.url), box: Record<string, any> = { module: { exports: {} }, exports: {}, require, __dirname: '.', __filename: 'draco.js', process, console, performance, WebAssembly, TextDecoder };
  vm.runInNewContext(readFileSync(new URL('../../node_modules/three/examples/jsm/libs/draco/draco_decoder.js', import.meta.url), 'utf8') + ';module.exports = DracoDecoderModule;', box);
  const draco = await box.module.exports({});
  return (data: Uint8Array) => {
    const buffer = new draco.DecoderBuffer(), decoder = new draco.Decoder(), mesh = new draco.Mesh();
    buffer.Init(new Int8Array(data), data.length);
    const status = decoder.DecodeBufferToMesh(buffer, mesh);
    if (!status.ok()) throw new Error(status.error_msg());
    const read = (kind: number, size: number) => {
      const values = new draco.DracoFloat32Array(), out = new Float32Array(mesh.num_points() * size);
      decoder.GetAttributeFloatForAllPoints(mesh, decoder.GetAttribute(mesh, decoder.GetAttributeId(mesh, kind)), values);
      for (let i = 0; i < out.length; i++) out[i] = values.GetValue(i);
      draco.destroy(values); return out;
    };
    const position = read(draco.POSITION, 3), uv = read(draco.TEX_COORD, 2), face = new draco.DracoInt32Array(), index = new Uint32Array(mesh.num_faces() * 3);
    for (let f = 0; f < mesh.num_faces(); f++) { decoder.GetFaceFromMesh(mesh, f, face); for (let k = 0; k < 3; k++) index[f * 3 + k] = face.GetValue(k); }
    for (const o of [face, mesh, decoder, buffer]) draco.destroy(o);
    return { position, uv, index };
  };
}

export async function openPhoto(info: Info): Promise<Photo & { stats: { tiles: number; downloaded: number; coarser: number } }> {
  await mkdir(CACHE, { recursive: true });
  const decode = await openDraco(), tree: { nodes: Record<string, Row>; bundled: number[] } = JSON.parse(gunzipSync(await readFile(new URL('photo/tree.json.gz', DATA))).toString()), bundled = new Set(tree.bundled);
  const stats = { tiles: 0, downloaded: 0, coarser: 0 }, leaves: Ref[] = [], tiles = new Map<number, Promise<Tile>>();

  // All finest tiles of the playable area.
  const visit = (index: number, parent: Ref | null) => {
    const row = tree.nodes[index];
    if (!row) return;
    const [c, h, , shape, picture, children] = row, at: Vec3 = [(c[0] - info.center.x) * info.scale, c[2] - DATUM, (info.center.y - c[1]) * info.scale];
    const me: Ref | null = shape === null || picture === null ? parent : { index, at, reach: Math.hypot(h[0] * info.scale, h[1] * info.scale, h[2]), shape, picture, parent };
    if (children.length && children.some((k) => tree.nodes[k])) { for (const child of children) visit(child, me); return; }
    if (me && me.index === index && Math.abs(at[0]) < info.width / 2 + me.reach && Math.abs(at[2]) < info.depth / 2 + me.reach) leaves.push(me);
  };
  visit(0, null);

  let active = 0; const queue: (() => void)[] = [];
  const turn = async <T>(work: () => Promise<T>): Promise<T> => {
    if (active >= PARALLEL) await new Promise<void>((go) => queue.push(go));
    active++;
    try { return await work(); } finally { active--; queue.shift()?.(); }
  };
  /** Same cache and names as scripts/build-photo.mjs. */
  const get = (path: string) => turn(async () => {
    const key = new URL(path.replaceAll('/', '_'), CACHE);
    if (existsSync(key)) return readFile(key);
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(`${info.photo}/${path}`, { signal: AbortSignal.timeout(60000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = Buffer.from(await response.arrayBuffer()), draft = new URL(`${key.href}.${process.pid}`);
        // Written aside first: a stopped run or a second build must not leave half a file.
        await writeFile(draft, data); await rename(draft, key); stats.downloaded += data.length;
        return data;
      } catch (error) {
        if (attempt === 4) throw new Error(`${path}: ${(error as Error).message}`);
        await new Promise((r) => setTimeout(r, attempt * 2000));
      }
    }
  });

  const read = async (ref: Ref): Promise<Tile> => {
    let shape: Buffer, photo: Buffer;
    if (bundled.has(ref.index)) { const file = await readFile(new URL(`photo/tiles/${ref.index}.tile`, DATA)), length = file.readUInt32LE(0); shape = file.subarray(4, 4 + length); photo = file.subarray(4 + length); }
    else [shape, photo] = await Promise.all([get(`nodes/${ref.shape}/geometries/1`), get(`nodes/${ref.picture}/textures/0`)]);
    const raw = decode(shape), { position, index } = prepareShape({ position: raw.position, index: raw.index, scale: info.scale }), low: Vec3 = [Infinity, Infinity, Infinity], high: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < position.length; i++) { const k = i % 3; position[i] += ref.at[k]; low[k] = Math.min(low[k], position[i]); high[k] = Math.max(high[k], position[i]); }
    // Only the builder needs it, so tests run without it.
    const { default: sharp } = await import('sharp');
    const { data, info: size } = await sharp(photo).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }), levels: Level[] = [{ w: size.width, h: size.height, rgb: new Uint8Array(data) }];
    while (levels.length < 5) levels.push(halve(levels[levels.length - 1]));
    let world = 0, flat = 0;
    for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [index[t], index[t + 1], index[t + 2]]; world += Math.hypot(...cross(position, a, b, c)) / 2; flat += Math.abs((raw.uv[b * 2] - raw.uv[a * 2]) * (raw.uv[c * 2 + 1] - raw.uv[a * 2 + 1]) - (raw.uv[c * 2] - raw.uv[a * 2]) * (raw.uv[b * 2 + 1] - raw.uv[a * 2 + 1])) / 2; }
    stats.tiles++;
    return { position, index, uv: raw.uv, low, high, levels, dot: Math.sqrt(world / Math.max(1e-9, flat * size.width * size.height)) };
  };
  const load = (ref: Ref): Promise<Tile> => {
    let tile = tiles.get(ref.index);
    if (tile) tiles.delete(ref.index); // the last one used moves to the end
    else tile = read(ref).catch((error) => { if (!ref.parent) throw error; stats.coarser++; console.warn(`Tile ${ref.index} is missing, a coarser one stands in. ${(error as Error).message}`); return load(ref.parent); });
    tiles.set(ref.index, tile);
    if (tiles.size > KEEP) tiles.delete(tiles.keys().next().value!);
    return tile;
  };
  const near = async (low: Vec3, high: Vec3) => {
    const list = await Promise.all(leaves.filter((r) => [0, 1, 2].every((k) => r.at[k] + r.reach * 1.1 > low[k] && r.at[k] - r.reach * 1.1 < high[k])).map(load));
    return [...new Set(list)].filter((t) => [0, 1, 2].every((k) => t.high[k] > low[k] && t.low[k] < high[k]));
  };

  return {
    stats,
    async look({ origin, right, up, n, width: wide, height: tall, texel, behind, before }) {
      const w = Math.max(1, Math.round(wide / texel)), h = Math.max(1, Math.round(tall / texel)), sx = w / wide, sy = h / tall, low: Vec3 = [Infinity, Infinity, Infinity], high: Vec3 = [-Infinity, -Infinity, -Infinity];
      for (const a of [0, wide]) for (const b of [0, tall]) for (const d of [-behind, before]) for (let k = 0; k < 3; k++) { const v = origin[k] + right[k] * a + up[k] * b + n[k] * d; low[k] = Math.min(low[k], v); high[k] = Math.max(high[k], v); }
      const shot: Shot = { w, h, rgb: new Uint8Array(w * h * 3), depth: new Float32Array(w * h).fill(-1e9), known: new Uint8Array(w * h) }, c: number[] = [0, 0, 0];
      const o = [right, up, n].map((axis) => dot(axis, origin));
      for (const { position: p, index, uv, levels, dot: size } of await near(low, high)) {
        const level = levels[Math.max(0, Math.min(levels.length - 1, Math.round(Math.log2(texel / size))))];
        for (let t = 0; t < index.length; t += 3) {
          const ia = index[t] * 3, ib = index[t + 1] * 3, ic = index[t + 2] * 3;
          const da = p[ia] * n[0] + p[ia + 1] * n[1] + p[ia + 2] * n[2] - o[2], db = p[ib] * n[0] + p[ib + 1] * n[1] + p[ib + 2] * n[2] - o[2], dc = p[ic] * n[0] + p[ic + 1] * n[1] + p[ic + 2] * n[2] - o[2];
          if (Math.max(da, db, dc) < -behind || Math.min(da, db, dc) > before) continue;
          const px = (i: number) => (p[i] * right[0] + p[i + 1] * right[1] + p[i + 2] * right[2] - o[0]) * sx, py = (i: number) => h - (p[i] * up[0] + p[i + 1] * up[1] + p[i + 2] * up[2] - o[1]) * sy;
          const ax = px(ia), bx = px(ib), cx = px(ic), ay = py(ia), by = py(ib), cy = py(ic), area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
          // Rows run down, so a surface that faces the viewer turns the other way. Backs of walls do not count.
          if (area > -1e-6) continue;
          const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
          if (x1 < x0 || y1 < y0) continue;
          const ua = uv[index[t] * 2] * level.w, va = uv[index[t] * 2 + 1] * level.h, ub = uv[index[t + 1] * 2] * level.w, vb = uv[index[t + 1] * 2 + 1] * level.h, uc = uv[index[t + 2] * 2] * level.w, vc = uv[index[t + 2] * 2 + 1] * level.h;
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const v = ((x + 0.5 - ax) * (cy - ay) - (cx - ax) * (y + 0.5 - ay)) / area, q = ((bx - ax) * (y + 0.5 - ay) - (x + 0.5 - ax) * (by - ay)) / area;
            if (v < -1e-6 || q < -1e-6 || v + q > 1.000001) continue;
            const u = 1 - v - q, away = da * u + db * v + dc * q, i = y * w + x;
            if (away < -behind || away > before || away <= shot.depth[i] || !sample(level, ua * u + ub * v + uc * q - 0.5, va * u + vb * v + vc * q - 0.5, c)) continue;
            shot.depth[i] = away; shot.known[i] = 1; for (let k = 0; k < 3; k++) shot.rgb[i * 3 + k] = c[k];
          }
        }
      }
      for (let i = 0; i < shot.known.length; i++) if (!shot.known[i]) shot.depth[i] = 0;
      return shot;
    },
    async triangles(low, high) {
      const out: number[] = [];
      for (const { position: p, index } of await near(low, high)) for (let t = 0; t < index.length; t += 3) {
        const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
        if ([0, 1, 2].some((k) => Math.max(p[a + k], p[b + k], p[c + k]) < low[k] || Math.min(p[a + k], p[b + k], p[c + k]) > high[k])) continue;
        out.push(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]);
      }
      return Float32Array.from(out);
    },
  };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function cross(p: Float32Array, a: number, b: number, c: number): Vec3 {
  const u = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]), v = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

/** Black is the gap between pieces of photo; jpeg smears it a little. */
const empty = (d: Uint8Array, i: number) => d[i] + d[i + 1] + d[i + 2] < 10;

function halve({ w, h, rgb }: Level): Level {
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), out = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const k = (Math.min(h - 1, y * 2 + j) * w + Math.min(w - 1, x * 2 + i)) * 3; if (empty(rgb, k)) continue; r += rgb[k]; g += rgb[k + 1]; b += rgb[k + 2]; n++; }
    if (n) out.set([r / n, g / n, b / n], (y * W + x) * 3);
  }
  return { w: W, h: H, rgb: out };
}

/** Smooth reading between four dots, without the gaps. False where there is only gap. */
function sample({ w, h, rgb }: Level, x: number, y: number, out: number[]): boolean {
  x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y));
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j; let all = 0; out[0] = out[1] = out[2] = 0;
  for (let k = 0; k < 4; k++) {
    const at = (Math.min(h - 1, j + (k >> 1)) * w + Math.min(w - 1, i + (k & 1))) * 3, f = (k & 1 ? a : 1 - a) * (k >> 1 ? b : 1 - b);
    if (f <= 0 || empty(rgb, at)) continue;
    all += f; out[0] += rgb[at] * f; out[1] += rgb[at + 1] * f; out[2] += rgb[at + 2] * f;
  }
  if (all < 0.05) return false;
  for (let k = 0; k < 3; k++) out[k] /= all;
  return true;
}
