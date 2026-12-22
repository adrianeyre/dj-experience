/**
 * The moving heads' movement patterns (ADR-0015): pure maths, shared by the
 * light show and the Club Lights that move like heads (ADR-0061).
 */
import type { MovementPattern } from '../venue/config.ts';

/** A moving head's pan and tilt, in radians, for pattern position `phase` (0 to 1 through a cycle). */
export function patternAim(pattern: MovementPattern, phase: number, index: number, count: number, x: number): { pan: number; tilt: number } {
  const turn = Math.PI * 2 * phase;
  const side = x < 0 ? 1 : -1;
  const spread = count > 1 ? index / (count - 1) - 0.5 : 0;
  switch (pattern) {
    case 'sweep':
      return { pan: Math.sin(turn) * 0.7 + side * 0.25, tilt: 0.45 };
    case 'fan':
      return { pan: spread * 1.6 * (0.55 + 0.45 * Math.sin(turn)), tilt: 0.35 + 0.15 * Math.sin(turn) };
    case 'circle': {
      const offset = (index / Math.max(1, count)) * Math.PI * 2;
      return { pan: 0.5 * Math.cos(turn + offset), tilt: 0.45 + 0.25 * Math.sin(turn + offset) };
    }
    case 'cross':
      return { pan: side * (0.15 + 0.6 * Math.sin(turn)), tilt: 0.5 };
    case 'wave':
      return { pan: 0.5 * Math.sin(turn + index * 0.6), tilt: 0.4 + 0.2 * Math.cos(turn + index * 0.6) };
  }
}
