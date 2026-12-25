/** What the lists of small ads show. Pure, so it runs in tests. */
import type { Career, Edition, Mission, MissionId } from '../../game/career-types.ts';
import { SECRETS_AFTER } from '../../game/career.ts';

export interface Sorted { open: Mission[]; hidden: Mission[]; done: Mission[] }

/** Open ads in the order the rules give them, secrets still to be found, and done ones, the latest first. */
export function sortAds(missions: readonly Mission[], open: readonly MissionId[], career: Pick<Career, 'done' | 'rounds'>): Sorted {
  const { done, rounds } = career;
  return {
    open: open.flatMap((id) => missions.filter((one) => one.id === id && !one.secret && !done[id])),
    hidden: rounds >= SECRETS_AFTER ? missions.filter((one) => one.secret && !done[one.id]) : [],
    done: missions.filter((one) => done[one.id]).sort((a, b) => done[b.id]!.localeCompare(done[a.id]!)),
  };
}

/** Today's results, or empty ones when the last daily round was on another day. */
export const today = (career: Pick<Career, 'daily'>, edition: Pick<Edition, 'date'>): { best: number; done: readonly MissionId[] } =>
  career.daily.date === edition.date ? career.daily : { best: 0, done: [] };

/** YYYY-MM-DD as a day in words. Noon, so no time zone moves it to the day before. */
export function day(date: string, locale: string, long = true): string {
  const [year, month, dayOfMonth] = date.split('-').map(Number), at = new Date(year, month - 1, dayOfMonth, 12);
  if (Number.isNaN(at.getTime())) return date;
  return at.toLocaleDateString(locale, long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' });
}
