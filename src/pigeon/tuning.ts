/**
 * How the chase camera looks and feels. A plain object that is read every frame, so a settings screen
 * can write to it at any moment and sees the change in the next frame. With prefers-reduced-motion the camera ignores
 * `tilt`, `shake`, `pullBackView` and `perchedFieldOfView`, whatever they say.
 */
export interface CameraTuning {
  /** Metres from the pigeon at cruising speed. */
  distance: number;
  /** Metres from the pigeon when it sits. */
  perchedDistance: number;
  /** Degrees above the pigeon in level flight. More shows more of its back and of the streets below. */
  elevation: number;
  /** Degrees the pigeon sits below the middle of the picture. More gives a freer view ahead. */
  framing: number;
  /** Degrees from the bottom to the top of the picture at cruising speed. */
  fieldOfView: number;
  /** The same when the pigeon sits: narrower, for a portrait. */
  perchedFieldOfView: number;
  /** Metres added to the distance at top speed. */
  pullBackDistance: number;
  /** Degrees added to the field of view at top speed. A near miss adds up to a third of it. */
  pullBackView: number;
  /** Degrees the picture leans in the hardest turn. */
  tilt: number;
  /** Degrees the view looks into the hardest turn. */
  turnLead: number;
  /** 0 to 1: trembling at top speed, close to walls and after a hit. */
  shake: number;
  /** How quickly the camera swings in behind the pigeon, per second. Low is lazy and soft, high is stiff. */
  stiffness: number;
}

const DEFAULTS: Readonly<CameraTuning> = {
  distance: 3.2, perchedDistance: 2.5, elevation: 20, framing: 13, fieldOfView: 60, perchedFieldOfView: 51,
  pullBackDistance: 0.9, pullBackView: 10, tilt: 7, turnLead: 6, shake: 0.4, stiffness: 9,
};

export const cameraTuning: CameraTuning = { ...DEFAULTS };

/** Values that still give a playable picture, for sliders. */
export const cameraTuningRanges: Readonly<Record<keyof CameraTuning, { min: number; max: number; step: number; unit: 'm' | '°' | '1/s' | '' }>> = {
  distance: { min: 2.6, max: 6, step: 0.1, unit: 'm' }, perchedDistance: { min: 2, max: 4, step: 0.1, unit: 'm' },
  elevation: { min: 8, max: 35, step: 1, unit: '°' }, framing: { min: 0, max: 18, step: 1, unit: '°' },
  fieldOfView: { min: 50, max: 90, step: 1, unit: '°' }, perchedFieldOfView: { min: 40, max: 80, step: 1, unit: '°' },
  pullBackDistance: { min: 0, max: 2.5, step: 0.1, unit: 'm' }, pullBackView: { min: 0, max: 20, step: 1, unit: '°' },
  tilt: { min: 0, max: 20, step: 1, unit: '°' }, turnLead: { min: 0, max: 15, step: 1, unit: '°' },
  shake: { min: 0, max: 1, step: 0.05, unit: '' }, stiffness: { min: 5, max: 16, step: 0.5, unit: '1/s' },
};

/** Applies what the player chose: distance as a factor, shake and tilt from 0 to 1, where half a tilt is the usual one. */
export function applyWishes({ distance, shake, tilt }: { distance: number; shake: number; tilt: number }): void {
  cameraTuning.distance = DEFAULTS.distance * distance;
  cameraTuning.perchedDistance = DEFAULTS.perchedDistance * distance;
  cameraTuning.shake = shake;
  cameraTuning.tilt = DEFAULTS.tilt * 2 * tilt;
}

export function resetCameraTuning(): void { Object.assign(cameraTuning, DEFAULTS); }
