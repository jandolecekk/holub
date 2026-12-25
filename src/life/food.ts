import * as THREE from 'three';
import type { Flight } from '../pigeon/flight.ts';
import type { Footing } from './footing.ts';
import type { TableSpot, WalkNet } from './layout.ts';
import type { Models } from './models.ts';
import { pick } from './random.ts';
import { box, join, piece, standing, tube } from './shapes.ts';

export const FOODS = ['rohlík', 'hranolky', 'trdelník', 'croissant'] as const;
export type FoodName = (typeof FOODS)[number];
export interface Bite { food: FoodName; x: number; y: number; z: number; gone: number }

const COUNT = 26, NEAR = 25, FAR = 230;

/** Close enough to grab: a low pass, or a landing next to it. */
export function canEat(bite: { x: number; y: number; z: number }, f: Pick<Flight, 'x' | 'y' | 'z' | 'perched'>): boolean {
  const reach = f.perched ? 3 : 1.9;
  return Math.hypot(bite.x - f.x, bite.z - f.z) < reach && f.y - bite.y < 2.4 && f.y - bite.y > -1;
}

/** Leftovers on the ground around the pigeon. */
export class Food {
  readonly group = new THREE.Group();
  readonly bites: Bite[] = [];
  private readonly meshes: THREE.InstancedMesh[]; private readonly rings: THREE.InstancedMesh;
  private readonly spots: { x: number; z: number }[]; private readonly footing: Footing;
  private clock = 0;

  constructor(net: WalkNet, tables: TableSpot[], footing: Footing, models: Models) {
    this.footing = footing;
    this.spots = [...net.starts.filter((s) => net.walks[s.walk].kind !== 'path'), ...tables.map((t) => ({ x: t.x - Math.sin(t.yaw) * 2.6, z: t.z + Math.cos(t.yaw) * 2.6 })).filter((p) => footing.open(p.x, p.z, 0.4))];
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
    this.meshes = FOODS.map((food) => food === 'croissant' ? new THREE.InstancedMesh(models.geometry.croissant.clone().scale(2, 2, 2), models.material, COUNT) : new THREE.InstancedMesh(foodGeometry(food), material, COUNT));
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.8, 0.86, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd873, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), COUNT);
    for (const mesh of [...this.meshes, this.rings]) { mesh.frustumCulled = false; this.group.add(mesh); }
    for (const mesh of this.meshes) mesh.castShadow = true;
  }

  private place(bite: Bite, f: Flight) {
    for (let i = 0; i < 40; i++) {
      const spot = pick(this.spots), d = Math.hypot(spot.x - f.x, spot.z - f.z);
      const x = spot.x + (Math.random() - 0.5) * 2, z = spot.z + (Math.random() - 0.5) * 2;
      if (d < NEAR || d > FAR || !this.footing.open(x, z, 0.5)) continue;
      bite.x = x; bite.z = z; bite.y = this.footing.floor(x, z); bite.food = pick(FOODS); bite.gone = 0;
      return;
    }
  }

  update(dt: number, f: Flight, eaten: (bite: Bite) => void) {
    this.clock += dt;
    if (this.spots.length && this.bites.length < COUNT) { const bite: Bite = { food: 'rohlík', x: 0, y: 0, z: 0, gone: 1 }; this.place(bite, f); if (!bite.gone) this.bites.push(bite); }
    const counts = FOODS.map(() => 0);
    let rings = 0;
    for (const bite of this.bites) {
      if (bite.gone > 0) { bite.gone += dt; if (bite.gone > 6) this.place(bite, f); continue; }
      if (Math.hypot(bite.x - f.x, bite.z - f.z) > FAR + 30) { this.place(bite, f); continue; }
      if (canEat(bite, f)) { bite.gone = 0.01; eaten(bite); continue; }
      const kind = FOODS.indexOf(bite.food);
      this.meshes[kind].setMatrixAt(counts[kind]++, standing(bite.x, bite.y + 0.03, bite.z, bite.z * 9, 0, 0, 0.75));
      this.rings.setMatrixAt(rings++, standing(bite.x, bite.y + 0.05, bite.z, 0, 0, 0, 1 + Math.sin(this.clock * 3 + bite.x) * 0.12));
    }
    this.meshes.forEach((mesh, i) => { mesh.count = counts[i]; mesh.instanceMatrix.needsUpdate = true; });
    this.rings.count = rings; this.rings.instanceMatrix.needsUpdate = true;
  }
}

/** About twice real size, so it can be found from the air. */
function foodGeometry(food: Exclude<FoodName, 'croissant'>): THREE.BufferGeometry {
  if (food === 'rohlík') return join([-2, -1, 0, 1, 2].map((k) => piece(new THREE.SphereGeometry(0.13 - Math.abs(k) * 0.025, 8, 6).scale(1.25, 0.85, 1).translate(k * 0.13, 0.05, k * k * 0.035), k % 2 ? 0xc98a3c : 0xdba552)));
  if (food === 'hranolky') return join([piece(tube(0.2, 0.13, 0.3, 0, 0.1, 0, 4), 0xc8202a), ...Array.from({ length: 11 }, (_, i) => piece(box(0.05, 0.36, 0.05), 0xf5c542, (g) => g.rotateZ(((i % 4) - 1.5) * 0.13).translate(((i % 4) - 1.5) * 0.075, 0.3 + (i % 3) * 0.04, (Math.floor(i / 4) - 1) * 0.08)))]);
  return join([piece(new THREE.CylinderGeometry(0.17, 0.17, 0.5, 12, 1, true).rotateZ(Math.PI / 2).translate(0, 0.08, 0), 0xb06a2c), piece(tube(0.13, 0.13, 0.51, 0, 0, 0, 10).rotateZ(Math.PI / 2).translate(0, 0.08, 0), 0xfaf3e2),
    ...[-0.18, -0.06, 0.06, 0.18].map((x) => piece(new THREE.TorusGeometry(0.17, 0.035, 5, 12).rotateY(Math.PI / 2).translate(x, 0.08, 0), 0xd2904a))]);
}
