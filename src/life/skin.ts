import * as THREE from 'three';
import type { Contact } from './ballistics.ts';

export interface Patch { point: THREE.Vector3; normal: THREE.Vector3; /** Corners of the triangles around the point, in world space. */ corners: Float32Array }

/** How far the visible surface may be from the height field. */
const REACH = 2.2;

/**
 * Finds the piece of the visible city around a landing spot, whatever meshes the city is made of.
 * Runs once per landing. It reads triangles straight from what is on screen, so stains lie on real roofs, trees and statues.
 */
export class Skin {
  private readonly scene: THREE.Scene;
  private readonly ignore: THREE.Object3D;
  private readonly hides?: (x: number, y: number, z: number) => boolean;

  /**
   * `hides` tells where the photographed city is cut away because something rebuilt stands there. Meshes under an
   * object with `userData.near === true` are that rebuilt part and are always read whole.
   */
  constructor(scene: THREE.Scene, ignore: THREE.Object3D, hides?: (x: number, y: number, z: number) => boolean) { this.scene = scene; this.ignore = ignore; this.hides = hides; }

  patch(c: Contact, path: THREE.Vector3, size: number): Patch | null {
    const half = REACH + size, box = new THREE.Box3(new THREE.Vector3(c.x - half, c.y - half, c.z - half), new THREE.Vector3(c.x + half, c.y + half, c.z + half));
    const shown: THREE.Mesh[] = [], hidden: THREE.Mesh[] = [];
    const visit = (object: THREE.Object3D, visible: boolean) => {
      if (object === this.ignore) return;
      const mesh = object as THREE.Mesh, seen = visible && object.visible;
      if (mesh.isMesh && !(object as THREE.InstancedMesh).isInstancedMesh && isCity(mesh)) (seen ? shown : hidden).push(mesh);
      for (const child of object.children) visit(child, seen);
    };
    for (const child of this.scene.children) visit(child, true);
    const near: number[] = [];
    for (const mesh of shown) this.read(mesh, box, near);
    const patch = settle(near, c, path, REACH);
    if (patch) return patch;
    // Right below the pigeon the city is out of view, and a streamed city hides those tiles. The smallest tile is the sharpest.
    const reachOf = (mesh: THREE.Mesh) => mesh.geometry.boundingSphere!.radius;
    for (const mesh of hidden.sort((p, q) => reachOf(p) - reachOf(q))) {
      near.length = 0;
      this.read(mesh, box, near);
      const found = settle(near, c, path, REACH);
      if (found) return found;
    }
    return null;
  }

  /** Adds the triangles of a mesh, without those that are cut away on screen. */
  private read(mesh: THREE.Mesh, box: THREE.Box3, out: number[]) {
    const from = out.length;
    collect(mesh, box, out);
    if (!this.hides || out.length === from || isNear(mesh)) return;
    let to = from;
    for (let i = from; i < out.length; i += 9) {
      if (this.hides((out[i] + out[i + 3] + out[i + 6]) / 3, (out[i + 1] + out[i + 4] + out[i + 7]) / 3, (out[i + 2] + out[i + 5] + out[i + 8]) / 3)) continue;
      for (let k = 0; k < 9; k++) out[to++] = out[i + k];
    }
    out.length = to;
  }
}

function isNear(object: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (o.userData.near === true) return true;
  return false;
}

/** The same for one known model, such as a parked car. */
export function patchOn(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, c: Contact, path: THREE.Vector3, size: number): Patch | null {
  const half = 1.2 + size, near: number[] = [], mesh = new THREE.Mesh(geometry);
  mesh.matrixWorld.copy(matrix);
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  collect(mesh, new THREE.Box3(new THREE.Vector3(c.x - half, c.y - half, c.z - half), new THREE.Vector3(c.x + half, c.y + half, c.z + half)), near);
  return settle(near, c, path, 1.2);
}

function settle(near: number[], c: Contact, path: THREE.Vector3, reach: number): Patch | null {
  // The first triangle along the way down is where it really lands.
  const direction = path.clone().normalize(), ray = new THREE.Ray(new THREE.Vector3(c.x, c.y, c.z).addScaledVector(direction, -reach), direction);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), hit = new THREE.Vector3(), point = new THREE.Vector3(), normal = new THREE.Vector3();
  let best = reach * 2;
  for (let i = 0; i < near.length; i += 9) {
    a.fromArray(near, i); b.fromArray(near, i + 3); d.fromArray(near, i + 6);
    if (!ray.intersectTriangle(a, b, d, false, hit)) continue;
    const distance = hit.distanceTo(ray.origin);
    if (distance < best) { best = distance; point.copy(hit); normal.copy(b.sub(a).cross(d.sub(a)).normalize()); }
  }
  if (best >= reach * 2) return null;
  if (normal.dot(direction) > 0) normal.negate();
  return { point, normal, corners: Float32Array.from(near) };
}

/** Skips the sky, the water effects and small things such as the pigeon itself. */
function isCity(mesh: THREE.Mesh): boolean {
  if (!mesh.layers.isEnabled(0)) return false; // rough shapes only the sun sees
  const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
  if (material.transparent || material.side === THREE.BackSide || !material.depthWrite) return false;
  if (!mesh.geometry?.attributes.position) return false;
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  const radius = mesh.geometry.boundingSphere!.radius * mesh.matrixWorld.getMaxScaleOnAxis();
  return radius > 3 && radius < 5000;
}

const inverse = new THREE.Matrix4(), corner = new THREE.Vector3(), local = new THREE.Box3(), sphere = new THREE.Sphere();

function collect(mesh: THREE.Mesh, box: THREE.Box3, out: number[]) {
  const { geometry } = mesh, position = geometry.attributes.position, index = geometry.index;
  if (!position || !sphere.copy(geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld).intersectsBox(box)) return;
  local.copy(box).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
  const { min, max } = local, count = index ? index.count : position.count, order = index?.array;
  // Plain float positions are read directly; packed ones go through the attribute, which unpacks them.
  const plain = position instanceof THREE.BufferAttribute && position.array instanceof Float32Array && position.itemSize === 3 ? position.array : null;
  if (plain) {
    // The whole city can be one mesh, so this loop has to be quick.
    const p = plain, x0 = min.x, x1 = max.x, z0 = min.z, z1 = max.z, y0 = min.y, y1 = max.y;
    for (let t = 0; t + 2 < count; t += 3) {
      const a = (order ? order[t] : t) * 3, ax = p[a], b = (order ? order[t + 1] : t + 1) * 3, bx = p[b], c = (order ? order[t + 2] : t + 2) * 3, cx = p[c];
      if ((ax < x0 && bx < x0 && cx < x0) || (ax > x1 && bx > x1 && cx > x1)) continue;
      const az = p[a + 2], bz = p[b + 2], cz = p[c + 2];
      if ((az < z0 && bz < z0 && cz < z0) || (az > z1 && bz > z1 && cz > z1)) continue;
      const ay = p[a + 1], by = p[b + 1], cy = p[c + 1];
      if ((ay < y0 && by < y0 && cy < y0) || (ay > y1 && by > y1 && cy > y1)) continue;
      for (const i of [a, b, c]) { corner.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(mesh.matrixWorld); out.push(corner.x, corner.y, corner.z); }
    }
    return;
  }
  const X = (i: number) => position.getX(i);
  const Y = (i: number) => position.getY(i);
  const Z = (i: number) => position.getZ(i);
  for (let t = 0; t + 2 < count; t += 3) {
    const a = order ? order[t] : t, b = order ? order[t + 1] : t + 1, c = order ? order[t + 2] : t + 2;
    const ax = X(a), bx = X(b), cx = X(c);
    if ((ax < min.x && bx < min.x && cx < min.x) || (ax > max.x && bx > max.x && cx > max.x)) continue;
    const az = Z(a), bz = Z(b), cz = Z(c);
    if ((az < min.z && bz < min.z && cz < min.z) || (az > max.z && bz > max.z && cz > max.z)) continue;
    const ay = Y(a), by = Y(b), cy = Y(c);
    if ((ay < min.y && by < min.y && cy < min.y) || (ay > max.y && by > max.y && cy > max.y)) continue;
    for (const [x, y, z] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) { corner.set(x, y, z).applyMatrix4(mesh.matrixWorld); out.push(corner.x, corner.y, corner.z); }
  }
}

/**
 * Cuts the triangles to a square around the point and lays the stain picture over them.
 * Returns x, y, z, u, v per corner. `up` points to the top of the picture.
 */
export function drape(patch: Patch, up: THREE.Vector3, size: number): number[] {
  const { point, normal, corners } = patch, right = new THREE.Vector3().crossVectors(up, normal).normalize(), top = new THREE.Vector3().crossVectors(normal, right);
  const half = size / 2, out: number[] = [];
  for (let i = 0; i < corners.length; i += 9) {
    const ux = corners[i + 3] - corners[i], uy = corners[i + 4] - corners[i + 1], uz = corners[i + 5] - corners[i + 2];
    const vx = corners[i + 6] - corners[i], vy = corners[i + 7] - corners[i + 1], vz = corners[i + 8] - corners[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, facing = (nx * normal.x + ny * normal.y + nz * normal.z) / (Math.hypot(nx, ny, nz) || 1);
    if (Math.abs(facing) < 0.12) continue; // side-on, the picture would smear
    let shape: number[][] = [];
    for (let k = 0; k < 9; k += 3) {
      const x = corners[i + k] - point.x, y = corners[i + k + 1] - point.y, z = corners[i + k + 2] - point.z;
      shape.push([x * right.x + y * right.y + z * right.z, x * top.x + y * top.y + z * top.z, x * normal.x + y * normal.y + z * normal.z]);
    }
    for (const [axis, sign, limit] of [[0, 1, half], [0, -1, half], [1, 1, half], [1, -1, half], [2, 1, size * 0.6], [2, -1, size * 0.6]]) shape = cut(shape, axis, sign, limit);
    for (let k = 2; k < shape.length; k++) for (const [r, t, n] of [shape[0], shape[k - 1], shape[k]]) {
      const lift = n + 0.015;
      out.push(point.x + right.x * r + top.x * t + normal.x * lift, point.y + right.y * r + top.y * t + normal.y * lift, point.z + right.z * r + top.z * t + normal.z * lift, r / size + 0.5, t / size + 0.5);
    }
  }
  return out;
}

function cut(shape: number[][], axis: number, sign: number, limit: number): number[][] {
  const out: number[][] = [];
  shape.forEach((p, i) => {
    const q = shape[(i + shape.length - 1) % shape.length], a = limit - q[axis] * sign, b = limit - p[axis] * sign;
    if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push(q.map((v, k) => v + (p[k] - v) * t)); }
    if (b >= 0) out.push(p);
  });
  return out;
}
