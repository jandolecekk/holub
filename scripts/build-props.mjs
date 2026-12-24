// Builds public/data/props.bin and a texture recipe from Poly Haven models (CC0).
// Usage: node scripts/build-props.mjs <folder with ph/<model>/<model>.gltf> <folder for the recipe>
import { readFileSync, writeFileSync } from 'node:fs';
import { simplify } from './simplify.mjs';

const [SOURCE, RECIPE] = process.argv.slice(2);
const MODELS = [
  { id: 'table', file: 'outdoor_table_chair_set_01', triangles: 1500 },
  { id: 'coveredCar', file: 'covered_car', triangles: 1500 },
  { id: 'croissant', file: 'croissant', triangles: 420 },
];
const CELL = 512, chunks = [], models = [], recipe = []; let offset = 0;
const store = (array) => { const pad = (4 - (offset % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; } const at = offset; chunks.push(Buffer.from(array.buffer, array.byteOffset, array.byteLength)); offset += array.byteLength; return at; };
const pictures = [];
const KIND = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array };

for (const { id, file, triangles } of MODELS) {
  const folder = `${SOURCE}/ph/${file}`, gltf = JSON.parse(readFileSync(`${folder}/${file}.gltf`, 'utf8')), raw = readFileSync(`${folder}/${gltf.buffers[0].uri}`);
  const read = (i) => { const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], n = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], Kind = KIND[a.componentType], at = raw.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return new Kind(raw.buffer.slice(at, at + n * Kind.BYTES_PER_ELEMENT)); };
  const points = [], normals = [], uvs = [], corners = [], welded = new Map();
  const visit = (index, place) => {
    const node = gltf.nodes[index], t = node.translation ?? [0, 0, 0], q = node.rotation ?? [0, 0, 0, 1], s = node.scale ?? [1, 1, 1];
    const spin = ([x, y, z]) => { const [a, b, c, w] = q, u = [b * z - c * y + w * x, c * x - a * z + w * y, a * y - b * x + w * z], d = [b * u[2] - c * u[1], c * u[0] - a * u[2], a * u[1] - b * u[0]]; return [x + 2 * d[0], y + 2 * d[1], z + 2 * d[2]]; };
    const here = { point: (p) => place.point(spin(p.map((v, k) => v * s[k])).map((v, k) => v + t[k])), normal: (n) => place.normal(spin(n)) };
    if (node.mesh !== undefined) for (const part of gltf.meshes[node.mesh].primitives) {
      const material = gltf.materials[part.material], picture = gltf.images[gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index].source].uri;
      const name = `ph/${file}/${picture}`; if (!pictures.includes(name)) pictures.push(name);
      const cell = pictures.indexOf(name), P = read(part.attributes.POSITION), N = read(part.attributes.NORMAL), T = read(part.attributes.TEXCOORD_0), I = read(part.indices);
      const start = uvs.length, own = [];
      for (let i = 0; i < P.length / 3; i++) {
        const p = here.point([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), key = p.map((v) => v.toFixed(4)).join();
        if (!welded.has(key)) { welded.set(key, points.length / 3); points.push(...p); normals.push([0, 0, 0]); }
        const at = welded.get(key), n = here.normal([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]);
        for (let k = 0; k < 3; k++) normals[at][k] += n[k];
        own.push(at);
        const wrap = (v) => v - Math.floor(v);
        uvs.push([((cell % 2) + 0.004 + wrap(T[i * 2]) * 0.992) / 2, (Math.floor(cell / 2) + 0.004 + wrap(T[i * 2 + 1]) * 0.992) / 2]);
      }
      for (let i = 0; i < I.length; i += 3) corners.push([0, 1, 2].map((k) => [own[I[i + k]], start + I[i + k]]));
    }
    for (const child of node.children ?? []) visit(child, here);
  };
  for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, { point: (p) => p, normal: (n) => n });
  const kept = simplify(points, corners, triangles), index = new Map(), order = [], indices = [];
  for (const t of kept) for (const [v, t2] of t) { const key = `${v},${t2}`; if (!index.has(key)) { index.set(key, order.length); order.push([v, t2]); } indices.push(index.get(key)); }
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  points.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], v); high[i % 3] = Math.max(high[i % 3], v); });
  models.push({ id, low, high, vertices: order.length, indices: indices.length,
    position: store(Float32Array.from(order.flatMap(([v]) => points.slice(v * 3, v * 3 + 3)))),
    normal: store(Float32Array.from(order.flatMap(([v]) => { const n = normals[v], l = Math.hypot(...n) || 1; return n.map((x) => x / l); }))),
    uv: store(Float32Array.from(order.flatMap(([, t]) => uvs[t]))), index: store(Uint16Array.from(indices)) });
  console.log(id, `${corners.length} -> ${kept.length}`, low.map((v) => v.toFixed(2)).join(' '), high.map((v) => v.toFixed(2)).join(' '));
}
pictures.forEach((picture, i) => recipe.push({ slot: 'plain', picture, shade: null, from: [0, 0, 1, 1], to: [(i % 2) * CELL, Math.floor(i / 2) * CELL, CELL, CELL] }));
const header = Buffer.from(JSON.stringify(models)), padded = Buffer.concat([header, Buffer.alloc((4 - (header.length % 4)) % 4, 32)]);
writeFileSync(new URL('../public/data/props.bin', import.meta.url), Buffer.concat([Buffer.from(Uint32Array.of(padded.length).buffer), padded, ...chunks]));
writeFileSync(`${RECIPE}/props.json`, JSON.stringify({ width: CELL * 2, height: CELL * 2, recipe }));
