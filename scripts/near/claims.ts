/** Places that a builder of their own makes. The general builders for facades, roofs and ground leave them alone. */
export interface Claim { by: 'tower' | 'tyn' | 'column'; /** Middle and half size in metres, x and z, turned by `angle`. */ at: [number, number]; half: [number, number]; angle: number }

export const CLAIMS: Claim[] = [];
