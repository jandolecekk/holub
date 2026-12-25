/** The prepared data of Brno. The game does not load it yet, so these tests are what watches over it. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import brno from '../scripts/cities/brno.mjs';

type Point = [number, number];
interface Statue { at: Point; name: string | null; osm: string; why?: string }
const DATA = new URL('../public/data/brno/', import.meta.url), json = (name: string) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const city = json('city.json'), map = json('map.json'), routes = json('routes.json'), memorials: { osm: string | null; at: Point; reach: number; why: string }[] = json('memorials.json');
const statues: Statue[] = map.points.statues, spared: Statue[] = map.points.spared, away = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('all of it stays small', () => {
  const sizes = readdirSync(DATA).map((name) => statSync(new URL(name, DATA)).size);
  assert.ok(Math.max(...sizes) < 5e6); assert.ok(sizes.reduce((a, b) => a + b, 0) < 25e6);
});
test('houses and ground are where the description says', () => {
  assert.equal(city.name, 'Brno'); assert.equal(city.datum, 200); assert.equal(city.photo, null);
  assert.ok(city.meshes.buildings.features > 900, `${city.meshes.buildings.features} houses`);
  assert.equal(statSync(new URL(city.terrain.file, DATA)).size, city.terrain.nx * city.terrain.nz * 2);
  const packed = readFileSync(new URL('buildings.bin', DATA));
  assert.equal(packed.readUInt32LE(0), city.meshes.buildings.vertices); assert.equal(packed.length, 8 + packed.readUInt32LE(4) * 4 + packed.readUInt32LE(0) * 10);
});
test('only statues on the list are targets, and none of them is a saint, modern or a memorial', () => {
  assert.deepEqual(statues.map((s) => s.osm).sort(), Object.keys(brno.statues.targets).sort());
  for (const name of ['Morový sloup', 'Nejsvětější Trojice', 'Brněnský orloj', 'Odvaha', 'Wolfgang Amadeus Mozart', 'Pocta T. A. Edisonovi', 'Spravedlnost']) assert.ok(spared.some((s) => s.name === name && s.why !== 'unclear'), name);
  for (const s of statues) assert.ok(!spared.some((other) => other.osm === s.osm));
});
test('every memorial of the list is in the data, with room around it', () => {
  for (const { osm, reach } of brno.memorials.places as { osm?: string; reach: number }[]) if (osm) assert.equal(memorials.find((m) => m.osm === osm)?.reach, reach, osm);
  assert.ok(memorials.length >= brno.memorials.places.length + 40, 'the stones in the pavement are missing');
  for (const m of memorials) { assert.ok(m.why && m.reach >= 5); assert.ok(!('name' in m), 'names of victims do not belong here'); for (const s of statues) assert.ok(away(m.at, s.at) > m.reach, `${s.name} by ${m.osm}: ${m.why}`); }
});
test('the wide ones are quiet places of the streets as well', () => {
  const inside = ([x, z]: Point) => Math.abs(x) < city.width / 2 - 30 && Math.abs(z) < city.depth / 2 - 30;
  for (const m of memorials) if (m.reach >= 14 && inside(m.at)) assert.ok(routes.quiet.some((q: Point) => away(q, m.at) < 0.2), m.why);
});
test('streets, trams, trees and lamps are there', () => {
  assert.ok(new Set(routes.trams.map((t: { line: string }) => t.line)).size >= 9); assert.ok(routes.stops.some((s: { name: string }) => s.name === 'Náměstí Svobody'));
  assert.ok(routes.walks.length > 800 && routes.roads.length > 200 && map.points.trees.length > 1500);
  for (const kind of ['post', 'wire', 'wall', 'lantern']) assert.ok(map.points.lamps.some((l: { kind: string }) => l.kind === kind), kind);
});
