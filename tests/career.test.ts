import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BIRD_LIST, birdById, isUnlocked } from '../src/game/birds.ts';
import { BIRDS, MISSIONS, type Career, type MissionId } from '../src/game/career-types.ts';
import { ARCHIVE_PAGES, finishRound, freshCareer, listedSecrets, newBirds, openMissions, readCareer, watchedMissions, type RoundResult } from '../src/game/career.ts';
import { editionFor } from '../src/game/daily.ts';
import { ORDINARY } from '../src/game/round.ts';
import { VARIANTS } from '../src/pigeon/variants.ts';

const TODAY = '2026-12-25';
const front = { headline: 'h', lead: 'l', paragraphs: ['p'], caption: 'c', weather: 'w' };
const played = (career: Career, result: Partial<RoundResult> = {}) => finishRound(career, { date: TODAY, mode: 'free', completed: [], meals: 0, score: 0, page: null, ...result });
const having = (...done: MissionId[]): Career => ({ ...freshCareer(), done: Object.fromEntries(done.map((id) => [id, TODAY])) });

test('every bird has a known look and small changes', () => {
  assert.deepEqual(BIRD_LIST.map((b) => b.id), [...BIRDS]);
  for (const { id, variant, traits } of BIRD_LIST) {
    assert.ok(VARIANTS.some((v) => v.id === variant), id);
    assert.ok(traits.startAmmo <= traits.maxAmmo && Number.isInteger(traits.maxAmmo) && Number.isInteger(traits.startAmmo), id);
    for (const key of ['maxAmmo', 'startAmmo', 'comboSeconds', 'climb', 'speed', 'turn'] as const) {
      const share = traits[key] / ORDINARY[key];
      assert.ok(share >= 0.75 && share < 1.34, `${id} ${key} ${share}`);
    }
    assert.ok(traits.wobble >= 0 && traits.wobble <= 0.4, id);
  }
  assert.equal(new Set(BIRD_LIST.map((b) => b.variant)).size, BIRDS.length);
  assert.equal(birdById('bochnik').traits.maxAmmo, 16);
  assert.deepEqual(birdById('zlaty').traits, birdById('prazak').traits);
});
test('birds are earned', () => {
  const free = (career: Career) => BIRD_LIST.filter((b) => isUnlocked(b, career)).map((b) => b.id);
  assert.deepEqual(free(freshCareer()), ['prazak']);
  assert.deepEqual(free({ ...freshCareer(), meals: 9 }), ['prazak']); assert.deepEqual(free({ ...freshCareer(), meals: 10 }), ['prazak', 'bochnik']);
  assert.deepEqual(free(having('soup', 'white', 'bridge', 'post')), ['prazak', 'zavodnik', 'svatebcanka', 'mostecky', 'stamgast']);
  assert.ok(!free(having(...MISSIONS.slice(1))).includes('zlaty')); assert.ok(free(having(...MISSIONS)).includes('zlaty'));
  assert.deepEqual(newBirds(having('soup'), having('soup', 'white')), ['svatebcanka']);
});
test('two of three open the next set', () => {
  assert.deepEqual(openMissions(having()), ['transfer', 'soup', 'tradition']);
  assert.deepEqual(openMissions(having('soup')), ['transfer', 'soup', 'tradition']);
  assert.deepEqual(openMissions(having('soup', 'transfer')), ['bridge', 'white', 'kafka']);
  const third = ['soup', 'transfer', 'kafka', 'bridge'] as const;
  assert.deepEqual(openMissions(having(...third)), ['stowaway', 'tour', 'again']);
  assert.deepEqual(openMissions(having(...third, 'tour', 'again')), ['nine', 'hercules', 'colleagues']);
});
test('skipped ads come back, so everything can be done, and secrets are never offered', () => {
  let career = freshCareer();
  for (let i = 0; i < 13; i++) {
    const open = openMissions(career), next = open.filter((id) => !career.done[id]).at(-1)!;
    assert.ok(open.length && open.length <= 3); assert.ok(!open.includes('decent') && !open.includes('inventory'));
    ({ career } = played(career, { completed: [next] }));
  }
  assert.equal(Object.keys(career.done).length, 13); assert.deepEqual(openMissions(career), []);
  assert.deepEqual(watchedMissions(career), ['decent', 'inventory']);
});
test('secrets are watched from the start and listed after five rounds', () => {
  assert.deepEqual(watchedMissions(having('soup')), ['transfer', 'tradition', 'decent', 'inventory']);
  assert.deepEqual(watchedMissions(having('decent', 'soup'), ['soup', 'nine', 'white']), ['soup', 'nine', 'white', 'inventory']);
  assert.deepEqual(listedSecrets(having('decent')), ['decent']);
  let career = freshCareer(); const appeared: boolean[] = [];
  for (let i = 0; i < 6; i++) { assert.equal(listedSecrets(career).length, i < 5 ? 0 : 2); const gain = played(career); career = gain.career; appeared.push(gain.secrets); }
  assert.deepEqual(appeared, [false, false, false, false, true, false]);
});
test('a round adds up and leaves the old career alone', () => {
  const before = having('transfer'), copy = structuredClone(before);
  const gain = played(before, { completed: ['transfer', 'soup'], meals: 11, date: '2027-01-02' });
  assert.deepEqual(before, copy);
  assert.deepEqual(gain.career.done, { transfer: TODAY, soup: '2027-01-02' }); assert.deepEqual(gain.missions, ['soup']);
  assert.deepEqual(gain.birds, ['bochnik', 'stamgast']); assert.deepEqual(gain.opened, ['bridge', 'white', 'kafka']);
  assert.equal(played(gain.career, { meals: 2 }).career.meals, 11);
});
test('the daily edition keeps the best of its day', () => {
  const [a, b] = editionFor(TODAY).missions, daily = (career: Career, score: number, completed: MissionId[], date = TODAY) => played(career, { mode: 'daily', score, completed, date });
  const first = daily(freshCareer(), 500, [a, 'decent']); assert.ok(first.dailyBest); assert.deepEqual(first.career.daily, { date: TODAY, best: 500, done: [a] });
  const second = daily(first.career, 300, [b]); assert.ok(!second.dailyBest); assert.equal(second.career.daily.best, 500);
  assert.deepEqual(new Set(second.career.daily.done), new Set([a, b]));
  assert.deepEqual(played(second.career, { score: 9000 }).career.daily, second.career.daily);
  assert.deepEqual(daily(second.career, 10, [], '2026-12-26').career.daily, { date: '2026-12-26', best: 10, done: [] });
});
test('the archive keeps the last twelve pages, newest first', () => {
  let career = freshCareer();
  for (let score = 1; score <= 15; score++) ({ career } = played(career, { score, page: { language: 'en', page: front, record: false, photo: null } }));
  assert.equal(career.archive.length, ARCHIVE_PAGES); assert.deepEqual([career.archive[0].score, career.archive[11].score], [15, 4]);
  assert.equal(played(career).career.archive.length, ARCHIVE_PAGES);
});
test('a good career reads back the same', () => {
  const { career } = played({ ...having('soup'), bird: 'stamgast' }, { mode: 'daily', score: 7, meals: 3, page: { language: 'cs', page: front, record: true, photo: 'data:image/jpeg;base64,/9j/4A==' } });
  assert.deepEqual(readCareer(JSON.parse(JSON.stringify(career))), career);
});
test('damaged or foreign data leaves what makes sense', () => {
  for (const raw of [undefined, null, 5, 'x', [], {}, { rounds: -3, done: [], meals: NaN, bird: 'orel', daily: 7, archive: 'x' }, { done: { __proto__: 1, soup: true, nine: 'yesterday' } }]) assert.deepEqual(readCareer(raw), freshCareer());
  const page = { date: TODAY, score: 3, language: 'cs', page: front, record: 1, photo: 'https://example.org/spy.gif' };
  const read = readCareer({ rounds: 4.7, future: 1, done: { soup: TODAY, fly: TODAY }, bird: 'zlaty', daily: { date: TODAY, best: '9', done: ['soup', 'fly', 'soup'] }, archive: [null, page, { ...page, page: { ...front, paragraphs: [1] } }, { ...page, language: 'de' }, ...Array(20).fill(page)] });
  assert.equal(read.rounds, 4); assert.deepEqual(read.done, { soup: TODAY });
  assert.equal(read.bird, 'prazak', 'a locked bird cannot be chosen'); assert.equal(readCareer({ done: { soup: TODAY }, bird: 'stamgast' }).bird, 'stamgast');
  assert.deepEqual(read.daily, { date: TODAY, best: 0, done: ['soup'] });
  assert.equal(read.archive.length, ARCHIVE_PAGES); assert.deepEqual(read.archive[0], { ...page, record: false, photo: null });
});
