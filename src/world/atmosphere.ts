import * as THREE from 'three';

/** Midsummer sunset over Prague Castle: compass bearing and height above the horizon. */
const BEARING = THREE.MathUtils.degToRad(288), ELEVATION = THREE.MathUtils.degToRad(9);

/** Unit vector towards the sun. */
export const SUN = new THREE.Vector3(
  Math.sin(BEARING) * Math.cos(ELEVATION), Math.sin(ELEVATION), -Math.cos(BEARING) * Math.cos(ELEVATION),
);

/** Light from the sky in sky.jpg by direction (spherical harmonics, already divided by pi). Measured by bake_sky.py of the look prototype. */
const SKY = [
  [1.2826, 0.8915, 0.8717], [0.5196, 0.4400, 0.4940], [-0.0256, -0.0227, -0.0251], [-0.4992, -0.2116, -0.0945], [-0.1432, -0.0764, -0.0436],
  [-0.0121, -0.0120, -0.0125], [-0.1628, -0.0643, -0.0209], [0.0257, 0.0233, 0.0253], [0.1505, 0.0689, 0.0394],
];
/** Colour just above the horizon, a cubic in "how much towards the sun". From the same picture. */
const HORIZON = [[0.9160, 0.5229, 0.3302], [-0.5269, -1.0621, -0.6636], [-4.0793, 0.8896, 0.9371], [6.5434, 0.5943, -0.2326]];
/** Direction of the sun when the city was photographed: bearing about 125 degrees (measured on shadows), height 40 (estimate). */
const NOON = [Math.sin(2.1817) * Math.cos(0.698), Math.sin(0.698), -Math.cos(2.1817) * Math.cos(0.698)];

/** Light in the darkest and narrowest street, before its walls and paving are painted. */
const STREET = [0.340, 0.272, 0.204];

const n = (v: number) => v.toFixed(6), v3 = (c: number[]) => `vec3(${c.map(n).join(', ')})`;

/** Sky and haze share the colour of the horizon, so the land melts into the sky. */
export const horizonGlsl = `
  const vec3 SUN = ${v3(SUN.toArray())};
  // Exactly opposite the sun rounding can go below zero; without the clamp that made black dots in the sky.
  float towardsSun(vec3 d) { return clamp(dot(normalize(d.xz + 1e-5), normalize(SUN.xz)) * 0.5 + 0.5, 0.0, 1.0); }
  vec3 horizonColor(float s) { return max(${v3(HORIZON[0])} + s * (${v3(HORIZON[1])} + s * (${v3(HORIZON[2])} + s * ${v3(HORIZON[3])})), vec3(0.03)); }`;

/** What every lit material can use. `uShade` is made by shade-map.ts. */
const lightGlsl = `
  #define LIT_BY_SKY
  uniform highp sampler2D uShade; uniform vec4 uShadeArea; uniform float uFarShade;
  const vec3 STREET = ${v3(STREET)};
  /** Colour and strength of the open sky seen by a surface facing this way (world space). */
  vec3 skyLight(vec3 d) {
    vec3 c = ${v3(SKY[0])} * 0.282095 + ${v3(SKY[1])} * 0.488603 * d.y + ${v3(SKY[2])} * 0.488603 * d.z + ${v3(SKY[3])} * 0.488603 * d.x
      + 1.092548 * (${v3(SKY[4])} * d.x * d.y + ${v3(SKY[5])} * d.y * d.z + ${v3(SKY[7])} * d.x * d.z)
      + ${v3(SKY[6])} * 0.315392 * (3.0 * d.y * d.y - 1.0) + ${v3(SKY[8])} * 0.546274 * (d.x * d.x - d.z * d.z);
    // The glow of the sunset is kept to a third, so shadows stay cool next to the golden light.
    float l = max(dot(c, vec3(0.25, 0.60, 0.15)), 0.02);
    return max(mix(l * vec3(0.97, 1.0, 1.07), c, 0.3), vec3(0.01)) * 0.75;
  }
  /** Red: up to which height the city keeps this spot in shadow. Green, blue: open sky from 1.5 and 8 m above the ground. Alpha: narrow street, see shade-map.ts. */
  vec4 shadeAt(vec3 p) {
    vec2 uv = (p.xz - uShadeArea.xy) * uShadeArea.zw;
    return abs(uv.x - 0.5) < 0.499 && abs(uv.y - 0.5) < 0.499 ? textureLod(uShade, uv, 0.0) : vec4(-1000.0, 0.85, 0.95, 0.0);
  }
  /**
   * The evening light of the whole town, without the sun: multiply it by the reflectance of the surface.
   * world: place in metres. facing: normal in world space, length 1. open: how much of the sky reaches the spot, 0 to 1,
   * or below 0 to read it from the map of the town, which is what every other surface does. Only then narrow streets get
   * the light their walls hand down.
   */
  vec3 eveningLight(vec3 world, vec3 facing, float open) {
    vec3 street = vec3(0.0);
    if (open < 0.0) {
      vec4 s = shadeAt(world + facing * vec3(3.0, 0.0, 3.0)); open = mix(s.g, s.b, 0.35);
      // Narrow streets: light their walls hand down, warm from where the sun still is. Without it pigeon and people drown in the dark.
      // Only the lower floors, and only close by, so the town seen from outside or above stays as it is.
      if (s.a > 0.0) street = STREET * s.a * smoothstep(3.0, 10.0, s.r - world.y) * smoothstep(70.0, 30.0, distance(world, cameraPosition)) * (0.8 - 0.2 * dot(facing, SUN));
    }
    return skyLight(facing) * open + vec3(0.150, 0.125, 0.105) * (1.0 - open) + vec3(0.085, 0.074, 0.062) * (0.5 - 0.5 * facing.y) + street;
  }
  /** What glass and metal mirror in a direction: the evening sky without its clouds, and the street where houses stand in the way. */
  vec3 eveningMirror(vec3 way, float open) {
    vec3 sky = mix(horizonColor(towardsSun(way)), skyLight(normalize(way)) * 1.15, smoothstep(0.0, 0.35, way.y));
    float edge = 0.45 * (1.0 - open);
    return mix(vec3(0.090, 0.075, 0.065), sky, smoothstep(edge - 0.08, edge + 0.12, way.y));
  }
  /** Sunlight far away, where the shadow map does not reach: 0 in shadow, 1 in the sun. */
  float farSun(vec3 p) {
    float away = smoothstep(uFarShade * 0.8, uFarShade, distance(p, cameraPosition));
    return away <= 0.0 ? 1.0 : mix(1.0, smoothstep(-1.2, 1.2, p.y - shadeAt(p).r - 0.6), away);
  }
  /** Surface colour from a daylight photo: divides by the light of that noon on a surface facing this way. */
  vec3 plainPhoto(vec3 photo, vec3 facing) {
    float bright = max(dot(photo, vec3(0.25, 0.60, 0.15)), 0.002), sunny = max(dot(facing, ${v3(NOON)}) + 0.05, 0.0);
    float plain = 0.25 * bright / (0.042 + 0.165 * sunny); plain /= 1.0 + 0.75 * plain;
    // The old shade was bluish; that goes the same way.
    return min(mix(vec3(1.0), photo / bright, 0.92) * mix(vec3(1.20, 0.98, 0.84), vec3(1.02, 1.0, 0.95), smoothstep(0.05, 0.35, sunny)) * plain, vec3(0.78));
  }`;

/**
 * Haze for everything in the scene, in place of the plain fog of three.js: it lies low over the streets and river,
 * glows towards the sun, and is complete before the land ends. Alpha then says how much of the light did not come
 * from the sky, so the finish can put contact shadows on sky light only.
 */
const hazeGlsl = `
  #ifdef USE_FOG
    float hazeLength = length(vHaze);
    vec3 hazeDir = vHaze / max(hazeLength, 1e-3);
    float hazeRise = vHaze.y / 70.0;
    float hazeLow = exp(-max(cameraPosition.y, 0.0) / 70.0) * (abs(hazeRise) < 0.01 ? 1.0 : (1.0 - exp(-clamp(hazeRise, -8.0, 40.0))) / hazeRise);
    // Nothing in the first metres: there it only made dark places glow, like the vaults of the bridge.
    float haze = 1.0 - exp(-max(hazeLength - 60.0, 0.0) * (0.00011 + 0.00024 * hazeLow));
    haze = max(haze, smoothstep(1700.0, 2900.0, hazeLength));
    vec3 hazeColor = horizonColor(towardsSun(hazeDir)) * mix(vec3(0.66, 0.68, 0.74), vec3(1.0), smoothstep(700.0, 2600.0, hazeLength));
    hazeColor += vec3(1.0, 0.50, 0.18) * pow(max(dot(hazeDir, SUN), 0.0), 14.0) * 0.45;
    gl_FragColor.rgb = mix(max(gl_FragColor.rgb, 0.0), hazeColor, haze);
    #if defined(LIT_BY_SKY) && defined(OPAQUE)
      gl_FragColor.a = 1.0 - (1.0 - haze) * clamp(dot(reflectedLight.indirectDiffuse, vec3(1.0)) / max(dot(outgoingLight, vec3(1.0)), 1e-4), 0.0, 1.0);
    #endif
  #endif`;

/** AgX film curve as in three.js (MIT), with more contrast and colour at its end, and a fixed exposure for the evening. */
const filmGlsl = `vec3 CustomToneMapping(vec3 color) {
    const mat3 toRec2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
    const mat3 fromRec2020 = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
    const mat3 inset = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
    const mat3 outset = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
    color = inset * (toRec2020 * max(color, 0.0) * EXPOSURE);
    color = clamp((log2(max(color, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
    vec3 x2 = color * color, x4 = x2 * x2;
    color = 15.5 * x4 * x2 - 40.14 * x4 * color + 31.96 * x4 - 6.868 * x2 * color + 0.4298 * x2 + 0.1191 * color - 0.00232;
    color = pow(max(color, 0.0), vec3(1.35));
    float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = l + 1.3 * (color - l);
    return clamp(fromRec2020 * pow(max(outset * color, 0.0), vec3(2.2)), 0.0, 1.0);
  }`;
const EXPOSURE = 1.65;

/** Uniforms every lit material shares. Filled by the shade map. */
export const shade = { uShade: { value: null as THREE.Texture | null }, uShadeArea: { value: new THREE.Vector4(0, 0, 1, 1) }, uFarShade: { value: 150 } };

let installed = false;

/** Has to run before the first frame, while the shaders are still text. */
export function installAtmosphere() {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as Record<string, string>;
  const swap = (name: string, from: string, to: string) => {
    if (!chunk[name].includes(from)) console.warn(`Evening light: three.js changed ${name}`);
    chunk[name] = chunk[name].replace(from, () => to);
  };
  chunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vHaze;\n#endif';
  chunk.fog_vertex = '#ifdef USE_FOG\n vHaze = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif';
  chunk.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vHaze;\n ${horizonGlsl}\n#endif`;
  chunk.fog_fragment = '';
  // Before tone mapping, so haze and sky go through the same curve.
  chunk.opaque_fragment += hazeGlsl;
  chunk.lights_pars_begin += `\n${lightGlsl}`;
  swap('lights_fragment_begin', 'vDirectionalShadowCoord[ i ] ) : 1.0;', 'vDirectionalShadowCoord[ i ] ) : 1.0;\n#ifdef USE_FOG\n directLight.color *= farSun(cameraPosition + vHaze);\n#endif');
  // Sky light from the formula instead of the environment picture: cheaper, and it knows narrow streets.
  // A material that calls eveningLight() itself defines EVENING_BY_HAND, or it would get the light twice.
  swap('lights_fragment_maps', 'irradiance += getIBLIrradiance( geometryNormal );', `#if defined(EVENING_BY_HAND)
  #elif defined(USE_FOG)
    irradiance += eveningLight(cameraPosition + vHaze, normalize((vec4(geometryNormal, 0.0) * viewMatrix).xyz), -1.0) * PI;
  #else
    irradiance += getIBLIrradiance( geometryNormal );
  #endif`);
  swap('tonemapping_pars_fragment', 'vec3 CustomToneMapping( vec3 color ) { return color; }', `const float EXPOSURE = ${EXPOSURE.toFixed(3)};\n${filmGlsl}`);
  for (const type of ['lambert', 'phong', 'standard', 'physical', 'toon']) Object.assign(THREE.ShaderLib[type]?.uniforms ?? {}, shade);
}
