import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mapUv, detailGlsl } from './facade-material.ts';
import { createFarGround, farHeight } from './ground.ts';
import { noiseTexture } from './noise.ts';
import type { City } from './load.ts';

const AREA = 900;

/** Real buildings beyond the playable area, each as one block with a pitched roof. */
export function createSurroundings(city: City): THREE.Group {
  const group = new THREE.Group(), { buildings: data, margin } = city.around, height = farHeight(city), geometry = houseGeometry();
  const size = new THREE.Vector2(city.width + margin * 2, city.depth + margin * 2), material = houseMaterial(city.around.ortho, size);
  const areas = new Map<string, THREE.Matrix4[]>(), up = new THREE.Vector3(0, 1, 0), end = Math.min(2700, margin);
  for (let i = 0; i < data.byteLength; i += 8) {
    const x = data.getInt16(i, true) / 8, z = data.getInt16(i + 2, true) / 8, w = data.getUint8(i + 4) / 2, d = data.getUint8(i + 5) / 2;
    // Beyond this the haze has swallowed everything.
    const away = Math.max(Math.abs(x) - city.width / 2, Math.abs(z) - city.depth / 2);
    if (away > end || (away > 900 && w * d < 260)) continue; // small houses are lost in the haze sooner
    const turn = (data.getUint8(i + 7) / 255) * Math.PI;
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, height(x, z) - 2, z), new THREE.Quaternion().setFromAxisAngle(up, -turn), new THREE.Vector3(w, data.getUint8(i + 6) / 2 + 2, d));
    const key = `${Math.floor(x / AREA)},${Math.floor(z / AREA)}`, list = areas.get(key);
    if (list) list.push(matrix); else areas.set(key, [matrix]);
  }
  for (const list of areas.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  for (const { at: [x, z], height: tall } of city.around.towers) {
    const tower = steelTower(tall);
    tower.position.set(x, height(x, z) - 1, z);
    group.add(tower);
  }
  group.add(createFarGround(city));
  return group;
}

/** Four curved legs with cross bracing, two platforms and a mast. */
function steelTower(height: number) {
  const parts: THREE.BufferGeometry[] = [], levels = 12, body = height * 0.84, up = new THREE.Vector3(0, 1, 0);
  const half = (t: number) => height * (0.018 + 0.082 * (1 - t) ** 1.7);
  const beam = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 4, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize()));
    parts.push(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
  };
  const corner = (level: number, k: number) => { const s = half(level / levels), q = k % 4; return new THREE.Vector3(q === 0 || q === 3 ? -s : s, (body * level) / levels, q < 2 ? -s : s); };
  for (let i = 0; i < levels; i++) for (let k = 0; k < 4; k++) {
    beam(corner(i, k), corner(i + 1, k), height * 0.006);
    beam(corner(i, k), corner(i + 1, k + 1), height * 0.0028); beam(corner(i, k + 1), corner(i + 1, k), height * 0.0028);
    beam(corner(i + 1, k), corner(i + 1, k + 1), height * 0.003);
  }
  const drum = (y: number, r: number, h: number) => parts.push(new THREE.CylinderGeometry(r, r * 0.85, h, 8).translate(0, y, 0));
  drum(body * 0.36, half(0.36) * 1.7, height * 0.03); drum(body + height * 0.02, height * 0.055, height * 0.055);
  parts.push(new THREE.ConeGeometry(height * 0.05, height * 0.05, 8).translate(0, body + height * 0.07, 0));
  beam(new THREE.Vector3(0, body, 0), new THREE.Vector3(0, height, 0), height * 0.005);
  const flat = parts.map((g) => g.index ? g.toNonIndexed() : g);
  return new THREE.Mesh(mergeGeometries(flat)!, new THREE.MeshStandardMaterial({ color: 0x3a2f2a, roughness: 0.7 }));
}

/** Unit block, eaves at three quarters of its height, ridge along x. */
function houseGeometry() {
  const e = 0.76, a = 0.5;
  const quad = (p: number[][]) => [p[0], p[1], p[2], p[0], p[2], p[3]];
  const corners = [
    ...quad([[-a, 0, a], [a, 0, a], [a, e, a], [-a, e, a]]), ...quad([[a, 0, -a], [-a, 0, -a], [-a, e, -a], [a, e, -a]]),
    ...quad([[a, 0, a], [a, 0, -a], [a, e, -a], [a, e, a]]), ...quad([[-a, 0, -a], [-a, 0, a], [-a, e, a], [-a, e, -a]]),
    [a, e, a], [a, e, -a], [a, 1, 0], [-a, e, -a], [-a, e, a], [-a, 1, 0],
    ...quad([[-a, e, a], [a, e, a], [a, 1, 0], [-a, 1, 0]]), ...quad([[a, e, -a], [-a, e, -a], [-a, 1, 0], [a, 1, 0]]),
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  geometry.computeVertexNormals();
  return geometry;
}

function houseMaterial(ortho: THREE.Texture, size: THREE.Vector2) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOrtho = { value: ortho }; shader.uniforms.uSize = { value: size }; shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec4 vHouse;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
        vHouse = vec4(normal.y, fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071), abs(normal.x) > 0.5 ? position.z * length(instanceMatrix[2].xyz) : position.x * length(instanceMatrix[0].xyz), position.y * instanceMatrix[1].y);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uOrtho, uNoise; uniform vec2 uSize; varying vec3 vWorld; varying vec4 vHouse; vec3 glow = vec3(0.0);${detailGlsl}`)
      .replace('#include <color_fragment>', `
        if (vHouse.x > 0.1) {
          vec3 air = texture2D(uOrtho, ${mapUv}).rgb;
          diffuseColor.rgb = mix(air, max(air, vec3(0.26, 0.11, 0.065)), smoothstep(1.15, 1.5, air.r / (air.b + 0.015)) * 0.6) * (0.65 + 0.7 * texture2D(uNoise, vWorld.xz * 0.05 + vHouse.y).b);
        } else {
          vec3 wall = mix(vec3(0.62, 0.47, 0.28), vec3(0.68, 0.60, 0.50), fract(vHouse.y * 7.3)) * (0.8 + 0.25 * fract(vHouse.y * 31.0));
          wall = mix(wall, vec3(0.48, 0.52, 0.41), step(0.85, fract(vHouse.y * 19.1)));
          wall = mix(wall, vec3(0.66, 0.44, 0.33), step(0.8, fract(vHouse.y * 13.7)));
          vec2 p = vHouse.zw / vec2(2.8, 3.4), w = fwidth(p) + 1e-4, f = abs(fract(p) - 0.5);
          float near = 1.0 - smoothstep(0.3, 0.8, max(w.x, w.y));
          float pane = mix(0.2, inside(f.x - 0.2, w.x) * inside(f.y - 0.27, w.y), near) * step(vHouse.w, 60.0);
          glow = vec3(1.0, 0.52, 0.2) * mix(0.022, pane * step(0.87, hash(floor(p) + vHouse.y * 91.0)) * 0.7, near);
          diffuseColor.rgb = mix(wall, vec3(0.05, 0.06, 0.08), pane);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glow;');
  };
  return material;
}
