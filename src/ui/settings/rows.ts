/** Small builders for settings rows. Each row is made once and then follows the options. */
import { getOptions, setOptions } from '../../game/settings.ts';
import type { Options } from '../../game/options.ts';

export interface Row { node: HTMLElement; sync(options: Options): void }

type KeysOf<T> = { [K in keyof Options]-?: Options[K] extends T ? K : never }[keyof Options];
export type Named = string | readonly string[] | { name: string; note?: string };

/** Creates an element: attributes that are functions become listeners, `false` leaves the attribute out. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Record<string, string | number | boolean | ((event: Event) => void)> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === 'function') node.addEventListener(name, value);
    else if (value !== false) node.setAttribute(name, value === true ? '' : String(value));
  }
  node.append(...children);
  return node;
}

const change = (key: keyof Options, value: unknown) => setOptions({ [key]: value } as Partial<Options>);
const parts = (named: Named): [string, string | undefined] =>
  typeof named === 'string' ? [named, undefined] : 'name' in named ? [named.name, named.note] : [named[0], named[1]];

/** Links a control with its explanation, when there is one. */
function explained(id: string, note: string | undefined): [Record<string, string>, HTMLElement[]] {
  return note ? [{ 'aria-describedby': `${id}-note` }, [h('small', { id: `${id}-note` }, note)]] : [{}, []];
}

export const row = (node: HTMLElement): Row => ({ node, sync() {} });

export function toggle(key: KeysOf<boolean>, named: Named): Row {
  return switchRow(`set-${key}`, named, (options) => options[key], (on) => change(key, on));
}

/** An on and off switch for anything, saved or not. */
export function switchRow(id: string, named: Named, read: (options: Options) => boolean, write: (on: boolean) => void): Row {
  const [name, note] = parts(named), [described, notes] = explained(id, note);
  const input = h('input', { id, type: 'checkbox', ...described, change: () => write(input.checked) });
  return {
    node: h('div', { class: 'setting' }, h('label', { for: id }, name, ...notes), input),
    sync: (options) => { input.checked = read(options); },
  };
}

export function choice<K extends keyof Options>(key: K, named: Named, values: readonly (readonly [Options[K], string])[]): Row {
  const id = `set-${key}`, [name, note] = parts(named), [described, notes] = explained(id, note);
  const inputs = values.map(([value], i) => h('input', { id: `${id}-${i}`, type: 'radio', name: id, change: () => change(key, value) }));
  return {
    node: h('fieldset', { class: 'setting', ...described }, h('legend', {}, name, ...notes),
      h('div', { class: 'choices' }, ...values.map(([, label], i) => h('label', {}, inputs[i], h('span', {}, label))))),
    sync: (options) => values.forEach(([value], i) => { inputs[i].checked = options[key] === value; }),
  };
}

export function range(key: KeysOf<number>, named: Named, percent: (n: number) => string, min = 0, max = 100, step = 5): Row {
  const id = `set-${key}`, [name, note] = parts(named), [described, notes] = explained(id, note);
  const output = h('output', { for: id });
  const input = h('input', { id, type: 'range', min, max, step, ...described, input: () => { change(key, Number(input.value) / 100); } });
  return {
    node: h('div', { class: 'setting' }, h('label', { for: id }, name, ...notes), h('div', { class: 'slider' }, input, output)),
    sync(options) {
      const value = Math.round(options[key] * 100), shown = percent(value);
      if (Number(input.value) !== value) input.value = String(value);
      input.setAttribute('aria-valuetext', shown);
      output.textContent = shown;
    },
  };
}

/** One on and off box per device, for settings that differ between them. */
export function perDevice(key: 'invertClimb' | 'invertTurn', name: string, devices: Record<'keys' | 'mouse' | 'pad' | 'touch', string>): Row {
  const ids = Object.keys(devices) as (keyof typeof devices)[];
  const inputs = ids.map((device) => h('input', {
    id: `set-${key}-${device}`, type: 'checkbox', change: (event) => change(key, { ...getOptions()[key], [device]: (event.target as HTMLInputElement).checked }),
  }));
  return {
    node: h('fieldset', { class: 'setting' }, h('legend', {}, name),
      h('div', { class: 'devices' }, ...ids.map((device, i) => h('label', {}, inputs[i], h('span', {}, devices[device]))))),
    sync: (options) => ids.forEach((device, i) => { inputs[i].checked = options[key][device]; }),
  };
}
