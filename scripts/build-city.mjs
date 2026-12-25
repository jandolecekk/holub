// Builds public/data from a city's open data. Run with `npm run data`, or `npm run data -- --city=brno`.
// Everything that belongs to one city is in scripts/cities; water, points and routes come from OpenStreetMap (ODbL).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as Lerc from 'lerc';

const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const { default: CITY } = await import(`./cities/${option('city') ?? 'prague'}.mjs`);
const AREA = CITY.area;
const OUT = new URL(`../public/data/${CITY.folder && `${CITY.folder}/`}`, import.meta.url);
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

// How far around the playable area water is mapped.
const SURROUND = CITY.water;
const far = { x0: box.x0 - SURROUND / scale, x1: box.x1 + SURROUND / scale, y0: box.y0 - SURROUND / scale, y1: box.y1 + SURROUND / scale };
/** The area with the plain town around it, see `around` of a city. */
const EDGE = CITY.around?.margin ?? 0, wide = { x0: box.x0 - EDGE / scale, x1: box.x1 + EDGE / scale, y0: box.y0 - EDGE / scale, y1: box.y1 + EDGE / scale };
const latOf = (my) => (2 * Math.atan(Math.exp(my / R)) - Math.PI / 2) / RAD, lonOf = (mx) => mx / R / RAD;

/** `url` may be a list of servers that give the same answer: they are tried in turn, and the first one names the copy in the cache. */
async function get(url, options = {}) {
  const urls = [url].flat(); url = urls[0];
  const key = new URL(createHash('sha1').update(url + (options.body ?? '')).digest('hex'), CACHE);
  try { return await readFile(key); } catch { /* not cached yet */ }
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(urls[(attempt - 1) % urls.length], {
        ...options, signal: AbortSignal.timeout(200000),
        headers: { 'User-Agent': 'holub-map-prototype/0.1', Accept: '*/*', ...options.headers },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = Buffer.from(await res.arrayBuffer());
      await writeFile(key, data);
      return data;
    } catch (error) {
      if (attempt === 4 * urls.length) throw new Error(`${url}: ${error.message}`);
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

/** Finds the most detailed scene nodes that touch a rectangle. */
async function findLeaves({ url: base, degrees }, box) {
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
      // Sizes are metres in any case; Web Mercator stretches them.
      const [x, y] = degrees ? [mercX(n.obb.center[0]), mercY(n.obb.center[1])] : n.obb.center, r = Math.hypot(...n.obb.halfSize) / (degrees ? scale : 1);
      const dx = Math.max(box.x0 - x, x - box.x1, 0), dy = Math.max(box.y0 - y, y - box.y1, 0);
      if (n.index !== 0 && Math.hypot(dx, dy) > r) continue;
      if (n.children?.length) level.push(...n.children);
      else if (n.mesh) leaves.push(n);
    }
  }
  return leaves;
}

/** Attribute of every feature of a node, in the order of its geometry. */
async function readAttribute(base, field, node, count) {
  const { attributeStorageInfo } = await getJson(`${base}?f=json`), info = attributeStorageInfo.find((a) => a.name === field);
  if (info?.attributeValues.valueType !== 'Float64') throw new Error(`${field} is not a number with eight bytes`);
  const raw = await get(`${base}/nodes/${node}/attributes/${info.key}/0`);
  if (raw.readUInt32LE(0) !== count) throw new Error(`${field}: ${raw.readUInt32LE(0)} values for ${count} features`);
  return Array.from({ length: count }, (_, i) => raw.readDoubleLE(8 + i * 8)); // eight-byte numbers start at a multiple of eight
}

/** Reads one layer into features, each a flat list of triangle corners in local metres. Nodes are joined in their own order, whichever arrives first. */
async function readLayer(layer, within = box) {
  const { url: base, degrees, join } = layer, [mx, my] = degrees ? [mercX, mercY] : [(x) => x, (y) => y];
  const leaves = await findLeaves(layer, within);
  const parts = await mapLimit(leaves, 6, async (n) => {
    const raw = await get(`${base}/nodes/${n.mesh.geometry.resource}/geometries/0`);
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const view = new DataView(buf);
    const vertices = view.getUint32(0, true), count = view.getUint32(4, true);
    const idsAt = 8 + vertices * (12 + 12 + 8 + 4), rangesAt = idsAt + count * 8;
    if (rangesAt + count * 8 > buf.byteLength) throw new Error(`Unexpected geometry layout in ${base}`);
    const joined = join && await readAttribute(base, join, n.mesh.attribute.resource, count);
    return Array.from({ length: count }, (_, f) => {
      const own = Number(view.getBigUint64(idsAt + f * 8, true)), id = joined ? joined[f] || `part ${own}` : own;
      const first = view.getUint32(rangesAt + f * 8, true), last = view.getUint32(rangesAt + f * 8 + 4, true);
      const points = [];
      for (let v = first * 3; v < (last + 1) * 3; v++) {
        points.push(
          localX(mx(view.getFloat32(8 + v * 12, true) + n.obb.center[0])),
          view.getFloat32(16 + v * 12, true) + n.obb.center[2],
          localZ(my(view.getFloat32(12 + v * 12, true) + n.obb.center[1])),
        );
      }
      return [id, points];
    });
  });
  const features = new Map();
  for (const [id, points] of parts.flat()) {
    // A feature split between nodes is joined again here.
    if (!features.has(id)) features.set(id, []);
    const all = features.get(id);
    for (const p of points) all.push(p);
  }
  console.log(`${base.split('/').at(-4)}: ${leaves.length} nodes, ${features.size} features`);
  return [...features.values()];
}

/** Is all of a feature closer to the middle than this? */
function inside(p, hx = width / 2, hz = depth / 2) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 2]); z1 = Math.max(z1, p[i + 2]);
  }
  return x0 > -hx && x1 < hx && z0 > -hz && z1 < hz;
}

/** Packs features: u16 xyz + ground height + seed per vertex, u32 indices. */
async function packMesh(file, features, yMin, yMax, width_ = width, depth_ = depth) {
  const q = (v, min, max) => Math.max(0, Math.min(65535, Math.round(((v - min) / (max - min)) * 65535)));
  const positions = [], extra = [], indices = [];
  features.forEach((p, seed) => {
    let base = Infinity;
    for (let i = 1; i < p.length; i += 3) base = Math.min(base, p[i]);
    const welded = new Map();
    for (let t = 0; t < p.length; t += 9) {
      const tri = [];
      for (let i = t; i < t + 9; i += 3) {
        const x = q(p[i], -width_ / 2, width_ / 2), y = q(p[i + 1], yMin, yMax), z = q(p[i + 2], -depth_ / 2, depth_ / 2);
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

/** Heights of the bare ground on a grid of `nx` by `nz` over a rectangle. */
async function buildTerrain({ url, level, nx, nz }, box) {
  await Lerc.load();
  const origin = 20037508.342787, res = 156543.03392804097 / 2 ** level, size = res * 256;
  const tiles = new Map(), wanted = [];
  const pad = res * 2;
  for (let c = Math.floor((box.x0 - pad + origin) / size); c <= Math.floor((box.x1 + pad + origin) / size); c++)
    for (let r = Math.floor((origin - box.y1 - pad) / size); r <= Math.floor((origin - box.y0 + pad) / size); r++) wanted.push([c, r]);
  await mapLimit(wanted, 6, async ([c, r]) => {
    const raw = await get(`${url}/${level}/${r}/${c}`);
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

const overpass = (query, timeout = 50) => getJson(CITY.overpass, {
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
  if (CITY.trees) points.trees = (await readPoints(CITY.trees)).map((p) => p.at);
  if (CITY.lamps) {
    const { field, kinds, lantern } = CITY.lamps;
    points.lamps = (await readPoints(CITY.lamps)).flatMap(({ at, of }) => (kinds[of[field]] ? { at, kind: of[lantern.field]?.startsWith(lantern.starts) ? 'lantern' : kinds[of[field]] } : []));
  }
  if (CITY.statues) Object.assign(points, await sortStatues(b));
  const weirs = (await overpass(`way[waterway~"^(weir|dam)$"]${b};out geom;`)).elements.map((e) => e.geometry.map(toLocal).map(round));
  return { water: { outer, inner }, weirs, points };
}

/** Points of a feature service of the city that lie in the area, with their attributes. */
async function readPoints({ url, where = '1=1' }) {
  const found = [], PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const query = new URLSearchParams({ where, geometry: `${AREA.west},${AREA.south},${AREA.east},${AREA.north}`, geometryType: 'esriGeometryEnvelope', inSR: 4326, outSR: 4326, outFields: '*', orderByFields: 'objectid', resultOffset: from, resultRecordCount: PAGE, f: 'geojson' });
    const { features } = await getJson(`${url}/query?${query}`);
    if (!features) throw new Error(`${url}: no answer`);
    for (const { geometry, properties } of features) {
      const [lon, lat] = geometry.type === 'MultiPoint' ? geometry.coordinates[0] : geometry.coordinates;
      found.push({ at: round(toLocal({ lon, lat })), of: properties });
    }
    if (features.length < PAGE) return found;
  }
}

const idOf = (e) => e.type[0] + e.id;
/** Memorials by tag and by id, without names: whose they are does not matter to the game. A place that is gone from the map stops the build, so that nobody loses it without noticing. */
let memorials = null;
function readMemorials() {
  const { tags, places } = CITY.memorials, b = `(${AREA.south - 0.002},${AREA.west - 0.003},${AREA.north + 0.002},${AREA.east + 0.003})`;
  const ids = (letter) => places.filter((p) => p.osm?.[0] === letter).map((p) => p.osm.slice(1)).join(',');
  return memorials ??= overpass(`(nwr[memorial~"^(${Object.keys(tags).join('|')})$"]${b};node(id:${ids('n')});way(id:${ids('w')}););out center tags;`).then(({ elements }) => {
    const listed = places.map(({ osm, at, reach, why }) => {
      const e = osm && elements.find((other) => idOf(other) === osm);
      if (osm && !e) throw new Error(`Memorial ${osm} (${why}) is not in OpenStreetMap any more`);
      return { osm: osm ?? null, at: round(toLocal(e ? e.center ?? e : { lat: at[0], lon: at[1] })), reach, why };
    });
    const tagged = elements.filter((e) => tags[e.tags?.memorial] && !places.some((p) => p.osm === idOf(e)))
      .map((e) => ({ osm: idOf(e), at: round(toLocal(e.center ?? e)), ...tags[e.tags.memorial] }));
    return [...listed, ...tagged];
  });
}

/** Only statues on the list are targets. The others are kept with the reason why not. */
async function sortStatues(b) {
  const { targets, saint, modern } = CITY.statues, statues = [], spared = [], solemn = new Set((await readMemorials()).map((m) => m.osm));
  const { elements } = await overpass(`(nwr[~"^(historic|artwork_type)$"~"^(memorial|monument|statue)$"]${b};nwr[tourism=artwork]${b};);out center tags;`);
  for (const e of elements) {
    const t = e.tags, id = idOf(e), at = round(toLocal(e.center ?? e)), name = t.name ?? null, said = `${name} ${t.description ?? ''}`;
    if (t.memorial === 'plaque' || t.memorial === 'stolperstein') continue;
    if (targets[id] && !solemn.has(id)) { statues.push({ at, name: targets[id].name ?? name, osm: id }); continue; }
    const why = solemn.has(id) ? 'memorial' : t.statue === 'saint' || t.religion || saint.test(said) ? 'saint' : modern.includes(id) || parseInt(t.start_date) >= 1950 ? 'modern' : 'unclear';
    spared.push({ at, name, osm: id, why });
  }
  const lost = Object.keys(targets).filter((id) => !statues.some((s) => s.osm === id));
  if (lost.length) throw new Error(`Statues not in OpenStreetMap any more: ${lost.join(', ')}`);
  return { statues, spared };
}

/** Lakes and rivers around the area, so the photographed water there can be made to shine too. */
async function buildFarWater() {
  const b = `(${latOf(far.y0)},${lonOf(far.x0)},${latOf(far.y1)},${lonOf(far.x1)})`;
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
  return water;
}

/** Where people walk, cars park and drive, and trams run and stop. Rebuild only this file with `npm run data -- --routes`. */
async function buildRoutes() {
  const b = `(${AREA.south},${AREA.west},${AREA.north},${AREA.east})`;
  const round = (v) => Math.round(v * 10) / 10;
  const toLocal = (p) => [round(localX(mercX(p.lon))), round(localZ(mercY(p.lat)))];
  const within = ([x, z]) => Math.abs(x) < width / 2 - 30 && Math.abs(z) < depth / 2 - 30;
  /** Splits a line into the pieces that lie inside the area. */
  const pieces = (line) => {
    const out = [[]];
    for (const p of line) { if (p && within(p)) out.at(-1).push(p); else if (out.at(-1).length) out.push([]); }
    return out.filter((piece) => piece.length > 1);
  };
  const ringsOf = (e) => (e.type === 'way' ? [e.geometry] : joinRings(e.members.filter((m) => m.type === 'way' && m.role === 'outer').map((m) => m.geometry)))
    .map((ring) => ring.slice(0, -1).map(toLocal)).filter((ring) => ring.length > 2 && ring.every(within));

  const [ways, areas, trams, places, streets, halts] = await Promise.all([
    overpass(`way[highway~"^(pedestrian|footway|living_street|path)$"][!tunnel][!indoor][access!~"^(private|no)$"]${b};out geom tags;`),
    overpass(`(way[place=square]${b};relation[place=square]${b};way[highway=pedestrian][area=yes][!tunnel]${b};relation[highway=pedestrian]${b};wr[amenity=parking][parking~"^(street_side|surface|lane)$"][access!~"^(private|no)$"]${b};);out geom;`),
    overpass(`relation[type=route][route=tram]${b};out geom(${b.slice(1, -1)});`),
    overpass(`(nwr[~"^(historic|memorial|artwork_type)$"~"."]${b};nwr[amenity~"^(townhall|place_of_worship)$"]${b};);out center tags;`),
    overpass(`way[highway~"^((primary|secondary|tertiary)(_link)?|unclassified|residential|living_street)$"]${b};out geom tags;`),
    overpass(`(node[railway=tram_stop]${b};node[public_transport=stop_position][tram=yes]${b};);out;`),
  ]);

  const walks = [], squares = [], parking = [];
  for (const { tags, geometry } of ways.elements) {
    if (tags.area === 'yes') continue;
    const kind = tags.bridge && tags.highway === 'pedestrian' ? 'bridge' : tags.highway === 'pedestrian' ? 'street' : tags.highway === 'living_street' ? 'lane' : 'path';
    for (const line of pieces(geometry.map(toLocal))) walks.push({ kind, line });
  }
  for (const e of areas.elements) {
    if (e.tags.amenity === 'parking') for (const ring of ringsOf(e)) parking.push({ orientation: e.tags.orientation ?? null, ring });
    else for (const ring of ringsOf(e)) squares.push({ name: e.tags.name ?? null, ring });
  }

  const lines = [], seen = new Set();
  for (const { tags, members } of trams.elements) {
    if (!/^\d{1,2}$/.test(tags.ref ?? '') || Number(tags.ref) > 40) continue; // day lines only
    const track = members.filter((m) => m.type === 'way' && !/platform|stop/.test(m.role) && m.geometry).map((m) => m.geometry.map((p) => p && toLocal(p)));
    let path = [];
    const close = () => { for (const line of pieces(path)) add(line); path = []; };
    const add = (line) => {
      let length = 0;
      for (let i = 1; i < line.length; i++) length += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
      const key = JSON.stringify(line);
      if (length > 250 && !seen.has(key)) { seen.add(key); lines.push({ line: tags.ref, to: tags.to ?? null, path: line }); }
    };
    const equal = (p, q) => p && q && p[0] === q[0] && p[1] === q[1];
    track.forEach((way, i) => {
      if (!path.length) {
        const next = track[i + 1];
        path = next && (equal(way[0], next[0]) || equal(way[0], next.at(-1))) ? way.toReversed() : [...way];
      } else if (equal(path.at(-1), way[0])) path.push(...way.slice(1));
      else if (equal(path.at(-1), way.at(-1))) path.push(...way.toReversed().slice(1));
      else { close(); path = [...way]; }
    });
    close();
  }

  const quiet = [], ceremonies = [];
  for (const e of places.elements) {
    const t = e.tags ?? {}, p = toLocal(e.center ?? e);
    if (!within(p)) continue;
    if (t.amenity) ceremonies.push(p);
    else if (t.memorial !== 'stolperstein' && (t.memorial === 'war_memorial' || CITY.quiet.test(t.name ?? ''))) quiet.push(p);
  }
  // The game keeps a circle free around these. Smaller ones are only in memorials.json.
  if (CITY.memorials) for (const m of await readMemorials()) if (m.reach >= 14 && within(m.at)) quiet.push(m.at);
  const roads = [], closed = /^(no|private)$/;
  for (const { tags: t, geometry } of streets.elements) {
    if ((t.tunnel && t.tunnel !== 'no') || t.area === 'yes') continue;
    // The most specific tag decides: a street closed to vehicles can still be open to cars.
    if (closed.test(t.motorcar ?? t.motor_vehicle ?? t.vehicle ?? t.access ?? '')) continue;
    const limit = parseFloat(t.maxspeed) / 3.6 || Infinity, usual = t.highway === 'living_street' ? 4 : t.highway === 'residential' ? 7 : 10;
    const oneway = /^(yes|true|1|-1)$/.test(t.oneway ?? '') || (t.junction === 'roundabout' && t.oneway !== 'no');
    const points = geometry.map(toLocal);
    if (t.oneway === '-1') points.reverse();
    for (const line of pieces(points)) roads.push({ line, oneway, speed: round(Math.min(usual, limit)) });
  }

  /** Distance from a point to the nearest tram track. */
  const toTrack = ([x, z]) => {
    let best = Infinity;
    for (const { path } of lines) for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], dx = path[i][0] - ax, dz = path[i][1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return best;
  };
  const stops = [];
  for (const e of halts.elements) {
    const at = toLocal(e), name = e.tags?.name ?? null;
    if (!within(at) || toTrack(at) > 4) continue;
    // Some stops are mapped twice. The two directions are about 3 m apart and stay separate.
    const twin = stops.find((s) => Math.hypot(s.at[0] - at[0], s.at[1] - at[1]) < 1.5);
    if (twin) twin.name ??= name;
    else stops.push({ at, name });
  }
  await writeFile(new URL('routes.json', OUT), JSON.stringify({ walks, squares, parking, trams: lines, quiet, ceremonies, roads, stops }));
  console.log(`routes.json: ${roads.length} roads, ${stops.length} tram stops, ${walks.length} walks, ${squares.length} squares, ${parking.length} parking areas, ${lines.length} tram runs, ${quiet.length} quiet places, ${ceremonies.length} ceremony places`);
}

await mkdir(OUT, { recursive: true });
await mkdir(CACHE, { recursive: true });
await buildRoutes();
if (process.argv.includes('--routes')) process.exit();
const [buildings, bridges, terrain, map, farWater, outer] = await Promise.all([
  readLayer(CITY.buildings, CITY.around ? wide : box), CITY.bridges ? readLayer(CITY.bridges) : [], buildTerrain(CITY.terrain, box), buildMap(), buildFarWater(),
]).then(([all, over, ...rest]) => [all.filter((p) => inside(p)), over.filter((p) => inside(p)), ...rest, CITY.around && all.filter((p) => !inside(p))]);

let yMin = Infinity, yMax = -Infinity;
for (const h of terrain.heights) { yMin = Math.min(yMin, h); yMax = Math.max(yMax, h); }
for (const p of [...buildings, ...bridges]) for (let i = 1; i < p.length; i += 3) { yMin = Math.min(yMin, p[i]); yMax = Math.max(yMax, p[i]); }
if (yMin < CITY.heights[0] || yMax > CITY.heights[1]) throw new Error(`Implausible heights for ${CITY.name}: ${yMin} to ${yMax} m`);
const meshes = {
  buildings: await packMesh('buildings.bin', buildings, yMin, yMax),
  bridges: await packMesh('bridges.bin', bridges, yMin, yMax),
};
const packHeights = (heights) => Buffer.from(Uint16Array.from(heights, (h) => Math.round(((h - yMin) / (yMax - yMin)) * 65535)).buffer);
await writeFile(new URL('terrain.bin', OUT), packHeights(terrain.heights));
await writeFile(new URL('map.json', OUT), JSON.stringify(map));
const extra = {};
if (CITY.around) {
  const hx = width / 2 + EDGE, hz = depth / 2 + EDGE, houses = outer.filter((p) => inside(p, hx, hz)), ground = await buildTerrain({ ...CITY.terrain, ...CITY.around.terrain }, wide);
  // One range of heights for both, so the ground outside is cut where it lies a little lower.
  console.log(`Ground outside from ${ground.heights.reduce((a, h) => Math.min(a, h), Infinity).toFixed(1)} m`);
  extra.town = {
    margin: EDGE, buildings: await packMesh('around.bin', houses.map((p) => p.map((v, i) => (i % 3 === 1 ? Math.min(yMax, Math.max(yMin, v)) : v))), yMin, yMax, hx * 2, hz * 2),
    terrain: { file: 'around-terrain.bin', nx: ground.nx, nz: ground.nz },
  };
  await writeFile(new URL('around-terrain.bin', OUT), packHeights(ground.heights.map((h) => Math.min(yMax, Math.max(yMin, h)))));
}
if (CITY.datum !== undefined) extra.datum = CITY.datum;
if (CITY.memorials) { extra.memorials = 'memorials.json'; await writeFile(new URL('memorials.json', OUT), JSON.stringify(await readMemorials())); }
await writeFile(new URL('city.json', OUT), JSON.stringify({
  name: CITY.name, area: AREA, center: { x: cx, y: cy }, scale, width, depth, yMin, yMax,
  terrain: { file: 'terrain.bin', nx: terrain.nx, nz: terrain.nz }, photo: CITY.photo, map: 'map.json', meshes,
  around: { margin: SURROUND, water: farWater }, ...extra,
}, null, 2));
console.log(`Area ${width.toFixed(0)} x ${depth.toFixed(0)} m, heights ${yMin.toFixed(1)} to ${yMax.toFixed(1)} m`);
console.log(`Water ${map.water.outer.length} + ${map.water.inner.length} islands,`, Object.entries(map.points).map(([k, v]) => `${k} ${v.length}`).join(', '));
