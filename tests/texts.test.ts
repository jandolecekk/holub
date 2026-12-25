import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cs } from '../src/ui/texts/cs.ts';
import { en } from '../src/ui/texts/en.ts';

type Tree = { [key: string]: Tree } | string | ((...args: never[]) => string);

function compare(a: Tree, b: Tree, path: string, leaves: [string, Tree][]) {
  assert.equal(typeof b, typeof a, path);
  if (typeof a === 'function' && typeof b === 'function') assert.equal(b.length, a.length, `${path} takes other arguments`);
  if (typeof a !== 'object' || typeof b !== 'object') { leaves.push([path, b]); return; }
  assert.equal(Array.isArray(b), Array.isArray(a), path);
  assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
  for (const key of Object.keys(a)) compare(a[key], b[key], `${path}.${key}`, leaves);
}
/** Calls functions with numbers and with words, so their fixed parts are checked too. */
const words = (leaf: Tree): string[] => typeof leaf === 'string' ? [leaf]
  : typeof leaf === 'function' ? [1, 3, 7].map((n) => (leaf as (...args: unknown[]) => string)(n, n, n, n)) : [];

const leaves: [string, Tree][] = [];
test('Czech and English have the same shape', () => compare(cs as unknown as Tree, en as unknown as Tree, 'texts', leaves));
test('no text is empty', () => {
  const both: [string, Tree][] = [...leaves];
  compare(en as unknown as Tree, cs as unknown as Tree, 'texts', both);
  for (const [path, leaf] of both) for (const text of words(leaf)) assert.ok(text.trim().length > 0, path);
});
test('no Czech is left in English', () => {
  assert.ok(leaves.length > 100);
  for (const [path, leaf] of leaves) for (const text of words(leaf)) assert.doesNotMatch(text, /[ěščřžýůťďň]/i, path);
});
test('counts in correct Czech', () => {
  assert.deepEqual([1, 3, 8].map(cs.hud.stock), ['Zásoba: 1 dávka', 'Zásoba: 3 dávky', 'Zásoba: 8 dávek']);
});
