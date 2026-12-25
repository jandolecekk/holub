import type { Code } from './actions.ts';

export const clamp = (v: number, most = 1) => Math.min(most, Math.max(-most, v));

/** Ignores the wobble around the middle of a stick, then runs smoothly from 0 to 1. */
export function deadZone(v: number, dead = 0.16): number {
  const size = Math.abs(v);
  return size <= dead ? 0 : Math.sign(v) * Math.min(1, (size - dead) / (1 - dead));
}

/** A push of an axis that counts as pressing a button. */
const PUSHED = 0.5;

/** The gamepad to listen to: one with a known layout if there is any. */
export function findPad(): Gamepad | null {
  const pads = [...(globalThis.navigator?.getGamepads?.() ?? [])].filter((pad): pad is Gamepad => !!pad?.connected);
  return pads.find((pad) => pad.mapping === 'standard') ?? pads[0] ?? null;
}

/** Some pads report triggers as axes that rest at one end. */
export const restOf = (pad: Gamepad): number[] => pad.axes.map((v) => (pad.mapping !== 'standard' && Math.abs(v) > 0.95 ? Math.sign(v) : 0));

/** Everything on the pad by code, 0 to 1. Buttons are 0 or 1, axis halves are analogue without a dead zone. */
export function readPad(pad: Pick<Gamepad, 'axes' | 'buttons'>, rest: readonly number[] = []): Map<Code, number> {
  const values = new Map<Code, number>();
  pad.buttons.forEach((button, i) => { if (button.pressed || button.value > 0.35) values.set(`Pad${i}`, 1); });
  pad.axes.forEach((v, i) => {
    const middle = rest[i] ?? 0, away = v - middle;
    if (away > 0.01) values.set(`Axis${i}+`, Math.min(1, away / (1 - middle)));
    if (away < -0.01) values.set(`Axis${i}-`, Math.min(1, -away / (1 + middle)));
  });
  return values;
}

/** Follows one gamepad from frame to frame. */
export class Pad {
  private id = ''; private rest: number[] = [];
  private values = new Map<Code, number>();
  private readonly on = new Set<Code>();
  private readonly tapped = new Set<Code>();
  /** Held while a menu opened or closed: silent until let go. */
  private readonly blocked = new Set<Code>();

  /** Reads the pad and returns the codes pressed since the last frame. */
  poll(): Code[] {
    const pad = findPad(), id = pad ? `${pad.index} ${pad.id}` : '';
    if (id !== this.id) { this.id = id; this.rest = pad ? restOf(pad) : []; this.on.clear(); this.tapped.clear(); this.blocked.clear(); }
    this.values = pad ? readPad(pad, this.rest) : new Map();
    const pressed: Code[] = [];
    for (const code of [...this.on, ...this.blocked]) if (!this.pushed(code)) { this.on.delete(code); this.blocked.delete(code); }
    for (const code of this.values.keys()) {
      if (!this.pushed(code) || this.on.has(code) || this.blocked.has(code)) continue;
      this.on.add(code); this.tapped.add(code); pressed.push(code);
    }
    return pressed;
  }

  /** Is anybody holding this pad? */
  active(dead: number): boolean {
    for (const [code, v] of this.values) if (code.startsWith('Pad') || v > Math.max(dead, 0.2)) return true;
    return false;
  }

  held(code: Code): boolean { return this.on.has(code); }
  /** For actions that are on or off. */
  value(code: Code): number { return this.on.has(code) || this.tapped.has(code) ? 1 : 0; }
  /** For steering: axes run smoothly, buttons are all or nothing. */
  steer(code: Code, dead: number, speed: number): number {
    if (this.blocked.has(code)) return 0;
    return code.startsWith('Axis') ? Math.min(1, deadZone(this.values.get(code) ?? 0, dead) * speed) : this.value(code);
  }

  read() { this.tapped.clear(); }
  release() {
    for (const code of this.values.keys()) if (this.pushed(code)) this.blocked.add(code);
    this.on.clear(); this.tapped.clear();
  }

  private pushed(code: Code): boolean { return (this.values.get(code) ?? 0) >= PUSHED; }
}
