import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TargetKind } from '../src/game/events.ts';
import { isMemorial } from '../src/game/memorials.ts';
import { AGAIN, BONUS, COMBO_SECONDS, MAX_AMMO, MAX_COMBO, ORDINARY, POINTS, ROUND_SECONDS, Round, topHit } from '../src/game/round.ts';
import { freshCareer } from '../src/game/career.ts';
import type { ArchivedPage } from '../src/game/career-types.ts';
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
test('every new kind raises the multiplier up to its limit', () => {
  const round = new Round();
  const combos = (['tourist', 'car', 'tram', 'terrace', 'statue', 'wedding'] as const).map((kind) => { round.update(1); return hit(round, kind)!.combo; });
  assert.deepEqual(combos, [1, 2, 3, 4, 5, 5]);
  assert.equal(round.bestCombo, MAX_COMBO);
  assert.deepEqual(round.chainKinds, ['tourist', 'car', 'tram', 'terrace', 'statue', 'wedding']);
});
test('a repeated kind keeps the multiplier alive and is paid by it, but does not raise it', () => {
  const round = new Round();
  const scored = (['tourist', 'tourist', 'car', 'tourist', 'car'] as const).map((kind) => { round.update(COMBO_SECONDS - 1); return hit(round, kind)!; });
  assert.deepEqual(scored.map((h) => h.combo), [1, 1, 2, 2, 2]);
  assert.deepEqual(scored.map((h) => h.chain), [1, 2, 3, 4, 5]);
  assert.equal(round.score, 100 + 100 + 300 + 200 + 300);
  assert.deepEqual(round.chainKinds, ['tourist', 'car']);
});
test('the multiplier ends with its time window', () => {
  const round = new Round();
  hit(round, 'car'); round.update(COMBO_SECONDS - 0.1); assert.equal(round.combo, 1);
  assert.equal(hit(round, 'tram')!.combo, 2);
  round.update(COMBO_SECONDS + 0.1); assert.equal(round.combo, 0); assert.deepEqual(round.chainKinds, []);
  const next = hit(round, 'car')!;
  assert.deepEqual([next.combo, next.chain], [1, 1]); assert.deepEqual(round.chainKinds, ['car']);
});
test('the clock can wait while everything else counts', () => {
  const round = new Round(); round.waiting = true;
  round.update(200); assert.equal(round.elapsed, 0); assert.ok(!round.over);
  assert.equal(bomb(round, 'tourist', 60).fall, 60); round.eat();
  assert.deepEqual([round.drops, round.meals, round.hits.length, round.elapsed], [1, 1, 1, 0]);
  round.update(COMBO_SECONDS + 1); assert.equal(round.combo, 0);
  // A dropping let go before the start still knows its height after it.
  round.drop({ ...at, y: 20 }); round.update(1); round.waiting = false; round.update(1.02);
  assert.equal(hit(round, 'car')!.fall, 20); assert.ok(Math.abs(round.elapsed - 1.02) < 1e-9);
});
test('a bird changes stock and combo time', () => {
  const round = new Round({ ...ORDINARY, maxAmmo: 16, startAmmo: 10, comboSeconds: 8 });
  assert.deepEqual([round.ammo, round.maxAmmo], [10, 16]);
  for (let i = 0; i < 5; i++) round.eat();
  assert.equal(round.ammo, 16);
  hit(round, 'car'); round.update(7.9); assert.equal(round.combo, 1); round.update(0.2); assert.equal(round.combo, 0);
  round.boost = 2; assert.equal(hit(round, 'car')!.points, POINTS.car * 2);
  round.comboSeconds *= 2; round.update(15.9); assert.equal(round.combo, 1);
  assert.deepEqual([new Round().ammo, new Round().maxAmmo, new Round().comboSeconds], [8, MAX_AMMO, COMBO_SECONDS]);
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
  assert.equal(JSON.parse(data.get('holub')!).version, 3);
});
test('settings from version 0.1.0 are carried over', () => {
  const { store } = shelf('{"best":4350,"volume":0.35,"muted":true,"quality":"high","learned":["flap","turn"]}');
  const { best, learned, options } = new Memory(store).saved;
  assert.deepEqual([best, learned, options.volume, options.muted, options.quality, options.preset], [4350, ['flap', 'turn'], 0.35, true, 'high', 'classic']);
  assert.deepEqual(new Memory(store).saved.career, freshCareer());
  assert.equal(new Memory(shelf().store).saved.options.quality, 'auto');
});
test('saves of version 2 keep score, lessons and settings and start a career', () => {
  const { options } = new Memory(shelf().store).saved;
  const { saved } = new Memory(shelf(JSON.stringify({ version: 2, best: 900, learned: ['flap'], options: { ...options, volume: 0.1 } })).store);
  assert.deepEqual([saved.best, saved.learned, saved.options.volume], [900, ['flap'], 0.1]);
  assert.deepEqual(saved.career, freshCareer());
});

const paper = (score: number, photo: string | null): ArchivedPage => ({ date: '2026-12-25', score, language: 'cs', record: false, photo, page: { headline: 'h', lead: 'l', paragraphs: ['p'], caption: 'c', weather: 'w' } });
const PHOTO = `data:image/jpeg;base64,${'A'.repeat(1000)}`;
/** A store with little room, as browsers have. */
const tight = (room: number) => {
  const { data, store } = shelf();
  return { data, store: () => ({ ...store(), setItem: (k: string, v: string) => { if (v.length > room) throw new Error('full'); data.set(k, v); } }) };
};
test('the career survives a reload', () => {
  const { store } = shelf(), career = { ...freshCareer(), rounds: 3, done: { soup: '2026-12-25' }, archive: [paper(5, PHOTO)] };
  new Memory(store).save({ career });
  assert.deepEqual(new Memory(store).saved.career, career);
});
test('a full store loses the oldest photos, never the pages', () => {
  const { store } = tight(5000), memory = new Memory(store);
  memory.save({ career: { ...freshCareer(), archive: [5, 4, 3, 2, 1].map((n) => paper(n, PHOTO)) } });
  for (const { career } of [memory.saved, new Memory(store).saved]) {
    assert.deepEqual(career.archive.map((p) => p.score), [5, 4, 3, 2, 1]);
    const kept = career.archive.map((p) => p.photo !== null), n = kept.lastIndexOf(true) + 1;
    assert.ok(n > 0 && n < 5); assert.deepEqual(kept, [0, 1, 2, 3, 4].map((i) => i < n));
  }
});
test('a store that takes nothing leaves the photos in memory', () => {
  const memory = new Memory(tight(0).store);
  memory.save({ career: { ...freshCareer(), archive: [paper(1, PHOTO)] } });
  assert.equal(memory.saved.career.archive[0].photo, PHOTO);
});
test('deleting everything leaves nothing behind', () => {
  const { data, store } = shelf(), memory = new Memory(store);
  memory.record(500); memory.save({ career: { ...freshCareer(), rounds: 9 } }); memory.wipe();
  assert.equal(data.size, 0); assert.deepEqual(memory.saved.career, freshCareer()); assert.equal(memory.saved.best, 0); assert.deepEqual(memory.saved, new Memory(store).saved);
});
test('blocked or damaged storage does not break the game', () => {
  const blocked = new Memory(() => { throw new Error('blocked'); });
  assert.ok(blocked.record(300)); assert.equal(blocked.saved.best, 300); blocked.wipe(); assert.equal(blocked.saved.best, 0);
  for (const raw of ['{', '5', '[]', '{"best":"x","volume":9,"quality":"ultra","learned":3}', '{"version":2,"options":7}', '{"version":3,"career":"x"}']) {
    const { saved } = new Memory(shelf(raw).store);
    assert.equal(saved.best, 0); assert.equal(saved.options.quality, 'auto'); assert.ok(saved.options.volume <= 1); assert.deepEqual(saved.learned, []); assert.deepEqual(saved.career, freshCareer());
  }
});

test('the same person is worth little for a while and carries no combo', () => {
  const round = new Round(), hit = (person: number) => round.hit({ kind: 'tourist', name: null, x: 0, y: 0, z: 0, person })!;
  assert.equal(hit(1).points, POINTS.tourist); round.update(4);
  assert.deepEqual([hit(1).points, hit(1).again], [AGAIN.points, true]); round.update(3);
  assert.equal(round.combo, 0, 'the second hit did not keep the combo alive');
  assert.equal(hit(2).points, POINTS.tourist); round.update(AGAIN.seconds - 1); assert.equal(hit(1).points, POINTS.tourist, 'forgotten by now');
  assert.ok(round.hit({ kind: 'car', name: null, x: 0, y: 0, z: 0, target: 1 })!.points >= POINTS.car); assert.equal(round.hits.length, 6);
});
