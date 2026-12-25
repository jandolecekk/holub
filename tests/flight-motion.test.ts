import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { growFeathers, ON_BODY } from '../src/pigeon/feathers.ts';
import { FEET, startFlight, stepFlight, type Controls, type Flight, type Surroundings } from '../src/pigeon/flight.ts';
import { PigeonModel } from '../src/pigeon/model.ts';
import { BLUE_BAR } from '../src/pigeon/variants.ts';
import { BURST, DOWNSTROKE, Flapper, spring, stroke, warp } from '../src/pigeon/wingbeat.ts';

const TURN = Math.PI * 2, idle: Controls = { turn: 0, climb: 0, flap: false, dive: false };
const flat: Surroundings = { width: 9000, depth: 9000, surface: () => 0 };
/** The eye is painted on a canvas, which node does not have. */
const canvas = { getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }) };
Object.assign(globalThis, { document: { createElement: () => canvas } });

test('the warped phase runs forwards, joins up after a turn and pushes down faster than it rises', () => {
  const steps = 5000;
  let falling = 0;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * TURN, b = ((i + 1) / steps) * TURN, move = warp(b) - warp(a);
    assert.ok(move > 0 && move < (3 * TURN) / steps, `step ${move} at ${a}`);
    assert.ok(Math.abs(warp(a + TURN) - warp(a) - TURN) < 1e-9);
    if (Math.sin(warp(b)) < Math.sin(warp(a))) falling++;
  }
  assert.ok(Math.abs(falling / steps - DOWNSTROKE) < 0.002, `share ${falling / steps}`);
});

test('the wrist folds on the way up only, and no beat means no stroke', () => {
  const s = { lift: 0, bend: 0, forward: 0, flex: 0, curl: 0, tuck: 0 };
  let up = 0, down = 0;
  for (let phase = 0; phase < TURN; phase += 0.01) {
    const tuck = stroke(s, phase, 1, 1).tuck, turned = Math.cos(warp(phase));
    if (turned > 0.3) up = Math.max(up, tuck);
    if (turned < -0.3) down = Math.max(down, tuck);
  }
  assert.ok(up > 0.9 && down === 0, `up ${up}, down ${down}`);
  assert.ok(Object.values(stroke(s, 1, 0, 1)).every((v) => Math.abs(v) < 1e-12));
});

/** Holds the button and returns the lengths of the bursts in beats and of the rests in seconds. */
function hold(flapper: Flapper, seconds: number, pitch: number, speed: number, dt = 1 / 120) {
  const beats: number[] = [], rests: number[] = [];
  let count = 0, rest = 0, was = false, before = 0;
  for (let t = 0; t < seconds; t += dt) {
    flapper.update(dt, 24 * dt, 0.25, pitch, speed, false);
    if (flapper.beating && !was && rest) { rests.push(rest); rest = 0; count = 0; }
    if (flapper.phase < before - 3) count++;
    if (!flapper.beating) { if (was) beats.push(count); rest += dt; }
    was = flapper.beating; before = flapper.phase;
  }
  return { beats, rests };
}

test('climbing and slow flight beat without a rest', () => {
  assert.equal(hold(new Flapper(), 20, 0.66, 20).rests.length, 0);
  assert.equal(hold(new Flapper(), 20, 0.1, 9).rests.length, 0);
});

test('level flight glides between uneven bursts, the same way every time', () => {
  const { beats, rests } = hold(new Flapper(3), 60, 0.24, 24);
  assert.ok(rests.length > 12, `${rests.length} rests`);
  for (const rest of rests) assert.ok(rest > BURST.glide[0] - 0.02 && rest < BURST.glide[1] + 0.02, `rest ${rest}`);
  for (const n of beats) assert.ok(n >= BURST.beats[0] && n <= BURST.beats[1], `${n} beats`);
  assert.ok(new Set(beats).size > 2 && Math.max(...rests) - Math.min(...rests) > 0.2);
  assert.deepEqual(hold(new Flapper(3), 60, 0.24, 24), { beats, rests });
});

test('resting has a margin, so wobbling around the limit does not flicker', () => {
  const flapper = new Flapper();
  let changes = 0, was = false;
  for (let i = 0; i < 2400; i++) {
    flapper.update(1 / 120, 0.2, 0.25, 0.36 + Math.sin(i * 0.9) * 0.05, 14.5 + Math.sin(i * 0.7), false);
    if (was !== flapper.beating) changes++;
    was = flapper.beating;
  }
  assert.equal(changes, 1);
});

test('a tap shows at once and is one whole beat', () => {
  const f = startFlight(0, 200, 0, 0), flapper = new Flapper();
  let started = 0, wraps = 0, before = 0, wing = 0;
  for (let i = 0; i < 180; i++) {
    stepFlight(f, { ...idle, flap: i < 6 }, flat, 1 / 120);
    flapper.update(1 / 120, f.wing - wing, f.beat, f.pitch, f.speed, false);
    if (flapper.strength > 0.5 && !started) started = i + 1;
    if (flapper.phase < before - 3) wraps++;
    wing = f.wing; before = flapper.phase;
  }
  assert.ok(started > 0 && started <= 6, `visible after ${started} steps`);
  assert.equal(wraps, 1); assert.equal(flapper.beating, false); assert.ok(flapper.strength < 0.02);
});

test('a tap during a rest does not wait for its end', () => {
  const flapper = new Flapper();
  for (let i = 0; i < 2000 && (i < 10 || flapper.beating); i++) flapper.update(1 / 120, 0.2, 0.25, 0.2, 24, false);
  flapper.update(1 / 120, 0.2, 0.2, 0.2, 24, false);
  assert.equal(flapper.beating, false);
  flapper.update(1 / 120, 0.2, 0.25, 0.2, 24, false);
  assert.equal(flapper.beating, true);
});

test('springs do not depend on the frame rate and stand still when paused', () => {
  const a = { x: 0, v: 3 }, b = { x: 0, v: 3 };
  for (let i = 0; i < 15; i++) spring(a, 1, 17, 0.7, 1 / 30);
  for (let i = 0; i < 60; i++) spring(b, 1, 17, 0.7, 1 / 120);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.v - b.v) < 1e-9);
  const { x, v } = a;
  spring(a, 5, 17, 0.7, 0);
  assert.ok(Math.abs(a.x - x) < 1e-12 && Math.abs(a.v - v) < 1e-12);
});

const matrices = (model: PigeonModel) => (model.wings.object.children[0] as THREE.InstancedMesh).instanceMatrix.array;
/** Every number that ends up on the screen. */
function state(model: PigeonModel): number[] {
  const all = [...matrices(model), ...model.wings.tips.flatMap((tip) => tip.toArray())];
  model.object.traverse((part) => { all.push(...part.matrixWorld.elements, part.visible ? 1 : 0); });
  return all;
}
function fly(f: Flight, model: PigeonModel, input: Partial<Controls>, seconds: number, fps = 60) {
  const steps = 120 / fps;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    for (let j = 0; j < steps; j++) stepFlight(f, { ...idle, ...input }, flat, 1 / 120);
    model.update(f, 1 / fps);
  }
}

test('a whole flight never breaks a number, and nothing moves while paused', () => {
  const model = new PigeonModel();
  let f = Object.assign(startFlight(0, FEET, 0, 0), { perched: true, speed: 0 });
  model.update(f, 0);
  const script: [Partial<Controls>, number][] = [[{}, 1], [{ flap: true, climb: 1 }, 5], [{}, 1], [{ turn: 1 }, 1], [{ flap: true }, 3], [{ dive: true }, 1.5], [{ climb: 1 }, 1], [{ climb: -1 }, 2], [{}, 30], [{ climb: 1 }, 2]];
  for (const [input, seconds] of script) {
    for (let t = 0; t < seconds; t += 0.25) {
      fly(f, model, input, 0.25);
      const now = state(model);
      assert.ok(now.every(Number.isFinite), `after ${JSON.stringify(input)}`);
      model.update(f, 0);
      const after = state(model);
      assert.ok(now.every((v, i) => Math.abs(v - after[i]) < 1e-9), `paused after ${JSON.stringify(input)}`);
    }
  }
  assert.ok(f.perched, 'the flight ends with a landing');
  Object.assign(f, { dazed: 1, jolt: 1, perched: false, y: 50 });
  fly(f, model, {}, 1.2);
  assert.ok(state(model).every(Number.isFinite));
  f = startFlight(5, 60, 5, 1);
  model.update(f, 0);
  assert.ok(state(model).every(Number.isFinite));
  assert.ok(model.object.position.distanceTo(new THREE.Vector3(5, 60, 5)) < 1e-6);
});

test('in a full dive the wings lie on the body, and they open again', () => {
  const model = new PigeonModel(), f = startFlight(0, 250, 0, 0), { feathers } = growFeathers(BLUE_BAR.plumage);
  const span = () => {
    let widest = 0;
    feathers.forEach((feather, i) => { if (feather.row !== 'tail' && !ON_BODY.has(feather.row)) widest = Math.max(widest, Math.abs(matrices(model)[i * 16 + 12])); });
    return widest;
  };
  fly(f, model, {}, 1);
  const open = span();
  fly(f, model, { dive: true }, 2);
  assert.ok(span() < 0.06, `widest quill ${span()}`);
  for (const tip of model.wings.tips) assert.ok(Math.abs(tip.x) < 0.05 && tip.z > 0.12, `tip ${tip.toArray()}`);
  fly(f, model, { climb: 1 }, 0.7);
  assert.ok(span() > open * 0.85, `opened to ${span()} of ${open}`);
});

test('slow and fast screens show the same flight', () => {
  const poses = [30, 120].map((fps) => {
    const model = new PigeonModel(), f = startFlight(0, 250, 0, 0);
    model.update(f, 0);
    fly(f, model, {}, 0.5, fps); fly(f, model, { turn: 1 }, 0.5, fps); fly(f, model, { dive: true }, 1, fps); fly(f, model, { climb: 1 }, 0.5, fps);
    return [...model.wings.tips.flatMap((tip) => tip.toArray()), model.object.rotation.x, model.object.rotation.z];
  });
  poses[0].forEach((v, i) => assert.ok(Math.abs(v - poses[1][i]) < 0.04, `value ${i}: ${v} and ${poses[1][i]}`));
});

test('the head stays closer to the horizon than the body', () => {
  const model = new PigeonModel(), f = startFlight(0, 250, 0, 0), right = new THREE.Vector3();
  fly(f, model, { turn: 1 }, 1.5);
  const head = (model as unknown as { head: THREE.Object3D }).head;
  const bank = Math.abs(Math.asin(right.setFromMatrixColumn(head.matrixWorld, 0).normalize().y));
  assert.ok(Math.abs(model.object.rotation.z) > 0.8 && bank < 0.35, `head ${bank}`);
});
