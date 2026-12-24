// Prepares the photographed mesh of the city: a coarse copy to start with, and the heights the pigeon lands on.
// Run after build-city.mjs with `npm run data:photo`. Mesh: IPR Praha, summer 2023 (CC BY).
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const DATA = new URL('../public/data/', import.meta.url), OUT = new URL('photo/', DATA), CACHE = new URL('../.cache/photo/', import.meta.url);
const info = JSON.parse(await readFile(new URL('city.json', DATA))), map = JSON.parse(await readFile(new URL('map.json', DATA)));
const { width, depth, scale, center } = info, DATUM = 184, PER_PAGE = 64;

/** Deepest level bundled by distance from the playable area, and the level the heights are measured on. */
const BUNDLE = [{ within: 0, level: 12 }, { within: 500, level: 11 }, { within: 4000, level: 10 }], MEASURE = 15, INDEX = 14;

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
const wanted = [], measured = [], tree = {};
const remember = (n, children = n.children ?? []) => { tree[n.index] = [n.obb.center.map((v) => +v.toFixed(2)), n.obb.halfSize.map((v) => +v.toFixed(2)), Math.round(n.lodThreshold ?? 0), n.mesh?.geometry.resource ?? null, n.mesh?.material?.resource ?? null, children]; };
let level = [{ n: await node(0), away: 0 }];
for (let d = 0; level.length && d <= MEASURE; d++) {
  for (const { n, away } of level) {
    if (d <= INDEX && (away < 100 || d <= 11)) remember(n);
    if (n.mesh && d === MEASURE && away === 0) measured.push(n);
  }
  const next = [];
  if (d === 0) wanted.push(...level.map(({ n }) => n).filter((n) => n.mesh));
  await each(level.filter(({ away }) => away <= (d >= 11 ? 100 : 4000)), 12, async ({ n }) => {
    // Four neighbours replace their parent together, so if one is bundled, all are.
    const family = await Promise.all((n.children ?? []).map(node));
    let bundle = false;
    for (const child of family) {
      const [x, y] = child.obb.center, r = Math.hypot(child.obb.halfSize[0], child.obb.halfSize[1]) * scale;
      const away = Math.max(0, Math.hypot(Math.max(0, Math.abs((x - center.x) * scale) - width / 2), Math.max(0, Math.abs((center.y - y) * scale) - depth / 2)) - r);
      if (d + 1 <= (BUNDLE.find((b) => away <= b.within)?.level ?? -1)) bundle = true;
      if (away <= 4000) next.push({ n: child, away });
      // Too far to see through the haze: known, so nobody asks for it, but never refined.
      if (away > 4000) remember(child, []);
      else if (d < INDEX) remember(child);
    }
    if (bundle) wanted.push(...family.filter((child) => child.mesh));
  });
  level = next;
  console.log(`level ${d + 1}: ${level.length} tiles`);
}

console.log(`Bundling ${wanted.length} tiles, measuring ${measured.length}`);
await rm(new URL('tiles/', OUT), { recursive: true, force: true }); await mkdir(new URL('tiles/', OUT), { recursive: true });
let bytes = 0;
await each(wanted, 8, async (n) => {
  const [shape, photo] = await Promise.all([get(`nodes/${n.mesh.geometry.resource}/geometries/1`), get(`nodes/${n.mesh.material.resource}/textures/0`)]);
  bytes += shape.length + photo.length;
  await writeFile(new URL(`tiles/${n.mesh.geometry.resource}.drc`, OUT), shape); await writeFile(new URL(`tiles/${n.mesh.material.resource}.jpg`, OUT), photo);
});
await writeFile(new URL('tree.json', OUT), JSON.stringify({ perPage: PER_PAGE, bundled: wanted.map((n) => n.index).sort((a, b) => a - b), nodes: tree }));
console.log(`Bundle ${(bytes / 1e6).toFixed(1)} MB`);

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
const cols = Math.ceil(width), rows = Math.ceil(depth), top = new Float32Array(cols * rows).fill(-Infinity);
await each(measured, 12, async (n) => {
  const { p, index } = decode(await get(`nodes/${n.mesh.geometry.resource}/geometries/1`)), [cx, cy, cz] = n.obb.center;
  const X = (i) => (p[i * 3] + cx - center.x) * scale + width / 2, Z = (i) => (center.y - p[i * 3 + 1] - cy) * scale + depth / 2, Y = (i) => p[i * 3 + 2] + cz - DATUM;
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
const grow = (from, reach, visit) => { const c = from % cols, r = (from - c) / cols; for (let v = -reach; v <= reach; v++) for (let u = -reach; u <= reach; u++) if (u * u + v * v <= reach * reach && r + v >= 0 && r + v < rows && c + u >= 0 && c + u < cols) visit((r + v) * cols + c + u); };
for (let i = 0; i < river.length; i++) if (!river[i] || bridge[i]) { let edge = false; grow(i, 1, (k) => { if (river[k] && !bridge[k]) edge = true; }); if (edge) queue.push(i); if (bridge[i]) solid[i] = 1; }
const seen = new Uint8Array(cols * rows);
while (queue.length) { const i = queue.pop(); grow(i, 2, (k) => { if (!seen[k] && !bridge[k] && stands(k)) { seen[k] = 1; queue.push(k); } }); }
for (let i = 0; i < seen.length; i++) if (seen[i]) grow(i, 2, (k) => { solid[k] = 1; });
for (let i = 0; i < bridge.length; i++) if (bridge[i]) grow(i, 4, (k) => { solid[k] = 1; });
// Centimetres above -50 m; 0 is open water. Gzip because static hosts do not compress unknown files.
let holes = 0;
for (let i = 0; i < out.length; i++) {
  if (river[i] && !solid[i]) continue;
  if (top[i] === -Infinity) holes++;
  out[i] = Math.max(1, Math.round((Math.max(top[i], ground(i % cols, Math.floor(i / cols))) + 50) * 100));
}
await writeFile(new URL('heights.bin.gz', OUT), gzipSync(Buffer.from(out.buffer), { level: 9 }));
console.log(`Heights ${cols} x ${rows}, ${holes} cells without mesh`);
