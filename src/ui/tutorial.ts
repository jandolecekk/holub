import { getOptions, memory } from '../game/settings.ts';
import type { Round } from '../game/round.ts';
import type { Device } from '../input.ts';
import type { Action } from '../input/actions.ts';
import { actionKeys } from '../input/names.ts';
import type { Flight } from '../pigeon/flight.ts';
import { el, make } from './dom.ts';
import { language, texts } from './texts/index.ts';

type LessonId = 'flap' | 'turn' | 'climb' | 'dive' | 'drop' | 'land';
interface Lesson {
  id: LessonId; actions: Action[];
  managed(f: Flight, round: Round): boolean;
  /** Is this the moment to help? Seconds count from the take-off. */
  due(f: Flight, round: Round, seconds: number, rounds: number): boolean;
}

/**
 * Watches what the pigeon does, not which key was pressed, so it works for any controls. Whoever does a thing
 * without being told never sees its hint. Diving and landing wait for the second flight.
 */
const LESSONS: Lesson[] = [
  { id: 'drop', actions: ['drop'], managed: (_f, round) => (round.waiting ? round.hits.length : round.drops) > 0, due: (_f, _round, seconds) => seconds > 1.6 },
  { id: 'turn', actions: ['turnLeft', 'turnRight'], managed: (f) => Math.abs(f.roll) > 0.62, due: (_f, round, seconds) => !round.waiting && seconds > 9 },
  { id: 'flap', actions: ['flap'], managed: (f) => f.flapping > 0.8 && !f.perched, due: (f, round, seconds) => !round.waiting && (seconds > 16 || f.y < 24) },
  { id: 'climb', actions: ['climb', 'descend'], managed: (f) => f.pitch > 0.4 || f.pitch < -0.45, due: (_f, round, seconds) => !round.waiting && seconds > 24 },
  { id: 'dive', actions: ['dive'], managed: (f) => f.pitch < -0.95, due: (f, _round, seconds, rounds) => rounds > 0 && seconds > 12 && f.y > 30 },
  { id: 'land', actions: ['land'], managed: (f) => f.perched, due: (_f, _round, seconds, rounds) => rounds > 0 && seconds > 30 },
];
const PRAISE_SECONDS = 0.8;
/** Nobody reads two hints at once, nor one right after another. */
const REST_SECONDS = 2.5;

export class Tutorial {
  private readonly hint = el('#hint');
  private readonly device: () => Device;
  private lesson: Lesson | undefined;
  private praise = 0; private rest = 0; private seconds = 0; private shownFor: Device | null = null;

  constructor(device: () => Device) { this.device = device; }

  start() { this.praise = this.rest = this.seconds = 0; this.drop(); }

  update(f: Flight, round: Round, dt: number) {
    this.seconds += dt;
    // The jump off the ledge is ours, not the player's.
    if (this.seconds < 1.2) return;
    for (const lesson of LESSONS) if (!memory.saved.learned.includes(lesson.id) && lesson.managed(f, round)) this.learn(lesson);
    if (this.praise > 0) {
      this.praise -= dt;
      if (this.praise <= 0) this.drop();
      return;
    }
    if (this.lesson) { if (this.device() !== this.shownFor) this.show(); return; }
    if ((this.rest -= dt) > 0) return;
    // With full help the pigeon flaps by itself, so there is nothing to learn.
    const helped = getOptions().assist === 'full', { learned, career } = memory.saved;
    this.lesson = LESSONS.find((one) => !learned.includes(one.id) && !(helped && one.id === 'flap') && one.due(f, round, this.seconds, career.rounds));
    if (this.lesson) { this.hint.hidden = false; this.show(); }
  }

  /** The keys or the language changed. */
  refresh() { if (this.lesson && this.praise <= 0) this.show(); }

  forget() { memory.save({ learned: [] }); this.start(); }

  private learn(lesson: Lesson) {
    memory.save({ learned: [...memory.saved.learned, lesson.id] });
    if (lesson !== this.lesson) return;
    this.hint.classList.add('done');
    this.praise = PRAISE_SECONDS;
  }

  private drop() {
    this.lesson = undefined; this.rest = REST_SECONDS;
    this.hint.hidden = true; this.hint.classList.remove('done');
  }

  private show() {
    const { id, actions } = this.lesson!, options = getOptions(), words = texts().lessons, device = this.device();
    this.shownFor = device;
    const side = device === 'pad' ? 'pad' : 'keys';
    // Without a button for landing the way down is a dive.
    const wanted = id === 'land' && !actionKeys(options, 'land', side, language()).length ? ['dive' as const] : actions;
    const keys = device === 'touch' ? [] : wanted.flatMap((action) => actionKeys(options, action, side, language()).slice(0, 1));
    const text = options.assist === 'full' && id === 'climb' ? words.simpleClimb : options.assist === 'full' && id === 'dive' ? words.simpleDive : id === 'drop' && memory.saved.career.rounds === 0 ? texts().first.dropNow : words[id];
    this.hint.replaceChildren(...keys.map((key) => make('kbd', key)), make('span', text));
  }
}
