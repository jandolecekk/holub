import { on } from '../game/events.ts';
import { el } from './dom.ts';

const STAGES: [number, string][] = [[0.3, 'Holub se protahuje'], [0.6, 'Vltava se napouští'], [0.9, 'Turisté vystupují z autobusů'], [Infinity, 'Slunce čeká na znamení']];

/** Shows the `load` events. Until the first one the line only pulses, so nothing pretends to be progress. */
export function watchLoading(): void {
  const bar = el('#loading [role=progressbar]'), line = el('#loading i'), text = el('#loading p');
  let shown = -1;
  on('load', ({ share }) => {
    const percent = Math.floor(Math.min(1, Math.max(0, share)) * 100);
    if (percent <= shown) return; // files finish out of order, the line never runs back
    shown = percent;
    bar.setAttribute('aria-valuenow', String(percent));
    line.style.scale = `${percent / 100} 1`;
    text.textContent = STAGES.find(([limit]) => share < limit)![1];
  });
}
