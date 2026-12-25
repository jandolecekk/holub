/** Memorials that the map does not name as such: none of them may become a target. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMemorial, MEMORIALS } from '../src/game/memorials.ts';
import { MISSION_LIST } from '../src/game/missions.ts';
import { Round } from '../src/game/round.ts';
import { isQuiet, QUIET_REACH } from '../src/life/layout.ts';
import { Statues } from '../src/life/statues.ts';
import { loadTestCity } from './life-city.ts';

const { layout, map, net, heights } = loadTestCity(), zones = new Statues(layout.statues, heights).zones;

for (const { at: [x, z], name, why, reach = QUIET_REACH } of MEMORIALS) test(`left alone: ${why}`, () => {
  const away = (p: { x: number; z: number }) => Math.hypot(p.x - x, p.z - z);
  assert.ok(map.points.statues.some((s) => s.name === name && s.at[0] === x && s.at[1] === z), 'the map has it somewhere else now: correct the list');
  assert.ok(isMemorial(null, x, z));
  assert.ok(!layout.statues.some((s) => s.at[0] === x && s.at[1] === z), 'it is a target');
  // What the pigeon can hit is moved to the nearest tall thing, so look at that as well.
  assert.ok(zones.every((s) => away(s) > s.radius), 'something to hit reaches over it');
  assert.ok(isQuiet([], x, z)); assert.ok(isQuiet([], x + reach - 0.5, z)); assert.ok(!isQuiet([], x + reach + 0.5, z));
  for (const p of [...layout.tables, ...net.starts]) assert.ok(away(p) > reach - 5, `people at ${p.x}, ${p.z}`);
  for (const { id, place } of MISSION_LIST) if (place) assert.ok(away({ x: place[0], z: place[1] }) > 30, id);
  // Even if something did report a hit, it brings no points and no headline.
  const round = new Round();
  assert.equal(round.hit({ kind: 'statue', name, x, y: 0, z }), null); assert.equal(round.score, 0); assert.equal(round.hits.length, 0);
});
test('a name on the list counts anywhere', () => {
  for (const { name } of MEMORIALS) if (name) assert.ok(isMemorial(name));
});
test('Charles Bridge above the stone for the firefighters keeps its statues', () => {
  const [x, z] = [-403.5, -45.6], saint = layout.statues.find((s) => s.at[0] === x && s.at[1] === z);
  assert.equal(saint?.name, 'svatý Vojtěch'); assert.ok(!isMemorial(saint.name, x, z)); assert.ok(!isQuiet([], x, z));
  assert.ok(!isMemorial(null));
});
