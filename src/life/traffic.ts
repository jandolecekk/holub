/**
 * Cars that drive through the streets. Pure logic, drawn elsewhere.
 *
 * Every lane is a row of points about 2 m apart. A car reserves the points it stands on and those it needs to brake,
 * so two cars can never meet. Points where lanes cross are reserved all at once, together with room behind them,
 * so nobody stops in the middle of a junction and cars do not block each other for good.
 */
import type { Point } from '../city/load.ts';
import { along, type Footing } from './footing.ts';
import { corner } from './layout.ts';
import { pick, type Random } from './random.ts';
import type { Routes } from './routes.ts';

const STEP = 2, SIDE = 1.5;
/** Half a car, and from its middle to an axle. */
const HALF = 2.15, AXLE = 1.3;
/** Longest stretch under something that is still taken for tree crowns or parked cars in the photographed heights, not for a house. */
const CROWN = 12;
/** Two lanes closer than this cannot both have a car. Oncoming lanes of one street may be closer. */
const APART = 3.6, ONCOMING = 2.3;

export interface Lane {
  /** Its points are `start` to `start + count - 1` in the arrays of the net. */
  start: number; count: number;
  /** Lanes a car can go on to. Never empty. */
  next: number[];
  /** A turn joins two streets at a junction or turns around at a dead end. */
  turn: boolean;
  /** Metres to the right of the middle of the street. */
  side: number;
}

export interface RoadNet {
  lanes: Lane[];
  x: Float64Array; y: Float64Array; z: Float64Array;
  /** Highest speed at each point: street, junction and bends. */
  limit: Float64Array;
  laneOf: Int32Array;
  /** 1 where another lane crosses or joins, so nobody may stop there. */
  crossing: Uint8Array;
  /** Points of other lanes in the way of point i: `near[nearFrom[i]]` to `near[nearFrom[i + 1] - 1]`. */
  nearFrom: Int32Array; near: Int32Array;
}

interface Street { line: Point[]; oneway: boolean; speed: number }
interface Drive { street: number; back: boolean; from: string; to: string; next: number[] }

const lengthOf = (line: Point[]) => { let sum = 0; for (let i = 1; i < line.length; i++) sum += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); return sum; };

/** The part of a line between two distances. */
function slice(line: Point[], from: number, to: number): Point[] {
  const out: Point[] = [];
  let done = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], length = Math.hypot(bx - ax, bz - az);
    if (length && done + length > from && done < to) {
      const a = Math.max(0, (from - done) / length), b = Math.min(1, (to - done) / length);
      if (!out.length) out.push(a ? [ax + (bx - ax) * a, az + (bz - az) * a] : line[i - 1]);
      out.push(b < 1 ? [ax + (bx - ax) * b, az + (bz - az) * b] : line[i]);
    }
    done += length;
  }
  return out;
}

/** Evenly spaced points with rounded corners. The ends stay. */
function even(line: Point[]): Point[] {
  const length = lengthOf(line), count = Math.max(2, Math.ceil(length / STEP)), out: Point[] = [];
  let i = 1, done = 0, part = Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]);
  for (let k = 0; k <= count; k++) {
    const at = (length * k) / count;
    while (at > done + part && i < line.length - 1) { done += part; i++; part = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); }
    const t = part ? Math.min(1, (at - done) / part) : 0;
    out.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]);
  }
  for (let pass = 0; pass < 3; pass++) {
    const old = out.map((p) => p);
    for (let k = 1; k < count; k++) out[k] = [(old[k - 1][0] + 2 * old[k][0] + old[k + 1][0]) / 4, (old[k - 1][1] + 2 * old[k][1] + old[k + 1][1]) / 4];
  }
  return out;
}

/** The same line moved to the right of its direction. */
function shifted(line: Point[], side: number): Point[] {
  if (!side) return line;
  return line.map(([x, z], i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [x - ((b[1] - a[1]) / length) * side, z + ((b[0] - a[0]) / length) * side];
  });
}

/** Cuts streets where they run into water or a house, and where they meet. */
function cutStreets(routes: Routes, footing: Footing): Street[] {
  const wet = (x: number, z: number) => footing.water(x, z) && !footing.deck(x, z), dry: Street[] = [];
  for (const { line, oneway, speed } of routes.roads) {
    const sides = oneway ? [line] : [line, shifted(line, SIDE), shifted(line, -SIDE)];
    const total = lengthOf(line), gaps: [number, number][] = [];
    const cut = (a: number, b: number) => { gaps.push([a, b]); };
    // Lines moved to the side are a little longer or shorter, so their distances are scaled back.
    sides.forEach((path) => { const scale = total / (lengthOf(path) || 1); along(path, 1, (x, z, d) => { if (wet(x, z)) cut(d * scale - 1.5, d * scale + 1.5); }); });
    let from = -1, last = 0;
    const house = (end: boolean) => { if (from >= 0 && (from === 0 || end || last - from > CROWN)) cut(from - 1.5, last + 1.5); from = -1; };
    along(line, 1, (x, z, d) => { if (footing.building(x, z)) { if (from < 0) from = d; last = d; } else house(false); });
    house(true);
    gaps.sort((a, b) => a[0] - b[0]);
    let start = 0;
    for (const [a, b] of [...gaps, [total, total]]) {
      if (a - start > 3 || (!gaps.length && total > 0.5)) dry.push({ line: slice(line, start, a), oneway, speed });
      start = Math.max(start, b);
    }
  }
  const uses = new Map<string, number>();
  for (const { line } of dry) for (const p of line) uses.set(corner(p), (uses.get(corner(p)) ?? 0) + 1);
  const streets: Street[] = [];
  for (const { line, oneway, speed } of dry) {
    let from = 0;
    for (let i = 1; i < line.length; i++) if (i === line.length - 1 || uses.get(corner(line[i]))! > 1) { streets.push({ line: line.slice(from, i + 1), oneway, speed }); from = i; }
  }
  return streets.filter(({ line, oneway }) => {
    if (lengthOf(line) < 0.5) return false;
    if (oneway) return true;
    // Too narrow for two cars: one of the lanes would run along the walls.
    let all = 0;
    along(line, 1, () => { all++; });
    const walls = new Set<number>();
    for (const side of [SIDE, -SIDE]) { let k = 0; along(shifted(line, side), 1, (x, z) => { if (footing.building(x, z)) walls.add(k); k++; }); }
    return walls.size < all * 0.3;
  });
}

/** Which way each direction of a street can go on. Directions that lead nowhere are left out. */
function linkDrives(streets: Street[]): Map<number, Drive> {
  const drives = new Map<number, Drive>(), leaving = new Map<string, number[]>();
  streets.forEach(({ line, oneway }, street) => {
    const a = corner(line[0]), b = corner(line[line.length - 1]);
    for (const back of oneway ? [false] : [false, true]) {
      const id = street * 2 + (back ? 1 : 0), from = back ? b : a;
      drives.set(id, { street, back, from, to: back ? a : b, next: [] });
      if (!leaving.has(from)) leaving.set(from, []);
      leaving.get(from)!.push(id);
    }
  });
  const heading = ({ street, back }: Drive, end: boolean) => {
    const { line } = streets[street], whole = back ? [...line].reverse() : line, length = lengthOf(whole);
    const part = end ? slice(whole, Math.max(0, length - 6), length) : slice(whole, 0, Math.min(6, length)), a = part[0], b = part[part.length - 1];
    return Math.atan2(b[0] - a[0], a[1] - b[1]);
  };
  for (const [id, drive] of drives) {
    const yaw = heading(drive, true);
    // A turn sharper than about 135 degrees is as good as turning around.
    drive.next = (leaving.get(drive.to) ?? []).filter((n) => n >> 1 !== id >> 1 && Math.cos(heading(drives.get(n)!, false) - yaw) > -0.7);
  }
  for (let changed = true; changed;) {
    changed = false;
    for (const [id, drive] of drives) {
      const next = drive.next.filter((n) => drives.has(n));
      if (next.length !== drive.next.length) changed = true;
      drive.next = next;
      if (next.length) continue;
      changed = true;
      // A dead end: turn around, or leave the street out when it is one-way.
      if (drives.has(id ^ 1) && !streets[drive.street].oneway) drive.next = [id ^ 1]; else drives.delete(id);
    }
  }
  return drives;
}

/** A smooth curve from the end of one lane to the start of another, without both ends. */
function curveBetween(a: Point[], b: Point[]): Point[] {
  const p = a[a.length - 1], q = b[0], before = a[a.length - 2], after = b[1];
  const la = Math.hypot(p[0] - before[0], p[1] - before[1]) || 1, lb = Math.hypot(after[0] - q[0], after[1] - q[1]) || 1;
  const ax = (p[0] - before[0]) / la, az = (p[1] - before[1]) / la, bx = (after[0] - q[0]) / lb, bz = (after[1] - q[1]) / lb;
  const chord = Math.hypot(q[0] - p[0], q[1] - p[1]), dot = ax * bx + az * bz, left = dot < -0.95 || ax * bz - az * bx < 0;
  let best: Point[] = [], bend = Infinity;
  // Sharp turns with little room swing out to the other side first, and turning around takes a wide loop. The gentlest curve wins.
  for (const swing of dot < 0.5 ? [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2] : [0]) for (const pull of dot < 0.5 ? [0.38, 0.5, 0.65, 1, 1.5] : [0.38]) {
    const reach = Math.max(chord * pull, 2 * swing), out = left ? 3 * swing : -3 * swing;
    const c1 = [p[0] + ax * reach - az * out, p[1] + az * reach + ax * out], c2 = [q[0] - bx * reach - bz * out, q[1] - bz * reach + bx * out];
    const count = Math.max(2, Math.round((chord * 0.8 + reach * 1.2) / 1.3)), points: Point[] = [];
    for (let k = 1; k < count; k++) {
      const t = k / count, s = 1 - t, w0 = s * s * s, w1 = 3 * s * s * t, w2 = 3 * s * t * t, w3 = t * t * t;
      points.push([w0 * p[0] + w1 * c1[0] + w2 * c2[0] + w3 * q[0], w0 * p[1] + w1 * c1[1] + w2 * c2[1] + w3 * q[1]]);
    }
    const worst = cornerCut([before, p, ...points, q, after]);
    if (worst < bend - 0.02) { bend = worst; best = points; }
  }
  return best;
}

/** How far the middle of a car leaves the line at most while both axles follow it. */
function cornerCut(line: Point[]): number {
  const length = lengthOf(line);
  let worst = 0, rear = 1, middle = 1, front = 1, r = 0, m = 0, f = 0;
  const part = (i: number) => Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  const on = (i: number, rest: number, axis: 0 | 1) => line[i - 1][axis] + ((line[i][axis] - line[i - 1][axis]) * rest) / (part(i) || 1);
  for (let at = AXLE; at < length - AXLE; at += 0.4) {
    while (rear < line.length - 1 && at - AXLE > r + part(rear)) r += part(rear++);
    while (middle < line.length - 1 && at > m + part(middle)) m += part(middle++);
    while (front < line.length - 1 && at + AXLE > f + part(front)) f += part(front++);
    const off = (axis: 0 | 1) => (on(rear, at - AXLE - r, axis) + on(front, at + AXLE - f, axis)) / 2 - on(middle, at - m, axis);
    worst = Math.max(worst, Math.hypot(off(0), off(1)));
  }
  return worst;
}

/** Radius of the circle through three points. */
function radiusAt([ax, az]: Point, [bx, bz]: Point, [cx, cz]: Point): number {
  const area = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az));
  return area > 1e-6 ? (Math.hypot(bx - ax, bz - az) * Math.hypot(cx - bx, cz - bz) * Math.hypot(cx - ax, cz - az)) / (2 * area) : 1e6;
}

export function planRoads(routes: Routes, footing: Footing): RoadNet {
  const streets = cutStreets(routes, footing), drives = linkDrives(streets);
  const arms = new Map<string, number>();
  const used = new Set([...drives.keys()].map((id) => id >> 1));
  for (const s of used) for (const key of [corner(streets[s].line[0]), corner(streets[s].line[streets[s].line.length - 1])]) arms.set(key, (arms.get(key) ?? 0) + 1);
  // Lanes end before the junction, and turns fill the space between. Where two pieces of one street meet, little is needed.
  const middle = new Map<number, Point[]>();
  for (const s of used) {
    const { line } = streets[s], length = lengthOf(line), room = (p: Point) => Math.min(arms.get(corner(p)) === 2 ? 3 : 6, length * 0.42);
    middle.set(s, even(slice(line, room(line[0]), length - room(line[line.length - 1]))));
  }
  const lanes: Lane[] = [], shapes: Point[][] = [], speeds: number[] = [], laneFor = new Map<number, number>();
  const add = (points: Point[], turn: boolean, side: number, speed: number) => { lanes.push({ start: 0, count: points.length, next: [], turn, side }); shapes.push(points); speeds.push(speed); return lanes.length - 1; };
  for (const [id, drive] of drives) {
    const { oneway, speed } = streets[drive.street], line = middle.get(drive.street)!, side = oneway ? 0 : SIDE;
    laneFor.set(id, add(shifted(drive.back ? [...line].reverse() : line, side), false, side, speed));
  }
  for (const [id, drive] of drives) for (const to of drive.next) {
    const a = laneFor.get(id)!, b = laneFor.get(to)!, speed = Math.min(speeds[a], speeds[b]);
    const turn = add(curveBetween(shapes[a], shapes[b]), true, 0, arms.get(drive.to)! > 2 ? Math.min(speed, 5.5) : speed);
    lanes[a].next.push(turn); lanes[turn].next.push(b);
  }

  let size = 0;
  for (const lane of lanes) { lane.start = size; size += lane.count; }
  const net: RoadNet = {
    lanes, x: new Float64Array(size), y: new Float64Array(size), z: new Float64Array(size), limit: new Float64Array(size),
    laneOf: new Int32Array(size), crossing: new Uint8Array(size), nearFrom: new Int32Array(size + 1), near: new Int32Array(0),
  };
  lanes.forEach((lane, l) => shapes[l].forEach(([x, z], k) => { const i = lane.start + k; net.x[i] = x; net.z[i] = z; net.laneOf[i] = l; }));
  const from: number[][] = lanes.map(() => []);
  lanes.forEach((lane, l) => { for (const n of lane.next) from[n].push(l); });
  levelOut(net, from, footing);
  limitSpeed(net, from, speeds);
  findCrossings(net, from);
  return net;
}

const lastOf = (lane: Lane) => lane.start + lane.count - 1;

/** Heights without bumps: no kerbs or railings, and no jump up to a bridge that only passes over the street. */
function levelOut(net: RoadNet, from: number[][], footing: Footing) {
  const { lanes, x, y, z } = net, steepest = 0.25;
  for (const { start, count } of lanes) {
    const raw = Array.from({ length: count }, (_, k) => footing.floor(x[start + k], z[start + k]));
    raw.forEach((_, k) => { const w = raw.slice(Math.max(0, k - 2), k + 3).sort((a, b) => a - b); y[start + k] = w[(w.length - 1) >> 1]; });
  }
  const pull = (i: number, j: number) => { y[i] = Math.min(y[i], y[j] + steepest * Math.hypot(x[i] - x[j], z[i] - z[j])); };
  for (let pass = 0; pass < 6; pass++) lanes.forEach((lane, l) => {
    for (const p of from[l]) pull(lane.start, lastOf(lanes[p]));
    for (let i = lane.start + 1; i <= lastOf(lane); i++) pull(i, i - 1);
    for (const n of lane.next) pull(lastOf(lane), lanes[n].start);
    for (let i = lastOf(lane) - 1; i >= lane.start; i--) pull(i, i + 1);
  });
  const old = new Float64Array(y.length);
  for (let pass = 0; pass < 8; pass++) {
    old.set(y);
    lanes.forEach((lane, l) => {
      let before = 0, after = 0;
      for (const p of from[l]) before += old[lastOf(lanes[p])] / from[l].length;
      if (!from[l].length) before = old[lane.start];
      for (const n of lane.next) after += old[lanes[n].start] / lane.next.length;
      for (let i = lane.start; i <= lastOf(lane); i++) y[i] = (old[i] * 2 + (i === lane.start ? before : old[i - 1]) + (i === lastOf(lane) ? after : old[i + 1])) / 4;
    });
  }
}

function limitSpeed(net: RoadNet, from: number[][], speeds: number[]) {
  const { lanes, x, z, limit } = net;
  lanes.forEach((lane, l) => {
    for (let i = lane.start; i <= lastOf(lane); i++) {
      const a = i > lane.start ? i - 1 : from[l].length ? lastOf(lanes[from[l][0]]) : i, b = i < lastOf(lane) ? i + 1 : lanes[lane.next[0]].start;
      // A comfortable pull to the side in bends.
      limit[i] = Math.min(speeds[l], Math.max(1.8, Math.sqrt(2.2 * radiusAt([x[a], z[a]], [x[i], z[i]], [x[b], z[b]]))));
    }
  });
}

/** Finds points of different lanes where two cars would touch. */
function findCrossings(net: RoadNet, from: number[][]) {
  const { lanes, x, z, laneOf } = net, size = x.length, cells = new Map<number, number[]>();
  const cell = (cx: number, cz: number) => (cx + 5000) * 10000 + cz + 5000, near: number[] = [];
  const dx = new Float64Array(size), dz = new Float64Array(size);
  for (const [l, lane] of lanes.entries()) for (let i = lane.start; i <= lastOf(lane); i++) {
    const a = i > lane.start ? i - 1 : from[l].length ? lastOf(lanes[from[l][0]]) : i, b = i < lastOf(lane) ? i + 1 : lanes[lane.next[0]].start, length = Math.hypot(x[b] - x[a], z[b] - z[a]) || 1;
    dx[i] = (x[b] - x[a]) / length; dz[i] = (z[b] - z[a]) / length;
    const key = cell(Math.floor(x[i] / 4), Math.floor(z[i] / 4));
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(i);
  }
  for (let i = 0; i < size; i++) {
    net.nearFrom[i] = near.length;
    const l = laneOf[i], cx = Math.floor(x[i] / 4), cz = Math.floor(z[i] / 4);
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const j of cells.get(cell(cx + u, cz + v)) ?? []) {
      const m = laneOf[j];
      if (m === l) continue;
      if (Math.hypot(x[i] - x[j], z[i] - z[j]) > (dx[i] * dx[j] + dz[i] * dz[j] < -0.7 ? ONCOMING : APART)) continue;
      near.push(j);
      // Lanes that follow each other, or start from the same one, are driven in a row and need no gap.
      if (!lanes[l].next.includes(m) && !lanes[m].next.includes(l) && !(lanes[l].turn && lanes[m].turn && from[l][0] === from[m][0])) net.crossing[i] = 1;
    }
  }
  net.nearFrom[size] = near.length;
  net.near = Int32Array.from(near);
}

const PAINT = [0xb9bab8, 0x15161a, 0x74787d, 0x1c2c42, 0x5e1417, 0x3f4a3a, 0xcfccc4, 0x34373c, 0x5a4a38, 0x8a8d90];
const SHAPES = 12;
const NEW = 110, AROUND = 300, FAR = 330, UNSEEN = 90, PATIENCE = 25, HONK = 5;
const SPEED_UP = 1.8, SLOW_DOWN = 2, BRAKE = 5, GAP = 2.5;
/** Kept free behind each car, and needed behind a junction before entering it. */
const TAIL = 2, ROOM = 2 * HALF + TAIL + 1;
/** Size of the ring of points each car remembers, a power of two. */
const RING = 1024, MASK = RING - 1;

export interface DrivingCar {
  id: number; x: number; y: number; z: number; yaw: number; pitch: number; speed: number; braking: boolean;
  /** Seconds standing because of someone in the way. */
  waited: number;
  /** Metres driven, for the wheels. */
  rolled: number;
  /** 0 to 11. Take the remainder after dividing by the number of models. */
  shape: number;
  color: number;
  /** True only in the frame when it has waited 5 s for a person. */
  honk: boolean;
}

export type Blocked = (x: number, z: number, radius: number) => 'person' | 'tram' | 'car' | null;

interface Driver extends DrivingCar {
  /** Points of the way and their distances. Those from `tail` to `claimed` are reserved, the way is chosen up to `end`. */
  way: Int32Array; at: Float64Array; tail: number; claimed: number; end: number;
  /** Where its middle is, on the same scale as `at`. */
  along: number;
  still: number; stuck: number; person: number;
  /** Where on the way someone stands. */
  obstacle: number; kind: ReturnType<Blocked>; look: number;
}

export class Traffic {
  readonly cars: DrivingCar[];
  private readonly drivers: Driver[] = [];
  private readonly net: RoadNet; private readonly random: Random; private readonly count: number;
  /** Which car has reserved a point, or -1. */
  private readonly owner: Int32Array;

  /** Heights are taken from the net, which was planned on the same ground. */
  constructor(net: RoadNet, _footing?: Footing, options: { count?: number; random?: Random } = {}) {
    this.net = net; this.count = options.count ?? 34; this.random = options.random ?? Math.random;
    this.owner = new Int32Array(net.x.length).fill(-1);
    this.cars = this.drivers;
  }

  /** `blocked` tells who else stands at a spot. It must not report the cars of this class. */
  update(dt: number, player: { x: number; y: number; z: number }, blocked: Blocked): void {
    if (!this.net.x.length) return;
    const empty = this.drivers.length === 0;
    for (let k = this.drivers.length; k < this.count; k++) {
      const spot = this.findSpot(player, empty ? 400 : 12);
      if (spot < 0) break;
      const car = this.create(k);
      this.drivers.push(car);
      this.place(car, spot);
    }
    for (const car of this.drivers) {
      car.honk = false;
      if (dt <= 0) continue;
      const away = Math.hypot(car.x - player.x, car.z - player.z);
      if (away > FAR || (away > UNSEEN && car.still > PATIENCE)) {
        const spot = this.findSpot(player, 12);
        if (spot >= 0) this.place(car, spot);
      }
      this.drive(car, dt, blocked);
    }
  }

  private create(id: number): Driver {
    return {
      id, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, braking: false, waited: 0, rolled: 0, shape: 0, color: 0, honk: false,
      way: new Int32Array(RING), at: new Float64Array(RING), tail: 0, claimed: -1, end: -1, along: 0,
      still: 0, stuck: 0, person: 0, obstacle: Infinity, kind: null, look: 0,
    };
  }

  /** A free stretch of street at the right distance from the player: the point where the back of a car can be, or -1. */
  private findSpot(player: { x: number; z: number }, tries: number): number {
    const { net } = this, { x, z, crossing, laneOf, lanes } = net;
    search: for (let n = 0; n < tries; n++) {
      const i = Math.floor(this.random() * x.length), away = Math.hypot(x[i] - player.x, z[i] - player.z);
      // The car stands a few metres further on, so keep a reserve.
      if (away < NEW + 6 || away > AROUND || i + 5 > lastOf(lanes[laneOf[i]]) || lanes[laneOf[i]].turn) continue;
      for (let k = 0; k <= 5; k++) if (crossing[i + k] || !this.free(i + k, -1)) continue search;
      return i;
    }
    return -1;
  }

  private place(car: Driver, spot: number) {
    for (let k = car.tail; k <= car.claimed; k++) this.owner[car.way[k & MASK]] = -1;
    const { net } = this, last = lastOf(net.lanes[net.laneOf[spot]]);
    car.tail = 0; car.claimed = car.end = -1;
    for (let i = spot; i <= last; i++) this.append(car, i);
    while (car.claimed < 5) { car.claimed++; this.owner[car.way[car.claimed]] = car.id; }
    car.along = car.at[1] + HALF;
    car.still = car.stuck = car.waited = car.person = car.speed = 0;
    car.obstacle = Infinity; car.kind = null; car.look = this.random() * 0.05;
    car.shape = Math.floor(this.random() * SHAPES); car.color = pick(PAINT, this.random);
    this.reserve(car, 8);
    // Already on its way, if the street ahead is free.
    car.speed = Math.min(net.limit[spot], Math.sqrt(2 * SLOW_DOWN * Math.max(0, car.at[car.claimed & MASK] - car.along - HALF))) * 0.8;
    this.pose(car);
  }

  private append(car: Driver, point: number) {
    const { x, z } = this.net, before = car.way[car.end & MASK], at = car.end < 0 ? 0 : car.at[car.end & MASK] + Math.hypot(x[point] - x[before], z[point] - z[before]);
    car.end++;
    car.way[car.end & MASK] = point; car.at[car.end & MASK] = at;
  }

  /** Makes sure the way is chosen up to step `k`. */
  private choose(car: Driver, k: number) {
    while (car.end < k) {
      const { lanes, laneOf } = this.net, next = lanes[pick(lanes[laneOf[car.way[car.end & MASK]]].next, this.random)];
      for (let i = next.start; i <= lastOf(next); i++) this.append(car, i);
    }
  }

  private free(point: number, id: number): boolean {
    const { owner } = this, { near, nearFrom } = this.net;
    if (owner[point] !== -1) return false;
    for (let k = nearFrom[point], to = nearFrom[point + 1]; k < to; k++) { const o = owner[near[k]]; if (o !== -1 && o !== id) return false; }
    return true;
  }

  /** Reserves the way ahead for `reach` metres. False when someone else is there. */
  private reserve(car: Driver, reach: number): boolean {
    const { way, at } = car, { crossing } = this.net, goal = car.along + HALF + reach;
    while (at[car.claimed & MASK] < goal) {
      let k = car.claimed + 1, busy = -Infinity;
      for (; ; k++) {
        this.choose(car, k);
        // A chain of junctions longer than this does not fit the ring.
        if (k - car.tail > RING / 4 || !this.free(way[k & MASK], car.id)) return false;
        if (crossing[way[k & MASK]]) busy = at[k & MASK];
        else if (at[k & MASK] - busy >= ROOM) break;
      }
      while (car.claimed < k) { car.claimed++; this.owner[way[car.claimed & MASK]] = car.id; }
    }
    return true;
  }

  /** Changes its mind about the way after the reserved part. */
  private rethink(car: Driver) {
    const { lanes, laneOf } = this.net, point = car.way[car.claimed & MASK];
    car.end = Math.min(car.end, car.claimed + lastOf(lanes[laneOf[point]]) - point);
  }

  private drive(car: Driver, dt: number, blocked: Blocked) {
    const { way, at } = car, { x, z, limit } = this.net, v = car.speed, front = car.along + HALF;
    const clear = this.reserve(car, 4 + v * 0.6 + (v * v) / (2 * SLOW_DOWN));
    car.stuck = clear || v > 0.1 ? 0 : car.stuck + dt;
    if (car.stuck > 4) { car.stuck = 0; this.rethink(car); }

    // Looking ahead 20 times a second is enough.
    car.look -= dt;
    if (car.look <= 0) {
      car.look = 0.05; car.obstacle = Infinity; car.kind = null;
      const far = front + GAP + 2 + v * 0.4 + (v * v) / (2 * 3);
      for (let k = car.tail; k <= car.claimed && at[k & MASK] < far; k++) {
        if (at[k & MASK] < front + 0.3) continue;
        const p = way[k & MASK], who = blocked(x[p], z[p], 1.3);
        if (who) { car.obstacle = at[k & MASK]; car.kind = who; break; }
      }
    }

    let wanted = Infinity;
    for (let k = car.tail; k <= car.claimed; k++) {
      const ahead = at[k & MASK] - front + HALF - AXLE;
      if (ahead < -2 * AXLE - 1) continue;
      wanted = Math.min(wanted, Math.sqrt(limit[way[k & MASK]] ** 2 + 2 * SLOW_DOWN * Math.max(0, ahead)));
    }
    const room = at[car.claimed & MASK] - front - 0.2;
    if (!clear) wanted = Math.min(wanted, room < 0.01 ? 0 : Math.sqrt(2 * SLOW_DOWN * room));
    const gap = car.obstacle - front - GAP;
    if (car.kind) wanted = Math.min(wanted, gap < 0.01 ? 0 : Math.sqrt(2 * 3 * gap));

    car.speed = Math.max(0, v + Math.max(-BRAKE * dt, Math.min(SPEED_UP * dt, wanted - v)));
    // Never past the reserved part, even in a slow frame.
    const step = Math.max(0, Math.min(car.speed * dt, room + 0.2));
    if (step < car.speed * dt) car.speed = step / dt;
    car.braking = car.speed < 0.1 || wanted < v - 0.05;
    car.along += step; car.rolled += step;

    car.still = car.speed < 0.1 ? car.still + dt : 0;
    car.waited = car.kind && car.speed < 0.3 ? car.waited + dt : 0;
    const before = car.person;
    car.person = car.kind === 'person' && car.speed < 0.3 ? before + dt : 0;
    car.honk = before < HONK && car.person >= HONK;

    while (at[(car.tail + 1) & MASK] < car.along - HALF - TAIL) { this.owner[way[car.tail & MASK]] = -1; car.tail++; }
    this.pose(car);
  }

  /** Both axles stay on the lane, and the body follows them. */
  private pose(car: Driver) {
    const { way, at } = car, { x, y, z } = this.net;
    let k = car.tail;
    while (k < car.claimed - 1 && at[(k + 1) & MASK] < car.along - AXLE) k++;
    let a = way[k & MASK], b = way[(k + 1) & MASK], t = (car.along - AXLE - at[k & MASK]) / (at[(k + 1) & MASK] - at[k & MASK] || 1);
    const rx = x[a] + (x[b] - x[a]) * t, ry = y[a] + (y[b] - y[a]) * t, rz = z[a] + (z[b] - z[a]) * t;
    while (k < car.claimed - 1 && at[(k + 1) & MASK] < car.along + AXLE) k++;
    a = way[k & MASK]; b = way[(k + 1) & MASK]; t = (car.along + AXLE - at[k & MASK]) / (at[(k + 1) & MASK] - at[k & MASK] || 1);
    const fx = x[a] + (x[b] - x[a]) * t, fy = y[a] + (y[b] - y[a]) * t, fz = z[a] + (z[b] - z[a]) * t;
    car.x = (fx + rx) / 2; car.y = (fy + ry) / 2; car.z = (fz + rz) / 2;
    car.yaw = Math.atan2(fx - rx, rz - fz); car.pitch = Math.atan2(fy - ry, 2 * AXLE);
  }
}

/**
 * Stops along a tram track. `points` are evenly spaced, `step` metres apart, as laid by layTrack.
 * Stops of the other direction lie on their own track, about 3 m aside, and do not count.
 */
export function stopsAlong(points: readonly { x: number; z: number }[], step: number, stops: Routes['stops']): { at: number; name: string | null }[] {
  const found: { at: number; name: string | null }[] = [];
  for (const { at: [x, z], name } of stops) {
    let best = 1.2, where = -1;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], dx = points[i].x - a.x, dz = points[i].z - a.z;
      if (Math.abs(a.x - x) > step + 2 || Math.abs(a.z - z) > step + 2) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
      if (d < best) { best = d; where = (i - 1 + t) * step; }
    }
    if (where >= 0) found.push({ at: where, name });
  }
  found.sort((a, b) => a.at - b.at);
  return found.filter((stop, i) => { for (let k = i - 1; k >= 0; k--) if (stop.at - found[k].at < 30) return false; return true; });
}
