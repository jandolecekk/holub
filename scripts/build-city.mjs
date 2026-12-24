// Builds public/data from Prague's open data. Run with `npm run data`.
// Buildings, bridges, terrain, aerial image: IPR Praha (CC BY). Water and points: OpenStreetMap (ODbL).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as Lerc from 'lerc';

const AREA = { west: 14.399, south: 50.0795, east: 14.4285, north: 50.0935 };
const IPR = 'https://services5.arcgis.com/SBTXIEUGWbqzUecw/arcgis/rest/services';
const TERRAIN = 'https://tiles.arcgis.com/tiles/SBTXIEUGWbqzUecw/arcgis/rest/services/3D_model_terenu_WEL/ImageServer/tile';
const ORTHO = 'https://gs-pub.praha.eu/imgs/rest/services/ort/letecke_snimkovani/ImageServer/exportImage';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const OUT = new URL('../public/data/', import.meta.url);
const CACHE = new URL('../.cache/', import.meta.url);

const R = 6378137, RAD = Math.PI / 180;
const mercX = (lon) => R * lon * RAD;
const mercY = (lat) => R * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const box = { x0: mercX(AREA.west), x1: mercX(AREA.east), y0: mercY(AREA.south), y1: mercY(AREA.north) };
const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
// Web Mercator stretches distances by 1/cos(lat); undo it so one unit is one metre.
const scale = Math.cos(((AREA.south + AREA.north) / 2) * RAD);
const width = (box.x1 - box.x0) * scale, depth = (box.y1 - box.y0) * scale;
const localX = (mx) => (mx - cx) * scale;
const localZ = (my) => (cy - my) * scale; // north is -z

// The low-detail land around the playable area, so the city does not end in mid-air.
const SURROUND = 3000;
const far = { x0: box.x0 - SURROUND / scale, x1: box.x1 + SURROUND / scale, y0: box.y0 - SURROUND / scale, y1: box.y1 + SURROUND / scale };
const latOf = (my) => (2 * Math.atan(Math.exp(my / R)) - Math.PI / 2) / RAD, lonOf = (mx) => mx / R / RAD;

async function get(url, options = {}) {
  const key = new URL(createHash('sha1').update(url + (options.body ?? '')).digest('hex'), CACHE);
  try { return await readFile(key); } catch { /* not cached yet */ }
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        ...options, signal: AbortSignal.timeout(200000),
        headers: { 'User-Agent': 'holub-map-prototype/0.1', Accept: '*/*', ...options.headers },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = Buffer.from(await res.arrayBuffer());
      await writeFile(key, data);
      return data;
    } catch (error) {
      if (attempt === 4) throw new Error(`${url}: ${error.message}`);
      await new Promise((r) => setTimeout(r, attempt * 3000));
    }
  }
}
const getJson = async (url, options) => JSON.parse((await get(url, options)).toString());

async function mapLimit(items, limit, fn) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

/** Finds the most detailed scene nodes that touch the area. */
async function findLeaves(base) {
  const { nodePages: { nodesPerPage } } = await getJson(`${base}?f=json`);
  const pages = new Map();
  const node = async (i) => {
    const p = Math.floor(i / nodesPerPage);
    if (!pages.has(p)) pages.set(p, getJson(`${base}/nodepages/${p}?f=json`));
    return (await pages.get(p)).nodes[i % nodesPerPage];
  };
  const leaves = [];
  let level = [0];
  while (level.length) {
    const nodes = await mapLimit(level, 8, node);
    level = [];
    for (const n of nodes) {
      const [x, y] = n.obb.center, r = Math.hypot(...n.obb.halfSize);
      const dx = Math.max(box.x0 - x, x - box.x1, 0), dy = Math.max(box.y0 - y, y - box.y1, 0);
      if (n.index !== 0 && Math.hypot(dx, dy) > r) continue;
      if (n.children?.length) level.push(...n.children);
      else if (n.mesh) leaves.push(n);
    }
  }
  return leaves;
}

/** Reads one layer into features, each a flat list of triangle corners in local metres. */
async function readLayer(name) {
  const base = `${IPR}/${name}/SceneServer/layers/0`;
  const leaves = await findLeaves(base);
  const features = new Map();
  await mapLimit(leaves, 6, async (n) => {
    const raw = await get(`${base}/nodes/${n.mesh.geometry.resource}/geometries/0`);
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const view = new DataView(buf);
    const vertices = view.getUint32(0, true), count = view.getUint32(4, true);
    const idsAt = 8 + vertices * (12 + 12 + 8 + 4), rangesAt = idsAt + count * 8;
    if (rangesAt + count * 8 > buf.byteLength) throw new Error(`Unexpected geometry layout in ${name}`);
    for (let f = 0; f < count; f++) {
      const id = Number(view.getBigUint64(idsAt + f * 8, true));
      const first = view.getUint32(rangesAt + f * 8, true), last = view.getUint32(rangesAt + f * 8 + 4, true);
      const points = [];
      for (let v = first * 3; v < (last + 1) * 3; v++) {
        points.push(
          localX(view.getFloat32(8 + v * 12, true) + n.obb.center[0]),
          view.getFloat32(16 + v * 12, true) + n.obb.center[2],
          localZ(view.getFloat32(12 + v * 12, true) + n.obb.center[1]),
        );
      }
      // A feature split between nodes is joined again here.
      if (!features.has(id)) features.set(id, []);
      const all = features.get(id);
      for (const p of points) all.push(p);
    }
  });
  const inside = [...features.values()].filter((p) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 2]); z1 = Math.max(z1, p[i + 2]);
    }
    return x0 > -width / 2 && x1 < width / 2 && z0 > -depth / 2 && z1 < depth / 2;
  });
  console.log(`${name}: ${leaves.length} nodes, ${inside.length} features inside the area`);
  return inside;
}

/** Packs features: u16 xyz + ground height + seed per vertex, u32 indices. */
async function packMesh(file, features, yMin, yMax) {
  const q = (v, min, max) => Math.max(0, Math.min(65535, Math.round(((v - min) / (max - min)) * 65535)));
  const positions = [], extra = [], indices = [];
  features.forEach((p, seed) => {
    let base = Infinity;
    for (let i = 1; i < p.length; i += 3) base = Math.min(base, p[i]);
    const welded = new Map();
    for (let t = 0; t < p.length; t += 9) {
      const tri = [];
      for (let i = t; i < t + 9; i += 3) {
        const x = q(p[i], -width / 2, width / 2), y = q(p[i + 1], yMin, yMax), z = q(p[i + 2], -depth / 2, depth / 2);
        const key = `${x},${y},${z}`;
        let index = welded.get(key);
        if (index === undefined) {
          index = positions.length / 3;
          positions.push(x, y, z); extra.push(q(base, yMin, yMax), (seed * 40503) & 65535);
          welded.set(key, index);
        }
        tri.push(index);
      }
      if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) indices.push(...tri);
    }
  });
  const vertices = positions.length / 3;
  await writeFile(new URL(file, OUT), Buffer.concat([
    Buffer.from(Uint32Array.of(vertices, indices.length).buffer),
    Buffer.from(Uint32Array.from(indices).buffer),
    Buffer.from(Uint16Array.from(positions).buffer),
    Buffer.from(Uint16Array.from(extra).buffer),
  ]));
  console.log(`${file}: ${vertices} vertices, ${indices.length / 3} triangles`);
  return { file, vertices, triangles: indices.length / 3, features: features.length };
}

async function buildTerrain(box, level, nx, nz) {
  await Lerc.load();
  const origin = 20037508.342787, res = 156543.03392804097 / 2 ** level, size = res * 256;
  const tiles = new Map(), wanted = [];
  const pad = res * 2;
  for (let c = Math.floor((box.x0 - pad + origin) / size); c <= Math.floor((box.x1 + pad + origin) / size); c++)
    for (let r = Math.floor((origin - box.y1 - pad) / size); r <= Math.floor((origin - box.y0 + pad) / size); r++) wanted.push([c, r]);
  await mapLimit(wanted, 6, async ([c, r]) => {
    const raw = await get(`${TERRAIN}/${level}/${r}/${c}`);
    const t = Lerc.decode(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    tiles.set(`${c},${r}`, { w: t.width, px: t.pixels[0] });
  });
  const pixel = (gx, gy) => {
    const c = Math.floor(gx / 256), r = Math.floor(gy / 256), t = tiles.get(`${c},${r}`);
    return t.px[(gy - r * 256) * t.w + (gx - c * 256)];
  };
  const heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const gx = (box.x0 + ((box.x1 - box.x0) * i) / (nx - 1) + origin) / res;
    const gy = (origin - (box.y1 - ((box.y1 - box.y0) * j) / (nz - 1))) / res;
    const x = Math.floor(gx), y = Math.floor(gy), u = gx - x, v = gy - y;
    heights[j * nx + i] = (pixel(x, y) * (1 - u) + pixel(x + 1, y) * u) * (1 - v) + (pixel(x, y + 1) * (1 - u) + pixel(x + 1, y + 1) * u) * v;
  }
  return { nx, nz, heights };
}

const overpass = (query, timeout = 50) => getJson(OVERPASS, {
  method: 'POST', body: `data=${encodeURIComponent(`[out:json][timeout:${timeout}];${query}`)}`,
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
});

function joinRings(ways) {
  const same = (a, b) => a.lon === b.lon && a.lat === b.lat;
  const rest = ways.map((w) => [...w]), rings = [];
  while (rest.length) {
    const ring = rest.shift();
    while (!same(ring[0], ring.at(-1))) {
      const end = ring.at(-1), i = rest.findIndex((w) => same(w[0], end) || same(w.at(-1), end));
      if (i < 0) break;
      const [w] = rest.splice(i, 1);
      if (!same(w[0], end)) w.reverse();
      ring.push(...w.slice(1));
    }
    if (same(ring[0], ring.at(-1))) rings.push(ring);
    else console.warn('Skipped an open water ring');
  }
  return rings;
}

function clip(ring, hx = width / 2, hz = depth / 2) {
  const sides = [[0, 1, -hx], [0, -1, -hx], [1, 1, -hz], [1, -1, -hz]];
  let pts = ring;
  for (const [axis, sign, limit] of sides) {
    const d = (p) => p[axis] * sign - limit, out = [];
    pts.forEach((p, i) => {
      const prev = pts[(i + pts.length - 1) % pts.length], a = d(prev), b = d(p);
      if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push([prev[0] + (p[0] - prev[0]) * t, prev[1] + (p[1] - prev[1]) * t]); }
      if (b >= 0) out.push(p);
    });
    pts = out;
  }
  return pts;
}

const toLocal = (p) => [localX(mercX(p.lon)), localZ(mercY(p.lat))];
const round = (p) => p.map((v) => Math.round(v * 10) / 10);

async function buildMap() {
  const b = `(${AREA.south},${AREA.west},${AREA.north},${AREA.east})`;
  const waterData = await overpass(`(way[natural=water]${b};relation[natural=water]${b};);out geom;`);
  const outer = [], inner = [];
  for (const e of waterData.elements) {
    const parts = e.type === 'way' ? [['outer', [e.geometry]]] : ['outer', 'inner'].map((role) =>
      [role, e.members.filter((m) => m.type === 'way' && (m.role || 'outer') === role).map((m) => m.geometry)]);
    for (const [role, ways] of parts) for (const ring of joinRings(ways)) {
      const c = clip(ring.slice(0, -1).map(toLocal)).map(round);
      if (c.length > 2) (role === 'outer' ? outer : inner).push(c);
    }
  }
  const pointData = await overpass(`(node[natural=tree]${b};nwr[~"^(historic|artwork_type)$"~"^(memorial|monument|statue)$"]${b};nwr[amenity=fountain]${b};node[amenity=bench]${b};nwr[outdoor_seating=yes]${b};);out center tags;`);
  const points = { trees: [], statues: [], fountains: [], benches: [], terraces: [] };
  for (const e of pointData.elements) {
    const t = e.tags ?? {}, p = round(toLocal(e.center ?? e));
    if (Math.abs(p[0]) > width / 2 || Math.abs(p[1]) > depth / 2) continue;
    if (t.natural === 'tree') points.trees.push(p);
    else if (t.amenity === 'fountain') points.fountains.push(p);
    else if (t.amenity === 'bench') points.benches.push(p);
    else if (t.outdoor_seating === 'yes') points.terraces.push(p);
    else if (t.memorial !== 'plaque' && t.memorial !== 'stolperstein') points.statues.push({ at: p, name: t.name ?? null });
  }
  // Weirs draw foam on the river, churches get tall windows, lamps light the streets.
  const extra = await overpass(`(way[waterway~"^(weir|dam)$"]${b};way[building~"^(church|cathedral|chapel|basilica|synagogue|monastery)$"]${b};relation[building~"^(church|cathedral|chapel|basilica|synagogue)$"]${b};way[amenity=place_of_worship][building]${b};node[highway=street_lamp]${b};);out geom;`);
  const weirs = [], churches = [];
  points.lamps = [];
  for (const e of extra.elements) {
    if (e.type === 'node') points.lamps.push(round(toLocal(e)));
    else if (e.tags.waterway) weirs.push(e.geometry.map(toLocal).map(round));
    else if (e.type === 'way') churches.push(e.geometry.map(toLocal).map(round));
    else for (const ring of joinRings(e.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.geometry))) churches.push(ring.map(toLocal).map(round));
  }
  return { water: { outer, inner }, weirs, churches, points };
}

/** Everything outside the area as one box per building: i16 x, z in 1/8 m; u8 width, depth, height in 1/2 m; u8 turn. */
async function buildSurroundings() {
  const b = `(${latOf(far.y0)},${lonOf(far.x0)},${latOf(far.y1)},${lonOf(far.x1)})`;
  const { elements } = await overpass(`way[building]${b};out geom tags;`, 180);
  const boxes = [], towers = [];
  for (const e of elements) {
    const ring = e.geometry.map(toLocal);
    if (e.tags.min_height) continue; // hangs above another building
    // Steel towers are open structures, not houses.
    if (e.tags.man_made === 'tower' && /lattice|steel framework/.test(`${e.tags['tower:construction']} ${e.tags.description}`)) {
      towers.push({ at: round(ring.reduce(([a, b], [x, z]) => [a + x / ring.length, b + z / ring.length], [0, 0])), height: parseFloat(e.tags.height) || 40, name: e.tags.name ?? null });
      continue;
    }
    if (ring.every(([x, z]) => Math.abs(x) < width / 2 && Math.abs(z) < depth / 2)) continue;
    let area = 0;
    for (let i = 1; i < ring.length; i++) area += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
    area = Math.abs(area / 2);
    if (area < 70) continue;
    // The tightest rectangle lies along one of the walls.
    let best = null;
    for (let i = 1; i < ring.length; i++) {
      const dx = ring[i][0] - ring[i - 1][0], dz = ring[i][1] - ring[i - 1][1], l = Math.hypot(dx, dz);
      if (l < 1) continue;
      const c = dx / l, s = dz / l;
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const [x, z] of ring) { const u = x * c + z * s, v = z * c - x * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const size = (u1 - u0) * (v1 - v0);
      if (!best || size < best.size) best = { size, c, s, u: (u0 + u1) / 2, v: (v0 + v1) / 2, w: u1 - u0, d: v1 - v0 };
    }
    if (!best) continue;
    let { c, s, u, v, w, d } = best;
    if (d > w) { [w, d] = [d, w]; [c, s, u, v] = [-s, c, v, -u]; }
    d *= Math.max(0.35, area / best.size); // L and U shapes would be too bulky as full rectangles
    const levels = parseFloat(e.tags['building:levels']), tagged = parseFloat(e.tags.height);
    const height = tagged || (levels ? levels * 3.3 + 1 : area > 220 ? 13 + (e.id % 7) : 6 + (e.id % 4));
    const turn = Math.round((((Math.atan2(s, c) / Math.PI) % 1) + 1) % 1 * 255);
    const byte = (n) => Math.max(1, Math.min(255, Math.round(n * 2)));
    boxes.push([Math.round((u * c - v * s) * 8), Math.round((u * s + v * c) * 8), byte(w), byte(d), byte(height), turn]);
  }
  const inRange = boxes.filter(([x, z]) => Math.abs(x) < 32767 && Math.abs(z) < 32767), out = Buffer.alloc(inRange.length * 8);
  inRange.forEach(([x, z, ...bytes], i) => { out.writeInt16LE(x, i * 8); out.writeInt16LE(z, i * 8 + 2); bytes.forEach((n, k) => out.writeUInt8(n, i * 8 + 4 + k)); });
  await writeFile(new URL('around-buildings.bin', OUT), out);

  const waterData = await overpass(`(way[natural=water]${b};relation[natural=water]${b};);out geom;`, 180);
  const water = { outer: [], inner: [] };
  for (const e of waterData.elements) {
    const parts = e.type === 'way' ? [['outer', [e.geometry]]] : ['outer', 'inner'].map((role) =>
      [role, e.members.filter((m) => m.type === 'way' && (m.role || 'outer') === role).map((m) => m.geometry)]);
    for (const [role, ways] of parts) for (const ring of joinRings(ways)) {
      const c = clip(ring.slice(0, -1).map(toLocal), width / 2 + SURROUND, depth / 2 + SURROUND);
      let area = 0;
      c.forEach((p, i) => { const q = c[(i + 1) % c.length]; area += p[0] * q[1] - q[0] * p[1]; });
      if (Math.abs(area) > 4000) water[role].push(c.filter((_, i) => c.length < 40 || i % 2 === 0).map((p) => p.map(Math.round)));
    }
  }
  return { count: inRange.length, towers, water };
}

await mkdir(OUT, { recursive: true });
await mkdir(CACHE, { recursive: true });
const imageWidth = 4096, imageHeight = Math.round((imageWidth * depth) / width);
const ortho = `${ORTHO}?bbox=${box.x0},${box.y0},${box.x1},${box.y1}&bboxSR=3857&imageSR=3857&size=${imageWidth},${imageHeight}&format=jpg&compressionQuality=80&f=image`;
const farSize = 1536, farOrtho = `${ORTHO}?bbox=${far.x0},${far.y0},${far.x1},${far.y1}&bboxSR=3857&imageSR=3857&size=${farSize},${Math.round((farSize * (far.y1 - far.y0)) / (far.x1 - far.x0))}&format=jpg&compressionQuality=75&f=image`;
const [buildings, bridges, terrain, map, image, farTerrain, around, farImage] = await Promise.all([
  readLayer('Budovy_3D_WSL1'), readLayer('Budovy_3D_WSL2'), buildTerrain(box, 15, 641, 433), buildMap(), get(ortho),
  buildTerrain(far, 12, 161, 145), buildSurroundings(), get(farOrtho),
]);
for (const jpg of [image, farImage]) if (jpg[0] !== 0xff || jpg[1] !== 0xd8) throw new Error('The aerial image is not a JPEG');
await writeFile(new URL('ortho.jpg', OUT), image);
await writeFile(new URL('around.jpg', OUT), farImage);

let yMin = Infinity, yMax = -Infinity;
for (const h of terrain.heights) { yMin = Math.min(yMin, h); yMax = Math.max(yMax, h); }
for (const p of [...buildings, ...bridges]) for (let i = 1; i < p.length; i += 3) { yMin = Math.min(yMin, p[i]); yMax = Math.max(yMax, p[i]); }
if (yMin < 150 || yMax > 450) throw new Error(`Implausible heights for Prague: ${yMin} to ${yMax} m`);
const meshes = {
  buildings: await packMesh('buildings.bin', buildings, yMin, yMax),
  bridges: await packMesh('bridges.bin', bridges, yMin, yMax),
};
await writeFile(new URL('terrain.bin', OUT), Buffer.from(Uint16Array.from(terrain.heights, (h) => Math.round(((h - yMin) / (yMax - yMin)) * 65535)).buffer));
// Decimetres above sea level.
await writeFile(new URL('around-terrain.bin', OUT), Buffer.from(Uint16Array.from(farTerrain.heights, (h) => Math.round(h * 10)).buffer));
await writeFile(new URL('map.json', OUT), JSON.stringify(map));
await writeFile(new URL('city.json', OUT), JSON.stringify({
  name: 'Praha', area: AREA, center: { x: cx, y: cy }, scale, width, depth, yMin, yMax,
  terrain: { file: 'terrain.bin', nx: terrain.nx, nz: terrain.nz }, ortho: 'ortho.jpg', map: 'map.json', meshes,
  around: {
    margin: SURROUND, terrain: { file: 'around-terrain.bin', nx: farTerrain.nx, nz: farTerrain.nz }, ortho: 'around.jpg',
    buildings: { file: 'around-buildings.bin', count: around.count }, towers: around.towers, water: around.water,
  },
}, null, 2));
console.log(`Area ${width.toFixed(0)} x ${depth.toFixed(0)} m, heights ${yMin.toFixed(1)} to ${yMax.toFixed(1)} m`);
console.log(`Water ${map.water.outer.length} + ${map.water.inner.length} islands,`, Object.entries(map.points).map(([k, v]) => `${k} ${v.length}`).join(', '));
