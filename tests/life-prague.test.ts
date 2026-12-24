/** Checks the placement against the real city data. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planLayout, QUIET_REACH, walkAt } from '../src/life/layout.ts';
import { Footing } from '../src/life/footing.ts';
import { layTrack } from '../src/life/trams.ts';
import { loadTestCity } from './life-city.ts';

const { layout, net, footing, routes, heights, map } = loadTestCity();
const dry = (x: number, z: number) => !footing.water(x, z) || footing.deck(x, z);

test('there are enough targets of every kind', () => {
  assert.ok(layout.cars.length > 500); assert.ok(layout.cars.filter((c) => c.washed && c.owner).length > 50);
  assert.ok(layout.statues.length > 220); assert.ok(layout.tables.length > 200);
  assert.ok(layout.weddings.length > 10); assert.ok(routes.trams.length > 10);
});
test('cars, tables, owners and weddings stand on dry ground outside houses', () => {
  for (const s of [...layout.cars, ...layout.tables, ...layout.weddings, ...layout.cars.flatMap((c) => c.owner ?? [])]) {
    assert.ok(dry(s.x, s.z), `in water: ${s.x}, ${s.z}`);
    assert.ok(!footing.building(s.x, s.z), `in a house: ${s.x}, ${s.z}`);
    assert.ok(Math.abs(s.y - footing.floor(s.x, s.z)) < 0.6, `in the air: ${s.x}, ${s.z}`);
  }
});
test('people start only where they can stand', () => {
  for (const s of net.starts) {
    assert.ok(footing.open(s.x, s.z));
    const at = walkAt(net.walks[s.walk], s.distance);
    assert.ok(Math.hypot(at.x - s.x, at.z - s.z) < 0.01);
  }
});
test('Charles Bridge has room for a crowd, on its deck', () => {
  const bridge = net.starts.filter((s) => net.walks[s.walk].kind === 'bridge' && footing.water(s.x, s.z));
  assert.ok(bridge.length > 40, `${bridge.length} places`);
  for (const s of bridge) assert.ok(footing.floor(s.x, s.z) - heights.ground(s.x, s.z) > 5);
});
test('the bridge statues stand on the bridge and keep their names', () => {
  const nepomuk = layout.statues.find((s) => s.name === 'svatý Jan Nepomucký' && Math.hypot(s.x + 250, s.z + 20) < 8);
  assert.ok(nepomuk && nepomuk.y > 12, `y ${nepomuk?.y}`);
});
test('a statue stands on a pedestal when the city has one', () => {
  const ivo = map.points.statues.find((s) => s.name === 'svatý Ivo')!, pedestal = { x: ivo.at[0], z: ivo.at[1], top: 15.5, turn: 0.2 };
  const statue = planLayout(map, routes, new Footing(heights, map.water), [pedestal]).statues.find((s) => s.name === 'svatý Ivo')!;
  assert.deepEqual([statue.x, statue.z], ivo.at);
  assert.ok(Math.abs(statue.y - 0.25 + 1.5 - pedestal.top) < 0.6, `y ${statue.y}`);
});
test('memorials to victims are not targets', () => {
  assert.ok(routes.quiet.length > 5);
  for (const s of layout.statues) assert.ok(!/obět|popraven|Střelba|Horákov|neznámých|Havla|pomník|památník/i.test(s.name ?? ''), s.name ?? '');
  for (const t of [...layout.tables, ...net.starts]) for (const [x, z] of routes.quiet) assert.ok(Math.hypot(t.x - x, t.z - z) > QUIET_REACH - 5);
});
test('tram tracks are smooth and stay out of the river', () => {
  for (const { line, path } of routes.trams) {
    const { points } = layTrack(line, path, footing);
    points.forEach((p, i) => {
      assert.ok(dry(p.x, p.z), `line ${line} in water: ${p.x}, ${p.z}`);
      if (i) assert.ok(Math.abs(p.y - points[i - 1].y) < 0.5, `line ${line} jumps at ${p.x}, ${p.z}`);
    });
  }
});
