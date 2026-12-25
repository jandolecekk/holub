/** Skips animation frames above a limit. */
const EARLY = 2.5;

export class FrameLimit {
  private next = -Infinity;

  /** Should the frame at this time (ms) be drawn? A limit of 0 draws them all. */
  due(now: number, limit: number): boolean {
    if (limit <= 0) { this.next = -Infinity; return true; }
    const interval = 1000 / limit;
    // A little early still counts, or a 60 Hz screen that jitters would lose every other frame.
    if (now < this.next - EARLY && this.next - now < interval * 2) return false;
    if (now - this.next > interval) this.next = now;
    this.next = Math.min(this.next, now) + interval;
    return true;
  }
}
