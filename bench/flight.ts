/**
 * The same flight every time, along a fixed line and by the clock, so a slow frame does not make the flight easier.
 * ?clock=pixels (default): own loop, one frame per 1/60 s, each finished with gl.readPixels. Works in a hidden page.
 * ?clock=raf: requestAnimationFrame, measures the time between frames as a player gets them.
 */
import * as THREE from 'three';
import { loadCity } from '../src/city/load.ts';
import { buildCityMeshes, cityTime } from '../src/city/meshes.ts';
import { ChaseCamera } from '../src/pigeon/chase-camera.ts';
import { startFlight } from '../src/pigeon/flight.ts';
import { PigeonModel } from '../src/pigeon/model.ts';
import { streaming } from '../src/city/photo/options.ts';
import { Sunset } from '../src/world/light.ts';
import { probe } from './probe.ts';
import { SwapCounter } from './swaps.ts';

const query = new URLSearchParams(location.search), clock = query.get('clock') ?? 'pixels', SECONDS = Number(query.get('seconds') ?? 45), SLOT = 1000 / Number(query.get('hz') ?? 60);
/** East, south, metres per second: the usual route to Charles Bridge, then off it to the south and back east. */
const WAY: [number, number, number][] = [[230, 40, 18], [30, 10, 18], [-150, 0, 18], [-245, 60, 18], [-240, 190, 22], [-120, 320, 25], [120, 345, 25], [330, 300, 25], [430, 120, 25], [420, -120, 25]];

async function start() {
  const from = performance.now(), canvas = document.getElementById('view') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMappingExposure = 0.9; renderer.shadowMap.enabled = true;
  const gl = renderer.getContext() as WebGL2RenderingContext, calls = probe(gl);
  for (const [key, value] of query) if (key in streaming) Object.assign(streaming, { [key]: value === 'true' ? true : isNaN(Number(value)) ? value : Number(value) });
  streaming.renderer = streaming.perFrame ? renderer : null;
  const city = await loadCity('/data/'), { photo } = city;
  const loaded = performance.now() - from;
  const scene = new THREE.Scene(), sunset = new Sunset(scene, renderer);
  scene.add(buildCityMeshes(city));
  const pigeon = new PigeonModel(), chase = new ChaseCamera();
  scene.add(pigeon.object);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight, false); chase.camera.aspect = innerWidth / innerHeight;

  // Positions every 0.1 s, then low over the roofs: 12 m above the highest point 30 m around, smoothed.
  const curve = new THREE.CatmullRomCurve3(WAY.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), length = curve.getLength(), line: THREE.Vector3[] = [];
  for (let s = 0; line.length <= SECONDS * 10 + 20; ) { const t = Math.min(1, s / length); line.push(curve.getPointAt(t)); s += WAY[Math.min(WAY.length - 1, Math.floor(t * (WAY.length - 1)))][2] * 0.1; }
  const roof = line.map((p) => { let top = 0; for (let a = -30; a <= 30; a += 6) for (let b = -30; b <= 30; b += 6) top = Math.max(top, city.heights.surface(p.x + a, p.z + b)); return Math.min(top, 60) + 12; });
  line.forEach((p, i) => { let sum = 0, n = 0; for (let k = Math.max(0, i - 25); k <= Math.min(line.length - 1, i + 25); k++) { sum += roof[k]; n++; } p.y = sum / n; });
  const flight = startFlight(line[0].x, line[0].y, line[0].z, 0);
  const place = (seconds: number) => {
    const i = Math.min(line.length - 2, Math.floor(seconds * 10)), t = Math.min(1, seconds * 10 - i), a = line[i], b = line[i + 1];
    flight.x = a.x + (b.x - a.x) * t; flight.y = a.y + (b.y - a.y) * t; flight.z = a.z + (b.z - a.z) * t;
    flight.yaw = Math.atan2(b.x - a.x, -(b.z - a.z)); flight.speed = a.distanceTo(b) * 10; flight.wing += 0.2;
  };
  const draw = (seconds: number, dt: number) => {
    place(seconds); cityTime.value = seconds; pigeon.update(flight, seconds);
    chase.update(flight, city.heights, dt); sunset.follow(pigeon.object.position, chase.camera.position);
    renderer.render(scene, chase.camera);
  };
  const pixel = new Uint8Array(4), settle = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

  // As behind the loading screen: a few frames that do not count.
  const warm = performance.now();
  for (let i = 0; i < 6; i++) { draw(0, 0.016); settle(); }
  // ?full=1: the loading screen also waits for everything the first view needs and what lies around it. ?full=view: only for the view.
  if (query.has('full')) for (const until = performance.now() + 20000; performance.now() < until && (photo.stats.missing > 0 || (query.get('full') !== 'view' && (photo.stats.waiting > 0 || photo.stats.loading > 0))); ) { draw(0, 0.016); settle(); await new Promise((r) => setTimeout(r, 0)); }
  const ready = performance.now() - from, bytesReady = photo.loader.bytes;
  // The first frames the browser puts on screen take long whatever is in them; a loading screen would cover them.
  if (clock === 'raf') for (let i = 0; i < 10; i++) { draw(0, 0.016); await new Promise(requestAnimationFrame); }
  const swaps = new SwapCounter(city), update = photo.update.bind(photo);
  let updating = 0;
  photo.update = (camera) => { const t = performance.now(); update(camera); updating += performance.now() - t; };
  calls.take();

  const frames: Record<string, unknown>[] = [], begin = performance.now();
  let last = begin, peak = 0;
  const record = (started: number, blocked: number, interval: number) => {
    const js = performance.now() - started;
    if (clock === 'pixels') settle();
    const work = performance.now() - started, s = photo.stats;
    peak = Math.max(peak, s.memory);
    const seen = swaps.look(pigeon.object.position, chase.camera);
    frames.push({ at: Math.round(started - begin), work, js, blocked, interval, update: updating, gl: calls.take(), swaps: seen, blur: s.blur, nearBlur: s.nearBlur, missing: s.missing, loading: s.loading, got: photo.loader.bytes, queued: (photo as unknown as { queue: unknown[] }).queue.length, shown: s.shown, triangles: s.triangles, draws: renderer.info.render.calls, memory: s.memory });
    updating = 0;
  };
  await new Promise<void>((done) => {
    if (clock === 'raf') {
      const frame = (now: number) => {
        const started = performance.now(), dt = (now - last) / 1000;
        const seconds = (now - begin) / 1000;
        if (seconds > SECONDS) { done(); return; }
        draw(Math.max(0, seconds), Math.max(0.001, Math.min(dt, 0.1))); record(started, 0, now - last);
        last = now; requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      return;
    }
    // Between frames the thread keeps turning over; a gap in that is time lost to other work: messages, garbage collection.
    const channel = new MessageChannel();
    let slot = begin, turned = begin, blocked = 0;
    channel.port1.onmessage = () => {
      const now = performance.now();
      if (now - turned > 0.5) blocked += now - turned;
      if (now >= slot) {
        const seconds = (now - begin) / 1000;
        if (seconds > SECONDS) { done(); return; }
        draw(seconds, Math.min((now - last) / 1000, 0.1)); record(now, blocked, now - last);
        last = now; blocked = 0; slot = Math.max(slot + SLOT, performance.now());
      }
      turned = performance.now(); channel.port2.postMessage(0);
    };
    channel.port2.postMessage(0);
  });
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  Object.assign(window, { benchResult: {
    clock, visible: document.visibilityState, size: [renderer.domElement.width, renderer.domElement.height], gpu: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    loaded, ready, firstFrames: ready - (warm - from), bytesLoaded: bytesReady, bytes: photo.loader.bytes, requests: photo.loader.requests, peak, heap: (performance as never as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize, frames,
  } });
}
start().catch((error) => { Object.assign(window, { benchResult: { error: String(error?.stack ?? error) } }); });
