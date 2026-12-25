import { contactAt, type Contact, type Segment } from './ballistics.ts';
import type { Heights } from './footing.ts';

/** A rise this steep within one step is a wall and not a slope. */
const WALL = 1.3, STEP = 0.4;

/**
 * Where a falling thing meets the city, from the height interface alone, so the city can be any mesh.
 * It is good to about half a metre; `Skin` finds the exact spot on the visible surface afterwards.
 */
export class CityTrace {
  private readonly heights: Heights;
  private readonly water: (x: number, z: number) => boolean;

  constructor(heights: Heights, water: (x: number, z: number) => boolean) { this.heights = heights; this.water = water; }

  readonly trace = (s: Segment): Contact | null => {
    const h = this.heights, dx = s.x1 - s.x0, dy = s.y1 - s.y0, dz = s.z1 - s.z0;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP));
    let above = s.y0 - h.surface(s.x0, s.z0, s.y0);
    if (above < 0) return above > -0.6 || dy >= 0 ? this.lie(s, 0) : this.stand(s, 0);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, y = s.y0 + dy * t, now = y - h.surface(s.x0 + dx * t, s.z0 + dz * t, s.y0);
      if (now <= 0) {
        const rise = above - now + (dy / steps);
        if (rise > WALL && now < -0.3) return this.stand(s, (i - 0.5) / steps);
        return this.lie(s, (i - 1 + above / (above - now || 1)) / steps);
      }
      above = now;
    }
    return null;
  };

  /** On top of something: the slope comes from the heights around. */
  private lie(s: Segment, t: number): Contact {
    const x = s.x0 + (s.x1 - s.x0) * t, z = s.z0 + (s.z1 - s.z0) * t, at = this.heights.surface(x, z, s.y0);
    // At the edge of a roof one side drops away; the gentler side tells the slope.
    const slope = (a: number, b: number) => { const p = a - at, q = at - b; return Math.abs(p) < Math.abs(q) ? p : q; };
    const nx = -clamp(slope(this.heights.surface(x + 1, z, s.y0), this.heights.surface(x - 1, z, s.y0)));
    const nz = -clamp(slope(this.heights.surface(x, z + 1, s.y0), this.heights.surface(x, z - 1, s.y0)));
    const length = Math.hypot(nx, 1, nz);
    const wet = this.water(x, z) && at - this.heights.ground(x, z) < 0.5;
    return { ...contactAt(s, t, nx / length, 1 / length, nz / length, wet), y: at };
  }

  private stand(s: Segment, t: number): Contact {
    const dx = s.x1 - s.x0, dz = s.z1 - s.z0, length = Math.hypot(dx, dz) || 1;
    return contactAt(s, t, -dx / length, 0, -dz / length);
  }
}

const clamp = (v: number) => Math.min(2, Math.max(-2, v));
