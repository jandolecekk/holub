import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FEET, startFlight, stepFlight, type Controls, type Surroundings } from '../src/pigeon/flight.ts';

const idle: Controls = { turn: 0, climb: 0, flap: false, dive: false };
const flat: Surroundings = { width: 2000, depth: 2000, surface: () => 0 };
const fly = (f: ReturnType<typeof startFlight>, input: Partial<Controls>, seconds: number, world = flat) => {
  for (let i = 0; i < seconds * 120; i++) stepFlight(f, { ...idle, ...input }, world, 1 / 120);
  return f;
};

test('flapping gains height', () => assert.ok(fly(startFlight(0, 50, 0, 0), { flap: true }, 4).y > 55));
test('gliding slowly loses height', () => {
  const f = fly(startFlight(0, 80, 0, 0), {}, 4);
  assert.ok(f.y < 80 && f.y > 50, `y ${f.y}`);
});
test('climbing without flapping cannot last', () => assert.ok(fly(startFlight(0, 50, 0, 0), { climb: 1 }, 25).y < 50));
test('diving is much faster than gliding', () => assert.ok(fly(startFlight(0, 200, 0, 0), { dive: true }, 3).speed > 28));
test('turning right from north heads east', () => {
  const f = fly(startFlight(0, 100, 0, 0), { turn: 1 }, 0.8);
  assert.ok(f.x > 0 && f.yaw > 0);
});
test('lands on the ground and takes off again', () => {
  const f = fly(startFlight(0, 3, 0, 0), {}, 8);
  assert.equal(f.perched, true); assert.equal(f.y, FEET);
  fly(f, { flap: true }, 1.5);
  assert.ok(!f.perched && f.y > 2);
});
test('a wall turns the pigeon back', () => {
  const world = { ...flat, surface: (_x: number, z: number) => (z < -30 ? 100 : 0) };
  const f = startFlight(0, 40, 0, 0);
  for (let i = 0; i < 600; i++) { stepFlight(f, idle, world, 1 / 120); assert.ok(f.z >= -30); }
});
test('stays inside the city', () => {
  const f = startFlight(900, 100, 0, Math.PI / 2);
  for (let i = 0; i < 2400; i++) { stepFlight(f, { ...idle, flap: true }, flat, 1 / 120); assert.ok(Math.abs(f.x) <= 1000); }
});
