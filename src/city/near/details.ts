import * as THREE from 'three';
import { KINDS, type Kind } from './format.ts';

/** Files in near/detail, made by scripts/near/details.mjs, in the order of the texture. */
export const LAYERS = ['setts', 'blocks', 'stone', 'plaster', 'rooftile', 'slate', 'wood'] as const;
export const DETAIL_SIDE = 512;

/**
 * How a kind looks up close: detail layer, metres one repeat covers, strength of its brightness and relief, roughness without detail,
 * mirror. `until`: metres one screen pixel may cover before the detail is gone, 0.04 when not given.
 * `lit`: it shines by itself, always, as strongly as this.
 */
export interface Look { layer: (typeof LAYERS)[number] | null; metres: number; light: number; relief: number; rough: number; mirror: number; until?: number; lit?: number }
export const LOOKS: Record<Kind, Look> = {
  plaster: { layer: 'plaster', metres: 2.0, light: 0.9, relief: 1.0, rough: 0.92, mirror: 0 },
  sandstone: { layer: 'blocks', metres: 2.4, light: 0.55, relief: 0.7, rough: 0.9, mirror: 0 },
  darkstone: { layer: 'blocks', metres: 2.4, light: 0.8, relief: 0.9, rough: 0.88, mirror: 0 },
  cobble: { layer: 'setts', metres: 2.3, light: 1, relief: 1.1, rough: 0.6, mirror: 0, until: 0.14 },
  slab: { layer: 'stone', metres: 1.7, light: 0.7, relief: 0.4, rough: 0.7, mirror: 0 },
  rooftile: { layer: 'rooftile', metres: 1.8, light: 0.7, relief: 0.8, rough: 0.85, mirror: 0 },
  slate: { layer: 'slate', metres: 2.2, light: 0.5, relief: 0.8, rough: 0.7, mirror: 0 },
  copper: { layer: null, metres: 1, light: 0, relief: 0, rough: 0.6, mirror: 0.08 },
  wood: { layer: 'wood', metres: 1.6, light: 0.7, relief: 0.7, rough: 0.75, mirror: 0 },
  metal: { layer: null, metres: 1, light: 0, relief: 0, rough: 0.35, mirror: 0.35 },
  cloth: { layer: null, metres: 1, light: 0, relief: 0, rough: 1, mirror: 0 },
  glass: { layer: null, metres: 1, light: 0, relief: 0, rough: 0.12, mirror: 1 },
  shopglass: { layer: null, metres: 1, light: 0, relief: 0, rough: 0.12, mirror: 1 },
  lamp: { layer: null, metres: 1, light: 0, relief: 0, rough: 0.8, mirror: 0, lit: 0.5 },
  leaves: { layer: null, metres: 1, light: 0, relief: 0, rough: 0.8, mirror: 0 },
};

const n = (v: number) => v.toFixed(3), table = (row: (l: Look) => number[]) => KINDS.map((k) => `vec4(${row(LOOKS[k]).map(n).join(', ')})`).join(', ');
/** Two tables for the vertex shader, one row per kind. */
export const looksGlsl = `
  const vec4 LOOK_A[${KINDS.length}] = vec4[${KINDS.length}](${table((l) => [l.layer ? LAYERS.indexOf(l.layer) : -1, 1 / l.metres, l.light, l.relief])});
  const vec4 LOOK_B[${KINDS.length}] = vec4[${KINDS.length}](${table((l) => [l.rough, l.mirror, l.lit ?? 0, l.until ?? 0.04])});`;

export function detailTexture(layers: Uint8Array<ArrayBuffer>): THREE.DataArrayTexture {
  const texture = new THREE.DataArrayTexture(layers, DETAIL_SIDE, DETAIL_SIDE, LAYERS.length);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  // Uploaded once behind the loading screen, so the graphics card may make the smaller sizes. These are plain numbers, their average is right.
  texture.generateMipmaps = true; texture.anisotropy = 8; texture.needsUpdate = true;
  return texture;
}
