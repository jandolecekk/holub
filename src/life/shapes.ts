import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** One painted piece of a model, ready to be merged. */
export function piece(geometry: THREE.BufferGeometry, color: number, place?: (g: THREE.BufferGeometry) => void): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  place?.(g);
  const c = new THREE.Color(color), count = g.attributes.position.count, colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Marks every corner of a piece with one number, for the shaders. */
export function mark(g: THREE.BufferGeometry, name: string, value: number) {
  g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(value), 1));
  return g;
}

/** One model from many pieces. Shared corners are stored once, which makes crowds about twice as cheap. */
export const join = (parts: THREE.BufferGeometry[]) => mergeVertices(mergeGeometries(parts)!);

export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
export const tube = (top: number, bottom: number, h: number, x = 0, y = 0, z = 0, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides).translate(x, y, z);
export const ball = (r: number, x = 0, y = 0, z = 0, detail = 8) => new THREE.SphereGeometry(r, detail, Math.max(4, Math.round(detail * 0.7))).translate(x, y, z);

const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
const position = new THREE.Vector3(), size = new THREE.Vector3();

/** Matrix for something standing at a spot. Yaw follows the pigeon: 0 looks north, positive turns right. */
export function standing(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, scale = 1): THREE.Matrix4 {
  return matrix.compose(position.set(x, y, z), rotation.setFromEuler(euler.set(pitch, -yaw, roll)), size.setScalar(scale));
}

/** Draws only the things near the pigeon, all with one draw call. */
export class NearInstances<T extends { x: number; z: number }> {
  readonly mesh: THREE.InstancedMesh;
  readonly shown: T[] = [];
  private readonly items: T[]; private readonly reach: number;
  private readonly write: (item: T, index: number, mesh: THREE.InstancedMesh) => void;
  private lastX = Infinity; private lastZ = Infinity;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, items: T[], reach: number, write: (item: T, index: number, mesh: THREE.InstancedMesh) => void) {
    this.items = items; this.reach = reach; this.write = write;
    this.mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length));
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  update(x: number, z: number, force = false): boolean {
    if (!force && Math.hypot(x - this.lastX, z - this.lastZ) < 20) return false;
    this.lastX = x; this.lastZ = z;
    this.shown.length = 0;
    for (const item of this.items) if ((item.x - x) ** 2 + (item.z - z) ** 2 < this.reach ** 2) { this.write(item, this.shown.length, this.mesh); this.shown.push(item); }
    this.mesh.count = this.shown.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    return true;
  }
}
