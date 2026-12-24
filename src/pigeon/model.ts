import * as THREE from 'three';
import type { Flight } from './flight.ts';

/** Bigger than life, so it reads well from the camera. */
const SCALE = 2;

export class PigeonModel {
  readonly object = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly wings: { inner: THREE.Group; outer: THREE.Group; side: number }[] = [];
  private readonly legs = new THREE.Group();

  constructor() {
    const grey = mat(0x8d94a3), dark = mat(0x3d4150), light = mat(0xb9bdc8), orange = mat(0xe07a3c), pink = mat(0xc9604f);
    const neck = new THREE.MeshPhysicalMaterial({ color: 0x3f7a63, roughness: 0.35, iridescence: 1, iridescenceIOR: 1.9 });
    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh);
      return mesh;
    };
    const ball = (x: number, y: number, z: number) => new THREE.SphereGeometry(1, 24, 16).scale(x, y, z);

    add(this.body, ball(0.075, 0.07, 0.15), grey);
    add(this.body, ball(0.062, 0.062, 0.075), neck, 0, 0.025, -0.1);
    add(this.head, ball(0.04, 0.042, 0.047), grey);
    add(this.head, new THREE.ConeGeometry(0.012, 0.045, 10).rotateX(-Math.PI / 2), dark, 0, -0.006, -0.06);
    add(this.head, ball(0.011, 0.008, 0.01), light, 0, 0.006, -0.044);
    for (const side of [-1, 1]) {
      add(this.head, ball(0.007, 0.012, 0.012), orange, side * 0.036, 0.008, -0.014);
      add(this.head, ball(0.005, 0.006, 0.006), mat(0x111111), side * 0.041, 0.008, -0.016);
      add(this.legs, new THREE.CylinderGeometry(0.006, 0.006, 0.09), pink, side * 0.03, -0.1, 0.01);
      add(this.legs, ball(0.016, 0.005, 0.028), pink, side * 0.03, -0.145, -0.005);
    }
    this.head.position.set(0, 0.075, -0.155);
    add(this.body, tail(), dark, 0, 0.01, 0.12);

    for (const side of [-1, 1]) {
      const inner = new THREE.Group(), outer = new THREE.Group();
      inner.position.set(side * 0.055, 0.035, -0.03); outer.position.x = side * 0.15;
      add(inner, wing(side, 0.16, 0.15, 0.14), light);
      add(inner, wing(side, 0.15, 0.022, 0.022), dark, 0, 0.004, 0.075);
      add(outer, wing(side, 0.2, 0.14, 0.03), dark);
      inner.add(outer); this.body.add(inner);
      this.wings.push({ inner, outer, side });
    }
    this.body.add(this.head, this.legs);
    this.object.add(this.body);
    this.object.scale.setScalar(SCALE);
    this.object.rotation.order = 'YXZ';
  }

  update(f: Flight, time: number) {
    this.object.position.set(f.x, f.y, f.z);
    this.object.rotation.set(f.pitch, -f.yaw, -f.roll);
    this.legs.visible = f.perched;
    const tuck = THREE.MathUtils.clamp((-f.pitch - 0.6) / 0.5, 0, 1);
    const beat = Math.sin(f.wing), glide = 0.12 + Math.sin(time * 1.7) * 0.03;
    for (const { inner, outer, side } of this.wings) {
      if (f.perched) {
        inner.rotation.set(0, side * -1.35, side * -0.25); outer.rotation.set(0, side * -0.25, 0);
        continue;
      }
      const lift = glide * (1 - f.flapping) + beat * 0.95 * f.flapping;
      const bend = 0.05 * (1 - f.flapping) + Math.sin(f.wing - 0.9) * 0.6 * f.flapping;
      inner.rotation.set(0, side * -0.9 * tuck, side * lift);
      outer.rotation.set(0, side * -0.9 * tuck, side * bend);
    }
    // Pigeons hold the head still and then snap it forward.
    this.head.rotation.x = f.perched ? 0 : -f.pitch * 0.6;
    this.head.position.z = -0.155 - (f.perched ? Math.max(0, Math.sin(time * 5)) * 0.018 : 0);
  }
}

const mat = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, side: THREE.DoubleSide });

function extrude(points: [number, number][], thickness: number) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

const wing = (side: number, length: number, root: number, tip: number) =>
  extrude([[0, -root / 2], [side * length, -tip / 2 - root * 0.05], [side * length, tip / 2 + root * 0.05], [0, root / 2]], 0.007);

const tail = () => extrude([[-0.03, 0], [0.03, 0], [0.065, 0.13], [0, 0.145], [-0.065, 0.13]], 0.007);
