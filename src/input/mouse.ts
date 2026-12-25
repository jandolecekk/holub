import { clamp } from './pad.ts';

/** Pixels of movement that push the made-up stick all the way. */
const REACH = 260;
/** Share of the push lost per second. */
const SPRING = 1.3;

/** A browser that has not caught the mouse by then will not do it. */
const PATIENCE_MS = 700;
/** Right after Escape every browser refuses for a moment, which says nothing about later. */
const AFTER_ESCAPE_MS = 1500;

/**
 * Steers by moving the mouse. The browser holds the pointer still and reports only the movement.
 * Where it refuses to, the pigeon follows the pointer instead: the further from the middle, the harder it turns.
 */
export class MouseStick {
  turn = 0; climb = 0;
  /** True when the browser does not hold the mouse. */
  loose = false;
  private lostAt = -Infinity;
  private readonly onLost: () => void;

  constructor(onLost: () => void) {
    this.onLost = onLost;
    globalThis.document?.addEventListener?.('pointerlockchange', () => { if (this.locked) { this.loose = false; return; }
      this.lostAt = performance.now();
      this.release(); this.onLost();
    });
  }

  get locked(): boolean { const { pointerLockElement } = document; return !!pointerLockElement && pointerLockElement.id === 'view'; }

  /** Only a click may ask for this. It can be refused, for one right after Escape; the next click tries again. */
  lock() {
    const canvas = document.getElementById('view');
    if (this.locked) return;
    if (!canvas?.requestPointerLock) { this.loose = true; return; }
    const asked = performance.now(), check = () => { if (!this.locked && asked - this.lostAt > AFTER_ESCAPE_MS) this.loose = true; };
    try { void Promise.resolve(canvas.requestPointerLock()).catch(check); setTimeout(check, PATIENCE_MS); } catch { check(); }
  }
  unlock() { if (this.locked) document.exitPointerLock?.(); }

  move(dx: number, dy: number, speed: number) {
    this.turn = clamp(this.turn + (dx * speed) / REACH);
    this.climb = clamp(this.climb - (dy * speed) / REACH);
  }

  /** Where the pointer is, -1 to 1 from the middle of the picture. */
  point(x: number, y: number, speed: number) {
    const pull = (v: number) => clamp(Math.sign(v) * Math.max(0, Math.abs(v) - 0.08) * 1.4 * speed);
    this.turn = pull(x); this.climb = -pull(y);
  }

  frame(dt: number) { if (this.loose) return; const keep = Math.exp(-SPRING * dt); this.turn *= keep; this.climb *= keep; }
  release() { this.turn = this.climb = 0; }
}
