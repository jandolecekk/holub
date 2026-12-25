import * as THREE from 'three';
import { SUN } from '../../../src/world/atmosphere.ts';
import type { LookContext, Setup } from '../harness.ts';
import { createSky, installHaze } from './light.ts';
import { floorMap, openMap, wallMap, type Area } from './maps.ts';
import { areaVector, relight, VIEWS, type Options, type Shared } from './material.ts';
import { Post, sweepPavement } from './passes.ts';

const NEAR_LAYER = 2, SHARP = 48;

/**
 * Technique A: the photographed shape stays as it is, everything about light and surface is new.
 * Switches: ao=0, detail=0, sky=0 (painted sky colours of the game), clean=0 (old shadows on the ground stay), flat=0 (wavy wall normals),
 * glass=0, bloom=0, sharp=0 (no near shadow map), light=photo (keep the light of the photo), warm=0..1 for it, exp=1 (exposure factor),
 * cache=0 (draw shadow maps every frame), solid=0 (no short cut for tiles away from water), view=albedo|normal|kind|shadow|open|ao.
 */
export const setup: Setup = async (ctx) => {
  const { renderer, scene, camera, city, tiles } = ctx, query = new URLSearchParams(location.search);
  const on = (name: string) => query.get(name) !== '0', number = (name: string, or: number) => (query.has(name) && Number.isFinite(Number(query.get(name))) ? Number(query.get(name)) : or);
  const photo = query.get('light') === 'photo', view = Math.max(0, VIEWS.indexOf(query.get('view') ?? ''));
  const options: Options = { ao: on('ao'), detail: on('detail'), clean: on('clean') && !photo, flat: on('flat'), glass: on('glass'), photo, warm: number('warm', 0.4) };

  // Everything baked sits in two squares: a sharp one ahead of the camera, a wide one around it.
  const ahead = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize(), eye = camera.position;
  const near: Area = { x: Math.round(eye.x + ahead.x * 95), z: Math.round(eye.z + ahead.z * 95), size: 256 }, wide: Area = { x: Math.round(eye.x + ahead.x * 180), z: Math.round(eye.z + ahead.z * 180), size: 720 };
  const [skyPicture, detail] = await Promise.all([loadSky(ctx), loadDetail(ctx)]);

  installHaze();
  const oldSky = scene.children.find((o) => o.renderOrder === 10) as THREE.Mesh;
  const sky = createSky(skyPicture);
  if (on('sky')) {
    oldSky.visible = false; sky.mesh.position.copy(eye);
    const generator = new THREE.PMREMGenerator(renderer), alone = new THREE.Scene(), place = sky.mesh.position.clone();
    sky.mesh.position.set(0, 0, 0); alone.add(sky.mesh);
    scene.environment = generator.fromScene(alone, 0, 1, 20000).texture; scene.environmentIntensity = 0.9; generator.dispose();
    sky.mesh.position.copy(place); scene.add(sky.mesh); sky.uniforms.uPack.value = 1;
  } else packOldSky(oldSky);

  const sun = scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight;
  const hemisphere = scene.children.find((o) => (o as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight;
  sun.color.setRGB(1, 0.481, 0.185); sun.intensity = 8.6; sun.shadow.camera.layers.set(1);
  hemisphere.color.setRGB(0.5, 0.55, 0.65); hemisphere.groundColor.setRGB(0.25, 0.2, 0.16); hemisphere.intensity = 0.8;
  if (on('sharp') && !photo) addSharpShadow(ctx, sun, ahead);
  if (photo) sun.castShadow = false;

  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  const seen = openMap(city, wide), walls = wallMap(city, wide); walls.addTrust(seen);
  const shared: Shared = {
    uSky: { value: skyPicture }, uDetail: { value: detail }, uFloor: { value: floorMap(city, near) }, uSeen: { value: seen }, uWalls: { value: walls.texture }, uClean: { value: blank },
    uNear: { value: areaVector(near) }, uWide: { value: areaVector(wide) }, uBake: { value: 0 }, uView: { value: view },
  };
  for (const mesh of tiles) mesh.material = relight(mesh.material as THREE.MeshLambertMaterial, shared, { ...options, solid: on('solid') && isSolid(ctx, mesh) });
  // The haze text has changed: river and vaults have to be compiled again. Same key would bring back the old program.
  const skyMeshes = new Set<THREE.Object3D>([sky.mesh, oldSky]), known = new Set<THREE.Object3D>(tiles);
  scene.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (!material || Array.isArray(material) || known.has(o) || skyMeshes.has(o) || o.parent === city.photo) return;
    const key = `a-${material.id}`; material.customProgramCacheKey = () => key; material.needsUpdate = true;
  });

  if (options.clean) shared.uClean.value = sweepPavement(renderer, scene, scene.children.filter((o) => (o as THREE.Mesh).isMesh || o.type === 'Group').flatMap((o) => (o.type === 'Group' ? o.children.filter((c) => c !== city.photo) : [o])), shared.uBake, near, city.heights.ground(near.x, near.z));

  const post = new Post(renderer, camera, { ao: options.ao, bloom: on('bloom'), view, exposure: number('exp', 1), key: number('key', photo ? 0.22 : 0.19), contrast: number('contrast', 1.35), colour: number('colour', 1.3) });
  renderer.info.autoReset = false;
  const render = () => { renderer.info.reset(); post.render(scene, camera); };
  // Sun and houses stand still: shadow maps are drawn again only when the player has moved on. cache=0 draws them every frame.
  if (on('cache')) { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; }
  render();
  console.info('exposure', JSON.stringify(post.meter()), 'solid tiles', solid(tiles), 'of', tiles.length);
  return { render };
};

const solid = (tiles: THREE.Mesh[]) => tiles.filter((t) => t.userData.solid).length;
/** Is the whole tile drawn, with no river, bridge or finer tile cutting pieces out of it? */
function isSolid({ city: { heights } }: LookContext, mesh: THREE.Mesh) {
  const full = (mesh.userData.mask as Uint32Array).every((m) => m === 0xffffffff), reach = mesh.geometry.boundingSphere!.radius + 10, { x, z } = mesh.position;
  const { roofs } = heights as unknown as { roofs: Float32Array }, cols = Math.ceil(heights.width), rows = Math.ceil(heights.depth);
  let clear = full;
  for (let v = -reach; clear && v <= reach; v += 3) for (let u = -reach; clear && u <= reach; u += 3) {
    const c = Math.floor(x + u + heights.width / 2), r = Math.floor(z + v + heights.depth / 2);
    // No measured roof or ground means open water or a bridge.
    if (c < 0 || r < 0 || c >= cols || r >= rows || roofs[r * cols + c] === -Infinity) clear = false;
  }
  return (mesh.userData.solid = clear);
}

/** A second shadow map, about 5 cm per dot, thrown by the finest shapes in view. It gives no light of its own. */
function addSharpShadow({ scene, camera, city, tiles }: LookContext, sun: THREE.DirectionalLight, ahead: THREE.Vector3) {
  const focus = camera.position.clone().addScaledVector(ahead, SHARP * 0.8), light = new THREE.DirectionalLight(0xffffff, 0);
  focus.y = city.heights.ground(focus.x, focus.z);
  light.target.position.copy(focus); light.position.copy(focus).addScaledVector(SUN, 250);
  light.castShadow = true; light.shadow.mapSize.set(2048, 2048); light.shadow.bias = -0.0002; light.shadow.normalBias = 0.12; light.shadow.radius = 1.5;
  const c = light.shadow.camera;
  c.left = c.bottom = -SHARP; c.right = c.top = SHARP; c.near = 1; c.far = 500; c.layers.set(NEAR_LAYER);
  for (const mesh of tiles) {
    // Tiles that are partly replaced by finer ones would throw shadows from hidden pieces.
    if ((mesh.userData.mask as Uint32Array).some((m) => m !== 0xffffffff)) continue;
    const { center, radius } = mesh.geometry.boundingSphere!;
    if (center.clone().add(mesh.position).distanceTo(focus) - radius > 110) continue;
    mesh.castShadow = true; mesh.layers.enable(NEAR_LAYER);
  }
  // Same order as the lights in the shader: the wide map first.
  scene.add(light, light.target); light.updateMatrixWorld(); light.target.updateMatrixWorld(); sun.shadow.radius = 1.2;
}

/** The painted sky writes plain colours; the passes expect squeezed ones. */
function packOldSky(mesh: THREE.Mesh) {
  const material = mesh.material as THREE.ShaderMaterial;
  material.fragmentShader = material.fragmentShader.replace('gl_FragColor = vec4(color, 1.0);', 'gl_FragColor = vec4(color / (1.0 + max(color.r, max(color.g, color.b))), 0.0);').replace('#include <tonemapping_fragment>', '');
  material.toneMapped = false; material.needsUpdate = true;
}

async function bitmap(ctx: LookContext, url: string) {
  return createImageBitmap(await (await ctx.fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}
async function loadSky(ctx: LookContext) {
  const texture = new THREE.Texture(await bitmap(ctx, new URL('./sky.jpg', import.meta.url).href) as never);
  texture.flipY = false; texture.wrapS = THREE.RepeatWrapping; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.needsUpdate = true;
  return texture;
}
/** Four layers: setts, plaster, stone, roof tiles. Made by tools/bake_detail.py. */
async function loadDetail(ctx: LookContext) {
  const files = [new URL('./cobble.jpg', import.meta.url), new URL('./plaster.jpg', import.meta.url), new URL('./stone.jpg', import.meta.url), new URL('./roof.jpg', import.meta.url)], SIDE = 1024;
  const data = new Uint8Array(SIDE * SIDE * 4 * files.length), canvas = new OffscreenCanvas(SIDE, SIDE), pen = canvas.getContext('2d', { willReadFrequently: true })!;
  const pictures = await Promise.all(files.map((f) => bitmap(ctx, f.href)));
  pictures.forEach((picture, i) => { pen.drawImage(picture, 0, 0, SIDE, SIDE); data.set(pen.getImageData(0, 0, SIDE, SIDE).data, SIDE * SIDE * 4 * i); picture.close(); });
  const texture = new THREE.DataArrayTexture(data, SIDE, SIDE, files.length);
  texture.format = THREE.RGBAFormat; texture.type = THREE.UnsignedByteType; texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = true; texture.anisotropy = 8; texture.needsUpdate = true;
  return texture;
}
