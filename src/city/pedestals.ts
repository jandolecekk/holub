import type { HeightField } from './height-field.ts';
import type { Point } from './load.ts';

export interface Pedestal { x: number; z: number; bottom: number; top: number; turn: number }

/** Footprint, and how far a pedestal rises above the parapet next to it. */
export const PEDESTAL = { width: 2.6, depth: 1.8, above: 1.1 };

/** Puts a pedestal under every statue that stands on a bridge and adds it to the heights. */
export function placePedestals(statues: Point[], heights: HeightField): Pedestal[] {
  const onBridge = statues.filter(([x, z]) => heights.deck(x, z) > heights.ground(x, z) + 1);
  const pedestals = onBridge.map(([x, z]): Pedestal => {
    // Statues stand in two rows, so the next one further than the bridge is wide shows its direction.
    let nearest = Infinity, turn = 0;
    for (const [ox, oz] of onBridge) {
      const d = Math.hypot(ox - x, oz - z);
      if (d > 20 && d < nearest) { nearest = d; turn = Math.atan2(-(oz - z), ox - x); }
    }
    // Mapped points lie on the piers, up to a few metres below the parapet.
    let parapet = -Infinity;
    for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) parapet = Math.max(parapet, heights.deck(x + u, z + v));
    return { x, z, bottom: heights.deck(x, z) - 1.5, top: parapet + PEDESTAL.above, turn };
  });
  for (const p of pedestals) {
    const w = PEDESTAL.width / 2, d = PEDESTAL.depth / 2, cos = Math.cos(p.turn), sin = Math.sin(p.turn);
    const corners = [[-w, -d], [w, -d], [w, d], [-w, d]].flatMap(([u, v]) => [p.x + u * cos + v * sin, p.top, p.z - u * sin + v * cos]);
    heights.addBridges(Float32Array.from(corners), Uint32Array.of(0, 1, 2, 0, 2, 3));
  }
  return pedestals;
}
