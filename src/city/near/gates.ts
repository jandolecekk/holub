import type { HeightField } from '../height-field.ts';
import { toCut, type NearIndex } from './format.ts';

export type Gate = NonNullable<NearIndex['gates']>[number];

/** HeightField.setPhoto lets a bridge reach this many squares further than its model. */
const WIDER = 3;
/** Half the width of the slab. */
const HALF = 0.5;
/** Thicker slabs would count as the vault of a bridge, and the photo below a vault is always cut away. */
const THIN = 0.5;

/**
 * Passages through buildings, as thin bridges: from below their floor counts, from above the top of the building.
 * Returns what goes into `HeightField.addBridges` after the real bridges, and lowers the few squares in the mouths of the
 * passages that the widened slab does not reach, which would stand there as a wall nobody sees.
 */
export function openGates(gates: Gate[], heights: Pick<HeightField, 'width' | 'depth' | 'ground'>, tops: Uint16Array): { positions: number[]; indices: number[] } {
  const positions: number[] = [], indices: number[] = [], { width, depth } = heights, columns = Math.ceil(width);
  for (const gate of gates) {
    const cos = Math.cos(gate.angle), sin = Math.sin(gate.angle), around = gate.length / 2 + WIDER * 2, open = new Set<number>(), top = Math.min(gate.top, gate.bottom + THIN);
    // Widening goes along the squares, not along the passage, so the slab ends that much earlier.
    const end = Math.max(0.5, gate.length / 2 - WIDER);
    const visit = (see: (x: number, z: number, along: number, across: number, at: number) => void) => {
      for (let r = Math.max(0, Math.floor(gate.z - around + depth / 2)); r < Math.ceil(depth) && r + 0.5 - depth / 2 < gate.z + around; r++) for (let c = Math.max(0, Math.floor(gate.x - around + width / 2)); c < columns && c + 0.5 - width / 2 < gate.x + around; c++) {
        const x = c + 0.5 - width / 2, z = r + 0.5 - depth / 2, u = x - gate.x, v = z - gate.z;
        see(x, z, u * cos + v * sin, v * cos - u * sin, r * columns + c);
      }
    };
    visit((x, z, along, across, at) => {
      if (Math.abs(along) > end || Math.abs(across) > HALF) return;
      for (let j = -WIDER; j <= WIDER; j++) for (let i = -WIDER; i <= WIDER; i++) open.add(at + j * columns + i);
      // One small plate per square, so that exactly these squares are hit.
      for (const y of [top, gate.bottom]) { const n = positions.length / 3, s = 0.4; positions.push(x - s, y, z - s, x + s, y, z - s, x + s, y, z + s, x - s, y, z + s); indices.push(n, n + 1, n + 2, n, n + 2, n + 3); }
    });
    visit((x, z, along, across, at) => {
      if (Math.abs(along) < gate.length / 2 && Math.abs(across) < WIDER - 0.5 && !open.has(at) && tops[at] > toCut(gate.bottom)) tops[at] = toCut(heights.ground(x, z));
    });
  }
  return { positions, indices };
}
