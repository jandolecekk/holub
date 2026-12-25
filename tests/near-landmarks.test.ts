import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NearIndex, Surface } from '../src/city/near/format.ts';
import { CLAIMS } from '../scripts/near/claims.ts';
import { arch, inset, toLocal, toWorld } from '../scripts/near/masonry.ts';
import { TOWER, build as buildTower } from '../scripts/near/tower.ts';
import { TYN, build as buildTyn } from '../scripts/near/tyn.ts';
import type { Build, Photo, Shot, Site, Vec3 } from '../scripts/near/types.ts';

/** A photo that shows the same grey everywhere: the shapes must not depend on it. */
const photo: Photo = {
  look: async ({ width, height, texel }): Promise<Shot> => { const w = Math.round(width / texel), h = Math.round(height / texel); return { w, h, rgb: new Uint8Array(w * h * 3).fill(120), depth: new Float32Array(w * h), known: new Uint8Array(w * h).fill(1) }; },
  triangles: async () => new Float32Array(),
};
const run = async (build: Build) => {
  const surfaces: (Omit<Surface, 'page'> & { picture: boolean })[] = [], cuts = new Map<string, [number, number]>(), stands: Vec3[] = [], gates: NonNullable<NearIndex['gates']> = [];
  await build({ photo, wanted: () => true } as unknown as Site, {
    add: (s, patch) => { surfaces.push({ ...s, picture: !!patch }); if (patch) assert.ok(patch.w <= 1016 && patch.h <= 1016 && patch.rgb.length === patch.w * patch.h * 3); },
    cut: (x, z, a, b) => { const k = `${Math.floor(x * 2)},${Math.floor(z * 2)}`, old = cuts.get(k); cuts.set(k, old ? [Math.min(old[0], a), Math.max(old[1], b)] : [a, b]); },
    stand: (x, z, y) => { stands.push([x, y, z]); },
    gate: (g) => { gates.push(g); },
  });
  return { surfaces, cuts, stands, gates };
};
const tower = await run(buildTower), tyn = await run(buildTyn);

/** First triangle a ray meets: how far, and whether it is met from its front. */
function hit(surfaces: Omit<Surface, 'page'>[], from: Vec3, to: Vec3) {
  const d = to.map((v, k) => v - from[k]); let best = Infinity, front = true;
  for (const { position: p, index } of surfaces) for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k] * 3), e = [0, 1, 2].map((k) => p[b + k] - p[a + k]), f = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], det = -(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
    if (Math.abs(det) < 1e-9) continue;
    const o = [0, 1, 2].map((k) => from[k] - p[a + k]), s = (o[0] * n[0] + o[1] * n[1] + o[2] * n[2]) / det;
    if (s <= 0 || s >= best) continue;
    const q = [o[1] * d[2] - o[2] * d[1], o[2] * d[0] - o[0] * d[2], o[0] * d[1] - o[1] * d[0]], u = (f[0] * q[0] + f[1] * q[1] + f[2] * q[2]) / det, v = -(e[0] * q[0] + e[1] * q[1] + e[2] * q[2]) / det;
    if (u >= 0 && v >= 0 && u + v <= 1) { best = s; front = det > 0; }
  }
  return { at: best, front };
}

for (const [name, { surfaces }, most] of [['tower', tower, 25000], ['tyn', tyn, 35000]] as const) {
  test(`${name}: lists fit together, pieces are small, few enough triangles`, () => {
    let triangles = 0;
    for (const s of surfaces) {
      const n = s.position.length / 3; triangles += s.index.length / 3;
      assert.equal(s.normal.length, n * 3); assert.equal(s.tint?.length, n * 3); assert.equal(s.open?.length, n); assert.equal(s.picture, !!s.uv);
      if (s.uv) { assert.equal(s.uv.length, n * 2); assert.ok(s.uv.every(Number.isFinite)); }
      assert.ok(s.position.every(Number.isFinite) && s.index.every((i) => i < n));
      for (const k of [0, 2]) { let low = Infinity, high = -Infinity; for (let i = k; i < s.position.length; i += 3) { low = Math.min(low, s.position[i]); high = Math.max(high, s.position[i]); } assert.ok(high - low < 30, `${s.kind} is ${high - low} m wide`); }
    }
    assert.ok(triangles > 5000 && triangles <= most, `${triangles} triangles`);
  });
}

test('seen from outside every surface shows its front', () => {
  for (const [{ surfaces }, frame, high] of [[tower, TOWER, 50], [tyn, TYN, 80]] as const) for (let i = 0; i < 160; i++) {
    const t = i * 2.4, y = 14 + ((i * 7.3) % (high - 14)), r = frame === TYN ? 90 : 40, mid = frame === TYN ? toWorld(frame, 10, 1) : toWorld(frame, 0, 0), aim = toWorld(frame, ((i * 1.7) % 8) - 4, ((i * 2.9) % 10) - 5);
    const h = hit(surfaces, [mid[0] + Math.cos(t) * r, y + 6, mid[1] + Math.sin(t) * r], [aim[0], y, aim[1]]);
    if (h.at < Infinity) assert.ok(h.front, `ray ${i} at height ${y.toFixed(1)} meets a back`);
  }
});

test('one can fly through the gate of the bridge tower, and only there', () => {
  const ray = (v: number, y: number) => { const a = toWorld(TOWER, -20, v), b = toWorld(TOWER, 20, v); return hit(tower.surfaces, [a[0], y, a[1]], [b[0], y, b[1]]).at < 1; };
  for (const v of [-2.8, -1.5, 0, 1.5, 2.6]) for (const y of [11.6, 13, 14.5]) assert.ok(!ray(v, y), `something stands in the passage at ${v}, ${y}`);
  assert.ok(!ray(0, 18.5)); assert.ok(ray(0, 21)); assert.ok(ray(-4.6, 13)); assert.ok(ray(4.6, 13));
  assert.equal(tower.gates.length, 1); assert.equal(tyn.gates.length, 0);
  const [g] = tower.gates; assert.ok(g.top - g.bottom <= 0.5 && g.bottom > 19 && Math.hypot(g.x - TOWER.at[0], g.z - TOWER.at[1]) < 1);
  let over = 0; for (const [x, y, z] of tower.stands) { const [u, v] = toLocal(TOWER, x, z); if (Math.abs(v + 0.1) < 3.4 && Math.abs(u) < 5.4) { over++; assert.ok(y > 37, `roof at ${y}`); } }
  assert.ok(over > 50);
});

test('the photo gives way over all that is rebuilt', () => {
  for (const [{ surfaces, cuts }, low] of [[tower, 14], [tyn, 30]] as const) for (const { position: p } of surfaces) for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] < low) continue;
    const c = cuts.get(`${Math.floor(p[i] * 2)},${Math.floor(p[i + 2] * 2)}`);
    assert.ok(c && c[0] < p[i + 1] && c[1] > p[i + 1], `photo stays at ${p[i].toFixed(1)}, ${p[i + 1].toFixed(1)}, ${p[i + 2].toFixed(1)}`);
  }
  assert.ok(CLAIMS.some((c) => c.by === 'tower') && CLAIMS.some((c) => c.by === 'tyn'));
});

test('the output is the same every time', async () => { assert.deepEqual((await run(buildTower)).surfaces, tower.surfaces); });

test('a pointed arch keeps its shape when it gets smaller', () => {
  const big = arch(0, 2, 0, 3, 3, 8), small = inset(big, 0.5);
  assert.deepEqual(small.ring[0], [-1.5, 0.5]); assert.ok(Math.abs(small.ring[2][0] - 1.5) < 0.05); assert.ok(small.ring.every(([a, y]) => Math.abs(a) <= 1.55 && y < 5.6));
});
