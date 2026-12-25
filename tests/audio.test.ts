import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Budget, FULL, Gate } from '../src/audio/limits.ts';
import { Sound } from '../src/audio/sound.ts';
import type { Flight } from '../src/pigeon/flight.ts';

test('the same sound waits a tenth of a second, another does not', () => {
  const gate = new Gate();
  assert.equal(gate.allows('splat', 0), true);
  assert.equal(gate.allows('splat', 0.09), false);
  assert.equal(gate.allows('wing', 0.09), true);
  // A refused sound does not push the next one further away.
  assert.equal(gate.allows('splat', 0.11), true);
});

test('quiet sounds are left out first, music never', () => {
  const budget = new Budget();
  for (let i = 0; i < 32; i++) assert.equal(budget.take(0, 1, 0.01, 0), true);
  assert.equal(budget.take(0, 1, 0.01, 0), false);
  for (let i = 32; i < FULL; i++) assert.equal(budget.take(0, 1, 0.3, 0), true);
  assert.equal(budget.take(0, 1, 0.3, 0), false);
  assert.equal(budget.take(0, 1, Infinity, 0), true);
  assert.equal(budget.take(1, 2, 0.01, 0), true, 'later there is room');
  assert.equal(budget.take(1.5, 2, 0.01, 1.2), true, 'what has ended is forgotten');
});

/** Just enough of a browser to see what is started, when, and what slow motion is tied to. */
interface FakeNode { kind: string; from: number; to: number; periodic: boolean }
const nodes: FakeNode[] = [], bent = new Set<unknown>();
let clock = 0;
const param = () => new Proxy({ value: 0 } as Record<string, unknown>, {
  get: (target, name) => (name === 'value' ? target.value : (value: number, at = 0) => { assert.ok(Number.isFinite(value) && Number.isFinite(at) && at >= 0, `${String(name)}(${value}, ${at})`); }),
});
function node(kind: string) {
  const parts: Record<string, unknown> = {}, made: FakeNode = { kind, from: Infinity, to: Infinity, periodic: false };
  nodes.push(made);
  return new Proxy(parts, {
    get: (_, name: string) => {
      if (name === 'connect') return (to: unknown) => { if (kind === 'ConstantSource') bent.add(to); return to; };
      if (name === 'start') return (at = clock) => { made.from = at; };
      if (name === 'stop') return (at: number) => { assert.ok(at > made.from); made.to = at; };
      if (name === 'setPeriodicWave') return () => { made.periodic = true; };
      if (name === 'disconnect' || name === 'addEventListener') return () => {};
      return (parts[name] ??= param());
    },
    set: (_, name: string, value) => { parts[name] = value; return true; },
  });
}
class FakeContext {
  sampleRate = 8000; state = 'running'; destination = node('Destination');
  get currentTime() { return clock; }
  resume() { return Promise.resolve(); }
  suspend() { return Promise.resolve(); }
  createPeriodicWave() { return {}; }
  createBuffer(_: number, length: number) { const data = new Float32Array(length); return { getChannelData: () => data }; }
}
for (const kind of ['Gain', 'Oscillator', 'BufferSource', 'BiquadFilter', 'DynamicsCompressor', 'ConstantSource', 'WaveShaper']) Object.assign(FakeContext.prototype, { [`create${kind}`]: () => node(kind) });

const wakes: (() => void)[] = [];
Object.assign(globalThis, {
  window: { AudioContext: FakeContext, setInterval: () => 1, setTimeout: () => 1 }, AudioContext: FakeContext,
  addEventListener: (_: string, wake: () => void) => wakes.push(wake), removeEventListener: () => {}, document: { addEventListener: () => {}, hidden: false },
});

const flight = { speed: 20, perched: false } as Flight, here = { x: 0, y: 20, z: 0 }, there = { x: 30, y: 0, z: 0 };
function everything(sound: Sound) {
  sound.rain(true); sound.crowd(1); sound.slow(0.25);
  for (const seconds of [0, 1]) sound.ride({ seconds, over: false });
  sound.ride({ seconds: 1, over: true });
  sound.flock(there, here); sound.umbrellas(there, here); sound.splat(there, here);
  for (const state of ['taken', 'delivered', 'lost'] as const) sound.letter(state);
  for (const kind of ['wedding', 'tour', 'shower'] as const) sound.surprise(kind);
  for (const kind of ['tourist', 'statue', 'car', 'tram', 'terrace', 'wedding'] as const) sound.hit(kind, there, here);
  sound.drop(); sound.eat(); sound.tick(); sound.greet(); sound.rain(false); sound.slow(1);
}
const started = (kind: string) => nodes.filter((n) => n.kind === kind && n.from < Infinity);

test('sound waits for the first gesture, then plays without piling up', () => {
  const sound = new Sound();
  everything(sound);
  sound.enter('flying');
  sound.update(flight, 10, { beats: 5, strength: 1 });
  assert.equal(nodes.length, 0, 'nothing is made before the first gesture');
  wakes[0]();
  assert.ok(nodes.length > 0);

  clock = 1; everything(sound);
  sound.update(flight, 10, { beats: 5, strength: 1 });
  const spans = started('Oscillator').filter((n) => n.to < Infinity);
  for (let at = 1; at < 8; at += 0.05) {
    const busy = spans.filter((n) => !n.periodic && n.from <= at && n.to - 0.03 > at).length;
    assert.ok(busy <= FULL + 2, `${busy} oscillators at ${at}`);
  }
});

test('one wingbeat for each counted beat', () => {
  const sound = new Sound();
  wakes.at(-1)!(); sound.enter('flying');
  const heard = (beats: number, strength = 1) => {
    clock += 0.2;
    // The first call also mixes; a street sound may come with it, so it is asked for twice.
    sound.update(flight, 500, { beats: 0, strength });
    const before = started('BufferSource').length;
    sound.update(flight, 500, { beats, strength });
    return started('BufferSource').length - before;
  };
  assert.equal(heard(0), 0);
  assert.equal(heard(1), 2, 'a stroke and a flick');
  assert.equal(heard(3), 2, 'several beats in one frame are one sound');
  assert.equal(heard(1, 0), 0, 'a wing at rest is silent');
});

test('slow motion bends everything but music', () => {
  const sound = new Sound();
  wakes.at(-1)!(); sound.enter('flying');
  bent.clear(); clock += 1; sound.letter('taken');
  const paper = bent.size;
  assert.ok(paper > 0);
  bent.clear(); clock += 1; sound.hit('statue');
  assert.equal(bent.size, 2);
  const waltz = nodes.filter((n) => n.periodic).length;
  bent.clear(); clock += 1; sound.letter('lost');
  assert.ok(nodes.filter((n) => n.periodic).length > waltz);
  assert.equal(bent.size, paper, 'only the paper, no note');
});
