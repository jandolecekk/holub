/** Waits for the player to press the button they want to use. */
import type { Code, Side } from './actions.ts';
import { allowed } from './bindings.ts';
import { sameKey } from './keyboard.ts';
import { findPad, readPad, restOf } from './pad.ts';

/** How far an axis has to go before it is a choice and not a wobble. */
const CHOSEN = 0.6;
const EVENTS = ['keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'contextmenu'];

let busy = false;
/** True while waiting, and until the chosen button is let go, so nothing else reacts to it. */
export const capturing = (): boolean => busy;

let letter: string | null = null;
/** The letter printed on the last chosen key, if it has one. */
export const lastLetter = (): string | null => letter;

const printed = (key: string | undefined) => (key && [...key].length === 1 && key.trim() ? key.toLocaleUpperCase('cs') : null);
const nextFrame = (run: () => void) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else setTimeout(run, 16); };

/**
 * The next button pressed on the given side, or null after Escape or an abort.
 * While waiting for a key every click counts as a choice, so a cancel button cannot be clicked; Escape is the way out.
 */
export function captureInput(side: Side, signal: AbortSignal): Promise<Code | null> {
  if (signal.aborted || busy) return Promise.resolve(null);
  busy = true; letter = null;
  return new Promise((resolve) => {
    let chosen = false;
    const finish = (code: Code | null, held: boolean) => {
      if (chosen) return;
      chosen = true;
      signal.removeEventListener('abort', abort);
      if (!held) stop();
      resolve(code);
    };
    const stop = () => { for (const type of EVENTS) removeEventListener(type, listen, { capture: true }); removeEventListener('blur', leave); busy = false; };
    const abort = () => finish(null, false);
    /** Without the window nobody tells us that the button went up. */
    const leave = () => { finish(null, false); if (busy) stop(); };

    const listen = (event: Event) => {
      const key = event as KeyboardEvent, mouse = event as MouseEvent, isKey = event.type.startsWith('key');
      if (side === 'pad' && !isKey) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (chosen) {
        // The click and the menu follow just after the button goes up.
        if (event.type === 'keyup' || event.type === 'mouseup') setTimeout(stop, 30);
        return;
      }
      if (event.type === 'keydown' && !key.repeat) {
        if (key.code === 'Escape') { finish(null, true); return; }
        const code = sameKey(key.code);
        if (side === 'pad' || key.ctrlKey || key.altKey || key.metaKey || !allowed(code, side)) return;
        letter = printed(key.key);
        finish(code, true);
      } else if (event.type === 'mousedown' && allowed(`Mouse${mouse.button}`, side)) finish(`Mouse${mouse.button}`, true);
    };
    for (const type of EVENTS) addEventListener(type, listen, { capture: true });
    addEventListener('blur', leave);
    signal.addEventListener('abort', abort);
    if (side === 'pad') watchPad((code) => finish(code, false), () => chosen);
  });
}

/** A gamepad has no events, so look every frame. A button already down has to be let go first. */
function watchPad(found: (code: Code) => void, done: () => boolean) {
  let id = '', rest: number[] = [];
  const free = new Set<Code>();
  const look = () => {
    if (done()) return;
    const pad = findPad();
    if (pad) {
      if (pad.id !== id) { id = pad.id; rest = restOf(pad); free.clear(); }
      const values = readPad(pad, rest);
      const codes = [...pad.buttons.map((_, i) => `Pad${i}`), ...pad.axes.flatMap((_, i) => [`Axis${i}-`, `Axis${i}+`])];
      for (const code of codes) {
        const value = values.get(code) ?? 0;
        if (value < 0.3) free.add(code);
        else if (value > CHOSEN && free.has(code) && allowed(code, 'pad')) { found(code); return; }
      }
    }
    nextFrame(look);
  };
  look();
}
