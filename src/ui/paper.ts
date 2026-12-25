/** Draws the front page. The same code makes the page on screen and the saved image. */
import type { Frame, FrontPage } from '../game/newspaper.ts';

export interface Edition { page: FrontPage; frame: Frame; photo: HTMLCanvasElement; score: number; record: boolean; date: Date }

export const WIDE = 760;
const PAPER_COLOR = '#d9d6cc', INK = '#1c1a1d', DROPPING = '#f1f3ea';
const TITLE = '"Bodoni 72", Didot, "Bodoni MT", "Noto Serif Display", Georgia, serif';
const TEXT = '"Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif';

/** `zoom` enlarges the page for bigger text; the layout gets narrower instead. */
export function drawPaper(canvas: HTMLCanvasElement, edition: Edition, width: number, scale: number, zoom = 1): void {
  const context = canvas.getContext('2d')!;
  // Two passes: the first one only measures the height.
  const height = Math.ceil(layout(context, edition, width));
  scale *= zoom;
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  canvas.style.width = `${width * zoom}px`; canvas.style.height = `${height * zoom}px`;
  context.scale(scale, scale);
  context.fillStyle = PAPER_COLOR;
  context.fillRect(0, 0, width, height);
  layout(context, edition, width);
}

function layout(c: CanvasRenderingContext2D, { page, frame, photo, score, record, date }: Edition, width: number): number {
  const wide = width >= WIDE, margin = wide ? 36 : 16, inner = width - margin * 2;
  const line = (y: number, thick = 1) => { c.fillStyle = INK; c.fillRect(margin, y, inner, thick); };
  const write = (text: string, x: number, y: number, font: string, max: number, leading: number, align: CanvasTextAlign = 'left') => {
    c.font = font; c.fillStyle = INK; c.textAlign = align; c.textBaseline = 'alphabetic';
    const lines = wrap(c, text, max), left = align === 'center' ? x + max / 2 : align === 'right' ? x + max : x;
    lines.forEach((words, i) => c.fillText(words, left, y + leading * (i + 0.8)));
    return y + lines.length * leading;
  };

  let y = margin * 0.7;
  const size = fit(c, frame.paper, inner, wide ? 104 : 60, `700 %px ${TITLE}`);
  y = write(frame.paper, margin, y, `700 ${size}px ${TITLE}`, inner + 20, size * 1.05, 'left') + size * 0.12;
  if (wide && c.measureText(frame.paper).width < inner - 110) splat(c, width - margin - 62, 62, 52);
  line(y); y += 5;
  const day = date.toLocaleDateString(frame.locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const small = `500 ${wide ? 14 : 12}px ${TEXT}`;
  if (wide) {
    write(`${frame.city}, ${day}`, margin, y, small, inner, 18);
    // Between the date and the price, wherever those end.
    c.font = small;
    const from = margin + c.measureText(`${frame.city}, ${day}`).width, to = margin + inner - c.measureText(frame.price).width;
    write(frame.motto, from, y, small, to - from, 18, 'center');
    y = write(frame.price, margin, y, small, inner, 18, 'right') + 4;
  } else y = write(`${frame.city}, ${day}. ${frame.price}`, margin, y, small, inner, 16) + 4;
  line(y, 3); y += wide ? 16 : 12;

  const big = wide ? 50 : 31;
  y = write(page.headline, margin, y, `700 ${big}px ${TITLE}`, inner, big * 1.04) + (wide ? 16 : 10);

  const pictureWidth = wide ? 440 : inner, pictureHeight = Math.round(pictureWidth / 1.5), top = y;
  c.drawImage(photo, margin, y, pictureWidth, pictureHeight);
  y = write(page.caption, margin, y + pictureHeight + 5, `italic 500 14px ${TEXT}`, pictureWidth, 18) + 12;

  const beside = margin + pictureWidth + 24, column = wide ? width - margin - beside : inner;
  const x = wide ? beside : margin, body = `400 ${wide ? 15.5 : 16}px ${TEXT}`, leading = wide ? 21 : 22;
  let text = write(page.lead, x, wide ? top - 3 : y, `700 ${wide ? 18 : 18}px ${TEXT}`, column, 24) + 9;
  for (const paragraph of page.paragraphs) text = write(paragraph, x, text, body, column, leading) + 8;

  // The damage report sits under the picture, next to the weather and an advertisement.
  let under = wide ? y : text + 6;
  const box = wide ? pictureWidth : inner;
  c.fillStyle = INK; c.fillRect(margin, under, box, 2);
  c.textAlign = 'left';
  c.font = `500 15px ${TEXT}`; c.fillText(record ? frame.damageRecord : frame.damage, margin, under + 23);
  c.font = `700 38px ${TITLE}`; c.fillText(frame.points(score), margin, under + 60);
  c.fillRect(margin, under + 73, box, 1);
  under += 74 + 12;

  const half = (box - 20) / 2;
  const weather = write(page.weather, margin, write(frame.weather, margin, under, `700 18px ${TITLE}`, half, 22), body, half, leading);
  const right = margin + half + 20;
  const advert = write(frame.adText, right, write(frame.adTitle, right, under, `700 18px ${TITLE}`, half, 22), body, half, leading);
  // The picture may be shared without the game, so it carries the credit itself.
  const foot = Math.max(text, weather, advert) + 12;
  line(foot);
  return write(frame.credit, margin, foot + 5, `400 11px ${TEXT}`, inner, 14) + margin * 0.5;
}

function wrap(c: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  let current = '';
  // One-letter words stay with the next word, as Czech typesetting asks.
  for (const word of text.replace(/(^| )([ksvzouiaKSVZOUIA]) /g, '$1$2\u00a0').split(' ')) {
    const longer = current ? `${current} ${word}` : word;
    if (current && c.measureText(longer).width > max) { lines.push(current); current = word; } else current = longer;
  }
  return [...lines, current];
}

function fit(c: CanvasRenderingContext2D, text: string, max: number, size: number, font: string): number {
  c.font = font.replace('%', String(size));
  return Math.min(size, Math.floor((size * max) / c.measureText(text).width));
}

/** A dropping that landed hard, as [angle, reach]: uneven tongues that narrow outwards, and two runs. */
const EDGE = [[0, 0.95], [0.3, 0.6], [0.62, 1.2], [0.85, 0.62], [1.3, 0.7], [1.75, 0.6], [2.15, 0.72], [2.5, 1.35], [2.75, 0.66], [3.2, 0.74], [3.55, 1.1], [3.8, 0.62], [4.25, 0.7], [4.5, 1.4], [4.72, 0.64], [5.2, 0.8], [5.55, 1.25], [5.85, 0.62]];
const STRAYS = [[2.45, 1.62, 0.07], [4.55, 1.6, 0.05], [0.66, 1.5, 0.08]];

function splat(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const at = ([angle, reach]: number[]): [number, number] => [x + Math.cos(angle) * r * reach, y + Math.sin(angle) * r * reach * 0.62];
  const middle = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  // Wet and slightly raised: a soft shadow under it, light from the upper left.
  c.save();
  c.shadowColor = '#1c1a1d66'; c.shadowBlur = r * 0.12; c.shadowOffsetY = r * 0.05;
  const wet = c.createRadialGradient(x - r * 0.25, y - r * 0.2, 0, x, y, r * 1.2);
  wet.addColorStop(0, '#ffffff'); wet.addColorStop(0.5, DROPPING); wet.addColorStop(1, '#cfd0c0');
  c.fillStyle = wet;
  // One path, so the shadow follows the outline and not each piece.
  const dot = (cx: number, cy: number, size: number) => { c.moveTo(cx + size, cy); c.arc(cx, cy, size, 0, Math.PI * 2); };
  c.beginPath();
  c.moveTo(...middle(at(EDGE[EDGE.length - 1]), at(EDGE[0])));
  EDGE.forEach((point, i) => c.quadraticCurveTo(...at(point), ...middle(at(point), at(EDGE[(i + 1) % EDGE.length]))));
  for (const [dx, length, wide] of [[-0.12, 1, 0.13], [0.24, 0.72, 0.1]]) {
    c.roundRect(x + (dx - wide / 2) * r, y, r * wide, r * length, r * wide / 2);
    dot(x + dx * r, y + r * (length - 0.05), r * wide * 0.78);
  }
  for (const [angle, reach, size] of STRAYS) dot(...at([angle, reach]), r * size);
  c.fill();
  c.restore();
  c.fillStyle = '#7d806c99';
  c.beginPath(); c.ellipse(x - r * 0.08, y - r * 0.08, r * 0.24, r * 0.1, 0.35, 0, Math.PI * 2); c.fill();
}
