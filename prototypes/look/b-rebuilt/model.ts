import * as THREE from 'three';
import type { City } from '../../../src/city/load.ts';
import { Roofs, planFaces, type Deck, type Vec3 } from './plan.ts';

export interface Model { buildings: Float32Array; bridges: Float32Array; decks: Deck[]; /** Metres the bridge model was moved to meet the photo. */ shift: number }
const known = new WeakMap<City, Map<string, Model>>();

/** The simple solids near a spot. The bridge model sits a little too high against the photo mesh, so it is moved down to it. */
export function nearModel(city: City, centre: THREE.Vector3, radius: number): Model {
  const key = `${centre.x},${centre.z},${radius}`, seen = known.get(city) ?? new Map<string, Model>();
  known.set(city, seen);
  const old = seen.get(key);
  if (old) return old;
  const buildings = city.buildings.attributes.position.array as Float32Array, bridges = Float32Array.from(city.bridges.attributes.position.array), c: Vec3 = [centre.x, centre.y, centre.z];
  const model = new Roofs(c, radius, bridges), off: number[] = [], here = (deck: Float32Array) => { for (let i = 0; i < deck.length; i += 9) for (const [a, b, e] of [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]]) {
    const x = deck[i] * a + deck[i + 3] * b + deck[i + 6] * e, z = deck[i + 2] * a + deck[i + 5] * b + deck[i + 8] * e, d = city.heights.deck(x, z), m = model.height(x, z);
    if (d > -Infinity && m > -Infinity && Math.abs(d - m) < 2.5) off.push(d - m);
  } };
  const plan = () => planFaces({ solids: [], bridges, centre: c, radius, ground: (x, z) => city.heights.ground(x, z) }).decks;
  for (const deck of plan()) here(deck.triangles);
  off.sort((a, b) => a - b);
  const shift = off.length > 8 ? off[Math.floor(off.length / 2)] : 0;
  for (let i = 1; i < bridges.length; i += 3) bridges[i] += shift;
  const out: Model = { buildings, bridges, decks: plan(), shift };
  seen.set(key, out);
  return out;
}
