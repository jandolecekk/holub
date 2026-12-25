import { on } from '../game/events.ts';
import { el, fillTexts } from './dom.ts';
import { texts } from './texts/index.ts';

const LIMITS = [0.3, 0.6, 0.9];

/** The game cannot go on: covers everything with one sentence and a way out. */
export function giveUp(reason: 'failed' | 'old' | 'lost'): void {
  const cover = el('#loading'), words = texts().loading, again = document.createElement('button');
  again.className = 'button main'; again.textContent = words.again; again.onclick = () => location.reload();
  const text = document.createElement('p');
  text.textContent = words[reason]; text.setAttribute('role', 'alert');
  // An open dialog would lie above it.
  for (const dialog of document.querySelectorAll('dialog[open]')) (dialog as HTMLDialogElement).close();
  cover.replaceChildren(text, ...(reason === 'old' ? [] : [again])); cover.hidden = false; again.focus();
}

/** Shows the `load` events. Until the first one the line only pulses, so nothing pretends to be progress. */
export function watchLoading(): void {
  fillTexts();
  const bar = el('#loading [role=progressbar]'), line = el('#loading i'), text = el('#loading p');
  let shown = -1;
  on('load', ({ share }) => {
    const percent = Math.floor(Math.min(1, Math.max(0, share)) * 100);
    if (percent <= shown) return; // files finish out of order, the line never runs back
    shown = percent;
    bar.setAttribute('aria-valuenow', String(percent));
    line.style.scale = `${percent / 100} 1`;
    const stage = LIMITS.findIndex((limit) => share < limit);
    text.textContent = texts().loading.stages.at(stage)!;
  });
}
