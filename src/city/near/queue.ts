/** Said to whoever asked for a cell that is no longer needed. Nothing went wrong. */
export class Dropped extends Error {}

/** Cells whose pictures wait for the browser at once. Its threads for that are shared with the photo tiles and now and then take seconds; with fewer in line a few slow ones would hold up all others. */
const RESTING = 8;
/** Downloads at once. They cost no processor time, so they may run ahead of the workers. */
const DOWNLOADS = 6;

/** How a cell came, milliseconds. Only for measuring. */
export interface Note { url: string; /** Clock when it was asked for. */ asked: number; loads: number; /** Until its last download began. */ held: number; download: number; /** For a free worker. */ waited: number; work: number; worker: number; hurried: boolean }

interface Job<Raw, Done> {
  url: string; column: number; row: number;
  /** The smaller the sooner. Asked again before every choice, because the pigeon moves on. Infinity: not needed any more. */
  rank: () => number;
  /** It is late and close: a quick result now is worth more than a good one later. Asked when its work begins. */
  hurry: () => boolean;
  abort: AbortController | null; raw: Raw | null; working: boolean; note: Note; since: number;
  done: (cell: Done) => void; fail: (error: Error) => void;
}

/** Prepares a cell. Calls `rest` when the worker only waits for something and could take another cell meanwhile. */
export type Work<Raw, Done> = (worker: number, raw: Raw, column: number, row: number, hurry: boolean, rest: () => void) => Promise<Done>;

/**
 * Cells on their way: first downloaded, then prepared by a worker. A worker gets its next cell only when it is free, so everything
 * that has not begun can still be overtaken by a cell that has become more urgent.
 */
export class Queue<Raw, Done> {
  /** One line for every cell that arrived. */
  readonly log: Note[] = [];
  private jobs: Job<Raw, Done>[] = []; private readonly busy: boolean[];
  /** Cells each worker has in hand, those that wait for their pictures too: whatever wakes up goes on in the same worker. */
  private readonly inHand: number[];
  private readonly download: (url: string, signal: AbortSignal) => Promise<Raw>;
  private readonly work: Work<Raw, Done>; private resting = 0;

  constructor(workers: number, download: (url: string, signal: AbortSignal) => Promise<Raw>, work: Work<Raw, Done>) {
    this.busy = Array.from({ length: workers }, () => false); this.inHand = this.busy.map(() => 0); this.download = download; this.work = work;
  }

  cell(url: string, column: number, row: number, rank: () => number, hurry: () => boolean = () => false): Promise<Done> {
    return new Promise((done, fail) => { this.jobs.push({ url, column, row, rank, hurry, abort: null, raw: null, working: false, note: { url, asked: performance.now(), loads: 0, held: 0, download: 0, waited: 0, work: 0, worker: -1, hurried: false }, since: 0, done, fail }); this.next(); });
  }

  private next() {
    const order = this.jobs.filter((job) => !job.working).map((job) => ({ job, rank: job.rank() })).sort((a, b) => a.rank - b.rank);
    while (order.length && order[order.length - 1].rank === Infinity) { const { job } = order.pop()!; job.abort?.abort(); this.leave(job); job.fail(new Dropped()); }
    // The one with the least in hand first, otherwise all of them would end up with the first worker.
    const free = this.busy.map((_, worker) => worker).filter((worker) => !this.busy[worker]).sort((a, b) => this.inHand[a] - this.inHand[b]);
    for (const worker of free) {
      if (this.resting >= RESTING) break;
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
    const abort = (job.abort = new AbortController()), from = performance.now();
    job.note.loads++; job.note.held = from - job.note.asked;
    try {
      const raw = await this.download(job.url, abort.signal);
      if (job.abort !== abort || abort.signal.aborted) return;
      job.raw = raw; job.abort = null;
      job.since = performance.now(); job.note.download = job.since - from;
    } catch (error) {
      if (job.abort !== abort || abort.signal.aborted) return; // overtaken or dropped, not failed
      this.leave(job); job.fail(error as Error);
    }
    this.next();
  }

  private async prepare(job: Job<Raw, Done>, worker: number) {
    this.busy[worker] = job.working = true; this.inHand[worker]++;
    const raw = job.raw!, { note } = job, from = performance.now(); job.raw = null;
    note.worker = worker; note.hurried = job.hurry(); note.waited = from - job.since;
    let rests = false;
    const rest = () => { if (rests) return; rests = true; this.resting++; this.busy[worker] = false; this.next(); };
    try { const cell = await this.work(worker, raw, job.column, job.row, note.hurried, rest); note.work = performance.now() - from; this.log.push(note); job.done(cell); } catch (error) { job.fail(error as Error); }
    if (rests) this.resting--; else this.busy[worker] = false;
    this.inHand[worker]--;
    this.leave(job);
    this.next();
  }

  private leave(job: Job<Raw, Done>) { this.jobs = this.jobs.filter((j) => j !== job); }
}
