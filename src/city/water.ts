import * as THREE from 'three';
import { SUN } from '../world/atmosphere.ts';
import type { HeightField } from './height-field.ts';
import type { City, Point, Water } from './load.ts';
import { noiseTexture } from './noise.ts';
import { cityTime } from './time.ts';

const PICTURE_HEIGHT = 200;

/** The moving river on the bare terrain. Everything else of the ground comes from the photographed mesh. */
function waterMaterial(mask: THREE.Texture, open: THREE.Texture, heights: THREE.Texture, size: THREE.Vector2) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.1 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uWater: { value: mask }, uOpen: { value: open }, uSize: { value: size }, uTime: cityTime, uNoise: { value: noiseTexture() }, uHeights: { value: heights } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uWater; uniform vec2 uSize; varying vec3 vWorld;')
      // Dry land sinks a little: it only fills holes in the photographed ground.
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.y -= 1.8 * (1.0 - smoothstep(0.0, 0.3, texture2D(uWater, vec2(position.x / uSize.x + 0.5, 0.5 - position.z / uSize.y)).r));
        vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uWater, uOpen, uNoise, uHeights; uniform vec2 uSize; uniform float uTime; varying vec3 vWorld;
        float foam, dry = 0.0; vec3 ripple = vec3(0.0, 1.0, 0.0);`)
      .replace('void main() {', `${waterGlsl}\nvoid main() {`)
      .replace('#include <color_fragment>', `
        vec4 mask = texture2D(uWater, vec2(vWorld.x / uSize.x + 0.5, 0.5 - vWorld.z / uSize.y));
        if (mask.r < 0.3 && texture2D(uOpen, vec2(vWorld.x, vWorld.z) / uSize + 0.5).r < 0.05) dry = 1.0;
        foam = foamAt(vWorld.xz, mask.g);
        diffuseColor.rgb = mix(mix(vec3(0.022, 0.034, 0.028), vec3(0.62, 0.60, 0.56), foam), vec3(0.10, 0.085, 0.07), dry);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.07 + 0.16 * smoothstep(60.0, 900.0, length(vViewPosition)), 0.9, max(foam, dry));')
      .replace('#include <normal_fragment_maps>', 'ripple = rippleAt(vWorld.xz, length(vViewPosition)); normal = normalize((viewMatrix * vec4(mix(ripple, vec3(0.0, 1.0, 0.0), dry), 0.0)).xyz);')
      .replace('#include <opaque_fragment>', 'if (dry < 0.5) outgoingLight = reflectCity(outgoingLight, foam);\n#include <opaque_fragment>');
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

  /** Follows the mirrored view ray over a picture of the city's heights: roofs, towers and bridges show in the river. */
  vec3 reflectCity(vec3 light, float foam) {
    vec3 view = normalize(vWorld - cameraPosition), wave = normalize(vec3(ripple.x * 0.55, 1.0, ripple.z * 0.55)), ray = reflect(view, wave);
    ray.y = max(ray.y, 0.015);
    float flatness = max(length(ray.xz), 0.05), reach = 2.0, hit = 0.0, away = 0.0, before = vWorld.y;
    for (int i = 0; i < 36; i++) {
      vec3 at = vWorld + ray * (reach / flatness);
      vec2 uv = vec2(at.x / uSize.x + 0.5, at.z / uSize.y + 0.5);
      if (at.y > 175.0 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
      vec2 top = textureLod(uHeights, uv, 0.0).rg * ${PICTURE_HEIGHT.toFixed(1)};
      float size = 1.0 + reach * 0.03, wall = smoothstep(-size, size, top.x - at.y) * step(2.0, top.x);
      // Did the ray pass the height of the bridge on its way here?
      float deck = top.y > 1.0 && before < top.y && at.y > top.y - 6.0 ? 1.0 : 0.0;
      float now = max(wall, deck);
      if (now > hit) { hit = now; away = reach; }
      if (hit > 0.95) break;
      before = at.y; reach *= 1.17;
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
  }`;

/** Red: water. Green: how close a weir is. */
export function waterMask(water: Water, weirs: Point[][], width: number, depth: number, pixels: number): THREE.Texture {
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

export function createWater(city: City, mask: THREE.Texture, open: THREE.Texture): THREE.Mesh {
  const { width, height, data } = city.heights.picture(2, PICTURE_HEIGHT);
  const picture = new THREE.DataTexture(data, width, height, THREE.RGFormat);
  picture.unpackAlignment = 1; picture.minFilter = picture.magFilter = THREE.LinearFilter; picture.needsUpdate = true;
  const mesh = new THREE.Mesh(terrainGeometry(city), waterMaterial(mask, open, picture, new THREE.Vector2(city.width, city.depth)));
  mesh.receiveShadow = true;
  mesh.renderOrder = 2; // after the city, which hides most of it
  return mesh;
}

/** Heights of the bare ground and the river as a texture. */
export function terrainPicture({ nx, nz, terrain }: HeightField): THREE.Texture {
  const texture = new THREE.DataTexture(Uint16Array.from(terrain, (v) => THREE.DataUtils.toHalfFloat(v)), nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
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

/** Answers whether anything of the river or of a bridge over it can lie in a rectangle, from squares of 8 m. */
export function wetPlaces(width: number, depth: number, water: THREE.Texture, open: THREE.Texture, arches: THREE.Texture) {
  const STEP = 8, cols = Math.ceil(width / STEP), rows = Math.ceil(depth / STEP), wet = new Uint8Array(cols * rows);
  const mark = (across: number, down: number, is: (at: number) => boolean) => {
    for (let y = 0, at = 0; y < down; y++) for (let x = 0; x < across; x++, at++) if (is(at)) wet[Math.floor((y / down) * rows) * cols + Math.floor((x / across) * cols)] = 1;
  };
  const canvas = water.image as HTMLCanvasElement, picture = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  mark(canvas.width, canvas.height, (at) => picture[at * 4] > 0);
  const free = open.image as { data: Uint8Array; width: number; height: number }, vaults = arches.image as { data: Uint16Array; width: number; height: number }, none = THREE.DataUtils.toHalfFloat(-4);
  mark(free.width, free.height, (at) => free.data[at] > 0);
  mark(vaults.width, vaults.height, (at) => vaults.data[at] !== none);
  return (x0: number, z0: number, x1: number, z1: number) => {
    const cell = (v: number, size: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor((v + size / 2) / STEP)));
    for (let r = cell(z0, depth, rows); r <= cell(z1, depth, rows); r++) for (let c = cell(x0, width, cols); c <= cell(x1, width, cols); c++) if (wet[r * cols + c]) return true;
    return false;
  };
}
