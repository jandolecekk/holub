import type { Surroundings } from './flight.ts';

/** Room kept around the camera. The height grid is 1 m coarse, so a real wall can be 0.7 m closer than it says. */
const MARGIN = 0.75;

/** Is there open air around a point? */
export function open(world: Surroundings, x: number, y: number, z: number, margin = MARGIN): boolean {
  const low = y - margin;
  return world.surface(x, z, y) < low
    && world.surface(x - margin, z, y) < low && world.surface(x + margin, z, y) < low
    && world.surface(x, z - margin, y) < low && world.surface(x, z + margin, y) < low;
}

/** How much of the way from a to b is free of walls and ground, 0 to 1. */
export function clearShare(world: Surroundings, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.2));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    // Close to the pigeon the margin shrinks, as it may stand right next to a wall.
    if (!open(world, ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, MARGIN * Math.min(1, t * 2))) return (i - 1) / steps;
  }
  return 1;
}
