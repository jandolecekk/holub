import * as THREE from 'three';
import type { Flight } from '../pigeon/flight.ts';
import { hitCylinder, type Contact, type Segment } from './ballistics.ts';
import type { Footing } from './footing.ts';
import { corner, walkAt, type WalkNet, type WalkStart } from './layout.ts';
import { clips, GOING, HAND_R, HEAD, type Motion } from './motions.ts';
import { PeopleMesh, REACH, type Cast } from './person-model.ts';
import { Props } from './props.ts';
import { between, pick } from './random.ts';

export type Mood = 'calm' | 'look' | 'startled' | 'angry' | 'run' | 'umbrella' | 'photo' | 'cheer' | 'duck' | 'wipe';
export type Role = 'tourist' | 'terrace' | 'wedding';

/** What someone has with them, besides what the mood adds. */
export type Carried = 'flag' | 'sponge' | 'veil' | null;

export interface Person {
  x: number; y: number; z: number; yaw: number; home: number;
  /** Index into the cast. */
  body: number; role: Role; look: PersonLook; colors: Float32Array | null; carries: Carried; scale: number; seated: boolean;
  mood: Mood; moodLeft: number; next: Mood | null; splatLeft: number;
  motion: Motion; /** 0 to 1 through the motion. */ phase: number; before: number; blend: number; lastX: number; lastZ: number;
  grown: number;
  walk: Walker | null;
  /** Hidden people are neither drawn nor hit, for example a wedding elsewhere. */
  hidden: boolean;
}
export interface PersonLook { shirt: THREE.Color; trousers: THREE.Color; /** Brightness of hair and skin. */ hair: number; skin: number; umbrella: THREE.Color }
interface Walker { id: number; distance: number; direction: 1 | -1; speed: number; side: number; pause: number; turns: number }

const RANGE = 235, WALKERS = 290, BLEND = 0.24;
/** Cloth as it is worn in a real street: mostly dark, grey and earthy, a few faded colours. */
const SHIRTS = [0x2b2d33, 0x3a4252, 0x6b6e70, 0xb9b3a6, 0x55594a, 0x7a3b36, 0x4a5a6a, 0xcfcac0, 0x6e5a48, 0x2f3b33, 0x8a7f74, 0x1f2430, 0x9a6f5a, 0x5f7480], TROUSERS = [0x2b3546, 0x4a4238, 0x1f2024, 0x7d705c, 0x3d4f66, 0x55585c, 0x34465c];
const UMBRELLAS = [0x15171b, 0x1c2433, 0x3a1b1e, 0x24302a, 0x4b4a48];
const color = (hex: number) => new THREE.Color(hex);

export function randomLook(): PersonLook {
  return { shirt: color(pick(SHIRTS)), trousers: color(pick(TROUSERS)), hair: between(0.7, 1.15), skin: between(0.9, 1.08), umbrella: color(pick(UMBRELLAS)) };
}

/** The first ten bodies are ordinary people; then the man in a suit and the bride. */
export const EVERYDAY = 10, SUIT = 10, BRIDE = 11;

export function createPerson(role: Role, at: { x: number; y: number; z: number; yaw: number }, change: Partial<Person> = {}): Person {
  return {
    x: at.x, y: at.y, z: at.z, yaw: at.yaw, home: at.yaw, body: Math.floor(Math.random() * EVERYDAY), role, look: randomLook(), colors: null, carries: null, scale: between(0.95, 1.06), seated: false,
    mood: 'calm', moodLeft: 0, next: null, splatLeft: 0, motion: 'idle', phase: Math.random(), before: 0, blend: 1, lastX: at.x, lastZ: at.z, grown: 1, walk: null, hidden: false, ...change,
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
      if ((p.x - f.x) ** 2 + (p.z - f.z) ** 2 > (RANGE + 15) ** 2 || p.walk!.turns > 4) { this.walkers[i] = this.walkers.at(-1)!; this.walkers.pop(); continue; }
      this.stroll(p, dt);
      this.near.push(p);
    }
    for (const p of this.standing) if (!p.hidden && (p.x - f.x) ** 2 + (p.z - f.z) ** 2 < RANGE ** 2) this.near.push(p);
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
    const kind = this.net.walks[start.walk].kind, guided = kind !== 'path' && Math.random() < 0.025;
    const size = guided ? 9 : pick([1, 1, 2, 2, 3]), direction = Math.random() < 0.5 ? 1 : -1, speed = guided ? 0.6 : between(0.45, 0.95);
    const wide = kind === 'bridge' ? 3.4 : kind === 'street' ? 2 : kind === 'square' ? 1.5 : 0.8, side = between(-wide, wide);
    for (let k = 0; k < size && this.walkers.length < WALKERS; k++) {
      const p = createPerson('tourist', { x: start.x, y: 0, z: start.z, yaw: 0 }, { grown: anywhere ? 1 : 0 });
      const row = Math.floor((k + 1) / 2);
      p.walk = { id: start.walk, distance: start.distance - direction * row * 1.1, direction, speed, side: side + (k ? (k % 2 ? 0.45 : -0.45) : 0), pause: 0, turns: 0 };
      if (guided && k === 0) p.carries = 'flag';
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
    if (p.mood === 'calm' && p.carries !== 'flag' && Math.random() < dt * (walk.kind === 'bridge' || walk.kind === 'square' ? 0.07 : 0.02)) w.pause = between(4, 10);
  }

  private act(p: Person, dt: number, f: Flight) {
    p.grown = Math.min(1, p.grown + dt * 1.5);
    if (p.splatLeft > 0) p.splatLeft -= dt;
    if (p.mood !== 'calm') {
      p.moodLeft -= dt;
      if (p.moodLeft <= 0) { if (p.next) { p.mood = p.next; p.next = null; p.moodLeft = between(6, 9); } else p.mood = 'calm'; }
    }
    const dx = f.x - p.x, dy = f.y - p.y - 1.6, dz = f.z - p.z, level = Math.hypot(dx, dz);
    // A low pass makes people duck, a pigeon sitting nearby gets its picture taken.
    if (p.mood === 'calm' && level < 5 && dy < 4) { if (f.perched) { if (Math.random() < dt * 0.6) setMood(p, 'photo', 4); } else if (f.speed > 9) setMood(p, 'duck', 0.9, 'look'); }

    const moved = Math.hypot(p.x - p.lastX, p.z - p.lastZ), going = p.walk !== null && moved > dt * 0.1;
    p.lastX = p.x; p.lastZ = p.z;
    const motion = this.motion(p, going);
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
    if (p.mood === 'calm' && p.walk && !going) yaw += p.walk.side >= 0 ? 1.4 : -1.4;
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
      case 'calm': return p.carries === 'sponge' ? 'polish' : p.carries === 'flag' ? (going ? 'carry' : 'hold') : going ? 'walk' : p.walk ? 'photo' : 'idle';
      case 'look': return 'look';
      case 'photo': return 'film';
      case 'startled': return 'startled';
      case 'angry': return 'angry';
      case 'run': return going ? 'run' : 'wipe';
      case 'umbrella': return going ? 'carry' : 'hold';
      case 'cheer': return p.role === 'wedding' ? 'clap' : 'cheer';
      case 'duck': return 'duck';
      case 'wipe': return 'wipe';
    }
  }
  private frame(p: Person): number { const { from, frames } = clips[p.motion]; return from + (Math.floor(p.phase * frames) % frames); }

  /** Puts phones, umbrellas and the rest where the hand or the head is right now. */
  private carry(p: Person, frame: number, size: number, distance: number) {
    const phone = (p.motion === 'photo' || p.motion === 'film') && distance < REACH[1], umbrella = p.mood === 'umbrella' && !p.seated && p.blend > 0.6;
    if (!phone && !umbrella && !p.carries && p.splatLeft <= 0) return;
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
    if (p.carries === 'flag') this.props.put('flag', held(HAND_R, true));
    if (p.carries === 'sponge' && p.motion === 'polish') this.props.put('sponge', held(HAND_R, false).multiply(alongHand[p.body] ??= handTurn(joints)));
    if (p.carries === 'veil') this.props.put('veil', held(HEAD, true).multiply(shift.makeTranslation(0, 0.1, 0.02)));
    if (p.splatLeft > 0) this.props.put('splat', held(HEAD, false).multiply(shift.makeTranslation(0, this.mesh.cast.bodies[p.body].tall - joints[HEAD][1] - 0.115, -0.02)));
  }

  trace(s: Segment): { contact: Contact; person: Person } | null {
    let found: { contact: Contact; person: Person } | null = null;
    for (const p of this.near) {
      if (Math.abs(p.x - s.x1) > 6 || Math.abs(p.z - s.z1) > 6) continue;
      const contact = hitCylinder(s, p.x, p.z, 0.5, p.y, p.y + (p.seated ? 1.3 : 1.72) * p.scale);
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
    p.splatLeft = 60;
    setMood(p, 'startled', 0.9, p.role === 'wedding' ? pick(['wipe', 'cheer', 'angry'] as const) : p.seated ? 'angry' : pick(['angry', 'angry', 'wipe', 'run', 'umbrella'] as const));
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

const pack = (l: PersonLook) => Float32Array.of(l.shirt.r, l.shirt.g, l.shirt.b, l.hair, l.trousers.r, l.trousers.g, l.trousers.b, l.skin);
const UP = new THREE.Vector3(0, 1, 0), person = new THREE.Matrix4(), matrix = new THREE.Matrix4(), shift = new THREE.Matrix4(), at = new THREE.Vector3(), scale = new THREE.Vector3(), turned = new THREE.Quaternion();
/** The modelled arm hangs at an angle; this turns -y along the fingers. */
const alongHand: THREE.Matrix4[] = [];
function handTurn(joints: [number, number, number][]): THREE.Matrix4 {
  const [e, h] = [joints[HAND_R - 1], joints[HAND_R]], way = new THREE.Vector3(h[0] - e[0], h[1] - e[1], h[2] - e[2]).normalize();
  return new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), way));
}
