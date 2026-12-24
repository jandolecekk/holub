import * as THREE from 'three';

export interface Placement { x: number; y: number; z: number; turn: number; scale: number; stretch?: number; color?: THREE.Color }
export interface Level { geometry: THREE.BufferGeometry; material: THREE.Material; shadow: boolean; from: number }

/** Many copies of a few shapes, grouped by area so far groups are drawn simply, or not at all beyond `end`. */
export function scatter(places: Placement[], levels: Level[], area: number, end = Infinity): THREE.Group {
  const groups = new Map<string, Placement[]>();
  for (const p of places) {
    const key = `${Math.floor(p.x / area)},${Math.floor(p.z / area)}`, list = groups.get(key);
    if (list) list.push(p); else groups.set(key, [p]);
  }
  const result = new THREE.Group(), matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const list of groups.values()) {
    const lod = new THREE.LOD(), middle = new THREE.Vector3();
    for (const p of list) middle.add(new THREE.Vector3(p.x, p.y, p.z));
    lod.position.copy(middle.divideScalar(list.length));
    for (const level of levels) {
      const mesh = new THREE.InstancedMesh(level.geometry, level.material, list.length);
      list.forEach((p, i) => {
        matrix.compose(new THREE.Vector3(p.x, p.y, p.z).sub(lod.position), turn.setFromAxisAngle(up, p.turn), new THREE.Vector3(p.scale, p.scale * (p.stretch ?? 1), p.scale));
        mesh.setMatrixAt(i, matrix);
        if (p.color) mesh.setColorAt(i, p.color);
      });
      mesh.castShadow = level.shadow; mesh.receiveShadow = level.shadow;
      mesh.computeBoundingSphere();
      lod.addLevel(mesh, level.from);
    }
    if (end < Infinity) lod.addLevel(new THREE.Object3D(), end);
    result.add(lod);
  }
  return result;
}
