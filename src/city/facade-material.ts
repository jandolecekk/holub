import * as THREE from 'three';
import type { Facades } from './walls.ts';
import { noiseTexture } from './noise.ts';

export const mapUv = 'vec2(vWorld.x / uSize.x + 0.5, 0.5 - vWorld.z / uSize.y)';

/** Shared by the city shaders: hash, box edges without shimmer, and a bump from a slope. */
export const detailGlsl = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float inside(float d, float w) { return 1.0 - smoothstep(-w, w, d); }`;

/** Buildings and bridges: plaster, windows and stone from numbers, roofs in their real colour from the air. */
export function facadeMaterial(facades: Facades, ortho: THREE.Texture, size: THREE.Vector2, stone: boolean) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.86, side: THREE.DoubleSide });
  material.defines = { ...material.defines, STONE: stone ? 1 : 0 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uOrtho: { value: ortho }, uSize: { value: size }, uNoise: { value: noiseTexture() },
      uWalls: { value: facades.walls }, uCells: { value: facades.cells },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform highp sampler2D uWalls;
        attribute vec3 facade; varying vec2 vFacade; varying vec3 vWorld; varying vec3 vFace;
        varying vec4 vWallA; varying vec4 vWallB; varying vec4 vWallC;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFacade = facade.xy; vFace = normal; vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        int wall = int(facade.z + 0.5) * 3;
        vWallA = texelFetch(uWalls, ivec2(wall % 1024, wall / 1024), 0); wall++;
        vWallB = texelFetch(uWalls, ivec2(wall % 1024, wall / 1024), 0); wall++;
        vWallC = texelFetch(uWalls, ivec2(wall % 1024, wall / 1024), 0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uOrtho, uNoise, uCells; uniform vec2 uSize;
        varying vec2 vFacade; varying vec3 vWorld; varying vec3 vFace;
        varying vec4 vWallA; varying vec4 vWallB; varying vec4 vWallC;
        float glass = 0.0, shine = 0.0; vec3 glow = vec3(0.0); vec2 bump = vec2(0.0);
        ${detailGlsl}${wallGlsl}${roofGlsl}`)
      .replace('#include <color_fragment>', `
        vec3 face = normalize(vFace);
        vec2 px = fwidth(vFacade) + 1e-4;
        float upright = abs(face.y);
        diffuseColor.rgb = upright < 0.05 ? wallColor(px) : roofColor(face, upright, px);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.42, shine), 0.1, glass);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (bump != vec2(0.0)) {
          vec3 side = normalize(vec3(-face.z, 0.0, face.x) + 1e-5), up = normalize(cross(face, side)); up *= sign(up.y + 1e-5);
          normal = normalize(normal + (viewMatrix * vec4(side * bump.x + up * bump.y, 0.0)).xyz);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glow;');
  };
  return material;
}

const wallGlsl = `
  /** Rough-cut blocks, dark with soot in patches. */
  vec3 stoneColor(vec2 p, vec2 px) {
    vec2 block = p / vec2(0.95, 0.46);
    block.x += 0.5 * mod(floor(block.y), 2.0) + hash(vec2(floor(block.y), 3.0)) * 0.3;
    vec2 id = floor(block), f = fract(block), edge = min(f, 1.0 - f) * vec2(0.95, 0.46);
    float near = 1.0 - smoothstep(0.1, 0.35, max(px.x, px.y));
    float joint = 1.0 - smoothstep(0.012, 0.035 + max(px.x, px.y), min(edge.x, edge.y));
    float soot = texture2D(uNoise, p * vec2(0.021, 0.035)).b, grain = texture2D(uNoise, p * 0.31).b;
    vec3 color = mix(vec3(0.36, 0.28, 0.18), vec3(0.11, 0.095, 0.08), smoothstep(0.3, 0.75, soot));
    color *= mix(1.0, 0.62 + 0.7 * hash(id), near) * (0.75 + 0.5 * grain);
    bump = (hash(id + 7.0) - 0.5) * vec2(0.16, 0.22) * near;
    return color * (1.0 - 0.6 * joint * near);
  }

  /** Signed distance to an opening: flat, round or pointed top. */
  float opening(vec2 q, float halfWidth, float sill, float head, float top) {
    float box = max(abs(q.x) - halfWidth, sill - q.y);
    if (top < 0.5) return max(box, q.y - head);
    float reach = top < 1.5 ? 1.0 : 2.0, spring = head - halfWidth * (top < 1.5 ? 1.0 : 1.732);
    return q.y < spring ? box : length(vec2(abs(q.x) + halfWidth * (reach - 1.0), q.y - spring)) - halfWidth * reach;
  }

  vec3 plaster(float s) {
    float pick = fract(s * 7.31) * 8.0;
    vec3 c = pick < 1.6 ? vec3(0.76, 0.58, 0.30) : pick < 2.8 ? vec3(0.80, 0.68, 0.47) : pick < 3.8 ? vec3(0.72, 0.42, 0.30)
           : pick < 4.6 ? vec3(0.50, 0.57, 0.40) : pick < 5.4 ? vec3(0.78, 0.74, 0.66) : pick < 6.2 ? vec3(0.75, 0.52, 0.42)
           : pick < 7.0 ? vec3(0.56, 0.56, 0.50) : vec3(0.70, 0.50, 0.24);
    return c * (0.85 + 0.25 * fract(s * 57.7));
  }

  vec3 wallColor(vec2 px) {
    vec2 p = vFacade;
    #if STONE
      return stoneColor(p, px);
    #else
      float s = vWallC.z, kind = floor(vWallA.w + 0.5), w = max(px.x, px.y), near = 1.0 - smoothstep(0.35, 1.1, w), close = 1.0 - smoothstep(0.03, 0.14, w);
      float a = fract(s * 113.0), b = fract(s * 271.0), c = fract(s * 419.0), d = fract(s * 647.0);
      bool sacred = kind > 0.5 && kind < 2.5;
      vec3 base = plaster(s), trim = mix(vec3(0.80, 0.75, 0.64), base * 1.25, step(0.55, a));
      if (sacred) { base = mix(vec3(0.62, 0.55, 0.43), vec3(0.40, 0.35, 0.28), step(0.5, a)); trim = base * 1.2; }
      vec4 soft = texture2D(uNoise, p * vec2(0.083, 0.047) + s * 9.0);
      vec3 color = base * (0.80 + 0.36 * soft.b);
      float above = p.y - vWallC.w, groundFloor = kind < 0.5 ? 1.0 - smoothstep(vWallB.z - w, vWallB.z + w, p.y) : 0.0;

      if (kind < 2.5 && vWallA.y > 0.5) {
        float row = p.y < vWallB.z ? 0.0 : 1.0 + floor((p.y - vWallB.z) / vWallB.w), floorAt = row < 0.5 ? 0.0 : vWallB.z + (row - 1.0) * vWallB.w;
        float along = (p.x - vWallB.x) / vWallB.y, col = floor(along);
        vec2 q = vec2((along - col - 0.5) * vWallB.y, p.y - floorAt);
        float cell = 0.0;
        if (col >= 0.0 && col < vWallA.y - 0.5 && row < vWallA.z - 0.5) {
          int at = int(vWallA.x + 0.5) + int(row * floor(vWallA.y + 0.5) + col + 0.5);
          cell = floor(texelFetch(uCells, ivec2(at % 1024, at / 1024), 0).r * 255.0 + 0.5);
        }
        // Mouldings between floors, stone joints on the ground floor, corner blocks.
        if (kind < 0.5) {
          float line = abs(p.y - vWallB.z) - 0.16;
          if (b > 0.6 && row > 1.5) line = min(line, q.y - 0.12);
          color = mix(color, trim, inside(line, w) * near * 0.85);
          color *= 1.0 - 0.35 * inside(abs(p.y - vWallB.z + 0.22) - 0.05, w) * close;
          if (c > 0.45) {
            float course = abs(fract(p.y / 0.55) - 0.5) * 0.55;
            color = mix(color, mix(color, trim, 0.35) * (1.0 - 0.4 * inside(0.245 - course, w) * close), groundFloor);
          }
          float corner = min(p.x, vWallC.x - p.x) - (mod(floor(p.y / 0.5), 2.0) < 0.5 ? 0.75 : 0.45);
          if (d > 0.6 && vWallC.x > 5.0) color = mix(color, trim, inside(corner, w) * near * 0.8);
        }
        if (cell > 0.5) {
          float halfWidth = 0.48 + 0.14 * b, sill = 0.85, head = 2.45 + 0.35 * a, top = c > 0.72 ? 1.0 : 0.0;
          if (kind > 1.5) { halfWidth = 0.85; sill = 1.1; head = vWallB.w - 1.1; top = a > 0.5 ? 2.0 : 1.0; }
          else if (kind > 0.5) { halfWidth = 0.75; sill = 1.5; head = 6.2; top = a > 0.4 ? 2.0 : 1.0; }
          else if (row < 0.5) { sill = 1.2; head = vWallB.z - 0.9; top = c > 0.4 ? 1.0 : 0.0; }
          bool shop = cell > 1.5 && cell < 2.5, door = cell > 2.5;
          if (shop) { halfWidth = min(vWallB.y * 0.4, 1.3); sill = 0.45; head = vWallB.z - 0.75; top = d > 0.5 ? 1.0 : 0.0; }
          if (door) { halfWidth = min(vWallB.y * 0.36, 1.05); sill = -9.0; head = vWallB.z - 0.8; top = 1.0; }
          float gap = opening(q, halfWidth, sill, head, top), hole = inside(gap, w), pick = hash(vec2(col + s * 91.0, row + s * 37.0));
          // Surround, ledge under the window, and a small roof above it on the richer houses.
          color = mix(color, trim, inside(gap - 0.17, w) * near);
          if (!door && !shop) {
            color = mix(color, trim * 1.1, inside(max(abs(q.x) - halfWidth - 0.24, abs(q.y - sill + 0.1) - 0.08), w) * near);
            color *= 1.0 - 0.4 * inside(max(abs(q.x) - halfWidth - 0.24, abs(q.y - sill + 0.24) - 0.06), w) * close;
            if (d > 0.45 && row > 0.5 && kind < 0.5) {
              color = mix(color, trim * 1.1, inside(max(abs(q.x) - halfWidth - 0.3, abs(q.y - head - 0.33) - 0.09), w) * near);
              color *= 1.0 - 0.4 * inside(max(abs(q.x) - halfWidth - 0.3, abs(q.y - head - 0.2) - 0.04), w) * close;
            }
          }
          float bars = min(abs(gap + 0.04) - 0.04, abs(q.x) - 0.035);
          if (shop) bars = min(abs(gap + 0.06) - 0.06, abs(q.y - head + 0.75) - 0.05);
          else bars = min(bars, abs(q.y - mix(sill, head, 0.66)) - 0.035);
          if (kind > 1.5) bars = min(bars, (abs(fract(q.y / 0.9) - 0.5) * -0.9 + 0.45) - 0.03);
          float bar = inside(bars, w) * close;
          vec3 pane = vec3(0.035, 0.045, 0.06), wood = shop || fract(s * 881.0) > 0.7 ? vec3(0.10, 0.055, 0.035) : vec3(0.62, 0.58, 0.50);
          float reveal = smoothstep(0.0, 0.35, head - q.y) * smoothstep(0.0, 0.16, -gap);
          if (door) {
            pane = vec3(0.16, 0.075, 0.035) * (0.6 + 0.4 * smoothstep(0.0, 0.05, abs(fract(q.x / 0.5) - 0.5) - 0.05)) * mix(0.5, 1.0, reveal);
            color = mix(color, pane, hole * near);
          } else if (kind > 0.5 && kind < 1.5) {
            color = mix(color, vec3(0.05, 0.04, 0.035) * (0.5 + step(0.5, fract(q.y / 0.35))), hole * near);
          } else {
            float on = step(shop ? 0.35 : sacred ? 0.8 : 0.86, pick) * near;
            color = mix(color, mix(pane, wood, bar), hole * near);
            glass = hole * (1.0 - bar) * near * (1.0 - on * 0.7);
            float curtain = smoothstep(0.25, 0.5, abs(q.x) / halfWidth + 0.25 * soft.a);
            glow = mix(vec3(1.0, 0.50, 0.17), vec3(1.0, 0.68, 0.36), fract(pick * 31.0)) * on * hole * (1.0 - bar) * (0.35 + 0.65 * reveal) * mix(1.0, 0.6, curtain) * 0.95;
          }
        }
        // Too far to draw single windows: their average instead.
        float far = (1.0 - near) * step(0.5, vWallA.z);
        if (kind < 0.5) { color = mix(color, vec3(0.05, 0.05, 0.06), 0.2 * far); glow += vec3(1.0, 0.5, 0.18) * 0.022 * far; }
      }
      // Cornice under the roof.
      if (vWallC.y > 0.5) {
        float down = vWallC.y - p.y;
        color = mix(color, trim * 1.05, inside(down - 0.42, w) * near);
        color *= 1.0 - 0.45 * inside(abs(down - 0.52) - 0.1, w) * close;
      }
      // Fallen plaster, rain streaks and damp above the pavement.
      float wear = texture2D(uNoise, p * 0.041 + s * 31.0).b + 0.12 * (soft.a - 0.5), worn = smoothstep(0.70, 0.74, wear) * step(0.6, fract(s * 1511.0)) * close;
      vec2 brick = vec2(p.x / 0.3 + 0.5 * mod(floor(p.y / 0.09), 2.0), p.y / 0.09);
      if (!sacred) color = mix(color, vec3(0.34, 0.17, 0.10) * (0.7 + 0.5 * hash(floor(brick))), worn * (1.0 - glass) * step(length(glow), 0.01));
      color *= 0.90 + 0.20 * texture2D(uNoise, vec2(p.x * 0.17, p.y * 0.021) + s).b;
      color *= mix(0.55, 1.0, smoothstep(-0.2, 1.8, above + soft.b * 0.8));
      return color;
    #endif
  }`;

const roofGlsl = `
  vec3 roofColor(vec3 face, float upright, vec2 px) {
    vec2 p = vFacade;
    float w = max(px.x, px.y), s = vWallC.z;
    #if STONE
      vec3 stones = stoneColor(p, px);
      if (upright < 0.95) return stones;
      vec2 sett = p / 0.14; sett.x += 0.5 * mod(floor(sett.y), 2.0);
      vec2 e = abs(fract(sett) - 0.5);
      float seen = 1.0 - smoothstep(0.03, 0.09, w);
      vec3 paving = mix(texture2D(uOrtho, ${mapUv}, 1.5).rgb, vec3(0.30, 0.255, 0.20), 0.65);
      bump = vec2(0.0);
      return paving * mix(1.0, (0.7 + 0.5 * hash(floor(sett))) * (1.0 - 0.55 * smoothstep(0.38, 0.5, max(e.x, e.y))), seen);
    #else
      // The aerial image gives the colour. Blurred a little, so its baked shadows do not smear down the slope.
      vec3 air = mix(texture2D(uOrtho, ${mapUv}, 2.0).rgb, textureLod(uOrtho, ${mapUv}, 4.0).rgb, 0.6);
      float grey = dot(air, vec3(0.3, 0.55, 0.15)), warm = smoothstep(1.25, 1.75, air.r / (air.b + 0.015));
      air = mix(vec3(grey), air, 1.35);
      vec4 soft = texture2D(uNoise, p * 0.06 + s * 5.0);
      if (upright < 0.35) { air = mix(vec3(0.075, 0.085, 0.10), vec3(0.16, 0.27, 0.24), step(0.72, fract(s * 53.0))); warm = 0.0; }
      else air = mix(air, mix(vec3(0.42, 0.145, 0.070), vec3(0.26, 0.085, 0.050), fract(s * 97.0)), warm * 0.6) * 1.15;
      if (upright > 0.985) return air * (0.75 + 0.5 * soft.b) * mix(1.0, 0.8 + 0.4 * soft.a, 1.0 - smoothstep(0.05, 0.2, w));

      vec2 tile = p / vec2(0.24, 0.30);
      tile.x += 0.5 * mod(floor(tile.y), 2.0);
      vec2 id = floor(tile), f = fract(tile);
      float close = 1.0 - smoothstep(0.05, 0.2, w), middle = 1.0 - smoothstep(0.2, 1.2, w);
      // Beaver-tail tiles: a rounded lower edge throws a shadow on the row below.
      float curve = 0.30 * pow(abs(f.x - 0.5) * 2.0, 2.0), edge = 1.0 - smoothstep(0.0, 0.16 + w * 2.0, f.y - curve);
      float gap = smoothstep(0.42, 0.5, abs(f.x - 0.5));
      vec3 tiles = air * mix(1.0, (0.72 + 0.56 * hash(id)) * (1.0 - 0.6 * edge) * (1.0 - 0.35 * gap), close);
      tiles *= mix(1.0, 0.72 + 0.56 * soft.b, 0.8) * (1.0 + 0.16 * (hash(vec2(floor(p.y / 0.9), floor(p.x / 2.2))) - 0.5) * middle);

      float seam = abs(fract(p.x / 0.62) - 0.5) * 0.62;
      vec3 sheets = air * (0.8 + 0.4 * soft.b) * (1.0 - 0.4 * inside(0.29 - seam, w) * (1.0 - smoothstep(0.06, 0.25, w)));
      sheets *= 0.94 + 0.12 * hash(vec2(floor(p.x / 0.62), floor(p.y / 2.0 + hash(vec2(floor(p.x / 0.62), 1.0)))));
      bump = mix(vec2(sign(fract(p.x / 0.62) - 0.5) * 0.35 * smoothstep(0.25, 0.3, seam), 0.0), vec2((f.x - 0.5) * 0.35, -0.22 + 0.5 * edge), warm) * close;
      shine = (1.0 - warm) * 0.7;
      return mix(sheets, tiles, warm);
    #endif
  }`;
