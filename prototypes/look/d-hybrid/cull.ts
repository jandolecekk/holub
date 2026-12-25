import * as THREE from 'three';
import { CELLS, type Survey } from './survey.ts';

interface Cut { data: Float32Array; side: number; cell: number; x0: number; z0: number }
type Text = Pick<THREE.Material, 'onBeforeCompile' | 'customProgramCacheKey'>;

/** What the materials looked like before anybody cut holes into them. */
export const remember = (tiles: THREE.Mesh[]) => new Map(tiles.map((t) => { const m = t.material as THREE.Material; return [t, { onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey } as Text]; }));

/**
 * Holes made with `discard` still cost: hidden triangles are drawn, and the graphics card cannot skip covered pixels of such a tile.
 * Triangles that are cut away completely leave here; tiles that nothing cuts get their old material back.
 */
export function cullTiles(tiles: THREE.Mesh[], old: Map<THREE.Mesh, Text>, cut: Cut, { area, cut: room }: Survey) {
  const note = { before: 0, after: 0, whole: 0, gone: 0 };
  const hidden = (x: number, y: number, z: number) => {
    let c = Math.floor((x - cut.x0) / cut.cell), r = Math.floor((z - cut.z0) / cut.cell);
    if (c >= 0 && r >= 0 && c < cut.side && r < cut.side) { const i = (r * cut.side + c) * 4, d = cut.data; if ((y > d[i] && y < d[i + 1]) || (d[i + 3] > 0 && Math.abs(y - d[i + 2]) < d[i + 3])) return true; }
    c = Math.floor(((x - area.x0) / area.side) * CELLS); r = Math.floor(((z - area.z0) / area.side) * CELLS);
    if (c < 0 || r < 0 || c >= CELLS || r >= CELLS) return false;
    const i = (r * CELLS + c) * 4; return y < room[i] && y > room[i + 1];
  };
  const touched = new Set<THREE.Mesh>();
  for (const mesh of tiles) {
    const g = mesh.geometry, p = g.attributes.position.array, from = g.index!.array, kept: number[] = [], { x, y, z } = mesh.position; let some = false;
    for (let t = 0; t < from.length; t += 3) {
      const a = from[t] * 3, b = from[t + 1] * 3, c = from[t + 2] * 3, size = Math.max(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]), Math.hypot(p[a] - p[c], p[a + 1] - p[c + 1], p[a + 2] - p[c + 2]), Math.hypot(p[c] - p[b], p[c + 1] - p[b + 1], p[c + 2] - p[b + 2]));
      // Dots at most 30 cm apart, so that no small opening is missed.
      const n = Math.min(40, Math.max(2, Math.ceil(size / 0.3))); let all = true;
      for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
        const u = i / n, v = j / n, w = 1 - u - v;
        if (hidden(p[a] * w + p[b] * u + p[c] * v + x, p[a + 1] * w + p[b + 1] * u + p[c + 1] * v + y, p[a + 2] * w + p[b + 2] * u + p[c + 2] * v + z)) some = true; else all = false;
      }
      if (!all) kept.push(from[t], from[t + 1], from[t + 2]);
    }
    note.before += from.length / 3; note.after += kept.length / 3;
    if (!some) { const m = mesh.material as THREE.Material; Object.assign(m, old.get(mesh)); m.needsUpdate = true; note.whole++; continue; }
    touched.add(mesh);
    if (!kept.length) { mesh.visible = false; note.gone++; continue; }
    if (kept.length === from.length) continue;
    const less = new THREE.BufferGeometry(); for (const [name, attribute] of Object.entries(g.attributes)) less.setAttribute(name, attribute);
    less.setIndex(new THREE.BufferAttribute(Uint32Array.from(kept), 1)); less.boundingSphere = g.boundingSphere; mesh.geometry = less;
  }
  return { note, touched };
}
