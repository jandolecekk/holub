import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAZE, FEET, footing, startFlight, stepFlight, type Controls, type Flight, type Surroundings } from '../src/pigeon/flight.ts';

const idle: Controls = { turn: 0, climb: 0, flap: false, dive: false };
const flat: Surroundings = { width: 2000, depth: 2000, surface: () => 0 };
const step = (f: Flight, input: Partial<Controls>, world = flat) => stepFlight(f, { ...idle, ...input }, world, 1 / 120);
const fly = (f: Flight, input: Partial<Controls>, seconds: number, world = flat) => {
  for (let i = 0; i < seconds * 120; i++) step(f, input, world);
  return f;
};
const perch = (x = 0, y = FEET, z = 0) => Object.assign(startFlight(x, y, z, 0), { perched: true, speed: 0 });

test('one tap is a whole wing beat', () => {
  const tapped = startFlight(0, 50, 0, 0);
  step(tapped, { flap: true });
  fly(tapped, {}, 0.2);
  assert.ok(tapped.flapping > 0.7, `flapping ${tapped.flapping}`);
});
test('a held dive skims the ground instead of hitting it', () => {
  const f = startFlight(0, 120, 0, 0);
  let lowest = Infinity, fastest = 0;
  for (let i = 0; i < 480; i++) { step(f, { dive: true }); lowest = Math.min(lowest, f.y); fastest = Math.max(fastest, f.speed); }
  assert.ok(lowest > FEET && !f.perched, `lowest ${lowest}`);
  assert.ok(fastest > 35, `fastest ${fastest}`);
});
test('pulling out of a dive turns speed into height', () => {
  const f = fly(startFlight(0, 150, 0, 0), { dive: true }, 3), low = f.y;
  fly(f, { climb: 1 }, 3);
  assert.ok(f.y > low + 15, `gained ${f.y - low}`);
});
test('legs come out and speed drops before touchdown', () => {
  const f = startFlight(0, 8, 0, 0);
  while (f.y > 1) step(f, {});
  assert.ok(f.landing > 0.8 && f.speed < 11, `landing ${f.landing}, speed ${f.speed}`);
});
test('walks forwards, turns on the spot and stops', () => {
  const f = fly(perch(), { climb: 1 }, 2);
  assert.ok(f.perched && f.z < -1.5 && f.stride > 5);
  fly(f, { turn: 1 }, 0.5);
  assert.ok(f.yaw > 1);
  const { x, z } = fly(f, {}, 1);
  fly(f, {}, 1);
  assert.deepEqual([f.x, f.z, f.speed], [x, z, 0]);
});
test('does not walk through walls', () => {
  const f = fly(perch(), { climb: 1 }, 6, { ...flat, surface: (_x, z) => (z < -3 ? 20 : 0) });
  assert.ok(f.perched && f.z > -3.6 && f.y < 1, `z ${f.z}, y ${f.y}`);
});
test('walking off a roof ends in the air', () => {
  const f = perch(0, 20 + FEET), roof = { ...flat, surface: (_x: number, z: number) => (z > -2 ? 20 : 0) };
  for (let i = 0; i < 600 && f.perched; i++) step(f, { climb: 1 }, roof);
  assert.ok(!f.perched && f.y > 15);
});
test('a head-on hit dazes, a shallow one only scrapes', () => {
  const wall = { ...flat, surface: (_x: number, z: number) => (z < -30 ? 100 : 0) };
  const head = startFlight(0, 40, 0, 0);
  for (let i = 0; i < 600 && !head.bumps; i++) step(head, {}, wall);
  assert.equal(head.dazed, DAZE);
  fly(head, {}, DAZE + 0.2, wall);
  assert.ok(head.dazed === 0 && Math.cos(head.yaw) < 0, 'faces away from the wall');

  const shallow = startFlight(0, 40, -25, 1.3);
  for (let i = 0; i < 360; i++) { step(shallow, { flap: true }, wall); assert.ok(shallow.z >= -30); }
  assert.ok(shallow.bumps === 0 && shallow.x > 25, `bumps ${shallow.bumps}, x ${shallow.x}`);
});
test('survives a street narrower than its turn', () => {
  const street = { ...flat, surface: (x: number) => (Math.abs(x) > 4 ? 30 : 0) };
  const f = startFlight(0, 10, 0, 0.4);
  for (let i = 0; i < 2400; i++) {
    step(f, { flap: i % 240 < 60, turn: i % 700 < 90 ? 1 : 0 }, street);
    assert.ok(Math.abs(f.x) <= 4 || f.y > 29, `inside a house at x ${f.x}, y ${f.y}`);
  }
});
test('passing a tower fast counts one near miss, slowly none', () => {
  const tower = { ...flat, surface: (x: number, z: number) => (x > 2 && x < 8 && z < -40 && z > -50 ? 100 : 0) };
  const pass = (speed: number) => {
    const f = Object.assign(startFlight(0, 60, -20, 0), { speed });
    let near = 0;
    while (f.z > -70) { step(f, {}, tower); near = Math.max(near, f.near); }
    return { near, count: f.nearMisses, bumps: f.bumps };
  };
  const fast = pass(32), slow = pass(12);
  assert.ok(fast.near > 0.4 && fast.count === 1 && fast.bumps === 0, JSON.stringify(fast));
  assert.ok(slow.near < 0.05 && slow.count === 0, JSON.stringify(slow));
});
test('footing follows a slope smoothly but keeps ledges sharp', () => {
  const slope = { ...flat, surface: (x: number) => Math.floor(x) + 0.5 };
  assert.ok(Math.abs(footing(slope, 3.2, 0, 10) - 3.2) < 1e-9);
  const ledge = { ...flat, surface: (x: number) => (x > 0 ? 20 : 0) };
  assert.equal(footing(ledge, 0.2, 0, 30), 20); assert.equal(footing(ledge, -0.2, 0, 30), 0);
});
test('skimming up a roof does not sink the pigeon into it', () => {
  const roof = { ...flat, surface: (_x: number, z: number) => (z < -10 ? Math.min(20, (-10 - z) * 0.8) : 0) };
  const f = Object.assign(startFlight(0, 3, 0, 0), { speed: 35 });
  for (let i = 0; i < 90; i++) { step(f, { dive: true }, roof); assert.ok(f.settle > -0.05, `settle ${f.settle}`); }
});
test('a perched pigeon shuffles away from a wall it landed against', () => {
  const f = fly(perch(0.1), {}, 2, { ...flat, surface: (x) => (x < 0 ? 20 : 0) });
  assert.ok(f.x > 0.8 && f.x < 1.2 && f.perched, `x ${f.x}`);
});
