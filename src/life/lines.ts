import { texts, type Texts } from '../ui/texts/index.ts';

export type Voice = keyof Texts['life'];
let last = '';
/** A random line in the player's language, never the same one twice in a row. */
export function say(voice: Voice): string {
  const all = texts().life[voice], list = all.filter((line) => line !== last);
  last = list[Math.floor(Math.random() * list.length)] ?? all[0];
  return last;
}
