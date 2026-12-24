import type { Round } from '../game/round.ts';
import type { Memory } from '../game/storage.ts';
import type { Flight } from '../pigeon/flight.ts';
import { el, make } from './dom.ts';

interface Lesson { id: string; keys: string[]; text: string; managed(f: Flight, round: Round): boolean }

/** Watches what the pigeon does, not which key was pressed, so it works for any controls. */
const LESSONS: Lesson[] = [
  { id: 'flap', keys: ['Mezerník'], text: 'Mávej, ať nabereš výšku', managed: (f) => f.flapping > 0.7 },
  { id: 'turn', keys: ['A', 'D'], text: 'Zatoč doleva nebo doprava', managed: (f) => Math.abs(f.roll) > 0.5 },
  { id: 'climb', keys: ['W', 'S'], text: 'Zvedni nebo skloň zobák', managed: (f) => f.pitch > 0.4 || f.pitch < -0.45 },
  { id: 'dive', keys: ['Shift'], text: 'Vrhni se střemhlav', managed: (f) => f.pitch < -0.95 },
  { id: 'drop', keys: ['E'], text: 'Pusť to, když je cíl pod tebou', managed: (_f, round) => round.drops > 0 },
  { id: 'land', keys: ['S'], text: 'Slétni na střechu a sedni si', managed: (f) => f.perched },
];
const PRAISE_SECONDS = 0.8;

export class Tutorial {
  private readonly hint = el('#hint');
  private readonly memory: Memory;
  private lesson: Lesson | undefined;
  private praise = 0;

  constructor(memory: Memory) { this.memory = memory; }

  start() { this.praise = 0; this.next(); }

  update(f: Flight, round: Round, dt: number) {
    if (!this.lesson) return;
    if (this.praise > 0) {
      this.praise -= dt;
      if (this.praise <= 0) this.next();
      return;
    }
    if (!this.lesson.managed(f, round)) return;
    this.memory.save({ learned: [...this.memory.saved.learned, this.lesson.id] });
    this.hint.classList.add('done');
    this.praise = PRAISE_SECONDS;
  }

  forget() { this.memory.save({ learned: [] }); this.start(); }

  private next() {
    this.lesson = LESSONS.find(({ id }) => !this.memory.saved.learned.includes(id));
    this.hint.hidden = !this.lesson;
    this.hint.classList.remove('done');
    if (this.lesson) this.hint.replaceChildren(...this.lesson.keys.map((key) => make('kbd', key)), make('span', this.lesson.text));
  }
}
