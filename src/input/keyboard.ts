import type { Code } from './actions.ts';

/** Both Shift keys are one button; nobody means a different thing by the other one. */
export const sameKey = (code: Code): Code => (code === 'ShiftRight' ? 'ShiftLeft' : code);

/** Keys and mouse buttons that are down now, or went down since the last read. */
export class Buttons {
  private readonly down = new Set<Code>();
  /** Pressed since the last read, so a tap shorter than one frame still counts. */
  private readonly tapped = new Set<Code>();

  press(code: Code) { this.down.add(sameKey(code)); this.tapped.add(sameKey(code)); }
  lift(code: Code) { this.down.delete(sameKey(code)); }
  held(code: Code): boolean { return this.down.has(sameKey(code)); }
  value(code: Code): number { return this.held(code) || this.tapped.has(sameKey(code)) ? 1 : 0; }
  read() { this.tapped.clear(); }
  release() { this.down.clear(); this.tapped.clear(); }
}

/** How strongly keys turn, and how fast that builds up per second. */
const TURN = { soft: { most: 0.65, rate: 2.6 }, medium: { most: 1, rate: Infinity }, sharp: { most: 1.25, rate: Infinity } };

/** Turns the yes or no of a key into a steering value. */
export class KeyTurn {
  private value = 0;

  step(wanted: number, how: keyof typeof TURN, dt: number): number {
    const { most, rate } = TURN[how], target = wanted * most;
    // Letting go is quicker than building up, so a soft turn does not drag on.
    const step = rate === Infinity ? Infinity : rate * (Math.abs(target) < Math.abs(this.value) ? 2.5 : 1) * dt;
    this.value += Math.min(step, Math.max(-step, target - this.value));
    return this.value;
  }

  release() { this.value = 0; }
}
