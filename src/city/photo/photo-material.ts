import * as THREE from 'three';
import type { TileMaterial } from './photo-mesh.ts';
import type { Grid, Tile } from './tree.ts';
import { streaming } from './options.ts';
import { noiseTexture } from '../noise.ts';

export interface PhotoSurroundings {
  size: THREE.Vector2; farSize: THREE.Vector2;
  terrain: THREE.Texture; openWater: THREE.Texture; water: THREE.Texture; arches: THREE.Texture; farWater: THREE.Texture;
}

/**
 * Daylight photos relit for sunset. The photo is first flattened towards plain surface colour: its bright sunlit parts
 * come down and its shadows come up. Then the low sun with real shadows, the coloured sky and reflections light it again.
 */
export function photoMaterial(world: PhotoSurroundings, grid: Grid) {
  const shared = {
    uSize: { value: world.size }, uFarSize: { value: world.farSize }, uTerrain: { value: world.terrain },
    uOpen: { value: world.openWater }, uWater: { value: world.water }, uArches: { value: world.arches }, uFarWater: { value: world.farWater }, uNoise: { value: noiseTexture() },
    uGrid: { value: new THREE.Vector4(Math.cos(grid.angle), Math.sin(grid.angle), grid.u, grid.v) },
  };
  return (tile: Tile, map: THREE.Texture): TileMaterial => {
    const mask = new Uint32Array(8).fill(0xffffffff), side = grid.side * 2 ** (10 - tile.depth), cells = new Uint32Array(64), square = new THREE.Vector3(tile.column * side, tile.row * side, side);
    // Lambert: the sky light is worked out below, more cheaply than from the environment picture.
    const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, { uMaskA: { value: mask.subarray(0, 4) }, uMaskB: { value: mask.subarray(4) }, uCells: { value: cells }, uSquare: { value: square } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vUp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz; vUp = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uTerrain, uOpen, uArches, uWater, uFarWater, uNoise; uniform vec2 uSize, uFarSize; varying vec3 vWorld; varying vec3 vUp;
          uniform highp uvec4 uMaskA, uMaskB; uniform vec4 uGrid; uniform vec3 uSquare;
          float river = 0.0, ground = 1000.0; vec3 bump = vec3(0.0);`)
        .replace('void main() {', `
          /**
           * Four samples around the middle one. Far away they lie inside the pixel and stop tiles from shimmering;
           * up close they lie one dot of the photo apart and sharpen it. Black is the gap between pieces of photo.
           */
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
            return mix(mix(sum, middle, 0.3), max(middle + (middle - sum) * 0.9, middle * 0.4), close);
          }
          /** Grain the photo is too coarse for: relief of stone and plaster, joints of paving on the ground. */
          vec3 grain(vec3 color, vec3 facing, float pixel, float ground, inout vec3 bump) {
            float close = 1.0 - smoothstep(0.006, 0.045, pixel);
            if (close <= 0.0) return color;
            vec3 w = abs(facing);
            vec2 p = w.y > 0.7 ? vWorld.xz : w.x > w.z ? vWorld.zy : vWorld.xy;
            vec4 coarse = texture2D(uNoise, p * 0.37), fine = texture2D(uNoise, p * 1.9 + 0.3);
            color *= mix(1.0, (0.72 + 0.56 * coarse.a) * (0.62 + 0.76 * fine.a), close * 0.75);
            bump = vec3(fine.r + coarse.r - 1.0, 0.0, fine.g + coarse.g - 1.0) * close * 0.9;
            float grey = 1.0 - smoothstep(0.10, 0.28, (max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b))) / (max(color.r, color.g) + 0.01));
            if (w.y > 0.85 && ground < 1.2 && grey > 0.0) {
              vec2 sett = p / 0.11; sett.x += 0.5 * mod(floor(sett.y), 2.0) + (coarse.b - 0.5) * 0.8; sett.y += (coarse.a - 0.5) * 0.5;
              vec2 id = floor(sett), e = abs(fract(sett) - 0.5);
              float joint = smoothstep(0.33, 0.5, max(e.x, e.y)), seen = grey * (1.0 - smoothstep(0.004, 0.02, pixel));
              color *= mix(1.0, (0.86 + 0.32 * fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453)) * (1.0 - 0.5 * joint), seen * 0.8);
            }
            return color;
          }
          void main() {`)
        .replace('#include <map_fragment>', `
          // Where a finer tile is already here, this one makes room for it.
          vec2 spot = vec2(vWorld.x * uGrid.x - vWorld.z * uGrid.y, -vWorld.z * uGrid.x - vWorld.x * uGrid.y) - uGrid.zw - uSquare.xy;
          ivec2 cell = clamp(ivec2(floor(spot / uSquare.z * 16.0)), ivec2(0), ivec2(15));
          int bit = cell.y * 16 + cell.x, word = bit >> 5;
          if (((word < 4 ? uMaskA[word] : uMaskB[word - 4]) >> uint(bit & 31) & 1u) == 0u) discard;
          vec2 cityUv = vec2(vWorld.x / uSize.x + 0.5, vWorld.z / uSize.y + 0.5);
          if (abs(cityUv.x - 0.5) < 0.5 && abs(cityUv.y - 0.5) < 0.5) {
            ground = vWorld.y - texture2D(uTerrain, cityUv).r;
            // The river is drawn on its own, so the photographed crust of it is cut out.
            if (texture2D(uOpen, cityUv).r > 0.5 && ground < 30.0) discard;
            if (vWorld.y < texture2D(uArches, cityUv).r) discard;
          } else river = smoothstep(0.4, 0.6, texture2D(uFarWater, vec2(vWorld.x / uFarSize.x + 0.5, 0.5 - vWorld.z / uFarSize.y)).r);
          vec3 photo = photoAt(vMapUv);
          float bright = max(dot(photo, vec3(0.25, 0.60, 0.15)), 0.003);
          // Black crust the photos left along the waterline.
          if (bright < 0.02 && ground < 2.6 && texture2D(uWater, vec2(cityUv.x, 1.0 - cityUv.y)).r > 0.5) discard;
          float even = 0.54 * pow(bright, 0.77);
          vec3 tint = photo / bright;
          // The blue of the midday sky goes out of the old shadows.
          tint = mix(tint, tint * vec3(1.12, 1.0, 0.80), 1.0 - smoothstep(0.02, 0.2, bright));
          diffuseColor.rgb = mix(clamp(tint * even, 0.0, 0.85), vec3(0.02, 0.03, 0.028), river);
diffuseColor.rgb = grain(diffuseColor.rgb, normalize(vUp), max(length(dFdx(vWorld)), length(dFdy(vWorld))), ground, bump);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 facing = normalize(vUp) * faceDirection;
          normal = normalize(normal + (viewMatrix * vec4(bump, 0.0)).xyz);
          if (river > 0.5) { facing = vec3(0.0, 1.0, 0.0); normal = normalize((viewMatrix * vec4(facing, 0.0)).xyz); }`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          // Sky light by direction: gold from the west, blue from above, little from below.
          vec3 skyLight = mix(vec3(0.40, 0.36, 0.44), vec3(0.95, 0.60, 0.40), towardsSun(facing + vec3(0.0, 0.0001, 0.0)) * (1.0 - abs(facing.y)));
          skyLight = mix(skyLight, vec3(0.40, 0.46, 0.68), max(facing.y, 0.0) * 0.8) * (0.62 + 0.38 * facing.y);
          reflectedLight.indirectDiffuse += skyLight * 0.45 * diffuseColor.rgb;`)
        .replace('#include <opaque_fragment>', `
          if (river > 0.0) {
            vec3 look = normalize(vWorld - cameraPosition), mirrored = reflect(look, vec3(0.0, 1.0, 0.0));
            outgoingLight += river * (0.04 + 0.96 * pow(1.0 - abs(look.y), 4.0)) * horizonColor(towardsSun(mirrored)) * mix(1.0, 0.55, clamp(mirrored.y * 2.0, 0.0, 1.0));
          }
          #include <opaque_fragment>`);
    };
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      if (streaming.photos === 'linear') shader.fragmentShader = shader.fragmentShader
        .replace('vec3 photoAt(vec2 uv) {', 'vec3 dot3(vec2 uv) { vec3 c = texture2D(map, uv).rgb; return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }\n vec3 photoAt(vec2 uv) {')
        .replace('vec3 middle = texture2D(map, uv).rgb', 'vec3 middle = dot3(uv)').replace('vec3 c = texture2D(map, uv + o).rgb', 'vec3 c = dot3(uv + o)');
      if (streaming.fade > 0) shader.fragmentShader = shader.fragmentShader
        .replace('uniform highp uvec4 uMaskA, uMaskB;', 'uniform highp uvec4 uCells[16];')
        .replace(/int bit = cell[^]*?discard;/, `uint state = (uCells[cell.y][cell.x >> 2] >> uint((cell.x & 3) * 8)) & 255u;
          if (state == 0u) discard;
          if (state < 255u) { // 1 to 100 comes in, 101 to 200 goes out; both look at the same dots, so one of them always draws
            float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
            if (state <= 100u ? dots * 100.0 >= float(state) : dots * 100.0 < float(state) - 100.0) discard;
          }`);
    };
    material.customProgramCacheKey = () => 'photo';
    return { material, mask, cells };
  };
}
