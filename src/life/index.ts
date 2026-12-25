import * as THREE from 'three';
import { emit, type StreetSurprise, type FoodKind, type GameEvents, type TargetKind } from '../game/events.ts';
import type { GameContext, GameSystem } from '../systems.ts';
import { ahead, bend, choose, Launch, type Aim } from './aiming.ts';
import { fall, predict, type Body, type Contact, type Segment } from './ballistics.ts';
import { Bubbles } from './bubbles.ts';
import { Cars, type Car } from './cars.ts';
import { CityTrace } from './city-trace.ts';
import { CloseUp } from './close-up.ts';
import { findPenguins, LETTER_SECONDS, Pass, planLetter, Ride, roofAt, type Letter } from './errands.ts';
import { Flock } from './flock.ts';
import { Food, type FoodName } from './food.ts';
import { Footing } from './footing.ts';
import { isQuiet, planLayout, planWalks, type TableSpot } from './layout.ts';
import { LandingMark } from './landing-mark.ts';
import { say, type Voice } from './lines.ts';
import { loadModels, type Models } from './models.ts';
import { createPerson, People, setMood, type Person } from './people.ts';
import { loadCast, type Cast } from './person-model.ts';
import { loadRoutes, type Routes } from './routes.ts';
import { FEET, setMovingRoofs, type Flight } from '../pigeon/flight.ts';
import { Shower } from './shower.ts';
import { box, join, piece, tube } from './shapes.ts';
import { patchOn, Skin } from './skin.ts';
import { Splats } from './splats.ts';
import { Statues, type StatueZone } from './statues.ts';
import { planRoads, Traffic } from './traffic.ts';
import { Trams, type Tram, type TramCar } from './trams.ts';
import { Terraces, Wedding } from './venues.ts';

const FOOD_KIND: Record<FoodName, FoodKind> = { rohlík: 'roll', hranolky: 'chips', trdelník: 'trdelnik', croissant: 'croissant' };
const PAUSE = 0.22, SPLASH = 2.2, MAX_FALLING = 24;
/** Radius of the falling dropping. Twice the real thing, or nobody would see it. */
const DROP = 0.042;
/** Drops behind it: seconds late, metres aside, size. */
const TRAIL = [[0.018, 0.01, 0.5], [0.034, -0.025, 0.36], [0.055, 0.03, 0.42], [0.08, -0.01, 0.25], [0.115, 0.045, 0.2]] as const;

let mayDrop: () => boolean = () => true;
/** Lets the rules decide whether the pigeon has anything left. Asked once before each dropping. */
export function setDropGuard(guard: () => boolean): void { mayDrop = guard; }

let wanted = 0;
/** Drops one. src/input.ts decides which button asks for it. */
export function requestDrop(): void { wanted = Math.min(2, wanted + 1); }

let closeUps = true;
/** Turns the small picture of the target on or off, for menus and settings. */
export function setCloseUps(on: boolean): void { closeUps = on; }

let landingMark = true;
/** Turns the mark on the ground on or off, for settings and for the title screen. */
export function setLandingMark(on: boolean): void { landingMark = on; }

let current: Life | null = null;
/** Starts something unusual near the pigeon. Returns false when there is no room for it here. */
export function startSurprise(kind: StreetSurprise): boolean { return current?.surprise(kind) ?? false; }
/** 0 to 1: how much of a crowd the pigeon hears around it. */
export function crowdAround(): number { return current?.murmur() ?? 0; }
let letterOut = false;
/** Puts the letter for the Castle on Old Town Square, or takes it away. Off until a task asks for it. */
export function setLetter(on: boolean): void { letterOut = on; if (!on) current?.recallLetter(); }

/** The nearest person in a narrow fan ahead, at the place where they will be in 1.5 s. Null when nobody is there or nothing is loaded yet. */
export function targetAhead(x: number, z: number, yaw: number, reach: number): { x: number; z: number } | null { return current?.ahead(x, z, yaw, reach) ?? null; }

/** Would a dropping released right now hit somebody or something? */
export function onTarget(): boolean { return current?.locked ?? false; }

/** Seconds a light shows where a wedding has just stepped out. */
const LURE = 25;
interface Falling extends Body { filmed: boolean; age: number; /** Where it is heading. */ goal: Contact | null }

type Found =
  | { kind: 'person'; contact: Contact; person: Person }
  | { kind: 'car'; contact: Contact; car: Car }
  | { kind: 'tram'; contact: Contact; tram: Tram; car: TramCar }
  | { kind: 'statue'; contact: Contact; statue: StatueZone }
  | { kind: 'table'; contact: Contact; table: TableSpot }
  | { kind: 'arch'; contact: Contact }
  | { kind: 'city'; contact: Contact };

const fetchFiles = () => { const data = `${import.meta.env.BASE_URL}data/`; return Promise.all([loadRoutes(data), loadCast(data), loadModels(data)]); };
let files: ReturnType<typeof fetchFiles> | null = null;
/** Starts the downloads before there is a city to put people in. */
export function fetchLife(): void { files ??= fetchFiles(); files.catch(() => {}); }

export function createLife(context: GameContext): GameSystem {
  let life: Life | null = null;
  fetchLife();
  const ready = files!.then(([routes, cast, models]) => { life = current = new Life(context, routes, cast, models); }).catch((error) => console.error('The city stays empty', error));
  return { ready, update: (dt) => life?.update(dt) };
}

class Life {
  private readonly context: GameContext;
  private readonly quiet: Routes['quiet'];
  private readonly city: CityTrace;
  private readonly people: People; private readonly cars: Cars; private readonly trams: Trams; private readonly statues: Statues;
  private readonly terraces: Terraces; private readonly wedding: Wedding; private readonly food: Food; private readonly flocks: Flock;
  private readonly group = new THREE.Group(); private readonly skin: Skin; private readonly splats: Splats; private readonly bubbles: Bubbles; private readonly closeUp = new CloseUp();
  private readonly falling: Falling[] = [];
  private readonly blobs: THREE.InstancedMesh; private readonly mark = new LandingMark();
  private readonly launch = new Launch(); private aimed: Body | null = null; private held: object | null = null; private readonly counts = new Map<string, number>();
  private sincePause = PAUSE;
  private readonly penguins: Pass | null; private readonly penguinsAt: { x: number; y: number; z: number } | null; private readonly ride = new Ride<TramCar>(); private readonly letter: Letter | null;
  private readonly envelope = envelopeMesh(); private readonly goal = goalMesh(); private readonly lure = goalMesh(); private lureFor = 0; private readonly shower = new Shower();

  constructor(context: GameContext, routes: Routes, cast: Cast, models: Models) {
    this.context = context; this.quiet = routes.quiet;
    const { near } = context.city;
    this.skin = new Skin(context.scene, this.group, near ? (x, y, z) => near.hides(x, y, z) : undefined);
    this.splats = new Splats(this.skin);
    const { city, scene } = context, { heights } = city;
    const footing = new Footing(heights, city.map.water);
    this.city = new CityTrace(heights, (x, z) => footing.water(x, z));
    const roads = planRoads(routes, footing), layout = planLayout(city.map, routes, footing, roads), net = planWalks(routes, footing);

    this.people = new People(net, footing, cast);
    this.cars = new Cars(layout.cars, models, new Traffic(roads, footing));
    for (const car of layout.cars) if (car.owner) { this.people.add(createPerson('tourist', car.owner, { duty: 'sponge' })); }
    this.trams = new Trams(routes, footing);
    this.statues = new Statues(layout.statues, heights);
    this.terraces = new Terraces(layout.tables, this.people, footing, models);
    this.wedding = new Wedding(layout.weddings, this.people, footing);
    this.flocks = new Flock(net, footing, heights);
    this.flocks.onBurst = (at) => emit('flock', { x: at.x, y: at.y, z: at.z, count: at.count });
    this.penguinsAt = findPenguins(city, footing); this.penguins = this.penguinsAt && new Pass(this.penguinsAt);
    this.letter = planLetter(city, routes, footing);
    setMovingRoofs((x, z) => roofAt(this.roofs(), x, z));
    this.food = new Food(net, layout.tables, footing, models);

    this.blobs = new THREE.InstancedMesh(dropGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, envMapIntensity: 1.3 }), MAX_FALLING * (TRAIL.length + 1));
    this.blobs.frustumCulled = false; this.blobs.count = 0; this.blobs.castShadow = true;

    // Pictures of the scene taken by other parts leave these out.
    this.closeUp.mesh.userData.playerOnly = true;
    const { group } = this;
    group.name = 'life';
    this.bubbles = new Bubbles(group);
    group.add(this.people.group, this.cars.group, this.trams.group, this.terraces.group, this.wedding.group, this.food.group, this.flocks.group, this.envelope, this.goal, this.lure, this.shower.group, this.splats.group, this.blobs, this.mark.group, this.closeUp.mesh, this.closeUp.probe);
    scene.add(group);
    // Done once ahead of time, because the first look at the whole city is slow.
    this.skin.patch({ t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, water: false }, new THREE.Vector3(0, -1, 0), 1);
    if (import.meta.env.DEV) Object.assign(window, { holubLife: this });
  }

  update(dt: number) {
    const f = this.context.flight();
    this.people.focus = this.closeUp.showing ? this.closeUp.at : null;
    this.people.update(dt, f);
    this.trams.update(dt);
    this.errands(dt, f);
    this.cars.update(dt, f, this.inTheWay, (car) => { for (const stain of car.stains) this.splats.wipe(stain); emit('washed', { target: car.id, x: car.x, y: car.y, z: car.z }); });
    for (const car of this.cars.traffic.cars) if (car.honk) this.honk(car);
    this.flocks.update(dt, f);
    this.terraces.update(f.x, f.z);
    this.wedding.update(dt, f);
    this.food.update(dt, f, (bite) => {
      this.splats.burst({ t: 0, x: bite.x, y: bite.y, z: bite.z, nx: 0, ny: 1, nz: 0, water: false }, 10, [0xdba552, 0xf5c542, 0xfaf3e2], 0.6);
      emit('eat', { food: bite.food, kind: FOOD_KIND[bite.food], x: bite.x, y: bite.y, z: bite.z });
    });

    this.aim(this.launch.update(f, dt), dt);
    this.sincePause += dt;
    if (wanted > 0 && this.sincePause >= PAUSE) {
      wanted--;
      if (this.falling.length < MAX_FALLING && mayDrop()) {
        this.sincePause = 0;
        const body = this.aimed!;
        this.falling.push({ ...body, filmed: false, age: 0, goal: null });
        emit('drop', { x: body.x, y: body.y, z: body.z });
      }
    }
    this.advance(dt);
    this.splats.update(dt);
    this.bubbles.update(dt);
    this.closeUp.enabled = closeUps;
    const marked = this.mark.group.visible;
    this.mark.group.visible = false; // the ring belongs to the player's view only
    this.closeUp.camera.updateMatrixWorld();
    this.bubbles.face(this.closeUp.camera, 0.36);
    this.closeUp.update(dt, this.context.scene);
    if (this.closeUp.main) this.bubbles.face(this.closeUp.main, 0.2);
    this.mark.group.visible = marked;
  }

  private *roofs(): Generator<TramCar> { for (const tram of this.trams.trams) yield* tram.cars; }

  /** Penguins, tram rides, the letter, tour groups and the weather. */
  private errands(dt: number, f: Flight) {
    if (this.penguins?.update(f)) emit('pass', { who: 'penguins', ...this.penguinsAt! });
    const { ride, letter } = this, before = ride.on, change = ride.update(f, this.roofs(), FEET, dt);
    if (change) { const car = (ride.on ?? before)!, tram = this.trams.trams.find((t) => t.cars.includes(car))!; emit('ride', { line: tram.track.line, target: tram.id, seconds: Math.floor(ride.seconds), over: change === 'end' }); }
    if (letter && (letterOut || letter.carried)) {
      const news = letter.update(f, dt);
      if (news) emit('letter', { state: news, seconds: Math.min(LETTER_SECONDS, news === 'taken' ? 0 : letter.last), x: f.x, y: f.y, z: f.z });
    }
    const shown = letter !== null && (letter.carried || (letterOut && letter.waiting));
    this.envelope.visible = shown; this.goal.visible = shown;
    if (shown) {
      // On the paving it lies with one corner up; on the way it hangs under the feet.
      if (letter!.carried) { this.envelope.position.set(f.x, f.y - 0.3, f.z); this.envelope.rotation.set(0.5, -f.yaw, 0); this.envelope.scale.setScalar(1); }
      else { this.envelope.position.set(letter!.from.x, letter!.from.y + 0.12, letter!.from.z); this.envelope.rotation.set(-1.2, 0.6, 0); this.envelope.scale.setScalar(2.4); }
      // First the light shows where the letter lies, then where it should go. The ring is as wide as the place counts.
      const { x, y, z } = letter!.carried ? letter!.to : letter!.from;
      this.goal.position.set(x, y + 0.1, z); this.goal.children[0].scale.setScalar(letter!.carried ? 1 : 0.12);
    }
    this.people.openUmbrellas(dt, (party) => { emit('umbrellas', { group: party.id, hits: party.hits }); if (party.leader) this.speakPerson('guide', party.leader); });
    this.shower.update(dt);
    this.lureFor -= dt; this.lure.visible = this.lureFor > 0;
  }

  surprise(kind: StreetSurprise): boolean {
    const f = this.context.flight();
    let at: { x: number; y: number; z: number } | null = null;
    if (kind === 'wedding') { at = this.wedding.bring(f, (s) => this.room(s)); if (at) { this.lureFor = LURE; this.lure.position.set(at.x, at.y + 0.1, at.z); this.lure.children[0].scale.setScalar(0.35); } }
    else if (kind === 'tour') at = this.people.bringTour(f);
    else if (!this.shower.raining) { this.shower.start(24, this.people.spots(46, f)); this.people.rain(22); at = f; }
    if (at) emit('surprise', { kind, x: at.x, y: at.y, z: at.z });
    return at !== null;
  }
  recallLetter() { this.letter?.drop(); }

  /** How far one can see from a spot on average, 60 metres at most. In a dark courtyard nobody finds the wedding. */
  private room({ x, y, z }: { x: number; y: number; z: number }): number {
    const { heights } = this.context.city; let sum = 0;
    for (let k = 0; k < 16; k++) { let d = 2; while (d < 60 && heights.surface(x + Math.cos(k * 0.3927) * d, z + Math.sin(k * 0.3927) * d) < y + 6) d += 3; sum += d; }
    return sum / 16;
  }

  /** Everybody within 40 metres counts, the closer the more. */
  murmur(): number {
    const f = this.context.flight(); let sum = 0;
    for (const p of this.people.near) if (!p.hidden) sum += Math.max(0, 1 - Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z) / 40);
    return Math.min(1, sum / 12);
  }

  ahead(x: number, z: number, yaw: number, reach: number) { return ahead(x, z, yaw, reach, this.people.soon(1.5)); }

  /** What a driver sees on the road ahead. */
  private readonly inTheWay = (x: number, z: number, radius: number): 'person' | 'tram' | null => {
    if (this.people.standsAt(x, z, radius)) return 'person';
    for (const tram of this.trams.trams) for (const c of tram.cars) {
      const dx = x - c.x, dz = z - c.z;
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
      const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
      if (Math.abs(dx * cos + dz * sin) < 1.3 + radius && Math.abs(dx * sin - dz * cos) < 7 + radius) return 'tram';
    }
    return null;
  };

  /** A driver loses patience, and whoever stands there hurries away. */
  private honk(car: { x: number; y: number; z: number; yaw: number }) {
    if (Math.hypot(car.x - this.context.flight().x, car.z - this.context.flight().z) < 90) this.speak('driver', () => ({ x: car.x, y: car.y + 1.8, z: car.z }));
    this.people.clear(car.x + Math.sin(car.yaw) * 5, car.z - Math.cos(car.yaw) * 5, 4);
  }

  /** First thing on a short stretch of the way down. */
  private find(s: Segment): Found | null {
    // Nothing to hit stands this high above the roofs and streets, so most of a long fall costs almost nothing.
    if (Math.min(s.y0, s.y1) - this.context.city.heights.surface(s.x1, s.z1) > 14) return null;
    let first: Found | null = null;
    const offer = (found: Found | null) => { if (found && (!first || found.contact.t < first.contact.t)) first = found; };
    const solid = this.city.trace(s), person = this.people.trace(s), car = this.cars.trace(s), tram = this.trams.trace(s), statue = this.statues.trace(s), table = this.terraces.trace(s), arch = this.wedding.trace(s);
    // Targets go first, so a tie with the pavement counts as a hit.
    offer(person && { kind: 'person', ...person }); offer(car && { kind: 'car', ...car }); offer(tram && { kind: 'tram', ...tram });
    offer(statue && { kind: 'statue', ...statue }); offer(table && { kind: 'table', ...table }); offer(arch && { kind: 'arch', contact: arch });
    offer(solid && { kind: 'city', contact: solid });
    return first;
  }

  get locked() { return this.held !== null; }

  /**
   * Works out where a dropping released right now would land and shows it. When it would only just miss something,
   * its flight is bent a little, and the mark sits on that target: golden means it will hit.
   */
  private aim(body: Body, dt: number) {
    const from = this.context.flight(), best = from.perched ? null : choose(body, this.targets(body), this.held);
    let shot = body, landing = null, locked = false;
    if (best) {
      const bent = bend(body, best), end = predict(bent, (s) => this.find(s)?.contact ?? null);
      // Something may stand in the way, such as a roof or a tree.
      if (end && Math.hypot(end.contact.x - bent.x - bent.vx * best.seconds, end.contact.z - bent.z - bent.vz * best.seconds) < 2.2 && Math.abs(end.contact.y - best.aim.y) < 3) { shot = bent; landing = end; locked = true; }
    }
    landing ??= predict(body, (s) => this.find(s)?.contact ?? null);
    this.aimed = shot;
    this.held = locked && best ? best.aim.what : null;
    if (!landing || from.perched || !landingMark) { this.mark.hide(); return; }
    const foot = locked ? best?.aim.foot : undefined;
    this.mark.show(foot === undefined ? landing.contact : { x: landing.contact.x, y: foot, z: landing.contact.z }, landing.contact, locked, from, dt);
  }

  /** Everything near the landing spot that can be hit. */
  private *targets(b: Body): Generator<Aim<object>> {
    const x = b.x + b.vx * 1.6, z = b.z + b.vz * 1.6, reach = 14 + Math.hypot(b.vx, b.vz) * 1.6, close = (p: { x: number; z: number }) => Math.abs(p.x - x) < reach && Math.abs(p.z - z) < reach;
    for (const p of this.people.near) if (close(p)) {
      const speed = this.people.pace(p);
      yield { x: p.x, y: p.y + (p.seated ? 1.1 : 1.45), z: p.z, vx: Math.sin(p.home) * speed, vz: -Math.cos(p.home) * speed, reach: 1.7, foot: p.y, what: p };
    }
    for (const s of this.statues.zones) if (close(s)) yield { x: s.x, y: Math.max(s.bottom + 1, s.top - 0.8), z: s.z, vx: 0, vz: 0, reach: 2.4, what: s };
    for (const c of this.cars.near()) if (close(c)) yield { x: c.x, y: c.y + 1, z: c.z, vx: Math.sin(c.yaw) * c.speed, vz: -Math.cos(c.yaw) * c.speed, reach: 2.3, what: c };
    for (const t of this.trams.trams) for (const c of t.cars) if (close(c)) {
      // The nearest point along the roof, not always the middle.
      const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw), along = Math.max(-5.5, Math.min(5.5, (x - c.x) * sin - (z - c.z) * cos));
      yield { x: c.x + sin * along, y: c.y + 2.9, z: c.z - cos * along, vx: sin * t.speed, vz: -cos * t.speed, reach: 2.4, what: c };
    }
    for (const t of this.terraces.near()) if (close(t)) yield { x: t.x, y: t.y + 2.3, z: t.z, vx: 0, vz: 0, reach: 1.9, what: t };
  }

  private advance(dt: number) {
    let count = 0;
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const body = this.falling[i];
      body.age += dt;
      let found: Found | null = null;
      // Small steps keep the curve true and catch thin things.
      for (let rest = dt; rest > 1e-6 && !found; rest -= 1 / 60) found = this.find(fall(body, Math.min(rest, 1 / 60)));
      if (found || body.y < -50) {
        this.falling.splice(i, 1);
        if (found) this.land(found, new THREE.Vector3(body.vx, body.vy, body.vz));
        continue;
      }
      if (!body.filmed) this.film(body);
      // The faster it falls, the longer and thinner it gets; it never stops wobbling.
      const speed = Math.hypot(body.vx, body.vy, body.vz), wobble = Math.sin(body.y * 2.3) * 0.12, long = 1.1 + Math.min(1.9, speed * 0.075) + wobble, thin = 1 / Math.sqrt(long);
      blobTurn.setFromUnitVectors(UP, blobSpeed.set(body.vx, body.vy, body.vz).normalize());
      this.blobs.setMatrixAt(count++, blobMatrix.compose(blobAt.set(body.x, body.y, body.z), blobTurn, blobSize.set(DROP * thin, DROP * long, DROP * thin)));
      // Smaller drops torn off behind it, on the path it just flew.
      for (const [late, aside, size] of TRAIL) {
        const t = Math.min(late, body.age), sway = aside * Math.min(1, body.age * 2);
        blobAt.set(body.x - body.vx * t + sway, body.y - body.vy * t - 4.9 * t * t, body.z - body.vz * t - sway * 0.7);
        this.blobs.setMatrixAt(count++, blobMatrix.compose(blobAt, blobTurn, blobSize.set(DROP * size, DROP * size * (1 + speed * 0.05), DROP * size)));
      }
    }
    this.blobs.count = count;
    this.blobs.instanceMatrix.needsUpdate = true;
  }

  /** Opens the close-up shortly before something interesting happens. */
  private film(body: Falling) {
    body.goal ??= predict(body, (s) => this.find(s)?.contact ?? null)?.contact ?? null;
    if (body.goal) this.closeUp.prepare(body.goal, Math.atan2(body.vx, -body.vz), this.city.trace, this.context.scene);
    let target: Found | null = null;
    const landing = predict(body, (s) => (target = this.find(s))?.contact ?? null, 1 / 30, 0.7);
    const found = target as Found | null;
    if (!landing || !found) return;
    body.filmed = true;
    const c = landing.contact, near = found.kind === 'city' ? this.people.closest(c.x, c.y, c.z, SPLASH) : null;
    if ((found.kind === 'city' && !near) || isQuiet(this.quiet, c.x, c.z)) return;
    const subject = near ?? found, seconds = landing.seconds + 4.2, heading = Math.atan2(body.vx, -body.vz);
    if ('kind' in subject && subject.kind === 'tram') {
      // The driver's end, seen from the front.
      const { tram } = subject, front = () => { const car = tram.cars[0]; return { x: car.x + Math.sin(car.yaw) * 6, y: car.y + 0.6, z: car.z - Math.cos(car.yaw) * 6 }; };
      this.closeUp.film(front, seconds, tram.cars[0].yaw, this.city.trace, 9, true);
    } else this.closeUp.film(() => ('kind' in subject ? subjectOf(subject) : subject), seconds, heading, this.city.trace, found.kind === 'statue' ? 7.5 : found.kind === 'car' ? 6.5 : 5);
  }

  private land(found: Found, path: THREE.Vector3) {
    const c = found.contact, at = { x: c.x, y: c.y, z: c.z };
    emit('splat', at);
    this.flocks.scare(at.x, at.y, at.z, 7);
    if (c.water) { this.splats.burst(c, 14, [0xbfd3da, 0xffffff]); return; }
    // Nothing funny happens at memorials to victims.
    if (isQuiet(this.quiet, c.x, c.z)) return;
    this.splats.burst(c, 16);

    // A dropping that lands at someone's feet still gets them.
    const person = found.kind === 'person' ? found.person : found.kind === 'city' && c.ny > 0.5 ? this.people.closest(c.x, c.y, c.z, SPLASH) : null;
    if (person) { this.hitPerson(person, at); if (found.kind === 'city') this.splats.lay(c, path, 0.7); return; }
    switch (found.kind) {
      case 'car': {
        const { car } = found, owner = car.owner ? this.people.closest(car.owner.x, car.y, car.owner.z, 1) : null;
        if (car.moving) this.splats.ride(c, 0.55, car);
        else { this.splats.lay(c, path, 0.6, patchOn(this.cars.geometry(car), this.cars.matrix(car), c, path, 0.6)); car.stains.push(this.splats.last); }
        this.cars.startAlarm(car);
        this.speak('car', () => ({ x: car.x, y: car.y + 1.7, z: car.z }));
        const times = this.count('car', car.id);
        if (owner) { setMood(owner, 'startled', 0.8, times > 1 ? ['despair', 'angry'] : ['angry']); setTimeout(() => this.speakPerson(times > 1 ? 'ownerAgain' : 'owner', owner), 900); car.washIn = 19; }
        this.witness(at, 14, 0.4, owner);
        const rewashed = car.rewashed;
        car.rewashed = false;
        return this.hit('car', car.washed ? 'čerstvě umyté auto' : null, at, { target: car.id, times, washed: car.washed, rewashed });
      }
      case 'tram': {
        const { tram } = found;
        this.splats.ride(c, 0.8, found.car);
        tram.flash = 4; tram.stopFor = Math.max(tram.stopFor, 4);
        this.speak('tram', () => { const car = tram.cars[0]; return { x: car.x + Math.sin(car.yaw) * 6, y: car.y + 3.3, z: car.z - Math.cos(car.yaw) * 6 }; });
        this.witness(at, 18, 0.5, null);
        return this.hit('tram', `tramvaj ${tram.track.line}`, at, { line: tram.track.line, target: tram.id, times: this.count('tram', tram.id) });
      }
      case 'statue': {
        // On the photographed stone itself, where there is any.
        const patch = this.skin.patch(c, path, 0.7), { statue } = found, id = this.statues.zones.indexOf(statue);
        if (patch) this.splats.lay(c, path, 0.7, patch);
        this.speak(/tučňá/i.test(statue.name ?? '') ? 'penguins' : 'statue', () => ({ x: statue.x, y: statue.top + 0.2, z: statue.z }));
        this.witness(at, 20, 0.75, null);
        return this.hit('statue', statue.name, at, { target: id, times: this.count('statue', id), bridge: statue.bridge });
      }
      case 'table': {
        const { table } = found;
        this.splats.ride(c, 0.6, { ...table });
        const guests = this.people.near.filter((p) => p.role === 'terrace' && Math.hypot(p.x - table.x, p.z - table.z) < 1.6);
        for (const guest of guests) setMood(guest, 'startled', 0.8, 'angry');
        if (guests[0]) this.speakPerson('terrace', guests[0]); else this.speak('terrace', () => ({ x: table.x, y: table.y + 2.9, z: table.z }));
        this.witness(at, 12, 0.4, guests[0] ?? null);
        return this.hit('terrace', null, at, { site: table.site, target: table.site, times: this.count('terrace', table.site) });
      }
      case 'arch': this.lureFor = 0; this.wedding.celebrate(null); this.confetti(c); this.speak('wedding', () => ({ x: at.x, y: at.y + 0.5, z: at.z })); return this.hit('wedding', null, at);
      case 'city': {
        this.splats.lay(c, path, 0.7 + Math.random() * 0.35);
        const witnesses = this.witness({ x: c.x, y: c.y, z: c.z }, 7, 0.2, null);
        if (witnesses[0] && Math.random() < 0.6) this.speakPerson('miss', witnesses[0]);
      }
    }
  }

  private hitPerson(person: Person, at: { x: number; y: number; z: number }) {
    const unseen = person.mood === 'calm', style = person.motion, suspect = this.people.hit(person);
    this.speakPerson(style === 'snack' ? 'snack' : person.role, person);
    // The rest of the little scene: an accusation and its denial, a picture of the sleeve, or a word from the guide.
    if (suspect) { setTimeout(() => { if (person.mood === 'blame') this.speakPerson('blame', person); }, 5600); setTimeout(() => { if (suspect.mood === 'shrug') this.speakPerson('accused', suspect); }, 6900); }
    else if (person.then.includes('sleeve')) setTimeout(() => { if (person.mood === 'sleeve') this.speakPerson('sleeve', person); }, 6000);
    const { party } = person;
    if (party?.guided && party.leader && party.leader !== person) { const guide = party.leader; setTimeout(() => this.speakPerson('guide', guide), 2600); }
    if (person.role === 'wedding') { this.lureFor = 0; this.wedding.celebrate(person); this.confetti({ t: 0, ...at, nx: 0, ny: 1, nz: 0, water: false }); }
    this.witness(at, 11, 0.35, person, suspect);
    const site = person.site ?? undefined;
    this.hit(person.role, null, at, person.role === 'terrace' ? { site, target: site, person: person.id, times: site === undefined ? person.hits : this.count('terrace', site) } : { target: person.id, person: person.id, times: person.hits, unseen, group: party?.guided ? party.id : undefined, groupHits: party?.guided ? party.hits : undefined });
  }

  /** How often the same thing was hit, this time included. */
  private count(kind: string, id: number): number { const key = `${kind} ${id}`, n = (this.counts.get(key) ?? 0) + 1; this.counts.set(key, n); return n; }
  private hit(kind: TargetKind, name: string | null, at: { x: number; y: number; z: number }, more: Partial<GameEvents['hit']> = {}) { emit('hit', { kind, name, ...at, ...more }); }
  private confetti(c: Contact) { this.splats.burst(c, 70, [0xe86a86, 0xf0c24b, 0x74b3b0, 0xffffff, 0x8a5fa0], 1.7); }

  /** People nearby react, and sometimes one of them has something to say. */
  private witness(at: { x: number; y: number; z: number }, reach: number, delight: number, except: Person | null, busy: Person | null = null): Person[] {
    const seen = this.people.alarm(at.x, at.y, at.z, reach, delight, except).filter((p) => p !== busy);
    if (seen.length && Math.random() < 0.55) { const speaker = seen[Math.floor(Math.random() * seen.length)]; setTimeout(() => this.speakPerson('witness', speaker), 1300); }
    return seen;
  }

  private speak(voice: Voice, at: () => { x: number; y: number; z: number }) { this.bubbles.show(say(voice), at); }
  private speakPerson(voice: Voice, p: Person) { this.speak(voice, () => ({ x: p.x, y: p.y + (p.seated ? 1.65 : 2.05) * p.scale, z: p.z })); }
}

const UP = new THREE.Vector3(0, 1, 0);
const blobTurn = new THREE.Quaternion(), blobSpeed = new THREE.Vector3(), blobAt = new THREE.Vector3(), blobSize = new THREE.Vector3(), blobMatrix = new THREE.Matrix4();

function subjectOf(found: Found): { x: number; y: number; z: number } {
  switch (found.kind) {
    case 'person': return found.person;
    case 'car': return found.car;
    case 'tram': return found.car;
    case 'statue': { const s = found.statue; return { x: s.x, y: s.y + 1.4, z: s.z }; }
    case 'table': return found.table;
    default: return found.contact;
  }
}

/** A wet drop, round in front with a thin tail, darker in the middle. The front points to +y. */
function dropGeometry(): THREE.BufferGeometry {
  const profile = [[0, 1], [0.38, 0.93], [0.72, 0.68], [0.95, 0.28], [1, -0.05], [0.84, -0.5], [0.52, -1], [0.24, -1.5], [0.08, -1.9], [0, -2.1]].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(profile.reverse(), 10), p = g.attributes.position, colors: number[] = [], color = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const mud = Math.max(0, 1 - Math.abs(p.getY(i) + 0.75) * 1.4) * (0.5 + 0.5 * Math.sin(p.getX(i) * 5 + 1)); color.set(0xeeebdd).lerp(new THREE.Color(0x5b5e42), mud * 0.8).toArray(colors, i * 3); }
  return g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}

/** A cream envelope with its flap and a red seal, a little larger than life. */
function envelopeMesh(): THREE.Mesh {
  const flap = new THREE.Shape([new THREE.Vector2(-0.14, 0.09), new THREE.Vector2(0.14, 0.09), new THREE.Vector2(0, -0.01)]);
  const mesh = new THREE.Mesh(join([piece(box(0.28, 0.18, 0.012), 0xe9dfc6), piece(new THREE.ShapeGeometry(flap).translate(0, 0, 0.008), 0xcbbd9b), piece(tube(0.02, 0.02, 0.008, 0, 0, 0, 12).rotateX(Math.PI / 2).translate(0, 0.005, 0.012), 0x8d1d1c)]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  mesh.castShadow = true; mesh.visible = false; mesh.name = 'letter';
  return mesh;
}

/** Where the letter lies or should go: a ring on the ground and a faint pillar of light that can be seen across the river. */
function goalMesh(): THREE.Group {
  const group = new THREE.Group();
  const ring = new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, opacity: 0.6, depthWrite: false, fog: false });
  // Brightest in the middle, so it has no edges, and faint for a pigeon right next to it. Far away it grows wider, or nobody would find it across the river.
  const pillar = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `varying float vUp, vFacing, vNear;
      void main() {
        float far = length((modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz), wide = max(1.0, far / 130.0);
        vUp = uv.y; vec4 p = modelViewMatrix * vec4(position * vec3(wide, 1.0, wide), 1.0);
        vec3 n = normalize(normalMatrix * normal); vFacing = dot(normalize(n - viewMatrix[1].xyz * dot(n, viewMatrix[1].xyz)), normalize(vec3(-p.xyz) - viewMatrix[1].xyz * dot(-p.xyz, viewMatrix[1].xyz)));
        vNear = smoothstep(30.0, 260.0, length(p.xyz)); gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `varying float vUp, vFacing, vNear;
      void main() {
        // Far away it stands against the bright evening sky, so it has to be brighter than that.
        float core = max(vFacing, 0.0), up = max(1.0 - vUp, 0.0);
        gl_FragColor = vec4(mix(vec3(1.0, 0.5, 0.12), vec3(1.0, 0.93, 0.7), pow(core, 4.0)) * mix(1.0, 4.0, vNear), pow(core, 2.0) * pow(up, 0.7) * mix(0.2, 1.0, vNear));
        #include <colorspace_fragment>
      }`,
  });
  group.add(new THREE.Mesh(new THREE.RingGeometry(23.2, 24, 72).rotateX(-Math.PI / 2), ring), new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 130, 24, 1, true).translate(0, 65, 0), pillar));
  group.visible = false; group.userData.playerOnly = true;
  return group;
}
