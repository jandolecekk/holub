/** Pigeon flight. Pure logic: no rendering, so it runs in tests. */
export interface Controls { turn: number; climb: number; flap: boolean; dive: boolean }

export interface Flight {
  x: number; y: number; z: number;
  /** Radians. 0 looks north (-z), positive turns right. */
  yaw: number; pitch: number; roll: number;
  speed: number; wing: number; flapping: number; perched: boolean;
  /** Seconds left of being dazed after hitting a wall. */
  dazed: number;
}

export interface Surroundings { width: number; depth: number; surface(x: number, z: number, y?: number): number }

export const FEET = 0.35;
const MIN_SPEED = 7, CRUISE = 15, MAX_SPEED = 42, CEILING = 260;

export const startFlight = (x: number, y: number, z: number, yaw: number): Flight =>
  ({ x, y, z, yaw, pitch: 0, roll: 0, speed: CRUISE, wing: 0, flapping: 0, perched: false, dazed: 0 });

const approach = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function stepFlight(f: Flight, input: Controls, world: Surroundings, dt: number): void {
  f.dazed = Math.max(0, f.dazed - dt);
  const flap = input.flap && f.dazed === 0;

  if (f.perched) {
    f.yaw += input.turn * 2.4 * dt;
    f.roll = approach(f.roll, 0, 10, dt); f.pitch = approach(f.pitch, 0, 10, dt);
    f.flapping = approach(f.flapping, 0, 8, dt);
    if (!flap) return;
    f.perched = false; f.speed = 10; f.pitch = 0.75; f.y += 0.6;
  }

  f.flapping = approach(f.flapping, flap ? 1 : 0, 7, dt);
  f.wing += dt * (4 + 20 * f.flapping);

  let pitch = input.dive ? -1.15 : input.climb * (input.climb > 0 ? 0.6 : 0.75);
  if (flap && !input.dive) pitch = Math.max(pitch, input.climb < 0 ? pitch : 0.22 + input.climb * 0.4);
  // Without speed the nose drops, so the pigeon cannot climb forever for free.
  const stall = clamp((11 - f.speed) / 4, 0, 1);
  if (!flap) pitch = pitch * (1 - stall) - 0.35 * stall;
  f.pitch = approach(f.pitch, pitch, input.dive ? 4 : 3, dt);

  f.roll = approach(f.roll, input.turn * 0.95, 4.5, dt);
  f.yaw += f.roll * (1.9 - clamp((f.speed - CRUISE) / 45, 0, 0.8)) * dt;

  const drag = 0.012 * f.speed * f.speed / CRUISE + (f.speed > CRUISE ? (f.speed - CRUISE) * 0.18 : 0);
  f.speed += (-9.81 * 1.25 * Math.sin(f.pitch) + (flap ? 13 : 0) * clamp(1.7 - f.speed / 20, 0, 1) - drag) * dt;
  f.speed = clamp(f.speed, MIN_SPEED, MAX_SPEED);

  const level = Math.cos(f.pitch) * f.speed * dt;
  const x = f.x + Math.sin(f.yaw) * level, z = f.z - Math.cos(f.yaw) * level;
  const y = f.y + (Math.sin(f.pitch) * f.speed - (flap ? 0 : 0.9)) * dt;

  const edgeX = world.width / 2 - 25, edgeZ = world.depth / 2 - 25;
  if (Math.abs(x) > edgeX || Math.abs(z) > edgeZ) f.yaw = turnTowards(f.yaw, Math.atan2(-x, z), 3 * dt);

  const nextX = clamp(x, -edgeX - 20, edgeX + 20), nextZ = clamp(z, -edgeZ - 20, edgeZ + 20);
  const floor = world.surface(nextX, nextZ, f.y) + FEET;
  if (floor - y > 1.6) {
    f.yaw += Math.PI * 0.85; f.speed = MIN_SPEED; f.pitch = 0.2; f.dazed = 0.5;
    return;
  }
  f.x = nextX; f.z = nextZ; f.y = Math.min(y, CEILING);
  if (f.y <= floor) {
    f.y = floor;
    if (!flap) { f.perched = true; f.speed = 0; }
    else f.pitch = Math.max(f.pitch, 0.15);
  }
}

function turnTowards(yaw: number, target: number, max: number): number {
  const difference = Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw));
  return yaw + clamp(difference, -max, max);
}
