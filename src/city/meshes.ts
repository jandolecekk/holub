import * as THREE from 'three';
import type { City, Point } from './load.ts';

/** Shared by every city shader: seconds since start. */
export const cityTime = { value: 0 };

export function buildCityMeshes(city: City): THREE.Group {
  const group = new THREE.Group();
  const size = new THREE.Vector2(city.width, city.depth);
  const buildings = new THREE.Mesh(city.buildings, facadeMaterial(city.ortho, size, true));
  const bridges = new THREE.Mesh(city.bridges, facadeMaterial(city.ortho, size, false));
  for (const mesh of [buildings, bridges]) { mesh.castShadow = true; mesh.receiveShadow = true; }
  const terrain = new THREE.Mesh(terrainGeometry(city), groundMaterial(city, size));
  terrain.receiveShadow = true;
  group.add(buildings, bridges, terrain);
  return group;
}

const mapUv = 'vec2(vWorld.x / uSize.x + 0.5, 0.5 - vWorld.z / uSize.y)';

/** Roofs take their real colour from the aerial image, walls get plaster and windows. */
function facadeMaterial(ortho: THREE.Texture, size: THREE.Vector2, windows: boolean) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.86, side: THREE.DoubleSide });
  material.defines = { ...material.defines, WINDOWS: windows ? 1 : 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOrtho = { value: ortho };
    shader.uniforms.uSize = { value: size };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 facade; varying vec3 vFacade; varying vec3 vWorld; varying vec3 vFace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = facade; vFace = normal; vWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uOrtho; uniform vec2 uSize; varying vec3 vFacade; varying vec3 vWorld; varying vec3 vFace;
        float glass = 0.0; float lit = 0.0;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `
        vec3 face = normalize(vFace);
        float seed = vFacade.y;
        vec3 roof = texture2D(uOrtho, ${mapUv}).rgb;
        #if WINDOWS
          vec3 wall = mix(vec3(0.72, 0.60, 0.42), vec3(0.78, 0.70, 0.60), fract(seed * 7.3));
          wall = mix(wall, vec3(0.70, 0.47, 0.36), step(0.8, fract(seed * 13.7)));
          wall = mix(wall, vec3(0.60, 0.62, 0.53), step(0.87, fract(seed * 29.1)));
          vec2 p = vec2(vFacade.z / 2.7, (vWorld.y - vFacade.x) / 3.6);
          vec2 cell = floor(p), f = fract(p), w = fwidth(p) + 1e-4;
          float near = 1.0 - smoothstep(0.25, 0.7, max(w.x, w.y));
          vec2 a = smoothstep(vec2(0.30, 0.24) - w, vec2(0.30, 0.24) + w, f) * (1.0 - smoothstep(vec2(0.70, 0.76) - w, vec2(0.70, 0.76) + w, f));
          vec2 b = smoothstep(vec2(0.24, 0.18) - w, vec2(0.24, 0.18) + w, f) * (1.0 - smoothstep(vec2(0.76, 0.82) - w, vec2(0.76, 0.82) + w, f));
          float vertical = 1.0 - smoothstep(0.03, 0.08, abs(face.y));
          float frame = b.x * b.y * vertical;
          glass = mix(0.19, a.x * a.y, near) * vertical;
          lit = step(0.86, hash(cell + seed * 91.0)) * glass * near;
          wall = mix(wall, wall * 1.18, frame * near);
          wall *= mix(0.72, 1.0, smoothstep(0.0, 1.6, vWorld.y - vFacade.x));
          wall = mix(wall, vec3(0.05, 0.06, 0.08), glass);
        #else
          vec3 wall = vec3(0.36, 0.31, 0.25);
        #endif
        diffuseColor.rgb = mix(wall, roof, smoothstep(0.25, 0.4, abs(face.y)));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, glass);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.55, 0.2) * lit * 0.9;');
  };
  return material;
}

/** The aerial image on the terrain, with moving water where the river is. */
function groundMaterial(city: City, size: THREE.Vector2) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOrtho = { value: city.ortho };
    shader.uniforms.uWater = { value: waterMask(city) };
    shader.uniforms.uSize = { value: size };
    shader.uniforms.uTime = cityTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uOrtho, uWater; uniform vec2 uSize; uniform float uTime; varying vec3 vWorld; float water;
        vec2 wave(vec2 p, vec2 d, float k, float s) { return d * k * cos(dot(p, d) * k + uTime * s); }`)
      .replace('#include <color_fragment>', `
        water = smoothstep(0.35, 0.65, texture2D(uWater, ${mapUv}).r);
        diffuseColor.rgb = mix(texture2D(uOrtho, ${mapUv}).rgb, vec3(0.025, 0.04, 0.04), water);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.1, water);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (water > 0.0) {
          vec2 s = wave(vWorld.xz, vec2(0.8, 0.6), 0.9, 1.3) + wave(vWorld.xz, vec2(-0.5, 0.86), 1.7, 1.9)
                 + wave(vWorld.xz, vec2(0.98, -0.2), 3.1, 2.6) + wave(vWorld.xz, vec2(0.3, 0.95), 0.31, 0.7) * 2.0;
          float fade = 1.0 / (1.0 + length(vViewPosition) * 0.006);
          vec3 n = normalize(vec3(-s.x * 0.022 * fade, 1.0, -s.y * 0.022 * fade));
          normal = normalize(mix(normal, (viewMatrix * vec4(n, 0.0)).xyz, water));
        }`);
  };
  return material;
}

function waterMask(city: City): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = Math.round((2048 * city.depth) / city.width);
  const ctx = canvas.getContext('2d')!, k = canvas.width / city.width;
  const fill = (rings: Point[][], color: string) => {
    ctx.fillStyle = color;
    for (const ring of rings) {
      ctx.beginPath();
      for (const [x, z] of ring) ctx.lineTo((x + city.width / 2) * k, (z + city.depth / 2) * k);
      ctx.fill();
    }
  };
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  fill(city.map.water.outer, '#fff');
  fill(city.map.water.inner, '#000');
  return new THREE.CanvasTexture(canvas);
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
