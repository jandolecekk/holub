import * as THREE from 'three';
import type { Area } from './maps.ts';
import { skyGlsl, skyLightGlsl } from './light.ts';

export interface Options { ao: boolean; detail: boolean; clean: boolean; flat: boolean; glass: boolean; photo: boolean; warm: number }
/** `solid`: nothing of this tile is ever cut away. Without `discard` the graphics card can skip hidden pixels. */
export interface TileOptions extends Options { solid: boolean }
export interface Shared {
  uSky: THREE.IUniform; uDetail: THREE.IUniform; uFloor: THREE.IUniform; uSeen: THREE.IUniform; uWalls: THREE.IUniform; uClean: THREE.IUniform;
  uNear: { value: THREE.Vector3 }; uWide: { value: THREE.Vector3 }; uBake: { value: number }; uView: { value: number };
}
export const areaVector = (a: Area) => new THREE.Vector3(a.x, a.z, a.size);
export const VIEWS = ['', 'albedo', 'normal', 'kind', 'shadow', 'open', 'ao'];

/** Direction of the sun when the city was photographed, measured with tools/measure_light.*: bearing about 125 degrees; its height (40) is an estimate. */
const OLD = [Math.sin(2.1817) * Math.cos(0.698), Math.sin(0.698), -Math.cos(2.1817) * Math.cos(0.698)].map((v) => v.toFixed(5)).join(', ');

const functions = `
  /** As in the game: calms the photo far away, sharpens it up close. Black is the gap between pieces of photo. */
  vec3 photoAt(vec2 uv) {
    vec2 a = dFdx(uv), b = dFdy(uv), dots = vec2(textureSize(map, 0));
    float close = 1.0 - smoothstep(0.35, 1.0, max(length(a * dots), length(b * dots)));
    vec2 u = mix(a * 0.375, vec2(1.0 / dots.x, 0.0), close), v = mix(b * 0.375, vec2(0.0, 1.0 / dots.y), close);
    vec3 middle = texture2D(map, uv).rgb, sum = vec3(0.0); float weight = 1e-4;
    for (int i = 0; i < 4; i++) {
      vec2 o = i == 0 ? u + v * 0.4 : i == 1 ? v - u * 0.4 : i == 2 ? -u - v * 0.4 : u * 0.4 - v;
      vec3 c = texture2D(map, uv + o).rgb; float w = smoothstep(0.0004, 0.002, c.r + c.g + c.b);
      sum += c * w; weight += w;
    }
    sum /= weight;
    if (middle.r + middle.g + middle.b < 0.0015) return sum;
    return mix(mix(sum, middle, 0.3), max(middle + (middle - sum) * 0.7, middle * 0.4), close);
  }
  float lumaOf(vec3 c) { return dot(c, vec3(0.25, 0.60, 0.15)); }
  /** Brightness of the photo about a third of a metre around. */
  float around(vec2 uv) {
    vec2 r = 11.0 / vec2(textureSize(map, 0)); float sum = 0.0, weight = 1e-4;
    for (int i = 0; i < 4; i++) { float l = lumaOf(texture2D(map, uv + r * vec2(i < 2 ? 1.0 : -1.0, i == 0 || i == 3 ? 1.0 : -1.0)).rgb), w = step(0.0005, l); sum += l * w; weight += w; }
    return sum / weight;
  }
  /** One layer of surface detail on a plane given by two directions; xy = slope, z = brightness, 1 = unchanged. */
  vec3 detailAt(vec3 along, vec3 up, float metres, float layer) {
    vec3 p = vWorld - vec3(floor(vWorld.x / 64.0) * 64.0, 0.0, floor(vWorld.z / 64.0) * 64.0), a = dFdx(vWorld), b = dFdy(vWorld);
    vec3 s = textureGrad(uDetail, vec3(vec2(dot(p, along), -dot(p, up)) / metres, layer), vec2(dot(a, along), -dot(a, up)) / metres, vec2(dot(b, along), -dot(b, up)) / metres).rgb;
    return vec3(s.xy * 2.0 - 1.0, s.z * 2.0);
  }
  /** Part of the sky that is not hidden by houses. */
  float openAt(vec3 p, vec3 n, float high) {
    vec2 uv = (p.xz + n.xz * 3.0 - uWide.xy) / uWide.z + 0.5;
    if (abs(uv.x - 0.5) > 0.499 || abs(uv.y - 0.5) > 0.499) return 0.8;
    vec3 s = textureLod(uSeen, uv, 0.0).rgb;
    return high < 8.0 ? mix(s.r, s.g, clamp((high - 1.5) / 6.5, 0.0, 1.0)) : high < 20.0 ? mix(s.g, s.b, (high - 8.0) / 12.0) : mix(s.b, 1.0, min((high - 20.0) / 25.0, 1.0));
  }`;

const surface = `
  #ifndef SOLID
  // Where a finer tile is already here, this one makes room for it.
  vec2 spot = vec2(vWorld.x * uGrid.x - vWorld.z * uGrid.y, -vWorld.z * uGrid.x - vWorld.x * uGrid.y) - uGrid.zw - uSquare.xy;
  ivec2 cell = clamp(ivec2(floor(spot / uSquare.z * 16.0)), ivec2(0), ivec2(15));
  int bit = cell.y * 16 + cell.x, word = bit >> 5;
  if (((word < 4 ? uMaskA[word] : uMaskB[word - 4]) >> uint(bit & 31) & 1u) == 0u) discard;
  #endif
  float high = 1000.0;
  vec2 cityUv = vec2(vWorld.x / uSize.x + 0.5, vWorld.z / uSize.y + 0.5);
  if (abs(cityUv.x - 0.5) < 0.5 && abs(cityUv.y - 0.5) < 0.5) {
    high = vWorld.y - texture2D(uTerrain, cityUv).r;
    #ifndef SOLID
      if (texture2D(uOpen, cityUv).r > 0.5 && high < 30.0) discard;
      if (vWorld.y < texture2D(uArches, cityUv).r) discard;
    #endif
  } else river = smoothstep(0.4, 0.6, texture2D(uFarWater, vec2(vWorld.x / uFarSize.x + 0.5, 0.5 - vWorld.z / uFarSize.y)).r);
  vec3 photo = photoAt(vMapUv);
  float bright = max(lumaOf(photo), 0.002);
  #ifndef SOLID
    if (bright < 0.02 && high < 2.6 && texture2D(uWater, vec2(cityUv.x, 1.0 - cityUv.y)).r > 0.5) discard;
  #endif

  float pixel = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
  meshN = normalize(vUp) * (gl_FrontFacing ? 1.0 : -1.0);
  facing = meshN;
  vec2 nearUv = (vWorld.xz - uNear.xy) / uNear.z + 0.5;
  bool nearby = max(abs(nearUv.x - 0.5), abs(nearUv.y - 0.5)) < 0.495;
  if (nearby) high = vWorld.y - texture2D(uFloor, nearUv).r;

  // Flat light on wavy walls: take the direction of the clean wall next to this spot.
  vec2 wall = normalize(meshN.xz + 1e-5); float onWall = 0.0;
  #ifdef FLAT_WALLS
    ivec2 square = ivec2(floor(vWorld.xz - uWide.xy + uWide.z * 0.5));
    if (abs(meshN.y) < 0.8 && min(square.x, square.y) >= 0 && max(square.x, square.y) < int(uWide.z)) {
      vec4 two = (texelFetch(uWalls, square, 0) * 255.0 - 127.0) / 127.0;
      float a = dot(wall, two.xy), b = dot(wall, two.zw), best = max(abs(a), abs(b)), trust = texture2D(uSeen, (vWorld.xz - uWide.xy) / uWide.z + 0.5).a;
      if (best > 0.5) { wall = normalize(abs(a) >= abs(b) ? two.xy * sign(a) : two.zw * sign(b)); onWall = smoothstep(0.1, 0.6, trust) * smoothstep(0.5, 0.75, best) * (1.0 - smoothstep(0.55, 0.8, abs(meshN.y))); }
      facing = normalize(mix(meshN, vec3(wall.x, 0.0, wall.y), onWall * 0.88));
    }
  #endif
  if (onWall < 0.3) { float turn = floor(atan(wall.y, wall.x) * 5.0929582 + 0.5) / 5.0929582; wall = vec2(cos(turn), sin(turn)); }

  float level = smoothstep(0.70, 0.90, meshN.y), paved = level * (1.0 - smoothstep(0.30, 0.55, abs(high))) * (1.0 - river);
  facing = normalize(mix(facing, vec3(0.0, 1.0, 0.0), paved * 0.85));

  #ifdef PHOTO_LIGHT
    vec3 albedo = photo;
  #else
    // How bright the old midday light was on a surface facing this way. Dividing by it leaves the photo's own contrast alone.
    // The colour of the old shade (bluish) goes the same way.
    float sunny = max(dot(facing, vec3(${OLD})) + 0.05, 0.0), before = 0.042 + 0.165 * sunny;
    float plain = 0.25 * bright / before; plain /= 1.0 + 0.75 * plain;
    vec3 albedo = mix(vec3(1.0), photo / bright, 0.92) * mix(vec3(1.20, 0.98, 0.84), vec3(1.02, 1.0, 0.95), smoothstep(0.05, 0.35, sunny)) * plain;
    #ifdef CLEAN_GROUND
      if (nearby && paved > 0.0) {
        vec4 swept = texture2D(uClean, vec2(nearUv.x, 1.0 - nearUv.y));
        // Broad colour from the swept picture, grain from the photo; people and their shadows stand out too much to be grain.
        float grain = clamp(bright / around(vMapUv), 0.3, 3.0), odd = smoothstep(0.35, 0.75, abs(log(grain)));
        albedo = mix(albedo, swept.rgb * mix(grain, 1.0, max(odd, 0.25)), paved * smoothstep(0.2, 0.7, swept.a));
      }
    #endif
    albedo = min(albedo, vec3(0.78));
  #endif

  float green = smoothstep(1.04, 1.22, photo.g / (max(photo.r, photo.b) + 0.001)), roof = 0.0, stone = 0.0;
  slope = vec3(0.0);
  #ifdef DETAIL
    if (pixel < 0.12 && river < 0.5 && green < 0.9) {
      float keep = 1.0 - green; vec3 along, up, d;
      if (paved > 0.4) {
        along = vec3(1.0, 0.0, 0.0); up = vec3(0.0, 0.0, -1.0);
        d = detailAt(along, up, 2.5, 0.0);
        keep *= smoothstep(0.4, 0.7, paved);
        // Far away the setts blend together: more contrast there keeps them readable. A second, very wide layer adds dirt.
        d.z = max(1.0 + (d.z - 1.0) * (1.0 + 1.3 * smoothstep(0.008, 0.05, pixel)), 0.2);
        d.z *= 1.0 + (detailAt(along, up, 13.0, 1.0).z - 1.0) * 1.1;
        albedo *= mix(1.0, d.z, 0.9 * keep); slope = (along * d.x + up * d.y) * 0.9 * keep;
      } else {
        along = vec3(-wall.y, 0.0, wall.x);
        roof = smoothstep(0.28, 0.42, meshN.y) * (1.0 - smoothstep(0.90, 0.97, meshN.y)) * smoothstep(5.0, 8.0, high) * smoothstep(1.15, 1.6, photo.r / (photo.b + 0.002));
        if (roof > 0.5) {
          d = detailAt(along, vec3(0.0, 1.35, 0.0), 2.5, 3.0);
          up = normalize(vec3(-wall.x * meshN.y, sqrt(max(1.0 - meshN.y * meshN.y, 0.0)), -wall.y * meshN.y));
          albedo *= mix(1.0, d.z, 0.55 * keep); slope = (along * d.x + up * d.y) * 0.7 * keep;
        } else {
          up = vec3(0.0, 1.0, 0.0);
          if (abs(meshN.y) > 0.8) { along = vec3(1.0, 0.0, 0.0); up = vec3(0.0, 0.0, -1.0); }
          stone = 1.0 - smoothstep(0.13, 0.24, lumaOf(albedo));
          d = stone > 0.5 ? detailAt(along, up, 1.7, 2.0) : detailAt(along, up, 2.0, 1.0);
          float much = abs(stone - 0.5) * 2.0 * keep;
          albedo *= mix(1.0, d.z, 0.8 * much); slope = (along * d.x + up * d.y) * (stone > 0.5 ? 0.8 : 1.4) * much;
        }
      }
    }
  #endif
  // Windows: clearly darker than the wall around them.
  #ifdef GLASS
    if (onWall > 0.6 && pixel < 0.10 && high > 1.5) { float ring = around(vMapUv); glass = smoothstep(0.6, 0.9, onWall) * smoothstep(0.02, 0.05, ring) * (1.0 - smoothstep(0.25, 0.45, bright / ring)) * (1.0 - smoothstep(0.06, 0.10, pixel)); }
  #endif
  #ifdef PHOTO_LIGHT
    diffuseColor.rgb = mix(albedo, vec3(0.03, 0.04, 0.04), river);
  #else
    diffuseColor.rgb = mix(albedo, vec3(0.02, 0.03, 0.028), river);
  #endif`;

const light = `
  float shade = 1.0;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow veil = directionalLightShadows[0];
    shade = getShadow(directionalShadowMap[0], veil.shadowMapSize, veil.shadowIntensity, veil.shadowBias, veil.shadowRadius, vDirectionalShadowCoord[0]);
    #if NUM_DIR_LIGHT_SHADOWS > 1
      // Second, sharper map close to the camera.
      veil = directionalLightShadows[1];
      shade = min(shade, getShadow(directionalShadowMap[1], veil.shadowMapSize, veil.shadowIntensity, veil.shadowBias, veil.shadowRadius, vDirectionalShadowCoord[1]));
    #endif
  #endif
  float open = openAt(vWorld, facing, high), share = 1.0;
  vec3 toEye = normalize(cameraPosition - vWorld);
  #ifdef PHOTO_LIGHT
    // The photo keeps its own light. Bright parts turn golden, and so does whatever looks towards the evening sun; no new shadows.
    float lit = smoothstep(0.03, 0.22, lumaOf(photo)), west = smoothstep(-0.1, 0.9, dot(facing, SUN)) * uWarm * 1.5;
    vec3 tint = mix(vec3(1.16, 0.95, 0.80), vec3(1.50, 0.93, 0.55), min(max(lit * 2.0 * uWarm, west), 1.0));
    reflectedLight.indirectDiffuse = diffuseColor.rgb * tint * (1.0 + west * 0.5) * 2.4;
    share = 0.35; shade = 1.0;
  #else
    vec3 lamp = vec3(0.0);
    #if NUM_DIR_LIGHTS > 0
      lamp = directionalLights[0].color * saturate(dot(normal, directionalLights[0].direction)) * shade * RECIPROCAL_PI;
    #endif
    vec3 bent = normalize(facing + slope * 0.8);
    // Sky where it is open; light coming back from houses and pavement elsewhere.
    vec3 soft = skyLight(bent) * open + vec3(0.150, 0.125, 0.105) * (1.0 - open) + vec3(0.085, 0.074, 0.062) * (0.5 - 0.5 * bent.y);
    reflectedLight.directDiffuse = lamp * diffuseColor.rgb;
    reflectedLight.indirectDiffuse = soft * diffuseColor.rgb;
    share = lumaOf(soft) / max(lumaOf(soft + lamp), 1e-4);
  #endif
  // Worn setts shine a little when seen flat; window panes mirror the evening sky.
  float shine = 0.0;
  #ifndef PHOTO_LIGHT
    shine = paved * 0.10 * pow(1.0 - max(toEye.y, 0.0), 4.0) * open;
  #endif
  if (glass > 0.02 || shine > 0.004) {
    vec3 n = normalize(facing + slope * 0.3), way = reflect(-toEye, n);
    way.y = abs(way.y);
    float clear = smoothstep(0.02, 0.45, way.y + high * 0.012);
    vec3 seen = mix(vec3(0.09, 0.075, 0.065), min(skyColor(way, 5.0), vec3(1.6)), clear);
    float strength = max(glass * (0.05 + 0.6 * pow(1.0 - max(dot(toEye, n), 0.0), 5.0)), shine);
    #ifdef PHOTO_LIGHT
      strength *= 0.6;
    #endif
    totalEmissiveRadiance += seen * min(strength, 0.4);
  }`;

/** A new material for one tile. The old one still provides the uniforms: ground squares to draw, terrain, water. */
export function relight(old: THREE.MeshLambertMaterial, shared: Shared, options: TileOptions): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: old.map, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader, renderer) => {
    const fragment = shader.fragmentShader;
    old.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, shared, { uWarm: { value: options.warm } });
    const swap = (text: string, from: string, to: string) => { if (!text.includes(from)) throw new Error(`three.js changed: no ${from}`); return text.replace(from, () => to); };
    let text = fragment;
    text = swap(text, '#include <common>', `#include <common>
      ${options.detail ? '#define DETAIL' : ''}\n${options.clean ? '#define CLEAN_GROUND' : ''}\n${options.flat ? '#define FLAT_WALLS' : ''}\n${options.glass ? '#define GLASS' : ''}\n${options.photo ? '#define PHOTO_LIGHT' : ''}\n${options.solid ? '#define SOLID' : ''}
      uniform sampler2D uTerrain, uOpen, uArches, uWater, uFarWater, uFloor, uSeen, uWalls, uClean; uniform highp sampler2DArray uDetail;
      uniform vec2 uSize, uFarSize; uniform highp uvec4 uMaskA, uMaskB; uniform vec4 uGrid; uniform vec3 uSquare, uNear, uWide; uniform float uBake, uView, uWarm;
      varying vec3 vWorld; varying vec3 vUp;
      float river = 0.0, glass = 0.0; vec3 facing, meshN, slope;`);
    text = swap(text, 'void main() {', `${skyGlsl}\n${skyLightGlsl}\n${functions}\nvoid main() {`);
    text = swap(text, '#include <map_fragment>', surface);
    text = swap(text, '#include <normal_fragment_maps>', 'if (river > 0.5) facing = vec3(0.0, 1.0, 0.0);\nnormal = normalize((viewMatrix * vec4(facing + slope, 0.0)).xyz);');
    text = swap(text, '#include <lights_fragment_begin>', light);
    text = swap(text, '#include <lights_fragment_maps>', '');
    text = swap(text, '#include <lights_fragment_end>', '');
    text = swap(text, '#include <opaque_fragment>', `
      if (river > 0.0) { vec3 way = reflect(-toEye, vec3(0.0, 1.0, 0.0)); outgoingLight += river * (0.04 + 0.96 * pow(1.0 - abs(toEye.y), 4.0)) * horizonColor(towardsSun(way)) * mix(1.0, 0.55, clamp(way.y * 2.0, 0.0, 1.0)); }
      #include <opaque_fragment>
      #ifdef USE_FOG
        gl_FragColor.a = share * (1.0 - haze);
      #endif
      if (uView > 0.5) {
        vec3 c = uView < 1.5 ? diffuseColor.rgb : uView < 2.5 ? normalize(facing + slope) * 0.5 + 0.5 : uView < 3.5 ? vec3(paved, max(roof, glass), stone) : uView < 4.5 ? vec3(shade) : vec3(open);
        gl_FragColor = vec4(pack(c), 0.0);
      }
      // Seen from above while the pavement is swept: plain photo, and where it shows pavement.
      if (uBake > 0.5) { float valid = step(0.8, meshN.y) * step(abs(high), 0.35); gl_FragColor = vec4(photo * valid, valid); }`);
    shader.fragmentShader = text;
  };
  material.customProgramCacheKey = () => `a-photo-light ${JSON.stringify(options)}`;
  return material;
}
