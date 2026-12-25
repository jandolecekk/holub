import * as THREE from 'three';

/**
 * PLACEHOLDERS. Draped standing figures made from formulas, only to hold the place and outline of the real statues.
 * Height 1, feet at 0, looking along +z. `deep` tells how much sky a spot sees: folds are dark.
 */
export type Placeholder = 'mary' | 'bishop' | 'monk';

type V = [number, number, number];
const mix = (a: number, b: number, t: number) => a + (b - a) * t, clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Smooth value along a list of [place, value]. */
const along = (list: [number, number][], t: number) => { let i = 0; while (i < list.length - 2 && list[i + 1][0] < t) i++; const [a, b] = [list[i], list[i + 1]], u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1); return mix(a[1], b[1], u * u * (3 - 2 * u)); };
/** A fold: round on top, narrow in the valley. */
const fold = (x: number) => 1 - 2 * Math.pow(Math.abs(Math.sin(x)), 0.6);

class Clay {
  position: number[] = []; deep: number[] = []; index: number[] = [];
  /** A closed skin of rings; `at` gives place and sky for ring i of n and turn 0 to 1. */
  skin(rings: number, sides: number, at: (t: number, turn: number) => { p: V; deep: number }) {
    const first = this.position.length / 3;
    for (let r = 0; r <= rings; r++) for (let s = 0; s < sides; s++) { const { p, deep } = at(r / rings, s / sides); this.position.push(...p); this.deep.push(clamp(deep, 0, 1)); }
    for (let r = 0; r < rings; r++) for (let s = 0; s < sides; s++) { const a = first + r * sides + s, b = first + r * sides + ((s + 1) % sides); this.index.push(a, b, a + sides, b, b + sides, a + sides); }
  }
  ball(c: V, r: V, deep = 0.9, sides = 20) { this.skin(12, sides, (t, turn) => { const v = -Math.cos(t * Math.PI), w = Math.sin(t * Math.PI), a = turn * Math.PI * 2; return { p: [c[0] + Math.sin(a) * w * r[0], c[1] + v * r[1], c[2] + Math.cos(a) * w * r[2]], deep: deep * (0.75 + 0.25 * v) }; }); }
  /** Sleeve, staff or neck: a tube through points with a radius each; `pleats` give it folds across. */
  tube(points: V[], radius: number[], sides = 14, pleats = 0) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), side = new THREE.Vector3(), up = new THREE.Vector3(), p = new THREE.Vector3(), way = new THREE.Vector3();
    this.skin(points.length * 6, sides, (t, turn) => {
      curve.getPoint(t, p); curve.getTangent(t, way); side.set(0, 0, 1); if (Math.abs(way.z) > 0.9) side.set(1, 0, 0); up.crossVectors(way, side).normalize(); side.crossVectors(up, way).normalize();
      const a = turn * Math.PI * 2, f = pleats ? fold(t * pleats + Math.sin(a) * 1.3) : 0, k = Math.min(radius.length - 2, Math.floor(t * (radius.length - 1))), end = t < 0.02 || t > 0.98 ? 0.3 : 1, r = mix(radius[k], radius[k + 1], t * (radius.length - 1) - k) * (1 + 0.13 * f) * end;
      return { p: [p.x + (side.x * Math.cos(a) + up.x * Math.sin(a)) * r, p.y + (side.y * Math.cos(a) + up.y * Math.sin(a)) * r, p.z + (side.z * Math.cos(a) + up.z * Math.sin(a)) * r], deep: 0.75 + 0.25 * f };
    });
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3)); g.setAttribute('deep', new THREE.Float32BufferAttribute(this.deep, 1)); g.setIndex(this.index); g.computeVertexNormals();
    return g;
  }
}

export function placeholder(kind: Placeholder): THREE.BufferGeometry {
  const c = new Clay(), sway = (y: number) => 0.022 * Math.sin(y * 3.4), seed = kind === 'mary' ? 0.4 : kind === 'bishop' ? 1.7 : 3.1;
  const wide: [number, number][] = [[0, 0.185], [0.12, 0.165], [0.35, 0.15], [0.52, 0.142], [0.62, 0.125], [0.74, 0.148], [0.80, 0.138], [0.835, 0.075], [0.86, 0.036], [0.9, 0.032]];
  const thick: [number, number][] = [[0, 0.165], [0.12, 0.14], [0.35, 0.125], [0.52, 0.118], [0.62, 0.1], [0.74, 0.108], [0.80, 0.082], [0.835, 0.055], [0.86, 0.036], [0.9, 0.032]];
  // The robe: long folds that gather at the belt, a cloak drawn across, one knee pushing forward.
  c.skin(72, 112, (t, turn) => {
    const y = t * 0.9, a = turn * Math.PI * 2, front = Math.cos(a), low = 1 - clamp(y / 0.62, 0, 1), high = clamp((y - 0.62) / 0.1, 0, 1) * (1 - clamp((y - 0.76) / 0.08, 0, 1));
    const long = fold(a * 6.5 + Math.sin(a * 2 + seed) * 1.6 + y * 1.2 + seed), across = fold(a * 1.5 + y * 21 + seed * 2), cloak = clamp((front * 0.6 + Math.sin(a + seed) * 0.5 + 0.35 - y * 0.5) * 4, 0, 1);
    const f = mix(long, across, cloak * 0.55 * (1 - low * 0.55)), size = 0.006 + 0.019 * low + 0.006 * high, knee = 0.035 * Math.exp(-(((a > Math.PI ? a - 2 * Math.PI : a) - 0.55) ** 2) / 0.16 - (y - 0.33) ** 2 / 0.02);
    const neck = 1 - clamp((y - 0.78) / 0.05, 0, 1), r = f * size * neck + knee + cloak * 0.008 * neck;
    return { p: [Math.sin(a) * (along(wide, y) + r) + sway(y), y, front * (along(thick, y) + r) + 0.01], deep: 0.62 + 0.38 * f * neck + (1 - neck) * 0.1 };
  });
  c.skin(4, 32, (t, turn) => { const a = turn * Math.PI * 2, r = [0.2, 0.215, 0.215, 0.2, 0][Math.round(t * 4)]; return { p: [Math.sin(a) * r, [-0.012, 0, 0.018, 0.026, 0.026][Math.round(t * 4)], Math.cos(a) * r], deep: 0.7 }; });
  const x = sway(0.92);
  c.ball([x, 0.93, 0.018], [0.040, 0.055, 0.048]);
  c.ball([x, 0.925, 0.066], [0.009, 0.014, 0.010], 0.9, 8);
  if (kind === 'mary') {
    // Veil over the head and shoulders, a crown, hands held together.
    c.skin(22, 40, (t, turn) => { const y = mix(0.765, 0.995, t), a = turn * Math.PI * 2, open = clamp(Math.cos(a) * 2.4 - 1.5, 0, 1), r = along([[0.765, 0.128], [0.82, 0.098], [0.87, 0.066], [0.93, 0.057], [0.97, 0.044], [0.995, 0.004]], y) + 0.006 * fold(a * 4.5 + y * 9); return { p: [x + Math.sin(a) * r, y, Math.cos(a) * r * (1 - 0.42 * open * (y < 0.975 ? 1 : 0)) * 0.95 - 0.006], deep: 0.72 + 0.28 * fold(a * 4.5 + y * 9) }; });
    c.skin(3, 40, (t, turn) => { const a = turn * Math.PI * 2, tip = Math.abs(Math.sin(a * 4)) * 0.022; return { p: [x + Math.sin(a) * (0.043 + t * 0.012), 0.972 + t * (0.022 + tip), Math.cos(a) * (0.043 + t * 0.012) - 0.004], deep: 0.95 }; });
    for (const s of [-1, 1]) { c.tube([[s * 0.13 + x, 0.765, 0], [s * 0.185, 0.64, 0.045], [s * 0.10, 0.625, 0.125], [s * 0.022, 0.70, 0.158]], [0.044, 0.05, 0.047, 0.026], 16, 8); c.ball([s * 0.011 + x * 0.5, 0.735, 0.165], [0.011, 0.034, 0.014], 0.95, 10); }
  } else {
    c.ball([x, 0.885, 0.042], [0.028, 0.042, 0.024], 0.8, 14); // beard
    if (kind === 'bishop') c.skin(10, 24, (t, turn) => { const a = turn * Math.PI * 2; return { p: [x + Math.sin(a) * along([[0, 0.043], [0.45, 0.05], [1, 0.003]], t), 0.955 + t * 0.105, Math.cos(a) * along([[0, 0.046], [0.5, 0.034], [1, 0.004]], t) + 0.008], deep: 0.92 }; });
    else c.skin(16, 32, (t, turn) => { const a = turn * Math.PI * 2, y = mix(0.80, 0.992, t), open = clamp(Math.cos(a) * 2.2 - 1.2, 0, 1), r = along([[0.80, 0.09], [0.86, 0.06], [0.94, 0.057], [0.992, 0.006]], y); return { p: [x + Math.sin(a) * r, y, Math.cos(a) * r * (1 - 0.5 * open) - 0.012], deep: 0.7 }; });
    // One arm blesses, the other holds a crozier or a book.
    c.tube([[-0.13 + x, 0.765, 0], [-0.205, 0.665, 0.05], [-0.175, 0.72, 0.135], [-0.155, 0.785, 0.165]], [0.044, 0.054, 0.045, 0.019], 16, 8); c.ball([-0.15, 0.815, 0.17], [0.014, 0.034, 0.012], 0.95, 10);
    c.tube([[0.13 + x, 0.765, 0], [0.20, 0.63, 0.04], [0.175, 0.60, 0.125], [0.165, 0.625, 0.155]], [0.044, 0.056, 0.048, 0.024], 16, 8); c.ball([0.165, 0.64, 0.162], [0.02, 0.024, 0.018], 0.95, 10);
    if (kind === 'bishop') { c.tube([[0.172, 0.0, 0.165], [0.168, 0.5, 0.165], [0.165, 0.98, 0.163]], [0.008, 0.008, 0.008], 8); c.tube([[0.165, 0.975, 0.163], [0.168, 1.05, 0.165], [0.198, 1.085, 0.168], [0.222, 1.05, 0.168], [0.2, 1.03, 0.166]], [0.009, 0.01, 0.01, 0.008, 0.005], 8); }
    else c.skin(1, 4, (t, turn) => { const a = (turn + 0.125) * Math.PI * 2; return { p: [0.165 + Math.sign(Math.sin(a)) * 0.045, 0.615 + (Math.cos(a) > 0 ? 0.105 : 0), 0.15 + t * 0.035], deep: 0.85 }; });
  }
  return c.geometry();
}
