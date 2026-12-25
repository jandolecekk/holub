/** Brno's data in the evening light of the game: do the shapes and roofs hold up? Walls are plain plaster on purpose. */
import * as THREE from 'three';
import { HeightField } from '../../src/city/height-field.ts';
import { Sunset } from '../../src/world/light.ts';

const DATA = '/data/brno/', params = new URLSearchParams(location.search), log = document.querySelector<HTMLElement>('#log')!;

interface Packed { file: string; triangles: number }
interface Info {
  width: number; depth: number; yMin: number; yMax: number; datum: number;
  terrain: Grid; meshes: { buildings: Packed }; town: { margin: number; buildings: Packed; terrain: Grid };
}
interface Grid { file: string; nx: number; nz: number }

/** Where to stand and what to look at: metres east and south of the middle, and above the ground there. */
const CAMERAS = {
  svobody: { from: [142, -92, 12], to: [98, -190, 12] },
  petrov: { from: [-5, 395, 26], to: [66, 306, 32] },
  'svobody-high': { from: [215, -20, 62], to: [110, -170, 2] },
  'petrov-high': { from: [-110, 450, 80], to: [85, 270, 15] },
} as const;

const bytes = async (file: string) => { const r = await fetch(DATA + file); if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`); return r.arrayBuffer(); };
const json = async (file: string) => JSON.parse(new TextDecoder().decode(await bytes(file)));

async function start() {
  const own = (key: string) => params.get(key)?.split(',').map(Number) as [number, number, number] | undefined, base = CAMERAS[(params.get('at') ?? 'svobody') as keyof typeof CAMERAS], spot = { from: own('from') ?? base.from, to: own('to') ?? base.to }, clay = params.has('clay');
  const info: Info = await json('city.json'), { width, depth, town } = info, wide = width + town.margin * 2, deep = depth + town.margin * 2;
  const height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - info.datum;
  const colour: { columns: number; rows: number; files: string[]; around: string } = await json('colour.json');
  const [houses, outer, ground, farGround, around, ...pictures] = await Promise.all([
    bytes(info.meshes.buildings.file), bytes(town.buildings.file), bytes(info.terrain.file), bytes(town.terrain.file), ...[colour.around, ...colour.files].map((f) => picture(DATA + f)),
  ] as const) as [ArrayBuffer, ArrayBuffer, ArrayBuffer, ArrayBuffer, THREE.Texture, ...THREE.Texture[]];

  const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, outputBufferType: THREE.HalfFloatType, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(Number(params.get('w') ?? 1254), Number(params.get('h') ?? 1170));
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, canvas.width / canvas.height, 0.1, 12000);
  scene.fog = new THREE.Fog(0xffffff, 1, 10000);

  const near = unpack(houses, width, depth, height), far = unpack(outer, wide, deep, height);
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(ground), height));
  for (const shape of [near, far]) heights.addBuildings(shape.position, Uint32Array.from({ length: shape.position.length / 3 }, (_, i) => i));
  const sunset = await Sunset.create(scene, renderer, heights);

  const inner = pictures.map((map, i) => surface(map, { x: (i % colour.columns) / colour.columns, z: Math.floor(i / colour.columns) / colour.rows, w: 1 / colour.columns, d: 1 / colour.rows }, width, depth, clay));
  const outside = surface(around, { x: 0, z: 0, w: 1, d: 1 }, wide, deep, clay);
  // Every quarter of the photo gets the triangles over it, so nothing has to be cut.
  const quarter = (x: number, z: number) => Math.min(colour.columns - 1, Math.max(0, Math.floor((x / width + 0.5) * colour.columns))) + colour.columns * Math.min(colour.rows - 1, Math.max(0, Math.floor((z / depth + 0.5) * colour.rows)));
  for (const [i, part] of split(near, quarter, inner.length).entries()) scene.add(solid(part, inner[i]));
  scene.add(solid(far, outside));
  const flat = terrain(width, depth, info.terrain, (i) => heights.terrain[i]);
  for (const [i, part] of split(flat, quarter, inner.length).entries()) scene.add(solid(part, inner[i]));
  const beyond = new Uint16Array(farGround), ring = terrain(wide, deep, town.terrain, (i) => height(beyond[i]) - 0.4);
  scene.add(solid(split(ring, (x, z) => (Math.abs(x) < width / 2 - 8 && Math.abs(z) < depth / 2 - 8 ? 1 : 0), 2)[0], outside));

  const local = ([x, z, up]: readonly [number, number, number]) => new THREE.Vector3(x, heights.ground(x, z) + up, z);
  camera.position.copy(local(spot.from)); camera.lookAt(local(spot.to)); camera.updateMatrixWorld();
  sunset.follow(camera.position, camera.position);
  for (let i = 0; i < 3; i++) { renderer.render(scene, camera); await new Promise(requestAnimationFrame); }

  log.replaceChildren(...Object.keys(CAMERAS).flatMap((at) => { const a = document.createElement('a'); a.href = `?at=${at}`; a.textContent = at; return [a, '  ']; }),
    `\n${info.meshes.buildings.triangles + town.buildings.triangles} triangles of houses`);
  const file = params.get('save');
  if (file) { const data = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92)); await fetch(`/save/${file}`, { method: 'POST', body: data }); }
  document.title = 'ready';
  // `next=petrov` goes on to that camera and saves it as well.
  const [next, ...rest] = (params.get('next') ?? '').split(',');
  if (next) location.search = `?at=${next}&save=${next}.jpg&next=${rest.join()}`;
}

/** Loose triangles. `seed` is the same for all corners of a house. */
interface Shape { position: Float32Array; seed: Float32Array; /** Houses have hard edges and do without. */ normal?: Float32Array }

function unpack(data: ArrayBuffer, width: number, depth: number, height: (v: number) => number): Shape {
  const [n, count] = new Uint32Array(data, 0, 2), index = new Uint32Array(data, 8, count), p = new Uint16Array(data, 8 + count * 4, n * 3), extra = new Uint16Array(data, 8 + count * 4 + n * 6, n * 2);
  const position = new Float32Array(count * 3), seed = new Float32Array(count);
  index.forEach((from, i) => {
    position[i * 3] = (p[from * 3] / 65535 - 0.5) * width; position[i * 3 + 1] = height(p[from * 3 + 1]); position[i * 3 + 2] = (p[from * 3 + 2] / 65535 - 0.5) * depth;
    seed[i] = extra[from * 2 + 1] / 65535;
  });
  return { position, seed };
}

function terrain(width: number, depth: number, { nx, nz }: Grid, at: (i: number) => number): Shape {
  const position = new Float32Array((nx - 1) * (nz - 1) * 18), normal = new Float32Array(position.length); let k = 0;
  const own = (c: number, r: number) => at(Math.max(0, Math.min(nz - 1, r)) * nx + Math.max(0, Math.min(nx - 1, c))), dx = (2 * width) / (nx - 1), dz = (2 * depth) / (nz - 1);
  const point = (c: number, r: number) => {
    const u = (own(c - 1, r) - own(c + 1, r)) / dx, v = (own(c, r - 1) - own(c, r + 1)) / dz, l = Math.hypot(u, 1, v); normal.set([u / l, 1 / l, v / l], k);
    position[k++] = (c / (nx - 1) - 0.5) * width; position[k++] = at(r * nx + c); position[k++] = (r / (nz - 1) - 0.5) * depth;
  };
  for (let r = 0; r < nz - 1; r++) for (let c = 0; c < nx - 1; c++) { point(c, r); point(c, r + 1); point(c + 1, r); point(c + 1, r); point(c, r + 1); point(c + 1, r + 1); }
  return { position, normal, seed: new Float32Array(position.length / 3) };
}

function split({ position, seed, normal }: Shape, which: (x: number, z: number) => number, parts: number): Shape[] {
  const lists = Array.from({ length: parts }, () => [] as number[]);
  for (let t = 0; t < seed.length; t += 3) lists[which((position[t * 3] + position[t * 3 + 3] + position[t * 3 + 6]) / 3, (position[t * 3 + 2] + position[t * 3 + 5] + position[t * 3 + 8]) / 3)].push(t);
  return lists.map((list) => {
    const out: Shape = { position: new Float32Array(list.length * 9), seed: new Float32Array(list.length * 3), normal: normal && new Float32Array(list.length * 9) };
    list.forEach((t, i) => { out.position.set(position.subarray(t * 3, t * 3 + 9), i * 9); out.seed.set(seed.subarray(t, t + 3), i * 3); if (normal) out.normal!.set(normal.subarray(t * 3, t * 3 + 9), i * 9); });
    return out;
  });
}

function solid({ position, seed, normal }: Shape, material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3)); geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  if (normal) geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3)); else geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

async function picture(url: string): Promise<THREE.Texture> {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
  return texture;
}

/** The aerial photo from above on roofs and ground, plain plaster on whatever is steep. `part` is the piece of the area the picture shows. */
function surface(map: THREE.Texture, part: { x: number; z: number; w: number; d: number }, width: number, depth: number, clay: boolean): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uPhoto: { value: map }, uPart: { value: new THREE.Vector4(part.x, part.z, part.w, part.d) }, uSize: { value: new THREE.Vector2(width, depth) } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float seed; varying float vSeed; varying vec3 vAt, vFacing;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeed = seed; vAt = position; vFacing = normal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uPhoto; uniform vec4 uPart; uniform vec2 uSize; varying float vSeed; varying vec3 vAt, vFacing;')
      .replace('#include <color_fragment>', clay ? 'diffuseColor.rgb = vec3(0.45);' : `
        vec2 whole = vAt.xz / uSize + 0.5, uv = (whole - uPart.xy) / uPart.zw;
        // Sunlit paving in the photo is about 0.45 in linear light; real paving sends back about 0.25.
        vec3 above = texture2D(uPhoto, vec2(uv.x, 1.0 - uv.y)).rgb * 0.55;
        float pick = fract(vSeed * 7.31);
        vec3 plaster = pick < 0.4 ? vec3(0.52, 0.46, 0.36) : pick < 0.65 ? vec3(0.50, 0.40, 0.26) : pick < 0.8 ? vec3(0.44, 0.31, 0.25) : vec3(0.46, 0.45, 0.42);
        diffuseColor.rgb = mix(plaster * (0.9 + 0.2 * fract(vSeed * 31.7)), above, smoothstep(0.15, 0.3, abs(normalize(vFacing).y)));`);
  };
  return material;
}

start().catch((error) => { console.error(error); log.textContent = String(error); document.title = 'failed'; });
