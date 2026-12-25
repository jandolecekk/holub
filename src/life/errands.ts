/** Small stories a player can take part in: passing the penguins, riding a tram, carrying a letter. Pure logic. */
import type { City } from '../city/load.ts';
import { isMemorial } from '../game/memorials.ts';
import type { Flight } from '../pigeon/flight.ts';
import type { Footing } from './footing.ts';
import type { Routes } from './routes.ts';

export interface Place { x: number; y: number; z: number }
export interface Roof extends Place { yaw: number }

/** Low, close and moving. */
const PASS = { reach: 11, height: 9, speed: 6 };
/** Notices a low flight past a place, once until the pigeon has gone away again. */
export class Pass {
  private readonly at: Place; private armed = true;
  constructor(at: Place) { this.at = at; }
  update(f: Flight): boolean {
    const d = Math.hypot(f.x - this.at.x, f.z - this.at.z);
    if (d > PASS.reach * 2.5) this.armed = true;
    if (!this.armed || f.perched || f.speed < PASS.speed || d > PASS.reach || f.y - this.at.y > PASS.height) return false;
    this.armed = false;
    return true;
  }
}

/** Half width, half length and height of a tram roof. */
const ROOF = { half: 1.15, long: 6.7, top: 3.05 };
const within = (r: Roof, x: number, z: number, more: number) => {
  const dx = x - r.x, dz = z - r.z;
  if (Math.abs(dx) > 9 || Math.abs(dz) > 9) return false;
  const sin = Math.sin(r.yaw), cos = Math.cos(r.yaw);
  return Math.abs(dx * cos + dz * sin) < ROOF.half + more && Math.abs(dx * sin - dz * cos) < ROOF.long + more;
};
export function roofAt(roofs: Iterable<Roof>, x: number, z: number): number {
  for (const r of roofs) if (within(r, x, z, 0)) return r.y + ROOF.top;
  return -Infinity;
}

/** Takes a pigeon that sits on a tram along with it. */
export class Ride<T extends Roof> {
  on: T | null = null; seconds = 0;
  private last: Roof = { x: 0, y: 0, z: 0, yaw: 0 };

  /** Call right after the trams have moved, with the feet's height above the flight position. Returns what changed. */
  update(f: Flight, roofs: Iterable<T>, feet: number, dt: number): 'start' | 'second' | 'end' | null {
    if (this.on) {
      const { on, last } = this;
      // A tram that begins its line again jumps; nobody can hold on to that.
      const jumped = Math.hypot(on.x - last.x, on.z - last.z) > 6;
      if (!f.perched || jumped || !within(last, f.x, f.z, 0.3)) { this.on = null; if (jumped && f.perched) { f.perched = false; f.speed = 8; } return 'end'; }
      const turn = on.yaw - last.yaw, sin = Math.sin(turn), cos = Math.cos(turn), dx = f.x - last.x, dz = f.z - last.z;
      f.x = on.x + dx * cos - dz * sin; f.z = on.z + dx * sin + dz * cos; f.y += on.y - last.y; f.yaw += turn;
      this.keep(on);
      const before = Math.floor(this.seconds);
      this.seconds += dt;
      return Math.floor(this.seconds) > before ? 'second' : null;
    }
    if (!f.perched) return null;
    for (const r of roofs) if (within(r, f.x, f.z, 0) && Math.abs(f.y - feet - r.y - ROOF.top) < 0.7) { this.on = r; this.seconds = 0; this.keep(r); return 'start'; }
    return null;
  }
  private keep({ x, y, z, yaw }: Roof) { this.last = { x, y, z, yaw }; }
}

/** Flying straight from square to square takes about 55 s. */
export const LETTER_SECONDS = 90;
/** A letter waits on one square and wants to go to another. */
export class Letter {
  readonly from: Place; readonly to: Place;
  /** Negative while nobody carries it. */
  seconds = -1; private restFor = 0;
  constructor(from: Place, to: Place) { this.from = from; this.to = to; }
  get carried() { return this.seconds >= 0; }
  get waiting() { return !this.carried && this.restFor <= 0; }

  update(f: Flight, dt: number): 'taken' | 'delivered' | 'lost' | null {
    this.restFor = Math.max(0, this.restFor - dt);
    if (this.waiting && Math.hypot(f.x - this.from.x, f.z - this.from.z) < (f.perched ? 4 : 2.6) && f.y - this.from.y < 3) { this.seconds = 0; return 'taken'; }
    if (!this.carried) return null;
    this.seconds += dt;
    if (f.perched && Math.hypot(f.x - this.to.x, f.z - this.to.z) < 24) return this.end('delivered');
    return this.seconds > LETTER_SECONDS ? this.end('lost') : null;
  }
  drop() { this.seconds = -1; this.restFor = 0; }
  private end<T>(how: T): T { this.last = this.seconds; this.seconds = -1; this.restFor = 12; return how; }
  /** How long the last delivery took. */
  last = 0;
}

/** Old Town Square and the square inside the Castle. Other cities have no letter until their squares are named here. */
/** Metres between the letter and any memorial. */
const RESPECT = 45;
const FROM = /^Staroměstské náměstí$/, TO = /U Svatého Jiří|Hradčanské náměstí/;
export function planLetter({ map }: Pick<City, 'map'>, routes: Routes, footing: Footing): Letter | null {
  const quiet = [...routes.quiet, ...map.points.statues.filter((s) => isMemorial(s.name, ...s.at)).map((s) => s.at)];
  const middle = (name: RegExp): Place | null => {
    const square = routes.squares.find((s) => s.name !== null && name.test(s.name));
    if (!square) return null;
    const cx = square.ring.reduce((sum, p) => sum + p[0], 0) / square.ring.length, cz = square.ring.reduce((sum, p) => sum + p[1], 0) / square.ring.length;
    for (let r = 0; r < 60; r += 2) for (let k = 0; k < 12; k++) { const x = cx + Math.cos(k * 0.5236) * r, z = cz + Math.sin(k * 0.5236) * r; if (footing.open(x, z, 4) && quiet.every((q) => Math.hypot(q[0] - x, q[1] - z) > RESPECT)) return { x, y: footing.floor(x, z), z }; }
    return null;
  };
  const from = middle(FROM), to = middle(TO);
  return from && to ? new Letter(from, to) : null;
}

export function findPenguins(city: Pick<City, 'map'>, footing: Footing): Place | null {
  const statue = city.map.points.statues.find((s) => /tučňá/i.test(s.name ?? ''));
  return statue ? { x: statue.at[0], y: footing.floor(statue.at[0], statue.at[1]), z: statue.at[1] } : null;
}
