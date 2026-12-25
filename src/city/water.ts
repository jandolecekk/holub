import * as THREE from 'three';
import { SUN } from '../world/atmosphere.ts';
import { findCurrent, isWater, type Current } from './current.ts';
import type { HeightField } from './height-field.ts';
import type { City, Point, Water } from './load.ts';
import { noiseTexture } from './noise.ts';
import { cityTime } from './time.ts';

const PICTURE_HEIGHT = 200;

interface Maps { mask: THREE.Texture; open: THREE.Texture; heights: THREE.Texture; foam: THREE.Texture; flow: THREE.Texture; size: THREE.Vector2 }

/** The moving river. Everything else of the ground comes from the photographed mesh; this only fills holes in it. */
function waterMaterial({ mask, open, heights, foam, flow, size }: Maps) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.1 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uWater: { value: mask }, uOpen: { value: open }, uSize: { value: size }, uTime: cityTime, uNoise: { value: noiseTexture() }, uHeights: { value: heights }, uFoam: { value: foam }, uFlow: { value: flow },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uWater, uOpen, uNoise, uHeights, uFoam, uFlow; uniform vec2 uSize; uniform float uTime; varying vec3 vWorld;
        float foam, dry = 0.0, lost = 0.0; vec3 ripple = vec3(0.0, 1.0, 0.0);`)
      .replace('void main() {', `${waterGlsl}\nvoid main() {`)
      .replace('#include <color_fragment>', `
        vec2 place = vWorld.xz / uSize + 0.5;
        if (texture2D(uWater, vec2(place.x, 1.0 - place.y)).r < 0.3 && texture2D(uOpen, place).r < 0.05) dry = 1.0;
        flowHere = texture2D(uFlow, place).rg;
        foam = foamAt(vWorld.xz, texture2D(uFoam, vec2(place.x, 1.0 - place.y)).rg);
        diffuseColor.rgb = mix(mix(vec3(0.022, 0.034, 0.028), vec3(0.60, 0.59, 0.56), foam), vec3(0.05, 0.045, 0.038), dry);`)
      // Ripples too small for a pixel still scatter the light: what the picture of them loses comes back as roughness.
      // That turns the sun into a wide path of glitter instead of one hard spot.
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        ripple = rippleAt(vWorld.xz, length(vViewPosition));
        roughnessFactor = mix(sqrt(sqrt(0.000025 + 0.0032 * lost)), 0.9, max(foam, dry));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Single flashes: only some of the small ripples face the sun at any moment.
        float grain = mix(0.9, 0.16, smoothstep(0.2, 0.7, lost)), flash = texture2D(uNoise, vWorld.xz * grain + uTime * vec2(0.11, 0.07)).a * texture2D(uNoise, vWorld.zx * grain * 0.7 - uTime * vec2(0.05, 0.13)).a;
        reflectedLight.directSpecular *= mix(1.0, smoothstep(0.17, 0.42, flash) * 2.6, 0.85) * 0.75;`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(mix(ripple, vec3(0.0, 1.0, 0.0), dry), 0.0)).xyz);')
      .replace('#include <opaque_fragment>', 'if (dry < 0.5) outgoingLight = reflectCity(outgoingLight, foam);\n#include <opaque_fragment>');
  };
  return material;
}

const waterGlsl = `
  vec2 flowHere;
  vec2 slopeAt(vec2 p) { return texture2D(uNoise, p).rg - 0.50196; }

  /** One layer of ripples carried by the current: two copies half a cycle apart, faded so that no copy is ever seen jumping back. */
  vec2 carried(mat2 turn, vec2 p, float scale, float speed, vec2 bend) {
    float t = uTime / 7.0, a = fract(t), b = fract(t + 0.5), way = 7.0 * speed;
    vec2 one = slopeAt(turn * (p - flowHere * way * (a - 0.5)) * scale + bend), two = slopeAt(turn * (p - flowHere * way * (b - 0.5)) * scale + bend + 0.37);
    return mix(one, two, abs(a * 2.0 - 1.0)) * 1.25;
  }

  /** Three layers of one rippled surface, each turned and scaled its own way, so no pattern repeats in view. */
  vec3 rippleAt(vec2 p, float far) {
    vec2 bend = slopeAt(p * 0.0031 + uTime * 0.0012) * 0.5;
    vec2 a = slopeAt(mat2(0.80, 0.60, -0.60, 0.80) * p * 0.019 + bend + uTime * vec2(0.006, 0.009));
    vec2 b = carried(mat2(0.28, -0.96, 0.96, 0.28), p, 0.061, 0.9, -bend), c = carried(mat2(-0.62, 0.78, -0.78, -0.62), p, 0.23, 1.2, bend * 0.0);
    float calm = 0.45 + 0.9 * texture2D(uNoise, p * 0.0047 - uTime * 0.0008).b;
    vec2 s = (mat2(0.80, -0.60, 0.60, 0.80) * a * 0.30 + mat2(0.28, 0.96, -0.96, 0.28) * b * 0.26 + mat2(-0.62, -0.78, 0.78, -0.62) * c * 0.20) * calm;
    // Size of a pixel against the finest and the middle ripples.
    float dots = max(length(dFdx(p)), length(dFdy(p))) * 256.0;
    lost = (0.45 * smoothstep(0.5, 6.0, dots * 0.23) + 0.40 * smoothstep(0.5, 6.0, dots * 0.061) + 0.15 * smoothstep(0.5, 6.0, dots * 0.019)) * calm;
    return normalize(vec3(-s.x, 1.0 + far * 0.0002, -s.y));
  }

  /** Red: weirs, green: wakes of bridge piers. The broken edge drifts with the water. */
  float foamAt(vec2 p, vec2 near) {
    float most = max(near.x, near.y);
    if (most < 0.02) return 0.0;
    float t = uTime / 3.0, a = fract(t), b = fract(t + 0.5); vec2 one = p - flowHere * 4.0 * (a - 0.5), two = p - flowHere * 4.0 * (b - 0.5);
    float torn = mix(texture2D(uNoise, one * 0.10).b * 0.6 + texture2D(uNoise, one * 0.36).a * 0.6, texture2D(uNoise, two * 0.10 + 0.4).b * 0.6 + texture2D(uNoise, two * 0.36 + 0.4).a * 0.6, abs(a * 2.0 - 1.0));
    return max(smoothstep(0.75, 1.15, near.x * 1.1 + torn * 0.75 - 0.1), 0.75 * smoothstep(0.72, 1.12, near.y * 0.9 + torn * 0.75 - 0.05));
  }

  /** Follows the mirrored view ray over a picture of the city's heights: roofs, towers and bridges show in the river. */
  vec3 reflectCity(vec3 light, float foam) {
    vec3 view = normalize(vWorld - cameraPosition), wave = normalize(vec3(ripple.x * 0.55, 1.0, ripple.z * 0.55)), ray = reflect(view, wave);
    ray.y = max(ray.y, 0.015);
    float flatness = max(length(ray.xz), 0.05), reach = 2.0, hit = 0.0, away = 0.0, before = vWorld.y;
    for (int i = 0; i < 36; i++) {
      vec3 at = vWorld + ray * (reach / flatness);
      vec2 uv = at.xz / uSize + 0.5;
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
    // Sides that look at the sun are gold, the others stand in the shade of the evening.
    float sunny = max(dot(normalize(-ray.xz), vec2(${SUN.x.toFixed(4)}, ${SUN.z.toFixed(4)})), 0.0);
    vec3 city = mix(vec3(0.115, 0.108, 0.105), vec3(0.62, 0.40, 0.23), sunny * 0.8);
    #ifdef USE_FOG
      city = mix(city, horizonColor(towardsSun(normalize(ray))) * 0.7, 1.0 - exp(-away * 0.00035));
    #endif
    return mix(light, city * mirror + vec3(0.006, 0.010, 0.009), hit * (1.0 - foam) * 0.92);
  }`;

/** Red where there is water. */
export function waterMask(water: Water, _weirs: Point[][], width: number, depth: number, pixels: number): THREE.Texture {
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
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

export function createWater(city: City, mask: THREE.Texture, open: THREE.Texture): THREE.Group {
  const { heights, map } = city, { width, height, data } = heights.picture(2, PICTURE_HEIGHT), group = new THREE.Group();
  const picture = new THREE.DataTexture(data, width, height, THREE.RGFormat);
  picture.unpackAlignment = 1; picture.minFilter = picture.magFilter = THREE.LinearFilter; picture.needsUpdate = true;
  const current = findCurrent(map.water, heights), material = waterMaterial({ mask, open, heights: picture, foam: foamMap(city, current), flow: flowMap(current), size: new THREE.Vector2(city.width, city.depth) });
  const river = new THREE.Mesh(surfaceGeometry(city, current), material), banks = new THREE.Mesh(bankGeometry(city, current), bankMaterial());
  river.receiveShadow = banks.receiveShadow = true;
  river.renderOrder = banks.renderOrder = 2; // after the city, which hides most of them
  group.add(river, banks);
  return group;
}

function flowMap({ cols, rows, flow }: Current): THREE.Texture {
  const texture = new THREE.DataTexture(Uint16Array.from(flow, (v) => THREE.DataUtils.toHalfFloat(v)), cols, rows, THREE.RGFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}

/** Red: foam below the weirs. Green: a bow wave in front of every bridge pier and two streaks behind it. */
function foamMap({ width, depth, heights, map }: City, current: Current): THREE.Texture {
  const canvas = document.createElement('canvas'), k = 1.5;
  canvas.width = Math.round(width * k); canvas.height = Math.round(depth * k);
  const ctx = canvas.getContext('2d')!, px = (x: number) => (x + width / 2) * k, pz = (z: number) => (z + depth / 2) * k;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // The crest itself, then weaker copies further down the current.
  for (const [down, metres, strength] of [[0, 2.5, 110], [1.5, 4, 60], [4, 6, 45], [8, 9, 30], [14, 12, 18]]) for (const weir of map.weirs) {
    ctx.lineWidth = metres * k; ctx.strokeStyle = `rgb(${strength},0,0)`; ctx.beginPath();
    for (const [x, z] of weir) { const [u, v] = current.at(x, z), l = Math.hypot(u, v) || 1; ctx.lineTo(px(x + (u / l) * down), pz(z + (v / l) * down)); }
    ctx.stroke();
  }
  for (const { x, z, half, long } of findPiers(heights, map.water)) {
    const [u, v] = current.at(x, z), l = Math.hypot(u, v);
    if (l < 0.05) continue;
    const fx = u / l, fz = v / l, point = (along: number, side: number) => [px(x + fx * along - fz * side), pz(z + fz * along + fx * side)] as const;
    ctx.lineWidth = 1.5 * k; ctx.strokeStyle = 'rgb(0,150,0)'; ctx.beginPath();
    for (let a = -1.2; a <= 1.2; a += 0.2) ctx.lineTo(...point(-Math.cos(a) * (long + 0.8), Math.sin(a) * (half + 0.9)));
    ctx.stroke();
    for (const side of [-1, 1]) for (let s = 0; s < 14; s++) {
      ctx.lineWidth = (0.9 + s * 0.13) * k; ctx.strokeStyle = `rgb(0,${Math.round(140 * (1 - s / 14) ** 1.3)},0)`; ctx.beginPath();
      ctx.moveTo(...point(long * 0.3 + s * 2, side * (half + 0.5 - s * 0.12))); ctx.lineTo(...point(long * 0.3 + s * 2 + 1.6, side * (half + 0.5 - (s + 1) * 0.12))); ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

/** Parts of the bridges that stand in the water: a deck above and no vault to pass under. */
function findPiers(heights: HeightField, water: Water): { x: number; z: number; half: number; long: number }[] {
  const { width, depth } = heights, cols = Math.ceil(width), rows = Math.ceil(depth), solid = new Uint8Array(cols * rows), piers: { x: number; z: number; half: number; long: number }[] = [];
  const stands = (c: number, r: number) => { const x = c + 0.5 - width / 2, z = r + 0.5 - depth / 2; return heights.deck(x, z) > -Infinity && heights.vault(x, z) === -Infinity; };
  for (let r = 2; r < rows - 2; r++) for (let c = 2; c < cols - 2; c++) {
    if (!stands(c, r) || !stands(c - 2, r) || !stands(c + 2, r) || !stands(c, r - 2) || !stands(c, r + 2)) continue; // the rim of the deck is thinner than that
    if (isWater(water, c + 0.5 - width / 2, r + 0.5 - depth / 2)) solid[r * cols + c] = 1;
  }
  for (let i = 0; i < solid.length; i++) {
    if (!solid[i]) continue;
    const cells = [i]; solid[i] = 0;
    for (let k = 0; k < cells.length; k++) for (const n of [cells[k] - 1, cells[k] + 1, cells[k] - cols, cells[k] + cols]) if (solid[n]) { solid[n] = 0; cells.push(n); }
    if (cells.length < 8 || cells.length > 900) continue;
    let x = 0, z = 0, xx = 0, zz = 0, xz = 0;
    for (const k of cells) { x += k % cols; z += Math.floor(k / cols); }
    x /= cells.length; z /= cells.length;
    for (const k of cells) { const u = (k % cols) - x, v = Math.floor(k / cols) - z; xx += u * u; zz += v * v; xz += u * v; }
    const spread = Math.hypot((xx - zz) / 2, xz), mean = (xx + zz) / 2;
    piers.push({ x: x + 0.5 - width / 2, z: z + 0.5 - depth / 2, half: 1.73 * Math.sqrt(Math.max(0, mean - spread) / cells.length) + 2, long: 1.73 * Math.sqrt((mean + spread) / cells.length) + 2 });
  }
  return piers;
}

/** Heights of the bare ground and the river as a texture. */
export function terrainPicture({ nx, nz, terrain }: HeightField): THREE.Texture {
  const texture = new THREE.DataTexture(Uint16Array.from(terrain, (v) => THREE.DataUtils.toHalfFloat(v)), nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}

/** Level water in the river, and the bare ground, a little lower than the photographed one, elsewhere. */
function surfaceGeometry(city: City, current: Current): THREE.BufferGeometry {
  const { nx, nz, terrain } = city.heights, step = 2, cols = (nx - 1) / step + 1, rows = (nz - 1) / step + 1;
  const geometry = new THREE.PlaneGeometry(city.width, city.depth, cols - 1, rows - 1).rotateX(-Math.PI / 2), position = geometry.attributes.position;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const at = j * cols + i, ground = terrain[j * step * nx + i * step], level = current.levelAt(position.getX(at), position.getZ(at));
    position.setY(at, Number.isNaN(level) ? ground - 1.8 : level);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Stone walls along the water. The photographed banks end above it and used to leave a bare slope. */
function bankGeometry({ heights, map, width, depth }: City, current: Current): THREE.BufferGeometry {
  const position: number[] = [], PIECE = 3, border = (x: number, z: number) => Math.abs(x) > width / 2 - 3 || Math.abs(z) > depth / 2 - 3;
  for (const ring of [...map.water.outer, ...map.water.inner]) {
    let long = 0;
    ring.forEach(([x, z], i) => { const [u, v] = ring[(i + 1) % ring.length]; long += Math.hypot(u - x, v - z); });
    if (long < 150) continue;
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length], length = Math.hypot(bx - ax, bz - az);
      if (length < 0.1 || (border(ax, az) && border(bx, bz))) return;
      for (let s = 0, n = Math.ceil(length / PIECE); s < n; s++) piece(ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n, ax + ((bx - ax) * (s + 1)) / n, az + ((bz - az) * (s + 1)) / n);
    });
  }
  function piece(ax: number, az: number, bx: number, bz: number) {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, l = Math.hypot(bx - ax, bz - az) || 1; let nx = -(bz - az) / l, nz = (bx - ax) / l;
    if (isWater(map.water, mx + nx, mz + nz)) { nx = -nx; nz = -nz; } // now it points to the land
    if (isWater(map.water, mx + nx, mz + nz)) return; // two waters touch here
    const level = current.levelAt(mx - nx * 4, mz - nz * 4);
    if (Number.isNaN(level)) return;
    const top = (x: number, z: number) => Math.min(level + 9, Math.max(level + 0.7, heights.ground(x + nx * 3, z + nz * 3) + 0.1));
    const x0 = ax + nx * 0.4, z0 = az + nz * 0.4, x1 = bx + nx * 0.4, z1 = bz + nz * 0.4, low = level - 0.8, a = top(ax, az), b = top(bx, bz);
    position.push(x0, low, z0, x1, low, z1, x1, b, z1, x0, low, z0, x1, b, z1, x0, a, z0);
    // A ledge back to the ground, so no gap shows from above.
    position.push(x0, a, z0, x1, b, z1, x1 + nx * 4, b - 0.3, z1 + nz * 4, x0, a, z0, x1 + nx * 4, b - 0.3, z1 + nz * 4, x0 + nx * 4, a - 0.3, z0 + nz * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function bankMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0x5f5b54, roughness: 0.95, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStone, vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = position; vFace = normal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; varying vec3 vStone, vFace;').replace('#include <color_fragment>', `
      // Rows of rough blocks, darker and greener towards the water.
      vec2 at = abs(vFace.y) > 0.7 ? vStone.xz : vec2(dot(vStone.xz, normalize(vec2(-vFace.z, vFace.x) + 1e-5)), vStone.y), block = at / vec2(1.1, 0.5);
      block.x += 0.5 * mod(floor(block.y), 2.0); vec2 id = floor(block), e = min(fract(block), 1.0 - fract(block)) * vec2(1.1, 0.5);
      float px = max(length(dFdx(at)), length(dFdy(at))), seen = 1.0 - smoothstep(0.08, 0.3, px), tone = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
      diffuseColor.rgb *= mix(1.0, (0.82 + 0.36 * tone) * (1.0 - 0.4 * (1.0 - smoothstep(0.015, 0.05, min(e.x, e.y)))), seen) * (0.55 + 0.9 * texture2D(uNoise, at * 0.07).b);`);
  };
  return material;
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
