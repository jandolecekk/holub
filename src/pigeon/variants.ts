/** What one kind of pigeon looks like, as plain numbers, so more birds can be added without touching the model. */
export interface Plumage {
  /** Colours in 0xrrggbb, as measured in neutral light. The scene lights tint them. */
  back: number; belly: number; rump: number; breast: number; neck: number; head: number;
  wing: number; wingShade: number; quill: number; lining: number; tail: number; bar: number;
  bill: number; cere: number; legs: number; iris: number;
  /** Dark bars across the greater coverts and the secondaries, and the band of the tail: start and end along the feather. An end past 1 runs off the tip, a start of 2 means none. */
  bars: [[number, number], [number, number]]; tailBar: [number, number];
  /** Strength of the green and purple neck, 0 to about 1.5. */
  gloss: number;
  /** Chequered wings: 0 none, 1 nearly every covert has a dark patch with a pale notch. */
  checker: number;
  /** Pied: share of the bird covered by white patches, 0 to 1. */
  mottle: number;
}

/** Body shape: 1 is an average rock dove. */
export interface Build { size: number; width: number; depth: number }

export interface PigeonVariant { id: string; plumage: Plumage; build: Build }

/** The common city pigeon, and the default. */
export const BLUE_BAR: PigeonVariant = {
  id: 'blue-bar',
  plumage: {
    back: 0x9f9991, belly: 0x938d86, rump: 0xc0b9af, breast: 0x6d6562, neck: 0x3f3e3d, head: 0x5e5a55,
    wing: 0xb0aba3, wingShade: 0xa39d95, quill: 0x4d4642, lining: 0xcfccc7, tail: 0x85827e, bar: 0x2a2826,
    bill: 0x2b282a, cere: 0xb5afa9, legs: 0x75443e, iris: 0xa8461c,
    bars: [[0.58, 1.2], [0.75, 1.2]], tailBar: [0.74, 0.96], gloss: 1, checker: 0, mottle: 0,
  },
  build: { size: 1, width: 0.96, depth: 0.93 },
};

const variant = (id: string, plumage: Partial<Plumage>, build: Partial<Build> = {}): PigeonVariant =>
  ({ id, plumage: { ...BLUE_BAR.plumage, ...plumage }, build: { ...BLUE_BAR.build, ...build } });
const NONE: [number, number] = [2, 2];

/** Birds the game can offer later. The first one is the default. */
export const VARIANTS: readonly PigeonVariant[] = [
  BLUE_BAR,
  variant('checker', { back: 0x8f8c88, wing: 0xa8a5a1, wingShade: 0x9a9793, rump: 0xb9b6b1, checker: 0.85 }),
  variant('red-bar', {
    back: 0xb8a79c, belly: 0xb3a69d, rump: 0xddd5cd, breast: 0x84594d, neck: 0x6b4038, head: 0x96766a, wing: 0xccc0b7, wingShade: 0xbfb1a7,
    quill: 0xa5978d, lining: 0xdcd5ce, tail: 0xb9ada4, bar: 0x82473a, bill: 0x6b5a54, tailBar: NONE, gloss: 0.7,
  }),
  variant('white', {
    back: 0xe6e3de, belly: 0xe1ded8, rump: 0xebe8e3, breast: 0xe0dcd6, neck: 0xdedad4, head: 0xe6e3de, wing: 0xe9e6e1, wingShade: 0xe2dfd9,
    quill: 0xdad6cf, lining: 0xebe8e3, tail: 0xe4e1db, bill: 0xc9a79c, cere: 0xd9d2cc, iris: 0x3a2418, bars: [NONE, NONE], tailBar: NONE, gloss: 0.12,
  }),
  variant('dark', {
    back: 0x474441, belly: 0x4a4744, rump: 0x4e4b48, breast: 0x3f3b3a, neck: 0x2e2c2c, head: 0x3a3836, wing: 0x4d4a47, wingShade: 0x45423f,
    quill: 0x3a3633, lining: 0x7d7975, tail: 0x45423f, bar: 0x1f1d1c, gloss: 1.3,
  }),
  variant('pied', { mottle: 0.4 }),
  variant('fat', {}, { size: 1.03, width: 1.2, depth: 1.18 }),
  variant('slim', { checker: 0.4 }, { size: 0.96, width: 0.88, depth: 0.88 }),
];
