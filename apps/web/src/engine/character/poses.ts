import type { Facing, PlayerAction } from '@lofi/shared';
import type { Pose } from './rig';

// Every action is a short loop of poses, held on fixed steps the way hand-drawn sprites are. Pure module: no Pixi.

/**
 * The directions the rig renders. Everything facing left is its right-facing view mirrored:
 * left = side, down-left = frontSide, up-left = backSide.
 */
export type RigView = 'side' | 'front' | 'back' | 'frontSide' | 'backSide';

export const RIG_VIEWS: RigView[] = ['side', 'front', 'back', 'frontSide', 'backSide'];

export interface ActionClip {
  frames: number;
  frameMs: number;
}

export const CLIPS: Record<PlayerAction, ActionClip> = {
  idle: { frames: 4, frameMs: 400 },
  walk: { frames: 8, frameMs: 90 },
  run: { frames: 6, frameMs: 70 },
  // the six steps of PLAYER_JUMP_MS: crouch, spring, rise, fall, reach, land
  jump: { frames: 6, frameMs: 87 },
  runjump: { frames: 6, frameMs: 87 },
  vibe: { frames: 8, frameMs: 110 },
  sit: { frames: 4, frameMs: 500 },
  sleep: { frames: 4, frameMs: 600 },
  celebrate: { frames: 4, frameMs: 150 },
};

const VIEW_OF: Record<Facing, RigView> = {
  down: 'front',
  up: 'back',
  left: 'side',
  right: 'side',
  'down-left': 'frontSide',
  'down-right': 'frontSide',
  'up-left': 'backSide',
  'up-right': 'backSide',
};

export function viewOf(facing: Facing): RigView {
  return VIEW_OF[facing] ?? 'front';
}

/** Whether the rendered frame must be mirrored to face this way. */
export function mirrorOf(facing: Facing): boolean {
  return facing === 'left' || facing === 'down-left' || facing === 'up-left';
}

// Turned about the vertical (+ towards the viewer). The rig already carries its chest 36° open to the viewer, so these
// are set so the chest ends up square-on for front and back and about halfway for the three-quarter views.
const DEG = Math.PI / 180;
const YAW: Record<RigView, number> = {
  side: 0,
  frontSide: 30 * DEG,
  front: 54 * DEG,
  backSide: -84 * DEG,
  back: -126 * DEG,
};

// Where the figure is heading, about the vertical, once the view's yaw has turned it (0 is +x, + is towards the viewer).
// A lean is built before that turn, so each view leans along heading minus its yaw: forward, not sideways.
const HEADING: Record<RigView, number> = {
  side: 0,
  frontSide: 45 * DEG,
  front: 90 * DEG,
  backSide: -45 * DEG,
  back: -90 * DEG,
};
const LEAN_DIR: Record<RigView, number> = {
  side: HEADING.side - YAW.side,
  frontSide: HEADING.frontSide - YAW.frontSide,
  front: HEADING.front - YAW.front,
  backSide: HEADING.backSide - YAW.backSide,
  back: HEADING.back - YAW.back,
};

/** Which frame of an action's loop to show at a wall-clock time. */
export function frameAt(action: PlayerAction, tMs: number): number {
  const clip = CLIPS[action];
  const step = Math.floor(Math.max(0, tMs) / clip.frameMs);
  return step % clip.frames;
}

/** The pose for frame `i` of an action, seen from `view`. */
export function poseFor(action: PlayerAction, view: RigView, i: number): Pose {
  const clip = CLIPS[action];
  const a = (i / clip.frames) * Math.PI * 2;
  const s = Math.sin(a), c = Math.cos(a);
  const yaw = YAW[view];
  const side = view === 'side';

  switch (action) {
    case 'walk': {
      // feet swing opposite each other, hands counter-swing with a bent elbow, the head bobs and the chest twists
      // seen side on the stride shows; seen end on it's mostly knees lifting; three-quarter views sit between
      const diag = view === 'frontSide' || view === 'backSide';
      const stride = side ? 4.2 : diag ? 3.4 : 2;
      const lift = side ? 3 : diag ? 3.2 : 3.6;
      const liftN = Math.max(0, c) ** 0.8 * lift, liftF = Math.max(0, -c) ** 0.8 * lift;
      const swing = side ? 4.5 : 3, hand = (v: number) => -8.5 - Math.max(0, v) * 1.6;
      return {
        yaw, lean: 1.2, leanDir: LEAN_DIR[view],
        ffx: -1 + stride * s, ffy: -4 - liftN,
        fbx: 2 - stride * s, fby: -4 - liftF,
        fx: -2 - swing * s, fy: hand(-s), fz: 6.5,
        bx: 4 + swing * s, by: hand(s), bz: -6.5,
        twist: -s * 2.2, hx: s * 0.5, hy: Math.abs(c) * 0.35 - 0.1,
        crouch: Math.abs(c) * 1.3,
      };
    }
    case 'runjump': {
      // a leap taken at a run: push off the back foot, lead knee driving up, a split stride at the top with the arms
      // opposed, then the lead foot reaching out and a running landing; all leaning into it
      const diag = view === 'frontSide' || view === 'backSide';
      const f = side ? 1 : diag ? 0.7 : 0.45;
      const k = [
        { crouch: 2, nx: -3, ny: -4, fx: 7, fy: -9, hn: -4, hnY: -8, hf: 4, hfY: -11 },
        { crouch: -0.5, nx: -5, ny: -6, fx: 6, fy: -10, hn: -5, hnY: -10, hf: 8, hfY: -13 },
        { crouch: -1.5, nx: -6, ny: -8, fx: 7, fy: -9, hn: -5, hnY: -11, hf: 8, hfY: -13 },
        { crouch: -1.5, nx: -5, ny: -9, fx: 7, fy: -7, hn: -5, hnY: -11, hf: 8, hfY: -13 },
        { crouch: -0.5, nx: -3, ny: -8, fx: 6, fy: -5, hn: -2, hnY: -9, hf: 6, hfY: -11 },
        { crouch: 2.5, nx: 2, ny: -5, fx: 4, fy: -4, hn: 0, hnY: -8, hf: 5, hfY: -9 },
      ][i % 6];
      return {
        yaw, lean: side ? 7 : 9.5, leanDir: LEAN_DIR[view], crouch: k.crouch, hy: -0.4,
        ffx: k.nx * f, ffy: k.ny, fbx: k.fx * f, fby: k.fy,
        fx: k.hn * f, fy: k.hnY, fz: 6.5, bx: k.hf * f, by: k.hfY, bz: -6.5,
        ...(diag ? { fzz: 3.4, bzz: -3.4 } : {}),
      };
    }
    case 'jump': {
      // crouch, push off with the arms swinging up, tuck at the top, legs reaching for the ground, absorb the landing
      const k = [
        { crouch: 3.5, hy: 0.6, f: -5, b: -5, ffy: -4, fby: -4, lean: 1 },
        { crouch: -0.6, hy: -0.4, f: -15, b: -15, ffy: -3, fby: -3, lean: 0 },
        { crouch: -1.5, hy: -0.6, f: -17, b: -16, ffy: -8, fby: -9, lean: 0 },
        { crouch: -1.5, hy: -0.4, f: -13, b: -13, ffy: -9, fby: -7, lean: 0 },
        { crouch: -0.8, hy: 0, f: -9, b: -9, ffy: -4.5, fby: -4.5, lean: 0 },
        { crouch: 3, hy: 0.5, f: -5, b: -5, ffy: -4, fby: -4, lean: 1 },
      ][i % 6];
      return {
        yaw, lean: k.lean, leanDir: LEAN_DIR[view], crouch: k.crouch, hy: k.hy,
        fx: -1, fy: k.f, fz: 7, bx: 3, by: k.b, bz: -7,
        ffx: -1.5, ffy: k.ffy, fbx: 2.5, fby: k.fby,
      };
    }
    case 'run': {
      // a sprint: long strides with both feet leaving the ground, elbows bent and pumping, body leaning in
      const diag = view === 'frontSide' || view === 'backSide';
      const stride = side ? 6 : diag ? 4 : 2.6;
      const lift = side ? 5.5 : diag ? 3.6 : 4.5;
      const liftN = Math.max(0, c) * lift, liftF = Math.max(0, -c) * lift;
      const swing = side ? 5.5 : 3.6, hand = (v: number) => -9 - Math.max(0, v) * 3;
      return {
        yaw, lean: side ? 6.5 : 9, leanDir: LEAN_DIR[view],
        ffx: -1 + stride * s, ffy: -4 - liftN,
        fbx: 2 - stride * s, fby: -4 - liftF,
        fx: -1 - swing * s, fy: hand(-s), fz: 6.5,
        bx: 3 + swing * s, by: hand(s), bz: -6.5,
        twist: -s * 2.8, hx: s * 0.6, hy: -0.5,
        // keep the legs apart in depth so they don't tangle when seen at an angle
        ...(diag ? { fzz: 3.4, bzz: -3.4 } : {}),
        crouch: Math.abs(s) * 1.4 + 0.4,
      };
    }
    case 'vibe': {
      // a little dance: bob on the beat, hands up and down in turn, a sway
      return {
        yaw, crouch: 1 + Math.abs(s) * 1.6, twist: s * 1.5, hx: s * 0.8,
        fx: 2 + c * 2, fy: -11 - Math.max(0, s) * 5,
        bx: 6 - c * 2, by: -11 - Math.max(0, -s) * 5,
        ffx: -2, fbx: 3,
      };
    }
    case 'sit': {
      // sitting on a log: pelvis down, knees up, hands on the knees, a slow breath
      return {
        yaw, crouch: 4 + Math.max(0, s) * 0.4, lean: 2,
        ffx: 4, fbx: 5, ffy: -4, fby: -4,
        fx: 4, fy: -5.5, bx: 6, by: -5.5,
      };
    }
    case 'sleep': {
      // dozing where they sit: head dropped, eyes shut, breathing
      return {
        yaw, crouch: 4 + Math.max(0, s) * 0.5, lean: 3.5, hy: 2.2 + s * 0.3, hx: 0.6, eyesClosed: true,
        ffx: 4, fbx: 5, ffy: -4, fby: -4,
        fx: 3, fy: -4.5, bx: 5, by: -4.5,
      };
    }
    case 'celebrate': {
      // arms thrown up, pumping
      const pump = i % 2 === 0 ? 0 : 3;
      return {
        yaw, crouch: pump * 0.4,
        fx: 1, fy: -19 + pump, bx: 7, by: -19 + pump,
        ffx: -2, fbx: 3,
      };
    }
    case 'idle':
    default: {
      // standing easy, breathing
      // hands in the pockets, elbows out
      return { yaw, fz: 6.5, bz: -6.5, fx: -1, fy: -5, bx: 3, by: -5, crouch: Math.max(0, s) * 0.6 };
    }
  }
}
