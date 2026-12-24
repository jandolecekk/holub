/** Development only, with ?fake in the address: E drops, F eats. Stands in for part 3 until it is merged. */
import type { GameContext } from '../systems.ts';
import { emit, type TargetKind } from './events.ts';

const KINDS: TargetKind[] = ['tourist', 'tourist', 'car', 'tram', 'terrace', 'statue', 'wedding'];

export function fakeEvents({ city, flight }: GameContext, canDrop: () => boolean): void {
  const named = city.map.points.statues.filter(({ name }) => name);
  addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (event.code === 'KeyF') emit('eat', { food: 'rohlík' });
    if (event.code !== 'KeyE' || !canDrop()) return;
    const { x, y, z } = flight(), floor = city.heights.surface(x, z, y);
    emit('drop', { x, y, z });
    setTimeout(() => {
      const spot = { x, y: floor, z }, kind = KINDS[Math.floor(Math.random() * KINDS.length)];
      emit('splat', spot);
      if (Math.random() < 0.75) emit('hit', { ...spot, kind, name: kind === 'statue' ? named[Math.floor(Math.random() * named.length)].name : null });
    }, Math.sqrt((2 * Math.max(0, y - floor)) / 9.81) * 1000);
  });
}
