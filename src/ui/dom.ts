export const el = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element ${selector}`);
  return found;
};

export const make = (tag: string, text: string): HTMLElement => Object.assign(document.createElement(tag), { textContent: text });
