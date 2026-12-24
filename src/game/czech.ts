/** Czech counting: one, two to four, five and more. */
export const plural = (n: number, forms: readonly [string, string, string]): string => forms[n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2];

/** 12 345, with a space that does not break. */
export const number = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');

export const points = (n: number): string => `${number(n)}\u00a0${plural(n, ['bod', 'body', 'bodů'])}`;

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Reads as a list: a, b a c. */
export const list = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} a ${items[items.length - 1]}`;

export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
