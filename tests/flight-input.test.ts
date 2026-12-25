import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deadZone, Input, readPad } from '../src/input.ts';

const button = (value = 0) => ({ pressed: value > 0.5, touched: value > 0, value });
const pad = (axes: number[], pressed: number[] = []) => ({ connected: true, mapping: 'standard', axes, buttons: Array.from({ length: 17 }, (_, i) => button(pressed.includes(i) ? 1 : 0)) }) as unknown as Gamepad;

/** Just enough of a browser for Input. */
const page = new EventTarget(), dataset: Record<string, string> = {}, pads: Gamepad[] = [];
class Key extends Event { code: string; repeat = false; constructor(type: string, init: { code: string }) { super(type, { cancelable: true }); this.code = init.code; } }
Object.assign(globalThis, {
  addEventListener: page.addEventListener.bind(page), dispatchEvent: page.dispatchEvent.bind(page), KeyboardEvent: Key,
  matchMedia: () => ({ matches: false }), document: { documentElement: { dataset } },
});
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const key = (type: string, code: string) => page.dispatchEvent(new Key(type, { code }));

let restarts = 0;
const input = new Input(() => restarts++);

test('a tap that ends before the frame still counts, once', () => {
  key('keydown', 'Space'); key('keyup', 'Space');
  assert.equal(input.read().flap, true);
  assert.equal(input.read().flap, false);
});
test('held keys steer and opposite keys cancel out', () => {
  key('keydown', 'KeyD'); key('keydown', 'KeyW');
  assert.deepEqual(input.read(), { turn: 1, climb: 1, flap: false, dive: false });
  key('keydown', 'KeyA');
  assert.equal(input.read().turn, 0);
  for (const code of ['KeyA', 'KeyD', 'KeyW']) key('keyup', code);
});
test('the stick ignores wobble and still reaches full range', () => {
  assert.equal(deadZone(0.1), 0); assert.equal(deadZone(-1), -1);
  assert.ok(deadZone(0.2) > 0 && deadZone(0.2) < 0.1);
});
test('gamepad: up climbs, triggers dive, the cross works too', () => {
  const state = readPad(pad([0.5, -1], [0, 7]));
  assert.ok(state.turn > 0.3 && state.climb === 1 && state.flap && state.dive && !state.drop);
  assert.equal(readPad(pad([0, 0], [14])).turn, -1);
  assert.equal(readPad(pad([0.05, 0.05])).active, false);
});
test('gamepad drop presses and releases KeyE exactly once', () => {
  const seen: string[] = [];
  for (const type of ['keydown', 'keyup']) page.addEventListener(type, (event) => { if ((event as Key).code === 'KeyE') seen.push(type); });
  pads[0] = pad([0, 0], [2]); input.read(); input.read();
  assert.deepEqual(seen, ['keydown']); assert.equal(dataset.input, 'pad');
  pads[0] = pad([0, 0]); input.read();
  assert.deepEqual(seen, ['keydown', 'keyup']);
});
test('gamepad Back restarts once per press', () => {
  const before = restarts;
  pads[0] = pad([0, 0], [8]); input.read(); input.read();
  assert.equal(restarts, before + 1);
  pads.length = 0;
});
