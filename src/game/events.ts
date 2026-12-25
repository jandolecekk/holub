import type { Options, Quality } from './options.ts';

/** The only link between targets, scoring and sound, so they can be built apart. */
export type TargetKind = 'tourist' | 'statue' | 'car' | 'tram' | 'terrace' | 'wedding';

export type FoodKind = 'roll' | 'chips' | 'trdelnik' | 'croissant';

export interface GameEvents {
  drop: { x: number; y: number; z: number };
  splat: { x: number; y: number; z: number };
  /**
   * `name` is the real name of a statue, or null. The rest is there when it is known:
   * `line` the number of the tram, `site` the restaurant a table belongs to, `target` a number that stays with
   * the same car, tram, statue, restaurant or person, `times` how often it was hit so far, this one included,
   * `washed` a freshly washed car, `rewashed` one whose owner has washed it again since the last hit,
   * `bridge` a statue on a bridge, `group` the guided group a tourist belongs to, `unseen` when nobody looked up in time.
   */
  hit: {
    kind: TargetKind; name: string | null; x: number; y: number; z: number;
    line?: string; site?: number; target?: number; times?: number; washed?: boolean; rewashed?: boolean; bridge?: boolean; group?: number; unseen?: boolean;
  };
  /** `food` is the Czech word; `kind` is for rules, so it does not depend on the language. */
  eat: { food: string; kind?: FoodKind; x?: number; y?: number; z?: number };
  /** A flock of other pigeons takes off in fright. */
  flock: { x: number; y: number; z: number; count: number };
  /** Share of the city that is ready before the first flight, 0 to 1. */
  load: { share: number };
  /** The player changed the picture quality. Read the current one with getQuality(). */
  quality: { quality: Quality };
  /** Any setting changed, also when the device switches reduced motion. */
  options: { options: Options };
}

type Listener<K extends keyof GameEvents> = (event: GameEvents[K]) => void;
const listeners: { [K in keyof GameEvents]: Set<Listener<K>> } = { drop: new Set(), splat: new Set(), hit: new Set(), eat: new Set(), flock: new Set(), load: new Set(), quality: new Set(), options: new Set() };

export function on<K extends keyof GameEvents>(type: K, listener: Listener<K>): () => void {
  listeners[type].add(listener);
  return () => { listeners[type].delete(listener); };
}

export function emit<K extends keyof GameEvents>(type: K, event: GameEvents[K]): void {
  for (const listener of listeners[type]) listener(event);
}
