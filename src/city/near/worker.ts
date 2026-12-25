/** Unpacks cells and detail layers beside the game, so the flight does not notice. */
import { gunzipSync } from 'three/addons/libs/fflate.module.js';
import { unpack } from './format.ts';
import { braid, prepare, type Level, type Prepared } from './prepare.ts';

export type Order = { id: number; data: ArrayBuffer; column: number; row: number; packed: boolean; hurry: boolean } | { id: number; layers: string[]; side: number };
export type Answer = { id: number; cell: Prepared } | { id: number; layers: Uint8Array<ArrayBuffer> } | { id: number; error: string }
  /** Nothing to do until the browser has decoded the pictures: the worker could take another cell. */
  | { id: number; rests: true };

const get = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.arrayBuffer();
};

/**
 * Cells are gzipped. Some servers unpack them on the way, so look at the data. Not with DecompressionStream: that runs on threads the
 * browser shares with the photo tiles and has taken up to 3 s in flight for what are 5 ms of work.
 */
function plain(data: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(data);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return data;
  const out = gunzipSync(bytes);
  return out.byteOffset || out.byteLength !== out.buffer.byteLength ? (out.slice().buffer as ArrayBuffer) : (out.buffer as ArrayBuffer);
}

const decode = (webp: BlobPart) => createImageBitmap(new Blob([webp], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
let canvas: OffscreenCanvas | undefined;
function pixels(picture: ImageBitmap): Level {
  const { width, height } = picture;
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
        const sheet = pixels(await decode(file));
        if (sheet.width !== side || sheet.height !== side * 4) throw new Error(`${order.layers[i]}: ${sheet.width} x ${sheet.height}`);
        braid(sheet.data, side, layers, side * side * 4 * i);
      }
      send({ id, layers }, [layers.buffer]);
      return;
    }
    const begun = performance.now(), packed = unpack(plain(order.data)), unzipped = performance.now();
    // Other cells may be worked on while these wait, so nothing here is shared between them.
    if (packed.pages.length) send({ id, rests: true });
    const pictures = await Promise.all(packed.pages.map((page) => decode(page.webp as Uint8Array<ArrayBuffer>))), decoded = performance.now();
    const pages = pictures.map(pixels), read = performance.now() - decoded, cell = prepare(packed, pages, order.column, order.row, order.packed, !order.hurry);
    Object.assign(cell.times, { unzip: unzipped - begun, bitmap: decoded - unzipped, read });
    send({ id, cell }, [cell.position, cell.normal, cell.uv, cell.tint, cell.kind, ...cell.parts.map((p) => p.index), ...cell.pages.flat().map((l) => l.data)].map((a) => a.buffer));
  } catch (error) { send({ id, error: String(error) }); }
};
