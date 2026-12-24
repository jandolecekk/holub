import * as THREE from 'three';

export interface Station { z: number; /** Half outline from the middle of the floor to the middle of the roof. */ outline: [x: number, y: number][] }

/** Skins a body over cross-sections, like a hull. Smooth normals; `top` holds the roof height at each corner. */
export function loft(stations: Station[]): THREE.BufferGeometry {
  const positions: number[] = [], tops: number[] = [], indices: number[] = [], n = stations[0].outline.length, ring = n * 2 - 2;
  for (const { z, outline } of stations) {
    const top = outline[n - 1][1];
    const all = [...outline, ...outline.slice(1, -1).reverse().map(([x, y]): [number, number] => [-x, y])];
    for (const [x, y] of all) { positions.push(x, y, z); tops.push(top); }
  }
  for (let s = 0; s + 1 < stations.length; s++) for (let k = 0; k < ring; k++) {
    const a = s * ring + k, b = s * ring + ((k + 1) % ring), c = a + ring, d = b + ring;
    indices.push(a, b, c, b, d, c);
  }
  // Both ends are closed with a fan.
  for (const [s, flip] of [[0, true], [stations.length - 1, false]] as const) for (let k = 1; k + 1 < ring; k++) indices.push(s * ring, s * ring + (flip ? k + 1 : k), s * ring + (flip ? k : k + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('top', new THREE.Float32BufferAttribute(tops, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Straight lines between [position, value] pairs, eased so the curve has no kinks. */
export function curve(points: [at: number, value: number][], at: number): number {
  if (at <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [a, va] = points[i - 1], [b, vb] = points[i];
    if (at > b) continue;
    const slope = (k: number) => { const p = points[Math.max(0, k - 1)], q = points[Math.min(points.length - 1, k + 1)]; return (q[1] - p[1]) / (q[0] - p[0] || 1); };
    const h = b - a, t = (at - a) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * va + (t3 - 2 * t2 + t) * h * slope(i - 1) * 0.6 + (3 * t2 - 2 * t3) * vb + (t3 - t2) * h * slope(i) * 0.6;
  }
  return points.at(-1)![1];
}
