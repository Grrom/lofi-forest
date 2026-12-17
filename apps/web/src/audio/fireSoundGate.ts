// Pure, Pixi-free: how loud campfires should crackle, from the same rules that decide how they are drawn.
import type { DayNightState } from '../engine/dayNight';
import {
  FIRE_LIGHT_SEED,
  computeLampActivation,
  fireLevelFor,
  shouldLampBeLit,
  type FireLevel,
} from '../engine/ambientFx';

export const FIRE_SOUND_LEVELS: Record<FireLevel, number> = { full: 1, low: 0.4, out: 0 };
/** How long the crackle takes to go from silent to full, or back, in ms of wall-clock time. */
export const FIRE_SOUND_FADE_MS = 1500;

export class FireSoundGate {
  private lit = false;
  private fire: FireLevel = 'full';
  private level = 0;
  private lastMs: number | null = null;

  update(dayNight: DayNightState, isInterior: boolean, vitality: number, nowMs: number): number {
    this.lit = shouldLampBeLit(computeLampActivation(dayNight, FIRE_LIGHT_SEED, isInterior, nowMs), this.lit);
    this.fire = fireLevelFor(vitality, this.fire);
    const target = this.lit ? FIRE_SOUND_LEVELS[this.fire] : 0;
    if (this.lastMs === null) {
      this.level = target;
    } else {
      const step = Math.max(0, nowMs - this.lastMs) / FIRE_SOUND_FADE_MS;
      this.level =
        target > this.level ? Math.min(target, this.level + step) : Math.max(target, this.level - step);
    }
    this.lastMs = nowMs;
    return this.level;
  }
}
