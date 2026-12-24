import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { aerialReader } from './aerial.ts';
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

  const material = leafMaterial(false), leafy = leafMaterial(true), full = leafyTree(90, 0.9, 6), simple = leafyTree(26, 1.6, 3), tiny = crownGeometry(3.3, 0);
  const group = new THREE.Group();
  group.add(
    scatter(places, [{ geometry: full, material: leafy, shadow: true, from: 0 }, { geometry: simple, material: leafy, shadow: true, from: 85 }, { geometry: tiny, material, shadow: false, from: 230 }], 130),
    scatter(far, [{ geometry: tiny, material, shadow: false, from: 0 }], 350),
  );
  return group;
}

const LEAVES = 1, DARK = 2;

/** Tells what the aerial image shows: sunlit leaves, something dark and greenish, or 0 for no tree. */
function crownFinder(ortho: THREE.Texture, width: number, depth: number) {
  const read = aerialReader(ortho, width, depth);
  return (x: number, z: number) => {
    const [red, green, blue] = read(x, z) ?? [255, 255, 255], light = red + green + blue;
    if (green > red * 1.02 && green > blue * 1.08 && light < 285) return LEAVES;
    return green > red * 1.05 && green > blue * 0.8 && light < 205 ? DARK : 0;
  };
}

/** About 8 m tall at scale 1. The colour attribute darkens the inside and underside of the crown. */
const shade = (y: number) => { const v = 0.45 + 0.75 * THREE.MathUtils.smoothstep(y, 2.4, 7.4); return [v, v, v * 0.95]; };

function paint(g: THREE.BufferGeometry, of: (y: number) => number[]) {
  const p = g.attributes.position;
  return g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => of(p.getY(i))).flat(), 3));
}

/** A lumpy solid crown. All there is of a distant tree, and the dark inside of a near one. */
function crownGeometry(radius: number, detail: number, dark = 1): THREE.BufferGeometry {
  const crown = mergeVertices(new THREE.IcosahedronGeometry(radius, detail).deleteAttribute('uv').deleteAttribute('normal')), p = crown.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.78 + 0.42 * hash(p.getX(i) * 3.1, p.getZ(i) * 2.7 + p.getY(i));
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.95 + 5, p.getZ(i) * k);
  }
  crown.computeVertexNormals();
  return paint(crown, (y) => shade(y).map((v) => v * dark));
}

/** Sprays of leaves around the crown. Their normals point outwards, so the light sees one round crown. */
function sprayGeometry(count: number, size: number): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [], out = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    // Even spread over a ball, pushed in and out at random into separate boughs.
    const y = 1 - (2 * (i + 0.5)) / count, a = i * 2.39996, r = Math.sqrt(1 - y * y), bough = 0.8 + 0.28 * Math.sin(a * 2.0 + y * 5) * r;
    out.set(Math.cos(a) * r, y, Math.sin(a) * r);
    const middle = out.clone().multiplyScalar(2.75 * bough * (0.85 + 0.25 * hash(i, 1))).add(new THREE.Vector3(0, 5.1, 0));
    // Tilted away from the crown surface, otherwise the outline would show the cards edge on.
    const facing = out.clone().add(new THREE.Vector3(hash(i, 2) - 0.5, hash(i, 3) - 0.5, hash(i, 4) - 0.5).multiplyScalar(2.2)).normalize();
    u.set(0, 1, 0).cross(facing).normalize(); v.crossVectors(facing, u);
    const s = size * (0.75 + 0.5 * hash(i, 5)), at = position.length / 3;
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      position.push(middle.x + (u.x * p + v.x * q) * s, middle.y + (u.y * p + v.y * q) * s, middle.z + (u.z * p + v.z * q) * s);
      normal.push(out.x, out.y + 0.15, out.z); uv.push(p / 2 + 0.5, q / 2 + 0.5);
    }
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return paint(g, (y) => shade(y).map((v) => v * 1.35));
}

/** Trunk and solid parts use one fully covered spot of the leaf picture. */
function leafyTree(cards: number, size: number, sides: number): THREE.BufferGeometry {
  const solid = (g: THREE.BufferGeometry) => g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(0.5), 2));
  const trunk = mergeVertices(new THREE.CylinderGeometry(0.16, 0.27, 3.8, sides, 1, true).deleteAttribute('uv')).translate(0, 1.8, 0);
  return mergeGeometries([solid(crownGeometry(2.1, 0, 0.6)), solid(paint(trunk, () => [1.1, 0.65, 0.75])), sprayGeometry(cards, size)])!;
}

/** Leaves on a transparent background, drawn once. */
function leafPicture(): THREE.Texture {
  const canvas = document.createElement('canvas'), size = canvas.width = canvas.height = 128, ctx = canvas.getContext('2d')!;
  // Transparent, but green underneath, so blurred edges do not turn black.
  ctx.fillStyle = 'rgba(190,200,170,0.012)'; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 95; i++) {
    const a = hash(i, 11) * 6.283, r = Math.sqrt(hash(i, 12)) * size * 0.40, light = 135 + Math.round(hash(i, 13) * 120);
    ctx.fillStyle = `rgb(${light},${light},${Math.round(light * 0.85)})`;
    ctx.beginPath(); ctx.ellipse(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r, 9.5, 4.8, hash(i, 14) * 6.283, 0, 6.283); ctx.fill();
  }
  ctx.fillStyle = '#c8c8b0'; ctx.fillRect(size / 2 - 3, size / 2 - 3, 6, 6);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function leafMaterial(cards: boolean) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true, envMapIntensity: 0.7 });
  if (cards) {
    material.map = leafPicture(); material.alphaTest = 0.4; material.side = THREE.DoubleSide;
    // Both sides of a leaf card take the light of the crown, not of the card.
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    return material;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeaf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; varying vec3 vLeaf; vec4 leaf;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        leaf = mix(texture2D(uNoise, vec2(vLeaf.x + vLeaf.z, vLeaf.y * 1.4) * 0.12), texture2D(uNoise, vLeaf.xz * 0.15), 0.5);
        diffuseColor.rgb *= 0.22 + 2.0 * leaf.a * leaf.b;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4((leaf.r - 0.5) * 2.4, 0.0, (leaf.g - 0.5) * 2.4, 0.0)).xyz);');
  };
  return material;
}

