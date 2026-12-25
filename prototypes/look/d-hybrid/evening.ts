import * as THREE from 'three';
import { skyGlsl, skyLightGlsl } from '../a-photo-light/light.ts';

export type Uniforms = Record<string, THREE.IUniform>;

/** Technique A keeps its maps to itself, but its materials hand them to every shader: ask one with an empty shader. */
export function eveningUniforms(tile: THREE.Material, renderer: THREE.WebGLRenderer): Uniforms {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.lambert, asked = { uniforms: {} as Uniforms, vertexShader, fragmentShader };
  tile.onBeforeCompile(asked as unknown as THREE.WebGLProgramParametersWithUniforms, renderer);
  const found: Uniforms = {};
  for (const name of ['uSky', 'uSeen', 'uWide', 'uFloor', 'uNear']) { if (!asked.uniforms[name]) throw new Error(`technique A has no ${name} any more`); found[name] = asked.uniforms[name]; }
  return found;
}

/** The light of technique A for a standard material: its sun with both shadow maps, its sky, openness and mirrored sky. */
const lightGlsl = (seen: string, sun: string, mirror: string) => `
  float eShade = 1.0;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow veil = directionalLightShadows[0];
    eShade = getShadow(directionalShadowMap[0], veil.shadowMapSize, veil.shadowIntensity, veil.shadowBias, veil.shadowRadius, vDirectionalShadowCoord[0]);
    #if NUM_DIR_LIGHT_SHADOWS > 1
      veil = directionalLightShadows[1];
      eShade = min(eShade, getShadow(directionalShadowMap[1], veil.shadowMapSize, veil.shadowIntensity, veil.shadowBias, veil.shadowRadius, vDirectionalShadowCoord[1]));
    #endif
  #endif
  vec3 eN = inverseTransformDirection(normal, viewMatrix), eEye = normalize(cameraPosition - vWorld), eLamp = vec3(0.0);
  vec2 eUv = (vWorld.xz - uNear.xy) / uNear.z + 0.5;
  float eHigh = max(abs(eUv.x - 0.5), abs(eUv.y - 0.5)) < 0.495 ? max(vWorld.y - textureLod(uFloor, eUv, 0.0).r, 0.0) : 8.0, eOpen = eveningOpen(vWorld, eN, eHigh), eSeen = ${seen};
  #if NUM_DIR_LIGHTS > 0
    eLamp = directionalLights[0].color * saturate(dot(normal, directionalLights[0].direction)) * eShade * RECIPROCAL_PI * ${sun};
  #endif
  vec3 eSoft = (skyLight(eN) * eOpen + vec3(0.150, 0.125, 0.105) * (1.0 - eOpen) + vec3(0.085, 0.074, 0.062) * (0.5 - 0.5 * eN.y)) * eSeen;
  reflectedLight.directDiffuse = eLamp * diffuseColor.rgb;
  reflectedLight.indirectDiffuse = eSoft * diffuseColor.rgb;
  // Smooth stone mirrors the evening sky, most of all when seen flat.
  vec3 eWay = reflect(-eEye, eN); eWay.y = abs(eWay.y);
  float eFlat = pow(1.0 - saturate(dot(eEye, eN)), 5.0), eGloss = 1.0 - roughnessFactor;
  float eMirror = (0.04 * eGloss + 0.75 * eGloss * eGloss * eFlat) * eSeen * ${mirror};
  vec3 eSky = mix(vec3(0.09, 0.075, 0.065), min(skyColor(eWay, 2.0 + 5.0 * roughnessFactor), vec3(1.6)), smoothstep(0.02, 0.45, eWay.y + eHigh * 0.012) * eOpen);
  totalEmissiveRadiance += eSky * eMirror;
  float eShare = dot(eSoft, vec3(0.25, 0.60, 0.15)) / max(dot(eSoft + eLamp, vec3(0.25, 0.60, 0.15)), 1e-4);
`;

/** `gain` brightens colours made for the light of the game. The rest is GLSL: how much sky and sun reach a dot, how much it mirrors. */
export interface Evening { gain: number | string; seen: string; sun?: string; mirror?: string; /** GLSL that may still change diffuseColor. */ last?: string }

/** Puts a finished standard material under the light of technique A. Has to come after everything else that patches the shader. */
export function eveningLight(material: THREE.Material, shared: Uniforms, { gain, seen, sun = '1.0', mirror = '1.0', last = '' }: Evening) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared);
    const text = shader.fragmentShader, from = text.indexOf('#include <lights_physical_fragment>'), to = text.indexOf('#include <aomap_fragment>');
    if (from < 0 || to < from || !text.includes('#include <opaque_fragment>')) throw new Error('hybrid: this material cannot take the evening light');
    shader.fragmentShader = `${text.slice(0, from)}
      diffuseColor.rgb = min(diffuseColor.rgb * ${typeof gain === 'number' ? gain.toFixed(3) : gain}, vec3(0.78));
      ${last}
      ${lightGlsl(seen, sun, mirror)}
      ${text.slice(to)}`
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      #ifdef USE_FOG
        gl_FragColor.a = clamp(eShare * (1.0 - haze), 0.0, 1.0);
      #endif`)
      .replace('void main() {', `
      uniform sampler2D uSeen, uFloor; uniform vec3 uWide, uNear;
      ${skyGlsl} ${skyLightGlsl}
      float eveningOpen(vec3 p, vec3 n, float high) {
        vec2 uv = (p.xz + n.xz * 3.0 - uWide.xy) / uWide.z + 0.5;
        if (abs(uv.x - 0.5) > 0.499 || abs(uv.y - 0.5) > 0.499) return 0.8;
        vec3 s = textureLod(uSeen, uv, 0.0).rgb;
        return high < 8.0 ? mix(s.r, s.g, clamp((high - 1.5) / 6.5, 0.0, 1.0)) : high < 20.0 ? mix(s.g, s.b, (high - 8.0) / 12.0) : mix(s.b, 1.0, min((high - 20.0) / 25.0, 1.0));
      }
      void main() {`);
  };
  material.customProgramCacheKey = () => `${key}-evening`;
  // Alpha carries the share of sky light for the passes, so it must not thin out edges.
  material.alphaToCoverage = false; material.needsUpdate = true;
}
