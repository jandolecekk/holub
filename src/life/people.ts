import * as THREE from 'three';
import type { Flight } from '../pigeon/flight.ts';
import { hitCylinder, type Contact, type Segment } from './ballistics.ts';
import type { Footing } from './footing.ts';
import { corner, walkAt, type WalkNet, type WalkStart } from './layout.ts';
import { GEAR, packLook, PeopleMesh, type PersonLook } from './person-model.ts';
import { between, pick } from './random.ts';

export type Mood = 'calm' | 'look' | 'startled' | 'angry' | 'run' | 'umbrella' | 'photo' | 'cheer' | 'duck';
export type Role = 'tourist' | 'terrace' | 'wedding';

export interface Person {
  x: number; y: number; z: number; yaw: number; home: number;
  role: Role; look: PersonLook; colors: Float32Array | null; gear: number; scale: number; seated: boolean;
  mood: Mood; moodLeft: number; next: Mood | null; clock: number; splatLeft: number;
  /** Smoothed pose: legs, arms, head up, lean. */
  pose: [number, number, number, number, number, number];
  grown: number;
  walk: Walker | null;
  /** Hidden people are neither drawn nor hit, for example a wedding elsewhere. */
  hidden: boolean;
}
interface Walker { id: number; distance: number; direction: 1 | -1; speed: number; side: number; pause: number; turns: number }

const REACH = 235, WALKERS = 290, CAPACITY = 620, DETAIL = 60;
const SKINS = [0xf2cdb0, 0xe2ae88, 0xc88a62, 0x9a6240, 0x6b4129, 0xf6d9c4], HAIRS = [0x2a1c14, 0x5a3a20, 0x8a5a2a, 0xcaa35c, 0x8d8d8d, 0x15120f, 0x9c3f1c];
const SHIRTS = [0x2b2d33, 0x3a4252, 0x6b6e70, 0xb9b3a6, 0x55594a, 0x7a3b36, 0x4a5a6a, 0xcfcac0, 0x6e5a48, 0x2f3b33, 0x8a7f74, 0x1f2430], TROUSERS = [0x27303f, 0x4a4238, 0x1b1c20, 0x7d705c, 0x35455a, 0x55585c];
const color = (hex: number) => new THREE.Color(hex);

export function randomLook(): PersonLook {
  return { skin: color(pick(SKINS)), hair: color(pick(HAIRS)), shirt: color(pick(SHIRTS)), trousers: color(pick(TROUSERS)), accent: color(pick(SHIRTS)) };
}

export function createPerson(role: Role, at: { x: number; y: number; z: number; yaw: number }, change: Partial<Person> = {}): Person {
  let gear = 0;
  if (Math.random() < 0.3) gear |= GEAR.backpack;
  if (Math.random() < 0.22) gear |= GEAR.hat; else if (Math.random() < 0.3) gear |= GEAR.bun;
  if (Math.random() < 0.25) gear |= GEAR.dress;
  return {
    x: at.x, y: at.y, z: at.z, yaw: at.yaw, home: at.yaw, role, look: randomLook(), colors: null, gear, scale: between(0.92, 1.08), seated: false,
    mood: 'calm', moodLeft: 0, next: null, clock: Math.random() * 20, splatLeft: 0, pose: [0, 0, 0, 0, 0, 0], grown: 1, walk: null, hidden: false, ...change,
  };
}

export class People {
  readonly group = new THREE.Group();
  private readonly detailed = new PeopleMesh(CAPACITY, false); private readonly distant = new PeopleMesh(CAPACITY, true);
  /** Everyone near the pigeon this frame. */
  readonly near: Person[] = [];
  private readonly walkers: Person[] = [];
  private readonly standing: Person[] = [];
  private readonly net: WalkNet; private readonly footing: Footing;
  private starts: WalkStart[] = []; private startWeights: number[] = []; private startX = Infinity; private startZ = Infinity;

  constructor(net: WalkNet, footing: Footing) {
    this.net = net; this.footing = footing;
    this.group.add(this.detailed.mesh, this.distant.mesh);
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
      if ((p.x - f.x) ** 2 + (p.z - f.z) ** 2 > (REACH + 15) ** 2 || p.walk!.turns > 4) { this.walkers[i] = this.walkers.at(-1)!; this.walkers.pop(); continue; }
      this.stroll(p, dt);
      this.near.push(p);
    }
    for (const p of this.standing) if (!p.hidden && (p.x - f.x) ** 2 + (p.z - f.z) ** 2 < REACH ** 2) this.near.push(p);
    this.detailed.begin(); this.distant.begin();
    for (const p of this.near) this.act(p, dt, f);
    this.detailed.end(); this.distant.end();
  }

  private findStarts(f: Flight) {
    this.startX = f.x; this.startZ = f.z;
    this.starts = []; this.startWeights = [];
    let sum = 0;
    for (const s of this.net.starts) if ((s.x - f.x) ** 2 + (s.z - f.z) ** 2 < REACH ** 2) { this.starts.push(s); this.startWeights.push(sum += s.weight); }
  }

  private spawnGroup(f: Flight, anywhere: boolean) {
    const wanted = Math.random() * this.startWeights.at(-1)!;
    let low = 0, high = this.startWeights.length - 1;
    while (low < high) { const middle = (low + high) >> 1; if (this.startWeights[middle] < wanted) low = middle + 1; else high = middle; }
    const start = this.starts[low];
    // New people appear far away, where nobody notices.
    if (!anywhere && Math.hypot(start.x - f.x, start.z - f.z) < 110) return;
    const kind = this.net.walks[start.walk].kind, guided = kind !== 'path' && Math.random() < 0.05;
    const size = guided ? 9 : pick([1, 1, 2, 2, 3]), direction = Math.random() < 0.5 ? 1 : -1, speed = guided ? 0.6 : between(0.45, 0.95);
    const wide = kind === 'bridge' ? 3.4 : kind === 'street' ? 2 : kind === 'square' ? 1.5 : 0.8, side = between(-wide, wide);
    for (let k = 0; k < size && this.walkers.length < WALKERS; k++) {
      const p = createPerson('tourist', { x: start.x, y: 0, z: start.z, yaw: 0 }, { grown: anywhere ? 1 : 0 });
      const row = Math.floor((k + 1) / 2);
      p.walk = { id: start.walk, distance: start.distance - direction * row * 1.1, direction, speed, side: side + (k ? (k % 2 ? 0.45 : -0.45) : 0), pause: 0, turns: 0 };
      if (guided) { p.gear &= ~(GEAR.flag | GEAR.dress); if (k === 0) p.gear |= GEAR.flag; else p.gear |= GEAR.backpack; }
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
    if (w.pause > 0) { w.pause -= dt; if (p.mood === 'calm') return; }
    const speed = p.mood === 'run' ? 4.6 : p.mood === 'calm' ? w.speed : p.mood === 'umbrella' ? w.speed * 0.8 : 0;
    if (!speed) return;
    const walk = this.net.walks[w.id], before = w.distance;
    w.distance += w.direction * speed * dt;
    if (w.distance < 0 || w.distance > walk.length) {
      const end = walk.line[w.distance < 0 ? 0 : walk.line.length - 1];
      const options = this.net.joins.get(corner(end))!.filter((o) => o.walk !== w.id);
      if (options.length) {
        const next = pick(options), length = this.net.walks[next.walk].length;
        w.id = next.walk; w.distance = next.distance;
        w.direction = next.distance < 0.1 ? 1 : next.distance > length - 0.1 ? -1 : Math.random() < 0.5 ? 1 : -1;
      } else { w.distance = before; w.direction = w.direction > 0 ? -1 : 1; }
      return;
    }
    if (!this.place(p)) { w.distance = before; w.direction = w.direction > 0 ? -1 : 1; w.turns++; return; }
    w.turns = Math.max(0, w.turns - dt * 0.2);
    if (p.mood === 'calm' && !(p.gear & GEAR.flag) && Math.random() < dt * (walk.kind === 'bridge' || walk.kind === 'square' ? 0.07 : 0.02)) w.pause = between(4, 10);
  }

  private act(p: Person, dt: number, f: Flight) {
    p.clock += dt;
    p.grown = Math.min(1, p.grown + dt * 1.5);
    if (p.splatLeft > 0) { p.splatLeft -= dt; if (p.splatLeft <= 0) p.gear &= ~GEAR.splat; }
    if (p.mood !== 'calm') {
      p.moodLeft -= dt;
      if (p.moodLeft <= 0) { if (p.next) { p.mood = p.next; p.next = null; p.moodLeft = between(6, 9); } else p.mood = 'calm'; }
    }
    const dx = f.x - p.x, dy = f.y - p.y - 1.6, dz = f.z - p.z, level = Math.hypot(dx, dz);
    // A low pass makes people duck, a pigeon sitting nearby gets its picture taken.
    if (p.mood === 'calm' && level < 5 && dy < 4) { if (f.perched) { if (Math.random() < dt * 0.6) setMood(p, 'photo', 4); } else if (f.speed > 9) setMood(p, 'duck', 0.9, 'look'); }

    const c = p.clock, up = Math.atan2(dy, Math.max(level, 1)), pigeon = Math.atan2(dx, -dz);
    let legL = 0, legR = 0, armL = 0, armR = 0, head = 0, lean = 0, yaw = p.home, gear = p.gear;
    const strolling = p.walk && !(p.walk.pause > 0 && p.mood === 'calm');
    if (p.seated) { legL = legR = 1.5; armL = 0.9 + Math.sin(c * 0.7) * 0.15; armR = 0.9 + Math.max(0, Math.sin(c * 0.5)) * 0.9; }
    const swing = (rate: number, size: number) => { legL = Math.sin(c * rate) * size; legR = -legL; armL = -legL * 0.8; armR = legL * 0.8; };
    switch (p.mood) {
      case 'calm':
        if (strolling) { swing(5, 0.36); if (gear & GEAR.flag) armR = 2.7; }
        else if (p.walk) { gear |= GEAR.phone; armR = 1.55; armL = 1.35; head = 0.12; yaw = p.home + (p.walk.side >= 0 ? 1.4 : -1.4); }
        else if (gear & GEAR.sponge) { armR = 1.3 + Math.sin(c * 5) * 0.3; armL = 0.4; lean = 0.25; }
        break;
      case 'look': head = Math.min(0.9, up); yaw = pigeon; armR += 0.2; break;
      case 'photo': head = Math.min(0.8, up); yaw = pigeon; armR = 1.55 + up * 0.8; armL = 1.3 + up * 0.8; gear |= GEAR.phone; break;
      case 'startled': head = 0.7; armL = armR = 2.2 + Math.sin(c * 30) * 0.12; lean = -0.12; break;
      case 'angry': head = Math.min(0.8, up); yaw = pigeon; armR = 2.5 + Math.sin(c * 14) * 0.4; armL = 0.5; lean = 0.08; break;
      case 'run': if (p.walk) swing(15, 1); else { legL = Math.sin(c * 15) * 0.5; legR = -legL; } armL = 2.7 + Math.sin(c * 17) * 0.35; armR = 2.7 - Math.sin(c * 17) * 0.35; lean = p.walk ? 0.22 : 0; if (!p.walk) yaw = p.home + c * 5; break;
      case 'umbrella': if (p.walk) swing(6, 0.4); gear |= GEAR.umbrella; armR = 2.5; head = 0.15; break;
      case 'cheer': head = Math.min(0.5, up); armL = armR = 2.6 + Math.sin(c * 11) * 0.3; break;
      case 'duck': lean = 0.75; head = -0.3; armL = armR = 2.4; break;
    }
    if (gear & GEAR.flag && p.mood !== 'run') armR = 2.7;
    if (gear & GEAR.dress) { legL *= 0.5; legR *= 0.5; }
    const s = p.pose, ease = 1 - Math.exp(-14 * dt), target = [legL, legR, armL, armR, head, lean];
    for (let i = 0; i < 6; i++) s[i] += (target[i] - s[i]) * ease;
    const turn = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
    p.yaw += p.seated ? turn * ease * 0.3 : turn * ease * 0.7;
    if (p.hidden) return;
    (level ** 2 + dy ** 2 < DETAIL ** 2 || p.splatLeft > 0 ? this.detailed : this.distant).push(p.x, p.y, p.z, p.yaw, s[0], s[1], s[2], s[3], s[4], s[5], p.seated ? 1 : 0, p.scale * p.grown, gear, p.colors ??= packLook(p.look));
  }

  trace(s: Segment): { contact: Contact; person: Person } | null {
    let found: { contact: Contact; person: Person } | null = null;
    for (const p of this.near) {
      if (Math.abs(p.x - s.x1) > 6 || Math.abs(p.z - s.z1) > 6) continue;
      const contact = hitCylinder(s, p.x, p.z, 0.5, p.y, p.y + (p.seated ? 1.4 : 1.8) * p.scale);
      if (contact && (!found || contact.t < found.contact.t)) found = { contact, person: p };
    }
    return found;
  }

  /** `seconds` looks ahead: where people will have walked by then. */
  closest(x: number, y: number, z: number, reach: number, seconds = 0): Person | null {
    let best: Person | null = null, distance = reach;
    for (const p of this.near) {
      const steps = p.walk && p.mood === 'calm' && p.walk.pause <= 0 ? p.walk.speed * seconds : 0;
      const d = Math.hypot(p.x + Math.sin(p.home) * steps - x, p.z - Math.cos(p.home) * steps - z);
      if (d < distance && Math.abs(p.y - y) < 2.5) { best = p; distance = d; }
    }
    return best;
  }

  hit(p: Person) {
    p.gear |= GEAR.splat; p.splatLeft = 60;
    setMood(p, 'startled', 0.9, p.role === 'wedding' ? pick(['run', 'cheer', 'angry'] as const) : p.seated ? 'angry' : pick(['angry', 'angry', 'run', 'umbrella'] as const));
  }

  /** Everyone around looks up. `delight` is the chance of taking pictures and not cover. */
  alarm(x: number, y: number, z: number, reach: number, delight: number, except: Person | null): Person[] {
    const seen: Person[] = [];
    for (const p of this.near) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (p === except || d > reach || Math.abs(p.y - y) > 25 || p.mood === 'startled' || p.mood === 'angry') continue;
      seen.push(p);
      const next: Mood = Math.random() < delight ? pick(['photo', 'cheer'] as const) : d < 4 && !p.seated ? pick(['run', 'umbrella'] as const) : pick(['umbrella', 'look', 'photo'] as const);
      setMood(p, 'look', between(0.5, 1.3), next);
    }
    return seen;
  }
}

export function setMood(p: Person, mood: Mood, seconds: number, next: Mood | null = null) { p.mood = mood; p.moodLeft = seconds; p.next = next; }
