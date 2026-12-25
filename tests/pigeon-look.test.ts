import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Torso } from '../src/pigeon/body.ts';
import { growFeathers, hull, KINDS, poseOnBody, skin } from '../src/pigeon/feathers.ts';
import { featherMaterial, plumageMaterial } from '../src/pigeon/plumage.ts';
import { BLUE_BAR, VARIANTS, type Plumage } from '../src/pigeon/variants.ts';

const COLORS = ['back', 'belly', 'rump', 'breast', 'neck', 'head', 'wing', 'wingShade', 'quill', 'lining', 'tail', 'bar', 'bill', 'cere', 'legs', 'iris'] as const satisfies readonly (keyof Plumage)[];

test('every variant is a valid bird', () => {
  assert.equal(VARIANTS[0], BLUE_BAR);
  assert.equal(new Set(VARIANTS.map((v) => v.id)).size, VARIANTS.length);
  for (const { id, plumage: p, build } of VARIANTS) {
    for (const name of COLORS) assert.ok(Number.isInteger(p[name]) && p[name] >= 0 && p[name] <= 0xffffff, `${id} ${name}`);
    for (const [start, end] of [...p.bars, p.tailBar]) assert.ok((start === 2 && end === 2) || (start > 0 && start < 1 && end > start && end <= 1.3), `${id} bar ${start} ${end}`);
    for (const share of [p.checker, p.mottle]) assert.ok(share >= 0 && share <= 1, id);
    assert.ok(p.gloss >= 0 && p.gloss <= 1.5, id);
    for (const v of Object.values(build)) assert.ok(v > 0.8 && v < 1.25, id);
  }
});

test('the greys of the default pigeon are not blue', () => {
  for (const name of ['back', 'belly', 'rump', 'breast', 'neck', 'head', 'wing', 'wingShade', 'quill', 'lining', 'tail', 'bar'] as const) {
    const c = BLUE_BAR.plumage[name], red = c >> 16, blue = c & 255;
    assert.ok(blue <= red * 1.03, `${name}: red ${red}, blue ${blue}`);
  }
});

test('feathers stay within the budget and carry readable bands', () => {
  for (const { id, plumage } of VARIANTS) {
    const { feathers, colors, bands } = growFeathers(plumage);
    assert.ok(feathers.length <= 420, `${id}: ${feathers.length}`);
    assert.equal(colors.length, feathers.length); assert.equal(bands.length, feathers.length * 4);
    feathers.forEach((f, i) => {
      assert.ok(bands.subarray(i * 4, i * 4 + 4).every(Number.isFinite) && f.length > 0 && f.width > 0, `${id} ${i}`);
      const code = Math.floor(bands[i * 4 + 3]), kind = code >= 8 ? code - 8 : code;
      assert.ok(kind < KINDS.length, `${id} ${f.row} kind ${kind}`);
      if (f.side) assert.equal(code >= 8, f.side < 0);
      assert.ok([colors[i].r, colors[i].g, colors[i].b].every((v) => v >= 0 && v <= 1), `${id} ${f.row} colour`);
    });
  }
  const checks = (p: Plumage) => growFeathers(p).bands.filter((v, i) => i % 4 === 3 && KINDS[Math.floor(v) % 8] === 'check').length;
  assert.equal(checks(BLUE_BAR.plumage), 0);
  assert.ok(checks({ ...BLUE_BAR.plumage, checker: 0.9 }) > 50);
});

test('body feathers lie on the skin with the wings open, half way and folded', () => {
  const base = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(), near = new THREE.Vector3(), tip = new THREE.Vector3();
  /** Distance to the nearest of many points on a surface. */
  const away = (point: THREE.Vector3, side: number, shape: typeof hull) => {
    let best = Infinity;
    for (let a = 0; a <= 2.6; a += 0.02) best = Math.min(best, shape(near, side, a, point.z, 0).distanceTo(point));
    return best;
  };
  for (const f of growFeathers(BLUE_BAR.plumage).feathers.filter((v) => v.row === 'scapular' || v.row === 'contour')) for (const fold of [0, 0.5, 1]) {
    poseOnBody(f, fold, base, dir, up);
    const where = `${f.row} side ${f.side} t ${f.t.toFixed(2)} z ${base.z.toFixed(3)} fold ${fold}`;
    for (const v of [base, dir, up]) assert.ok([v.x, v.y, v.z].every(Number.isFinite), where);
    assert.ok(Math.abs(dir.length() - 1) < 1e-6 && Math.abs(up.length() - 1) < 1e-6, `unit vectors, ${where}`);
    assert.ok(Math.abs(dir.dot(up)) < 0.7, `outward side is not along the feather, ${where}`);
    assert.ok(Math.min(away(base, f.side, hull), away(base, f.side, skin)) < 0.005, `quill on the skin, ${where}`);
    tip.copy(base).addScaledVector(dir, f.length);
    if (fold === 0) assert.ok(away(tip, f.side, hull) < 0.006, `tip near the skin, ${where}: ${away(tip, f.side, hull)}`);
  }
});

test('the body has no holes and its neck meets the head', () => {
  const torso = new Torso(BLUE_BAR.plumage), head = new THREE.Object3D(), box = new THREE.Box3();
  for (const [stand, y, z] of [[0, 0.0175, -0.114], [1, 0.052, -0.087]]) {
    head.position.set(0, y, z); torso.follow(head, stand);
    for (const name of ['position', 'normal', 'color', 'sheen', 'uv']) assert.ok((torso.geometry.attributes[name].array as Float32Array).every(Number.isFinite), name);
    box.setFromBufferAttribute(torso.geometry.attributes.position as THREE.BufferAttribute);
    assert.ok(box.min.z < z + 0.01 && Math.abs(box.max.x + box.min.x) < 1e-4);
  }
});

test('the materials still find the places in the three.js shader they change', () => {
  for (const [material, words] of [
    [featherMaterial(BLUE_BAR.plumage), ['RE_Direct_Feather', 'vaneUv ).xyz', 'uBar * grain', 'thin = vLook.y', 'blur', 'mix(0.68', 'vLook = uLook[kind]']],
    [plumageMaterial(BLUE_BAR.plumage), ['RE_Direct_Neck', 'vec4 coat', 'float phase', '0.58', 'vSheen = sheen']],
  ] as const) {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader = { vertexShader, fragmentShader, uniforms: {} };
    material.onBeforeCompile(shader as never, undefined as never);
    for (const word of words) assert.ok((shader.vertexShader + shader.fragmentShader).includes(word), word);
  }
});
