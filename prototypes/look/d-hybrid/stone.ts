import * as THREE from 'three';
import { noiseTexture } from '../../../src/city/noise.ts';
import { ACROSS, ALONG, END, GATE, TOWER, fromBridge, gateHeight, north, south } from './bridge.ts';
import { placeholder, type Placeholder } from './figures.ts';
import { cityLight, worldPosition } from './light.ts';
import type { Hole, Survey } from './survey.ts';

type Vec3 = [x: number, y: number, z: number];

/** Collects plain triangles. `foot` is the height above the thing's own base, `run` the length along it in metres (-1: no joints). */
class Mason {
  readonly position: number[] = []; readonly normal: number[] = []; readonly info: number[] = [];

  triangle(a: Vec3, b: Vec3, c: Vec3, na: Vec3, nb: Vec3, nc: Vec3, base: number, runs = [-1, -1, -1]) {
    this.position.push(...a, ...b, ...c); this.normal.push(...na, ...nb, ...nc);
    this.info.push(a[1] - base, runs[0], b[1] - base, runs[1], c[1] - base, runs[2]);
  }
  /** Four corners in order around; the normal follows from them. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, base: number, runs = [-1, -1, -1, -1]) {
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
    const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
    if (l < 1e-7) return;
    n[0] /= l; n[1] /= l; n[2] /= l;
    this.triangle(a, b, c, n, n, n, base, [runs[0], runs[1], runs[2]]); this.triangle(a, c, d, n, n, n, base, [runs[0], runs[2], runs[3]]);
  }
  /** A moulded block: `profile` lists [half width beyond the block, height] from bottom to top; it runs around with sharp mitred corners. */
  block(x: number, z: number, angle: number, halfU: number, halfV: number, base: number, profile: [out: number, y: number][], from = base) {
    const c = Math.cos(angle), s = Math.sin(angle), at = (u: number, v: number, y: number): Vec3 => [x + u * c - v * s, from + y, z + u * s + v * c];
    const ring = ([o, y]: [number, number]) => [at(-halfU - o, -halfV - o, y), at(halfU + o, -halfV - o, y), at(halfU + o, halfV + o, y), at(-halfU - o, halfV + o, y)];
    for (let i = 1; i < profile.length; i++) { const a = ring(profile[i - 1]), b = ring(profile[i]); for (let k = 0; k < 4; k++) { const m = (k + 1) % 4; this.quad(a[k], b[k], b[m], a[m], base); } }
    const t = ring(profile[profile.length - 1]); this.quad(t[0], t[3], t[2], t[1], base);
  }
  /** A turned piece: [radius, height] from bottom to top. */
  turned(x: number, z: number, base: number, from: number, profile: [r: number, y: number][], sides: number) {
    for (let i = 1; i < profile.length; i++) {
      const [r0, y0] = profile[i - 1], [r1, y1] = profile[i], l = Math.hypot(r1 - r0, y1 - y0) || 1, out = (y1 - y0) / l, up = (r0 - r1) / l;
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2, b = ((k + 1) / sides) * Math.PI * 2, p = (r: number, t: number, y: number): Vec3 => [x + Math.cos(t) * r, from + y, z + Math.sin(t) * r], n = (t: number): Vec3 => [Math.cos(t) * out, up, Math.sin(t) * out];
        this.triangle(p(r0, a, y0), p(r1, a, y1), p(r1, b, y1), n(a), n(a), n(b), base); this.triangle(p(r0, a, y0), p(r1, b, y1), p(r0, b, y0), n(a), n(b), n(b), base);
      }
    }
  }
  /** Runs a cross section ([across, up], clockwise seen along the way) along a line of points. */
  sweep(line: { at: Vec3; across: readonly [number, number] }[], section: [across: number, up: number][], foot = 0) {
    let run = 0;
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1], q = line[i], length = Math.hypot(q.at[0] - p.at[0], q.at[2] - p.at[2]);
      const place = (e: typeof p, [o, y]: [number, number]): Vec3 => [e.at[0] + e.across[0] * o, e.at[1] + y, e.at[2] + e.across[1] * o];
      for (let k = 1; k < section.length; k++) this.quad(place(p, section[k - 1]), place(q, section[k - 1]), place(q, section[k]), place(p, section[k]), Math.min(p.at[1], q.at[1]) - foot, [run, run + length, run + length, run]);
      run += length;
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3)); g.setAttribute('info', new THREE.Float32BufferAttribute(this.info, 2));
    return g;
  }
}

export interface StoneMaps { color: THREE.Texture; relief: THREE.Texture }

/**
 * Sandstone: grain from a scanned wall laid on from three sides, joints every 1.45 m of a parapet, and the black crust that
 * city air leaves on old sandstone where rain does not wash it. `age` 0 is freshly cut, 1 is Charles Bridge.
 */
export function stoneMaterial(maps: StoneMaps, tint: THREE.ColorRepresentation, age: number, form: 'built' | 'carved' | 'blocks' = 'built') {
  const material = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const own = form === 'carved';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uStone: { value: maps.color }, uRelief: { value: maps.relief }, uNoise: { value: noiseTexture() }, uAge: { value: age } });
    worldPosition(shader, `varying vec3 vSide; varying vec2 vInfo; varying float vDeep; ${own ? 'attribute float deep;' : 'attribute vec2 info;'}`,
      `vSide = normalize(mat3(modelMatrix) * normal); vInfo = ${own ? 'vec2(3.0, -1.0)' : 'info'}; vDeep = ${own ? 'deep' : '1.0'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorld; varying vec3 vSide; varying vec2 vInfo; varying float vDeep;
        uniform sampler2D uStone, uRelief, uNoise; uniform float uAge; float stoneSky = 1.0; vec3 stoneTilt = vec3(0.0);`)
      .replace('#include <map_fragment>', `
        vec3 side = normalize(vSide) * (gl_FrontFacing ? 1.0 : -1.0), part = pow(abs(side), vec3(6.0)); part /= part.x + part.y + part.z;
        // A small piece of the wall picture, below the size of its blocks, so that only the grain shows.
        const float GRAIN = 0.9;
        vec3 grain = texture2D(uStone, vWorld.zy * GRAIN).rgb * part.x + texture2D(uStone, vWorld.xz * GRAIN).rgb * part.y + texture2D(uStone, vWorld.xy * GRAIN).rgb * part.z;
        vec2 rx = texture2D(uRelief, vWorld.zy * GRAIN).xy - 0.5, ry = texture2D(uRelief, vWorld.xz * GRAIN).xy - 0.5, rz = texture2D(uRelief, vWorld.xy * GRAIN).xy - 0.5;
        stoneTilt = vec3(0.0, -rx.y, rx.x) * part.x + vec3(ry.x, 0.0, -ry.y) * part.y + vec3(rz.x, -rz.y, 0.0) * part.z;
        float light = dot(grain, vec3(0.3, 0.6, 0.1)) / 0.16;
        vec2 wall = vec2(vWorld.x * 0.8 + vWorld.z * 0.6, vWorld.y);
        float blots = texture2D(uNoise, wall * vec2(0.23, 0.17)).b, runs = texture2D(uNoise, wall * vec2(0.9, 0.07) + 0.2).b, fine = texture2D(uNoise, wall * 1.7).a;
        float crust = smoothstep(0.35, 0.75, blots * 0.6 + runs * 0.5 + (side.y < -0.3 ? 0.3 : 0.0) - side.y * 0.10) * uAge;
        stoneSky = mix(0.35, 1.0, vDeep); crust = max(crust, (1.0 - vDeep) * (0.35 + 0.6 * uAge));
        diffuseColor.rgb *= clamp(mix(1.0, light, 0.65), 0.45, 1.6) * (0.75 + 0.5 * fine);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030, 0.027, 0.024) * (0.7 + 0.6 * fine), crust * 0.85);
        ${form === 'blocks' ? `if (vInfo.y >= 0.0 && abs(side.y) < 0.5) {
          vec2 block = vec2(vInfo.y / 1.1, vInfo.x / 0.42); block.x += 0.5 * mod(floor(block.y), 2.0) + 0.3 * fract(sin(floor(block.y) * 12.9898) * 43758.5453);
          vec2 e = (0.5 - abs(fract(block) - 0.5)) * vec2(1.1, 0.42); float wide = fwidth(vInfo.x) + fwidth(vInfo.y);
          diffuseColor.rgb *= (0.72 + 0.5 * fract(sin(dot(floor(block), vec2(12.9898, 78.233))) * 43758.5453)) * (1.0 - 0.6 * (1.0 - smoothstep(0.008, 0.02 + wide, min(e.x, e.y))) * (1.0 - smoothstep(0.05, 0.25, wide)));
          diffuseColor.rgb *= mix(vec3(0.45, 0.47, 0.42), vec3(1.0), smoothstep(0.5, 3.0, vInfo.x + blots)); // wet and green above the water
        } else ` : ''}if (vInfo.y >= 0.0) { float seam = abs(fract(vInfo.y / 1.45) - 0.5) * 1.45; seam = 0.725 - seam; diffuseColor.rgb *= 1.0 - 0.75 * (1.0 - smoothstep(0.006, 0.016, seam)) * (1.0 - smoothstep(0.01, 0.05, fwidth(vInfo.y))); }
        // Dirt and little sky where stone meets the ground.
        float low = exp(-max(vInfo.x, 0.0) / 0.22);
        stoneSky *= 1.0 - 0.5 * low; diffuseColor.rgb *= 1.0 - 0.35 * low;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + (viewMatrix * vec4(stoneTilt, 0.0)).xyz * ${own ? '0.45' : '0.8'});`);
    cityLight(shader, 'stoneSky');
  };
  material.customProgramCacheKey = () => `hybrid-stone-${form}`;
  return material;
}

export interface Figure { kind: Placeholder; x: number; y: number; z: number; height: number; facing: [x: number, z: number] }

const COLUMN = { x: 541.1, z: -96.4, angle: (73 * Math.PI) / 180 };
/** Statues on the parapet that the bridge camera sees. Places from OpenStreetMap, heights from the photographed mesh. */
const GROUPS = [
  { x: -38.2, z: 22.3, half: 1.45, north: true, figures: [['mary', 0, 3.1], ['monk', -0.95, 2.3], ['monk', 0.95, 2.45]] },
  { x: -42, z: 35.8, half: 1.0, north: false, figures: [['bishop', 0.2, 3.1], ['mary', -0.65, 1.9]] },
] as const;

/** What has to leave the photo for the things below. */
export function holesFor(spot: 'square' | 'bridge', whole = true): Hole[] {
  if (spot === 'square') return [{ x: COLUMN.x, z: COLUMN.z, radius: 5.6, low: -1, bridge: false }];
  return GROUPS.map(({ x, z }) => ({ x, z, radius: 2.9, low: whole ? 0.02 : -0.7, bridge: true }));
}

/** Baroque column of the Virgin Mary: steps, balustrade, pedestal, smooth shaft, capital. Sizes read from the photographed mesh. */
export function buildColumn(survey: Survey, figures: Figure[]): THREE.BufferGeometry {
  const m = new Mason(), { x, z, angle } = COLUMN, g = survey.ground(x, z), c = Math.cos(angle), s = Math.sin(angle), at = (u: number, v: number) => [x + u * c - v * s, z + u * s + v * c] as const;
  m.block(x, z, angle, 2.6, 2.6, g, [[0.75, -0.3], [0.75, 0.16], [0.72, 0.18], [0.45, 0.18], [0.45, 0.34], [0.42, 0.36], [0.15, 0.36], [0.15, 0.52], [0.12, 0.54], [0, 0.54]]);
  // Balustrade: a plinth, posts at the corners, turned balusters, a rail.
  m.block(x, z, angle, 2.45, 2.45, g, [[0.1, 0.5], [0.1, 0.62], [0.04, 0.68], [0.04, 0.8], [0, 0.82]]);
  for (const u of [-1, 1]) for (const v of [-1, 1]) { const [px, pz] = at(u * 2.2, v * 2.2); m.block(px, pz, angle, 0.27, 0.27, g, [[0, 0.8], [0, 1.62], [0.05, 1.66], [0.09, 1.72], [0.09, 1.84], [0.02, 1.9], [-0.05, 1.93]]); m.turned(px, pz, g, g, [[0.10, 1.92], [0.2, 2.02], [0.25, 2.18], [0.2, 2.34], [0.08, 2.44], [0.05, 2.52], [0, 2.56]], 14); }
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, du = Math.cos(a), dv = Math.sin(a), [rx, rz] = at(du * 2.2, dv * 2.2);
    m.block(rx, rz, angle + a, 0.16, 1.95, g, [[-0.04, 1.58], [0.02, 1.62], [0.04, 1.68], [0.04, 1.78], [0, 1.82]]);
    for (let i = -4; i <= 4; i++) { const w = i * 0.4, [bx, bz] = at(du * 2.2 - dv * w, dv * 2.2 + du * w); m.turned(bx, bz, g, g, [[0.11, 0.8], [0.11, 0.86], [0.06, 0.9], [0.06, 0.95], [0.125, 1.1], [0.115, 1.2], [0.055, 1.38], [0.05, 1.46], [0.1, 1.52], [0.1, 1.6]], 10); }
  }
  // Pedestal with a wide curved foot and a strong cornice.
  m.block(x, z, angle, 0.72, 0.72, g, [[0.95, 0.8], [0.95, 2.05], [1.02, 2.12], [1.02, 2.3], [0.85, 2.36], [0.62, 2.5], [0.42, 2.8], [0.28, 3.2], [0.22, 3.5], [0.3, 3.56], [0.3, 3.68], [0.12, 3.76], [0.06, 3.84], [0.06, 5.55], [0.1, 5.62], [0.16, 5.7], [0.3, 5.82], [0.34, 5.9], [0.34, 6.04], [0.24, 6.1], [0, 6.14]]);
  m.block(x, z, angle, 0.5, 0.5, g, [[0.02, 6.1], [0.02, 6.34], [0, 6.36]]);
  m.turned(x, z, g, g, [[0.52, 6.34], [0.55, 6.4], [0.52, 6.47], [0.45, 6.5], [0.45, 6.54], [0.49, 6.6], [0.46, 6.66], [0.41, 6.7], [0.41, 7.4], [0.405, 8.6], [0.385, 10], [0.355, 11.35], [0.39, 11.4], [0.39, 11.45], [0.35, 11.48], [0.37, 11.7], [0.46, 11.86], [0.4, 11.88], [0.43, 12.05], [0.58, 12.2]], 40);
  m.block(x, z, angle, 0.5, 0.5, g, [[0.02, 12.18], [0.08, 12.22], [0.08, 12.32], [0, 12.36]]);
  // Leaves of the capital, hinted at by small scrolls under its corners.
  for (const u of [-1, 1]) for (const v of [-1, 1]) { const [px, pz] = at(u * 0.45, v * 0.45); m.turned(px, pz, g, g, [[0, 11.98], [0.07, 12.02], [0.1, 12.09], [0.07, 12.17], [0, 12.2]], 10); }
  m.turned(x, z, g, g, [[0.34, 12.34], [0.34, 12.44], [0.3, 12.5], [0, 12.52]], 24);
  figures.push({ kind: 'mary', x, y: g + 12.5, z, height: 2.0, facing: [Math.cos(angle), Math.sin(angle)] });
  return m.geometry();
}

/** Cross section of a parapet around its middle line: wall, and a cap stone that sheds the rain. */
const SECTION: [number, number][] = [[-0.36, -0.45], [-0.36, -0.06], [-0.24, 0], [-0.24, 0.80], [-0.31, 0.83], [-0.31, 0.95], [-0.27, 0.985], [0, 1.02], [0.27, 0.985], [0.31, 0.95], [0.31, 0.83], [0.24, 0.80], [0.24, -0.3]];

/** `whole` false: only the statues on their pedestals, for a bridge that already has parapets and an open gate. */
export function buildBridge(survey: Survey, figures: Figure[], whole = true): THREE.BufferGeometry {
  const m = new Mason(), FROM = 20.5;
  if (whole) for (const [line, sign] of [[north, -1], [south, 1]] as const) {
    const points = [];
    for (let q = FROM; q <= TOWER; q += 1.6) { const o = line(q), [x, z] = fromBridge(q, o), [ix, iz] = fromBridge(q, o - sign * 1.1); points.push({ at: [x, survey.ground(ix, iz), z] as Vec3, across: [-ACROSS[0] * sign, -ACROSS[1] * sign] as const }); }
    m.sweep(points, SECTION);
  }
  // Lining of the gate: the photo closes it with a crust.
  const arch: [number, number][] = [[-GATE.half - 0.03, -0.3]];
  for (let i = 0; i <= 28; i++) { const o = (i / 14 - 1) * GATE.half * 0.9999; arch.push([o * 1.01, gateHeight(o) + 0.03]); }
  arch.push([GATE.half + 0.03, -0.3]);
  const through = [TOWER - 0.1, 101, 106, END + 0.1].map((q) => { const [x, z] = fromBridge(q, GATE.o); return { at: [x, survey.ground(x, z), z] as Vec3, across: ACROSS }; });
  if (whole) m.sweep(through, arch);
  const angle = Math.atan2(ALONG[1], ALONG[0]);
  for (const group of GROUPS) {
    const sign = group.north ? 1 : -1, [ix, iz] = [group.x + ACROSS[0] * sign * 3, group.z + ACROSS[1] * sign * 3], g = survey.ground(ix, iz), { x, z, half } = group;
    // Top of the pier, closing the hole in the photo, then the moulded pedestal.
    m.block(x, z, angle, half + 1.0, 1.75, g, [[-0.5, -9], [-0.5, -1.5], [0, -0.8], [0, 0.10], [-0.05, 0.14]]);
    m.block(x, z, angle, half, 0.8, g, [[0.28, 0.1], [0.28, 0.42], [0.2, 0.5], [0.08, 0.56], [0.02, 0.62], [0.02, 2.05], [0.06, 2.1], [0.14, 2.16], [0.24, 2.26], [0.27, 2.32], [0.27, 2.44], [0.18, 2.5], [0, 2.54]]);
    m.block(x, z, angle, half - 0.1, 0.62, g, [[0, 2.5], [0, 2.78], [-0.05, 2.82]]);
    // An inscription panel towards the road.
    const px = x + ACROSS[0] * sign * 0.8, pz = z + ACROSS[1] * sign * 0.8; m.block(px, pz, angle, half * 0.72, 0.05, g, [[0.03, 0.78], [0.03, 1.88], [0, 1.9]]);
    for (const [kind, along, height] of group.figures) figures.push({ kind, x: x + ALONG[0] * along, y: g + 2.78, z: z + ALONG[1] * along, height, facing: [ACROSS[0] * sign + ALONG[0] * along * 0.25, ACROSS[1] * sign + ALONG[1] * along * 0.25] });
  }
  return m.geometry();
}

export function figureMesh(f: Figure, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(placeholder(f.kind), material), [dx, dz] = f.facing;
  mesh.name = `placeholder ${f.kind}`; mesh.position.set(f.x, f.y, f.z); mesh.scale.setScalar(f.height); mesh.rotation.y = Math.atan2(dx, dz);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Ground floors for the places where the photo had only an awning: plaster in the colour of the house above, with arched shop fronts. */
export function backingMaterial(): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0, side: THREE.DoubleSide, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noiseTexture() };
    worldPosition(shader, 'attribute vec2 run; varying vec2 vRun;', 'vRun = run;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorld; varying vec2 vRun; uniform sampler2D uNoise; float frontSky = 1.0, frontRough = 0.93; vec3 frontTilt = vec3(0.0);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        const float BAY = 3.4;
        float bay = floor(vRun.x / BAY), dice = fract(sin(bay * 12.9898) * 43758.5453), x = (fract(vRun.x / BAY) - 0.5) * BAY, y = vRun.y;
        float half0 = 0.95 + 0.2 * dice, spring = 1.9 + 0.25 * dice, soft = max(fwidth(y), 0.004);
        // Below the spring of the arch the distance to the jamb, above it to the curve; negative is inside.
        float edge = y < spring ? abs(x) - half0 : length(vec2(x, y - spring)) - half0;
        float hole = 1.0 - smoothstep(-soft, soft, edge), surround = 1.0 - smoothstep(0.17 - soft, 0.17 + soft, edge);
        vec2 wall = vec2(vRun.x, y);
        vec4 blots = texture2D(uNoise, wall * 0.13), fine = texture2D(uNoise, wall * 1.3);
        vec3 plaster = diffuseColor.rgb * (0.82 + 0.36 * blots.b) * (0.85 + 0.3 * fine.a);
        plaster *= mix(0.62, 1.0, smoothstep(0.1, 0.75, y)); // splashed foot of the wall
        plaster = mix(plaster, vec3(0.30, 0.26, 0.20) * (0.75 + 0.5 * fine.a), max(surround, (1.0 - smoothstep(0.5, 0.5 + soft, y)) * 0.6));
        // Shop front: dark glass set back behind a wooden frame.
        float leaf = min(abs(x), abs(abs(x) - half0 + 0.05)), frame = 1.0 - smoothstep(0.045, 0.045 + soft, min(leaf, abs(y - spring)));
        frame = max(frame, 1.0 - smoothstep(0.5, 0.5 + soft, y));
        vec3 wood = mix(vec3(0.050, 0.032, 0.020), vec3(0.028, 0.040, 0.034), step(0.5, dice)) * (0.7 + 0.6 * fine.a), glass = vec3(0.012, 0.011, 0.010);
        float inner = smoothstep(0.0, 0.35, -edge);
        diffuseColor.rgb = mix(plaster, mix(glass, wood, frame), hole);
        frontRough = mix(0.93, mix(0.12, 0.6, frame), hole); frontSky = mix(1.0, 0.35 + 0.55 * inner, hole) * (1.0 - 0.45 * exp(-max(y, 0.0) / 0.3));
        frontTilt = vec3(fine.r - 0.5, 0.0, fine.g - 0.5) * 0.25 * (1.0 - hole);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = frontRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(frontTilt, 0.0)).xyz);');
    cityLight(shader, 'frontSky');
  };
  material.customProgramCacheKey = () => 'hybrid-front';
  return material;
}

/** The river wall between the tower and the house north of it, with its parapet. Its outer edge was read from the photographed mesh. */
const QUAY = { from: [-16.35, 27.4], to: [-13.05, 11.5], top: 9.45 };
const quayLength = Math.hypot(QUAY.to[0] - QUAY.from[0], QUAY.to[1] - QUAY.from[1]), quayAlong = [(QUAY.to[0] - QUAY.from[0]) / quayLength, (QUAY.to[1] - QUAY.from[1]) / quayLength], quayIn = [-quayAlong[1], quayAlong[0]];
/** The strip of photo that the new wall replaces. */
export const onQuay = (x: number, z: number) => { const u = x - QUAY.from[0], v = z - QUAY.from[1], along = u * quayAlong[0] + v * quayAlong[1], inwards = u * quayIn[0] + v * quayIn[1]; return along > 0 && along < quayLength && inwards > -1.4 && inwards < 1.25; };
export function buildQuay(): THREE.BufferGeometry {
  const m = new Mason(), line = [0, 0.25, 0.5, 0.75, 1].map((t) => ({ at: [QUAY.from[0] + quayAlong[0] * quayLength * t, QUAY.top, QUAY.from[1] + quayAlong[1] * quayLength * t] as Vec3, across: [quayIn[0], quayIn[1]] as const }));
  m.sweep(line, [[-0.28, -10.5], [-0.2, -0.16], [-0.3, -0.12], [-0.3, 0.03], [-0.12, 0.07], [0.5, 0.09], [0.5, 0.84], [0.43, 0.87], [0.43, 0.98], [0.76, 1.05], [1.09, 0.98], [1.09, 0.87], [1.02, 0.84], [1.02, 0.03], [1.4, 0]], 10.5);
  return m.geometry();
}
