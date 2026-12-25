import * as THREE from 'three';
import { screenPass } from '../a-photo-light/passes.ts';
import type { Piece } from './survey.ts';

/** Direction and strength of the midday light as technique A assumes them in material.ts, so both turn a photo into the same surface colour. */
const OLD = [Math.sin(2.1817) * Math.cos(0.698), Math.sin(0.698), -Math.cos(2.1817) * Math.cos(0.698)], LOW = 512, HASH = 4;
const linear = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const luma = (c: ArrayLike<number>) => 0.25 * c[0] + 0.6 * c[1] + 0.15 * c[2], step = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

interface Wall { from: number; to: number; n: number[]; d: number; box: number[]; photo: number[][]; atlas: number[][] }

/** Mean colour without the darkest third, which is mostly windows. */
function usual(list: number[][]) {
  const kept = list.sort((a, b) => luma(a) - luma(b)).slice(Math.floor(list.length / 3));
  return [0, 1, 2].map((k) => kept.reduce((sum, c) => sum + c[k], 0) / kept.length);
}

/**
 * Technique B evens out the light of every wall and brightens dark stone on the way: towers turn orange. For each wall this compares its
 * painted colour with the colour technique A gives the same photo, and stores the difference per corner as `aMatch`.
 */
export function matchWalls(renderer: THREE.WebGLRenderer, mesh: THREE.Mesh, pieces: Piece[]): { walls: number; matched: number } {
  const g = mesh.geometry, p = g.attributes.position.array, normal = g.attributes.normal.array, uv = g.attributes.uv.array, kind = g.attributes.aKind.array, count = kind.length, match = new Float32Array(count * 3).fill(1.7);
  const low = new THREE.WebGLRenderTarget(LOW, LOW, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), picture = new Float32Array(LOW * LOW * 4);
  screenPass({ tFrom: { value: (mesh.material as THREE.MeshStandardMaterial).map } }, 'uniform sampler2D tFrom; void main() { gl_FragColor = textureLod(tFrom, vUv, 2.0); }').draw(renderer, low);
  renderer.readRenderTargetPixels(low, 0, 0, LOW, LOW, picture); renderer.setRenderTarget(null); low.dispose();

  // Corners come wall by wall: two triangles of wall, then its windows; roofs are runs of triangles in one plane.
  const walls: Wall[] = []; let now: Wall | null = null, pair = 0;
  for (let i = 0; i < count; i += 3) {
    const k = kind[i], n = [normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]], d = n[0] * p[i * 3] + n[1] * p[i * 3 + 1] + n[2] * p[i * 3 + 2];
    if (k > 3.5) { now = null; continue; }
    const wall = k < 0.5, roof = k > 0.5 && k < 1.5;
    if (wall ? pair++ % 2 === 0 : roof && (!now || kind[now.from] < 0.5 || now.n[0] * n[0] + now.n[1] * n[1] + now.n[2] * n[2] < 0.999 || Math.abs(now.d - d) > 0.1)) { now = { from: i, to: i, n, d, box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], photo: [], atlas: [] }; walls.push(now); }
    if (!now) continue;
    now.to = i + 3;
    if (!wall && !roof) continue;
    for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) { const v = p[(i + c) * 3 + a]; now.box[a] = Math.min(now.box[a], v); now.box[a + 3] = Math.max(now.box[a + 3], v); }
    for (let u = 1; u < 12; u++) for (let v = 1; u + v < 12; v++) {
      const s = u / 12, t = v / 12, r = 1 - s - t, x = Math.floor((uv[i * 2] * r + uv[i * 2 + 2] * s + uv[i * 2 + 4] * t) * LOW), y = Math.floor((uv[i * 2 + 1] * r + uv[i * 2 + 3] * s + uv[i * 2 + 5] * t) * LOW), at = (Math.min(LOW - 1, Math.max(0, y)) * LOW + Math.min(LOW - 1, Math.max(0, x))) * 4;
      if (picture[at] + picture[at + 1] + picture[at + 2] > 0.003) now.atlas.push([picture[at], picture[at + 1], picture[at + 2]]);
    }
  }
  const hash = new Map<number, Wall[]>(), key = (x: number, z: number) => Math.floor(x / HASH) * 65536 + Math.floor(z / HASH);
  for (const w of walls) for (let x = Math.floor((w.box[0] - 1) / HASH); x <= Math.floor((w.box[3] + 1) / HASH); x++) for (let z = Math.floor((w.box[2] - 1) / HASH); z <= Math.floor((w.box[5] + 1) / HASH); z++) { const k = x * 65536 + z, list = hash.get(k); if (list) list.push(w); else hash.set(k, [w]); }
  for (const { position, index, uv: spot, x, y, z, picture: photo } of pieces) for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3, cx = (position[a] + position[b] + position[c]) / 3 + x, cz = (position[a + 2] + position[b + 2] + position[c + 2]) / 3 + z, list = hash.get(key(cx, cz));
    if (!list) continue;
    const cy = (position[a + 1] + position[b + 1] + position[c + 1]) / 3 + y, ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2], vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    for (const w of list) {
      const { n, box } = w;
      if (w.photo.length > 1500 || (nx * n[0] + ny * n[1] + nz * n[2]) / l < 0.75 || Math.abs(n[0] * cx + n[1] * cy + n[2] * cz - w.d) > 0.9 || cx < box[0] - 0.5 || cy < box[1] || cz < box[2] - 0.5 || cx > box[3] + 0.5 || cy > box[4] || cz > box[5] + 0.5) continue;
      const u = (spot[index[t] * 2] + spot[index[t + 1] * 2] + spot[index[t + 2] * 2]) / 3, v = (spot[index[t] * 2 + 1] + spot[index[t + 1] * 2 + 1] + spot[index[t + 2] * 2 + 1]) / 3, k = (Math.min(photo.height - 1, Math.floor(v * photo.height)) * photo.width + Math.min(photo.width - 1, Math.floor(u * photo.width))) * photo.step;
      const rgb = [linear[photo.data[k]], linear[photo.data[k + 1]], linear[photo.data[k + 2]]], bright = Math.max(luma(rgb), 0.002);
      if (bright < 0.003) continue;
      const sunny = Math.max(n[0] * OLD[0] + n[1] * OLD[1] + n[2] * OLD[2] + 0.05, 0), warm = step(0.05, 0.35, sunny); let plain = (0.25 * bright) / (0.042 + 0.165 * sunny); plain /= 1 + 0.75 * plain;
      w.photo.push(rgb.map((q, i) => Math.min(0.78, (0.08 + (0.92 * q) / bright) * ([1.2, 0.98, 0.84][i] * (1 - warm) + [1.02, 1, 0.95][i] * warm) * plain)));
    }
  }
  let matched = 0;
  for (const w of walls) {
    if (w.photo.length < 10 || w.atlas.length < 10) continue;
    const want = usual(w.photo), have = usual(w.atlas), gain = want.map((v, k) => Math.min(4, Math.max(0.12, v / Math.max(have[k], 0.004)))); matched++;
    for (let i = w.from; i < w.to; i++) for (let k = 0; k < 3; k++) match[i * 3 + k] = gain[k];
  }
  g.setAttribute('aMatch', new THREE.BufferAttribute(match, 3));
  const material = mesh.material as THREE.Material, before = material.onBeforeCompile, id = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, r) => {
    before.call(material, shader, r);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aMatch; varying vec3 vMatch;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMatch = aMatch;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMatch;');
  };
  material.customProgramCacheKey = () => `${id}-match`;
  return { walls: walls.length, matched };
}
