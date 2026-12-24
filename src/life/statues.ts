import { hitCylinder, type Contact, type Segment } from './ballistics.ts';
import type { Heights } from './footing.ts';
import type { StatueSpot } from './layout.ts';

export interface StatueZone extends StatueSpot { bottom: number; top: number; radius: number }

/** Statues are part of the photographed city. Here they are only places that can be hit, with their real names. */
export class Statues {
  readonly zones: StatueZone[];
  constructor(spots: StatueSpot[], heights: Heights) { this.zones = spots.map((spot) => zone(spot, heights)); }

  trace(s: Segment): { contact: Contact; statue: StatueZone } | null {
    let found: { contact: Contact; statue: StatueZone } | null = null;
    for (const statue of this.zones) {
      if (Math.abs(statue.x - s.x1) > 7 || Math.abs(statue.z - s.z1) > 7) continue;
      const contact = hitCylinder(s, statue.x, statue.z, statue.radius, statue.bottom, statue.top);
      if (contact && (!found || contact.t < found.contact.t)) found = { contact, statue };
    }
    return found;
  }
}

/** Finds the statue in the heights near its mapped point. Without one there, assumes a usual size. */
export function zone(spot: StatueSpot, heights: Heights): StatueZone {
  let best: { x: number; z: number; top: number } | null = null;
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
    const x = spot.x + dx, z = spot.z + dz, top = heights.surface(x, z), tall = top - spot.y;
    if (tall < 1.5 || tall > 9 || (best && top <= best.top)) continue;
    // A statue stands alone; a wall goes on.
    let lower = 0;
    for (let k = 0; k < 12; k++) if (heights.surface(x + Math.cos(k * 0.5236) * 2.6, z + Math.sin(k * 0.5236) * 2.6) < top - 1.2) lower++;
    if (lower >= 9) best = { x, z, top };
  }
  return best ? { ...spot, x: best.x, z: best.z, bottom: spot.y, top: best.top + 0.3, radius: 1.3 } : { ...spot, bottom: spot.y, top: spot.y + 3.8, radius: 1 };
}
