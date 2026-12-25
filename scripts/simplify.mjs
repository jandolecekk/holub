// Edge-collapse mesh reduction with quadric errors that keeps texture seams together.
// Vertices only move onto existing ones, so skin weights and texture positions stay valid.

/** corners: [position index, uv index] per triangle corner. Returns the kept corners. */
export function simplify(points, triangles, target, importance = () => 1) {
  const count = points.length / 3, Q = new Float64Array(count * 10), at = (p) => [points[p * 3], points[p * 3 + 1], points[p * 3 + 2]];
  const tris = triangles.map((t) => t.map((c) => [...c])), alive = tris.map(() => true), fans = Array.from({ length: count }, () => new Set());
  let left = tris.length;
  const plane = (p, n, d, w) => { const q = [n[0] * n[0], n[0] * n[1], n[0] * n[2], n[0] * d, n[1] * n[1], n[1] * n[2], n[1] * d, n[2] * n[2], n[2] * d, d * d]; for (let i = 0; i < 10; i++) Q[p * 10 + i] += q[i] * w; };
  const normal = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
  const edges = new Map(), key = (a, b) => (a < b ? a * count + b : b * count + a);
  tris.forEach((t, i) => {
    const [a, b, c] = t.map(([p]) => at(p)), n = normal(a, b, c), l = Math.hypot(...n) || 1e-12, m = n.map((v) => v / l), d = -(m[0] * a[0] + m[1] * a[1] + m[2] * a[2]);
    for (const [p] of t) { fans[p].add(i); plane(p, m, d, l * importance(p)); }
    for (let k = 0; k < 3; k++) { const e = key(t[k][0], t[(k + 1) % 3][0]); edges.set(e, (edges.get(e) ?? []).concat(i)); }
  });
  // Open borders, such as sleeves, get walls so they do not shrink.
  for (const [e, list] of edges) if (list.length === 1) {
    const p = Math.floor(e / count), q = e % count, a = at(p), b = at(q), t = tris[list[0]], n = normal(...t.map(([v]) => at(v))), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]], l = Math.hypot(...w) || 1e-12, m = w.map((v) => v / l), d = -(m[0] * a[0] + m[1] * a[1] + m[2] * a[2]), size = (u[0] ** 2 + u[1] ** 2 + u[2] ** 2) * 4;
    plane(p, m, d, size); plane(q, m, d, size);
  }
  const error = (p, q) => {
    const [x, y, z] = at(q); let sum = 0;
    for (const o of [p * 10, q * 10]) sum += Q[o] * x * x + 2 * Q[o + 1] * x * y + 2 * Q[o + 2] * x * z + 2 * Q[o + 3] * x + Q[o + 4] * y * y + 2 * Q[o + 5] * y * z + 2 * Q[o + 6] * y + Q[o + 7] * z * z + 2 * Q[o + 8] * z + Q[o + 9];
    const [a, b, c] = at(p);
    return Math.max(0, sum) + 1e-9 * Math.hypot(a - x, b - y, c - z);
  };
  const heap = [], stamp = new Uint32Array(count);
  const push = (item) => { let i = heap.push(item) - 1; while (i) { const up = (i - 1) >> 1; if (heap[up][0] <= item[0]) break; heap[i] = heap[up]; i = up; } heap[i] = item; };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { let k = i * 2 + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= last[0]) break; heap[i] = heap[k]; i = k; } heap[i] = last; } return top; };
  const offer = (p, q) => { push([error(p, q), p, q, stamp[p], stamp[q]]); push([error(q, p), q, p, stamp[q], stamp[p]]); };
  for (const e of edges.keys()) offer(Math.floor(e / count), e % count);

  while (left > target && heap.length) {
    const [, p, q, sp, sq] = pop();
    if (stamp[p] !== sp || stamp[q] !== sq || !fans[p].size) continue;
    // Each texture corner of p needs a partner at q in the same patch of the texture.
    const partner = new Map(), shared = [], moved = [];
    for (const i of fans[p]) { const t = tris[i], other = t.find(([v]) => v === q); if (other) { shared.push(i); partner.set(t.find(([v]) => v === p)[1], other[1]); } else moved.push(i); }
    if (!shared.length || shared.length > 6 || moved.some((i) => !partner.has(tris[i].find(([v]) => v === p)[1]))) continue;
    const flips = moved.some((i) => {
      const before = normal(...tris[i].map(([v]) => at(v))), after = normal(...tris[i].map(([v]) => at(v === p ? q : v)));
      return before[0] * after[0] + before[1] * after[1] + before[2] * after[2] < 0.25 * Math.hypot(...before) * Math.hypot(...after);
    });
    if (flips) continue;
    for (const i of shared) { alive[i] = false; left--; for (const [v] of tris[i]) fans[v].delete(i); }
    for (const i of moved) { const c = tris[i].find(([v]) => v === p); c[1] = partner.get(c[1]); c[0] = q; fans[q].add(i); }
    fans[p].clear();
    for (let i = 0; i < 10; i++) Q[q * 10 + i] += Q[p * 10 + i];
    stamp[q]++; stamp[p]++;
    const around = new Set([...fans[q]].flatMap((i) => tris[i].map(([v]) => v)));
    around.delete(q);
    for (const v of around) offer(v, q);
  }
  return tris.filter((_, i) => alive[i]);
}
