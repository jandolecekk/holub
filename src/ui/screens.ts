import type { Memory, Quality } from '../game/storage.ts';
import type { Phase } from '../game/index.ts';
import { points } from '../game/czech.ts';
import { el, make } from './dom.ts';
import { drawPaper, WIDE, type Edition } from './paper.ts';

export interface Actions { start(): void; resume(): void; home(): void; pause(): void; relearn(): void; settings(): void }

/** Title, pause, settings and the newspaper. */
export class Screens {
  private readonly memory: Memory; private readonly actions: Actions;
  private readonly title = el('#title'); private readonly paper = el('#paper');
  private readonly paused = el<HTMLDialogElement>('#paused'); private readonly settings = el<HTMLDialogElement>('#settings');
  private phase: Phase = 'loading'; private edition: Edition | null = null;

  constructor(memory: Memory, actions: Actions) {
    this.memory = memory; this.actions = actions;
    const click = (selector: string, action: () => void) => el(selector).addEventListener('click', action);
    click('#start', actions.start); click('#pause', actions.pause);
    click('#again', actions.start); click('#home', actions.home); click('#save', () => this.save());
    click('#relearn', () => { actions.relearn(); el('#relearn').textContent = 'Výuka začne při letu'; });
    click('[data-do=resume]', actions.resume); click('[data-do=restart]', actions.start); click('[data-do=home]', actions.home);
    for (const button of document.querySelectorAll('[data-open=settings]')) button.addEventListener('click', () => this.openSettings());
    click('[data-close]', () => this.settings.close());
    this.paused.addEventListener('cancel', (event) => { event.preventDefault(); actions.resume(); });

    // The flight keys block Space and arrows on the whole page. Buttons and sliders need them.
    for (const area of [this.title, this.paper, this.paused, this.settings]) {
      area.addEventListener('keydown', (event) => { if (event.key !== 'm' && event.key !== 'M') event.stopPropagation(); });
    }
    addEventListener('keydown', (event) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.code === 'Escape' || event.code === 'KeyP') {
        event.preventDefault(); // the same Escape would close the dialog it has just opened
        actions.pause();
      }
      if (event.code === 'KeyM') { memory.save({ muted: !memory.saved.muted }); this.fillSettings(); actions.settings(); }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) actions.pause(); });
    addEventListener('resize', () => { if (this.phase === 'over') this.layPaper(); });
    this.listenToSettings();
  }

  show(phase: Phase) {
    this.phase = phase;
    document.body.dataset.phase = phase;
    this.title.hidden = phase !== 'title'; this.paper.hidden = phase !== 'over';
    if (phase === 'paused') this.paused.showModal(); else this.paused.close();
    if (phase === 'title') {
      const { best } = this.memory.saved, record = el('#best');
      record.hidden = best === 0; record.textContent = `Rekord: ${points(best)}`;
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
    this.paper.querySelector('article')!.replaceChildren(make('h2', headline), make('p', lead), ...paragraphs.map((text) => make('p', text)), make('p', caption), make('p', `Škoda: ${points(edition.score)}`));
  }

  private layPaper() {
    if (!this.edition) return;
    const room = innerWidth - 24, narrow = room < WIDE;
    drawPaper(this.paper.querySelector('canvas')!, this.edition, narrow ? Math.min(room, 520) : WIDE, Math.min(devicePixelRatio, 2));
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

  private openSettings() {
    this.fillSettings();
    el('#relearn').textContent = 'Zopakovat výuku letu';
    this.settings.showModal();
  }

  private fillSettings() {
    const { volume, muted, quality } = this.memory.saved;
    el<HTMLInputElement>('#volume').value = String(Math.round(volume * 100));
    el<HTMLInputElement>('#muted').checked = muted;
    el<HTMLInputElement>(`[name=quality][value=${quality}]`).checked = true;
  }

  private listenToSettings() {
    const { memory, actions } = this;
    const volume = el<HTMLInputElement>('#volume'), muted = el<HTMLInputElement>('#muted');
    volume.addEventListener('input', () => { memory.save({ volume: Number(volume.value) / 100 }); actions.settings(); });
    muted.addEventListener('change', () => { memory.save({ muted: muted.checked }); actions.settings(); });
    for (const choice of document.querySelectorAll<HTMLInputElement>('[name=quality]')) {
      choice.addEventListener('change', () => { memory.save({ quality: choice.value as Quality }); actions.settings(); });
    }
  }
}
