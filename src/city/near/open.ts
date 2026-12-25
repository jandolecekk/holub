import { Cuts } from './cut.ts';
import { DETAIL_SIDE, LAYERS, detailTexture } from './details.ts';
import { VERSION, type NearIndex } from './format.ts';
import { NearLoader } from './loader.ts';
import { NearCity } from './near-city.ts';

/** The near city and the heights that go with it, or null when it is not built or a file is missing: then the photo stays everywhere. */
export async function openNear(base: string, unzip: (response: Response) => Promise<ArrayBuffer>, packed: boolean): Promise<{ near: NearCity; heights: Uint16Array } | null> {
  let loader: NearLoader | null = null;
  try {
    const folder = new URL(`${base}near/`, document.baseURI).href, get = async (file: string) => {
      const response = await fetch(folder + file);
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      return response;
    };
    const response = await fetch(`${folder}near.json`);
    // A server for single pages answers with the page itself when a file is missing.
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null;
    const index = (await response.json()) as NearIndex;
    if (index.version !== VERSION) throw new Error(`version ${index.version}, the game reads ${VERSION}`);
    loader = new NearLoader(packed);
    const [cut, heights, layers] = await Promise.all([get('cut.bin.gz').then(unzip), get('heights.bin.gz').then(unzip), loader.layers(LAYERS.map((name) => `${folder}detail/${name}.webp`), DETAIL_SIDE)]);
    if (heights.byteLength !== index.heights.columns * index.heights.rows * 2) throw new Error('heights.bin.gz has a wrong size');
    return { near: new NearCity(index, new Cuts(index, new Uint16Array(cut)), loader, folder, detailTexture(layers)), heights: new Uint16Array(heights) };
  } catch (error) {
    loader?.stop();
    console.warn('The near city is not available, the photo stays.', error);
    return null;
  }
}
