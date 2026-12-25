/** Checks bodies and motions from the real people.bin. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BONES, clips, FRAMES, type Motion } from '../src/life/motions.ts';
import { readCast } from '../src/life/person-model.ts';

const file = readFileSync(new URL('../public/data/people.bin', import.meta.url));
const cast = readCast(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
/** Where a joint is in one frame of a motion. */
function joint(body: number, motion: Motion, frame: number, name: (typeof BONES)[number]) {
  const b = BONES.indexOf(name), at = ((body * FRAMES + clips[motion].from + frame) * BONES.length + b) * 12, m = cast.poses, [x, y, z] = cast.bodies[body].joints[b];
  return [0, 4, 8].map((r) => m[at + r] * x + m[at + r + 1] * y + m[at + r + 2] * z + m[at + r + 3]);
}

test('eighteen grown-ups in three levels of detail', () => {
  assert.equal(cast.bodies.length, 18);
  for (const b of cast.bodies) { assert.ok(b.tall > 1.55 && b.tall < 1.95, `${b.id} ${b.tall}`); assert.ok(b.levels[0].indices > b.levels[1].indices * 2 && b.levels[1].indices > b.levels[2].indices * 2); }
});
test('nobody sinks into the ground or floats while standing and walking', () => {
  cast.bodies.forEach((body, i) => {
    const ankle = body.joints[BONES.indexOf('foot.L')][1];
    for (const motion of ['walk', 'idle', 'photo', 'look', 'angry', 'umbrella' as never].filter((m) => m in clips) as Motion[]) for (let f = 0; f < clips[motion].frames; f++) {
      const low = Math.min(joint(i, motion, f, 'foot.L')[1], joint(i, motion, f, 'foot.R')[1]);
      assert.ok(low > ankle - 0.02 && low < ankle + 0.12, `${body.id} ${motion} ${f}: ${low} vs ${ankle}`);
    }
  });
});
test('steps have a natural length', () => {
  for (const s of cast.strides) { assert.ok(s.walk! > 0.7 && s.walk! < 1.4, `${s.walk}`); assert.ok(s.run! > s.walk! * 1.3, `${s.run}`); }
});
test('the fist goes up, the phone is in front of the face, guests sit', () => {
  cast.bodies.forEach((body, i) => {
    const head = body.joints[BONES.indexOf('head')][1];
    assert.ok(joint(i, 'angry', 6, 'hand.R')[1] > head);
    const phone = joint(i, 'photo', 0, 'hand.R'); assert.ok(phone[2] < -0.2 && phone[1] > 1);
    assert.ok(joint(i, 'sit', 0, 'pelvis')[1] < 0.6);
  });
});
