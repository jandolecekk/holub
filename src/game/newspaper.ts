/** Writes the front page from what really happened in the round. Pure text, no drawing. */
import { capital, list, number, plural, points } from './czech.ts';
import type { TargetKind } from './events.ts';
import { topHit, type Round, type ScoredHit } from './round.ts';

/** Everything on the page that stays the same every evening. */
export interface Frame {
  paper: string; motto: string; price: string; city: string; locale: string;
  damage: string; damageRecord: string; weather: string; adTitle: string; adText: string; credit: string;
  points(n: number): string;
}
export const FRAME: Frame = {
  paper: 'Večerní vrkot', motto: 'Nezávislý list pražských říms a okapů', price: 'Cena: jeden rohlík', city: 'Praha', locale: 'cs-CZ',
  damage: 'Škoda dnes večer', damageRecord: 'Škoda dnes večer, nový rekord',
  weather: 'Počasí', adTitle: 'Myčka U Holubníku', adText: 'Druhé mytí auta za polovinu. Víme proč.',
  credit: 'Snímek ze hry Holub nad Prahou. Datový podklad © IPR Praha, CC BY 4.0, upraveno. Mapa © přispěvatelé OpenStreetMap.',
  points,
};

export interface FrontPage { headline: string; lead: string; paragraphs: string[]; caption: string; weather: string }

type Gender = 'm' | 'f' | 'n';
/** What was hit, as the object of "zasáhl": one, two to four, five and more. */
const TARGETS: Record<TargetKind, { gender: Gender; forms: [string, string, string] }> = {
  wedding: { gender: 'f', forms: ['svatbu', 'svatby', 'svateb'] },
  statue: { gender: 'f', forms: ['sochu', 'sochy', 'soch'] },
  tram: { gender: 'f', forms: ['tramvaj', 'tramvaje', 'tramvají'] },
  car: { gender: 'n', forms: ['čerstvě umyté auto', 'čerstvě umytá auta', 'čerstvě umytých aut'] },
  terrace: { gender: 'f', forms: ['zahrádku', 'zahrádky', 'zahrádek'] },
  tourist: { gender: 'm', forms: ['turistu', 'turisty', 'turistů'] },
};
const WORDS = ['', '', '', 'tři', 'čtyři', 'pět', 'šest', 'sedm', 'osm', 'devět', 'deset'];

function counted(n: number, kind: TargetKind): string {
  const { gender, forms } = TARGETS[kind];
  const word = n === 1 ? { m: 'jednoho', f: 'jednu', n: 'jedno' }[gender] : n === 2 ? (gender === 'm' ? 'dva' : 'dvě') : WORDS[n] ?? number(n);
  return `${word} ${plural(n, forms)}`;
}

const HEADLINES: Record<TargetKind, string[]> = {
  wedding: ['Nevěsta řekla ano. Holub řekl plác', 'Štěstí přišlo shora a rovnou na závoj'],
  statue: ['Socha dostala bílou čepici. Nikdo ji neobjednal', 'Stála tu věky. Pak přiletěl holub'],
  tram: ['Tramvaj jela načas. Holub taky', 'Tramvaj má nový nátěr. Dopravní podnik mlčí'],
  car: ['Umyl si auto. Neměl to dělat', 'Auto bylo čisté. Dlouho mu to nevydrželo'],
  terrace: ['Objednali si pivo. Pěna přišla shora', 'Polévka dne měla nečekanou přísadu'],
  tourist: ['Turista chtěl suvenýr z Prahy. Dostal ho', 'Turista vzhlédl k věžím. Byla to chyba'],
};

const VOICES: Record<TargetKind, string> = {
  wedding: '„Prý to nosí štěstí,“ opakoval ženich a hledal kapesník.',
  statue: 'Socha se k útoku odmítla vyjádřit. Podle svědků zachovala kamennou tvář.',
  tram: '„Příští zastávka myčka,“ prohlásil jeden z cestujících.',
  car: '„Zrovna jsem ho doleštil,“ řekl majitel a dlouho se díval k nebi.',
  terrace: 'Číšník nabídl hostům slunečník. Pozdě.',
  tourist: '„Myslel jsem, že prší,“ řekl zasažený a fotil si rukáv.',
};

const CAPTIONS: Record<TargetKind, string> = {
  wedding: 'Svatba krátce po zásahu', statue: 'Socha krátce po zásahu', tram: 'Tramvaj krátce po zásahu',
  car: 'Auto krátce po zásahu', terrace: 'Zahrádka krátce po zásahu', tourist: 'Turista krátce po zásahu',
};

const ORDER: TargetKind[] = ['wedding', 'statue', 'tram', 'car', 'terrace', 'tourist'];

export function writeFrontPage(round: Round, variant = 0): FrontPage {
  const { hits, drops } = round, top = topHit(hits);
  return {
    headline: headline(top, drops, variant),
    ...(top ? { ...story(round, top), caption: caption(top) } : quietEvening(drops)),
    weather: top ? 'Jasno, místy přeháňky holubího původu.' : 'Jasno. Deštník nechte doma.',
  };
}

function headline(top: ScoredHit | null, drops: number, variant: number): string {
  if (!top) return drops ? 'Holub mířil na Prahu. Praha uhnula' : 'Holub letěl nad Prahou a nic. Město je v úžasu';
  if (top.kind === 'statue' && top.name) return `Památkáři v šoku. Zasažena socha „${top.name}“`;
  return HEADLINES[top.kind][variant % HEADLINES[top.kind].length];
}

function caption(top: ScoredHit): string {
  // Trams come with their line, such as "tramvaj 22". Cars have only a description.
  const what = top.name && top.kind === 'statue' ? `Socha „${top.name}“ krátce po zásahu`
    : top.name && top.kind === 'tram' ? `${capital(top.name)} krátce po zásahu` : CAPTIONS[top.kind];
  return top.fall >= 10 ? `${what} z výšky ${Math.round(top.fall)} m.` : `${what}.`;
}

function story(round: Round, top: ScoredHit): Pick<FrontPage, 'lead' | 'paragraphs'> {
  const { hits, drops, bestCombo, bestDive, score } = round;
  const tally = ORDER.map((kind) => [hits.filter((hit) => hit.kind === kind).length, kind] as const).filter(([n]) => n > 0);
  const paragraphs = [VOICES[top.kind]];

  const names = [...new Set(hits.filter((hit) => hit.kind === 'statue').map((hit) => hit.name).filter((name) => name !== null))];
  if (names.length > 1) {
    const shown = names.slice(0, 4).map((name) => `„${name}“`), rest = names.length - shown.length;
    paragraphs.push(`Restaurátoři mají na seznamu tyto sochy: ${rest ? `${shown.join(', ')} a další` : list(shown)}.`);
  }
  const longest = Math.round(Math.max(...hits.map((hit) => hit.fall)));
  if (longest >= 25) paragraphs.push(`Nejdelší zásah padal ${longest} ${plural(longest, ['metr', 'metry', 'metrů'])}. Fyzikové tleskali, zasažení méně.`);
  if (bestDive > 1) paragraphs.push(`Při jediném střemhlavém náletu stihl pachatel ${bestDive} ${plural(bestDive, ['zásah', 'zásahy', 'zásahů'])}.`);
  else if (bestCombo > 2) paragraphs.push(`V jednu chvíli následovaly ${bestCombo === 5 ? 'zásahy bez přestávky' : `${WORDS[bestCombo]} zásahy těsně po sobě`}. Kolemjdoucí hledali podloubí.`);
  if (drops >= hits.length) {
    paragraphs.push(`Svědci napočítali ${drops} ${plural(drops, ['shoz', 'shozy', 'shozů'])} a ${hits.length} ${plural(hits.length, ['zásah', 'zásahy', 'zásahů'])}. Škodu odhadují na ${points(score)}.`);
  } else paragraphs.push(`Škodu odborníci odhadují na ${points(score)}.`);
  return { lead: `Neznámý holub dnes před devátou večer zasáhl ${list(tally.map(([n, kind]) => counted(n, kind)))}. Pachatel uletěl.`, paragraphs };
}

function quietEvening(drops: number): Pick<FrontPage, 'lead' | 'paragraphs' | 'caption'> {
  return drops
    ? {
      lead: `Holub se dnes před devátou večer pokusil o ${drops} ${plural(drops, ['zásah', 'zásahy', 'zásahů'])}. Netrefil nic.`,
      paragraphs: ['„Slyšel jsem jen plác a pak ticho,“ popsal kolemjdoucí.', 'Dlažba škodu nehlásí. Odborníci holubovi radí letět níž a pouštět dřív.'],
      caption: 'Pachatel po činu, ke kterému nedošlo.',
    }
    : {
      lead: 'Tři minuty kroužil dnes večer nad centrem holub. Podle svědků si jen prohlížel památky.',
      paragraphs: ['„Takového holuba jsem ještě neviděl,“ řekl pamětník.', 'Město zvažuje, že mu postaví sochu. Ostatní holubi se od něj distancují.'],
      caption: 'Holub, který se udržel.',
    };
}
