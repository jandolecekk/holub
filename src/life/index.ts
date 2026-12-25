import * as THREE from 'three';
import { emit, type TargetKind } from '../game/events.ts';
import type { GameContext, GameSystem } from '../systems.ts';
import { fall, predict, release, type Body, type Contact, type Segment } from './ballistics.ts';
import { Bubbles } from './bubbles.ts';
import { Cars, type Car } from './cars.ts';
import { CityTrace } from './city-trace.ts';
import { CloseUp } from './close-up.ts';
import { Food } from './food.ts';
import { Footing } from './footing.ts';
import { isQuiet, planLayout, planWalks, type TableSpot } from './layout.ts';
import { say, type Voice } from './lines.ts';
import { loadModels, type Models } from './models.ts';
import { createPerson, People, setMood, type Person } from './people.ts';
import { loadCast, type Cast } from './person-model.ts';
import { loadRoutes, type Routes } from './routes.ts';

import { patchOn, Skin } from './skin.ts';
import { Splats } from './splats.ts';
import { Statues, type StatueZone } from './statues.ts';
import { Trams, type Tram, type TramCar } from './trams.ts';
import { Terraces, Wedding } from './venues.ts';

const PAUSE = 0.22, SPLASH = 1.9, MAX_FALLING = 24;
/** Radius of the falling dropping. Twice the real thing, or nobody would see it. */
const DROP = 0.042;
/** Drops behind it: seconds late, metres aside, size. */
const TRAIL = [[0.018, 0.01, 0.5], [0.034, -0.025, 0.36], [0.055, 0.03, 0.42], [0.08, -0.01, 0.25], [0.115, 0.045, 0.2]] as const;

let mayDrop: () => boolean = () => true;
/** Lets the rules decide whether the pigeon has anything left. Asked once before each dropping. */
export function setDropGuard(guard: () => boolean): void { mayDrop = guard; }

let wanted = 0;
/** Drops one, exactly like pressing E. For gamepad and touch input. */
export function requestDrop(): void { wanted = Math.min(2, wanted + 1); }

let closeUps = true;
/** Turns the small picture of the target on or off, for menus and settings. */
export function setCloseUps(on: boolean): void { closeUps = on; }

interface Falling extends Body { filmed: boolean; age: number; /** Where it is heading. */ goal: Contact | null }

type Found =
  | { kind: 'person'; contact: Contact; person: Person }
  | { kind: 'car'; contact: Contact; car: Car }
  | { kind: 'tram'; contact: Contact; tram: Tram; car: TramCar }
  | { kind: 'statue'; contact: Contact; statue: StatueZone }
  | { kind: 'table'; contact: Contact; table: TableSpot }
  | { kind: 'arch'; contact: Contact }
  | { kind: 'city'; contact: Contact };

export function createLife(context: GameContext): GameSystem {
  addEventListener('keydown', (event) => { if (event.code === 'KeyE' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) requestDrop(); });
  // Only clicks on the picture itself count, so menu buttons stay free.
  addEventListener('pointerdown', (event) => { if (event.button === 0 && event.pointerType === 'mouse' && event.target instanceof HTMLCanvasElement) requestDrop(); });

  let life: Life | null = null;
  const data = `${import.meta.env.BASE_URL}data/`;
  const ready = Promise.all([loadRoutes(data), loadCast(data), loadModels(data)]).then(([routes, cast, models]) => { life = new Life(context, routes, cast, models); }).catch((error) => console.error('The city stays empty', error));
  return { ready, update: (dt) => life?.update(dt) };
}

class Life {
  private readonly context: GameContext;
  private readonly quiet: Routes['quiet'];
  private readonly city: CityTrace;
  private readonly people: People; private readonly cars: Cars; private readonly trams: Trams; private readonly statues: Statues;
  private readonly terraces: Terraces; private readonly wedding: Wedding; private readonly food: Food;
  private readonly group = new THREE.Group(); private readonly skin: Skin; private readonly splats: Splats; private readonly bubbles: Bubbles; private readonly closeUp = new CloseUp();
  private readonly falling: Falling[] = [];
  private readonly blobs: THREE.InstancedMesh; private readonly marker: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private sincePause = PAUSE;

  constructor(context: GameContext, routes: Routes, cast: Cast, models: Models) {
    this.context = context; this.quiet = routes.quiet;
    this.skin = new Skin(context.scene, this.group);
    this.splats = new Splats(this.skin);
    const { city, scene } = context, { heights } = city;
    const footing = new Footing(heights, city.map.water);
    this.city = new CityTrace(heights, (x, z) => footing.water(x, z));
    const layout = planLayout(city.map, routes, footing), net = planWalks(routes, footing);

    this.people = new People(net, footing, cast);
    this.cars = new Cars(layout.cars, models);
    for (const car of layout.cars) if (car.owner) { this.people.add(createPerson('tourist', car.owner, { carries: 'sponge' })); }
    this.trams = new Trams(routes, footing);
    this.statues = new Statues(layout.statues, heights);
    this.terraces = new Terraces(layout.tables, this.people, footing, models);
    this.wedding = new Wedding(layout.weddings, this.people, footing);
    this.food = new Food(net, layout.tables, footing, models);

    this.blobs = new THREE.InstancedMesh(dropGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, envMapIntensity: 1.3 }), MAX_FALLING * (TRAIL.length + 1));
    this.blobs.frustumCulled = false; this.blobs.count = 0; this.blobs.castShadow = true;
    this.marker = new THREE.Mesh(markerGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.7, depthTest: false, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }));
    this.marker.renderOrder = 6; this.marker.visible = false;

    // Pictures of the scene taken by other parts leave these out.
    this.marker.userData.playerOnly = this.closeUp.mesh.userData.playerOnly = true;
    const { group } = this;
    group.name = 'life';
    this.bubbles = new Bubbles(group);
    group.add(this.people.group, this.cars.group, this.trams.group, this.terraces.group, this.wedding.group, this.food.group, this.splats.group, this.blobs, this.marker, this.closeUp.mesh, this.closeUp.probe);
    scene.add(group);
    // Done once ahead of time, because the first look at the whole city is slow.
    this.skin.patch({ t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, water: false }, new THREE.Vector3(0, -1, 0), 1);
    if (import.meta.env.DEV) Object.assign(window, { holubLife: this });
  }

  update(dt: number) {
    const f = this.context.flight();
    this.people.focus = this.closeUp.showing ? this.closeUp.at : null;
    this.people.update(dt, f);
    this.cars.update(dt, f.x, f.z);
    this.trams.update(dt);
    this.terraces.update(f.x, f.z);
    this.wedding.update(dt, f);
    this.food.update(dt, f, (bite) => {
      this.splats.burst({ t: 0, x: bite.x, y: bite.y, z: bite.z, nx: 0, ny: 1, nz: 0, water: false }, 10, [0xdba552, 0xf5c542, 0xfaf3e2], 0.6);
      emit('eat', { food: bite.food });
    });

    this.sincePause += dt;
    if (wanted > 0 && this.sincePause >= PAUSE) {
      wanted--;
      if (this.falling.length < MAX_FALLING && mayDrop()) {
        this.sincePause = 0;
        const body = release(f);
        this.falling.push({ ...body, filmed: false, age: 0, goal: null });
        emit('drop', { x: body.x, y: body.y, z: body.z });
      }
    }
    this.aim(release(f));
    this.advance(dt);
    this.splats.update(dt);
    this.bubbles.update(dt);
    this.closeUp.enabled = closeUps;
    const marker = this.marker.visible;
    this.marker.visible = false; // the ring belongs to the player's view only
    this.bubbles.face(this.closeUp.camera.position, 0.36);
    this.closeUp.update(dt, this.context.scene);
    this.bubbles.face(f);
    this.marker.visible = marker;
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

  /** The ring shows where a dropping released right now would land. */
  private aim(body: Body) {
    let target: Found | null = null;
    const landing = predict(body, (s) => (target = this.find(s))?.contact ?? null);
    this.marker.visible = landing !== null && !this.context.flight().perched;
    if (!landing) return;
    const { contact: c } = landing, distance = Math.hypot(c.x - body.x, c.y - body.y, c.z - body.z);
    this.marker.position.set(c.x + c.nx * 0.08, c.y + c.ny * 0.08, c.z + c.nz * 0.08);
    this.marker.quaternion.setFromUnitVectors(UP, new THREE.Vector3(c.nx, c.ny, c.nz));
    this.marker.scale.setScalar(Math.min(1.6, Math.max(0.3, distance * 0.022)));
    const found = target as Found | null;
    // For people it counts where they will be when it lands, so a yellow ring means a hit.
    const onTarget = found && (found.kind === 'city' || found.kind === 'person' ? this.people.closest(c.x, c.y, c.z, SPLASH, landing.seconds) : true);
    this.marker.material.color.set(onTarget ? 0xffc21a : 0xffffff);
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
    if (c.water) { this.splats.burst(c, 14, [0xbfd3da, 0xffffff]); return; }
    // Nothing funny happens at memorials to victims.
    if (isQuiet(this.quiet, c.x, c.z)) return;
    this.splats.burst(c, 16);

    // A dropping that lands at someone's feet still gets them.
    const person = found.kind === 'person' ? found.person : found.kind === 'city' && c.ny > 0.5 ? this.people.closest(c.x, c.y, c.z, SPLASH) : null;
    if (person) { this.hitPerson(person, at); if (found.kind === 'city') this.splats.lay(c, path, 0.7); return; }
    switch (found.kind) {
      case 'car': {
        this.splats.lay(c, path, 0.6, patchOn(this.cars.geometry, this.cars.matrix(found.car), c, path, 0.6));
        this.cars.startAlarm(found.car);
        this.speak('car', () => ({ x: found.car.x, y: found.car.y + 1.7, z: found.car.z }));
        const owner = found.car.owner && this.people.closest(found.car.owner.x, found.car.y, found.car.owner.z, 1);
        if (owner) { setMood(owner, 'startled', 0.8, 'angry'); setTimeout(() => this.speakPerson('owner', owner), 900); }
        this.witness(at, 14, 0.4, owner);
        return this.hit('car', found.car.washed ? 'čerstvě umyté auto' : null, at);
      }
      case 'tram': {
        this.splats.ride(c, 0.8, found.car);
        found.tram.flash = 4; found.tram.stopFor = Math.max(found.tram.stopFor, 4);
        this.speak('tram', () => { const car = found.tram.cars[0]; return { x: car.x + Math.sin(car.yaw) * 6, y: car.y + 3.3, z: car.z - Math.cos(car.yaw) * 6 }; });
        this.witness(at, 18, 0.5, null);
        return this.hit('tram', `tramvaj ${found.tram.track.line}`, at);
      }
      case 'statue': {
        // On the photographed stone itself, where there is any.
        const patch = this.skin.patch(c, path, 0.7), { statue } = found;
        if (patch) this.splats.lay(c, path, 0.7, patch);
        this.speak(/tučňá/i.test(statue.name ?? '') ? 'penguins' : 'statue', () => ({ x: statue.x, y: statue.top + 0.2, z: statue.z }));
        this.witness(at, 20, 0.75, null);
        return this.hit('statue', found.statue.name, at);
      }
      case 'table': {
        this.splats.ride(c, 0.6, { ...found.table });
        const guests = this.people.near.filter((p) => p.role === 'terrace' && Math.hypot(p.x - found.table.x, p.z - found.table.z) < 1.6);
        for (const guest of guests) setMood(guest, 'startled', 0.8, 'angry');
        if (guests[0]) this.speakPerson('terrace', guests[0]); else this.speak('terrace', () => ({ x: found.table.x, y: found.table.y + 2.9, z: found.table.z }));
        this.witness(at, 12, 0.4, guests[0] ?? null);
        return this.hit('terrace', null, at);
      }
      case 'arch': this.wedding.celebrate(null); this.confetti(c); this.speak('wedding', () => ({ x: at.x, y: at.y + 0.5, z: at.z })); return this.hit('wedding', null, at);
      case 'city': {
        this.splats.lay(c, path, 0.7 + Math.random() * 0.35);
        const witnesses = this.witness({ x: c.x, y: c.y, z: c.z }, 7, 0.2, null);
        if (witnesses[0] && Math.random() < 0.6) this.speakPerson('miss', witnesses[0]);
      }
    }
  }

  private hitPerson(person: Person, at: { x: number; y: number; z: number }) {
    this.people.hit(person);
    this.speakPerson(person.role, person);
    if (person.role === 'wedding') { this.wedding.celebrate(person); this.confetti({ t: 0, ...at, nx: 0, ny: 1, nz: 0, water: false }); }
    this.witness(at, 11, 0.35, person);
    this.hit(person.role, null, at);
  }

  private hit(kind: TargetKind, name: string | null, at: { x: number; y: number; z: number }) { emit('hit', { kind, name, ...at }); }
  private confetti(c: Contact) { this.splats.burst(c, 70, [0xe86a86, 0xf0c24b, 0x74b3b0, 0xffffff, 0x8a5fa0], 1.7); }

  /** People nearby react, and sometimes one of them has something to say. */
  private witness(at: { x: number; y: number; z: number }, reach: number, delight: number, except: Person | null): Person[] {
    const seen = this.people.alarm(at.x, at.y, at.z, reach, delight, except);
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

/** A thin ring with a dot, flat on the ground. */
function markerGeometry(): THREE.BufferGeometry {
  const ring = new THREE.RingGeometry(0.91, 1, 40), dot = new THREE.CircleGeometry(0.09, 12);
  const positions = [ring, dot].flatMap((g) => [...g.toNonIndexed().attributes.position.array]);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).rotateX(-Math.PI / 2);
}
