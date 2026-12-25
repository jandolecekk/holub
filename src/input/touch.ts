import type { Options } from '../game/options.ts';
import { texts } from '../ui/texts/index.ts';
import { deadZone } from './pad.ts';

export type TouchButton = 'drop' | 'dive' | 'flap';
const BUTTONS: TouchButton[] = ['drop', 'dive', 'flap'];
const REACH = 52;

/** A stick wherever the steering thumb lands, and three buttons under the other one. */
export class Touch {
  turn = 0; climb = 0;
  private readonly down = new Set<TouchButton>();
  private readonly tapped = new Set<TouchButton>();
  private readonly root = document.createElement('div');
  private readonly press: (button: TouchButton) => void;
  private letGo = () => {};

  constructor(press: (button: TouchButton) => void) {
    this.press = press;
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    this.root.id = 'touch';
    this.root.innerHTML = `<div class="area"><div class="ring"><div class="knob"></div></div></div><div class="buttons">${BUTTONS.map((name) => `<button data-press="${name}" tabindex="-1"></button>`).join('')}</div>`;
    document.body.append(this.root);
    // Touches on the controls must not reach the game as mouse clicks, which would drop.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'contextmenu']) {
      this.root.addEventListener(type, (event) => {
        event.stopPropagation();
        if (event.cancelable && type !== 'pointerdown') event.preventDefault();
      }, { passive: false });
    }
    this.buildStick();
    for (const name of BUTTONS) this.buildButton(name);
  }

  set visible(on: boolean) { this.root.hidden = !on; }

  /** Size, side and words follow the settings. */
  arrange({ touchSize, touchHand, assist }: Options) {
    this.root.style.setProperty('--size', String(touchSize));
    this.root.classList.toggle('left', touchHand === 'left');
    const words = texts().touch;
    for (const name of BUTTONS) this.button(name).textContent = words[name];
    // With full help the pigeon flaps by itself.
    this.button('flap').hidden = assist === 'full';
  }

  value(name: TouchButton): number { return this.down.has(name) || this.tapped.has(name) ? 1 : 0; }
  read() { this.tapped.clear(); }
  release() {
    this.letGo(); this.down.clear(); this.tapped.clear();
    for (const name of BUTTONS) this.button(name).classList.remove('held');
  }

  private button(name: TouchButton) { return this.root.querySelector<HTMLButtonElement>(`[data-press=${name}]`)!; }

  private buildButton(name: TouchButton) {
    const button = this.button(name);
    const lift = () => { this.down.delete(name); button.classList.remove('held'); };
    button.addEventListener('pointerdown', (event) => {
      button.setPointerCapture(event.pointerId);
      this.down.add(name); this.tapped.add(name); button.classList.add('held');
      this.press(name);
    });
    button.addEventListener('pointerup', lift); button.addEventListener('pointercancel', lift);
  }

  private buildStick() {
    const [area, ring, knob] = ['.area', '.ring', '.knob'].map((selector) => this.root.querySelector<HTMLElement>(selector)!);
    let finger = -1, startX = 0, startY = 0;
    const move = (x: number, y: number) => {
      const dx = x - startX, dy = y - startY, far = Math.max(1, Math.hypot(dx, dy) / REACH);
      this.turn = deadZone(dx / far / REACH, 0.12); this.climb = -deadZone(dy / far / REACH, 0.12);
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
    this.letGo = () => {
      finger = -1; this.turn = this.climb = 0;
      ring.classList.remove('held'); ring.style.left = ring.style.top = knob.style.transform = '';
    };
    for (const type of ['pointerup', 'pointercancel'] as const) area.addEventListener(type, (event) => { if (event.pointerId === finger) this.letGo(); });
  }
}

const STYLE = `
#touch { --size: 1; position: fixed; inset: 0; pointer-events: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
#touch[hidden], #touch button[hidden] { display: none; }
#touch .area { position: absolute; left: 0; bottom: 0; width: 48%; height: 62%; pointer-events: auto; touch-action: none; }
#touch .ring { position: absolute; left: calc(env(safe-area-inset-left) + 92px); top: calc(100% - 118px); width: 112px; height: 112px; margin: -56px; border: 1px solid #fff5e880; border-radius: 50%; background: #17111a4d; opacity: 0.8; pointer-events: none; }
#touch .ring.held { opacity: 1; }
#touch .knob { width: 46px; height: 46px; margin: 32px; border-radius: 50%; background: #fff5e8c4; }
#touch .buttons { position: absolute; right: calc(env(safe-area-inset-right) + 18px); bottom: 84px; width: calc(196px * var(--size)); height: calc(176px * var(--size)); }
#touch button { position: absolute; padding: 0; border: 1px solid #fff5e899; border-radius: 50%; background: #17111a99; color: #fff5e8; font: 400 calc(15px * var(--size))/1.1 var(--text, sans-serif); pointer-events: auto; touch-action: none; }
#touch button.held { background: #fff5e8; color: #17111a; }
#touch [data-press=flap] { right: 0; bottom: 0; width: calc(98px * var(--size)); height: calc(98px * var(--size)); }
#touch [data-press=dive] { right: calc(108px * var(--size)); bottom: calc(4px * var(--size)); width: calc(80px * var(--size)); height: calc(80px * var(--size)); }
#touch [data-press=drop] { right: calc(62px * var(--size)); bottom: calc(98px * var(--size)); width: calc(78px * var(--size)); height: calc(78px * var(--size)); }
#touch.left .area { left: auto; right: 0; }
#touch.left .ring { left: calc(100% - env(safe-area-inset-right) - 92px); }
#touch.left .buttons { right: auto; left: calc(env(safe-area-inset-left) + 18px); }
#touch.left [data-press=flap] { right: auto; left: 0; }
#touch.left [data-press=dive] { right: auto; left: calc(108px * var(--size)); }
#touch.left [data-press=drop] { right: auto; left: calc(62px * var(--size)); }
/* Without the flap button the dive moves under the thumb. */
#touch .buttons:has([data-press=flap][hidden]) [data-press=dive] { right: 0; left: auto; }
#touch.left .buttons:has([data-press=flap][hidden]) [data-press=dive] { left: 0; right: auto; }`;
