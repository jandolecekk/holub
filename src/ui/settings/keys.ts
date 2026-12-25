/** The table where every action gets its buttons. */
import { ACTIONS, type Action, type Code, type Side, type SlotIndex } from '../../input/actions.ts';
import { allowed, assign, clear, presetBindings, resetAction, takenBy, type Place } from '../../input/bindings.ts';
import { lastLetter } from '../../input/capture.ts';
import { inputName, type NameOptions } from '../../input/names.ts';
import { getOptions, setOptions } from '../../game/settings.ts';
import type { Options } from '../../game/options.ts';
import { language, texts } from '../texts/index.ts';
import { h, type Row } from './rows.ts';

export interface KeyHooks {
  capture(side: Side, signal: AbortSignal): Promise<Code | null>;
  padName(): string | null;
  /** Reads a message aloud. */
  say(text: string): void;
}

const HINT_MS = 5000, GIVE_UP_MS = 12000;
/** A captured mouse button or Space still produces a click afterwards, which must not press anything. */
const QUIET_MS = 350;

type Layout = NameOptions['layout'];
let layout: Layout;

/** Chrome and Edge can tell what is printed on the keys; elsewhere the letters seen while binding help. */
export async function readLayout(): Promise<void> {
  const { keyboard } = navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<Layout> } };
  try { layout = await keyboard?.getLayoutMap?.() ?? undefined; } catch { /* not allowed here: other names do */ }
}

export const nameOf = (code: Code): string => inputName(code, { letters: getOptions().letters, language: language(), layout, short: true });

const MARK: Record<Side, string> = { keys: 'k', pad: 'p' };
const PLACES: [Side, SlotIndex][] = [['keys', 0], ['keys', 1], ['pad', 0], ['pad', 1]];
const idOf = ({ action, side, slot }: Place) => `key-${action}-${MARK[side]}${slot}`;

export class KeyTable implements Row {
  readonly node: HTMLElement;
  private readonly hooks: KeyHooks;
  private readonly slots: { place: Place; button: HTMLButtonElement; remove: HTMLButtonElement }[] = [];
  private readonly rows = new Map<Action, HTMLElement>(); private readonly resets = new Map<Action, HTMLElement>();
  private readonly padNote = h('p', { class: 'note' });
  private message: HTMLElement | null = null;
  private waiting: AbortController | null = null;
  private quietUntil = 0;
  private bindings: Options['bindings'] | null = null;

  constructor(hooks: KeyHooks) {
    this.hooks = hooks;
    const t = texts(), k = t.settings.keys;
    const table = h('div', { class: 'keys', 'data-side': 'keys' });
    const shows = (['keys', 'pad'] as const).map((side) => h('label', {},
      h('input', { id: `keys-show-${side}`, type: 'radio', name: 'keys-show', checked: side === 'keys', change: () => { this.stop(); table.dataset.side = side; } }),
      h('span', {}, side === 'keys' ? k.keyboard : k.gamepad)));
    table.append(
      h('fieldset', { class: 'choices show-side' }, h('legend', { class: 'unseen' }, k.showing), ...shows),
      h('div', { class: 'key-row key-head', 'aria-hidden': 'true' }, h('span'), h('span', { class: 'side-keys' }, k.keyboard), h('span', { class: 'side-pad' }, k.gamepad), h('span')),
      ...ACTIONS.map((action) => this.build(action)),
    );
    this.node = h('section', {}, h('h3', {}, k.title), h('p', { class: 'note' }, k.hintKeys), this.padNote, table,
      h('button', { type: 'button', class: 'button', id: 'keys-reset-all', click: () => this.resetAll() }, k.resetAll));
    this.node.addEventListener('click', (event) => {
      if (performance.now() < this.quietUntil) { event.preventDefault(); event.stopPropagation(); }
    }, true);
  }

  get capturing(): boolean { return this.waiting !== null; }

  /** Stops waiting for a button. */
  stop() { this.waiting?.abort(); this.waiting = null; }

  sync(options: Options) {
    const pad = this.hooks.padName(), k = texts().settings.keys;
    const note = pad ? k.connected(pad) : k.hintPad;
    if (this.padNote.textContent !== note) this.padNote.textContent = note;
    if (options.bindings !== this.bindings) this.show(options);
  }

  private show(options: Options) {
    const t = texts(), k = t.settings.keys;
    this.bindings = options.bindings;
    // Going back is offered only where something differs from the style the player started with.
    const original = presetBindings(options.base);
    for (const [action, button] of this.resets) button.classList.toggle('idle', JSON.stringify(original[action]) === JSON.stringify(options.bindings[action]));
    for (const { place, button, remove } of this.slots) {
      const { action, side, slot } = place, code = options.bindings[action][side][slot], name = code ? nameOf(code) : k.empty;
      button.textContent = name;
      button.classList.toggle('nothing', !code);
      button.setAttribute('aria-label', k.slot(t.actions[action], side === 'keys' ? k.keyboard : k.gamepad, slot + 1, name));
      remove.hidden = !code;
      if (code) remove.setAttribute('aria-label', k.clear(t.actions[action], name));
    }
  }

  private build(action: Action): HTMLElement {
    const t = texts(), k = t.settings.keys, name = t.actions[action];
    const cells: Record<Side, HTMLElement> = { keys: h('div', { class: 'side-keys' }), pad: h('div', { class: 'side-pad' }) };
    for (const [side, slot] of PLACES) {
      const place = { action, side, slot }, id = idOf(place);
      const button = h('button', { type: 'button', id, class: 'slot', click: () => void this.ask(place, button) });
      const remove = h('button', { type: 'button', id: `${id}-x`, class: 'remove', click: () => this.empty(place, button) }, '×');
      this.slots.push({ place, button, remove });
      cells[side].append(h('span', { class: 'pair' }, button, remove));
    }
    const reset = h('button', { type: 'button', id: `key-${action}-reset`, class: 'button reset', 'aria-label': k.resetOne(name), click: () => this.reset(action) }, k.reset);
    this.resets.set(action, reset);
    const row = h('div', { class: 'key-row', role: 'group', 'aria-label': name },
      h('span', { class: 'action' }, name), cells.keys, cells.pad,
      reset);
    this.rows.set(action, row);
    return row;
  }

  private async ask(place: Place, button: HTMLButtonElement) {
    this.stop();
    const { side, action } = place, t = texts(), k = t.settings.keys, waiting = new AbortController();
    this.waiting = waiting;
    button.classList.add('waiting'); button.textContent = '…';
    this.tell(action, side === 'keys' ? k.wait : k.waitPad);
    const hint = setTimeout(() => this.tell(action, side === 'keys' ? k.still : k.stillPad), HINT_MS);
    const end = setTimeout(() => waiting.abort(), GIVE_UP_MS); // a gamepad has no Esc
    const code = await this.hooks.capture(side, waiting.signal).catch(() => null);
    clearTimeout(hint); clearTimeout(end);
    button.classList.remove('waiting');
    if (this.waiting !== waiting && this.waiting) { this.show(getOptions()); return; } // another slot is being set already
    this.waiting = null;
    this.quietUntil = performance.now() + QUIET_MS;
    this.show(getOptions());
    if (code === null) { this.tell(action, k.cancelled); return; }
    if (!allowed(code, side)) { this.tell(action, k.refused); return; }

    const letter = side === 'keys' ? lastLetter() : null;
    if (letter && !code.startsWith('Numpad')) setOptions({ letters: { ...getOptions().letters, [code]: letter } });
    const { bindings } = getOptions(), others = takenBy(bindings, code, place);
    if (others.length) this.settle(place, code, others, button);
    else this.put(place, code, assign(bindings, place, code));
  }

  /** The button already does something else: ask what should happen. */
  private settle(place: Place, code: Code, others: Place[], button: HTMLElement) {
    const t = texts(), k = t.settings.keys, { bindings } = getOptions();
    const names = [...new Set(others.map(({ action }) => t.actions[action]))].join(', ');
    const swapped = assign(bindings, place, code, 'swap'), shared = assign(bindings, place, code, 'both');
    const pick = (label: string, id: string, disabled: boolean, act: () => void) => h('button', {
      type: 'button', class: 'button', id, disabled, ...(disabled ? { 'aria-describedby': 'key-reason' } : {}), click: () => { act(); button.focus(); },
    }, label);
    const buttons = [
      pick(k.swap, 'key-swap', !swapped, () => this.put(place, code, swapped)),
      pick(k.both, 'key-both', !shared, () => this.put(place, code, shared)),
      pick(k.cancel, 'key-cancel', false, () => this.tell(place.action, k.cancelled)),
    ];
    const taken = k.taken(nameOf(code), names), reason = swapped ? '' : k.noSwap(names);
    this.tell(place.action, `${taken} ${reason}`.trim(), h('p', {}, taken), ...(reason ? [h('p', { id: 'key-reason', class: 'note' }, reason)] : []), h('div', { class: 'answers' }, ...buttons));
    buttons.find((one) => !one.disabled)!.focus();
  }

  private put(place: Place, code: Code, bindings: Options['bindings'] | null) {
    const t = texts(), k = t.settings.keys, name = t.actions[place.action];
    if (!bindings) { this.tell(place.action, k.required(name)); return; }
    setOptions({ bindings });
    this.tell(place.action, k.set(name, nameOf(code)));
  }

  private empty(place: Place, button: HTMLElement) {
    const t = texts(), bindings = clear(getOptions().bindings, place);
    if (!bindings) { this.tell(place.action, t.settings.keys.required(t.actions[place.action])); return; }
    setOptions({ bindings });
    this.message?.remove();
    button.focus(); // the small cross has just disappeared
  }

  private reset(action: Action) {
    const { bindings, base } = getOptions(), t = texts();
    setOptions({ bindings: resetAction(bindings, action, base) });
    document.getElementById(idOf({ action, side: 'keys', slot: 0 }))?.focus(); // the button has just hidden itself
    this.tell(action, `${t.actions[action]}: ${t.settings.keys.resetDone}`);
  }

  private resetAll() {
    this.message?.remove();
    setOptions({ bindings: presetBindings(getOptions().base) });
    this.hooks.say(texts().settings.keys.resetDone);
  }

  /** Shows a message under the action it belongs to and reads it aloud. */
  private tell(action: Action, text: string, ...content: Node[]) {
    this.message?.remove();
    this.message = h('div', { class: 'key-message' }, ...(content.length ? content : [text]));
    this.rows.get(action)!.after(this.message);
    this.hooks.say(text);
  }
}
