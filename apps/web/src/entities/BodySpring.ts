// Squash, stretch and lean for a character, driven by what its body is doing: setting off at a run, footfalls, stopping,
// taking off and landing. Springs, not sprite frames, carry the momentum. Pure: no Pixi.

import type { PlayerAction } from '@lofi/shared';
import { bouncySpring, type Spring } from '../systems/motion';

/** Kicks to the squash spring's speed. Positive squashes (wide and short), negative stretches. */
export const KICK = { dash: -1.8, takeoff: -2.2, landing: 2.8, step: 0.7, stop: 1.2 } as const;
const MAX_SQUASH = 0.18;
const MAX_LEAN = 0.08;
const FULL_LEAN_PX_S = 200;
const STRIDE_PX = 20;
/** Faster than this is a teleport or a correction, not movement. */
const JUMPED_PX_S = 600;

const isAirborne = (a: PlayerAction) => a === 'jump' || a === 'runjump';

export class BodySpring {
  private squash: Spring = { value: 0, velocity: 0 };
  private lean: Spring = { value: 0, velocity: 0 };
  private last: { x: number; y: number; action: PlayerAction } | null = null;
  private walked = 0;
  private speed = 0;

  update(dt: number, x: number, y: number, action: PlayerAction) {
    const last = this.last;
    this.last = { x, y, action };
    let vx = 0;
    if (last && dt > 0) {
      const distance = Math.hypot(x - last.x, y - last.y);
      let speed = distance / dt;
      if (speed > JUMPED_PX_S) speed = 0;
      else vx = (x - last.x) / dt;

      if (isAirborne(action) && !isAirborne(last.action)) this.squash.velocity += KICK.takeoff;
      else if (!isAirborne(action) && isAirborne(last.action)) this.squash.velocity += KICK.landing;
      else if (action === 'run' && last.action !== 'run') this.squash.velocity += KICK.dash;

      if (speed > 20 && !isAirborne(action)) {
        this.walked += distance;
        if (this.walked >= STRIDE_PX) {
          this.walked %= STRIDE_PX;
          this.squash.velocity += KICK.step;
        }
      } else if (this.speed > 60 && speed <= 20) {
        this.squash.velocity += KICK.stop;
        this.walked = 0;
      }
      this.speed = speed;
    }

    const lean = Math.max(-1, Math.min(1, vx / FULL_LEAN_PX_S)) * MAX_LEAN;
    bouncySpring(this.squash, 0, 320, 16, dt);
    bouncySpring(this.lean, lean, 200, 20, dt);

    const s = Math.max(-MAX_SQUASH, Math.min(MAX_SQUASH, this.squash.value));
    const settled = (v: number) => (Math.abs(v) < 0.001 ? 0 : v);
    return { scaleX: 1 + settled(s), scaleY: 1 - settled(s), rotation: settled(this.lean.value) };
  }
}
