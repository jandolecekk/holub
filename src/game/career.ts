/** What the player has achieved so far, and what one more round adds to it. Pure logic, nothing here saves. */
import { BIRD_LIST, birdById, isUnlocked } from './birds.ts';
import { BIRDS, MISSIONS, type ArchivedPage, type BirdId, type Career, type MissionId, type Mode } from './career-types.ts';
import { editionFor } from './daily.ts';
import { MISSION_LIST } from './missions.ts';

export const ARCHIVE_PAGES = 12;
/** Rounds before the ??? entries appear. */
export const SECRETS_AFTER = 5;

const SETS: readonly MissionId[][] = [['transfer', 'soup', 'tradition'], ['bridge', 'white', 'kafka'], ['stowaway', 'tour', 'again']];
const OFFERED = MISSION_LIST.filter((mission) => !mission.secret).map((mission) => mission.id);
const SECRETS = MISSION_LIST.filter((mission) => mission.secret).map((mission) => mission.id);

export const freshCareer = (): Career => ({ rounds: 0, done: {}, meals: 0, bird: 'prazak', daily: { date: '', best: 0, done: [] }, archive: [] });

/** The ads offered now. In the first sets a done one stays, stamped; two of three open the next set. After them come all that are left, at most three, and none when everything is done. */
export function openMissions({ done }: Career): MissionId[] {
  const set = SETS.find((ids) => ids.filter((id) => done[id]).length < 2);
  if (set) return [...set];
  // The last ads come one after another, and those skipped earlier come back after them.
  const own = OFFERED.filter((id) => !SETS.flat().includes(id));
  return [...own, ...SETS.flat()].filter((id) => !done[id]).slice(0, 3);
}

/** For MissionWatch: the offered ads still to do and every secret not found yet. In the daily edition pass its three ads, which can be done again. */
export function watchedMissions(career: Career, offered?: readonly MissionId[]): MissionId[] {
  return [...(offered ?? openMissions(career).filter((id) => !career.done[id])), ...SECRETS.filter((id) => !career.done[id])];
}

/** Secret entries to list: all after five rounds, before that only those already found. */
export const listedSecrets = ({ rounds, done }: Career): MissionId[] => SECRETS.filter((id) => rounds >= SECRETS_AFTER || done[id]);

/** Birds `after` has and `before` did not. */
export const newBirds = (before: Career, after: Career): BirdId[] =>
  BIRD_LIST.filter((bird) => isUnlocked(bird, after) && !isUnlocked(bird, before)).map((bird) => bird.id);

export interface RoundResult {
  /** Prague day of the round. For the daily edition the date of the paper, also when it ends after midnight. */
  date: string;
  mode: Mode;
  /** From MissionWatch. */
  completed: readonly MissionId[];
  meals: number; score: number;
  /** The front page for the archive, or null to keep none. */
  page: Omit<ArchivedPage, 'date' | 'score'> | null;
}
export interface RoundGain {
  career: Career;
  /** Done for the first time ever. */
  missions: MissionId[];
  birds: BirdId[];
  /** Ads that were not offered before this round. */
  opened: MissionId[];
  /** The ??? entries appear after this round. */
  secrets: boolean;
  /** Best result in today's edition so far. */
  dailyBest: boolean;
}

export function finishRound(before: Career, { date, mode, completed, meals, score, page }: RoundResult): RoundGain {
  const missions = [...new Set(completed)].filter((id) => !before.done[id]);
  const career: Career = {
    ...before,
    rounds: before.rounds + 1,
    done: { ...before.done, ...Object.fromEntries(missions.map((id) => [id, date])) },
    meals: Math.max(before.meals, meals),
    archive: (page ? [{ ...page, date, score }, ...before.archive] : before.archive).slice(0, ARCHIVE_PAGES),
  };
  let dailyBest = false;
  if (mode === 'daily') {
    const today = before.daily.date === date ? before.daily : { date, best: 0, done: [] }, ads: readonly MissionId[] = editionFor(date).missions;
    dailyBest = score > today.best;
    career.daily = { date, best: Math.max(today.best, score), done: ads.filter((id) => today.done.includes(id) || completed.includes(id)) };
  }
  const offered = openMissions(before);
  return {
    career, missions, birds: newBirds(before, career), dailyBest,
    opened: openMissions(career).filter((id) => !offered.includes(id)),
    secrets: before.rounds < SECRETS_AFTER && career.rounds >= SECRETS_AFTER,
  };
}

const record = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {});
const count = (raw: unknown) => (typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0);
const isDate = (raw: unknown): raw is string => typeof raw === 'string' && /^\d{4}-\d\d-\d\d$/.test(raw) && !Number.isNaN(Date.parse(raw));
const missionsIn = (raw: unknown): MissionId[] => (Array.isArray(raw) ? MISSIONS.filter((id) => raw.includes(id)) : []);

/** Takes whatever was saved, by an old version, a newer one or somebody's hand, and keeps what makes sense. */
export function readCareer(raw: unknown): Career {
  const from = record(raw), done = record(from.done), daily = record(from.daily);
  const career: Career = {
    rounds: count(from.rounds), meals: count(from.meals), bird: 'prazak',
    done: Object.fromEntries(MISSIONS.filter((id) => isDate(done[id])).map((id) => [id, done[id]])),
    daily: isDate(daily.date) ? { date: daily.date, best: count(daily.best), done: missionsIn(daily.done) } : freshCareer().daily,
    archive: (Array.isArray(from.archive) ? from.archive : []).flatMap((page) => readPage(page) ?? []).slice(0, ARCHIVE_PAGES),
  };
  const bird = BIRDS.find((id) => id === from.bird);
  if (bird && isUnlocked(birdById(bird), career)) career.bird = bird;
  return career;
}

function readPage(raw: unknown): ArchivedPage | null {
  const { date, score, language, page, record: best, photo } = record(raw), { headline, lead, paragraphs, caption, weather } = record(page);
  const text = (value: unknown): value is string => typeof value === 'string';
  if (!isDate(date) || (language !== 'cs' && language !== 'en')) return null;
  if (!text(headline) || !text(lead) || !text(caption) || !text(weather) || !Array.isArray(paragraphs) || !paragraphs.every(text)) return null;
  return {
    date, score: count(score), language, page: { headline, lead, paragraphs: [...paragraphs], caption, weather }, record: best === true,
    // Only a picture of our own, never an address somewhere else.
    photo: text(photo) && /^data:image\/[a-z]+;base64,[\w+/=]*$/.test(photo) ? photo : null,
  };
}
