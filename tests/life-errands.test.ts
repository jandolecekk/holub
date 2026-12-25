import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FEET, setMovingRoofs, startFlight, stepFlight, type Controls, type Flight, type Surroundings } from '../src/pigeon/flight.ts';
import { isMemorial } from '../src/game/memorials.ts';
import { findPenguins, Letter, LETTER_SECONDS, Pass, planLetter, Ride, roofAt, type Roof } from '../src/life/errands.ts';
import { loadTestCity } from './life-city.ts';

const idle: Controls = { turn: 0, climb: 0, flap: false, dive: false };
const flat: Surroundings = { width: 2000, depth: 2000, surface: () => 0 };
const close = (a: number, b: number, by = 0.05) => assert.ok(Math.abs(a - b) < by, `${a} is not close to ${b}`);

test('the pigeon lands on a moving tram, rides along through a bend and takes off again', () => {
  const tram: Roof = { x: 0, y: 0, z: 0, yaw: 0 }, ride = new Ride<Roof>(), f: Flight = { ...startFlight(0, 3.05 + FEET + 0.2, 3, 0), speed: 8 }, news: string[] = [];
  setMovingRoofs((x, z) => roofAt([tram], x, z));
  try {
    const step = (input: Controls) => {
      stepFlight(f, input, flat, 1 / 60);
      tram.yaw += 0.15 / 60; tram.x += Math.sin(tram.yaw) * 8 / 60; tram.z -= Math.cos(tram.yaw) * 8 / 60;
      const change = ride.update(f, [tram], FEET, 1 / 60);
      if (change) news.push(change);
    };
    for (let i = 0; i < 400; i++) step(idle);
    assert.ok(f.perched && ride.on === tram);
    close(f.y, 3.05 + FEET, 0.1);
    assert.ok(Math.hypot(f.x - tram.x, f.z - tram.z) < 7 && Math.hypot(f.x, f.z) > 30, 'went along');
    assert.equal(news[0], 'start'); assert.ok(news.filter((n) => n === 'second').length >= 5);
    for (let i = 0; i < 60; i++) step({ ...idle, flap: true });
    assert.equal(news.at(-1), 'end'); assert.ok(!f.perched && f.y > 4);
  } finally { setMovingRoofs(null); }
});
test('a tram roof does not block whoever flies below it, and is gone without trams', () => {
  setMovingRoofs(() => 3);
  const f = { ...startFlight(0, 1.5, 0, 0), speed: 15 };
  stepFlight(f, { ...idle, flap: true }, flat, 1 / 60);
  assert.ok(f.y < 2 && f.bumps === 0);
  setMovingRoofs(null);
  assert.equal(roofAt([], 0, 0), -Infinity);
});
test('a low flight past the penguins counts once per pass', () => {
  const pass = new Pass({ x: 0, y: 0, z: 0 }), f = startFlight(5, 4, 0, 0);
  assert.equal(pass.update(f), true); assert.equal(pass.update(f), false);
  f.x = 60; assert.equal(pass.update(f), false); f.x = 5; f.y = 30; assert.equal(pass.update(f), false); f.y = 4; assert.equal(pass.update(f), true);
});
test('the letter is taken, delivered in time or lost', () => {
  const letter = new Letter({ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }), f = startFlight(0, 1, 0, 0);
  assert.equal(letter.update(f, 0.1), 'taken');
  f.x = 95; assert.equal(letter.update(f, 5), null); f.perched = true; assert.equal(letter.update(f, 0.1), 'delivered'); close(letter.last, 5.1);
  f.x = 0; assert.equal(letter.update(f, 1), null); assert.equal(letter.update(f, 20), 'taken');
  assert.equal(letter.update(f, 91), 'lost');
});
test('Prague has penguins, a letter and a Castle to bring it to', () => {
  const { map, routes, footing } = loadTestCity(), letter = planLetter({ map }, routes, footing)!;
  assert.ok(findPenguins({ map }, footing)); assert.ok(footing.open(letter.from.x, letter.from.z));
  const way = Math.hypot(letter.from.x - letter.to.x, letter.from.z - letter.to.z);
  assert.ok(letter.to.x < -500 && way > 800 && way / LETTER_SECONDS < 18, `${way} m`);
  for (const { at, name } of map.points.statues) if (isMemorial(name)) for (const p of [letter.from, letter.to]) assert.ok(Math.hypot(at[0] - p.x, at[1] - p.z) > 45, name!);
});
