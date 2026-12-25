/** Places that a builder of their own makes. The general builders for facades, roofs and ground leave them alone. */
export interface Claim { by: 'tower' | 'tyn' | 'column'; /** Middle and half size in metres, x and z, turned by `angle`. */ at: [number, number]; half: [number, number]; angle: number }

export const CLAIMS: Claim[] = [
  // Old Town Bridge Tower with its stair turret and passage.
  { by: 'tower', at: [-9.99, 36.79], half: [5.75, 5.90], angle: 0.2723 },
  { by: 'tower', at: [-11.78, 44.13], half: [2.20, 1.65], angle: 0.2723 },
  // Church before Tyn: west front with both towers, then nave and aisles.
  { by: 'tyn', at: [618.99, -128.41], half: [6.45, 17.20], angle: -0.3142 },
  { by: 'tyn', at: [647.64, -138.77], half: [24.00, 15.80], angle: -0.3142 },
];
