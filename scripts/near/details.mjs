// Prepares public/data/near/detail: relief, brightness and roughness of materials too fine for the pictures of the near city.
// node scripts/near/details.mjs   Downloads to .cache/near/detail once. Sources: SOURCES-details.md.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SIDE = 512, QUALITY = 78, CACHE = new URL('../../.cache/near/detail/', import.meta.url), OUT = new URL('../../public/data/near/detail/', import.meta.url);
/** `wide`: brightness differences broader than this share of the picture go, the pictures and tints of the city bring those. Order and names as LAYERS in src/city/near/details.ts. */
const LAYERS = [
  { name: 'setts', from: 'PavingStones046', wide: 0.06, shade: 0.8 },
  // Its normals lie a quarter turn off its colours: joints that run up the wall lean up and down in them.
  { name: 'blocks', from: 'medieval_blocks_03', wide: 0.12, turned: true },
  { name: 'stone', from: 'sandstone_cracks', wide: 0.05 },
  { name: 'plaster', from: 'painted_plaster_wall', wide: 0.04 },
  { name: 'rooftile', from: 'clay_roof_tiles_03', wide: 0.08 },
  { name: 'slate', from: 'roof_slates_02', wide: 0.08 },
  { name: 'wood', from: 'weathered_planks', wide: 0.10 },
];

/** Files of one material, downloaded when they are not here yet. */
async function source(id) {
  await mkdir(CACHE, { recursive: true });
  const get = async (url, name) => {
    const file = new URL(name, CACHE);
    if (existsSync(file)) return file;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    await writeFile(file, Buffer.from(await response.arrayBuffer()));
    return file;
  };
  if (/^[A-Z]/.test(id)) {
    const zip = fileURLToPath(await get(`https://ambientcg.com/get?file=${id}_1K-JPG.zip`, `${id}.zip`)), part = (name) => execFileSync('unzip', ['-p', zip, `${id}_1K-JPG_${name}.jpg`], { maxBuffer: 2e7 });
    return { color: part('Color'), normal: part('NormalGL'), rough: part('Roughness'), hollow: part('AmbientOcclusion') };
  }
  const part = async (name) => readFile(await get(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_${name}_1k.jpg`, `${id}_${name}.jpg`));
  return { color: await part('diff'), normal: await part('nor_gl'), rough: await part('rough') };
}

const pixels = async (data) => (await sharp(data).resize(SIDE, SIDE, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })).data;
const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/** Three box blurs, close to a round one. The picture repeats, so it goes on past its edges. */
function blur(from, radius) {
  let a = from;
  for (let n = 0; n < 6; n++) {
    const b = new Float32Array(a.length), along = n % 2 ? SIDE : 1, across = n % 2 ? 1 : SIDE;
    for (let line = 0; line < SIDE; line++) {
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += a[line * across + ((i + SIDE) % SIDE) * along];
      for (let i = 0; i < SIDE; i++) { b[line * across + i * along] = sum / (radius * 2 + 1); sum += a[line * across + ((i + radius + 1) % SIDE) * along] - a[line * across + ((i - radius + SIDE) % SIDE) * along]; }
    }
    a = b;
  }
  return a;
}

await mkdir(OUT, { recursive: true });
let total = 0;
for (const { name, from, wide, shade = 0, turned = false } of LAYERS) {
  const files = await source(from), color = await pixels(files.color), normal = await pixels(files.normal), rough = await pixels(files.rough), hollow = files.hollow && await pixels(files.hollow), n = SIDE * SIDE;
  let light = new Float32Array(n);
  for (let i = 0; i < n; i++) { const [r, g, b] = [0, 1, 2].map((k) => (color[i * 3 + k] / 255) ** 2.2); light[i] = 0.25 * r + 0.6 * g + 0.15 * b; }
  const broad = blur(light, Math.round(SIDE * wide / 2));
  light = light.map((v, i) => Math.min(1.99, (v / Math.max(broad[i], 1e-3)) * (hollow ? 1 - shade * (1 - hollow[i * 3] / 255) : 1)));
  // The mean has to be 1, otherwise a wall changes brightness where the detail fades out. Clipping moves it, so do it twice.
  for (let k = 0; k < 2; k++) { const m = mean(light); light = light.map((v) => Math.min(1.99, v / m)); }
  // Four grey pictures below each other: slope right, slope up, brightness, roughness. Grey keeps them sharp and apart, colour in WebP would not.
  const sheet = Buffer.alloc(n * 4), slope = [0, 1].map((k) => { let s = 0; for (let i = 0; i < n; i++) s += normal[i * 3 + k]; return s / n; });
  for (let i = 0; i < n; i++) {
    const lean = [0, 1].map((k) => normal[i * 3 + k] - slope[k]), [right, up] = turned ? [-lean[1], lean[0]] : lean;
    sheet[i] = byte(right + 128); sheet[n + i] = byte(up + 128);
    sheet[n * 2 + i] = Math.round(light[i] * 128); sheet[n * 3 + i] = rough[i * 3];
  }
  // WebP has no grey, so it is stored as colour with equal parts.
  const webp = await sharp(sheet, { raw: { width: SIDE, height: SIDE * 4, channels: 1 } }).toColourspace('srgb').webp({ quality: QUALITY, effort: 6 }).toBuffer();
  await writeFile(new URL(`${name}.webp`, OUT), webp);
  total += webp.length;
  const spread = Math.sqrt(mean(light.map((v) => (v - 1) ** 2)));
  console.log(`${name.padEnd(9)} ${(webp.length / 1e3).toFixed(0).padStart(4)} kB, brightness ${mean(light).toFixed(3)} +- ${spread.toFixed(3)}, roughness ${(mean(Float32Array.from({ length: n }, (_, i) => rough[i * 3])) / 255).toFixed(2)}`);
}
console.log(`Total ${(total / 1e6).toFixed(2)} MB`);
