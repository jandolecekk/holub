import type { Controls } from './pigeon/flight.ts';

export class Keyboard {
  private readonly down = new Set<string>();
  /** Keys pressed since the last read, so a tap shorter than one frame still counts. */
  private readonly tapped = new Set<string>();

  constructor(onReset: () => void) {
    addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
      if (event.code === 'KeyR' && !event.repeat) onReset();
      this.down.add(event.code);
      this.tapped.add(event.code);
    });
    addEventListener('keyup', (event) => this.down.delete(event.code));
    addEventListener('blur', () => this.down.clear());
  }

  read(): Controls {
    const held = (...codes: string[]) => (codes.some((code) => this.down.has(code) || this.tapped.has(code)) ? 1 : 0);
    const controls = {
      turn: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
      climb: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'),
      flap: held('Space') === 1,
      dive: held('ShiftLeft', 'ShiftRight') === 1,
    };
    this.tapped.clear();
    return controls;
  }
}
