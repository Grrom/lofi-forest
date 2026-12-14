import type { PlayerAction } from '@lofi/shared';
import type { DayNightState } from '../../engine/dayNight';

export type NpcKind = 'firefly' | 'butterfly' | 'fish' | 'frog' | 'snail' | 'bird' | 'duck' | 'owl';

export interface NpcPlayerSample {
  x: number;
  y: number;
  /** Current movement speed in world px/s. */
  speed: number;
  action: PlayerAction;
  /** How long they have been quiet in one spot (stamped by NpcManager). */
  stillMs?: number;
}

export interface NpcWorldContext {
  nowMs: number;
  dtSec: number;
  dayNight: DayNightState;
  isRaining: boolean;
  /** How soaked the ground is, 0..1 (see engine/wetness.ts): frogs and snails come out in the wet. Defaults to 0. */
  soak?: number;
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
