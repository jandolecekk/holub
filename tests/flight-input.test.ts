import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { defaultOptions, type Options } from '../src/game/options.ts';
import type { Action, Side, Slots } from '../src/input/actions.ts';

const button = (value = 0) => ({ pressed: value > 0.5, touched: value > 0, value });
const pad = (axes: number[], pressed: number[] = []) => ({ connected: true, mapping: 'standard', index: 0, id: 'test', axes, buttons: Array.from({ length: 17 }, (_, i) => button(pressed.includes(i) ? 1 : 0)) }) as unknown as Gamepad;

/** Just enough of a browser for Input. */
const page = new EventTarget(), doc = new EventTarget(), dataset: Record<string, string> = {}, pads: Gamepad[] = [];
const view = { id: 'view', requestPointerLock: () => { locks++; return Promise.reject(new Error('refused')); } };
let locks = 0;
Object.assign(doc, { documentElement: { dataset }, pointerLockElement: null, activeElement: null, querySelectorAll: () => [], getElementById: () => view, exitPointerLock: () => {} });
Object.assign(globalThis, { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page), matchMedia: () => ({ matches: false, addEventListener() {} }), document: doc });
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads, language: 'cs' }, configurable: true });
const { Input } = await import('../src/input.ts');

const fire = (type: string, init: object) => {
  const event = new Event(type, { cancelable: true });
  for (const [name, value] of Object.entries(init)) Object.defineProperty(event, name, { value });
  page.dispatchEvent(event);
  return event;
};
const down = (code: string, more = {}) => fire('keydown', { code, repeat: false, ...more });
const up = (code: string) => fire('keyup', { code });
const click = (nr: number, target: object = view, pointerType = 'mouse') => { fire('pointerdown', { pointerType }); fire('mousedown', { button: nr, target }); fire('mouseup', { button: nr, target }); };

let options: Options, flying = true, pressed: Action[] = [], shares: number[] = [], now = 1000;
const input = new Input({ options: () => options, flying: () => flying, press: (action) => pressed.push(action), holding: (_action, share) => shares.push(share) });
const bind = (action: Action, side: Side, ...slots: Slots) => { options = { ...options, bindings: { ...options.bindings, [action]: { ...options.bindings[action], [side]: slots } } }; };
const frames = (n: number) => { for (let i = 0; i < n; i++) input.frame(now += 16); };
const steady = { turn: 0, climb: 0, flap: false, dive: false, land: false, lookBack: false };

beforeEach(() => {
  options = { ...defaultOptions(), mouseSteer: false }; flying = true; pads.length = 0;
  input.release(); frames(2); input.read(); pressed = []; shares = [];
});

test('a tap that ends before the frame still counts, once', () => {
  down('Space'); up('Space');
  assert.equal(input.read().flap, true);
  assert.equal(input.read().flap, false);
});
test('held keys steer and opposite keys cancel out', () => {
  down('KeyD'); down('KeyW');
  assert.deepEqual(input.read(), { ...steady, turn: 1, climb: 1 });
  down('KeyA');
  assert.equal(input.read().turn, 0);
});
test('any key can do any action, and the old one stops working', () => {
  bind('flap', 'keys', 'KeyJ', 'Mouse2');
  down('Space'); assert.equal(input.read().flap, false);
  down('KeyJ'); assert.equal(input.read().flap, true); up('KeyJ'); input.read();
  click(2); assert.equal(input.read().flap, true);
});
test('one key can serve two actions', () => {
  bind('drop', 'keys', 'KeyW', null);
  down('KeyW');
  assert.equal(input.read().climb, 1); assert.deepEqual(pressed, ['drop']);
});
test('both Shift keys are the same key', () => {
  bind('dive', 'keys', 'ShiftLeft', null);
  down('ShiftRight'); assert.equal(input.read().dive, true);
  up('ShiftRight'); input.read(); assert.equal(input.read().dive, false);
});
test('browser shortcuts and repeats are left alone', () => {
  down('KeyE', { ctrlKey: true }); down('KeyE', { repeat: true });
  assert.deepEqual(pressed, []);
  assert.equal(down('Space').defaultPrevented, true); assert.equal(down('KeyU').defaultPrevented, false);
  flying = false; assert.equal(down('Space').defaultPrevented, false);
});
test('directions turn round for each device on its own', () => {
  options = { ...options, invertClimb: { ...options.invertClimb, keys: true }, invertTurn: { ...options.invertTurn, pad: true } };
  down('KeyW'); assert.equal(input.read().climb, -1); input.release();
  pads[0] = pad([1, -1]); frames(1);
  const { turn, climb } = input.read();
  assert.equal(turn, -1); assert.equal(climb, 1);
});
test('soft turning builds up and stays weaker, sharp goes further', () => {
  options = { ...options, keyTurn: 'soft' };
  down('KeyD'); frames(1);
  const first = input.read().turn; assert.ok(first > 0 && first < 0.3, `${first}`);
  for (let i = 0; i < 40; i++) { frames(1); input.read(); }
  assert.equal(input.read().turn, 0.65);
  options = { ...options, keyTurn: 'sharp' }; assert.ok(input.read().turn > 1);
});
test('press once to dive, press again to stop', () => {
  options = { ...options, diveToggle: true };
  bind('dive', 'keys', 'KeyQ', null);
  down('KeyQ'); up('KeyQ'); input.read(); assert.equal(input.read().dive, true);
  down('KeyQ'); up('KeyQ'); assert.equal(input.read().dive, false);
  down('KeyQ'); input.release(); assert.equal(input.read().dive, false);
});
test('restart wants a held button, or a single press when set so', () => {
  options = { ...options, restartHold: true };
  down('KeyR'); frames(10); up('KeyR'); frames(1);
  assert.deepEqual(pressed, []); assert.ok(shares.some((v) => v > 0.1)); assert.equal(shares.at(-1), 0);
  down('KeyR'); frames(100); assert.deepEqual(pressed, ['restart']); up('KeyR'); frames(1);
  options = { ...options, restartHold: false };
  down('KeyR'); assert.deepEqual(pressed, ['restart', 'restart']);
});
test('Escape always pauses, but only in flight', () => {
  bind('pause', 'keys', null, null);
  assert.equal(down('Escape').defaultPrevented, true); assert.deepEqual(pressed, ['pause']);
  flying = false; down('Escape'); assert.deepEqual(pressed, ['pause']);
});
test('outside the flight only pause and mute arrive', () => {
  flying = false; frames(1);
  for (const code of ['KeyE', 'KeyG', 'KeyR', 'KeyM']) down(code);
  frames(60);
  assert.deepEqual(pressed, ['mute']); assert.deepEqual(input.read(), steady);
});
test('mouse buttons count on the picture only, and not after a touch', () => {
  click(0); assert.deepEqual(pressed, ['drop']); assert.equal(dataset.input, 'mouse');
  click(0, { id: 'pause' }); click(0, view, 'pen');
  assert.deepEqual(pressed, ['drop']);
});
test('with mouse steering the first click takes the mouse and does not drop', () => {
  options = { ...options, mouseSteer: true };
  click(0); assert.equal(locks, 1); assert.deepEqual(pressed, []);
  Object.assign(doc, { pointerLockElement: view });
  click(0); assert.deepEqual(pressed, ['drop']);
  fire('mousemove', { movementX: 130, movementY: -60 });
  const { turn, climb } = input.read(); assert.ok(turn > 0.4 && turn < 0.6 && climb > 0.1);
  frames(60); assert.ok(input.read().turn < turn);
  Object.assign(doc, { pointerLockElement: null }); doc.dispatchEvent(new Event('pointerlockchange'));
  assert.deepEqual(pressed, ['drop', 'pause']);
});
test('gamepad: up climbs, the trigger dives, the cross works too', () => {
  pads[0] = pad([0.5, -1], [0, 7]); frames(1);
  const state = input.read();
  assert.ok(state.turn > 0.3 && state.turn < 0.5 && state.climb === 1 && state.flap && state.dive); assert.equal(dataset.input, 'pad');
  pads[0] = pad([0, 0], [14]); frames(1);
  assert.equal(input.read().turn, -1);
});
test('gamepad stick: dead zone and speed follow the settings', () => {
  options = { ...options, deadZone: 0.4 }; pads[0] = pad([0.35, 0]); frames(1); assert.equal(input.read().turn, 0);
  options = { ...options, deadZone: 0.1, stickSpeed: 3 }; assert.equal(input.read().turn, 0.8333333333333333);
  options = { ...options, stickSpeed: 0.25 }; assert.ok(input.read().turn < 0.1);
});
test('gamepad buttons can be changed, single actions come once per press', () => {
  bind('drop', 'pad', 'Pad3', 'Axis3+');
  pads[0] = pad([0, 0, 0, 0], [2]); frames(2); assert.deepEqual(pressed, []);
  pads[0] = pad([0, 0, 0, 0], [3]); frames(5); assert.deepEqual(pressed, ['drop']);
  pads[0] = pad([0, 0, 0, 1]); frames(5); assert.deepEqual(pressed, ['drop', 'drop']);
});
test('a gamepad tap between two reads is not lost', () => {
  pads[0] = pad([0, 0], [0]); frames(1); pads[0] = pad([0, 0]); frames(1);
  assert.equal(input.read().flap, true); assert.equal(input.read().flap, false);
});
test('the button that started the flight does not act in it until let go', () => {
  flying = false; frames(1);
  pads[0] = pad([0, 0], [0, 2]); frames(3);
  flying = true; frames(3); assert.equal(input.read().flap, false); assert.deepEqual(pressed, []);
  pads[0] = pad([0, 0]); frames(1); pads[0] = pad([0, 0], [0, 2]); frames(1);
  assert.equal(input.read().flap, true); assert.deepEqual(pressed, ['drop']);
});
