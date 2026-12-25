/** Everything the player can set, apart from the saved score. Pure data. */
import type { Bindings, Code } from '../input/actions.ts';
import { presetBindings, PRESETS, readBindings, type PresetName } from '../input/bindings.ts';

export type Quality = 'low' | 'medium' | 'high';
export type Assist = 'full' | 'some' | 'none';
/** Devices with their own direction and speed. */
export type Steering = 'keys' | 'mouse' | 'pad' | 'touch';

export interface Options {
  // Controls
  preset: PresetName | 'custom';
  /** The ready-made preset a custom one started from; resetting one action goes back to it. */
  base: PresetName;
  bindings: Bindings;
  /** Letters seen while binding, by code, because a Czech keyboard has Y where others have Z. */
  letters: Record<Code, string>;
  assist: Assist;
  landingMark: boolean;
  /** Restart only after the button is held for a moment. */
  restartHold: boolean;
  diveToggle: boolean; flapToggle: boolean;
  mouseSteer: boolean;
  /** 0.25 to 3 */
  mouseSpeed: number; stickSpeed: number;
  keyTurn: 'soft' | 'medium' | 'sharp';
  /** 0.05 to 0.4 */
  deadZone: number;
  invertClimb: Record<Steering, boolean>; invertTurn: Record<Steering, boolean>;
  /** 0.8 to 1.6 */
  touchSize: number;
  touchHand: 'right' | 'left';
  // Picture
  quality: Quality | 'auto';
  /** Frames per second, 0 follows the screen. */
  frameLimit: 30 | 60 | 0;
  download: 'saver' | 'normal' | 'full';
  cameraDistance: 'near' | 'normal' | 'far';
  closeUps: boolean;
  // Sound, all 0 to 1
  volume: number; muted: boolean; muteHidden: boolean;
  music: number; city: number; pigeon: number; voices: number;
  // Comfort
  textSize: 1 | 1.25 | 1.5 | 2;
  motion: 'system' | 'on' | 'off';
  shake: number; tilt: number;
  movingMenu: boolean; subtitles: boolean; contrast: boolean;
  // Language and data
  language: 'auto' | 'cs' | 'en';
}

const each = (value: boolean): Record<Steering, boolean> => ({ keys: value, mouse: value, pad: value, touch: value });

/** What a preset decides. The keys of the Expert preset are already swapped, so only sticks and mouse are inverted there. */
type Decided = Pick<Options, 'bindings' | 'assist' | 'restartHold' | 'mouseSteer' | 'invertClimb'>;
export function presetOptions(preset: PresetName): Decided {
  const expert = preset === 'expert';
  return {
    bindings: presetBindings(preset), assist: { simple: 'full', classic: 'some', expert: 'none' }[preset] as Assist,
    restartHold: !expert, mouseSteer: expert, invertClimb: { ...each(false), mouse: expert, pad: expert },
  };
}
const DECIDED = ['bindings', 'assist', 'restartHold', 'mouseSteer', 'invertClimb'] as const;

/** Fresh options. On a touch device the Simple preset comes first, and a weak device starts with fewer downloads. */
export function defaultOptions(touch = false, weak = touch): Options {
  const preset = touch ? 'simple' : 'classic';
  const saver = (globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData;
  return {
    ...presetOptions(preset), preset, base: preset, letters: {}, landingMark: true, diveToggle: false, flapToggle: false,
    mouseSpeed: 1, stickSpeed: 1, keyTurn: 'medium', deadZone: 0.16, invertTurn: each(false), touchSize: 1, touchHand: 'right',
    quality: 'auto', frameLimit: 60, download: saver || weak ? 'saver' : 'normal', cameraDistance: 'normal', closeUps: true,
    volume: 0.7, muted: false, muteHidden: true, music: 1, city: 1, pigeon: 1, voices: 1,
    textSize: 1, motion: 'system', shake: 0.3, tilt: 0.5, movingMenu: true, subtitles: true, contrast: false,
    language: 'auto',
  };
}

/** Switches to a preset: bindings and the behaviour that comes with it. Everything else stays. */
export function usePreset(options: Options, preset: PresetName): Options {
  return { ...options, ...presetOptions(preset), preset, base: preset };
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => same(a[key as never], b[key as never]));
}

/** Applies a change. When it touches anything a preset decides, the preset becomes `custom`; when the result equals a preset again, it gets that name back. */
export function changeOptions(options: Options, change: Partial<Options>): Options {
  const next = { ...options, ...change };
  const match = [options.base, ...PRESETS].find((preset) => { const wanted = presetOptions(preset); return DECIDED.every((key) => same(next[key], wanted[key])); });
  return { ...next, preset: match ?? 'custom', base: match ?? options.base };
}

/** Allowed values and ranges of the plain settings. */
export const CHOICES = {
  assist: ['full', 'some', 'none'], keyTurn: ['soft', 'medium', 'sharp'], touchHand: ['right', 'left'],
  quality: ['auto', 'low', 'medium', 'high'], frameLimit: [30, 60, 0], download: ['saver', 'normal', 'full'], cameraDistance: ['near', 'normal', 'far'],
  textSize: [1, 1.25, 1.5, 2], motion: ['system', 'on', 'off'], language: ['auto', 'cs', 'en'],
} as const satisfies { [K in keyof Options]?: readonly Options[K][] };
export const RANGES = {
  mouseSpeed: [0.25, 3], stickSpeed: [0.25, 3], deadZone: [0.05, 0.4], touchSize: [0.8, 1.6],
  volume: [0, 1], music: [0, 1], city: [0, 1], pigeon: [0, 1], voices: [0, 1], shake: [0, 1], tilt: [0, 1],
} as const satisfies { [K in keyof Options]?: readonly [number, number] };
const SWITCHES = ['landingMark', 'restartHold', 'diveToggle', 'flapToggle', 'mouseSteer', 'closeUps', 'muted', 'muteHidden', 'movingMenu', 'subtitles', 'contrast'] as const satisfies (keyof Options)[];

/** Reads saved options that may be old, damaged or from another version. */
export function readOptions(raw: unknown, touch = false, weak = touch): Options {
  const fresh = defaultOptions(touch, weak);
  if (!raw || typeof raw !== 'object') return fresh;
  const saved = raw as Record<string, unknown>;
  const base = PRESETS.find((preset) => preset === saved.base) ?? fresh.base;
  const options = usePreset(fresh, base), out = options as unknown as Record<string, unknown>;
  for (const [key, values] of Object.entries(CHOICES)) if ((values as readonly unknown[]).includes(saved[key])) out[key] = saved[key];
  for (const [key, [low, high]] of Object.entries(RANGES)) {
    const value = saved[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.min(high, Math.max(low, value));
  }
  for (const key of SWITCHES) if (typeof saved[key] === 'boolean') out[key] = saved[key];
  for (const key of ['invertClimb', 'invertTurn'] as const) {
    const flags = saved[key];
    if (!flags || typeof flags !== 'object') continue;
    for (const device of Object.keys(options[key]) as Steering[]) { const flag = (flags as Record<string, unknown>)[device]; if (typeof flag === 'boolean') options[key][device] = flag; }
  }
  if (saved.letters && typeof saved.letters === 'object') {
    options.letters = Object.fromEntries(Object.entries(saved.letters).filter(([code, letter]) => /^[A-Z]\w*$/.test(code) && typeof letter === 'string' && letter.length > 0 && letter.length <= 3));
  }
  options.bindings = readBindings(saved.bindings, base);
  return changeOptions(options, {});
}
