/**
 * Charles Bridge between its last eastern bay and the Old Town tower, in its own coordinates: `q` metres along, `o` metres across
 * (south is positive). The two lines are the middles of the parapets, read from cross sections of the photographed mesh every 3 m.
 */
const FROM = [-110, 7.5], TO = [-2, 34], LENGTH = Math.hypot(TO[0] - FROM[0], TO[1] - FROM[1]);
export const ALONG = [(TO[0] - FROM[0]) / LENGTH, (TO[1] - FROM[1]) / LENGTH] as const, ACROSS = [-ALONG[1], ALONG[0]] as const;
const NORTH = [[19, -0.9], [29, -0.95], [50, -1.0], [62, -1.2], [71, -1.05], [83, -0.85], [97.2, -0.45]], SOUTH = [[19, 9.25], [35, 9.1], [50, 9.25], [62, 8.9], [71, 8.95], [83, 9.15], [97.2, 9.35]];
/** Where the new deck starts and where the tower begins and ends. */
export const START = 19, TOWER = 97.2, END = 111.2;

const between = (line: number[][], q: number) => {
  let i = 0; while (i < line.length - 2 && line[i + 1][0] < q) i++;
  const [a, b] = [line[i], line[i + 1]], t = Math.min(1, Math.max(0, (q - a[0]) / (b[0] - a[0])));
  return a[1] + (b[1] - a[1]) * t;
};
export const north = (q: number) => between(NORTH, q), south = (q: number) => between(SOUTH, q);
export const toBridge = (x: number, z: number) => { const u = x - FROM[0], v = z - FROM[1]; return [u * ALONG[0] + v * ALONG[1], u * ACROSS[0] + v * ACROSS[1]] as const; };
export const fromBridge = (q: number, o: number) => [FROM[0] + ALONG[0] * q + ACROSS[0] * o, FROM[1] + ALONG[1] * q + ACROSS[1] * o] as const;
/** On the roadway, parapets included. */
export const onBridge = (x: number, z: number, more = 0) => { const [q, o] = toBridge(x, z); return q > START && q < TOWER && o > north(q) - more && o < south(q) + more; };
/** The pointed gate through the tower: middle, half width, height where the curve starts, height of the tip. */
export const GATE = { o: 4.5, half: 3.8, spring: 2.8, tip: 8.2 };
/** Height of the gate `across` metres from its middle, or 0 outside it. */
export const gateHeight = (across: number) => {
  const { half, spring, tip } = GATE, rise = tip - spring, r = (half * half + rise * rise) / (2 * half), a = Math.abs(across);
  return a >= half ? 0 : spring + Math.sqrt(Math.max(0, r * r - (a + r - half) ** 2));
};
export const inGate = (x: number, z: number) => { const [q, o] = toBridge(x, z); return q >= TOWER && q < END && Math.abs(o - GATE.o) < GATE.half; };
/** The nearest point of the roadway proper, clear of the parapets. */
export const roadway = (x: number, z: number) => { const [q, o] = toBridge(x, z); return fromBridge(q, Math.min(south(q) - 1.2, Math.max(north(q) + 1.2, o))); };
/** On or beside the tower, where the lining of the gate already closes the photo. */
export const nearGate = (x: number, z: number) => { const [q, o] = toBridge(x, z); return q > TOWER - 2 && q < END + 2 && o > -4 && o < 13; };
