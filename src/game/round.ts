/** Rules of one round. Pure logic: no rendering, no page, so it runs in tests. */
import type { Traits } from './career-types.ts';
import type { GameEvents, TargetKind } from './events.ts';
import { isMemorial } from './memorials.ts';

export const ROUND_SECONDS = 180;
export const COMBO_SECONDS = 6;
export const MAX_COMBO = 5;
export const MAX_AMMO = 12;
const START_AMMO = 8, MEAL = 4;
/** The ordinary pigeon. Other birds in birds.ts change a few of these. */
export const ORDINARY: Readonly<Traits> = { maxAmmo: MAX_AMMO, startAmmo: START_AMMO, comboSeconds: COMBO_SECONDS, climb: 1, speed: 1, turn: 1, wobble: 0 };

export const POINTS: Record<TargetKind, number> = { tourist: 100, terrace: 120, car: 150, tram: 200, statue: 250, wedding: 400 };
export const BONUS = { namedStatue: 150, wedding: 300, longDrop: 200, sameDive: 100 };
export const LONG_DROP = 40;
/** Somebody who was hit a moment ago is worth almost nothing, until this many seconds after the last hit. */
export const AGAIN = { points: 10, seconds: 30 };

const GRAVITY = 9.81, DROP_LIFETIME = 12;
/** Radians of nose-down pitch. Two limits, so a wobble does not split one dive into two. */
const DIVE_STARTS = -0.6, DIVE_ENDS = -0.25;

export type BonusKind = keyof typeof BONUS;

export interface ScoredHit {
  kind: TargetKind; name: string | null;
  points: number; combo: number; bonuses: BonusKind[];
  /** Metres the dropping fell, or 0 when its drop is not known. */
  fall: number;
  x: number; y: number; z: number;
  /** Order in its combo: 1 starts a new one. The multiplier cannot tell, because a repeated kind does not raise it. */
  chain: number;
  /** A car whose owner has washed it again, and how many of one tour group were hit. */
  rewashed?: boolean; groupHits?: number;
  /** The same person as a moment ago. */
  again?: boolean;
}

const NO_KINDS: readonly TargetKind[] = [];

interface Drop { y: number; at: number; dive: number }

export class Round {
  /** Seconds on the round clock. */
  elapsed = 0;
  /** While true the round clock stands still, but the pigeon can already play. */
  waiting = false;
  score = 0; ammo: number;
  readonly maxAmmo: number;
  /** A surprise may stretch the window or make hits count more for a while. */
  comboSeconds: number; boost = 1;
  drops = 0; meals = 0; bestCombo = 0; bestDive = 0;
  readonly hits: ScoredHit[] = [];

  /** Seconds that always run. Falls and combos go by these, so waiting does not stop a dropping in the air. */
  private time = 0;
  private kinds: TargetKind[] = []; private chain = 0; private lastHit = -Infinity;
  private pending: Drop[] = [];
  private dive = 0; private diving = false;
  private readonly diveHits = new Map<number, number>();
  private readonly names = new Set<string>(); private readonly people = new Map<number, number>();

  constructor({ maxAmmo, startAmmo, comboSeconds }: Traits = ORDINARY) {
    this.maxAmmo = maxAmmo; this.ammo = Math.min(startAmmo, maxAmmo); this.comboSeconds = comboSeconds;
  }

  get over() { return this.elapsed >= ROUND_SECONDS; }
  get secondsLeft() { return Math.max(0, Math.ceil(ROUND_SECONDS - this.elapsed)); }
  get canDrop() { return !this.over && this.ammo > 0; }
  /** Multiplier of the last hit while its time window is open, otherwise 0. */
  get combo() { return Math.min(MAX_COMBO, this.chainKinds.length); }
  /** Different kinds hit in the running combo, in order. Each new one raises the multiplier. */
  get chainKinds(): readonly TargetKind[] { return this.time - this.lastHit <= this.comboSeconds ? this.kinds : NO_KINDS; }

  update(dt: number, pitch = 0) {
    if (this.over) return;
    this.time += dt;
    if (!this.waiting) this.elapsed = Math.min(ROUND_SECONDS, this.elapsed + dt);
    if (!this.diving && pitch < DIVE_STARTS) { this.diving = true; this.dive++; }
    else if (this.diving && pitch > DIVE_ENDS) this.diving = false;
    if (this.pending.length && this.time - this.pending[0].at > DROP_LIFETIME) this.pending.shift();
  }

  drop(event: GameEvents['drop']) {
    if (!this.canDrop) return;
    this.ammo--; this.drops++;
    this.pending.push({ y: event.y, at: this.time, dive: this.diving ? this.dive : 0 });
  }

  eat() {
    if (this.over) return;
    this.meals++;
    this.ammo = Math.min(this.maxAmmo, this.ammo + MEAL);
  }

  /** Scores a hit. Returns null when it does not count. */
  hit({ kind, name, x, y, z, rewashed, groupHits, person }: GameEvents['hit']): ScoredHit | null {
    if (this.over || (kind === 'statue' && isMemorial(name, x, z))) return null;
    const drop = this.origin(y), fall = drop ? drop.y - y : 0;

    const last = person === undefined ? undefined : this.people.get(person);
    if (person !== undefined) this.people.set(person, this.time);
    if (last !== undefined && this.time - last < AGAIN.seconds) {
      // Neither starts a combo nor keeps one alive.
      const scored: ScoredHit = { kind, name, points: AGAIN.points, combo: this.combo, bonuses: [], fall, x, y, z, chain: this.chain, again: true };
      this.score += scored.points; this.hits.push(scored);
      return scored;
    }

    const bonuses: BonusKind[] = [];
    let base = POINTS[kind];
    if (kind === 'statue' && name && !this.names.has(name)) { bonuses.push('namedStatue'); base += BONUS.namedStatue; this.names.add(name); }
    if (kind === 'wedding') { bonuses.push('wedding'); base += BONUS.wedding; }
    if (fall >= LONG_DROP) { bonuses.push('longDrop'); base += BONUS.longDrop; }
    if (drop?.dive) {
      const count = (this.diveHits.get(drop.dive) ?? 0) + 1;
      this.diveHits.set(drop.dive, count);
      if (count > 1) { bonuses.push('sameDive'); base += BONUS.sameDive * (count - 1); }
      this.bestDive = Math.max(this.bestDive, count);
    }

    if (!this.combo) { this.kinds = []; this.chain = 0; }
    if (!this.kinds.includes(kind)) this.kinds.push(kind);
    this.chain++; this.lastHit = this.time;
    const { combo } = this;
    this.bestCombo = Math.max(this.bestCombo, combo);
    const scored = { kind, name, points: base * combo * this.boost, combo, bonuses, fall, x, y, z, chain: this.chain, rewashed, groupHits };
    this.score += scored.points;
    this.hits.push(scored);
    return scored;
  }

  /** Events carry no id, so find the drop whose falling time fits this hit best. */
  private origin(y: number): Drop | null {
    let best: Drop | null = null, error = Infinity;
    for (const drop of this.pending) {
      if (drop.y < y) continue;
      const miss = Math.abs(this.time - drop.at - Math.sqrt((2 * (drop.y - y)) / GRAVITY));
      if (miss < error) { best = drop; error = miss; }
    }
    return best;
  }
}

/** The hit that leads the newspaper: the one worth most, the first of equals. */
export const topHit = (hits: readonly ScoredHit[]): ScoredHit | null =>
  hits.reduce<ScoredHit | null>((top, hit) => (!top || hit.points > top.points ? hit : top), null);
