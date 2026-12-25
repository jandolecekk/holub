/** Loads the real city data without a browser. Mirrors the unpacking in src/city/load.ts. */
import { readFileSync } from 'node:fs';
import type { CityMap } from '../src/city/load.ts';
import { HeightField } from '../src/city/height-field.ts';
import { Footing } from '../src/life/footing.ts';
import { planLayout, planWalks } from '../src/life/layout.ts';
import type { Routes } from '../src/life/routes.ts';

const file = (name: string) => readFileSync(new URL(`../public/data/${name}`, import.meta.url));
const json = (name: string) => JSON.parse(file(name).toString());
const bytes = (name: string) => { const b = file(name); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

export function loadTestCity() {
  const info = json('city.json'), { width, depth } = info;
  const height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - 184;
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(bytes('terrain.bin')), height));
  const mesh = (name: string) => {
    const buffer = bytes(name), [vertices, count] = new Uint32Array(buffer, 0, 2);
    const indices = new Uint32Array(buffer, 8, count), packed = new Uint16Array(buffer, 8 + count * 4, vertices * 3), positions = new Float32Array(vertices * 3);
    for (let i = 0; i < vertices * 3; i += 3) {
      positions[i] = (packed[i] / 65535 - 0.5) * width; positions[i + 1] = height(packed[i + 1]); positions[i + 2] = (packed[i + 2] / 65535 - 0.5) * depth;
    }
    return { positions, indices, corners: Float32Array.from({ length: count * 3 }, (_, i) => positions[indices[Math.floor(i / 3)] * 3 + (i % 3)]) };
  };
  const buildings = mesh('buildings.bin'), bridges = mesh('bridges.bin');
  heights.addBuildings(buildings.positions, buildings.indices);
  heights.addBridges(bridges.positions, bridges.indices);
  const map: CityMap = json('map.json'), routes: Routes = json('routes.json');
  const footing = new Footing(heights, map.water);
  const layout = planLayout(map, routes, footing), net = planWalks(routes, footing);
  return { width, depth, heights, map, routes, footing, layout, net, buildings: buildings.corners, bridges: bridges.corners };
}
