import * as THREE from 'three';
import type { LookContext } from '../harness.ts';

/** Small helpers for drawing the photo mesh straight on into textures. Colours stay as delivered: no light, haze or tone mapping. */
export interface PhotoCopy { scene: THREE.Scene; plane: THREE.Vector4; range: THREE.Vector2; mode: { value: number }; heights: { value: THREE.Texture | null }; area: THREE.Vector3; dispose(): void }

const vertex = `varying vec2 vSpot; varying vec3 vWorld, vFacing;
  void main() { vSpot = uv; vFacing = normal; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const fragment = `precision highp float; precision highp int;
  uniform sampler2D uPhoto, uHeights; uniform vec4 uPlane, uGrid; uniform vec3 uSquare, uArea; uniform vec2 uRange; uniform int uMode;
  uniform highp uvec4 uMaskA, uMaskB; varying vec2 vSpot; varying vec3 vWorld, vFacing;
  void main() {
    // Where a finer tile is here, the coarse one leaves room for it.
    vec2 spot = vec2(vWorld.x * uGrid.x - vWorld.z * uGrid.y, -vWorld.z * uGrid.x - vWorld.x * uGrid.y) - uGrid.zw - uSquare.xy;
    ivec2 cell = clamp(ivec2(floor(spot / uSquare.z * 16.0)), ivec2(0), ivec2(15));
    int bit = cell.y * 16 + cell.x, word = bit >> 5;
    uint part = word < 4 ? uMaskA[word] : uMaskB[word - 4];
    if (((part >> uint(bit & 31)) & 1u) == 0u) discard;
    vec3 facing = normalize(vFacing);
    float along = dot(facing, uPlane.xyz), away = dot(vWorld, uPlane.xyz) - uPlane.w;
    if (uMode == 2) { along = facing.y; away = vWorld.y - texture2D(uHeights, (vWorld.xz - uArea.xy) / uArea.z).r; if (along < 0.75) discard; }
    if (along < 0.15 || away < uRange.x || away > uRange.y) discard;
    if (uMode == 0) { gl_FragColor = vec4(away, facing.y, along, 1.0); return; }
    vec3 c = texture2D(uPhoto, vSpot).rgb;
    if (c.r + c.g + c.b < 0.0015) discard; // the gap between pieces of photo
    gl_FragColor = vec4(c, 1.0);
  }`;

export function copyPhotos(tiles: THREE.Mesh[]): PhotoCopy {
  const scene = new THREE.Scene(), plane = new THREE.Vector4(), range = new THREE.Vector2(), mode = { value: 0 }, heights = { value: null as THREE.Texture | null }, area = new THREE.Vector3(0, 0, 1), materials: THREE.Material[] = [];
  for (const tile of tiles) {
    // The tile's own material knows which squares of ground it covers. Ask it instead of working that out again.
    const old = tile.material as THREE.MeshLambertMaterial, asked = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' };
    old.onBeforeCompile(asked as never, null as never);
    const { uGrid, uSquare, uMaskA, uMaskB } = asked.uniforms;
    if (!uGrid || !uSquare || !uMaskA || !old.map) continue;
    const material = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, side: THREE.DoubleSide, uniforms: { uPhoto: { value: old.map }, uGrid, uSquare, uMaskA, uMaskB, uPlane: { value: plane }, uRange: { value: range }, uMode: mode, uHeights: heights, uArea: { value: area } } });
    const mesh = new THREE.Mesh(tile.geometry, material);
    mesh.matrixAutoUpdate = false; mesh.matrix.copy(tile.matrixWorld); mesh.matrixWorld.copy(tile.matrixWorld);
    scene.add(mesh); materials.push(material);
  }
  return { scene, plane, range, mode, heights, area, dispose() { for (const m of materials) m.dispose(); } };
}

export function target(size: number, options: { srgb?: boolean; float?: boolean; mips?: boolean; depth?: boolean } = {}): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(size, size, { type: options.float ? THREE.FloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat, colorSpace: options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, depthBuffer: !!options.depth, generateMipmaps: !!options.mips, minFilter: options.mips ? THREE.LinearMipmapLinearFilter : options.float ? THREE.NearestFilter : THREE.LinearFilter, magFilter: options.float ? THREE.NearestFilter : THREE.LinearFilter });
  return rt;
}

/** Draws with the renderer set up for baking, and puts everything back afterwards. */
export function baking<T>(renderer: THREE.WebGLRenderer, work: () => T): T {
  const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), auto = renderer.autoClear, before = renderer.getRenderTarget(), shadows = renderer.shadowMap.enabled;
  renderer.setClearColor(0x000000, 0); renderer.autoClear = false; renderer.shadowMap.enabled = false;
  try { return work(); } finally { renderer.setRenderTarget(before); renderer.setClearColor(color, alpha); renderer.autoClear = auto; renderer.shadowMap.enabled = shadows; }
}

export function clear(renderer: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget) {
  rt.scissorTest = false; rt.viewport.set(0, 0, rt.width, rt.height); renderer.setRenderTarget(rt); renderer.clear(true, true, false);
}

const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sheet = new THREE.PlaneGeometry(2, 2);
export const sheetVertex = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Runs a fragment shader over a whole target. */
export function pass(renderer: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  const material = new THREE.ShaderMaterial({ vertexShader: sheetVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false }), scene = new THREE.Scene(), mesh = new THREE.Mesh(sheet, material);
  mesh.frustumCulled = false; scene.add(mesh);
  rt.scissorTest = false; rt.viewport.set(0, 0, rt.width, rt.height);
  renderer.setRenderTarget(rt); renderer.render(scene, flat); material.dispose();
}

/** Reads the nearest known colour: from fine to coarse, so holes take the colour around them. */
export const fillGlsl = `
  vec4 filled(sampler2D from, vec2 uv, float first, float last) {
    vec3 sum = vec3(0.0); float left = 1.0;
    for (int i = 0; i < 11; i++) {
      float level = first + float(i);
      if (level > last || left < 0.02) break;
      vec4 c = textureLod(from, uv, level);
      if (c.a < 0.004) continue;
      float take = left * clamp(c.a * (i == 0 ? 1.0 : 1.6), 0.0, 1.0);
      sum += c.rgb / c.a * take; left -= take;
    }
    return vec4(left < 0.999 ? sum / (1.0 - left) : vec3(0.0), 1.0 - left);
  }`;

/** For ?bake=1: a target as a jpeg, or a png for masks. Row 0 is the bottom of the texture. */
export async function savePicture(renderer: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, type: 'image/jpeg' | 'image/png'): Promise<Blob> {
  const pixels = new Uint8Array(rt.width * rt.height * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, pixels);
  return pictureOf(pixels, rt.width, rt.height, type);
}
export async function pictureOf(pixels: Uint8Array, width: number, height: number, type: 'image/jpeg' | 'image/png'): Promise<Blob> {
  const canvas = document.createElement('canvas'), data = new ImageData(width, height);
  canvas.width = width; canvas.height = height;
  data.data.set(pixels); for (let i = 3; i < data.data.length; i += 4) data.data[i] = 255;
  canvas.getContext('2d')!.putImageData(data, 0, 0);
  return new Promise((done, failed) => canvas.toBlob((b) => (b ? done(b) : failed(new Error('no picture'))), type, 0.85));
}

const details = { cobble: new URL('../a-photo-light/cobble.jpg', import.meta.url), plaster: new URL('../a-photo-light/plaster.jpg', import.meta.url), stone: new URL('../a-photo-light/stone.jpg', import.meta.url) };
const loaded = new Map<string, Promise<THREE.Texture>>();
/** Fine relief shared with technique A. Red and green: slope to the right and up, blue: brightness, 0.5 is the usual one. Row 0 is the top. */
export function detail(ctx: LookContext, name: keyof typeof details): Promise<THREE.Texture> {
  let texture = loaded.get(name);
  if (!texture) loaded.set(name, texture = (async () => {
    const blob = await (await ctx.fetch(details[name].href)).blob(), t = new THREE.Texture(await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) as never);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 16; t.needsUpdate = true;
    return t;
  })());
  return texture;
}
