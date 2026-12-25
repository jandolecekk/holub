import type { Prepared } from './prepare.ts';
import type { Answer, Order } from './worker.ts';

type Plain<T> = T extends unknown ? Omit<T, 'id'> : never;

/** What the near city needs from outside. Tests bring their own. */
export interface CellSource { cell(url: string, column: number, row: number): Promise<Prepared> }

/** Two workers, so one large cell does not hold up the next. */
export class NearLoader implements CellSource {
  private readonly waiting = new Map<number, { done: (answer: Answer) => void; fail: (error: Error) => void }>(); private nextId = 0;
  private readonly workers = [0, 1].map(() => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const asked = this.waiting.get(data.id); this.waiting.delete(data.id);
      if ('error' in data) asked?.fail(new Error(data.error)); else asked?.done(data);
    };
    worker.onerror = () => { for (const { fail } of this.waiting.values()) fail(new Error('The worker of the near city stopped')); this.waiting.clear(); };
    return worker;
  });

  async cell(url: string, column: number, row: number): Promise<Prepared> { return ((await this.ask({ cell: url, column, row })) as Extract<Answer, { cell: Prepared }>).cell; }
  async layers(urls: string[], side: number) { return ((await this.ask({ layers: urls, side })) as Extract<Answer, { layers: unknown }>).layers; }
  stop() { for (const worker of this.workers) worker.terminate(); }

  private ask(order: Plain<Order>): Promise<Answer> {
    const id = this.nextId++;
    return new Promise((done, fail) => { this.waiting.set(id, { done, fail }); this.workers[id % this.workers.length].postMessage({ id, ...order }); });
  }
}
