/** The city as the builders of the near city see it. */
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { HeightField } from '../../src/city/height-field.ts';
import type { CityMap } from '../../src/city/load.ts';
import { CLAIMS } from './claims.ts';
import { openPhoto } from './photo.ts';
import type { Site } from './types.ts';

const DATA = new URL('../../public/data/', import.meta.url), DATUM = 184;

/** Charles Bridge from tower to tower: middle of the roadway, x and z. */
export const BRIDGE: [number, number][] = [[-494, -81], [-371, -44], [-251, -13.5], [-130, 9], [-40, 29], [4, 39]];
/** Middle of the narrow street from the bridge tower to Old Town Square, found as the way with most room between the houses of the city model: x, z, metres to each side that belong to it. */
export const STREET: [x: number, z: number, reach: number][] = [[56, 53, 16], [78, 55, 16], [118, 56, 16], [137, 52, 16], [154, 44, 16], [174, 43, 16], [186, 49, 20], [212, 50, 20], [231, 55, 16], [262, 54, 16], [280, 47, 16], [296, 42, 17], [304, 47, 17], [318, 45.5, 16], [332, 43.5, 16], [350, 43, 16], [374, 43.5, 16], [376, 25, 16], [382, 14, 18], [404, 5, 24], [430, -2, 24], [455, -12, 24], [474, -20, 22]];
/** Everything a run can rebuild, as the distance in metres to its edge: negative inside. */
export const PLACES: Record<string, { /** x0, z0, x1, z1 */ box: [number, number, number, number]; edge(x: number, z: number): number }> = {
  square: { box: [435, -210, 672, 10], edge: (x, z) => Math.hypot(x - 545, z + 100) - 110 },
  bridge: { box: [-554, -146, 62, 99], edge: (x, z) => toLine(x, z, BRIDGE) - 60 },
  /** The narrow street between the two. It ends where they begin, so nothing is built twice and nothing is left out. */
  karlova: { box: [44, -46, 486, 84], edge: (x, z) => Math.max(toStreet(x, z), -PLACES.bridge.edge(x, z), -PLACES.square.edge(x, z)) },
};

/** Distance to the edge of the strip along the street, negative inside. Its width changes evenly from corner to corner. */
function toStreet(x: number, z: number) {
  let best = Infinity;
  for (let i = 1; i < STREET.length; i++) { const [ax, az, a] = STREET[i - 1], [bx, bz, b] = STREET[i], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z) - (a + (b - a) * t)); }
  return best;
}

function toLine(x: number, z: number, line: [number, number][]) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) { const [ax, az] = line[i - 1], dx = line[i][0] - ax, dz = line[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z)); }
  return best;
}

export interface CityInfo { width: number; depth: number; yMin: number; yMax: number; scale: number; center: { x: number; y: number }; terrain: { file: string; nx: number; nz: number }; map: string; photo: string; meshes: { buildings: { file: string }; bridges: { file: string } } }
export type Core = Site & { info: CityInfo; /** Heights measured on the photo, as in photo/heights.bin.gz. */ tops: Uint16Array; places: string[]; photo: Awaited<ReturnType<typeof openPhoto>> };

export async function openSite(places: string[]): Promise<Core> {
  for (const p of places) if (!PLACES[p]) throw new Error(`No place called ${p}. There are: ${Object.keys(PLACES).join(', ')}`);
  const read = async (file: string) => { const b = await readFile(new URL(file, DATA)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; }, text = async (file: string) => JSON.parse(await readFile(new URL(file, DATA), 'utf8'));
  const info: CityInfo = await text('city.json'), map: CityMap = await text(info.map), { width, depth } = info, height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - DATUM;
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(await read(info.terrain.file)), height));
  const solids = async (file: string) => {
    const data = await read(file), [n, count] = new Uint32Array(data, 0, 2), index = new Uint32Array(data, 8, count), p = new Uint16Array(data, 8 + count * 4, n * 3), out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { const k = index[i] * 3; out[i * 3] = (p[k] / 65535 - 0.5) * width; out[i * 3 + 1] = height(p[k + 1]); out[i * 3 + 2] = (p[k + 2] / 65535 - 0.5) * depth; }
    return out;
  };
  const buildings = await solids(info.meshes.buildings.file), bridges = await solids(info.meshes.bridges.file), every = Uint32Array.from({ length: bridges.length / 3 }, (_, i) => i);
  heights.addBridges(bridges, every);
  const tops = new Uint16Array(await unzipped('photo/heights.bin.gz'));
  meetPhoto(bridges, width, depth, tops);
  // Again with the moved bridges, so that decks, vaults and photo agree.
  const moved = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, heights.terrain);
  moved.addBridges(bridges, every); moved.setPhoto(tops);
  const areas = places.map((p) => PLACES[p]);
  return {
    info, tops, places, heights: moved, buildings, bridges, map, photo: await openPhoto(info),
    wanted: (x, z) => areas.some((a) => a.edge(x, z) < 0),
    claimed(x, z) { for (const { by, at, half, angle } of CLAIMS) { const u = x - at[0], v = z - at[1], c = Math.cos(angle), s = Math.sin(angle); if (Math.abs(u * c + v * s) < half[0] && Math.abs(v * c - u * s) < half[1]) return by; } return null; },
  };
}

async function unzipped(file: string) { const b = gunzipSync(await readFile(new URL(file, DATA))); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; }

/**
 * The bridge models sit up to a metre too high against the photo, and not evenly along a bridge. The usual difference on the roadway
 * is measured every few metres, and everything over a spot moves by it, so walls stay upright.
 */
function meetPhoto(p: Float32Array, width: number, depth: number, tops: Uint16Array) {
  const STEP = 8, NEAR = 2, cols = Math.ceil(width), found = new Map<string, number[]>(), at = (i: number, j: number) => `${i},${j}`;
  for (let t = 0; t < p.length; t += 9) {
    const ux = p[t + 3] - p[t], uy = p[t + 4] - p[t + 1], uz = p[t + 5] - p[t + 2], vx = p[t + 6] - p[t], vy = p[t + 7] - p[t + 1], vz = p[t + 8] - p[t + 2], ny = uz * vx - ux * vz, l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
    if (l < 2 || Math.abs(ny) / l < 0.97) continue;
    const n = Math.min(40, Math.ceil(Math.max(Math.hypot(ux, uz), Math.hypot(vx, vz))));
    for (let i = 1; i < n; i++) for (let j = 1; i + j < n; j++) {
      const a = i / n, b = j / n, x = p[t] + ux * a + vx * b, y = p[t + 1] + uy * a + vy * b, z = p[t + 2] + uz * a + vz * b, top = tops[Math.floor(z + depth / 2) * cols + Math.floor(x + width / 2)];
      if (!top || Math.abs(top / 100 - 50 - y) > 1.3) continue;
      const key = at(Math.round(x / STEP), Math.round(z / STEP)), list = found.get(key);
      if (list) list.push(top / 100 - 50 - y); else found.set(key, [top / 100 - 50 - y]);
    }
  }
  const usual = new Map<string, number>(), node = (i: number, j: number) => {
    let v = usual.get(at(i, j));
    if (v === undefined) {
      // Wider and wider until there is enough roadway to measure.
      let list: number[] = [];
      for (let r = NEAR; r <= NEAR * 4 && list.length < 60; r += NEAR) { list = []; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) list.push(...(found.get(at(i + a, j + b)) ?? [])); }
      list.sort((a, b) => a - b); usual.set(at(i, j), v = list.length < 60 ? 0 : list[list.length >> 1]);
    }
    return v;
  };
  for (let i = 0; i < p.length; i += 3) {
    const u = p[i] / STEP, v = p[i + 2] / STEP, a = Math.floor(u), b = Math.floor(v), s = u - a, t = v - b;
    p[i + 1] += (node(a, b) * (1 - s) + node(a + 1, b) * s) * (1 - t) + (node(a, b + 1) * (1 - s) + node(a + 1, b + 1) * s) * t;
  }
}
