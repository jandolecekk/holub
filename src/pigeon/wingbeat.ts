/** Timing of the wings. Pure logic: no rendering, so it runs in tests. */
const TURN = Math.PI * 2;
/** Share of a beat spent pushing down. Under one half makes the push quick and the recovery slow. */
export const DOWNSTROKE = 0.42;
const LAG = Math.PI * (0.5 - DOWNSTROKE), WARP = LAG / Math.cos(LAG);

/** Even phase in, uneven phase out: the sine of the result is the height of the wing, falling between a quarter and three quarters of a turn. */
export const warp = (phase: number) => phase - WARP * Math.sin(phase);

/** Where the wing is within a beat. Angles in radians. */
export interface Stroke {
  /** Whole wing up, hand against the arm, and the wing swung forwards. */
  lift: number; bend: number; forward: number;
  /** Trailing edge blown up (+) or hanging (-), and tips bent up by the load. */
  flex: number; curl: number;
  /** 0 to 1: wrist folded and primaries apart, on the way up only. */
  tuck: number;
}

/** `strength` fades the beat in and out, `reach` is how far up and down it goes, in radians. */
export function stroke(out: Stroke, phase: number, strength: number, reach: number): Stroke {
  const s = warp(phase), sin = Math.sin(s), cos = Math.cos(s), push = Math.max(0, -cos);
  out.lift = strength * reach * (sin * 0.95 + 0.13);
  // The hand lags behind the arm, so it hangs on the way up and flicks over at the top.
  out.bend = strength * reach * (Math.sin(s - 0.95) * 0.4 - 0.05);
  out.forward = strength * reach * (0.08 - sin * 0.24);
  out.flex = strength * -Math.cos(s - 0.4) * 0.42;
  out.curl = strength * push * (0.12 + reach * 0.2);
  // Folds right after the bottom and is open again at the top.
  out.tuck = strength * Math.max(0, Math.cos(s + 0.25)) ** 1.5;
  return out;
}

/** Whole beats in a burst and seconds of rest between two, shortest and longest. */
export const BURST = { beats: [4, 8], glide: [0.45, 1.15] } as const;
/** Level enough to rest between bursts: easier to stay in than to get in, so it never flickers. */
const LEVEL = { enter: { pitch: 0.32, speed: 15.5 }, leave: { pitch: 0.42, speed: 13 } };
/** Slowest beat, and how fast a wing that just stopped swings out, in radians per second. */
const SLOWEST = 16, COAST = 9;

/** Decides when the wings beat and when they rest. Only for the eye: the simulation keeps pushing. */
export class Flapper {
  /** Even phase of the current beat, 0 to a whole turn, starting halfway up. */
  phase = 0;
  /** 0 gliding, 1 beating. */
  strength = 0;
  beating = false;
  /** Beats begun so far, for the sound. */
  beats = 0;
  private left = 0; private rest = 0; private level = false; private before = 0;
  private seed: number;

  constructor(seed = 7) { this.seed = seed; }

  /** `advance` is how far the simulated phase moved, `beat` the seconds left of the flap button, `busy` rules out any rest. */
  update(dt: number, advance: number, beat: number, pitch: number, speed: number, busy: boolean) {
    if (!(dt > 0)) return;
    const wanted = beat > 0 || busy, limit = this.level ? LEVEL.leave : LEVEL.enter;
    this.level = !busy && pitch < limit.pitch && speed > limit.speed;
    // A new press never waits for the end of a rest.
    this.rest = wanted && this.level && beat <= this.before ? this.rest - dt : 0;
    this.before = beat;
    if (wanted && !this.beating && this.rest <= 0) {
      this.beating = true; this.beats++;
      this.left = BURST.beats[0] + Math.floor(this.random() * (BURST.beats[1] - BURST.beats[0] + 1));
      if (this.strength < 0.3) this.phase = 0;
    }
    if (this.beating) {
      this.phase += Math.max(advance, SLOWEST * dt);
      if (!this.level) this.left = Math.max(this.left, 2);
      while (this.phase >= TURN) {
        this.phase -= TURN; this.left--;
        // Beats are never cut short, so even a tap is a whole one.
        if (wanted && !(this.level && this.left <= 0)) { this.beats++; continue; }
        this.beating = false;
        this.rest = wanted ? BURST.glide[0] + this.random() * (BURST.glide[1] - BURST.glide[0]) : 0;
      }
    } else this.phase = this.strength < 0.01 ? 0 : (this.phase + COAST * this.strength * dt) % TURN;
    this.strength += ((this.beating ? 1 : 0) - this.strength) * (1 - Math.exp(-(this.beating ? 20 : 8) * dt));
  }

  reset() { this.phase = this.strength = this.left = this.rest = this.before = 0; this.beating = this.level = false; }

  /** Repeatable, so the same flight always looks the same. */
  private random() { return (this.seed = (this.seed * 16807) % 2147483647) / 2147483647; }
}

export interface Spring { x: number; v: number }

/** A weight on a spring, solved exactly, so the frame rate does not matter. `stiffness` in radians per second, `damping` under 1 swings over a little. */
export function spring(s: Spring, target: number, stiffness: number, damping: number, dt: number): number {
  const drag = stiffness * damping, swing = stiffness * Math.sqrt(1 - damping * damping), off = s.x - target, fade = Math.exp(-drag * dt);
  const cos = Math.cos(swing * dt), sin = Math.sin(swing * dt), b = (s.v + drag * off) / swing;
  s.x = target + fade * (off * cos + b * sin);
  s.v = fade * (s.v * cos - (drag * b + swing * off) * sin);
  return s.x;
}
