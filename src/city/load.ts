import * as THREE from 'three';
import { aerialReader } from './aerial.ts';
import { HeightField } from './height-field.ts';
import { placePedestals, type Pedestal } from './pedestals.ts';
import { layOutFacades, type Facades } from './walls.ts';

/** Height above sea level that becomes y = 0, about the level of the Vltava. */
const DATUM = 184;

export type Point = [x: number, z: number];

interface CityInfo {
  name: string; width: number; depth: number; yMin: number; yMax: number;
  terrain: { file: string; nx: number; nz: number };
  ortho: string; map: string;
  meshes: { buildings: { file: string }; bridges: { file: string } };
  around: {
    margin: number; terrain: { file: string; nx: number; nz: number }; ortho: string;
    buildings: { file: string }; towers: Tower[]; water: Water;
  };
}

export interface Water { outer: Point[][]; inner: Point[][] }

/** An open steel tower. */
export interface Tower { at: Point; height: number; name: string | null }

export interface CityMap {
  water: Water; weirs: Point[][]; churches: Point[][];
  points: {
    trees: Point[]; fountains: Point[]; benches: Point[]; terraces: Point[]; lamps: Point[];
    statues: { at: Point; name: string | null }[];
  };
}

/** The low-detail land around the playable area. */
export interface Around {
  /** Metres added on every side. */
  margin: number; nx: number; nz: number; terrain: Float32Array;
  /** 8 bytes per building, written by buildSurroundings in scripts/build-city.mjs. */
  buildings: DataView; ortho: THREE.Texture; water: Water; towers: Tower[];
}

/** One city as the rest of the game sees it: metres, x east, z south, y up. */
export interface City {
  name: string; width: number; depth: number;
  buildings: THREE.BufferGeometry; bridges: THREE.BufferGeometry;
  ortho: THREE.Texture; map: CityMap; heights: HeightField;
  facades: { buildings: Facades; bridges: Facades }; pedestals: Pedestal[]; around: Around;
}

export async function loadCity(base: string): Promise<City> {
  const request = async (file: string) => {
    const response = await fetch(base + file);
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return response;
  };
  const info: CityInfo = await (await request('city.json')).json();
  const load = async (file: string) => (await request(file)).arrayBuffer(), picture = new THREE.TextureLoader();
  const [buildings, bridges, terrain, map, ortho, farTerrain, farBuildings, farOrtho] = await Promise.all([
    load(info.meshes.buildings.file), load(info.meshes.bridges.file), load(info.terrain.file),
    request(info.map).then((r) => r.json() as Promise<CityMap>),
    picture.loadAsync(base + info.ortho),
    load(info.around.terrain.file), load(info.around.buildings.file), picture.loadAsync(base + info.around.ortho),
  ]);
  for (const image of [ortho, farOrtho]) { image.colorSpace = THREE.SRGBColorSpace; image.anisotropy = 4; }

  const { width, depth } = info;
  const height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - DATUM;
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(terrain), height));
  const buildingMesh = unpack(buildings, width, depth, height);
  const bridgeMesh = unpack(bridges, width, depth, height);
  heights.addBuildings(buildingMesh.positions, buildingMesh.indices);
  heights.addBridges(bridgeMesh.positions, bridgeMesh.indices);
  // Pedestals count as part of the bridge: whatever asks for the height there stands on top of one.
  const pedestals = placePedestals(map.points.statues.map((s) => s.at), heights);
  const facades = {
    buildings: layOutFacades(buildingMesh.positions, buildingMesh.info, buildingMesh.indices, heights, map.churches, aerialReader(ortho, width, depth)),
    bridges: layOutFacades(bridgeMesh.positions, bridgeMesh.info, bridgeMesh.indices, heights, [], null),
  };
  const around: Around = {
    margin: info.around.margin, nx: info.around.terrain.nx, nz: info.around.terrain.nz, ortho: farOrtho, water: info.around.water, towers: info.around.towers,
    terrain: Float32Array.from(new Uint16Array(farTerrain), (v) => v / 10 - DATUM), buildings: new DataView(farBuildings),
  };
  return { name: info.name, width, depth, buildings: facades.buildings.geometry, bridges: facades.bridges.geometry, ortho, map, heights, facades, pedestals, around };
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
  return { positions, info, indices };
}
