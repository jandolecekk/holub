import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SlowMotion } from '../src/game/slow-motion.ts';

const run = (slow: SlowMotion, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) slow.update(1 / 60); return slow.pace; };
test('time slows quickly, comes back and is not stretched again at once', () => {
  const slow = new SlowMotion();
  slow.strike(); assert.ok(run(slow, 0.4) < 0.35); assert.equal(run(slow, 2), 1);
  slow.strike(); assert.equal(run(slow, 0.4), 1);
  run(slow, 14); slow.strike(); assert.ok(run(slow, 0.4) < 0.35);
});
