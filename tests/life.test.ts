import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { startFlight } from '../src/pigeon/flight.ts';
import { fall, GRAVITY, hitBox, hitCylinder, predict, release, type Segment } from '../src/life/ballistics.ts';
import { CityTrace } from '../src/life/city-trace.ts';
import { canEat } from '../src/life/food.ts';
import { drape, Skin } from '../src/life/skin.ts';
import { zone } from '../src/life/statues.ts';
import { Footing } from '../src/life/footing.ts';

const close = (a: number, b: number, within = 0.01) => assert.ok(Math.abs(a - b) < within, `${a} is not close to ${b}`);
const down = (x: number, z: number, from = 10, to = -10): Segment => ({ x0: x, y0: from, z0: z, x1: x, y1: to, z1: z });
const city = (surface: (x: number, z: number) => number = () => 0) => new CityTrace({ width: 200, depth: 200, ground: () => 0, surface }, (x) => x < -50);
const flat = () => city();

test('a dropping inherits the speed and direction of the pigeon', () => {
  const body = release({ ...startFlight(0, 50, 0, Math.PI / 2), speed: 20 });
  close(body.vx, 20); close(body.vz, 0); close(body.vy, 0);
  const diving = release({ ...startFlight(0, 50, 0, 0), speed: 20, pitch: -Math.PI / 6 });
  close(diving.vy, -10); close(diving.vz, -20 * Math.cos(Math.PI / 6));
});
test('a dropping from a sitting pigeon falls straight down', () => {
  const body = release({ ...startFlight(0, 50, 0, 1), perched: true, speed: 12 });
  assert.equal(Math.hypot(body.vx, body.vy, body.vz), 0);
});
test('the fall is the same for long and short steps', () => {
  const coarse = { x: 0, y: 100, z: 0, vx: 12, vy: 3, vz: -4 }, fine = { ...coarse };
  fall(coarse, 2);
  for (let i = 0; i < 200; i++) fall(fine, 0.01);
  close(coarse.x, fine.x); close(coarse.y, fine.y); close(coarse.z, fine.z);
  close(coarse.y, 100 + 6 - 0.5 * GRAVITY * 4);
});
test('the marker shows where the dropping really lands', () => {
  const start = release({ ...startFlight(0, 45, 0, 0.7), speed: 15 }), { trace } = flat();
  const landing = predict(start, trace)!, body = { ...start };
  let hit = null;
  while (!hit) hit = trace(fall(body, 1 / 60));
  close(landing.contact.x, hit.x, 0.1); close(landing.contact.z, hit.z, 0.1); close(landing.contact.y, 0);
  close(landing.seconds, Math.sqrt((2 * start.y) / GRAVITY), 0.02);
});

test('hits a person from above and from the side, and misses next to them', () => {
  const above = hitCylinder(down(0.3, 0), 0, 0, 0.5, 0, 1.8)!;
  close(above.y, 1.8); assert.equal(above.ny, 1);
  const side = hitCylinder({ x0: -5, y0: 1, z0: 0, x1: 5, y1: 1, z1: 0 }, 0, 0, 0.5, 0, 1.8)!;
  close(side.x, -0.5); close(side.nx, -1);
  assert.equal(hitCylinder(down(0.6, 0), 0, 0, 0.5, 0, 1.8), null);
  assert.equal(hitCylinder({ x0: -5, y0: 2, z0: 0, x1: 5, y1: 2, z1: 0 }, 0, 0, 0.5, 0, 1.8), null);
  assert.equal(hitCylinder(down(0, 0, 10, 2), 0, 0, 0.5, 0, 1.8), null);
});
test('hits a turned car where it stands', () => {
  // Long along x, because it faces east.
  assert.ok(hitBox(down(2, 0), 0, 0, 0, Math.PI / 2, 0.9, 1.4, 2.2));
  assert.equal(hitBox(down(0, 2), 0, 0, 0, Math.PI / 2, 0.9, 1.4, 2.2), null);
  const roof = hitBox(down(0, 0), 0, 3, 0, 0.4, 0.9, 1.4, 2.2)!;
  close(roof.y, 4.4); close(roof.ny, 1);
  const side = hitBox({ x0: 5, y0: 0.5, z0: 0, x1: -5, y1: 0.5, z1: 0 }, 0, 0, 0, Math.PI / 2, 0.9, 1.4, 2.2)!;
  close(side.x, 2.2); close(side.nx, 1);
});
test('lands on a sloping roof, before the ground', () => {
  const { trace } = city((x, z) => (x < 0 && Math.abs(z) <= 10 ? 10 + z / 2 : 0)), hit = trace(down(-5, 0, 30, -5))!;
  close(hit.y, 10); close(hit.ny, Math.cos(Math.atan(0.5)), 0.03); assert.ok(hit.nz < 0);
  close(trace(down(40, 40, 30, -5))!.y, 0);
});
test('a wall stops a fast dropping and faces it', () => {
  const { trace } = city((x) => (x > 10 ? 20 : 0)), hit = trace({ x0: 8, y0: 6, z0: 0, x1: 12, y1: 5, z1: 0 })!;
  close(hit.x, 10, 0.5); close(hit.nx, -1); close(hit.ny, 0);
});
test('finds the exact surface and cuts the stain to its shape', () => {
  // A ridge: two roof planes that meet at x = 0. The height field is half a metre off.
  const ridge = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-9, 1, -9, -9, 1, 9, 0, 10, 0, 9, 1, 9, 9, 1, -9, 0, 10, 0, 0, 10, 0, -9, 1, 9, 9, 1, 9, 0, 10, 0, 9, 1, -9, -9, 1, -9], 3));
  const scene = new THREE.Scene(), life = new THREE.Group(); scene.add(new THREE.Mesh(ridge, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), life);
  scene.updateMatrixWorld();
  const guess = { t: 0, x: -3, y: 7.5, z: 0, nx: 0, ny: 1, nz: 0, water: false }, patch = new Skin(scene, life).patch(guess, new THREE.Vector3(0, -1, 0), 1)!;
  close(patch.point.y, 7); assert.ok(patch.normal.x < -0.5 && patch.normal.y > 0.5);
  const stain = drape(patch, new THREE.Vector3(0.707, 0.707, 0), 1);
  assert.ok(stain.length >= 6 * 5);
  for (let i = 0; i < stain.length; i += 5) { close(stain[i + 1], 10 + stain[i], 0.05); assert.ok(stain[i + 3] > -0.001 && stain[i + 3] < 1.001); }
  const top = new Skin(scene, life).patch({ ...guess, x: 0.05, y: 10 }, new THREE.Vector3(0, -1, 0), 1)!, sides = new Set<number>();
  const bent = drape(top, new THREE.Vector3(0, 0, 1), 1);
  for (let i = 0; i < bent.length; i += 5) sides.add(Math.sign(Math.round(bent[i] * 100)));
  assert.ok(sides.has(1) && sides.has(-1), 'lies on both sides of the ridge');
});
test('finds the city below the view, where streamed tiles are hidden', () => {
  const floor = (y: number, size: number) => new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate(0, y, 0), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const scene = new THREE.Scene(), coarse = floor(1.2, 200), fine = floor(0.4, 30), caster = floor(0.9, 20);
  coarse.visible = fine.visible = false; caster.layers.set(1);
  scene.add(coarse, fine, caster); scene.updateMatrixWorld();
  const patch = new Skin(scene, new THREE.Group()).patch({ t: 0, x: 3, y: 0.5, z: 2, nx: 0, ny: 1, nz: 0, water: false }, new THREE.Vector3(0.2, -1, 0), 1)!;
  close(patch.point.y, 0.4);
});
test('leaves out the photo where it is cut away, but never the rebuilt city', () => {
  const floor = (y: number) => new THREE.Mesh(new THREE.PlaneGeometry(30, 30, 30, 30).rotateX(-Math.PI / 2).translate(0, y, 0), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const scene = new THREE.Scene(), photo = floor(1), near = new THREE.Group(), inner = new THREE.Group();
  near.userData.near = true; near.add(inner); inner.add(floor(0.2)); scene.add(photo, near); scene.updateMatrixWorld();
  const at = (x: number, hides?: (x: number, y: number, z: number) => boolean) => new Skin(scene, new THREE.Group(), hides).patch({ t: 0, x, y: 0.6, z: 0.3, nx: 0, ny: 1, nz: 0, water: false }, new THREE.Vector3(0, -1, 0), 1);
  const cut = (x: number) => x > 0;
  close(at(6.3)!.point.y, 1); // nothing is hidden without the parameter
  close(at(6.3, cut)!.point.y, 0.2); close(at(-6.3, cut)!.point.y, 1);
  assert.ok(at(6.3, cut)!.corners.every((v, i) => i % 3 !== 1 || Math.abs(v - 0.2) < 1e-6), 'no photo triangle is left there');
  photo.visible = false; // out of view the photo is hidden and is searched last, by the same rule
  near.removeFromParent();
  assert.equal(at(6.3, cut), null); close(at(-6.3, cut)!.point.y, 1);
});
test('a statue zone follows the statue in the heights, not a wall', () => {
  const spot = { x: 0, y: 0, z: 0, yaw: 0, name: 'x', at: [0, 0] as [number, number] }, at = (surface: (x: number, z: number) => number) => zone(spot, { width: 99, depth: 99, ground: () => 0, surface });
  const real = at((x, z) => (Math.hypot(x - 2, z) < 0.8 ? 5 : 0)); close(real.x, 2); close(real.top, 5.3);
  const wall = at((x) => (x > 2 ? 8 : 0)); close(wall.x, 0); close(wall.top, 4.2);
});
test('knows water from pavement', () => {
  const { trace } = flat();
  assert.equal(trace(down(-60, 0))!.water, true); assert.equal(trace(down(0, 0))!.water, false);
});

test('nobody can stand in water, in a house or on a railing', () => {
  const heights = {
    width: 100, depth: 100, ground: () => 0,
    // A house on the right, a bridge deck with a railing across the river on the left.
    surface: (x: number, z: number, y = Infinity) => (x > 30 ? 12 : Math.abs(z) < 5 && x < 0 && y > 4 ? (Math.abs(z) > 4 ? 6.5 : 5) : 0),
  };
  const footing = new Footing(heights, { outer: [[[-40, -50], [-10, -50], [-10, 50], [-40, 50]]], inner: [[[-30, 20], [-20, 20], [-20, 30], [-30, 30]]] });
  assert.equal(footing.open(10, 0), true); assert.equal(footing.open(40, 0), false); assert.equal(footing.open(29.8, 0), false);
  assert.equal(footing.open(-25, 10), false); assert.equal(footing.open(-25, 25), true);
  assert.equal(footing.open(-25, 0), true); assert.equal(footing.floor(-25, 0), 5); assert.equal(footing.open(-25, 4.5), false);
  footing.take(10, 0, 1);
  assert.equal(footing.open(10, 0), false);
});
test('food is eaten by landing next to it or by a low pass, not from high above', () => {
  const bite = { x: 0, y: 0, z: 0 };
  assert.ok(canEat(bite, { x: 1, y: 1.5, z: 0, perched: false }));
  assert.ok(canEat(bite, { x: 2.5, y: 0.35, z: 0, perched: true }));
  assert.ok(!canEat(bite, { x: 0, y: 5, z: 0, perched: false }));
  assert.ok(!canEat(bite, { x: 2.5, y: 0.35, z: 0, perched: false }));
});
