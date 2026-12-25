// Measures how far technique B reaches: areas, share the script can do alone, download, tiles saved. Prints markdown.
// node prototypes/look/b-rebuilt/tools/scale.mjs [folder with b-atlas-0.jpg, b-mask-0.png, b-ground.jpg of the square bake]
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { gunzipSync, inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { HeightField } from '../../../../src/city/height-field.ts';
import { prepareShape } from '../../../../src/city/photo/shape.ts';
import { hidePhoto } from '../cut.ts';
import { nearModel } from '../model.ts';
import { ATLAS, Roofs, at, planFaces } from '../plan.ts';

const DATA = new URL('../../../../public/data/', import.meta.url), read = (f) => readFileSync(new URL(f, DATA)), own = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const info = JSON.parse(read('city.json')), map = JSON.parse(read('map.json')), { width: W, depth: D } = info, started = performance.now(), log = (...a) => console.error(((performance.now() - started) / 1000).toFixed(1), ...a);
const Y = (v) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - 184;
// The rules. TOLERANCE metres of height over AGREE of the inner footprint, no higher than TALL, few steep roofs.
const TOLERANCE = 1.5, AGREE = 0.75, TALL = 35, STEEP = 0.1, SMALL = 30, RADIUS = 120;
const ROUTE = eval(readFileSync(new URL('../../../../scripts/build-photo.mjs', import.meta.url), 'utf8').match(/const ROUTE = (\[\[.*?\]\])/)[1]);
const away = (x, z) => { let best = Infinity; for (let i = 1; i < ROUTE.length; i++) { const [ax, az] = ROUTE[i - 1], dx = ROUTE[i][0] - ax, dz = ROUTE[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z)); } return best; };
const inside = (x, z) => Math.abs(x) < W / 2 && Math.abs(z) < D / 2;
const AREAS = [['route, 60 m each side', 60], ['route, 100 m', 100], ['route, 150 m', 150], ['whole area', Infinity]];

// --- Models. Corners were welded within one object only, so shared corner numbers bring the objects back.
function solids(file) {
  const b = own(read(file)), [n, c] = new Uint32Array(b, 0, 2), index = new Uint32Array(b, 8, c), p = new Uint16Array(b, 8 + c * 4, n * 3), group = Uint32Array.from({ length: n }, (_, i) => i);
  const root = (i) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; }, corners = new Float32Array(c * 3);
  for (let t = 0; t < c; t += 3) { const a = root(index[t]); group[root(index[t + 1])] = a; group[root(index[t + 2])] = a; }
  for (let i = 0; i < c; i++) { const k = index[i] * 3; corners[i * 3] = (p[k] / 65535 - 0.5) * W; corners[i * 3 + 1] = Y(p[k + 1]); corners[i * 3 + 2] = (p[k + 2] / 65535 - 0.5) * D; }
  // Parts of one object lie mixed in the list of corners: ranges that overlap belong together.
  const range = new Map(); for (let i = 0; i < n; i++) { const r = root(i), e = range.get(r); if (e) e[1] = i; else range.set(r, [i, i]); }
  let id = -1, end = -1; const of = new Map();
  for (const [r, [a, z]] of [...range].sort((x, y) => x[1][0] - y[1][0])) { if (a > end) id++; end = Math.max(end, z); of.set(r, id); }
  const object = new Int32Array(c / 3); for (let t = 0; t < c; t += 3) object[t / 3] = of.get(root(index[t]));
  return { corners, object, count: id + 1 };
}
const houses = solids(info.meshes.buildings.file), bridges = solids(info.meshes.bridges.file);
log('objects', houses.count, 'of', info.meshes.buildings.features, 'bridges', bridges.count, 'of', info.meshes.bridges.features);

const { nx, nz } = info.terrain, terrain = Float32Array.from(new Uint16Array(own(read(info.terrain.file))), Y), heights = new HeightField(W, D, nx, nz, terrain), tops = new Uint16Array(own(gunzipSync(read('photo/heights.bin.gz'))));
heights.addBridges(bridges.corners, Uint32Array.from({ length: bridges.corners.length / 3 }, (_, i) => i)); heights.setPhoto(tops);
const cols = Math.ceil(W), rows = Math.ceil(D);

// --- Heights of the model on a half metre grid, and whose roof is on top.
const CELL = 0.5, gc = Math.ceil(W / CELL), gr = Math.ceil(D / CELL), top = new Float32Array(gc * gr).fill(-Infinity), owner = new Int32Array(gc * gr).fill(-1);
{
  const p = houses.corners;
  for (let t = 0; t < p.length; t += 9) {
    const X = (i) => (p[t + i * 3] + W / 2) / CELL, Z = (i) => (p[t + i * 3 + 2] + D / 2) / CELL, ax = X(0), az = Z(0), bx = X(1), bz = Z(1), cx = X(2), cz = Z(2), area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-3) continue;
    for (let r = Math.max(0, Math.floor(Math.min(az, bz, cz) - 0.5)); r <= Math.min(gr - 1, Math.ceil(Math.max(az, bz, cz))); r++) for (let c = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)); c <= Math.min(gc - 1, Math.ceil(Math.max(ax, bx, cx))); c++) {
      const x = c + 0.5, z = r + 0.5, v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
      if (v < -1e-3 || w < -1e-3 || v + w > 1.001) continue;
      const h = p[t + 1] * (1 - v - w) + p[t + 4] * v + p[t + 7] * w, i = r * gc + c;
      if (h > top[i]) { top[i] = h; owner[i] = houses.object[t / 9]; }
    }
  }
}
const cellAt = (x, z) => { const c = Math.floor((x + W / 2) / CELL), r = Math.floor((z + D / 2) / CELL); return c < 0 || r < 0 || c >= gc || r >= gr ? -1 : r * gc + c; }, model = (x, z) => { const i = cellAt(x, z); return i < 0 ? -Infinity : top[i]; };

/** Cuts a triangle into spots of at most half a square metre: calls back with x, y, z and the area of the spot. */
function spots(p, t, area, use) {
  const n = Math.max(1, Math.ceil(Math.sqrt(area / 0.5))), part = area / (n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) for (let k = 0; k < (j < n - i - 1 ? 2 : 1); k++) {
    const v = (i + (k ? 2 : 1) / 3) / n, w = (j + (k ? 2 : 1) / 3) / n, u = 1 - v - w;
    use(p[t] * u + p[t + 3] * v + p[t + 6] * w, p[t + 1] * u + p[t + 4] * v + p[t + 7] * w, p[t + 2] * u + p[t + 5] * v + p[t + 8] * w, part);
  }
}
const normal = (p, t) => { const a = [0, 1, 2].map((k) => p[t + 3 + k] - p[t + k]), b = [0, 1, 2].map((k) => p[t + 6 + k] - p[t + k]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n); return l < 1e-6 ? null : [n[0] / l, Math.abs(n[1] / l), n[2] / l, l / 2]; };
/** Is this spot of a wall in the open: above ground, and on one side nothing of the model stands as high. */
const open = (x, y, z, n) => { if (y < heights.ground(x, z)) return false; const l = Math.hypot(n[0], n[2]); for (const s of [0.9, -0.9]) if (model(x + (n[0] / l) * s, z + (n[2] / l) * s) < y) return true; return false; };

// --- Walls and roofs per object and per area.
const objects = Array.from({ length: houses.count }, () => ({ wall: [0, 0, 0, 0], roof: [0, 0, 0, 0], steep: 0, high: 0, cells: 0, inner: 0, agree: 0, x: 0, z: 0, off: [] }));
{
  const p = houses.corners;
  for (let t = 0; t < p.length; t += 9) {
    const n = normal(p, t), o = objects[houses.object[t / 9]];
    if (!n) continue;
    const wall = n[1] < 0.12;
    spots(p, t, n[3], (x, y, z, part) => {
      if (!inside(x, z) || (wall ? !open(x, y, z, n) : y < model(x, z) - 0.6)) return;
      const d = away(x, z), list = wall ? o.wall : o.roof;
      for (let a = 0; a < 4; a++) if (d < AREAS[a][1]) list[a] += part;
      if (!wall && n[1] < 0.42) o.steep += part;
    });
  }
}
log('areas');

// --- Model against photo. Inner cells only: at an edge the photo shows eaves or the street.
for (let r = 2; r < gr - 2; r++) for (let c = 2; c < gc - 2; c++) {
  const i = r * gc + c, id = owner[i];
  if (id < 0) continue;
  const o = objects[id], x = (c + 0.5) * CELL - W / 2, z = (r + 0.5) * CELL - D / 2;
  o.cells++; o.x += x; o.z += z; o.high = Math.max(o.high, top[i] - heights.ground(x, z));
  if ([i - 2, i + 2, i - 2 * gc, i + 2 * gc].some((k) => owner[k] !== id)) continue;
  const v = tops[Math.floor(z + D / 2) * cols + Math.floor(x + W / 2)];
  if (!v) continue;
  // The photo height is the highest point of a square metre, so the model is read the same way.
  let h = top[i]; for (const k of [i - 1, i + 1, i - gc, i + gc]) h = Math.max(h, top[k]);
  o.inner++; o.off.push(v / 100 - 50 - h);
}
const share = (o, tol) => o.off.reduce((s, v) => s + (Math.abs(v) <= tol ? 1 : 0), 0) / Math.max(1, o.inner);
for (const o of objects) { o.x /= o.cells || 1; o.z /= o.cells || 1; o.agree = share(o, TOLERANCE); o.foot = o.cells * CELL * CELL; }
const every = objects.flatMap((o) => o.off).sort((a, b) => a - b), median = every[every.length >> 1];

// --- Places a person has to look at. Positions are from general knowledge; the script takes the highest object within 40 m.
const LANDMARKS = [
  ['Church of Our Lady before Týn', 50.0878, 14.4229], ['Old Town Hall with its tower', 50.0870, 14.4205], ['St Nicholas, Old Town', 50.0879, 14.4196], ['Old Town Bridge Tower', 50.0862, 14.4137],
  ['St Francis (dome by the bridge)', 50.0866, 14.4141], ['St Salvator, Clementinum', 50.0861, 14.4148], ['Clementinum, astronomical tower', 50.0866, 14.4164], ['Malá Strana bridge towers', 50.0872, 14.4070], ['St Nicholas, Malá Strana', 50.0880, 14.4032],
  ['St Vitus Cathedral', 50.0909, 14.4005], ['St George at the Castle', 50.0913, 14.4021], ['St Thomas, Malá Strana', 50.0890, 14.4058], ['Our Lady below the Chain', 50.0863, 14.4056], ['Rudolfinum', 50.0899, 14.4153], ['National Theatre', 50.0811, 14.4137], ['Powder Tower', 50.0872, 14.4278], ['St James, Old Town', 50.0885, 14.4249], ['St Gall', 50.0856, 14.4222],
];
const R = 6378137, RAD = Math.PI / 180, local = (lat, lon) => [(R * lon * RAD - info.center.x) * info.scale, (info.center.y - R * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))) * info.scale], byHand = new Map(), found = [];
for (const [name, lat, lon] of LANDMARKS) {
  const [x, z] = local(lat, lon); let best = -1, high = 0;
  for (let j = -80; j <= 80; j++) for (let i = -80; i <= 80; i++) { if (i * i + j * j > 6400) continue; const k = cellAt(x + i * CELL, z + j * CELL); if (k >= 0 && owner[k] >= 0 && top[k] > high) { high = top[k]; best = owner[k]; } }
  if (best >= 0) { byHand.set(best, name); found.push([name, x, z, best]); }
}
const reasons = (o) => [o.foot < SMALL && 'small', o.inner < 20 && 'untested', o.agree < AGREE && 'differs', o.high > TALL && 'tall', o.steep > STEEP * o.roof[3] && 'steep'].filter(Boolean);
objects.forEach((o, i) => { o.why = reasons(o); o.name = byHand.get(i); o.safe = !o.name && !o.why.length; });
log('rule');

// --- Open ground on a one metre grid.
const wet = new Uint8Array(cols * rows);
for (let r = 0; r < rows; r++) { const z = r + 0.5 - D / 2, cuts = []; for (const ring of [...map.water.outer, ...map.water.inner]) for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; if (az > z !== bz > z) cuts.push(ax + ((z - az) / (bz - az)) * (bx - ax)); } cuts.sort((a, b) => a - b); for (let i = 0; i + 1 < cuts.length; i += 2) for (let c = Math.max(0, Math.ceil(cuts[i] + W / 2 - 0.5)); c < cols && c + 0.5 - W / 2 < cuts[i + 1]; c++) wet[r * cols + c] = 1; }
const G = (x, z) => heights.ground(x, z), slope = (x, z) => Math.hypot(G(x + 2, z) - G(x - 2, z), G(x, z + 2) - G(x, z - 2)) / 4, dry = (x, z) => heights.surface(x, z, -Infinity) > G(x, z) - 1.2;
const free = [0, 0, 0, 0], flat = [0, 0, 0, 0], built = [0, 0, 0, 0], total = [0, 0, 0, 0];
for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
  const x = c + 0.5 - W / 2, z = r + 0.5 - D / 2, d = away(x, z), house = model(x, z) > -Infinity, water = wet[r * cols + c] === 1, level = !house && !water && slope(x, z) < 0.16 && G(x, z) > 2.5;
  for (let a = 0; a < 4; a++) if (d < AREAS[a][1]) { total[a]++; if (house) built[a]++; else if (!water) { free[a]++; if (level) flat[a]++; } }
}
log('ground');

// --- The square bake: which faces it really holds, and how many metres they cover.
const three = (name) => ({ square: { at: [512, 8, -84], look: [612, 20, -112] }, bridge: { at: [-60, 5, 21], look: [40, 17, 38] } })[name];
const city = { heights, width: W, depth: D, buildings: { attributes: { position: { array: houses.corners } } }, bridges: { attributes: { position: { array: bridges.corners } } }, photo: { children: [] } };
function scene(name) {
  const s = three(name), [x, up, z] = s.at, camera = new THREE.PerspectiveCamera(62, 1254 / 1170, 0.1, 12000), deck = heights.deck(x, z);
  camera.position.set(x, Math.max(G(x, z), name === 'bridge' && deck > -100 ? deck : -Infinity) + up, z); camera.lookAt(...s.look); camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), ball = new THREE.Sphere(), eye = camera.position, near = nearModel(city, eye, RADIUS);
  const plan = planFaces({ solids: [near.buildings], bridges: near.bridges, centre: [eye.x, eye.y, eye.z], radius: RADIUS, ground: G, finest: 0.03, wanted: (p, reach, n) => { ball.center.set(...p); ball.radius = reach; return frustum.intersectsSphere(ball) && (eye.x - p[0]) * n[0] + (eye.y - p[1]) * n[1] + (eye.z - p[2]) * n[2] > -reach * 0.2 - 0.5; } });
  return { camera, frustum, eye, near, plan };
}
function png(file) {
  const b = readFileSync(file); let at = 8, w = 0, h = 0, depth = 0; const parts = [];
  while (at < b.length) { const l = b.readUInt32BE(at), type = b.toString('latin1', at + 4, at + 8); if (type === 'IHDR') { w = b.readUInt32BE(at + 8); h = b.readUInt32BE(at + 12); depth = { 2: 3, 6: 4 }[b[at + 17]]; } if (type === 'IDAT') parts.push(b.subarray(at + 8, at + 8 + l)); at += l + 12; }
  const raw = inflateSync(Buffer.concat(parts)), line = w * depth, out = new Uint8Array(line * h);
  for (let y = 0; y < h; y++) { const f = raw[y * (line + 1)]; for (let i = 0; i < line; i++) { const a = i >= depth ? out[y * line + i - depth] : 0, u = y ? out[(y - 1) * line + i] : 0, c = i >= depth && y ? out[(y - 1) * line + i - depth] : 0, q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); out[y * line + i] = raw[y * (line + 1) + 1 + i] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f]; } }
  return { w, h, depth, out };
}
const square = scene('square'), bridge = scene('bridge'), folder = process.argv[2];
let bake = null;
if (folder && existsSync(`${folder}/b-mask-0.png`)) {
  const mask = png(`${folder}/b-mask-0.png`), painted = (f) => mask.out[(Math.floor((f.y + f.h / 2) / 2) * mask.w + Math.floor((f.x + f.w / 2) / 2)) * mask.depth + 1] > 0, held = square.plan.faces.filter((f) => !f.bridge && painted(f));
  square.held = held;
  const sum = { wall: [0, 0], roof: [0, 0] };
  for (const f of held) { sum[f.kind][0] += f.w * f.h; for (let t = 0; t < f.shape.length; t += 6) { const p = [0, 2, 4].flatMap((k) => at(f, f.shape[t + k], f.shape[t + k + 1])), n = normal(p, 0); if (n) spots(p, 0, n[3], (x, y, z, part) => { if (f.kind === 'wall' ? open(x, y, z, n) : y >= model(x, z) - 0.6) sum[f.kind][1] += part; }); } }
  let seen = 0; for (let j = -RADIUS; j < RADIUS; j++) for (let i = -RADIUS; i < RADIUS; i++) { const x = square.eye.x + i + 0.5, z = square.eye.z + j + 0.5; if (Math.hypot(i, j) < RADIUS && model(x, z) === -Infinity && slope(x, z) < 0.16 && square.frustum.containsPoint(new THREE.Vector3(x, G(x, z), z))) seen++; }
  const size = (f) => statSync(`${folder}/${f}`).size, bytes = size('b-atlas-0.jpg') + size('b-mask-0.png'), pixels = sum.wall[0] + sum.roof[0];
  bake = { faces: held.length, of: square.plan.faces.length, sum, bytes, pixels, perPixel: bytes / pixels, wall: (bytes / pixels) * sum.wall[0] / sum.wall[1], roof: (bytes / pixels) * sum.roof[0] / sum.roof[1], ground: size('b-ground.jpg') / seen, seen, groundBytes: size('b-ground.jpg'), wallTexel: Math.sqrt(held.filter((f) => f.kind === 'wall').reduce((s, f) => s + (f.u1 - f.u0) * (f.v1 - f.v0), 0) / sum.wall[0]) };
}
log('bake');

// --- Photo tiles: the set PhotoMesh.pick settles on, and how much of each the clean surfaces replace.
const tree = JSON.parse(gunzipSync(read('photo/tree.json.gz'))), bundled = new Set(tree.bundled), { grid } = tree;
const node = (i, depth) => { const [c, h, lod, shape, , children] = tree.nodes[i]; return { i, depth, x: (c[0] - info.center.x) * info.scale, y: c[2] - 184, z: (info.center.y - c[1]) * info.scale, r: Math.hypot(h[0] * info.scale, h[1] * info.scale, h[2]), limit: Math.sqrt(lod / (Math.PI / 4)), shape, children }; };
function shown({ eye, frustum, camera }, windowHeight) {
  const pixels = windowHeight * camera.projectionMatrix.elements[5], out = [], ball = new THREE.Sphere(); let missing = 0;
  const visit = (t) => {
    const d = Math.hypot(t.x - eye.x, t.y - eye.y, t.z - eye.z), near = Math.max(0, d - t.r), far = Math.min(1, Math.max(0, (d - 250) / 900));
    ball.center.set(t.x, t.y, t.z); ball.radius = t.r;
    if (t.depth && (d - t.r > 2950 || !frustum.intersectsSphere(ball))) return;
    if (t.children.length && (t.depth < 10 || t.shape === null || (t.r / Math.max(d, t.r * 0.6)) * pixels > t.limit * (near < 90 ? 1.25 : 1.4) * (1 + 0.35 * far))) { if (t.children.every((c) => tree.nodes[c])) { for (const c of t.children) visit(node(c, t.depth + 1)); return; } missing++; }
    if (t.shape !== null) out.push(t);
  };
  visit(node(0, 0)); return { out, missing };
}
const require = createRequire(import.meta.url), box = { module: { exports: {} }, exports: {}, require, __dirname: '.', __filename: 'draco.js', process, console, performance, WebAssembly, TextDecoder };
vm.runInNewContext(readFileSync(new URL('../../../../node_modules/three/examples/jsm/libs/draco/draco_decoder.js', import.meta.url), 'utf8') + ';module.exports = DracoDecoderModule;', box);
const draco = await box.module.exports({});
function shapeOf(t) {
  const b = read(`photo/tiles/${t.i}.tile`), data = b.subarray(4, 4 + b.readUInt32LE(0)), buffer = new draco.DecoderBuffer(), decoder = new draco.Decoder(), mesh = new draco.Mesh();
  buffer.Init(new Int8Array(data), data.length); if (!decoder.DecodeBufferToMesh(buffer, mesh).ok()) throw new Error(`tile ${t.i}`);
  const v = new draco.DracoFloat32Array(), f = new draco.DracoInt32Array(); decoder.GetAttributeFloatForAllPoints(mesh, decoder.GetAttribute(mesh, decoder.GetAttributeId(mesh, draco.POSITION)), v);
  const position = Float32Array.from({ length: mesh.num_points() * 3 }, (_, i) => v.GetValue(i)), index = new Uint32Array(mesh.num_faces() * 3);
  for (let i = 0; i < mesh.num_faces(); i++) { decoder.GetFaceFromMesh(mesh, i, f); for (let k = 0; k < 3; k++) index[i * 3 + k] = f.GetValue(k); }
  for (const o of [v, f, mesh, decoder, buffer]) draco.destroy(o);
  return prepareShape({ position, index, scale: info.scale });
}
function hidden(name, s, faces, windowHeight) {
  const { eye, near } = s, decks = new Roofs([eye.x, eye.y, eye.z], RADIUS + 4, Float32Array.from(near.decks.flatMap((d) => Array.from(d.triangles)))), known = new Map();
  const fits = (x, z) => { const c = Math.floor(x + W / 2), r = Math.floor(z + D / 2), k = r * cols + c; let v = known.get(k); if (v === undefined) { const a = c + 0.5 - W / 2, b = r + 0.5 - D / 2; v = slope(a, b) < 0.16 && G(a, b) > 2.5 && (model(a, b) > -Infinity || dry(a, b)); for (let j = -3; j <= 3 && v; j += 3) for (let i = -3; i <= 3 && v; i += 3) if (!tops[(r + j) * cols + c + i]) v = false; known.set(k, v); } return v; };
  const onBridge = (x, z) => decks.height(x, z) > -Infinity, paved = (x, z) => { const d = decks.height(x, z); return d > -Infinity ? d : fits(x, z) ? G(x, z) : null; };
  const cut = hidePhoto({ tiles: [], city }, eye, RADIUS, faces, paved, onBridge), { data } = cut, list = shown(s, windowHeight);
  const gone = (x, y, z) => { const c = Math.floor((x - cut.x0) / cut.cell), r = Math.floor((z - cut.z0) / cut.cell); if (c < 0 || r < 0 || c >= cut.side || r >= cut.side) return false; const o = (r * cut.side + c) * 4; return (y > data[o] && y < data[o + 1]) || (data[o + 3] > 0 && Math.abs(y - data[o + 2]) < data[o + 3]); };
  // What the clean surfaces cover on screen: a tile may also be hidden behind them.
  const SW = 627, SH = 585, zb = new Float32Array(SW * SH), v3 = new THREE.Vector3(), matrix = new THREE.Matrix4().multiplyMatrices(s.camera.projectionMatrix, s.camera.matrixWorldInverse), look = s.camera.getWorldDirection(new THREE.Vector3());
  const project = (x, y, z) => { const d = (x - eye.x) * look.x + (y - eye.y) * look.y + (z - eye.z) * look.z; v3.set(x, y, z).applyMatrix4(matrix); return [(v3.x + 1) / 2 * SW, (1 - v3.y) / 2 * SH, d]; };
  const cover = (...q) => {
    const [a, b, c] = q.map((k) => project(...k)); if (Math.min(a[2], b[2], c[2]) < 0.2) return;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(area) < 1e-6) return;
    for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)); y <= Math.min(SH - 1, Math.max(a[1], b[1], c[1]) - 0.5); y++) for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)); x <= Math.min(SW - 1, Math.max(a[0], b[0], c[0]) - 0.5); x++) {
      const v = ((x + 0.5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + 0.5 - a[1])) / area, w = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / area; if (v < 0 || w < 0 || v + w > 1) continue;
      const near_ = (1 - v - w) / a[2] + v / b[2] + w / c[2]; if (near_ > zb[y * SW + x]) zb[y * SW + x] = near_;
    }
  };
  for (const f of faces) for (let t = 0; t < f.shape.length; t += 6) cover(...[0, 2, 4].map((k) => at(f, f.shape[t + k], f.shape[t + k + 1])));
  for (const d of near.decks) for (let t = 0; t < d.triangles.length; t += 9) cover(...[0, 3, 6].map((k) => Array.from(d.triangles.subarray(t + k, t + k + 3))));
  for (let j = -RADIUS; j < RADIUS; j++) for (let i = -RADIUS; i < RADIUS; i++) { const x = Math.floor(eye.x + i), z = Math.floor(eye.z + j); if (Math.hypot(i, j) > RADIUS || !fits(x + 0.5, z + 0.5)) continue; const g = (a, b) => [x + a, G(x + a, z + b), z + b]; cover(g(0, 0), g(0, 1), g(1, 1)); cover(g(0, 0), g(1, 1), g(1, 0)); }
  const behind = (x, y, z) => { const [a, b, d] = project(x, y, z); if (d < 0.1 || a < 0 || b < 0 || a >= SW || b >= SH) return true; const n = zb[Math.floor(b) * SW + Math.floor(a)]; return n > 0 && d > 1 / n + 0.5; };
  const res = { name, tiles: list.out.length, near: 0, column: 0, columnHidden: 0, tested: 0, all: 0, hidden: 0, hiddenMost: 0, gap: list.missing };
  for (const t of list.out) {
    if (Math.hypot(t.x - eye.x, t.z - eye.z) - t.r < RADIUS) res.near++;
    // Every tile: the highest photographed point of each square metre of its square on the ground.
    const step = grid.side * 2 ** (10 - t.depth), ca = Math.cos(grid.angle), sa = Math.sin(grid.angle), u0 = Math.floor((t.x * ca - t.z * sa - grid.u) / step) * step + grid.u, v0 = Math.floor((-t.z * ca - t.x * sa - grid.v) / step) * step + grid.v;
    let replaced = true, unseen = true;
    for (let v = 0.5; v < step && unseen; v++) for (let u = 0.5; u < step && unseen; u++) { const x = (u0 + u) * ca - (v0 + v) * sa, z = -((u0 + u) * sa + (v0 + v) * ca); if (!inside(x, z)) { replaced = unseen = false; break; } const h = tops[Math.floor(z + D / 2) * cols + Math.floor(x + W / 2)]; if (!h || gone(x, h / 100 - 50, z)) continue; replaced = false; if (!behind(x, h / 100 - 50, z)) unseen = false; }
    if (replaced) res.column++; if (unseen) res.columnHidden++;
    if (!bundled.has(t.i)) continue;
    // Bundled tiles: every bit of the real mesh.
    const g = shapeOf(t); let area = 0, out = 0, dark = 0; const p = new Float32Array(9);
    for (let i = 0; i < g.index.length; i += 3) { for (let c = 0; c < 3; c++) { const o = g.index[i + c] * 3; p[c * 3] = g.position[o] + t.x; p[c * 3 + 1] = g.position[o + 1] + t.y; p[c * 3 + 2] = g.position[o + 2] + t.z; } const q = normal(p, 0); if (q) spots(p, 0, q[3], (x, y, z, part) => { area += part; const c = gone(x, y, z); if (c) out += part; if (c || behind(x, y, z)) dark += part; }); }
    res.tested++; if (out > area * 0.9999) res.all++; if (dark > area * 0.9999) res.hidden++; if (dark > area * 0.99) res.hiddenMost++;
  }
  return res;
}
if (process.env.CALIBRATE) for (let h = 1100; h <= 1250; h += 5) console.error(h, shown(square, h).out.length, shown(bridge, h).out.length);
const WINDOW = Number(process.env.WINDOW ?? 1170), saved = [hidden('square', square, square.held ?? square.plan.faces, WINDOW), hidden('bridge', bridge, bridge.plan.faces, WINDOW)];
log('tiles');

// --- Output.
const n0 = (v) => Math.round(v).toLocaleString('en-US').replaceAll(',', ' '), pc = (v) => `${(v * 100).toFixed(0)} %`, row = (...c) => console.log(`| ${c.join(' | ')} |`), head = (...c) => { row(...c); row(...c.map(() => '---')); }, sum = (list, f) => list.reduce((s, o) => s + f(o), 0);
const within = (a) => objects.filter((o) => o.foot >= SMALL && o.wall[a] + o.roof[a] > 0);
console.log('### Areas\n'); head('area', 'ground plan m²', 'buildings', 'outside walls m²', 'roofs m²', 'open ground m²', 'of it level enough to pave m²');
AREAS.forEach(([name], a) => row(name, n0(total[a]), within(a).length, n0(sum(objects, (o) => o.wall[a])), n0(sum(objects, (o) => o.roof[a])), n0(free[a]), n0(flat[a])));
console.log('\n### Script alone or by hand\n'); head('area', 'buildings script', 'buildings by hand', 'share script', 'walls script m²', 'walls by hand m²', 'share script');
AREAS.forEach(([name], a) => { const l = within(a), s = l.filter((o) => o.safe), x = sum(s, (o) => o.wall[a]), y = sum(objects, (o) => o.wall[a]); row(name, s.length, l.length - s.length, pc(s.length / l.length), n0(x), n0(y - x), pc(x / y)); });
console.log('\n### Why buildings fall out (whole area, one building can have several reasons)\n'); head('reason', 'buildings', 'walls m²');
for (const [k, text] of [['differs', `less than ${pc(AGREE)} of the inner footprint within ${TOLERANCE} m`], ['tall', `higher than ${TALL} m`], ['steep', `more than ${pc(STEEP)} of the roof steeper than 65°`], ['small', `footprint under ${SMALL} m²`], ['untested', 'too narrow to compare']]) { const l = objects.filter((o) => o.why.includes(k)); row(text, l.length, n0(sum(l, (o) => o.wall[3]))); }
row('named landmark', byHand.size, n0(sum(objects.filter((o) => o.name), (o) => o.wall[3])));
console.log('\n### How much the tolerance matters (whole area)\n'); head('tolerance', 'buildings script', 'walls script');
for (const tol of [1, 1.5, 2, 3]) { const l = objects.filter((o) => !o.name && !o.why.some((w) => w !== 'differs') && share(o, tol) >= AGREE), all = within(3); row(`${tol} m`, pc(l.length / all.length), pc(sum(l, (o) => o.wall[3]) / sum(objects, (o) => o.wall[3]))); }
console.log(`\nSolids found: ${objects.length}, of them ${within(3).length} with at least ${SMALL} m² of footprint. The source had ${info.meshes.buildings.features} objects.`);
console.log(`\nMedian of photo minus model over all inner cells: ${median.toFixed(2)} m.`);
console.log('\n### Landmarks by hand\n'); head('place', 'middle of the solid x, z', 'm from route', 'height m', 'agrees', 'would the rule alone catch it');
for (const [name, , , id] of found) { const o = objects[id]; row(name, `${Math.round(o.x)}, ${Math.round(o.z)}`, n0(away(o.x, o.z)), Math.round(o.high), pc(o.agree), o.why.join(', ') || 'no'); }
console.log('\n### Largest other buildings within 100 m of the route that the rule sends to hand work\n'); head('middle x, z', 'walls m²', 'height m', 'agrees', 'reasons');
for (const o of objects.filter((o) => !o.name && !o.safe && o.wall[1] > 0).sort((a, b) => b.wall[1] - a.wall[1]).slice(0, 12)) row(`${Math.round(o.x)}, ${Math.round(o.z)}`, n0(o.wall[1]), Math.round(o.high), pc(o.agree), o.why.join(', '));
const statues = map.points.statues; console.log(`\nStatues in map.json: ${statues.length}, named ${statues.filter((s) => s.name).length}. Within 60 / 100 / 150 m of the route: ${[60, 100, 150].map((d) => statues.filter((s) => away(...s.at) < d).length).join(' / ')}. Bridges in the model: ${info.meshes.bridges.features}.`);
if (bake) {
  console.log('\n### Download, extrapolated from the one square view\n');
  console.log(`Square bake: ${bake.faces} of ${bake.of} faces painted; walls ${n0(bake.sum.wall[1])} m² in ${(bake.sum.wall[0] / 1e6).toFixed(2)} Mpx, roofs ${n0(bake.sum.roof[1])} m² in ${(bake.sum.roof[0] / 1e6).toFixed(2)} Mpx; mean wall dot ${(bake.wallTexel * 100).toFixed(1)} cm; ${(bake.bytes / 1e6).toFixed(2)} MB, ${bake.perPixel.toFixed(3)} bytes per painted pixel. Ground: ${(bake.groundBytes / 1e6).toFixed(2)} MB for ${n0(bake.seen)} m² in view.`);
  console.log(`Bytes per m²: walls ${bake.wall.toFixed(0)}, roofs ${bake.roof.toFixed(0)}, ground ${bake.ground.toFixed(1)}.\n`);
  head('area', 'walls MB', 'roofs MB', 'ground MB', 'together MB', 'only buildings safe for the script, with ground MB');
  AREAS.forEach(([name], a) => { const w = (l) => sum(l, (o) => o.wall[a]) * bake.wall / 1e6, r = (l) => sum(l, (o) => o.roof[a]) * bake.roof / 1e6, g = flat[a] * bake.ground / 1e6, s = objects.filter((o) => o.safe); row(name, n0(w(objects)), n0(r(objects)), g.toFixed(1), n0(w(objects) + r(objects) + g), n0(w(s) + r(s) + g)); });
} else console.log('\n(no bake folder given: download not computed)');
console.log('\n### Photo tiles that could be skipped\n'); head('view', 'tiles shown', 'touching the rebuilt circle', 'replaced (height map)', 'replaced or behind (height map)', 'checked on the real mesh', 'of them replaced', 'of them replaced or behind', 'the same, allowing 1 % left over');
for (const s of saved) row(s.name, s.tiles, s.near, s.column, s.columnHidden, s.tested, s.all, s.hidden, s.hiddenMost);
log('done');
