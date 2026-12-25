import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HEADING, onStage } from '../src/game/stage/place.ts';
import { forScreen, SHOTS, wordsBelow } from '../src/game/stage/shots.ts';
import { SUN } from '../src/world/atmosphere.ts';

/** What the title has to show, in city metres. */
const CASTLE = [-905, 125, -490], BRIDGE = [-200, 14, 0], pigeon = onStage(0, 0.18, 0);
/** Where a point lands in a window: 0 to 1 from the left and from the top. */
function title(width: number, height: number) {
  const { right, up, back, yaw, pitch, fov, aside, lift } = forScreen(SHOTS.title, width, height), camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 1e6), eye = onStage(right, up, -back);
  camera.position.set(eye.x, eye.y, eye.z);
  camera.rotation.set(THREE.MathUtils.degToRad(pitch), -(HEADING + THREE.MathUtils.degToRad(yaw)), 0, 'YXZ');
  camera.setViewOffset(width, height, -aside * width, lift * height, width, height);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const at = (x: number, y: number, z: number) => { const p = new THREE.Vector3(x, y, z).project(camera); return { x: (p.x + 1) / 2, y: (1 - p.y) / 2 }; };
  return { sun: at(eye.x + SUN.x * 1e5, eye.y + SUN.y * 1e5, eye.z + SUN.z * 1e5), castle: at(CASTLE[0], CASTLE[1], CASTLE[2]), bridge: at(BRIDGE[0], BRIDGE[1], BRIDGE[2]), pigeon: at(pigeon.x, pigeon.y, pigeon.z) };
}

test('sun, Castle, bridge and pigeon are in the free part of the title in every window', () => {
  const cut: string[] = [];
  for (let height = 380; height <= 1400; height += 60) for (let width = 340; width <= height * 2.4; width += 40) {
    const below = wordsBelow(width, height), words = below ? 0 : Math.max(0.46, Math.min(0.55, 442 / width)); // very small ones are full of words
    for (const [name, { x, y }] of Object.entries(title(width, height))) {
      const where = `${name} at ${x.toFixed(2)}, ${y.toFixed(2)} in ${width} x ${height}`;
      // The bridge may begin under the words, where they fade out.
      const fits = x > words - (name === 'bridge' ? 0.12 : 0) && x < 0.985 && y > (below ? 0.095 : 0.12) && y < (below ? 0.46 : 0.8);
      if (!fits) cut.push(where);
    }
  }
  assert.equal(cut.length, 0, cut.join('\n'));
});
test('the picture changes smoothly with the shape of the window', () => {
  for (const limit of [(w: number) => wordsBelow(w, 1000), (w: number) => !wordsBelow(w, 1000)]) {
    let before: number | null = null;
    for (let width = 340; width < 2400; width += 5) {
      if (!limit(width)) { before = null; continue; }
      const { fov } = forScreen(SHOTS.title, width, 1000);
      if (before !== null) assert.ok(Math.abs(fov - before) < 1, `${width}: ${before} to ${fov}`);
      before = fov;
    }
  }
});
