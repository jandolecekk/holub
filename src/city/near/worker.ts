/** Unpacks cells and detail layers beside the game, so the flight does not notice. */
import { unpack } from './format.ts';
import { braid, prepare, type Level, type Prepared } from './prepare.ts';

export type Order = { id: number; data: ArrayBuffer; column: number; row: number; packed: boolean } | { id: number; layers: string[]; side: number };
export type Answer = { id: number; cell: Prepared } | { id: number; layers: Uint8Array<ArrayBuffer> } | { id: number; error: string };

const get = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.arrayBuffer();
};

/** Cells are gzipped. Some servers unpack them on the way, so look at the data. */
async function plain(data: ArrayBuffer): Promise<ArrayBuffer> {
  const [a, b] = new Uint8Array(data, 0, 2);
  return a === 0x1f && b === 0x8b ? new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : data;
}

let canvas: OffscreenCanvas | undefined;
async function pixels(webp: BlobPart): Promise<Level> {
  const picture = await createImageBitmap(new Blob([webp], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width, height } = picture;
  canvas ??= new OffscreenCanvas(width, height);
  canvas.width = width; canvas.height = height;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(picture, 0, 0); picture.close();
  return { width, height, data: new Uint8Array(pen.getImageData(0, 0, width, height).data.buffer as ArrayBuffer) };
}

self.onmessage = async ({ data: order }: MessageEvent<Order>) => {
  const { id } = order, send = (answer: Answer, transfer: Transferable[] = []) => self.postMessage(answer, { transfer });
  try {
    if ('layers' in order) {
      const { side } = order, layers = new Uint8Array(side * side * 4 * order.layers.length), files = await Promise.all(order.layers.map(get));
      for (const [i, file] of files.entries()) {
        const sheet = await pixels(file);
        if (sheet.width !== side || sheet.height !== side * 4) throw new Error(`${order.layers[i]}: ${sheet.width} x ${sheet.height}`);
        braid(sheet.data, side, layers, side * side * 4 * i);
      }
      send({ id, layers }, [layers.buffer]);
      return;
    }
    const packed = unpack(await plain(order.data)), pages: Level[] = [];
    for (const page of packed.pages) pages.push(await pixels(page.webp as Uint8Array<ArrayBuffer>));
    const cell = prepare(packed, pages, order.column, order.row, order.packed);
    send({ id, cell }, [cell.position, cell.normal, cell.uv, cell.tint, cell.kind, ...cell.parts.map((p) => p.index), ...cell.pages.flat().map((l) => l.data)].map((a) => a.buffer));
  } catch (error) { send({ id, error: String(error) }); }
};
