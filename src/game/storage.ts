/** Remembers settings and the best score. Works without localStorage, only until the page closes. */
export type Quality = 'low' | 'medium' | 'high';
export interface Saved { best: number; volume: number; muted: boolean; quality: Quality; learned: string[] }

const KEY = 'holub';
const DEFAULTS: Saved = { best: 0, volume: 0.7, muted: false, quality: 'high', learned: [] };

export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }

export class Memory {
  readonly saved: Saved;
  private readonly store: () => Store;

  /** The store comes as a function because reading window.localStorage alone can throw. */
  constructor(store: () => Store = () => localStorage) {
    this.store = store;
    this.saved = { ...DEFAULTS, learned: [] };
    try {
      const raw: Partial<Saved> | null = JSON.parse(store().getItem(KEY) ?? 'null');
      if (!raw || typeof raw !== 'object') return;
      if (Number.isFinite(raw.best)) this.saved.best = Math.max(0, raw.best!);
      if (Number.isFinite(raw.volume)) this.saved.volume = Math.min(1, Math.max(0, raw.volume!));
      if (typeof raw.muted === 'boolean') this.saved.muted = raw.muted;
      if (raw.quality === 'low' || raw.quality === 'medium' || raw.quality === 'high') this.saved.quality = raw.quality;
      if (Array.isArray(raw.learned)) this.saved.learned = raw.learned.filter((item) => typeof item === 'string');
    } catch { /* blocked or damaged: defaults are fine */ }
  }

  save(change: Partial<Saved>) {
    Object.assign(this.saved, change);
    try { this.store().setItem(KEY, JSON.stringify(this.saved)); } catch { /* blocked or full: keep it in memory */ }
  }

  /** Returns true when this score beats the best one. */
  record(score: number): boolean {
    if (score <= this.saved.best) return false;
    this.save({ best: score });
    return true;
  }
}
