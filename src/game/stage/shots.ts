/** The camera moves of the menu, as numbers. One camera, one ledge: only small steps and the lens. */
import type { ScreenId } from '../career-types.ts';

export interface Shot {
  /** Metres from the pigeon's place: right, up, back. */
  right: number; up: number; back: number;
  /** Degrees added to the heading of the stage, and up or down. */
  yaw: number; pitch: number;
  /** Degrees from the bottom to the top of the picture. */
  fov: number;
  /** Shares of the picture the view is moved by, to leave room for words: right on wide screens, up on phones. */
  aside: number; lift: number;
}
/** `tall` is what differs when the words stand below, `turn` how many degrees further right to look when the window is not wide. */
export type Framing = Shot & { tall?: Partial<Shot>; turn?: number };
/** What the pigeon does there: place on the ledge, where it looks, whether it sits low. */
export interface Act { along: number; turn: number; low: number }

const BASE: Shot = { right: -0.25, up: 1.0, back: 2.9, yaw: 1, pitch: -6.2, fov: 42, aside: 0.17, lift: 0.27 };
export const SHOTS: Record<ScreenId, Framing> = {
  title: { ...BASE, turn: 3.2, tall: { up: 0.85, yaw: 7, fov: 68, lift: 0.18 } },
  daily: { ...BASE, right: -0.5, back: 2.6, yaw: 4, pitch: -8, fov: 37 },
  tasks: { ...BASE, right: 0.1, up: 1.15, back: 2.5, yaw: 3, pitch: -8, fov: 38 },
  birds: { ...BASE, right: 0.1, up: 0.85, back: 2.75, yaw: 0, pitch: -8, fov: 40, aside: 0.2 },
  archive: { ...BASE, right: -0.1, up: 1.55, back: 2.4, yaw: -1, pitch: -22, fov: 42 },
  settings: { ...BASE, right: -0.2, back: 3.1, yaw: 0, fov: 40, aside: 0.36 },
  about: { ...BASE, right: -0.7, up: 0.75, back: 2.2, yaw: 8, pitch: -4, fov: 38 },
  pause: BASE, paper: BASE,
};
/** Turn in degrees from the heading: 0 shows its back, 90 looks out of the picture to the right, 180 at the camera. */
export const ACTS: Record<ScreenId, Act> = {
  title: { along: 0, turn: 128, low: 0 }, daily: { along: -0.1, turn: 60, low: 0 }, tasks: { along: 0.1, turn: 25, low: 0 },
  birds: { along: 0.55, turn: 215, low: 0 }, archive: { along: 0, turn: 150, low: 0.35 }, settings: { along: 0.1, turn: 100, low: 0.5 },
  about: { along: -0.1, turn: 165, low: 0 }, pause: { along: 0, turn: 0, low: 0 }, paper: { along: 0, turn: 0, low: 0 },
};

/** A long lens: how narrow the view has to be to fill it with a place this far away. */
export const lens = (distance: number) => Math.min(38, Math.max(11, (2 * Math.atan(55 / Math.max(1, distance)) * 180) / Math.PI));
/** The page puts the words under the picture only here; everywhere else they stand left of it. The same limit is in ui/menu.css. */
export const wordsBelow = (width: number, height: number) => width <= 760 && height >= width;
/** The shape the shots were composed for. */
const COMPOSED = 4 / 3;
const half = (fov: number) => Math.tan((fov * Math.PI) / 360), whole = (tan: number) => (Math.atan(tan) * 360) / Math.PI;
/** Fits a shot to the window. On a narrow one the lens opens until as much is seen from side to side as before, so bridge, sun and Castle stay in. */
export function forScreen({ tall, turn = 0, ...shot }: Framing, width: number, height: number): Shot {
  const aspect = width / height;
  if (wordsBelow(width, height)) {
    // A very slim phone sees more up and down, so that the Castle still fits.
    return { ...shot, aside: 0, ...tall, fov: tall?.fov ? Math.max(tall.fov, whole(0.32 / aspect)) : Math.min(62, shot.fov * 1.42) };
  }
  const narrow = Math.max(1, COMPOSED / aspect), room = 1 + 0.17 * Math.min(1, (narrow - 1) * 3);
  return { ...shot, lift: 0, yaw: shot.yaw + turn * Math.min(1, Math.max(0, (2 - aspect) * 2)), fov: Math.min(90, whole(half(shot.fov) * narrow * room)) };
}
