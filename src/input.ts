import type { Controls } from './pigeon/flight.ts';

export type Device = 'keys' | 'pad' | 'touch';

/** Part 3 listens for this key to drop, so every other device presses it too. */
const DROP = 'KeyE';
const pressDrop = (down: boolean) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code: DROP, key: 'e', bubbles: true }));

const clamp = (v: number) => Math.min(1, Math.max(-1, v));

/** Ignores the wobble around the middle of a stick, then runs smoothly from 0 to 1. */
export function deadZone(v: number, dead = 0.16): number {
  const size = Math.abs(v);
  return size <= dead ? 0 : Math.sign(v) * Math.min(1, (size - dead) / (1 - dead));
}

export interface PadState extends Controls { drop: boolean; restart: boolean; active: boolean }

/** Standard layout: left stick or cross steers, A flaps, B or right trigger dives, X or right bumper drops, Back restarts. */
export function readPad(pad: Pick<Gamepad, 'axes' | 'buttons'>): PadState {
  const on = (...ids: number[]) => ids.some((id) => pad.buttons[id]?.pressed || (pad.buttons[id]?.value ?? 0) > 0.35);
  const cross = (plus: number, minus: number) => (on(plus) ? 1 : 0) - (on(minus) ? 1 : 0);
  const state = {
    turn: clamp(deadZone(pad.axes[0] ?? 0) + cross(15, 14)), climb: clamp(-deadZone(pad.axes[1] ?? 0) + cross(12, 13)),
    flap: on(0), dive: on(1, 7), drop: on(2, 5), restart: on(8),
  };
  return { ...state, active: state.turn !== 0 || state.climb !== 0 || state.flap || state.dive || state.drop || state.restart };
}

/** Keyboard, gamepad and touch together. Whichever was used last is in `<html data-input>`. */
export class Input {
  private readonly down = new Set<string>();
  /** Pressed since the last read, so a tap shorter than one frame still counts. */
  private readonly tapped = new Set<string>();
  private readonly stick = { turn: 0, climb: 0 };
  private padDrop = false; private padRestart = false;
  private touch: HTMLElement | null = null;
  private readonly onReset: () => void;
  device: Device = 'keys';

  constructor(onReset: () => void) {
    this.onReset = onReset;
    addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.isTrusted) this.use('keys');
      if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
      if (event.code === 'KeyR' && !event.repeat) onReset();
      this.press(event.code);
    });
    addEventListener('keyup', (event) => this.down.delete(event.code));
    addEventListener('blur', () => { this.down.clear(); this.stick.turn = this.stick.climb = 0; });
    addEventListener('pointerdown', (event) => { if (event.pointerType === 'touch') this.use('touch'); }, { capture: true });
    if (matchMedia('(hover: none) and (pointer: coarse)').matches) this.use('touch');
  }

  /** Call once per simulated frame: reading uses up the taps. */
  read(): Controls {
    const held = (...codes: string[]) => (codes.some((code) => this.down.has(code) || this.tapped.has(code)) ? 1 : 0);
    const pad = this.pollPad();
    const controls = {
      turn: clamp(held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + this.stick.turn + (pad?.turn ?? 0)),
      climb: clamp(held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown') + this.stick.climb + (pad?.climb ?? 0)),
      flap: held('Space', 'TouchFlap') === 1 || !!pad?.flap,
      dive: held('ShiftLeft', 'ShiftRight', 'TouchDive') === 1 || !!pad?.dive,
    };
    this.tapped.clear();
    return controls;
  }

  private press(code: string) { this.down.add(code); this.tapped.add(code); }

  private use(device: Device) {
    if (device === 'touch') this.touch ??= this.buildTouch();
    if (this.device === device) return;
    this.device = device;
    document.documentElement.dataset.input = device;
    if (this.touch) this.touch.hidden = device !== 'touch';
  }

  private pollPad(): PadState | null {
    const pad = navigator.getGamepads?.().find((one) => one?.connected && one.mapping === 'standard') ?? navigator.getGamepads?.().find((one) => one?.connected);
    if (!pad) {
      if (this.padDrop) pressDrop(this.padDrop = false);
      return null;
    }
    const state = readPad(pad);
    if (state.active) this.use('pad');
    if (state.drop !== this.padDrop) pressDrop(this.padDrop = state.drop);
    if (state.restart && !this.padRestart) this.onReset();
    this.padRestart = state.restart;
    return state;
  }

  /** A stick wherever the left thumb lands, and three buttons under the right one. */
  private buildTouch(): HTMLElement {
    const style = document.createElement('style');
    style.textContent = TOUCH_STYLE;
    document.head.append(style);
    const root = document.createElement('div');
    root.id = 'touch';
    root.innerHTML = `<div class="area"><div class="ring"><div class="knob"></div></div></div>
      <div class="buttons"><button data-press="drop" aria-label="Pustit bobek">💩</button><button data-press="TouchDive">střemhlav</button><button data-press="TouchFlap">mávat</button></div>`;
    document.body.append(root);

    const area = root.querySelector<HTMLElement>('.area')!, ring = root.querySelector<HTMLElement>('.ring')!, knob = root.querySelector<HTMLElement>('.knob')!;
    // Touches on the controls must not reach the game as mouse clicks, which would drop.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'contextmenu']) root.addEventListener(type, (event) => {
      event.stopPropagation(); if (event.cancelable && type !== 'pointerdown') event.preventDefault();
    }, { passive: false });

    const REACH = 52;
    let finger = -1, startX = 0, startY = 0;
    const move = (x: number, y: number) => {
      const dx = x - startX, dy = y - startY, far = Math.max(1, Math.hypot(dx, dy) / REACH);
      this.stick.turn = deadZone(dx / far / REACH, 0.12); this.stick.climb = -deadZone(dy / far / REACH, 0.12);
      knob.style.transform = `translate(${dx / far}px, ${dy / far}px)`;
    };
    area.addEventListener('pointerdown', (event) => {
      if (finger !== -1) return;
      finger = event.pointerId; startX = event.clientX; startY = event.clientY;
      area.setPointerCapture(finger);
      const box = area.getBoundingClientRect();
      ring.style.left = `${startX - box.left}px`; ring.style.top = `${startY - box.top}px`;
      ring.classList.add('held'); move(startX, startY);
    });
    area.addEventListener('pointermove', (event) => { if (event.pointerId === finger) move(event.clientX, event.clientY); });
    const release = (event: PointerEvent) => {
      if (event.pointerId !== finger) return;
      finger = -1; this.stick.turn = this.stick.climb = 0;
      ring.classList.remove('held'); ring.style.left = ring.style.top = knob.style.transform = '';
    };
    area.addEventListener('pointerup', release); area.addEventListener('pointercancel', release);

    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-press]')) {
      const code = button.dataset.press!;
      const set = (down: boolean) => {
        button.classList.toggle('held', down);
        if (code === 'drop') pressDrop(down); else if (down) this.press(code); else this.down.delete(code);
      };
      button.addEventListener('pointerdown', (event) => { button.setPointerCapture(event.pointerId); set(true); });
      button.addEventListener('pointerup', () => set(false)); button.addEventListener('pointercancel', () => set(false));
    }
    return root;
  }
}

const TOUCH_STYLE = `
#touch { position: fixed; inset: 0; pointer-events: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
#touch[hidden] { display: none; }
#touch .area { position: absolute; left: 0; bottom: 0; width: 48%; height: 62%; pointer-events: auto; touch-action: none; }
#touch .ring { position: absolute; left: max(92px, calc(env(safe-area-inset-left) + 92px)); top: calc(100% - 118px); width: 112px; height: 112px; margin: -56px; border-radius: 50%; border: 2px solid #fff6; background: #2b213033; opacity: 0.7; pointer-events: none; }
#touch .ring.held { opacity: 1; }
#touch .knob { width: 48px; height: 48px; margin: 32px; border-radius: 50%; background: #fff4e2cc; }
#touch .buttons { position: absolute; right: calc(env(safe-area-inset-right) + 18px); bottom: 62px; width: 196px; height: 176px; }
#touch button { position: absolute; border: 2px solid #fff6; border-radius: 50%; background: #2b213080; color: #fff4e2; font: 600 13px/1 system-ui, sans-serif; pointer-events: auto; touch-action: none; }
#touch button.held { background: #e07a3ccc; }
#touch [data-press=TouchFlap] { right: 0; bottom: 0; width: 98px; height: 98px; font-size: 16px; }
#touch [data-press=TouchDive] { right: 108px; bottom: 4px; width: 80px; height: 80px; }
#touch [data-press=drop] { right: 68px; bottom: 98px; width: 70px; height: 70px; font-size: 26px; }
html[data-input=touch] #help { display: none; }`;
