import * as THREE from 'three';
import { hitBox, type Contact, type Segment } from './ballistics.ts';
import { CAR, type CarSpot } from './layout.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Models } from './models.ts';
import { curve, loft } from './loft.ts';
import { box, join, mark, NearInstances, piece, standing, tube } from './shapes.ts';

export interface Car extends CarSpot { alarm: number }

const WHEELS = [-1.29, 1.27], WHEEL = 0.315;

/** A compact hatchback in real proportions (4.15 x 1.78 x 1.47 m), facing -z. Panels, glass and lights are drawn in the shader. */
function carGeometry(): THREE.BufferGeometry {
  const roof: [number, number][] = [[-2.08, 0.58], [-2, 0.72], [-1.7, 0.86], [-1.05, 0.985], [-0.85, 1.03], [-0.15, 1.4], [0.35, 1.47], [1.1, 1.435], [1.55, 1.33], [1.95, 1.0], [2.04, 0.86], [2.07, 0.6]];
  const plan: [number, number][] = [[-2.08, 0.52], [-2, 0.72], [-1.75, 0.84], [-1.2, 0.885], [0.6, 0.89], [1.5, 0.87], [1.9, 0.8], [2.07, 0.66]];
  const floor: [number, number][] = [[-2.08, 0.32], [-1.8, 0.2], [1.8, 0.22], [2.07, 0.36]];
  const at = [-2.08, -2.05, -1.98, -1.82, -1.55, -1.25, -1, -0.85, -0.6, -0.35, -0.12, 0.2, 0.6, 1, 1.3, 1.5, 1.66, 1.82, 1.95, 2.03, 2.07];
  const body = loft(at.map((z) => {
    const w = curve(plan, z), t = curve(roof, z), f = curve(floor, z), belt = Math.min(0.94, t - 0.05), cabin = THREE.MathUtils.smoothstep(t, 1, 1.35);
    const lean = (y: number) => w * (0.965 - cabin * 0.27 * THREE.MathUtils.clamp((y - 0.94) / 0.48, 0, 1));
    const shoulder = belt + (t - belt) * 0.62;
    return { z, outline: [[0, f], [w * 0.88, f], [w * 0.97, f + 0.09], [w, (f + belt) * 0.52], [w * 0.985, belt - 0.07], [lean(belt), belt], [lean(shoulder), shoulder], [lean(t - 0.045) * 0.985, t - 0.045], [lean(t) * 0.86, t - 0.012], [w * 0.36, t + 0.006], [0, t + 0.01]] as [number, number][] };
  }));
  const tag = (g: THREE.BufferGeometry, kind: number) => {
    const count = g.attributes.position.count;
    g.deleteAttribute('uv');
    if (!g.attributes.top) g.setAttribute('top', new THREE.BufferAttribute(new Float32Array(count), 1));
    return mark(g, 'kind', kind);
  };
  const parts = [tag(body, 0), tag(box(1.3, 0.5, 3.5, 0, 0.5, 0), 1)];
  for (const x of [-0.79, 0.79]) for (const z of WHEELS) {
    parts.push(tag(new THREE.CylinderGeometry(WHEEL, WHEEL, 0.2, 16).rotateZ(Math.PI / 2).translate(x, WHEEL, z), 2));
    parts.push(tag(box(0.17, 0.11, 0.1, Math.sign(x) * 0.98, 0.99, -0.72), 3));
  }
  return mergeGeometries(parts)!;
}

function carMaterial(washed: boolean) {
  const material = new THREE.MeshStandardMaterial({ roughness: washed ? 0.08 : 0.38, metalness: washed ? 0.45 : 0.3, envMapIntensity: washed ? 1.7 : 1 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float top, kind, flash; varying float vTop, vKind, vFlash; varying vec3 vAt, vOut;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTop = top; vKind = kind; vFlash = flash; vAt = position; vOut = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vTop, vKind, vFlash; varying vec3 vAt, vOut;
        float shine = 0.0, matte = 0.0, lampFront = 0.0, lampBack = 0.0, blink = 0.0;
        float inside(float v, float a, float b) { float w = fwidth(v) + 1e-4; return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
        float line(float v, float at) { float w = max(fwidth(v), 0.004); return 1.0 - smoothstep(0.004, 0.004 + w * 1.4, abs(v - at)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 n = normalize(vOut); float ax = abs(vAt.x), y = vAt.y, z = vAt.z;
        if (vKind > 1.5 && vKind < 2.5) {
          vec2 hub = vec2(z - (z < 0.0 ? ${WHEELS[0].toFixed(2)} : ${WHEELS[1].toFixed(2)}), y - ${WHEEL.toFixed(3)});
          float r = length(hub), spokes = smoothstep(-0.25, 0.1, cos(atan(hub.y, hub.x) * 5.0));
          float rim = 1.0 - smoothstep(0.2, 0.207, r);
          diffuseColor.rgb = mix(vec3(0.012), mix(vec3(0.03), vec3(0.42), max(spokes, smoothstep(0.17, 0.18, r))), rim * step(0.5, abs(n.x)));
          matte = 1.0 - rim;
        } else if (vKind > 0.5 && vKind < 1.5) { diffuseColor.rgb = vec3(0.008); matte = 1.0; }
        else if (vKind < 0.5) {
          vec2 wheel = vec2(z - (z < 0.0 ? ${WHEELS[0].toFixed(2)} : ${WHEELS[1].toFixed(2)}), y - ${WHEEL.toFixed(3)});
          if (length(wheel) < 0.37 && ax > 0.5) discard;
          float side = smoothstep(0.45, 0.6, abs(n.x)), front = -(z + 0.0);
          // Side windows end at slanted pillars.
          float slantA = z - (-0.80 + (y - 0.97) * 1.75), slantC = (1.62 - (y - 0.97) * 0.75) - z;
          float glass = side * inside(y, 0.975, vTop - 0.085) * step(0.0, slantA) * step(0.0, slantC) * (1.0 - inside(z, 0.24, 0.33)) * (1.0 - inside(z, 1.06, 1.11));
          float screen = (1.0 - side) * step(1.0, y) * (1.0 - smoothstep(0.60, 0.61, ax)) * max(inside(z, -0.83, -0.2) * step(0.2, -n.z), inside(z, 1.52, 1.9) * step(0.35, n.z));
          shine = max(glass, screen);
          float seams = side * inside(y, 0.3, 0.97) * max(max(line(z, -0.74), line(z, 0.285)), line(z, 1.08)) + (1.0 - side) * step(z, -0.9) * line(ax, 0.68) + side * inside(z, -1.9, -0.8) * line(y, 0.8);
          float handle = side * inside(y, 0.79, 0.815) * max(inside(z, 0.05, 0.2), inside(z, 0.83, 0.98));
          float plastic = max(1.0 - smoothstep(0.29, 0.3, y), step(z, -1.9) * max(inside(y, 0.36, 0.47) * step(ax, 0.62), inside(y, 0.615, 0.665) * step(ax, 0.34)));
          vec3 paint = mix(diffuseColor.rgb, diffuseColor.rgb * 0.25, clamp(seams + handle * 0.7, 0.0, 1.0));
          paint = mix(paint, vec3(0.012), plastic); matte = plastic;
          paint = mix(paint, vec3(0.012, 0.014, 0.016), shine);
          lampFront = step(z, -1.62) * inside(y, 0.625, 0.745) * inside(ax, 0.42, 0.86);
          lampBack = step(1.8, z) * inside(y, 0.76, 0.93) * inside(ax, 0.5, 0.85);
          blink = max(lampFront * step(0.66, ax), lampBack * step(y, 0.81));
          paint = mix(paint, vec3(0.55, 0.57, 0.6), lampFront); paint = mix(paint, vec3(0.28, 0.006, 0.008), lampBack);
          float plate = step(1.98, abs(z)) * inside(ax, -0.1, 0.26) * inside(y, 0.49, 0.59);
          diffuseColor.rgb = mix(paint, vec3(0.75), plate);
          ${washed ? '' : '// Street dust on everything that was not just washed.\n          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.14, 0.12), 0.16 + 0.3 * (1.0 - smoothstep(0.2, 0.75, y)));'}
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.85, matte), 0.06, max(shine, max(lampFront, lampBack)));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - max(matte, shine);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(7.0, 2.6, 0.12) * blink * vFlash;');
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
  private readonly buckets: NearInstances<Car>; private readonly covered: NearInstances<Car>;
  private readonly sparkles: THREE.Points; private readonly time = { value: 0 };
  private flashing = false;

  constructor(spots: CarSpot[], models: Models) {
    this.cars = spots.map((spot) => ({ ...spot, alarm: 0 }));
    const color = new THREE.Color(), { geometry } = this;
    for (const washed of [false, true]) {
      const items = this.cars.filter((car) => car.washed === washed && !car.covered), own = geometry.clone();
      const flash = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, items.length)), 1);
      own.setAttribute('flash', flash);
      const near = new NearInstances(own, carMaterial(washed), items, 330, (car, i, mesh) => {
        mesh.setMatrixAt(i, standing(car.x, car.y, car.z, car.yaw, car.pitch, car.roll));
        mesh.setColorAt(i, color.set(car.color));
      });
      this.sets.push({ near, flash });
      this.group.add(near.mesh);
    }
    this.covered = new NearInstances(models.geometry.coveredCar, models.material, this.cars.filter((car) => car.covered), 200, (car, i, mesh) => mesh.setMatrixAt(i, standing(car.x, car.y, car.z, car.yaw, car.pitch, car.roll)));
    this.group.add(this.covered.mesh);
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
    this.covered.update(x, z);
  }

  matrix(car: Car) { return standing(car.x, car.y, car.z, car.yaw, car.pitch, car.roll).clone(); }

  startAlarm(car: Car, seconds = 9) { car.alarm = seconds; this.flashing = true; }

  trace(s: Segment): { contact: Contact; car: Car } | null {
    let found: { contact: Contact; car: Car } | null = null;
    for (const near of [...this.sets.map((set) => set.near), this.covered]) for (const car of near.shown) {
      if (Math.abs(car.x - s.x1) > 7 || Math.abs(car.z - s.z1) > 7) continue;
      // Two boxes: the body, and the cabin set back on top of it.
      const cabin = 0.45, cx = car.x - Math.sin(car.yaw) * cabin, cz = car.z + Math.cos(car.yaw) * cabin;
      for (const contact of [hitBox(s, car.x, car.y, car.z, car.yaw, CAR.halfWidth, 0.94, CAR.halfLength), hitBox(s, cx, car.y, cz, car.yaw, 0.72, CAR.height, 1)])
        if (contact && (!found || contact.t < found.contact.t)) found = { contact, car };
    }
    return found;
  }
}

/** Small glints on wet paint that show from the air which cars were just washed. */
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
        gl_PointSize = glow <= 0.01 ? 0.0 : clamp(260.0 / -at.z, 3.0, 12.0) * glow;
      }`,
    fragmentShader: `varying float glow;
      void main() {
        vec2 p = abs(gl_PointCoord * 2.0 - 1.0);
        float star = pow(max(0.0, 1.0 - length(p)), 2.5);
        gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * star * glow * 1.6, 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; points.renderOrder = 5;
  return points;
}
