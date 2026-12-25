/** Remembers settings, the best score and the career. Works without localStorage, only until the page closes. */
import { freshCareer, readCareer } from './career.ts';
import type { Career } from './career-types.ts';
import { defaultOptions, readOptions, type Options, type Quality } from './options.ts';

export type { Quality };
export interface Saved { best: number; learned: string[]; options: Options; career: Career }

const KEY = 'holub', VERSION = 3;

export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem?(key: string): void }

const fresh = (): Saved => ({ best: 0, learned: [], options: defaultOptions(onTouch()), career: freshCareer() });
const onTouch = () => typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;

export class Memory {
  readonly saved: Saved;
  private readonly store: () => Store;

  /** The store comes as a function because reading window.localStorage alone can throw. */
  constructor(store: () => Store = () => localStorage) {
    this.store = store;
    this.saved = fresh();
    try {
      const raw: Record<string, unknown> | null = JSON.parse(store().getItem(KEY) ?? 'null');
      if (!raw || typeof raw !== 'object') return;
      if (typeof raw.best === 'number' && Number.isFinite(raw.best)) this.saved.best = Math.max(0, raw.best);
      if (Array.isArray(raw.learned)) this.saved.learned = raw.learned.filter((item) => typeof item === 'string');
      // Before version 2 volume, muted and quality lay next to the score, under the names they still have.
      this.saved.options = readOptions('options' in raw ? raw.options : raw, onTouch());
      // Version 3 added the career. Older saves start a new one.
      this.saved.career = readCareer(raw.career);
    } catch { /* blocked or damaged: defaults are fine */ }
  }

  save(change: Partial<Saved>) {
    Object.assign(this.saved, change);
    if (this.write(this.saved)) return;
    // Most likely full. Photos take nearly all the room, so the oldest go first. If nothing helps, they stay in memory.
    const archive = [...this.saved.career.archive];
    for (let i = archive.length - 1; i >= 0; i--) {
      if (!archive[i].photo) continue;
      archive[i] = { ...archive[i], photo: null };
      const career = { ...this.saved.career, archive: [...archive] };
      if (this.write({ ...this.saved, career })) { this.saved.career = career; return; }
    }
  }

  private write(saved: Saved): boolean {
    try { this.store().setItem(KEY, JSON.stringify({ version: VERSION, ...saved })); return true; } catch { return false; }
  }

  /** Returns true when this score beats the best one. */
  record(score: number): boolean {
    if (score <= this.saved.best) return false;
    this.save({ best: score });
    return true;
  }

  /** Deletes score, lessons, settings and the career. */
  wipe() {
    Object.assign(this.saved, fresh());
    try {
      const store = this.store();
      if (store.removeItem) store.removeItem(KEY); else store.setItem(KEY, 'null');
    } catch { /* blocked: nothing was saved */ }
  }
}
