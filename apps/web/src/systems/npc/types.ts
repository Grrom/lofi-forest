import type { PlayerAction } from '@lofi/shared';
import type { DayNightState } from '../../engine/dayNight';

export type NpcKind = 'firefly' | 'butterfly' | 'fish';

export interface NpcPlayerSample {
  x: number;
  y: number;
  /** Current movement speed in world px/s. */
  speed: number;
  action: PlayerAction;
}

export interface NpcWorldContext {
  nowMs: number;
  dtSec: number;
  dayNight: DayNightState;
  isRaining: boolean;
  isInterior: boolean;
  players: readonly NpcPlayerSample[];
}

/** Transient additive point light emitted by a moving NPC onto Atmosphere. */
export interface NpcPointLight {
  x: number;
  y: number;
  radius: number;
  color: string;
  alpha: number;
}
