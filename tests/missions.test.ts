import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MISSIONS, type MissionId } from '../src/game/career-types.ts';
import type { TargetKind } from '../src/game/events.ts';
import { isMemorial } from '../src/game/memorials.ts';
import { MISSION_LIST, MissionWatch, onCharlesBridge } from '../src/game/missions.ts';
import { COMBO_SECONDS, ROUND_SECONDS, Round } from '../src/game/round.ts';

interface Statue { at: [number, number]; name: string | null }
const read = (name: string) => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), 'utf8'));
const statues: Statue[] = read('map.json').points.statues, quiet: [number, number][] = read('routes.json').quiet;

/** A round with its watch. `hit` returns what was completed. */
const play = (...active: MissionId[]) => {
  const round = new Round(), watch = new MissionWatch(active);
  return {
    round, watch,
    hit(kind: TargetKind, name: string | null = null, x = 0, z = 0, wait = 1) { round.update(wait); return watch.hit(round.hit({ kind, name, x, y: 0, z })!, round); },
    bomb(kind: TargetKind, y: number) { round.drop({ x: 0, y, z: 0 }); round.update(Math.sqrt((2 * y) / 9.81)); return watch.hit(round.hit({ kind, name: null, x: 0, y: 0, z: 0 })!, round); },
    eat(food: string) { round.eat(); return watch.eat(food, round); },
  };
};
const LATE = COMBO_SECONDS + 1;

test('the list has every mission once, in order', () => {
  assert.deepEqual(MISSION_LIST.map((m) => m.id), [...MISSIONS]);
  assert.deepEqual(MISSION_LIST.filter((m) => m.secret).map((m) => m.id), ['decent', 'inventory']);
});
test('no mission leads near a memorial', () => {
  const memorials = [...statues.filter((s) => isMemorial(s.name)).map((s) => s.at), ...quiet];
  assert.ok(memorials.length > 15);
  for (const { id, place } of MISSION_LIST) if (place) for (const [x, z] of memorials) assert.ok(Math.hypot(place[0] - x, place[1] - z) > 30, `${id} by ${x}, ${z}`);
});
test('transfer: two lines in one combo', () => {
  const { hit, watch } = play('transfer');
  assert.deepEqual(hit('tram', 'tramvaj 22'), []); assert.deepEqual(hit('tram', 'tramvaj 22'), []); assert.deepEqual(hit('tourist'), []);
  assert.deepEqual(watch.progress('transfer'), [1, 2]);
  assert.deepEqual(hit('tram', 'tramvaj 9', 0, 0, LATE), []);
  assert.deepEqual(hit('tram', 'tramvaj 22'), ['transfer']); assert.deepEqual(watch.progress('transfer'), [2, 2]);
  assert.deepEqual(hit('tram', 'tramvaj 17'), []);
});
test('soup: three terraces in one combo, others may come between', () => {
  const { hit, round, watch } = play('soup');
  hit('terrace'); hit('terrace'); assert.deepEqual(watch.progress('soup'), [2, 3]);
  round.update(LATE); assert.deepEqual(watch.progress('soup'), [0, 3]);
  assert.deepEqual(hit('terrace'), []); hit('car'); hit('terrace'); assert.deepEqual(hit('terrace'), ['soup']);
});
test('tradition: a trdelník, and the next hit is a tourist', () => {
  const { hit, eat, watch } = play('tradition');
  eat('rohlík'); assert.deepEqual(hit('tourist'), []);
  eat('trdelník'); assert.deepEqual(watch.progress('tradition'), [1, 2]);
  hit('car'); assert.deepEqual(hit('tourist'), []);
  eat('trdelník'); eat('rohlík'); assert.deepEqual(hit('tourist'), ['tradition']);
});
test('the bridge is told by place', () => {
  const on = statues.filter(({ at }) => onCharlesBridge(...at)).map((s) => s.name), names = on.filter((name) => name !== null);
  assert.equal(names.length, 31, names.join(', ')); assert.equal(new Set(names).size, names.length);
  for (const name of ['svatý Ivo', 'svatý Jan Nepomucký', 'svatá Luitgarda', 'svatý Vít', 'Bruncvík']) assert.ok(names.includes(name), name);
  for (const name of ['Karel IV.', 'Bedřich Smetana', 'Tučňáci', 'Josef Dobrovský']) assert.ok(!names.includes(name), name);
});
test('bridge: five different statues on it, in any time', () => {
  const { hit, watch } = play('bridge'), on = statues.filter((s) => s.name && !isMemorial(s.name) && onCharlesBridge(...s.at));
  const at = (s: Statue) => hit('statue', s.name, s.at[0] + 1, s.at[1] - 1, LATE);
  assert.deepEqual(hit('statue', 'Karel IV.', 10.9, 22), []); assert.deepEqual(hit('statue', 'svatý Václav', 45.8, 21), []);
  for (const s of on.slice(0, 4)) { assert.deepEqual(at(s), []); assert.deepEqual(at(s), []); }
  assert.deepEqual(watch.progress('bridge'), [4, 5]);
  assert.deepEqual(at(on[4]), ['bridge']);
});
test('white: a wedding from 40 m', () => {
  const { bomb } = play('white');
  assert.deepEqual(bomb('wedding', 39), []); assert.deepEqual(bomb('tourist', 60), []); assert.deepEqual(bomb('wedding', 41), ['white']);
});
test('kafka: both statues, not one twice', () => {
  const { hit, watch } = play('kafka');
  assert.deepEqual(hit('statue', 'Franz Kafka', 498.5, -402.6), []); assert.deepEqual(hit('statue', 'Franz Kafka', 499.8, -401.5, LATE), []);
  assert.deepEqual(watch.progress('kafka'), [1, 2]);
  assert.deepEqual(hit('statue', 'Franz Kafka', 504.5, 538.7, LATE), ['kafka']);
});
test('hercules: three of the four in the map', () => {
  const four = statues.filter((s) => s.name?.startsWith('Herkul')), { hit } = play('hercules');
  assert.equal(four.length, 4);
  const found = four.map(({ at, name }) => { hit('statue', name, at[0], at[1], LATE); return hit('statue', name, at[0] + 1, at[1]); });
  assert.deepEqual(found, [[], [], [], []]);
  const again = play('hercules');
  assert.deepEqual(four.map(({ at, name }) => again.hit('statue', name, at[0], at[1], LATE)), [[], [], ['hercules'], []]);
});
test('nine: only the last five seconds', () => {
  const { hit } = play('nine');
  assert.deepEqual(hit('car', null, 0, 0, ROUND_SECONDS - 5.5), []); assert.deepEqual(hit('car', null, 0, 0, 0.6), ['nine']);
});
test('decent: a whole round without a dropping', () => {
  const clean = play('decent');
  clean.round.update(100); assert.deepEqual(clean.watch.end(clean.round), []);
  clean.round.update(100); assert.deepEqual(clean.watch.end(clean.round), ['decent']); assert.deepEqual(clean.watch.end(clean.round), []);
  const { round, watch } = play('decent');
  round.waiting = true; round.drop({ x: 0, y: 9, z: 0 }); round.waiting = false; round.update(200);
  assert.deepEqual(watch.end(round), []);
});
test('inventory: five kinds in one combo, a wedding is not one of them', () => {
  const { hit, watch } = play('inventory');
  for (const kind of ['tourist', 'statue', 'wedding', 'car', 'tourist', 'tram'] as const) assert.deepEqual(hit(kind), []);
  assert.deepEqual(watch.progress('inventory'), [4, 5]); assert.deepEqual(hit('terrace'), ['inventory']);
});
test('only the active ones are reported, several at once if need be', () => {
  assert.deepEqual(play().hit('tourist'), []);
  const { hit, round } = play('nine', 'soup');
  round.update(ROUND_SECONDS - 4); hit('terrace', null, 0, 0, 0.1);
  hit('terrace', null, 0, 0, 0.1); assert.deepEqual(hit('terrace', null, 0, 0, 0.1), ['soup']);
});

test('colleagues: past the penguins, then a tourist nearby, but no penguin', () => {
  const start = () => { const round = new Round(), watch = new MissionWatch(['colleagues']); return { round, watch, hit: (kind: TargetKind, name: string | null, x: number, z: number) => { round.drop({ x, y: 30, z }); round.update(2); return watch.hit(round.hit({ kind, name, x, y: 0, z })!, round); } }; };
  const good = start(); assert.deepEqual(good.hit('tourist', null, -340, 244), []);
  good.watch.pass({ who: 'penguins', x: -342, y: 5, z: 244 }, good.round);
  assert.deepEqual(good.hit('tourist', null, 300, 300), [], 'too far away'); assert.deepEqual(good.hit('tourist', null, -320, 260), ['colleagues']);
  const bad = start(); bad.watch.pass({ who: 'penguins', x: -342, y: 5, z: 244 }, bad.round);
  bad.hit('statue', 'Tučňáci', -342, 244); assert.deepEqual(bad.hit('tourist', null, -320, 260), []);
});
test('again: only a car washed since the last hit counts', () => {
  const round = new Round(), watch = new MissionWatch(['again']), hit = (rewashed: boolean) => watch.hit(round.hit({ kind: 'car', name: null, x: 0, y: 0, z: 0, rewashed })!, round);
  assert.deepEqual(hit(false), []); assert.deepEqual(watch.progress('again'), [1, 2]); assert.deepEqual(hit(false), []); assert.deepEqual(hit(true), ['again']);
});
test('stowaway: ten seconds without getting off', () => {
  const round = new Round(), watch = new MissionWatch(['stowaway']), ride = (seconds: number, over = false) => watch.ride({ line: '22', target: 1, seconds, over }, round);
  assert.deepEqual(ride(9), []); assert.deepEqual(ride(9, true), []); assert.equal(watch.progress('stowaway')[0], 0);
  assert.deepEqual(ride(3), []); assert.deepEqual(ride(10), ['stowaway']);
});
test('post: taken, delivered or lost', () => {
  const round = new Round(), watch = new MissionWatch(['post']), letter = (state: 'taken' | 'delivered' | 'lost') => watch.post({ state, seconds: 0, x: 0, y: 0, z: 0 }, round);
  letter('taken'); assert.equal(watch.progress('post')[0], 1);
  assert.deepEqual(letter('lost'), []); assert.equal(watch.progress('post')[0], 0);
  letter('taken'); assert.deepEqual(letter('delivered'), ['post']);
});
test('tour: four people of one group', () => {
  const round = new Round(), watch = new MissionWatch(['tour']), hit = (groupHits?: number) => watch.hit(round.hit({ kind: 'tourist', name: null, x: 0, y: 0, z: 0, groupHits })!, round);
  for (const n of [1, 2, undefined, 3]) assert.deepEqual(hit(n), []);
  assert.deepEqual(hit(4), ['tour']);
});
