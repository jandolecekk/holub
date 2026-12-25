import * as THREE from 'three';
import type { LookContext } from '../harness.ts';
import { noiseTexture } from '../../../src/city/noise.ts';
import { SHADOW_LAYER } from '../../../src/city/photo/photo-mesh.ts';
import { baking, clear, copyPhotos, detail, fillGlsl, pass, pictureOf, savePicture, target } from './bake.ts';
import { nearModel } from './model.ts';
import { ATLAS, GAP, at, planFaces, type Face, type Roofs, type Vec3 } from './plan.ts';
import { findWindows, grow, readGrid, wallLight, type Opening } from './windows.ts';

const HALF = ATLAS / 2, QUARTER = ATLAS / 4;
/** How far behind and in front of the wall the photo still belongs to it, in metres. */
const BEHIND = 0.9, BEFORE = 0.65;

export interface Facades { group: THREE.Group; /** Faces that were painted; the photo mesh may go there. */ faces: Face[]; note: Record<string, number> }

/** Clean building faces near `centre`, painted with colour taken straight on from the photo mesh, with real recessed windows. */
export async function buildFacades(ctx: LookContext, centre: THREE.Vector3, radius: number): Promise<Facades> {
  const { renderer, city, camera } = ctx, params = new URLSearchParams(location.search), started = performance.now();
  const model = nearModel(city, centre, radius), frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), ball = new THREE.Sphere(), eye = camera.position, everything = params.has('all');
  const plan = planFaces({
    solids: [model.buildings], bridges: model.bridges, centre: [centre.x, centre.y, centre.z], radius, ground: (x, z) => city.heights.ground(x, z), finest: Number(params.get('texel') ?? 0.03),
    // Only what is in view has its photos loaded; what faces away is never seen from here.
    wanted: (p, reach, n) => { ball.center.set(...p); ball.radius = reach; return everything || (frustum.intersectsSphere(ball) && (eye.x - p[0]) * n[0] + (eye.y - p[1]) * n[1] + (eye.z - p[2]) * n[2] > -reach * 0.2 - 0.5); },
  });
  const photos = copyPhotos(ctx.tiles), group = new THREE.Group(), kept: Face[] = [], note = { faces: plan.faces.length, kept: 0, windows: 0, atlases: plan.atlases, bridgeShift: +model.shift.toFixed(2), ms: 0 };
  const raw = target(ATLAS, { srgb: true, depth: true }), smooth = target(ATLAS, { srgb: true, mips: true }), half = target(HALF, { srgb: true }), far = target(QUARTER, { float: true, depth: true });
  const plaster = await detail(ctx, 'plaster'), stone = await detail(ctx, 'stone');
  const view = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
  const shoot = (f: Face, rt: THREE.WebGLRenderTarget, scale: number, mode: number, from: number, to: number) => {
    const u = (f.u0 + f.u1) / 2, v = (f.v0 + f.v1) / 2, w = (f.u1 - f.u0) / 2, h = (f.v1 - f.v0) / 2;
    view.left = -w; view.right = w; view.top = h; view.bottom = -h; view.updateProjectionMatrix();
    view.position.set(...at(f, u, v, 20)); view.up.set(...f.up); view.lookAt(...at(f, u, v)); view.updateMatrixWorld();
    photos.mode.value = mode; photos.plane.set(...f.n, f.d); photos.range.set(from, to);
    rt.scissorTest = true; rt.viewport.set(f.x / scale, f.y / scale, f.w / scale, f.h / scale); rt.scissor.copy(rt.viewport);
    renderer.setRenderTarget(rt); renderer.render(photos.scene, view);
  };

  for (let atlas = 0; atlas < plan.atlases; atlas++) {
    const faces = plan.faces.filter((f) => f.atlas === atlas && !f.bridge), depths = new Float32Array(QUARTER * QUARTER * 4), seen = new Uint8Array(HALF * HALF * 4);
    baking(renderer, () => {
      // How far the photographed surface lies from each plane, in front or behind.
      clear(renderer, far);
      for (const f of faces) shoot(f, far, 4, 0, -4, 6);
      renderer.readRenderTargetPixels(far, 0, 0, QUARTER, QUARTER, depths);
      clear(renderer, raw);
      for (const f of faces) { const off = usualOffset(f, depths); shoot(f, raw, 1, 1, off - (f.kind === 'wall' ? BEHIND : 0.8), off + (f.kind === 'wall' ? BEFORE : 0.6)); }
      pass(renderer, smooth, 'uniform sampler2D uFrom; varying vec2 vUv; void main() { gl_FragColor = texture2D(uFrom, vUv); }', { uFrom: { value: raw.texture } });
      pass(renderer, half, 'uniform sampler2D uFrom; varying vec2 vUv; void main() { vec4 c = textureLod(uFrom, vUv, 1.0); gl_FragColor = c.a > 0.5 ? vec4(c.rgb / c.a, 1.0) : vec4(0.0); }', { uFrom: { value: smooth.texture } });
      renderer.readRenderTargetPixels(half, 0, 0, HALF, HALF, seen);
    });
    await new Promise((r) => setTimeout(r));
    const mask = new Uint8Array(HALF * HALF * 4), shapes = new Shapes(), good: Finished[] = [];
    if (atlas === 0) for (const face of plan.faces) if (face.bridge) { kept.push(face); shapes.addStone(face); }
    for (const face of faces) {
      const read = study(face, seen, depths, mask, plan.roofs);
      if (!read) continue;
      good.push({ face, gain: read.gain, limit: read.limit }); kept.push(face); note.windows += read.windows.length;
      shapes.add(face, read.windows, city.heights.ground(...middleOf(face)));
      for (const t of read.tunnels) shapes.addTunnel(face, t);
    }
    const maskMap = new THREE.DataTexture(mask, HALF, HALF, THREE.RGBAFormat);
    maskMap.minFilter = THREE.LinearMipmapLinearFilter; maskMap.magFilter = THREE.LinearFilter; maskMap.generateMipmaps = true; maskMap.anisotropy = 8; maskMap.needsUpdate = true;
    const colour = target(ATLAS, { srgb: true, mips: true });
    colour.texture.anisotropy = 8;
    baking(renderer, () => { clear(renderer, colour); finish(renderer, colour, smooth, maskMap, good); });
    if (params.has('bake')) {
      await ctx.save(`b-atlas-${atlas}.jpg`, await savePicture(renderer, colour, 'image/jpeg'));
      await ctx.save(`b-mask-${atlas}.png`, await pictureOf(mask, HALF, HALF, 'image/png'));
    }
    const mesh = new THREE.Mesh(shapes.geometry(), wallMaterial(colour.texture, maskMap, plaster, stone));
    mesh.receiveShadow = true; group.add(mesh);
    await new Promise((r) => setTimeout(r));
  }
  photos.dispose(); raw.dispose(); smooth.dispose(); half.dispose(); far.dispose();
  group.add(shadowCaster(model.buildings, centre, radius), shadowCaster(model.bridges, centre, radius));
  note.kept = kept.length; note.ms = Math.round(performance.now() - started);
  console.info('facades', note);
  return { group, faces: kept, note };
}

const middleOf = (f: Face): [number, number] => { const p = at(f, (f.u0 + f.u1) / 2, 0, 0.5); return [p[0], p[2]]; };

/** The photographed wall rarely lies exactly in the plane of the model. */
export function usualOffset(f: Face, depths: Float32Array): number {
  const list: number[] = [];
  for (let y = f.y / 4; y < (f.y + f.h) / 4; y++) for (let x = f.x / 4; x < (f.x + f.w) / 4; x++) { const i = (y * QUARTER + x) * 4; if (depths[i + 3] > 0.5 && Math.abs(depths[i]) < 0.95) list.push(depths[i]); }
  if (list.length < 6) return 0;
  list.sort((a, b) => a - b);
  return Math.max(-0.6, Math.min(0.6, list[Math.floor(list.length / 2)]));
}

/**
 * Reads what the photo shows of one face: which part of the rectangle is wall, where one can walk through, where the
 * windows are, and how the midday light has to be evened out. Writes the mask: red = solid, green = evening-out.
 */
interface Passage { /** Outline over the top from left to right, in metres on the face. */ line: [number, number][]; bottom: number; depth: number }

export function study(f: Face, seen: Uint8Array, depths: Float32Array, mask: Uint8Array, roofs?: Roofs): { windows: Opening[]; gain: Vec3; limit: number; tunnels: Passage[] } | null {
  const w = f.w / 2, h = f.h / 2, x0 = f.x / 2, y0 = f.y / 2, n = w * h, su = (f.u1 - f.u0) / w, sv = (f.v1 - f.v0) / h, solid = inside(f, w, h);
  const light = new Float32Array(n), known = new Uint8Array(n);
  let part = 0, shown = 0, behind = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = ((y + y0) * HALF + x + x0) * 4;
    if (seen[o + 3] > 127) { known[i] = 1; light[i] = (seen[o] * 0.25 + seen[o + 1] * 0.6 + seen[o + 2] * 0.15) / 255; }
    if (solid[i] > 0.5) { part++; shown += known[i]; const q = (Math.floor((y + y0) / 2) * QUARTER + Math.floor((x + x0) / 2)) * 4; if (depths[q + 3] > 0.5 && depths[q] > 1) behind++; }
  }
  const poor = shown / Math.max(1, part) < (f.kind === 'wall' ? 0.28 : 0.35);
  // Mostly behind something else in the photo: an inner wall of the model.
  if (!part || (poor || behind > part * 0.45)) return null;

  const picture = { w, h, texel: (su + sv) / 2, light, known }, wall = wallLight(picture), cover = new Float32Array(solid), raise = new Uint8Array(n), tunnels: Passage[] = [];
  // Parasols and vans in the sun in front of a shaded wall.
  if (f.kind === 'wall' && f.top - f.v0 > 7) for (let y = 0; y < Math.min(h, 5.5 / sv); y++) for (let x = 0; x < w; x++) if (light[y * w + x] > wall.usual * 1.45) known[y * w + x] = 0;
  if (f.kind === 'wall') {
    // Passages: no wall in the photo, but something well behind it, or nothing at all near the ground.
    let open: Uint8Array = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (known[i] || solid[i] < 0.5) continue;
      const o = (Math.floor((y + y0) / 2) * QUARTER + Math.floor((x + x0) / 2)) * 4;
      // Or sky: the real gable is lower or slimmer than the model.
      const low = depths[o + 3] > 0.5 ? depths[o] < -BEHIND : (y * sv > 0.4 && y * sv < 12) || f.v0 + y * sv > f.top - 7;
      if (low) open[i] = 1;
    }
    const reach = Math.max(1, Math.round(0.45 / Math.max(su, sv)));
    if (reach * 2 < Math.min(w, h)) { open = grow(grow(open, w, h, reach, 0), w, h, reach, 1); } else open.fill(0);
    const deep = (i: number) => { const x = i % w, o = (Math.floor(((i - x) / w + y0) / 2) * QUARTER + Math.floor((x + x0) / 2)) * 4; return depths[o + 3] > 0.5 && depths[o] < -BEHIND; };
    if (roofs && findTunnels(f, open, w, h, su, sv, roofs, deep, tunnels)) {
      // The photo often closes the top of a gate with a bright crust in the plane of the wall. It belongs to the opening.
      let edge: number[] = [];
      for (let i = 0; i < n; i++) if (open[i]) edge.push(i);
      for (let step = 0; step < 3 / Math.max(su, sv) && edge.length; step++) {
        const next: number[] = [];
        for (const i of edge) { const x = i % w; for (const k of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (k >= 0 && k < n && !open[k] && solid[k] > 0.5 && (!known[k] || light[k] > wall.usual * 1.5)) { open[k] = 1; next.push(k); } }
        edge = next;
      }
      if (reach * 2 < Math.min(w, h)) open = grow(grow(open, w, h, reach, 1), w, h, reach, 0);
      tunnels.length = 0; f.tunnels.length = 0; findTunnels(f, open, w, h, su, sv, roofs, deep, tunnels);
    }
    for (let i = 0; i < n; i++) if (open[i]) cover[i] = 0;
    footOf(known, solid, open, w, h, sv, raise);
    // Gables, balustrades and statues above the model, as far as they hang together with the wall and stand upright.
    const stack: number[] = [], above = (x: number, y: number) => { const i = y * w + x, o = (Math.floor((y + y0) / 2) * QUARTER + Math.floor((x + x0) / 2)) * 4; return known[i] === 1 && solid[i] < 0.5 && (depths[o + 3] < 0.5 || Math.abs(depths[o + 1]) < 0.5); };
    const extra = new Uint8Array(n);
    for (let y = 1; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (solid[i - w] >= 0.5 && solid[i] < 0.5 && above(x, y)) { extra[i] = 1; stack.push(i); } }
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i - x) / w;
      for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y + 1]]) if (a >= 0 && a < w && b < h && !extra[b * w + a] && above(a, b)) { extra[b * w + a] = 1; stack.push(b * w + a); }
    }
    for (let i = 0; i < n; i++) if (extra[i]) cover[i] = 1;
    for (let i = 0; i < 3; i++) soften(cover, w, h);
  }

  let windows: Opening[] = [];
  if (f.kind === 'wall' && picture.texel < 0.15 && f.u1 - f.u0 > 2 && f.v1 - f.v0 > 3) {
    windows = findWindows(picture, wall).map((o) => ({ u0: (o.u0 / picture.texel) * su - 0.03, u1: (o.u1 / picture.texel) * su + 0.03, v0: (o.v0 / picture.texel) * sv - 0.03, v1: (o.v1 / picture.texel) * sv + 0.03 }))
      .filter((o) => {
        for (const [a, b] of [[o.u0 - 0.1, o.v0 - 0.1], [o.u1 + 0.1, o.v0 - 0.1], [o.u0 - 0.1, o.v1 + 0.1], [o.u1 + 0.1, o.v1 + 0.1], [(o.u0 + o.u1) / 2, (o.v0 + o.v1) / 2]]) { const x = Math.floor(a / su), y = Math.floor(b / sv); if (x < 0 || y < 0 || x >= w || y >= h || cover[y * w + x] < 0.9) return false; }
        return true;
      });
    for (const o of windows) for (let y = Math.floor(o.v0 / sv) - 1; y <= o.v1 / sv + 1; y++) for (let x = Math.floor(o.u0 / su) - 1; x <= o.u1 / su + 1; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const a = overlap(x * su, (x + 1) * su, o.u0, o.u1) / su, b = overlap(y * sv, (y + 1) * sv, o.v0, o.v1) / sv;
      cover[y * w + x] *= 1 - a * b;
    }
  }

  // The colour of the plain wall: brighter dots only, so windows and shadows do not count.
  const sum = [0, 0, 0]; let count = 0;
  for (let i = 0; i < n; i++) if (known[i] && solid[i] > 0.5 && light[i] > wall.usual * 0.85 && light[i] < wall.usual * 1.3) { const o = ((Math.floor(i / w) + y0) * HALF + (i % w) + x0) * 4; for (let k = 0; k < 3; k++) sum[k] += (seen[o + k] / 255) ** 2.2; count++; }
  // `limit`: nothing on a wall is much brighter than the wall; what is, was a parasol or a van in front of it.
  const gain: Vec3 = [1, 1, 1]; let limit = 0.85;
  if (count) {
    const c = sum.map((v) => Math.max(v / count, 0.004)), bright = c[0] * 0.25 + c[1] * 0.6 + c[2] * 0.15;
    // How blue the plain wall is tells whether it was photographed in shade. Shade comes up, sun comes down, and beyond
    // that every wall keeps its own brightness: black sandstone stays black.
    const shady = Math.min(1, Math.max(0, Math.log(c[2] / c[0] / 1.1) / Math.log(2))), sunny = 1.2 - 0.45 * Math.min(1, Math.max(0, (bright - 0.1) / 0.4));
    const wanted = Math.min(f.kind === 'wall' ? 0.5 : 0.34, Math.max(0.04, bright * (sunny + (2.2 - sunny) * shady))), lift = Math.min(6, wanted / bright);
    // Shade is lit by blue sky: take out most of the blue that is more than the red.
    const blue = Math.max(0, Math.log(c[2] / (c[0] * 0.86))) * 0.8;
    gain[0] = lift * Math.exp(blue * 0.42); gain[1] = lift * Math.exp(blue * 0.05); gain[2] = lift * Math.exp(-blue * 0.58);
  }
  for (let y = -GAP / 4; y < h + GAP / 4; y++) for (let x = -GAP / 4; x < w + GAP / 4; x++) {
    const cx = Math.max(0, Math.min(w - 1, x)), cy = Math.max(0, Math.min(h - 1, y)), o = ((y + y0) * HALF + x + x0) * 4, local = readGrid(wall, (cx + 0.5) / w, (cy + 0.5) / h);
    mask[o] = cover[cy * w + cx] * 255;
    mask[o + 1] = Math.max(0.55, Math.min(1.9, (wall.usual / Math.max(local, 0.02)) ** 0.6)) * 127; mask[o + 2] = raise[cy * w + cx]; mask[o + 3] = 255;
  }
  return { windows, gain, limit, tunnels };
}

/**
 * Stalls hide the foot of many walls. Each hidden column goes on downwards the way it looks just above the gap, so the
 * arches and piers of an arcade reach the ground. `raise` is how many dots higher the picture has to be read.
 */
function footOf(known: Uint8Array, solid: Float32Array, open: Uint8Array, w: number, h: number, sv: number, raise: Uint8Array) {
  const most = Math.min(h - 1, Math.floor(6 / sv)), above = Math.ceil(0.4 / sv), first = new Int32Array(w).fill(-1);
  for (let x = 0; x < w; x++) {
    let last = -1;
    for (let y = 0; y < most; y++) if (solid[y * w + x] > 0.5 && !known[y * w + x] && !open[y * w + x]) last = y;
    if (last >= 0) first[x] = Math.min(h - 1, last + above);
  }
  // Neighbouring columns read from about the same height, or the edge of a parasol would show as a comb.
  const reach = Math.max(1, Math.round(0.4 / sv)), even = first.map((v, x) => { if (v < 0) return v; let top = v; for (let i = Math.max(0, x - reach); i <= Math.min(w - 1, x + reach); i++) top = Math.max(top, first[i]); return top; });
  for (let x = 0; x < w; x++) if (even[x] > 0) for (let y = 0; y < even[x]; y++) if (!known[y * w + x] || y < first[x] - above) raise[y * w + x] = Math.min(255, even[x] - y);
}

/**
 * Openings that lead right through a building get a clean vault instead of the melted one of the photo. Gaps low down
 * where the photo shows nothing at all behind the wall are closed again: those are only blind spots.
 */
function findTunnels(f: Face, open: Uint8Array, w: number, h: number, su: number, sv: number, roofs: Roofs, deep: (i: number) => boolean, out: Passage[]): boolean {
  const seen = new Uint8Array(open.length), stack: number[] = [];
  for (let s = 0; s < open.length; s++) {
    if (!open[s] || seen[s]) continue;
    const tops = new Int32Array(w).fill(-1); let x0 = w, x1 = 0, y0 = h, y1 = 0;
    const all: number[] = []; let hits = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i - x) / w;
      all.push(i); if (deep(i)) hits++;
      tops[x] = Math.max(tops[x], y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const k of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (k >= 0 && open[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
    }
    if (hits < all.length * 0.08) { if (y0 * sv < 6) for (const i of all) open[i] = 0; continue; }
    if ((x1 - x0) * su < 2.2 || (x1 - x0) * su > 12 || (y1 - y0) * sv < 2.4) continue;
    const middle = f.v0 + ((y0 + y1) / 2) * sv, u = f.u0 + ((x0 + x1 + 1) / 2) * su;
    let depth = 0, within = false;
    for (let d = 0.8; d < 20; d += 0.4) { const p = at(f, u, 0, -d), inside = roofs.height(p[0], p[2]) > middle; if (inside) within = true; else if (within) { depth = d; break; } }
    if (!depth) continue;
    const line: [number, number][] = [], steps = Math.max(6, Math.round(((x1 - x0) * su) / 0.3)), near = Math.max(1, Math.round(0.35 / su));
    for (let i = 0; i <= steps; i++) {
      const x = x0 + ((x1 - x0) * i) / steps; let sum = 0, count = 0;
      for (let k = Math.max(x0, Math.round(x) - near); k <= Math.min(x1, Math.round(x) + near); k++) if (tops[k] >= 0) { sum += tops[k] + 1; count++; }
      if (count) line.push([f.u0 + (x + (i === steps ? 1 : 0)) * su, f.v0 + (sum / count) * sv + 0.06]);
    }
    out.push({ line, bottom: f.v0 + y0 * sv - 1, depth });
    f.tunnels.push({ u0: f.u0 + x0 * su, u1: f.u0 + (x1 + 1) * su, top: f.v0 + y1 * sv, depth });
  }
  return out.length > 0;
}

const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));

/** Which part of each dot lies inside the triangles of the face. */
function inside(f: Face, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h), s = f.shape, U = (u: number) => ((u - f.u0) / (f.u1 - f.u0)) * w, V = (v: number) => ((v - f.v0) / (f.v1 - f.v0)) * h, steps = [0.25, 0.75];
  for (let t = 0; t < s.length; t += 6) {
    const ax = U(s[t]), ay = V(s[t + 1]), bx = U(s[t + 2]), by = V(s[t + 3]), cx = U(s[t + 4]), cy = V(s[t + 5]), area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-6) continue;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y < Math.min(h, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x < Math.min(w, Math.max(ax, bx, cx)); x++) for (const p of steps) for (const q of steps) {
      const v = ((x + p - ax) * (cy - ay) - (cx - ax) * (y + q - ay)) / area, u = ((bx - ax) * (y + q - ay) - (x + p - ax) * (by - ay)) / area;
      if (v >= -1e-4 && u >= -1e-4 && v + u <= 1.0001) out[y * w + x] += 0.25;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i]);
  return out;
}

/** Rounds the stairs of cut-out edges, but leaves the straight border of the rectangle alone. */
function soften(c: Float32Array, w: number, h: number) {
  const from = Float32Array.from(c);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += from[Math.max(0, Math.min(h - 1, y + j)) * w + Math.max(0, Math.min(w - 1, x + i))];
    c[y * w + x] = sum / 9;
  }
}

interface Finished { face: Face; gain: Vec3; limit: number }

/** Fills holes, evens out the midday light and sharpens a little. One rectangle per face, a few dots larger than the face. */
function finish(renderer: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget, from: THREE.WebGLRenderTarget, mask: THREE.Texture, faces: Finished[]) {
  if (!faces.length) return;
  const spots: number[] = [], gains: number[] = [], pad = GAP / 2;
  for (const { face: f, gain, limit } of faces) {
    const a = (f.x - pad) / ATLAS, b = (f.y - pad) / ATLAS, c = (f.x + f.w + pad) / ATLAS, d = (f.y + f.h + pad) / ATLAS;
    for (const [x, y] of [[a, b], [c, b], [c, d], [a, b], [c, d], [a, d]]) { spots.push(x, y, 0); gains.push(...gain, limit); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3)); geometry.setAttribute('aGain', new THREE.Float32BufferAttribute(gains, 4));
  const material = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { uFrom: { value: from.texture }, uMask: { value: mask } },
    vertexShader: 'attribute vec4 aGain; varying vec4 vGain; varying vec2 vAt; void main() { vGain = aGain; vAt = position.xy; gl_Position = vec4(position.xy * 2.0 - 1.0, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D uFrom, uMask; varying vec4 vGain; varying vec2 vAt; ${fillGlsl}
      void main() {
        vec2 from = vAt + vec2(0.0, floor(texelFetch(uMask, ivec2(vAt * ${HALF}.0), 0).b * 255.0 + 0.5) / ${HALF}.0);
        vec3 c = filled(uFrom, from, 0.0, 9.0).rgb, around = filled(uFrom, from, 2.0, 9.0).rgb;
        c = max(c + (c - around) * 0.55, c * 0.45);
        // Colour in the darkest dots of a jpeg is mostly noise.
        float seen = dot(around, vec3(0.25, 0.60, 0.15));
        c = mix(dot(c, vec3(0.25, 0.60, 0.15)) * vec3(0.98, 1.0, 1.06), c, 0.35 + 0.65 * smoothstep(0.01, 0.12, seen));
        float even = texture2D(uMask, vAt).g * 255.0 / 127.0;
        // Brightness is evened out in the scale of the jpeg, where the wall was measured.
        c *= vGain.rgb * pow(max(even, 0.05), 2.2);
        float bright = dot(c, vec3(0.25, 0.60, 0.15));
        c *= min(1.0, vGain.w / max(bright, 0.001));
        gl_FragColor = vec4(clamp(c, 0.0, 0.85), 1.0);
      }`,
  });
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; scene.add(mesh);
  renderer.setRenderTarget(to); renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  material.dispose(); geometry.dispose();
}

const WALL = 0, ROOF = 1, GLASS = 2, TRIM = 3, STONE = 4, VAULT = 5, DEEP = 0.2;

/** Collects walls, roofs, panes, reveals and sills into one mesh per atlas. */
export class Shapes {
  private readonly position: number[] = []; private readonly normal: number[] = []; private readonly uv: number[] = []; private readonly spot: number[] = []; private readonly kind: number[] = [];

  add(f: Face, windows: Opening[], ground: number) {
    const uvOf = (u: number, v: number): [number, number] => [(f.x + ((u - f.u0) / (f.u1 - f.u0)) * f.w) / ATLAS, (f.y + ((v - f.v0) / (f.v1 - f.v0)) * f.h) / ATLAS], seed = Math.abs(Math.sin(f.d * 12.9 + f.u0 * 78.2)) % 1;
    if (f.kind === 'roof') { const s = f.shape; for (let t = 0; t < s.length; t += 6) this.turned(f, [[s[t], s[t + 1]], [s[t + 2], s[t + 3]], [s[t + 4], s[t + 5]]], uvOf, seed); return; }
    this.quad([[f.u0, f.v0], [f.u1, f.v0], [f.u1, f.v1], [f.u0, f.v1]].map(([u, v]) => at(f, u, v)), f.n, [[f.u0, f.v0], [f.u1, f.v0], [f.u1, f.v1], [f.u0, f.v1]].map(([u, v]) => uvOf(u, v)), [[f.u0, f.v0], [f.u1, f.v0], [f.u1, f.v1], [f.u0, f.v1]].map(([u, v]) => [u, v, v - ground, seed]), WALL);
    for (const o of windows) {
      const a = f.u0 + o.u0, b = f.u0 + o.u1, c = f.v0 + o.v0, d = f.v0 + o.v1, W = b - a, H = d - c, id = Math.abs(Math.sin(a * 91.7 + c * 47.3 + f.d)) % 1;
      this.quad([at(f, a, c, -DEEP), at(f, b, c, -DEEP), at(f, b, d, -DEEP), at(f, a, d, -DEEP)], f.n, [uvOf(a, c), uvOf(b, c), uvOf(b, d), uvOf(a, d)], [[0, 0, W, H], [W, 0, W, H], [W, H, W, H], [0, H, W, H]], GLASS + id * 0.45);
      // The four sides of the hole take the colour of the wall beside it. x of the spot: 0 at the wall, 1 at the pane.
      const side = (p: [number, number], q: [number, number], n: Vec3, from: [number, number]) => { const t = uvOf(...from); this.quad([at(f, ...p), at(f, ...q), at(f, ...q, -DEEP), at(f, ...p, -DEEP)], n, [t, t, t, t], [[0, 0, 0, 0], [0, 1, 0, 0], [1, 1, 0, 0], [1, 0, 0, 0]], TRIM); };
      const m = (a + b) / 2, k = (c + d) / 2, minus = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];
      side([a, c], [a, d], f.right, [a - 0.16, k]); side([b, c], [b, d], minus(f.right), [b + 0.16, k]);
      side([a, d], [b, d], minus(f.up), [m, d + 0.16]); side([a, c], [b, c], f.up, [m, c - 0.16]);
      // A sill that sticks out a little.
      const l = a - 0.07, r = b + 0.07, out = 0.09, low = c - 0.09, t = uvOf(m, c - 0.2), same: [number, number][] = [t, t, t, t], plain = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      this.quad([at(f, l, low, out), at(f, r, low, out), at(f, r, c, out), at(f, l, c, out)], f.n, same, plain, TRIM);
      this.quad([at(f, l, c, out), at(f, r, c, out), at(f, r, c, 0), at(f, l, c, 0)], f.up, same, plain, TRIM);
      this.quad([at(f, l, low, 0), at(f, r, low, 0), at(f, r, low, out), at(f, l, low, out)], minus(f.up), same, [[1, 0, 0, 0], [1, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], TRIM);
    }
  }

  /** Bridges are drawn as sandstone blocks: the photo of a parapet full of people is no use. */
  addStone(f: Face) { const s = f.shape; for (let t = 0; t < s.length; t += 6) this.turned(f, [[s[t], s[t + 1]], [s[t + 2], s[t + 3]], [s[t + 4], s[t + 5]]], () => [0, 0], 0, STONE, f.top); }

  addTunnel(f: Face, t: Passage) {
    const line: [number, number][] = [[t.line[0][0], t.bottom], ...t.line, [t.line[t.line.length - 1][0], t.bottom]], none: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]];
    let run = 0;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = line[i - 1], [c, d] = line[i], l = Math.hypot(c - a, d - b);
      if (l < 1e-3) continue;
      const n = [0, 1, 2].map((k) => (f.right[k] * (d - b) - f.up[k] * (c - a)) / l) as Vec3;
      this.quad([at(f, a, b), at(f, c, d), at(f, c, d, -t.depth), at(f, a, b, -t.depth)], n, none, [[run, 0, t.depth, 0], [run + l, 0, t.depth, 0], [run + l, t.depth, t.depth, 0], [run, t.depth, t.depth, 0]], VAULT);
      run += l;
    }
  }

  /** Corners in any order: turned so that the front looks along the normal. */
  private quad(p: Vec3[], n: Vec3, uv: [number, number][], spot: number[][], kind: number) {
    const [a, b, c] = p, x = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), y = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), z = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (const i of x * n[0] + y * n[1] + z * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { this.position.push(...p[i]); this.normal.push(...n); this.uv.push(...uv[i]); this.spot.push(...spot[i]); this.kind.push(kind); }
  }

  private turned(f: Face, c: number[][], uvOf: (u: number, v: number) => [number, number], seed: number, kind = ROOF, height = 9) {
    const area = (c[1][0] - c[0][0]) * (c[2][1] - c[0][1]) - (c[2][0] - c[0][0]) * (c[1][1] - c[0][1]);
    for (const i of area >= 0 ? [0, 1, 2] : [0, 2, 1]) { this.position.push(...at(f, c[i][0], c[i][1])); this.normal.push(...f.n); this.uv.push(...uvOf(c[i][0], c[i][1])); this.spot.push(c[i][0], c[i][1], height, seed); this.kind.push(kind); }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aSpot', new THREE.Float32BufferAttribute(this.spot, 4)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 1));
    return g;
  }
}

/** The sky as the photo material sees it, so clean and photographed parts match. Needs the haze code of atmosphere.ts. */
export const skyGlsl = `
  vec3 skyFrom(vec3 facing) {
    vec3 c = mix(vec3(0.40, 0.36, 0.44), vec3(0.95, 0.60, 0.40), towardsSun(facing + vec3(0.0, 0.0001, 0.0)) * (1.0 - abs(facing.y)));
    return mix(c, vec3(0.40, 0.46, 0.68), max(facing.y, 0.0) * 0.8) * (0.62 + 0.38 * facing.y);
  }`;

export function wallMaterial(map: THREE.Texture, mask: THREE.Texture, plaster: THREE.Texture, stone: THREE.Texture): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uMask: { value: mask }, uNoise: { value: noiseTexture() }, uPlaster: { value: plaster }, uStone: { value: stone } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSpot; attribute float aKind; varying vec4 vSpot; varying float vKind; varying vec3 vWorld, vOut;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = aSpot; vKind = aKind; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; vOut = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uMask, uNoise, uPlaster, uStone; varying vec4 vSpot; varying float vKind; varying vec3 vWorld, vOut;
        vec2 bump = vec2(0.0); float pane = 0.0, shade = 1.0, rough = 0.92, lamp = 0.0;`)
      .replace('void main() {', `${skyGlsl}\nvoid main() {`)
      .replace('#include <map_fragment>', `
        vec3 photo = texture2D(map, vMapUv).rgb; float solid = texture2D(uMask, vMapUv).r;
        float pixel = max(length(dFdx(vWorld)), length(dFdy(vWorld))), close = 1.0 - smoothstep(0.006, 0.05, pixel);
        diffuseColor.rgb = photo;
        if (vKind < 1.5) {
          if (vKind < 0.5) diffuseColor.a = solid;
          vec4 a = texture2D(uNoise, vSpot.xy * 0.21), b = texture2D(uNoise, vSpot.xy * 1.3 + 0.3);
          vec3 fine = mix(texture2D(uStone, vec2(vSpot.x, -vSpot.y) / 1.7).rgb, texture2D(uPlaster, vec2(vSpot.x, -vSpot.y) / 2.0).rgb, smoothstep(0.10, 0.17, dot(photo, vec3(0.25, 0.60, 0.15))));
          diffuseColor.rgb *= mix(1.0, (0.85 + 0.30 * a.b) * (0.90 + 0.20 * b.a) * mix(1.0, fine.b * 2.0, 0.85), close);
          // Darker dots of the photo are treated as deeper: cornices and joints catch the light.
          vec2 dot1 = 1.5 / vec2(textureSize(map, 0));
          float right = dot(texture2D(map, vMapUv + vec2(dot1.x, 0.0)).rgb, vec3(0.333)), left = dot(texture2D(map, vMapUv - vec2(dot1.x, 0.0)).rgb, vec3(0.333));
          float over = dot(texture2D(map, vMapUv + vec2(0.0, dot1.y)).rgb, vec3(0.333)), under = dot(texture2D(map, vMapUv - vec2(0.0, dot1.y)).rgb, vec3(0.333));
          float base = max(dot(photo, vec3(0.333)), 0.05);
          bump = clamp(vec2(left - right, under - over) / base * 0.8, -0.6, 0.6) * close + ((a.rg - 0.5) * 0.15 + (b.rg - 0.5) * 0.15) * close + (fine.rg - 0.5) * 1.3 * close;
          if (vKind < 0.5) shade = mix(0.55, 1.0, smoothstep(0.0, 1.8, vSpot.z));
          else if (photo.r > photo.b * 2.0 && photo.r > 0.05) {
            // Red roofs get rows of tiles.
            float seen = 1.0 - smoothstep(0.03, 0.12, pixel); vec2 tile = vSpot.xy / vec2(0.19, 0.30); tile.x += 0.5 * mod(floor(tile.y), 2.0);
            vec2 q = fract(tile); bump += seen * vec2((q.x - 0.5) * 1.1, 0.35 - q.y * 0.5); diffuseColor.rgb *= mix(1.0, (0.78 + 0.44 * fract(sin(dot(floor(tile), vec2(12.9898, 78.233))) * 43758.5453)) * smoothstep(0.0, 0.16, q.y + 0.03), seen);
          }
        } else if (vKind < 2.75) {
          float id = (vKind - 2.0) / 0.45; vec2 q = vSpot.xy, s = vSpot.zw;
          // Frame, post and rail are drawn, not photographed, so they stay crisp. The panes keep a hint of the photo.
          float edge = min(min(q.x, s.x - q.x), min(q.y, s.y - q.y)) - 0.065;
          if (s.x > 0.75) edge = min(edge, abs(q.x - s.x * 0.5) - 0.04);
          if (s.y > 1.25) edge = min(edge, abs(q.y - s.y * 0.68) - 0.035);
          float frame = 1.0 - smoothstep(-pixel * 0.5, pixel * 0.5, edge);
          pane = 1.0 - frame;
          vec3 wood = id < 0.7 ? vec3(0.42, 0.40, 0.36) : vec3(0.16, 0.10, 0.06);
          shade = mix(0.55, 1.0, smoothstep(0.0, 0.35, min(min(q.x, s.x - q.x) * 1.6, (s.y - q.y) * 0.8) + 0.05));
          diffuseColor.rgb = mix(photo * 0.22 + 0.004, wood * (0.85 + 0.3 * texture2D(uNoise, q * vec2(3.0, 0.4)).a), frame);
          rough = mix(0.08, 0.6, frame);
          bump = (texture2D(uNoise, q * 0.09 + id * 7.0).rg - 0.5) * 0.10 * pane + (vec2(fract(id * 37.0), fract(id * 91.0)) - 0.5) * 0.05 * pane;
          lamp = step(0.9, fract(id * 53.0)) * pane * (0.35 + 0.65 * smoothstep(0.0, s.y, q.y));
        } else if (vKind > 4.5) {
          // Inside a gate: light comes in from both ends only.
          vec3 fine = texture2D(uStone, vSpot.xy / 1.7).rgb;
          float in_ = min(vSpot.y, vSpot.z - vSpot.y);
          shade = 0.10 + 0.75 * exp(-max(in_, 0.0) * 0.55); diffuseColor.rgb = vec3(0.105, 0.088, 0.068) * mix(1.0, fine.b * 2.0, 0.8);
        } else if (vKind > 3.5) {
          vec2 q = vSpot.xy; bool lying = abs(vOut.y) > 0.6;
          if (lying) q = vWorld.xz;
          vec3 fine = texture2D(uStone, vec2(q.x, -q.y) / 1.9).rgb; vec4 dirt = texture2D(uNoise, vWorld.xz * 0.13 + vWorld.y * 0.21);
          float tone = 1.0, joint = 0.0;
          if (!lying) {
            // Courses of 45 cm counted down from the top, blocks of about 95 cm.
            vec2 block = vec2(q.x / 0.95, (vSpot.z - q.y) / 0.45); block.x += 0.5 * mod(floor(block.y), 2.0);
            vec2 e = (0.5 - abs(fract(block) - 0.5)) * vec2(0.95, 0.45);
            joint = (1.0 - smoothstep(0.006, 0.006 + max(pixel, 0.012), min(e.x, e.y))) * (1.0 - smoothstep(0.03, 0.10, pixel));
            tone = 0.78 + 0.44 * fract(sin(dot(floor(block), vec2(12.9898, 78.233))) * 43758.5453);
            tone *= mix(1.0, 0.72 + 0.4 * dirt.b, 0.8);
          } else tone = 1.15 * (0.75 + 0.5 * dirt.b);
          diffuseColor.rgb = vec3(0.150, 0.124, 0.094) * tone * mix(1.0, fine.b * 2.0, 0.85) * (1.0 - 0.6 * joint);
          bump = (fine.rg - 0.5) * 1.5 * close; rough = 0.95;
        } else {
          shade = 1.0 - 0.5 * vSpot.x; diffuseColor.rgb = photo * (0.88 + 0.24 * texture2D(uNoise, vWorld.xy * 1.1 + vWorld.zz).a);
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', `
        vec3 outward = normalize(vOut) * faceDirection, sideways = abs(outward.y) > 0.999 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), outward)), upward = cross(outward, sideways);
        vec3 bent = normalize(outward + sideways * bump.x + upward * bump.y);
        normal = normalize((viewMatrix * vec4(bent, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse += skyFrom(bent) * 0.45 * diffuseColor.rgb;
        reflectedLight.indirectDiffuse *= shade; reflectedLight.indirectSpecular *= shade * (vKind < 1.75 || vKind > 2.75 ? 0.5 : 1.0);
        reflectedLight.directDiffuse *= vKind > 4.5 ? shade : 1.0;`)
      .replace('#include <opaque_fragment>', `
        if (pane > 0.0) {
          // Two panes of glass in front of a dark room: what counts is the sky, or the houses opposite, seen in them.
          vec3 look = normalize(vWorld - cameraPosition), ray = reflect(look, bent);
          float facing = clamp(-dot(look, bent), 0.0, 1.0), much = 0.14 + 0.86 * pow(1.0 - facing, 4.0), up = clamp(ray.y, 0.0, 1.0);
          vec3 mirrored = mix(horizonColor(towardsSun(ray)), vec3(0.16, 0.22, 0.46), smoothstep(0.05, 0.6, up));
          mirrored = mix(vec3(0.10, 0.07, 0.065), mirrored, smoothstep(0.02, 0.22, ray.y + (texture2D(uNoise, ray.xz * 0.6).b - 0.5) * 0.15));
          outgoingLight += pane * shade * much * mirrored + lamp * vec3(0.75, 0.36, 0.10) * 0.55;
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'rebuilt-wall';
  return material;
}

/** The solids throw the shadows. Seen only by the sun, like the shapes the game uses for that. */
function shadowCaster(solids: Float32Array, centre: THREE.Vector3, radius: number): THREE.Mesh {
  const near: number[] = [];
  for (let t = 0; t < solids.length; t += 9) if (Math.hypot(solids[t] - centre.x, solids[t + 2] - centre.z) < radius + 15) for (let k = 0; k < 9; k++) near.push(solids[t + k]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(near, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.castShadow = true; mesh.layers.set(SHADOW_LAYER);
  return mesh;
}
