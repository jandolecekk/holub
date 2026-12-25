/** Shapes shared by the rules, the menu and the stage. Types only. */
import type { TargetKind } from './events.ts';
import type { FrontPage } from './newspaper.ts';

export const MISSIONS = ['transfer', 'soup', 'tradition', 'bridge', 'white', 'kafka', 'nine', 'hercules', 'colleagues', 'again', 'stowaway', 'post', 'tour', 'decent', 'inventory'] as const;
export type MissionId = (typeof MISSIONS)[number];

export const BIRDS = ['prazak', 'bochnik', 'zavodnik', 'svatebcanka', 'mostecky', 'stamgast', 'zlaty'] as const;
export type BirdId = (typeof BIRDS)[number];

/** Everything a bird changes. 1 is the ordinary pigeon. */
export interface Traits {
  maxAmmo: number; startAmmo: number; comboSeconds: number;
  /** Factors for the flight: how well it climbs, how fast it goes, how tightly it turns. */
  climb: number; speed: number; turn: number;
  /** 0 to 1: how much it wanders on its own. */
  wobble: number;
}

export interface Bird {
  id: BirdId;
  /** Id in src/pigeon/variants.ts. */
  variant: string;
  traits: Traits;
  /** A mission that unlocks it, `meals` for eating ten things in one round, `all` for every mission, null from the start. */
  unlock: MissionId | 'meals' | 'all' | null;
}

export interface Mission {
  id: MissionId;
  /** Shown as ??? until it is done. */
  secret: boolean;
  /** Where the menu camera looks for it, metres as in the city, or null. */
  place: [x: number, z: number] | null;
  /** How many steps it takes, for progress such as 2 of 5. */
  steps: number;
}

export interface ArchivedPage { date: string; score: number; language: 'cs' | 'en'; page: FrontPage; record: boolean; /** Small JPEG as a data address, or null when there was no room. */ photo: string | null }

/** What the player has achieved. Saved next to the score and the settings. */
export interface Career {
  rounds: number;
  /** Done missions with the day they were done, YYYY-MM-DD. */
  done: Partial<Record<MissionId, string>>;
  meals: number;
  bird: BirdId;
  daily: { date: string; best: number; done: MissionId[] };
  /** Newest first. */
  archive: ArchivedPage[];
}

export type Surprise = 'none' | 'feast' | 'rush' | 'goldenHour';
/** Today's paper, the same for everybody on the same Prague day. */
export interface Edition { date: string; number: number; missions: [MissionId, MissionId, MissionId]; bird: BirdId; surprise: Surprise }

/** From a link after #. Anyone can write one, so it is only a boast. */
export interface Challenge { missions: MissionId[]; bird: BirdId; score: number; kinds?: TargetKind[] }

export type Mode = 'free' | 'daily' | 'challenge';
/** Screens of the one long shot. `settings` opens the settings panel over it. */
export type ScreenId = 'title' | 'daily' | 'tasks' | 'birds' | 'archive' | 'settings' | 'about' | 'pause' | 'paper';
export interface LookAt { place?: [x: number, z: number] | null; bird?: BirdId }
