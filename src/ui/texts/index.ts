import { getOptions } from '../../game/settings.ts';
import { cs } from './cs.ts';
import { en } from './en.ts';

/** Czech is the original; English must have exactly the same shape. */
export type Texts = typeof cs;

export const language = (): 'cs' | 'en' => {
  const { language } = getOptions();
  if (language !== 'auto') return language;
  return /^(cs|sk)/i.test(globalThis.navigator?.language ?? 'cs') ? 'cs' : 'en';
};
/** All words on screen in the player's language. Call it each time, because the language can change. */
export const texts = (): Texts => (language() === 'cs' ? cs : en);
