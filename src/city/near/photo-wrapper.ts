/**
 * TEMPORARY, delete this file once `PhotoMesh` has a `cut(map)` of its own (see load.ts).
 * Cuts the photographed mesh where the near city replaces it, from outside: tiles away from the near city keep their plain material.
 */
import * as THREE from 'three';
import type { PhotoMesh, TileMaterial } from '../photo/photo-mesh.ts';
import type { Tile } from '../photo/tree.ts';
import { cutGlsl, cutUniforms, ditherGlsl, type CutMap } from './cut.ts';

type Factory = (tile: Tile, texture: THREE.Texture) => TileMaterial;

export function giveWay(make: Factory, map: CutMap): Factory {
  const uniforms = cutUniforms(map);
  return (tile, texture) => {
    const made = make(tile, texture), { material } = made, { center, radius } = tile;
    if (!map.touches(center.clone().subScalar(radius), center.clone().addScalar(radius))) return made;
    const before = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${cutGlsl}\n${ditherGlsl}\nvoid main() {
        vec3 cut = cutAt(vWorld);
        if (vWorld.y > cut.x && vWorld.y < cut.y && nearDither() < cut.z) discard;`);
    };
    material.customProgramCacheKey = () => `${key}-near`;
    return made;
  };
}

/** The rough shapes that throw the photo's shadows go as well, otherwise they shade the clean surfaces below them. */
export function giveWayInShadow(photo: PhotoMesh, map: CutMap) {
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, cutUniforms(map));
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = (modelMatrix * vec4(position, 1.0)).xyz;');
    // They are up to a metre or two off the finer photo the cut was measured on.
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `varying vec3 vCut;\n${cutGlsl}\nvoid main() {
      vec3 cut = cutAt(vCut);
      if (cut.x < cut.y && vCut.y > cut.x - 1.5 && vCut.y < cut.y + 1.5 && cut.z > 0.5) discard;`);
  };
  depth.customProgramCacheKey = () => 'near-cut-depth';
  const low = new THREE.Vector3(), high = new THREE.Vector3();
  photo.addEventListener('childadded', ({ child }) => {
    // Layers are set after adding; a caster is known by its plain material.
    const mesh = child as THREE.Mesh, ball = mesh.geometry?.boundingSphere;
    if (!ball || !(mesh.material as THREE.MeshBasicMaterial).isMeshBasicMaterial) return;
    if (map.touches(low.copy(mesh.position).subScalar(ball.radius), high.copy(mesh.position).addScalar(ball.radius))) mesh.customDepthMaterial = depth;
  });
}
