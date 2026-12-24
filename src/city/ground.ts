import * as THREE from 'three';
import { SUN } from '../world/atmosphere.ts';
import { detailGlsl, mapUv } from './facade-material.ts';
import type { City, Point, Water } from './load.ts';
import { noiseTexture } from './noise.ts';
import { cityTime } from './time.ts';

const PICTURE_HEIGHT = 200;

interface GroundOptions { ortho: THREE.Texture; mask: THREE.Texture; size: THREE.Vector2; heights: THREE.Texture | null }

/** The aerial image on the terrain with paving and grass up close, and moving water where the river is. */
export function groundMaterial({ ortho, mask, size, heights }: GroundOptions) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  material.defines = { ...material.defines, REFLECT: heights ? 1 : 0 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uOrtho: { value: ortho }, uWater: { value: mask }, uSize: { value: size }, uTime: cityTime,
      uNoise: { value: noiseTexture() }, uHeights: { value: heights },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uOrtho, uWater, uNoise, uHeights; uniform vec2 uSize; uniform float uTime; varying vec3 vWorld;
        float water, foam; vec3 ripple = vec3(0.0, 1.0, 0.0);
        ${detailGlsl}`)
      .replace('void main() {', `${waterGlsl}\nvoid main() {`)
      .replace('#include <color_fragment>', `
        vec4 mask = texture2D(uWater, ${mapUv});
        water = smoothstep(0.35, 0.65, mask.r);
        vec3 land = texture2D(uOrtho, ${mapUv}).rgb;
        float px = max(fwidth(vWorld.x), fwidth(vWorld.z)), close = 1.0 - smoothstep(0.03, 0.12, px);
        vec4 soft = texture2D(uNoise, vWorld.xz * 0.09);
        float green = smoothstep(1.0, 1.25, land.g * 2.0 / (land.r + land.b + 0.01));
        // The image is nearly black under trees and in old shadows; the scene has its own.
        land = max(land, vec3(0.075, 0.080, 0.050));
        // Dry summer grass in the image looks like sand in evening light.
        land = mix(land, land * vec3(0.62, 0.74, 0.46), smoothstep(1.12, 1.5, land.r / (land.b + 0.01)) * 0.8);
        land *= 0.82 + 0.36 * soft.b;
        if (close > 0.0) {
          vec2 sett = vWorld.xz / 0.16; sett.x += 0.5 * mod(floor(sett.y), 2.0);
          vec2 e = abs(fract(sett) - 0.5);
          float paving = (0.72 + 0.5 * hash(floor(sett))) * (1.0 - 0.5 * smoothstep(0.36, 0.5, max(e.x, e.y)));
          float grass = 0.55 + 0.9 * textureLod(uNoise, vWorld.xz * 0.7, 0.0).a;
          land *= mix(1.0, mix(paving, grass, green), close);
        }
        foam = 0.0;
        if (water > 0.0) {
          foam = foamAt(vWorld.xz, mask.g);
          land = mix(land, mix(vec3(0.022, 0.034, 0.028), vec3(0.62, 0.60, 0.56), foam), water);
        }
        diffuseColor.rgb = land;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(0.07 + 0.16 * smoothstep(60.0, 900.0, length(vViewPosition)), 0.9, foam), water);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (water > 0.0) {
          ripple = rippleAt(vWorld.xz, length(vViewPosition));
          normal = normalize(mix(normal, (viewMatrix * vec4(ripple, 0.0)).xyz, water));
        }`)
      .replace('#include <opaque_fragment>', `
        #if REFLECT
          if (water > 0.5) outgoingLight = reflectCity(outgoingLight, foam);
        #endif
        #include <opaque_fragment>`);
  };
  return material;
}

const waterGlsl = `
  vec2 slopeAt(vec2 p) { return texture2D(uNoise, p).rg - 0.50196; }

  /** Three layers of one rippled surface, each turned, scaled and drifting its own way, so no pattern repeats in view. */
  vec3 rippleAt(vec2 p, float far) {
    vec2 bend = slopeAt(p * 0.0031 + uTime * 0.0012) * 0.5;
    vec2 a = slopeAt(mat2(0.80, 0.60, -0.60, 0.80) * p * 0.019 + bend + uTime * vec2(0.006, 0.009));
    vec2 b = slopeAt(mat2(0.28, -0.96, 0.96, 0.28) * p * 0.061 - bend + uTime * vec2(-0.019, 0.013));
    vec2 c = slopeAt(mat2(-0.62, 0.78, -0.78, -0.62) * p * 0.23 + uTime * vec2(0.045, 0.031));
    float calm = 0.45 + 0.9 * texture2D(uNoise, p * 0.0047 - uTime * 0.0008).b;
    vec2 s = (mat2(0.80, -0.60, 0.60, 0.80) * a * 0.30 + mat2(0.28, 0.96, -0.96, 0.28) * b * 0.26 + mat2(-0.62, -0.78, 0.78, -0.62) * c * 0.20) * calm;
    return normalize(vec3(-s.x, 1.0 + far * 0.0004, -s.y));
  }

  float foamAt(vec2 p, float weir) {
    if (weir < 0.02) return 0.0;
    float streaks = texture2D(uNoise, p * 0.11 + vec2(0.0, -uTime * 0.12)).b * 0.6 + texture2D(uNoise, p * 0.37 + vec2(uTime * 0.09, -uTime * 0.21)).a * 0.6;
    return smoothstep(0.75, 1.15, weir * 1.1 + streaks * 0.75 - 0.1);
  }

  #if REFLECT
  /** Follows the mirrored view ray over a picture of the city's heights: roofs, towers and bridges show in the river. */
  vec3 reflectCity(vec3 light, float foam) {
    vec3 view = normalize(vWorld - cameraPosition), wave = normalize(vec3(ripple.x * 0.55, 1.0, ripple.z * 0.55)), ray = reflect(view, wave);
    ray.y = max(ray.y, 0.015);
    float flatness = max(length(ray.xz), 0.05), reach = 2.0, hit = 0.0, away = 0.0;
    for (int i = 0; i < 26; i++) {
      vec3 at = vWorld + ray * (reach / flatness);
      vec2 uv = vec2(at.x / uSize.x + 0.5, at.z / uSize.y + 0.5);
      if (at.y > 175.0 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
      vec2 top = textureLod(uHeights, uv, 0.0).rg * ${PICTURE_HEIGHT.toFixed(1)};
      float size = 1.0 + reach * 0.03, wall = smoothstep(-size, size, top.x - at.y) * step(2.0, top.x);
      // As soft as the ray climbs in one step, or the steps would show as lines.
      float soft = size + reach * 0.24 * ray.y / flatness;
      float deck = top.y > 1.0 ? smoothstep(-soft, soft, top.y - at.y) * smoothstep(-soft, soft, at.y - top.y + 4.5) : 0.0;
      float now = max(wall, deck);
      if (now > hit) { hit = now; away = reach; }
      if (hit > 0.95) break;
      reach *= 1.24;
    }
    float mirror = 0.03 + 0.97 * pow(1.0 - max(dot(-view, wave), 0.0), 5.0);
    float sunny = max(dot(normalize(-ray.xz), vec2(${SUN.x.toFixed(4)}, ${SUN.z.toFixed(4)})), 0.0);
    vec3 city = mix(vec3(0.10, 0.085, 0.10), vec3(0.95, 0.52, 0.27), sunny * 0.8);
    float mist = 1.0 - exp(-away * 0.0008);
    vec3 dir = normalize(ray);
    #ifdef USE_FOG
      city = mix(city, horizonColor(towardsSun(dir)), mist);
    #endif
    return mix(light, city * mirror + vec3(0.006, 0.010, 0.009), hit * (1.0 - foam) * 0.92);
  }
  #endif`;

/** Red: water. Green: how close a weir is. */
function waterMask(water: Water, weirs: Point[][], width: number, depth: number, pixels: number): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = pixels; canvas.height = Math.round((pixels * depth) / width);
  const ctx = canvas.getContext('2d')!, k = canvas.width / width;
  const trace = (ring: Point[]) => {
    ctx.beginPath();
    for (const [x, z] of ring) ctx.lineTo((x + width / 2) * k, (z + depth / 2) * k);
  };
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#f00';
  for (const ring of water.outer) { trace(ring); ctx.fill(); }
  ctx.fillStyle = '#000';
  for (const ring of water.inner) { trace(ring); ctx.fill(); }
  ctx.globalCompositeOperation = 'lighter';
  for (const [metres, strength] of [[13, 45], [8, 55], [5, 70], [2.5, 80]]) {
    ctx.lineWidth = metres * k; ctx.strokeStyle = `rgb(0,${strength},0)`;
    for (const weir of weirs) { trace(weir); ctx.stroke(); }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

export function createGround(city: City): THREE.Mesh {
  const { width, height, data } = city.heights.picture(2, PICTURE_HEIGHT);
  const picture = new THREE.DataTexture(data, width, height, THREE.RGFormat);
  picture.unpackAlignment = 1; picture.minFilter = picture.magFilter = THREE.LinearFilter; picture.needsUpdate = true;
  const mesh = new THREE.Mesh(terrainGeometry(city), groundMaterial({
    ortho: city.ortho, mask: waterMask(city.map.water, city.map.weirs, city.width, city.depth, 2048),
    size: new THREE.Vector2(city.width, city.depth), heights: picture,
  }));
  mesh.receiveShadow = true;
  mesh.renderOrder = 2; // after the buildings, which hide most of it
  return mesh;
}

function terrainGeometry(city: City): THREE.BufferGeometry {
  const { nx, nz, terrain } = city.heights, step = 2;
  const cols = (nx - 1) / step + 1, rows = (nz - 1) / step + 1;
  const geometry = new THREE.PlaneGeometry(city.width, city.depth, cols - 1, rows - 1).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) position.setY(j * cols + i, terrain[j * step * nx + i * step]);
  geometry.computeVertexNormals();
  return geometry;
}

/** The land outside the playable area: the same material on a coarse grid with a hole for the city. */
export function createFarGround(city: City): THREE.Mesh {
  const { margin, ortho, water } = city.around, hx = city.width / 2, hz = city.depth / 2;
  const width = city.width + margin * 2, depth = city.depth + margin * 2;
  /** Grid lines, with extra ones along the edge of the city and denser near it. */
  const lines = (half: number) => {
    const all = [-half, half];
    for (let v = -half + 20; v < half - 10; v += 20) all.push(v);
    for (let d = 40; d < margin; d *= 1.35) all.push(-half - d, half + d);
    all.push(-half - margin, half + margin);
    return all.sort((a, b) => a - b);
  };
  const xs = lines(hx), zs = lines(hz), position: number[] = [], index: number[] = [];
  const sample = farHeight(city);
  zs.forEach((z) => xs.forEach((x) => position.push(x, sample(x, z), z)));
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    if (xs[i] >= -hx && xs[i + 1] <= hx && zs[j] >= -hz && zs[j + 1] <= hz) continue;
    const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
    index.push(a, c, b, b, c, d);
  }
  // A short curtain under the edge hides hairline gaps between the fine and the coarse grid.
  const curtain = (x0: number, z0: number, x1: number, z1: number) => {
    const at = position.length / 3;
    position.push(x0, sample(x0, z0), z0, x1, sample(x1, z1), z1, x0, sample(x0, z0) - 12, z0, x1, sample(x1, z1) - 12, z1);
    index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3, at, at + 2, at + 1, at + 1, at + 2, at + 3);
  };
  const edgeX = xs.filter((x) => Math.abs(x) <= hx), edgeZ = zs.filter((z) => Math.abs(z) <= hz);
  for (let i = 1; i < edgeX.length; i++) for (const z of [-hz, hz]) curtain(edgeX[i - 1], z, edgeX[i], z);
  for (let i = 1; i < edgeZ.length; i++) for (const x of [-hx, hx]) curtain(x, edgeZ[i - 1], x, edgeZ[i]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // The curtain is seen from both sides; lit like the ground above it.
  for (let i = xs.length * zs.length; i < position.length / 3; i++) geometry.attributes.normal.setXYZ(i, 0, 1, 0);
  const mesh = new THREE.Mesh(geometry, groundMaterial({
    ortho, mask: waterMask(water, [], width, depth, 2048), size: new THREE.Vector2(width, depth), heights: null,
  }));
  mesh.renderOrder = 3;
  return mesh;
}

/** Height of the surrounding land. On the edge of the city it equals the city's own terrain. */
export function farHeight(city: City) {
  const { margin, nx, nz, terrain } = city.around, hx = city.width / 2, hz = city.depth / 2;
  const width = city.width + margin * 2, depth = city.depth + margin * 2, limit = (v: number, max: number) => Math.min(max, Math.max(0, v));
  return (x: number, z: number) => {
    const gx = limit((x / width + 0.5) * (nx - 1), nx - 1.001), gz = limit((z / depth + 0.5) * (nz - 1), nz - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, at = j * nx + i;
    const coarse = (terrain[at] * (1 - u) + terrain[at + 1] * u) * (1 - v) + (terrain[at + nx] * (1 - u) + terrain[at + nx + 1] * u) * v;
    const outside = Math.hypot(Math.max(0, Math.abs(x) - hx), Math.max(0, Math.abs(z) - hz)), blend = Math.min(1, outside / 60);
    return blend >= 1 ? coarse : city.heights.ground(x, z) * (1 - blend) + coarse * blend;
  };
}
