import * as THREE from 'three';
import type { Setup } from '../harness.ts';
import { hidePhoto } from './cut.ts';
import { buildFacades } from './facades.ts';
import { buildGround } from './ground.ts';

/**
 * Technique B: the simple city model near the camera, painted straight on from the photo mesh, with modelled windows
 * and drawn cobbles.
 *   r=120      metres that are rebuilt          texel=0.03  finest dot of a wall in metres
 *   exp=1.15   exposure (the game has 0.9)      photo=0     hides every bit of photo mesh: shows what the model lacks
 *   keep=0     does not keep statues, trees     only=facades | ground   one part alone
 *   all        paints also what is out of view  bake=1      saves the atlases, for their real size
 */
export const setup: Setup = async (ctx) => {
  const params = new URLSearchParams(location.search), number = (name: string, usual: number) => Number(params.get(name) ?? usual);
  const centre = ctx.camera.position.clone(), radius = number('r', 120), only = params.get('only');
  const facades = only === 'ground' ? null : await buildFacades(ctx, centre, radius);
  const ground = only === 'facades' ? null : await buildGround(ctx, centre, radius);
  const parts = new THREE.Group();
  if (facades) parts.add(facades.group);
  if (ground) parts.add(ground.group);
  ctx.scene.add(parts);
  if (params.get('photo') === '0') for (const tile of ctx.tiles) tile.visible = false;
  else hidePhoto(ctx, centre, radius, facades?.faces ?? [], ground?.paved ?? (() => null), ground?.onBridge ?? (() => false), params.get('keep') !== '0');
  ctx.renderer.toneMappingExposure = number('exp', 1.15);
  if (facades && params.has('bake')) await ctx.save(`b-${ctx.spot.name}-note.json`, JSON.stringify(facades.note));
};
