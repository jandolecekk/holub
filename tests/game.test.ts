import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TargetKind } from '../src/game/events.ts';
import { isMemorial } from '../src/game/memorials.ts';
import { BONUS, COMBO_SECONDS, MAX_AMMO, MAX_COMBO, POINTS, ROUND_SECONDS, Round, topHit } from '../src/game/round.ts';
import { Memory } from '../src/game/storage.ts';

const at = { x: 0, y: 0, z: 0 };
const hit = (round: Round, kind: TargetKind, name: string | null = null, y = 0) => round.hit({ kind, name, x: 0, y, z: 0 });
/** Drops from a height, waits for the fall and hits. */
const bomb = (round: Round, kind: TargetKind, height: number, pitch = 0) => {
  round.drop({ ...at, y: height });
  round.update(Math.sqrt((2 * height) / 9.81), pitch);
  return hit(round, kind)!;
};

test('each kind has its own points', () => {
  for (const kind of ['tourist', 'terrace', 'car', 'tram', 'statue'] as const) assert.equal(hit(new Round(), kind)!.points, POINTS[kind]);
  assert.equal(hit(new Round(), 'wedding')!.points, POINTS.wedding + BONUS.wedding);
});
test('quick hits raise the multiplier up to its limit', () => {
  const round = new Round();
  const combos = Array.from({ length: 7 }, () => { round.update(1); return hit(round, 'tourist')!.combo; });
  assert.deepEqual(combos, [1, 2, 3, 4, 5, 5, 5]);
  assert.equal(round.bestCombo, MAX_COMBO);
  assert.equal(round.score, 100 * (1 + 2 + 3 + 4 + 5 + 5 + 5));
});
test('the multiplier ends with its time window', () => {
  const round = new Round();
  hit(round, 'car'); round.update(COMBO_SECONDS - 0.1); assert.equal(round.combo, 1);
  assert.equal(hit(round, 'car')!.combo, 2);
  round.update(COMBO_SECONDS + 0.1); assert.equal(round.combo, 0);
  assert.equal(hit(round, 'car')!.combo, 1);
});
test('a named statue pays its bonus once', () => {
  const round = new Round();
  assert.deepEqual(hit(round, 'statue', 'Bruncvík')!.bonuses, ['namedStatue']);
  assert.deepEqual(hit(round, 'statue', 'Bruncvík')!.bonuses, []);
  assert.deepEqual(hit(round, 'statue', 'Karel IV.')!.bonuses, ['namedStatue']);
  assert.deepEqual(hit(round, 'statue')!.bonuses, []);
});
test('a long drop pays, a short one does not', () => {
  assert.deepEqual(bomb(new Round(), 'tourist', 60).bonuses, ['longDrop']);
  const short = bomb(new Round(), 'tourist', 15);
  assert.deepEqual(short.bonuses, []); assert.equal(short.fall, 15);
});
test('a hit is matched to the drop that fits its fall', () => {
  const round = new Round();
  round.drop({ ...at, y: 80 }); round.update(3); round.drop({ ...at, y: 5 }); round.update(1);
  assert.equal(hit(round, 'car')!.fall, 5);
  assert.equal(hit(round, 'car', null, 1)!.fall, 79);
});
test('several hits from one dive pay more each time', () => {
  const round = new Round();
  round.update(0.1, -1);
  for (let i = 0; i < 3; i++) round.drop({ ...at, y: 20 });
  round.update(2, 0);
  assert.deepEqual([hit(round, 'tourist')!, hit(round, 'tourist')!, hit(round, 'tourist')!].map((h) => h.points / h.combo), [100, 200, 300]);
  assert.equal(round.bestDive, 3);
});
test('separate dives do not add up', () => {
  const round = new Round();
  round.update(0.1, -1); bomb(round, 'tourist', 20, 0);
  round.update(0.1, -1); assert.deepEqual(bomb(round, 'tourist', 20, 0).bonuses, []);
});
test('ammunition runs out and food brings it back', () => {
  const round = new Round();
  while (round.canDrop) round.drop(at);
  assert.equal(round.ammo, 0);
  const { drops } = round; round.drop(at); assert.equal(round.drops, drops);
  round.eat(); assert.ok(round.canDrop);
  for (let i = 0; i < 10; i++) round.eat();
  assert.equal(round.ammo, MAX_AMMO);
});
test('nothing counts after three minutes', () => {
  const round = new Round();
  for (let i = 0; i < ROUND_SECONDS * 60 + 60; i++) round.update(1 / 60);
  assert.ok(round.over && !round.canDrop); assert.equal(round.secondsLeft, 0);
  assert.equal(hit(round, 'tram'), null); assert.equal(round.score, 0);
});
test('real memorials never score', () => {
  for (const name of ['Střelba na Filozofické fakultě UK', 'Pomník obětem komunismu', 'Památce neznámých dětí 1939-45', 'JUDr. Milada Horáková', 'Srdce pro Václava Havla', 'Vražda zajatců v Jelením příkopu 7 - 8. 5. 1945', 'Památník 27 pánů popravených po bitvě na Bílé Hoře', 'Jan Hus', 'Pomník mistra Jana Husa', 'Pieta', 'svatý Kříž s Kalvárií', 'Rabbi Löw']) {
    assert.ok(isMemorial(name), name);
    const round = new Round(); assert.equal(hit(round, 'statue', name), null); assert.equal(round.hits.length, 0);
  }
  for (const name of ['Bruncvík', 'Karel IV.', 'svatý Václav', 'Tučňáci', 'Bakchus', null]) assert.ok(!isMemorial(name));
});
test('the top hit is the one worth most', () => {
  const round = new Round();
  assert.equal(topHit(round.hits), null);
  hit(round, 'wedding'); round.update(10); hit(round, 'tourist');
  assert.equal(topHit(round.hits)!.kind, 'wedding');
});

const shelf = (raw?: string) => {
  const data = new Map<string, string>(raw === undefined ? [] : [['holub', raw]]);
  return { data, store: () => ({ getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } }) };
};
test('best score and settings survive a reload', () => {
  const { data, store } = shelf(), memory = new Memory(store);
  assert.ok(memory.record(500)); assert.ok(!memory.record(400));
  memory.save({ options: { ...memory.saved.options, volume: 0.2, quality: 'low' } });
  const again = new Memory(store).saved;
  assert.deepEqual([again.best, again.options.volume, again.options.quality], [500, 0.2, 'low']);
  assert.equal(JSON.parse(data.get('holub')!).version, 2);
});
test('settings from version 0.1.0 are carried over', () => {
  const { store } = shelf('{"best":4350,"volume":0.35,"muted":true,"quality":"high","learned":["flap","turn"]}');
  const { best, learned, options } = new Memory(store).saved;
  assert.deepEqual([best, learned, options.volume, options.muted, options.quality, options.preset], [4350, ['flap', 'turn'], 0.35, true, 'high', 'classic']);
  assert.equal(new Memory(shelf().store).saved.options.quality, 'auto');
});
test('deleting everything leaves nothing behind', () => {
  const { data, store } = shelf(), memory = new Memory(store);
  memory.record(500); memory.wipe();
  assert.equal(data.size, 0); assert.equal(memory.saved.best, 0); assert.deepEqual(memory.saved, new Memory(store).saved);
});
test('blocked or damaged storage does not break the game', () => {
  const blocked = new Memory(() => { throw new Error('blocked'); });
  assert.ok(blocked.record(300)); assert.equal(blocked.saved.best, 300); blocked.wipe(); assert.equal(blocked.saved.best, 0);
  for (const raw of ['{', '5', '[]', '{"best":"x","volume":9,"quality":"ultra","learned":3}', '{"version":2,"options":7}']) {
    const { saved } = new Memory(shelf(raw).store);
    assert.equal(saved.best, 0); assert.equal(saved.options.quality, 'auto'); assert.ok(saved.options.volume <= 1); assert.deepEqual(saved.learned, []);
  }
});
