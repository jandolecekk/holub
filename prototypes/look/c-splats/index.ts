import * as THREE from 'three';
// Spark needs this. Named here so that the dev server bundles it from the start and does not end up with two copies of three.
import 'three/addons/postprocessing/Pass.js';
import { horizonGlsl } from '../../../src/world/atmosphere.ts';
import type { Setup } from '../harness.ts';
import scenes from './scenes.json';

/**
 * Gaussian splats inside a round area, the photographed city around it.
 * ?scene=<name in scenes.json>  which splat (default: the 1.5 million test for this spot)
 * ?tone=raw                     colours as captured, without sunset, haze and film curve
 * ?light=r,g,b                  colour of the evening light on the splat
 * ?move                         camera trembles 2 cm per frame, so every frame has to be sorted again, as in flight
 * ?tiles                        keep the photo tiles inside the area as well
 * ?lod                          let Spark build and use its level of detail
 */
interface Scene { file: string; position: number[]; quaternion?: number[]; scale?: number; area: number[]; test?: string }
/** The part of Spark used here. Its own types live in big/, which is not in the repo. */
interface SplatMesh extends THREE.Object3D { initialized: Promise<unknown>; splats?: { getNumSplats(): number } }
interface SparkRenderer extends THREE.Mesh { material: THREE.ShaderMaterial; activeSplats: number; sorting: boolean }
interface Spark {
  SplatMesh: new (options: Record<string, unknown>) => SplatMesh;
  SparkRenderer: new (options: Record<string, unknown>) => SparkRenderer;
}
const HERE = '/prototypes/look/c-splats/big/', LIBRARY = `${HERE}spark/dist/spark.module.min.js`;

/** Spark writes the captured colour straight to the screen. This lights, hazes and grades each splat like the rest of the city. */
const relight = `
  {
    vec3 photo = srgbToLinear(rgba.rgb);
    float bright = max(dot(photo, vec3(0.25, 0.60, 0.15)), 0.003);
    // The same flattening of daylight as in photo-material.ts.
    vec3 lit = clamp(photo / bright * 0.54 * pow(bright, 0.77), 0.0, 0.85) * uEvening;
    vec3 away = (vec4(viewCenter, 0.0) * viewMatrix).xyz;
    float far1 = length(away), rise = away.y / 70.0;
    float low = exp(-max(cameraPosition.y, 0.0) / 70.0) * (abs(rise) < 0.01 ? 1.0 : (1.0 - exp(-clamp(rise, -8.0, 40.0))) / rise);
    lit = mix(lit, horizonColor(towardsSun(away)) * vec3(0.72, 0.74, 0.86), 1.0 - exp(-far1 * (0.00020 + 0.00042 * low)));
    lit = CustomToneMapping(lit);
    rgba.rgb = mix(lit * 12.92, 1.055 * pow(max(lit, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lit));
  }
  vRgba = rgba;`;

export const setup: Setup = async ({ renderer, scene, camera, spot, tiles, fetch }) => {
  const ask = new URLSearchParams(location.search), name = ask.get('scene') ?? `mesh-${spot.name}-1500k`;
  const place = (scenes as Record<string, Scene>)[name];
  if (!place) throw new Error(`No splat called ${name} in scenes.json`);
  await fetch(LIBRARY); // counts the library into the download
  const { SplatMesh, SparkRenderer } = await import(/* @vite-ignore */ LIBRARY) as Spark;

  const splat = new SplatMesh({
    fileBytes: new Uint8Array(await (await fetch(HERE + place.file)).arrayBuffer()), fileName: place.file,
    extSplats: true, // full precision: the short format is off by centimetres 80 m from its middle
    lod: ask.has('lod') || undefined,
  });
  splat.position.fromArray(place.position);
  if (place.quaternion) splat.quaternion.fromArray(place.quaternion);
  splat.scale.setScalar(place.scale ?? 1);
  await splat.initialized;

  const spark = new SparkRenderer({ renderer, extraUniforms: { uEvening: { value: new THREE.Vector3(...(ask.get('light')?.split(',').map(Number) ?? [0.8, 0.6, 0.5])) } } });
  if (ask.get('tone') !== 'raw') {
    const before = spark.material.vertexShader;
    const after = before.replace('vRgba = rgba;', relight)
      .replace('void main() {', `uniform vec3 uEvening;\n${THREE.ShaderChunk.tonemapping_pars_fragment}\n${horizonGlsl}\nvoid main() {`);
    if (!after.includes('CustomToneMapping(lit)') || !after.includes('uniform vec3 uEvening')) throw new Error('Spark changed its shader, the sunset tone does not fit any more');
    spark.material.vertexShader = after;
  }
  scene.add(spark, splat);

  if (!ask.has('tiles')) {
    const [x, z, r] = place.area, hole = `vec2(${x.toFixed(2)}, ${z.toFixed(2)})`;
    for (const { material } of tiles as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      const build = material.onBeforeCompile;
      material.onBeforeCompile = (shader, r3) => {
        build.call(material, shader, r3);
        shader.fragmentShader = shader.fragmentShader.replace('void main() {', `void main() {\n if (distance(vWorld.xz, ${hole}) < ${r.toFixed(2)}) discard;`);
      };
      material.customProgramCacheKey = () => 'photo-with-hole';
      material.needsUpdate = true;
    }
  }

  // Sorting runs in a worker: wait until the first order is here.
  const since = performance.now();
  for (let calm = 0; calm < 5;) {
    renderer.render(scene, camera);
    await new Promise((r) => setTimeout(r, 50));
    calm = spark.activeSplats > 0 && !spark.sorting ? calm + 1 : 0;
    if (performance.now() - since > 30000) throw new Error('Spark did not draw anything within 30 s');
  }
  console.info(`${name}: ${splat.splats?.getNumSplats() ?? '?'} splats, ${spark.activeSplats} drawn. ${place.test ?? ''}`);

  if (!ask.has('move')) return;
  const home = camera.position.clone();
  let n = 0;
  return { render() { camera.position.set(home.x + (n++ % 2) * 0.02, home.y, home.z); camera.updateMatrixWorld(); renderer.render(scene, camera); } };
};
