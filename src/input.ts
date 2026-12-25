/** Keyboard, mouse, gamepad and touch together, turned into actions through the player's own bindings. */
import type { Options } from './game/options.ts';
import { ACTIONS, type Action, type Code, type Side } from './input/actions.ts';
import { capturing } from './input/capture.ts';
import { Buttons, KeyTurn } from './input/keyboard.ts';
import { MENU_CODES, MenuPad } from './input/menu.ts';
import { MouseStick } from './input/mouse.ts';
import { clamp, Pad } from './input/pad.ts';
import { Touch } from './input/touch.ts';
import type { Controls } from './pigeon/flight.ts';

export type Device = 'keys' | 'mouse' | 'pad' | 'touch';

export interface InputHooks {
  /** Settings as they are now. */
  options(): Options;
  /** Steering counts only then; otherwise the gamepad walks through the menus. */
  flying(): boolean;
  /** Actions that happen once per press. Outside the flight only `pause` and `mute` arrive. */
  press(action: Action): void;
  /** How long the restart button has been held, 0 to 1, and 0 when it is let go. */
  holding(action: 'restart', share: number): void;
}

export type Steer = Controls & { land: boolean; lookBack: boolean };

const ONCE: readonly Action[] = ['drop', 'coo', 'centre', 'pause', 'mute'];
const HOLD_MS = 600;

/** Whichever device was used last is in `<html data-input>`. */
export class Input {
  device: Device = 'keys';
  private readonly hooks: InputHooks;
  private readonly buttons = new Buttons(); private readonly keyTurn = new KeyTurn();
  private readonly pad = new Pad(); private readonly menu = new MenuPad();
  private readonly mouse: MouseStick;
  private touch: Touch | null = null;
  private readonly toggled = { dive: false, flap: false };
  private held = 0; private restarted = false;
  private now = 0; private lastRead = 0;
  private flew = false; private captured = false; private byMouse = true;
  private arranged: Options | null = null;

  constructor(hooks: InputHooks) {
    this.hooks = hooks;
    this.mouse = new MouseStick(() => { if (hooks.flying() && hooks.options().mouseSteer) hooks.press('pause'); });
    addEventListener('keydown', (event) => this.keyDown(event));
    addEventListener('keyup', (event) => this.buttons.lift(event.code));
    addEventListener('blur', () => this.release());
    // Several mouse buttons at once arrive only as mouse events, but those also follow a touch.
    addEventListener('pointerdown', (event) => {
      this.byMouse = event.pointerType === 'mouse';
      if (event.pointerType === 'touch') this.use('touch'); else if (this.byMouse) this.use('mouse');
    }, { capture: true });
    addEventListener('mousedown', (event) => this.mouseDown(event));
    addEventListener('mouseup', (event) => this.buttons.lift(`Mouse${event.button}`));
    addEventListener('mousemove', (event) => {
      const { mouseSteer, mouseSpeed } = hooks.options();
      if (!hooks.flying() || !mouseSteer) return;
      if (this.mouse.locked) this.mouse.move(event.movementX, event.movementY, mouseSpeed);
      else if (this.mouse.loose && this.byMouse) this.mouse.point((event.clientX / innerWidth) * 2 - 1, (event.clientY / innerHeight) * 2 - 1, mouseSpeed);
      else return;
      this.use('mouse');
    });
    addEventListener('contextmenu', (event) => { if (this.onPicture(event) && (this.bound('Mouse2', 'keys').length || hooks.options().mouseSteer)) event.preventDefault(); });
    if (matchMedia('(hover: none) and (pointer: coarse)').matches) this.use('touch');
  }

  /** Call every drawn frame, also in menus and in the pause. `now` is in milliseconds. */
  frame(now: number): void {
    const dt = clamp((now - this.now) / 1000, 0.1), flying = this.hooks.flying(), options = this.hooks.options();
    this.now = now;
    if (options !== this.arranged) { this.arranged = options; this.touch?.arrange(options); }
    if (capturing()) { this.captured = true; return; }

    const pressed = this.pad.poll();
    // Whatever is held while a menu opens or closes belongs to the other side and stays silent until let go.
    if (flying !== this.flew || this.captured) { this.flew = flying; this.captured = false; this.release(); pressed.length = 0; }
    if (this.pad.active(options.deadZone)) this.use('pad');
    this.mouse.frame(dt);
    if (!flying) this.mouse.unlock();

    const inMenu = !flying || MenuPad.dialog() !== null;
    for (const code of pressed) if (!inMenu || !MENU_CODES.includes(code)) this.begin(code, 'pad');
    if (inMenu) this.menu.frame(this.pad, pressed, now); else this.menu.release();
    this.holdRestart(now, flying && options.restartHold);
  }

  /** Call once per simulated frame: reading uses up the taps. */
  read(): Steer {
    const options = this.hooks.options(), { invertClimb, invertTurn } = options, dt = clamp((this.now - this.lastRead) / 1000, 0.1);
    this.lastRead = this.now;
    const direction = (inverted: boolean) => (inverted ? -1 : 1);
    const key = (action: Action) => this.strength(action, 'keys', (code) => this.buttons.value(code));
    const stick = (action: Action) => this.strength(action, 'pad', (code) => this.pad.steer(code, options.deadZone, options.stickSpeed));
    const on = (action: Action, touched = 0) => key(action) + this.strength(action, 'pad', (code) => this.pad.value(code)) + touched > 0;
    const { mouse, touch } = this;

    const turn = this.keyTurn.step((key('turnRight') - key('turnLeft')) * direction(invertTurn.keys), options.keyTurn, dt)
      + (stick('turnRight') - stick('turnLeft')) * direction(invertTurn.pad)
      + mouse.turn * direction(invertTurn.mouse) + (touch?.turn ?? 0) * direction(invertTurn.touch);
    const climb = (key('climb') - key('descend')) * direction(invertClimb.keys)
      + (stick('climb') - stick('descend')) * direction(invertClimb.pad)
      + mouse.climb * direction(invertClimb.mouse) + (touch?.climb ?? 0) * direction(invertClimb.touch);
    const steer: Steer = {
      // Only sharp keys go past 1, for a steeper bank than a stick gives.
      turn: clamp(turn, options.keyTurn === 'sharp' ? 1.25 : 1), climb: clamp(climb),
      flap: options.flapToggle ? this.toggled.flap : on('flap', touch?.value('flap')),
      dive: options.diveToggle ? this.toggled.dive : on('dive', touch?.value('dive')),
      land: on('land'), lookBack: on('lookBack'),
    };
    this.buttons.read(); this.pad.read(); touch?.read();
    return this.hooks.flying() ? steer : { turn: 0, climb: 0, flap: false, dive: false, land: false, lookBack: false };
  }

  /** Forgets everything held. Buttons still down count again only after they are let go. */
  release(): void {
    this.buttons.release(); this.keyTurn.release(); this.pad.release(); this.mouse.release(); this.touch?.release();
    this.toggled.dive = this.toggled.flap = false;
  }

  /** Call from the click that starts or continues a flight; browsers allow it only then. */
  lockMouse(): void { if (this.hooks.options().mouseSteer && this.device !== 'touch') this.mouse.lock(); }

  private keyDown(event: KeyboardEvent) {
    if (capturing() || event.metaKey || event.ctrlKey || event.altKey) return;
    if (this.device !== 'keys') this.use('keys');
    const flying = this.hooks.flying();
    if (event.code === 'Escape') {
      if (!flying || event.repeat) return;
      event.preventDefault(); // the same Escape would close the dialog it has just opened
      this.hooks.press('pause');
      return;
    }
    if (flying && this.bound(event.code, 'keys').length) event.preventDefault();
    // A repeat of a key that was down before the flight must not steer.
    if (event.repeat) return;
    this.buttons.press(event.code);
    this.begin(event.code, 'keys');
  }

  private mouseDown(event: MouseEvent) {
    if (capturing() || !this.byMouse || !this.onPicture(event) || !this.hooks.flying()) return;
    const code = `Mouse${event.button}`;
    if (this.hooks.options().mouseSteer && !this.mouse.locked && !this.mouse.loose) { event.preventDefault(); this.lockMouse(); return; }
    if (event.button > 0 && this.bound(code, 'keys').length) event.preventDefault();
    this.buttons.press(code);
    this.begin(code, 'keys');
  }

  private onPicture(event: Event): boolean { return this.hooks.flying() && (event.target as Element | null)?.id === 'view'; }

  /** A button went down: do what happens once, and flip what is switched on and off. */
  private begin(code: Code, side: Side) { for (const action of this.bound(code, side)) this.act(action); }
  private act(action: Action) {
    const { hooks } = this, options = hooks.options(), flying = hooks.flying();
    if (ONCE.includes(action)) { if (flying || action === 'pause' || action === 'mute') hooks.press(action); }
    else if (!flying) return;
    else if (action === 'restart') { if (!options.restartHold) hooks.press('restart'); }
    else if ((action === 'dive' && options.diveToggle) || (action === 'flap' && options.flapToggle)) this.toggled[action] = !this.toggled[action];
  }

  private holdRestart(now: number, wanted: boolean) {
    const { keys, pad } = this.hooks.options().bindings.restart;
    const down = wanted && (keys.some((code) => code !== null && this.buttons.held(code)) || pad.some((code) => code !== null && this.pad.held(code)));
    if (!down) {
      if (this.held && !this.restarted) this.hooks.holding('restart', 0);
      this.held = 0; this.restarted = false;
      return;
    }
    if (this.restarted) return;
    this.held ||= now;
    const share = Math.min(1, (now - this.held) / HOLD_MS);
    this.hooks.holding('restart', share);
    if (share < 1) return;
    this.restarted = true;
    this.hooks.holding('restart', 0);
    this.hooks.press('restart');
  }

  private bound(code: Code, side: Side): Action[] {
    const { bindings } = this.hooks.options(), same = (one: Code | null) => one === code || (one?.startsWith('Shift') === true && code.startsWith('Shift'));
    return ACTIONS.filter((action) => bindings[action][side].some(same));
  }

  private strength(action: Action, side: Side, value: (code: Code) => number): number {
    return Math.max(...this.hooks.options().bindings[action][side].map((code) => (code === null ? 0 : value(code))));
  }

  private use(device: Device) {
    if (device === 'touch' && !this.touch) {
      this.touch = new Touch((name) => this.act(name));
      this.touch.arrange(this.hooks.options());
    }
    if (this.device === device) return;
    this.device = device;
    document.documentElement.dataset.input = device;
    if (this.touch) this.touch.visible = device === 'touch';
  }
}
