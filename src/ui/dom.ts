import { language, texts } from './texts/index.ts';

export const el = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element ${selector}`);
  return found;
};

export const make = (tag: string, text: string): HTMLElement => Object.assign(document.createElement(tag), { textContent: text });

const word = (path: string): string => path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], texts()) as string;

/** Puts words into elements marked data-text="title.start" and labels into data-label="hud.pause". */
export function fillTexts(): void {
  document.documentElement.lang = language();
  for (const element of document.querySelectorAll<HTMLElement>('[data-text]')) element.textContent = word(element.dataset.text!);
  for (const element of document.querySelectorAll<HTMLElement>('[data-label]')) element.setAttribute('aria-label', word(element.dataset.label!));
}
