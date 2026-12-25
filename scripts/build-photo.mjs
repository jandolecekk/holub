// Prepares the photographed mesh of the city: a coarse copy to start with, and the heights the pigeon lands on.
// Run after build-city.mjs with `npm run data:photo`. Mesh: IPR Praha, summer 2023 (CC BY).
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const DATA = new URL('../public/data/', import.meta.url), OUT = new URL('photo/', DATA), CACHE = new URL('../.cache/photo/', import.meta.url);
const info = JSON.parse(await readFile(new URL('city.json', DATA))), map = JSON.parse(await readFile(new URL('map.json', DATA)));
const { width, depth, scale, center } = info, DATUM = 184, PER_PAGE = 64;

/** The rough town around, then finer levels inside, and the finest ones along the way most people fly. */
const AROUND = [{ within: 600, level: 11 }, { within: 4000, level: 10 }], INSIDE = 13, MEASURE = 15, DEEPEST = 16;
/** Old Town Square, Charles Bridge, Malá Strana. Metres east and south of the centre. */
const ROUTE = [[560, -90], [470, -30], [400, 40], [230, 40], [30, 10], [-250, -5], [-430, -55], [-620, -90]], FINE = { 14: 320, 15: 90, 16: 12 };
/** Tall things outside the area that only show from level 12 on, metres east and south; the same as in src/city/photo/tree.ts. */
const LANDMARKS = [[-1334, 332]], TOWER = 12;

await mkdir(OUT, { recursive: true }); await mkdir(CACHE, { recursive: true });

async function get(path) {
  const key = new URL(path.replaceAll('/', '_'), CACHE);
  try { return await readFile(key); } catch { /* not cached yet */ }
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${info.photo}/${path}`, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = Buffer.from(await res.arrayBuffer());
      await writeFile(key, data);
      return data;
    } catch (error) {
      if (attempt === 4) throw new Error(`${path}: ${error.message}`);
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
async function each(items, limit, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } }));
}

const pages = new Map();
const node = async (index) => {
  const n = Math.floor(index / PER_PAGE);
  if (!pages.has(n)) pages.set(n, get(`nodepages/${n}`).then((b) => JSON.parse(b).nodes));
  return (await pages.get(n))[index % PER_PAGE];
};

// Walk the tree over the area. `away` is the distance of a tile from the playable area.
const onRoute = (x, z) => Math.min(...ROUTE.slice(1).map(([bx, bz], i) => { const [ax, az] = ROUTE[i], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(ax + dx * t - x, az + dz * t - z); }));
const wanted = [], measured = [], tree = {}, squares = [];
const remember = (n, children = n.children ?? []) => { tree[n.index] = [n.obb.center.map((v) => +v.toFixed(1)), n.obb.halfSize.map((v) => +v.toFixed(1)), Math.round(n.lodThreshold ?? 0), n.mesh?.geometry.resource ?? null, n.mesh?.material?.resource ?? null, children]; };
let level = [{ n: await node(0), away: 0 }];
remember(level[0].n);
for (let d = 0; level.length && d < DEEPEST; d++) {
  const next = [];
  await each(level, 12, async ({ n }) => {
    for (const child of await Promise.all((n.children ?? []).map(node))) {
      const [x, y] = child.obb.center, r = Math.hypot(child.obb.halfSize[0], child.obb.halfSize[1]) * scale, east = (x - center.x) * scale, south = (center.y - y) * scale;
      const away = Math.max(0, Math.hypot(Math.max(0, Math.abs(east) - width / 2), Math.max(0, Math.abs(south) - depth / 2)) - r), at = d + 1;
      // Too far to see through the haze: known, so nobody asks for it, but never refined.
      if (away > 4000) { remember(child, []); continue; }
      remember(child);
      const half = 984 / 2 ** (at - 10) / 2, landmark = LANDMARKS.some(([e, s]) => Math.max(Math.abs(e - east), Math.abs(s - south)) < half * 1.15);
      const inside = away === 0, bundle = at >= 10 && ((landmark && at <= TOWER) || (inside ? at <= INSIDE || onRoute(east, south) < FINE[at] + r * 0.5 : AROUND.some((b) => away <= b.within && at <= b.level)));
      if (child.mesh && bundle) wanted.push({ n: child, at });
      if (child.mesh && at === MEASURE && inside) measured.push(child);
      if (inside || (landmark && at < TOWER) || (at < 11 && away < 4000)) next.push({ n: child, away });
    }
  });
  level = next;
}

console.log(`Bundling ${wanted.length} tiles, measuring ${measured.length}, index of ${Object.keys(tree).length}`);
await rm(new URL('tiles/', OUT), { recursive: true, force: true }); await mkdir(new URL('tiles/', OUT), { recursive: true });
const bytes = {};
await each(wanted, 24, async ({ n, at }) => {
  const [shape, photo] = await Promise.all([get(`nodes/${n.mesh.geometry.resource}/geometries/1`), get(`nodes/${n.mesh.material.resource}/textures/0`)]);
  const length = Buffer.alloc(4); length.writeUInt32LE(shape.length);
  bytes[at] = (bytes[at] ?? 0) + shape.length + photo.length;
  await writeFile(new URL(`tiles/${n.index}.tile`, OUT), Buffer.concat([length, shape, photo]));
});
console.log('Bundle, MB by level:', Object.entries(bytes).map(([k, v]) => `${k}: ${(v / 1e6).toFixed(1)}`).join(', '), 'total', (Object.values(bytes).reduce((a, b) => a + b, 0) / 1e6).toFixed(1));

// Heights: the highest point of the mesh in every square metre.
const require = createRequire(import.meta.url), box = { module: { exports: {} }, exports: {}, require, __dirname: '.', __filename: 'draco.js', process, console, performance, WebAssembly, TextDecoder };
vm.runInNewContext(await readFile(new URL('../node_modules/three/examples/jsm/libs/draco/draco_decoder.js', import.meta.url), 'utf8') + ';module.exports = DracoDecoderModule;', box);
const draco = await box.module.exports({});
function decode(data) {
  const buffer = new draco.DecoderBuffer(), decoder = new draco.Decoder(), mesh = new draco.Mesh();
  buffer.Init(new Int8Array(data), data.length);
  const status = decoder.DecodeBufferToMesh(buffer, mesh);
  if (!status.ok()) throw new Error(status.error_msg());
  const id = decoder.GetAttributeId(mesh, draco.POSITION), values = new draco.DracoFloat32Array(), face = new draco.DracoInt32Array();
  decoder.GetAttributeFloatForAllPoints(mesh, decoder.GetAttribute(mesh, id), values);
  const p = new Float64Array(mesh.num_points() * 3), index = new Uint32Array(mesh.num_faces() * 3);
  for (let i = 0; i < p.length; i++) p[i] = values.GetValue(i);
  for (let f = 0; f < mesh.num_faces(); f++) { decoder.GetFaceFromMesh(mesh, f, face); for (let k = 0; k < 3; k++) index[f * 3 + k] = face.GetValue(k); }
  for (const o of [values, face, mesh, decoder, buffer]) draco.destroy(o);
  return { p, index };
}
// Seen from above tiles are exact squares in a grid turned against north. Its angle and size follow from neighbours on level 10.
let ANGLE = Math.atan2(209.73, 1518.86), SIDE = Math.hypot(209.73, 1518.86) * scale;
const away0 = (n) => Math.abs((n.obb.center[0] - center.x) * scale) < width / 2 - 60 && Math.abs((n.obb.center[1] - center.y) * scale) < depth / 2 - 60;
/** The points of a tile that lie furthest towards its lower and left side: [east, north] twice. */
const cornersOf = (p, x, y) => {
  let u = Infinity, v = Infinity, left, low;
  for (let i = 0; i < p.length; i += 3) {
    const e = (p[i] + x) * scale, n = (p[i + 1] + y) * scale, a = e * Math.cos(ANGLE) + n * Math.sin(ANGLE), b = n * Math.cos(ANGLE) - e * Math.sin(ANGLE);
    if (a < u) { u = a; left = [e, n]; } if (b < v) { v = b; low = [e, n]; }
  }
  return [left, low];
};
const cols = Math.ceil(width), rows = Math.ceil(depth), top = new Float32Array(cols * rows).fill(-Infinity);
await each(measured, 12, async (n) => {
  const { p, index } = decode(await get(`nodes/${n.mesh.geometry.resource}/geometries/1`)), [cx, cy, cz] = n.obb.center;
  const X = (i) => (p[i * 3] + cx - center.x) * scale + width / 2, Z = (i) => (center.y - p[i * 3 + 1] - cy) * scale + depth / 2, Y = (i) => p[i * 3 + 2] + cz - DATUM;
  if (away0(n)) squares.push(cornersOf(p, cx - center.x, cy - center.y));
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = index.subarray(t, t + 3), ax = X(a), az = Z(a), bx = X(b), bz = Z(b), dx = X(c), dz = Z(c), area = (bx - ax) * (dz - az) - (dx - ax) * (bz - az);
    if (Math.abs(area) < 1e-5) continue;
    for (let r = Math.max(0, Math.floor(Math.min(az, bz, dz))); r <= Math.min(rows - 1, Math.max(az, bz, dz)); r++) for (let q = Math.max(0, Math.floor(Math.min(ax, bx, dx))); q <= Math.min(cols - 1, Math.max(ax, bx, dx)); q++) {
      const x = q + 0.5, z = r + 0.5, v = ((x - ax) * (dz - az) - (dx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
      if (v < 0 || w < 0 || v + w > 1) continue;
      const h = Y(a) * (1 - v - w) + Y(b) * v + Y(c) * w;
      if (h > top[r * cols + q]) top[r * cols + q] = h;
    }
  }
});

{
  /** How far tile sides lie from the lines of a grid with this angle and size; the start of the grid comes out as well. */
  const fit = (angle, side) => {
    const step = side / 2 ** (MEASURE - 10);
    let miss = 0;
    const origin = [0, 1].map((k) => {
      const q = squares.map((c) => (k ? c[1][1] * Math.cos(angle) - c[1][0] * Math.sin(angle) : c[0][0] * Math.cos(angle) + c[0][1] * Math.sin(angle)));
      let x = 0, y = 0; // mean on a circle
      for (const v of q) { x += Math.cos((v / step) * 2 * Math.PI); y += Math.sin((v / step) * 2 * Math.PI); }
      let start = (Math.atan2(y, x) / (2 * Math.PI)) * step;
      const off = () => q.map((v) => { const o = ((((v - start) % step) + step) % step); return o > step / 2 ? o - step : o; }).sort((a, b) => a - b);
      start += off()[q.length >> 1];
      miss += off().reduce((sum, o) => sum + Math.min(Math.abs(o), 2), 0) / q.length;
      return start;
    });
    return { miss, origin };
  };
  let found = fit(ANGLE, SIDE);
  for (let da = 2e-3, ds = SIDE * 4e-3; da > 1e-6; da /= 1.6, ds /= 1.6) for (let again = true; again;) {
    again = false;
    for (const [a, s] of [[da, 0], [-da, 0], [0, ds], [0, -ds], [da, ds], [-da, -ds], [da, -ds], [-da, ds]]) { const next = fit(ANGLE + a, SIDE + s); if (next.miss < found.miss - 1e-6) { found = next; ANGLE += a; SIDE += s; again = true; } }
  }
  const step = SIDE / 2 ** (MEASURE - 10), origin = found.origin;
  console.log(`Tile sides lie ${(found.miss / 2).toFixed(3)} m from the grid on average, side ${step.toFixed(3)} m`);
  // The start is known only up to the small step; the parent squares have to line up as well.
  let best = null;
  for (let a = 0; a < 32; a++) for (let b = 0; b < 32; b++) {
    const u = origin[0] + a * step, v = origin[1] + b * step;
    let miss = 0;
    for (const { n, at } of wanted) if (at === 10 || at === 11 || at === 12) {
      const e = (n.obb.center[0] - center.x) * scale, m = (n.obb.center[1] - center.y) * scale, s = SIDE / 2 ** (at - 10);
      for (const [q, o] of [[e * Math.cos(ANGLE) + m * Math.sin(ANGLE), u], [m * Math.cos(ANGLE) - e * Math.sin(ANGLE), v]]) { const f = (((q - o) / s) % 1 + 1) % 1; miss += Math.abs(f - 0.5); }
    }
    if (!best || miss < best.miss) best = { miss, u, v };
  }
  const grid = { angle: ANGLE, u: best.u % SIDE, v: best.v % SIDE, side: SIDE };
  console.log('Grid', grid, 'mean miss of tile centres', (best.miss / wanted.filter(({ at }) => at >= 10 && at <= 12).length / 2).toFixed(3));
  await writeFile(new URL('tree.json.gz', OUT), gzipSync(JSON.stringify({ perPage: PER_PAGE, bundled: wanted.map(({ n }) => n.index).sort((a, b) => a - b), nodes: tree, grid }), { level: 9 }));
}

// The photographed river is a crust of random lumps. Only things standing clearly out of it are real: boats, piers, islands.
function fill(grid, ring, value) {
  for (let r = 0; r < rows; r++) {
    const z = r + 0.5 - depth / 2, cuts = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[i], [bx, bz] = ring[j]; if (az > z !== bz > z) cuts.push(((bx - ax) * (z - az)) / (bz - az) + ax + width / 2); }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) for (let c = Math.max(0, Math.ceil(cuts[k] - 0.5)); c < Math.min(cols, cuts[k + 1] - 0.5); c++) grid[r * cols + c] = value;
  }
}
const terrain = new Uint16Array((await readFile(new URL('terrain.bin', DATA))).buffer.slice(0)), { nx, nz } = info.terrain;
const ground = (c, r) => { const i = Math.round(((c + 0.5) / width) * (nx - 1)), j = Math.round(((r + 0.5) / depth) * (nz - 1)); return info.yMin + (terrain[j * nx + i] / 65535) * (info.yMax - info.yMin) - DATUM; };
const river = new Uint8Array(cols * rows), lumps = [];
for (const ring of map.water.outer) fill(river, ring, 1);
for (const ring of map.water.inner) fill(river, ring, 0);
for (let i = 0; i < river.length; i++) if (river[i]) lumps.push(top[i] - ground(i % cols, Math.floor(i / cols)));
lumps.sort((a, b) => a - b);
console.log('Mesh above the river, metres:', [0.02, 0.25, 0.5, 0.75, 0.9, 0.95, 0.98].map((q) => `${q}: ${lumps[Math.floor(lumps.length * q)].toFixed(2)}`).join(', '));

// Boats at the quay and piers touch the land; what stands alone in the river is rubbish, except where a bridge crosses it.
const STANDS_OUT = 3.2, REACH = 3, out = new Uint16Array(cols * rows), solid = new Uint8Array(cols * rows), queue = [];
const stands = (i) => river[i] && top[i] - ground(i % cols, Math.floor(i / cols)) > STANDS_OUT;
const bridge = new Uint8Array(cols * rows);
{
  const raw = await readFile(new URL(info.meshes.bridges.file, DATA)), buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), [n, count] = new Uint32Array(buffer, 0, 2);
  const index = new Uint32Array(buffer, 8, count), p = new Uint16Array(buffer, 8 + count * 4, n * 3);
  for (let t = 0; t < count; t += 3) fill(bridge, [0, 1, 2].map((k) => [(p[index[t + k] * 3] / 65535 - 0.5) * width, (p[index[t + k] * 3 + 2] / 65535 - 0.5) * depth]), 1);
}
const grow = (from, reach, visit) => { const c = from % cols, r = (from - c) / cols; const whole = Math.floor(reach); for (let v = -whole; v <= whole; v++) for (let u = -whole; u <= whole; u++) if (u * u + v * v <= reach * reach && r + v >= 0 && r + v < rows && c + u >= 0 && c + u < cols) visit((r + v) * cols + c + u); };
for (let i = 0; i < river.length; i++) if (!river[i] || bridge[i]) { let edge = false; grow(i, 1, (k) => { if (river[k] && !bridge[k]) edge = true; }); if (edge) queue.push(i); if (bridge[i]) solid[i] = 1; }
const seen = new Uint8Array(cols * rows);
while (queue.length) { const i = queue.pop(); grow(i, 2, (k) => { if (!seen[k] && !bridge[k] && stands(k)) { seen[k] = 1; queue.push(k); } }); }
for (let i = 0; i < seen.length; i++) if (seen[i]) grow(i, 2, (k) => { solid[k] = 1; });
for (let i = 0; i < bridge.length; i++) if (bridge[i]) grow(i, 2.5, (k) => { solid[k] = 1; });
// Centimetres above -50 m; 0 is open water. Gzip because static hosts do not compress unknown files.
let holes = 0;
for (let i = 0; i < out.length; i++) {
  if (river[i] && !solid[i]) continue;
  if (top[i] === -Infinity) holes++;
  out[i] = Math.max(1, Math.round((Math.max(top[i], ground(i % cols, Math.floor(i / cols))) + 50) * 100));
}
await writeFile(new URL('heights.bin.gz', OUT), gzipSync(Buffer.from(out.buffer), { level: 9 }));
console.log(`Heights ${cols} x ${rows}, ${holes} cells without mesh`);
