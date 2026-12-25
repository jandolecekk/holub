/** Checks the driving cars and the tram stops against the real city data, with the photographed heights the game uses. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import type { CityMap } from '../src/city/load.ts';
import { HeightField } from '../src/city/height-field.ts';
import { along, Footing } from '../src/life/footing.ts';
import { seeded } from '../src/life/random.ts';
import type { Routes } from '../src/life/routes.ts';
import { planRoads, stopsAlong, Traffic, type Blocked, type DrivingCar } from '../src/life/traffic.ts';

const file = (name: string) => readFileSync(new URL(`../public/data/${name}`, import.meta.url));
const exact = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const json = (name: string) => JSON.parse(file(name).toString());

/** Like loadTestCity, but without placing people and things, which takes seconds. */
function loadGround() {
  const info = json('city.json'), { width, depth } = info, map: CityMap = json('map.json');
  const height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - 184;
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(exact(file('terrain.bin'))), height));
  const mesh = (name: string) => {
    const buffer = exact(file(name)), [vertices, count] = new Uint32Array(buffer, 0, 2), packed = new Uint16Array(buffer, 8 + count * 4, vertices * 3), positions = new Float32Array(vertices * 3);
    for (let i = 0; i < packed.length; i += 3) { positions[i] = (packed[i] / 65535 - 0.5) * width; positions[i + 1] = height(packed[i + 1]); positions[i + 2] = (packed[i + 2] / 65535 - 0.5) * depth; }
    return [positions, new Uint32Array(buffer, 8, count)] as const;
  };
  heights.addBuildings(...mesh('buildings.bin')); heights.addBridges(...mesh('bridges.bin'));
  // Houses as they were modelled. The photographed heights below cannot tell a house from a tree.
  const model = new Footing(heights, map.water), cols = Math.ceil(width), rows = Math.ceil(depth), houses = new Uint8Array(cols * rows);
  for (let i = 0; i < houses.length; i++) if (model.building((i % cols) + 0.5 - width / 2, Math.floor(i / cols) + 0.5 - depth / 2)) houses[i] = 1;
  heights.setPhoto(new Uint16Array(exact(gunzipSync(file('photo/heights.bin.gz')))));
  return { footing: new Footing(heights, map.water), house: (x: number, z: number) => houses[Math.floor(z + depth / 2) * cols + Math.floor(x + width / 2)] === 1 };
}

const routes: Routes = json('routes.json'), { footing, house } = loadGround(), net = planRoads(routes, footing);
const nobody: Blocked = () => null, DT = 1 / 30;
const kilometres = () => { let sum = 0; for (const { start, count, turn } of net.lanes) if (!turn) for (let i = start + 1; i < start + count; i++) sum += Math.hypot(net.x[i] - net.x[i - 1], net.z[i] - net.z[i - 1]); return sum / 1000; };

/** Distance from a spot to the nearest lane, and that lane's side of the street. */
function toLane(x: number, z: number) {
  let best = Infinity;
  for (const { start, count, next } of net.lanes) {
    if (Math.abs(net.x[start] - x) > 400 || Math.abs(net.z[start] - z) > 400) continue;
    for (let i = start; i < start + count; i++) {
      const ax = net.x[i], az = net.z[i];
      if (Math.abs(ax - x) > 4 || Math.abs(az - z) > 4) continue;
      for (const j of i < start + count - 1 ? [i + 1] : next.map((n) => net.lanes[n].start)) {
        const dx = net.x[j] - ax, dz = net.z[j] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
      }
    }
  }
  return best;
}

test('lanes cover the city, stay dry and outside houses', () => {
  assert.ok(routes.roads.length > 500); assert.ok(net.lanes.length > 1000); assert.ok(kilometres() > 25, `${kilometres()} km`);
  let walls = 0;
  for (let i = 0; i < net.x.length; i++) {
    const x = net.x[i], z = net.z[i];
    assert.ok(Number.isFinite(x + net.y[i] + z) && net.limit[i] > 0);
    assert.ok(!footing.water(x, z) || footing.deck(x, z), `in water: ${x}, ${z}`);
    if (house(x, z)) walls++;
  }
  // The modelled houses are coarse: a few narrow passages and corners touch them.
  assert.ok(walls < net.x.length * 0.004, `${walls} of ${net.x.length} points in houses`);
});
test('every lane leads on, without gaps or steps', () => {
  for (const { start, count, next } of net.lanes) {
    assert.ok(next.length > 0);
    for (let i = start; i < start + count; i++) for (const j of i < start + count - 1 ? [i + 1] : next.map((n) => net.lanes[n].start)) {
      const flat = Math.hypot(net.x[i] - net.x[j], net.z[i] - net.z[j]);
      assert.ok(flat < 3, `gap of ${flat} m`);
      assert.ok(Math.abs(net.y[i] - net.y[j]) < 0.9, `step at ${net.x[i]}, ${net.z[i]}`);
    }
  }
});
test('cars drive on the right', () => {
  let right = 0, wrong = 0;
  for (const { start, count, side } of net.lanes) if (side) for (let i = start + 1; i < start + count - 1; i += 3) {
    const x = net.x[i], z = net.z[i], dx = net.x[i + 1] - net.x[i - 1], dz = net.z[i + 1] - net.z[i - 1], length = Math.hypot(dx, dz);
    // The middle of the street is 1.5 m to the left.
    const mx = x + (dz / length) * 1.5, mz = z - (dx / length) * 1.5;
    let near = Infinity;
    for (const { line, oneway } of routes.roads) if (!oneway) for (let k = 1; k < line.length; k++) {
      const [ax, az] = line[k - 1], ux = line[k][0] - ax, uz = line[k][1] - az;
      const t = Math.max(0, Math.min(1, ((mx - ax) * ux + (mz - az) * uz) / (ux * ux + uz * uz || 1)));
      near = Math.min(near, Math.hypot(ax + ux * t - mx, az + uz * t - mz));
    }
    if (near < 0.6) right++; else wrong++;
  }
  assert.ok(right > 1000 && wrong < right * 0.01, `${right} right, ${wrong} wrong`);
});

/** Oncoming lanes of one street are 3 m apart, everyone else keeps more. */
function touching(a: DrivingCar, b: DrivingCar) {
  const dx = a.x - b.x, dz = a.z - b.z, apart = dx * dx + dz * dz;
  return apart < 3.5 ** 2 && (apart < 2.3 ** 2 || Math.cos(a.yaw - b.yaw) > -0.5);
}

test('three minutes of traffic: on the lanes, never through each other', () => {
  const traffic = new Traffic(net, footing, { random: seeded(11) }), player = { x: 100, y: 40, z: -100 };
  let driven = 0, spent = 0;
  const before: { x: number; z: number; y: number }[] = [];
  for (let frame = 0; frame < 180 / DT; frame++) {
    const { cars } = traffic, start = performance.now();
    player.x = 100 + Math.sin(frame / 900) * 200;
    traffic.update(DT, player, nobody);
    spent += performance.now() - start;
    cars.forEach((car, i) => {
      assert.ok(Number.isFinite(car.x + car.y + car.z + car.yaw + car.pitch + car.speed + car.rolled));
      const old = before[i], moved = old ? Math.hypot(car.x - old.x, car.z - old.z) : Infinity;
      if (moved > 1) assert.ok(Math.hypot(car.x - player.x, car.z - player.z) >= 110, 'appeared close to the player');
      else { driven += moved; assert.ok(Math.abs(car.y - old.y) < 0.12, `jumped ${car.y - old.y} m`); }
      before[i] = { x: car.x, y: car.y, z: car.z };
      for (let j = 0; j < i; j++) if (touching(car, cars[j])) assert.fail(`too close at ${car.x}, ${car.z}`);
    });
    if (frame % 90 === 0) for (const car of cars) { const off = toLane(car.x, car.z); assert.ok(off < 0.6, `${off} m off the lane at ${car.x}, ${car.z}`); }
  }
  assert.equal(traffic.cars.length, 34);
  assert.ok(driven / 34 / 180 > 2.5, `only ${driven / 34 / 180} m/s on average`);
  assert.ok(spent / (180 / DT) < 0.5, `${spent / (180 / DT)} ms per update`);
});

test('a car stops for a person, honks once and goes on', () => {
  const traffic = new Traffic(net, footing, { random: seeded(4) }), player = { x: 0, y: 30, z: 0 };
  let person: { x: number; z: number } | null = null, car: DrivingCar | null = null;
  const blocked: Blocked = (x, z, radius) => (person && Math.hypot(x - person.x, z - person.z) < radius ? 'person' : null);
  for (let frame = 0; frame < 60 / DT && !car; frame++) {
    traffic.update(DT, player, blocked);
    // Someone steps on the lane 20 m ahead of a car on a long street.
    for (const c of traffic.cars) for (const { start, count, turn } of net.lanes) if (!car && !turn && c.speed > 5) for (let i = start; i < start + count - 14; i++) {
      if (Math.hypot(net.x[i] - c.x, net.z[i] - c.z) > 1 || Math.cos(Math.atan2(net.x[i + 1] - net.x[i], net.z[i] - net.z[i + 1]) - c.yaw) < 0.9) continue;
      person = { x: net.x[i + 10], z: net.z[i + 10] }; car = c;
      break;
    }
  }
  assert.ok(car && person);
  const { x, z } = person;
  Object.assign(player, { x, z }); // close by, so the car is not taken away
  let honks = 0, closest = Infinity;
  for (let t = 0; t < 15; t += DT) { traffic.update(DT, player, blocked); if (car.honk) honks++; closest = Math.min(closest, Math.hypot(car.x - x, car.z - z)); }
  assert.ok(car.speed < 0.05 && car.waited > 5 && car.braking, `speed ${car.speed}, waited ${car.waited}`);
  assert.ok(closest > 3.5 && closest < 8, `stopped ${closest} m away`);
  assert.equal(honks, 1);
  const rolled = car.rolled;
  traffic.update(0, player, blocked);
  assert.equal(car.rolled, rolled); assert.equal(car.honk, false);
  person = null;
  for (let t = 0; t < 5; t += DT) traffic.update(DT, player, blocked);
  assert.ok(car.rolled > rolled + 8 && car.waited === 0, `rolled ${car.rolled - rolled} m`);
});
test('slow frames do no harm', () => {
  const traffic = new Traffic(net, footing, { random: seeded(8) }), player = { x: -400, y: 30, z: 0 };
  for (let frame = 0; frame < 900; frame++) {
    traffic.update(0.1, player, nobody);
    traffic.cars.forEach((a, i) => { for (let j = 0; j < i; j++) if (touching(a, traffic.cars[j])) assert.fail(`too close at ${a.x}, ${a.z}`); });
  }
});

test('most trams have stops on their way', () => {
  let served = 0;
  for (const { path } of routes.trams) {
    const points: { x: number; z: number }[] = [];
    let due = 0;
    along(path, 0.25, (x, z, d) => { if (d >= due) { points.push({ x, z }); due += 2; } });
    const stops = stopsAlong(points, 2, routes.stops);
    stops.forEach((stop, i) => { assert.ok(stop.at >= 0 && stop.at <= points.length * 2); if (i) assert.ok(stop.at - stops[i - 1].at >= 30); });
    if (stops.length >= 2) served++;
  }
  assert.ok(served > routes.trams.length / 2, `${served} of ${routes.trams.length}`);
});
