import * as THREE from 'three';
import { facadeMaterial } from './facade-material.ts';
import { createFurniture } from './furniture.ts';
import { createGround } from './ground.ts';
import type { City } from './load.ts';
import { createSurroundings } from './surroundings.ts';
import { createTrees } from './trees.ts';
import type { Facades } from './walls.ts';

export { cityTime } from './time.ts';

export function buildCityMeshes(city: City): THREE.Group {
  const group = new THREE.Group(), size = new THREE.Vector2(city.width, city.depth);
  group.add(
    createWalls(city.facades.buildings, city.ortho, size, false), createWalls(city.facades.bridges, city.ortho, size, true),
    createGround(city), createTrees(city), createFurniture(city), createSurroundings(city),
  );
  return group;
}

/** One mesh per part of town. They share their data, and those out of sight or out of the sun's reach are skipped. */
function createWalls(facades: Facades, ortho: THREE.Texture, size: THREE.Vector2, stone: boolean): THREE.Group {
  const group = new THREE.Group(), material = facadeMaterial(facades, ortho, size, stone);
  for (const { start, count, bounds } of facades.chunks) {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(facades.geometry.attributes)) part.setAttribute(name, attribute);
    part.setDrawRange(start, count);
    part.boundingSphere = bounds;
    const mesh = new THREE.Mesh(part, material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
