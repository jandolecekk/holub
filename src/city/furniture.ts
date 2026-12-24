import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { City, Point } from './load.ts';
import { noiseTexture } from './noise.ts';
import { PEDESTAL } from './pedestals.ts';
import { inWater } from './walls.ts';
import { scatter, type Placement } from './scatter.ts';

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Pedestals on the bridges, and lamps and benches on their mapped spots. */
export function createFurniture(city: City): THREE.Group {
  const group = new THREE.Group(), { heights, map } = city;
  const stone = new THREE.MeshStandardMaterial({ color: 0x86725a, roughness: 0.95 });
  stone.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStone;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; varying vec3 vStone;')
      .replace('#include <color_fragment>', `
        vec2 stoneAt = vec2(vStone.x + vStone.z * 0.7, vStone.y + vStone.z * 0.6);
        diffuseColor.rgb *= mix(0.28, 1.0, smoothstep(0.25, 0.7, texture2D(uNoise, stoneAt * vec2(0.09, 0.05)).b)) * (0.7 + 0.6 * texture2D(uNoise, stoneAt * 0.4).a);`);
  };
  const { width: w, depth: d } = PEDESTAL, tall = 5;
  const pedestal = mergeGeometries([
    box(w, 0.9, d, 0, 0.45, 0), box(w * 0.86, 0.18, d * 0.84, 0, 0.98, 0), box(w * 0.76, tall - 1.3, d * 0.72, 0, 0.9 + (tall - 1.3) / 2, 0),
    box(w * 0.94, 0.16, d * 0.92, 0, tall - 0.3, 0), box(w, 0.22, d, 0, tall - 0.11, 0),
  ])!;
  group.add(scatter(city.pedestals.map((p) => ({ x: p.x, y: p.bottom, z: p.z, turn: p.turn, scale: 1, stretch: (p.top - p.bottom) / tall })), [{ geometry: pedestal, material: stone, shadow: true, from: 0 }], 250));

  const place = (points: Point[]) => points.flatMap(([x, z], i): Placement[] => {
    // Lamps stand on the very edge of a bridge, so look a step around too.
    const deck = Math.max(...[[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([u, v]) => heights.deck(x + u, z + v))), ground = heights.ground(x, z), y = Number.isFinite(deck) ? deck : ground;
    return heights.surface(x, z, -Infinity) > ground + 1 || (y === ground && inWater(map.water, x, z)) ? [] : [{ x, z, y, turn: (i * 2.4) % 6.28, scale: 1 }];
  });
  const iron = new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.6, metalness: 0.3 });
  const light = new THREE.MeshStandardMaterial({ color: 0x1a120a, emissive: 0xffa04a, emissiveIntensity: 3.2 });
  const post = mergeGeometries([
    new THREE.CylinderGeometry(0.05, 0.08, 3.6, 6).translate(0, 1.8, 0), new THREE.CylinderGeometry(0.13, 0.17, 0.5, 6).translate(0, 0.25, 0),
    new THREE.ConeGeometry(0.27, 0.26, 6).translate(0, 4.27, 0), new THREE.CylinderGeometry(0.12, 0.07, 0.08, 6).translate(0, 3.62, 0),
  ])!;
  const lamps = place(map.points.lamps);
  group.add(
    scatter(lamps, [{ geometry: post, material: iron, shadow: false, from: 0 }], 160, 260),
    scatter(lamps, [{ geometry: new THREE.CylinderGeometry(0.21, 0.12, 0.5, 6).translate(0, 3.9, 0), material: light, shadow: false, from: 0 }], 160, 600),
  );
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2c18, roughness: 0.8 });
  const bench = mergeGeometries([box(1.8, 0.07, 0.5, 0, 0.45, 0), box(1.8, 0.35, 0.06, 0, 0.75, -0.25), box(0.08, 0.45, 0.45, -0.75, 0.22, 0), box(0.08, 0.45, 0.45, 0.75, 0.22, 0)])!;
  group.add(scatter(place(map.points.benches), [{ geometry: bench, material: wood, shadow: false, from: 0 }], 160, 180));
  return group;
}
