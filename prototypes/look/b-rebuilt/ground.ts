import * as THREE from 'three';
import type { LookContext } from '../harness.ts';
import { noiseTexture } from '../../../src/city/noise.ts';
import { baking, clear, copyPhotos, detail, fillGlsl, pass, savePicture, target } from './bake.ts';
import { skyGlsl } from './facades.ts';
import { nearModel } from './model.ts';
import { Roofs } from './plan.ts';

const COLOUR = 2048;

export interface Ground { group: THREE.Group; /** Height of the clean paving, or null where the photo has to stay (water, slopes). */ paved(x: number, z: number): number | null; onBridge(x: number, z: number): boolean }

/** Cobbled ground and bridge deck near `centre`. The photo only gives a soft tint, without people and their shadows. */
export async function buildGround(ctx: LookContext, centre: THREE.Vector3, radius: number): Promise<Ground> {
  const { renderer, city } = ctx, { heights } = city, model = nearModel(city, centre, radius), group = new THREE.Group();
  const deckShape = Float32Array.from(model.decks.flatMap((d) => Array.from(d.triangles))), c = [centre.x, centre.y, centre.z] as [number, number, number];
  const decks = new Roofs(c, radius + 4, deckShape), houses = new Roofs(c, radius + 12, nearOnly(model.buildings, centre, radius + 30));
  const open = city.waterMasks.open.image as { data: Uint8Array; width: number; height: number };
  const water = (x: number, z: number) => { const i = Math.floor(x + city.width / 2), j = Math.floor(z + city.depth / 2); return i < 0 || j < 0 || i >= open.width || j >= open.height || open.data[j * open.width + i] > 127; };

  // One metre grid of where the paving goes.
  const n = Math.ceil(radius * 2), x0 = centre.x - radius, z0 = centre.z - radius, fits = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
    const x = x0 + q + 0.5, z = z0 + r + 0.5, y = heights.ground(x, z), slope = Math.hypot(heights.ground(x + 2, z) - heights.ground(x - 2, z), heights.ground(x, z + 2) - heights.ground(x, z - 2)) / 4;
    let dry = slope < 0.16 && y > 2.5;
    for (let j = -3; j <= 3 && dry; j += 3) for (let i = -3; i <= 3 && dry; i += 3) if (water(x + i, z + j)) dry = false;
    // The photo has to agree: next to a wall or a bridge pier the terrain model is only a guess.
    const top = heights.surface(x, z, -Infinity);
    if (dry && houses.height(x, z) === -Infinity && top < y - 1.2) dry = false;
    fits[r * n + q] = dry ? 1 : 0;
  }
  const fit = (x: number, z: number) => { const q = Math.floor(x - x0), r = Math.floor(z - z0); return q >= 0 && r >= 0 && q < n && r < n && fits[r * n + q] === 1; };
  const paved = (x: number, z: number) => { const d = decks.height(x, z); if (d > -Infinity) return d; return fit(x, z) ? heights.ground(x, z) : null; };
  const onBridge = (x: number, z: number) => decks.height(x, z) > -Infinity;

  // Distance to the nearest house, for the dark corner at the foot of walls and the strip of finer paving along them.
  const foot = new Uint8Array(n * n), away = new Float32Array(n * n).fill(99);
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (houses.height(x0 + q + 0.5, z0 + r + 0.5) > heights.ground(x0 + q + 0.5, z0 + r + 0.5) + 2) away[r * n + q] = 0;
  const step = (r: number, q: number, j: number, i: number) => { const a = r + j, b = q + i; if (a >= 0 && b >= 0 && a < n && b < n) away[r * n + q] = Math.min(away[r * n + q], away[a * n + b] + Math.hypot(i, j)); };
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) { step(r, q, 0, -1); step(r, q, -1, 0); step(r, q, -1, -1); step(r, q, -1, 1); }
  for (let r = n - 1; r >= 0; r--) for (let q = n - 1; q >= 0; q--) { step(r, q, 0, 1); step(r, q, 1, 0); step(r, q, 1, 1); step(r, q, 1, -1); }
  for (let i = 0; i < foot.length; i++) foot[i] = Math.min(255, away[i] * 32);
  const footMap = new THREE.DataTexture(foot, n, n, THREE.RedFormat); footMap.unpackAlignment = 1; footMap.minFilter = footMap.magFilter = THREE.LinearFilter; footMap.needsUpdate = true;

  // Colour from above: only the photographed surface within a hand of the paving, so people, stalls and trees fall out.
  const level = new Uint16Array(n * n);
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) level[r * n + q] = THREE.DataUtils.toHalfFloat(paved(x0 + q + 0.5, z0 + r + 0.5) ?? -400);
  const levelMap = new THREE.DataTexture(level, n, n, THREE.RedFormat, THREE.HalfFloatType); levelMap.minFilter = levelMap.magFilter = THREE.LinearFilter; levelMap.needsUpdate = true;
  const photos = copyPhotos(ctx.tiles), raw = target(COLOUR, { srgb: true, depth: true }), smooth = target(COLOUR, { srgb: true, mips: true }), tint = target(COLOUR, { srgb: true, mips: true }); tint.texture.anisotropy = 8;
  const view = new THREE.OrthographicCamera(-n / 2, n / 2, n / 2, -n / 2, 1, 1000);
  view.up.set(0, 0, 1); view.position.set(x0 + n / 2, 500, z0 + n / 2); view.lookAt(x0 + n / 2, 0, z0 + n / 2); view.updateMatrixWorld();
  photos.mode.value = 2; photos.plane.set(0, 1, 0, 0); photos.range.set(-0.35, 0.3); photos.heights.value = levelMap; photos.area.set(x0, z0, n);
  baking(renderer, () => {
    clear(renderer, raw); renderer.setRenderTarget(raw); renderer.render(photos.scene, view);
    pass(renderer, smooth, 'uniform sampler2D uFrom; varying vec2 vUv; void main() { gl_FragColor = texture2D(uFrom, vUv); }', { uFrom: { value: raw.texture } });
    pass(renderer, tint, `uniform sampler2D uFrom; varying vec2 vUv; ${fillGlsl}
      float lightOf(vec3 c) { return max(dot(c, vec3(0.3, 0.6, 0.1)), 0.003); }
      void main() {
        // Itself, about a metre around, and about ten metres around.
        vec3 c = filled(uFrom, vUv, 0.0, 10.0).rgb, near = filled(uFrom, vUv, ${Math.log2(COLOUR / n * 1.1).toFixed(2)}, 11.0).rgb, wide = vec3(0.0);
        for (int i = 0; i < 9; i++) { float a = float(i) * 2.39996, r = sqrt(float(i) / 8.0) * 5.0 / ${n.toFixed(1)}; wide += filled(uFrom, vUv + vec2(cos(a), sin(a)) * r, ${Math.log2(COLOUR / n * 4).toFixed(2)}, 11.0).rgb / 9.0; }
        float l = lightOf(c), m = lightOf(near), w = lightOf(wide);
        // Shadows and scraps of people stand out against the metre around them, the pattern of the paving much less.
        float even = pow(clamp(l, m * 0.60, m * 1.5) / m, 0.8) * pow(clamp(m / w, 0.45, 2.2), 0.8) * pow(clamp(w / 0.2, 0.3, 3.0), 0.15);
        // Colour against the surroundings: that takes the blue of the shade out and leaves grass green.
        vec3 hue = (c / l) / mix(vec3(1.0), wide / w, 0.75); hue = mix(vec3(1.0), hue / lightOf(hue), 0.7);
        gl_FragColor = vec4(clamp(hue * 0.36 * even, 0.0, 1.0), 1.0);
      }`, { uFrom: { value: smooth.texture } });
  });
  photos.dispose(); raw.dispose(); smooth.dispose();
  if (new URLSearchParams(location.search).has('bake')) await ctx.save('b-ground.jpg', await savePicture(renderer, tint, 'image/jpeg'));

  const position: number[] = [], normal: number[] = [];
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
    if (!fits[r * n + q] || Math.hypot(q + 0.5 - n / 2, r + 0.5 - n / 2) > radius) continue;
    for (const [i, j] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) {
      const x = x0 + q + i, z = z0 + r + j, s = new THREE.Vector3(heights.ground(x - 1, z) - heights.ground(x + 1, z), 2, heights.ground(x, z - 1) - heights.ground(x, z + 1)).normalize();
      position.push(x, heights.ground(x, z) + 0.02, z); normal.push(s.x, s.y, s.z);
    }
  }
  const land = position.length / 3;
  for (const d of model.decks) for (let i = 0; i < d.triangles.length; i += 9) for (const k of [0, 6, 3]) { position.push(d.triangles[i + k], d.triangles[i + k + 1], d.triangles[i + k + 2]); normal.push(...d.n); }
  // Kerbs between roadway and pavement of the bridge: every edge gets a short skirt, unseen where a neighbour continues.
  for (const d of model.decks) for (let i = 0; i < d.triangles.length; i += 9) for (let e = 0; e < 3; e++) {
    const t = d.triangles, a = i + e * 3, b = i + ((e + 1) % 3) * 3, l = Math.hypot(t[b] - t[a], t[b + 2] - t[a + 2]);
    if (l < 0.05) continue;
    for (const [k, down] of [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]]) { position.push(t[k], t[k + 1] - down * 0.4, t[k + 2]); normal.push((t[b + 2] - t[a + 2]) / l, 0.3, -(t[b] - t[a]) / l); }
  }
  const geometry = new THREE.BufferGeometry(), bridge = Float32Array.from({ length: position.length / 3 }, (_, i) => (i >= land ? 1 : 0));
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); geometry.setAttribute('aBridge', new THREE.BufferAttribute(bridge, 1));
  const mesh = new THREE.Mesh(geometry, pavingMaterial(await detail(ctx, 'cobble'), tint.texture, footMap, new THREE.Vector3(x0, z0, n)));
  mesh.receiveShadow = true; group.add(mesh);
  return { group, paved, onBridge };
}

function nearOnly(p: Float32Array, centre: THREE.Vector3, reach: number): Float32Array {
  const near: number[] = [];
  for (let t = 0; t < p.length; t += 9) if (Math.hypot(p[t] - centre.x, p[t + 2] - centre.z) < reach) for (let k = 0; k < 9; k++) near.push(p[t + k]);
  return Float32Array.from(near);
}

export function pavingMaterial(cobble: THREE.Texture, tint: THREE.Texture, foot: THREE.Texture, area: THREE.Vector3): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uCobble: { value: cobble }, uTint: { value: tint }, uFoot: { value: foot }, uArea: { value: area }, uNoise: { value: noiseTexture() } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBridge; varying float vBridge; varying vec3 vWorld, vOut;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBridge = aBridge; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; vOut = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uCobble, uTint, uFoot, uNoise; uniform vec3 uArea; varying float vBridge; varying vec3 vWorld, vOut; vec2 lean = vec2(0.0); float shade = 1.0, rough = 0.8;')
      .replace('void main() {', `${skyGlsl}\nvoid main() {`)
      .replace('#include <map_fragment>', `
        vec2 p = vWorld.xz, spot = (p - uArea.xy) / uArea.z;
        float wall = texture2D(uFoot, spot).r * 255.0 / 32.0, pixel = max(length(dFdx(vWorld)), length(dFdy(vWorld))), close = 1.0 - smoothstep(0.02, 0.12, pixel);
        vec4 soft = texture2D(uNoise, p * 0.021), dirt = texture2D(uNoise, p * 0.17 + 0.4);
        // Setts of about 10 cm. Two layings, turned against each other and changing in large patches, so no repeat shows.
        mat2 turn = mat2(0.80, -0.60, 0.60, 0.80);
        vec3 a = texture2D(uCobble, p / 2.35).rgb, b = texture2D(uCobble, turn * p / 2.35 + 0.37).rgb;
        float other = smoothstep(0.47, 0.53, texture2D(uNoise, p * 0.013 + 0.2).b);
        vec2 sa = vec2(a.r, 1.0 - a.g) - 0.5, sb = (vec2(b.r, 1.0 - b.g) - 0.5) * turn;
        float light = mix(a.b, b.b, other) * 2.0; lean = mix(sa, sb, other) * mix(0.35, 1.6, close);
        // Seen from above with south at the top: east is on the left of the picture.
        vec3 tone = texture2D(uTint, vec2(1.0 - spot.x, spot.y)).rgb / 0.36;
        float green = smoothstep(1.10, 1.32, tone.g / max(max(tone.r, tone.b), 0.01));
        vec3 granite = mix(vec3(0.150, 0.136, 0.118), vec3(0.200, 0.188, 0.172), soft.b);
        light = mix(1.0, light, mix(0.25, 1.0, close)); light *= min(1.0, 0.55 + light * 0.6);
        vec3 paving = granite * tone * light * (0.74 + 0.52 * dirt.b) * (0.80 + 0.40 * soft.a);
        vec3 grass = vec3(0.055, 0.075, 0.022) * (0.4 + 1.2 * texture2D(uNoise, p * 2.7).a);
        paving = mix(paving, grass, green); lean *= 1.0 - green;
        if (abs(vOut.y) < 0.6) { paving = vec3(0.17, 0.155, 0.135) * (0.7 + 0.6 * dirt.a); lean = vec2(0.0); }
        diffuseColor.rgb = clamp(paving, 0.0, 0.7);
        rough = clamp(0.92 - 0.22 * clamp(light - 0.6, 0.0, 1.0) - 0.16 * soft.b, 0.5, 1.0);
        shade = vBridge > 0.5 ? 1.0 : mix(0.55, 1.0, smoothstep(0.0, 3.0, wall));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', `
        vec3 bent = normalize(normalize(vOut) + vec3(lean.x, 0.0, lean.y) + vec3(soft.r - 0.5, 0.0, soft.g - 0.5) * 0.08);
        normal = normalize((viewMatrix * vec4(bent, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Stone in the evening is not as blue as the plain sky light would make it.
        reflectedLight.indirectDiffuse += skyFrom(bent) * 0.45 * diffuseColor.rgb;
        reflectedLight.indirectDiffuse *= shade * vec3(1.12, 1.0, 0.84); reflectedLight.indirectSpecular *= shade * 0.6;`);
  };
  material.customProgramCacheKey = () => 'rebuilt-paving';
  return material;
}
