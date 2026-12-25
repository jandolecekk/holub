import * as THREE from 'three';
import type { Setup } from '../harness.ts';

/**
 * The game as it is. For the diagnosis `view` takes it apart: `clay` shows only the shape, `photo` only the picture
 * as delivered, `level` colours tiles by level of detail (red = finest that exists), `texel` by size of a photo dot on screen.
 */
export const setup: Setup = async ({ tiles, scene, city }) => {
  const view = new URLSearchParams(location.search).get('view');
  if (!view) return;
  const depthOf = new Map<THREE.Object3D, number>();
  for (const entry of (city.photo as any).entries.values()) if (entry.mesh) depthOf.set(entry.mesh, entry.tile.depth);
  for (const mesh of tiles) {
    const old = mesh.material as THREE.MeshLambertMaterial, map = old.map!;
    if (view === 'photo') mesh.material = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, fog: false, toneMapped: false });
    if (view === 'clay') mesh.material = new THREE.MeshStandardMaterial({ color: 0xb8b0a8, roughness: 1, side: THREE.DoubleSide, flatShading: true });
    if (view === 'level') mesh.material = new THREE.MeshLambertMaterial({ map, color: new THREE.Color().setHSL(Math.max(0, 16 - depthOf.get(mesh)!) / 7, 1, 0.6), emissive: new THREE.Color().setHSL(Math.max(0, 16 - depthOf.get(mesh)!) / 7, 1, 0.12), side: THREE.DoubleSide });
    if (view === 'texel') {
      const material = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, fog: false, toneMapped: false });
      // Green: a dot of the photo fits in a pixel. Yellow: 2 pixels. Red: 4 and more.
      material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        vec2 d = vec2(textureSize(map, 0)); float area = abs(determinant(mat2(dFdx(vMapUv) * d, dFdy(vMapUv) * d))); float wide = 1.0 / sqrt(max(area, 1e-6));
        diffuseColor.rgb = (0.35 + diffuseColor.rgb) * mix(mix(vec3(0.1, 0.8, 0.2), vec3(1.0, 0.8, 0.1), smoothstep(1.0, 2.0, wide)), vec3(1.0, 0.1, 0.05), smoothstep(2.0, 4.0, wide));`); };
      mesh.material = material;
    }
  }
  if (view === 'clay') scene.environmentIntensity = 0.6;
};
