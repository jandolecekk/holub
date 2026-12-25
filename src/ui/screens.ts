import { getOptions, memory } from '../game/settings.ts';
import type { Phase } from '../game/index.ts';
import type { Device } from '../input.ts';
import type { Action } from '../input/actions.ts';
import { actionKeys } from '../input/names.ts';
import { el, fillTexts, make } from './dom.ts';
import { drawPaper, WIDE, type Edition } from './paper.ts';
import { language, texts } from './texts/index.ts';

export interface Actions { start(): void; resume(): void; home(): void; pause(): void; settings(): void; device(): Device }

/** What the pause screen lists, in the order a new player needs it. */
const LISTED: Action[] = ['turnLeft', 'turnRight', 'climb', 'descend', 'flap', 'dive', 'drop', 'land', 'coo', 'restart', 'mute'];

/** Title, pause and the newspaper. Settings are a screen of their own. */
export class Screens {
  private readonly actions: Actions;
  private readonly title = el('#title'); private readonly paper = el('#paper');
  private readonly paused = el<HTMLDialogElement>('#paused');
  private phase: Phase = 'loading'; private edition: Edition | null = null;

  constructor(actions: Actions) {
    this.actions = actions;
    const click = (selector: string, action: () => void) => el(selector).addEventListener('click', action);
    click('#start', actions.start); click('#pause', actions.pause);
    click('#again', actions.start); click('#home', actions.home); click('#save', () => this.save());
    click('[data-do=resume]', actions.resume); click('[data-do=restart]', actions.start); click('[data-do=home]', actions.home);
    for (const button of document.querySelectorAll('[data-open=settings]')) button.addEventListener('click', actions.settings);
    this.paused.addEventListener('cancel', (event) => { event.preventDefault(); actions.resume(); });

    // The flight keys block Space and arrows on the whole page. Buttons need them.
    for (const area of [this.title, this.paper, this.paused]) area.addEventListener('keydown', (event) => event.stopPropagation());
    document.addEventListener('visibilitychange', () => { if (document.hidden) actions.pause(); });
    addEventListener('resize', () => this.layPaper());
  }

  /** Language, keys or text size changed. */
  refresh() {
    fillTexts();
    this.showBest(); this.listKeys(); this.layPaper();
  }

  show(phase: Phase) {
    this.phase = phase;
    document.body.dataset.phase = phase;
    this.title.hidden = phase !== 'title'; this.paper.hidden = phase !== 'over';
    el('footer').inert = phase === 'over'; // it lies under the newspaper, which carries the credits itself
    if (phase === 'paused') { this.listKeys(); this.paused.showModal(); } else this.paused.close();
    if (phase === 'title') {
      this.showBest();
      el('#start').focus();
    } else if (phase === 'over') {
      this.layPaper();
      this.paper.scrollTop = 0;
      // Focus the page, not a button: the player may still be flapping with Space.
      this.paper.focus();
    } else if (phase === 'flying') (document.activeElement as HTMLElement | null)?.blur();
  }

  print(edition: Edition) {
    this.edition = edition;
    const { headline, lead, paragraphs, caption } = edition.page;
    this.paper.querySelector('article')!.replaceChildren(make('h2', headline), make('p', lead), ...paragraphs.map((text) => make('p', text)), make('p', caption), make('p', `${edition.frame.damage}: ${edition.frame.points(edition.score)}`));
  }

  private showBest() {
    const { best } = memory.saved, record = el('#best');
    record.hidden = best === 0; record.textContent = texts().title.best(best);
  }

  private listKeys() {
    const device = this.actions.device(), names = texts().actions, rows: HTMLElement[] = [];
    el('#keys').hidden = device === 'touch';
    for (const action of LISTED) {
      const keys = actionKeys(getOptions(), action, device === 'pad' ? 'pad' : 'keys', language());
      if (!keys.length) continue;
      const value = make('dd', '');
      value.append(...keys.map((key) => make('kbd', key)));
      rows.push(make('dt', names[action]), value);
    }
    el('#keys dl').replaceChildren(...rows);
  }

  private layPaper() {
    if (!this.edition || this.phase !== 'over') return;
    const zoom = getOptions().textSize, room = (innerWidth - 24) / zoom;
    drawPaper(this.paper.querySelector('canvas')!, this.edition, room < WIDE ? Math.min(room, 520) : WIDE, Math.min(devicePixelRatio, 2), zoom);
  }

  /** The saved picture always has the wide layout, also on a phone. */
  private save() {
    if (!this.edition) return;
    const canvas = document.createElement('canvas');
    drawPaper(canvas, this.edition, WIDE, 2);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'vecerni-vrkot.png' });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    }, 'image/png');
  }
}
