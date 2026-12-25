/** Today's paper, the same for everybody, and links that challenge a friend. Pure logic. */
import { BIRDS, type BirdId, type Challenge, type Edition, type MissionId, type Surprise } from './career-types.ts';
import type { TargetKind } from './events.ts';
import { pick, seeded, type Random } from '../life/random.ts';
import { MISSION_LIST } from './missions.ts';
import { POINTS } from './round.ts';

const FIRST_ISSUE = '2026-12-25';
const DAY = 86_400_000;
const SURPRISES: readonly Surprise[] = ['none', 'feast', 'rush', 'goldenHour'];
const OFFERED = MISSION_LIST.filter((mission) => !mission.secret).map((mission) => mission.id);
/** Every edition has at least one of these. */
export const EASY: readonly MissionId[] = ['transfer', 'soup', 'tradition', 'nine'];

const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The day in Prague, YYYY-MM-DD, wherever the player is. */
export function pragueDate(now: Date): string {
  const found = Object.fromEntries(parts.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${found.year}-${found.month}-${found.day}`;
}

/** Turns text into a seed (FNV-1a), so days next to each other do not look alike. */
function seedOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

function shuffled<T>(list: readonly T[], random: Random): T[] {
  const left = [...list];
  return list.map(() => left.splice(Math.floor(random() * left.length), 1)[0]);
}

/** `date` as from pragueDate. Changing anything here changes papers people have already played. */
export function editionFor(date: string): Edition {
  const random = seeded(seedOf(date));
  const easy = pick(EASY, random), others = shuffled(OFFERED.filter((id) => id !== easy), random);
  const missions = shuffled([easy, others[0], others[1]], random) as Edition['missions'];
  const days = Math.round((Date.parse(date) - Date.parse(FIRST_ISSUE)) / DAY);
  // A device with a wrong clock still gets a paper, the first one.
  return { date, number: Math.max(1, (days || 0) + 1), missions, bird: pick(BIRDS, random), surprise: pick(SURPRISES, random) };
}

const MOST = 999_999, LONGEST_LINK = 400;
const KINDS = Object.keys(POINTS) as TargetKind[];
const clampScore = (score: number) => Math.min(MOST, Math.max(0, Math.round(score) || 0));

/** The part of a link from # on. It never reaches a server. */
export function encodeChallenge({ missions, bird, score, kinds }: Challenge): string {
  return `#v=1&m=${missions.join('.')}&b=${bird}&s=${clampScore(score)}${kinds?.length ? `&k=${[...new Set(kinds)].join('.')}` : ''}`;
}

/** Reads such a link, with or without the #. Null when anything in it is wrong. Never throws. */
export function decodeChallenge(hash: string): Challenge | null {
  if (typeof hash !== 'string' || hash.length > LONGEST_LINK) return null;
  const fields = new URLSearchParams(hash.replace(/^#/, ''));
  if (fields.get('v') !== '1') return null;
  const missions = known(fields.get('m'), OFFERED), bird = fields.get('b'), score = fields.get('s') ?? '', kinds = known(fields.get('k') ?? '', KINDS);
  if (!missions || missions.length > 3 || !kinds || !BIRDS.includes(bird as BirdId) || !/^-?\d+$/.test(score)) return null;
  return { missions, bird: bird as BirdId, score: clampScore(Number(score)), ...(kinds.length ? { kinds } : {}) };
}

/** Splits "a.b.c". Null when one is unknown or there twice. */
function known<T extends string>(text: string | null, allowed: readonly T[]): T[] | null {
  if (text === null) return null;
  const items = text ? text.split('.') : [];
  return items.every((item, i) => (allowed as readonly string[]).includes(item) && items.indexOf(item) === i) ? (items as T[]) : null;
}
