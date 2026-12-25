import type * as THREE from 'three';
import type { City } from './city/load.ts';
import { canDrop, game } from './game/index.ts';
import { createLife, fetchLife, setDropGuard } from './life/index.ts';
import type { Flight } from './pigeon/flight.ts';

/** What every part of the game may use. */
export interface GameContext { scene: THREE.Scene; city: City; flight: () => Flight }

/** A part of the game that runs once per frame. The loading screen waits for `ready`. */
export interface GameSystem { update(dt: number): void; ready?: Promise<void> }

/** Downloads that can start before the city is there. */
export function fetchSystems(): void { fetchLife(); }

/** Register new parts here; main.ts stays as it is. */
export function createSystems(context: GameContext): GameSystem[] {
  setDropGuard(canDrop);
  return [
    createLife(context),
    game.attach(context), // last, so a hit is on screen in the same frame
  ];
}
