/**
 * Rides along in the real game: loaded before src/main.ts on a copy of index.html (see vite.config.ts).
 * ?route=bridge: title, take-off, and the first flight that steers itself over Charles Bridge.
 * ?route=town: the same start, then along a fixed line over the Old Town, by the clock.
 * ?route=square: fast over the roofs to Old Town Square, then low circles over it; only the circles count.
 * ?parts=1: stops there after ?seconds and measures what the parts of the picture cost, in paired frames.
 */
import * as THREE from 'three';
import type { City } from '../src/city/load.ts';
import { on } from '../src/game/events.ts';
import type { Flight } from '../src/pigeon/flight.ts';
import type { Sunset } from '../src/world/light.ts';
import { SwapCounter } from './swaps.ts';

interface Game { city: City; renderer: THREE.WebGLRenderer; scene: THREE.Scene; sunset: Sunset; chase: { camera: THREE.PerspectiveCamera }; loft: { current: { object: THREE.Object3D } }; effects: { object: THREE.Object3D }; director: { seated: boolean }; flight: () => Flight }
type Life = Record<'people' | 'cars' | 'trams' | 'flocks' | 'terraces' | 'wedding' | 'food', { group: THREE.Group }> & { update(dt: number): void };
const page = window as unknown as { holub?: Game; holubLife?: Life; benchResult?: unknown };
const query = new URLSearchParams(location.search), route = query.get('route') ?? 'bridge', SECONDS = Number(query.get('seconds') ?? 30), TITLE = 3;

/** East, south: from the ledge over the roofs to Old Town Square, around it and back towards the river. */
const SQUARE = { x: 510, z: -70, radius: 42, over: 10 };
const TOWN = [[4, 23], [90, 60], [230, 40], [400, 20], [500, -60], [470, -170], [330, -200], [180, -130], [40, -90]];

const loads: [number, number][] = [];
on('load', ({ share }) => { loads.push([Math.round(performance.now()), +share.toFixed(2)]); });

const raf = window.requestAnimationFrame.bind(window), frames: Record<string, unknown>[] = [];
let ready = 0, began = 0, flying = 0, last = 0, held = false, drawing = 0, living = 0, updating = 0, bytes = 0, peak = 0, swaps: SwapCounter, line: THREE.Vector3[] = [];

/** Seconds after take-off from which frames count. */
let counts = route === 'square' ? Infinity : 0;

function join(game: Game) {
  const { city, renderer } = game, { photo } = city, render = renderer.render.bind(renderer), update = photo.update.bind(photo), life = page.holubLife;
  let deep = 0;
  renderer.render = (scene, camera) => { const t = performance.now(); deep++; render(scene, camera); if (--deep === 0) drawing += performance.now() - t; };
  photo.update = (camera) => { const t = performance.now(); update(camera); updating += performance.now() - t; };
  if (life) { const act = life.update.bind(life); life.update = (dt) => { const t = performance.now(); act(dt); living += performance.now() - t; }; }
  swaps = new SwapCounter(city); bytes = photo.loader.bytes;
  const curve = new THREE.CatmullRomCurve3(TOWN.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), length = curve.getLength();
  if (route === 'square') {
    for (let s = 0; s < 1; s += 3 / 510) line.push(new THREE.Vector3(4 + s * (SQUARE.x + SQUARE.radius - 4), 0, 23 + s * (SQUARE.z - 23)));
    counts = line.length / 10 + 1;
    for (let turn = 0; turn < 14; turn += 1.4 / SQUARE.radius) line.push(new THREE.Vector3(SQUARE.x + Math.cos(turn) * SQUARE.radius, -1, SQUARE.z + Math.sin(turn) * SQUARE.radius));
  } else for (let s = 0; s < length; s += 1.8) line.push(curve.getPointAt(s / length));
  const roof = line.map((p) => { if (p.y < 0) return city.heights.ground(p.x, p.z) + SQUARE.over; let top = 0; for (let a = -24; a <= 24; a += 6) for (let b = -24; b <= 24; b += 6) top = Math.max(top, city.heights.surface(p.x + a, p.z + b)); return Math.min(top, 60) + 10; });
  line.forEach((p, i) => { let sum = 0, n = 0; for (let k = Math.max(0, i - 20); k <= Math.min(line.length - 1, i + 20); k++) { sum += roof[k]; n++; } p.y = sum / n; });
}
/** 18 m/s along the line, starting where the take-off left the pigeon. */
function steer(f: Flight, seconds: number) {
  const i = Math.min(line.length - 2, Math.floor(seconds * 10)), t = Math.min(1, seconds * 10 - i), a = line[i], b = line[i + 1], ease = Math.min(1, seconds / 2.5);
  f.x += (a.x + (b.x - a.x) * t - f.x) * ease; f.y += (a.y + (b.y - a.y) * t - f.y) * ease; f.z += (a.z + (b.z - a.z) * t - f.z) * ease;
  f.yaw = Math.atan2(b.x - a.x, -(b.z - a.z)); f.speed = route === 'square' && seconds < counts ? 30 : 18; f.pitch = 0; f.perched = false; f.dazed = 0;
}

window.requestAnimationFrame = (callback) => raf((now) => {
  const game = page.holub, open = game && document.getElementById('loading')!.hidden;
  if (held) return;
  if (!game || !open) { callback(now); return; }
  if (!ready) { ready = performance.now(); began = now; last = now; join(game); }
  const at = (now - began) / 1000;
  if (at > TITLE && !flying) { document.querySelector<HTMLButtonElement>('[data-key="fly"]')!.click(); flying = now; }
  const air = flying ? (now - flying) / 1000 : 0;
  if (air > SECONDS + (counts || 0)) { held = true; void (query.has('parts') ? parts(game) : Promise.resolve(finish(game))); return; }
  if (route !== 'bridge' && flying && !game.director.seated) steer(game.flight(), Math.max(0, air - 0.4));
  drawing = living = updating = 0;
  const from = performance.now();
  callback(now);
  const js = performance.now() - from, s = game.city.photo.stats, f = game.flight(), { info } = game.renderer;
  peak = Math.max(peak, s.memory);
  frames.push({ at: Math.round(at * 1000), title: !flying || air < counts, interval: now - last, js, drawing, living, update: updating, work: js, blocked: 0, gl: {}, swaps: swaps.look(new THREE.Vector3(f.x, f.y, f.z), game.chase.camera), blur: s.blur, nearBlur: s.nearBlur, missing: s.missing, loading: s.loading, shown: s.shown, triangles: s.triangles, draws: info.render.calls, memory: s.memory, x: Math.round(f.x), y: Math.round(f.y), z: Math.round(f.z), ratio: game.renderer.getPixelRatio() });
  last = now;
});

function finish(game: Game, more = {}) {
  const canvas = game.renderer.domElement;
  page.benchResult = { clock: 'raf', visible: document.visibilityState, size: [canvas.width, canvas.height], gpu: route, ready, loads, marks: performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)]), files: (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((r) => !/service|tiles\//.test(r.name)).map((r) => [r.name.split('/').slice(3).join('/'), Math.round(r.startTime), Math.round(r.responseEnd), r.decodedBodySize]), bytesLoaded: bytes, bytes: game.city.photo.loader.bytes, requests: game.city.photo.loader.requests, peak, heap: (performance as never as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize, frames, ...more };
}

async function parts(game: Game) {
  const { renderer, scene, city, sunset, loft, effects, chase: { camera } } = game, life = page.holubLife!, gl = renderer.getContext(), pixel = new Uint8Array(4), { photo } = city;
  const turn = () => new Promise<void>((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
  const time = () => { const from = performance.now(); renderer.render(scene, camera); const js = performance.now() - from; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return { js, all: performance.now() - from }; };
  for (const until = performance.now() + 4000; performance.now() < until; ) { time(); await turn(); }
  photo.autoUpdate = false;
  const sun = scene.children.find((c) => (c as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight, sky = (sunset as unknown as { sky: THREE.Mesh }).sky;
  const place = photo.parent!, near = city.near as unknown as THREE.Object3D | null, others = place.children.filter((c) => c !== photo && c !== near), undo: (() => void)[] = [];
  const hide = (...list: THREE.Object3D[]) => () => { for (const o of list) { const was = o.visible; o.visible = false; undo.push(() => { o.visible = was; }); } };
  const off = (key: 'contact' | 'glow') => () => { const was = sunset.finish[key]; sunset.finish[key] = false; undo.push(() => { sunset.finish[key] = was; }); };
  const casters = photo.children.filter((c) => c.castShadow);
  const acts: Record<string, () => void> = {
    'nothing (control)': () => {}, 'photo tiles, with their shadows': hide(photo), 'near city': hide(...(near ? [near] : [])), 'near city and tiles': hide(photo, ...(near ? [near] : [])), 'shadows of the photo only': hide(...casters),
    'whole shadow map': () => { renderer.shadowMap.autoUpdate = false; undo.push(() => { renderer.shadowMap.autoUpdate = true; }); },
    'people': hide(life.people.group), 'cars': hide(life.cars.group), 'trams, stops and wires': hide(life.trams.group), 'flocks': hide(life.flocks.group), 'tables, wedding, food': hide(life.terraces.group, life.wedding.group, life.food.group), 'all street life': hide(life.people.group, life.cars.group, life.trams.group, life.flocks.group, life.terraces.group, life.wedding.group, life.food.group),
    'pigeon and its effects': hide(loft.current.object, effects.object), 'sky': hide(sky), 'river, banks, vaults': hide(...others),
    'contact shadows': off('contact'), 'glow': off('glow'), 'contact shadows and glow': () => { off('contact')(); off('glow')(); },
    // Half the dots in each direction less: how much of the frame is paid per dot.
    'three quarters of the dots': () => { renderer.setPixelRatio(0.75); undo.push(() => { renderer.setPixelRatio(1.5); }); },
    'everything': () => { hide(...scene.children.filter((c) => c !== sun))(); off('contact')(); off('glow')(); },
  };
  const names = Object.keys(acts), took = Object.fromEntries(names.map((n) => [n, { js: [] as number[], all: [] as number[] }])), base: number[] = [], baseJs: number[] = [];
  for (let round = 0; round < Number(query.get('rounds') ?? 30); round++) for (let i = 0; i < names.length; i++) {
    const name = names[(i + round * 5) % names.length];
    time(); await turn(); const a = time(); await turn();
    acts[name](); time(); await turn(); const x = time(); await turn();
    for (const f of undo.splice(0).reverse()) f();
    time(); await turn(); const b = time(); await turn();
    base.push(a.all, b.all); baseJs.push(a.js, b.js); took[name].js.push((a.js + b.js) / 2 - x.js); took[name].all.push((a.all + b.all) / 2 - x.all);
  }
  const at = (l: number[], q: number) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))], f = game.flight();
  finish(game, { parts: { place: [f.x, f.y, f.z].map(Math.round), base: at(base, 0.5), calm: at(base, 0.1), js: at(baseJs, 0.5), rows: names.map((n) => ({ name: n, js: at(took[n].js, 0.5), median: at(took[n].all, 0.5), low: at(took[n].all, 0.25), high: at(took[n].all, 0.75) })) } });
}
