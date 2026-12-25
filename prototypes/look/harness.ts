import * as THREE from 'three';
import { loadCity, type City } from '../../src/city/load.ts';
import { buildCityMeshes } from '../../src/city/meshes.ts';
import { Sunset } from '../../src/world/light.ts';

export const WIDTH = 1254, HEIGHT = 1170;

export interface Spot { name: string; at: [x: number, above: number, z: number]; look: [x: number, y: number, z: number]; fov: number }
/** `at` is metres above the ground or bridge deck; `look` is an absolute point. Same cameras for every technique. */
export const SPOTS: Record<string, Spot> = {
  square: { name: 'square', at: [512, 8, -84], look: [612, 20, -112], fov: 62 },
  bridge: { name: 'bridge', at: [-60, 5, 21], look: [40, 17, 38], fov: 62 },
};

export interface LookContext {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; city: City; sunset: Sunset; spot: Spot;
  /** Meshes of the photographed city that are visible from here, fully sharpened. They no longer change: swap or patch freely. */
  tiles: THREE.Mesh[];
  /** Loads a file and counts its size into the download of the technique. */
  fetch(url: string): Promise<Response>;
  /** Saves something the technique baked, outside the repo. */
  save(name: string, data: Blob | string): Promise<void>;
}
/** What a technique hands back. `render` replaces the plain renderer.render when it needs passes of its own. */
export interface Look { render?(): void }
export type Setup = (ctx: LookContext) => Promise<Look | void>;

const techniques = import.meta.glob<{ setup: Setup }>('./*/index.ts');
const log = document.getElementById('log')!, params = new URLSearchParams(location.search);
const say = (text: string) => { log.textContent = text; };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start() {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true, outputBufferType: THREE.HalfFloatType });
  renderer.shadowMap.enabled = true;
  renderer.setPixelRatio(1); renderer.setSize(WIDTH, HEIGHT);
  const city = await loadCity('/data/', renderer), scene = new THREE.Scene(), sunset = await Sunset.create(scene, renderer, city.heights);
  scene.add(buildCityMeshes(city));

  const spot = structuredClone(SPOTS[params.get('spot') ?? 'square']);
  // For looking around: ?at=x,above,z&look=x,y,z
  for (const key of ['at', 'look'] as const) if (params.get(key)) spot[key] = params.get(key)!.split(',').map(Number) as [number, number, number];
  const camera = new THREE.PerspectiveCamera(spot.fov, WIDTH / HEIGHT, 0.1, 12000);
  const [x, above, z] = spot.at, deck = city.heights.deck(x, z);
  camera.position.set(x, Math.max(city.heights.ground(x, z), spot.name === 'bridge' && deck > -100 ? deck : -Infinity) + above, z);
  camera.lookAt(...spot.look); camera.updateMatrixWorld();
  sunset.follow(camera.position, camera.position);

  // As the game does: ends the start at the title view and takes over this camera.
  await city.photo.settle(camera, () => renderer.render(scene, camera), 20, () => {});
  // Let the photographed city sharpen as far as the game would take it, then freeze it.
  const since = performance.now();
  for (let calm = 0; calm < 12 && performance.now() - since < 30000;) {
    renderer.render(scene, camera);
    const s = city.photo.stats;
    const n = city.near?.stats;
    calm = s.missing === 0 && s.loading === 0 && !(n && (n.waiting || n.loading)) ? calm + 1 : 0;
    say(`sharpening: missing ${s.missing}, loading ${s.loading}`);
    await pause(40);
  }
  city.photo.autoUpdate = false;
  const tiles = city.photo.children.filter((c) => c.visible && (c as THREE.Mesh).receiveShadow) as THREE.Mesh[];

  let bytes = 0;
  const name = params.get('t') ?? 'today', load = techniques[`./${name}/index.ts`];
  let look: Look | void = undefined;
  // Never pass off today's picture as a technique that did not load.
  if (!load) throw new Error(`no technique called ${name}; restart the server if its folder is new`);
  {
    say(`setting up ${name}`);
    look = await (await load()).setup({
      renderer, scene, camera, city, sunset, spot, tiles,
      async fetch(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); const size = (await r.clone().arrayBuffer()).byteLength; bytes += size; return r; },
      async save(file, data) { const r = await fetch(`/save/${file}`, { method: 'POST', body: data }); if (!r.ok) throw new Error(await r.text()); },
    });
  }
  const draw = look?.render ?? (() => renderer.render(scene, camera)), gl = renderer.getContext(), pixel = new Uint8Array(4);
  const finish = () => { renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); };

  /** Milliseconds per frame, CPU and GPU together: the read forces the picture to be complete. */
  const measure = async (frames = 120) => {
    const took: number[] = [];
    for (let i = 0; i < frames + 20; i++) {
      const from = performance.now(); draw(); finish();
      if (i >= 20) took.push(performance.now() - from);
      if (i % 20 === 0) await pause(0);
    }
    took.sort((a, b) => a - b);
    const at = (q: number) => +took[Math.floor(q * (took.length - 1))].toFixed(2);
    return { technique: name, spot: spot.name, median: at(0.5), p95: at(0.95), best: at(0), extraMB: +(bytes / 1e6).toFixed(2), tiles: tiles.length, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  };
  /**
   * Fair comparison on a shared GPU: every round draws each variant once, in turn, so a busy moment hits all of them.
   * Returns the median of each and the median of its difference to the first one, in ms.
   */
  const compare = async (variants: Record<string, () => void>, rounds = 60) => {
    const names = Object.keys(variants), took: number[][] = names.map(() => []);
    for (let r = -5; r < rounds; r++) {
      for (let i = 0; i < names.length; i++) { variants[names[i]](); draw(); finish(); const from = performance.now(); draw(); finish(); if (r >= 0) took[i].push(performance.now() - from); }
      if (r % 5 === 0) await pause(0);
    }
    const middle = (list: number[]) => +[...list].sort((a, b) => a - b)[list.length >> 1].toFixed(2);
    return Object.fromEntries(names.map((n, i) => [n, { median: middle(took[i]), more: middle(took[i].map((v, r) => v - took[0][r])) }]));
  };
  const shoot = async (file = `${name}-${spot.name}`) => {
    draw(); finish();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
    await fetch(`/save/${file}.jpg`, { method: 'POST', body: blob });
    return file;
  };
  draw(); finish();
  Object.assign(window, { look: { ready: true, THREE, measure, compare, shoot, draw, renderer, scene, camera, city, tiles } });
  say(`${name} / ${spot.name}: ready`);
  log.hidden = params.has('clean');
  // ?go measures, takes the still and writes both down, so nobody has to click.
  if (params.has('go')) { const result = await measure(); await shoot(params.get('file') ?? undefined); await fetch(`/save/${params.get('file') ?? `${name}-${spot.name}`}.json`, { method: 'POST', body: JSON.stringify(result) }); say('done');
    // A list of further runs, so that all techniques are measured one right after another.
    const queue: string[] = JSON.parse(sessionStorage.getItem('lookQueue') ?? '[]'), next = queue.shift();
    sessionStorage.setItem('lookQueue', JSON.stringify(queue));
    if (next) location.search = next;
  }
}

start().catch((error) => { console.error(error); say(`failed: ${error.stack ?? error}`); Object.assign(window, { look: { failed: String(error.stack ?? error) } }); void fetch('/save/failed.txt', { method: 'POST', body: String(error.stack ?? error) }); });
