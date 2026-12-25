/** Remembers settings and the best score. Works without localStorage, only until the page closes. */
import { defaultOptions, readOptions, type Options, type Quality } from './options.ts';

export type { Quality };
export interface Saved { best: number; learned: string[]; options: Options }

const KEY = 'holub', VERSION = 2;

export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem?(key: string): void }

const onTouch = () => typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;

export class Memory {
  readonly saved: Saved;
  private readonly store: () => Store;

  /** The store comes as a function because reading window.localStorage alone can throw. */
  constructor(store: () => Store = () => localStorage) {
    this.store = store;
    this.saved = { best: 0, learned: [], options: defaultOptions(onTouch()) };
    try {
      const raw: Record<string, unknown> | null = JSON.parse(store().getItem(KEY) ?? 'null');
      if (!raw || typeof raw !== 'object') return;
      if (typeof raw.best === 'number' && Number.isFinite(raw.best)) this.saved.best = Math.max(0, raw.best);
      if (Array.isArray(raw.learned)) this.saved.learned = raw.learned.filter((item) => typeof item === 'string');
      // Before version 2 volume, muted and quality lay next to the score, under the names they still have.
      this.saved.options = readOptions('options' in raw ? raw.options : raw, onTouch());
    } catch { /* blocked or damaged: defaults are fine */ }
  }

  save(change: Partial<Saved>) {
    Object.assign(this.saved, change);
    try { this.store().setItem(KEY, JSON.stringify({ version: VERSION, ...this.saved })); } catch { /* blocked or full: keep it in memory */ }
  }

  /** Returns true when this score beats the best one. */
  record(score: number): boolean {
    if (score <= this.saved.best) return false;
    this.save({ best: score });
    return true;
  }

  /** Deletes score, lessons and settings. */
  wipe() {
    Object.assign(this.saved, { best: 0, learned: [], options: defaultOptions(onTouch()) });
    try {
      const store = this.store();
      if (store.removeItem) store.removeItem(KEY); else store.setItem(KEY, 'null');
    } catch { /* blocked: nothing was saved */ }
  }
}
