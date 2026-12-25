import { capital, clock, number } from '../game/czech.ts';
import { getOptions } from '../game/settings.ts';
import { type Round, type ScoredHit } from '../game/round.ts';
import { el, make } from './dom.ts';
import { texts } from './texts/index.ts';

const DROPLET = '<svg viewBox="0 0 13 18" aria-hidden="true"><path d="M6.5 1.5c3 5 5 7.5 5 10.5a5 5 0 0 1-10 0c0-3 2-5.5 5-10.5z"/></svg>';

/** Shows the round. Touches the page only when a shown value changes. */
export class Hud {
  private readonly root = el('#hud');
  private readonly score = el('#score'); private readonly time = el('#time'); private readonly ammo = el('#ammo');
  private readonly combo = el('#combo'); private readonly times = el('#combo b'); private readonly bar = el('#combo s');
  private readonly toast = el('#toast'); private readonly hold = el('#hold'); private readonly holdLine = el('#hold i');
  private shown = { score: -1, seconds: -1, ammo: -1, combo: -1 };
  private draining: Animation | null = null; private told = 0; private tasked = '';
  private readonly job = el('#task');

  set visible(visible: boolean) { this.root.hidden = !visible; }

  reset() {
    this.refresh();
    this.toast.replaceChildren();
    this.draining?.cancel();
  }

  /** Writes everything again, for a new round or language. */
  refresh() { this.shown = { score: -1, seconds: -1, ammo: -1, combo: -1 }; }

  update(round: Round) {
    const { shown } = this, { score, secondsLeft, ammo, combo } = round;
    if (score !== shown.score) { shown.score = score; this.score.textContent = number(score); }
    if (secondsLeft !== shown.seconds) {
      shown.seconds = secondsLeft;
      this.time.textContent = clock(secondsLeft);
      this.time.parentElement!.classList.toggle('late', secondsLeft <= 20);
    }
    // Some pigeons carry more than others.
    if (this.ammo.children.length !== round.maxAmmo) { this.ammo.innerHTML = DROPLET.repeat(round.maxAmmo); shown.ammo = -1; }
    if (ammo !== shown.ammo) {
      shown.ammo = ammo;
      [...this.ammo.children].forEach((drop, i) => drop.classList.toggle('full', i < ammo));
      this.ammo.classList.toggle('empty', ammo === 0);
      this.ammo.setAttribute('aria-label', texts().hud.stock(ammo));
    }
    if (combo !== shown.combo) {
      shown.combo = combo;
      this.combo.hidden = combo < 1;
      this.times.textContent = `×${combo}`;
    }
  }

  hit(hit: ScoredHit, comboSeconds: number) {
    const card = document.createElement('div'), words = texts().hud;
    card.append(`${nameOf(hit)} `, make('strong', `+${number(hit.points)}`));
    if (hit.bonuses.includes('longDrop')) card.append(document.createElement('br'), words.fall(Math.round(hit.fall)));
    if (hit.bonuses.includes('sameDive')) card.append(document.createElement('br'), words.sameDive);
    const notes = words.notes[hit.kind];
    if (hit.again) card.append(document.createElement('br'), words.again);
    else if (getOptions().subtitles) card.append(make('em', `[${notes[this.told++ % notes.length]}]`));
    this.say(card);
    if (hit.again) return;
    this.draining?.cancel();
    this.draining = this.bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: comboSeconds * 1000, fill: 'forwards' });
  }

  /** A sound the player made. */
  heard(note: string) { if (getOptions().subtitles) { const card = document.createElement('div'); card.append(make('em', `[${note}]`)); this.say(card); } }

  note(text: string) { this.say(make('div', text)); }

  /** The tasks still open, with how far the player is. Small screens show only the first. */
  tasks(open: { name: string; done: number; steps: number }[]) {
    const lines = open.map(({ name, done, steps }) => (steps > 1 ? `${name} ${done}/${steps}` : name)), all = lines.join('\n');
    if (all === this.tasked) return;
    this.tasked = all;
    this.job.replaceChildren(...lines.map((line) => make('div', line))); this.job.hidden = !lines.length;
  }

  /** Something worth stopping for: a finished task, a new pigeon, the clock. */
  proclaim(text: string) { const card = make('div', text); card.classList.add('news'); this.say(card); }

  /** Shows how long the restart button still has to be held. */
  holding(share: number) { this.hold.hidden = share <= 0; this.holdLine.style.scale = `${share} 1`; }

  freeze(frozen: boolean) { if (frozen) this.draining?.pause(); else if (this.draining?.playState === 'paused') this.draining.play(); }

  private say(card: HTMLElement) {
    card.addEventListener('animationend', () => card.remove());
    while (this.toast.children.length > 1) this.toast.firstChild!.remove();
    this.toast.append(card);
  }
}

/** Statues have names, trams a line; the rest is only a kind of thing. */
function nameOf({ kind, name }: ScoredHit): string {
  const words = texts().hud, line = kind === 'tram' ? name?.match(/\d+/)?.[0] : undefined;
  return kind === 'statue' && name ? capital(name) : line ? words.tram(line) : words.targets[kind];
}
