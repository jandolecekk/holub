/** Aiming help: a steady launch, and a gentle pull towards a target that is nearly hit. Pure logic. */
import type { Flight } from '../pigeon/flight.ts';
import { GRAVITY, release, type Body } from './ballistics.ts';

/** Something worth hitting. `reach` is how far from its middle the mark still catches it. */
export interface Aim<T> { x: number; y: number; z: number; /** Metres per second, for targets that move. */ vx: number; vz: number; reach: number; /** Height at which the mark is drawn, when that is not where it lands. */ foot?: number; what: T }

/**
 * Wing beats shake the pigeon, and the landing spot would jump by metres. The dropping takes the speed averaged
 * over the last moment instead, and so does the mark, so both always agree.
 */
export class Launch {
  private vx = 0; private vy = 0; private vz = 0; private x = Infinity; private z = 0;

  update(f: Flight, dt: number): Body {
    const body = release(f), jumped = Math.hypot(f.x - this.x, f.z - this.z) > 8;
    const level = jumped ? 1 : 1 - Math.exp(-9 * dt), up = jumped ? 1 : 1 - Math.exp(-5 * dt);
    this.vx += (body.vx - this.vx) * level; this.vz += (body.vz - this.vz) * level; this.vy += (body.vy - this.vy) * up;
    this.x = f.x; this.z = f.z;
    return f.perched ? body : { ...body, vx: this.vx, vy: this.vy, vz: this.vz };
  }
}

/** Seconds until a body has fallen to a height, or null when it never gets there. */
export function secondsTo(b: Body, y: number): number | null {
  const inside = b.vy * b.vy + 2 * GRAVITY * (b.y - y);
  if (inside < 0) return null;
  const t = (b.vy + Math.sqrt(inside)) / GRAVITY;
  return t > 0.02 ? t : null;
}

/** Timing is harder than direction, so a target may be this much farther ahead or behind than to the side. */
const AHEAD = 1.8;
/** The target already chosen is kept until it is clearly out of reach, so the mark does not flicker. */
const HELD = 0.62;

/** The target closest to where the body comes down, measured against how generous each one is. */
export function choose<T>(b: Body, targets: Iterable<Aim<T>>, held: T | null = null): { aim: Aim<T>; seconds: number } | null {
  let best: { aim: Aim<T>; seconds: number } | null = null, score = 1;
  const speed = Math.hypot(b.vx, b.vz), wx = speed > 1 ? b.vx / speed : 0, wz = speed > 1 ? b.vz / speed : 0;
  for (const aim of targets) {
    const seconds = secondsTo(b, aim.y);
    if (seconds === null || seconds > 6) continue;
    const dx = aim.x + aim.vx * seconds - b.x - b.vx * seconds, dz = aim.z + aim.vz * seconds - b.z - b.vz * seconds;
    const ahead = dx * wx + dz * wz, side = dx * -wz + dz * wx, miss = speed > 1 ? Math.hypot(ahead / AHEAD, side) : Math.hypot(dx, dz);
    // Long falls are harder to judge, so they get a little more help.
    const share = (miss / (aim.reach + Math.min(1.2, seconds * 0.35))) * (aim.what === held ? HELD : 1);
    if (share < score) { score = share; best = { aim, seconds }; }
  }
  return best;
}

/** The same body with its speed changed a touch, so that it meets the target. */
export function bend<T>(b: Body, { aim, seconds }: { aim: Aim<T>; seconds: number }): Body {
  return { ...b, vx: (aim.x + aim.vx * seconds - b.x) / seconds, vz: (aim.z + aim.vz * seconds - b.z) / seconds };
}
