import * as THREE from 'three';
import type { Flight } from '../pigeon/flight.ts';
import { hitCylinder, type Contact, type Segment } from './ballistics.ts';
import type { Footing } from './footing.ts';
import { corner, walkAt, type WalkNet, type WalkStart } from './layout.ts';
import { CHEST, clips, GOING, HAND_R, HEAD, type Motion } from './motions.ts';
import { PeopleMesh, REACH, type Cast } from './person-model.ts';
import { Props, type Prop } from './props.ts';
import { between, pick } from './random.ts';

export type Mood = 'calm' | 'look' | 'startled' | 'angry' | 'run' | 'umbrella' | 'photo' | 'cheer' | 'duck' | 'wipe' | 'blame' | 'shrug' | 'sleeve' | 'talk' | 'despair';
export type Role = 'tourist' | 'terrace' | 'wedding';

/** What someone does all the time: a guide with a group, washing a car, being the bride. */
export type Duty = 'guide' | 'sponge' | 'veil' | null;
/** How someone strolls when nothing happens. */
type Style = 'walk' | 'pockets' | 'texting' | 'snack' | 'handL' | 'handR';
/** What someone does while standing still. */
type Still = 'photo' | 'read' | 'munch' | 'show' | 'idle';
/** People who came together. They stop together and take the same turns. */
export interface Party { id: number; guided: boolean; leader: Person | null; pause: number; turns: Map<string, { walk: number; distance: number; direction: 1 | -1 }>; hits: number; /** Seconds until a guided group opens its umbrellas, once somebody was hit. */ opensIn: number; opened: boolean }

export interface Person {
  x: number; y: number; z: number; yaw: number; home: number;
  /** Index into the cast. */
  body: number; role: Role; look: PersonLook; colors: Float32Array | null; duty: Duty; style: Style; still: Still; wears: Prop[]; id: number; hits: number; /** The restaurant of a guest or a waiter. */ site: number | null; party: Party | null; /** Whom to look at while blaming or listening. */ facing: Person | null; blames: Person | null; scale: number; seated: boolean;
  mood: Mood; moodLeft: number; then: Mood[]; splatLeft: number;
  motion: Motion; /** 0 to 1 through the motion. */ phase: number; before: number; blend: number; lastX: number; lastZ: number;
  grown: number;
  walk: Walker | null;
  /** Hidden people are neither drawn nor hit, for example a wedding elsewhere. */
  hidden: boolean;
}
export interface PersonLook { shirt: THREE.Color; trousers: THREE.Color; /** Brightness of hair and skin. */ hair: number; skin: number; umbrella: THREE.Color; bag: THREE.Color; pattern: number }
interface Walker { id: number; distance: number; direction: 1 | -1; speed: number; side: number; pause: number; turns: number }

const RANGE = 235, WALKERS = 290, BLEND = 0.24;
/** Cloth as it is worn in a real street: mostly dark, grey and earthy, a few faded colours. */
const SHIRTS = [0x2b2d33, 0x3a4252, 0x6b6e70, 0xb9b3a6, 0x55594a, 0x7a3b36, 0x4a5a6a, 0xcfcac0, 0x6e5a48, 0x2f3b33, 0x8a7f74, 0x1f2430, 0x9a6f5a, 0x5f7480], TROUSERS = [0x2b3546, 0x4a4238, 0x1f2024, 0x7d705c, 0x3d4f66, 0x55585c, 0x34465c];
const BAGS = [0x23262c, 0x4c3a2c, 0x5b2a26, 0x2c3b46, 0x6a6252, 0x8a7a5e, 0x37402f];
const UMBRELLAS = [0x15171b, 0x1c2433, 0x3a1b1e, 0x24302a, 0x4b4a48];
const color = (hex: number) => new THREE.Color(hex);

export function randomLook(): PersonLook {
  return { shirt: color(pick(SHIRTS)), trousers: color(pick(TROUSERS)), hair: between(0.7, 1.15), skin: between(0.9, 1.08), umbrella: color(pick(UMBRELLAS)), bag: color(pick(BAGS)), pattern: Math.random() < 0.5 ? 0 : pick([1, 2, 3]) };
}

/** Everyone but the last two of the cast: the man in a suit and the bride. */
export const EVERYDAY = 16, SUIT = 16, BRIDE = 17;

let bag: number[] = [], ids = 0;
/** Deals the bodies like cards, so the same one does not come twice in a row, and never one from `taken`. */
function deal(taken: readonly number[] = []): number {
  if (bag.length < 6) bag = [...Array(EVERYDAY).keys()].sort(() => Math.random() - 0.5).concat(bag);
  const at = Math.max(0, bag.findIndex((body) => !taken.includes(body)));
  return bag.splice(at, 1)[0];
}

export function createPerson(role: Role, at: { x: number; y: number; z: number; yaw: number }, change: Partial<Person> = {}): Person {
  const wears: Prop[] = [], roll = Math.random();
  if (role === 'tourist') { if (roll < 0.26) wears.push('backpack'); else if (roll < 0.46) wears.push('tote'); if (Math.random() < 0.13) wears.push('camera'); }
  return {
    x: at.x, y: at.y, z: at.z, yaw: at.yaw, home: at.yaw, body: change.body ?? deal(), role, look: randomLook(), colors: null, duty: null, style: 'walk', still: pick(['photo', 'read', 'munch', 'show']), wears, id: ++ids, hits: 0, site: null, party: null, facing: null, blames: null, scale: between(0.94, 1.06), seated: false,
    mood: 'calm', moodLeft: 0, then: [], splatLeft: 0, motion: 'idle', phase: Math.random(), before: 0, blend: 1, lastX: at.x, lastZ: at.z, grown: 1, walk: null, hidden: false, ...change,
  };
}

export class People {
  readonly group = new THREE.Group();
  /** Someone who is being filmed; people around are drawn in full detail. */
  focus: { x: number; z: number } | null = null;
  private readonly mesh: PeopleMesh; private readonly props = new Props();
  /** Everyone near the pigeon this frame. */
  readonly near: Person[] = [];
  private readonly walkers: Person[] = [];
  private readonly standing: Person[] = [];
  private readonly net: WalkNet; private readonly footing: Footing;
  private starts: WalkStart[] = []; private startWeights: number[] = []; private startX = Infinity; private startZ = Infinity;

  constructor(net: WalkNet, footing: Footing, cast: Cast) {
    this.net = net; this.footing = footing;
    this.mesh = new PeopleMesh(cast);
    this.group.add(this.mesh.group, this.props.group);
  }

  /** People with a place of their own: guests, car owners, the wedding. */
  add(person: Person): Person { this.standing.push(person); return person; }

  update(dt: number, f: Flight) {
    // At the start and after a restart far away, people are simply already there.
    const moved = Math.hypot(f.x - this.startX, f.z - this.startZ), first = moved > 90;
    if (moved > 25) this.findStarts(f);
    if (first) this.walkers.length = 0;
    for (let tries = 0; this.walkers.length < WALKERS && tries < 400 && this.starts.length; tries++) this.spawnGroup(f, first);
    this.near.length = 0;
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const p = this.walkers[i];
      if ((p.x - f.x) ** 2 + (p.z - f.z) ** 2 > (RANGE + 15) ** 2 || p.walk!.turns > 4) {
        if (p.party?.leader === p) { p.party.leader = null; p.party.pause = 0; }
        this.walkers[i] = this.walkers.at(-1)!; this.walkers.pop(); continue;
      }
      this.stroll(p, dt);
      this.near.push(p);
    }
    for (const p of this.standing) if (!p.hidden && (p.x - f.x) ** 2 + (p.z - f.z) ** 2 < RANGE ** 2) this.near.push(p);
    if (this.wetFor > 0) { this.wetFor -= dt; for (const p of this.walkers) if (p.mood === 'umbrella') p.moodLeft = Math.max(p.moodLeft, 0.5 + (p.id % 10) * 0.3); else if (p.mood === 'calm' && Math.random() < dt) setMood(p, 'umbrella', 3); }
    this.mesh.begin(); this.props.begin();
    for (const p of this.near) this.act(p, dt, f);
    this.mesh.end(); this.props.end();
  }

  private findStarts(f: Flight) {
    this.startX = f.x; this.startZ = f.z;
    this.starts = []; this.startWeights = [];
    let sum = 0;
    for (const s of this.net.starts) if ((s.x - f.x) ** 2 + (s.z - f.z) ** 2 < RANGE ** 2) { this.starts.push(s); this.startWeights.push(sum += s.weight); }
  }

  private spawnGroup(f: Flight, anywhere: boolean) {
    const wanted = Math.random() * this.startWeights.at(-1)!;
    let low = 0, high = this.startWeights.length - 1;
    while (low < high) { const middle = (low + high) >> 1; if (this.startWeights[middle] < wanted) low = middle + 1; else high = middle; }
    const start = this.starts[low];
    // New people appear far away, where nobody notices.
    if (!anywhere && Math.hypot(start.x - f.x, start.z - f.z) < 110) return;
    this.join(start, anywhere, false);
  }

  /** Puts a new person, couple or group on a path. */
  private join(start: WalkStart, anywhere: boolean, tour: boolean) {
    const kind = this.net.walks[start.walk].kind, guided = tour || (kind !== 'path' && kind !== 'lane' && Math.random() < 0.03), pair = !guided && Math.random() < 0.3;
    const size = tour ? 12 : guided ? 9 : pair ? 2 : pick([1, 1, 2, 2, 3]), direction = Math.random() < 0.5 ? 1 : -1, speed = guided ? 0.6 : pair ? between(0.45, 0.75) : between(0.45, 1.25);
    const wide = kind === 'bridge' ? 3.4 : kind === 'street' ? 2 : kind === 'square' ? 1.5 : 0.8, side = between(-wide, wide);
    const party: Party | null = size > 1 ? { id: ++ids, guided, leader: null, pause: 0, turns: new Map(), hits: 0, opensIn: 0, opened: false } : null;
    // Nobody close by has the same body.
    const taken = this.walkers.filter((p) => Math.hypot(p.x - start.x, p.z - start.z) < 14).map((p) => p.body);
    for (let k = 0; k < size && this.walkers.length < WALKERS; k++) {
      const body = deal(taken), p = createPerson('tourist', { x: start.x, y: 0, z: start.z, yaw: 0 }, { grown: anywhere ? 1 : 0, body, party }), row = pair ? 0 : Math.floor((k + 1) / 2);
      taken.push(body);
      // Couples walk hand in hand, 0.62 m apart; the others keep loose rows.
      const beside = pair ? (k ? 0.31 : -0.31) * direction : k ? (k % 2 ? 0.5 : -0.5) + between(-0.12, 0.12) : 0;
      p.walk = { id: start.walk, distance: start.distance - direction * (row * 1.15 + (row ? between(-0.2, 0.2) : 0)), direction, speed, side: side + beside, pause: 0, turns: 0 };
      if (pair) p.style = k ? 'handL' : 'handR';
      else if (guided && k === 0) { p.duty = 'guide'; p.wears = []; party!.leader = p; }
      else p.style = pick(['walk', 'walk', 'walk', 'pockets', 'pockets', 'texting', 'snack']);
      if (party && !party.leader) party.leader = p;
      if (this.place(p)) this.walkers.push(p);
    }
  }

  /** Puts a walker on its path. Returns false when nobody can stand there. */
  private place(p: Person): boolean {
    const w = p.walk!, spot = walkAt(this.net.walks[w.id], w.distance);
    for (const side of [w.side, w.side * 0.4, 0]) {
      const x = spot.x + Math.cos(spot.yaw) * side, z = spot.z + Math.sin(spot.yaw) * side;
      if (!this.footing.open(x, z, 0.5)) continue;
      const jump = Math.hypot(x - p.x, z - p.z);
      if (jump > 0.3 && p.y !== 0 && jump < 4) { p.x += ((x - p.x) / jump) * 0.12; p.z += ((z - p.z) / jump) * 0.12; if (!this.footing.open(p.x, p.z, 0.3)) { p.x = x; p.z = z; } } else { p.x = x; p.z = z; }
      p.y = this.footing.floor(p.x, p.z);
      p.home = w.direction > 0 ? spot.yaw : spot.yaw + Math.PI;
      return true;
    }
    return false;
  }

  private stroll(p: Person, dt: number) {
    const w = p.walk!;
    const group = p.party;
    if (group) group.leader ??= p;
    if (group && group.leader === p && group.pause > 0) group.pause -= dt;
    if (w.pause > 0) w.pause -= dt;
    if ((w.pause > 0 || (group && group.pause > 0)) && p.mood === 'calm') return;
    const speed = p.mood === 'run' ? 4.6 : p.mood === 'calm' ? w.speed : p.mood === 'umbrella' ? w.speed * 0.8 : 0;
    if (!speed) return;
    const walk = this.net.walks[w.id], before = w.distance;
    w.distance += w.direction * speed * dt;
    if (w.distance < 0 || w.distance > walk.length) {
      const end = walk.line[w.distance < 0 ? 0 : walk.line.length - 1], key = corner(end), chosen = group?.turns.get(`${w.id} ${key}`);
      const options = this.net.joins.get(key)!.filter((o) => o.walk !== w.id), from = w.id;
      if (chosen) { w.id = chosen.walk; w.distance = chosen.distance; w.direction = chosen.direction; }
      else if (options.length) {
        const next = pick(options), length = this.net.walks[next.walk].length;
        w.id = next.walk; w.distance = next.distance;
        w.direction = next.distance < 0.1 ? 1 : next.distance > length - 0.1 ? -1 : Math.random() < 0.5 ? 1 : -1;
        group?.turns.set(`${from} ${key}`, { walk: w.id, distance: w.distance, direction: w.direction });
      } else { w.distance = before; w.direction = w.direction > 0 ? -1 : 1; }
      return;
    }
    if (!this.place(p)) { w.distance = before; w.direction = w.direction > 0 ? -1 : 1; w.turns++; return; }
    w.turns = Math.max(0, w.turns - dt * 0.2);
    if (p.mood === 'calm' && (!group || group.leader === p) && Math.random() < dt * (walk.kind === 'bridge' || walk.kind === 'square' ? 0.07 : 0.02)) { if (group) group.pause = group.guided ? between(9, 16) : between(4, 9); else { w.pause = between(3, 7); p.still = pick(['photo', 'photo', 'read', 'munch', 'show']); } }
  }

  private act(p: Person, dt: number, f: Flight) {
    p.grown = Math.min(1, p.grown + dt * 1.5);
    if (p.splatLeft > 0) p.splatLeft -= dt;
    if (p.mood !== 'calm') {
      p.moodLeft -= dt;
      if (p.moodLeft <= 0) { if (p.then.length) { p.mood = p.then.shift()!; if (p.mood === 'blame' && p.blames) { p.facing = p.blames; p.blames.facing = p; } p.moodLeft = p.mood === 'shrug' || p.mood === 'blame' ? between(2.4, 3.4) : between(4, 7); } else { p.mood = 'calm'; p.facing = null; } }
    }
    const dx = f.x - p.x, dy = f.y - p.y - 1.6, dz = f.z - p.z, level = Math.hypot(dx, dz);
    // A low pass makes people duck, a pigeon sitting nearby gets its picture taken.
    if (p.mood === 'calm' && level < 5 && dy < 4) { if (f.perched) { if (Math.random() < dt * 0.6) setMood(p, 'photo', 4); } else if (f.speed > 9) setMood(p, 'duck', 0.9, 'look'); }

    const moved = Math.hypot(p.x - p.lastX, p.z - p.lastZ), going = p.walk !== null && moved > dt * 0.1;
    p.lastX = p.x; p.lastZ = p.z;
    // In the pause no time passes, and everybody keeps the pose they are in.
    const motion = dt > 0 ? this.motion(p, going) : p.motion;
    if (motion !== p.motion) {
      p.before = this.frame(p); p.blend = 0;
      if (!(GOING.includes(motion) && GOING.includes(p.motion))) p.phase = Math.random();
      p.motion = motion;
    }
    p.blend = Math.min(1, p.blend + dt / BLEND);
    // Steps follow the way covered, so feet do not slide.
    const stride = this.mesh.cast.strides[p.body][motion];
    p.phase = (p.phase + (stride ? Math.min(moved, 1) / (stride * p.scale) : dt / clips[motion].seconds)) % 1;

    const watching = p.mood === 'look' || p.mood === 'photo' || p.mood === 'angry' || p.mood === 'cheer';
    let yaw = watching ? Math.atan2(dx, -dz) : p.home;
    const other = p.facing ?? (p.mood === 'calm' && !going && p.party?.guided ? (p.party.leader === p ? this.follower(p.party) : p.party.leader) : null);
    if (other && other !== p) yaw = Math.atan2(other.x - p.x, p.z - other.z);
    else if (p.mood === 'calm' && p.walk && !going) yaw += p.walk.side >= 0 ? 1.4 : -1.4;
    const turn = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
    p.yaw += turn * (1 - Math.exp((p.seated ? -2.5 : -6) * dt));
    if (p.hidden) return;

    const frame = this.frame(p), size = p.scale * p.grown, filmed = this.focus ? Math.hypot(this.focus.x - p.x, this.focus.z - p.z) + 5 : Infinity, distance = Math.min(Math.hypot(level, dy), filmed);
    this.mesh.push(p.body, distance, p.x, p.y, p.z, p.yaw, frame, p.before, p.blend, size, p.colors ??= pack(p.look));
    if (distance < REACH[1] * 2.5) this.props.put('contact', matrix.compose(at.set(p.x, p.y + 0.03, p.z), turned.setFromAxisAngle(UP, -p.yaw), scale.setScalar(p.seated ? size * 1.3 : size)));
    if (distance < REACH[1] * 2.5) this.carry(p, frame, size, distance);
  }

  private motion(p: Person, going: boolean): Motion {
    if (p.seated) return p.mood === 'calm' ? 'sit' : 'protest';
    switch (p.mood) {
      case 'calm':
        if (p.duty === 'sponge') return 'polish';
        if (p.duty === 'guide') return going ? 'carry' : 'point';
        if (going) return p.style;
        if (!p.walk) return 'idle';
        // Standing still: listening to the guide, taking pictures, chatting, eating.
        return p.party?.guided ? ((['idle', 'photo', 'show', 'read'] as const)[p.id % 4]) : p.party ? (p.party.leader === p ? (p.id % 2 ? 'photo' : 'show') : 'talk') : p.still;
      case 'look': return 'look';
      case 'photo': return 'film';
      case 'startled': return 'startled';
      case 'angry': return 'angry';
      case 'run': return going ? 'run' : 'wipe';
      case 'umbrella': return going ? 'carry' : 'hold';
      case 'cheer': return p.role === 'wedding' ? 'clap' : 'cheer';
      case 'duck': return 'duck';
      case 'wipe': return 'wipe';
      case 'blame': return 'blame';
      case 'shrug': return 'shrug';
      case 'sleeve': return 'sleeve';
      case 'talk': return 'talk';
      case 'despair': return 'despair';
    }
  }
  private follower(party: Party): Person | null { return this.near.find((p) => p.party === party && p !== party.leader) ?? null; }
  private frame(p: Person): number { const { from, frames } = clips[p.motion]; return from + (Math.floor(p.phase * frames) % frames); }

  /** Puts phones, umbrellas and the rest where the hand or the head is right now. */
  private carry(p: Person, frame: number, size: number, distance: number) {
    const phone = (p.motion === 'photo' || p.motion === 'film' || p.motion === 'texting' || p.motion === 'read' || p.motion === 'sleeve') && distance < REACH[1], umbrella = p.mood === 'umbrella' && !p.seated && p.blend > 0.6;
    const worn = distance < REACH[1] * 1.6 && p.wears.length > 0, snack = (p.motion === 'snack' || p.motion === 'munch') && distance < REACH[1];
    if (!phone && !umbrella && !worn && !snack && !p.duty && p.splatLeft <= 0) return;
    person.compose(at.set(p.x, p.y, p.z), turned.setFromAxisAngle(UP, -p.yaw), scale.setScalar(size));
    const joints = this.mesh.cast.bodies[p.body].joints;
    const held = (bone: number, upright: boolean) => {
      this.mesh.bone(p.body, frame, bone, matrix);
      const j = joints[bone];
      matrix.premultiply(person);
      if (upright) { at.set(j[0], j[1], j[2]).applyMatrix4(matrix); return matrix.compose(at, turned.setFromAxisAngle(UP, -p.yaw), scale.setScalar(size)); }
      return matrix.multiply(shift.makeTranslation(j[0], j[1], j[2]));
    };
    if (phone) this.props.put('phone', held(HAND_R, false).multiply(alongHand[p.body] ??= handTurn(joints)));
    if (umbrella) this.props.put('umbrella', held(HAND_R, true), p.look.umbrella);
    if (p.duty === 'guide' && !umbrella) this.props.put('baton', held(HAND_R, true), p.look.umbrella);
    if (snack) this.props.put('trdelnik', held(HAND_R, true));
    if (worn) for (const prop of p.wears) this.props.put(prop, held(CHEST, false), prop === 'camera' ? undefined : p.look.bag);
    if (p.duty === 'sponge' && p.motion === 'polish') this.props.put('sponge', held(HAND_R, false).multiply(alongHand[p.body] ??= handTurn(joints)));
    if (p.duty === 'veil') this.props.put('veil', held(HEAD, true).multiply(shift.makeTranslation(0, 0.1, 0.02)));
    if (p.splatLeft > 0) this.props.put('splat', held(HEAD, false).multiply(shift.makeTranslation(0, this.mesh.cast.bodies[p.body].tall - joints[HEAD][1] - 0.115, -0.02)));
  }

  /** Where calm people will be in a moment. */
  *soon(seconds: number): Generator<{ x: number; z: number }> {
    for (const p of this.near) if (!p.hidden && p.mood === 'calm') { const steps = this.pace(p) * seconds; yield { x: p.x + Math.sin(p.home) * steps, z: p.z - Math.cos(p.home) * steps }; }
  }

  /** How fast someone is walking right now. */
  pace(p: Person): number { return p.walk && p.motion !== 'run' && p.mood === 'calm' && p.walk.pause <= 0 && !(p.party && p.party.pause > 0) ? p.walk.speed : 0; }

  /** Is someone on this spot of the road? */
  standsAt(x: number, z: number, radius: number): boolean {
    for (const p of this.near) if (Math.abs(p.x - x) < radius + 0.4 && Math.abs(p.z - z) < radius + 0.4 && !p.hidden) return true;
    return false;
  }
  /** Those standing there run off. */
  clear(x: number, z: number, radius: number) {
    for (const p of this.near) if (p.walk && Math.hypot(p.x - x, p.z - z) < radius) { p.walk.pause = 0; if (p.party) p.party.pause = 0; setMood(p, 'run', 2.6); }
  }

  trace(s: Segment): { contact: Contact; person: Person } | null {
    let found: { contact: Contact; person: Person } | null = null;
    for (const p of this.near) {
      if (Math.abs(p.x - s.x1) > 6 || Math.abs(p.z - s.z1) > 6) continue;
      const contact = hitCylinder(s, p.x, p.z, 0.62, p.y, p.y + (p.seated ? 1.3 : 1.72) * p.scale);
      if (contact && (!found || contact.t < found.contact.t)) found = { contact, person: p };
    }
    return found;
  }

  /** `seconds` looks ahead: where people will have walked by then. */
  closest(x: number, y: number, z: number, reach: number, seconds = 0): Person | null {
    let best: Person | null = null, distance = reach;
    for (const p of this.near) {
      const steps = this.pace(p) * seconds;
      const d = Math.hypot(p.x + Math.sin(p.home) * steps - x, p.z - Math.cos(p.home) * steps - z);
      if (d < distance && Math.abs(p.y - y) < 2.5) { best = p; distance = d; }
    }
    return best;
  }

  /** Who is hit answers in a few steps. Returns the neighbour who gets the blame, if any. */
  hit(p: Person): Person | null {
    p.splatLeft = 60; p.hits++;
    // Four hits on a group mean four of its people.
    if (p.party) { if (p.hits === 1) p.party.hits++; if (p.party.guided && !p.party.opened && p.party.opensIn <= 0) p.party.opensIn = 9; }
    let suspect: Person | null = null;
    if (!p.seated && p.role === 'tourist') for (const other of this.near) if (other !== p && !other.seated && !other.hidden && Math.hypot(other.x - p.x, other.z - p.z) < 3.2 && Math.abs(other.y - p.y) < 1) { suspect = other; break; }
    if (suspect && Math.random() < 0.55) {
      setMood(p, 'startled', 0.9, ['wipe', 'blame', 'look', 'angry']); p.facing = null;
      setMood(suspect, 'look', 4.6, ['shrug', 'look']);
      // The turn to the neighbour comes only with the accusation.
      p.blames = suspect;
      return suspect;
    }
    setMood(p, 'startled', 0.9, p.role === 'wedding' ? [pick(['wipe', 'cheer', 'angry'] as const)] : p.seated ? ['angry'] : pick<Mood[]>([['look', 'angry'], ['wipe', 'sleeve'], ['look', 'sleeve'], ['wipe', 'umbrella'], ['angry', 'run'], ['look', 'wipe', 'angry']]));
    return null;
  }

  /** Tour groups whose patience has run out open their umbrellas together. */
  openUmbrellas(dt: number, opened: (party: Party) => void) {
    for (const p of this.walkers) {
      const { party } = p;
      if (!party?.guided || party.leader !== p || party.opened || party.opensIn <= 0) continue;
      party.opensIn -= dt;
      if (party.opensIn > 0 && party.hits < 4) continue;
      party.opened = true;
      for (const member of this.walkers) if (member.party === party) setMood(member, 'umbrella', between(18, 26));
      opened(party);
    }
  }
  /** Spots on the paths close by, for puddles. */
  spots(count: number, f: Flight): { x: number; y: number; z: number }[] {
    const near = this.starts.filter((s) => (s.x - f.x) ** 2 + (s.z - f.z) ** 2 < 70 ** 2);
    return near.length ? Array.from({ length: count }, () => { const s = pick(near), x = s.x + between(-2.5, 2.5), z = s.z + between(-2.5, 2.5), at = this.footing.open(x, z, 1) ? { x, z } : s; return { x: at.x, y: this.footing.floor(at.x, at.z), z: at.z }; }) : [];
  }

  /** Rain: whoever walks here puts an umbrella up, one after another. */
  rain(seconds: number) { for (const p of this.walkers) if (p.mood === 'calm') setMood(p, Math.random() < 0.85 ? 'look' : 'run', between(0.3, 2.2), 'umbrella'); this.wetFor = seconds; }
  private wetFor = 0;

  /** A tour group steps out ahead of the pigeon. Returns where, or null when there is no room. */
  bringTour(f: Flight): { x: number; y: number; z: number } | null {
    const sin = Math.sin(f.yaw), cos = Math.cos(f.yaw), choice = this.starts.filter((s) => { const dx = s.x - f.x, dz = s.z - f.z, front = dx * sin - dz * cos; return s.weight >= 3 && front > 45 && front < 130 && Math.abs(dx * cos + dz * sin) < front * 0.5; });
    if (!choice.length) return null;
    const start = pick(choice), before = this.walkers.length;
    this.walkers.length = Math.min(before, WALKERS - 12);
    this.join(start, false, true);
    return { x: start.x, y: this.footing.floor(start.x, start.z), z: start.z };
  }

  /** Everyone around looks up. `delight` is the chance of taking pictures and not cover. */
  alarm(x: number, y: number, z: number, reach: number, delight: number, except: Person | null): Person[] {
    const seen: Person[] = [];
    for (const p of this.near) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (p === except || d > reach || Math.abs(p.y - y) > 25 || p.mood === 'startled' || p.mood === 'angry' || p.mood === 'blame' || p.mood === 'shrug' || p.then.includes('shrug') || p.then.includes('blame')) continue;
      seen.push(p);
      // A tour group keeps staring until the guide has had enough.
      if (p.party?.guided && !p.party.opened) { setMood(p, 'look', between(0.5, 1.3), pick(['look', 'photo'] as const)); continue; }
      const next: Mood = Math.random() < delight ? pick(['photo', 'cheer'] as const) : d < 4 && !p.seated ? pick(['run', 'umbrella'] as const) : pick(['umbrella', 'look', 'photo'] as const);
      setMood(p, 'look', between(0.5, 1.3), next);
    }
    return seen;
  }
}

export function setMood(p: Person, mood: Mood, seconds: number, next: Mood | Mood[] | null = null) { p.mood = mood; p.moodLeft = seconds; p.then = next === null ? [] : Array.isArray(next) ? [...next] : [next]; p.facing = p.blames = null; }

const pack = (l: PersonLook) => Float32Array.of(l.shirt.r, l.shirt.g, l.shirt.b, l.pattern + l.hair / 2, l.trousers.r, l.trousers.g, l.trousers.b, l.skin);
const UP = new THREE.Vector3(0, 1, 0), person = new THREE.Matrix4(), matrix = new THREE.Matrix4(), shift = new THREE.Matrix4(), at = new THREE.Vector3(), scale = new THREE.Vector3(), turned = new THREE.Quaternion();
/** The modelled arm hangs at an angle; this turns -y along the fingers. */
const alongHand: THREE.Matrix4[] = [];
function handTurn(joints: [number, number, number][]): THREE.Matrix4 {
  const [e, h] = [joints[HAND_R - 1], joints[HAND_R]], way = new THREE.Vector3(h[0] - e[0], h[1] - e[1], h[2] - e[2]).normalize();
  return new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), way));
}
