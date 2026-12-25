import * as THREE from 'three';
import { on } from '../game/events.ts';
import { getOptions, getQuality } from '../game/settings.ts';
import { HEADING, onStage } from '../game/stage/place.ts';
import { forScreen, SHOTS } from '../game/stage/shots.ts';
import { HeightField } from './height-field.ts';
import { openGates } from './near/gates.ts';
import { overlayHeights } from './near/heights.ts';
import type { NearCity } from './near/near-city.ts';
import { openNear } from './near/open.ts';
import { TileLoader } from './photo/loader.ts';
import { photoMaterial } from './photo/photo-material.ts';
import { PhotoMesh } from './photo/photo-mesh.ts';
import { terrainPicture, waterMask, wetPlaces } from './water.ts';
import type { Bundle, MeshSource } from './photo/tree.ts';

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
  /** The photographed city. It streams itself, sharper where the camera is. */
  photo: PhotoMesh;
  /** Clean surfaces drawn instead of the photo close to the pigeon; null where they are not built. */
  near: NearCity | null;
  /** Where the river is, and where nothing stands in it. */
  waterMasks: { near: THREE.Texture; open: THREE.Texture };
}

export async function loadCity(base: string, renderer: THREE.WebGLRenderer, progress: (share: number) => void = () => {}): Promise<City> {
  const request = async (file: string) => {
    const response = await fetch(base + file);
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return response;
  };
  const info: CityInfo = await (await request('city.json')).json();
  const load = async (file: string) => (await request(file)).arrayBuffer();
  const [buildings, bridges, terrain, map, tops, bundle, opened] = await Promise.all([
    load(info.meshes.buildings.file), load(info.meshes.bridges.file), load(info.terrain.file),
    request(info.map).then((r) => r.json() as Promise<CityMap>),
    request('photo/heights.bin.gz').then(unzip), request('photo/tree.json.gz').then(unzip).then((data) => JSON.parse(new TextDecoder().decode(data)) as Bundle),
    import.meta.env.DEV && new URLSearchParams(location.search).get('near') === '0' ? null : openNear(base, unzip, renderer.extensions.has('WEBGL_compressed_texture_s3tc')),
  ]);

  const { width, depth } = info;
  const height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - DATUM;
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(terrain), height));
  const buildingMesh = unpack(buildings, width, depth, height), bridgeMesh = unpack(bridges, width, depth, height);
  const top = new Uint16Array(tops), near = opened?.near ?? null;
  if (opened) overlayHeights(top, Math.ceil(width), opened.near.index.heights, opened.heights);
  // Gates of the near city count as bridges for whoever flies or walks, but are no part of the solid bridges.
  const gates = openGates(opened?.near.index.gates ?? [], heights, top), first = bridgeMesh.positions.length / 3;
  heights.addBridges(Float32Array.from([...bridgeMesh.positions, ...gates.positions]), Uint32Array.from([...bridgeMesh.indices, ...gates.indices.map((i) => i + first)]));
  heights.setPhoto(top);
  const source: MeshSource = { url: info.photo, bundle, bundleUrl: `${base}photo/tiles`, center: info.center, scale: info.scale, datum: DATUM };
  const { margin, water } = info.around, size = new THREE.Vector2(width, depth), farSize = new THREE.Vector2(width + margin * 2, depth + margin * 2);
  const waterMasks = { near: waterMask(map.water, map.weirs, width, depth, 2048), open: heights.openWater() };
  const arches = heights.arches(), packed = renderer.extensions.has('WEBGL_compressed_texture_s3tc_srgb');
  const photo = new PhotoMesh(source, photoMaterial({
    size, farSize, terrain: terrainPicture(heights), openWater: waterMasks.open, water: waterMasks.near, arches, wet: wetPlaces(width, depth, waterMasks.near, waterMasks.open, arches),
    farWater: waterMask(water, [], farSize.x, farSize.y, 2048),
  }, bundle.grid, packed, renderer), new TileLoader(source, packed));
  const tune = () => { photo.tune(getOptions().download, getQuality()); if (near) { const saver = getOptions().download === 'saver'; near.eager = !saver; near.memoryLimit = saver ? 130e6 : 260e6; } };
  tune(); on('quality', tune); on('options', tune);
  photo.cut(near?.cuts ?? null);
  const view = firstView();
  if (import.meta.env.DEV) Object.assign(window, { benchCity: { photo, near } });
  photo.begin(width, depth, view);
  progress(1);
  // The clean pieces near the start come in beside whatever else is being built, and fade in if the title is up already.
  void near?.warmUp(view.position);
  return { photo, near, name: info.name, width, depth, buildings: solid(buildingMesh), bridges: solid(bridgeMesh), map, heights, waterMasks };
}

/** The game opens on the ledge, see game/stage. A little wider than the real view, which is shifted to leave room for words. */
function firstView(): THREE.PerspectiveCamera {
  const { right, up, back, yaw, pitch, fov, lift } = forScreen(SHOTS.title, innerWidth, innerHeight), camera = new THREE.PerspectiveCamera(Math.max(fov * (1 + lift), 50), (innerWidth / innerHeight) * 1.35, 0.1, 12000), { x, y, z } = onStage(right, up, -back);
  camera.position.set(x, y, z); camera.rotation.set(THREE.MathUtils.degToRad(pitch), -(HEADING + THREE.MathUtils.degToRad(yaw)), 0, 'YXZ');
  camera.updateMatrixWorld();
  return camera;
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
