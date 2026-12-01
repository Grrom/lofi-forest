/** Character pose frames and their playback rates (pure, no Pixi). */
import type { PlayerAction } from '@lofi/shared';

export interface Pose {
  /** Upper-body offset in art pixels. */
  dx: number;
  dy: number;
  /** How far each foot is lifted. */
  liftL: number;
  liftR: number;
  /** Vertical arm swing; negative raises the hand. */
  armL: number;
  armR: number;
  armsUp?: boolean;
  seated?: boolean;
  eyesClosed?: boolean;
}

const pose = (p: Partial<Pose> = {}): Pose => ({
  dx: 0,
  dy: 0,
  liftL: 0,
  liftR: 0,
  armL: 0,
  armR: 0,
  ...p,
});

export const ANIMATIONS: Record<PlayerAction, { fps: number; frames: Pose[] }> = {
  // Repeated frames give a slow breath while staying at a 6 FPS pose rate.
  idle: {
    fps: 6,
    frames: [pose(), pose(), pose(), pose(), pose(), pose(), pose({ dy: 1 }), pose({ dy: 1 }), pose({ dy: 1 })],
  },
  walk: {
    fps: 8,
    frames: [
      pose({ liftL: 3, armL: 2, armR: -2 }),
      pose({ dy: -1 }),
      pose({ liftR: 3, armL: -2, armR: 2 }),
      pose({ dy: -1 }),
    ],
  },
  vibe: {
    fps: 8,
    frames: [
      pose({ dx: -1, armR: -3 }),
      pose({ dy: 1 }),
      pose({ dx: 1, armL: -3 }),
      pose({ dy: 1 }),
    ],
  },
  sit: {
    fps: 6,
    frames: [
      ...Array.from({ length: 7 }, () => pose({ seated: true, dy: 5 })),
      ...Array.from({ length: 5 }, () => pose({ seated: true, dy: 6 })),
    ],
  },
  sleep: {
    fps: 6,
    frames: [
      ...Array.from({ length: 6 }, () => pose({ seated: true, dy: 7, eyesClosed: true })),
      ...Array.from({ length: 6 }, () => pose({ seated: true, dy: 8, eyesClosed: true })),
    ],
  },
  celebrate: {
    fps: 10,
    frames: [
      pose({ armsUp: true }),
      pose({ armsUp: true, dy: -2, liftL: 2, liftR: 2 }),
      pose({ armsUp: true, dy: -1 }),
      pose({ armsUp: true, dy: 1, eyesClosed: true }),
    ],
  },
};

/** Wall-clock frame index for an action. */
export function poseFrame(action: PlayerAction, tMs: number): number {
  const { fps, frames } = ANIMATIONS[action];
  return Math.floor((Math.max(0, tMs) * fps) / 1000) % frames.length;
}
