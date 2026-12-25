/** What a round means: its tasks, its bird, its surprise, and what stays afterwards. */
import { birdById, isUnlocked } from './birds.ts';
import { finishRound, openMissions, watchedMissions, type RoundGain } from './career.ts';
import type { ArchivedPage, Bird, BirdId, Challenge, Edition, MissionId, Mode, Surprise } from './career-types.ts';
import type { GameEvents } from './events.ts';
import { decodeChallenge, editionFor, encodeChallenge, pragueDate } from './daily.ts';
import { MissionWatch } from './missions.ts';
import { Round, ROUND_SECONDS, type ScoredHit } from './round.ts';
import { memory } from './settings.ts';

/** Seconds into the round. */
const SURPRISE_AT = 85, RUSH_SECONDS = 20, GOLDEN_FROM = ROUND_SECONDS - 60;

export class Campaign {
  mode: Mode = 'free';
  /** From the address the player came with. */
  readonly challenge: Challenge | null = decodeChallenge(globalThis.location?.hash ?? '');
  /** Ads of this round, and those done in it. */
  offered: MissionId[] = []; completed: MissionId[] = [];
  bird: Bird = birdById('prazak');
  private watch = new MissionWatch([]);
  private surprise: Surprise = 'none'; private surprised = false;
  private date = '';

  edition(): Edition { return editionFor(pragueDate(new Date())); }
  unlocked(id: BirdId): boolean { return isUnlocked(birdById(id), memory.saved.career); }

  begin(mode: Mode): Round {
    const { career } = memory.saved, today = this.edition(), dare = this.challenge;
    this.mode = mode === 'challenge' && !dare ? 'free' : mode;
    this.date = today.date;
    this.offered = this.mode === 'daily' ? [...today.missions] : this.mode === 'challenge' ? dare!.missions : openMissions(career).filter((id) => !career.done[id]);
    // Today's paper and a challenge are flown with their own bird, also when it is still locked.
    this.bird = birdById(this.mode === 'daily' ? today.bird : this.mode === 'challenge' ? dare!.bird : career.bird);
    this.watch = new MissionWatch(watchedMissions(career, this.offered));
    this.completed = [];
    // The first flight has enough news of its own.
    this.surprise = this.mode === 'daily' ? today.surprise : career.rounds ? (['feast', 'rush', 'goldenHour'] as const)[career.rounds % 3] : 'none';
    this.surprised = false;
    return new Round(this.bird.traits);
  }

  /** Returns the surprise when it comes. */
  update(round: Round): Surprise | null {
    if (this.surprise === 'rush') round.boost = this.surprised && round.elapsed < SURPRISE_AT + RUSH_SECONDS ? 2 : 1;
    if (this.surprised || this.surprise === 'none' || round.elapsed < (this.surprise === 'goldenHour' ? GOLDEN_FROM : SURPRISE_AT)) return null;
    this.surprised = true;
    if (this.surprise === 'feast') round.ammo = round.maxAmmo;
    if (this.surprise === 'goldenHour') round.comboSeconds *= 2;
    return this.surprise;
  }

  /** The letter lies on Old Town Square only while its ad runs. */
  get posting() { return this.offered.includes('post') && !this.completed.includes('post'); }

  pass(event: GameEvents['pass'], round: Round) { this.watch.pass(event, round); }
  ride(event: GameEvents['ride'], round: Round): MissionId[] { return this.note(this.watch.ride(event, round)); }
  post(event: GameEvents['letter'], round: Round): MissionId[] { return this.note(this.watch.post(event, round)); }
  hit(hit: ScoredHit, round: Round): MissionId[] { return this.note(this.watch.hit(hit, round)); }
  eat(food: string, round: Round): MissionId[] { return this.note(this.watch.eat(food, round)); }

  /** The ad to show now: the first one not done yet. */
  current(): { id: MissionId; done: number; steps: number } | null {
    const id = this.offered.find((one) => !this.completed.includes(one));
    if (!id) return null;
    const [done, steps] = this.watch.progress(id);
    return { id, done, steps };
  }

  finish(round: Round, page: Omit<ArchivedPage, 'date' | 'score'>): RoundGain {
    this.note(this.watch.end(round));
    const gain = finishRound(memory.saved.career, { date: this.date, mode: this.mode, completed: this.completed, meals: round.meals, score: round.score, page });
    memory.save({ career: gain.career });
    return gain;
  }

  choose(bird: BirdId) { if (this.unlocked(bird)) memory.save({ career: { ...memory.saved.career, bird } }); }

  /** A link that opens the same tasks with the same bird and says what to beat. */
  link(score: number): string {
    const { origin, pathname } = location;
    return origin + pathname + encodeChallenge({ missions: this.offered.length ? this.offered : [...this.edition().missions], bird: this.bird.id, score });
  }

  private note(found: MissionId[]): MissionId[] { this.completed.push(...found); return found; }
}
