import * as THREE from 'three';

/** Midsummer sunset over Prague Castle: compass bearing and height above the horizon. */
const BEARING = THREE.MathUtils.degToRad(288), ELEVATION = THREE.MathUtils.degToRad(9);

/** Unit vector towards the sun. */
export const SUN = new THREE.Vector3(
  Math.sin(BEARING) * Math.cos(ELEVATION), Math.sin(ELEVATION), -Math.cos(BEARING) * Math.cos(ELEVATION),
);

const n = (v: number) => v.toFixed(6);

/** The colour of the horizon in a direction. Sky and haze share it, so the land melts into the sky. */
export const horizonGlsl = `
  const vec3 SUN = vec3(${n(SUN.x)}, ${n(SUN.y)}, ${n(SUN.z)});
  // Exactly opposite the sun rounding can go below zero, and pow() of that is not a number: black dots in the sky.
  float towardsSun(vec3 d) { return clamp(dot(normalize(d.xz + 1e-5), normalize(SUN.xz)) * 0.5 + 0.5, 0.0, 1.0); }
  vec3 horizonColor(float side) { return mix(vec3(0.46, 0.27, 0.34), vec3(1.25, 0.46, 0.13), side * side); }`;

/**
 * Haze for everything in the scene, in place of the plain fog of three.js: it lies low over the streets and river,
 * glows towards the sun, and is complete before the land ends.
 */
const hazeGlsl = `
  #ifdef USE_FOG
    float hazeLength = length(vHaze);
    vec3 hazeDir = vHaze / max(hazeLength, 1e-3);
    float hazeRise = vHaze.y / 70.0;
    float hazeLow = exp(-max(cameraPosition.y, 0.0) / 70.0) * (abs(hazeRise) < 0.01 ? 1.0 : (1.0 - exp(-clamp(hazeRise, -8.0, 40.0))) / hazeRise);
    float haze = 1.0 - exp(-hazeLength * (0.00020 + 0.00042 * hazeLow));
    haze = max(haze, smoothstep(1700.0, 2900.0, hazeLength));
    float hazeSide = towardsSun(hazeDir), hazeSun = max(dot(hazeDir, SUN), 0.0);
    vec3 hazeColor = horizonColor(hazeSide) * mix(vec3(0.72, 0.74, 0.86), vec3(1.0), smoothstep(700.0, 2600.0, hazeLength));
    hazeColor += vec3(1.0, 0.42, 0.12) * pow(hazeSun, 14.0) * 0.45;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, haze);
  #endif`;

/** Film look: warm highlights, cool shadows, a little more contrast and colour. Costs nothing extra, it is part of tone mapping. */
const gradeGlsl = `vec3 CustomToneMapping(vec3 color) {
    color = ACESFilmicToneMapping(color);
    float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(vec3(light), color, 1.14);
    color *= mix(vec3(0.94, 0.97, 1.05), vec3(1.04, 1.0, 0.93), smoothstep(0.0, 0.45, light));
    color = mix(color, color * color * (3.0 - 2.0 * color), 0.35);
    return clamp(color, 0.0, 1.0);
  }`;

let installed = false;

/** Has to run before the first frame, while the shaders are still text. */
export function installAtmosphere() {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as Record<string, string>;
  chunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vHaze;\n#endif';
  chunk.fog_vertex = '#ifdef USE_FOG\n vHaze = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif';
  chunk.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vHaze;\n ${horizonGlsl}\n#endif`;
  chunk.fog_fragment = '';
  // Before tone mapping, so haze and sky go through the same curve.
  chunk.opaque_fragment += hazeGlsl;
  chunk.tonemapping_pars_fragment = chunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', gradeGlsl);
  if (!chunk.tonemapping_pars_fragment.includes(gradeGlsl)) console.warn('Colour grading was not applied: three.js changed its tone mapping code');
}
