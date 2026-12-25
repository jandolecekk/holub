import * as THREE from 'three';
import type { Grid, Tile } from './tree.ts';
import { noiseTexture } from '../noise.ts';

export interface PhotoSurroundings {
  size: THREE.Vector2; farSize: THREE.Vector2;
  terrain: THREE.Texture; openWater: THREE.Texture; water: THREE.Texture; arches: THREE.Texture; farWater: THREE.Texture;
  /** Can anything of the river lie in this rectangle? */
  wet(x0: number, z0: number, x1: number, z1: number): boolean;
}

/** Where the photo makes room for something built anew, per square of ground and between two heights. Metres. */
export interface CutMap {
  /** Corner with the lowest x and z, size of a square, number of squares. */
  x: number; z: number; step: number; columns: number; rows: number;
  /** Two floats per square: from and to, as heights in the world. Nothing is hidden where the first is not lower. */
  range: THREE.DataTexture;
  /** One byte per cell of 48 m: 0 the photo stays, 255 all of the new piece is shown, between the two share the dots. May change in flight. */
  show: THREE.DataTexture; showColumn: number; showRow: number;
  /** Is anything inside this box ever cut? */
  touches(low: THREE.Vector3, high: THREE.Vector3): boolean;
}
const CELL = 48;

type Kind = 'whole' | 'cut' | 'carved';

/** The looks of one tile. */
export interface TileLook {
  /** For a tile that is shown whole. Without `discard` graphics cards skip whatever is hidden behind something else. */
  whole: THREE.Material;
  /** For a tile with pieces missing: finer tiles on it, a fade, the river. */
  cut: THREE.Material;
  /** The same with room for things built anew, once there is a cut map that touches the tile. */
  carved: THREE.Material | null;
  /** 16 x 16 squares of ground, one byte each: 0 hidden, 1 to 100 coming in, 101 to 200 going out, 255 shown. */
  cells: Uint32Array;
  /** The river needs the cut material even when every square is shown. */
  wet: boolean;
  carve(map: CutMap | null): void;
  /** Is something built anew showing on this tile right now? */
  open(): boolean;
  dispose(): void;
}

const carveGlsl = `
  uniform highp sampler2D uCutRange; uniform sampler2D uCutShow; uniform vec3 uCutGrid; uniform vec2 uCutCell;
  /** How much of what is built anew shows in place of the photo here, 0 to 1. */
  float carved(vec3 at) {
    ivec2 square = ivec2(floor((at.xz - uCutGrid.xy) / uCutGrid.z)), cell = ivec2(floor(at.xz / ${CELL}.0) - uCutCell);
    if (min(square.x, square.y) < 0 || any(greaterThanEqual(square, textureSize(uCutRange, 0))) || min(cell.x, cell.y) < 0 || any(greaterThanEqual(cell, textureSize(uCutShow, 0)))) return 0.0;
    vec2 range = texelFetch(uCutRange, square, 0).rg;
    return range.x < at.y && at.y < range.y ? texelFetch(uCutShow, cell, 0).r : 0.0;
  }`;
const carveUniforms = (map: CutMap) => ({ uCutRange: { value: map.range }, uCutShow: { value: map.show }, uCutGrid: { value: new THREE.Vector3(map.x, map.z, map.step) }, uCutCell: { value: new THREE.Vector2(map.showColumn, map.showRow) } });

/** Casts the shadow of the photo without what is built anew. */
export function shadowMaterial(map: CutMap): THREE.Material {
  const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), uniforms = carveUniforms(map);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld;${carveGlsl}`).replace('#include <map_fragment>', 'if (carved(vWorld) > 0.5) discard;');
  };
  material.customProgramCacheKey = () => 'photo-shadow';
  return material;
}

/**
 * Daylight photos relit for sunset. The photo is first flattened towards plain surface colour: its bright sunlit parts
 * come down and its shadows come up. Then the low sun with real shadows, the coloured sky and reflections light it again.
 * Far away one look into the photo is enough; sharpening and grain are only paid for near the camera.
 */
export function photoMaterial(world: PhotoSurroundings, grid: Grid, packed: boolean) {
  const shared = {
    uSize: { value: world.size }, uFarSize: { value: world.farSize }, uTerrain: { value: world.terrain },
    uOpen: { value: world.openWater }, uWater: { value: world.water }, uArches: { value: world.arches }, uFarWater: { value: world.farWater }, uNoise: { value: noiseTexture() },
    uGrid: { value: new THREE.Vector4(Math.cos(grid.angle), Math.sin(grid.angle), grid.u, grid.v) },
  };
  /** Finished shader texts. three.js asks for every material anew, and putting them together takes time. */
  const texts = new Map<Kind, { vertex: string; fragment: string }>();

  return (tile: Tile, map: THREE.Texture): TileLook => {
    const side = grid.side * 2 ** (10 - tile.depth), cells = new Uint32Array(64), cos = Math.cos(grid.angle), sin = Math.sin(grid.angle);
    // The square of the tile seen from above, as a rectangle along the axes of the game.
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => { const u = grid.u + (tile.column + a) * side, v = grid.v + (tile.row + b) * side; return [u * cos - v * sin, -(u * sin + v * cos)]; });
    const xs = corners.map((c) => c[0]), zs = corners.map((c) => c[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const wet = world.wet(x0 - 2, z0 - 2, x1 + 2, z1 + 2), beyond = Math.max(-x0, x1) > world.size.x / 2 || Math.max(-z0, z1) > world.size.y / 2;
    const own = { uCells: { value: cells }, uSquare: { value: new THREE.Vector3(tile.column * side, tile.row * side, side) }, uWet: { value: wet }, uBeyond: { value: beyond } };
    const make = (kind: Kind, more: Record<string, THREE.IUniform> = {}) => {
      // Lambert: the sky light is worked out below, more cheaply than from the environment picture.
      const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, shared, own, more);
        let text = texts.get(kind);
        if (!text) texts.set(kind, text = { vertex: vertexText(shader.vertexShader), fragment: fragmentText(shader.fragmentShader, kind, packed) });
        shader.vertexShader = text.vertex; shader.fragmentShader = text.fragment;
      };
      material.customProgramCacheKey = () => `photo-${kind}`;
      return material;
    };
    let near: CutMap | null = null;
    const low = new THREE.Vector3(x0, tile.center.y - tile.radius, z0), high = new THREE.Vector3(x1, tile.center.y + tile.radius, z1);
    const look: TileLook = {
      whole: make('whole'), cut: make('cut'), carved: null, cells, wet,
      carve(cuts) {
        look.carved?.dispose();
        near = cuts?.touches(low, high) ? cuts : null;
        look.carved = near && make('carved', carveUniforms(near));
      },
      open() {
        if (!near) return false;
        const { data, width, height } = near.show.image as { data: Uint8Array; width: number; height: number };
        for (let r = Math.max(0, Math.floor(z0 / CELL) - near.showRow); r <= Math.min(height - 1, Math.floor(z1 / CELL) - near.showRow); r++) for (let c = Math.max(0, Math.floor(x0 / CELL) - near.showColumn); c <= Math.min(width - 1, Math.floor(x1 / CELL) - near.showColumn); c++) if (data[r * width + c]) return true;
        return false;
      },
      dispose() { look.whole.dispose(); look.cut.dispose(); look.carved?.dispose(); },
    };
    return look;
  };
}

const vertexText = (text: string) => text
  .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vUp;')
  .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz; vUp = normal;');

/**
 * The light of the environment picture on a wall, by direction: measured in 156 directions with bench/still.html?sky=1
 * and fitted, off by 0.02 at most. Measure again when the sky in src/world changes.
 */
const skyGlsl = `
  vec3 skyPicture(vec3 n) {
    float up = n.y, west = dot(n.xz, normalize(SUN.xz));
    return vec3(0.4507, 0.2390, 0.2537) + up * vec3(-0.2077, -0.0508, 0.0460) + west * vec3(0.2140, 0.0603, -0.0408)
      + up * up * vec3(-0.0486, -0.0151, 0.0011) + west * west * vec3(0.0573, 0.0190, -0.0059) + up * west * vec3(-0.0610, -0.0113, 0.0219);
  }`;

/** Makes room for finer tiles, for the river and for pieces built anew. */
const cutGlsl = `
  vec2 spot = vec2(vWorld.x * uGrid.x - vWorld.z * uGrid.y, -vWorld.z * uGrid.x - vWorld.x * uGrid.y) - uGrid.zw - uSquare.xy;
  ivec2 cell = clamp(ivec2(floor(spot / uSquare.z * 16.0)), ivec2(0), ivec2(15));
  uint state = (uCells[cell.y][cell.x >> 2] >> uint((cell.x & 3) * 8)) & 255u;
  if (state == 0u) discard;
  if (state < 255u) {
    // While two tiles change places both look at the same dots, so one of them always draws.
    float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) * 100.0;
    if (state <= 100u ? dots >= float(state) : dots < float(state) - 100.0) discard;
  }
  if (uWet && inCity) {
    ground = vWorld.y - textureLod(uTerrain, cityUv, 0.0).r;
    // The river is drawn on its own, so the photographed crust of it is cut out.
    if (textureLod(uOpen, cityUv, 0.0).r > 0.5 && ground < 30.0) discard;
    if (vWorld.y < textureLod(uArches, cityUv, 0.0).r) discard;
  }`;

const fragmentText = (text: string, kind: Kind, packed: boolean) => text
  .replace('#include <common>', `#include <common>
    uniform sampler2D uTerrain, uOpen, uArches, uWater, uFarWater, uNoise; uniform vec2 uSize, uFarSize; varying vec3 vWorld; varying vec3 vUp;
    uniform highp uvec4 uCells[16]; uniform vec4 uGrid; uniform vec3 uSquare; uniform bool uWet, uBeyond;
    ${kind === 'carved' ? carveGlsl : ''}
    float river = 0.0, ground = 1000.0; vec3 bump = vec3(0.0);`)
  .replace('void main() {', `${skyGlsl}
    vec3 light(vec3 c) { return ${packed ? 'c' : 'c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878)'}; }
    /** Up close the photo has fewer dots than the screen: sharpen it with the four around. */
    vec3 photoAt(vec2 uv) {
      vec2 dots = vec2(textureSize(map, 0));
      vec3 middle = light(texture2D(map, uv).rgb);
      float perPixel = max(length(dFdx(uv) * dots), length(dFdy(uv) * dots)), close = 1.0 - smoothstep(0.35, 1.0, perPixel);
      if (close <= 0.0) return middle;
      vec2 u = vec2(1.0 / dots.x, 0.0), v = vec2(0.0, 1.0 / dots.y);
      vec3 sum = 0.25 * (light(textureLod(map, uv + u + v * 0.4, 0.0).rgb) + light(textureLod(map, uv + v - u * 0.4, 0.0).rgb) + light(textureLod(map, uv - u - v * 0.4, 0.0).rgb) + light(textureLod(map, uv + u * 0.4 - v, 0.0).rgb));
      // Right at a wall there is nothing left to sharpen but the blocks of the packed photo; there it is softened a little.
      float crisp = mix(-0.6, 0.9, smoothstep(0.03, 0.22, perPixel));
      return mix(middle, max(middle + (middle - sum) * crisp, middle * 0.4), close);
    }
    /** Grain the photo is too coarse for: relief of stone and plaster, joints of paving on the ground. */
    vec3 grain(vec3 color, vec3 facing, float pixel, vec2 cityUv, bool inCity) {
      float close = 1.0 - smoothstep(0.006, 0.045, pixel);
      if (close <= 0.0) return color;
      vec3 w = abs(facing);
      vec2 p = w.y > 0.7 ? vWorld.xz : w.x > w.z ? vWorld.zy : vWorld.xy;
      vec4 coarse = texture2D(uNoise, p * 0.37), fine = texture2D(uNoise, p * 1.9 + 0.3);
      color *= mix(1.0, (0.72 + 0.56 * coarse.a) * (0.62 + 0.76 * fine.a), close * 0.75);
      bump = vec3(fine.r + coarse.r - 1.0, 0.0, fine.g + coarse.g - 1.0) * close * 0.9;
      float grey = 1.0 - smoothstep(0.10, 0.28, (max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b))) / (max(color.r, color.g) + 0.01));
      if (w.y > 0.85 && grey > 0.0 && inCity && vWorld.y - textureLod(uTerrain, cityUv, 0.0).r < 1.2) {
        vec2 sett = p / 0.11; sett.x += 0.5 * mod(floor(sett.y), 2.0) + (coarse.b - 0.5) * 0.8; sett.y += (coarse.a - 0.5) * 0.5;
        vec2 id = floor(sett), e = abs(fract(sett) - 0.5);
        float joint = smoothstep(0.33, 0.5, max(e.x, e.y)), seen = grey * (1.0 - smoothstep(0.004, 0.02, pixel));
        color *= mix(1.0, (0.86 + 0.32 * fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453)) * (1.0 - 0.5 * joint), seen * 0.8);
      }
      return color;
    }
    void main() {`)
  .replace('#include <map_fragment>', `
    vec2 cityUv = vec2(vWorld.x / uSize.x + 0.5, vWorld.z / uSize.y + 0.5);
    bool inCity = abs(cityUv.x - 0.5) < 0.5 && abs(cityUv.y - 0.5) < 0.5;
    float pixel = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
    vec3 photo = photoAt(vMapUv);
    float bright = max(dot(photo, vec3(0.25, 0.60, 0.15)), 0.003);
    ${kind !== 'whole' ? `${kind === 'carved' ? 'if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < carved(vWorld)) discard;' : ''}${cutGlsl}
    // Black crust the photos left along the waterline.
    if (uWet && inCity && bright < 0.02 && ground < 2.6 && textureLod(uWater, vec2(cityUv.x, 1.0 - cityUv.y), 0.0).r > 0.5) discard;` : ''}
    if (uBeyond && !inCity) river = smoothstep(0.4, 0.6, textureLod(uFarWater, vec2(vWorld.x / uFarSize.x + 0.5, 0.5 - vWorld.z / uFarSize.y), 0.0).r);
    float even = 0.54 * pow(bright, 0.77);
    vec3 tint = photo / bright;
    // The blue of the midday sky goes out of the old shadows.
    tint = mix(tint, tint * vec3(1.12, 1.0, 0.80), 1.0 - smoothstep(0.02, 0.2, bright));
    diffuseColor.rgb = mix(clamp(tint * even, 0.0, 0.85), vec3(0.02, 0.03, 0.028), river);
    diffuseColor.rgb = grain(diffuseColor.rgb, normalize(vUp), pixel, cityUv, inCity);`)
  .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    vec3 facing = normalize(vUp) * faceDirection;
    normal = normalize(normal + (viewMatrix * vec4(bump, 0.0)).xyz);
    if (river > 0.5) { facing = vec3(0.0, 1.0, 0.0); normal = normalize((viewMatrix * vec4(facing, 0.0)).xyz); }`)
  // three.js would add the light of the environment picture for every pixel. skyPicture() stands in for it.
  .replace('#include <lights_fragment_maps>', '')
  .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
    // Sky light by direction: gold from the west, blue from above, little from below.
    vec3 skyLight = mix(vec3(0.40, 0.36, 0.44), vec3(0.95, 0.60, 0.40), towardsSun(facing + vec3(0.0, 0.0001, 0.0)) * (1.0 - abs(facing.y)));
    skyLight = mix(skyLight, vec3(0.40, 0.46, 0.68), max(facing.y, 0.0) * 0.8) * (0.62 + 0.38 * facing.y);
    reflectedLight.indirectDiffuse += (skyLight * 0.45 + skyPicture(facing)) * diffuseColor.rgb;`)
  .replace('#include <opaque_fragment>', `
    if (river > 0.0) {
      vec3 look = normalize(vWorld - cameraPosition), mirrored = reflect(look, vec3(0.0, 1.0, 0.0));
      outgoingLight += river * (0.04 + 0.96 * pow(1.0 - abs(look.y), 4.0)) * horizonColor(towardsSun(mirrored)) * mix(1.0, 0.55, clamp(mirrored.y * 2.0, 0.0, 1.0));
    }
    #include <opaque_fragment>`);
