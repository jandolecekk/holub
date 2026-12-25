/**
 * Still pictures from fixed places.
 * ?at=0..4 picks the place (or ?view=x,y,z,x,y,z, eye and target), ?quality=low, medium or high the detail. The page sets window.benchResult when the view is complete.
 */
import * as THREE from 'three';
import { loadCity } from '../src/city/load.ts';
import { buildCityMeshes } from '../src/city/meshes.ts';
import { Sunset } from '../src/world/light.ts';

/** Eye and target: start, square from low, bridge from the side, bridge close, wide view. */
const PLACES = [[230, 62, 40, 30, 30, 10], [470, 22, -10, 400, 14, 30], [-150, 14, 70, -240, 8, 0], [-120, 14, 4, -200, 9, -1], [120, 200, 300, -250, 0, -50]];

async function start() {
  const query = new URLSearchParams(location.search), renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view') as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true, outputBufferType: THREE.HalfFloatType });
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  const city = await loadCity('/data/', renderer);
  const sunset = await Sunset.create(scene, renderer, city.heights);
  scene.add(buildCityMeshes(city));
  renderer.setPixelRatio(1.5); renderer.setSize(innerWidth, innerHeight, false);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 12000), [x, y, z, a, b, c] = query.get('view')?.split(',').map(Number) ?? PLACES[Number(query.get('at') ?? 0)];
  camera.position.set(x, y, z); camera.lookAt(a, b, c); camera.updateMatrixWorld(); sunset.follow(camera.position, camera.position);
  const { photo } = city, { stats } = photo;
  if (query.has('quality')) photo.tune('normal', query.get('quality') as 'medium');
  // ?cut=0..255 tries the hook for things built anew: a block of 60 x 40 m between 3 m and 200 m, in half-metre squares.
  if (query.has('cut')) {
    const step = 0.5, columns = 120, rows = 80, range = new Float32Array(columns * rows * 2), left = a - 30, top = c - 20, from = Math.floor(left / 48), above = Math.floor(top / 48);
    for (let i = 0; i < columns * rows; i++) { range[i * 2] = 3; range[i * 2 + 1] = 200; }
    const heights = new THREE.DataTexture(range, columns, rows, THREE.RGFormat, THREE.FloatType), show = new THREE.DataTexture(new Uint8Array(12).fill(Number(query.get('cut'))), 3, 2, THREE.RedFormat);
    show.unpackAlignment = 1; heights.needsUpdate = show.needsUpdate = true;
    photo.cut({ x: left, z: top, step, columns, rows, range: heights, show, showColumn: from, showRow: above, touches: (low, high) => low.x < left + 60 && high.x > left && low.z < top + 40 && high.z > top });
  }
  let calm = 0;
  for (const until = performance.now() + 25000; performance.now() < until && calm < 25; ) { renderer.render(scene, camera); calm = stats.missing || stats.loading ? 0 : calm + 1; await new Promise((r) => setTimeout(r, 25)); }
  Object.assign(window, { benchResult: { still: true, missing: stats.missing, shown: stats.shown, memory: stats.memory } });
}

start().catch((error) => { Object.assign(window, { benchResult: { error: String(error?.stack ?? error) } }); });
