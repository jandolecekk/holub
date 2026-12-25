import type { Options, Quality } from './options.ts';

/** The only link between targets, scoring and sound, so they can be built apart. */
export type TargetKind = 'tourist' | 'statue' | 'car' | 'tram' | 'terrace' | 'wedding';

export type FoodKind = 'roll' | 'chips' | 'trdelnik' | 'croissant';

export type StreetSurprise = 'wedding' | 'tour' | 'shower';

export interface GameEvents {
  drop: { x: number; y: number; z: number };
  splat: { x: number; y: number; z: number };
  /**
   * `name` is the real name of a statue, or null. The rest is there when it is known:
   * `line` the number of the tram, `site` the restaurant a table belongs to, `target` a number that stays with
   * the same car, tram, statue, restaurant or person, `person` one certain human, also at a table, `times` how often it was hit so far, this one included,
   * `washed` a freshly washed car, `rewashed` one whose owner has washed it again since the last hit,
   * `bridge` a statue on a bridge, `group` the guided group a tourist belongs to, `unseen` when nobody looked up in time.
   */
  hit: {
    kind: TargetKind; name: string | null; x: number; y: number; z: number;
    line?: string; site?: number; target?: number; person?: number; times?: number; washed?: boolean; rewashed?: boolean; bridge?: boolean; group?: number; /** How many of that group were hit so far. */ groupHits?: number; unseen?: boolean;
  };
  /** `food` is the Czech word; `kind` is for rules, so it does not depend on the language. */
  eat: { food: string; kind?: FoodKind; x?: number; y?: number; z?: number };
  /** A flock of other pigeons takes off in fright. */
  flock: { x: number; y: number; z: number; count: number };
  /** Flown low and close past someone who should be left in peace. Comes once per pass. */
  pass: { who: 'penguins'; x: number; y: number; z: number };
  /** Sitting on the roof of a tram: once when it starts, then every full second, and once with `over`. */
  ride: { line: string; target: number; seconds: number; over: boolean };
  /** The letter for the Castle. `seconds` is the time since it was taken. */
  letter: { state: 'taken' | 'delivered' | 'lost'; seconds: number; x: number; y: number; z: number };
  /** A tour group has had enough and opens its umbrellas. `hits` is how many of them were hit before. */
  umbrellas: { group: number; hits: number };
  /** An owner has finished washing a car again; the same `target` as in `hit`. */
  washed: { target: number; x: number; y: number; z: number };
  /** Something unusual begins in the street. */
  surprise: { kind: StreetSurprise; x: number; y: number; z: number };
  /** Share of the city that is ready before the first flight, 0 to 1. */
  load: { share: number };
  /** The player changed the picture quality. Read the current one with getQuality(). */
  quality: { quality: Quality };
  /** Any setting changed, also when the device switches reduced motion. */
  options: { options: Options };
}

type Listener<K extends keyof GameEvents> = (event: GameEvents[K]) => void;
const listeners: { [K in keyof GameEvents]: Set<Listener<K>> } = { drop: new Set(), splat: new Set(), hit: new Set(), eat: new Set(), flock: new Set(), pass: new Set(), ride: new Set(), letter: new Set(), umbrellas: new Set(), washed: new Set(), surprise: new Set(), load: new Set(), quality: new Set(), options: new Set() };

export function on<K extends keyof GameEvents>(type: K, listener: Listener<K>): () => void {
  listeners[type].add(listener);
  return () => { listeners[type].delete(listener); };
}

export function emit<K extends keyof GameEvents>(type: K, event: GameEvents[K]): void {
  for (const listener of listeners[type]) listener(event);
}
