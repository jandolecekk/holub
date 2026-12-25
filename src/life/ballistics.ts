/** How droppings fall and what they touch. Pure logic: no rendering, so it runs in tests. */
import type { Flight } from '../pigeon/flight.ts';

export const GRAVITY = 9.81;

export interface Body { x: number; y: number; z: number; vx: number; vy: number; vz: number }
export interface Segment { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
/** Where a segment meets something. `t` runs from 0 to 1 along the segment. */
export interface Contact { t: number; x: number; y: number; z: number; nx: number; ny: number; nz: number; water: boolean }
export type Trace = (segment: Segment) => Contact | null;

/** A new dropping just under the tail, with the full speed of the pigeon. */
export function release(f: Flight): Body {
  const speed = f.perched ? 0 : f.speed, level = Math.cos(f.pitch) * speed;
  return {
    x: f.x - Math.sin(f.yaw) * 0.25, y: f.y - 0.12, z: f.z + Math.cos(f.yaw) * 0.25,
    vx: Math.sin(f.yaw) * level, vy: Math.sin(f.pitch) * speed, vz: -Math.cos(f.yaw) * level,
  };
}

/** Moves the body and returns the path it covered. Exact for any step length. */
export function fall(b: Body, dt: number): Segment {
  const from = { x0: b.x, y0: b.y, z0: b.z };
  b.x += b.vx * dt; b.z += b.vz * dt;
  b.y += b.vy * dt - 0.5 * GRAVITY * dt * dt;
  b.vy -= GRAVITY * dt;
  return { ...from, x1: b.x, y1: b.y, z1: b.z };
}

/** Follows a body until it touches something. */
export function predict(start: Body, trace: Trace, step = 1 / 30, limit = 10): { contact: Contact; seconds: number } | null {
  const body = { ...start };
  for (let time = 0; time < limit; time += step) {
    const contact = trace(fall(body, step));
    if (contact) return { contact, seconds: time + contact.t * step };
  }
  return null;
}

export function contactAt(s: Segment, t: number, nx: number, ny: number, nz: number, water = false): Contact {
  return { t, x: s.x0 + (s.x1 - s.x0) * t, y: s.y0 + (s.y1 - s.y0) * t, z: s.z0 + (s.z1 - s.z0) * t, nx, ny, nz, water };
}

/** An upright cylinder: people and statues. */
export function hitCylinder(s: Segment, x: number, z: number, radius: number, bottom: number, top: number): Contact | null {
  const dx = s.x1 - s.x0, dy = s.y1 - s.y0, dz = s.z1 - s.z0, ox = s.x0 - x, oz = s.z0 - z;
  const a = dx * dx + dz * dz, b = ox * dx + oz * dz, c = ox * ox + oz * oz - radius * radius;
  let from = 0, to = 1, side = false;
  if (a < 1e-12) { if (c > 0) return null; } else {
    const d = b * b - a * c;
    if (d < 0) return null;
    const root = Math.sqrt(d);
    from = Math.max(0, (-b - root) / a); to = Math.min(1, (-b + root) / a);
    side = from > 0;
  }
  if (Math.abs(dy) < 1e-12) { if (s.y0 < bottom || s.y0 > top) return null; } else {
    const t0 = (top - s.y0) / dy, t1 = (bottom - s.y0) / dy;
    const enter = Math.min(t0, t1), leave = Math.max(t0, t1);
    if (enter > from) { from = enter; side = false; }
    to = Math.min(to, leave);
  }
  if (from > to) return null;
  if (!side) return contactAt(s, from, 0, 1, 0);
  const nx = ox + dx * from, nz = oz + dz * from, length = Math.hypot(nx, nz) || 1;
  return contactAt(s, from, nx / length, 0, nz / length);
}

/** A box standing at (x, y, z), turned by yaw and long along its heading: cars, trams, tables. */
export function hitBox(s: Segment, x: number, y: number, z: number, yaw: number, halfWidth: number, height: number, halfLength: number): Contact | null {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const ax = s.x0 - x, az = s.z0 - z, bx = s.x1 - x, bz = s.z1 - z;
  const p = [ax * cos + az * sin, s.y0 - y, -ax * sin + az * cos], q = [bx * cos + bz * sin, s.y1 - y, -bx * sin + bz * cos];
  const min = [-halfWidth, 0, -halfLength], max = [halfWidth, height, halfLength];
  let from = 0, to = 1, axis = 1, sign = 1;
  for (let i = 0; i < 3; i++) {
    const d = q[i] - p[i];
    if (Math.abs(d) < 1e-12) { if (p[i] < min[i] || p[i] > max[i]) return null; continue; }
    const near = ((d > 0 ? min[i] : max[i]) - p[i]) / d, far = ((d > 0 ? max[i] : min[i]) - p[i]) / d;
    if (near > from) { from = near; axis = i; sign = d > 0 ? -1 : 1; }
    to = Math.min(to, far);
  }
  if (from > to) return null;
  const n = [0, 0, 0];
  n[axis] = sign;
  return contactAt(s, from, n[0] * cos - n[2] * sin, n[1], n[0] * sin + n[2] * cos);
}
