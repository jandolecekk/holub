import type * as THREE from 'three';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/**
 * Lights a standard material the way photo-material.ts lights the photographed city, so new and photographed parts match.
 * `seen` is a GLSL expression for how much sky reaches the spot, 0 to 1. The material has to declare `vWorld` itself.
 */
export function cityLight(shader: Shader, seen: string) {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_fragment_end>', `
      float skySeen = ${seen};
      irradiance *= skySeen; radiance *= skySeen * skySeen;
      #include <lights_fragment_end>
      vec3 facing = inverseTransformDirection(normal, viewMatrix);
      vec3 skyLight = mix(vec3(0.40, 0.36, 0.44), vec3(0.95, 0.60, 0.40), towardsSun(facing + vec3(0.0, 0.0001, 0.0)) * (1.0 - abs(facing.y)));
      skyLight = mix(skyLight, vec3(0.40, 0.46, 0.68), max(facing.y, 0.0) * 0.8) * (0.62 + 0.38 * facing.y);
      reflectedLight.indirectDiffuse += skyLight * 0.45 * skySeen * diffuseColor.rgb;`);
}

export function worldPosition(shader: Shader, more = '', set = '') {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vWorld; ${more}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; ${set}`);
}

/** Which dots belong to the photo and which to the new ground where one passes into the other. Both sides ask the same question. */
export const borderGlsl = `
  uniform vec3 uArea; uniform vec2 uFade;
  bool farAway(vec3 at) {
    vec2 w = (at.xz - uArea.xy) / uArea.z; float edge = min(min(w.x, 1.0 - w.x), min(w.y, 1.0 - w.y)) * uArea.z;
    float share = max(smoothstep(uFade.x, uFade.y, distance(at.xz, cameraPosition.xz)), 1.0 - smoothstep(0.5, 6.0, edge));
    return share > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.998 + 0.001;
  }`;
