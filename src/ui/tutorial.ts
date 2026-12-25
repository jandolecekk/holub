import { getOptions, memory } from '../game/settings.ts';
import type { Round } from '../game/round.ts';
import type { Device } from '../input.ts';
import type { Action } from '../input/actions.ts';
import { actionKeys } from '../input/names.ts';
import type { Flight } from '../pigeon/flight.ts';
import { el, make } from './dom.ts';
import { language, texts } from './texts/index.ts';

type LessonId = 'flap' | 'turn' | 'climb' | 'dive' | 'drop' | 'land';
interface Lesson { id: LessonId; actions: Action[]; managed(f: Flight, round: Round): boolean }

/** Watches what the pigeon does, not which key was pressed, so it works for any controls. */
const LESSONS: Lesson[] = [
  { id: 'flap', actions: ['flap'], managed: (f) => f.flapping > 0.7 },
  { id: 'turn', actions: ['turnLeft', 'turnRight'], managed: (f) => Math.abs(f.roll) > 0.5 },
  { id: 'climb', actions: ['climb', 'descend'], managed: (f) => f.pitch > 0.4 || f.pitch < -0.45 },
  { id: 'dive', actions: ['dive'], managed: (f) => f.pitch < -0.95 },
  { id: 'drop', actions: ['drop'], managed: (_f, round) => round.drops > 0 },
  { id: 'land', actions: ['land'], managed: (f) => f.perched },
];
const PRAISE_SECONDS = 0.8;

export class Tutorial {
  private readonly hint = el('#hint');
  private readonly device: () => Device;
  private lesson: Lesson | undefined;
  private praise = 0; private shownFor: Device | null = null;

  constructor(device: () => Device) { this.device = device; }

  start() { this.praise = 0; this.next(); }

  update(f: Flight, round: Round, dt: number) {
    if (!this.lesson) return;
    if (this.praise > 0) {
      this.praise -= dt;
      if (this.praise <= 0) this.next();
      return;
    }
    if (this.device() !== this.shownFor) this.show();
    if (!this.lesson.managed(f, round)) return;
    memory.save({ learned: [...memory.saved.learned, this.lesson.id] });
    this.hint.classList.add('done');
    this.praise = PRAISE_SECONDS;
  }

  /** The keys or the language changed. */
  refresh() { if (this.lesson && this.praise <= 0) this.show(); }

  forget() { memory.save({ learned: [] }); this.start(); }

  private next() {
    // With full help the pigeon flaps by itself, so there is nothing to learn.
    const helped = getOptions().assist === 'full';
    this.lesson = LESSONS.find(({ id }) => !memory.saved.learned.includes(id) && !(helped && id === 'flap'));
    this.hint.hidden = !this.lesson;
    this.hint.classList.remove('done');
    if (this.lesson) this.show();
  }

  private show() {
    const { id, actions } = this.lesson!, options = getOptions(), words = texts().lessons, device = this.device();
    this.shownFor = device;
    const side = device === 'pad' ? 'pad' : 'keys';
    // Without a button for landing the way down is a dive.
    const wanted = id === 'land' && !actionKeys(options, 'land', side, language()).length ? ['dive' as const] : actions;
    const keys = device === 'touch' ? [] : wanted.flatMap((action) => actionKeys(options, action, side, language()).slice(0, 1));
    const text = options.assist === 'full' && id === 'climb' ? words.simpleClimb : options.assist === 'full' && id === 'dive' ? words.simpleDive : words[id];
    this.hint.replaceChildren(...keys.map((key) => make('kbd', key)), make('span', text));
  }
}
