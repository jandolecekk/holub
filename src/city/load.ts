import * as THREE from 'three';
import { HeightField } from './height-field.ts';
import type { MeshSource } from './photo/tree.ts';

/** Height above sea level that becomes y = 0, about the level of the Vltava. */
const DATUM = 184;

export type Point = [x: number, z: number];

interface CityInfo {
  name: string; center: { x: number; y: number }; scale: number; width: number; depth: number; yMin: number; yMax: number;
  terrain: { file: string; nx: number; nz: number };
  map: string;
  /** Address of a textured I3S mesh in Web Mercator. */
  photo: string;
  meshes: { buildings: { file: string }; bridges: { file: string } };
  around: { margin: number; water: Water };
}

export interface Water { outer: Point[][]; inner: Point[][] }

export interface CityMap {
  water: Water; weirs: Point[][];
  points: {
    trees: Point[]; fountains: Point[]; benches: Point[]; terraces: Point[];
    statues: { at: Point; name: string | null }[];
  };
}

/** One city as the rest of the game sees it: metres, x east, z south, y up. */
export interface City {
  name: string; width: number; depth: number;
  /** Simple solid shapes, never drawn: for hits and splats. What is seen is the photographed mesh. */
  buildings: THREE.BufferGeometry; bridges: THREE.BufferGeometry;
  map: CityMap; heights: HeightField;
  /** Where the photographed mesh is streamed from. */
  photo: MeshSource;
  /** Water up to `margin` metres outside the playable area. */
  around: { margin: number; water: Water };
}

export async function loadCity(base: string): Promise<City> {
  const request = async (file: string) => {
    const response = await fetch(base + file);
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return response;
  };
  const info: CityInfo = await (await request('city.json')).json();
  const load = async (file: string) => (await request(file)).arrayBuffer();
  const [buildings, bridges, terrain, map, tops, bundle] = await Promise.all([
    load(info.meshes.buildings.file), load(info.meshes.bridges.file), load(info.terrain.file),
    request(info.map).then((r) => r.json() as Promise<CityMap>),
    request('photo/heights.bin.gz').then(unzip), request('photo/tree.json').then((r) => r.json()),
  ]);

  const { width, depth } = info;
  const height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - DATUM;
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(terrain), height));
  const buildingMesh = unpack(buildings, width, depth, height), bridgeMesh = unpack(bridges, width, depth, height);
  heights.addBridges(bridgeMesh.positions, bridgeMesh.indices);
  heights.setPhoto(new Uint16Array(tops));
  const photo: MeshSource = { url: info.photo, bundle, bundleUrl: `${base}photo/tiles`, center: info.center, scale: info.scale, datum: DATUM };
  return { photo, name: info.name, width, depth, buildings: solid(buildingMesh), bridges: solid(bridgeMesh), map, heights, around: info.around };
}

/** Some servers unpack .gz files on their own, so look at the data and not at the name. */
async function unzip(response: Response): Promise<ArrayBuffer> {
  const data = await response.arrayBuffer(), [a, b] = new Uint8Array(data, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return data;
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function solid({ positions, indices }: { positions: Float32Array; indices: Uint32Array }): THREE.BufferGeometry {
  const corners = new Float32Array(indices.length * 3);
  indices.forEach((from, to) => { for (let k = 0; k < 3; k++) corners[to * 3 + k] = positions[from * 3 + k]; });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Reads the layout written by packMesh in scripts/build-city.mjs. */
function unpack(buffer: ArrayBuffer, width: number, depth: number, height: (v: number) => number) {
  const [vertices, count] = new Uint32Array(buffer, 0, 2);
  const indices = new Uint32Array(buffer, 8, count);
  const packed = new Uint16Array(buffer, 8 + count * 4, vertices * 3);
  const positions = new Float32Array(vertices * 3);
  for (let i = 0; i < vertices; i++) {
    positions[i * 3] = (packed[i * 3] / 65535 - 0.5) * width;
    positions[i * 3 + 1] = height(packed[i * 3 + 1]);
    positions[i * 3 + 2] = (packed[i * 3 + 2] / 65535 - 0.5) * depth;
  }
  return { positions, indices };
}
