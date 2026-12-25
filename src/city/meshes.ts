import * as THREE from 'three';
import type { City } from './load.ts';
import { cutGlsl, cutUniforms, ditherGlsl } from './near/cut.ts';
import { noiseTexture } from './noise.ts';
import { createWater } from './water.ts';

export { cityTime } from './time.ts';

/** The photos never saw the inside of the arches. The simple bridge model lines them: vaults and the sides of piers. */
function createVaults(city: City): THREE.Mesh {
  const from = city.bridges.attributes.position.array, kept: number[] = [], { heights } = city;
  for (let t = 0; t < from.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = from.slice(t, t + 9), x = (ax + bx + cx) / 3, y = (ay + by + cy) / 3, z = (az + bz + cz) / 3;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const flat = Math.hypot(nx, nz) || 1e-6, up = Math.abs(ny) / Math.hypot(flat, ny), u = (nx / flat) * 1.6, v = (nz / flat) * 1.6;
    const vault = up > 0.05 && Math.abs(heights.vault(x, z) - y) < 1.2 && Math.max(ay, by, cy) < heights.deck(x, z) - 0.8;
    const side = up <= 0.05 && Math.min(heights.deck(x + u, z + v), heights.deck(x - u, z - v)) > -Infinity && Math.max(ay, by, cy) < Math.max(heights.vault(x + u, z + v), heights.vault(x - u, z - v)) + 0.8;
    if (vault || side) for (let k = 0; k < 9; k++) kept.push(from[t + k]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.95, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStone;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; varying vec3 vStone;')
      // The sun never gets in here, and nothing in the simple model throws that shadow.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= 0.06; reflectedLight.indirectDiffuse *= 0.6;')
      .replace('#include <color_fragment>', 'vec2 at = vec2(vStone.x + vStone.z * 0.6, vStone.y); diffuseColor.rgb *= (0.45 + 0.9 * texture2D(uNoise, at * 0.06).b) * (0.6 + 0.8 * texture2D(uNoise, at * 0.35).a);');
  };
  if (city.near) {
    // Where the near city replaces something above the lining, it brings vaults of its own.
    const { cuts } = city.near, before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, cutUniforms(cuts));
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${cutGlsl}\n${ditherGlsl}\nvoid main() { vec3 cut = cutAt(vStone); if (cut.x < cut.y && vStone.y < cut.y && nearDither() < cut.z) discard;`);
    };
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

export function buildCityMeshes(city: City): THREE.Group {
  const group = new THREE.Group();
  group.add(city.photo, createWater(city, city.waterMasks.near, city.waterMasks.open), createVaults(city));
  if (city.near) group.add(city.near);
  return group;
}
