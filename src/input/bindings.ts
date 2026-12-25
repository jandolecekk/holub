/** Rules for changing controls. Pure: every function returns new bindings and leaves the old ones alone. */
import { ACTIONS, REQUIRED, SIDES, type Action, type Bindings, type Code, type Side, type SlotIndex, type Slots } from './actions.ts';

export interface Place { action: Action; side: Side; slot: SlotIndex }
export type PresetName = 'simple' | 'classic' | 'expert';
export const PRESETS: readonly PresetName[] = ['simple', 'classic', 'expert'];

type Table = Record<Action, Slots>;
const NONE: Slots = [null, null];

const PAD: Table = {
  turnLeft: ['Axis0-', 'Pad14'], turnRight: ['Axis0+', 'Pad15'], climb: ['Axis1-', 'Pad12'], descend: ['Axis1+', 'Pad13'],
  flap: ['Pad0', null], dive: ['Pad1', 'Pad7'], drop: ['Pad2', 'Pad5'], land: ['Pad3', null], lookBack: ['Pad4', null],
  coo: ['Pad10', null], centre: ['Pad11', null], restart: ['Pad8', null], pause: ['Pad9', null], mute: NONE,
};
const COMMON: Pick<Table, 'turnLeft' | 'turnRight' | 'restart' | 'pause' | 'mute'> = {
  turnLeft: ['KeyA', 'ArrowLeft'], turnRight: ['KeyD', 'ArrowRight'], restart: ['KeyR', null], pause: ['KeyP', null], mute: ['KeyM', null],
};
const KEYS: Record<PresetName, Table> = {
  simple: {
    ...COMMON, climb: ['KeyW', 'ArrowUp'], descend: NONE, flap: NONE, dive: ['KeyS', 'ArrowDown'], drop: ['Space', 'Mouse0'],
    land: NONE, lookBack: NONE, coo: ['KeyQ', null], centre: NONE,
  },
  classic: {
    ...COMMON, climb: ['KeyW', 'ArrowUp'], descend: ['KeyS', 'ArrowDown'], flap: ['Space', null], dive: ['ShiftLeft', 'KeyQ'], drop: ['KeyE', 'Mouse0'],
    land: ['KeyC', null], lookBack: ['KeyV', null], coo: ['KeyG', null], centre: ['KeyX', null],
  },
  expert: {
    ...COMMON, turnLeft: ['KeyA', null], turnRight: ['KeyD', null], climb: ['KeyS', null], descend: ['KeyW', null],
    flap: ['Space', null], dive: ['ShiftLeft', null], drop: ['KeyF', 'Mouse0'],
    land: ['KeyC', null], lookBack: ['KeyV', 'Mouse2'], coo: ['KeyG', null], centre: ['KeyX', null],
  },
};

/** Browser and system keys: Ctrl+W closes the tab, Esc always pauses, Tab moves through menus. */
const RESERVED = /^(Escape|Tab|(Control|Alt|Meta|OS)(Left|Right)?|F\d+|ContextMenu|CapsLock|NumLock|ScrollLock|PrintScreen|Fn\w*|Unidentified|Power|Sleep|WakeUp|(Browser|Media|Audio|Launch)\w+)$/;

/** Can this button be used at all? Esc, Ctrl, Alt, Cmd, Tab and browser keys such as F5 cannot. */
export function allowed(code: Code, side: Side): boolean {
  if (side === 'pad') return /^(Pad\d{1,2}|Axis\d[+-])$/.test(code);
  return /^[A-Z][A-Za-z0-9]*$/.test(code) && !/^(Pad\d|Axis\d)/.test(code) && (!code.startsWith('Mouse') || /^Mouse[0-4]$/.test(code)) && !RESERVED.test(code);
}

/** Other actions that already use the code. The same action's other slot does not count. */
export function takenBy(bindings: Bindings, code: Code, { action: own, side }: Place): Place[] {
  return ACTIONS.filter((action) => action !== own).flatMap((action) =>
    ([0, 1] as const).filter((slot) => bindings[action][side][slot] === code).map((slot) => ({ action, side, slot })));
}

const copy = (bindings: Bindings): Bindings =>
  Object.fromEntries(ACTIONS.map((action) => [action, { keys: [...bindings[action].keys], pad: [...bindings[action].pad] }])) as unknown as Bindings;
const stranded = (bindings: Bindings, side: Side) => REQUIRED.some((action) => bindings[action][side].every((code) => code === null));

/** `swap` gives the other action what was in this slot, `both` lets the two share. Returns null when a required action would end up empty. */
export function assign(bindings: Bindings, place: Place, code: Code, how: 'swap' | 'both' = 'both'): Bindings | null {
  const next = copy(bindings), own = next[place.action][place.side];
  let former = own[place.slot];
  if (how === 'swap' && former !== code) {
    for (const other of takenBy(bindings, code, place)) {
      const slots = next[other.action][place.side];
      slots[other.slot] = null;
      if (former && !slots.includes(former)) { slots[other.slot] = former; former = null; }
    }
  }
  if (own[1 - place.slot] === code) own[1 - place.slot] = null;
  own[place.slot] = code;
  return stranded(next, place.side) ? null : next;
}

/** Empties a slot. Returns null when a required action would end up empty. */
export function clear(bindings: Bindings, { action, side, slot }: Place): Bindings | null {
  const next = copy(bindings);
  next[action][side][slot] = null;
  return stranded(next, side) ? null : next;
}

export function presetBindings(preset: PresetName): Bindings {
  return copy(Object.fromEntries(ACTIONS.map((action) => [action, { keys: KEYS[preset][action], pad: PAD[action] }])) as Bindings);
}

/** Puts one action back to what the preset has. Buttons taken by others meanwhile are shared, not stolen. */
export function resetAction(bindings: Bindings, action: Action, preset: PresetName): Bindings {
  return { ...copy(bindings), [action]: presetBindings(preset)[action] };
}

/** Reads saved data that may be old, damaged or edited by hand. Anything wrong falls back to the preset. */
export function readBindings(raw: unknown, preset: PresetName): Bindings {
  const result = presetBindings(preset);
  if (!raw || typeof raw !== 'object') return result;
  for (const action of ACTIONS) for (const side of SIDES) {
    const slots: unknown = (raw as Partial<Record<Action, Partial<Record<Side, unknown>>>>)[action]?.[side];
    if (!Array.isArray(slots) || slots.length !== 2 || !slots.every((code) => code === null || (typeof code === 'string' && allowed(code, side)))) continue;
    if (slots[0] !== null && slots[0] === slots[1]) slots[1] = null;
    if (REQUIRED.includes(action) && slots[0] === null && slots[1] === null) continue;
    result[action][side] = [slots[0], slots[1]];
  }
  return result;
}
