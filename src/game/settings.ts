import { emit } from './events.ts';
import { changeOptions, usePreset, type Options, type Quality } from './options.ts';
import type { PresetName } from '../input/bindings.ts';
import { Memory } from './storage.ts';

export type { Options, Quality };

/** Shared by the whole game, so every part sees the same settings. */
export const memory = new Memory();

/** Settings as they are now. Do not change the object; use setOptions. */
export const getOptions = (): Options => memory.saved.options;

/** Changes some settings, saves them and tells everyone with the `options` event. */
export function setOptions(change: Partial<Options>): void { store(changeOptions(getOptions(), change)); }
export function choosePreset(preset: PresetName): void { store(usePreset(getOptions(), preset)); }
/** Replaces everything at once, for "reset settings". */
export function store(options: Options): void {
  memory.save({ options });
  emit('options', { options });
}

/** Set by the game while quality is automatic. */
let automatic: Quality = 'high';
export function setAutomatic(quality: Quality): void { automatic = quality; }

/** Picture quality in use right now, also when it is automatic. Listen to the `quality` event for changes. */
export const getQuality = (): Quality => { const { quality } = getOptions(); return quality === 'auto' ? automatic : quality; };

const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** Does the player want calm pictures? Follows the device unless set here. */
export const reducedMotion = (): boolean => { const { motion } = getOptions(); return motion === 'system' ? still?.matches ?? false : motion === 'on'; };
still?.addEventListener('change', () => emit('options', { options: getOptions() }));

/** Handed to the camera once it can use them. Shake and tilt are already 0 with reduced motion. */
export interface CameraWishes { distance: number; shake: number; tilt: number; lookBack: boolean; reduced: boolean }
