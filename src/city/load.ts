import * as THREE from 'three';
import { HeightField } from './height-field.ts';

/** Height above sea level that becomes y = 0, about the level of the Vltava. */
const DATUM = 184;

export type Point = [x: number, z: number];

interface CityInfo {
  name: string; width: number; depth: number; yMin: number; yMax: number;
  terrain: { file: string; nx: number; nz: number };
  ortho: string; map: string;
  meshes: { buildings: { file: string }; bridges: { file: string } };
}

export interface CityMap {
  water: { outer: Point[][]; inner: Point[][] };
  points: {
    trees: Point[]; fountains: Point[]; benches: Point[]; terraces: Point[];
    statues: { at: Point; name: string | null }[];
  };
}

/** One city as the rest of the game sees it: metres, x east, z south, y up. */
export interface City {
  name: string; width: number; depth: number;
  buildings: THREE.BufferGeometry; bridges: THREE.BufferGeometry;
  ortho: THREE.Texture; map: CityMap; heights: HeightField;
}

export async function loadCity(base: string): Promise<City> {
  const request = async (file: string) => {
    const response = await fetch(base + file);
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return response;
  };
  const info: CityInfo = await (await request('city.json')).json();
  const [buildings, bridges, terrain, map, ortho] = await Promise.all([
    request(info.meshes.buildings.file).then((r) => r.arrayBuffer()),
    request(info.meshes.bridges.file).then((r) => r.arrayBuffer()),
    request(info.terrain.file).then((r) => r.arrayBuffer()),
    request(info.map).then((r) => r.json() as Promise<CityMap>),
    new THREE.TextureLoader().loadAsync(base + info.ortho),
  ]);
  ortho.colorSpace = THREE.SRGBColorSpace;
  ortho.anisotropy = 8;

  const { width, depth } = info;
  const height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - DATUM;
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(terrain), height));
  const buildingMesh = unpack(buildings, width, depth, height);
  const bridgeMesh = unpack(bridges, width, depth, height);
  heights.addBuildings(buildingMesh.positions, buildingMesh.indices);
  heights.addBridges(bridgeMesh.positions, bridgeMesh.indices);
  return { name: info.name, width, depth, buildings: buildingMesh.geometry, bridges: bridgeMesh.geometry, ortho, map, heights };
}

/** Reads the layout written by packMesh in scripts/build-city.mjs. */
function unpack(buffer: ArrayBuffer, width: number, depth: number, height: (v: number) => number) {
  const [vertices, count] = new Uint32Array(buffer, 0, 2);
  const indices = new Uint32Array(buffer, 8, count);
  const packed = new Uint16Array(buffer, 8 + count * 4, vertices * 3);
  const extra = new Uint16Array(buffer, 8 + count * 4 + vertices * 6, vertices * 2);
  const positions = new Float32Array(vertices * 3), info = new Float32Array(vertices * 2);
  for (let i = 0; i < vertices; i++) {
    positions[i * 3] = (packed[i * 3] / 65535 - 0.5) * width;
    positions[i * 3 + 1] = height(packed[i * 3 + 1]);
    positions[i * 3 + 2] = (packed[i * 3 + 2] / 65535 - 0.5) * depth;
    info[i * 2] = height(extra[i * 2]);
    info[i * 2 + 1] = extra[i * 2 + 1] / 65535;
  }
  return { geometry: facetGeometry(positions, info, indices), positions, indices };
}

/**
 * Gives every triangle its own corners, an exact normal and the distance along the wall.
 * Working these out in the shader is too imprecise and frays the window edges.
 */
function facetGeometry(positions: Float32Array, info: Float32Array, indices: Uint32Array): THREE.BufferGeometry {
  const count = indices.length;
  const position = new Float32Array(count * 3), normal = new Int8Array(count * 4), facade = new Float32Array(count * 3);
  for (let t = 0; t < count; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3], p = positions;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length; ny /= length; nz /= length;
    // Round the wall direction so the triangles of one wall agree on where windows start.
    const angle = (Math.round((Math.atan2(nx, -nz) * 180) / Math.PI) * Math.PI) / 180, ax = Math.cos(angle), az = Math.sin(angle);
    for (let k = 0; k < 3; k++) {
      const from = indices[t + k], to = t + k;
      position.set(p.subarray(from * 3, from * 3 + 3), to * 3);
      normal[to * 4] = nx * 127; normal[to * 4 + 1] = ny * 127; normal[to * 4 + 2] = nz * 127;
      facade[to * 3] = info[from * 2]; facade[to * 3 + 1] = info[from * 2 + 1];
      facade[to * 3 + 2] = p[from * 3] * ax + p[from * 3 + 2] * az;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geometry.setAttribute('facade', new THREE.BufferAttribute(facade, 3)); // ground height, random seed, distance along the wall
  return geometry;
}
