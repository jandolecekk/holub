/** Said to whoever asked for a cell that is no longer needed. Nothing went wrong. */
export class Dropped extends Error {}

/** Downloads at once. They cost no processor time, so they may run ahead of the workers. */
const DOWNLOADS = 6;

interface Job<Raw, Done> {
  url: string; column: number; row: number;
  /** The smaller the sooner. Asked again before every choice, because the pigeon moves on. Infinity: not needed any more. */
  rank: () => number;
  abort: AbortController | null; raw: Raw | null; working: boolean;
  done: (cell: Done) => void; fail: (error: Error) => void;
}

/**
 * Cells on their way: first downloaded, then prepared by a worker. A worker gets its next cell only when it is free, so everything
 * that has not begun can still be overtaken by a cell that has become more urgent.
 */
export class Queue<Raw, Done> {
  private jobs: Job<Raw, Done>[] = []; private readonly busy: boolean[];
  private readonly download: (url: string, signal: AbortSignal) => Promise<Raw>;
  private readonly work: (worker: number, raw: Raw, column: number, row: number) => Promise<Done>;

  constructor(workers: number, download: (url: string, signal: AbortSignal) => Promise<Raw>, work: (worker: number, raw: Raw, column: number, row: number) => Promise<Done>) {
    this.busy = Array.from({ length: workers }, () => false); this.download = download; this.work = work;
  }

  cell(url: string, column: number, row: number, rank: () => number): Promise<Done> {
    return new Promise((done, fail) => { this.jobs.push({ url, column, row, rank, abort: null, raw: null, working: false, done, fail }); this.next(); });
  }

  private next() {
    const order = this.jobs.filter((job) => !job.working).map((job) => ({ job, rank: job.rank() })).sort((a, b) => a.rank - b.rank);
    while (order.length && order[order.length - 1].rank === Infinity) { const { job } = order.pop()!; job.abort?.abort(); this.leave(job); job.fail(new Dropped()); }
    for (let worker = 0; worker < this.busy.length; worker++) {
      if (this.busy[worker]) continue;
      const ready = order.findIndex(({ job }) => job.raw !== null);
      if (ready < 0) break;
      void this.prepare(order.splice(ready, 1)[0].job, worker);
    }
    const open = order.filter(({ job }) => job.raw === null), running = open.filter(({ job }) => job.abort);
    for (const { job, rank } of open) {
      if (job.abort) continue;
      if (running.length >= DOWNLOADS) {
        // The least urgent download makes room, if it is less urgent than this one.
        const last = running[running.length - 1];
        if (last.rank <= rank) break;
        running.pop(); last.job.abort!.abort(); last.job.abort = null;
      }
      running.push({ job, rank }); running.sort((a, b) => a.rank - b.rank);
      void this.load(job);
    }
  }

  private async load(job: Job<Raw, Done>) {
    const abort = (job.abort = new AbortController());
    try {
      const raw = await this.download(job.url, abort.signal);
      if (job.abort !== abort || abort.signal.aborted) return;
      job.raw = raw; job.abort = null;
    } catch (error) {
      if (job.abort !== abort || abort.signal.aborted) return; // overtaken or dropped, not failed
      this.leave(job); job.fail(error as Error);
    }
    this.next();
  }

  private async prepare(job: Job<Raw, Done>, worker: number) {
    this.busy[worker] = job.working = true;
    const raw = job.raw!; job.raw = null;
    try { job.done(await this.work(worker, raw, job.column, job.row)); } catch (error) { job.fail(error as Error); }
    this.busy[worker] = false; this.leave(job);
    this.next();
  }

  private leave(job: Job<Raw, Done>) { this.jobs = this.jobs.filter((j) => j !== job); }
}
