/** Rules of one round. Pure logic: no rendering, no page, so it runs in tests. */
import type { GameEvents, TargetKind } from './events.ts';
import { isMemorial } from './memorials.ts';

export const ROUND_SECONDS = 180;
export const COMBO_SECONDS = 6;
export const MAX_COMBO = 5;
export const MAX_AMMO = 12;
const START_AMMO = 8, MEAL = 4;

export const POINTS: Record<TargetKind, number> = { tourist: 100, terrace: 120, car: 150, tram: 200, statue: 250, wedding: 400 };
export const BONUS = { namedStatue: 150, wedding: 300, longDrop: 200, sameDive: 100 };
export const LONG_DROP = 40;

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
}

interface Drop { y: number; at: number; dive: number }

export class Round {
  elapsed = 0; score = 0; ammo = START_AMMO;
  drops = 0; meals = 0; bestCombo = 0; bestDive = 0;
  readonly hits: ScoredHit[] = [];

  private chain = 0; private lastHit = -Infinity;
  private pending: Drop[] = [];
  private dive = 0; private diving = false;
  private readonly diveHits = new Map<number, number>();
  private readonly names = new Set<string>();

  get over() { return this.elapsed >= ROUND_SECONDS; }
  get secondsLeft() { return Math.max(0, Math.ceil(ROUND_SECONDS - this.elapsed)); }
  get canDrop() { return !this.over && this.ammo > 0; }
  /** Multiplier of the last hit while its time window is open, otherwise 0. */
  get combo() { return this.elapsed - this.lastHit <= COMBO_SECONDS ? this.chain : 0; }

  update(dt: number, pitch = 0) {
    if (this.over) return;
    this.elapsed = Math.min(ROUND_SECONDS, this.elapsed + dt);
    if (!this.diving && pitch < DIVE_STARTS) { this.diving = true; this.dive++; }
    else if (this.diving && pitch > DIVE_ENDS) this.diving = false;
    if (this.pending.length && this.elapsed - this.pending[0].at > DROP_LIFETIME) this.pending.shift();
  }

  drop(event: GameEvents['drop']) {
    if (!this.canDrop) return;
    this.ammo--; this.drops++;
    this.pending.push({ y: event.y, at: this.elapsed, dive: this.diving ? this.dive : 0 });
  }

  eat() {
    if (this.over) return;
    this.meals++;
    this.ammo = Math.min(MAX_AMMO, this.ammo + MEAL);
  }

  /** Scores a hit. Returns null when it does not count. */
  hit({ kind, name, x, y, z }: GameEvents['hit']): ScoredHit | null {
    if (this.over || (kind === 'statue' && isMemorial(name))) return null;
    const drop = this.origin(y), fall = drop ? drop.y - y : 0;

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

    this.chain = Math.min(MAX_COMBO, this.combo + 1);
    this.lastHit = this.elapsed;
    this.bestCombo = Math.max(this.bestCombo, this.chain);
    const scored = { kind, name, points: base * this.chain, combo: this.chain, bonuses, fall, x, y, z };
    this.score += scored.points;
    this.hits.push(scored);
    return scored;
  }

  /** Events carry no id, so find the drop whose falling time fits this hit best. */
  private origin(y: number): Drop | null {
    let best: Drop | null = null, error = Infinity;
    for (const drop of this.pending) {
      if (drop.y < y) continue;
      const miss = Math.abs(this.elapsed - drop.at - Math.sqrt((2 * (drop.y - y)) / GRAVITY));
      if (miss < error) { best = drop; error = miss; }
    }
    return best;
  }
}

/** The hit that leads the newspaper: the one worth most, the first of equals. */
export const topHit = (hits: readonly ScoredHit[]): ScoredHit | null =>
  hits.reduce<ScoredHit | null>((top, hit) => (!top || hit.points > top.points ? hit : top), null);
