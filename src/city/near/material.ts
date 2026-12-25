import * as THREE from 'three';
import { ditherGlsl } from './cut.ts';
import { looksGlsl } from './details.ts';
import { KINDS } from './format.ts';
import { LEAF_EDGE, leafTexture } from './leaves.ts';
import { nearLightDefines, nearLightEnd, nearLightPars, nearLightStart } from './light-glsl.ts';

export interface Shared { uDetail: { value: THREE.Texture }; /** Share of each cell on screen, see cut.ts. */ uOwn: { value: THREE.Texture }; uLeaf: { value: THREE.Texture } }
export const sharedUniforms = (detail: THREE.Texture, own: THREE.Texture): Shared => ({ uDetail: { value: detail }, uOwn: { value: own }, uLeaf: { value: leafTexture() } });

/** Share of windows with a light on, and of shops that are open, out of 255. Estimates that look right at sunset. */
const LIT = 18, OPEN = 153;
/** Rows of setts follow the bridge west of this line and the square east of it, see prototypes/look/d-hybrid. */
const SPLIT = 250, rows = (degrees: number) => `vec2(${Math.cos((degrees * Math.PI) / 180).toFixed(5)}, ${Math.sin((degrees * Math.PI) / 180).toFixed(5)})`;

/** Points of a cell lie between 0 and 1 and the mesh stretches them, so normals must not go through its matrix. */
const attributes = 'attribute vec4 tint; attribute vec4 kind;';
/** A leaf card knows its corners (kind.w = spray * 4 + corner) and gets the pattern of leaves.ts instead of the picture of the file, which would thin out in the distance. Other leaves are the dark inside of a crown, without holes. */
const leafVertex = `
  float leafNote = kind.w; vLeafUv = vec3(0.0, 0.0, 1.0);
  if (leafNote < 200.0) { float spray = floor(leafNote / 4.0), corner = leafNote - spray * 4.0; vLeafUv = vec3((vec2(mod(spray, 2.0), floor(spray / 2.0)) + vec2(corner > 0.5 && corner < 2.5 ? 1.0 : 0.0, corner > 1.5 ? 1.0 : 0.0)) * 0.5, 0.0); }`;
const vertexPars = (leaves: boolean, fades: boolean) => `
  ${attributes}
  varying vec3 vWorld; varying vec3 vTint; varying float vOpen;
  ${leaves ? 'varying vec3 vLeafUv;' : 'varying vec3 vUp; flat varying vec4 vLookA; flat varying vec4 vLookB;'}
  varying vec2 vPageUv;
  ${fades ? 'uniform sampler2D uOwn; flat varying float vShow;' : ''}
  ${leaves ? '' : looksGlsl}
  // The usual short form of the sRGB curve.
  vec3 nearLinear(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }`;

const vertexMain = (leaves: boolean, fades: boolean) => `
  #include <begin_vertex>
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz; vTint = nearLinear(tint.rgb); vOpen = tint.a; vPageUv = uv;
  ${fades ? 'vShow = texelFetch(uOwn, ivec2(kind.yz), 0).r;' : ''}
  ${leaves ? leafVertex : `
  int look = clamp(int(kind.x + 0.5), 0, ${KINDS.length - 1});
  vUp = normal; vLookA = LOOK_A[look]; vLookB = LOOK_B[look];
  // Windows carry a number each: a few have a light on, some brighter than others.
  if (look == ${KINDS.indexOf('glass')} && kind.w < ${LIT.toFixed(1)}) vLookB.z = 0.30 + 0.35 * fract(kind.w * 0.618);
  // An open shop: its number goes on to the fragments, so that no two look the same inside.
  if (look == ${KINDS.indexOf('shopglass')} && kind.w < ${OPEN.toFixed(1)}) { vLookB.z = 0.38 + 0.22 * fract(kind.w * 0.618); vLookB.w = 1.0 + kind.w; }`}`;

const fragmentPars = (leaves: boolean, fades: boolean) => `
  varying vec3 vWorld; varying vec3 vTint; varying float vOpen; varying vec2 vPageUv; uniform sampler2D uPage;
  ${fades ? `flat varying float vShow; ${ditherGlsl}` : ''}
  // The picture is uploaded as plain bytes, which is much faster, and turned into light here.
  vec3 nearLinear(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
  vec3 nearFacing = vec3(0.0, 1.0, 0.0), nearSlope = vec3(0.0); float nearOpen = 1.0, nearRough = 0.9, nearMirror = 0.0, nearLit = 0.0;
  ${leaves ? `varying vec3 vLeafUv; uniform sampler2D uLeaf;` : `
  varying vec3 vUp; flat varying vec4 vLookA; flat varying vec4 vLookB; uniform highp sampler2DArray uDetail;
  const float TURN = 0.19634954, RISE = 0.22439948;
  /** The two directions of a surface the detail lies along: level to the right and up the slope. In steps, so that the pattern does not swirl on round things. */
  void nearPlane(vec3 n, bool setts, out vec3 right, out vec3 up) {
    if (abs(n.y) > 0.92) {
      vec2 way = !setts ? vec2(1.0, 0.0) : vWorld.x < ${SPLIT.toFixed(1)} ? ${rows(103.8)} : ${rows(63)};
      right = vec3(way.x, 0.0, way.y); up = vec3(way.y, 0.0, -way.x); return;
    }
    float t = floor(atan(n.z, n.x) / TURN + 0.5) * TURN, e = floor(asin(clamp(n.y, -1.0, 1.0)) / RISE + 0.5) * RISE;
    right = vec3(sin(t), 0.0, -cos(t)); up = vec3(-cos(t) * sin(e), cos(e), -sin(t) * sin(e));
  }${shopGlsl}`}`;

/** What is seen in an open shop, as a share of its light: bright under the ceiling, goods and people as darker shapes in front, soft at a distance. */
const shopGlsl = `
  float shopInside(vec3 n, float high, float number, float pixel) {
    float along = dot(vWorld, normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-5, 0.0, 0.0))), light = mix(0.22, 1.0, smoothstep(0.05, 0.85, high));
    // Lamps in a row make the light uneven.
    light *= 0.72 + 0.28 * cos(along * 4.2 + number);
    for (int row = 0; row < 2; row++) {
      float wide = row == 0 ? 0.55 : 0.95, at = along / wide + number * (row == 0 ? 0.37 : 0.71), cell = floor(at), chance = fract(sin(cell * 12.9898 + number * 7.13) * 43758.5453);
      float edge = max(0.06, pixel / wide), top = chance * (row == 0 ? 0.62 : 0.42), across = abs(fract(at) - 0.5);
      light *= 1.0 - 0.6 * (1.0 - smoothstep(0.36 - edge, 0.36 + edge, across)) * (1.0 - smoothstep(top - 0.03, top + 0.03, high));
    }
    return light;
  }`;

const solidMain = `
  vec3 toEye = cameraPosition - vWorld;
  nearFacing = normalize(vUp);
  // The builder's normal counts, whichever way the triangle turns. Seen from behind it is a thin thing with two sides.
  if (dot(nearFacing, toEye) < -0.25 * length(toEye)) nearFacing = -nearFacing;
  nearOpen = vOpen; nearRough = vLookB.x; nearMirror = vLookB.y; nearLit = vLookB.z;
  diffuseColor.rgb = vTint * nearLinear(texture2D(uPage, vPageUv).rgb);
  // The glass of a lamp shines; the sun on top of that would make it white.
  if (nearLit > 0.0 && nearMirror == 0.0) diffuseColor.rgb *= 0.25;
  vec3 stepX = dFdx(vWorld), stepY = dFdy(vWorld), bendX = dFdx(vUp), bendY = dFdy(vUp);
  float pixel = sqrt(length(stepX) * length(stepY));
  if (vLookB.w > 0.99) nearLit *= shopInside(nearFacing, vPageUv.y, vLookB.w, pixel);
  if (vLookA.x >= 0.0 && pixel < vLookB.w) {
    float close = 1.0 - smoothstep(vLookB.w * 0.45, vLookB.w, pixel), layer = vLookA.x;
    // Statues and mouldings are carved from one piece: no joints of blocks on what bends within less than about a metre.
    if (layer > 0.5 && layer < 1.5 && length(bendX) + length(bendY) > 1.2 * (length(stepX) + length(stepY))) layer = 2.0;
    vec3 right, up; nearPlane(nearFacing, layer < 0.5, right, up);
    vec4 d = textureGrad(uDetail, vec3(vec2(dot(vWorld, right), -dot(vWorld, up)) * vLookA.y, layer), vec2(dot(stepX, right), -dot(stepX, up)) * vLookA.y, vec2(dot(stepY, right), -dot(stepY, up)) * vLookA.y);
    // Further off the stones blend together: more contrast there keeps them readable for longer. Byte 128 means unchanged.
    float strong = layer < 0.5 ? 1.0 + 1.2 * smoothstep(0.01, 0.06, pixel) : 1.0;
    diffuseColor.rgb *= max(1.0 + (d.z * 1.9922 - 1.0) * vLookA.z * strong * close, 0.12);
    nearSlope = (right * (d.x * 1.9922 - 1.0) + up * (d.y * 1.9922 - 1.0)) * vLookA.w * close;
    nearRough = mix(nearRough, d.w, close);
  }`;

const leafMain = `
  vec4 leaf = texture2D(uLeaf, vLeafUv.xy); vec3 paint = nearLinear(texture2D(uPage, vPageUv).rgb);
  if (vLeafUv.z < 0.5) paint = vec3(leaf.r * 0.8); else leaf.g = max(paint.r, max(paint.g, paint.b)) < 0.02 ? 0.0 : 1.0; // black in a picture is a hole
  if (leaf.g < ${LEAF_EDGE.toFixed(2)}) discard;
  nearFacing = normalize(transformDirectionByInverseViewMatrix(vNormal, viewMatrix)); nearOpen = vOpen;
  diffuseColor.rgb = vTint * paint;`;

const swap = (text: string, from: string, to: string) => { if (!text.includes(from)) throw new Error(`Near city: three.js changed, no ${from}`); return text.replace(from, () => to); };

/** One program for everything solid and one for leaves. `fades` adds the dithered cross-fade, which stops the graphics card from skipping hidden dots; cells that are fully there go without. */
export function nearMaterial(shared: Shared, page: THREE.Texture, leaves: boolean, fades: boolean): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uPage: { value: page } });
    let v = shader.vertexShader, f = shader.fragmentShader;
    v = swap(v, '#include <common>', `#include <common>${vertexPars(leaves, fades)}`);
    v = swap(v, '#include <defaultnormal_vertex>', 'vec3 transformedNormal = (viewMatrix * vec4(objectNormal, 0.0)).xyz;');
    v = swap(v, '#include <begin_vertex>', vertexMain(leaves, fades));
    f = swap(f, '#include <common>', `${nearLightDefines}${leaves ? '#define NEAR_LEAVES\n' : ''}#include <common>${fragmentPars(leaves, fades)}`);
    f = swap(f, '#include <lights_lambert_pars_fragment>', nearLightPars);
    f = swap(f, '#include <map_fragment>', `${leaves ? leafMain : solidMain}${fades ? '\nif (nearDither() >= vShow) discard;' : ''}`);
    f = swap(f, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(nearFacing + nearSlope, 0.0)).xyz);');
    f = swap(f, '#include <lights_lambert_fragment>', nearLightStart);
    f = swap(f, '#include <lights_fragment_end>', nearLightEnd);
    shader.vertexShader = v; shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => `near-${leaves ? 'leaves' : 'solid'}${fades ? '-fades' : ''}`;
  return material;
}

/** Leaves throw shadows with holes. */
export function leafShadow(shared: Shared): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLeaf = shared.uLeaf;
    shader.vertexShader = swap(swap(shader.vertexShader, '#include <common>', `#include <common>\n${attributes} varying vec3 vLeafUv;`), '#include <begin_vertex>', `#include <begin_vertex>${leafVertex}`);
    shader.fragmentShader = swap(swap(shader.fragmentShader, '#include <common>', `#include <common>\nvarying vec3 vLeafUv; uniform sampler2D uLeaf;`), '#include <map_fragment>', `if (vLeafUv.z < 0.5 && texture2D(uLeaf, vLeafUv.xy).g < ${LEAF_EDGE.toFixed(2)}) discard;`);
  };
  material.customProgramCacheKey = () => 'near-leaf-shadow';
  return material;
}
