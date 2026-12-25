import type { Channel } from './machine.ts';
import { bell, coo, flock, goodbye, joint, peck, puff, reactions, release, rustle, splat, thunder, tick, tone, tourMurmur, tramBell, umbrellas, weddingBells, weddingMarch, whistle, wingbeat, type Voice } from './instruments.ts';
import { phrase } from './organ.ts';

export interface Shot {
  /** `far` belongs to the city and goes quiet in menus, `near` does not. */
  place: 'far' | 'near'; channel: Channel;
  /** Bells and music are in tune, everything else is a little different each time. */
  steady?: boolean;
  /** `amount` is 0 to 1: how near, or how strong. */
  make(voice: Voice, at: number, amount: number): void;
}

const shots = <K extends string>(list: Record<K, Shot>): Record<K, Shot> => list;

/** Every short sound of the game. */
export const SHOTS = shots({
  wing: { place: 'far', channel: 'pigeon', make: wingbeat },
  rest: { place: 'far', channel: 'pigeon', make: (v, at) => coo(v, at) },
  greet: { place: 'near', channel: 'pigeon', make: (v, at) => coo(v, at, 0.26) },
  drop: { place: 'far', channel: 'pigeon', make: release },
  eat: { place: 'far', channel: 'pigeon', make: peck },
  splat: { place: 'far', channel: 'pigeon', make: splat },
  flock: { place: 'far', channel: 'city', make: flock },
  tick: { place: 'near', channel: 'city', make: tick },
  nine: { place: 'near', channel: 'city', steady: true, make: (v, at) => bell(v, at, 174, 0.34) },
  // People answer in their own channel, things in the city's.
  tram: { place: 'far', channel: 'city', make: reactions.tram },
  car: { place: 'far', channel: 'city', make: (v, at, near) => reactions.car(v, at, near) },
  statue: { place: 'far', channel: 'city', make: reactions.statue },
  tourist: { place: 'far', channel: 'voices', make: reactions.tourist },
  terrace: { place: 'far', channel: 'voices', make: reactions.terrace },
  wedding: { place: 'far', channel: 'voices', make: reactions.wedding },
  tramBell: { place: 'far', channel: 'city', steady: true, make: tramBell },
  goodbye: { place: 'far', channel: 'city', steady: true, make: goodbye },
  joint: { place: 'far', channel: 'city', make: joint },
  umbrellas: { place: 'far', channel: 'voices', make: umbrellas },
  rustle: { place: 'far', channel: 'pigeon', make: rustle },
  taken: { place: 'near', channel: 'music', steady: true, make: (v, at) => phrase(v, at, 'taken') },
  delivered: { place: 'near', channel: 'music', steady: true, make: (v, at) => phrase(v, at, 'delivered') },
  lost: { place: 'near', channel: 'music', steady: true, make: (v, at) => phrase(v, at, 'lost') },
  weddingBells: { place: 'far', channel: 'city', steady: true, make: weddingBells },
  weddingMarch: { place: 'far', channel: 'music', steady: true, make: (v, at) => weddingMarch(v, at + 2.3) },
  whistle: { place: 'far', channel: 'voices', make: whistle },
  tourMurmur: { place: 'far', channel: 'voices', make: tourMurmur },
  thunder: { place: 'far', channel: 'city', make: thunder },
  // Far below: a tram bell, a passing car, a voice.
  farTram: { place: 'far', channel: 'city', steady: true, make: (v, at, low) => { for (const i of [0, 0.2]) tone(v, at + i, 1250, 1245, 0.4, 0.03 * low); } },
  farCar: { place: 'far', channel: 'city', make: (v, at, low) => puff(v, at, 180, 420, 2.4, 0.1 * low, 'bandpass', 1, 1) },
  farVoice: { place: 'far', channel: 'city', make: (v, at, low) => tone(v, at, 300, 240, 0.3, 0.025 * low, 'triangle', 0.05) },
});
export type ShotName = keyof typeof SHOTS;
