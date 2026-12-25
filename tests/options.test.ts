import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutoQuality, LEVELS } from '../src/game/auto-quality.ts';
import { FrameLimit } from '../src/game/frame-limit.ts';
import { isWeak } from '../src/game/device.ts';
import { changeOptions, defaultOptions, readOptions, usePreset } from '../src/game/options.ts';
import { assign } from '../src/input/bindings.ts';

test('new players start with Classic, on touch with Simple', () => {
  assert.equal(defaultOptions().preset, 'classic'); assert.equal(defaultOptions().assist, 'some');
  assert.equal(defaultOptions(true).preset, 'simple'); assert.equal(defaultOptions(true).assist, 'full');
});
test('a preset brings its behaviour and leaves the rest', () => {
  const options = usePreset({ ...defaultOptions(), volume: 0.2, stickSpeed: 2 }, 'expert');
  assert.deepEqual([options.assist, options.restartHold, options.mouseSteer, options.landingMark], ['none', false, true, true]);
  assert.deepEqual(options.invertClimb, { keys: false, mouse: true, pad: true, touch: false });
  assert.deepEqual([options.volume, options.stickSpeed], [0.2, 2]);
});
test('changing what a preset decides makes it custom, changing it back restores the name', () => {
  const options = defaultOptions();
  const custom = changeOptions(options, { bindings: assign(options.bindings, { action: 'coo', side: 'keys', slot: 0 }, 'KeyH')! });
  assert.deepEqual([custom.preset, custom.base], ['custom', 'classic']);
  assert.equal(changeOptions(custom, { bindings: options.bindings }).preset, 'classic');
  assert.equal(changeOptions(options, { volume: 0.1, deadZone: 0.3, invertTurn: { ...options.invertTurn, pad: true } }).preset, 'classic');
  assert.equal(changeOptions(options, { assist: 'none' }).preset, 'custom');
  assert.equal(changeOptions(custom, usePreset(custom, 'simple')).preset, 'simple');
});
test('saved options survive a trip through JSON', () => {
  const options = changeOptions(usePreset(defaultOptions(), 'expert'), { assist: 'some', letters: { KeyY: 'z' }, textSize: 1.5, frameLimit: 0, invertTurn: { keys: true, mouse: false, pad: false, touch: true } });
  assert.deepEqual(readOptions(JSON.parse(JSON.stringify(options))), options);
});
test('damaged options fall back one by one', () => {
  for (const raw of [null, 1, 'x', []]) assert.deepEqual(readOptions(raw), defaultOptions());
  const read = readOptions({ volume: 9, music: 'loud', stickSpeed: -1, textSize: 7, assist: 'magic', muted: 1, preset: 'expert', base: 'best', letters: { KeyA: 5, KeyB: 'long text', KeyC: 'c' }, invertClimb: { pad: 'yes', mouse: true } });
  assert.deepEqual([read.volume, read.music, read.stickSpeed, read.textSize, read.assist, read.muted, read.base], [1, 1, 0.25, 1, 'some', false, 'classic']);
  assert.deepEqual(read.letters, { KeyC: 'c' });
  assert.deepEqual([read.preset, read.invertClimb.mouse, read.invertClimb.pad], ['custom', true, false]);
});

const run = (auto: AutoQuality, ms: number, windows: number) => {
  let last = null;
  for (let i = 0; i < 90 * windows; i++) last = auto.sample(ms, 16.7) ?? last;
  return last;
};
test('quality drops after two slow windows, not one', () => {
  const auto = new AutoQuality();
  assert.equal(run(auto, 30, 1), null); assert.equal(run(auto, 16.7, 1), null); assert.equal(run(auto, 30, 1), null);
  assert.deepEqual(run(auto, 30, 1), LEVELS[1]);
});
test('sharpness goes first, tiles second, shadows last', () => {
  const auto = new AutoQuality(), seen = Array.from({ length: LEVELS.length - 1 }, () => run(auto, 40, 2)!);
  assert.deepEqual(seen.map((level) => level.quality), ['high', 'high', 'medium', 'medium', 'low']);
  assert.equal(run(auto, 40, 4), null);
});
test('quality returns after six good windows, eighteen where it failed before', () => {
  const auto = new AutoQuality(2);
  assert.equal(run(auto, 16.7, 5), null); assert.deepEqual(run(auto, 16.7, 1), LEVELS[1]);
  run(auto, 30, 2); assert.deepEqual(auto.level, LEVELS[2]);
  assert.equal(run(auto, 16.7, 17), null); assert.deepEqual(run(auto, 16.7, 1), LEVELS[1]);
});
test('a crawling computer drops two levels after one short window', () => {
  const auto = new AutoQuality(), frames = (ms: number) => { let n = 1; while (!auto.sample(ms, 16.7)) n++; return n; };
  assert.ok(frames(200) <= 20); assert.deepEqual(auto.level, LEVELS[2]);
  frames(200); assert.deepEqual(auto.level, LEVELS[4]);
  frames(200); assert.deepEqual(auto.level, LEVELS[5]);
});
test('weak devices start with fewer downloads, strong ones do not', () => {
  assert.ok(isWeak({}, true)); assert.ok(isWeak({ hardwareConcurrency: 4 }, false)); assert.ok(isWeak({ hardwareConcurrency: 8, deviceMemory: 4 }, false));
  assert.ok(!isWeak({ hardwareConcurrency: 10 }, false)); assert.ok(!isWeak({}, false));
  assert.equal(defaultOptions().download, 'normal'); assert.equal(defaultOptions(false, true).download, 'saver'); assert.equal(defaultOptions(true).download, 'saver');
  assert.equal(readOptions({ download: 'full' }, true).download, 'full');
});
test('hidden tabs and rare hitches do not count as slow', () => {
  const auto = new AutoQuality();
  for (let i = 0; i < 1000; i++) assert.equal(auto.sample(i % 5 === 0 ? (i % 2 ? 90 : 900) : 16.7, 16.7), null);
});

test('the frame limit holds on common screens, also with jitter', () => {
  const rate = (screen: number, limit: number, jitter = 0) => {
    const frames = new FrameLimit(); let drawn = 0;
    for (let i = 0; i < screen * 20; i++) if (frames.due((i * 1000) / screen + Math.sin(i * 7.3) * jitter, limit)) drawn++;
    return drawn / 20;
  };
  for (const screen of [59.94, 60, 60.3]) assert.ok(rate(screen, 60, 1) > 59, `${screen}`);
  for (const screen of [60, 120, 144, 165, 240]) for (const limit of [30, 60]) { const r = rate(screen, limit); assert.ok(r > limit * 0.93 && r < limit * 1.12, `${limit} on ${screen}: ${r}`); }
  assert.equal(rate(144, 0), 144);
  assert.ok(rate(50, 60) === 50);
});
