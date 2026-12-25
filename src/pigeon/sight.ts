import type { Surroundings } from './flight.ts';

/** Room kept around the camera. The height grid is 1 m coarse, so a real wall can be 0.7 m closer than it says. */
export const MARGIN = 0.75;
/** Heights are measured well, so roofs may come closer than walls. */
export const HEADROOM = 0.4;
/** A chimney or a corner this thick may pass between the camera and the pigeon; anything longer hides it. */
const THIN = 1.6;
/** Metres from the pigeon until the full margin applies, as it may stand right next to a wall. */
const NEARBY = 1.75;

/** Is there open air around a point: this much to the sides and this much below? */
export function open(world: Surroundings, x: number, y: number, z: number, margin = MARGIN, headroom = margin): boolean {
  const low = y - headroom;
  return world.surface(x, z, y) < low
    && world.surface(x - margin, z, y) < low && world.surface(x + margin, z, y) < low
    && world.surface(x, z - margin, y) < low && world.surface(x, z + margin, y) < low;
}

/** How much of the way from a to b is free of walls and ground, 0 to 1. */
export function clearShare(world: Surroundings, ax: number, ay: number, az: number, bx: number, by: number, bz: number, margin = MARGIN): number {
  const length = Math.hypot(bx - ax, by - ay, bz - az), steps = Math.max(1, Math.ceil(length / 0.2));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!open(world, ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, margin * Math.min(1, (t * length) / NEARBY))) return (i - 1) / steps;
  }
  return 1;
}

/**
 * The farthest share of the way from a to b, 0 to 1, where a camera can be: open air around it and nothing
 * thick in front of it. Unlike `clearShare` it looks past a chimney, so a small thing never pulls the camera in.
 */
export function standShare(world: Surroundings, ax: number, ay: number, az: number, bx: number, by: number, bz: number, margin = MARGIN, headroom = HEADROOM): number {
  const length = Math.hypot(bx - ax, by - ay, bz - az), steps = Math.max(1, Math.ceil(length / 0.2)), dx = bx - ax, dy = by - ay, dz = bz - az;
  const free = (t: number) => { const full = Math.min(1, (t * length) / NEARBY); return open(world, ax + dx * t, ay + dy * t, az + dz * t, margin * full, headroom * full); };
  let best = 0, hidden = 0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, y = ay + dy * t;
    hidden = world.surface(ax + dx * t, az + dz * t, y) < y ? 0 : hidden + length / steps;
    if (hidden > THIN) break;
    if (free(t)) { best = t; continue; }
    if (best < (i - 1) / steps - 1e-9) continue;
    // The edge itself, not the last step before it, or the camera would creep along a wall in jerks.
    let far = t;
    for (let k = 0; k < 5; k++) { const middle = (best + far) / 2; if (free(middle)) best = middle; else far = middle; }
  }
  return best;
}
