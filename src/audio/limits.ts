/** Keeps sounds from piling up. Pure logic: no audio, so it runs in tests. */

/** The same sound again this soon, in seconds, only gets louder and hollow. */
const APART = 0.1;

export class Gate {
  private readonly last = new Map<string, number>();
  allows(name: string, now: number): boolean {
    const before = this.last.get(name);
    if (before !== undefined && now - before < APART) return false;
    this.last.set(name, now);
    return true;
  }
}

/** Oscillators at once: quiet sounds are left out first, then everything. */
export const CROWDED = 32, FULL = 40;
const QUIET = 0.04;

export class Budget {
  private spans: { from: number; to: number; count: number }[] = [];
  /** Books `count` oscillators from one moment to another, or says no. Music asks with an endless level and always gets them. */
  take(from: number, to: number, level: number, now: number, count = 1): boolean {
    this.spans = this.spans.filter((span) => span.to > now);
    let busy = count;
    for (const span of this.spans) if (span.from < to && span.to > from) busy += span.count;
    if (level !== Infinity && busy > (level < QUIET ? CROWDED : FULL)) return false;
    this.spans.push({ from, to, count });
    return true;
  }
}
