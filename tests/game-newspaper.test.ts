import assert from 'node:assert/strict';
import { test } from 'node:test';
import { list, number, points } from '../src/game/czech.ts';
import type { TargetKind } from '../src/game/events.ts';
import { writeFrontPage } from '../src/game/newspaper.ts';
import { writeEnglishPage } from '../src/game/newspaper-en.ts';
import { Round } from '../src/game/round.ts';

const play = (...hits: [TargetKind, string?][]) => {
  const round = new Round();
  for (const [kind, name = null] of hits) { round.drop({ x: 0, y: 30, z: 0 }); round.update(2.5); round.hit({ kind, name, x: 0, y: 0, z: 0 }); }
  return round;
};
const all = (round: Round) => Object.values(writeFrontPage(round)).flat().join(' ');

test('counts hits in correct Czech', () => {
  assert.match(all(play(['tourist'])), /zasáhl jednoho turistu\. /);
  assert.match(all(play(['tourist'], ['tourist'], ['car'], ['car'])), /zasáhl dvě čerstvě umytá auta a dva turisty\./);
  assert.match(all(play(['statue'], ['tram'], ...Array<[TargetKind]>(5).fill(['tourist']))), /zasáhl jednu sochu, jednu tramvaj a pět turistů\./);
});
test('leads with the most valuable hit and names the statue', () => {
  assert.match(writeFrontPage(play(['tourist'], ['statue', 'Bruncvík'])).headline, /„Bruncvík“/);
  assert.match(writeFrontPage(play(['wedding'])).headline, /Nevěsta/);
});
test('names only what was hit', () => {
  const text = all(play(['car']));
  assert.doesNotMatch(text, /turist|soch|svatb|tramvaj|zahrádk/i);
});
test('names of trams and cars are not statues', () => {
  const tram = writeFrontPage(play(['tram', 'tramvaj 22']));
  assert.match(tram.caption, /^Tramvaj 22 krátce/); assert.doesNotMatch(tram.headline, /soch/i);
  assert.doesNotMatch(all(play(['car', 'čerstvě umyté auto'], ['tram', 'tramvaj 9'])), /soch/i);
});
test('has a story for a round without hits', () => {
  assert.match(writeFrontPage(new Round()).headline, /a nic/);
  const missed = new Round(); missed.drop({ x: 0, y: 30, z: 0 });
  assert.match(all(missed), /pokusil o 1 zásah\. Netrefil nic\./);
});
test('formats numbers and lists', () => {
  assert.equal(number(1234567), '1\u00a0234\u00a0567'); assert.equal(points(3), '3\u00a0body');
  assert.equal(list(['a', 'b', 'c']), 'a, b a c'); assert.equal(list(['a']), 'a');
});

test('the English edition tells the same facts', () => {
  const text = (round: Round) => Object.values(writeEnglishPage(round)).flat().join(' ');
  assert.match(text(play(['tourist'], ['tourist'], ['car'])), /hit one freshly washed car and two tourists\./);
  assert.match(writeEnglishPage(play(['statue', 'Bruncvík'])).headline, /“Bruncvík”/);
  assert.match(writeEnglishPage(play(['tram', 'tramvaj 22'])).caption, /^Tram 22 moments after a hit from 30 m\./);
  assert.doesNotMatch(text(play(['car', 'čerstvě umyté auto'])), /[ěščřžýů]|tourist|statue|wedding|tram/i);
  assert.match(text(new Round()), /does nothing/);
});
