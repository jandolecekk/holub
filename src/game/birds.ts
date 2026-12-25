/** The pigeons of the loft: one strength, one weakness and how to earn each. Pure data. */
import { MISSIONS, type Bird, type BirdId, type Career, type Traits } from './career-types.ts';
import { ORDINARY } from './round.ts';

/** Eaten in one round, for Pan Bochník. */
export const MANY_MEALS = 10;

const bird = (id: BirdId, variant: string, unlock: Bird['unlock'], traits: Partial<Traits> = {}): Bird => ({ id, variant, unlock, traits: { ...ORDINARY, ...traits } });

export const BIRD_LIST: readonly Bird[] = [
  bird('prazak', 'blue-bar', null),
  bird('bochnik', 'fat', 'meals', { maxAmmo: 16, startAmmo: 10, climb: 0.8 }),
  bird('zavodnik', 'slim', 'hercules', { speed: 1.2, turn: 0.8 }),
  // Traits cannot say yet that people notice her late, so for now she is light: she climbs well.
  bird('svatebcanka', 'white', 'white', { climb: 1.2, maxAmmo: 9, startAmmo: 6 }),
  // Nor can they give him a longer landing mark, so for now experience shows in tight turns.
  bird('mostecky', 'dark', 'bridge', { turn: 1.25, speed: 0.85 }),
  bird('stamgast', 'pied', 'soup', { comboSeconds: 7.5, wobble: 0.3 }),
  bird('zlaty', 'red-bar', 'all'),
];

export const birdById = (id: BirdId): Bird => BIRD_LIST.find((bird) => bird.id === id)!;

export function isUnlocked({ unlock }: Bird, career: Career): boolean {
  if (unlock === null) return true;
  if (unlock === 'meals') return career.meals >= MANY_MEALS;
  if (unlock === 'all') return MISSIONS.every((id) => career.done[id]);
  return !!career.done[unlock];
}
