import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

const page = new EventTarget(), pads: Gamepad[] = [];
Object.assign(globalThis, { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page) });
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { captureInput, capturing, lastLetter } = await import('../src/input/capture.ts');
const { deadZone, Pad, readPad, restOf } = await import('../src/input/pad.ts');
const { nearest } = await import('../src/input/menu.ts');
const { MouseStick } = await import('../src/input/mouse.ts');

const pad = (axes: number[], pressed: number[] = [], mapping = 'standard') => ({ connected: true, mapping, index: 0, id: 'test', axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 })) }) as unknown as Gamepad;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const fire = (type: string, init: object) => { const event = Object.assign(new Event(type, { cancelable: true }), init); page.dispatchEvent(event); return event; };
/** Waits for a state instead of a time, because a busy computer runs timers late. */
const until = async (done: () => boolean) => { for (let i = 0; i < 300 && !done(); i++) await sleep(10); assert.ok(done()); };
/** Stops whatever a failed test left waiting, or it would keep the process alive. */
let stop = new AbortController();
beforeEach(() => { pads.length = 0; stop = new AbortController(); });
afterEach(async () => { stop.abort(); if (capturing()) page.dispatchEvent(new Event('blur')); });

test('the stick ignores wobble and still reaches full range', () => {
  assert.equal(deadZone(0.1), 0); assert.equal(deadZone(-1), -1);
  assert.ok(deadZone(0.2) > 0 && deadZone(0.2) < 0.1);
});
test('a pad is read by codes, triggers count when half pressed', () => {
  assert.deepEqual([...readPad(pad([0.5, -1], [7]))], [['Pad7', 1], ['Axis0+', 0.5], ['Axis1-', 1]]);
});
test('an axis that rests at one end is silent until moved', () => {
  const odd = pad([0, -1], [], ''), rest = restOf(odd);
  assert.deepEqual(rest, [0, -1]); assert.equal(readPad(odd, rest).size, 0);
  assert.equal(readPad(pad([0, 0], [], ''), rest).get('Axis1+'), 0.5);
});
test('a pad reports each press once and stays silent after release until let go', () => {
  const one = new Pad();
  pads[0] = pad([0, 0], [2]); assert.deepEqual(one.poll(), ['Pad2']); assert.deepEqual(one.poll(), []);
  one.release(); assert.deepEqual(one.poll(), []); assert.equal(one.value('Pad2'), 0);
  pads[0] = pad([0, 0]); one.poll(); pads[0] = pad([0, 0], [2]); assert.deepEqual(one.poll(), ['Pad2']);
  pads.length = 0; assert.deepEqual(one.poll(), []); assert.equal(one.held('Pad2'), false);
});

test('waiting for a key takes the next one, remembers its letter and swallows its release', async () => {
  const asked = captureInput('keys', stop.signal);
  assert.ok(capturing());
  fire('keydown', { code: 'ControlLeft', key: 'Control' }); fire('keydown', { code: 'F5', key: 'F5' });
  const event = fire('keydown', { code: 'KeyY', key: 'z' });
  assert.equal(await asked, 'KeyY'); assert.equal(lastLetter(), 'Z'); assert.ok(event.defaultPrevented);
  assert.ok(capturing(), 'the key is still down');
  assert.ok(fire('keyup', { code: 'KeyY' }).defaultPrevented);
  await until(() => !capturing()); assert.ok(!fire('keydown', { code: 'KeyY', key: 'z' }).defaultPrevented);
});
test('a mouse button is a choice too, together with the click that follows', async () => {
  const asked = captureInput('keys', stop.signal);
  fire('mousedown', { button: 2 }); assert.equal(await asked, 'Mouse2'); assert.equal(lastLetter(), null);
  fire('mouseup', { button: 2 }); assert.ok(fire('contextmenu', {}).defaultPrevented);
  await until(() => !capturing());
});
test('Escape and an abort give nothing', async () => {
  const asked = captureInput('keys', stop.signal);
  fire('keydown', { code: 'Escape', key: 'Escape' }); assert.equal(await asked, null);
  fire('keyup', { code: 'Escape' }); await until(() => !capturing());
  const again = captureInput('pad', stop.signal);
  stop.abort(); assert.equal(await again, null); assert.ok(!capturing());
});
test('waiting for a gamepad skips a button that is already down', async () => {
  pads[0] = pad([0, 0], [0]);
  const asked = captureInput('pad', stop.signal);
  await sleep(40); pads[0] = pad([0, 0]); await sleep(40); pads[0] = pad([0, -0.9]);
  assert.equal(await asked, 'Axis1-');
});

test('the gamepad moves to what lies straight ahead', () => {
  const box = (left: number, top: number, width = 100, height = 40) => ({ left, top, right: left + width, bottom: top + height });
  const from = box(0, 100), boxes = [box(0, 200), box(150, 150), box(150, 100), box(0, 0, 400)];
  assert.equal(nearest(from, boxes, 'down'), 0); assert.equal(nearest(from, boxes, 'right'), 2);
  assert.equal(nearest(from, boxes, 'up'), 3); assert.equal(nearest(from, boxes, 'left'), -1);
});

test('where the browser will not hold the mouse, the pigeon follows the pointer', async () => {
  const refuse = { getElementById: () => ({ requestPointerLock: () => Promise.reject(new Error('no')) }), pointerLockElement: null, addEventListener() {} };
  Object.defineProperty(globalThis, 'document', { value: refuse, configurable: true });
  const mouse = new MouseStick(() => {});
  mouse.lock(); await until(() => mouse.loose);
  mouse.point(0.05, 0, 1); assert.equal(mouse.turn, 0);
  mouse.point(1, -1, 1); mouse.frame(1); assert.equal(mouse.turn, 1); assert.equal(mouse.climb, 1);
});
