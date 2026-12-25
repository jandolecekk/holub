/** Funny titles for a score. The words are in texts().titles.names, in the same order. */
export const RANKS = [0, 500, 1500, 3000, 5000, 8000, 12000, 18000] as const;

export interface Rank {
  /** Place in texts().titles.names. */
  index: number;
  /** Points to the next title, or null at the top. */
  missing: number | null;
}

export function rank(score: number): Rank {
  const have = Number.isFinite(score) ? Math.max(0, score) : 0;
  const index = RANKS.filter((from) => have >= from).length - 1;
  return { index, missing: index + 1 < RANKS.length ? Math.ceil(RANKS[index + 1] - have) : null };
}
