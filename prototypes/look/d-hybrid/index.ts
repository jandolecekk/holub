import * as THREE from 'three';
import type { LookContext, Setup } from '../harness.ts';
import { borderGlsl } from './light.ts';
import { buildGround, cutTexture, type Setts } from './ground.ts';
import { backingMaterial, buildBridge, buildColumn, buildQuay, figureMesh, holesFor, onQuay, stoneMaterial, type Figure } from './stone.ts';
import { survey as makeSurvey, type Area, type Piece } from './survey.ts';
import { THICKETS, buildThickets, inThicket } from './trees.ts';
import { straighten, type Backing } from './walls.ts';
import { ALONG } from './bridge.ts';
import { startMix } from './mix.ts';

const params = new URLSearchParams(location.search), on = (name: string) => params.get(name) !== '0';
const AHEAD = 70, SIDE = 216;

/**
 * Near the camera clean paving, stone and straight walls; everything else stays photographed. `mix=1` instead takes walls and paving
 * of technique B, adds our statues, column and swept paving colour, and lights it all like technique A. See README.md for the switches.
 */
export const setup: Setup = async (ctx) => {
  const { scene, city, camera, renderer, tiles, sunset } = ctx, started = performance.now();
  const look = camera.getWorldDirection(new THREE.Vector3()), flat = Math.hypot(look.x, look.z) || 1;
  const area: Area = { x0: Math.round(camera.position.x + (look.x / flat) * AHEAD - SIDE / 2), z0: Math.round(camera.position.z + (look.z / flat) * AHEAD - SIDE / 2), side: SIDE };
  const place = camera.position.x > 300 ? 'square' : 'bridge', mixed = params.get('mix') === '1', paving = on('ground') && !mixed;

  const pieces = tiles.map((mesh) => toPiece(mesh)), holes = on('props') ? holesFor(place, !mixed) : [];
  const survey = makeSurvey(city, pieces, area, holes, on('props'));
  const surveyed = performance.now(), thickets = on('props') ? THICKETS[place] : [];

  // The photographed tiles make room; `ground=0` and `props=0` leave their part of the photo in place.
  for (let i = 0; i < survey.cut.length; i += 4) {
    const cell = i / 4, n = Math.sqrt(survey.cut.length / 4), x = area.x0 + ((cell % n) + 0.5) * (SIDE / n), z = area.z0 + (Math.floor(cell / n) + 0.5) * (SIDE / n);
    const bush = thickets.find((t) => inThicket(t, x, z));
    if (bush) { survey.cut[i] = 60; survey.cut[i + 1] = bush.from; } else if (on('props') && place === 'bridge' && onQuay(x, z)) { survey.cut[i] = 60; survey.cut[i + 1] = -8; }
    else if (!paving && !holes.some((h) => Math.hypot(x - h.x, z - h.z) < h.radius)) { survey.cut[i] = -50; survey.cut[i + 3] = 0; }
  }
  const shared = { uArea: { value: new THREE.Vector3(area.x0, area.z0, SIDE) }, uFade: { value: new THREE.Vector2(118, 140) }, uRoom: { value: cutTexture(survey) } };
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const picture = async (name: string, kind: 'data' | 'color' | 'exact' = 'data') => {
    const response = await ctx.fetch(new URL(`./assets/${name}`, import.meta.url).href);
    const texture = new THREE.Texture(await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) as never);
    texture.flipY = false; texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = kind === 'exact' ? 1 : anisotropy;
    if (kind === 'color') texture.colorSpace = THREE.SRGBColorSpace;
    if (kind === 'exact') { texture.generateMipmaps = false; texture.minFilter = texture.magFilter = THREE.NearestFilter; }
    texture.needsUpdate = true;
    return texture;
  };
  const setts = async (id: string): Promise<Setts> => { const [a, n, stones] = await Promise.all([picture(`setts${id}_a.jpg`), picture(`setts${id}_n.jpg`), picture(`setts${id}_id.png`, 'exact')]); return { a, n, id: stones }; };

  // Rows of setts run across the bridge, and along the edges of the square.
  const turn = place === 'bridge' ? Math.atan2(ALONG[0], -ALONG[1]) : (63 * Math.PI) / 180;
  const mix = mixed ? await startMix(ctx, survey, pieces, params.get('tint') === 'b' ? null : await setts('046'), turn, Number(params.get('r') ?? 120)) : null;
  /** Into the scene, under whichever light is on. `gain` lifts colours to the brighter photo of technique A. */
  const add = (mesh: THREE.Mesh, seen: string, gain: number) => { mix?.add(mesh, { gain, seen }); scene.add(mesh); };
  for (const mesh of tiles) if (!mix || mix.touched.has(mesh)) cutPhoto(mesh.material as THREE.Material, shared);
  cutShadows(ctx, shared);

  const flatten = on('flat') && !mix && params.get('facades') !== 'b', backing: Backing = mix ? { position: [], normal: [], color: [], run: [] } : straighten(city, pieces, survey, flatten);
  if (flatten) tiles.forEach((mesh, i) => {
    const { position, normal } = pieces[i], old = mesh.geometry, geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    geometry.setAttribute('uv', old.attributes.uv); geometry.setIndex(old.index); geometry.boundingSphere = old.boundingSphere;
    mesh.geometry = geometry;
  });
  if (!mix && params.get('facades') === 'b') {
    const modules = import.meta.glob<{ buildFacades(ctx: LookContext, centre: THREE.Vector3, radius: number): unknown }>('../b-rebuilt/facades.ts'), load = modules['../b-rebuilt/facades.ts'];
    if (!load) throw new Error('b-rebuilt/facades.ts is not there yet');
    const made = await (await load()).buildFacades(ctx, camera.position.clone(), 80);
    if (made instanceof THREE.Object3D && !made.parent) scene.add(made);
  }

  if (paving) {
    const [big, small] = await Promise.all([setts('046'), setts('147')]);
    scene.add(buildGround(survey, big, small, turn, shared, anisotropy));
    if (backing.position.length) {
      const geometry = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['run', 2]] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(backing[name], size));
      const mesh = new THREE.Mesh(geometry, backingMaterial()); mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }

  if (on('props')) {
    const [color, relief] = await Promise.all([picture('stone_c.jpg', 'color'), picture('stone_n.jpg')]);
    const maps = { color, relief }, figures: Figure[] = [], square = place === 'square', shape = square ? buildColumn(survey, figures) : buildBridge(survey, figures, !mix);
    const put = (mesh: THREE.Mesh, seen: string) => { mesh.castShadow = mesh.receiveShadow = true; add(mesh, seen, 1); };
    put(new THREE.Mesh(shape, square ? stoneMaterial(maps, 0xa79f90, 0.45) : stoneMaterial(maps, 0x8a8072, 0.8)), 'stoneSky');
    const carved = square ? stoneMaterial(maps, 0xaaa294, 0.4, 'carved') : stoneMaterial(maps, 0x7d7365, 0.9, 'carved');
    for (const f of figures) put(figureMesh(f, carved), 'stoneSky');
    if (!square) put(new THREE.Mesh(buildQuay(), stoneMaterial(maps, 0x9a8e7b, 0.45, 'blocks')), 'stoneSky');
    for (const mesh of buildThickets(pieces, thickets)) put(mesh, '0.85');
  }

  // Finer shadows: they now fall on clean ground, where steps of a quarter metre would show.
  const sun = (sunset as unknown as { sun: THREE.DirectionalLight }).sun, size = Number(params.get('shadow') ?? 4096);
  if (!mix && sun && sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }

  console.info('hybrid', JSON.stringify({ ...survey.notes, surveyMs: Math.round(surveyed - started), setupMs: Math.round(performance.now() - started), backing: backing.position.length / 18 }));
  renderer.shadowMap.needsUpdate = true;
  if (params.has('notes')) await ctx.save(`d-hybrid-${place}-notes.json`, JSON.stringify(survey.notes));
  return mix?.look;
};

/** Copies a tile out of the scene: shape, normals and the dots of its photo. */
function toPiece(mesh: THREE.Mesh): Piece & { normal: Int8Array<ArrayBuffer>; position: Float32Array<ArrayBuffer> } {
  const g = mesh.geometry, image = (mesh.material as THREE.MeshLambertMaterial).map!.image as ImageBitmap;
  const canvas = new OffscreenCanvas(image.width, image.height), pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0);
  return {
    position: Float32Array.from(g.attributes.position.array), normal: Int8Array.from(g.attributes.normal.array), index: g.index!.array, uv: g.attributes.uv.array as Float32Array,
    x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, reach: g.boundingSphere!.radius / 1.05,
    picture: { width: image.width, height: image.height, data: pen.getImageData(0, 0, image.width, image.height).data, step: 4 },
  };
}

const cutGlsl = `
  vec2 roomAt = (vWorld.xz - uArea.xy) / uArea.z;
  if (all(greaterThan(roomAt, vec2(0.0))) && all(lessThan(roomAt, vec2(1.0)))) {
    vec4 space = texture2D(uRoom, roomAt);
    if (vWorld.y < space.r && vWorld.y > space.g KEEP) discard;
  }`;

/** Adds the hole for the clean things to the material of a photographed tile. */
function cutPhoto(material: THREE.Material, shared: Record<string, { value: unknown }>) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uRoom; ${borderGlsl}`)
      // The cut of technique B speaks of `ground`; the material of technique A calls the same height `high`.
      .replace('float indoors = 1.0;', shader.fragmentShader.includes('float ground') || shader.fragmentShader.includes(', ground = 1000.0') ? 'float indoors = 1.0;' : 'float ground = high, indoors = 1.0;')
      .replace('vec3 photo = photoAt(vMapUv);', `${cutGlsl.replace('KEEP', '&& !farAway(vWorld)')}\nvec3 photo = photoAt(vMapUv);`);
    if (!shader.fragmentShader.includes('roomAt')) console.warn('hybrid: the photo material changed, nothing was cut');
  };
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}-hybrid`;
  material.needsUpdate = true;
}

/**
 * Melted things must not throw shadows either, and the wavy rough walls must not shade the straight ones: they shrink a little.
 * Works on top of the cut that technique B may have added. The fine tiles throw shadows only in the light of technique A.
 */
function cutShadows({ city, tiles }: LookContext, shared: Record<string, { value: unknown }>) {
  const fine = new Set<THREE.Object3D>(tiles), done = new Set<THREE.Material>(), own = new Map<boolean, THREE.Material>();
  const patch = (material: THREE.Material, shrink: number) => {
    const before = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, shared);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz; transformed -= normalize(normal + vec3(0.0, 1e-4, 0.0)) * ${shrink.toFixed(2)};`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld; uniform sampler2D uRoom; uniform vec3 uArea;')
        .replace('#include <alphamap_fragment>', `${cutGlsl.replace('KEEP', '')}\n#include <alphamap_fragment>`);
    };
    material.customProgramCacheKey = () => `${key}-hybrid-${shrink}`; material.needsUpdate = true;
    done.add(material);
  };
  for (const child of city.photo.children) {
    if (!child.castShadow) continue;
    const mesh = child as THREE.Mesh, sharp = fine.has(mesh);
    if (!mesh.customDepthMaterial) {
      if (!own.has(sharp)) { const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); patch(m, sharp ? 0 : 0.4); own.set(sharp, m); }
      mesh.customDepthMaterial = own.get(sharp);
    } else if (!done.has(mesh.customDepthMaterial)) patch(mesh.customDepthMaterial, 0.15);
  }
}
