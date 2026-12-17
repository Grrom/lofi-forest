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

export const RUNJUMP_STEPS = 6;
export const RUNJUMP_VARIANTS = 3;
export const CELEBRATE_STEPS = 10;
export const CELEBRATE_VARIANTS = 2;

export const CLIPS: Record<PlayerAction, ActionClip> = {
  idle: { frames: 4, frameMs: 400 },
  walk: { frames: 8, frameMs: 90 },
  run: { frames: 8, frameMs: 80 },
  // the six steps of PLAYER_JUMP_MS: crouch, spring, rise, fall, reach, land (runjump packs 3 alternating 6-step bounds)
  jump: { frames: 6, frameMs: 87 },
  runjump: { frames: RUNJUMP_STEPS * RUNJUMP_VARIANTS, frameMs: 87 },
  vibe: { frames: 8, frameMs: 110 },
  sit: { frames: 8, frameMs: 360 },
  sleep: { frames: 8, frameMs: 450 },
  // two alternating 10-step (1000 ms) cheer leaps synced 1:1 with ProceduralAnimator's 1000 ms bounce arcs
  celebrate: { frames: CELEBRATE_STEPS * CELEBRATE_VARIANTS, frameMs: 100 },
  // 4-frame breaststroke cycle: arms pull forward then back, pace-scaled like walk/run
  swim: { frames: 4, frameMs: 300 },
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

/** Hand-tuned 8-frame run cycle for `backSide` (up-right; mirrored for up-left). */
const RUN_BACKSIDE_POSES: readonly Pose[] = [
  {
    yaw: -1.47,
    lean: 2.8,
    leanDir: 0.68,
    turn: 0.69,
    shoulderRoll: -0.12,
    clavicle: 0.32,
    ffx: 1.76,
    fzz: 4.94,
    ffy: -2.8,
    fbx: -1.74,
    bzz: -4.74,
    fby: -4.2,
    fx: -2.37,
    fy: -12.11,
    fz: 5.12,
    bx: 2.65,
    by: -13.46,
    bz: -3.69,
    elbows: [
      [-1.22, 0.35, -0.35],
      [-1.3, -0.55, -1.15],
    ],
    knees: [
      [6.45, -0.28, 3.42],
      [2.31, -5.5, 0.07],
    ],
    footYaw: 0.68,
    footPitch: [-0.21, 0.7],
    depthDim: false,
    hx: -0.38,
    hy: -0.15,
    crouch: 0.2,
  },
  {
    yaw: -1.47,
    lean: 2.8,
    leanDir: 0.68,
    turn: 0.62,
    shoulderRoll: -0.09,
    clavicle: 0.32,
    ffx: -0.46,
    fzz: 2.76,
    ffy: -2.5,
    fbx: -1.37,
    bzz: -4.38,
    fby: -4.4,
    fx: -2.95,
    fy: -11.75,
    fz: 4.81,
    bx: 3.69,
    by: -13.9,
    bz: -3.62,
    elbows: [
      [-1.2, 0.5, -0.25],
      [-1.32, -0.65, -1.25],
    ],
    knees: [
      [5.14, -3.57, 2.36],
      [2.53, -5.5, 0.25],
    ],
    footYaw: 0.68,
    footPitch: [0, 0.91],
    depthDim: false,
    hx: -0.28,
    hy: 0.05,
    crouch: 1,
  },
  {
    yaw: -1.47,
    lean: 2.8,
    leanDir: 0.68,
    turn: 0.45,
    shoulderRoll: 0,
    clavicle: 0.32,
    ffx: -3.05,
    fzz: 0.22,
    ffy: -3.4,
    fbx: 2.7,
    bzz: -0.38,
    fby: -4,
    fx: -2.13,
    fy: -12.19,
    fz: 5.21,
    bx: 2.44,
    by: -13.3,
    bz: -3.7,
    elbows: [
      [-1.0, -0.35, -0.45],
      [-1.28, -0.45, -1],
    ],
    knees: [
      [3.62, -5.5, 1.13],
      [4.92, -4.12, 2.18],
    ],
    footYaw: 0.68,
    footPitch: [0.14, 0.14],
    depthDim: false,
    hx: 0,
    hy: -0.2,
    crouch: 0,
  },
  {
    yaw: -1.47,
    lean: 2.8,
    leanDir: 0.68,
    turn: 0.28,
    shoulderRoll: 0.09,
    clavicle: 0.32,
    ffx: -4.4,
    fzz: -1.5,
    ffy: -4.8,
    fbx: 4.92,
    bzz: 1.8,
    fby: -3.2,
    fx: -0.21,
    fy: -12.67,
    fz: 5.94,
    bx: 1.44,
    by: -12.2,
    bz: -3.8,
    elbows: [
      [-0.75, -1.15, -0.45],
      [-1.24, 0.1, -0.65],
    ],
    knees: [
      [2.2, -5.5, -0.02],
      [6.23, -0.83, 3.24],
    ],
    footYaw: 0.68,
    footPitch: [0.21, -0.21],
    depthDim: false,
    hx: 0.28,
    hy: -0.2,
    crouch: -0.5,
  },
  {
    yaw: -1.47,
    lean: 2.8,
    leanDir: 0.68,
    turn: 0.22,
    shoulderRoll: 0.12,
    clavicle: 0.32,
    ffx: -4.7,
    fzz: -1.75,
    ffy: -4.5,
    fbx: 5.29,
    bzz: 2.16,
    fby: -2.6,
    fx: 0.76,
    fy: -13.06,
    fz: 6.3,
    bx: 0.59,
    by: -12.06,
    bz: -3.79,
    elbows: [
      [-1.05, -0.85, -0.85],
      [-1.22, 0.45, -0.35],
    ],
    knees: [
      [2.31, -5.5, 0.07],
      [6.45, -0.28, 3.42],
    ],
    footYaw: 0.68,
    footPitch: [0.7, -0.21],
    depthDim: false,
    hx: 0.38,
    hy: -0.15,
    crouch: 0.2,
  },
  {
    yaw: -1.47,
    lean: 2.8,
    leanDir: 0.68,
    turn: 0.28,
    shoulderRoll: 0.09,
    clavicle: 0.32,
    ffx: -4.9,
    fzz: -1.6,
    ffy: -4.4,
    fbx: 3.07,
    bzz: -0.02,
    fby: -2.4,
    fx: 1.6,
    fy: -13.2,
    fz: 6.61,
    bx: -0.45,
    by: -11.75,
    bz: -3.78,
    elbows: [
      [-1.32, -0.65, -1.25],
      [-1.2, 0.6, -0.25],
    ],
    knees: [
      [2.53, -5.5, 0.25],
      [5.14, -3.57, 2.36],
    ],
    footYaw: 0.68,
    footPitch: [0.91, 0],
    depthDim: false,
    hx: 0.28,
    hy: 0.05,
    crouch: 1,
  },
  {
    yaw: -1.47,
    lean: 2.8,
    leanDir: 0.68,
    turn: 0.45,
    shoulderRoll: 0,
    clavicle: 0.32,
    ffx: -0.83,
    fzz: 2.4,
    ffy: -4,
    fbx: 0.48,
    bzz: -2.56,
    fby: -3,
    fx: 0.52,
    fy: -12.99,
    fz: 6.21,
    bx: 0.8,
    by: -12.12,
    bz: -3.79,
    elbows: [
      [-1.28, -0.45, -1],
      [-1.24, 0.2, -0.55],
    ],
    knees: [
      [4.92, -4.12, 2.18],
      [3.62, -5.5, 1.13],
    ],
    footYaw: 0.68,
    footPitch: [0.14, 0.14],
    depthDim: false,
    hx: 0,
    hy: -0.2,
    crouch: 0,
  },
  {
    yaw: -1.47,
    lean: 2.8,
    leanDir: 0.68,
    turn: 0.62,
    shoulderRoll: -0.09,
    clavicle: 0.32,
    ffx: 1.39,
    fzz: 4.58,
    ffy: -3.4,
    fbx: -1.93,
    bzz: -4.93,
    fby: -3.5,
    fx: -1.41,
    fy: -12.31,
    fz: 5.48,
    bx: 2.5,
    by: -12.74,
    bz: -3.76,
    elbows: [
      [-1.24, 0.05, -0.65],
      [-1.28, -0.15, -0.9],
    ],
    knees: [
      [6.23, -0.83, 3.24],
      [2.2, -5.5, -0.02],
    ],
    footYaw: 0.68,
    footPitch: [-0.21, 0.21],
    depthDim: false,
    hx: -0.28,
    hy: -0.2,
    crouch: -0.5,
  },
];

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
      // An eight-step walk: contact, down (back heel lifting), passing (tallest), and reach on each side. Placing
      // ankles in post-yaw screen/depth space keeps both legs in clear lanes in every view—especially NE, N and NW—so
      // diagonal strides never collapse on one half of the loop and north strides step into 3/4 depth.
      const d = LEAN_DIR[view], cd = Math.cos(d), sd = Math.sin(d);
      const at = (ahead: number, out: number): [number, number] => [ahead * cd - out * sd, ahead * sd + out * cd];
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const toPose = (sx: number, wz: number): [number, number] => [sx * cy + wz * sy, wz * cy - sx * sy];
      const diag = view === 'frontSide';
      const endOn = view === 'front' || view === 'back';

      // [ahead (-1..1), vertical ankle lift (rig units), toe-down pitch (deg)] for the right leg; left is +4 frames
      const steps: readonly [number, number, number][] =
        view === 'back'
          ? [
              [0.95, 1.5, 0],
              [0.35, 0, 0],
              [-0.25, 0, 0],
              [-0.75, 0, 8],
              [-1.0, 0, 16],
              [-0.8, 4.9, 56],
              [-0.1, 3.6, 28],
              [0.6, 2.2, 0],
            ]
          : view === 'backSide'
            ? [
                [1.0, 0, -14],
                [0.4, 0, 0],
                [-0.15, 0, 0],
                [-0.6, 0, 8],
                [-1.0, 0, 14],
                [-0.75, 4.1, 44],
                [0.05, 3.0, 14],
                [0.65, 1.5, -12],
              ]
            : view === 'front'
              ? [
                  [1.0, 0, 0],
                  [0.4, 0, 0],
                  [-0.2, 0, 0],
                  [-0.7, 0, 6],
                  [-1.0, 2.5, 14],
                  [-0.45, 3.8, 20],
                  [0.55, 2.7, -42],
                  [0.95, 1.3, -36],
                ]
              : [
                  [1.0, 0, -16],
                  [0.45, 0, 0],
                  [-0.1, 0, 0],
                  [-0.6, 0, 8],
                  [-1.0, 0.3, 16],
                  [-0.55, 2.9, 20],
                  [0.15, 3.0, 6],
                  [0.7, 1.6, -12],
                ];

      const R = steps[i % 8], L = steps[(i + 4) % 8];
      let sxR: number, wzR: number, sxL: number, wzL: number;
      let upR = R[1], upL = L[1];
      if (view === 'back') {
        const sway = [0, -0.25, -0.3, -0.1, 0, 0.25, 0.3, 0.1][i % 8];
        sxR = 2.15 + sway; wzR = -R[0] * 3.4;
        sxL = -2.15 + sway; wzL = -L[0] * 3.4;
      } else if (view === 'backSide') {
        // anchor each ankle to its own hip (+1.35 near, -1.15 far) so both forward strides extend sleekly and both
        // back kicks clear behind the stance leg
        sxR = 1.35 + R[0] * 3.1; wzR = 1.8 - R[0] * 2.8;
        sxL = -1.15 + L[0] * 3.1; wzL = -1.8 - L[0] * 2.8;
        // the far (NW) lane sits deeper into the 3/4 ground plane when planting or reaching forward-right
        if (L[0] > 0.3) upL += 1.3 * L[0];
      } else if (view === 'front') {
        // Foreshorten width with depth: a foot stepping south (+R[0]) is wider and flat; one trailing north (-R[0])
        // tucks slightly inward and higher up behind the hip.
        const sway = [0, 0.25, 0.3, 0.1, 0, -0.25, -0.3, -0.1][i % 8];
        sxR = -(2.55 + R[0] * 0.25) + sway; wzR = R[0] * 3.5;
        sxL = (2.55 + L[0] * 0.25) + sway; wzL = L[0] * 3.5;
      } else if (view === 'frontSide') {
        sxR = -1.2 + R[0] * 3.1; wzR = 2.0 + R[0] * 2.2;
        sxL = 1.2 + L[0] * 3.1; wzL = -2.0 + L[0] * 2.2;
        if (L[0] < -0.3) upL += -0.9 * L[0];
      } else {
        sxR = 0.3 + R[0] * 4.0; wzR = 2.2;
        sxL = 0.3 + L[0] * 4.0; wzL = -2.2;
      }
      const [ffx, fzz] = toPose(sxR, wzR);
      const [fbx, bzz] = toPose(sxL, wzL);

      // Shoulders lead the stride (shPhase) with axial twist, lateral roll and clavicle glide, while the hands lag
      // ~35° behind (handPhase) inside true arm reach (< 8.58 units from the shoulder) so IK never locks straight.
      const shPhase = [-0.95, -0.75, -0.1, 0.65, 0.95, 0.75, 0.1, -0.65][i % 8];
      const handPhase = [-0.65, -1.0, -0.65, 0.15, 0.65, 1.0, 0.65, -0.15][i % 8];
      const bounce = [0.4, 0.8, 0.0, -0.3][i % 4];
      const walkLean = view === 'backSide' ? 1.2 : 1.3;
      const shY = 18.0 - bounce;
      const fwdSpan = side ? 5.1 : diag ? 4.5 : 3.9;
      const backSpan = side ? 4.7 : diag ? 3.8 : 3.7;
      const reachAlong = (u: number) => 0.25 + (u >= 0 ? u * fwdSpan : u * backSpan);
      let fx: number, fz: number, bx: number, bz: number, fy: number, by: number;
      if (view === 'backSide') {
        // Center both hands around the leaned upper torso (cx) with depth-bent elbows so the near arm (+x in NE, -x in
        // NW) and far arm (-x in NE, +x in NW) show equal ~3 px silhouettes and matching forearm skin area across the loop.
        const cx = walkLean * 0.48;
        const uN = handPhase, uF = -handPhase;
        [fx, fz] = toPose(cx + 4.35 + uN * 0.25, 1.8 - uN * 1.85);
        [bx, bz] = toPose(cx - 4.95 + uF * 0.45, -2.0 - uF * 2.1);
        fy = -(shY - (6.7 - Math.max(0, uN) * 1.55 - Math.max(0, -uN) * 1.05));
        by = -(shY - (7.15 - Math.max(0, uF) * 2.9 - Math.max(0, -uF) * 1.45));
      } else {
        const outN =
          view === 'front'
            ? 5.0 - (Math.max(0, handPhase) * 0.85 + Math.max(0, -handPhase) * 1.35)
            : (endOn ? 5.0 : diag ? 5.1 : 4.8) - (Math.max(0, handPhase) * 0.6 + Math.max(0, -handPhase) * 0.35);
        const outF =
          view === 'front'
            ? 5.0 - (Math.max(0, -handPhase) * 0.85 + Math.max(0, handPhase) * 1.35)
            : (endOn ? 5.0 : diag ? 5.1 : 4.8) - (Math.max(0, -handPhase) * 0.6 + Math.max(0, handPhase) * 0.35);
        [fx, fz] = at(reachAlong(handPhase), outN);
        [bx, bz] = at(reachAlong(-handPhase), -outF);
        const handY = (u: number) => -(shY - (7.3 - Math.max(0, u) * 2.1 - Math.max(0, -u) * 1.3));
        fy = handY(handPhase);
        by = handY(-handPhase);
      }
      const elbow = (sSign: 1 | -1, u = 0): [number, number, number] => {
        if (view === 'backSide') {
          if (sSign === -1) {
            const [ex, ez] = toPose(-0.55 + u * 0.25, 1.35 - u * 0.15);
            return [ex, -0.9 - u * 0.85, ez];
          }
          const [ex, ez] = toPose(-0.15, 1.4);
          return [ex, -1.0, ez];
        }
        const [ex, ez] = at(-1.2, sSign * (diag ? 0.6 : 0.38));
        return [ex, -0.9, ez];
      };
      // knees point along the heading (tucked slightly into depth on backSide so the near knee never bulges sideways)
      const knee = (ahead: number, sideBias = 0): [number, number, number] => {
        const [kx, kz] = at(8, sideBias);
        return [kx, 0.5 + ahead * 0.6, kz];
      };
      const kneeBias = view === 'backSide' ? -1.4 : 0;
      const baseTurn = view === 'side' || view === 'frontSide' ? 24 * DEG : view === 'backSide' ? 28 * DEG : d;
      const turnAmp = view === 'backSide' ? 5 * DEG : 14 * DEG;
      return {
        yaw,
        lean: walkLean,
        leanDir: d,
        turn: baseTurn - shPhase * turnAmp,
        shoulderRoll: shPhase * (view === 'backSide' ? 3.8 : 6) * DEG,
        clavicle: view === 'backSide' ? 0.08 : 0.3,
        ffx, fzz, ffy: -4 - upR,
        fbx, bzz, fby: -4 - upL,
        fx, fy, fz,
        bx, by, bz,
        elbows: [elbow(1), elbow(-1, -handPhase)],
        knees: [knee(R[0], kneeBias), knee(L[0], kneeBias)],
        footYaw: view === 'side' ? 20 * DEG : d,
        ...(view === 'front' ? { footSplay: 18 * DEG } : {}),
        footPitch: [R[2] * DEG, L[2] * DEG],
        depthDim: endOn,
        hx: shPhase * 0.35,
        hy: Math.max(0, bounce) * 0.25 - 0.1,
        crouch: bounce,
      };
    }
    case 'runjump': {
      // Three alternating 6-step running bounds (0..5 right-leg lead, 6..11 left-leg lead, 12..17 buoyant double-arm
      // leap) so back-to-back jumps swap lead sides and silhouette, evolving spine lean, shoulders, arms and legs on
      // every beat from coil → launch → soaring apex → mid-air reach → swing-through → cushioned stride landing.
      const d = LEAN_DIR[view], cd = Math.cos(d), sd = Math.sin(d);
      const at = (ahead: number, out: number): [number, number] => [ahead * cd - out * sd, ahead * sd + out * cd];
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const toPose = (sx: number, wz: number): [number, number] => [sx * cy + wz * sy, wz * cy - sx * sy];
      const diag = view === 'frontSide';
      const endOn = view === 'front' || view === 'back';

      const idx = ((i % CLIPS.runjump.frames) + CLIPS.runjump.frames) % CLIPS.runjump.frames;
      const variant = Math.floor(idx / RUNJUMP_STEPS);
      const step = idx % RUNJUMP_STEPS;

      // Single-lead bound beats (defined for right-leg lead; variant 1 mirrors right <-> left)
      const bound = [
        { crouch: 1.8, lean: 4.4, hy: 0.25, sh: 0.45, fA: 0.25, fU: 1.3, fP: -6, bA: -0.25, bU: 0, bP: 8, fArm: -0.5, fLift: 1.0, bArm: -0.35, bLift: 1.2, spread: 0 },
        { crouch: -0.5, lean: 2.2, hy: -0.4, sh: -0.85, fA: 0.8, fU: 3.9, fP: 10, bA: -0.95, bU: 1.7, bP: 34, fArm: -0.85, fLift: 2.0, bArm: 0.9, bLift: 4.6, spread: 0.2 },
        { crouch: -1.1, lean: 1.2, hy: -0.45, sh: -1.0, fA: 1.0, fU: 3.5, fP: -8, bA: -1.05, bU: 3.1, bP: 44, fArm: -0.95, fLift: 2.5, bArm: 1.0, bLift: 5.3, spread: 0.4 },
        { crouch: -0.7, lean: 2.5, hy: -0.1, sh: -0.55, fA: 1.05, fU: 2.0, fP: -20, bA: -0.7, bU: 3.7, bP: 42, fArm: -0.35, fLift: 1.5, bArm: 0.65, bLift: 3.8, spread: 0.3 },
        { crouch: 0.3, lean: 3.6, hy: 0.15, sh: 0.2, fA: 0.8, fU: 0.4, fP: -14, bA: -0.15, bU: 2.8, bP: 18, fArm: 0.35, fLift: 1.8, bArm: 0.05, bLift: 1.6, spread: 0.1 },
        { crouch: 1.6, lean: 3.4, hy: 0.25, sh: 0.75, fA: 0.25, fU: 0, fP: 0, bA: 0.45, bU: 1.8, bP: -6, fArm: 0.75, fLift: 2.6, bArm: -0.65, bLift: 1.3, spread: 0 },
      ][step];

      // Variant 2: buoyant open-chest leap with both arms sweeping high & wide past the shoulders at the apex
      const openLeap = [
        { crouch: 1.9, lean: 4.2, hy: 0.3, sh: -0.3, fA: -0.2, fU: 0, fP: 8, bA: 0.3, bU: 1.4, bP: -6, fArm: -0.65, fLift: 1.0, bArm: -0.6, bLift: 1.0, spread: 0 },
        { crouch: -0.6, lean: 1.4, hy: -0.45, sh: 0.35, fA: -0.8, fU: 2.0, fP: 32, bA: 0.85, bU: 3.8, bP: 8, fArm: 0.55, fLift: 7.4, bArm: 0.65, bLift: 7.6, spread: 1.2 },
        { crouch: -1.2, lean: 0.5, hy: -0.55, sh: 0.2, fA: -0.9, fU: 3.0, fP: 42, bA: 0.95, bU: 3.6, bP: -8, fArm: 0.45, fLift: 8.8, bArm: 0.55, bLift: 9.0, spread: 1.7 },
        { crouch: -0.8, lean: 1.8, hy: -0.2, sh: -0.2, fA: -0.5, fU: 3.6, fP: 38, bA: 1.0, bU: 2.0, bP: -20, fArm: 0.25, fLift: 6.4, bArm: 0.35, bLift: 6.6, spread: 1.3 },
        { crouch: 0.3, lean: 3.4, hy: 0.15, sh: -0.45, fA: 0.25, fU: 2.6, fP: 12, bA: 0.75, bU: 0.4, bP: -14, fArm: -0.25, fLift: 2.4, bArm: 0.15, bLift: 2.6, spread: 0.4 },
        { crouch: 1.6, lean: 3.4, hy: 0.25, sh: -0.75, fA: 0.5, fU: 1.7, fP: -6, bA: 0.2, bU: 0, bP: 0, fArm: -0.7, fLift: 1.3, bArm: 0.7, bLift: 2.5, spread: 0 },
      ][step];

      const raw = variant === 2 ? openLeap : bound;
      const swap = variant === 1;
      const rA = swap ? raw.bA : raw.fA, rU = swap ? raw.bU : raw.fU, rP = swap ? raw.bP : raw.fP;
      const lA = swap ? raw.fA : raw.bA, lU = swap ? raw.fU : raw.bU, lP = swap ? raw.fP : raw.bP;
      const rArm = swap ? raw.bArm : raw.fArm, rLift = swap ? raw.bLift : raw.fLift;
      const lArm = swap ? raw.fArm : raw.bArm, lLift = swap ? raw.fLift : raw.bLift;
      const sh = swap ? -raw.sh : raw.sh;

      let sxR: number, wzR: number, sxL: number, wzL: number;
      if (view === 'back') {
        sxR = 2.2 - sh * 0.25; wzR = -rA * 4.3;
        sxL = -2.2 - sh * 0.25; wzL = -lA * 4.3;
      } else if (view === 'backSide') {
        sxR = 1.35 + rA * 4.0; wzR = 1.9 - rA * 3.3;
        sxL = -1.15 + lA * 4.0; wzL = -1.9 - lA * 3.3;
      } else if (view === 'front') {
        sxR = -2.5 + sh * 0.25; wzR = rA * 4.0;
        sxL = 2.5 + sh * 0.25; wzL = lA * 4.0;
      } else if (view === 'frontSide') {
        sxR = -1.0 + rA * 4.0; wzR = 2.0 + rA * 2.9;
        sxL = 1.0 + lA * 4.0; wzL = -2.0 + lA * 2.9;
      } else {
        sxR = 0.4 + rA * 5.2; wzR = 2.2;
        sxL = 0.4 + lA * 5.2; wzL = -2.2;
      }
      const [ffx, fzz] = toPose(sxR, wzR);
      const [fbx, bzz] = toPose(sxL, wzL);

      const jumpLean = view === 'backSide' ? raw.lean * 0.78 : raw.lean;
      const shY = 17.8 - raw.crouch;
      const span = side ? 4.9 : diag ? 4.3 : 3.7;
      let fx: number, fz: number, bx: number, bz: number;
      if (view === 'backSide') {
        const cx = jumpLean * 0.48;
        [fx, fz] = toPose(cx + 4.3 + raw.spread * 0.55 + rArm * 0.3, 1.8 - rArm * 1.9);
        [bx, bz] = toPose(cx - 5.0 - raw.spread * 0.55 + lArm * 0.2, -2.1 - lArm * 1.85);
      } else {
        const armOut = (endOn ? 5.0 : diag ? 5.2 : 4.8) + raw.spread;
        [fx, fz] = at(0.4 + rArm * span, armOut);
        [bx, bz] = at(0.4 + lArm * span, -armOut);
      }
      const elbow = (sSign: 1 | -1, lift: number): [number, number, number] => {
        if (view === 'backSide') {
          const [ex, ez] = toPose(-0.15, 1.4);
          return [ex, -0.95 + (lift > 4 ? 0.25 : 0), ez];
        }
        const [ex, ez] = at(-1.2 + (lift > 4 ? 0.4 : 0), sSign * ((diag ? 0.65 : 0.45) + (lift > 4 ? 0.25 : 0)));
        return [ex, -0.85 + (lift > 4 ? 0.25 : 0), ez];
      };
      const kneeBias = view === 'backSide' ? -1.4 : 0;
      const knee = (ahead: number): [number, number, number] => {
        const [kx, kz] = at(4.5 + ahead * 2.8, kneeBias);
        return [kx, -5.0 + Math.max(0, ahead) * 5.5, kz];
      };
      const baseTurn = view === 'side' || view === 'frontSide' ? 24 * DEG : view === 'backSide' ? 28 * DEG : d;
      const turnAmp = view === 'backSide' ? 6 * DEG : 19 * DEG;
      return {
        yaw,
        lean: jumpLean,
        leanDir: d,
        turn: baseTurn - sh * turnAmp,
        shoulderRoll: sh * (view === 'backSide' ? 4 : 7.5) * DEG,
        clavicle: view === 'backSide' ? 0.1 : 0.36,
        crouch: raw.crouch,
        hy: raw.hy,
        hx: sh * 0.4,
        ffx, fzz, ffy: -4 - rU,
        fbx, bzz, fby: -4 - lU,
        fx, fy: -(shY - (7.2 - rLift)), fz,
        bx, by: -(shY - (7.2 - lLift)), bz,
        elbows: [elbow(1, rLift), elbow(-1, lLift)],
        knees: [knee(rA), knee(lA)],
        footYaw: view === 'side' ? 18 * DEG : d,
        ...(view === 'front' ? { footSplay: 16 * DEG } : {}),
        footPitch: [rP * DEG, lP * DEG],
        depthDim: endOn,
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
      if (view === 'backSide') return RUN_BACKSIDE_POSES[i % 8];
      // An eight-step run on the same skeleton and proportions as walk: strike, cushion, drive, and extended push-off
      // on each side, with high back heel-kicks, bent pumping elbows that never fold forward, and depth-shaded legs.
      const d = LEAN_DIR[view], cd = Math.cos(d), sd = Math.sin(d);
      const at = (ahead: number, out: number): [number, number] => [ahead * cd - out * sd, ahead * sd + out * cd];
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const toPose = (sx: number, wz: number): [number, number] => [sx * cy + wz * sy, wz * cy - sx * sy];
      const diag = view === 'frontSide';
      const endOn = view === 'front' || view === 'back';

      // [ahead (-1..1), vertical ankle lift (rig units), toe-down pitch (deg)] for the right leg; left is +4 frames
      // 4 beats per step: (0/4) strike + rear lift-off, (1/5) cushion + high heel-kick behind, (2/6) passing drive,
      // (3/7) full rear push-off + airborne forward reach.
      const steps: readonly [number, number, number][] =
        view === 'back'
          ? [
              [0.95, 0, 0],
              [0.35, 0, 0],
              [-0.35, 0, 8],
              [-1.0, 0, 12],
              [-0.95, 4.0, 48],
              [-0.8, 5.5, 64],
              [0.2, 3.5, 16],
              [0.85, 2.3, -4],
            ]
          : view === 'front'
              ? [
                  [0.95, 0, -10],
                  [0.35, 0, 0],
                  [-0.35, 0, 8],
                  [-1.0, 0, 12],
                  [-0.9, 3.6, 30],
                  [-0.65, 4.6, 38],
                  [0.3, 3.5, 4],
                  [0.85, 2.0, -12],
                ]
              : [
                  [1.0, 0, -14],
                  [0.35, 0, 0],
                  [-0.35, 0, 8],
                  [-1.0, 0, 12],
                  [-0.95, 3.5, 36],
                  [-0.85, 4.6, 46],
                  [0.3, 3.3, 4],
                  [0.9, 2.0, -14],
                ];

      const R = steps[i % 8], L = steps[(i + 4) % 8];
      let sxR: number, wzR: number, sxL: number, wzL: number;
      let upR = R[1], upL = L[1];
      if (view === 'back') {
        const sway = [-0.2, -0.35, -0.2, 0, 0.2, 0.35, 0.2, 0][i % 8];
        sxR = 2.15 + sway; wzR = -R[0] * 4.3;
        sxL = -2.15 + sway; wzL = -L[0] * 4.3;
      } else if (view === 'front') {
        const sway = [0.2, 0.35, 0.2, 0, -0.2, -0.35, -0.2, 0][i % 8];
        sxR = -2.6 + sway; wzR = R[0] * 3.9;
        sxL = 2.6 + sway; wzL = L[0] * 3.9;
      } else if (view === 'frontSide') {
        sxR = -0.9 + R[0] * 4.1; wzR = 2.0 + R[0] * 2.9;
        sxL = 0.9 + L[0] * 4.1; wzL = -2.0 + L[0] * 2.9;
        if (L[0] < -0.4 && upR === 0) upL += -0.9 * L[0];
      } else {
        sxR = 0.4 + R[0] * 5.2; wzR = 2.2;
        sxL = 0.4 + L[0] * 5.2; wzL = -2.2;
      }
      const [ffx, fzz] = toPose(sxR, wzR);
      const [fbx, bzz] = toPose(sxL, wzL);

      // Shoulders drive aggressively (shPhase) with twist, roll and clavicle surge, while the pumping forearms whip
      // ~35° behind (handPhase) within physical reach (< 8.58 units from the shoulder) for a true 90° runner's bend.
      const shPhase = [-0.95, -0.7, 0.0, 0.7, 0.95, 0.7, 0.0, -0.7][i % 8];
      const handPhase = [-0.65, -1.0, -0.55, 0.25, 0.65, 1.0, 0.55, -0.25][i % 8];
      const bounce = [0.2, 1.0, 0.0, -0.5][i % 4];
      const runLean = 3.2;
      const shY = 17.5 - bounce;
      const fwdSpan = side ? 5.0 : diag ? 4.5 : 3.9;
      const backSpan = side ? 5.1 : diag ? 4.0 : 4.0;
      const reachAlong = (u: number) => 0.4 + (u >= 0 ? u * fwdSpan : u * backSpan);
      const outBase = endOn ? 4.9 : diag ? 5.0 : 4.7;
      const outN =
        view === 'front'
          ? 4.9 - (Math.max(0, handPhase) * 1.0 + Math.max(0, -handPhase) * 1.3)
          : outBase - (Math.max(0, handPhase) * 0.75 + Math.max(0, -handPhase) * 0.35);
      const outF =
        view === 'front'
          ? 4.9 - (Math.max(0, -handPhase) * 1.0 + Math.max(0, handPhase) * 1.3)
          : outBase - (Math.max(0, -handPhase) * 0.75 + Math.max(0, handPhase) * 0.35);
      const [fx, fz] = at(reachAlong(handPhase), outN);
      const [bx, bz] = at(reachAlong(-handPhase), -outF);
      const handY = (u: number) => -(shY - (6.5 - Math.max(0, u) * 2.9 - Math.max(0, -u) * 1.4));
      const fy = handY(handPhase);
      const by = handY(-handPhase);
      const elbow = (sSign: 1 | -1): [number, number, number] => {
        const [ex, ez] = at(-1.4, sSign * (diag ? 0.55 : 0.35));
        return [ex, -0.85, ez];
      };
      // On a back heel-kick (ahead < 0) the knee points down under the hip so the shin sweeps up behind, not forward
      const knee = (ahead: number): [number, number, number] => {
        const [kx, kz] = at(4.5 + ahead * 2.8, 0);
        return [kx, -5.5 + Math.max(0, ahead) * 5.5, kz];
      };
      const baseTurn = view === 'side' || view === 'frontSide' ? 24 * DEG : d;
      const turnAmp = 18 * DEG;
      return {
        yaw,
        lean: runLean,
        leanDir: d,
        turn: baseTurn - shPhase * turnAmp,
        shoulderRoll: shPhase * 7.5 * DEG,
        clavicle: 0.36,
        ffx, fzz, ffy: -4 - upR,
        fbx, bzz, fby: -4 - upL,
        fx, fy, fz,
        bx, by, bz,
        elbows: [elbow(1), elbow(-1)],
        knees: [knee(R[0]), knee(L[0])],
        footYaw: view === 'side' ? 18 * DEG : d,
        footPitch: [R[2] * DEG, L[2] * DEG],
        depthDim: endOn,
        hx: shPhase * 0.4,
        hy: Math.max(0, bounce) * 0.25 - 0.2,
        crouch: bounce,
      };
    }
    case 'vibe': {
      // Two-beat lofi groove (frames 0..3 sway right, 4..7 sway left): double-time knee bounce + head nod on the
      // downbeats (i = 1, 5), alternating toe/heel tap on the unweighted foot while the stance foot stays grounded,
      // and phase-lagged bent forearms grooving with ribcage twist and shoulder roll across every view.
      const d = LEAN_DIR[view], cd = Math.cos(d), sd = Math.sin(d);
      const at = (ahead: number, out: number): [number, number] => [ahead * cd - out * sd, ahead * sd + out * cd];
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const toPose = (sx: number, wz: number): [number, number] => [sx * cy + wz * sy, wz * cy - sx * sy];
      const diag = view === 'frontSide';
      const endOn = view === 'front' || view === 'back';

      const k = [
        { sway: 0.45, crouch: 0.9, nod: 0.12, sh: 0.45, rArm: 0.3, rLift: 2.8, lArm: -0.25, lLift: 0.4, rUp: 0, rP: 0, lUp: 0.6, lP: -12 },
        { sway: 1.0, crouch: 2.2, nod: 0.52, sh: 0.95, rArm: 0.7, rLift: 5.2, lArm: -0.5, lLift: 0.8, rUp: 0, rP: 0, lUp: 1.6, lP: -22 },
        { sway: 0.7, crouch: 1.2, nod: 0.15, sh: 0.65, rArm: 0.5, rLift: 3.9, lArm: -0.25, lLift: 1.4, rUp: 0, rP: 0, lUp: 0.8, lP: -14 },
        { sway: 0.12, crouch: 0.25, nod: -0.25, sh: 0.08, rArm: 0.1, rLift: 1.6, lArm: 0.1, lLift: 1.6, rUp: 0, rP: 0, lUp: 0, lP: 0 },
        { sway: -0.45, crouch: 0.9, nod: 0.12, sh: -0.45, rArm: -0.25, rLift: 0.4, lArm: 0.3, lLift: 2.8, rUp: 0.6, rP: -12, lUp: 0, lP: 0 },
        { sway: -1.0, crouch: 2.2, nod: 0.52, sh: -0.95, rArm: -0.5, rLift: 0.8, lArm: 0.7, lLift: 5.2, rUp: 1.6, rP: -22, lUp: 0, lP: 0 },
        { sway: -0.7, crouch: 1.2, nod: 0.15, sh: -0.65, rArm: -0.25, rLift: 1.4, lArm: 0.5, lLift: 3.9, rUp: 0.8, rP: -14, lUp: 0, lP: 0 },
        { sway: -0.12, crouch: 0.25, nod: -0.25, sh: -0.08, rArm: 0.1, rLift: 1.6, lArm: 0.1, lLift: 1.6, rUp: 0, rP: 0, lUp: 0, lP: 0 },
      ][i % 8]!;

      let sxR: number, wzR: number, sxL: number, wzL: number;
      if (view === 'back') {
        sxR = 2.3 + k.sway * 0.7; wzR = -k.rUp * 0.5;
        sxL = -2.3 + k.sway * 0.7; wzL = -k.lUp * 0.5;
      } else if (view === 'backSide') {
        sxR = 1.45 + k.sway * 0.55 + k.rUp * 0.5; wzR = 1.85 - k.rUp * 0.5;
        sxL = -1.25 + k.sway * 0.55 + k.lUp * 0.5; wzL = -1.85 - k.lUp * 0.5;
      } else if (view === 'front') {
        sxR = -2.5 - k.sway * 0.7; wzR = k.rUp * 0.6;
        sxL = 2.5 - k.sway * 0.7; wzL = k.lUp * 0.6;
      } else if (view === 'frontSide') {
        sxR = -1.15 - k.sway * 0.45 + k.rUp * 0.6; wzR = 2.0 + k.rUp * 0.5;
        sxL = 1.25 - k.sway * 0.45 + k.lUp * 0.6; wzL = -2.0 + k.lUp * 0.5;
      } else {
        sxR = -0.35 + k.rUp * 1.05; wzR = 2.2 + k.sway * 0.4;
        sxL = 0.75 + k.lUp * 1.05; wzL = -2.2 + k.sway * 0.4;
      }
      const [ffx, fzz] = toPose(sxR, wzR);
      const [fbx, bzz] = toPose(sxL, wzL);

      const vibeLean = 0.5 + (k.crouch - 0.25) * 0.35;
      const shY = 18.0 - k.crouch;
      const span = side ? 3.5 : diag ? 3.1 : 2.6;
      let fx: number, fz: number, bx: number, bz: number;
      if (view === 'backSide') {
        const cx = vibeLean * 0.48 + k.sway * 0.45;
        [fx, fz] = toPose(cx + 5.1 + Math.max(0, k.rLift - 1.5) * 0.32 + k.rArm * 0.45, 1.8 - k.rArm * 1.4);
        [bx, bz] = toPose(cx - 5.5 - Math.max(0, k.lLift - 1.5) * 0.32 - k.lArm * 0.35, -2.0 - k.lArm * 1.4);
      } else {
        const outBase = endOn ? 5.8 : diag ? 5.7 : 5.2;
        const outR = outBase + Math.max(0, k.rLift - 1.5) * 0.32 + k.sway * 0.45;
        const outL = -outBase - Math.max(0, k.lLift - 1.5) * 0.32 + k.sway * 0.45;
        [fx, fz] = at(1.0 + k.rArm * span, outR);
        [bx, bz] = at(1.0 + k.lArm * span, outL);
      }
      const elbow = (sSign: 1 | -1, lift: number): [number, number, number] => {
        if (view === 'backSide') {
          const [ex, ez] = toPose(-0.2 + sSign * (lift * 0.06), 1.35);
          return [ex, -0.95 + lift * 0.05, ez];
        }
        const [ex, ez] = at(-1.0, sSign * ((diag ? 0.75 : 0.55) + lift * 0.08));
        return [ex, -0.9 + lift * 0.05, ez];
      };
      const kneeBias = view === 'backSide' ? -1.2 : 0;
      const knee = (up: number): [number, number, number] => {
        const [kx, kz] = at(6.5 + up * 0.8, kneeBias);
        return [kx, 0.4 + up * 0.5, kz];
      };
      const baseTurn = view === 'side' || view === 'frontSide' ? 24 * DEG : view === 'backSide' ? 28 * DEG : d;
      const turnAmp = view === 'backSide' ? 7 * DEG : 15 * DEG;
      return {
        yaw,
        lean: vibeLean,
        leanDir: d,
        crouch: k.crouch,
        turn: baseTurn - k.sh * turnAmp,
        shoulderRoll: -k.sh * (view === 'backSide' ? 5.5 : 8.5) * DEG,
        clavicle: view === 'backSide' ? 0.16 : 0.3,
        hx: k.sway * 0.78,
        hy: k.nod,
        ffx, fzz, ffy: -4 - k.rUp,
        fbx, bzz, fby: -4 - k.lUp,
        fx, fy: -(shY - (6.6 - k.rLift)), fz,
        bx, by: -(shY - (6.6 - k.lLift)), bz,
        elbows: [elbow(1, k.rLift), elbow(-1, k.lLift)],
        knees: [knee(k.rUp), knee(k.lUp)],
        footYaw: view === 'side' ? 16 * DEG : d,
        ...(view === 'front' ? { footSplay: 14 * DEG } : {}),
        footPitch: [k.rP * DEG, k.lP * DEG],
        depthDim: endOn,
      };
    }
    case 'sit': {
      // Cozy 8-step seated idle: spine and legs oriented along the character's true view heading, hands resting on the
      // knees/thighs, soft breathing through the chest, a calm head glance, and a gentle relaxed toe rock.
      const d = LEAN_DIR[view], cd = Math.cos(d), sd = Math.sin(d);
      const at = (ahead: number, out: number): [number, number] => [ahead * cd - out * sd, ahead * sd + out * cd];
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const toPose = (sx: number, wz: number): [number, number] => [sx * cy + wz * sy, wz * cy - sx * sy];
      const diag = view === 'frontSide';
      const endOn = view === 'front' || view === 'back';

      const k = [
        { breath: 0.0, hx: 0.0, hy: 0.1, rP: 4, lP: 4, sh: 0.0 },
        { breath: 0.55, hx: 0.16, hy: 0.04, rP: 8, lP: 4, sh: 0.12 },
        { breath: 1.0, hx: 0.32, hy: -0.04, rP: 13, lP: 3, sh: 0.2 },
        { breath: 0.65, hx: 0.22, hy: 0.02, rP: 9, lP: 4, sh: 0.1 },
        { breath: 0.1, hx: 0.0, hy: 0.12, rP: 4, lP: 5, sh: 0.0 },
        { breath: 0.5, hx: -0.18, hy: 0.06, rP: 4, lP: 9, sh: -0.12 },
        { breath: 0.9, hx: -0.28, hy: 0.0, rP: 3, lP: 12, sh: -0.18 },
        { breath: 0.45, hx: -0.14, hy: 0.08, rP: 4, lP: 7, sh: -0.08 },
      ][i % 8]!;

      const crouch = 4.6 - k.breath * 0.38;
      const sitLean = 1.7 - k.breath * 0.22;
      let ffx: number, fzz: number, fbx: number, bzz: number;
      if (view === 'back') {
        [ffx, fzz] = toPose(2.3, -3.5);
        [fbx, bzz] = toPose(-2.3, -3.5);
      } else if (view === 'backSide') {
        [ffx, fzz] = toPose(3.6, -0.7);
        [fbx, bzz] = toPose(1.3, -3.8);
      } else if (view === 'front') {
        [ffx, fzz] = toPose(-2.4, 3.8);
        [fbx, bzz] = toPose(2.4, 3.8);
      } else if (view === 'frontSide') {
        [ffx, fzz] = toPose(1.6, 3.9);
        [fbx, bzz] = toPose(3.9, 0.9);
      } else {
        [ffx, fzz] = toPose(4.2, 2.1);
        [fbx, bzz] = toPose(4.5, -2.1);
      }

      const shY = 18.0 - crouch;
      let fx: number, fz: number, bx: number, bz: number;
      if (view === 'backSide') {
        const cx = sitLean * 0.48;
        [fx, fz] = toPose(cx + 3.9, 1.0);
        [bx, bz] = toPose(cx - 3.6, -2.6);
      } else {
        const handOut = endOn ? 3.8 : diag ? 3.9 : 3.6;
        [fx, fz] = at(2.8, handOut);
        [bx, bz] = at(2.8, -handOut);
      }
      const elbow = (sSign: 1 | -1): [number, number, number] => {
        if (view === 'backSide') {
          const [ex, ez] = toPose(-0.25, 1.35);
          return [ex, -0.8, ez];
        }
        const [ex, ez] = at(-1.0, sSign * 0.65);
        return [ex, -0.8, ez];
      };
      const knee = (sSign: 1 | -1): [number, number, number] => {
        const [kx, kz] = at(6.5, sSign * (endOn ? 0.45 : 0.3));
        return [kx, 1.8, kz];
      };
      const baseTurn = view === 'side' || view === 'frontSide' ? 24 * DEG : view === 'backSide' ? 28 * DEG : d;
      return {
        yaw,
        lean: sitLean,
        leanDir: d,
        crouch,
        turn: baseTurn - k.sh * 6 * DEG,
        shoulderRoll: -k.sh * 3 * DEG,
        hx: k.hx,
        hy: k.hy,
        ffx, fzz, ffy: -4,
        fbx, bzz, fby: -4,
        fx, fy: -(shY - 6.7), fz,
        bx, by: -(shY - 6.7), bz,
        elbows: [elbow(1), elbow(-1)],
        knees: [knee(1), knee(-1)],
        footYaw: view === 'side' ? 14 * DEG : d,
        footSplay: 14 * DEG,
        footPitch: [k.rP * DEG, k.lP * DEG],
        depthDim: endOn,
      };
    }
    case 'sleep': {
      // Cozy 8-step seated nap: curled gently forward along the view heading with eyes shut, hands tucked warmly in the
      // lap, and a slow asymmetric breath (inhale 0..3 lifts the chest slightly; sleepy exhale 4..7 nods the head deeper).
      const d = LEAN_DIR[view], cd = Math.cos(d), sd = Math.sin(d);
      const at = (ahead: number, out: number): [number, number] => [ahead * cd - out * sd, ahead * sd + out * cd];
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const toPose = (sx: number, wz: number): [number, number] => [sx * cy + wz * sy, wz * cy - sx * sy];
      const diag = view === 'frontSide';
      const endOn = view === 'front' || view === 'back';

      // exhale: 0 = top of inhale, 1 = deepest sleepy exhale nod
      const exhale = [0.65, 0.3, 0.05, 0.0, 0.25, 0.6, 0.9, 1.0][i % 8]!;
      const crouch = 4.55 + exhale * 0.55;
      const napLean = 2.85 + exhale * 0.55;

      let ffx: number, fzz: number, fbx: number, bzz: number;
      if (view === 'back') {
        [ffx, fzz] = toPose(2.15, -3.1);
        [fbx, bzz] = toPose(-2.15, -3.1);
      } else if (view === 'backSide') {
        [ffx, fzz] = toPose(3.3, -0.5);
        [fbx, bzz] = toPose(1.1, -3.4);
      } else if (view === 'front') {
        [ffx, fzz] = toPose(-2.2, 3.3);
        [fbx, bzz] = toPose(2.2, 3.3);
      } else if (view === 'frontSide') {
        [ffx, fzz] = toPose(1.4, 3.5);
        [fbx, bzz] = toPose(3.5, 0.7);
      } else {
        [ffx, fzz] = toPose(3.7, 2.0);
        [fbx, bzz] = toPose(4.0, -2.0);
      }

      const shY = 18.0 - crouch;
      let fx: number, fz: number, bx: number, bz: number;
      if (view === 'backSide') {
        const cx = napLean * 0.48;
        [fx, fz] = toPose(cx + 3.4, 1.1);
        [bx, bz] = toPose(cx - 3.3, -2.3);
      } else {
        const handOut = endOn ? 3.1 : diag ? 3.2 : 2.9;
        [fx, fz] = at(2.4, handOut);
        [bx, bz] = at(2.4, -handOut);
      }
      const elbow = (sSign: 1 | -1): [number, number, number] => {
        if (view === 'backSide') {
          const [ex, ez] = toPose(-0.25, 1.35);
          return [ex, -0.85, ez];
        }
        const [ex, ez] = at(-1.0, sSign * 0.6);
        return [ex, -0.85, ez];
      };
      const knee = (sSign: 1 | -1): [number, number, number] => {
        const [kx, kz] = at(6.2, sSign * (endOn ? 0.35 : 0.25));
        return [kx, 1.6, kz];
      };
      const baseTurn = view === 'side' || view === 'frontSide' ? 24 * DEG : view === 'backSide' ? 28 * DEG : d;
      return {
        yaw,
        lean: napLean,
        leanDir: d,
        crouch,
        turn: baseTurn,
        shoulderRoll: (0.04 + exhale * 0.04),
        hy: 1.85 + exhale * 0.7,
        hx: 0.52 + exhale * 0.24,
        eyesClosed: true,
        ffx, fzz, ffy: -4,
        fbx, bzz, fby: -4,
        fx, fy: -(shY - 6.4), fz,
        bx, by: -(shY - 6.4), bz,
        elbows: [elbow(1), elbow(-1)],
        knees: [knee(1), knee(-1)],
        footYaw: view === 'side' ? 12 * DEG : d,
        footSplay: 10 * DEG,
        footPitch: [6 * DEG, 6 * DEG],
        depthDim: endOn,
      };
    }
    case 'celebrate': {
      // Two alternating 10-step (1000 ms) celebration leaps locked 1:1 to ProceduralAnimator's 1000 ms bounce cycle
      // (steps 0..6 = 0..700 ms airborne jump arc; steps 7..9 = 700..1000 ms cushioned landing & coil into the next leap).
      // Variant 0 (0..9) punches the right arm & knee high first; Variant 1 (10..19) mirrors to lead with the left side.
      const d = LEAN_DIR[view], cd = Math.cos(d), sd = Math.sin(d);
      const at = (ahead: number, out: number): [number, number] => [ahead * cd - out * sd, ahead * sd + out * cd];
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const toPose = (sx: number, wz: number): [number, number] => [sx * cy + wz * sy, wz * cy - sx * sy];
      const diag = view === 'frontSide';
      const endOn = view === 'front' || view === 'back';

      const idx = ((i % CLIPS.celebrate.frames) + CLIPS.celebrate.frames) % CLIPS.celebrate.frames;
      const swap = Math.floor(idx / CELEBRATE_STEPS) === 1;
      const step = idx % CELEBRATE_STEPS;

      // 10 beats across 1000 ms:
      // 0: spring launch | 1: fast ascent | 2: high fist-pump | 3: soaring apex swap | 4: wide float
      // 5: trailing-arm descent | 6: touchdown contact | 7: cushioned landing squash | 8: rebound gather | 9: coil
      const raw = [
        { crouch: 0.2, lean: 0.3, hy: -0.2, hx: -0.18, sh: -0.4, fA: 0.2, fU: 0.5, fP: 20, bA: -0.2, bU: 0, bP: 12, fArm: 0.25, fLift: 8.2, bArm: 0.05, bLift: 6.6, spread: 2.0 },
        { crouch: -0.6, lean: -0.35, hy: -0.42, hx: -0.38, sh: -0.75, fA: 0.65, fU: 2.8, fP: 8, bA: -0.55, bU: 2.0, bP: 34, fArm: 0.35, fLift: 13.8, bArm: -0.1, bLift: 11.6, spread: 3.8 },
        { crouch: -1.0, lean: -0.55, hy: -0.52, hx: -0.5, sh: -0.95, fA: 0.85, fU: 4.2, fP: -12, bA: -0.7, bU: 3.6, bP: 38, fArm: 0.32, fLift: 16.0, bArm: -0.18, bLift: 12.8, spread: 4.3 },
        { crouch: -0.9, lean: -0.4, hy: -0.46, hx: -0.25, sh: -0.45, fA: 0.55, fU: 3.8, fP: -16, bA: -0.45, bU: 3.8, bP: 34, fArm: 0.12, fLift: 14.6, bArm: 0.28, bLift: 15.2, spread: 4.5 },
        { crouch: -0.5, lean: 0.1, hy: -0.24, hx: 0.06, sh: 0.12, fA: 0.32, fU: 2.3, fP: -6, bA: -0.2, bU: 2.3, bP: 22, fArm: 0.0, fLift: 12.4, bArm: 0.2, bLift: 13.0, spread: 4.0 },
        { crouch: 0.0, lean: 0.6, hy: 0.0, hx: 0.12, sh: 0.28, fA: 0.15, fU: 1.0, fP: 10, bA: -0.05, bU: 0.9, bP: 12, fArm: -0.05, fLift: 8.6, bArm: 0.1, bLift: 9.0, spread: 2.6 },
        { crouch: 1.3, lean: 1.3, hy: 0.22, hx: 0.08, sh: 0.2, fA: 0.05, fU: 0, fP: 0, bA: 0.0, bU: 0, bP: 0, fArm: -0.2, fLift: 4.0, bArm: -0.15, bLift: 4.2, spread: 1.0 },
        { crouch: 2.8, lean: 2.1, hy: 0.45, hx: 0.0, sh: 0.05, fA: 0.0, fU: 0, fP: 0, bA: 0.0, bU: 0, bP: 0, fArm: -0.45, fLift: 1.0, bArm: -0.45, bLift: 1.0, spread: 0.2 },
        { crouch: 2.2, lean: 1.7, hy: 0.28, hx: 0.14, sh: 0.25, fA: -0.05, fU: 0, fP: 0, bA: 0.05, bU: 0, bP: 0, fArm: -0.35, fLift: 1.8, bArm: -0.25, bLift: 2.2, spread: 0.4 },
        { crouch: 1.1, lean: 1.0, hy: 0.05, hx: 0.2, sh: 0.35, fA: -0.1, fU: 0, fP: 4, bA: 0.1, bU: 0.3, bP: -4, fArm: 0.15, fLift: 5.0, bArm: 0.25, bLift: 5.6, spread: 1.2 },
      ][step]!;

      const rA = swap ? raw.bA : raw.fA, rU = swap ? raw.bU : raw.fU, rP = swap ? raw.bP : raw.fP;
      const lA = swap ? raw.fA : raw.bA, lU = swap ? raw.fU : raw.bU, lP = swap ? raw.fP : raw.bP;
      const rArm = swap ? raw.bArm : raw.fArm, rLift = swap ? raw.bLift : raw.fLift;
      const lArm = swap ? raw.fArm : raw.bArm, lLift = swap ? raw.fLift : raw.bLift;
      const sh = swap ? -raw.sh : raw.sh;
      const hx = swap ? -raw.hx : raw.hx;

      let sxR: number, wzR: number, sxL: number, wzL: number;
      if (view === 'back') {
        sxR = 2.25 - sh * 0.35; wzR = -rA * 3.1;
        sxL = -2.25 - sh * 0.35; wzL = -lA * 3.1;
      } else if (view === 'backSide') {
        sxR = 1.4 + rA * 2.9; wzR = 1.85 - rA * 2.4;
        sxL = -1.2 + lA * 2.9; wzL = -1.85 - lA * 2.4;
      } else if (view === 'front') {
        sxR = -2.45 + sh * 0.35; wzR = rA * 3.1;
        sxL = 2.45 + sh * 0.35; wzL = lA * 3.1;
      } else if (view === 'frontSide') {
        sxR = -1.1 + rA * 2.9; wzR = 2.0 + rA * 2.2;
        sxL = 1.1 + lA * 2.9; wzL = -2.0 + lA * 2.2;
      } else {
        sxR = 0.2 + rA * 3.8; wzR = 2.2;
        sxL = 0.2 + lA * 3.8; wzL = -2.2;
      }
      const [ffx, fzz] = toPose(sxR, wzR);
      const [fbx, bzz] = toPose(sxL, wzL);

      const celLean = view === 'backSide' ? raw.lean * 0.8 : raw.lean;
      const shY = 18.0 - raw.crouch;
      const highN = Math.max(0, (rLift - 5) / 11);
      const highF = Math.max(0, (lLift - 5) / 11);
      const span = diag ? 2.6 : 2.2;
      let fx: number, fz: number, bx: number, bz: number;
      if (view === 'side') {
        // In profile, open a clean V around the head: near arm (z > 0) cheers up behind the ear so its sleeve never
        // crosses the cheek/eye, while far arm (z < 0, behind the head) punches up-and-forward past the brow.
        [fx, fz] = [0.3 + rArm * 1.6 - highN * 1.85, 4.8 + raw.spread * 0.45];
        [bx, bz] = [0.5 + lArm * 1.8 + highF * 2.6, -(4.8 + raw.spread * 0.45)];
      } else if (view === 'backSide') {
        const cx = Math.max(0, celLean) * 0.48;
        [fx, fz] = toPose(cx + 4.8 + raw.spread * 0.95 + rArm * 0.35, 1.7 - rArm * 1.4);
        [bx, bz] = toPose(cx - 5.3 - raw.spread * 0.95 + lArm * 0.3, -1.9 - lArm * 1.4);
      } else {
        const armOut = (endOn ? 5.2 : 5.3) + raw.spread * 0.98;
        [fx, fz] = at(0.4 + rArm * span, armOut);
        [bx, bz] = at(0.4 + lArm * span, -armOut);
      }
      const elbow = (sSign: 1 | -1, lift: number): [number, number, number] => {
        const high = Math.max(0, (lift - 6) / 9);
        if (view === 'side') {
          return sSign === 1
            ? [-1.3 - high * 0.4, -0.85 + high * 0.9, 0.6 + high * 1.1]
            : [-0.8 + high * 1.4, -0.85 + high * 1.1, -(0.6 + high * 1.1)];
        }
        if (view === 'backSide') {
          const [ex, ez] = toPose(-0.1 + sSign * high * 1.5, 1.35 - high * 0.7);
          return [ex, -0.9 + high * 1.2, ez];
        }
        const [ex, ez] = at(-1.0 + high * 1.6, sSign * ((diag ? 0.75 : 0.55) + high * 2.0));
        return [ex, -0.85 + high * 1.2, ez];
      };
      const kneeBias = view === 'backSide' ? -1.2 : 0;
      const knee = (ahead: number, up: number): [number, number, number] => {
        const [kx, kz] = at(5.0 + ahead * 2.4, kneeBias);
        return [kx, -3.5 + Math.max(0, ahead) * 4.5 + up * 0.45, kz];
      };
      const baseTurn = view === 'side' || view === 'frontSide' ? 24 * DEG : view === 'backSide' ? 28 * DEG : d;
      const turnAmp = view === 'backSide' ? 7 * DEG : 15 * DEG;
      const highFrac = Math.max(0, (Math.max(rLift, lLift) - 6) / 10);
      return {
        yaw,
        lean: celLean,
        leanDir: d,
        crouch: raw.crouch,
        turn: baseTurn - sh * turnAmp,
        shoulderRoll: sh * (view === 'backSide' ? 5 : 9) * DEG,
        clavicle: (view === 'backSide' ? 0.16 : 0.28) + highFrac * 0.14,
        hy: raw.hy,
        hx,
        ffx, fzz, ffy: -4 - rU,
        fbx, bzz, fby: -4 - lU,
        fx, fy: -(shY - (6.8 - rLift)), fz,
        bx, by: -(shY - (6.8 - lLift)), bz,
        elbows: [elbow(1, rLift), elbow(-1, lLift)],
        knees: [knee(rA, rU), knee(lA, lU)],
        footYaw: view === 'side' ? 16 * DEG : d,
        ...(view === 'front' ? { footSplay: 15 * DEG } : {}),
        footPitch: [rP * DEG, lP * DEG],
        depthDim: endOn,
      };
    }
    case 'swim': {
      // breaststroke: body pitched forward in the water, arms cycling in a pull→recover pattern.
      // Frame 0: catch (arms extended forward), Frame 1: pull (arms sweeping back), Frame 2: glide (arms trailing),
      // Frame 3: recover (arms returning forward under the body). Legs are hidden below the water line (ankles low).
      const pullPhase = [0, 1, 0, -0.5][i % 4]; // arm forward (+) vs back (-)
      const armUp = [3, 1, 0, 2][i % 4]!;        // how far the hands lift
      const fwdArm = pullPhase >= 0 ? pullPhase * 4.5 : pullPhase * 2;
      return {
        yaw,
        lean: 2.8,
        leanDir: LEAN_DIR[view],
        crouch: 1.5,
        hy: -0.3,
        // arms out wide and forward/back
        fx: -2 + fwdArm, fy: -(12 + armUp), fz: 6,
        bx: 4 + fwdArm, by: -(12 + armUp), bz: -6,
        // feet submerged / trailing low
        ffx: 0, ffy: -1, fbx: 2, fby: -1,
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
