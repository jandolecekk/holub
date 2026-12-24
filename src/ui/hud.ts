import { capital, clock, number, plural } from '../game/czech.ts';
import type { TargetKind } from '../game/events.ts';
import { COMBO_SECONDS, MAX_AMMO, type Round, type ScoredHit } from '../game/round.ts';
import { el, make } from './dom.ts';

const NAMES: Record<TargetKind, string> = { tourist: 'Turista', statue: 'Socha', car: 'Umyté auto', tram: 'Tramvaj', terrace: 'Zahrádka', wedding: 'Svatba' };
const DROPLET = '<svg viewBox="0 0 13 18" aria-hidden="true"><path d="M6.5 1.5c3 5 5 7.5 5 10.5a5 5 0 0 1-10 0c0-3 2-5.5 5-10.5z"/></svg>';

/** Shows the round. Touches the page only when a shown value changes. */
export class Hud {
  private readonly root = el('#hud');
  private readonly score = el('#score'); private readonly time = el('#time'); private readonly ammo = el('#ammo');
  private readonly combo = el('#combo'); private readonly times = el('#combo b'); private readonly bar = el('#combo s');
  private readonly toast = el('#toast');
  private shown = { score: -1, seconds: -1, ammo: -1, combo: -1 };
  private draining: Animation | null = null;

  constructor() { this.ammo.innerHTML = DROPLET.repeat(MAX_AMMO); }

  set visible(visible: boolean) { this.root.hidden = !visible; }

  reset() {
    this.shown = { score: -1, seconds: -1, ammo: -1, combo: -1 };
    this.toast.replaceChildren();
    this.draining?.cancel();
  }

  update(round: Round) {
    const { shown } = this, { score, secondsLeft, ammo, combo } = round;
    if (score !== shown.score) { shown.score = score; this.score.textContent = number(score); }
    if (secondsLeft !== shown.seconds) {
      shown.seconds = secondsLeft;
      this.time.textContent = clock(secondsLeft);
      this.time.parentElement!.classList.toggle('late', secondsLeft <= 20);
    }
    if (ammo !== shown.ammo) {
      shown.ammo = ammo;
      [...this.ammo.children].forEach((drop, i) => drop.classList.toggle('full', i < ammo));
      this.ammo.classList.toggle('empty', ammo === 0);
      this.ammo.setAttribute('aria-label', `Zásoba: ${ammo} ${plural(ammo, ['dávka', 'dávky', 'dávek'])}`);
    }
    if (combo !== shown.combo) {
      shown.combo = combo;
      this.combo.hidden = combo < 1;
      this.times.textContent = `×${combo}`;
    }
  }

  hit(hit: ScoredHit) {
    const card = document.createElement('div');
    card.append(make('strong', `+${number(hit.points)}`), ` ${capital(hit.name ?? NAMES[hit.kind])}`);
    if (hit.bonuses.includes('longDrop')) card.append(document.createElement('br'), `Z výšky ${Math.round(hit.fall)} m`);
    if (hit.bonuses.includes('sameDive')) card.append(document.createElement('br'), 'Další zásah z jednoho náletu');
    this.say(card);
    this.draining?.cancel();
    this.draining = this.bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: COMBO_SECONDS * 1000, fill: 'forwards' });
  }

  note(text: string) { this.say(make('div', text)); }

  freeze(frozen: boolean) { if (frozen) this.draining?.pause(); else if (this.draining?.playState === 'paused') this.draining.play(); }

  private say(card: HTMLElement) {
    card.addEventListener('animationend', () => card.remove());
    while (this.toast.children.length > 1) this.toast.firstChild!.remove();
    this.toast.append(card);
  }
}
