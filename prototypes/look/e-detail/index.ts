import * as THREE from 'three';
import type { Setup } from '../harness.ts';
import { noiseTexture } from '../../../src/city/noise.ts';
import { detailTile, type Parts, type TileDetail } from './detail.ts';
import { Site } from './site.ts';
import { surfaceGlsl } from './surface.ts';

/**
 * Technique E: the same photo mesh and streaming, with detail worked out from each tile alone and nothing more to download.
 * On the processor: lumps off the ground, flat walls and roofs, windows found in the photo (detail.ts). In the shader: the
 * detail itself (surface.ts). `windows=0`, `roofs=0`, `ground=0`, `normals=0`, `lumps=0` switch parts off, `light=0` keeps
 * the sky light of the game, `view=kind|normal|color` shows what is underneath.
 */
export const setup: Setup = async ({ tiles, city, camera }) => {
  const params = new URLSearchParams(location.search), on = (name: string) => params.get(name) !== '0', view = params.get('view');
  const parts: Parts = { windows: on('windows'), roofs: on('roofs'), ground: on('ground'), normals: on('normals'), lumps: on('lumps') };
  const from = performance.now(), { width, depth, heights } = city;
  const site = new Site({ width, depth, terrain: { nx: heights.nx, nz: heights.nz, heights: heights.terrain }, buildings: city.buildings.attributes.position.array, bridges: city.bridges.attributes.position.array });
  const siteMs = performance.now() - from, rows: (TileDetail['stats'] & { read: number; away: number })[] = [], failed: string[] = [];

  const canvas = new OffscreenCanvas(16, 16), paper = canvas.getContext('2d', { willReadFrequently: true })!;
  let since = performance.now();
  for (const mesh of tiles) {
    const old = mesh.material as THREE.MeshLambertMaterial, image = old.map!.image as ImageBitmap, before = performance.now();
    canvas.width = image.width; canvas.height = image.height;
    paper.drawImage(image, 0, 0);
    const data = paper.getImageData(0, 0, image.width, image.height).data, read = performance.now() - before, g = mesh.geometry;
    let detail: TileDetail;
    try {
      detail = detailTile({ center: mesh.position.toArray() as [number, number, number], position: g.attributes.position.array as Float32Array, index: g.index!.array, uv: g.attributes.uv.array, image: { width: image.width, height: image.height, data } }, site, parts);
    } catch (error) { failed.push(String((error as Error).stack ?? error)); continue; } // that tile stays as it is today
    rows.push({ ...detail.stats, read, away: Math.max(0, mesh.position.distanceTo(camera.position) - (g.boundingSphere?.radius ?? 0)) });
    dress(mesh, old, detail, g.boundingSphere, image);
    if (performance.now() - since > 200) { await new Promise((r) => setTimeout(r, 0)); since = performance.now(); }
  }

  function dress(mesh: THREE.Mesh, old: THREE.MeshLambertMaterial, detail: TileDetail, sphere: THREE.Sphere | null, { width: w, height: h }: { width: number; height: number }) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(detail.position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(detail.normal, 4, true));
    geometry.setAttribute('uv', new THREE.BufferAttribute(detail.uv, 2));
    geometry.setAttribute('aKind', new THREE.BufferAttribute(detail.kind, 4));
    geometry.setIndex(new THREE.BufferAttribute(detail.index, 1));
    if (sphere) geometry.boundingSphere = sphere.clone();
    const photo = new THREE.DataTexture(detail.photo, w, h);
    photo.colorSpace = THREE.SRGBColorSpace; photo.magFilter = THREE.LinearFilter; photo.minFilter = THREE.LinearMipmapLinearFilter;
    photo.generateMipmaps = true; photo.anisotropy = 8; photo.needsUpdate = true;
    let windows: THREE.DataTexture | null = null;
    if (detail.windows) { windows = new THREE.DataTexture(detail.windows, w, h); windows.needsUpdate = true; } // read dot by dot, so no filter
    mesh.geometry = geometry; mesh.material = detailMaterial(old, photo, windows, on('light') ? 0.60 : 0.45, view);
  }

  const list = rows.map((r) => r.ms).sort((a, b) => a - b), at = (q: number) => +(list[Math.floor(q * (list.length - 1))] ?? 0).toFixed(1), sums: Record<string, number> = {};
  for (const row of rows) for (const [name, ms] of Object.entries(row.parts)) sums[name] = (sums[name] ?? 0) + ms;
  const near = rows.filter((r) => r.texel < 0.2), mean = (l: typeof rows) => +(l.reduce((s, r) => s + r.ms, 0) / Math.max(1, l.length)).toFixed(1);
  Object.assign(window, { lookStats: {
    tiles: rows.length, siteOnceMs: +siteMs.toFixed(1), msPerTile: { mean: mean(rows), median: at(0.5), p95: at(0.95), worst: at(1) }, sharpTiles: { count: near.length, meanMs: mean(near) },
    readPhotoMs: +(rows.reduce((s, r) => s + r.read, 0) / Math.max(1, rows.length)).toFixed(1), meanMsByStep: Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, +(v / rows.length).toFixed(2)])),
    windows: rows.reduce((s, r) => s + r.windows, 0), lumps: rows.reduce((s, r) => s + r.lumps, 0), failed, rows,
  } });
  console.info('lookStats', JSON.stringify({ ...(window as unknown as { lookStats: object }).lookStats, rows: undefined }));
};

/** Takes the uniforms of the game's own photo material (river, arches, mask of finer tiles) and draws the detailed surface with them. */
function detailMaterial(old: THREE.MeshLambertMaterial, map: THREE.Texture, windows: THREE.Texture | null, sky: number, view: string | null) {
  const probe = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' };
  old.onBeforeCompile(probe as never, null as never);
  const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  const swap = (text: string, from: string, to: string) => { if (!text.includes(from)) throw new Error(`three.js changed, not found: ${from}`); return text.replace(from, () => to); };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, probe.uniforms, { uNoise: { value: noiseTexture() }, ...(windows ? { uWindows: { value: windows } } : {}) });
    shader.vertexShader = swap(swap(shader.vertexShader, '#include <common>', '#include <common>\nattribute vec4 aKind; varying vec3 vWorld; varying vec3 vUp; varying vec2 vKind;'),
      '#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz; vUp = normal; vKind = vec2(aKind.x, aKind.y / 255.0);');
    let f = shader.fragmentShader;
    f = swap(f, '#include <common>', `#include <common>
      uniform sampler2D uTerrain, uOpen, uArches, uWater, uFarWater, uNoise; uniform vec2 uSize, uFarSize;
      varying vec3 vWorld; varying vec3 vUp; varying vec2 vKind;
      uniform highp uvec4 uMaskA, uMaskB; uniform vec4 uGrid; uniform vec3 uSquare;
      float river = 0.0, ground = 1000.0; vec3 glint = vec3(0.0);
      ${windows ? 'uniform sampler2D uWindows;\n#define WINDOWS_HERE true' : '#define uWindows uNoise\n#define WINDOWS_HERE false'}
      #define uPhoto map`);
    // The surface needs the sky colours that come with the fog, and has to stand before the lighting functions.
    f = swap(f, '#include <lights_lambert_pars_fragment>', `${surfaceGlsl}
      #include <lights_lambert_pars_fragment>
      void RE_Direct_Detail(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
        vec3 light = clamp(dot(geometryNormal, directLight.direction), 0.0, 1.0) * sf.sun * directLight.color;
        reflectedLight.directDiffuse += light * BRDF_Lambert(material.diffuseColor);
        glint += light * sf.shine * (sf.gloss + 8.0) * 0.125 * pow(max(dot(geometryNormal, normalize(directLight.direction + geometryViewDir)), 1e-4), sf.gloss);
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Detail`);
    f = swap(f, '#include <map_fragment>', `
      stepX = dFdx(vWorld); stepY = dFdy(vWorld);
      { vec2 dots = vec2(textureSize(map, 0)); dotX = dFdx(vMapUv) * dots; dotY = dFdy(vMapUv) * dots; }
      // Where a finer tile is already here, this one makes room for it.
      vec2 spot = vec2(vWorld.x * uGrid.x - vWorld.z * uGrid.y, -vWorld.z * uGrid.x - vWorld.x * uGrid.y) - uGrid.zw - uSquare.xy;
      ivec2 cell = clamp(ivec2(floor(spot / uSquare.z * 16.0)), ivec2(0), ivec2(15));
      int bit = cell.y * 16 + cell.x, word = bit >> 5;
      if (((word < 4 ? uMaskA[word] : uMaskB[word - 4]) >> uint(bit & 31) & 1u) == 0u) discard;
      vec2 cityUv = vec2(vWorld.x / uSize.x + 0.5, vWorld.z / uSize.y + 0.5);
      if (abs(cityUv.x - 0.5) < 0.5 && abs(cityUv.y - 0.5) < 0.5) {
        ground = vWorld.y - texture2D(uTerrain, cityUv).r;
        if (texture2D(uOpen, cityUv).r > 0.5 && ground < 30.0) discard;
        if (vWorld.y < texture2D(uArches, cityUv).r) discard;
      } else river = smoothstep(0.4, 0.6, texture2D(uFarWater, vec2(vWorld.x / uFarSize.x + 0.5, 0.5 - vWorld.z / uFarSize.y)).r);
      if (ground < 2.6 && texture2D(uWater, vec2(cityUv.x, 1.0 - cityUv.y)).r > 0.5 && lightOf(textureLod(map, vMapUv, 0.0).rgb) < 0.02) discard;
      float kind = floor(vKind.x + 0.5);
      bool paved = kind > 1.5 && kind < 2.5;
      vec3 facing = normalize(vUp);
      // Pressed-flat lumps may lie upside down; paving always looks up.
      if (!gl_FrontFacing && !paved) facing = -facing;
      dress(vMapUv, facing, gl_FrontFacing || paved, kind, vKind.y, ground, normalize(vWorld - cameraPosition));
      if (river > 0.0) { sf.color = mix(sf.color, vec3(0.02, 0.03, 0.028), river); sf.glow *= 1.0 - river; sf.shine *= 1.0 - river; if (river > 0.5) { facing = vec3(0.0, 1.0, 0.0); sf.normal = facing; } }
      diffuseColor.rgb = sf.color;`);
    f = swap(f, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(sf.normal, 0.0)).xyz);');
    f = swap(f, '#include <lights_fragment_end>', `irradiance *= sf.open;
      #include <lights_fragment_end>
      vec3 up = sf.normal;
      vec3 skyLight = mix(vec3(0.40, 0.36, 0.44), vec3(0.95, 0.60, 0.40), towardsSun(up + vec3(0.0, 0.0001, 0.0)) * (1.0 - abs(up.y)));
      skyLight = mix(skyLight, vec3(0.40, 0.46, 0.68), max(up.y, 0.0) * 0.8) * (0.62 + 0.38 * up.y);
      reflectedLight.indirectDiffuse += skyLight * ${sky.toFixed(2)} * sf.open * diffuseColor.rgb;`);
    f = swap(f, '#include <opaque_fragment>', `
      outgoingLight += glint + sf.glow;
      if (river > 0.0) {
        vec3 look = normalize(vWorld - cameraPosition), mirrored = reflect(look, vec3(0.0, 1.0, 0.0));
        outgoingLight += river * (0.04 + 0.96 * pow(1.0 - abs(look.y), 4.0)) * horizonColor(towardsSun(mirrored)) * mix(1.0, 0.55, clamp(mirrored.y * 2.0, 0.0, 1.0));
      }
      ${view === 'kind' ? 'outgoingLight = (kind < 0.5 ? vec3(0.4) : kind < 1.5 ? vec3(0.8, 0.7, 0.4) : kind < 2.5 ? vec3(0.3, 0.5, 0.9) : kind < 3.5 ? vec3(0.9, 0.3, 0.2) : kind < 4.5 ? vec3(0.3, 0.3, 0.5) : vec3(0.3, 0.8, 0.6)) * (0.4 + 0.6 * abs(dot(facing, vec3(0.5, 0.4, 0.76))));' : view === 'normal' ? 'outgoingLight = sf.normal * 0.5 + 0.5;' : view === 'color' ? 'outgoingLight = sf.color * 2.0;' : ''}
      #include <opaque_fragment>`);
    shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => `detail-${windows ? 'windows' : 'plain'}-${sky}-${view}`;
  return material;
}
