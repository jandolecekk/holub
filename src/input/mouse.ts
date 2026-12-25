import { clamp } from './pad.ts';

/** Pixels of movement that push the made-up stick all the way. */
const REACH = 260;
/** Share of the push lost per second. */
const SPRING = 1.3;

/** Steers by moving the mouse. The browser holds the pointer still and reports only the movement. */
export class MouseStick {
  turn = 0; climb = 0;
  private readonly onLost: () => void;

  constructor(onLost: () => void) {
    this.onLost = onLost;
    globalThis.document?.addEventListener?.('pointerlockchange', () => { if (!this.locked) { this.release(); this.onLost(); } });
  }

  get locked(): boolean { const { pointerLockElement } = document; return !!pointerLockElement && pointerLockElement.id === 'view'; }

  /** Only a click may ask for this. It can be refused, for one right after Escape; the next click tries again. */
  lock() {
    const canvas = document.getElementById('view');
    if (this.locked || !canvas?.requestPointerLock) return;
    try { void Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch { /* refused */ }
  }
  unlock() { if (this.locked) document.exitPointerLock?.(); }

  move(dx: number, dy: number, speed: number) {
    this.turn = clamp(this.turn + (dx * speed) / REACH);
    this.climb = clamp(this.climb - (dy * speed) / REACH);
  }

  frame(dt: number) { const keep = Math.exp(-SPRING * dt); this.turn *= keep; this.climb *= keep; }
  release() { this.turn = this.climb = 0; }
}
