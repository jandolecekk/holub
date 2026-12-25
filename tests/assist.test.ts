import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Helper } from '../src/game/assist.ts';
import type { Assist } from '../src/game/options.ts';
import { startFlight, stepFlight, type Controls, type Flight, type Surroundings } from '../src/pigeon/flight.ts';

const idle: Controls = { turn: 0, climb: 0, flap: false, dive: false };
const flat: Surroundings = { width: 20000, depth: 20000, surface: () => 0 };
const fly = (f: Flight, helper: Helper, input: Partial<Controls>, seconds: number, { world = flat, mode = 'full' as Assist, land = false, watch = (_f: Flight) => {} } = {}) => {
  for (let i = 0; i < seconds * 60; i++) {
    const controls = helper.assist({ ...idle, ...input }, f, world, mode, land);
    stepFlight(f, controls, world, 1 / 120); stepFlight(f, controls, world, 1 / 120);
    watch(f);
  }
  return f;
};

test('full help stays at its height for a minute with no input', () => {
  fly(startFlight(0, 50, 0, 0), new Helper(), {}, 60, { watch: (f) => assert.ok(Math.abs(f.y - 50) < 3 && !f.perched && f.speed > 9, `y ${f.y}, speed ${f.speed}`) });
});
test('full help keeps the new height after climbing and still turns', () => {
  const f = startFlight(0, 50, 0, 0), helper = new Helper();
  fly(f, helper, { climb: 1 }, 4); const { y } = f;
  assert.ok(y > 60, `y ${y}`);
  fly(f, helper, {}, 6); assert.ok(Math.abs(f.y - y) < 5, `${y} then ${f.y}`);
  const { yaw } = f; fly(f, helper, { turn: 1 }, 2); assert.ok(f.yaw - yaw > 1.5);
  assert.ok(Math.abs(f.y - y) < 5);
});
test('full help lands after a dive and takes off again with climb', () => {
  const f = startFlight(0, 30, 0, 0), helper = new Helper();
  for (let i = 0; i < 600 && f.y > 4; i++) fly(f, helper, { dive: true }, 1 / 60);
  fly(f, helper, {}, 12); assert.ok(f.perched, `y ${f.y}, speed ${f.speed}`);
  fly(f, helper, { climb: 1 }, 2); assert.ok(!f.perched && f.y > 4, `y ${f.y}`);
  fly(f, helper, {}, 10); assert.ok(!f.perched);
});
test('letting go of a dive high up carries on flying', () => {
  const f = startFlight(0, 80, 0, 0), helper = new Helper();
  fly(f, helper, { dive: true }, 1); fly(f, helper, {}, 15);
  assert.ok(!f.perched && f.y > 20, `y ${f.y}`);
});
test('the land button lands with any amount of help', () => {
  for (const mode of ['full', 'some', 'none'] as const) {
    const f = fly(startFlight(0, 25, 0, 0), new Helper(), { flap: true }, 15, { mode, land: true });
    assert.ok(f.perched, mode);
  }
});
test('help steers away from walls, straight on or at an angle', () => {
  const world = { ...flat, surface: (x: number) => (x > 60 ? 100 : 0) };
  const bumps = (mode: Assist, yaw: number) => fly(startFlight(0, 40, 0, yaw), new Helper(), mode === 'full' ? {} : { flap: true, climb: -0.01 }, 8, { world, mode }).bumps;
  assert.ok(bumps('none', Math.PI / 2) > 0);
  for (const yaw of [0.7, 1.1, Math.PI / 2, 2.2]) assert.equal(bumps('full', yaw), 0, `full ${yaw}`);
  for (const yaw of [0.7, 1.1]) assert.equal(bumps('some', yaw), 0, `some ${yaw}`);
});
test('no help passes controls through untouched', () => {
  const controls = { ...idle, turn: 0.3, flap: true };
  assert.equal(new Helper().assist(controls, startFlight(0, 40, 0, 0), flat, 'none'), controls);
});
