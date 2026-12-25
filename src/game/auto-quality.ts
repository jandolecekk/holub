/** Finds a picture the computer can keep up with. The only thing that changes quality by itself. */
import type { Quality } from './options.ts';

export interface Level { pixels: number; quality: Quality }
/** Sharpness goes first, coarser tiles second, shadows last. */
export const LEVELS: readonly Level[] = [
  { pixels: 1.5, quality: 'high' }, { pixels: 1.25, quality: 'high' }, { pixels: 1, quality: 'high' },
  { pixels: 1, quality: 'medium' }, { pixels: 0.85, quality: 'medium' }, { pixels: 0.75, quality: 'low' },
];

const FRAMES = 90, PAUSE = 250, BAD = 2, GOOD = 6, CAREFUL = 18;

export class AutoQuality {
  private index: number;
  private times: number[] = []; private bad = 0; private good = 0;
  private readonly failed = new Set<number>();

  constructor(start = 0) { this.index = start; }

  get level(): Level { return LEVELS[this.index]; }

  /** Forgets the frames so far, for example after loading or a pause. */
  restart() { this.times = []; this.bad = this.good = 0; }

  /** Feed every drawn frame and the time it should take. Returns the new level when it changes. */
  sample(ms: number, target: number): Level | null {
    if (!(ms > 0) || ms > PAUSE) return null;
    this.times.push(ms);
    if (this.times.length < FRAMES) return null;
    const slow = this.times.sort((a, b) => a - b)[Math.floor(FRAMES * 0.75)];
    this.times = [];
    // Between the two limits is fine: neither worth a step down nor proof of spare time.
    this.bad = slow > target * 1.25 ? this.bad + 1 : 0;
    this.good = slow < target * 1.08 ? this.good + 1 : 0;
    if (this.bad >= BAD && this.index < LEVELS.length - 1) { this.failed.add(this.index); return this.move(1); }
    if (this.index > 0 && this.good >= (this.failed.has(this.index - 1) ? CAREFUL : GOOD)) return this.move(-1);
    return null;
  }

  private move(step: number): Level { this.index += step; this.restart(); return this.level; }
}
