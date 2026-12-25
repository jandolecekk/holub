/** Stretches a special moment. Pure logic. */
const SLOW = 0.28, HOLD = 0.75, REST = 14;

export class SlowMotion {
  /** 1 is ordinary time. */
  pace = 1;
  private left = 0; private rest = 0;

  /** Starts it, unless there was one a moment ago: rare is what makes it special. */
  strike() { if (this.rest <= 0) { this.left = HOLD; this.rest = REST; } }

  /** `seconds` of the clock on the wall, not of the game. */
  update(seconds: number) {
    this.rest = Math.max(0, this.rest - seconds); this.left = Math.max(0, this.left - seconds);
    const to = this.left > 0 ? SLOW : 1;
    // Quick into the moment, softer out of it.
    this.pace += (to - this.pace) * (1 - Math.exp(-(this.left > 0 ? 14 : 5) * seconds));
    if (to === 1 && this.pace > 0.99) this.pace = 1;
  }

  reset() { this.pace = 1; this.left = this.rest = 0; }
}
