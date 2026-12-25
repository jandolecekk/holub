import * as THREE from 'three';
import { noiseTexture } from '../../../src/city/noise.ts';
import { borderGlsl, cityLight, worldPosition } from './light.ts';
import { CELLS, DOTS, type Survey } from './survey.ts';

export interface Setts { a: THREE.Texture; n: THREE.Texture; id: THREE.Texture }
export type Shared = Record<'uArea' | 'uFade' | 'uRoom', { value: unknown }>;

export function cutTexture(survey: Survey) {
  const texture = new THREE.DataTexture(Uint16Array.from(survey.cut, (v) => THREE.DataUtils.toHalfFloat(v)), CELLS, CELLS, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}

/** A smooth sheet over the clean ground, one corner per metre, only where some ground is to be seen. */
function sheet({ area, ground, cut }: Survey) {
  const n = Math.round(area.side), position = new Float32Array((n + 1) ** 2 * 3), index: number[] = [], per = CELLS / n;
  for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) { const at = (r * (n + 1) + c) * 3, x = area.x0 + c, z = area.z0 + r; position[at] = x; position[at + 1] = ground(x, z); position[at + 2] = z; }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let any = false;
    for (let v = 0; v < per && !any; v++) for (let u = 0; u < per; u++) if (cut[((r * per + v) * CELLS + c * per + u) * 4 + 3]) { any = true; break; }
    if (!any) continue;
    const a = r * (n + 1) + c, b = a + n + 1;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3)); geometry.setIndex(index); geometry.computeVertexNormals();
  return geometry;
}

/**
 * Paving. The colour comes from the photographed ground freed of shadows and people; relief, joints and wear from scanned setts.
 * Every stone takes one colour, that of the photo under its middle, so the real patterns of the pavement are laid stone by stone.
 */
export function buildGround(survey: Survey, big: Setts, small: Setts, turn: number, shared: Shared, anisotropy: number): THREE.Mesh {
  const color = new THREE.DataTexture(survey.albedo, DOTS, DOTS, THREE.RGBAFormat);
  color.colorSpace = THREE.SRGBColorSpace; color.generateMipmaps = true; color.minFilter = THREE.LinearMipmapLinearFilter; color.magFilter = THREE.LinearFilter; color.anisotropy = anisotropy; color.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, {
      uColor: { value: color }, uNoise: { value: noiseTexture() }, uTurn: { value: new THREE.Vector2(Math.cos(turn), Math.sin(turn)) },
      uBigA: { value: big.a }, uBigN: { value: big.n }, uBigId: { value: big.id }, uSmallA: { value: small.a }, uSmallN: { value: small.n }, uSmallId: { value: small.id },
    });
    worldPosition(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorld; uniform sampler2D uRoom, uColor, uNoise, uBigA, uBigN, uBigId, uSmallA, uSmallN, uSmallId; uniform vec2 uTurn;
        ${borderGlsl}
        float groundRough = 0.8, groundSky = 1.0; vec3 groundTilt = vec3(0.0, 1.0, 0.0);`)
      .replace('#include <map_fragment>', `
        vec2 area = (vWorld.xz - uArea.xy) / uArea.z;
        vec4 cell = texture2D(uRoom, area);
        if (cell.a < 0.5 || farAway(vWorld)) discard;
        vec2 ex = uTurn, ez = vec2(-uTurn.y, uTurn.x), laid = vec2(dot(vWorld.xz, ex), dot(vWorld.xz, ez));
        vec2 stepX = dFdx(area), stepY = dFdy(area); float dots = max(length(dFdx(laid)), length(dFdy(laid)));
        const float BIG = 2.3, SMALL = 3.0;
        vec2 u1 = laid / BIG, u2 = laid / SMALL;
        vec4 a1 = texture2D(uBigA, u1), a2 = texture2D(uSmallA, u2);
        vec3 n1 = texture2D(uBigN, u1).xyz * 2.0 - 1.0, n2 = texture2D(uSmallN, u2).xyz * 2.0 - 1.0;
        vec3 i1 = textureLod(uBigId, u1, 0.0).xyz, i2 = textureLod(uSmallId, u2, 0.0).xyz;
        // The border between the two pavings runs along the joints of whole stones.
        vec2 o1 = (i1.xy * 255.0 - 127.5) * 0.5 / 1024.0 * BIG, o2 = (i2.xy * 255.0 - 127.5) * 0.5 / 1024.0 * SMALL;
        float whole1 = 1.0 - smoothstep(0.025, 0.07, dots), whole2 = 1.0 - smoothstep(0.012, 0.035, dots);
        vec2 at2 = vWorld.xz + (o2.x * ex + o2.y * ez) * whole2;
        float mosaic = smoothstep(0.35, 0.65, texture2D(uRoom, (at2 - uArea.xy) / uArea.z).b);
        vec2 at = mix(vWorld.xz + (o1.x * ex + o1.y * ez) * whole1, at2, mosaic);
        vec4 a = mix(a1, a2, mosaic); vec3 tilt = mix(n1, n2, mosaic); float dice = mix(i1.z, i2.z, mosaic), whole = mix(whole1, whole2, mosaic);
        vec4 photo = textureGrad(uColor, (at - uArea.xy) / uArea.z, stepX, stepY);
        groundSky = texture2D(uColor, area).a;
        vec4 broad = texture2D(uNoise, vWorld.xz * 0.021), patches = texture2D(uNoise, vWorld.xz * 0.11 + 0.37);
        // Worn stones are lighter and smoother, joints dark; a few damp places are left where water stands longest.
        float damp = smoothstep(0.56, 0.74, broad.b * 0.75 + patches.b * 0.25), joint = 1.0 - a.g;
        vec3 tone = photo.rgb * (a.r / 0.4) * mix(1.0, 0.84 + 0.32 * dice, whole) * (0.88 + 0.24 * patches.b);
        tone *= 1.0 - 0.55 * joint;
        diffuseColor.rgb = clamp(tone * mix(1.0, 0.62, damp * 0.8), 0.0, 0.8);
        groundRough = clamp(mix(0.5, 1.0, a.b) - 0.10 * dice * whole + 0.25 * joint, 0.35, 1.0);
        groundRough = mix(groundRough, 0.30, damp * 0.7 * (1.0 - joint));
        // What the relief loses with distance comes back as roughness.
        groundRough = mix(groundRough, max(groundRough, 0.62), smoothstep(0.01, 0.06, dots));
        groundTilt = normalize(vec3(tilt.x, max(tilt.z, 0.2), tilt.y) * vec3(1.0, 1.0, -1.0));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = groundRough;')
      .replace('#include <normal_fragment_maps>', `
        vec3 flatUp = inverseTransformDirection(normal, viewMatrix);
        vec3 relief = normalize(vec3(uTurn.x, 0.0, uTurn.y) * groundTilt.x + flatUp * groundTilt.y + vec3(-uTurn.y, 0.0, uTurn.x) * groundTilt.z);
        normal = normalize((viewMatrix * vec4(relief, 0.0)).xyz);`);
    cityLight(shader, 'groundSky');
  };
  material.customProgramCacheKey = () => 'hybrid-ground';
  const mesh = new THREE.Mesh(sheet(survey), material);
  mesh.receiveShadow = true;
  return mesh;
}
