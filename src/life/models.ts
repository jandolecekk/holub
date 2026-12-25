import * as THREE from 'three';

interface Entry { id: ModelName; vertices: number; indices: number; position: number; normal: number; uv: number; index: number }
export type ModelName = 'table' | 'coveredCar' | 'croissant';
/** Scanned things by Poly Haven (CC0), thinned out by scripts/build-props.mjs. They share one picture. */
export interface Models { geometry: Record<ModelName, THREE.BufferGeometry>; material: THREE.MeshStandardMaterial }

export async function loadModels(base: string): Promise<Models> {
  const response = await fetch(`${base}props.bin`);
  if (!response.ok) throw new Error(`props.bin: HTTP ${response.status}`);
  const [bin, map] = await Promise.all([response.arrayBuffer(), new THREE.TextureLoader().loadAsync(`${base}props.webp`)]);
  map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.anisotropy = 4;
  const size = new Uint32Array(bin, 0, 1)[0], start = 4 + size, geometry = {} as Models['geometry'];
  for (const e of JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, size))) as Entry[]) {
    const g = geometry[e.id] = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, start + e.position, e.vertices * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bin, start + e.normal, e.vertices * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, start + e.uv, e.vertices * 2), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, start + e.index, e.indices), 1));
  }
  return { geometry, material: new THREE.MeshStandardMaterial({ map, roughness: 0.75 }) };
}
