import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChaseCamera } from '../src/pigeon/chase-camera.ts';
import { startFlight, stepFlight, type Surroundings } from '../src/pigeon/flight.ts';
import { motion } from '../src/pigeon/motion.ts';
import { clearShare } from '../src/pigeon/sight.ts';

const street: Surroundings = { width: 2000, depth: 2000, surface: (x) => (Math.abs(x) > 3.5 ? 25 : 0) };

test('sight stops at a wall and passes above it', () => {
  assert.equal(clearShare(street, 0, 5, 0, 0, 5, 6), 1);
  const share = clearShare(street, 0, 5, 0, 7, 5, 0);
  assert.ok(share > 0.3 && share < 0.5, `share ${share}`);
  assert.equal(clearShare(street, 0, 30, 0, 7, 30, 0), 1);
});
test('the camera stays out of the houses in a narrow street', () => {
  const f = startFlight(0, 8, 0, 0.3), chase = new ChaseCamera();
  for (let i = 0; i < 1800; i++) {
    const input = { turn: i % 400 < 60 ? 1 : i % 400 > 340 ? -1 : 0, climb: 0, flap: i % 100 < 35, dive: false };
    stepFlight(f, input, street, 1 / 120); stepFlight(f, input, street, 1 / 120);
    chase.update(f, street, 1 / 60);
    const { x, y, z } = chase.camera.position;
    assert.ok(street.surface(x, z) < y, `camera in a wall at ${x}, ${y}, ${z} in frame ${i}`);
  }
});
test('a perched pigeon with its tail to the wall is still seen from a distance', () => {
  const wall: Surroundings = { width: 2000, depth: 2000, surface: (_x, z) => (z > 1 ? 25 : 0) };
  const f = Object.assign(startFlight(0, 0.35, 0, 0), { perched: true, speed: 0 }), chase = new ChaseCamera();
  for (let i = 0; i < 180; i++) { stepFlight(f, { turn: 0, climb: 0, flap: false, dive: false }, wall, 1 / 60); chase.update(f, wall, 1 / 60); }
  assert.ok(chase.camera.position.distanceTo({ x: f.x, y: f.y, z: f.z }) > 2);
});
test('reduced motion means no shake and no zoom', () => {
  const roll = (reduced: boolean) => {
    motion.reduced = reduced;
    const f = Object.assign(startFlight(0, 100, 0, 0), { speed: 40, near: 1, jolt: 1 }), chase = new ChaseCamera(), seen: number[] = [];
    for (let i = 0; i < 60; i++) { chase.update(f, street, 1 / 60); seen.push(chase.camera.rotation.z); }
    return { fov: chase.camera.fov, spread: Math.max(...seen) - Math.min(...seen) };
  };
  const calm = roll(true), wild = roll(false);
  assert.equal(calm.fov, 60); assert.ok(calm.spread < 1e-6, `spread ${calm.spread}`);
  assert.ok(wild.fov > 70 && wild.spread > 0.005, JSON.stringify(wild));
});
