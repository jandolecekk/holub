import type { Options, Quality } from './options.ts';

/** The only link between targets, scoring and sound, so they can be built apart. */
export type TargetKind = 'tourist' | 'statue' | 'car' | 'tram' | 'terrace' | 'wedding';

export interface GameEvents {
  drop: { x: number; y: number; z: number };
  splat: { x: number; y: number; z: number };
  hit: { kind: TargetKind; name: string | null; x: number; y: number; z: number };
  eat: { food: string };
  /** Share of the city that is ready before the first flight, 0 to 1. */
  load: { share: number };
  /** The player changed the picture quality. Read the current one with getQuality(). */
  quality: { quality: Quality };
  /** Any setting changed, also when the device switches reduced motion. */
  options: { options: Options };
}

type Listener<K extends keyof GameEvents> = (event: GameEvents[K]) => void;
const listeners: { [K in keyof GameEvents]: Set<Listener<K>> } = { drop: new Set(), splat: new Set(), hit: new Set(), eat: new Set(), load: new Set(), quality: new Set(), options: new Set() };

export function on<K extends keyof GameEvents>(type: K, listener: Listener<K>): () => void {
  listeners[type].add(listener);
  return () => { listeners[type].delete(listener); };
}

export function emit<K extends keyof GameEvents>(type: K, event: GameEvents[K]): void {
  for (const listener of listeners[type]) listener(event);
}
