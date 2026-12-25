import * as THREE from 'three';
import type { LookContext } from '../harness.ts';
import { at, type Face } from './plan.ts';

const CELL = 0.25;

/**
 * Takes the photo mesh away where clean surfaces replaced it. For every spot of ground a small map says between which
 * heights the photo goes, and which band around a clean roof goes. What the simple model lacks stays: spires, statues, trees.
 */
export function hidePhoto(ctx: LookContext, centre: THREE.Vector3, radius: number, faces: Face[], paved: (x: number, z: number) => number | null, onBridge: (x: number, z: number) => boolean, keepTall = true) {
  const reach = radius + 6, side = Math.ceil((reach * 2) / CELL), x0 = centre.x - reach, z0 = centre.z - reach, NONE = -500, data = new Float32Array(side * side * 4);
  for (let i = 0; i < side * side; i++) data.set([1000, NONE, NONE, 0], i * 4);
  // Lamps and wires are in the height map too, but the mesh has no lamps worth keeping: a tall thing has to be a few metres wide.
  const height = (x: number, z: number, y: number, bridge: boolean) => (bridge ? ctx.city.heights.deck(x, z) : ctx.city.heights.surface(x, z, -Infinity)) - y;
  const nearHouse = (x: number, z: number) => { for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) if (roofed.has(`${Math.floor(x + i)},${Math.floor(z + j)}`)) return true; return false; }, roofed = new Set<string>();
  for (const f of faces) for (let t = 0; t < f.shape.length; t += 6) if (f.kind === 'wall') for (let k = 0; k < 6; k += 2) { const from = f.shape[t + k], to = f.shape[t + (k + 2) % 6]; for (let u = Math.min(from, to); u <= Math.max(from, to); u += 0.7) { const p = at(f, u, 0); roofed.add(`${Math.floor(p[0])},${Math.floor(p[2])}`); } }
  const cell = (x: number, z: number) => { const c = Math.floor((x - x0) / CELL), r = Math.floor((z - z0) / CELL); return c < 0 || r < 0 || c >= side || r >= side ? -1 : (r * side + c) * 4; };
  const cut = (i: number, from: number, to: number) => { if (i >= 0) { data[i] = Math.min(data[i], from); data[i + 1] = Math.max(data[i + 1], to); } };

  // The photographed bridge is a little wider than the modelled one: its own parapet beside the clean one goes too.
  const besideBridge = (x: number, z: number) => { for (const r of [1.1, 2.2, 3.2]) for (let a = 0; a < 8; a++) { const i = x + Math.cos(a * Math.PI / 4) * r, j = z + Math.sin(a * Math.PI / 4) * r; if (onBridge(i, j)) return paved(i, j); } return null; };
  // Tall things in the open: a coarse picture of them, spread out so that their feet stay as well.
  const COARSE = 0.5, n = Math.ceil((reach * 2) / COARSE), tall = new Uint8Array(n * n);
  if (keepTall) for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = x0 + (c + 0.5) * COARSE, z = z0 + (r + 0.5) * COARSE, beside = onBridge(x, z) ? null : besideBridge(x, z), y = beside ?? paved(x, z);
    if (y === null) continue;
    const bridge = beside !== null || onBridge(x, z), high = height(x, z, y, bridge), least = bridge ? 2.7 : 5.2;
    if (high < least || high > 60 || (!bridge && nearHouse(x, z))) continue;
    let wide = 0;
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (height(x + i, z + j, y, bridge) > least * 0.6) wide++;
    if (wide < 2) continue;
    const spread = Math.round((bridge ? 1.5 : Math.min(5.9, 0.8 + high * 0.36)) / COARSE);
    for (let j = -spread; j <= spread; j++) for (let k = -spread; k <= spread; k++) if (j * j + k * k <= spread * spread + 1 && r + j >= 0 && c + k >= 0 && r + j < n && c + k < n) tall[(r + j) * n + c + k] = 1;
  }
  for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
    const x = x0 + (c + 0.5) * CELL, z = z0 + (r + 0.5) * CELL;
    if (Math.hypot(x - centre.x, z - centre.z) > radius) continue;
    const y = paved(x, z), kept = tall[Math.min(n - 1, Math.floor((r * CELL) / COARSE)) * n + Math.min(n - 1, Math.floor((c * CELL) / COARSE))] === 1, beside = kept || onBridge(x, z) ? null : besideBridge(x, z);
    if (beside !== null) cut((r * side + c) * 4, beside - 0.8, beside + 1.9);
    else if (y !== null) cut((r * side + c) * 4, y - 1.2, y + (kept ? 0.3 : 4.3));
  }
  const back: [number, number, number][] = [];
  for (const f of faces) {
    if (f.kind === 'wall') {
      for (let u = f.u0 - 0.2; u <= f.u1 + 0.2; u += CELL * 0.7) for (let out = -0.8; out <= 1.15; out += CELL * 0.7) { const p = at(f, u, 0, out); cut(cell(p[0], p[2]), f.v0 - 0.6, f.v1); }
      // The back of a gable stands a little further in; only its top shows above the roof.
      if (!f.bridge) for (let u = f.u0 - 0.2; u <= f.u1 + 0.2; u += CELL * 0.7) for (let out = -1.9; out < -0.8; out += CELL * 0.7) { const p = at(f, u, 0, out), i = cell(p[0], p[2]); if (i >= 0 && data[i + 1] === NONE) back.push([i, f.top - 0.8, f.v1 + 0.5]); }
      for (const t of f.tunnels) for (let u = t.u0 - 0.8; u <= t.u1 + 0.8; u += CELL * 0.7) for (let out = -t.depth - 0.5; out < 0.5; out += CELL * 0.7) { const p = at(f, u, 0, out); cut(cell(p[0], p[2]), f.v0 - 1, t.top + 2.5); }
      continue;
    }
    const thick = Math.min(3, 0.75 / Math.max(0.2, f.n[1])), s = f.shape;
    for (let t = 0; t < s.length; t += 6) {
      const [ax, ay, az] = at(f, s[t], s[t + 1]), [bx, by, bz] = at(f, s[t + 2], s[t + 3]), [cx, cy, cz] = at(f, s[t + 4], s[t + 5]), area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-3) continue;
      for (let z = Math.min(az, bz, cz); z <= Math.max(az, bz, cz) + CELL; z += CELL) for (let x = Math.min(ax, bx, cx); x <= Math.max(ax, bx, cx) + CELL; x += CELL) {
        const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (v < -0.05 || w < -0.05 || v + w > 1.05) continue;
        const i = cell(x, z), h = ay * (1 - v - w) + by * v + cy * w;
        if (i >= 0 && h > data[i + 2]) { data[i + 2] = h; data[i + 3] = thick; }
      }
    }
  }
  for (const [i, from, to] of back) if (data[i + 1] === NONE || data[i + 1] > from) cut(i, from, to);
  const map = new THREE.DataTexture(Uint16Array.from(data, (v) => THREE.DataUtils.toHalfFloat(v)), side, side, THREE.RGBAFormat, THREE.HalfFloatType);
  map.minFilter = map.magFilter = THREE.NearestFilter; map.needsUpdate = true;
  const uniforms = { uCut: { value: map }, uCutAt: { value: new THREE.Vector3(x0, z0, side * CELL) } };
  const declare = 'uniform highp sampler2D uCut; uniform vec3 uCutAt;', test = (at3: string, inside = '') => `{
      vec2 cutUv = (${at3}.xz - uCutAt.xy) / uCutAt.z;
      if (abs(cutUv.x - 0.5) < 0.5 && abs(cutUv.y - 0.5) < 0.5) {
        vec4 cut = texture2D(uCut, cutUv);
        if (${at3}.y > cut.x && ${at3}.y < cut.y) discard;
        if (cut.w > 0.0 && abs(${at3}.y - cut.z) < cut.w) discard;
        ${inside}
      }
    }`;
  const near = (o: THREE.Object3D) => { const s = (o as THREE.Mesh).geometry.boundingSphere!; return Math.hypot(o.position.x - centre.x, o.position.z - centre.z) - s.radius < reach * 1.5; };

  for (const mesh of ctx.tiles) {
    if (!near(mesh)) continue;
    const material = mesh.material as THREE.Material, before = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${declare}`)
        // What is left under a roof is seen through passages only: little of the sky gets there.
        .replace('vec3 photo = photoAt(vMapUv);', `float indoors = 1.0;\n${test('vWorld', 'if (cut.w > 0.0 && ground < 7.0 && vWorld.y < cut.z - 1.0) indoors = 0.4;')}\nvec3 photo = photoAt(vMapUv);`)
        .replace('#include <opaque_fragment>', 'outgoingLight *= indoors;\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey = () => `${key}-cut`;
    material.needsUpdate = true;
  }
  // Shadows of the photo go too; the clean solids throw them instead.
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vCut; ${declare}`).replace('#include <map_fragment>', test('vCut'));
  };
  depth.customProgramCacheKey = () => 'cut-depth';
  for (const child of ctx.city.photo.children) if (child.castShadow && near(child)) (child as THREE.Mesh).customDepthMaterial = depth;
  return { data, side, cell: CELL, x0, z0 };
}
