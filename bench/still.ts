/**
 * Still pictures from fixed places, and with ?sky the light the environment picture gives to a white wall by direction.
 * ?at=0..4 picks the place, ?quality=low, medium or high the detail. The page sets window.benchResult when the view is complete.
 */
import * as THREE from 'three';
import { loadCity } from '../src/city/load.ts';
import { buildCityMeshes } from '../src/city/meshes.ts';
import { Sunset } from '../src/world/light.ts';

/** Eye and target: start, square from low, bridge from the side, bridge close, wide view. */
const PLACES = [[230, 62, 40, 30, 30, 10], [470, 22, -10, 400, 14, 30], [-150, 14, 70, -240, 8, 0], [-120, 14, 4, -200, 9, -1], [120, 200, 300, -250, 0, -50]];

async function start() {
  const query = new URLSearchParams(location.search), renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view') as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true });
  renderer.toneMappingExposure = 0.9; renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene(), sunset = new Sunset(scene, renderer);
  if (query.has('sky')) { Object.assign(window, { benchResult: { sky: skyLight(renderer, scene) } }); return; }
  const city = await loadCity('/data/', renderer);
  scene.add(buildCityMeshes(city));
  renderer.setPixelRatio(1.5); renderer.setSize(innerWidth, innerHeight, false);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 12000), [x, y, z, a, b, c] = PLACES[Number(query.get('at') ?? 0)];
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

/** Rows of direction (x, y, z) and light (r, g, b). */
function skyLight(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const only = new THREE.Scene(), target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType }), wall = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshLambertMaterial({ color: 0xffffff })), camera = new THREE.PerspectiveCamera(20, 1, 0.1, 10), out = new Float32Array(64), rows: number[][] = [];
  only.environment = scene.environment; only.environmentIntensity = scene.environmentIntensity; only.add(wall);
  renderer.toneMapping = THREE.NoToneMapping;
  const n = new THREE.Vector3();
  for (let up = -90; up <= 90; up += 15) for (let turn = 0; turn < 360; turn += 30) {
    const e = THREE.MathUtils.degToRad(up), t = THREE.MathUtils.degToRad(turn);
    n.set(Math.sin(t) * Math.cos(e), Math.sin(e), -Math.cos(t) * Math.cos(e));
    camera.position.copy(n).multiplyScalar(3); camera.up.set(0, Math.abs(n.y) > 0.99 ? 0 : 1, Math.abs(n.y) > 0.99 ? 1 : 0); camera.lookAt(0, 0, 0); wall.quaternion.copy(camera.quaternion);
    renderer.setRenderTarget(target); renderer.render(only, camera); renderer.readRenderTargetPixels(target, 0, 0, 4, 4, out);
    rows.push([n.x, n.y, n.z, out[0], out[1], out[2]]);
  }
  renderer.setRenderTarget(null);
  return rows;
}
start().catch((error) => { Object.assign(window, { benchResult: { error: String(error?.stack ?? error) } }); });
