import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { emit } from '../src/game/events.ts';
import { ChaseCamera } from '../src/pigeon/chase-camera.ts';
import { startFlight, stepFlight, type Controls, type Flight, type Surroundings } from '../src/pigeon/flight.ts';
import { motion } from '../src/pigeon/motion.ts';
import { standShare } from '../src/pigeon/sight.ts';
import { applyWishes, cameraTuning, cameraTuningRanges, resetCameraTuning, type CameraTuning } from '../src/pigeon/tuning.ts';
import { loadTestCity } from './life-city.ts';

const idle: Controls = { turn: 0, climb: 0, flap: false, dive: false };
const flat: Surroundings = { width: 2000, depth: 2000, surface: () => 0 };
const world = (surface: (x: number, z: number) => number): Surroundings => ({ ...flat, surface });
const flying = (y: number, speed = 15, yaw = 0, x = 0) => Object.assign(startFlight(x, y, 0, yaw), { speed });
const perched = (y = 0.35) => Object.assign(startFlight(0, y, 0, 0), { perched: true, speed: 0 });
const street = world((x) => (Math.abs(x) > 3.5 ? 25 : 0));
// Trembling is meant to shake the picture; everything else here must be smooth.
const steady = () => { resetCameraTuning(); cameraTuning.shake = 0; motion.reduced = false; };

interface Run { world: Surroundings; start: () => Flight; pilot: (t: number, f: Flight) => Partial<Controls>; seconds: number; /** Fastest move against the pigeon in m/s, and fastest turn in degrees per second. */ move: number; turn: number }
const RUNS: Record<string, Run> = {
  'take-off': { world: flat, start: () => perched(), pilot: (t) => ({ flap: t > 1 }), seconds: 4, move: 12, turn: 60 },
  landing: { world: flat, start: () => flying(9), pilot: () => ({}), seconds: 7, move: 4, turn: 40 },
  'fast landing': { world: flat, start: () => flying(4, 19), pilot: () => ({}), seconds: 4, move: 4, turn: 40 },
  'dive and pull-out': { world: flat, start: () => flying(140), pilot: (t) => ({ dive: t > 1 && t < 3, climb: t >= 3 && t < 5 ? 1 : 0 }), seconds: 7, move: 9, turn: 140 },
  'dive to the ground': { world: flat, start: () => flying(70), pilot: (t) => ({ dive: t > 0.5 && t < 4 }), seconds: 6, move: 6, turn: 100 },
  'walk off a roof': { world: world((_x, z) => (z > -2 ? 20 : 0)), start: () => perched(20.35), pilot: (t) => ({ climb: t > 0.5 && t < 2.6 ? 1 : 0 }), seconds: 6, move: 5, turn: 60 },
  'low over roof edges': { world: world((_x, z) => (z < 0 && Math.floor(-z / 14) % 2 === 0 ? 12 : 0)), start: () => flying(13.2, 22), pilot: (t) => ({ flap: t % 0.9 < 0.5 }), seconds: 5, move: 3, turn: 30 },
  'between chimneys': { world: world((x, z) => 12 + (Math.floor(z) % 9 === 0 && ((Math.floor(x) % 4) + 4) % 4 === 1 ? 1.8 : 0)), start: () => flying(13.5, 16, 0, 0.8), pilot: (_t, f) => ({ flap: f.y < 13.6 }), seconds: 5, move: 4, turn: 60 },
  'near miss': { world: world((x, z) => (x > 2 && x < 8 && z < -40 && z > -50 ? 100 : 0)), start: () => flying(60, 32), pilot: () => ({}), seconds: 3, move: 3, turn: 20 },
  bump: { world: world((_x, z) => (z < -30 ? 100 : 0)), start: () => flying(40, 22), pilot: () => ({}), seconds: 5, move: 22, turn: 240 },
  'street corner': { world: world((x, z) => (Math.abs(x) < 5 || ((z % 40) + 40) % 40 < 10 ? 0 : 22)), start: () => flying(9), pilot: (_t, f) => ({ flap: f.y < 9, turn: f.z < -22 && f.yaw < 1.35 ? 1 : 0 }), seconds: 5, move: 9, turn: 150 },
  'narrow street': { world: street, start: () => flying(8, 15, 0.3), pilot: (t) => { const i = Math.floor(t * 60) % 400; return { turn: i < 60 ? 1 : i > 340 ? -1 : 0, flap: i % 100 < 35 }; }, seconds: 20, move: 32, turn: 420 },
};

/** Flies a run at a frame rate, or with uneven frames, and reports how the camera moved. */
function film({ world: w, start, pilot, seconds }: Run, fps: number, uneven = false) {
  const f = start(), chase = new ChaseCamera(), { camera } = chase, pigeon = new THREE.Vector3(), apart = new THREE.Vector3(), before = new THREE.Vector3(), aim = new THREE.Quaternion(), path: THREE.Vector3[] = [];
  let move = 0, turn = 0, far = 0, near = Infinity;
  chase.update(f, w, 0);
  for (let step = 0, i = 0; step < seconds * 120; i++) {
    const steps = uneven ? [1, 2, 4, 1, 7, 2][i % 6] : 120 / fps, dt = steps / 120;
    for (let k = 0; k < steps; k++) stepFlight(f, { ...idle, ...pilot((step + k) / 120, f) }, w, 1 / 120);
    step += steps;
    chase.update(f, w, dt);
    const { x, y, z } = camera.position;
    assert.ok(w.surface(x, z, y) < y, `camera in a wall at ${x}, ${y}, ${z}`);
    apart.copy(camera.position).sub(pigeon.set(f.x, f.y + f.settle, f.z));
    if (i > 0) { move = Math.max(move, apart.distanceTo(before) / dt); turn = Math.max(turn, (camera.quaternion.angleTo(aim) * 57.3) / dt); }
    before.copy(apart); aim.copy(camera.quaternion); path.push(camera.position.clone());
    far = Math.max(far, apart.length()); near = Math.min(near, apart.length());
  }
  return { move, turn, far, near, path };
}

test('the camera never jumps, at any frame rate', () => {
  steady();
  for (const [name, run] of Object.entries(RUNS)) for (const fps of [30, 60, 120, 0]) {
    const { move, turn, near, far } = film(run, fps || 60, fps === 0), text = `${name} at ${fps || 'uneven'} fps: ${move.toFixed(1)} m/s, ${turn.toFixed(0)}°/s, ${near.toFixed(1)} to ${far.toFixed(1)} m`;
    assert.ok(move < run.move, text); assert.ok(turn < run.turn, text); assert.ok(near > 1.8 && far < 5.2, text);
  }
});
test('30, 60 and 120 frames per second film the same path', () => {
  steady();
  for (const name of ['take-off', 'landing', 'dive and pull-out', 'dive to the ground', 'low over roof edges', 'near miss']) {
    const slow = film(RUNS[name], 30).path, usual = film(RUNS[name], 60).path, quick = film(RUNS[name], 120).path;
    const apart = Math.max(...slow.map((p, i) => p.distanceTo(usual[i * 2 + 1])), ...usual.map((p, i) => p.distanceTo(quick[i * 2 + 1])));
    assert.ok(apart < 0.15, `${name}: ${apart} m`);
  }
});
test('a steady speed keeps the distance, and top speed pulls back only a little', () => {
  steady();
  const distance = (speed: number) => {
    const f = flying(100, speed), chase = new ChaseCamera();
    for (let i = 0; i < 240; i++) { f.z -= speed / 60; chase.update(f, flat, 1 / 60); }
    return chase.camera.position.distanceTo(new THREE.Vector3(f.x, f.y, f.z));
  };
  const calm = distance(12), fast = distance(42);
  assert.ok(Math.abs(distance(15) - calm) < 0.01); assert.ok(fast > calm + 0.5 && fast < calm + 1.2, `${calm} m, ${fast} m`);
});
test('letting a dropping go does not touch the camera', () => {
  steady();
  const pose = (drop: boolean) => {
    const f = flying(60, 20), chase = new ChaseCamera();
    for (let i = 0; i < 120; i++) { stepFlight(f, idle, flat, 1 / 60); if (drop && i % 20 === 0) emit('drop', { x: f.x, y: f.y, z: f.z }); chase.update(f, flat, 1 / 60); }
    return [...chase.camera.position.toArray(), ...chase.camera.quaternion.toArray(), chase.camera.fov];
  };
  assert.deepEqual(pose(true), pose(false));
});
test('a pause freezes the picture', () => {
  resetCameraTuning(); motion.reduced = false;
  const f = flying(8, 20, 0.3), chase = new ChaseCamera();
  for (let i = 0; i < 50; i++) { stepFlight(f, idle, street, 1 / 60); chase.update(f, street, 1 / 60); }
  const at = chase.camera.position.clone(), aim = chase.camera.quaternion.clone();
  for (let i = 0; i < 20; i++) chase.update(f, street, 0);
  assert.ok(chase.camera.position.distanceTo(at) < 1e-9 && chase.camera.quaternion.angleTo(aim) < 1e-6);
});
test('the usual view has the horizon above the middle and the pigeon below it', () => {
  steady();
  const f = flying(100), chase = new ChaseCamera(), { camera } = chase;
  for (let i = 0; i < 90; i++) { f.z -= f.speed / 60; chase.update(f, flat, 1 / 60); }
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const bird = new THREE.Vector3(f.x, f.y, f.z).project(camera), horizon = new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z - 9000).project(camera);
  assert.ok(Math.abs(bird.x) < 0.02 && bird.y < -0.2 && bird.y > -0.5, `pigeon at ${bird.y}`); assert.ok(horizon.y > 0.15 && horizon.y < 0.6, `horizon at ${horizon.y}`);
});
test('a chimney in between does not count as a wall, a house does', () => {
  const post = world((x, z) => (Math.abs(x) < 0.5 && z > 1 && z < 2 ? 20 : 0)), house = world((_x, z) => (z > 1 ? 20 : 0));
  assert.equal(standShare(post, 0, 5, 0, 0, 5, 4), 1);
  assert.ok(standShare(house, 0, 5, 0, 0, 5, 4) < 0.25);
});
test('tuning works live, has a range for every value and can be reset', () => {
  steady();
  const names = Object.keys(cameraTuning) as (keyof CameraTuning)[];
  assert.deepEqual(names.sort(), Object.keys(cameraTuningRanges).sort());
  resetCameraTuning();
  const standard = cameraTuning.distance;
  for (const name of names) { const { min, max } = cameraTuningRanges[name]; assert.ok(cameraTuning[name] >= min && cameraTuning[name] <= max, name); }
  const f = flying(100, 15), chase = new ChaseCamera(), at = () => chase.camera.position.distanceTo(new THREE.Vector3(f.x, f.y, f.z));
  chase.update(f, flat, 0);
  const usual = at();
  cameraTuning.distance = 5; chase.update(f, flat, 1 / 60);
  assert.ok(at() > usual + 1);
  resetCameraTuning();
  assert.equal(cameraTuning.distance, standard);
});
test('reduced motion keeps the horizon level and the lens still', () => {
  resetCameraTuning(); motion.reduced = true;
  const f = flying(100, 30), chase = new ChaseCamera();
  for (let i = 0; i < 90; i++) { stepFlight(f, { ...idle, turn: 1, dive: i > 40 }, flat, 1 / 60); chase.update(f, flat, 1 / 60); assert.equal(chase.camera.rotation.z, 0); assert.equal(chase.camera.fov, cameraTuning.fieldOfView); }
  motion.reduced = false;
});
test('over the real Prague the camera stays outside and close behind', () => {
  steady();
  const { heights } = loadTestCity();
  heights.setPhoto(new Uint16Array(new Uint8Array(gunzipSync(readFileSync(new URL('../public/data/photo/heights.bin.gz', import.meta.url)))).buffer));
  let seed = 7; const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let trip = 0; trip < 8; trip++) {
    const x = chance() * 1400 - 700, z = chance() * 1000 - 500, f = startFlight(x, Math.max(heights.surface(x, z) + 8, 25), z, chance() * 6), chase = new ChaseCamera(), last = new THREE.Vector3(), apart = new THREE.Vector3();
    let input = idle, next = 0, cuts = 0;
    chase.update(f, heights, 0);
    for (let i = 0; i < 1200; i++) {
      if (i >= next) { next = i + 20 + chance() * 70; const low = f.y - heights.ground(f.x, f.z) < 22, pick = () => (chance() < 0.5 ? 0 : chance() < 0.5 ? 1 : -1); input = { turn: pick(), climb: pick(), dive: !low && chance() < 0.3, flap: chance() < (low ? 0.6 : 0.25) }; }
      stepFlight(f, input, heights, 1 / 120); stepFlight(f, input, heights, 1 / 120);
      chase.update(f, heights, 1 / 60);
      const { position: c } = chase.camera;
      assert.ok(heights.surface(c.x, c.z, c.y) < c.y, `in a wall at ${c.toArray()}`);
      apart.copy(c).sub(last.set(f.x, f.y + f.settle, f.z));
      assert.ok(apart.length() > 0.8 && apart.length() < 5.2, `${apart.length()} m away on trip ${trip}, frame ${i}`);
      if (i && apart.distanceTo(chase.camera.userData.apart) > 0.5) cuts++;
      chase.camera.userData.apart = apart.clone();
    }
    assert.ok(cuts <= 3, `${cuts} cuts on trip ${trip}`);
  }
});
test('a resting pigeon gets a calm picture, also between walls', () => {
  steady();
  const yard = (left: number, right: number, back: number) => world((x, z) => (x < -left || x > right || z > back ? 15 : 0));
  for (const [left, right, back] of [[50, 50, 50], [50, 1.5, 50], [1.5, 50, 50], [1.5, 1.5, 50], [2, 50, 2], [3, 3, 1.5]]) {
    const place = yard(left, right, back), f = perched(), chase = new ChaseCamera(), at = new THREE.Vector3();
    let travel = 0;
    for (let i = 0; i < 900; i++) { stepFlight(f, idle, place, 1 / 60); at.copy(chase.camera.position); chase.update(f, place, 1 / 60); if (i > 540) travel += at.distanceTo(chase.camera.position); }
    assert.ok(travel < 0.1, `moved ${travel} m in a yard of ${left}, ${right}, ${back}`); assert.ok(chase.camera.position.distanceTo(new THREE.Vector3(f.x, f.y, f.z)) > 1.5);
  }
});
test('the bank eases in, never overshoots and levels faster than it builds up', () => {
  const f = flying(100), rolls: number[] = [];
  const seconds = (goal: () => boolean, turn: number) => { let n = 0; while (!goal() && n < 240) { stepFlight(f, { ...idle, turn }, flat, 1 / 120); rolls.push(f.roll); n++; } return n / 120; };
  const into = seconds(() => f.roll > 0.94, 1), out = seconds(() => f.roll < 0.01, 0);
  assert.ok(out < into, `in ${into} s, out ${out} s`); assert.ok(Math.max(...rolls) <= 0.95 && Math.min(...rolls) >= 0);
  assert.ok(rolls[0] < 0.01 && rolls[1] - rolls[0] > rolls[0]);
});
test('touching down and stepping off a ledge change the speed smoothly', () => {
  const roof = world((_x, z) => (z > -2 ? 20 : 0));
  for (const [f, w, climb] of [[flying(4, 19), flat, 0], [perched(20.35), roof, 1]] as const) for (let i = 0, last = f.speed; i < 480; i++) {
    stepFlight(f, { ...idle, climb: f.perched ? climb : 0 }, w, 1 / 120);
    assert.ok(Math.abs(f.speed - last) < 0.7, `${last} to ${f.speed} m/s in one step`); last = f.speed;
  }
});
test('looking back films the pigeon from the front, and letting go returns behind it', () => {
  steady();
  const chase = new ChaseCamera(), flight = flying(60);
  const watch = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) chase.update(flight, flat, 1 / 60); return chase.camera.position.z - flight.z; };
  assert.ok(watch(1) > 1, 'behind');
  chase.lookBack = true;
  assert.ok(watch(1.5) < -1, 'in front');
  chase.lookBack = false;
  assert.ok(watch(2) > 1, 'behind again');
});
test('the player settings reach the camera, and the usual ones change nothing', () => {
  resetCameraTuning();
  const usual = { ...cameraTuning };
  applyWishes({ distance: 1, shake: usual.shake, tilt: 0.5 });
  assert.deepEqual({ ...cameraTuning }, usual);
  applyWishes({ distance: 1.5, shake: 0, tilt: 0 });
  assert.ok(cameraTuning.distance > usual.distance); assert.equal(cameraTuning.shake, 0); assert.equal(cameraTuning.tilt, 0);
  resetCameraTuning();
});
