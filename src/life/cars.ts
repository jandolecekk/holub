import * as THREE from 'three';
import { hitBox, type Contact, type Segment } from './ballistics.ts';
import { CAR, type CarSpot } from './layout.ts';
import { box, join, mark, NearInstances, piece, standing, tube } from './shapes.ts';

export interface Car extends CarSpot { alarm: number }

const GLASS = 0x0b0f14, RUBBER = 0x0a0a0b, WHITE = 0xffffff;

/** A small hatchback facing -z, white where the paint goes. */
function carGeometry(): THREE.BufferGeometry {
  const extrude = (points: [number, number][], width: number, bevel: number) => {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    return new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 1 })
      .translate(0, 0, -(width - bevel * 2) / 2).rotateY(Math.PI / 2);
  };
  // Profiles are drawn as (distance to the front, height).
  const body = extrude([[-2, 0.36], [-2.02, 0.78], [-1.75, 0.92], [0.85, 0.9], [1.85, 0.74], [2.02, 0.55], [2, 0.34]], 1.76, 0.07);
  const glass = extrude([[-1.62, 0.9], [-1.25, 1.36], [0.15, 1.38], [0.95, 0.9]], 1.5, 0.05);
  const roof = extrude([[-1.22, 1.38], [-1.12, 1.43], [0.02, 1.44], [0.14, 1.4]], 1.4, 0.05);
  const plain = (g: THREE.BufferGeometry) => mark(g, 'lamp', 0);
  const parts = [plain(piece(body, WHITE)), plain(piece(glass, GLASS)), plain(piece(roof, WHITE)), plain(piece(box(1.5, 0.12, 0.05, 0, 0.42, -2.08), RUBBER))];
  for (const x of [-0.8, 0.8]) for (const z of [-1.3, 1.25]) {
    parts.push(plain(piece(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12).rotateZ(Math.PI / 2).translate(x, 0.32, z), RUBBER)));
    parts.push(plain(piece(new THREE.CylinderGeometry(0.18, 0.18, 0.24, 8).rotateZ(Math.PI / 2).translate(x, 0.32, z), 0x9a9a9a)));
  }
  for (const x of [-0.62, 0.62]) {
    parts.push(mark(piece(box(0.34, 0.14, 0.1, x, 0.66, -2.02), WHITE), 'lamp', 1), mark(piece(box(0.3, 0.14, 0.08, x, 0.72, 2.05), WHITE), 'lamp', 2));
    parts.push(plain(piece(box(0.16, 0.12, 0.1, x * 1.6, 0.98, -0.62), WHITE)));
  }
  return join(parts);
}

function carMaterial(washed: boolean) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: washed ? 0.05 : 0.42, metalness: washed ? 0.55 : 0.15, envMapIntensity: washed ? 2 : 1 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lamp; attribute float flash; varying float vLamp; varying float vFlash;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLamp = lamp; vFlash = flash;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLamp; varying float vFlash;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vLamp > 0.5) diffuseColor.rgb = vLamp > 1.5 ? vec3(0.35, 0.01, 0.01) : vec3(0.8, 0.8, 0.75);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vLamp > 0.5) totalEmissiveRadiance += vec3(9.0, 3.6, 0.25) * vFlash;');
  };
  return material;
}

/** Bucket and puddle next to a washed car. */
function bucketGeometry() {
  return join([piece(tube(0.17, 0.13, 0.28, 1.15, 0.14, -1.2, 10), 0x2f7fc1), piece(tube(0.15, 0.15, 0.02, 1.15, 0.27, -1.2, 10), 0xf4f7f7),
    piece(tube(0.07, 0.07, 0.03, 1.3, 0.02, -0.9, 7), 0xf4f7f7), piece(tube(0.05, 0.05, 0.03, 1.05, 0.02, -0.8, 7), 0xf4f7f7)]);
}

export class Cars {
  readonly group = new THREE.Group();
  readonly cars: Car[];
  readonly geometry = carGeometry();
  private readonly sets: { near: NearInstances<Car>; flash: THREE.InstancedBufferAttribute }[] = [];
  private readonly buckets: NearInstances<Car>;
  private readonly sparkles: THREE.Points; private readonly time = { value: 0 };
  private flashing = false;

  constructor(spots: CarSpot[]) {
    this.cars = spots.map((spot) => ({ ...spot, alarm: 0 }));
    const color = new THREE.Color(), { geometry } = this;
    for (const washed of [false, true]) {
      const items = this.cars.filter((car) => car.washed === washed), own = geometry.clone();
      const flash = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, items.length)), 1);
      own.setAttribute('flash', flash);
      const near = new NearInstances(own, carMaterial(washed), items, 330, (car, i, mesh) => {
        mesh.setMatrixAt(i, standing(car.x, car.y, car.z, car.yaw, car.pitch, car.roll));
        mesh.setColorAt(i, color.set(car.color));
      });
      this.sets.push({ near, flash });
      this.group.add(near.mesh);
    }
    const washed = this.cars.filter((car) => car.washed && car.owner);
    this.buckets = new NearInstances(bucketGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }), washed, 120,
      (car, i, mesh) => mesh.setMatrixAt(i, standing(car.x, car.y, car.z, car.yaw)));
    this.sparkles = sparkles(this.cars.filter((car) => car.washed), this.time);
    this.group.add(this.buckets.mesh, this.sparkles);
  }

  update(dt: number, x: number, z: number) {
    this.time.value += dt;
    let any = false;
    for (const { near, flash } of this.sets) {
      const changed = near.update(x, z);
      if (!changed && !this.flashing) continue;
      near.shown.forEach((car, i) => {
        if (car.alarm > 0) { any = true; car.alarm -= dt; }
        flash.array[i] = car.alarm > 0 && (car.alarm * 2.6) % 1 > 0.5 ? 1 : 0;
      });
      flash.needsUpdate = true;
    }
    this.flashing = any;
    this.buckets.update(x, z);
  }

  matrix(car: Car) { return standing(car.x, car.y, car.z, car.yaw, car.pitch, car.roll).clone(); }

  startAlarm(car: Car, seconds = 9) { car.alarm = seconds; this.flashing = true; }

  trace(s: Segment): { contact: Contact; car: Car } | null {
    let found: { contact: Contact; car: Car } | null = null;
    for (const { near } of this.sets) for (const car of near.shown) {
      if (Math.abs(car.x - s.x1) > 7 || Math.abs(car.z - s.z1) > 7) continue;
      // Two boxes: the body, and the cabin set back on top of it.
      const cabin = 0.45, cx = car.x - Math.sin(car.yaw) * cabin, cz = car.z + Math.cos(car.yaw) * cabin;
      for (const contact of [hitBox(s, car.x, car.y, car.z, car.yaw, CAR.halfWidth, 0.94, CAR.halfLength), hitBox(s, cx, car.y, cz, car.yaw, 0.72, CAR.height, 1)])
        if (contact && (!found || contact.t < found.contact.t)) found = { contact, car };
    }
    return found;
  }
}

/** Twinkling stars that show from the air which cars were just washed. */
function sparkles(cars: Car[], time: { value: number }): THREE.Points {
  const positions: number[] = [], phases: number[] = [];
  for (const car of cars) for (const [a, b, y] of [[1.3, 0.5, 0.95], [-0.4, -0.5, 1.5], [-1.5, 0.6, 1.05], [0.5, 0.1, 1.45]]) {
    const fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw);
    positions.push(car.x + fx * a - fz * b, car.y + y, car.z + fz * a + fx * b);
    phases.push(Math.abs(car.x * 7.3 + car.z * 3.1 + a * 5) % 6.28);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float phase; uniform float time; varying float glow;
      void main() {
        vec4 at = modelViewMatrix * vec4(position, 1.0);
        glow = pow(max(0.0, sin(time * 2.4 + phase)), 6.0) * (1.0 - smoothstep(180.0, 320.0, -at.z));
        gl_Position = projectionMatrix * at;
        gl_PointSize = glow <= 0.01 ? 0.0 : clamp(900.0 / -at.z, 7.0, 46.0) * glow;
      }`,
    fragmentShader: `varying float glow;
      void main() {
        vec2 p = abs(gl_PointCoord * 2.0 - 1.0);
        float star = max(0.0, 1.0 - (p.x + p.y) - 14.0 * p.x * p.y) + 0.35 * max(0.0, 1.0 - length(p) * 2.4);
        gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * star * glow * 1.6, 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; points.renderOrder = 5;
  return points;
}
