/** The only link between targets, scoring and sound, so they can be built apart. */
export type TargetKind = 'tourist' | 'statue' | 'car' | 'tram' | 'terrace' | 'wedding';

export interface GameEvents {
  drop: { x: number; y: number; z: number };
  splat: { x: number; y: number; z: number };
  hit: { kind: TargetKind; name: string | null; x: number; y: number; z: number };
  eat: { food: string };
}

type Listener<K extends keyof GameEvents> = (event: GameEvents[K]) => void;
const listeners: { [K in keyof GameEvents]: Set<Listener<K>> } = { drop: new Set(), splat: new Set(), hit: new Set(), eat: new Set() };

export function on<K extends keyof GameEvents>(type: K, listener: Listener<K>): () => void {
  listeners[type].add(listener);
  return () => { listeners[type].delete(listener); };
}

export function emit<K extends keyof GameEvents>(type: K, event: GameEvents[K]): void {
  for (const listener of listeners[type]) listener(event);
}
