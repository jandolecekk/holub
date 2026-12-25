import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mission, MissionId } from '../src/game/career-types.ts';
import { SECRETS_AFTER } from '../src/game/career.ts';
import { rank, RANKS } from '../src/ui/menu/ranks.ts';
import { day, sortAds, today } from '../src/ui/menu/sort.ts';
import { cs } from '../src/ui/texts/cs.ts';
import { en } from '../src/ui/texts/en.ts';

const mission = (id: MissionId, secret = false): Mission => ({ id, secret, place: null, steps: 1 });
const all = [mission('transfer'), mission('soup'), mission('kafka'), mission('nine'), mission('decent', true), mission('inventory', true)];
const ids = (missions: Mission[]) => missions.map((one) => one.id);

test('every rank has a title in both languages', () => {
  assert.equal(cs.titles.names.length, RANKS.length);
  assert.equal(en.titles.names.length, RANKS.length);
  assert.equal(new Set(cs.titles.names).size, RANKS.length);
});
test('a rank starts exactly at its score', () => {
  RANKS.forEach((from, i) => {
    assert.equal(rank(from).index, i);
    if (i) assert.deepEqual(rank(from - 1), { index: i - 1, missing: 1 });
  });
});
test('the top rank has no next one, and nonsense is the lowest', () => {
  assert.deepEqual(rank(1e9), { index: RANKS.length - 1, missing: null });
  for (const score of [-50, NaN, Infinity]) assert.deepEqual(rank(score), { index: 0, missing: RANKS[1] });
});
test('open ads keep the order of the rules and leave out secrets and done ones', () => {
  const { open } = sortAds(all, ['kafka', 'transfer', 'decent', 'soup'], { rounds: 9, done: { soup: '2026-05-01' } });
  assert.deepEqual(ids(open), ['kafka', 'transfer']);
});
test('secrets are mentioned only after enough rounds, and only until they are found', () => {
  assert.deepEqual(sortAds(all, [], { rounds: SECRETS_AFTER - 1, done: {} }).hidden, []);
  assert.deepEqual(ids(sortAds(all, [], { rounds: SECRETS_AFTER, done: { decent: '2026-05-01' } }).hidden), ['inventory']);
  assert.deepEqual(ids(sortAds(all, [], { rounds: 1, done: { decent: '2026-05-01' } }).done), ['decent']);
});
test('the latest done ad comes first', () => {
  assert.deepEqual(ids(sortAds(all, [], { rounds: 3, done: { transfer: '2026-05-01', soup: '2026-06-01' } }).done), ['soup', 'transfer']);
});
test('yesterday does not count as today', () => {
  const daily = { date: '2026-05-01', best: 900, done: ['soup' as const] };
  assert.equal(today({ daily }, { date: '2026-05-01' }).best, 900);
  assert.deepEqual(today({ daily }, { date: '2026-05-02' }), { best: 0, done: [] });
});
test('a day in words is the same day', () => {
  assert.match(day('2026-03-01', 'cs-CZ'), /neděle 1\. března 2026/);
  assert.match(day('2026-03-01', 'en-GB', false), /1 March 2026/);
  assert.equal(day('rubbish', 'en-GB'), 'rubbish');
});
