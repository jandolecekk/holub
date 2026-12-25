import { Memory, type Quality } from './storage.ts';

/** Shared by the whole game, so every part sees the same settings. */
export const memory = new Memory();

/** Picture quality chosen by the player. Listen to the `quality` event for changes. */
export const getQuality = (): Quality => memory.saved.quality;
export type { Quality };
