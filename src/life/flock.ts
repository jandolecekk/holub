/** Ordinary city pigeons on squares and roofs. They take off when something fast comes close, circle and come back. */
import * as THREE from 'three';
import type { Flight } from '../pigeon/flight.ts';
import type { Footing, Heights } from './footing.ts';
import type { WalkNet } from './layout.ts';
import { between } from './random.ts';

type Player = Pick<Flight, 'x' | 'y' | 'z' | 'yaw' | 'speed' | 'perched'>;
export type BirdState = 'sit' | 'wait' | 'fly' | 'land';
export interface Burst { x: number; y: number; z: number; count: number }

export interface Bird {
  /** False until the group has found a place near the player. */
  shown: boolean; state: BirdState;
  /** Feet. Yaw 0 looks north (-z) and positive turns right, positive roll drops the right wing. */
  x: number; y: number; z: number; yaw: number; pitch: number; roll: number;
  vx: number; vy: number; vz: number;
  /** The speed a moment ago. The birds behind copy this one, so a turn runs through the flock. */
  lateX: number; lateY: number; lateZ: number;
  /** 0 to 1: spread wings, size of the beat, head on the ground, braking, wish to flap. */
  open: number; flap: number; peck: number; brake: number; power: number;
  /** Phase of the wing beat, and steps walked. */
  beat: number; stride: number;
  act: 'stand' | 'peck' | 'walk'; left: number; face: number; pace: number;
  /** Seconds in the air, or until take-off while waiting. */
  age: number;
  /** Where it sits, or is going to. */
  seatX: number; seatY: number; seatZ: number;
  /** Start of the way down, and seconds since then. */
  fromX: number; fromY: number; fromZ: number; fromVx: number; fromVy: number; fromVz: number; done: number;
  /** The way down in seconds: up to `over` when it has reached the height `top`, from `clear` on it sinks, at `reach` it is over the seat, at `down` it sits. */
  over: number; clear: number; reach: number; down: number; top: number;
}

interface Group {
  first: number; count: number; roof: boolean; shown: boolean; state: 'sit' | 'fly' | 'land';
  x: number; y: number; z: number; spread: number;
  /** Seconds in the air, when to look for a place to land, and how long it has been looking. */
  age: number; airtime: number; searched: number; landed: number; misses: number;
  /** Which way it circles, how wide and how high. */
  sense: number; radius: number; height: number;
  awayX: number; awayZ: number; flapping: boolean; change: number;
}

const SIZES = [18, 13, 9, 16, 12, 8, 14], ON_ROOF = [false, true, false, false, true, true, false];
export const BIRDS = SIZES.reduce((a, b) => a + b, 0);
/** A group farther than FAR moves to a ring around the player, and never appears closer than NEAR. */
const NEAR = 60, FAR = 230, RING = 195, EDGE = 8, IN_VIEW = 110;
const APART = 0.35, SEAT = 0.45, HIGH = 6, CELL = 32;
const SCARE_FAST = 11, SCARE_ANY = 5, FAST = 8, WAVE = 0.35;
const CRUISE = 11, SLOWEST = 5, FASTEST = 15, TAU = Math.PI * 2;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * Math.min(1, rate * dt);
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const turnBy = (from: number, to: number) => { const d = (to - from) % TAU; return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d; };
const cellKey = (x: number, z: number) => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);
/** Curve from `a` to `b` in `time` seconds with a given speed at both ends. */
const curve = (a: number, va: number, b: number, vb: number, time: number, at: number) => { const t = clamp(at / time, 0, 1), u = 1 - t; return a * (1 + 2 * t) * u * u + va * time * t * u * u + b * t * t * (3 - 2 * t) - vb * time * t * t * u; };

const newBird = (): Bird => ({
  shown: false, state: 'sit', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, lateX: 0, lateY: 0, lateZ: 0,
  open: 0, flap: 0, peck: 0, brake: 0, power: 0, beat: 0, stride: 0, act: 'stand', left: 0, face: 0, pace: 0.3, age: 0,
  seatX: 0, seatY: 0, seatZ: 0, fromX: 0, fromY: 0, fromZ: 0, fromVx: 0, fromVy: 0, fromVz: 0, done: 0, over: 0, clear: 0, reach: 1, down: 1, top: 0,
});

/** How the birds behave. Pure logic: no rendering, so it runs in tests. */
export class FlockSim {
  readonly birds: Bird[] = Array.from({ length: BIRDS }, newBird);
  /** Called once for each group that takes off. */
  onBurst: ((at: Burst) => void) | null = null;
  private readonly groups: Group[] = [];
  private readonly footing: Footing; private readonly heights: Heights; private readonly random: () => number;
  /** Places on squares and streets, sorted into squares of CELL metres. */
  private readonly spots = new Map<number, { x: number; z: number }[]>();
  private readonly seats = new Float64Array(Math.max(...SIZES) * 3);
  private begun = false;

  constructor(net: WalkNet, footing: Footing, heights: Heights, random: () => number = Math.random) {
    this.footing = footing; this.heights = heights; this.random = random;
    for (const s of net.starts) {
      const { kind } = net.walks[s.walk], key = cellKey(s.x, s.z);
      if (kind !== 'square' && kind !== 'street') continue;
      if (!this.spots.has(key)) this.spots.set(key, []);
      this.spots.get(key)!.push(s);
    }
    let first = 0;
    SIZES.forEach((count, i) => {
      this.groups.push({
        first, count, roof: ON_ROOF[i], shown: false, state: 'sit', x: 0, y: 0, z: 0, spread: 0.8 + 0.55 * Math.sqrt(count), age: 0, airtime: 0, searched: 0, landed: 0, misses: 0,
        sense: 1, radius: 20, height: 14, awayX: 0, awayZ: 1, flapping: true, change: 0,
      });
      first += count;
    });
  }

  update(dt: number, player: Player): void {
    for (const g of this.groups) if (!g.shown || Math.hypot(g.x - player.x, g.z - player.z) > FAR) this.relocate(g, player, this.begun ? 6 : 200);
    this.begun = true;
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    for (const g of this.groups) {
      if (!g.shown) continue;
      if (g.state !== 'fly') this.watch(g, player);
      if (g.state !== 'sit') this.lead(g, player, dt);
      for (let i = g.first; i < g.first + g.count; i++) {
        const b = this.birds[i];
        if (b.state === 'fly') this.fly(g, b, i, player, dt);
        else if (b.state === 'land') this.land(b, dt);
        else this.sit(g, b, i, player, dt);
      }
      if (g.state === 'land' && g.landed === g.count) g.state = 'sit';
    }
  }

  /** Something frightening happened here: every group with a bird within the radius takes off. */
  scare(x: number, y: number, z: number, radius: number): void {
    for (const g of this.groups) if (g.shown && g.state !== 'fly' && this.nearest(g, x, y, z) < radius) this.burst(g, x, z);
  }

  // Places

  /** Highest step to the squares around. Low on flat ground. */
  private slope(x: number, z: number, reach = 1): number {
    const h = this.heights, y = h.surface(x, z);
    return Math.max(Math.abs(h.surface(x + reach, z) - y), Math.abs(h.surface(x - reach, z) - y), Math.abs(h.surface(x, z + reach) - y), Math.abs(h.surface(x, z - reach) - y));
  }

  private canStand(roof: boolean, x: number, z: number): boolean {
    if (!roof) return this.footing.open(x, z, 0.3);
    return this.heights.surface(x, z) - this.heights.ground(x, z) > HIGH && this.slope(x, z) < 0.5;
  }

  /** Gives every bird its own seat around a spot, or changes nothing when there is no room for all. */
  private settle(g: Group, roof: boolean, x: number, z: number): boolean {
    const { seats, random } = this, y = this.heights.surface(x, z);
    for (let i = 0; i < g.count; i++) {
      let found = false;
      for (let k = 0; k < 14 && !found; k++) {
        // More crowded in the middle, and wider when it is hard to find room.
        const a = random() * TAU, r = g.spread * random() * (k < 7 ? 1 : 1.4), sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r;
        found = true;
        for (let j = 0; j < i && found; j++) found = (seats[j * 3] - sx) ** 2 + (seats[j * 3 + 2] - sz) ** 2 > SEAT * SEAT;
        if (!found) continue;
        const sy = this.heights.surface(sx, sz);
        found = Math.abs(sy - y) < 2 && this.canStand(roof, sx, sz);
        if (found) { seats[i * 3] = sx; seats[i * 3 + 1] = sy; seats[i * 3 + 2] = sz; }
      }
      if (!found) return false;
    }
    g.x = x; g.y = y; g.z = z; g.roof = roof;
    for (let i = 0; i < g.count; i++) { const b = this.birds[g.first + i]; b.seatX = seats[i * 3]; b.seatY = seats[i * 3 + 1]; b.seatZ = seats[i * 3 + 2]; }
    return true;
  }

  /** One attempt at a random place in a ring around a point. */
  private tryPlace(g: Group, roof: boolean, cx: number, cz: number, min: number, max: number, player: Player, clear: number, behind: boolean): boolean {
    const { random } = this, a = random() * TAU, r = between(min, max, random);
    let x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (!roof) {
      const near = this.spots.get(cellKey(x, z));
      if (!near) return false;
      const spot = near[Math.floor(random() * near.length)];
      x = spot.x; z = spot.z;
    }
    const dx = x - player.x, dz = z - player.z, away = Math.hypot(dx, dz), d = Math.hypot(x - cx, z - cz);
    if (d < min || d > max || away < clear) return false;
    if (behind && away < IN_VIEW && dx * Math.sin(player.yaw) - dz * Math.cos(player.yaw) > 0) return false;
    if (Math.abs(x) > this.heights.width / 2 - 40 || Math.abs(z) > this.heights.depth / 2 - 40) return false;
    if (!this.canStand(roof, x, z) || (roof && this.slope(x, z, 2) > 0.8)) return false;
    for (const o of this.groups) if (o !== g && o.shown && Math.hypot(o.x - x, o.z - z) < 20) return false;
    return this.settle(g, roof, x, z);
  }

  private relocate(g: Group, player: Player, tries: number) {
    const wanted = ON_ROOF[this.groups.indexOf(g)];
    for (let k = 0; k < tries; k++) {
      // Where there are no flat roofs, or no streets, the other kind will do.
      const roof = wanted !== (g.misses++ % 60 > 39);
      if (!this.tryPlace(g, roof, player.x, player.z, NEAR + EDGE, RING, player, NEAR + EDGE, this.begun)) continue;
      g.misses = 0; g.shown = true; g.state = 'sit';
      for (let i = g.first; i < g.first + g.count; i++) {
        const b = this.birds[i];
        b.shown = true; b.yaw = this.random() * TAU; b.stride = 0;
        this.touchDown(b);
        b.open = b.flap = b.brake = b.pitch = b.roll = b.peck = 0; b.left = this.random() * 2;
      }
      return;
    }
  }

  private touchDown(b: Bird) {
    b.state = 'sit'; b.x = b.seatX; b.y = b.seatY; b.z = b.seatZ; b.vx = b.vy = b.vz = 0;
    b.act = 'stand'; b.left = between(0.4, 1.6, this.random); b.face = b.yaw; b.done = 0;
  }

  // On the ground

  private nearest(g: Group, x: number, y: number, z: number): number {
    let best = Infinity;
    for (let i = g.first; i < g.first + g.count; i++) { const b = this.birds[i]; best = Math.min(best, (b.x - x) ** 2 + (b.y - y) ** 2 + (b.z - z) ** 2); }
    return Math.sqrt(best);
  }

  private watch(g: Group, player: Player) {
    if (Math.hypot(g.x - player.x, g.z - player.z) > SCARE_FAST + 45) return;
    const d = this.nearest(g, player.x, player.y, player.z);
    if ((d < SCARE_FAST && player.speed > FAST) || (d < SCARE_ANY && !player.perched)) this.burst(g, player.x, player.z);
  }

  /** The nearest birds jump first and the rest follow in a wave. */
  private burst(g: Group, x: number, z: number) {
    const { random } = this;
    let min = Infinity, max = 0, count = 0, mx = 0, my = 0, mz = 0;
    for (let i = g.first; i < g.first + g.count; i++) {
      const b = this.birds[i], d = Math.hypot(b.x - x, b.z - z);
      min = Math.min(min, d); max = Math.max(max, d); mx += b.x; my += b.y; mz += b.z;
    }
    mx /= g.count; my /= g.count; mz /= g.count;
    for (let i = g.first; i < g.first + g.count; i++) {
      const b = this.birds[i];
      if (b.state === 'sit') { b.state = 'wait'; b.age = clamp((Math.hypot(b.x - x, b.z - z) - min) / (max - min + 0.01) + (random() - 0.5) * 0.25, 0, 1) * WAVE; count++; }
      else if (b.state === 'land') { b.state = 'fly'; b.age = 0; b.vy = Math.max(b.vy, 3); b.power = 1; count++; }
    }
    const dx = mx - x, dz = mz - z, d = Math.hypot(dx, dz), a = random() * TAU;
    g.awayX = d > 0.3 ? dx / d : Math.cos(a); g.awayZ = d > 0.3 ? dz / d : Math.sin(a);
    g.state = 'fly'; g.age = g.searched = g.landed = 0; g.airtime = between(6, 11, random);
    g.sense = random() < 0.5 ? -1 : 1; g.radius = between(14, 24, random); g.height = between(10, 17, random); g.flapping = true; g.change = 2;
    this.onBurst?.({ x: mx, y: my, z: mz, count });
  }

  private sit(g: Group, b: Bird, i: number, player: Player, dt: number) {
    const { random } = this;
    b.open = ease(b.open, 0, 7, dt); b.flap = ease(b.flap, 0, 9, dt); b.brake = ease(b.brake, 0, 7, dt);
    b.pitch = ease(b.pitch, 0, 9, dt); b.roll = ease(b.roll, 0, 9, dt);
    b.beat = (b.beat + dt * 45 * b.flap) % TAU;
    if (b.state === 'wait') {
      b.peck = ease(b.peck, 0, 20, dt); b.age -= dt;
      if (b.age <= 0) this.takeOff(g, b);
      return;
    }
    b.left -= dt;
    // Somebody on foot is no danger, only in the way.
    const px = b.x - player.x, pz = b.z - player.z;
    if (player.perched && px * px + pz * pz < 1.7 && Math.abs(b.y - player.y) < 1.5) { b.act = 'walk'; b.left = 0.4; b.pace = 0.55; b.face = Math.atan2(px, -pz); }
    else if (b.left <= 0) {
      const what = random(), calm = g.roof ? 0.3 : 1;
      if (what < 0.5 * calm) { b.act = 'peck'; b.left = between(0.8, 3.2, random); }
      else if (what < 0.8 * calm) {
        b.act = 'walk'; b.left = between(0.5, 2, random); b.pace = between(0.22, 0.42, random);
        const strays = Math.hypot(b.x - g.x, b.z - g.z) > g.spread;
        b.face = strays ? Math.atan2(g.x - b.x, b.z - g.z) + (random() - 0.5) : b.yaw + (random() - 0.5) * 2.4;
      } else { b.act = 'stand'; b.left = between(0.6, g.roof ? 6 : 2.6, random); if (random() < 0.4) b.face = b.yaw + (random() - 0.5) * 2.6; }
    }
    const turn = clamp(turnBy(b.yaw, b.face), -5 * dt, 5 * dt);
    b.yaw += turn;
    b.peck = ease(b.peck, b.act !== 'peck' ? 0 : (b.left * 1.9 + i * 0.37) % 1 < 0.55 ? 1 : 0.35, 16, dt);
    if (b.act === 'walk' && this.step(g, b, i, dt)) b.stride = (b.stride + (b.pace * dt) / 0.085) % 2;
    else {
      if (b.act === 'walk') { b.act = 'stand'; b.left = between(0.3, 1, random); }
      // Finish the step, so both feet end up under the body.
      const rest = Math.ceil(b.stride) - b.stride;
      b.stride = rest > 0 ? (b.stride + Math.min(rest, dt * 5)) % 2 : b.stride;
    }
  }

  /** One walked step, unless a neighbour, an edge or a kerb is in the way. */
  private step(g: Group, b: Bird, i: number, dt: number): boolean {
    const x = b.x + Math.sin(b.yaw) * b.pace * dt, z = b.z - Math.cos(b.yaw) * b.pace * dt, y = this.heights.surface(x, z);
    if (Math.abs(y - b.y) > 0.12 || !this.canStand(g.roof, x, z)) return false;
    for (let j = g.first; j < g.first + g.count; j++) {
      if (j === i) continue;
      const o = this.birds[j], down = o.state === 'sit' || o.state === 'wait', dx = (down ? o.x : o.seatX) - x, dz = (down ? o.z : o.seatZ) - z;
      if (dx * dx + dz * dz < APART * APART) return false;
    }
    b.x = x; b.y = y; b.z = z;
    return true;
  }

  // In the air

  private takeOff(g: Group, b: Bird) {
    const { random } = this, side = (random() - 0.5) * 3;
    b.state = 'fly'; b.age = 0; b.power = b.flap = 1; b.beat = random() * 2;
    b.vx = b.lateX = g.awayX * 2.5 - g.awayZ * side; b.vz = b.lateZ = g.awayZ * 2.5 + g.awayX * side; b.vy = b.lateY = between(3.8, 5, random);
  }

  /** What the group does as a whole: how long it flies, when it flaps, where and in what order it lands. */
  private lead(g: Group, player: Player, dt: number) {
    const { random } = this;
    g.age += dt; g.change -= dt;
    if (g.change <= 0) { g.flapping = !g.flapping; g.change = g.flapping ? between(0.8, 1.7, random) : between(0.6, 1.4, random); }
    if (g.state === 'fly') {
      if (g.age < g.airtime) return;
      const safe = Math.hypot(g.x - player.x, g.z - player.z) > 25;
      if (g.searched === 0 && safe && random() < 0.5) g.searched = 2;
      g.searched += dt;
      let found = false;
      for (let k = 0; k < 6 && !found && g.searched < 1.2; k++) found = this.tryPlace(g, g.roof, g.x, g.z, 8, 32, player, 25, false);
      // Otherwise back home, to new seats when there is room or to the old ones.
      if (!found && g.searched < 1.2) return;
      if (!found) this.settle(g, g.roof, g.x, g.z);
      g.state = 'land'; g.age = 0;
    }
    // One after another, the leader last.
    for (let i = g.count - 1; i >= 0; i--) {
      const b = this.birds[g.first + i];
      if (b.state !== 'fly' || g.age < (g.count - 1 - i) * 0.15) continue;
      if (this.plan(b)) { b.state = 'land'; b.done = 0; }
    }
    g.landed = 0;
    for (let i = g.first; i < g.first + g.count; i++) if (this.birds[i].state === 'sit') g.landed++;
  }

  private fly(g: Group, b: Bird, i: number, player: Player, dt: number) {
    const { heights, birds } = this;
    b.age += dt;
    // The bird at the front circles over the resting place. Each of the others copies the one ahead of it.
    const ox = b.x - g.x, oz = b.z - g.z, od = Math.hypot(ox, oz) || 1, pull = clamp((od - g.radius) / 9, -0.9, 1.6);
    const cx = -ox / od, cz = -oz / od, round = CRUISE / Math.hypot(1, pull);
    let wx = (cx * pull - cz * g.sense) * round, wz = (cz * pull + cx * g.sense) * round, wy = 0;
    const ahead = i > g.first ? birds[g.first + ((i - g.first - 1) >> 1)] : null, follows = ahead !== null && ahead.state === 'fly' && ahead.age > 0.4;
    if (follows) { wx = wx * 0.3 + ahead.lateX * 0.7; wy = ahead.lateY * 0.5; wz = wz * 0.3 + ahead.lateZ * 0.7; }

    // Keep together, keep apart, fly the same way.
    let n = 0, mx = 0, my = 0, mz = 0, ax = 0, ay = 0, az = 0, sx = 0, sy = 0, sz = 0;
    for (let j = g.first; j < g.first + g.count; j++) {
      const o = birds[j];
      if (j === i || o.state !== 'fly') continue;
      const dx = b.x - o.x, dy = b.y - o.y, dz = b.z - o.z, d2 = dx * dx + dy * dy + dz * dz + 0.01;
      n++; mx += o.x; my += o.y; mz += o.z; ax += o.vx; ay += o.vy; az += o.vz;
      if (d2 < 2.6) { const push = 2.2 / d2; sx += dx * push; sy += dy * push; sz += dz * push; }
    }
    if (n) {
      wx += clamp((mx / n - b.x) * 0.45, -4, 4) + (ax / n - b.vx) * 0.3 + clamp(sx, -6, 6);
      wy += clamp((my / n - b.y) * 0.35, -2, 2) + (ay / n - b.vy) * 0.2 + clamp(sy, -4, 4);
      wz += clamp((mz / n - b.z) * 0.45, -4, 4) + (az / n - b.vz) * 0.3 + clamp(sz, -6, 6);
    }
    wy += clamp((g.y + g.height + Math.sin(g.age * 0.9 + i * 0.7) * 1.2 - b.y) * 0.5, -3, 4);

    // Too low to come in over the roofs: gain some height, then it works out.
    if (g.state === 'land' && g.age > (g.count - 1 - i + g.first) * 0.15 + 0.6) wy = Math.max(wy, 5);

    // Straight up and away at first.
    const climb = 1 - smooth(0.7, 1.5, b.age);
    if (climb > 0) { wx += (g.awayX * 5 + b.lateX * 0.3 - wx) * climb; wy += (6.5 - wy) * climb; wz += (g.awayZ * 5 + b.lateZ * 0.3 - wz) * climb; }

    // The player is a bird of prey, as far as they can tell.
    const px = b.x - player.x, py = b.y - player.y, pz = b.z - player.z, pd = Math.hypot(px, py, pz) + 0.1;
    if (pd < 13 && !player.perched) { const fear = ((13 - pd) / 13) * 16; wx += (px / pd) * fear; wy += (py / pd) * fear * 0.5; wz += (pz / pd) * fear; }

    // Over the roofs, never through them.
    const ground = Math.max(heights.surface(b.x, b.z), heights.surface(b.x + b.vx * 0.45, b.z + b.vz * 0.45), heights.surface(b.x + b.vx, b.z + b.vz)), low = ground + 4.2 - b.y;
    if (low > 0) { wy = Math.max(wy, Math.min(7, 1.5 + low * 2)); if (low > 6) { wx *= 0.45; wz *= 0.45; } }

    let dx = (wx - b.vx) * 3.4, dy = (wy - b.vy) * 4, dz = (wz - b.vz) * 3.4;
    const force = Math.hypot(dx, dy, dz), limit = force > 26 ? 26 / force : 1;
    dx *= limit; dy *= limit; dz *= limit;
    const rate = Math.min(1, dt * 1), before = b.yaw;
    b.vx += dx * dt; b.vy = clamp(b.vy + dy * dt, -5, 7); b.vz += dz * dt;
    const speed = Math.hypot(b.vx, b.vz), wanted = clamp(speed, low > 6 || climb > 0 ? 0 : SLOWEST, FASTEST);
    if (speed > 0.01) { const k = 1 + (wanted / speed - 1) * Math.min(1, rate * 8); b.vx *= k; b.vz *= k; }
    this.move(b, dt);
    b.lateX = ease(b.lateX, b.vx, 5, dt); b.lateY = ease(b.lateY, b.vy, 5, dt); b.lateZ = ease(b.lateZ, b.vz, 5, dt);

    // Flapping comes in bursts that run from the front to the back, with gliding between them.
    b.power = ease(b.power, follows ? ahead.power : g.flapping ? 1 : 0, 9, dt);
    const work = climb > 0 || b.vy > 1.6 || pd < 9 ? 1 : smooth(0.3, 0.7, b.power);
    b.flap = ease(b.flap, work, 9, dt); b.open = ease(b.open, 1, 15, dt); b.brake = ease(b.brake, climb * 0.5, 8, dt); b.peck = ease(b.peck, 0, 20, dt);
    b.beat = (b.beat + dt * TAU * (6 + 3 * climb + ((i * 7) % 5) * 0.15)) % TAU;
    if (speed > 0.8) b.yaw += turnBy(b.yaw, Math.atan2(b.vx, -b.vz)) * Math.min(1, 9 * dt);
    b.roll = ease(b.roll, clamp((turnBy(before, b.yaw) / dt) * speed * 0.075, -1.1, 1.1), 7, dt);
    b.pitch = ease(b.pitch, clamp(Math.atan2(b.vy, speed + 2) * 0.8, -0.5, 0.95), 8, dt);
  }

  /** Moves a flying bird. A wall stops it, so it climbs along the wall. */
  private move(b: Bird, dt: number) {
    const h = this.heights, need = Math.min(1.3, b.age * 1.4);
    let x = b.x + b.vx * dt, z = b.z + b.vz * dt;
    const y = b.y + b.vy * dt;
    if (h.surface(x, z) + need > y) {
      if (h.surface(x, b.z) + need <= y) { z = b.z; b.vz *= 0.3; }
      else if (h.surface(b.x, z) + need <= y) { x = b.x; b.vx *= 0.3; }
      else { x = b.x; z = b.z; b.vx *= 0.6; b.vz *= 0.6; }
      b.vy = Math.max(b.vy, 4);
    }
    b.x = x; b.z = z; b.y = Math.max(y, h.surface(x, z) + need);
  }

  /** Highest thing under a bird, wing tips included. */
  private under(x: number, z: number): number {
    const h = this.heights;
    return Math.max(h.surface(x - 0.5, z - 0.5), h.surface(x + 0.5, z - 0.5), h.surface(x - 0.5, z + 0.5), h.surface(x + 0.5, z + 0.5));
  }

  /** Prepares the way down from here. False when a wall is too close, so it is better to fly on and try again. */
  private plan(b: Bird): boolean {
    const d = Math.hypot(b.x - b.seatX, b.y - b.seatY, b.z - b.seatZ), steps = Math.ceil(d * 2.5) + 8;
    b.fromX = b.x; b.fromY = b.y; b.fromZ = b.z; b.fromVx = b.vx; b.fromVy = b.vy; b.fromVz = b.vz;
    b.reach = clamp(d / 8.5, 1.6, 4.5); b.over = Infinity; b.clear = 0; b.top = -Infinity;
    // Roofs, trees and cars on the way have to be passed before it may sink.
    for (let k = 1; k <= steps; k++) {
      const t = (k / steps) * b.reach, y = this.under(curve(b.fromX, b.fromVx, b.seatX, 0, b.reach, t), curve(b.fromZ, b.fromVz, b.seatZ, 0, b.reach, t));
      if (y < b.seatY + 1 || (k === steps && y < b.top)) continue;
      b.top = Math.max(b.top, y + 1.3); b.clear = t;
      if (y + 0.5 > b.y) b.over = Math.min(b.over, t);
    }
    // A wall right next to the seat must not keep it up there for ever.
    b.clear = Math.min(b.clear, b.reach * 0.97); b.over = b.top > b.y ? Math.min(b.over, b.clear) : b.clear;
    if (b.clear === 0) b.top = b.y;
    // From high up it sinks gently as far as the last roof, not all the way to it.
    if (b.clear > 0 && b.top < b.y) b.top = Math.max(b.top, b.y - b.clear * 3);
    const drop = b.top - b.seatY;
    b.down = Math.max(b.reach, b.clear + Math.min(drop / 4.5, 1.5 + drop / 12));
    return b.clear === 0 || b.top - b.y < b.over * 5;
  }

  /** Down to the seat, over whatever stands in the way, braking at the end. */
  private land(b: Bird, dt: number) {
    b.done += dt;
    b.open = ease(b.open, 1, 15, dt);
    if (b.done >= b.down) { this.touchDown(b); return; }
    const t = b.done, x = curve(b.fromX, b.fromVx, b.seatX, 0, b.reach, t), z = curve(b.fromZ, b.fromVz, b.seatZ, 0, b.reach, t);
    // It passes the roofs level, or already sinking when it comes from high up.
    const sink = b.clear > 0 && b.top < b.fromY ? (b.top - b.fromY) / b.clear : 0;
    let y = t < b.over ? curve(b.fromY, b.fromVy, b.top, sink, b.over, t) : b.top;
    if (t >= b.clear) y = b.clear > 0 ? curve(b.top, sink, b.seatY, -1, b.down - b.clear, t - b.clear) : curve(b.fromY, b.fromVy, b.seatY, -1, b.down, t);
    y = Math.max(y, this.heights.surface(x, z));
    const before = b.yaw, brake = 1 - smooth(0.5, 1.5, b.down - t);
    b.vx = (x - b.x) / dt; b.vy = clamp((y - b.y) / dt, -9, 7); b.vz = (z - b.z) / dt;
    b.x = x; b.y = y; b.z = z;
    const speed = Math.hypot(b.vx, b.vz), steep = clamp(-b.vy - speed, 0, 2) / 2;
    if (speed > 0.8) b.yaw += turnBy(b.yaw, Math.atan2(b.vx, -b.vz)) * Math.min(1, 8 * dt);
    b.roll = ease(b.roll, clamp((turnBy(before, b.yaw) / dt) * speed * 0.075, -0.9, 0.9) * (1 - brake), 7, dt);
    b.pitch = ease(b.pitch, Math.max(brake, steep * 0.6) * 0.85 * smooth(0, 0.18, b.down - t) - (1 - brake) * 0.1, 8, dt);
    b.brake = ease(b.brake, Math.max(brake, steep * 0.7), 10, dt); b.flap = ease(b.flap, brake > 0.05 || steep > 0.1 || b.vy > 1.5 ? 1 : 0.1, 9, dt);
    b.beat = (b.beat + dt * TAU * (6 + brake * 2.5)) % TAU;
  }
}

// The model. Standing, in metres, feet on the ground and beak towards -z.

type Paint = [top: number, side: number, bottom: number];
/** Cross-sections from the tail to the tip of the beak. `neck` is how much a section moves with the head, `shine` how iridescent it is. */
const HULL: { z: number; y: number; w: number; h: number; neck: number; shine: number; paint: Paint }[] = [
  { z: 0.09, y: 0.09, w: 0.013, h: 0.006, neck: 0, shine: 0, paint: [0xb4b9be, 0x969da5, 0x7d848d] },
  { z: 0.055, y: 0.1, w: 0.037, h: 0.029, neck: 0, shine: 0, paint: [0xc3c7ca, 0x969da5, 0x7d848d] },
  { z: 0.02, y: 0.107, w: 0.052, h: 0.046, neck: 0, shine: 0, paint: [0x7f8690, 0x7b828c, 0x777e88] },
  { z: -0.02, y: 0.115, w: 0.059, h: 0.055, neck: 0, shine: 0, paint: [0x777e88, 0x737a85, 0x727984] },
  { z: -0.055, y: 0.13, w: 0.055, h: 0.053, neck: 0, shine: 0.1, paint: [0x666d79, 0x646670, 0x6a6672] },
  { z: -0.083, y: 0.154, w: 0.043, h: 0.041, neck: 0.12, shine: 0.6, paint: [0x575d69, 0x5e5566, 0x665a6d] },
  { z: -0.097, y: 0.179, w: 0.03, h: 0.031, neck: 0.42, shine: 1, paint: [0x44544f, 0x4c5a57, 0x5d4c62] },
  { z: -0.104, y: 0.203, w: 0.022, h: 0.023, neck: 0.78, shine: 0.8, paint: [0x3f4b50, 0x3f5650, 0x47535a] },
  { z: -0.111, y: 0.225, w: 0.0195, h: 0.02, neck: 1, shine: 0.1, paint: [0x474e5a, 0x474e5a, 0x4a515c] },
  { z: -0.126, y: 0.235, w: 0.0185, h: 0.0185, neck: 1, shine: 0, paint: [0x4b525e, 0x4b525e, 0x4b525e] },
  { z: -0.141, y: 0.233, w: 0.012, h: 0.012, neck: 1, shine: 0, paint: [0x4d5460, 0x4b525e, 0x4b525e] },
  { z: -0.148, y: 0.23, w: 0.0058, h: 0.0055, neck: 1, shine: 0, paint: [0xc4beb8, 0x5a5558, 0x39373b] },
  { z: -0.166, y: 0.222, w: 0.0014, h: 0.0012, neck: 1, shine: 0, paint: [0x2f2d31, 0x2f2d31, 0x2f2d31] },
];
/** Numbers for the shader in aPart.x. Minus is the left side. */
const BODY = 0, WING = 1, LEG = 2, TAIL = 3;

type V3 = [number, number, number];
const slate = 0x878e98, bar = 0x25272c, quill = 0x4d525b;

/** Collects corners. Every corner has a second, folded place, which only the wings use. */
class Builder {
  private readonly data: Record<'position' | 'normal' | 'color' | 'aFold' | 'aFoldNormal' | 'aPart', number[]> = { position: [], normal: [], color: [], aFold: [], aFoldNormal: [], aPart: [] };
  private readonly index: number[] = []; private readonly paint = new THREE.Color();

  /** `check` is 1 on squares that are dark on a chequered bird and -1 on bare skin, which never changes colour. */
  corner(p: V3, n: V3, color: number, part: number, weight = 0, check = 0, shine = 0, fold: V3 = p, foldNormal: V3 = n): number {
    const { data } = this;
    data.position.push(...p); data.normal.push(...n); data.color.push(...this.paint.set(color).toArray()); data.aFold.push(...fold); data.aFoldNormal.push(...foldNormal); data.aPart.push(part, weight, check, shine);
    return data.position.length / 3 - 1;
  }
  triangle(a: number, b: number, c: number, flip = false) { if (flip) this.index.push(a, c, b); else this.index.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number, flip = false) { this.triangle(a, b, c, flip); this.triangle(a, c, d, flip); }

  geometry(): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    for (const [name, values] of Object.entries(this.data)) g.setAttribute(name, new THREE.Float32BufferAttribute(values, name === 'aPart' ? 4 : 3));
    g.setIndex(this.index);
    return g;
  }
}

/** One bird of about 250 triangles. */
export function birdGeometry(): THREE.InstancedBufferGeometry {
  const make = new Builder();
  hull(make);
  for (const side of [1, -1]) { wing(make, side); leg(make, side); eye(make, side); }
  tail(make);
  return make.geometry();
}

function hull(make: Builder) {
  const RING = 6, points: number[] = [], index: number[] = [];
  HULL.forEach((s, i) => {
    // Sections stand across the spine, which bends up into the neck.
    const a = HULL[Math.max(0, i - 1)], b = HULL[Math.min(HULL.length - 1, i + 1)], l = Math.hypot(b.y - a.y, b.z - a.z), ny = -(b.z - a.z) / l, nz = (b.y - a.y) / l;
    for (let k = 0; k < RING; k++) { const t = ((k + 0.5) / RING) * TAU, up = Math.cos(t) * s.h * 1.12; points.push(Math.sin(t) * s.w, s.y + ny * up, s.z + nz * up); }
  });
  for (let i = 0; i + 1 < HULL.length; i++) for (let k = 0; k < RING; k++) {
    const a = i * RING + k, b = i * RING + ((k + 1) % RING);
    index.push(a, b, b + RING, a, b + RING, a + RING);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)).setIndex(index);
  g.computeVertexNormals();
  const n = g.attributes.normal;
  HULL.forEach((s, i) => { for (let k = 0; k < RING; k++) { const at = i * RING + k; make.corner([points[at * 3], points[at * 3 + 1], points[at * 3 + 2]], [n.getX(at), n.getY(at), n.getZ(at)], s.paint[[0, 1, 2, 2, 1, 0][k]], BODY, s.neck, i > 10 ? -1 : 0, s.shine); } });
  for (let i = 0; i < index.length; i += 3) make.triangle(index[i], index[i + 1], index[i + 2]);
}

/** Size of the trunk at some place along it. */
function trunk(z: number) {
  let i = 0;
  while (i < 4 && HULL[i + 1].z > z) i++;
  const a = HULL[i], b = HULL[i + 1], t = clamp((a.z - z) / (a.z - b.z), 0, 1), mix = (p: number, q: number) => p + (q - p) * t;
  return { y: mix(a.y, b.y), w: mix(a.w, b.w), h: mix(a.h, b.h) };
}

/** Leading and trailing edge of the spread wing, from the shoulder to the tip. The first four stations are the arm. */
const SPAN: [x: number, lead: number, trail: number][] = [[0.03, -0.062, 0.05], [0.08, -0.085, 0.05], [0.13, -0.098, 0.044], [0.17, -0.094, 0.036], [0.225, -0.075, 0.034], [0.28, -0.04, 0.032], [0.325, 0.006, 0.02]];
const ARM = 3;
/** Strips from front to back: coverts, first bar, coverts, second bar, edge. */
const ARM_STRIPS: [to: number, color: number][] = [[0.42, slate], [0.52, bar], [0.68, slate], [0.81, bar], [1, 0x777e88]];
const HAND_STRIPS: [to: number, color: number][] = [[0.42, 0x6d747e], [1, quill]];
/** Where the hand lies when folded: z and y of the front, middle and back of its last three stations. */
const HAND_FOLD = [[[0, 0.087], [0.035, 0.078], [0.1, 0.078]], [[0.04, 0.071], [0.07, 0.068], [0.115, 0.07]], [[0.132, 0.06], [0.132, 0.06], [0.132, 0.06]]];

function wing(make: Builder, side: number) {
  const place = (s: number, c: number, strip: number): { open: V3; up: V3; fold: V3; out: V3 } => {
    const [x, lead, trail] = SPAN[s], open: V3 = [x * side, 0.147 + 0.012 * Math.sin(c * 2.6) * (1 - s / 8), lead + (trail - lead) * c], up: V3 = [0, 0.96, (c - 0.45) * 0.5];
    // Folded, the arm lies along the side of the trunk with the bars across it, and the hand points back to the tail.
    const r = 0.82 - (Math.min(s, ARM) / ARM) * 1.12, z = s > ARM ? HAND_FOLD[s - ARM - 1][strip][0] : -0.072 + c * 0.16 + 0.045 * (1 - c) * (r - 0.25) ** 2, t = trunk(z);
    const y = s > ARM ? HAND_FOLD[s - ARM - 1][strip][1] : t.y + t.h * 1.05 * r, low = clamp((y - t.y) / (t.h * 1.05), -1, 1), across = Math.sqrt(1 - low * low);
    const fold: V3 = [Math.max(t.w * across + 0.007, 0.014 + Math.max(0, 0.132 - z) * 0.22) * side, y, z], out: V3 = s > ARM ? [0.9 * side, -0.25, 0] : [across * side, r * 0.9, -0.1];
    return { open, up, fold, out };
  };
  for (let s = 0; s + 1 < SPAN.length; s++) {
    let from = 0;
    (s < ARM ? ARM_STRIPS : HAND_STRIPS).forEach(([to, color], strip) => {
      const check = s < ARM && color === slate && (s + strip) % 2 === 0 ? 1 : 0;
      const corners = ([[s, from, strip], [s, to, strip + 1], [s + 1, to, strip + 1], [s + 1, from, strip]] as const).map(([at, c, edge]) => { const p = place(at, c, edge); return make.corner(p.open, p.up, color, WING * side, (SPAN[at][0] - SPAN[0][0]) / (0.325 - SPAN[0][0]), check, 0, p.fold, p.out); });
      make.quad(corners[0], corners[1], corners[2], corners[3], side < 0);
      from = to;
    });
  }
}

function tail(make: Builder) {
  const rows: [z: number, y: number, half: number][] = [[0.07, 0.096, 0.02], [0.132, 0.076, 0.025], [0.156, 0.068, 0.027]];
  for (const [i, color] of [[0, 0x6f7680], [1, 0x2d3036]]) for (const side of [1, -1]) {
    const at = (row: number, x: number) => make.corner([rows[row][2] * x * side, rows[row][1] - x * 0.005, rows[row][0]], [0.15 * x * side, 0.94, 0.33], color, TAIL);
    make.quad(at(i, 0), at(i + 1, 0), at(i + 1, 1), at(i, 1), side < 0);
  }
}

function leg(make: Builder, side: number) {
  const x = 0.021 * side, red = 0x95443c, ring = [0, 1, 2].map((k) => (k / 3) * TAU);
  const top = ring.map((a) => make.corner([x + Math.sin(a) * 0.007, 0.07, Math.cos(a) * 0.007], [Math.sin(a), 0, Math.cos(a)], red, LEG * side, 0, -1));
  const low = ring.map((a) => make.corner([x + Math.sin(a) * 0.0032, 0.004, Math.cos(a) * 0.0032], [Math.sin(a), 0, Math.cos(a)], red, LEG * side, 0, -1));
  for (let k = 0; k < 3; k++) make.quad(top[k], low[k], low[(k + 1) % 3], top[(k + 1) % 3]);
  for (const [a, length] of [[-0.45, 0.034], [0.45, 0.034], [Math.PI, 0.02]]) {
    const sin = Math.sin(a), cos = -Math.cos(a), toe = (along: number, across: number): number => make.corner([x + sin * along - cos * across, 0.004, cos * along + sin * across], [0, 1, 0], red, LEG * side, 0, -1);
    make.triangle(toe(-0.004, -0.0055), toe(-0.004, 0.0055), toe(length, 0));
  }
}

function eye(make: Builder, side: number) {
  const at = (z: number, y: number) => make.corner([0.0186 * side, 0.238 + y, -0.13 + z], [side, 0, 0], 0xa8501f, BODY, 1, -1);
  make.quad(at(-0.0036, 0), at(0, 0.0036), at(0.0036, 0), at(0, -0.0036), side < 0);
}

/** aPlace: place, yaw. aPose: pitch, roll, spread wings, size of the beat. aMove: phase of the beat, head down, steps, braking. aLook: brightness, chequered, 1 white or 2 brown, size. */
const POSING = /* glsl */ `
  attribute vec4 aPart; attribute vec3 aFold; attribute vec3 aFoldNormal;
  attribute vec4 aPlace; attribute vec4 aPose; attribute vec4 aMove; attribute vec4 aLook;
  vec3 birdPoint; vec3 birdNormal;
  vec3 noseUp(vec3 v, float a) { float s = sin(a), c = cos(a); return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
  vec3 leanLeft(vec3 v, float a) { float s = sin(a), c = cos(a); return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
  vec3 turnRight(vec3 v, float a) { float s = sin(a), c = cos(a); return vec3(v.x * c - v.z * s, v.y, v.x * s + v.z * c); }
  void poseBird() {
    vec3 p = position, n = normal;
    float part = abs(aPart.x), side = aPart.x < 0.0 ? -1.0 : 1.0, open = aPose.z, brake = aMove.w;
    const vec3 HIP = vec3(0.0, 0.075, 0.0);
    if (part > 1.5 && part < 2.5) {
      // Legs step on the ground, hang down while braking and are tucked in otherwise.
      float swing = 0.5 * sin(aMove.z * PI) * side * (1.0 - open), down = max(1.0 - open, brake);
      p = HIP + noseUp(p - HIP, swing) * mix(0.2, 1.0, down); n = noseUp(n, swing);
    } else {
      if (part < 0.5) {
        // The neck bends down to peck, stretches forward in flight, and nods at every step: a quick thrust, then the head waits for the body.
        const vec3 NECK = vec3(0.0, 0.16, -0.085);
        float weight = aPart.y, bend = -1.35 * aMove.y * weight, stepped = fract(aMove.z);
        p = NECK + noseUp(p - NECK, bend); n = noseUp(n, bend);
        float nod = stepped < 0.3 ? stepped / 0.3 : (1.0 - stepped) / 0.7;
        p += weight * vec3(0.0, -0.045 * open, -0.02 * open - 0.024 * nod * (1.0 - open));
      } else if (part < 1.5) {
        // The tip lags behind the arm, the way down is quicker than the way up, and the hand folds a little on the way up.
        float s = aPart.y, beat = aMove.x + 0.4 * sin(aMove.x), size = aPose.w;
        float angle = 0.17 + size * (0.08 + (0.7 + 0.35 * s) * sin(beat - s * 0.75)), up = size * max(0.0, cos(beat)) * smoothstep(0.3, 1.0, s);
        float reach = (abs(p.x) - 0.03) * (1.0 - 0.3 * up);
        p.z += 0.05 * up - 0.03 * brake * s;
        p.y += (p.z + 0.02) * 0.45 * size * cos(beat - 0.4) * s + reach * sin(angle);
        p.x = side * (0.03 + reach * cos(angle));
        n = leanLeft(n, side * angle);
        float spread = smoothstep(0.0, 1.0, open);
        p = mix(aFold, p, spread); n = normalize(mix(aFoldNormal, n, spread) + vec3(0.0, 0.001, 0.0));
      } else {
        float fan = clamp((p.z - 0.07) / 0.086, 0.0, 1.0);
        p.x *= 1.0 + fan * (0.5 * open + 1.6 * brake); p.y -= fan * brake * 0.03;
      }
      float bow = -0.55 * aMove.y - 0.2 * open;
      p = HIP + noseUp(p - HIP, bow); n = noseUp(n, bow);
    }
    const vec3 MIDDLE = vec3(0.0, 0.105, 0.0);
    p = MIDDLE + noseUp(leanLeft(p - MIDDLE, -aPose.y), aPose.x); n = noseUp(leanLeft(n, -aPose.y), aPose.x);
    birdPoint = turnRight(p, aPlace.w) * aLook.w + aPlace.xyz; birdNormal = turnRight(n, aPlace.w);
  }`;

const FEATHERS = /* glsl */ `
  if (aPart.z > -0.5) {
    vec3 feather = vColor.rgb * aLook.x * (1.0 - 0.62 * aLook.y * max(0.0, aPart.z));
    float light = dot(feather, vec3(0.25, 0.6, 0.15));
    if (aLook.z > 1.5) feather = light * vec3(1.55, 0.86, 0.6) + vec3(0.03, 0.012, 0.004);
    else if (aLook.z > 0.5) feather = mix(vec3(0.6, 0.59, 0.56), feather, 0.12);
    // The neck turns from green to purple with the angle it is seen from.
    float seen = dot(birdNormal, normalize(cameraPosition - birdPoint));
    vec3 gloss = mix(vec3(0.17, 0.07, 0.19), vec3(0.05, 0.19, 0.12), smoothstep(0.25, 0.8, seen + 0.15 * birdNormal.y));
    vColor.rgb = mix(feather, gloss, aPart.w * (aLook.z > 0.5 ? 0.12 : 0.5));
  }
  vShine = aPart.w;`;

type Shader = { vertexShader: string; fragmentShader: string };
function poseShader(shader: Shader) {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${POSING}`).replace('#include <begin_vertex>', 'poseBird(); vec3 transformed = birdPoint;');
}

const STRIDE = 16;

export class Flock {
  readonly group = new THREE.Group();
  readonly sim: FlockSim;
  /** Called once for each group that takes off. */
  onBurst: ((at: Burst) => void) | null = null;
  private readonly geometry = birdGeometry(); private readonly data = new Float32Array(BIRDS * STRIDE); private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
  private readonly looks: Float32Array;

  constructor(net: WalkNet, footing: Footing, heights: Heights) {
    this.sim = new FlockSim(net, footing, heights);
    this.sim.onBurst = (at) => this.onBurst?.(at);
    this.looks = plumage();
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aPlace', 'aPose', 'aMove', 'aLook'].forEach((name, i) => this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.geometry.instanceCount = 0;

    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      poseShader(shader);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vShine;')
        .replace('#include <beginnormal_vertex>', 'poseBird(); vec3 objectNormal = birdNormal;')
        .replace('poseBird(); vec3 transformed = birdPoint;', `vec3 transformed = birdPoint;\n${FEATHERS}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShine;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor -= 0.36 * vShine;');
    };
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    depth.onBeforeCompile = poseShader;
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    this.group.name = 'flock';
    this.group.add(mesh);
  }

  update(dt: number, player: Flight): void {
    this.sim.update(dt, player);
    const { birds } = this.sim, { data, looks } = this;
    let count = 0;
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      if (!b.shown) continue;
      const at = count++ * STRIDE;
      data[at] = b.x; data[at + 1] = b.y; data[at + 2] = b.z; data[at + 3] = b.yaw;
      data[at + 4] = b.pitch; data[at + 5] = b.roll; data[at + 6] = b.open; data[at + 7] = b.flap;
      data[at + 8] = b.beat; data[at + 9] = b.peck; data[at + 10] = b.stride; data[at + 11] = b.brake;
      for (let k = 0; k < 4; k++) data[at + 12 + k] = looks[i * 4 + k];
    }
    this.geometry.instanceCount = count; this.buffer.needsUpdate = true;
  }

  scare(x: number, y: number, z: number, radius: number): void { this.sim.scare(x, y, z, radius); }
}

/** Every bird a little different: mostly blue-grey with bars, many chequered or dark, one white and two brown. */
function plumage(): Float32Array {
  const looks = new Float32Array(BIRDS * 4);
  for (let i = 0; i < BIRDS; i++) {
    const kind = (i * 0.618034) % 1, vary = (i * 0.754878) % 1, odd = i === 7 ? 1 : i === 25 || i === 61 ? 2 : 0;
    looks[i * 4] = kind < 0.2 ? 0.38 + vary * 0.2 : 0.85 + vary * 0.27;
    looks[i * 4 + 1] = kind > 0.2 && kind < 0.55 ? 0.6 + vary * 0.4 : 0;
    looks[i * 4 + 2] = odd;
    looks[i * 4 + 3] = 0.94 + ((i * 0.569840) % 1) * 0.12;
  }
  return looks;
}
