import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Surface } from '../src/city/near/format.ts';
import { CLEMENT, NAVE, TOWER, build } from '../scripts/near/chapel.ts';
import { CLAIMS } from '../scripts/near/claims.ts';
import type { Out, Site } from '../scripts/near/types.ts';

const surfaces: Omit<Surface, 'page'>[] = [], cuts = new Map<string, [number, number]>();
await build({ wanted: () => true, heights: { ground: () => 6.2 } } as unknown as Site, {
  add: (s, patch) => { surfaces.push(s); if (patch) assert.ok(patch.w <= 1016 && patch.h <= 1016 && patch.rgb.length === patch.w * patch.h * 3); },
  cut: (x, z, a, b) => { const k = `${Math.floor(x * 2)},${Math.floor(z * 2)}`, old = cuts.get(k); cuts.set(k, old ? [Math.min(old[0], a), Math.max(old[1], b)] : [a, b]); },
} as Out);
const hidden = (x: number, y: number, z: number) => { const c = cuts.get(`${Math.floor(x * 2)},${Math.floor(z * 2)}`); return !!c && y > c[0] && y < c[1]; };

test('chapel: lists fit together and stay small', () => {
  let triangles = 0;
  for (const { position: p, normal, uv, index, open, tint } of surfaces) {
    const n = p.length / 3; triangles += index.length / 3;
    assert.ok(normal.length === n * 3 && tint?.length === n * 3 && open?.length === n && p.every(Number.isFinite) && index.every((i) => i < n));
    if (uv) assert.ok(uv.length === n * 2 && uv.every((v) => v > -0.02 && v < 1.02));
  }
  assert.ok(triangles > 3000 && triangles < 16000, `${triangles} triangles`);
});

test('chapel: walls look outwards', () => {
  // On the oval every plaster wall between plinth and eaves turns away from the middle.
  let seen = 0;
  for (const { kind, position: p, normal: n, index } of surfaces) if (kind === 'plaster') for (let t = 0; t < index.length; t += 3) {
    const c = [0, 1, 2].map((k) => (p[index[t] * 3 + k] + p[index[t + 1] * 3 + k] + p[index[t + 2] * 3 + k]) / 3), i = index[t] * 3, u = (c[0] - NAVE.at[0]) / NAVE.half[0], v = (c[2] - NAVE.at[1]) / NAVE.half[1];
    if (Math.abs(Math.hypot(u, v) - 1) > 0.03 || v < 0.55 || c[0] < 131.5 || c[0] > 141 || c[1] < 8 || c[1] > 13 || Math.abs(n[i + 1]) > 0.1) continue;
    const l = Math.hypot(u / NAVE.half[0], v / NAVE.half[1]), out = (n[i] * u / NAVE.half[0] + n[i + 2] * v / NAVE.half[1]) / l;
    if (Math.abs(out) < 0.5) continue; // sides of pilasters
    assert.ok(out > 0); seen++;
  }
  assert.ok(seen > 4, `${seen} points`);
});

test('chapel: the photo is hidden where something new stands, and nowhere in the next houses', () => {
  for (const [x, y, z] of [[134, 12, 50], [134, 28, 42.2], [140.6, 23, 42], [126, 12, 51], [145, 10, 42.5]]) assert.ok(hidden(x, y, z), `${x}, ${y}, ${z}`);
  for (const t of [0.05, 0.5, 0.95]) assert.ok(hidden(CLEMENT.from[0] + (CLEMENT.to[0] - CLEMENT.from[0]) * t, 20, CLEMENT.from[1] + (CLEMENT.to[1] - CLEMENT.from[1]) * t));
  assert.ok(hidden(118.5, 12, 51.9) && !hidden(118.5, TOWER.top + 3, 51.9));
  for (const [x, y, z] of [[124, 22, 43], [134, 26, 33], [150, 12, 55], [128, 12, 60], [105, 12, 52]]) assert.ok(!hidden(x, y, z), `${x}, ${y}, ${z} belongs to somebody else`);
});

test('chapel: general builders leave its place alone', () => { assert.equal(CLAIMS.filter((c) => c.by === 'chapel').length, 3); });
