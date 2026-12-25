/** Finds a picture the computer can keep up with. The only thing that changes quality by itself. */
import type { Quality } from './options.ts';

export interface Level { pixels: number; quality: Quality }
/** Sharpness goes first, coarser tiles second, shadows last. */
export const LEVELS: readonly Level[] = [
  { pixels: 1.5, quality: 'high' }, { pixels: 1.25, quality: 'high' }, { pixels: 1, quality: 'high' },
  { pixels: 1, quality: 'medium' }, { pixels: 0.85, quality: 'medium' }, { pixels: 0.75, quality: 'low' },
];

/** Where a phone or a small computer starts. If it can do more, it gets there by itself. */
export const WEAK_START = 3;

/** A window is this many frames, or this many ms on a computer so slow that the frames would take too long to come. */
const FRAMES = 90, WINDOW = 4000, ENOUGH = 12;
const PAUSE = 600, BAD = 2, GOOD = 6, CAREFUL = 18;

export class AutoQuality {
  private index: number;
  private times: number[] = []; private spent = 0; private bad = 0; private good = 0;
  private readonly failed = new Set<number>();

  constructor(start = 0) { this.index = start; }

  get level(): Level { return LEVELS[this.index]; }

  /** Forgets the frames so far, for example after loading or a pause. */
  restart() { this.times = []; this.spent = this.bad = this.good = 0; }

  /** Feed every drawn frame and the time it should take. Returns the new level when it changes. */
  sample(ms: number, target: number): Level | null {
    if (!(ms > 0) || ms > PAUSE) return null;
    this.times.push(ms); this.spent += ms;
    if (this.times.length < FRAMES && (this.spent < WINDOW || this.times.length < ENOUGH)) return null;
    const slow = this.times.sort((a, b) => a - b)[Math.floor(this.times.length * 0.75)];
    this.times = []; this.spent = 0;
    // Hopelessly slow: no second look, and two steps at once.
    const last = LEVELS.length - 1;
    if (slow > target * 3 && this.index < last) { this.failed.add(this.index); return this.move(Math.min(2, last - this.index)); }
    // Between the two limits is fine: neither worth a step down nor proof of spare time.
    this.bad = slow > target * 1.25 ? this.bad + 1 : 0;
    this.good = slow < target * 1.08 ? this.good + 1 : 0;
    if (this.bad >= BAD && this.index < last) { this.failed.add(this.index); return this.move(1); }
    if (this.index > 0 && this.good >= (this.failed.has(this.index - 1) ? CAREFUL : GOOD)) return this.move(-1);
    return null;
  }

  private move(step: number): Level { this.index += step; this.restart(); return this.level; }
}
