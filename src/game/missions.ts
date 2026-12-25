/** Small ads in the evening paper: what has to happen, and a watch that notices when it does. Pure logic. */
import type { Mission, MissionId } from './career-types.ts';
import type { GameEvents, TargetKind } from './events.ts';
import { LONG_DROP, ROUND_SECONDS, type Round, type ScoredHit } from './round.ts';

type Point = readonly [x: number, z: number];

/** Places come from public/data, all at least 30 m from any victims' memorial. */
export const MISSION_LIST: readonly Mission[] = [
  { id: 'transfer', secret: false, place: [-60, 570], steps: 2 }, // four tram lines meet here
  { id: 'soup', secret: false, place: [-376, 12.7], steps: 3 }, // six terraces within 60 m
  { id: 'tradition', secret: false, place: [60.1, 57.1], steps: 2 }, // Karlova
  { id: 'bridge', secret: false, place: [-221, -7.5], steps: 5 },
  { id: 'white', secret: false, place: [-503.1, 2.9], steps: 1 }, // one of the squares for weddings
  { id: 'kafka', secret: false, place: [504.5, 538.7], steps: 2 },
  // The clock itself hangs too close to the memorial of the 27 executed.
  { id: 'nine', secret: false, place: null, steps: 1 },
  { id: 'hercules', secret: false, place: [-417, -436.4], steps: 3 },
  { id: 'colleagues', secret: false, place: [-342.8, 244.2], steps: 2 },
  { id: 'again', secret: false, place: null, steps: 2 },
  { id: 'stowaway', secret: false, place: [-60, 570], steps: 10 }, // seconds on the roof
  { id: 'post', secret: false, place: [549, -94], steps: 2 }, // the letter waits on Old Town Square
  { id: 'tour', secret: false, place: [-221, -7.5], steps: 4 },
  { id: 'decent', secret: true, place: null, steps: 1 },
  { id: 'inventory', secret: true, place: null, steps: 5 },
];

export const missionById = (id: MissionId): Mission => MISSION_LIST.find((mission) => mission.id === id)!;

/** Axis of Charles Bridge, midway between its two rows of statues. It bends once. */
const BRIDGE: readonly Point[] = [[-32, 30.5], [-282, -18], [-466, -72]];
/** The rows stand about 7 m from the axis; the rest is room for where the dropping lands. Takes in Bruncvík on his pillar. */
const BRIDGE_REACH = 12;

export function onCharlesBridge(x: number, z: number): boolean {
  return BRIDGE.slice(1).some(([bx, bz], i) => {
    const [ax, az] = BRIDGE[i], dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) <= BRIDGE_REACH;
  });
}

/** A tourist this near the penguins counts as somebody nearby, metres. */
const NEIGHBOURS = 90;
const PENGUINS = 'Tučňáci';
const LAST_SECONDS = 5;
/** Two hits closer than this are the same statue. */
const SAME_STATUE = 20;
const INVENTORY: readonly TargetKind[] = ['tourist', 'statue', 'car', 'tram', 'terrace'];

/** Follows one round. Make a new one for each. */
export class MissionWatch {
  private readonly left: Set<MissionId>; private readonly done = new Set<MissionId>();
  private round: Round | null = null;
  private combo: ScoredHit[] = [];
  private readonly onBridge = new Set<string>();
  private readonly kafkas: Point[] = []; private readonly hercules: Point[] = [];
  private cake = false;
  private penguins: Point | null = null; private washings = 0; private riding = 0; private letter = false; private grouped = 0;

  constructor(active: readonly MissionId[]) { this.left = new Set(active); }

  /** Call after the round scored the hit. */
  hit(hit: ScoredHit, round: Round): MissionId[] {
    this.round = round;
    if (hit.chain === 1) this.combo = [];
    this.combo.push(hit);
    if (hit.kind === 'statue' && hit.name) {
      if (onCharlesBridge(hit.x, hit.z)) this.onBridge.add(hit.name);
      if (hit.name === 'Franz Kafka') another(this.kafkas, hit);
      if (hit.name.startsWith('Herkul')) another(this.hercules, hit);
    }
    if (hit.name === PENGUINS) this.penguins = null;
    if (hit.kind === 'car') this.washings = Math.max(this.washings, hit.rewashed ? 2 : 1);
    this.grouped = Math.max(this.grouped, hit.groupHits ?? 0);
    const found = this.settle();
    if (this.penguins && hit.kind === 'tourist' && Math.hypot(hit.x - this.penguins[0], hit.z - this.penguins[1]) < NEIGHBOURS) found.push(...this.finish('colleagues'));
    if (hit.kind === 'wedding' && hit.fall >= LONG_DROP) found.push(...this.finish('white'));
    if (round.elapsed >= ROUND_SECONDS - LAST_SECONDS) found.push(...this.finish('nine'));
    if (this.cake && hit.kind === 'tourist') found.push(...this.finish('tradition'));
    this.cake = false;
    return found;
  }

  eat(food: string, round: Round): MissionId[] {
    this.round = round;
    if (food === 'trdelník' && !round.over) this.cake = true;
    return [];
  }

  /** Flew low past the penguins without a dropping. */
  pass({ x, z }: GameEvents['pass'], round: Round) { if (!round.over) this.penguins = [x, z]; }

  ride({ seconds, over }: GameEvents['ride'], round: Round): MissionId[] {
    this.round = round;
    if (round.over) return [];
    this.riding = seconds;
    const found = this.settle();
    if (over) this.riding = 0;
    return found;
  }

  post({ state }: GameEvents['letter'], round: Round): MissionId[] {
    this.round = round; this.letter = state === 'taken';
    return state === 'delivered' && !round.over ? this.finish('post') : [];
  }

  /** Call when the time is up. A round that was left early does not count as decent. */
  end(round: Round): MissionId[] {
    this.round = round;
    return round.over && round.drops === 0 ? this.finish('decent') : [];
  }

  /** Steps done now. Those of a combo fall back to 0 when it runs out. */
  progress(id: MissionId): [done: number, steps: number] {
    const { steps } = missionById(id);
    return [this.done.has(id) ? steps : Math.min(steps, this.count(id)), steps];
  }

  private count(id: MissionId): number {
    const combo = this.round?.combo ? this.combo : [];
    switch (id) {
      case 'transfer': return new Set(combo.map((hit) => (hit.kind === 'tram' ? hit.name : null)).filter((line) => line)).size;
      case 'soup': return combo.filter((hit) => hit.kind === 'terrace').length;
      case 'inventory': return INVENTORY.filter((kind) => combo.some((hit) => hit.kind === kind)).length;
      case 'bridge': return this.onBridge.size;
      case 'kafka': return this.kafkas.length;
      case 'hercules': return this.hercules.length;
      case 'colleagues': return this.penguins ? 1 : 0;
      case 'again': return this.washings;
      case 'stowaway': return this.riding;
      case 'post': return this.letter ? 1 : 0;
      case 'tour': return this.grouped;
      case 'tradition': return this.cake ? 1 : 0;
      default: return 0;
    }
  }

  /** Finishes everything whose steps are all there. */
  private settle(): MissionId[] {
    return [...this.left].filter((id) => this.count(id) >= missionById(id).steps).flatMap((id) => this.finish(id));
  }

  private finish(id: MissionId): MissionId[] {
    if (!this.left.delete(id)) return [];
    this.done.add(id);
    return [id];
  }
}

/** Remembers a statue by its place, because several share a name. */
function another(seen: Point[], { x, z }: ScoredHit) {
  if (seen.every(([sx, sz]) => Math.hypot(x - sx, z - sz) > SAME_STATUE)) seen.push([x, z]);
}
