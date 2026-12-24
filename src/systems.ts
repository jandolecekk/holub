import type * as THREE from 'three';
import type { City } from './city/load.ts';
import type { Flight } from './pigeon/flight.ts';

/** What every part of the game may use. */
export interface GameContext { scene: THREE.Scene; city: City; flight: () => Flight }

/** A part of the game that runs once per frame. */
export interface GameSystem { update(dt: number): void }

/** Register new parts here; main.ts stays as it is. */
export function createSystems(_context: GameContext): GameSystem[] {
  return [];
}
