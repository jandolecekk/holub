/** Decides where everything stands, from city data only, so another city works the same way. Pure logic. */
import type { CityMap, Point } from '../city/load.ts';
import { along, insideRing, type Footing } from './footing.ts';
import { between, pick, seeded, type Random } from './random.ts';
import type { Routes } from './routes.ts';

export interface Spot { x: number; y: number; z: number; yaw: number }
export interface CarSpot extends Spot { pitch: number; roll: number; washed: boolean; owner: Spot | null; color: number }
export type StatueShape = 'saint' | 'nepomuk' | 'group' | 'cross' | 'horse' | 'penguins' | 'abstract';
export interface StatueSpot extends Spot { name: string | null; shape: StatueShape; bronze: boolean }
export interface TableSpot extends Spot { site: number; color: number }
export interface Layout {
  cars: CarSpot[]; statues: StatueSpot[]; tables: TableSpot[]; weddings: Spot[];
  /** Statues left out because no free spot was near. */
  skippedStatues: number;
}

const CAR_PAINT = [0xd8d8d4, 0x1b1d22, 0x8b9097, 0x27405f, 0x8e1f22, 0x5c6a4c, 0xe9e5da, 0x44484f, 0xc08a2b];
const PARASOLS = [0xe8dfc8, 0xb3282d, 0x2f6b4f, 0xe0a030, 0x34507a];
export const CAR = { halfWidth: 0.92, halfLength: 2.15, height: 1.45 };
export const QUIET_REACH = 14;
/** Height of the pedestal in the statue models, and how deep every statue sits in the ground. */
export const OWN_PEDESTAL = 1.5, STATUE_SINK = 0.25;

export const isQuiet = (quiet: Point[], x: number, z: number, reach = QUIET_REACH) => quiet.some(([qx, qz]) => Math.hypot(x - qx, z - qz) < reach);

/** Same list as src/game/memorials.ts: these never score, so they are no targets either. */
const SOLEMN = /oběť|obět|poprav|vražd|střelb|památce|památník|pomník|padlý|neznám|holocaust|horákov|havla|válk/i;

/** Bridge pedestals from the city part, once it has them. Statues then stand on those and not on their own. */
export interface Pedestal { x: number; z: number; top: number; turn: number }

export function planLayout(map: CityMap, routes: Routes, footing: Footing, pedestals: Pedestal[] = []): Layout {
  const random = seeded(1357);
  for (const { path } of routes.trams) footing.track(path, 1.9);
  const { statues, skipped } = placeStatues(map, routes, footing, pedestals);
  const cars = placeCars(routes, footing, random);
  const weddings = placeWeddings(routes, footing);
  const tables = placeTables(map, routes, footing, random);
  return { cars, statues, tables, weddings, skippedStatues: skipped };
}

export function statueShape(name: string | null): StatueShape {
  if (!name) return 'saint';
  if (/tučňá/i.test(name)) return 'penguins';
  if (/^kůň|kůň$|nosorožec|lvice|vlčice/i.test(name)) return 'horse';
  if (/kříž/i.test(name)) return 'cross';
  if (/jan nepomucký/i.test(name)) return 'nepomuk';
  if (/svatí|svaté |madona|se svatými| s | se | a |pieta|zápasník|čtenáři|ctnosti/i.test(name)) return 'group';
  if (/sloup|srdce|embryo|réva|vlaštovka|ryba|čas |znovuzrození|okřídlen|vltava|prádelna/i.test(name)) return 'abstract';
  return 'saint';
}

function placeStatues(map: CityMap, routes: Routes, footing: Footing, pedestals: Pedestal[]) {
  const statues: StatueSpot[] = [];
  let skipped = 0;
  map.points.statues.forEach(({ at, name }, index) => {
    if (isQuiet(routes.quiet, at[0], at[1], 3) || SOLEMN.test(name ?? '')) { footing.take(at[0], at[1], 2); return; }
    const pedestal = pedestals.find((p) => Math.hypot(p.x - at[0], p.z - at[1]) < 0.5);
    const spot = pedestal ? onPedestal(pedestal, footing) : statueSpot(at, footing);
    if (!spot || statues.some((s) => Math.hypot(s.x - spot.x, s.z - spot.z) < 0.7)) { skipped++; return; }
    footing.take(spot.x, spot.z, 1.2);
    statues.push({ ...spot, name, shape: statueShape(name), bronze: index % 3 === 0 && !footing.deck(spot.x, spot.z) });
  });
  return { statues, skipped };
}

/** The model brings its own small pedestal, which disappears inside the real one. */
function onPedestal(p: Pedestal, footing: Footing): Spot {
  const open = towardsOpen(p, footing), yaw = Math.cos(open + p.turn) >= 0 ? -p.turn : Math.PI - p.turn;
  return { x: p.x, y: p.top - OWN_PEDESTAL + STATUE_SINK, z: p.z, yaw };
}

/** Bridge statues are mapped over the pier, so they move onto the deck; those mapped in a house move in front of it. */
function statueSpot([x, z]: Point, footing: Footing): Spot | null {
  let deck = -Infinity;
  nearby(x, z, 6, (nx, nz) => { if (footing.deck(nx, nz)) deck = Math.max(deck, footing.floor(nx, nz)); });
  let best: Spot | null = null, bestDistance = Infinity;
  nearby(x, z, 6, (nx, nz) => {
    const distance = Math.hypot(nx - x, nz - z);
    if (distance >= bestDistance || footing.building(nx, nz)) return;
    const y = footing.floor(nx, nz);
    if (deck > -Infinity && (y < deck - 1.6 || !footing.deck(nx, nz))) return;
    best = { x: nx, y, z: nz, yaw: 0 }; bestDistance = distance;
  });
  const found = best as Spot | null;
  if (found) found.yaw = towardsOpen(found, footing);
  return found;
}

function nearby(x: number, z: number, radius: number, visit: (x: number, z: number) => void) {
  visit(x, z);
  for (let r = 0.5; r <= radius; r += 0.5) for (let k = 0, n = Math.ceil(r * 8); k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    visit(x + Math.cos(a) * r, z + Math.sin(a) * r);
  }
}

/** The direction with the most room to stand in, so statues face people and not a wall. */
function towardsOpen(at: { x: number; z: number }, footing: Footing): number {
  let sx = 0, sz = 0;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    for (let r = 2; r <= 8; r += 1.5) if (footing.open(at.x + Math.sin(a) * r, at.z - Math.cos(a) * r, 0.4)) { sx += Math.sin(a); sz -= Math.cos(a); }
  }
  return Math.atan2(sx, -sz);
}

/** Cars stand in the mapped parking areas. */
function placeCars(routes: Routes, footing: Footing, random: Random): CarSpot[] {
  const cars: CarSpot[] = [];
  for (const { ring, orientation } of routes.parking) {
    // The longest side gives the direction of the street.
    let dx = 1, dz = 0, longest = 0;
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length], length = Math.hypot(bx - ax, bz - az);
      if (length > longest) { longest = length; dx = (bx - ax) / length; dz = (bz - az) / length; }
    });
    const us = ring.map(([x, z]) => x * dx + z * dz), vs = ring.map(([x, z]) => -x * dz + z * dx);
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), across = v1 - v0;
    const kind = orientation ?? (across < 3.6 ? 'parallel' : 'perpendicular');
    const [turn, pitch, row] = kind === 'parallel' ? [0, 5.4, 2.6] : kind === 'diagonal' ? [Math.PI / 4, 3.4, 11] : [Math.PI / 2, 2.6, 11];
    const rows = Math.max(1, Math.round(across / row));
    for (let r = 0; r < rows; r++) for (let u = u0 + pitch / 2; u < u1; u += pitch) {
      const v = v0 + ((r + 0.5) * across) / rows;
      const x = u * dx - v * dz, z = u * dz + v * dx;
      const flip = random() < 0.5 ? Math.PI : 0, yaw = Math.atan2(dx, -dz) + turn + flip;
      if (random() > 0.78 || !insideRing(x, z, ring) || !footing.openBox(x, z, yaw, CAR.halfWidth, CAR.halfLength)) continue;
      const fx = Math.sin(yaw), fz = -Math.cos(yaw), floor = (a: number, b: number) => footing.floor(x + fx * a - fz * b, z + fz * a + fx * b);
      const front = floor(1.4, 0), back = floor(-1.4, 0), right = floor(0, 0.8), left = floor(0, -0.8);
      if (Math.abs(front - back) > 0.8 || Math.abs(right - left) > 0.5) continue;
      const washed = random() < 0.12;
      cars.push({
        x, y: (front + back) / 2, z, yaw, pitch: Math.atan2(front - back, 2.8), roll: Math.atan2(right - left, 1.6),
        washed, owner: null, color: washed ? pick([0xb01218, 0x0d3d8c, 0x101114, 0xe0a010], random) : pick(CAR_PAINT, random),
      });
      footing.take(x + fx * 1.2, z + fz * 1.2, 1); footing.take(x - fx * 1.2, z - fz * 1.2, 1);
    }
  }
  // The proud owner stands next to the car, on whichever side has room.
  for (const car of cars) if (car.washed) for (const [a, b] of [[0.4, 1.7], [0.4, -1.7], [2.9, 0], [-2.9, 0]]) {
    const fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw), x = car.x + fx * a - fz * b, z = car.z + fz * a + fx * b;
    if (!footing.open(x, z, 0.3)) continue;
    car.owner = { x, y: footing.floor(x, z), z, yaw: Math.atan2(car.x - x, z - car.z) };
    footing.take(x, z, 0.6);
    break;
  }
  return cars;
}

/** Tables go outside the restaurant, along its wall. */
function placeTables(map: CityMap, routes: Routes, footing: Footing, random: Random): TableSpot[] {
  const tables: TableSpot[] = [];
  map.points.terraces.forEach(([x, z], site) => {
    if (isQuiet(routes.quiet, x, z)) return;
    let base: Point | null = null, distance = Infinity;
    nearby(x, z, 16, (nx, nz) => {
      const d = Math.hypot(nx - x, nz - z);
      if (d < distance && footing.open(nx, nz, 1.3)) { base = [nx, nz]; distance = d; }
    });
    if (!base) return;
    const [bx, bz] = base as Point;
    // Lean on the wall: the side with the most building cells.
    let wx = 0, wz = 0;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const r of [2, 3.5]) if (footing.building(bx + Math.cos(a) * r, bz + Math.sin(a) * r)) { wx += Math.cos(a); wz += Math.sin(a); }
    }
    const yaw = Math.atan2(wx, -wz), color = pick(PARASOLS, random), wanted = 2 + Math.floor(random() * 3);
    let placed = 0;
    for (const k of [0, 1, -1, 2, -2, 3, -3]) {
      const tx = bx + Math.cos(yaw) * k * 2.9, tz = bz + Math.sin(yaw) * k * 2.9;
      if (placed === wanted || !footing.open(tx, tz, 1.1)) continue;
      footing.take(tx, tz, 1.5);
      tables.push({ x: tx, y: footing.floor(tx, tz), z: tz, yaw, site, color });
      placed++;
    }
  });
  return tables;
}

function placeWeddings(routes: Routes, footing: Footing): Spot[] {
  const spots: Spot[] = [];
  for (const [x, z] of routes.ceremonies) {
    if (isQuiet(routes.quiet, x, z, 40)) continue;
    let best: Spot | null = null;
    for (let r = 4; r <= 40 && !best; r += 2) for (let k = 0; k < 20 && !best; k++) {
      const a = (k / 20) * Math.PI * 2, cx = x + Math.cos(a) * r, cz = z + Math.sin(a) * r;
      for (const yaw of [0, Math.PI / 4, Math.PI / 2, -Math.PI / 4]) if (footing.openBox(cx, cz, yaw, 4, 5)) { best = { x: cx, y: footing.floor(cx, cz), z: cz, yaw }; break; }
    }
    const found = best as Spot | null;
    if (found && spots.every((s) => Math.hypot(s.x - found.x, s.z - found.z) > 30)) spots.push(found);
  }
  // Nothing else may be built where a wedding can happen, but people may cross the square when it is empty.
  return spots;
}

export interface Walk { kind: Routes['walks'][number]['kind']; line: Point[]; length: number }
export interface WalkStart { walk: number; distance: number; x: number; z: number; weight: number }
/** `joins` maps a corner to every walk through it. */
export interface WalkNet { walks: Walk[]; starts: WalkStart[]; joins: Map<string, { walk: number; distance: number }[]> }

const CROWD = { bridge: 14, square: 4, street: 3, lane: 1.2, path: 0.5 };
export const corner = (p: Point) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

export function planWalks(routes: Routes, footing: Footing): WalkNet {
  const random = seeded(8642);
  const lines = [...routes.walks];
  for (const { ring } of routes.squares) {
    // Invisible paths between random spots, so people wander over the whole square.
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), spots: Point[] = [];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const wanted = Math.min(60, Math.round(((x1 - x0) * (z1 - z0)) / 90));
    for (let i = 0; i < wanted * 4 && spots.length < wanted; i++) {
      const x = Math.round(between(x0, x1, random) * 10) / 10, z = Math.round(between(z0, z1, random) * 10) / 10;
      if (insideRing(x, z, ring) && footing.open(x, z)) spots.push([x, z]);
    }
    spots.forEach((a, i) => {
      const near = spots.map((b, j) => ({ b, j, d: Math.hypot(a[0] - b[0], a[1] - b[1]) })).filter(({ j, d }) => j > i && d > 5 && d < 45).sort((p, q) => p.d - q.d).slice(0, 3);
      for (const { b } of near) {
        let clear = true;
        along([a, b], 1, (x, z) => { clear &&= footing.open(x, z); });
        if (clear) lines.push({ kind: 'square', line: [a, b] });
      }
    });
  }
  const net: WalkNet = { walks: [], starts: [], joins: new Map() };
  for (const { kind, line } of lines) {
    const walk = net.walks.length;
    let length = 0;
    line.forEach((p, i) => {
      if (i) length += Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]);
      const key = corner(p);
      if (!net.joins.has(key)) net.joins.set(key, []);
      net.joins.get(key)!.push({ walk, distance: length });
    });
    net.walks.push({ kind, line, length });
    along(line, 4, (x, z, distance) => { if (footing.open(x, z) && !isQuiet(routes.quiet, x, z)) net.starts.push({ walk, distance, x, z, weight: CROWD[kind] }); });
  }
  return net;
}

/** Position and heading at a distance along a walk. */
export function walkAt(walk: Walk, distance: number): Spot {
  let rest = Math.max(0, Math.min(walk.length, distance));
  for (let i = 1; i < walk.line.length; i++) {
    const [ax, az] = walk.line[i - 1], [bx, bz] = walk.line[i], length = Math.hypot(bx - ax, bz - az);
    if (rest <= length || i === walk.line.length - 1) {
      const t = length ? Math.min(1, rest / length) : 0;
      return { x: ax + (bx - ax) * t, y: 0, z: az + (bz - az) * t, yaw: Math.atan2(bx - ax, az - bz) };
    }
    rest -= length;
  }
  return { x: walk.line[0][0], y: 0, z: walk.line[0][1], yaw: 0 };
}
