import type { Prepared } from './prepare.ts';
import { Queue } from './queue.ts';
import type { Answer, Order } from './worker.ts';

type Plain<T> = T extends unknown ? Omit<T, 'id'> : never;

/** What the near city needs from outside. Tests bring their own. `rank`: the smaller the sooner, `hurry`: rather quick than good, see queue.ts. */
export interface CellSource { cell(url: string, column: number, row: number, rank: () => number, hurry: () => boolean): Promise<Prepared> }

/** Processors to spare: the pictures of a large cell take longest. */
const WORKERS = Math.min(4, Math.max(2, (globalThis.navigator?.hardwareConcurrency ?? 4) - 4));

/** Downloads cells and has them prepared beside the game. */
export class NearLoader implements CellSource {
  private readonly waiting = new Map<number, { worker: number; done: (answer: Answer) => void; fail: (error: Error) => void; rest: () => void }>(); private nextId = 0;
  private readonly packed: boolean; readonly queue: Queue<ArrayBuffer, Prepared>;
  private readonly workers = Array.from({ length: WORKERS }, (_, n) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const asked = this.waiting.get(data.id);
      if ('rests' in data) { asked?.rest(); return; }
      this.waiting.delete(data.id);
      if ('error' in data) asked?.fail(new Error(data.error)); else asked?.done(data);
    };
    worker.onerror = () => { for (const [id, asked] of this.waiting) if (asked.worker === n) { this.waiting.delete(id); asked.fail(new Error('A worker of the near city stopped')); } };
    return worker;
  });

  /** `packed`: the graphics card reads BC1 blocks, as on desktops. */
  constructor(packed: boolean) {
    this.packed = packed;
    this.queue = new Queue(WORKERS, async (url, signal) => {
      const response = await fetch(url, { signal, priority: 'high' });
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      return response.arrayBuffer();
    }, async (worker, data, column, row, hurry, rest) => ((await this.ask(worker, { data, column, row, packed: this.packed, hurry }, [data], rest)) as Extract<Answer, { cell: Prepared }>).cell);
  }

  cell(url: string, column: number, row: number, rank: () => number, hurry: () => boolean) { return this.queue.cell(url, column, row, rank, hurry); }
  async layers(urls: string[], side: number) { return ((await this.ask(0, { layers: urls, side })) as Extract<Answer, { layers: unknown }>).layers; }
  stop() { for (const worker of this.workers) worker.terminate(); }

  private ask(worker: number, order: Plain<Order>, give: Transferable[] = [], rest = () => {}): Promise<Answer> {
    const id = this.nextId++;
    return new Promise((done, fail) => { this.waiting.set(id, { worker, done, fail, rest }); this.workers[worker].postMessage({ id, ...order }, give); });
  }
}
