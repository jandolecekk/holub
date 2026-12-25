/** What people shout. Friendly, about pigeons and laundry, never about who someone is. */
export const LINES = {
  tourist: ['Fuj! Bylo to teplé!', 'To má být déšť?!', 'Moje nová čepice!', 'Hele, ty tam nahoře!', 'Zrovna jsem byl u kadeřníka!', 'To v průvodci nebylo!', 'Já ti dám, holube!', 'A dneska jsem si myla hlavu!', 'Co to… ale ne!', 'Tohle dám do recenze!', 'Haló! Letový řád prosím!', 'Prý to nosí štěstí. Prý.'],
  witness: ['Ten má mušku!', 'Máš to natočené?', 'Všichni pod deštník!', 'Pozor, nálet!', 'Jeho se neptej, já nic neviděl.', 'To bude na internetu!', 'Pršet nemělo!', 'Radši půjdeme dovnitř.'],
  miss: ['Vedle!', 'Těsně!', 'Uf. To bylo o fous.', 'Chachá, nic!'],
  owner: ['Zrovna jsem ho umyl!', 'Ne! Ten vosk zasychal!', 'Dvě hodiny práce!', 'Holube, to si vypiješ!'],
  car: ['VÍÚ VÍÚ VÍÚ', 'TÚT TÚT TÚT', 'Pozor, vozidlo je… znečištěné.'],
  tram: ['Cink, cink!', 'Příští zastávka: myčka.', 'Stěrače! Kde jsou stěrače?', 'Prosíme, nekrmte holuby.'],
  terrace: ['Pane vrchní, to jsem si neobjednal!', 'Tohle nebylo v menu!', 'Já chtěl bez smetany!', 'Zaplatíme!', 'Polévka je najednou bílá.', 'Ještěže máme slunečník.'],
  wedding: ['Prý to nosí štěstí!', 'Ty šaty byly půjčené!', 'Beru si tě… i s holubem.', 'Fotografe, tohle vynech!', 'To je od tety?', 'Hlavně že je bílé!'],
  statue: ['(důstojně mlčí)', '(ani nemrkne)', '(stojí dál)', '(dělá, že nic)', '…', '(už zažilo horší)'],
  penguins: ['(žlutě mlčí)', '(taky pták, ale slušný)'],
} as const;

export type Voice = keyof typeof LINES;
let last = '';
/** A random line, never the same one twice in a row. */
export function say(voice: Voice): string {
  const list = LINES[voice].filter((line) => line !== last);
  last = list[Math.floor(Math.random() * list.length)] ?? LINES[voice][0];
  return last;
}
