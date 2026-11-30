import type { Facing } from '@lofi/shared';

// Eight directions, each owning a 45° slice centred on it. Screen space: +x right, +y down.
const BY_OCTANT: Facing[] = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right'];

/** The facing for a movement direction, or `fallback` when there's no movement. */
export function facingFromVector(dx: number, dy: number, fallback: Facing = 'down'): Facing {
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return fallback;
  const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return BY_OCTANT[(octant + 8) % 8];
}
