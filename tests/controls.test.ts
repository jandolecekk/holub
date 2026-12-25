import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultOptions, usePreset } from '../src/game/options.ts';
import { ACTIONS, REQUIRED, SIDES } from '../src/input/actions.ts';
import { allowed, assign, clear, presetBindings, PRESETS, readBindings, resetAction, takenBy, type Place } from '../src/input/bindings.ts';
import { actionKeys, inputName } from '../src/input/names.ts';

const place = (action: Place['action'], slot: 0 | 1 = 0, side: Place['side'] = 'keys'): Place => ({ action, side, slot });
const classic = presetBindings('classic');

test('every preset is complete, allowed and free of conflicts', () => {
  for (const preset of PRESETS) {
    const bindings = presetBindings(preset);
    for (const side of SIDES) {
      const used = ACTIONS.flatMap((action) => bindings[action][side].filter((code) => code !== null));
      assert.equal(new Set(used).size, used.length, `${preset} ${side}`);
      for (const code of used) assert.ok(allowed(code, side), code);
      for (const action of REQUIRED) assert.ok(bindings[action][side].some(Boolean));
    }
  }
  assert.deepEqual(presetBindings('simple').flap.keys, [null, null]);
  assert.deepEqual(presetBindings('expert').climb.keys, ['KeyS', null]);
});
test('system keys, and buttons of the wrong device, are refused', () => {
  for (const code of ['Escape', 'ControlLeft', 'AltRight', 'MetaLeft', 'Tab', 'F5', 'F12', 'Mouse9', 'Pad0', 'Axis0-', '', 'Unidentified', 'BrowserBack']) assert.ok(!allowed(code, 'keys'), code);
  for (const code of ['KeyA', 'Space', 'ShiftLeft', 'Mouse2', 'Digit1', 'Numpad4', 'Enter']) assert.ok(allowed(code, 'keys'), code);
  assert.ok(allowed('Pad15', 'pad') && allowed('Axis3+', 'pad') && !allowed('KeyA', 'pad'));
});
test('a free key is simply assigned and the old bindings stay as they were', () => {
  const next = assign(classic, place('coo'), 'KeyH')!;
  assert.equal(next.coo.keys[0], 'KeyH'); assert.equal(classic.coo.keys[0], 'KeyG');
});
test('a taken key is found, and can be swapped or shared', () => {
  assert.deepEqual(takenBy(classic, 'KeyE', place('coo')), [place('drop')]);
  assert.deepEqual(takenBy(classic, 'KeyG', place('coo', 1)), []);
  const swapped = assign(classic, place('coo'), 'KeyE', 'swap')!;
  assert.deepEqual([swapped.coo.keys[0], swapped.drop.keys], ['KeyE', ['KeyG', 'Mouse0']]);
  const shared = assign(classic, place('coo'), 'KeyE', 'both')!;
  assert.deepEqual([shared.coo.keys[0], shared.drop.keys[0]], ['KeyE', 'KeyE']);
});
test('turning and dropping never lose their last button', () => {
  let bindings = clear(classic, place('drop', 1))!;
  assert.equal(clear(bindings, place('drop')), null);
  assert.equal(assign(bindings, place('coo', 1), 'KeyE', 'swap'), null, 'the empty slot has nothing to give back');
  assert.ok(assign(bindings, place('coo', 1), 'KeyE', 'both'));
  assert.ok(assign(bindings, place('coo'), 'KeyE', 'swap'));
  bindings = clear(classic, place('turnLeft', 1, 'pad'))!;
  assert.equal(clear(bindings, place('turnLeft', 0, 'pad')), null);
  assert.ok(clear(clear(classic, place('flap'))!, place('coo')));
});
test('a key moves between the two slots of one action without a copy', () => {
  assert.deepEqual(assign(classic, place('climb'), 'ArrowUp')!.climb.keys, ['ArrowUp', null]);
  assert.deepEqual(assign(classic, place('climb'), 'KeyW')!.climb.keys, ['KeyW', 'ArrowUp']);
});
test('one action goes back to its preset', () => {
  const changed = assign(assign(classic, place('coo'), 'KeyH')!, place('flap'), 'KeyJ')!;
  const reset = resetAction(changed, 'coo', 'classic');
  assert.equal(reset.coo.keys[0], 'KeyG'); assert.equal(reset.flap.keys[0], 'KeyJ');
});
test('damaged saved bindings fall back action by action', () => {
  for (const raw of [null, 5, 'x', [], {}]) assert.deepEqual(readBindings(raw, 'classic'), classic);
  const read = readBindings({ coo: { keys: ['KeyH', null] }, flap: { keys: ['F5', null] }, drop: { keys: [null, null] }, climb: { keys: ['KeyI', 'KeyI'] }, dive: { keys: 'KeyZ' } }, 'classic');
  assert.deepEqual([read.coo.keys, read.flap.keys, read.drop.keys, read.climb.keys, read.dive.keys], [['KeyH', null], ['Space', null], ['KeyE', 'Mouse0'], ['KeyI', null], ['ShiftLeft', 'KeyQ']]);
});
test('names follow the player: seen letter, layout, then the code', () => {
  assert.equal(inputName('KeyY', { language: 'cs' }), 'Y');
  assert.equal(inputName('KeyY', { language: 'cs', layout: new Map([['KeyY', 'z']]) }), 'Z');
  assert.equal(inputName('KeyY', { language: 'cs', letters: { KeyY: 'x' }, layout: new Map([['KeyY', 'z']]) }), 'X');
  assert.deepEqual([inputName('Space', { language: 'cs' }), inputName('Space', { language: 'en', letters: { Space: ' ' } })], ['Mezerník', 'Space']);
  assert.equal(inputName('Digit2', { language: 'cs', letters: { Digit2: 'ě' } }), 'Ě');
  assert.deepEqual([inputName('Mouse0', { language: 'cs' }), inputName('Mouse0', { language: 'en', short: true }), inputName('Pad0', { language: 'cs' }), inputName('Axis0-', { language: 'cs' })],
    ['Levé tlačítko myši', 'Left click', 'Pad A', 'Levá páčka doleva']);
  assert.equal(inputName('Pad20', { language: 'en' }), 'Pad 21');
});
test('hints list the buttons an action has now', () => {
  const options = defaultOptions();
  assert.deepEqual(actionKeys(options, 'climb', 'keys', 'cs'), ['W', '↑']);
  assert.deepEqual(actionKeys(usePreset(options, 'simple'), 'flap', 'keys', 'cs'), []);
  assert.deepEqual(actionKeys(options, 'dive', 'pad', 'en'), ['Pad B', 'Pad RT']);
});
