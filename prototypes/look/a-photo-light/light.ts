import * as THREE from 'three';
import { SUN } from '../../../src/world/atmosphere.ts';

/** Printed by tools/bake_sky.py for sky.jpg. Light from the sky by direction, already divided by pi. */
const SH = [
  [1.2826, 0.8915, 0.8717], [0.5196, 0.4400, 0.4940], [-0.0256, -0.0227, -0.0251], [-0.4992, -0.2116, -0.0945], [-0.1432, -0.0764, -0.0436],
  [-0.0121, -0.0120, -0.0125], [-0.1628, -0.0643, -0.0209], [0.0257, 0.0233, 0.0253], [0.1505, 0.0689, 0.0394],
];
/** Colour just above the horizon, a cubic in "how much towards the sun". */
const HORIZON = [[0.9160, 0.5229, 0.3302], [-0.5269, -1.0621, -0.6636], [-4.0793, 0.8896, 0.9371], [6.5434, 0.5943, -0.2326]];

const f = (v: number) => v.toFixed(5), v3 = (c: number[]) => `vec3(${c.map(f).join(', ')})`;
const right = [-SUN.z, SUN.x].map((v) => v / Math.hypot(SUN.x, SUN.z)), ahead = [SUN.x, SUN.z].map((v) => v / Math.hypot(SUN.x, SUN.z));

export const skyLightGlsl = `
  vec3 skyLight(vec3 n) {
    vec3 c = ${v3(SH[0])} * 0.282095 + ${v3(SH[1])} * 0.488603 * n.y + ${v3(SH[2])} * 0.488603 * n.z + ${v3(SH[3])} * 0.488603 * n.x
      + 1.092548 * (${v3(SH[4])} * n.x * n.y + ${v3(SH[5])} * n.y * n.z + ${v3(SH[7])} * n.x * n.z)
      + ${v3(SH[6])} * 0.315392 * (3.0 * n.y * n.y - 1.0) + ${v3(SH[8])} * 0.546274 * (n.x * n.x - n.z * n.z);
    // The glow of the sunset is kept to a third, so shadows stay cool next to the golden light.
    float l = max(dot(c, vec3(0.25, 0.60, 0.15)), 0.02);
    return max(mix(l * vec3(0.97, 1.0, 1.07), c, 0.3), vec3(0.01)) * 0.75;
  }`;

const horizonGlsl = `
  const vec3 SUN = ${v3([SUN.x, SUN.y, SUN.z])};
  float towardsSun(vec3 d) { return clamp(dot(normalize(d.xz + 1e-5), normalize(SUN.xz)) * 0.5 + 0.5, 0.0, 1.0); }
  vec3 horizonColor(float s) { return max(${v3(HORIZON[0])} + s * (${v3(HORIZON[1])} + s * (${v3(HORIZON[2])} + s * ${v3(HORIZON[3])})), vec3(0.03)); }`;

/** The baked photo of a sky. `sky` is defined for directions above the horizon. */
export const skyGlsl = `
  uniform sampler2D uSky;
  vec3 skyColor(vec3 d, float lod) {
    float az = atan(dot(d.xz, vec2(${f(right[0])}, ${f(right[1])})), dot(d.xz, vec2(${f(ahead[0])}, ${f(ahead[1])})));
    vec3 e = min(textureLod(uSky, vec2(az * 0.15915494 + 0.5, 1.0 - asin(clamp(d.y, 0.0, 1.0)) * 0.63661977), lod).rgb, vec3(0.985));
    e *= e;
    return e / (1.0 - e);
  }`;

/** Bright values are squeezed before the samples of a pixel are averaged, so edges against the sky stay smooth. Passes undo it. */
export const packGlsl = 'vec3 pack(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }';
export const unpackGlsl = 'vec3 unpack(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.004); }';

/**
 * Same idea as the haze of the game, in the colours of the new sky and thinner close by.
 * Changes the shader text of three.js: every material has to be compiled again afterwards.
 */
export function installHaze() {
  const chunk = THREE.ShaderChunk as Record<string, string>;
  chunk.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vHaze;\n ${horizonGlsl}\n ${packGlsl}\n#endif`;
  chunk.opaque_fragment = `${chunk.opaque_fragment.split('#ifdef USE_FOG')[0]}
  #ifdef USE_FOG
    float hazeLength = length(vHaze);
    vec3 hazeDir = vHaze / max(hazeLength, 1e-3);
    float hazeRise = vHaze.y / 70.0;
    float hazeLow = exp(-max(cameraPosition.y, 0.0) / 70.0) * (abs(hazeRise) < 0.01 ? 1.0 : (1.0 - exp(-clamp(hazeRise, -8.0, 40.0))) / hazeRise);
    float haze = 1.0 - exp(-hazeLength * (0.00011 + 0.00024 * hazeLow));
    haze = max(haze, smoothstep(1700.0, 2900.0, hazeLength));
    vec3 hazeColor = horizonColor(towardsSun(hazeDir)) * mix(vec3(0.66, 0.68, 0.74), vec3(1.0), smoothstep(700.0, 2600.0, hazeLength));
    hazeColor += vec3(1.0, 0.50, 0.18) * pow(max(dot(hazeDir, SUN), 0.0), 14.0) * 0.45;
    gl_FragColor.rgb = pack(mix(max(gl_FragColor.rgb, 0.0), hazeColor, haze));
  #endif`;
}

/** Sky dome from the picture. `uPack` is off while it lights the environment map. */
export function createSky(texture: THREE.Texture) {
  const uniforms = { uSky: { value: texture }, uPack: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 vDir; uniform float uPack;
      ${horizonGlsl} ${skyGlsl} ${packGlsl}
      void main() {
        vec3 d = normalize(vDir);
        vec3 low = horizonColor(towardsSun(d)), c = mix(low, skyColor(d, 0.0), smoothstep(0.0, 0.06, d.y));
        float near = max(dot(d, SUN), 0.0);
        c += vec3(1.0, 0.50, 0.18) * (pow(near, 14.0) * 0.45 + pow(near, 220.0) * 1.5) + vec3(40.0, 26.0, 13.0) * smoothstep(0.99996, 0.999985, near);
        if (d.y < 0.0) c = mix(c, low * vec3(0.30, 0.28, 0.26), smoothstep(0.0, -0.08, d.y));
        gl_FragColor = vec4(uPack > 0.5 ? pack(c) : min(c, vec3(60.0)), 0.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 32), material);
  mesh.frustumCulled = false; mesh.renderOrder = 10;
  return { mesh, uniforms };
}
