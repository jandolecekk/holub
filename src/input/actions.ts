/** What the player can do. The game asks for these, never for keys. */
export const ACTIONS = [
  'turnLeft', 'turnRight', 'climb', 'descend', 'flap', 'dive', 'drop', 'land',
  'lookBack', 'coo', 'centre', 'restart', 'pause', 'mute',
] as const;
export type Action = (typeof ACTIONS)[number];

/** Without these the game cannot be played, so they always keep at least one button per device. */
export const REQUIRED: readonly Action[] = ['turnLeft', 'turnRight', 'drop'];

/**
 * One physical button, written as text so it can be saved:
 * a key as `event.code` ("KeyA", "ArrowLeft"), a mouse button as "Mouse0" (left), "Mouse1" (middle), "Mouse2" (right),
 * a gamepad button as "Pad0", half of a gamepad axis as "Axis0-" or "Axis0+".
 */
export type Code = string;

/** `keys` holds keys and mouse buttons, `pad` holds gamepad buttons and axes. */
export type Side = 'keys' | 'pad';
export const SIDES: readonly Side[] = ['keys', 'pad'];
export type Slots = [Code | null, Code | null];
export type Bindings = Record<Action, Record<Side, Slots>>;
export type SlotIndex = 0 | 1;
