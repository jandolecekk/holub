import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startFlight } from '../src/pigeon/flight.ts';
import { ahead, bend, choose, Launch, secondsTo, type Aim } from '../src/life/aiming.ts';
import { fall, type Body } from '../src/life/ballistics.ts';

const body: Body = { x: 0, y: 30, z: 0, vx: 0, vy: 0, vz: -14 };
const at = (x: number, z: number, more: Partial<Aim<string>> = {}): Aim<string> => ({ x, y: 1.5, z, vx: 0, vz: 0, reach: 1.7, what: 'a', ...more });
const landing = secondsTo(body, 1.5)! * -14;

test('knows how long the fall takes', () => {
  const b = { ...body }, t = secondsTo(b, 1.5)!;
  fall(b, t);
  assert.ok(Math.abs(b.y - 1.5) < 1e-6); assert.equal(secondsTo(body, 40), null);
});
test('a near miss is bent into a hit, a clear miss is not', () => {
  const near = choose(body, [at(1.6, landing - 2)])!, b = bend(body, near);
  fall(b, near.seconds);
  assert.ok(Math.hypot(b.x - 1.6, b.z - (landing - 2)) < 1e-6);
  assert.equal(choose(body, [at(6, landing)]), null); assert.equal(choose(body, [at(0, landing - 9)]), null);
});
test('leads a walking target', () => {
  const walking = choose(body, [at(-3, landing, { vx: 1.2 })])!, b = bend(body, walking);
  fall(b, walking.seconds);
  assert.ok(Math.abs(b.x - (-3 + 1.2 * walking.seconds)) < 1e-6);
});
test('more help along the flight than to the side, and the chosen target is kept', () => {
  assert.ok(choose(body, [at(0, landing - 4)])); assert.equal(choose(body, [at(4, landing)]), null);
  const two = [at(0.9, landing, { what: 'old' }), at(-0.7, landing, { what: 'new' })];
  assert.equal(choose(body, two)!.aim.what, 'new'); assert.equal(choose(body, two, 'old')!.aim.what, 'old');
});
test('wing beats hardly move the launch', () => {
  const launch = new Launch(), f = { ...startFlight(0, 30, 0, 0), speed: 14 };
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < 240; i++) {
    f.pitch = Math.sin(i * 0.8) * 0.25;
    const b = launch.update(f, 1 / 60), far = b.vz * secondsTo(b, 0)!;
    if (i > 60) { low = Math.min(low, far); high = Math.max(high, far); }
  }
  assert.ok(high - low < 3, `${high - low} m`);
});
test('finds the nearest person in a narrow fan ahead', () => {
  const near = { x: 1, z: -20 }, far = { x: 0, z: -40 }, behind = { x: 0, z: 5 }, aside = { x: 15, z: -15 };
  assert.deepEqual(ahead(0, 0, 0, 60, [far, behind, aside, near]), near);
  assert.deepEqual(ahead(0, 0, Math.PI / 4, 60, [far, aside]), aside); // facing north-east
  assert.equal(ahead(0, 0, 0, 10, [near, behind, aside]), null);
});
