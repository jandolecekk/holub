import * as THREE from 'three';
import { loadCity } from './city/load.ts';
import { buildCityMeshes, cityTime } from './city/meshes.ts';
import { Input } from './input.ts';
import { ChaseCamera } from './pigeon/chase-camera.ts';
import { PigeonEffects } from './pigeon/effects.ts';
import { startFlight, stepFlight } from './pigeon/flight.ts';
import { PigeonModel } from './pigeon/model.ts';
import { createSystems } from './systems.ts';
import { Sunset } from './world/light.ts';

const STEP = 1 / 120;
const element = (id: string) => document.getElementById(id)!;

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas: element('view') as HTMLCanvasElement, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = true;

  const city = await loadCity(`${import.meta.env.BASE_URL}data/`);
  const scene = new THREE.Scene();
  const sunset = new Sunset(scene, renderer);
  scene.add(buildCityMeshes(city));

  // Over the Old Town, facing Charles Bridge and the Castle.
  const spawn = () => startFlight(230, 62, 40, THREE.MathUtils.degToRad(-78));
  let flight = spawn();
  const pigeon = new PigeonModel(), effects = new PigeonEffects(), chase = new ChaseCamera();
  scene.add(pigeon.object, effects.object);
  const input = new Input(() => { flight = spawn(); chase.reset(); effects.reset(); });

  const systems = createSystems({ scene, city, flight: () => flight });

  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight, false);
    chase.camera.aspect = innerWidth / innerHeight;
  };
  addEventListener('resize', resize);
  resize();

  const speed = element('speed');
  let last = performance.now(), owed = 0;
  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now; owed += dt;
    // On fast screens some frames simulate nothing; reading then would lose a tap.
    const controls = owed >= STEP ? input.read() : null;
    for (; controls && owed >= STEP; owed -= STEP) stepFlight(flight, controls, city.heights, STEP);
    cityTime.value = now / 1000;
    pigeon.update(flight, dt);
    for (const system of systems) system.update(dt);
    chase.update(flight, city.heights, dt);
    effects.update(flight, pigeon, city.heights, chase.camera, dt);
    sunset.follow(pigeon.object.position, chase.camera.position);
    speed.textContent = flight.perched ? 'sedí' : `${Math.round(flight.speed * 3.6)} km/h`;
    renderer.render(scene, chase.camera);
  };
  renderer.setAnimationLoop(frame);

  element('loading').hidden = true;
  element('help').hidden = speed.hidden = false;
  if (import.meta.env.DEV) Object.assign(window, { holub: { city, renderer, scene, sunset, chase, pigeon, effects, flight: () => flight } });
}

start().catch((error) => {
  console.error(error);
  element('loading').textContent = 'Holub nevzlétl. Zkus stránku načíst znovu.';
});
