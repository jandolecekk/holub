import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { farHeight } from './ground.ts';
import type { City } from './load.ts';
import { noiseTexture } from './noise.ts';
import { scatter, type Placement } from './scatter.ts';
import { inWater } from './walls.ts';

const hash = (x: number, z: number) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Mapped trees on their real spots, plus one for every patch of tree crown the aerial image shows. */
export function createTrees(city: City): THREE.Group {
  const places: Placement[] = [], taken = new Set<string>(), far: Placement[] = [];
  const add = (list: Placement[], x: number, z: number, y: number, size: number) => {
    const r = hash(x, z), warm = hash(z, x);
    list.push({ x, z, y: y - 0.2, turn: r * 6.28, scale: size, stretch: 0.85 + warm * 0.4,
      color: new THREE.Color().setHSL(0.20 + 0.075 * r, 0.42 + 0.15 * warm, 0.115 + 0.055 * hash(x + 3, z)) });
  };
  const cell = 6.5, key = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  for (const [x, z] of city.map.points.trees) {
    if (taken.has(key(x, z)) || city.heights.surface(x, z) > city.heights.ground(x, z) + 1.5) continue;
    taken.add(key(x, z));
    add(places, x, z, city.heights.ground(x, z), 0.85 + 0.45 * hash(x, z));
  }

  const crown = crownFinder(city.ortho, city.width, city.depth);
  /** Dense woods are nearly black in the image, just like shadows of houses, so they only count away from houses. */
  const open = (x: number, z: number) => [[9, 0], [-9, 0], [0, 9], [0, -9]].every(([u, v]) => city.heights.surface(x + u, z + v) < city.heights.ground(x + u, z + v) + 1.5);
  const isTree = (x: number, z: number) => { const kind = crown(x, z); return kind === LEAVES || (kind === DARK && crown(x + 5, z + 3) !== 0 && crown(x - 5, z - 3) !== 0 && open(x, z)); };
  for (let gz = -city.depth / 2 + 2; gz < city.depth / 2; gz += cell) for (let gx = -city.width / 2 + 2; gx < city.width / 2; gx += cell) {
    const x = gx + hash(gx, gz) * cell * 0.8, z = gz + hash(gz, gx) * cell * 0.8;
    if (taken.has(key(x, z)) || !isTree(x, z)) continue;
    const wood = crown(x, z) === DARK;
    const ground = city.heights.ground(x, z);
    if (city.heights.surface(x, z) > ground + 1.5 || inWater(city.map.water, x, z)) continue;
    taken.add(key(x, z));
    add(places, x, z, ground, (wood ? 1.05 : 0.75) + 0.6 * hash(x * 3, z));
  }

  // The woods go on past the edge of the playable area.
  const { margin } = city.around, reach = Math.min(700, margin), height = farHeight(city), hx = city.width / 2, hz = city.depth / 2;
  const farCrown = crownFinder(city.around.ortho, city.width + margin * 2, city.depth + margin * 2);
  for (let gz = -hz - reach; gz < hz + reach; gz += 13) for (let gx = -hx - reach; gx < hx + reach; gx += 13) {
    const x = gx + hash(gx, gz) * 10, z = gz + hash(gz, gx) * 10;
    if ((Math.abs(x) < hx && Math.abs(z) < hz) || !farCrown(x, z) || inWater(city.around.water, x, z)) continue;
    add(far, x, z, height(x, z), 1.3 + 0.7 * hash(x, z));
  }

  if (import.meta.env.DEV) console.debug(`Trees: ${places.length} in the city, ${far.length} around`);
  const material = leafMaterial(), full = treeGeometry(2), simple = treeGeometry(1), tiny = treeGeometry(0);
  const group = new THREE.Group();
  group.add(
    scatter(places, [{ geometry: full, material, shadow: true, from: 0 }, { geometry: simple, material, shadow: true, from: 120 }, { geometry: tiny, material, shadow: false, from: 330 }], 110),
    scatter(far, [{ geometry: tiny, material, shadow: false, from: 0 }], 350),
  );
  return group;
}

const LEAVES = 1, DARK = 2;

/** Tells what the aerial image shows: sunlit leaves, something dark and greenish, or 0 for no tree. */
function crownFinder(ortho: THREE.Texture, width: number, depth: number) {
  const image = ortho.image as HTMLImageElement, canvas = document.createElement('canvas');
  canvas.width = Math.min(image.width, Math.round(width / 2)); canvas.height = Math.round((canvas.width * depth) / width);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return (x: number, z: number) => {
    const c = Math.floor((x / width + 0.5) * canvas.width), r = Math.floor((z / depth + 0.5) * canvas.height);
    if (c < 0 || r < 0 || c >= canvas.width || r >= canvas.height) return 0;
    const at = (r * canvas.width + c) * 4, red = data[at], green = data[at + 1], blue = data[at + 2];
    const light = red + green + blue;
    if (green > red * 1.02 && green > blue * 1.08 && light < 285) return LEAVES;
    return green > red * 1.05 && green > blue * 0.8 && light < 205 ? DARK : 0;
  };
}

/** About 8 m tall at scale 1. The colour attribute darkens the inside and underside of the crown. */
function treeGeometry(detail: 0 | 1 | 2): THREE.BufferGeometry {
  const blobs: [number, number, number, number][] = detail === 2
    ? [[0.2, 5.6, -0.2, 2.5], [1.5, 4.2, 0.8, 1.9], [-1.5, 4.5, 0.5, 1.9], [0.1, 4.0, -1.6, 1.7]]
    : detail ? [[0, 5.1, 0, 2.9], [1.5, 4.0, 1.0, 1.9]] : [[0, 5, 0, 3.2]];
  const parts = blobs.map(([x, y, z, r], n) => {
    const blob = mergeVertices(new THREE.IcosahedronGeometry(r, detail === 2 || (detail && n === 0) ? 1 : 0).deleteAttribute('uv').deleteAttribute('normal'));
    const p = blob.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.70 + 0.55 * hash(p.getX(i) * 3.1 + n, p.getZ(i) * 2.7 + p.getY(i));
      p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.92 + y, p.getZ(i) * k + z);
    }
    blob.computeVertexNormals();
    return blob;
  });
  const trunk = mergeVertices(new THREE.CylinderGeometry(0.16, 0.27, 3.6, detail === 2 ? 6 : 3, 1, true).deleteAttribute('uv')).translate(0, 1.7, 0);
  const color = (g: THREE.BufferGeometry, of: (y: number, i: number) => number[]) => {
    const p = g.attributes.position;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => of(p.getY(i), i)).flat(), 3));
    return g;
  };
  return mergeGeometries([
    ...parts.map((g) => color(g, (y) => { const v = 0.45 + 0.75 * THREE.MathUtils.smoothstep(y, 2.4, 7.4); return [v, v, v * 0.95]; })),
    color(trunk, () => [1.1, 0.65, 0.75]),
  ])!;
}

function leafMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true, envMapIntensity: 0.7 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeaf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; varying vec3 vLeaf; vec4 leaf;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        leaf = texture2D(uNoise, vLeaf.xz * 0.17 + vLeaf.y * 0.11) * 0.5 + texture2D(uNoise, vec2(vLeaf.x - vLeaf.z, vLeaf.y * 1.6) * 0.13) * 0.5;
        diffuseColor.rgb *= 0.35 + 1.5 * leaf.a * leaf.b * 1.6;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4((leaf.r - 0.5) * 2.4, 0.0, (leaf.g - 0.5) * 2.4, 0.0)).xyz);');
  };
  return material;
}

