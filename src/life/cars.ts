import * as THREE from 'three';
import { hitBox, type Contact, type Segment } from './ballistics.ts';
import type { CarSpot } from './layout.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Traffic } from './traffic.ts';
import type { Models } from './models.ts';
import { curve, loft } from './loft.ts';
import { box, join, mark, NearInstances, piece, standing, tube } from './shapes.ts';

export interface Car extends CarSpot {
  id: number; shape: number; alarm: number; moving: boolean; speed: number; braking: boolean; rolled: number;
  /** Stains on a parked car, until the owner has washed it again. */
  stains: number[]; washIn: number; rewashed: boolean;
}

/** One body style. Heights and positions in metres, z runs from the front (negative) to the back. */
interface Form {
  roof: [number, number][]; plan: [number, number][]; belt: number; tall: number; wheels: [number, number]; wheel: number;
  /** Side glass: lower edge, where the front pillar starts and how it leans, where it ends at the back, dark pillars between. */
  glass: { base: number; front: number; lean: number; back: number; rake: number; pillars: [number, number][] };
  screen: [number, number]; rear: [number, number]; seams: number[]; lampFront: [number, number, number]; lampBack: [number, number, number]; paints: number[];
}
const USUAL = [0xb9bab8, 0x15161a, 0x74787d, 0x1c2c42, 0x5e1417, 0x3f4a3a, 0xcfccc4, 0x34373c, 0x5a4a38, 0x8a8d90];
const FORMS: Form[] = [
  { // hatchback
    roof: [[-2.08, 0.58], [-2, 0.72], [-1.7, 0.86], [-1.05, 0.985], [-0.85, 1.03], [-0.15, 1.4], [0.35, 1.47], [1.1, 1.435], [1.55, 1.33], [1.95, 1], [2.04, 0.86], [2.07, 0.6]],
    plan: [[-2.08, 0.52], [-2, 0.72], [-1.75, 0.84], [-1.2, 0.885], [0.6, 0.89], [1.5, 0.87], [1.9, 0.8], [2.07, 0.66]], belt: 0.94, tall: 1.47, wheels: [-1.29, 1.27], wheel: 0.315,
    glass: { base: 0.975, front: -0.8, lean: 1.75, back: 1.62, rake: 0.75, pillars: [[0.24, 0.33], [1.06, 1.11]] }, screen: [-0.83, -0.2], rear: [1.52, 1.9], seams: [-0.74, 0.285, 1.08], lampFront: [-1.62, 0.625, 0.745], lampBack: [1.8, 0.76, 0.93], paints: USUAL,
  },
  { // estate, the usual family car here
    roof: [[-2.2, 0.56], [-2.1, 0.7], [-1.8, 0.85], [-1.1, 0.96], [-0.88, 1.01], [-0.15, 1.39], [0.4, 1.46], [1.6, 1.45], [2.1, 1.38], [2.38, 1.02], [2.44, 0.88], [2.47, 0.6]],
    plan: [[-2.2, 0.54], [-2.1, 0.74], [-1.85, 0.85], [-1.25, 0.9], [0.8, 0.905], [1.9, 0.88], [2.3, 0.82], [2.47, 0.68]], belt: 0.93, tall: 1.46, wheels: [-1.36, 1.42], wheel: 0.32,
    glass: { base: 0.965, front: -0.84, lean: 1.8, back: 2.2, rake: 0.6, pillars: [[0.24, 0.33], [1.16, 1.25]] }, screen: [-0.86, -0.2], rear: [2.02, 2.36], seams: [-0.78, 0.285, 1.2], lampFront: [-1.72, 0.61, 0.73], lampBack: [2.2, 0.74, 0.98], paints: USUAL,
  },
  { // tall family car
    roof: [[-2.12, 0.7], [-2.04, 0.88], [-1.75, 1.02], [-1.08, 1.12], [-0.86, 1.17], [-0.18, 1.58], [0.35, 1.66], [1.3, 1.63], [1.75, 1.52], [2.06, 1.14], [2.13, 0.98], [2.16, 0.7]],
    plan: [[-2.12, 0.6], [-2.04, 0.78], [-1.78, 0.88], [-1.2, 0.92], [0.8, 0.925], [1.6, 0.9], [2, 0.84], [2.16, 0.7]], belt: 1.08, tall: 1.66, wheels: [-1.32, 1.32], wheel: 0.36,
    glass: { base: 1.115, front: -0.82, lean: 1.6, back: 1.82, rake: 0.7, pillars: [[0.24, 0.33], [1.12, 1.18]] }, screen: [-0.84, -0.22], rear: [1.7, 2.04], seams: [-0.76, 0.285, 1.14], lampFront: [-1.66, 0.76, 0.88], lampBack: [1.88, 0.86, 1.08], paints: [0x15161a, 0x8a8d90, 0xc9c8c3, 0x2a3a35, 0x3d2a26, 0x24344c],
  },
  { // delivery van
    roof: [[-2.4, 0.62], [-2.32, 0.86], [-2.05, 1.06], [-1.62, 1.18], [-1.45, 1.24], [-0.75, 1.82], [-0.2, 1.97], [1.4, 1.98], [2.36, 1.95], [2.46, 1.86], [2.49, 1], [2.51, 0.6]],
    plan: [[-2.4, 0.62], [-2.3, 0.8], [-2, 0.9], [-1.4, 0.945], [0.8, 0.95], [2.2, 0.94], [2.45, 0.9], [2.51, 0.84]], belt: 1.16, tall: 1.98, wheels: [-1.55, 1.42], wheel: 0.34,
    glass: { base: 1.2, front: -1.4, lean: 1.05, back: -0.02, rake: 0, pillars: [] }, screen: [-1.42, -0.72], rear: [2.38, 2.5], seams: [-1.2, 0.02, 1.25], lampFront: [-1.98, 0.78, 0.94], lampBack: [2.3, 0.8, 1.16], paints: [0xcfd0cd, 0xcfd0cd, 0xc4c5c2, 0x8a8d90, 0x31445c, 0x6a2a22],
  },
];

/** Panels, glass and lights are drawn in the shader; here are only the hull, the wheels and the mirrors. */
function carGeometry(form: Form): THREE.BufferGeometry {
  const { roof, plan, belt, tall, wheels, wheel } = form, first = roof[0][0], end = roof.at(-1)![0], floor: [number, number][] = [[first, 0.32], [first + 0.28, 0.2], [end - 0.27, 0.22], [end, 0.36]];
  const at = [...new Set([...roof.map(([z]) => z), first + 0.03, -1.45, -0.6, -0.35, 0.05, 0.75, end - 0.12])].sort((a, b) => a - b);
  const body = loft(at.map((z) => {
    const w = curve(plan, z), t = curve(roof, z), f = curve(floor, z), line = Math.min(belt, t - 0.05), cabin = THREE.MathUtils.smoothstep(t, belt + 0.06, belt + 0.41);
    const lean = (y: number) => w * (0.965 - cabin * (tall > 1.9 ? 0.13 : 0.27) * THREE.MathUtils.clamp((y - belt) / (tall - belt), 0, 1)), shoulder = line + (t - line) * 0.62;
    return { z, outline: [[0, f], [w * 0.88, f], [w * 0.97, f + 0.09], [w, (f + line) * 0.52], [w * 0.985, line - 0.07], [lean(line), line], [lean(shoulder), shoulder], [lean(t - 0.045) * 0.985, t - 0.045], [lean(t) * 0.86, t - 0.012], [w * 0.36, t + 0.006], [0, t + 0.01]] as [number, number][] };
  }));
  const tag = (g: THREE.BufferGeometry, kind: number) => {
    const count = g.attributes.position.count;
    g.deleteAttribute('uv');
    if (!g.attributes.top) g.setAttribute('top', new THREE.BufferAttribute(new Float32Array(count), 1));
    return mark(g, 'kind', kind);
  };
  const parts = [tag(body, 0), tag(box(1.3, 0.5, end - first - 0.7, 0, 0.5, (first + end) / 2), 1)];
  for (const side of [-1, 1]) {
    for (const z of wheels) parts.push(tag(new THREE.CylinderGeometry(wheel, wheel, 0.2, 14).rotateZ(Math.PI / 2).translate(side * 0.8, wheel, z), 2));
    parts.push(tag(box(0.17, 0.12, 0.1, side * 0.99, belt + 0.05, form.glass.front + 0.08), 3));
  }
  return mergeGeometries(parts)!;
}

/** `aState`: freshly washed, driving, braking, metres rolled. */
function carMaterial(form: Form) {
  const f = (v: number) => v.toFixed(3), { glass, wheels, wheel, screen, rear, lampFront, lampBack } = form, first = form.roof[0][0], end = form.roof.at(-1)![0];
  const material = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.3, envMapIntensity: 1.2 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float top, kind, flash; attribute vec4 aState; varying float vTop, vKind, vFlash; varying vec4 vState; varying vec3 vAt, vOut;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTop = top; vKind = kind; vFlash = flash; vState = aState; vAt = position; vOut = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vTop, vKind, vFlash; varying vec4 vState; varying vec3 vAt, vOut;
        float shine = 0.0, matte = 0.0, lampFront = 0.0, lampBack = 0.0, blink = 0.0;
        float inside(float v, float a, float b) { float w = fwidth(v) + 1e-4; return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
        float line(float v, float at) { float w = max(fwidth(v), 0.004); return 1.0 - smoothstep(0.004, 0.004 + w * 1.4, abs(v - at)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 n = normalize(vOut); float ax = abs(vAt.x), y = vAt.y, z = vAt.z;
        vec2 hub = vec2(z - (z < 0.0 ? ${f(wheels[0])} : ${f(wheels[1])}), y - ${f(wheel)});
        if (vKind > 1.5 && vKind < 2.5) {
          float r = length(hub) / ${f(wheel / 0.315)}, spokes = smoothstep(-0.25, 0.1, cos((atan(hub.y, hub.x) + vState.w / ${f(wheel)}) * 5.0));
          // At speed the spokes blur into a grey disc.
          spokes = mix(spokes, 0.55, clamp(vState.y * 0.0 + abs(fwidth(vState.w)), 0.0, 1.0));
          float rim = 1.0 - smoothstep(0.2, 0.207, r);
          diffuseColor.rgb = mix(vec3(0.012), mix(vec3(0.03), vec3(0.42), max(spokes, smoothstep(0.17, 0.18, r))), rim * step(0.5, abs(n.x)));
          matte = 1.0 - rim;
        } else if (vKind > 0.5 && vKind < 1.5) { diffuseColor.rgb = vec3(0.008); matte = 1.0; }
        else if (vKind < 0.5) {
          if (length(hub) < ${f(wheel + 0.055)} && ax > 0.5) discard;
          float side = smoothstep(0.45, 0.6, abs(n.x));
          float slantA = z - (${f(glass.front)} + (y - ${f(glass.base)}) * ${f(glass.lean)}), slantC = (${f(glass.back)} - (y - ${f(glass.base)}) * ${f(glass.rake)}) - z;
          float pane = side * inside(y, ${f(glass.base)}, vTop - 0.085) * step(0.0, slantA) * step(0.0, slantC)${glass.pillars.map(([a, b]) => ` * (1.0 - inside(z, ${f(a)}, ${f(b)}))`).join('')};
          float screen = (1.0 - side) * step(${f(form.belt + 0.06)}, y) * (1.0 - smoothstep(0.61, 0.62, ax)) * max(inside(z, ${f(screen[0])}, ${f(screen[1])}) * step(0.2, -n.z), inside(z, ${f(rear[0])}, ${f(rear[1])}) * step(0.35, n.z) * step(y, vTop + 0.5));
          shine = max(pane, screen);
          float seams = side * inside(y, 0.3, ${f(glass.base)}) * max(max(line(z, ${f(form.seams[0])}), line(z, ${f(form.seams[1])})), line(z, ${f(form.seams[2])})) + (1.0 - side) * step(z, ${f(screen[0] - 0.08)}) * line(ax, 0.68) + side * inside(z, ${f(first + 0.2)}, ${f(form.seams[0])}) * line(y, ${f(form.belt - 0.14)});
          float handle = side * inside(y, ${f(form.belt - 0.15)}, ${f(form.belt - 0.125)}) * max(inside(z, ${f(form.seams[1] - 0.24)}, ${f(form.seams[1] - 0.09)}), inside(z, ${f(form.seams[2] - 0.25)}, ${f(form.seams[2] - 0.1)}));
          float low = ${f(lampFront[1])};
          float plastic = max(1.0 - smoothstep(0.29, 0.3, y), step(z, ${f(first + 0.18)}) * max(inside(y, 0.36, 0.47) * step(ax, 0.62), inside(y, low - 0.01, low + 0.045) * step(ax, 0.34)));
          vec3 paint = mix(diffuseColor.rgb, diffuseColor.rgb * 0.25, clamp(seams + handle * 0.7, 0.0, 1.0));
          paint = mix(paint, vec3(0.012), plastic); matte = plastic;
          paint = mix(paint, vec3(0.012, 0.014, 0.016), shine);
          lampFront = step(z, ${f(lampFront[0])}) * inside(y, low, ${f(lampFront[2])}) * inside(ax, 0.42, 0.88);
          lampBack = step(${f(lampBack[0])}, z) * inside(y, ${f(lampBack[1])}, ${f(lampBack[2])}) * inside(ax, 0.56, 0.93);
          blink = max(lampFront * step(0.68, ax), lampBack * step(y, ${f((lampBack[1] + lampBack[2]) / 2 - 0.03)}));
          paint = mix(paint, vec3(0.55, 0.57, 0.6), lampFront); paint = mix(paint, vec3(0.28, 0.006, 0.008), lampBack);
          float plate = max(step(z, ${f(first + 0.1)}), step(${f(end - 0.1)}, z)) * inside(ax, -0.1, 0.26) * inside(y, 0.49, 0.59);
          diffuseColor.rgb = mix(paint, vec3(0.75), plate);
          // Street dust on everything that was not just washed.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.14, 0.12), (1.0 - vState.x) * (0.14 + 0.28 * (1.0 - smoothstep(0.2, 0.75, y))));
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(mix(roughnessFactor, 0.08, vState.x), 0.85, matte), 0.06, max(shine, max(lampFront, lampBack)));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = (metalnessFactor + vState.x * 0.15) * (1.0 - max(matte, shine));')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(7.0, 2.6, 0.12) * blink * vFlash + vState.y * (vec3(3.4, 3.1, 2.5) * lampFront * (1.0 - step(0.68, abs(vAt.x))) + vec3(1.1, 0.02, 0.012) * lampBack * (0.55 + vState.z * 3.0));`);
  };
  return material;
}

/** Bucket and puddle next to a washed car. */
function bucketGeometry() {
  return join([piece(tube(0.17, 0.13, 0.28, 1.15, 0.14, -1.2, 10), 0x2f7fc1), piece(tube(0.15, 0.15, 0.02, 1.15, 0.27, -1.2, 10), 0xf4f7f7),
    piece(tube(0.07, 0.07, 0.03, 1.3, 0.02, -0.9, 7), 0xf4f7f7), piece(tube(0.05, 0.05, 0.03, 1.05, 0.02, -0.8, 7), 0xf4f7f7)]);
}

const PARKED = 220, SHOWN = 420;

/** Parked and driving cars together, one draw call per body style. */
export class Cars {
  readonly group = new THREE.Group();
  readonly cars: Car[];
  readonly traffic: Traffic;
  private readonly forms: { geometry: THREE.BufferGeometry; mesh: THREE.InstancedMesh; state: THREE.InstancedBufferAttribute; flash: THREE.InstancedBufferAttribute; parked: Car[] }[];
  private readonly driving = new Map<number, Car>();
  private readonly buckets: NearInstances<Car>; private readonly covered: NearInstances<Car>;
  private readonly sparkles: THREE.Points; private readonly time = { value: 0 };
  private readonly color = new THREE.Color(); private lastX = Infinity; private lastZ = Infinity; private shown: Car[] = [];

  constructor(spots: CarSpot[], models: Models, traffic: Traffic) {
    this.traffic = traffic;
    this.cars = spots.map((spot, id) => { const shape = id % 7 === 3 ? 3 : id % 3, paints = FORMS[shape].paints; return { ...spot, id, shape, color: spot.washed ? spot.color : paints[(id * 7) % paints.length], alarm: 0, moving: false, speed: 0, braking: false, rolled: 0, stains: [], washIn: 0, rewashed: false }; });
    this.forms = FORMS.map((form) => {
      const geometry = carGeometry(form), own = geometry.clone(), state = new THREE.InstancedBufferAttribute(new Float32Array(SHOWN * 4), 4), flash = new THREE.InstancedBufferAttribute(new Float32Array(SHOWN), 1);
      own.setAttribute('aState', state); own.setAttribute('flash', flash);
      const mesh = new THREE.InstancedMesh(own, carMaterial(form), SHOWN);
      for (let i = 0; i < SHOWN; i++) mesh.setColorAt(i, this.color.set(0xffffff));
      mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return { geometry, mesh, state, flash, parked: [] };
    });
    this.covered = new NearInstances(models.geometry.coveredCar, models.material, this.cars.filter((car) => car.covered), 140, (car, i, mesh) => mesh.setMatrixAt(i, standing(car.x, car.y, car.z, car.yaw, car.pitch, car.roll)));
    this.group.add(this.covered.mesh);
    const washed = this.cars.filter((car) => car.washed && car.owner);
    this.buckets = new NearInstances(bucketGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }), washed, 120,
      (car, i, mesh) => mesh.setMatrixAt(i, standing(car.x, car.y, car.z, car.yaw)));
    this.sparkles = sparkles(this.cars.filter((car) => car.washed), this.time);
    this.group.add(this.buckets.mesh, this.sparkles);
  }

  /** Every car close enough to matter, parked or not. */
  near(): readonly Car[] { return this.shown; }
  geometry(car: Car) { return this.forms[car.shape].geometry; }

  /** `clean` is told about cars whose owner has finished washing them again. */
  update(dt: number, player: { x: number; y: number; z: number }, blocked: Parameters<Traffic['update']>[2], clean: (car: Car) => void) {
    this.time.value += dt;
    const { x, z } = player;
    this.traffic.update(dt, player, blocked);
    this.buckets.update(x, z); this.covered.update(x, z);
    if (Math.hypot(x - this.lastX, z - this.lastZ) > 20) {
      this.lastX = x; this.lastZ = z;
      for (const form of this.forms) form.parked = [];
      for (const car of this.cars) if (!car.covered && (car.x - x) ** 2 + (car.z - z) ** 2 < PARKED ** 2) this.forms[car.shape].parked.push(car);
      for (const { mesh, state, parked } of this.forms) parked.forEach((car, i) => { mesh.setMatrixAt(i, standing(car.x, car.y, car.z, car.yaw, car.pitch, car.roll)); mesh.setColorAt(i, this.color.set(car.color)); state.setXYZW(i, car.washed ? 1 : 0, 0, 0, 0); });
    }
    this.shown = [...this.forms.flatMap((form) => form.parked), ...this.covered.shown];
    for (const car of this.shown) {
      if (car.alarm > 0) car.alarm -= dt;
      if (car.washIn > 0 && (car.washIn -= dt) <= 0) { clean(car); car.stains = []; car.rewashed = true; }
    }
    this.follow(dt);
    for (const { mesh, state, flash, parked } of this.forms) {
      let i = 0;
      for (const car of parked) flash.array[i++] = car.alarm > 0 && (car.alarm * 2.6) % 1 > 0.5 ? 1 : 0;
      for (const car of this.driving.values()) if (this.forms[car.shape].mesh === mesh && i < SHOWN) {
        mesh.setMatrixAt(i, standing(car.x, car.y, car.z, car.yaw, car.pitch)); mesh.setColorAt(i, this.color.set(car.color));
        state.setXYZW(i, 0.25, 1, car.braking ? 1 : 0, car.rolled); flash.array[i++] = car.alarm > 0 && (car.alarm * 2.6) % 1 > 0.5 ? 1 : 0;
        this.shown.push(car);
      }
      mesh.count = i; mesh.visible = i > 0;
      mesh.instanceMatrix.needsUpdate = state.needsUpdate = flash.needsUpdate = mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** Keeps one lasting record per driving car, so stains and alarms stay with it. */
  private follow(dt: number) {
    const present = new Set<number>();
    for (const d of this.traffic.cars) {
      present.add(d.id);
      let car = this.driving.get(d.id);
      if (!car) { const shape = d.shape % FORMS.length, paints = FORMS[shape].paints; car = { x: d.x, y: d.y, z: d.z, yaw: d.yaw, pitch: 0, roll: 0, washed: false, covered: false, owner: null, color: paints[d.color % paints.length], id: 100000 + d.id, shape, alarm: 0, moving: true, speed: 0, braking: false, rolled: 0, stains: [], washIn: 0, rewashed: false }; this.driving.set(d.id, car); }
      car.x = d.x; car.y = d.y; car.z = d.z; car.yaw = d.yaw; car.pitch = d.pitch; car.speed = d.speed; car.braking = d.braking; car.rolled = d.rolled % 1000;
      if (car.alarm > 0) car.alarm -= dt;
    }
    for (const id of this.driving.keys()) if (!present.has(id)) this.driving.delete(id);
  }

  matrix(car: Car) { return standing(car.x, car.y, car.z, car.yaw, car.pitch, car.roll).clone(); }

  startAlarm(car: Car, seconds = 9) { car.alarm = seconds; }

  trace(s: Segment): { contact: Contact; car: Car } | null {
    let found: { contact: Contact; car: Car } | null = null;
    for (const car of this.shown) {
      if (Math.abs(car.x - s.x1) > 7 || Math.abs(car.z - s.z1) > 7) continue;
      const { roof, belt, tall, glass } = FORMS[car.shape], front = roof[0][0], back = roof.at(-1)![0], sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
      // Two boxes: the body, and the cabin set back on top of it.
      const part = (from: number, to: number, height: number, half: number) => { const middle = (from + to) / 2; return hitBox(s, car.x - sin * middle, car.y, car.z + cos * middle, car.yaw, half, height, (to - from) / 2); };
      for (const contact of [part(front, back, belt, 1), part(glass.front + 0.3, back - 0.25, tall, 0.8)])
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
