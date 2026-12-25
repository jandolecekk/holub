import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TILE } from './textures.ts';
import type { Plumage } from './variants.ts';

/** Shapes and vertex colours of everything that is not a wing or tail feather. Posing lives in model.ts. */
const { lerp, smoothstep } = THREE.MathUtils;

/** Body from the tail to the shoulders: z, half width, height above and below the centre, centre height. */
const BODY = [
  [0.094, 0.0008, 0.0008, 0.0008, 0.009], [0.09, 0.007, 0.004, 0.0055, 0.009], [0.078, 0.0155, 0.0095, 0.0135, 0.0085], [0.06, 0.0265, 0.0175, 0.0245, 0.006], [0.04, 0.0365, 0.0265, 0.0345, 0.0035],
  [0.015, 0.0445, 0.035, 0.0425, 0.001], [-0.01, 0.0475, 0.0385, 0.046, 0], [-0.032, 0.0462, 0.0385, 0.0455, 0.0008], [-0.05, 0.0418, 0.036, 0.0412, 0.0025],
];
const AROUND = 40, STATIC = 24, NECK = 26, REPEAT = 2;

/** Body and neck in one skin. The neck part is rebuilt every frame to meet the head, so no joint ever shows. */
export class Torso {
  readonly geometry = new THREE.BufferGeometry();
  private readonly position: Float32Array; private readonly normal: Float32Array;
  private readonly start = new THREE.Vector3(0, 0.0025, -0.05); private readonly end = new THREE.Vector3(); private readonly leave = new THREE.Vector3(); private readonly arrive = new THREE.Vector3();
  private readonly at = new THREE.Vector3(); private readonly tangent = new THREE.Vector3(); private readonly side = new THREE.Vector3(); private readonly over = new THREE.Vector3(); private readonly turned = new THREE.Vector3();

  constructor(plumage: Plumage) {
    const BACK = new THREE.Color(plumage.back), BELLY = new THREE.Color(plumage.belly), RUMP = new THREE.Color(plumage.rump), CHEST = new THREE.Color(plumage.breast), THROAT = new THREE.Color(plumage.neck), HEAD = new THREE.Color(plumage.head);
    const rings = STATIC + NECK, count = (rings + 1) * (AROUND + 1), index: number[] = [];
    this.position = new Float32Array(count * 3); this.normal = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3), sheen = new Float32Array(count * 2), uv = new Float32Array(count * 2), color = new THREE.Color();
    const shape = new THREE.CatmullRomCurve3(BODY.map(([z, w, u]) => new THREE.Vector3(z, w, u))), rest = new THREE.CatmullRomCurve3(BODY.map(([z, , , d, y]) => new THREE.Vector3(z, d, y)));
    let along = 0, before = 0;
    for (let j = 0, v = 0; j <= rings; j++) {
      const inNeck = Math.max(0, (j - STATIC) / NECK), a = shape.getPoint(Math.min(1, j / STATIC)), b = rest.getPoint(Math.min(1, j / STATIC));
      const width = inNeck ? girth(inNeck, 1)[0] : Math.max(0.0006, a.y), place = inNeck ? -0.05 - inNeck * 0.07 : a.x;
      // Feathers keep their shape: a thinner ring carries smaller ones.
      if (j) along -= (Math.abs(place - before) * REPEAT) / (Math.PI * 2 * Math.max(width, 0.012)) * 1.15;
      before = place;
      for (let i = 0; i <= AROUND; i++, v++) {
        const angle = (i / AROUND) * Math.PI * 2, up = Math.cos(angle);
        if (!inNeck) this.position.set([Math.sin(angle) * width, b.z + up * Math.max(0.0006, up > 0 ? a.z : b.y), a.x], v * 3);
        color.copy(BELLY).lerp(BACK, smoothstep(up, -0.3, 0.45));
        color.lerp(RUMP, smoothstep(place, 0.02, 0.034) * (1 - smoothstep(place, 0.064, 0.08)) * smoothstep(up, 0.1, 0.55));
        color.lerp(CHEST, smoothstep(-place, 0.018, 0.062)).lerp(THROAT, smoothstep(inNeck, 0.12, 0.45)).lerp(HEAD, smoothstep(inNeck, 0.78, 0.98));
        colors.set([color.r, color.g, color.b], v * 3);
        // Purple gloss on the upper breast, green up the neck, plain grey head.
        sheen.set([smoothstep(-place, 0.036, 0.066) * (1 - smoothstep(inNeck, 0.74, 0.94)) * (0.8 + 0.2 * up), 1 - smoothstep(inNeck, 0.12, 0.55)], v * 2);
        uv.set([(i / AROUND) * REPEAT, along], v * 2);
        if (j < rings && i < AROUND) index.push(v, v + 1, v + AROUND + 1, v + AROUND + 1, v + 1, v + AROUND + 2);
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normal, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.setAttribute('sheen', new THREE.BufferAttribute(sheen, 2));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geometry.setIndex(index);
    this.smooth(0, STATIC - 2);
  }

  follow(head: THREE.Object3D, stand: number) {
    const { start, end, leave, arrive, at, tangent, side, over, position } = this;
    head.updateMatrix();
    end.set(0, -0.004, 0.0035).applyMatrix4(head.matrix);
    const far = end.distanceTo(start);
    this.turned.set(0, -0.35, -1).normalize().transformDirection(head.matrix);
    arrive.copy(end).sub(start).normalize().addScaledVector(this.turned, 0.75).normalize().multiplyScalar(far * 0.95);
    leave.set(0, 0.12, -1).normalize().multiplyScalar(far * 0.95);
    for (let j = 1; j <= NECK; j++) {
      const t = j / NECK, t2 = t * t, t3 = t2 * t;
      at.copy(start).multiplyScalar(2 * t3 - 3 * t2 + 1).addScaledVector(leave, t3 - 2 * t2 + t).addScaledVector(end, 3 * t2 - 2 * t3).addScaledVector(arrive, t3 - t2);
      tangent.copy(start).multiplyScalar(6 * t2 - 6 * t).addScaledVector(leave, 3 * t2 - 4 * t + 1).addScaledVector(end, 6 * t - 6 * t2).addScaledVector(arrive, 3 * t2 - 2 * t).normalize();
      side.set(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
      over.crossVectors(side, tangent);
      const [w, u, d] = girth(t, stand);
      for (let i = 0, v = (STATIC + j) * (AROUND + 1) * 3; i <= AROUND; i++, v += 3) {
        const angle = (i / AROUND) * Math.PI * 2, x = Math.sin(angle) * w, cos = Math.cos(angle), y = cos * (cos > 0 ? u : d);
        position[v] = at.x + side.x * x + over.x * y; position[v + 1] = at.y + side.y * x + over.y * y; position[v + 2] = at.z + side.z * x + over.z * y;
      }
    }
    this.smooth(STATIC - 2, STATIC + NECK);
    this.geometry.attributes.position.needsUpdate = this.geometry.attributes.normal.needsUpdate = true;
  }

  /** Normals from the neighbouring points of the grid. */
  private smooth(from: number, to: number) {
    const p = this.position, n = this.normal, row = AROUND + 1, last = STATIC + NECK;
    for (let j = from; j <= to; j++) for (let i = 0; i <= AROUND; i++) {
      const a = (j * row + ((i + 1) % AROUND)) * 3, b = (j * row + ((i + AROUND - 1) % AROUND)) * 3, c = (Math.min(last, j + 1) * row + i) * 3, d = (Math.max(0, j - 1) * row + i) * 3;
      const ax = p[a] - p[b], ay = p[a + 1] - p[b + 1], az = p[a + 2] - p[b + 2], bx = p[c] - p[d], by = p[c + 1] - p[d + 1], bz = p[c + 2] - p[d + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, length = Math.hypot(x, y, z) || 1, v = (j * row + i) * 3;
      n[v] = x / length; n[v + 1] = y / length; n[v + 2] = z / length;
    }
  }
}

/** Half width and height above and below the middle of the neck, from the shoulders (0) to inside the skull (1). */
function girth(t: number, stand: number): [number, number, number] {
  // Stretched out in flight the neck is an even taper, drawn up it swells into a breast.
  const slim = lerp(t ** 1.25, smoothstep(t, 0, 0.8), stand);
  return [lerp(0.0418, 0.0138, slim), lerp(0.036, 0.0142, slim), lerp(0.0412, 0.0142, slim ** 0.85)];
}

/** Skull from the back to the base of the bill: z, half width, above, below, centre height. */
const SKULL = [
  [0.0165, 0.0006, 0.0006, 0.0006, -0.001], [0.0155, 0.0052, 0.0055, 0.0052, -0.001], [0.0115, 0.0107, 0.0113, 0.0108, -0.001], [0.005, 0.0142, 0.0149, 0.0143, -0.0008], [-0.002, 0.0152, 0.0158, 0.0149, -0.0005], [-0.009, 0.0143, 0.0148, 0.0135, -0.0006],
  [-0.0155, 0.0117, 0.0121, 0.0111, -0.0016], [-0.021, 0.0082, 0.0083, 0.0079, -0.003], [-0.0255, 0.0053, 0.005, 0.0053, -0.0043], [-0.0275, 0.003, 0.0026, 0.003, -0.0048], [-0.028, 0.0004, 0.0004, 0.0004, -0.0048],
];

export function skullGeometry(plumage: Plumage): THREE.BufferGeometry {
  const HEAD = new THREE.Color(plumage.head);
  const rings = 30, around = 32, shape = new THREE.CatmullRomCurve3(SKULL.map(([z, w, u]) => new THREE.Vector3(z, w, u))), rest = new THREE.CatmullRomCurve3(SKULL.map(([z, , , d, y]) => new THREE.Vector3(z, d, y)));
  const position: number[] = [], colors: number[] = [], sheen: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0, v = 0; j <= rings; j++) {
    const a = shape.getPoint(j / rings), b = rest.getPoint(j / rings);
    for (let i = 0; i <= around; i++, v++) {
      const angle = (i / around) * Math.PI * 2, up = Math.cos(angle), pale = 1 + 0.12 * smoothstep(-a.x, 0.012, 0.026);
      position.push(Math.sin(angle) * Math.max(0.0003, a.y), b.z + up * Math.max(0.0003, up > 0 ? a.z : b.y), a.x);
      colors.push(HEAD.r * pale, HEAD.g * pale, HEAD.b * pale); sheen.push(0, 0); uv.push((i / around) * REPEAT, (-j / rings) * 9 / TILE * REPEAT);
      if (j < rings && i < around) index.push(v, v + 1, v + around + 1, v + around + 1, v + 1, v + around + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('sheen', new THREE.Float32BufferAttribute(sheen, 2));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A round limb through points with a radius each: x, y, z, r. */
export function limb(points: number[][], flat = 1): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), sides = 10, rings = points.length * 4;
  const geometry = new THREE.TubeGeometry(path, rings, 1, sides), position = geometry.attributes.position, center = new THREE.Vector3();
  for (let j = 0, v = 0; j <= rings; j++) {
    const k = (j / rings) * (points.length - 1), i = Math.min(points.length - 2, Math.floor(k)), r = lerp(points[i][3], points[i + 1][3], k - i);
    path.getPointAt(j / rings, center);
    for (let s = 0; s <= sides; s++, v++) position.setXYZ(v, center.x + (position.getX(v) - center.x) * r, center.y + (position.getY(v) - center.y) * r * flat, center.z + (position.getZ(v) - center.z) * r);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Slim bill: the upper half overhangs with a small hook, a dark gape shows between the two. */
export function billGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    limb([[0, -0.0036, -0.022, 0.0044], [0, -0.0038, -0.029, 0.0034], [0, -0.0043, -0.036, 0.0025], [0, -0.0056, -0.0425, 0.0017], [0, -0.0082, -0.0462, 0.0003]], 0.82),
    limb([[0, -0.0068, -0.021, 0.0036], [0, -0.0071, -0.03, 0.0025], [0, -0.0073, -0.038, 0.0016], [0, -0.0072, -0.0432, 0.0003]], 0.7),
  ]);
}

/** The chalky swelling over the nostrils. */
export function cereGeometry(): THREE.BufferGeometry {
  return mergeGeometries([-1, 1].map((side) => new THREE.SphereGeometry(1, 16, 12).scale(0.0025, 0.0021, 0.0052).rotateX(-0.3).rotateY(side * 0.2).translate(side * 0.0018, 0.0001, -0.0288)));
}

/** An eyeball with the iris laid flat over the outward side. */
export function eyeGeometry(side: number): THREE.BufferGeometry {
  const r = 0.0047, geometry = new THREE.SphereGeometry(r, 24, 18), position = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) {
    const outward = position.getX(i) * side > 0 ? 1 : 1.4;
    uv.setXY(i, 0.5 + position.getZ(i) / (r * 1.8) * outward, 0.5 + position.getY(i) / (r * 1.8) * outward);
  }
  return geometry;
}

const TOES: [angle: number, length: number][] = [[0, 0.029], [0.62, 0.023], [-0.62, 0.023], [Math.PI, 0.0135]];

export function footGeometry(): THREE.BufferGeometry {
  return mergeGeometries(TOES.map(([angle, l]) => limb([[0, 0.002, 0.001, 0.0022], [0, 0.0012, -l * 0.3, 0.0018], [0, 0.0004, -l * 0.62, 0.0019], [0, 0, -l, 0.0012]]).rotateY(angle)));
}

export function clawGeometry(): THREE.BufferGeometry {
  return mergeGeometries(TOES.map(([angle, l]) => limb([[0, 0.0003, -l * 0.95, 0.0012], [0, 0.0004, -l - 0.003, 0.0008], [0, -0.0009, -l - 0.0058, 0.0001]]).rotateY(angle)));
}
