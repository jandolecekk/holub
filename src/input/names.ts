/** Readable names of keys, mouse buttons and gamepad buttons. */
import type { Options } from '../game/options.ts';
import type { Action, Code, Side } from './actions.ts';

type Language = 'cs' | 'en';
export interface NameOptions {
  letters?: Record<Code, string>; language: Language;
  /** From navigator.keyboard.getLayoutMap(), where the browser has it. */
  layout?: { get(code: string): string | undefined } | null;
  /** Shorter words for hints and small buttons. */
  short?: boolean;
}

type Name = string | [cs: string, en: string];
const NAMES: Record<Code, Name> = {
  Space: ['Mezerník', 'Space'], ArrowLeft: '←', ArrowUp: '↑', ArrowRight: '→', ArrowDown: '↓',
  ShiftLeft: ['Levý Shift', 'Left Shift'], ShiftRight: ['Pravý Shift', 'Right Shift'], Enter: 'Enter', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
  Home: 'Home', End: 'End', PageUp: 'Page Up', PageDown: 'Page Down', Escape: 'Esc',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: ['Num ,', 'Num .'], NumpadEnter: 'Num Enter',
  Mouse0: ['Levé tlačítko myši', 'Left mouse button'], Mouse1: ['Prostřední tlačítko myši', 'Middle mouse button'], Mouse2: ['Pravé tlačítko myši', 'Right mouse button'],
  Mouse3: ['Tlačítko myši zpět', 'Mouse back button'], Mouse4: ['Tlačítko myši vpřed', 'Mouse forward button'],
  Pad0: 'Pad A', Pad1: 'Pad B', Pad2: 'Pad X', Pad3: 'Pad Y', Pad4: 'Pad LB', Pad5: 'Pad RB', Pad6: 'Pad LT', Pad7: 'Pad RT', Pad8: 'Pad Back', Pad9: 'Pad Start',
  Pad10: ['Stisk levé páčky', 'Left stick press'], Pad11: ['Stisk pravé páčky', 'Right stick press'],
  Pad12: ['Kříž nahoru', 'D-pad up'], Pad13: ['Kříž dolů', 'D-pad down'], Pad14: ['Kříž doleva', 'D-pad left'], Pad15: ['Kříž doprava', 'D-pad right'],
  'Axis0-': ['Levá páčka doleva', 'Left stick left'], 'Axis0+': ['Levá páčka doprava', 'Left stick right'],
  'Axis1-': ['Levá páčka nahoru', 'Left stick up'], 'Axis1+': ['Levá páčka dolů', 'Left stick down'],
  'Axis2-': ['Pravá páčka doleva', 'Right stick left'], 'Axis2+': ['Pravá páčka doprava', 'Right stick right'],
  'Axis3-': ['Pravá páčka nahoru', 'Right stick up'], 'Axis3+': ['Pravá páčka dolů', 'Right stick down'],
};
const SHORT: Record<Code, Name> = {
  ShiftLeft: 'Shift', ShiftRight: ['Shift vpravo', 'Right Shift'],
  Mouse0: ['Levé tlačítko', 'Left click'], Mouse1: ['Kolečko', 'Middle click'], Mouse2: ['Pravé tlačítko', 'Right click'], Mouse3: ['Myš zpět', 'Mouse back'], Mouse4: ['Myš vpřed', 'Mouse forward'],
  Pad10: 'Pad L3', Pad11: 'Pad R3', Pad12: ['Kříž ↑', 'D-pad ↑'], Pad13: ['Kříž ↓', 'D-pad ↓'], Pad14: ['Kříž ←', 'D-pad ←'], Pad15: ['Kříž →', 'D-pad →'],
  'Axis0-': ['Páčka ←', 'Stick ←'], 'Axis0+': ['Páčka →', 'Stick →'], 'Axis1-': ['Páčka ↑', 'Stick ↑'], 'Axis1+': ['Páčka ↓', 'Stick ↓'],
  'Axis2-': ['Pravá páčka ←', 'Right stick ←'], 'Axis2+': ['Pravá páčka →', 'Right stick →'], 'Axis3-': ['Pravá páčka ↑', 'Right stick ↑'], 'Axis3+': ['Pravá páčka ↓', 'Right stick ↓'],
};
/** Printed signs of an English keyboard, used when nothing better is known. */
const SIGNS: Record<Code, string> = { Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/', IntlBackslash: '\\' };

export function inputName(code: Code, { letters = {}, language, layout, short = false }: NameOptions): string {
  const name = (short ? SHORT[code] : undefined) ?? NAMES[code];
  if (name) return typeof name === 'string' ? name : name[language === 'cs' ? 0 : 1];
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  const seen = letters[code]?.trim() || layout?.get(code)?.trim();
  if (seen) return seen.length === 1 && seen !== 'ß' ? seen.toUpperCase() : seen;
  if (/^(Key|Digit)./.test(code)) return code.replace(/^(Key|Digit)/, '');
  if (/^Pad\d+$/.test(code)) return `Pad ${Number(code.slice(3)) + 1}`;
  const axis = /^Axis(\d)([+-])$/.exec(code);
  if (axis) return `${language === 'cs' ? 'Osa' : 'Axis'} ${Number(axis[1]) + 1} ${axis[2]}`;
  return SIGNS[code] ?? code;
}

/** Names of the buttons an action has now, for hints. Empty when it has none. */
export const actionKeys = (options: Options, action: Action, side: Side, language: Language, layout?: NameOptions['layout']): string[] =>
  options.bindings[action][side].filter((code) => code !== null).map((code) => inputName(code, { letters: options.letters, language, layout, short: true }));
