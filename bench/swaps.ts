import * as THREE from 'three';
import type { City } from '../src/city/load.ts';
import type { PhotoMesh } from '../src/city/photo/photo-mesh.ts';
import type { MeshSource } from '../src/city/photo/tree.ts';

const REACH = 120, STEP = 6;
interface Drawn { tile: { index: number; depth: number; column: number; row: number; center: THREE.Vector3; radius: number } }
export interface Swap { from: number; to: number; share: number; away: number; faded: boolean }

/**
 * Looks at points on the ground within 120 m of the pigeon and notes which tile draws each of them.
 * When that tile changes while the point stays in view, it is a swap. One pair of tiles in one frame counts once.
 */
export class SwapCounter {
  private before = new Map<number, Drawn['tile']>(); private readonly point = new THREE.Vector3(); private readonly view = new THREE.Matrix4();
  private readonly photo: PhotoMesh; private readonly city: City;
  constructor(city: City) { this.city = city; this.photo = city.photo; }

  look(at: THREE.Vector3, camera: THREE.PerspectiveCamera): Swap[] {
    const { masks, fading } = this.photo as unknown as { masks: Map<Drawn, Uint32Array>; fading?: Set<number> };
    const { angle, u, v, side } = (this.photo.tree as unknown as { source: MeshSource }).source.bundle.grid, cos = Math.cos(angle), sin = Math.sin(angle);
    const near = [...masks].filter(([{ tile }]) => tile.center.distanceTo(at) - tile.radius < REACH + 20).sort((a, b) => b[0].tile.depth - a[0].tile.depth);
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const now = new Map<number, Drawn['tile']>(), swaps = new Map<string, Swap>();
    let seen = 0;
    for (let x = Math.ceil((at.x - REACH) / STEP); x * STEP < at.x + REACH; x++) for (let z = Math.ceil((at.z - REACH) / STEP); z * STEP < at.z + REACH; z++) {
      const px = x * STEP, pz = z * STEP, away = Math.hypot(px - at.x, pz - at.z);
      if (away > REACH) continue;
      this.point.set(px, this.city.heights.surface(px, pz), pz).applyMatrix4(this.view);
      if (Math.abs(this.point.x) > 1 || Math.abs(this.point.y) > 1 || this.point.z > 1) continue;
      const a = px * cos - pz * sin - u, b = -pz * cos - px * sin - v;
      const owner = near.find(([{ tile }, mask]) => {
        const s = side * 2 ** (10 - tile.depth), c = Math.floor((a / s - tile.column) * 16), r = Math.floor((b / s - tile.row) * 16);
        return c >= 0 && r >= 0 && c < 16 && r < 16 && (mask[(r * 16 + c) >> 5] >> ((r * 16 + c) & 31)) & 1;
      })?.[0].tile;
      if (!owner) continue;
      const key = (x + 5000) * 10000 + z + 5000, old = this.before.get(key);
      now.set(key, owner); seen++;
      if (old && old !== owner) {
        const name = `${old.index}>${owner.index}`, swap = swaps.get(name);
        if (swap) { swap.share++; swap.away = Math.min(swap.away, away); } else swaps.set(name, { from: old.depth, to: owner.depth, share: 1, away, faded: fading?.has(owner.index) || fading?.has(old.index) || false });
      }
    }
    this.before = now;
    for (const s of swaps.values()) s.share /= seen;
    return [...swaps.values()];
  }
}
