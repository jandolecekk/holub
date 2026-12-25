/**
 * What one arriving tile costs. The view stands still over the start; every other frame does nothing extra, the frames
 * between do one thing. Each is compared with the plain frames right before and after it, so other load cancels out.
 */
import * as THREE from 'three';
import { loadCity } from '../src/city/load.ts';
import { buildCityMeshes } from '../src/city/meshes.ts';
import { packBc1 } from '../src/city/photo/picture.ts';
import { Sunset } from '../src/world/light.ts';

const ROUNDS = Number(new URLSearchParams(location.search).get('rounds') ?? 60);

async function start() {
  const canvas = document.getElementById('view') as HTMLCanvasElement, renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', outputBufferType: THREE.HalfFloatType });
  renderer.shadowMap.enabled = true;
  const city = await loadCity('/data/', renderer), scene = new THREE.Scene(), sunset = await Sunset.create(scene, renderer, city.heights), gl = renderer.getContext() as WebGL2RenderingContext;
  scene.add(buildCityMeshes(city));
  renderer.setPixelRatio(1.5); renderer.setSize(innerWidth, innerHeight, false);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 12000);
  camera.position.set(230, 62, 40); camera.lookAt(30, 30, 10); camera.updateMatrixWorld();
  sunset.follow(camera.position, camera.position);
  const pixel = new Uint8Array(4), turn = () => new Promise<void>((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
  const draw = () => { renderer.render(scene, camera); };
  // Let the view fill up, then freeze it.
  const until = performance.now() + 9000;
  while (performance.now() < until) { draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); await turn(); }
  city.photo.autoUpdate = false;
  const shown = city.photo.children.filter((c) => c.visible && (c as THREE.Mesh).receiveShadow) as THREE.Mesh[], sample = shown[0];
  const paper = new OffscreenCanvas(1024, 512).getContext('2d')!;
  for (let i = 0; i < 4000; i++) { paper.fillStyle = `hsl(${(i * 47) % 360} 30% ${30 + (i % 50)}%)`; paper.fillRect((i * 131) % 1024, (i * 71) % 512, 40, 30); }
  const bitmap = await createImageBitmap(await paper.canvas.convertToBlob({ type: 'image/jpeg' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const plain = new Uint8Array(paper.getImageData(0, 0, 1024, 512).data.buffer), blocks = packBc1(plain, 1024, 512), s3 = renderer.extensions.get('WEBGL_compressed_texture_s3tc_srgb') as { COMPRESSED_SRGB_S3TC_DXT1_EXT: number };
  const make = (upload: () => void, format: number) => { const t = gl.createTexture()!; renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texStorage2D(gl.TEXTURE_2D, 1, format, 1024, 512); upload(); renderer.state.unbindTexture(); made.push(t); };
  const made: WebGLTexture[] = [], pool = gl.createTexture()!;
  renderer.state.bindTexture(gl.TEXTURE_2D, pool); gl.texStorage2D(gl.TEXTURE_2D, 1, s3.COMPRESSED_SRGB_S3TC_DXT1_EXT, 1024, 512); renderer.state.unbindTexture();
  const asBitmap = () => make(() => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap), gl.SRGB8_ALPHA8);
  const asPlain = () => make(() => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, 512, gl.RGBA, gl.UNSIGNED_BYTE, plain), gl.SRGB8_ALPHA8);
  const asBlocks = () => make(() => gl.compressedTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, 512, s3.COMPRESSED_SRGB_S3TC_DXT1_EXT, blocks), s3.COMPRESSED_SRGB_S3TC_DXT1_EXT);
  const extra: THREE.Mesh[] = [];
  /** The real thing through three.js: new texture, new shape, drawn over the old tile so the photo is really read. */
  const whole = (packed: boolean) => {
    const map = packed ? new THREE.CompressedTexture([{ data: blocks, width: 1024, height: 512 }], 1024, 512, THREE.RGBA_S3TC_DXT1_Format) : new THREE.Texture(bitmap as never);
    map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.generateMipmaps = false; map.minFilter = map.magFilter = THREE.LinearFilter; map.needsUpdate = true;
    const m = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetUnits: -4 }), old = sample.material as THREE.Material;
    m.onBeforeCompile = old.onBeforeCompile; m.customProgramCacheKey = old.customProgramCacheKey;
    const g = sample.geometry.clone(); g.boundingSphere = sample.geometry.boundingSphere;
    const mesh = new THREE.Mesh(g, m); mesh.position.copy(sample.position); mesh.updateMatrixWorld(true); mesh.receiveShadow = true; scene.add(mesh); extra.push(mesh); maps.push(map);
  };
  const undo: (() => void)[] = [], maps: THREE.Texture[] = [], warm = gl.createTexture()!;
  renderer.state.bindTexture(gl.TEXTURE_2D, warm); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.SRGB8_ALPHA8, 1024, 512); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, 512, gl.RGBA, gl.UNSIGNED_BYTE, plain); renderer.state.unbindTexture();
  const again = (rows: number) => () => { renderer.state.bindTexture(gl.TEXTURE_2D, warm); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, rows, gl.RGBA, gl.UNSIGNED_BYTE, plain); renderer.state.unbindTexture(); };
  const times = (n: number, f: () => void) => () => { for (let i = 0; i < n; i++) f(); };
  const acts: Record<string, () => void> = {
    'nothing (control)': () => {}, '1 photo from ImageBitmap (now)': asBitmap, '1 photo from plain bytes': asPlain,
    '1 photo from plain bytes, not sRGB': () => make(() => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, 512, gl.RGBA, gl.UNSIGNED_BYTE, plain), gl.RGBA8),
    'empty storage only': () => make(() => {}, gl.SRGB8_ALPHA8), 'into a texture made before': again(512), 'a quarter into a texture made before': again(128),
    '1 photo as BC1': asBlocks, '1 whole tile drawn, now': () => whole(false), '3 whole tiles drawn, now': times(3, () => whole(false)), '1 whole tile drawn, BC1': () => whole(true), '3 whole tiles drawn, BC1': times(3, () => whole(true)), '8 whole tiles drawn, BC1': times(8, () => whole(true)),
  };
  // ?what=draw: what the still view itself costs, by leaving things out. Undone after each frame.
  if (new URLSearchParams(location.search).get('what') === 'draw') {
    for (const k of Object.keys(acts)) if (k !== 'nothing (control)') delete acts[k];
    const sun = scene.children.find((c) => (c as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight, group = scene.children.find((c) => (c as THREE.Group).isGroup)!, [tiles, water, vaults] = group.children, sky = scene.children.find((c) => (c as THREE.Mesh).isMesh)!;
    const looks = new Map([...(city.photo as unknown as { entries: Map<number, { mesh: THREE.Mesh | null; look: { cut: THREE.Material; cells: Uint32Array } | null }> }).entries.values()].filter((e) => e.mesh && e.look && shown.includes(e.mesh)).map((e) => { e.look!.cells.fill(0xffffffff); return [e.mesh!, e.look!.cut] as const; }));
    const dot = new THREE.DataTexture(new Uint8Array([120, 110, 100, 255]), 1, 1); dot.needsUpdate = true;
    const flat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const without = (o: THREE.Object3D) => () => { o.visible = false; undo.push(() => { o.visible = true; }); };
    Object.assign(acts, {
      'shadow map not redrawn': () => { renderer.shadowMap.autoUpdate = false; undo.push(() => { renderer.shadowMap.autoUpdate = true; }); },
      'without tiles': without(tiles), 'without water': without(water), 'without bridge vaults': without(vaults), 'without sky': without(sky),
      'tiles in plain colour': () => { for (const m of shown) { const old = m.material; m.material = flat; undo.push(() => { m.material = old; }); } },
      'every tile with the cutting shader': () => { for (const m of shown) { const old = m.material, look = looks.get(m); if (look) { m.material = look; undo.push(() => { m.material = old; }); } } },
      'tiles without shadows on them': () => { for (const m of shown) { m.receiveShadow = false; undo.push(() => { m.receiveShadow = true; }); } },
      'tiles without haze': () => { for (const m of shown) { const o = m.material as THREE.MeshLambertMaterial; o.fog = false; undo.push(() => { o.fog = true; }); } },
      'photo not sharpened or filtered (1 x 1 view)': () => { for (const m of shown) { const o = m.material as THREE.MeshLambertMaterial, map = o.map; o.map = dot; undo.push(() => { o.map = map; }); } },
      'nothing drawn at all': () => { for (const c of [group, sky]) without(c)(); sun.castShadow = false; undo.push(() => { sun.castShadow = true; }); },
    });
  }
  const names = Object.keys(acts), took: Record<string, { js: number[]; all: number[] }> = Object.fromEntries(names.map((n) => [n, { js: [], all: [] }])), base: number[] = [], calm: Record<string, number[]> = Object.fromEntries(names.map((n) => [n, []]));
  const time = (act: () => void) => { const from = performance.now(); act(); draw(); const js = performance.now() - from; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return { js, all: performance.now() - from }; };
  for (let round = 0; round < ROUNDS; round++) for (let i = 0; i < names.length; i++) {
    const name = names[(i + round * 5) % names.length], a = time(() => {}); await turn();
    const x = time(acts[name]);
    for (const f of undo.splice(0)) f();
    for (const t of made.splice(0)) gl.deleteTexture(t); for (const t of maps.splice(0)) t.dispose(); for (const m of extra.splice(0)) { scene.remove(m); if (m.geometry !== sample.geometry) m.geometry.dispose(); if (m.material !== sample.material) (m.material as THREE.Material).dispose(); }
    await turn(); time(() => {}); await turn(); time(() => {}); await turn();
    const b = time(() => {}); await turn();
    base.push(a.all, b.all); calm[name].push(x.all); took[name].js.push(x.js - (a.js + b.js) / 2); took[name].all.push(x.all - (a.all + b.all) / 2);
  }
  const at = (l: number[], q: number) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))];
  Object.assign(window, { benchResult: { cost: true, base: at(base, 0.5), draws: shown.length, rounds: ROUNDS, rows: names.map((n) => ({ name: n, calm: at(calm[n], 0.1), js: at(took[n].js, 0.5), median: at(took[n].all, 0.5), p90: at(took[n].all, 0.9), low: at(took[n].all, 0.25), high: at(took[n].all, 0.75) })) } });
}
start().catch((error) => { Object.assign(window, { benchResult: { error: String(error?.stack ?? error) } }); });
