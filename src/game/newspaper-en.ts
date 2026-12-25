/** The English edition. Written for English, not translated: same facts, its own jokes. */
import type { TargetKind } from './events.ts';
import type { Frame, FrontPage } from './newspaper.ts';
import { topHit, type Round, type ScoredHit } from './round.ts';

const NOUNS: Record<TargetKind, [one: string, more: string]> = {
  wedding: ['wedding', 'weddings'], statue: ['statue', 'statues'], tram: ['tram', 'trams'],
  car: ['freshly washed car', 'freshly washed cars'], terrace: ['café table', 'café tables'], tourist: ['tourist', 'tourists'],
};
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const grouped = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');
const count = (n: number, [one, more]: readonly [string, string]) => `${WORDS[n] ?? grouped(n)} ${n === 1 ? one : more}`;
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

export const FRAME_EN: Frame = {
  paper: 'The Evening Coo', motto: 'Independent voice of Prague’s ledges and gutters', price: 'Price: one bread roll', city: 'Prague', locale: 'en-GB',
  damage: 'Damage this evening', damageRecord: 'Damage this evening, a new record',
  weather: 'Weather', adTitle: 'Dovecote Car Wash', adText: 'Second wash half price. We know why.',
  credit: 'Picture from the game Holub nad Prahou. Source data © IPR Praha, CC BY 4.0, modified. Map © OpenStreetMap contributors.',
  points: (n) => `${grouped(n)} ${n === 1 ? 'point' : 'points'}`,
};

const HEADLINES: Record<TargetKind, string[]> = {
  wedding: ['Bride says yes. Pigeon says splat', 'Something old, something new, something white from above'],
  statue: ['Statue gets white hat. Nobody ordered one', 'Stood for centuries. Then came a pigeon'],
  tram: ['Tram ran on time. So did the pigeon', 'Fresh coat for city tram. Operator lost for words'],
  car: ['He washed his car. He should not have', 'Car was spotless. Briefly'],
  terrace: ['They ordered beer. The foam came from above', 'Soup of the day had a surprise in it'],
  tourist: ['Tourist wanted a souvenir. Got one', 'Visitor looks up at spires. Regrets it'],
};
const VOICES: Record<TargetKind, string> = {
  wedding: '“They say it’s lucky,” the groom kept repeating, looking for a handkerchief.',
  statue: 'The statue declined to comment. Witnesses say it kept a stony face.',
  tram: '“Next stop, the car wash,” said one passenger.',
  car: '“I had just finished polishing,” said the owner, and stared at the sky for a long time.',
  terrace: 'The waiter offered the guests a parasol. Too late.',
  tourist: '“I thought it was rain,” said the victim, photographing a sleeve.',
};
const SUBJECT: Record<TargetKind, string> = { wedding: 'The wedding', statue: 'The statue', tram: 'The tram', car: 'The car', terrace: 'The café table', tourist: 'The tourist' };
const ORDER: TargetKind[] = ['wedding', 'statue', 'tram', 'car', 'terrace', 'tourist'];

export function writeEnglishPage(round: Round, variant = 0): FrontPage {
  const { hits, drops } = round, top = topHit(hits);
  if (!top) return quietEvening(drops);
  return {
    headline: top.kind === 'statue' && top.name ? `Heritage office in shock: “${top.name}” hit` : HEADLINES[top.kind][variant % HEADLINES[top.kind].length],
    ...story(round, top), caption: caption(top), weather: 'Clear, with scattered showers of pigeon origin.',
  };
}

function caption(top: ScoredHit): string {
  const line = top.kind === 'tram' ? top.name?.match(/\d+/)?.[0] : undefined;
  const what = top.kind === 'statue' && top.name ? `The statue “${top.name}”` : line ? `Tram ${line}` : SUBJECT[top.kind];
  return top.fall >= 10 ? `${what} moments after a hit from ${Math.round(top.fall)} m.` : `${what} moments after the hit.`;
}

function story({ hits, drops, bestCombo, bestDive, score }: Round, top: ScoredHit): Pick<FrontPage, 'lead' | 'paragraphs'> {
  const tally = ORDER.map((kind) => [hits.filter((hit) => hit.kind === kind).length, kind] as const).filter(([n]) => n > 0);
  const paragraphs = [VOICES[top.kind]];
  const names = [...new Set(hits.filter((hit) => hit.kind === 'statue').map((hit) => hit.name).filter((name) => name !== null))];
  if (names.length > 1) {
    const shown = names.slice(0, 4).map((name) => `“${name}”`);
    paragraphs.push(`On the restorers’ list: ${names.length > 4 ? `${shown.join(', ')} and others` : list(shown)}.`);
  }
  const longest = Math.round(Math.max(...hits.map((hit) => hit.fall)));
  if (longest >= 25) paragraphs.push(`The longest hit fell ${longest} metres. Physicists applauded. The victims did not.`);
  if (bestDive > 1) paragraphs.push(`In a single dive the culprit managed ${count(bestDive, ['hit', 'hits'])}.`);
  else if (bestCombo > 2) paragraphs.push(`At one point there were ${bestCombo === 5 ? 'hits without a pause' : `${WORDS[bestCombo]} hits in a row`}. Passers-by ran for the arcades.`);
  const total = FRAME_EN.points(score);
  paragraphs.push(drops >= hits.length
    ? `Witnesses counted ${count(drops, ['drop', 'drops'])} and ${count(hits.length, ['hit', 'hits'])}. They put the damage at ${total}.`
    : `Experts put the damage at ${total}.`);
  return { lead: `Shortly before nine this evening an unknown pigeon hit ${list(tally.map(([n, kind]) => count(n, NOUNS[kind])))}. The culprit flew off.`, paragraphs };
}

function quietEvening(drops: number): FrontPage {
  const weather = 'Clear. Leave the umbrella at home.';
  return drops
    ? {
      headline: 'Pigeon took aim at Prague. Prague stepped aside', weather,
      lead: `Shortly before nine this evening a pigeon made ${count(drops, ['attempt', 'attempts'])}. It hit nothing.`,
      paragraphs: ['“I heard a splat, then silence,” said a passer-by.', 'The cobbles report no damage. Experts advise the pigeon to fly lower and let go sooner.'],
      caption: 'The culprit after a crime that did not happen.',
    }
    : {
      headline: 'Pigeon flies over Prague, does nothing. City amazed', weather,
      lead: 'For three minutes this evening a pigeon circled over the old town. Witnesses say it was only looking at the sights.',
      paragraphs: ['“Never seen a pigeon like it,” said an old-timer.', 'The city is considering a statue. Other pigeons have distanced themselves.'],
      caption: 'The pigeon that held it in.',
    };
}
