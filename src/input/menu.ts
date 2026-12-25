/** Lets a gamepad walk through menus. The buttons here are fixed, so nobody can lock themselves out. */
import type { Code } from './actions.ts';
import type { Pad } from './pad.ts';

export type Direction = 'up' | 'down' | 'left' | 'right';
export interface Box { left: number; top: number; right: number; bottom: number }

const FIRST_REPEAT = 400, REPEAT = 120;
const WAYS: [Direction, Code[]][] = [['up', ['Pad12', 'Axis1-']], ['down', ['Pad13', 'Axis1+']], ['left', ['Pad14', 'Axis0-']], ['right', ['Pad15', 'Axis0+']]];
/** Codes the menu takes for itself, whatever they do in flight. */
export const MENU_CODES: readonly Code[] = ['Pad0', 'Pad1', 'Pad4', 'Pad5', ...WAYS.flatMap(([, codes]) => codes)];

/** The nearest box in a direction, or -1. Straight ahead beats close by but off to the side. */
export function nearest(from: Box, boxes: readonly Box[], way: Direction): number {
  const upright = way === 'up' || way === 'down', forward = way === 'down' || way === 'right';
  const [near, far, low, high] = upright ? (['top', 'bottom', 'left', 'right'] as const) : (['left', 'right', 'top', 'bottom'] as const);
  let best = -1, least = Infinity;
  boxes.forEach((box, i) => {
    const ahead = forward ? (box[near] + box[far]) / 2 - (from[near] + from[far]) / 2 : (from[near] + from[far]) / 2 - (box[near] + box[far]) / 2;
    if (ahead < 2) return;
    // Boxes that overlap sideways are straight ahead, however wide they are.
    const aside = Math.max(0, box[low] - from[high], from[low] - box[high]);
    // Sideways, only things on the same row count.
    if (!upright && aside > 0) return;
    const cost = ahead + aside * 2.5;
    if (cost < least) { least = cost; best = i; }
  });
  return best;
}

export class MenuPad {
  private way: Direction | null = null; private again = 0;

  /** Is a menu in front, even if the game thinks the pigeon flies? */
  static dialog(): HTMLDialogElement | null {
    const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')];
    return open.find((one) => one.contains(document.activeElement) && !open.some((other) => other !== one && one.contains(other))) ?? open.at(-1) ?? null;
  }

  frame(pad: Pad, pressed: readonly Code[], now: number) {
    const dialog = MenuPad.dialog();
    if (pressed.includes('Pad0')) { (document.activeElement as HTMLElement | null)?.click?.(); return; }
    if (pressed.includes('Pad1')) { this.back(dialog); return; }
    if (pressed.includes('Pad4')) step(dialog, -1);
    if (pressed.includes('Pad5')) step(dialog, 1);

    const way = WAYS.find(([, codes]) => codes.some((code) => pad.held(code)))?.[0] ?? null;
    if (way && (way !== this.way || now >= this.again)) {
      this.again = now + (way === this.way ? REPEAT : FIRST_REPEAT);
      this.go(way, dialog);
    }
    this.way = way;
  }

  release() { this.way = null; }

  private back(dialog: HTMLDialogElement | null) {
    if (dialog) { if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close(); return; }
    [...document.querySelectorAll<HTMLElement>('[data-back]')].find(visible)?.click();
  }

  private go(way: Direction, dialog: HTMLDialogElement | null) {
    const scope: ParentNode = dialog ?? document, all = reachable(scope), active = document.activeElement as HTMLElement | null;
    if (!all.length) return;
    if (!active || active === document.body || !scope.contains(active)) { focus(all[0]); return; }
    const sideways = way === 'left' || way === 'right';
    if (sideways && change(active, way === 'right' ? 1 : -1, scope, dialog)) return;

    const others = all.filter((one) => one !== active && !sameGroup(one, active));
    const found = nearest(active.getBoundingClientRect(), others.map((one) => one.getBoundingClientRect()), way);
    if (found >= 0) { focus(others[found]); return; }
    if (sideways) return;
    // Nothing further that way on screen: go on in reading order, round the end.
    const at = all.findIndex((one) => one === active || sameGroup(one, active));
    focus(all[(at + (way === 'down' ? 1 : -1) + all.length) % all.length]);
  }
}

const step = (dialog: HTMLDialogElement | null, detail: number) => dialog?.dispatchEvent(new CustomEvent('tabstep', { detail }));
const visible = (one: HTMLElement) => one.getClientRects().length > 0 && getComputedStyle(one).visibility !== 'hidden';
const isRadio = (one: Element): one is HTMLInputElement => one instanceof HTMLInputElement && one.type === 'radio';
const sameGroup = (a: Element, b: Element) => isRadio(a) && isRadio(b) && a.name === b.name;
function focus(one: HTMLElement) { one.focus(); one.scrollIntoView?.({ block: 'nearest' }); }

/** What Tab would reach: a group of radio buttons is one stop, at the chosen one. */
function reachable(scope: ParentNode): HTMLElement[] {
  const all = [...scope.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex]')]
    .filter((one) => one.tabIndex >= 0 && !one.matches(':disabled') && !one.closest('[inert], #touch') && visible(one));
  return all.filter((one) => !isRadio(one) || one.checked || !all.some((other) => sameGroup(one, other) && (other as HTMLInputElement).checked) && all.find((other) => sameGroup(one, other)) === one);
}

/** Left and right on something with a value change the value. */
function change(one: HTMLElement, by: 1 | -1, scope: ParentNode, dialog: HTMLDialogElement | null): boolean {
  if (one.getAttribute('role') === 'tab') { step(dialog, by); return true; }
  if (one instanceof HTMLSelectElement) {
    const next = one.selectedIndex + by;
    if (next >= 0 && next < one.options.length) { one.selectedIndex = next; tell(one); }
    return true;
  }
  if (one instanceof HTMLInputElement && one.type === 'range') {
    if (by > 0) one.stepUp(); else one.stepDown();
    tell(one);
    return true;
  }
  if (!isRadio(one)) return false;
  const group = [...scope.querySelectorAll<HTMLInputElement>('input[type=radio]')].filter((other) => sameGroup(one, other) && !other.disabled);
  const next = group[group.indexOf(one) + by];
  if (next) { next.click(); focus(next); }
  return true;
}
function tell(one: HTMLElement) { for (const type of ['input', 'change']) one.dispatchEvent(new Event(type, { bubbles: true })); }
