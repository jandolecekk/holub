/** What one kind of pigeon looks like, as plain numbers, so more birds can be added without touching the model. */
export interface Plumage {
  /** Colours in 0xrrggbb, as measured in neutral light. The scene lights tint them. */
  back: number; belly: number; rump: number; breast: number; neck: number; head: number;
  wing: number; wingShade: number; quill: number; lining: number; tail: number; bar: number;
  bill: number; cere: number; legs: number; iris: number;
  /** Dark bars across the greater coverts and the secondaries, and the band of the tail: start and end along the feather. 2 means none. */
  bars: [[number, number], [number, number]]; tailBar: [number, number];
  /** Strength of the green and purple neck, 0 to about 1.5. */
  gloss: number;
}

/** Body shape: 1 is an average rock dove. */
export interface Build { size: number; width: number; depth: number }

export interface PigeonVariant { id: string; plumage: Plumage; build: Build }

/** The common city pigeon, and the default. */
export const BLUE_BAR: PigeonVariant = {
  id: 'blue-bar',
  plumage: {
    back: 0x9297a3, belly: 0x858a97, rump: 0xd5d8dc, breast: 0x67646f, neck: 0x474e59, head: 0x656c7a,
    wing: 0xb3b7c0, wingShade: 0xa4a9b3, quill: 0x6c6a6f, lining: 0xc3c6cc, tail: 0x7d828e, bar: 0x2d2c2f,
    bill: 0x2b282a, cere: 0xb5afa9, legs: 0x84403b, iris: 0xc44e14,
    bars: [[0.62, 0.95], [0.7, 0.9]], tailBar: [0.76, 0.93], gloss: 1,
  },
  build: { size: 1, width: 1, depth: 1 },
};
