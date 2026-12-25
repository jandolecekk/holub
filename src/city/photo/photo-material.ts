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

export type Kind = 'whole' | 'cut' | 'carved';

/** What one tile adds to the materials that all tiles share. */
export interface TileLook {
  /** 16 x 16 squares of ground, one byte each: 0 hidden, 1 to 100 coming in, 101 to 200 going out, 255 shown. */
  cells: Uint32Array;
  /** The river needs the cut material even when every square is shown. */
  wet: boolean;
  /** Finds out whether the cut map touches this tile. */
  carve(): void;
  /** Is something built anew showing on this tile right now? */
  open(): boolean;
  /** Right before the tile is drawn with a material of this kind. */
  dress(kind: Kind): void;
}
/** The paint for all tiles. */
export interface TilePaint {
  /**
   * `whole`: a tile that is shown whole. Without `discard` graphics cards skip whatever is hidden behind something else.
   * `cut`: with pieces missing for finer tiles, a fade or the river. `carved`: also with room for what is built anew.
   */
  materials: Record<Kind, THREE.Material>;
  /** Sends the photo of a tile to the graphics card and gets the tile ready to be drawn. */
  look(tile: Tile, map: THREE.Texture): TileLook;
  carve(map: CutMap | null): void;
  /** Before every picture. */
  begin(): void;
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
const carveUniforms = (map: CutMap | null) => ({ uCutRange: { value: map?.range ?? null }, uCutShow: { value: map?.show ?? null }, uCutGrid: { value: new THREE.Vector3(map?.x, map?.z, map?.step) }, uCutCell: { value: new THREE.Vector2(map?.showColumn, map?.showRow) } });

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
export function photoMaterial(world: PhotoSurroundings, grid: Grid, packed: boolean, renderer: THREE.WebGLRenderer): TilePaint {
  const shared = {
    uSize: { value: world.size }, uFarSize: { value: world.farSize }, uTerrain: { value: world.terrain },
    uOpen: { value: world.openWater }, uWater: { value: world.water }, uArches: { value: world.arches }, uFarWater: { value: world.farWater }, uNoise: { value: noiseTexture() },
    uGrid: { value: new THREE.Vector4(Math.cos(grid.angle), Math.sin(grid.angle), grid.u, grid.v) },
    // Different for each tile. As arrays, because three.js remembers the last value of anything else.
    uCells: { value: new Uint32Array(64) }, uPlace: { value: new Float32Array(4) },
  }, carving = carveUniforms(null), cos = Math.cos(grid.angle), sin = Math.sin(grid.angle);
  const make = (kind: Kind) => {
    // Lambert: the sky light comes from src/world, more cheaply than from the environment picture.
    const material = new THREE.MeshLambertMaterial({ map: placeholder(packed), side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, carving);
      shader.vertexShader = vertexText(shader.vertexShader); shader.fragmentShader = fragmentText(shader.fragmentShader, kind, packed);
    };
    material.customProgramCacheKey = () => `photo-${kind}`;
    return material;
  };
  const materials = { whole: make('whole'), cut: make('cut'), carved: make('carved') };
  /** Whose shader the graphics card holds right now. */
  let active: Kind | null = null, cuts: CutMap | null = null;

  return {
    materials,
    begin() { active = null; },
    carve(map) {
      cuts = map;
      const next = carveUniforms(map);
      for (const key of Object.keys(next) as (keyof typeof next)[]) carving[key].value = next[key].value;
    },
    look(tile, map) {
      renderer.initTexture(map);
      const side = grid.side * 2 ** (10 - tile.depth), cells = new Uint32Array(64);
      // The square of the tile seen from above, as a rectangle along the axes of the game.
      const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => { const u = grid.u + (tile.column + a) * side, v = grid.v + (tile.row + b) * side; return [u * cos - v * sin, -(u * sin + v * cos)]; });
      const xs = corners.map((c) => c[0]), zs = corners.map((c) => c[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const wet = world.wet(x0 - 2, z0 - 2, x1 + 2, z1 + 2), place = new Float32Array([tile.column * side, tile.row * side, side, wet ? 1 : 0]);
      const low = new THREE.Vector3(x0, tile.center.y - tile.radius, z0), high = new THREE.Vector3(x1, tile.center.y + tile.radius, z1);
      let near: CutMap | null = null;
      return {
        cells, wet,
        carve() { near = cuts?.touches(low, high) ? cuts : null; },
        open() {
          if (!near) return false;
          const { data, width, height } = near.show.image as { data: Uint8Array; width: number; height: number };
          for (let r = Math.max(0, Math.floor(z0 / CELL) - near.showRow); r <= Math.min(height - 1, Math.floor(z1 / CELL) - near.showRow); r++) for (let c = Math.max(0, Math.floor(x0 / CELL) - near.showColumn); c <= Math.min(width - 1, Math.floor(x1 / CELL) - near.showColumn); c++) if (data[r * width + c]) return true;
          return false;
        },
        /**
         * three.js sets every uniform again when the material changes, which for hundreds of tiles took most of the time
         * on the main thread. They share one material instead: it is filled in here for the first tile, and for the ones
         * right after it, where three.js sees no change, only what differs is sent.
         */
        dress(kind) {
          const material = materials[kind];
          material.map = map; shared.uCells.value = cells; shared.uPlace.value = place;
          if (active === kind) {
            const gl = renderer.getContext() as WebGL2RenderingContext, { currentProgram } = renderer.properties.get(material) as { currentProgram: { getUniforms(): { map: Record<string, { addr: WebGLUniformLocation; cache: number[] }> } } }, at = currentProgram.getUniforms().map;
            renderer.state.bindTexture(gl.TEXTURE_2D, (renderer.properties.get(map) as { __webglTexture: WebGLTexture }).__webglTexture, gl.TEXTURE0 + at.map.cache[0]);
            if (at.uCells) gl.uniform4uiv(at.uCells.addr, cells);
            if (at.uPlace) gl.uniform4fv(at.uPlace.addr, place);
          }
          active = kind;
        },
      };
    },
  };
}

/** Tells three.js what kind of photo to expect before the first one is here. */
function placeholder(packed: boolean) {
  const map = packed ? new THREE.CompressedTexture([{ data: new Uint8Array(8), width: 4, height: 4 }], 4, 4, THREE.RGBA_S3TC_DXT1_Format) : new THREE.DataTexture(new Uint8Array(4), 1, 1);
  map.colorSpace = packed ? THREE.SRGBColorSpace : THREE.NoColorSpace; map.needsUpdate = true;
  return map;
}

const vertexText = (text: string) => text
  .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vUp;')
  .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz; vUp = normal;');

/** Makes room for finer tiles, for the river and for pieces built anew. */
const cutGlsl = `
  vec2 spot = vec2(vWorld.x * uGrid.x - vWorld.z * uGrid.y, -vWorld.z * uGrid.x - vWorld.x * uGrid.y) - uGrid.zw - uPlace[0].xy;
  ivec2 cell = clamp(ivec2(floor(spot / uPlace[0].z * 16.0)), ivec2(0), ivec2(15));
  uint state = (uCells[cell.y][cell.x >> 2] >> uint((cell.x & 3) * 8)) & 255u;
  if (state == 0u) discard;
  if (state < 255u) {
    // While two tiles change places both look at the same dots, so one of them always draws.
    float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) * 100.0;
    if (state <= 100u ? dots >= float(state) : dots < float(state) - 100.0) discard;
  }
  if (uPlace[0].w > 0.5 && inCity) {
    ground = vWorld.y - textureLod(uTerrain, cityUv, 0.0).r;
    // The river is drawn on its own, so the photographed crust of it is cut out.
    if (textureLod(uOpen, cityUv, 0.0).r > 0.5 && ground < 30.0) discard;
    if (vWorld.y < textureLod(uArches, cityUv, 0.0).r) discard;
  }`;

const fragmentText = (text: string, kind: Kind, packed: boolean) => text
  .replace('#include <common>', `#include <common>
    uniform sampler2D uTerrain, uOpen, uArches, uWater, uFarWater, uNoise; uniform vec2 uSize, uFarSize; varying vec3 vWorld; varying vec3 vUp;
    uniform highp uvec4 uCells[16]; uniform vec4 uGrid; uniform vec4 uPlace[1];
    ${kind === 'carved' ? carveGlsl : ''}
    float river = 0.0, ground = 1000.0; vec3 bump = vec3(0.0);`)
  .replace('void main() {', `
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
    if (uPlace[0].w > 0.5 && inCity && bright < 0.02 && ground < 2.6 && textureLod(uWater, vec2(cityUv.x, 1.0 - cityUv.y), 0.0).r > 0.5) discard;` : ''}
    if (!inCity) river = smoothstep(0.4, 0.6, textureLod(uFarWater, vec2(vWorld.x / uFarSize.x + 0.5, 0.5 - vWorld.z / uFarSize.y), 0.0).r);
    diffuseColor.rgb = mix(plainPhoto(photo, normalize(vUp) * (gl_FrontFacing ? 1.0 : -1.0)), vec3(0.02, 0.03, 0.028), river);
    diffuseColor.rgb = grain(diffuseColor.rgb, normalize(vUp), pixel, cityUv, inCity);`)
  .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    vec3 facing = normalize(vUp) * faceDirection;
    normal = normalize(normal + (viewMatrix * vec4(bump, 0.0)).xyz);
    if (river > 0.5) { facing = vec3(0.0, 1.0, 0.0); normal = normalize((viewMatrix * vec4(facing, 0.0)).xyz); }`)
  // The light of the sky comes from eveningLight() in src/world, the same for every part of the city.
  .replace('#include <lights_fragment_maps>', '')
  .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
    reflectedLight.indirectDiffuse += eveningLight(vWorld, facing, -1.0) * diffuseColor.rgb;`)
  .replace('#include <opaque_fragment>', `
    if (river > 0.0) {
      vec3 look = normalize(vWorld - cameraPosition), mirrored = reflect(look, vec3(0.0, 1.0, 0.0));
      outgoingLight += river * (0.04 + 0.96 * pow(1.0 - abs(look.y), 4.0)) * horizonColor(towardsSun(mirrored)) * mix(1.0, 0.55, clamp(mirrored.y * 2.0, 0.0, 1.0));
    }
    #include <opaque_fragment>`);
