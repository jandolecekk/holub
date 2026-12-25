/** Pigeon flight. Pure logic: no rendering, so it runs in tests. */
export interface Controls { turn: number; climb: number; flap: boolean; dive: boolean }

export interface Flight {
  x: number; y: number; z: number;
  /** Radians. 0 looks north (-z), positive turns right. */
  yaw: number; pitch: number; roll: number;
  /** Metres per second. Walking speed when perched. */
  speed: number; wing: number; flapping: number; perched: boolean;
  /** Seconds left of being dazed after hitting a wall. */
  dazed: number;
  /** Seconds left of the current wing beat, so a short tap is a whole beat. */
  beat: number;
  /** 0 to 1: how far the legs are out and the brakes are on. */
  landing: number;
  /** Steps walked, in radians of the leg swing. */
  stride: number;
  /** 0 to 1: how closely something rushes past, and on which side (-1 left, 1 right, 0 below). */
  near: number; nearSide: number;
  /** Totals since take-off, for effects and scoring. */
  nearMisses: number; bumps: number;
  /** 0 to 1: fading shock from a wall or a touchdown. */
  jolt: number;
  /** Fading height difference that hides the snap onto a ledge. */
  settle: number;
  /** Slope under a perched pigeon: rise per metre forwards and to the right. */
  slopeAhead: number; slopeRight: number;
  /** Private to the simulation. */
  passing: boolean; away: number; knockX: number; knockZ: number;
  /** What the wings and the tail are asked to do, a moment behind the keys, so turns and pull-outs start softly. */
  steer: number; nose: number;
}

export interface Surroundings { width: number; depth: number; surface(x: number, z: number, y?: number): number }

/** Height of a moving roof under a point, or -Infinity. */
let movingRoof: ((x: number, z: number) => number) | null = null;
/**
 * Lets the pigeon land on things that drive, such as trams. They count only from above, so nobody bumps into their
 * sides. Whoever moves the roof also moves the pigeon sitting on it.
 */
export function setMovingRoofs(top: ((x: number, z: number) => number) | null): void { movingRoof = top; }

export const FEET = 0.35;
export const DAZE = 1;
const MIN_SPEED = 7, CRUISE = 15, MAX_SPEED = 42, CEILING = 260;
const BEAT = 0.25, WALK = 1.3;
/** A higher step than this is a wall. */
const LEDGE = 1.6, SKIM = 1.4, SCRAPE = 20;

export const startFlight = (x: number, y: number, z: number, yaw: number): Flight => ({
  x, y, z, yaw, pitch: 0, roll: 0, speed: CRUISE, wing: 0, flapping: 0, perched: false, dazed: 0,
  beat: 0, landing: 0, stride: 0, near: 0, nearSide: 0, nearMisses: 0, bumps: 0, jolt: 0, settle: 0,
  slopeAhead: 0, slopeRight: 0, passing: false, away: yaw, knockX: 0, knockZ: 0, steer: 0, nose: 0,
});

const approach = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function stepFlight(f: Flight, input: Controls, world: Surroundings, dt: number): void {
  f.dazed = Math.max(0, f.dazed - dt);
  f.jolt = approach(f.jolt, 0, 5, dt);
  f.settle = approach(f.settle, 0, 16, dt);
  const awake = f.dazed === 0;
  f.beat = input.flap && awake ? BEAT : Math.max(0, f.beat - dt);

  if (f.perched) {
    if (input.flap && awake) takeOff(f);
    else { walk(f, input, world, dt); return; }
  }
  if (!awake) { tumble(f, world, dt); return; }

  const flap = f.beat > 0;
  f.flapping = approach(f.flapping, flap ? 1 : 0, flap ? 14 : 5, dt);
  f.wing += dt * (4 + 20 * Math.max(f.flapping, f.landing * 0.75));
  const clearance = f.y - footing(world, f.x, f.z, f.y) - FEET;

  const braking = !flap && !input.dive && input.climb <= 0 ? clamp((6 - clearance) / 3.5, 0, 1) * clamp((24 - f.speed) / 6, 0, 1) : 0;
  f.landing = approach(f.landing, braking, 6, dt);

  let pitch = input.dive ? diveAngle(f, world, clearance) : input.climb * (input.climb > 0 ? 0.62 : 0.75);
  if (flap && !input.dive) pitch = Math.max(pitch, input.climb < 0 ? pitch : 0.24 + input.climb * 0.42);
  // Without speed the nose drops, so the pigeon cannot climb forever for free.
  const stall = clamp((11 - f.speed) / 4, 0, 1) * (1 - f.landing);
  if (!flap) pitch = pitch * (1 - stall) - 0.32 * stall;
  // Speed gives the wings bite: pulling out of a dive is a swoop, not a crawl.
  // After a dive the nose comes up through a curve; at cruising speed it obeys at once.
  f.nose = input.dive ? f.pitch : approach(f.nose, pitch, 16 + 60 * clamp((26 - f.speed) / 8, 0, 1), dt);
  f.pitch = approach(f.pitch, input.dive ? pitch : f.nose, input.dive ? 4.5 : 3 + 3.4 * clamp((f.speed - 20) / 20, 0, 1), dt);

  // Two soft steps in a row ease into the bank and never swing past it. Letting go levels the wings faster.
  const centring = Math.abs(input.turn) < Math.abs(f.steer) || input.turn * f.steer < 0;
  f.steer = approach(f.steer, input.turn, centring ? 24 : 14, dt);
  f.roll = approach(f.roll, f.steer * 0.95, centring ? 8.5 : 7, dt);
  f.yaw += f.roll * (2.05 - 0.9 * clamp((f.speed - 12) / 30, 0, 1)) * dt;

  const before = f.speed;
  const drag = 0.012 * f.speed * f.speed / CRUISE + (f.speed > CRUISE ? (f.speed - CRUISE) * 0.16 : 0) + Math.abs(f.roll) * 0.6;
  f.speed += (-9.81 * 1.3 * Math.sin(f.pitch) + (flap ? 15 : 0) * clamp(1.7 - f.speed / 20, 0, 1) - drag) * dt;
  // Whoever steps off a ledge at a walk needs a moment to get up to flying speed.
  f.speed = clamp(approach(f.speed, Math.min(f.speed, 8), 1.8 * f.landing, dt), Math.min(MIN_SPEED, before + 25 * dt), MAX_SPEED);

  const edgeX = world.width / 2 - 25, edgeZ = world.depth / 2 - 25;
  if (Math.abs(f.x) > edgeX || Math.abs(f.z) > edgeZ) f.yaw = turnTowards(f.yaw, Math.atan2(-f.x, f.z), 5 * dt);

  const level = Math.cos(f.pitch) * f.speed * dt, sin = Math.sin(f.yaw), cos = Math.cos(f.yaw);
  const y = f.y + (Math.sin(f.pitch) * f.speed - (flap ? 0 : 0.8 + f.landing * 1.2)) * dt;
  let x = clamp(f.x + sin * level, -edgeX - 20, edgeX + 20), z = clamp(f.z - cos * level, -edgeZ - 20, edgeZ + 20);

  if (blocked(world, x, z, y) || blocked(world, x + sin * 0.5, z - cos * 0.5, y)) {
    const [nx, nz] = wayOut(world, f), into = sin * nx - cos * nz;
    if (into < -0.5) { bump(f, nx, nz, into); return; }
    // A shallow angle only scrapes along the wall, which keeps narrow streets playable.
    const along = Math.sign(sin * -nz + -cos * nx) || 1, tx = -nz * along, tz = nx * along;
    f.yaw = turnTowards(f.yaw, Math.atan2(tx + nx * 0.25, -(tz + nz * 0.25)), 7 * dt);
    x = f.x + (tx + nx * 0.2) * level; z = f.z + (tz + nz * 0.2) * level;
    f.speed = Math.max(MIN_SPEED, f.speed - 6 * dt); f.jolt = Math.max(f.jolt, 0.3);
    if (blocked(world, x, z, y)) { bump(f, nx, nz, -1); return; }
  }
  // Keep the wing tips out of the plaster.
  for (const side of [-1, 1]) {
    if (!blocked(world, x + cos * side * 0.6, z + sin * side * 0.6, y)) continue;
    const px = x - cos * side * 3 * dt, pz = z - sin * side * 3 * dt;
    if (!blocked(world, px, pz, y)) { x = px; z = pz; }
  }

  f.x = x; f.z = z; f.y = Math.min(y, CEILING);
  touch(f, world, flap, dt);
  feelNearMiss(f, world, dt);
}

function takeOff(f: Flight) {
  f.perched = false; f.speed = 9; f.pitch = 0.9; f.y += 0.6; f.settle -= 0.6; f.landing = 0.6; f.flapping = 1;
}

/** On its feet: turn on the spot, walk forwards, step off an edge into the air. */
function walk(f: Flight, input: Controls, world: Surroundings, dt: number) {
  const awake = f.dazed === 0;
  f.roll = approach(f.roll, 0, 10, dt); f.pitch = approach(f.pitch, 0, 10, dt);
  f.flapping = approach(f.flapping, 0, 8, dt); f.landing = approach(f.landing, 1, 10, dt); f.near = approach(f.near, 0, 6, dt);
  const turn = awake ? input.turn : 0;
  f.yaw += turn * 2.4 * dt;
  f.speed = approach(f.speed, awake ? Math.max(0, input.climb) * WALK : 0, f.speed > 5 ? 9 : f.speed > WALK + 0.1 ? 4 : 10, dt);
  if (f.speed < 0.01) f.speed = 0;
  f.stride += (Math.min(f.speed, 3) * 9 + Math.abs(turn) * 7) * dt;

  const sin = Math.sin(f.yaw), cos = Math.cos(f.yaw);
  const x = f.x + sin * f.speed * dt, z = f.z - cos * f.speed * dt;
  const rise = footing(world, x, z, f.y) + FEET - f.y;
  if (rise < -1.1) { f.perched = false; f.x = x; f.z = z; return; }
  if (rise > 0.8) f.speed = 0;
  else { f.x = x; f.z = z; f.y = approach(f.y, f.y + rise, 16, dt); }

  shuffleFromWalls(f, world, dt);

  const ahead = footing(world, f.x + sin * 0.3, f.z - cos * 0.3, f.y) - footing(world, f.x - sin * 0.3, f.z + cos * 0.3, f.y);
  const right = footing(world, f.x + cos * 0.3, f.z + sin * 0.3, f.y) - footing(world, f.x - cos * 0.3, f.z - sin * 0.3, f.y);
  f.slopeAhead = approach(f.slopeAhead, clamp(ahead / 0.6, -1, 1), 8, dt);
  f.slopeRight = approach(f.slopeRight, clamp(right / 0.6, -1, 1), 8, dt);
}

/** The 1 m grid can put a wall 0.7 m off, so leave that much room and never stand with a wing in the plaster. */
function shuffleFromWalls(f: Flight, world: Surroundings, dt: number) {
  let px = 0, pz = 0;
  for (let i = 0; i < 8; i++) {
    const dx = Math.sin((i * Math.PI) / 4), dz = Math.cos((i * Math.PI) / 4);
    if (blocked(world, f.x + dx * 0.9, f.z + dz * 0.9, f.y)) { px -= dx; pz -= dz; }
  }
  const length = Math.hypot(px, pz);
  if (length < 0.5) return;
  const x = f.x + (px / length) * 1.5 * dt, z = f.z + (pz / length) * 1.5 * dt;
  if (Math.abs(footing(world, x, z, f.y) + FEET - f.y) < 0.8) { f.x = x; f.z = z; }
}

/** Dives level out just above the ground, so a first dive ends in a skim and not a crater. */
function diveAngle(f: Flight, world: Surroundings, clearance: number): number {
  let room = clearance;
  for (const seconds of [0.25, 0.5, 0.75]) {
    const reach = f.speed * seconds * Math.cos(f.pitch);
    const there = f.y - footing(world, f.x + Math.sin(f.yaw) * reach, f.z - Math.cos(f.yaw) * reach, f.y) - FEET;
    if (there > -LEDGE) room = Math.min(room, there);
  }
  return Math.max(-1.15, -Math.asin(clamp((room - SKIM) / (f.speed * 0.6), -0.3, 1)));
}

/** Flat against the wall, then a dizzy flutter away from it. */
function bump(f: Flight, nx: number, nz: number, into: number) {
  const dx = Math.sin(f.yaw) - 2 * into * nx, dz = -Math.cos(f.yaw) - 2 * into * nz;
  f.away = Math.atan2(dx + nx * 0.5, -(dz + nz * 0.5));
  f.knockX = nx * 6; f.knockZ = nz * 6;
  f.dazed = DAZE; f.jolt = 1; f.bumps++; f.beat = 0; f.steer = 0; f.speed = MIN_SPEED; f.pitch = 0.3; f.passing = false; f.near = 0;
}

function tumble(f: Flight, world: Surroundings, dt: number) {
  const progress = 1 - f.dazed / DAZE;
  f.flapping = approach(f.flapping, 0.8, 8, dt); f.wing += dt * 34;
  f.yaw = turnTowards(f.yaw, f.away, 5.5 * progress * dt);
  f.pitch = approach(f.pitch, 0.35, 6, dt); f.roll = Math.sin(progress * 14) * 0.5 * (1 - progress);
  const x = f.x + f.knockX * dt, z = f.z + f.knockZ * dt, y = f.y - 4 * progress * dt;
  f.knockX = approach(f.knockX, 0, 3, dt); f.knockZ = approach(f.knockZ, 0, 3, dt);
  if (!blocked(world, x, z, y)) { f.x = x; f.z = z; }
  f.y = y;
  touch(f, world, false, dt);
}

function touch(f: Flight, world: Surroundings, flap: boolean, dt: number) {
  const floor = footing(world, f.x, f.z, f.y) + FEET;
  if (f.y > floor) return;
  // Only a real ledge needs hiding; a slope rises in small steps and would sink the pigeon into the roof.
  if (floor - f.y > 0.4) f.settle = Math.max(-0.8, f.settle + f.y - floor);
  f.y = floor;
  if (flap) f.pitch = Math.max(f.pitch, 0.15);
  else if (f.speed > SCRAPE) { f.pitch = Math.max(f.pitch, 0.04); f.speed -= 12 * dt; f.jolt = Math.max(f.jolt, 0.35); }
  else { f.perched = true; f.jolt = Math.max(f.jolt, f.speed / 40); f.passing = false; }
}

/** Something close at speed is a near miss; getting past it gives a small push. */
function feelNearMiss(f: Flight, world: Surroundings, dt: number) {
  const fast = clamp((f.speed - 17) / 9, 0, 1), rightX = Math.cos(f.yaw), rightZ = Math.sin(f.yaw);
  let close = 0, side = 0;
  if (fast > 0 && !f.perched) {
    close = 0.7 * clamp(1 - (f.y - footing(world, f.x, f.z, f.y) - FEET) / 3.5, 0, 1);
    for (const s of [-1, 1]) for (const reach of [1.2, 2.2, 3.4]) {
      if (world.surface(f.x + rightX * s * reach, f.z + rightZ * s * reach, f.y) < f.y + 0.3) continue;
      const amount = 1 - (reach - 1.2) / 3.4;
      if (amount > close) { close = amount; side = s; }
      break;
    }
  }
  const level = close * fast;
  f.near = approach(f.near, level, level > f.near ? 14 : 4, dt);
  f.nearSide = approach(f.nearSide, side, 8, dt);
  if (level > 0.3) f.passing = true;
  else if (level < 0.05 && f.passing) { f.passing = false; f.nearMisses++; f.speed = Math.min(MAX_SPEED, f.speed + 2); }
}

const blocked = (world: Surroundings, x: number, z: number, y: number) => footing(world, x, z, y) + FEET - y > LEDGE;

/** Direction from a wall to open air, found by feeling around. */
function wayOut(world: Surroundings, f: Flight): [number, number] {
  let nx = 0, nz = 0;
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2, dx = Math.sin(angle), dz = Math.cos(angle);
    for (const reach of [1.5, 3]) if (!blocked(world, f.x + dx * reach, f.z + dz * reach, f.y)) { nx += dx; nz += dz; }
  }
  const length = Math.hypot(nx, nz);
  return length > 0.5 ? [nx / length, nz / length] : [-Math.sin(f.yaw), Math.cos(f.yaw)];
}

/**
 * Height to stand on. The city answers in 1 m squares, which would bury a pigeon in a sloping roof,
 * so blend the four nearest squares unless they belong to different levels.
 */
export function footing(world: Surroundings, x: number, z: number, y: number): number {
  const still = standing(world, x, z, y), roof = movingRoof ? movingRoof(x, z) : -Infinity;
  return roof > still && y > roof - 1.2 ? roof : still;
}
function standing(world: Surroundings, x: number, z: number, y: number): number {
  const here = world.surface(x, z, y);
  const gx = x + world.width / 2 - 0.5, gz = z + world.depth / 2 - 0.5, i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j;
  const left = i + 0.5 - world.width / 2, top = j + 0.5 - world.depth / 2;
  const a = world.surface(left, top, y), b = world.surface(left + 1, top, y), c = world.surface(left, top + 1, y), d = world.surface(left + 1, top + 1, y);
  if (Math.max(a, b, c, d) - Math.min(a, b, c, d) > 3) return here;
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function turnTowards(yaw: number, target: number, max: number): number {
  const difference = Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw));
  return yaw + clamp(difference, -max, max);
}
