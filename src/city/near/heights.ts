import type { NearIndex } from './format.ts';

/** Puts the heights of the clean surfaces over those of the photo, before `HeightField.setPhoto`. 0 keeps what the photo has. */
export function overlayHeights(tops: Uint16Array, columns: number, at: NearIndex['heights'], heights: Uint16Array) {
  if (heights.length !== at.columns * at.rows) throw new Error(`Near city: ${heights.length} heights, expected ${at.columns * at.rows}`);
  const rows = tops.length / columns;
  for (let r = Math.max(0, -at.row); r < at.rows && at.row + r < rows; r++) for (let c = Math.max(0, -at.column); c < at.columns && at.column + c < columns; c++) {
    const v = heights[r * at.columns + c];
    if (v) tops[(at.row + r) * columns + at.column + c] = v;
  }
}
