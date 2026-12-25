/** City pigeons on a made-up city: streets every 60 m with blocks of flat-roofed houses between them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startFlight, type Flight } from '../src/pigeon/flight.ts';
import { birdGeometry, BIRDS, FlockSim, type Bird, type Burst } from '../src/life/flock.ts';
import { Footing, type Heights } from '../src/life/footing.ts';
import type { WalkNet } from '../src/life/layout.ts';
import { seeded } from '../src/life/random.ts';

const SIZE = 1200;
const block = (v: number) => { const at = ((v % 60) + 60) % 60; return at >= 20; };
const ground = (x: number, z: number) => Math.sin(x / 90) * 2 + Math.cos(z / 70);
const heights: Heights = {
  width: SIZE, depth: SIZE, ground,
  // Steps of 1 m, like the real thing.
  surface: (x, z) => { const cx = Math.floor(x) + 0.5, cz = Math.floor(z) + 0.5, base = ground(cx, cz); return block(cx) && block(cz) ? 18 + ((Math.floor(cx / 60) * 7 + Math.floor(cz / 60) * 3) % 5) : Math.max(base, ground(x, z)); },
};
const footing = new Footing(heights, { outer: [], inner: [] });
const net: WalkNet = { walks: [{ kind: 'street', line: [], length: 0 }, { kind: 'path', line: [], length: 0 }], starts: [], joins: new Map() };
for (let v = -540; v <= 540; v += 60) for (let u = -540; u <= 540; u += 4) for (const [x, z] of [[v + 10, u], [u, v + 10]]) net.starts.push({ walk: 0, distance: 0, x, z, weight: 1 });

const player = (x: number, y: number, z: number, speed = 0, perched = false): Flight => ({ ...startFlight(x, y, z, 0), speed, perched });
const HIGH = 150;
function start(seed = 1) {
  const sim = new FlockSim(net, footing, heights, seeded(seed)), bursts: Burst[] = [], me = player(0, HIGH, 0, 0);
  sim.onBurst = (at) => bursts.push(at);
  sim.update(0, me);
  return { sim, bursts, me };
}
const run = (sim: FlockSim, me: Flight, seconds: number, each?: (time: number) => void, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) { sim.update(dt, me); each?.(t); } };
const top = (b: Bird) => heights.surface(b.x, b.z);
const onGround = (b: Bird) => b.state === 'sit' || b.state === 'wait';
/** A flat fast pass over the first group. */
function pass(sim: FlockSim, me: Flight, above: number, speed = 16) {
  const { x, z } = sim.birds[0], y = top(sim.birds[0]) + above;
  for (let s = -40; s < 40; s += speed / 60) { me.x = x; me.z = z - s; me.y = y; me.speed = speed; sim.update(1 / 60, me); }
}
const numbers = (b: Bird) => Object.values(b).filter((v): v is number => typeof v === 'number');

test('every group finds a place, some on roofs, and all birds stand on the surface with room between them', () => {
  const { sim, me } = start();
  assert.equal(sim.birds.length, BIRDS);
  assert.ok(sim.birds.every((b) => b.shown));
  const roofs = sim.birds.filter((b) => b.y - ground(b.x, b.z) > 6).length;
  assert.ok(roofs > 20 && roofs < 60, `${roofs} on roofs`);
  let walked = 0, pecked = 0;
  run(sim, me, 40, () => {
    for (const b of sim.birds) {
      assert.equal(b.state, 'sit');
      assert.ok(Math.abs(b.y - top(b)) < 1e-9, `${b.y} on ${top(b)}`);
      if (b.y - ground(b.x, b.z) < 6) assert.ok(footing.open(b.x, b.z, 0.3));
      if (b.act === 'walk') walked++;
      if (b.peck > 0.8) pecked++;
    }
  });
  assert.ok(walked > 1000 && pecked > 1000, `${walked} ${pecked}`);
  sim.birds.forEach((a, i) => sim.birds.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.349)));
});

test('a fast low pass makes the group take off once, a pass high above does not', () => {
  const far = start();
  pass(far.sim, far.me, 25);
  assert.equal(far.bursts.length, 0);
  const near = start();
  pass(near.sim, near.me, 4);
  assert.ok(near.bursts.length >= 1);
  assert.equal(near.bursts[0].count, 18);
  assert.ok(near.sim.birds.slice(0, 18).every((b) => b.state === 'fly'));
  assert.equal(near.bursts.filter((b) => Math.hypot(b.x - near.bursts[0].x, b.z - near.bursts[0].z) < 20).length, 1);
});

test('the wave starts with the nearest bird and is over in 0.35 s', () => {
  const { sim, me } = start(), first = sim.birds.slice(0, 18), { x, z } = first[3];
  const order = [...first].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  sim.scare(x, first[3].y, z, 1);
  const left = new Map<Bird, number>();
  run(sim, me, 0.5, (t) => { for (const b of first) if (b.state === 'fly' && !left.has(b)) left.set(b, t); });
  assert.equal(left.size, 18);
  const mean = (list: Bird[]) => list.reduce((sum, b) => sum + left.get(b)!, 0) / list.length;
  assert.ok(mean(order.slice(0, 6)) + 0.08 < mean(order.slice(12)));
  assert.ok(Math.max(...left.values()) < 0.4);
});

test('scare reaches only the groups within its radius', () => {
  const { sim, bursts } = start(), b = sim.birds[0];
  sim.scare(b.x, b.y + 30, b.z, 10);
  assert.equal(bursts.length, 0);
  sim.scare(b.x, b.y, b.z, 10);
  assert.equal(bursts.length, 1);
  sim.scare(b.x, b.y, b.z, 10);
  assert.equal(bursts.length, 1);
});

test('nobody flies through roofs, everybody is back within 25 s, and numbers stay numbers', () => {
  for (const [seed, dt] of [[1, 1 / 60], [2, 1 / 60], [3, 1 / 30], [4, 0.1], [5, 0.1], [6, 1 / 144]]) {
    const { sim, me } = start(seed);
    for (const b of sim.birds) sim.scare(b.x, b.y, b.z, 3);
    let highest = 0, flew = 0;
    run(sim, me, 25, (t) => {
      for (const b of sim.birds) {
        assert.ok(numbers(b).every(Number.isFinite));
        assert.ok(b.y >= top(b) - 1e-6, `${b.state} under the surface`);
        if (b.state === 'fly' && b.age > 1) { flew++; assert.ok(b.y >= top(b) + 1, `${b.y - top(b)} over the surface after ${t} s`); assert.ok(Math.hypot(b.vx, b.vz) < 15.5); }
        highest = Math.max(highest, b.y - top(b));
      }
      if (t < 6) assert.ok(sim.birds.some((b) => !onGround(b)));
    }, dt);
    assert.ok(flew > 1000 && highest > 8 && highest < 60, `${flew} ${highest}`);
    assert.ok(sim.birds.every((b) => b.state === 'sit' && Math.abs(b.y - top(b)) < 1e-9), `seed ${seed}`);
  }
});

test('birds move smoothly: no jumps in the air or at touchdown', () => {
  const { sim, me } = start(7);
  for (const b of sim.birds) sim.scare(b.x, b.y, b.z, 3);
  let before = sim.birds.map((b) => ({ ...b })), worst = 0;
  run(sim, me, 25, () => { sim.birds.forEach((b, i) => { worst = Math.max(worst, Math.hypot(b.x - before[i].x, b.y - before[i].y, b.z - before[i].z)); }); before = sim.birds.map((b) => ({ ...b })); });
  assert.ok(worst < 0.35, `${worst} m in one frame`);
});

test('a flock stays together without birds sitting in each other', () => {
  const { sim, me } = start(3), group = sim.birds.slice(0, 18);
  sim.scare(group[0].x, group[0].y, group[0].z, 3);
  run(sim, me, 5);
  const x = group.reduce((s, b) => s + b.x, 0) / 18, z = group.reduce((s, b) => s + b.z, 0) / 18;
  for (const b of group) assert.ok(Math.hypot(b.x - x, b.z - z) < 25);
  const gaps = group.map((b) => Math.min(...group.filter((o) => o !== b).map((o) => Math.hypot(b.x - o.x, b.y - o.y, b.z - o.z)))).sort((a, b) => a - b);
  assert.ok(gaps[9] > 0.5, `median gap ${gaps[9]}`);
});

test('pause changes nothing', () => {
  const { sim, me } = start();
  sim.scare(sim.birds[0].x, sim.birds[0].y, sim.birds[0].z, 3);
  run(sim, me, 3);
  const before = JSON.stringify(sim.birds);
  for (let i = 0; i < 50; i++) sim.update(0, me);
  assert.equal(JSON.stringify(sim.birds), before);
});

test('a pigeon sitting close by scares nobody, a slow one in the air does', () => {
  const { sim, bursts, me } = start(), b = sim.birds[0];
  Object.assign(me, { x: b.x + 1.5, z: b.z, y: b.y + 0.35, speed: 1, perched: true });
  run(sim, me, 10);
  assert.equal(bursts.length, 0);
  Object.assign(me, { x: b.x + 1, z: b.z, y: b.y + 2, speed: 7, perched: false });
  run(sim, me, 0.1);
  assert.equal(bursts.length, 1);
});

test('groups follow the player and never appear within 60 m', () => {
  const { sim, me } = start(9), where = sim.birds.map((b) => [b.x, b.z]);
  let moved = 0;
  for (const b of sim.birds) assert.ok(Math.hypot(b.x, b.z) >= 60);
  me.yaw = Math.PI / 4;
  for (let i = 0; i < 60 * 30; i++) {
    me.x += Math.sin(me.yaw) * 0.35; me.z -= Math.cos(me.yaw) * 0.35; me.speed = 21;
    if (Math.abs(me.x) > 380 || Math.abs(me.z) > 380) me.yaw += 0.05;
    sim.update(1 / 60, me);
    sim.birds.forEach((b, k) => {
      if (Math.hypot(b.x - where[k][0], b.z - where[k][1]) > 3) { moved++; assert.ok(Math.hypot(b.x - me.x, b.z - me.z) >= 60); }
      where[k] = [b.x, b.z];
    });
  }
  assert.ok(moved > 100, `${moved} moved`);
  assert.ok(sim.birds.every((b) => Math.hypot(b.x - me.x, b.z - me.z) < 245));
});

test('the model is small, right-sized, and its faces look the same way as its normals', () => {
  const g = birdGeometry(), index = g.index!, triangles = index.count / 3;
  assert.ok(triangles >= 150 && triangles <= 260, `${triangles}`);
  for (const [place, facing] of [['position', 'normal'], ['aFold', 'aFoldNormal']]) {
    const p = g.attributes[place], n = g.attributes[facing], v = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)];
    const xs = Array.from({ length: p.count }, (_, i) => p.getX(i)), zs = Array.from({ length: p.count }, (_, i) => p.getZ(i));
    const wide = Math.max(...xs) - Math.min(...xs), long = Math.max(...zs) - Math.min(...zs);
    assert.ok(Math.abs(long - 0.32) < 0.01, `${long} long`);
    assert.ok(place === 'aFold' ? wide > 0.11 && wide < 0.15 : Math.abs(wide - 0.65) < 0.01, `${wide} wide`);
    let wrong = 0;
    for (let t = 0; t < index.count; t += 3) {
      const ids = [0, 1, 2].map((k) => index.getX(t + k)), [a, b, c] = ids.map(v), u = b.map((q, k) => q - a[k]), w = c.map((q, k) => q - a[k]);
      const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const mean = [n.getX(ids[0]) + n.getX(ids[1]) + n.getX(ids[2]), n.getY(ids[0]) + n.getY(ids[1]) + n.getY(ids[2]), n.getZ(ids[0]) + n.getZ(ids[1]) + n.getZ(ids[2])];
      if (face[0] * mean[0] + face[1] * mean[1] + face[2] * mean[2] < -1e-9) wrong++;
    }
    assert.equal(wrong, 0, `${place}: ${wrong} faces are inside out`);
  }
});
