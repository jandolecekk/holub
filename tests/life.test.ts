import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startFlight } from '../src/pigeon/flight.ts';
import { fall, GRAVITY, hitBox, hitCylinder, predict, release, type Segment } from '../src/life/ballistics.ts';
import { CityTrace } from '../src/life/city-trace.ts';
import { canEat } from '../src/life/food.ts';
import { Footing } from '../src/life/footing.ts';

const close = (a: number, b: number, within = 0.01) => assert.ok(Math.abs(a - b) < within, `${a} is not close to ${b}`);
const down = (x: number, z: number, from = 10, to = -10): Segment => ({ x0: x, y0: from, z0: z, x1: x, y1: to, z1: z });
const flat = (triangles: number[] = []) => new CityTrace(200, 200, [Float32Array.from(triangles)], () => 0, (x) => x < -50);

test('a dropping inherits the speed and direction of the pigeon', () => {
  const body = release({ ...startFlight(0, 50, 0, Math.PI / 2), speed: 20 });
  close(body.vx, 20); close(body.vz, 0); close(body.vy, 0);
  const diving = release({ ...startFlight(0, 50, 0, 0), speed: 20, pitch: -Math.PI / 6 });
  close(diving.vy, -10); close(diving.vz, -20 * Math.cos(Math.PI / 6));
});
test('a dropping from a sitting pigeon falls straight down', () => {
  const body = release({ ...startFlight(0, 50, 0, 1), perched: true, speed: 12 });
  assert.equal(Math.hypot(body.vx, body.vy, body.vz), 0);
});
test('the fall is the same for long and short steps', () => {
  const coarse = { x: 0, y: 100, z: 0, vx: 12, vy: 3, vz: -4 }, fine = { ...coarse };
  fall(coarse, 2);
  for (let i = 0; i < 200; i++) fall(fine, 0.01);
  close(coarse.x, fine.x); close(coarse.y, fine.y); close(coarse.z, fine.z);
  close(coarse.y, 100 + 6 - 0.5 * GRAVITY * 4);
});
test('the marker shows where the dropping really lands', () => {
  const start = release({ ...startFlight(0, 45, 0, 0.7), speed: 15 }), { trace } = flat();
  const landing = predict(start, trace)!, body = { ...start };
  let hit = null;
  while (!hit) hit = trace(fall(body, 1 / 60));
  close(landing.contact.x, hit.x, 0.1); close(landing.contact.z, hit.z, 0.1); close(landing.contact.y, 0);
  close(landing.seconds, Math.sqrt((2 * start.y) / GRAVITY), 0.02);
});

test('hits a person from above and from the side, and misses next to them', () => {
  const above = hitCylinder(down(0.3, 0), 0, 0, 0.5, 0, 1.8)!;
  close(above.y, 1.8); assert.equal(above.ny, 1);
  const side = hitCylinder({ x0: -5, y0: 1, z0: 0, x1: 5, y1: 1, z1: 0 }, 0, 0, 0.5, 0, 1.8)!;
  close(side.x, -0.5); close(side.nx, -1);
  assert.equal(hitCylinder(down(0.6, 0), 0, 0, 0.5, 0, 1.8), null);
  assert.equal(hitCylinder({ x0: -5, y0: 2, z0: 0, x1: 5, y1: 2, z1: 0 }, 0, 0, 0.5, 0, 1.8), null);
  assert.equal(hitCylinder(down(0, 0, 10, 2), 0, 0, 0.5, 0, 1.8), null);
});
test('hits a turned car where it stands', () => {
  // Long along x, because it faces east.
  assert.ok(hitBox(down(2, 0), 0, 0, 0, Math.PI / 2, 0.9, 1.4, 2.2));
  assert.equal(hitBox(down(0, 2), 0, 0, 0, Math.PI / 2, 0.9, 1.4, 2.2), null);
  const roof = hitBox(down(0, 0), 0, 3, 0, 0.4, 0.9, 1.4, 2.2)!;
  close(roof.y, 4.4); close(roof.ny, 1);
  const side = hitBox({ x0: 5, y0: 0.5, z0: 0, x1: -5, y1: 0.5, z1: 0 }, 0, 0, 0, Math.PI / 2, 0.9, 1.4, 2.2)!;
  close(side.x, 2.2); close(side.nx, 1);
});
test('lands on a sloping roof with its real slope, before the ground', () => {
  const { trace } = flat([-10, 5, -10, 10, 5, -10, -10, 15, 10]), hit = trace(down(-5, 0, 30, -5))!;
  close(hit.y, 10); close(hit.ny, Math.cos(Math.atan(0.5))); assert.ok(hit.nz < 0);
  close(trace(down(40, 40, 30, -5))!.y, 0);
});
test('knows water from pavement', () => {
  const { trace } = flat();
  assert.equal(trace(down(-60, 0))!.water, true); assert.equal(trace(down(0, 0))!.water, false);
});

test('nobody can stand in water, in a house or on a railing', () => {
  const heights = {
    width: 100, depth: 100, ground: () => 0,
    // A house on the right, a bridge deck with a railing across the river on the left.
    surface: (x: number, z: number, y = Infinity) => (x > 30 ? 12 : Math.abs(z) < 5 && x < 0 && y > 4 ? (Math.abs(z) > 4 ? 6.5 : 5) : 0),
  };
  const footing = new Footing(heights, { outer: [[[-40, -50], [-10, -50], [-10, 50], [-40, 50]]], inner: [[[-30, 20], [-20, 20], [-20, 30], [-30, 30]]] });
  assert.equal(footing.open(10, 0), true); assert.equal(footing.open(40, 0), false); assert.equal(footing.open(29.8, 0), false);
  assert.equal(footing.open(-25, 10), false); assert.equal(footing.open(-25, 25), true);
  assert.equal(footing.open(-25, 0), true); assert.equal(footing.floor(-25, 0), 5); assert.equal(footing.open(-25, 4.5), false);
  footing.take(10, 0, 1);
  assert.equal(footing.open(10, 0), false);
});
test('food is eaten by landing next to it or by a low pass, not from high above', () => {
  const bite = { x: 0, y: 0, z: 0 };
  assert.ok(canEat(bite, { x: 1, y: 1.5, z: 0, perched: false }));
  assert.ok(canEat(bite, { x: 2.5, y: 0.35, z: 0, perched: true }));
  assert.ok(!canEat(bite, { x: 0, y: 5, z: 0, perched: false }));
  assert.ok(!canEat(bite, { x: 2.5, y: 0.35, z: 0, perched: false }));
});
