import * as THREE from 'three';
import { hitCylinder, type Contact, type Segment } from './ballistics.ts';
import { OWN_PEDESTAL as PEDESTAL, STATUE_SINK, type StatueShape, type StatueSpot } from './layout.ts';
import { ball, box, join, NearInstances, piece, standing, tube } from './shapes.ts';

const STONE = 0xffffff, GOLD = 0xffd24a;
/** Radius and height of the target, pedestal included. */
const SIZE: Record<StatueShape, [radius: number, height: number]> = {
  saint: [0.75, 4.1], nepomuk: [0.75, 4.2], group: [1.2, 4.1], cross: [0.85, 5], horse: [1.25, 3.7], penguins: [1.2, 1.5], abstract: [0.8, 3.9],
};

function saint(x = 0, z = 0, scale = 1, lift = PEDESTAL): THREE.BufferGeometry[] {
  const robe = new THREE.LatheGeometry([[0.46, 0], [0.42, 0.25], [0.33, 0.9], [0.36, 1.35], [0.3, 1.72], [0.12, 1.9]].map(([r, y]) => new THREE.Vector2(r, y)), 9);
  return [robe, ball(0.21, 0, 2.1, 0, 9), new THREE.CapsuleGeometry(0.09, 0.55, 2, 6).rotateX(1).rotateZ(-0.3).translate(-0.36, 1.45, -0.22), new THREE.CapsuleGeometry(0.09, 0.6, 2, 6).rotateX(2.2).translate(0.38, 1.6, -0.22)]
    .map((g) => piece(g, STONE, (p) => p.scale(scale, scale, scale).translate(x, lift, z)));
}
const pedestal = (w: number, h = PEDESTAL) => [piece(box(w * 1.15, 0.2, w * 1.15, 0, 0.1, 0), STONE), piece(box(w, h - 0.3, w, 0, h / 2, 0), STONE), piece(box(w * 1.12, 0.16, w * 1.12, 0, h - 0.08, 0), STONE)];

function shape(kind: StatueShape): THREE.BufferGeometry {
  switch (kind) {
    case 'saint': return join([...pedestal(0.95), ...saint(), piece(tube(0.025, 0.025, 2.5, 0.5, PEDESTAL + 1.25, -0.45, 5), STONE)]);
    case 'nepomuk': {
      // The five stars above his head are how everyone recognises him.
      const stars = Array.from({ length: 5 }, (_, i) => { const a = (i / 5) * Math.PI * 2; return piece(new THREE.OctahedronGeometry(0.08).translate(Math.cos(a) * 0.36, PEDESTAL + 2.42, Math.sin(a) * 0.36), GOLD); });
      return join([...pedestal(0.95), ...saint(), ...stars, piece(box(0.07, 0.7, 0.05, -0.3, PEDESTAL + 1.6, -0.48), GOLD), piece(box(0.36, 0.07, 0.05, -0.3, PEDESTAL + 1.75, -0.48), GOLD)]);
    }
    case 'group': return join([...pedestal(1.9, 1.4), ...saint(0, 0.15, 1.05, 1.4), ...saint(-0.68, -0.25, 0.8, 1.4), ...saint(0.68, -0.25, 0.8, 1.4)]);
    case 'cross': return join([...pedestal(1.2), piece(box(0.2, 3.3, 0.2, 0, PEDESTAL + 1.65, 0), STONE), piece(box(1.6, 0.2, 0.2, 0, PEDESTAL + 2.4, 0), STONE),
      ...[[0, 3.35], [-0.85, 2.4], [0.85, 2.4]].map(([x, y]) => piece(ball(0.14, x, PEDESTAL + y, 0, 7), GOLD))]);
    case 'horse': return join([piece(box(1.1, 1.2, 2.3, 0, 0.6, 0), STONE), piece(new THREE.CapsuleGeometry(0.36, 1.1, 3, 8).rotateX(Math.PI / 2).translate(0, 2.35, 0.05), STONE),
      piece(new THREE.CapsuleGeometry(0.19, 0.7, 2, 7).rotateX(-0.6).translate(0, 2.95, -0.85), STONE), piece(new THREE.CapsuleGeometry(0.14, 0.36, 2, 7).rotateX(-1.95).translate(0, 3.3, -1.25), STONE),
      ...[[-0.2, -0.6], [0.2, -0.6], [-0.2, 0.7], [0.2, 0.7]].map(([x, z]) => piece(tube(0.11, 0.07, 1, x, 1.7, z, 6), STONE)), piece(new THREE.CapsuleGeometry(0.07, 0.6, 2, 5).rotateX(0.5).translate(0, 2.1, 0.95), STONE)]);
    case 'penguins': return join([-1, 0, 1].flatMap((k) => [piece(box(0.75, 0.12, 0.75, k * 0.9, 0.06, 0), 0x8a8a88), piece(new THREE.CapsuleGeometry(0.24, 0.5, 3, 9).translate(k * 0.9, 0.62, 0), 0xffc400),
      piece(ball(0.17, k * 0.9, 1.18, 0, 9), 0xffc400), piece(new THREE.ConeGeometry(0.05, 0.18, 6).rotateX(-Math.PI / 2).translate(k * 0.9, 1.18, -0.22), 0xe08a00),
      piece(box(0.05, 0.45, 0.2, k * 0.9 - 0.27, 0.7, 0), 0xffb000), piece(box(0.05, 0.45, 0.2, k * 0.9 + 0.27, 0.7, 0), 0xffb000)]));
    case 'abstract': return join([...pedestal(1, 1), piece(new THREE.TorusKnotGeometry(0.42, 0.17, 48, 7, 1, 2).scale(1, 1.7, 1).translate(0, 2.35, 0), STONE)]);
  }
}

export class Statues {
  readonly group = new THREE.Group();
  private readonly sets: { near: NearInstances<StatueSpot>; kind: StatueShape }[] = [];

  constructor(spots: StatueSpot[]) {
    const color = new THREE.Color();
    for (const kind of Object.keys(SIZE) as StatueShape[]) {
      const items = spots.filter((s) => s.shape === kind);
      if (!items.length) continue;
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: kind !== 'abstract' && kind !== 'penguins' });
      const near = new NearInstances(shape(kind), material, items, 420, (s, i, mesh) => {
        mesh.setMatrixAt(i, standing(s.x, s.y - STATUE_SINK, s.z, s.yaw));
        mesh.setColorAt(i, color.set(kind === 'penguins' ? 0xffffff : s.bronze ? 0x4f7f6c : 0x8d8172));
      });
      this.group.add(near.mesh);
      this.sets.push({ near, kind });
    }
  }

  update(x: number, z: number) { for (const { near } of this.sets) near.update(x, z); }

  trace(s: Segment): { contact: Contact; statue: StatueSpot; top: number } | null {
    let found: { contact: Contact; statue: StatueSpot; top: number } | null = null;
    for (const { near, kind } of this.sets) for (const statue of near.shown) {
      if (Math.abs(statue.x - s.x1) > 7 || Math.abs(statue.z - s.z1) > 7) continue;
      const [radius, height] = SIZE[kind], contact = hitCylinder(s, statue.x, statue.z, radius, statue.y - STATUE_SINK, statue.y + height);
      if (contact && (!found || contact.t < found.contact.t)) found = { contact, statue, top: statue.y + height };
    }
    return found;
  }
}

/** Where the dropping comes to rest on top of the statue. */
export function crown(statue: StatueSpot): { x: number; y: number; z: number } {
  const y = statue.y - STATUE_SINK, fx = Math.sin(statue.yaw), fz = -Math.cos(statue.yaw);
  switch (statue.shape) {
    case 'saint': case 'nepomuk': return { x: statue.x, y: y + PEDESTAL + 2.27, z: statue.z };
    case 'group': return { x: statue.x - fx * 0.15, y: y + 1.4 + 2.38, z: statue.z - fz * 0.15 };
    case 'cross': return { x: statue.x, y: y + PEDESTAL + 3.45, z: statue.z };
    case 'horse': return { x: statue.x, y: y + 2.7, z: statue.z };
    case 'penguins': return { x: statue.x, y: y + 1.32, z: statue.z };
    case 'abstract': return { x: statue.x, y: y + 3.5, z: statue.z };
  }
}
