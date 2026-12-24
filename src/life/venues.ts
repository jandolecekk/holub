import * as THREE from 'three';
import type { Flight } from '../pigeon/flight.ts';
import { hitBox, hitCylinder, type Contact, type Segment } from './ballistics.ts';
import type { Footing } from './footing.ts';
import type { Spot, TableSpot } from './layout.ts';
import { createPerson, setMood, type People, type Person } from './people.ts';
import { GEAR } from './person-model.ts';
import { pick } from './random.ts';
import { ball, box, join, NearInstances, piece, standing, tube } from './shapes.ts';

const white = () => new THREE.Color(0xf3efe6), black = () => new THREE.Color(0x15151a);

/** Restaurant tables with parasols and guests. */
export class Terraces {
  readonly mesh: THREE.Object3D;
  private readonly near: NearInstances<TableSpot>;

  constructor(tables: TableSpot[], people: People, footing: Footing) {
    const canvas = new THREE.ConeGeometry(1.35, 0.5, 8).translate(0, 2.5, 0), legs = 0x3b2c20;
    const parts = [piece(canvas, 0xffffff), piece(tube(0.03, 0.03, 2.4, 0, 1.2, 0, 6), 0xcfc8ba), piece(tube(0.42, 0.42, 0.05, 0, 0.74, 0, 12), 0xf4efe4), piece(tube(0.05, 0.22, 0.72, 0, 0.36, 0, 8), legs),
      piece(tube(0.05, 0.04, 0.15, 0.18, 0.84, 0.1, 7), 0xe8a020), piece(tube(0.05, 0.04, 0.15, -0.16, 0.84, -0.12, 7), 0xe8a020), piece(tube(0.13, 0.1, 0.03, 0.02, 0.78, -0.2, 9), 0xfafaf4)];
    for (const side of [-1, 1]) parts.push(piece(box(0.42, 0.05, 0.42, side * 0.85, 0.43, 0), legs), piece(box(0.05, 0.5, 0.42, side * 1.06, 0.68, 0), legs), piece(box(0.36, 0.42, 0.36, side * 0.85, 0.21, 0), legs));
    const color = new THREE.Color();
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    // Only the white parasol takes the colour of the restaurant.
    material.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (color.b < 0.99) vColor.rgb = color.rgb;'); };
    this.near = new NearInstances(join(parts), material, tables, 300, (t, i, mesh) => {
      mesh.setMatrixAt(i, standing(t.x, t.y, t.z, t.yaw)); mesh.setColorAt(i, color.set(t.color).lerp(new THREE.Color(0xffffff), 0.15));
    });
    this.mesh = this.near.mesh;
    let site = -1;
    for (const t of tables) {
      const right = [Math.cos(t.yaw), Math.sin(t.yaw)];
      for (const side of [-1, 1]) if (Math.random() < 0.72) {
        const guest = people.add(createPerson('terrace', { x: t.x + right[0] * side * 0.85, y: t.y, z: t.z + right[1] * side * 0.85, yaw: t.yaw - (side * Math.PI) / 2 }, { seated: true }));
        guest.gear &= ~(GEAR.dress | GEAR.backpack);
      }
      if (t.site !== site) {
        site = t.site;
        const x = t.x - Math.sin(t.yaw) * 1.5, z = t.z + Math.cos(t.yaw) * 1.5;
        if (footing.open(x, z, 0.3)) {
          const waiter = people.add(createPerson('terrace', { x, y: footing.floor(x, z), z, yaw: t.yaw }));
          waiter.gear = 0; waiter.look.shirt = white(); waiter.look.trousers = black();
        }
      }
    }
  }

  update(x: number, z: number) { this.near.update(x, z); }

  trace(s: Segment): { contact: Contact; table: TableSpot } | null {
    let found: { contact: Contact; table: TableSpot } | null = null;
    for (const table of this.near.shown) {
      if (Math.abs(table.x - s.x1) > 7 || Math.abs(table.z - s.z1) > 7) continue;
      const contact = hitCylinder(s, table.x, table.z, 1.2, table.y + 2.25, table.y + 2.65) ?? hitCylinder(s, table.x, table.z, 0.42, table.y, table.y + 0.78);
      if (contact && (!found || contact.t < found.contact.t)) found = { contact, table };
    }
    return found;
  }
}

/** One wedding somewhere in the city. It moves on after it was hit and the pigeon left. */
export class Wedding {
  readonly group = new THREE.Group();
  readonly guests: Person[] = [];
  spot: Spot | null = null;
  private readonly spots: Spot[]; private readonly footing: Footing;
  private readonly seats: { side: number; ahead: number; turn: number }[] = [];
  private readonly balloons: THREE.Mesh;
  private clock = 0; private hitAgo = -1;

  constructor(spots: Spot[], people: People, footing: Footing) {
    this.spots = spots; this.footing = footing;
    const seat = (side: number, ahead: number, turn: number, change: (p: Person) => void) => {
      const p = people.add(createPerson('wedding', { x: 0, y: 0, z: 0, yaw: 0 }, { hidden: true }));
      p.gear &= ~(GEAR.backpack | GEAR.hat);
      change(p);
      this.guests.push(p); this.seats.push({ side, ahead, turn });
    };
    seat(-0.45, 2.2, Math.PI / 2, (p) => { p.gear = GEAR.dress | GEAR.veil; p.look.shirt = p.look.trousers = white(); });
    seat(0.45, 2.2, -Math.PI / 2, (p) => { p.gear = 0; p.look.shirt = p.look.trousers = black(); });
    seat(0, 3.5, Math.PI, (p) => { p.gear = 0; p.look.shirt = p.look.trousers = new THREE.Color(0x4a2f63); });
    for (const side of [-2.4, -1.4, 1.4, 2.4]) for (const ahead of [0, -1.3, -2.6]) seat(side, ahead, 0, (p) => { if (Math.random() < 0.5) p.gear |= GEAR.dress; });

    const parts = [box(0.09, 2.5, 0.09, -1.3, 1.25, -4.1), box(0.09, 2.5, 0.09, 1.3, 1.25, -4.1), new THREE.TorusGeometry(1.3, 0.05, 5, 16, Math.PI).translate(0, 2.5, -4.1)].map((g) => piece(g, 0xf3efe6));
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI; parts.push(piece(ball(0.16, Math.cos(a) * 1.3, 2.5 + Math.sin(a) * 1.3, -4.1, 6), pick([0xf6b7c6, 0xffffff, 0xe86a86]))); }
    parts.push(piece(box(1.1, 0.03, 7, 0, 0.03, -0.4), 0xb02a3a));
    const arch = new THREE.Mesh(join(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    const heart = new THREE.Shape();
    heart.moveTo(0, -0.55); heart.bezierCurveTo(-0.9, 0.05, -0.62, 0.72, 0, 0.34); heart.bezierCurveTo(0.62, 0.72, 0.9, 0.05, 0, -0.55);
    const float = (x: number, y: number, z: number, size: number, color: number) => piece(new THREE.ExtrudeGeometry(heart, { depth: 0.12, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.14, bevelSegments: 3, curveSegments: 7 }).translate(0, 0, -0.06), color, (g) => g.scale(size, size, size).translate(x, y, z));
    const strings = [[-1.9, 3.7], [0.15, 4.65], [1.9, 3.7]].map(([x, y]) => piece(tube(0.012, 0.012, y - 2.4, x * 0.8, (y + 2.4) / 2, -4.1, 4), 0xffffff));
    this.balloons = new THREE.Mesh(join([float(-1.5, 3.9, -4.1, 0.38, 0xe03050), float(0.12, 4.9, -4.1, 0.5, 0xf4f0ea), float(1.5, 3.9, -4.1, 0.38, 0xe03050), ...strings]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 }));
    for (const mesh of [arch, this.balloons]) { mesh.castShadow = true; this.group.add(mesh); }
    this.move();
  }

  private move() {
    if (!this.spots.length) { this.group.visible = false; return; }
    const spot = this.spot = pick(this.spots.length > 1 ? this.spots.filter((s) => s !== this.spot) : this.spots), sin = Math.sin(spot.yaw), cos = Math.cos(spot.yaw);
    this.group.position.set(spot.x, spot.y, spot.z);
    this.group.rotation.y = -spot.yaw;
    this.hitAgo = -1;
    this.guests.forEach((p, i) => {
      const { side, ahead, turn } = this.seats[i];
      p.x = spot.x + cos * side + sin * ahead; p.z = spot.z + sin * side - cos * ahead;
      p.y = this.footing.floor(p.x, p.z); p.yaw = p.home = spot.yaw + turn;
      p.hidden = false; p.gear &= ~GEAR.splat; p.splatLeft = 0;
    });
  }

  /** Call on every hit; the whole party answers. */
  celebrate(except: Person | null) {
    this.hitAgo = 0;
    for (const p of this.guests) if (p !== except) setMood(p, 'look', 0.4 + Math.random() * 0.8, pick(['cheer', 'cheer', 'umbrella', 'photo'] as const));
  }

  update(dt: number, f: Flight) {
    this.clock += dt;
    this.balloons.rotation.z = Math.sin(this.clock * 0.8) * 0.03;
    if (this.hitAgo < 0 || !this.spot) return;
    this.hitAgo += dt;
    if (this.hitAgo > 45 && Math.hypot(f.x - this.spot.x, f.z - this.spot.z) > 300) this.move();
  }

  trace(s: Segment): Contact | null {
    const w = this.spot;
    if (!w || Math.hypot(w.x - s.x1, w.z - s.z1) > 12) return null;
    // The arch and the balloons above it.
    const x = w.x + Math.sin(w.yaw) * 4.1, z = w.z - Math.cos(w.yaw) * 4.1;
    return hitBox(s, x, w.y + 3.5, z, w.yaw, 1.9, 1.8, 0.35) ?? hitBox(s, x, w.y + 2.5, z, w.yaw, 1.4, 1.4, 0.25);
  }
}
