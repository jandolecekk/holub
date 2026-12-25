import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BIRDS, type Challenge } from '../src/game/career-types.ts';
import { decodeChallenge, EASY, editionFor, encodeChallenge, pragueDate } from '../src/game/daily.ts';
import { MISSION_LIST } from '../src/game/missions.ts';

const DAY = 86_400_000, days = Array.from({ length: 730 }, (_, i) => pragueDate(new Date(Date.parse('2026-12-25T12:00:00Z') + i * DAY)));

test('the day changes at midnight in Prague, winter and summer', () => {
  assert.equal(pragueDate(new Date('2026-12-25T22:59:59Z')), '2026-12-25'); assert.equal(pragueDate(new Date('2026-12-25T23:00:00Z')), '2026-12-26');
  assert.equal(pragueDate(new Date('2027-07-01T21:59:59Z')), '2027-07-01'); assert.equal(pragueDate(new Date('2027-07-01T22:00:00Z')), '2027-07-02');
  assert.equal(pragueDate(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
});
test('one date is one edition, numbered by days', () => {
  assert.deepEqual(editionFor('2027-03-05'), editionFor('2027-03-05'));
  assert.deepEqual(days.map((date) => editionFor(date).number), days.map((_, i) => i + 1));
  // Already printed. A change here changes a paper people have played.
  assert.deepEqual(editionFor('2026-12-25'), { date: '2026-12-25', number: 1, missions: ['nine', 'transfer', 'soup'], bird: 'svatebcanka', surprise: 'goldenHour' });
  assert.equal(editionFor('2020-01-01').number, 1); assert.equal(editionFor('x').number, 1);
});
test('three different ads, no secret, one of them easy', () => {
  const secret = MISSION_LIST.filter((m) => m.secret).map((m) => m.id);
  for (const { missions, date } of days.map(editionFor)) {
    assert.equal(new Set(missions).size, 3, date);
    assert.ok(!missions.some((id) => secret.includes(id)), date); assert.ok(missions.some((id) => EASY.includes(id)), date);
  }
});
test('over time every bird, surprise and ad gets its day', () => {
  const editions = days.map(editionFor);
  assert.equal(new Set(editions.map((e) => e.bird)).size, BIRDS.length);
  assert.equal(new Set(editions.map((e) => e.surprise)).size, 4);
  assert.equal(new Set(editions.flatMap((e) => e.missions)).size, 13);
});

const boast: Challenge = { missions: ['soup', 'kafka', 'nine'], bird: 'stamgast', score: 4200, kinds: ['tourist', 'tram'] };
test('a challenge survives the link', () => {
  const link = encodeChallenge(boast);
  assert.match(link, /^#v=1&[\w.=&]+$/); assert.ok(link.length < 90); assert.equal(new URL(`https://example.org/holub/${link}`).hash, link);
  assert.deepEqual(decodeChallenge(link), boast); assert.deepEqual(decodeChallenge(link.slice(1)), boast);
  assert.deepEqual(decodeChallenge(`${link}&fbclid=abc`), boast);
  const { kinds: _, ...plain } = boast; assert.deepEqual(decodeChallenge(encodeChallenge(plain)), plain);
  const bare: Challenge = { missions: [], bird: 'prazak', score: 0 }; assert.deepEqual(decodeChallenge(encodeChallenge(bare)), bare);
});
test('the score is clamped both ways', () => {
  assert.equal(decodeChallenge('#v=1&m=soup&b=prazak&s=99999999999999')!.score, 999_999);
  assert.equal(decodeChallenge('#v=1&m=soup&b=prazak&s=-5')!.score, 0);
  assert.match(encodeChallenge({ ...boast, score: Infinity }), /s=999999/); assert.match(encodeChallenge({ ...boast, score: NaN }), /s=0/);
});
test('a wrong link is no challenge and never throws', () => {
  const good = 'm=soup.kafka&b=prazak&s=5';
  assert.ok(decodeChallenge(`#v=1&${good}`));
  for (const hash of ['', '#', '#v=1', '#%', '#v=1&%E0%A4%A', `#v=2&${good}`, `#${good}`, '#v=1&m=soup&b=prazak', '#v=1&m=soup&b=prazak&s=', '#v=1&m=soup&b=prazak&s=1e9',
    '#v=1&b=prazak&s=5', '#v=1&m=soup&s=5', '#v=1&m=soup&b=orel&s=5', '#v=1&m=soup&b=toString&s=5', '#v=1&m=constructor&b=prazak&s=5', '#v=1&m=soup.soup&b=prazak&s=5', '#v=1&m=soup.&b=prazak&s=5',
    '#v=1&m=decent&b=prazak&s=5', '#v=1&m=soup.kafka.nine.white&b=prazak&s=5', `#v=1&${good}&k=pes`, `#v=1&${good}&x=${'a'.repeat(500)}`]) assert.equal(decodeChallenge(hash), null, hash);
  assert.equal(decodeChallenge(undefined as never), null); assert.equal(decodeChallenge({} as never), null);
});
