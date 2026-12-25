import * as THREE from 'three';
import { loadCity } from './city/load.ts';
import { buildCityMeshes, cityTime } from './city/meshes.ts';
import { emit } from './game/events.ts';
import { BIRD_LIST } from './game/birds.ts';
import { game } from './game/index.ts';
import { memory } from './game/settings.ts';
import { Director } from './game/stage/director.ts';
import { Loft } from './game/stage/loft.ts';
import { Input } from './input.ts';
import { ChaseCamera } from './pigeon/chase-camera.ts';
import { PigeonEffects } from './pigeon/effects.ts';
import { stepFlight } from './pigeon/flight.ts';
import { motion } from './pigeon/motion.ts';
import { applyWishes } from './pigeon/tuning.ts';
import { createSystems } from './systems.ts';
import { watchLoading } from './ui/loading.ts';
import { texts } from './ui/texts/index.ts';
import { warmUp } from './warm-up.ts';
import { Sunset } from './world/light.ts';

const STEP = 1 / 120;
const element = (id: string) => document.getElementById(id)!;

async function start() {
  watchLoading();
  const renderer = new THREE.WebGLRenderer({ canvas: element('view') as HTMLCanvasElement, antialias: true, powerPreference: 'high-performance', outputBufferType: THREE.HalfFloatType });
  renderer.shadowMap.enabled = true;

  const city = await loadCity(`${import.meta.env.BASE_URL}data/`, renderer, (share) => emit('load', { share: share * 0.6 }));
  const scene = new THREE.Scene();
  const sunset = await Sunset.create(scene, renderer, city.heights);
  scene.add(buildCityMeshes(city));

  const effects = new PigeonEffects(), chase = new ChaseCamera(), loft = new Loft(scene, BIRD_LIST, memory.saved.career.bird);
  scene.add(effects.object);
  const director = new Director(scene, chase.camera, city, loft);
  let flight = director.sit();
  /** Back to the ledge. The next jump starts a new flight. */
  const sit = () => { flight = director.sit(); effects.reset(); };
  const input = new Input(game.inputHooks);

  const systems = createSystems({ scene, city, flight: () => flight });

  const resize = () => {
    renderer.setPixelRatio(game.pixelRatio);
    renderer.setSize(innerWidth, innerHeight, false);
    chase.camera.aspect = innerWidth / innerHeight;
  };
  addEventListener('resize', resize);
  resize();

  // Everything is built and its shaders compiled behind the loading screen; later it would freeze the flight.
  await Promise.all(systems.map((system) => system.ready));
  director.act(0, true); director.film(0, chase.camera.aspect, true);
  sunset.follow(loft.current.object.position, chase.camera.position);
  // People, cars and birds take their places before the first picture, so their shaders and shadows are part of it.
  for (const system of systems) system.update(0);
  await warmUp(renderer, scene, chase.camera, city.photo);
  await city.photo.settle(() => renderer.render(scene, chase.camera), 5, (share) => emit('load', { share: 0.6 + share * 0.4 }));

  let last = performance.now(), owed = 0;
  const frame = (now: number) => {
    if (!game.due(now)) return;
    input.frame(now);
    // The first frame can carry a time from before the loop started, so never step backwards.
    const dt = game.paused ? 0 : Math.min(Math.max(0, now - last) / 1000, 0.1);
    last = now; owed += dt;
    // On fast screens some frames simulate nothing; reading then would lose a tap.
    const controls = owed >= STEP ? game.steer(input.read()) : null;
    if (director.seated) { director.act(dt, motion.reduced); owed = 0; }
    for (; controls && owed >= STEP; owed -= STEP) stepFlight(flight, controls, city.heights, STEP);
    cityTime.value = now / 1000;
    const pigeon = loft.current;
    pigeon.update(flight, dt);
    for (const system of systems) system.update(dt);
    const wishes = game.cameraWishes;
    applyWishes(wishes);
    motion.reduced = wishes.reduced;
    chase.lookBack = wishes.lookBack;
    if (!director.seated) chase.update(flight, city.heights, dt);
    director.film(dt, chase.camera.aspect, motion.reduced);
    effects.update(flight, pigeon, city.heights, chase.camera, dt);
    sunset.follow(pigeon.object.position, chase.camera.position);
    renderer.render(scene, chase.camera);
  };
  renderer.setAnimationLoop(frame);

  element('loading').hidden = true;
  game.open({ renderer, director, loft, input, resize, sit, forget: () => chase.reset() });
  if (import.meta.env.DEV) Object.assign(window, { holub: { city, renderer, scene, sunset, chase, director, loft, effects, flight: () => flight } });
}

start().catch((error) => {
  console.error(error);
  element('loading').textContent = texts().loading.failed;
});
