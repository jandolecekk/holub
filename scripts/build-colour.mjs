// Bakes the colour of roofs and ground from the national aerial photo, small and with the shadows of that morning taken out.
// Run after build-city.mjs: `npm run data:colour -- --city=brno`. Needs `npm install --prefix scripts/near` once. Photo: ČÚZK (CC BY 4.0).
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { HeightField } from '../src/city/height-field.ts';

const sharp = createRequire(new URL('./near/package.json', import.meta.url))('sharp');
const id = process.argv.find((a) => a.startsWith('--city='))?.slice(7) ?? 'brno', { default: CITY } = await import(`./cities/${id}.mjs`);
if (!CITY.colour) throw new Error(`${CITY.name} has no aerial photo in scripts/cities/${id}.mjs`);
const DATA = new URL(`../public/data/${CITY.folder && `${CITY.folder}/`}`, import.meta.url), CACHE = new URL('../.cache/', import.meta.url);
const info = JSON.parse(await readFile(new URL('city.json', DATA))), { width, depth, scale, center, yMin, yMax, town } = info, { url, step, tiles, quality, far } = CITY.colour;
await mkdir(CACHE, { recursive: true });

async function get(address) {
  const key = new URL(createHash('sha1').update(address).digest('hex'), CACHE);
  try { return await readFile(key); } catch { /* not cached yet */ }
  const res = await fetch(address, { signal: AbortSignal.timeout(100000), headers: { 'User-Agent': 'holub-map-prototype/0.1' } });
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error(`Aerial photo: HTTP ${res.status}, ${res.headers.get('content-type')}`);
  const data = Buffer.from(await res.arrayBuffer());
  await writeFile(key, data);
  return data;
}

/** The photo over a rectangle around the middle, as RGB bytes, fetched in squares the service is happy with. */
async function photo(w, d, cols, rows) {
  const PIECE = 1024, out = Buffer.alloc(cols * rows * 3);
  const mx = (c) => center.x + ((c / cols - 0.5) * w) / scale, my = (r) => center.y - ((r / rows - 0.5) * d) / scale;
  for (let r = 0; r < rows; r += PIECE) for (let c = 0; c < cols; c += PIECE) {
    const nx = Math.min(PIECE, cols - c), ny = Math.min(PIECE, rows - r);
    const query = new URLSearchParams({ bbox: [mx(c), my(r + ny), mx(c + nx), my(r)].join(), bboxSR: 3857, imageSR: 3857, size: `${nx},${ny}`, format: 'png24', f: 'image' });
    const { data, info: got } = await sharp(await get(`${url}/export?${query}`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (got.width !== nx || got.height !== ny || got.channels !== 3) throw new Error(`Aerial photo came as ${got.width} x ${got.height}`);
    for (let y = 0; y < ny; y++) data.copy(out, ((r + y) * cols + c) * 3, y * nx * 3, (y + 1) * nx * 3);
  }
  return out;
}

const read = async (file) => { const b = await readFile(new URL(file, DATA)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const height = (v) => yMin + (v / 65535) * (yMax - yMin);
/** Highest thing over every square metre of a rectangle, houses and ground. */
async function surface(w, d, grid, files) {
  const field = new HeightField(w, d, grid.nx, grid.nz, Float32Array.from(new Uint16Array(await read(grid.file)), height));
  for (const [file, fw, fd] of files) {
    const data = await read(file), [n, count] = new Uint32Array(data, 0, 2), p = new Uint16Array(data, 8 + count * 4, n * 3);
    field.addBuildings(Float32Array.from(p, (v, i) => (i % 3 === 1 ? height(v) : (v / 65535 - 0.5) * (i % 3 ? fd : fw))), new Uint32Array(data, 8, count));
  }
  const cols = Math.ceil(w), rows = Math.ceil(d), out = new Float32Array(cols * rows), open = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const x = c + 0.5 - w / 2, z = r + 0.5 - d / 2; const ground = field.ground(x, z), top = field.surface(x, z), i = r * cols + c; out[i] = Math.max(ground, top); open[i] = top < ground + 0.5 ? 1 : 0; }
  return { cols, rows, tops: out, open };
}

/** Metres by which the shadow of something else rises over each square metre: above 0 the sun does not get there. */
function shadow({ cols, rows, tops, cell = 1 }, azimuth, elevation) {
  const sx = Math.sin(azimuth), sz = -Math.cos(azimuth), rise = Math.tan(elevation), out = new Float32Array(cols * rows).fill(-99), REACH = Math.min(90, 70 / rise);
  for (let d = 1.5 * cell; d < REACH; d += cell) {
    const dc = Math.round((sx * d) / cell), dr = Math.round((sz * d) / cell), up = d * rise;
    for (let r = Math.max(0, -dr); r < Math.min(rows, rows - dr); r++) for (let c = Math.max(0, -dc); c < Math.min(cols, cols - dc); c++) {
      const i = r * cols + c, over = tops[i + dr * cols + dc] - up - tops[i];
      if (over > out[i]) out[i] = over;
    }
  }
  return out;
}

/** The same heights with fewer dots, enough to look for the sun. */
function coarser({ cols, rows, tops }, cell) {
  const c2 = Math.floor(cols / cell), r2 = Math.floor(rows / cell);
  return { cols: c2, rows: r2, cell, tops: Float32Array.from({ length: c2 * r2 }, (_, i) => tops[Math.floor(i / c2) * cell * cols + (i % c2) * cell]) };
}

const linear = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const byte = (v) => Math.max(0, Math.min(255, Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255)));
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];

/** Takes the shadows out in place. The sun is found by trying: at the right spot the calculated shadows are darkest and what lies beside them brightest. */
function plain(rgb, cols, rows, metres, ground) {
  const at = (c, r) => Math.min(ground.rows - 1, Math.floor((r + 0.5) * metres)) * ground.cols + Math.min(ground.cols - 1, Math.floor((c + 0.5) * metres));
  const light = (i) => 0.25 * linear[rgb[i]] + 0.6 * linear[rgb[i + 1]] + 0.15 * linear[rgb[i + 2]];
  const rough = coarser(ground, 3), dots = [];
  for (let i = 0; i < rough.tops.length; i++) {
    const c = Math.min(cols - 1, Math.floor(((i % rough.cols) * 3 + 0.5) / metres)), r = Math.min(rows - 1, Math.floor((Math.floor(i / rough.cols) * 3 + 0.5) / metres));
    dots.push([i, Math.log(light((r * cols + c) * 3) + 0.004)]);
  }
  const fit = (a, e) => { const s = shadow(rough, a * RAD, e * RAD); let n = 0, m = 0, dark = 0, lit = 0; for (const [i, l] of dots) if (s[i] > 1) { n++; dark += l; } else if (s[i] < -1) { m++; lit += l; } return (lit / m - dark / n) * Math.sqrt(n / (n + m)) * Math.sqrt(m / (n + m)); };
  const RAD = Math.PI / 180;
  let best = [0, 0, -Infinity];
  for (let a = 60; a <= 300; a += 12) for (const e of [25, 35, 45, 55]) { const v = fit(a, e); if (v > best[2]) best = [a, e, v]; }
  for (const by of [5, 2, 1]) for (let again = true; again;) { again = false; for (const [da, de] of [[by, 0], [-by, 0], [0, by], [0, -by]]) { const v = fit(best[0] + da, best[1] + de); if (v > best[2]) { best = [best[0] + da, best[1] + de, v]; again = true; } } }
  const [azimuth, elevation] = best, deep = shadow(ground, azimuth * RAD, elevation * RAD);

  // How much brighter the same paving is in the sun, colour by colour: compared across edges of shadow, far enough apart
  // that a house which leans or stands a little off in the photo does not matter.
  const gains = [[], [], []], paving = [[], [], []], away = Math.round(7 / metres), dc = Math.round(Math.sin(azimuth * RAD) * away), dr = Math.round(-Math.cos(azimuth * RAD) * away);
  for (let r = away; r < rows - away; r += 3) for (let c = away; c < cols - away; c += 3) {
    const i = at(c, r), j = at(c - dc, r - dr);
    if (!(ground.open[i] && ground.open[j] && deep[i] > 2 && deep[i] < 6 && deep[j] < -0.8)) continue;
    const p = (r * cols + c) * 3, q = ((r - dr) * cols + c - dc) * 3;
    // Neither grass nor a spot that the sun reaches after all.
    if (rgb[q + 1] > rgb[q] * 1.06 || light(q) < light(p) * 2.5) continue;
    for (let k = 0; k < 3; k++) paving[k].push(linear[rgb[q + k]] / light(q));
    for (let k = 0; k < 3; k++) gains[k].push(Math.log((linear[rgb[q + k]] + 0.002) / (linear[rgb[p + k]] + 0.002)));
  }
  const gain = gains.map(middle), tone = paving.map(middle), total = 0.25 * gain[0] + 0.6 * gain[1] + 0.15 * gain[2], clear = shadow(rough, azimuth * RAD, elevation * RAD), lit = middle(dots.filter(([i]) => clear[i] < -1).map(([, l]) => l));
  const wide = 3, near = new Float32Array(deep.length).fill(-99); // calculated edges are a little off: look around
  for (let r = wide; r < ground.rows - wide; r++) for (let c = wide; c < ground.cols - wide; c++) { let m = -99; for (let v = -wide; v <= wide; v++) for (let u = -wide; u <= wide; u++) m = Math.max(m, deep[(r + v) * ground.cols + c + u]); near[r * ground.cols + c] = m; }
  // Between the dots of one metre, so no steps show.
  const smooth = (c, r) => {
    const x = Math.max(0, Math.min(ground.cols - 1.001, (c + 0.5) * metres - 0.5)), z = Math.max(0, Math.min(ground.rows - 1.001, (r + 0.5) * metres - 0.5)), u = Math.floor(x), v = Math.floor(z), i = v * ground.cols + u, s = x - u, t = z - v;
    return (Math.max(-9, near[i]) * (1 - s) + Math.max(-9, near[i + 1]) * s) * (1 - t) + (Math.max(-9, near[i + ground.cols]) * (1 - s) + Math.max(-9, near[i + ground.cols + 1]) * s) * t;
  };
  let changed = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const by = Math.max(0, Math.min(1, smooth(c, r) + 1)), p = (r * cols + c) * 3;
    if (by <= 0) continue;
    // The calculation says where a shadow may be, the picture whether it is one: only what is dark gets brighter.
    const w = by * Math.max(0, Math.min(1, (lit - total * 0.45 - Math.log(light(p) + 0.004)) / (total * 0.25)));
    if (w <= 0) continue;
    changed++;
    // So little light came back from there that its colour is mostly noise: keep a third of it, the rest is the tone of sunlit paving.
    const c3 = gain.map((g, k) => linear[rgb[p + k]] * Math.exp(g * w)), bright = 0.25 * c3[0] + 0.6 * c3[1] + 0.15 * c3[2];
    for (let k = 0; k < 3; k++) rgb[p + k] = byte(Math.min(0.85, c3[k] + (bright * tone[k] - c3[k]) * 0.67 * w));
  }
  console.log(`Sun of the photo: ${azimuth} degrees from north, ${elevation} high. Paving in the sun is ${gain.map((g) => Math.exp(g).toFixed(1)).join(' / ')} times brighter (${gains[0].length} pairs). Shadow taken out of ${((100 * changed) / (cols * rows)).toFixed(0)} %`);
}

const files = [], wideW = width + town.margin * 2, wideD = depth + town.margin * 2;
const near = await surface(width, depth, info.terrain, [[info.meshes.buildings.file, width, depth], [town.buildings.file, wideW, wideD]]);
const cols = Math.round(width / step), rows = Math.round(depth / step), rgb = await photo(width, depth, cols, rows);
plain(rgb, cols, rows, step, near);
for (let r = 0; r < tiles[1]; r++) for (let c = 0; c < tiles[0]; c++) {
  const left = Math.round((c * cols) / tiles[0]), top = Math.round((r * rows) / tiles[1]), w = Math.round(((c + 1) * cols) / tiles[0]) - left, h = Math.round(((r + 1) * rows) / tiles[1]) - top, file = `colour-${c}-${r}.webp`;
  const { size } = await sharp(rgb, { raw: { width: cols, height: rows, channels: 3 } }).extract({ left, top, width: w, height: h }).webp({ quality, effort: 6 }).toFile(new URL(file, DATA).pathname);
  files.push(file); console.log(`${file}: ${w} x ${h}, ${(size / 1e6).toFixed(2)} MB`);
}
const farCols = Math.round(wideW / far), farRows = Math.round(wideD / far), outside = await photo(wideW, wideD, farCols, farRows);
plain(outside, farCols, farRows, far, await surface(wideW, wideD, town.terrain, [[info.meshes.buildings.file, width, depth], [town.buildings.file, wideW, wideD]]));
const { size } = await sharp(outside, { raw: { width: farCols, height: farRows, channels: 3 } }).webp({ quality, effort: 6 }).toFile(new URL('around-colour.webp', DATA).pathname);
console.log(`around-colour.webp: ${farCols} x ${farRows}, ${(size / 1e6).toFixed(2)} MB`);
await writeFile(new URL('colour.json', DATA), JSON.stringify({ columns: tiles[0], rows: tiles[1], files, around: 'around-colour.webp' }));
