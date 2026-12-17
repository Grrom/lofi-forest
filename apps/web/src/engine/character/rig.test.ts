import { getInnerAAColor, getSelOutColor } from '../art/selout';
import { describe, it, expect } from 'vitest';
import type { PlayerAction } from '@lofi/shared';
import { jointsOf, renderPose } from './rig';
import {
  CELEBRATE_STEPS,
  CELEBRATE_VARIANTS,
  CLIPS,
  RIG_VIEWS,
  RUNJUMP_STEPS,
  RUNJUMP_VARIANTS,
  frameAt,
  mirrorOf,
  poseFor,
  viewOf,
} from './poses';
import { lookFor, parseHex, resolveShirt } from './look';
import { FEET_X, FEET_Y, FRAME_H, FRAME_W, RIG_SCALE } from './characterTextures';

const look = lookFor('#4a90e2');
const bounds = (p: ReturnType<typeof renderPose>) => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < p.n; i++) {
    x0 = Math.min(x0, p.xs[i]); x1 = Math.max(x1, p.xs[i]);
    y0 = Math.min(y0, p.ys[i]); y1 = Math.max(y1, p.ys[i]);
  }
  return { x0, x1, y0, y1 };
};

describe('character rig', () => {
  it('every action and view renders a figure that fits the frame with its feet on the ground', () => {
    for (const action of Object.keys(CLIPS) as PlayerAction[]) {
      for (const view of RIG_VIEWS) {
        for (let i = 0; i < CLIPS[action].frames; i++) {
          const p = renderPose(poseFor(action, view, i), look, RIG_SCALE);
          const b = bounds(p);
          expect(p.n).toBeGreaterThan(80);
          // reaches the ground (airborne jump and celebrate frames tuck the legs up, so they only have to stay close to it)
          const airborne = action === 'jump' || action === 'runjump' || action === 'celebrate';
          expect(b.y1).toBeGreaterThanOrEqual(airborne ? -6 : 0);
          expect(b.y1).toBeLessThanOrEqual(2);
          expect(b.y0).toBeGreaterThanOrEqual(-FEET_Y);
          expect(b.x0).toBeGreaterThanOrEqual(-FEET_X);
          expect(b.x1).toBeLessThan(FRAME_W - FEET_X);
        }
      }
    }
  });

  it('uses the outfit colour for the shirt and draws an ink outline', () => {
    const p = renderPose(poseFor('idle', 'front', 0), look, RIG_SCALE);
    const colors = new Set(p.color);
    expect(look.shirt.some((c) => colors.has(c))).toBe(true);
    expect(colors.has(look.ink)).toBe(true);
  });

  it('sitting puts the head lower than standing', () => {
    const stand = renderPose(poseFor('idle', 'side', 0), look, RIG_SCALE);
    const sit = renderPose(poseFor('sit', 'side', 0), look, RIG_SCALE);
    expect(sit.crown[1]).toBeGreaterThan(stand.crown[1]);
  });

  it('draws taller eyes on the larger 32×48 figure', () => {
    const eyePixels = (scale: number) =>
      Array.from(renderPose(poseFor('idle', 'front', 0), look, scale).color).filter((c) => c === look.eye || c === look.eyeLight).length;
    expect(eyePixels(1.3)).toBeGreaterThan(eyePixels(0.74));
  });

  it('renders the same pixels for the same pose', () => {
    const a = renderPose(poseFor('walk', 'front', 3), look, RIG_SCALE);
    const b = renderPose(poseFor('walk', 'front', 3), look, RIG_SCALE);
    expect(Array.from(a.color)).toEqual(Array.from(b.color));
    expect(Array.from(a.xs)).toEqual(Array.from(b.xs));
  });
});

describe('character poses', () => {
  it('maps facings to views and mirrors only left', () => {
    expect(viewOf('down')).toBe('front');
    expect(viewOf('up')).toBe('back');
    expect(viewOf('left')).toBe('side');
    expect(viewOf('right')).toBe('side');
    expect(mirrorOf('left')).toBe(true);
    expect(mirrorOf('right')).toBe(false);
  });

  it('maps diagonals to three-quarter views, mirroring the left-hand ones', () => {
    expect(viewOf('down-right')).toBe('frontSide');
    expect(viewOf('down-left')).toBe('frontSide');
    expect(viewOf('up-right')).toBe('backSide');
    expect(viewOf('up-left')).toBe('backSide');
    expect(mirrorOf('down-left')).toBe(true);
    expect(mirrorOf('up-left')).toBe(true);
    expect(mirrorOf('down-right')).toBe(false);
    expect(mirrorOf('up-right')).toBe(false);
  });

  it('three-quarter walks look different from the straight views', () => {
    const key = (v: (typeof RIG_VIEWS)[number]) => {
      const p = renderPose(poseFor('walk', v, 2), look, RIG_SCALE);
      return Array.from(p.xs).join(',') + '|' + Array.from(p.color).join(',');
    };
    const keys = RIG_VIEWS.map(key);
    expect(new Set(keys).size).toBe(RIG_VIEWS.length);
  });

  it('frameAt steps through the loop on wall-clock time and wraps', () => {
    const { frames, frameMs } = CLIPS.walk;
    expect(frameAt('walk', 0)).toBe(0);
    expect(frameAt('walk', frameMs - 1)).toBe(0);
    expect(frameAt('walk', frameMs)).toBe(1);
    expect(frameAt('walk', frameMs * frames)).toBe(0);
    expect(frameAt('walk', -50)).toBe(0);
  });

  it('walk frames differ from each other', () => {
    const a = renderPose(poseFor('walk', 'side', 0), look, RIG_SCALE);
    const b = renderPose(poseFor('walk', 'side', 2), look, RIG_SCALE);
    expect(Array.from(a.xs)).not.toEqual(Array.from(b.xs));
  });

  it('north walk keeps the two legs in separate lanes while alternating depth, heel lift and shade', () => {
    const frames = Array.from({ length: CLIPS.walk.frames }, (_, i) => jointsOf(poseFor('walk', 'back', i)));
    for (const [i, f] of frames.entries()) {
      const [right, left] = f.sides;
      // seen from behind, right stays on the right and left on the left—never scissoring across the midline
      expect(right.ankle[0], `frame ${i} right x`).toBeGreaterThan(1);
      expect(left.ankle[0], `frame ${i} left x`).toBeLessThan(-1);
      expect(Math.abs(right.knee[0] - right.hip[0]), `frame ${i} right knee`).toBeLessThan(1.5);
      expect(Math.abs(left.knee[0] - left.hip[0]), `frame ${i} left knee`).toBeLessThan(1.5);
    }
    // frame 0 steps the right leg north (-z) and trails the left south (+z); frame 4 swaps them symmetrically
    expect(frames[0].sides[0].ankle[2]).toBeLessThan(-2.5);
    expect(frames[0].sides[1].ankle[2]).toBeGreaterThan(2.5);
    expect(frames[4].sides[1].ankle[2]).toBeCloseTo(frames[0].sides[0].ankle[2], 5);
    expect(frames[4].sides[0].ankle[2]).toBeCloseTo(frames[0].sides[1].ankle[2], 5);
    // back heel-kicks lift clearly above the planted stance ankle on frames 1 and 5
    expect(frames[1].sides[1].ankle[1] - frames[1].sides[0].ankle[1]).toBeGreaterThan(4);
    expect(frames[5].sides[0].ankle[1] - frames[5].sides[1].ankle[1]).toBeGreaterThan(4);

    // depth dimming alternates which trouser leg is brighter between the two halves of the north stride
    const meanRightTone = (i: number) => {
      const p = renderPose(poseFor('walk', 'back', i), look, RIG_SCALE);
      let sum = 0, count = 0;
      for (let j = 0; j < p.n; j++) {
        const idx = look.pants.indexOf(p.color[j]);
        if (idx >= 0 && p.xs[j] > 0) { sum += idx; count++; }
      }
      return sum / count;
    };
    expect(meanRightTone(0)).toBeGreaterThan(meanRightTone(4));
  });

  it('south walk keeps wide parallel shoe lanes while stepping down towards the viewer with an upturned reach', () => {
    const frames = Array.from({ length: CLIPS.walk.frames }, (_, i) => jointsOf(poseFor('walk', 'front', i)));
    for (const [i, f] of frames.entries()) {
      const [right, left] = f.sides;
      // facing south, the character's right foot stays on screen-left (x < -2) and left foot on screen-right (x > 2)
      expect(right.ankle[0], `frame ${i} right x`).toBeLessThan(-2);
      expect(left.ankle[0], `frame ${i} left x`).toBeGreaterThan(2);
    }
    // contact 0 plants the right foot forward (+z, low) while foreshortening the trailing left foot (-z, higher)
    expect(frames[0].sides[0].ankle[2]).toBeGreaterThan(3);
    expect(frames[0].sides[1].ankle[2]).toBeLessThan(-3);
    expect(frames[0].sides[1].ankle[1] - frames[0].sides[0].ankle[1]).toBeGreaterThan(2);
    // reach frames (3 for left, 7 for right) pull the toe up above the ankle before slapping flat on contact
    expect(frames[3].sides[1].foot(3, 0)[1]).toBeGreaterThan(frames[3].sides[1].ankle[1] + 1);
    expect(frames[7].sides[0].foot(3, 0)[1]).toBeGreaterThan(frames[7].sides[0].ankle[1] + 1);
  });

  it('northeast and northwest walks open a real diagonal stride on both halves of the loop', () => {
    const frames = Array.from({ length: CLIPS.walk.frames }, (_, i) => jointsOf(poseFor('walk', 'backSide', i)));
    // contact 0: right leg steps northeast (+x, -z) while left trails southwest (-x, +z)
    expect(frames[0].sides[0].ankle[0] - frames[0].sides[1].ankle[0]).toBeGreaterThan(6);
    expect(frames[0].sides[0].ankle[2]).toBeLessThan(frames[0].sides[1].ankle[2]);
    // contact 4: left leg steps northeast (+x, -z) while right trails southwest (-x, +z) without collapsing in x
    expect(frames[4].sides[1].ankle[0] - frames[4].sides[0].ankle[0]).toBeGreaterThan(3);
    expect(frames[4].sides[1].ankle[2]).toBeLessThan(frames[4].sides[0].ankle[2]);
    // passing frames keep the near (right) leg well in front of the far (left) leg in depth so they never tangle
    expect(frames[2].sides[0].ankle[2] - frames[2].sides[1].ankle[2]).toBeGreaterThan(2.5);
    expect(frames[6].sides[0].ankle[2] - frames[6].sides[1].ankle[2]).toBeGreaterThan(2.5);
    // every hat stays clear of the 64x64 frame border across the diagonal-back walk
    for (const hat of ['none', 'beanie', 'cap', 'flower'] as const) {
      for (let i = 0; i < CLIPS.walk.frames; i++) {
        const b = bounds(renderPose(poseFor('walk', 'backSide', i), lookFor('#b85344', hat), RIG_SCALE));
        expect(b.x0).toBeGreaterThan(-FEET_X);
        expect(b.x1).toBeLessThan(FRAME_W - FEET_X - 1);
        expect(b.y0).toBeGreaterThan(-FEET_Y);
        expect(b.y1).toBeLessThan(FRAME_H - FEET_Y - 1);
      }
    }
  });

  it('run matches walk and idle in size and palette while taking longer strides, higher kicks, and backward-bent elbows', () => {
    const headings: Record<(typeof RIG_VIEWS)[number], number> = {
      side: 0, frontSide: 45, front: 90, backSide: -45, back: -90,
    };
    for (const view of RIG_VIEWS) {
      const walk0 = renderPose(poseFor('walk', view, 0), look, RIG_SCALE);
      const run0 = renderPose(poseFor('run', view, 0), look, RIG_SCALE);
      // same rig scale: crown height stays within ~2 px of walk so running never shrinks the character
      expect(Math.abs(run0.crown[1] - walk0.crown[1]), `${view} crown height`).toBeLessThanOrEqual(2.5);
      // exact same outfit/material palette and universal character ink outline
      const walkPalette = new Set(walk0.color);
      // edges and soft corners are toned from the fills, so derive those from walk's colours too
      for (const c of [...walkPalette]) for (const d of [getSelOutColor(c), getSelOutColor(c, true), getInnerAAColor(c)]) walkPalette.add(d);
      for (const c of new Set(run0.color)) expect(walkPalette.has(c) || Object.values(look).flat().includes(c)).toBe(true);
      expect(new Set(run0.color).has(look.ink)).toBe(true);

      const rad = (headings[view] * Math.PI) / 180;
      const heading = [Math.cos(rad), 0, Math.sin(rad)];
      for (let i = 0; i < CLIPS.run.frames; i++) {
        const j = jointsOf(poseFor('run', view, i));
        for (const { shoulder, elbow, hand, hip, knee } of j.sides) {
          const line = hand.map((v, a) => v - shoulder[a]);
          const bend = elbow.map((v, a) => v - shoulder[a]);
          const along = line.reduce((n, v, a) => n + v * bend[a], 0) / line.reduce((n, v) => n + v * v, 0);
          const ahead = bend.reduce((n, v, a) => n + (v - along * line[a]) * heading[a], 0);
          expect(ahead, `${view} frame ${i} elbow`).toBeLessThan(0);
          if (view === 'front' || view === 'back') {
            expect(Math.abs(knee[0] - hip[0]), `${view} frame ${i} knee lane`).toBeLessThan(1.5);
          }
        }
      }
    }

    // side and diagonal runs open wider strides and higher back heel-kicks than walk
    const span = (action: 'walk' | 'run', view: (typeof RIG_VIEWS)[number], i: number) => {
      const [r, l] = jointsOf(poseFor(action, view, i)).sides;
      return Math.hypot(r.ankle[0] - l.ankle[0], r.ankle[2] - l.ankle[2]);
    };
    expect(span('run', 'side', 3)).toBeGreaterThan(span('walk', 'side', 0));
    expect(span('run', 'backSide', 3)).toBeGreaterThan(span('walk', 'backSide', 0));
    expect(span('run', 'back', 3)).toBeGreaterThan(span('walk', 'back', 0));
    expect(jointsOf(poseFor('run', 'back', 1)).sides[1].ankle[1]).toBeGreaterThan(
      jointsOf(poseFor('walk', 'back', 1)).sides[1].ankle[1]
    );
  });

  it('walk and run move the shoulders with twist, roll and clavicle follow-through instead of pinning them rigid', () => {
    for (const action of ['walk', 'run'] as const) {
      for (const view of RIG_VIEWS) {
        const frames = Array.from({ length: CLIPS[action].frames }, (_, i) => jointsOf(poseFor(action, view, i)));
        const shSpanY = Math.max(...frames.map((f) => f.sides[0].shoulder[1] - f.sides[1].shoulder[1])) -
          Math.min(...frames.map((f) => f.sides[0].shoulder[1] - f.sides[1].shoulder[1]));
        expect(shSpanY, `${action} ${view} shoulder roll`).toBeGreaterThan(1.0);
        // arms flex at the elbow (shoulder-to-hand stays strictly below max straight reach ~8.58)
        for (const [i, f] of frames.entries()) {
          const r = f.sides[0];
          const reach = Math.hypot(r.hand[0] - r.shoulder[0], r.hand[1] - r.shoulder[1], r.hand[2] - r.shoulder[2]);
          expect(reach, `${action} ${view} frame ${i} arm bend`).toBeLessThan(8.45);
        }
      }
      // On backSide (NE, mirrored for NW), both arms must keep balanced lateral width relative to the leaned chest and
      // matching visible forearm skin area across the loop so neither left nor right arm looks larger.
      const backSideFrames = Array.from({ length: CLIPS[action].frames }, (_, i) => jointsOf(poseFor(action, 'backSide', i)));
      const maxNearSpan = Math.max(
        ...backSideFrames.flatMap((f) => [f.sides[0].shoulder[0], f.sides[0].elbow[0], f.sides[0].hand[0]].map((x) => x - f.chest[0]))
      );
      const maxFarSpan = Math.max(
        ...backSideFrames.flatMap((f) => [f.sides[1].shoulder[0], f.sides[1].elbow[0], f.sides[1].hand[0]].map((x) => f.chest[0] - x))
      );
      expect(Math.abs(maxNearSpan - maxFarSpan), `${action} backSide arm width balance`).toBeLessThan(1.0);

      const skinSet = new Set(look.skin);
      let skinLeft = 0, skinRight = 0;
      for (let i = 0; i < CLIPS[action].frames; i++) {
        const pose = poseFor(action, 'backSide', i);
        const p = renderPose(pose, look, RIG_SCALE);
        const midX = Math.round(jointsOf(pose).chest[0] * RIG_SCALE);
        let frameL = 0, frameR = 0;
        for (let k = 0; k < p.n; k++) {
          if (p.ys[k] >= -21 && p.ys[k] <= -10 && skinSet.has(p.color[k])) {
            if (p.xs[k] < midX) frameL++;
            else frameR++;
          }
        }
        expect(frameL, `${action} backSide frame ${i} far forearm visible`).toBeGreaterThanOrEqual(6);
        expect(frameR, `${action} backSide frame ${i} near forearm visible`).toBeGreaterThanOrEqual(6);
        skinLeft += frameL;
        skinRight += frameR;
      }
      expect(Math.abs(skinLeft - skinRight) / Math.max(skinLeft, skinRight), `${action} backSide forearm area balance`).toBeLessThan(0.12);
    }
  });

  it('northeast and northwest runs swing shoulders and arms along the diagonal heading instead of staying stiff', () => {
    const frames = Array.from({ length: CLIPS.run.frames }, (_, i) => jointsOf(poseFor('run', 'backSide', i)));
    const spanOf = (vals: number[]) => Math.max(...vals) - Math.min(...vals);

    // Near and far shoulders twist and glide forward/back along the -45° heading, and the far elbow swings visibly
    expect(spanOf(frames.map((f) => f.sides[0].shoulder[0])), 'near shoulder X swing').toBeGreaterThan(1.2);
    expect(spanOf(frames.map((f) => f.sides[0].shoulder[2])), 'near shoulder Z swing').toBeGreaterThan(1.2);
    expect(spanOf(frames.map((f) => f.sides[1].shoulder[2])), 'far shoulder Z swing').toBeGreaterThan(1.5);
    expect(spanOf(frames.map((f) => f.sides[1].elbow[0])), 'run far elbow X swing').toBeGreaterThan(1.4);
    const walkFrames = Array.from({ length: CLIPS.walk.frames }, (_, i) => jointsOf(poseFor('walk', 'backSide', i)));
    expect(spanOf(walkFrames.map((f) => f.sides[1].elbow[0])), 'walk far elbow X swing').toBeGreaterThan(1.0);
    expect(spanOf(walkFrames.map((f) => f.sides[1].elbow[1])), 'walk far elbow Y swing').toBeGreaterThan(1.0);

    // Both hands pump diagonally in screenX, vertically in Y, and in depth Z (not pinned to a north-south line)
    // and the far arm keeps a compact runner's bend rather than over-extending behind the body
    for (const [sideIdx, label] of [[0, 'near'], [1, 'far']] as const) {
      expect(spanOf(frames.map((f) => f.sides[sideIdx].hand[0])), `${label} hand X swing`).toBeGreaterThan(0.55);
      expect(spanOf(frames.map((f) => f.sides[sideIdx].hand[1])), `${label} hand Y pump`).toBeGreaterThan(1.2);
      expect(spanOf(frames.map((f) => f.sides[sideIdx].hand[2])), `${label} hand Z swing`).toBeGreaterThan(4.0);
    }
    for (const [i, f] of frames.entries()) {
      const far = f.sides[1];
      const farReach = Math.hypot(far.hand[0] - far.shoulder[0], far.hand[1] - far.shoulder[1], far.hand[2] - far.shoulder[2]);
      expect(farReach, `run backSide frame ${i} far arm bend`).toBeLessThan(7.4);
    }
  });

  it('runjump packs three distinct 6-step bounds that swap lead sides and evolve across every airborne frame', () => {
    expect(CLIPS.runjump.frames).toBe(RUNJUMP_STEPS * RUNJUMP_VARIANTS);
    const north0 = jointsOf(poseFor('runjump', 'back', 2));
    const north1 = jointsOf(poseFor('runjump', 'back', RUNJUMP_STEPS + 2));
    expect(north0.sides[0].ankle[0]).toBeGreaterThan(1);
    expect(north0.sides[1].ankle[0]).toBeLessThan(-1);
    // variant 0 leads with the right leg (-z north); variant 1 swaps to lead with the left leg (-z north)
    expect(north0.sides[0].ankle[2]).toBeLessThan(north0.sides[1].ankle[2]);
    expect(north1.sides[1].ankle[2]).toBeLessThan(north1.sides[0].ankle[2]);
    // variant 2 sweeps both hands high at the apex
    const openApex = jointsOf(poseFor('runjump', 'front', RUNJUMP_STEPS * 2 + 2));
    expect(openApex.sides[0].hand[1]).toBeGreaterThan(18);
    expect(openApex.sides[1].hand[1]).toBeGreaterThan(18);

    const ne = jointsOf(poseFor('runjump', 'backSide', 2));
    expect(ne.sides[0].ankle[0] - ne.sides[1].ankle[0]).toBeGreaterThan(6);
    expect(ne.sides[0].ankle[2]).toBeLessThan(ne.sides[1].ankle[2]);

    // consecutive airborne steps within a bound evolve rather than holding a frozen statue pose
    for (let v = 0; v < RUNJUMP_VARIANTS; v++) {
      for (let s = 0; s < RUNJUMP_STEPS - 1; s++) {
        const a = renderPose(poseFor('runjump', 'side', v * RUNJUMP_STEPS + s), look, RIG_SCALE);
        const b = renderPose(poseFor('runjump', 'side', v * RUNJUMP_STEPS + s + 1), look, RIG_SCALE);
        expect(Array.from(a.xs), `variant ${v} step ${s}->${s + 1}`).not.toEqual(Array.from(b.xs));
      }
    }
  });

  it('celebrate syncs two alternating 10-step (1000 ms) leaps with airborne foot tuck, grounded landing crouch, and high V-cheer arms', () => {
    expect(CLIPS.celebrate.frames).toBe(CELEBRATE_STEPS * CELEBRATE_VARIANTS);
    expect(CLIPS.celebrate.frameMs * CELEBRATE_STEPS).toBe(1000);

    for (const view of RIG_VIEWS) {
      for (let i = 0; i < CLIPS.celebrate.frames; i++) {
        const pose = poseFor('celebrate', view, i);
        const j = jointsOf(pose);
        for (const side of j.sides) {
          const reach = Math.hypot(
            side.hand[0] - side.shoulder[0],
            side.hand[1] - side.shoulder[1],
            side.hand[2] - side.shoulder[2]
          );
          expect(reach, `celebrate ${view} frame ${i} arm bend`).toBeLessThan(8.48);
        }
        const b = bounds(renderPose(pose, look, RIG_SCALE));
        const step = i % CELEBRATE_STEPS;
        if (step >= 7) {
          // landing cushion & coil steps plant feet firmly on the ground
          expect(b.y1, `celebrate ${view} step ${step} grounded`).toBeGreaterThanOrEqual(0);
          expect(b.y1).toBeLessThanOrEqual(2);
        } else if (step === 2 || step === 3) {
          // apex steps tuck both feet off the ground
          expect(b.y1, `celebrate ${view} step ${step} airborne tuck`).toBeLessThan(0);
        }
      }
    }

    // Variant 0 (step 2) punches right hand higher; Variant 1 (step 12) mirrors to punch left hand higher
    const apex0 = jointsOf(poseFor('celebrate', 'front', 2));
    const apex1 = jointsOf(poseFor('celebrate', 'front', CELEBRATE_STEPS + 2));
    expect(apex0.sides[0].hand[1]).toBeGreaterThan(22);
    expect(apex0.sides[1].hand[1]).toBeGreaterThan(20);
    expect(apex0.sides[0].hand[1]).toBeGreaterThan(apex0.sides[1].hand[1]);
    expect(apex1.sides[1].hand[1]).toBeGreaterThan(apex1.sides[0].hand[1]);
  });

  it('vibe, sit, and sleep orient limbs to every view, keep elbows flexed, and evolve across their loops', () => {
    for (const action of ['vibe', 'sit', 'sleep'] as const) {
      for (const view of RIG_VIEWS) {
        for (let i = 0; i < CLIPS[action].frames; i++) {
          const j = jointsOf(poseFor(action, view, i));
          for (const side of j.sides) {
            const reach = Math.hypot(
              side.hand[0] - side.shoulder[0],
              side.hand[1] - side.shoulder[1],
              side.hand[2] - side.shoulder[2]
            );
            expect(reach, `${action} ${view} frame ${i} arm reach`).toBeLessThan(8.45);
          }
        }
      }
    }

    // Vibe alternates hip sway, shoulder roll, and toe-tap ankle lift between beats 1 and 5
    const vibe1 = jointsOf(poseFor('vibe', 'front', 1));
    const vibe5 = jointsOf(poseFor('vibe', 'front', 5));
    expect(vibe1.sides[1].ankle[1]).toBeGreaterThan(vibe1.sides[0].ankle[1] + 1);
    expect(vibe5.sides[0].ankle[1]).toBeGreaterThan(vibe5.sides[1].ankle[1] + 1);
    expect(Math.sign(vibe1.sides[0].shoulder[1] - vibe1.sides[1].shoulder[1])).toBe(
      -Math.sign(vibe5.sides[0].shoulder[1] - vibe5.sides[1].shoulder[1])
    );

    // Sit and sleep extend feet forward along the facing direction (+z in front, -z in back) instead of sideways
    for (const action of ['sit', 'sleep'] as const) {
      const front = jointsOf(poseFor(action, 'front', 0));
      const back = jointsOf(poseFor(action, 'back', 0));
      expect(front.sides[0].ankle[2]).toBeGreaterThan(2.5);
      expect(front.sides[1].ankle[2]).toBeGreaterThan(2.5);
      expect(back.sides[0].ankle[2]).toBeLessThan(-2.5);
      expect(back.sides[1].ankle[2]).toBeLessThan(-2.5);
    }

    // Sleep nods the head lower than sit
    const sitCrown = renderPose(poseFor('sit', 'side', 0), look, RIG_SCALE).crown[1];
    const sleepCrown = renderPose(poseFor('sleep', 'side', 7), look, RIG_SCALE).crown[1];
    expect(sleepCrown).toBeGreaterThan(sitCrown);
  });
});

describe('character look', () => {
  it('parses hex colours and falls back on bad input', () => {
    expect(parseHex('#c2410c')).toBe(0xc2410c);
    expect(parseHex('fff')).toBe(0xffffff);
    expect(parseHex('nope')).toBeNull();
    expect(lookFor('nope').shirt).toEqual(lookFor(undefined).shirt);
  });

  it('maps wardrobe colours, old and new, onto palette shirts', () => {
    expect(resolveShirt('#6b8e78')).toBe('sage');
    expect(resolveShirt('#c2410c')).toBe('rust');
    expect(resolveShirt('#23232b')).toBe('default');
    expect(resolveShirt(undefined)).toBe('default');
  });
});

describe('eyelashes', () => {
  const INK = 0xff00ff, EYE = 0x00ff00;
  for (const view of ['front', 'frontSide'] as const) {
    it(`sit on the outer corners of the eyes, never between them (${view})`, () => {
      const look = { ...lookFor('#b85344', 'none', 'x=female,g=none'), ink: INK, eye: EYE, eyeLight: undefined };
      const p = renderPose(poseFor('idle', view, 0), look, RIG_SCALE);
      const all = Array.from({ length: p.n }, (_, k) => ({ x: p.xs[k]!, y: p.ys[k]!, c: p.color[k]! }));
      const eyes = all.filter((q) => q.c === EYE);
      const xs = eyes.map((q) => q.x), top = Math.min(...eyes.map((q) => q.y));
      const left = Math.min(...xs), right = Math.max(...xs);
      const lashes = all.filter((q) => q.c === INK && q.y >= top - 1 && q.y <= top && q.x >= left - 2 && q.x <= right + 2);
      expect(lashes.filter((q) => q.x > left + 1 && q.x < right - 1)).toEqual([]);
      expect(lashes.some((q) => q.x < left)).toBe(true);
    });
  }
});

describe('bangs', () => {
  const EYE = 0x00ff00;
  const eyePixels = (wear: string, view: 'front' | 'frontSide' | 'side') => {
    const look = { ...lookFor('#b85344', 'none', wear), eye: EYE, eyeLight: undefined };
    const p = renderPose(poseFor('idle', view, 0), look, RIG_SCALE);
    return Array.from(p.color).filter((c) => c === EYE).length;
  };
  for (const view of ['front', 'frontSide', 'side'] as const) {
    for (const bangs of ['straight', 'side']) {
      it(`never cover an eye: ${bangs} (${view})`, () => {
        expect(eyePixels(`x=female,g=none,bg=${bangs}`, view)).toBe(eyePixels('x=female,g=none', view));
      });
    }
  }
});

describe('facial hair and bangs by gender', () => {
  it('only the male build wears a mustache, and only the female build wears bangs', () => {
    expect(lookFor('#b85344', 'none', 'x=male,f=mustache').facial).toBe('mustache');
    expect(lookFor('#b85344', 'none', 'x=female,f=mustache').facial).toBe('none');
    expect(lookFor('#b85344', 'none', 'x=neutral,f=mustache').facial).toBe('none');
    expect(lookFor('#b85344', 'none', 'x=female,bg=side').bangs).toBe('side');
    expect(lookFor('#b85344', 'none', 'x=male,bg=side').bangs).toBe('none');
  });

  it('a mustache changes the male render and nothing else changes it', () => {
    const px = (wear: string) => Array.from(renderPose(poseFor('idle', 'front', 0), lookFor('#b85344', 'none', wear), RIG_SCALE).color).join();
    expect(px('x=male,f=mustache')).not.toBe(px('x=male'));
    expect(px('x=female,f=mustache')).toBe(px('x=female'));
  });
});

describe('facial hair and bangs variants', () => {
  const px = (wear: string) => Array.from(renderPose(poseFor('idle', 'front', 0), lookFor('#b85344', 'none', wear), RIG_SCALE).color).join();
  it('every mustache style draws differently', () => {
    const styles = ['none', 'mustache', 'pencil', 'walrus', 'handlebar'];
    expect(new Set(styles.map((f) => px(`x=male,g=none,f=${f}`))).size).toBe(styles.length);
  });
  it('every bangs style draws differently', () => {
    const styles = ['none', 'straight', 'side', 'curtain', 'wispy', 'baby'];
    expect(new Set(styles.map((b) => px(`x=female,g=none,bg=${b}`))).size).toBe(styles.length);
  });
});

describe('mustache placement', () => {
  const STACHE = 0xffff00, EYE = 0x00ff00, BROW = 0xff00ff;
  for (const facial of ['mustache', 'pencil', 'walrus', 'handlebar']) {
    it(`${facial} is centred under the eyes and never paints over them`, () => {
      const base = lookFor('#b85344', 'none', `x=male,g=none,f=${facial}`);
      const hair: typeof base.hair = [base.hair[0], base.hair[1], STACHE, BROW];
      const p = renderPose(poseFor('idle', 'front', 0), { ...base, hair, eye: EYE, eyeLight: undefined }, RIG_SCALE);
      const px = (c: number) => Array.from({ length: p.n }, (_, k) => ({ x: p.xs[k]!, y: p.ys[k]!, c: p.color[k]! })).filter((q) => q.c === c);
      const eyes = px(EYE), eyeBottom = Math.max(...eyes.map((q) => q.y));
      const eyeMid = (Math.min(...eyes.map((q) => q.x)) + Math.max(...eyes.map((q) => q.x))) / 2;
      // the mustache colour is also the hair's mid tone, so only look below the eyes' top
      const lip = px(STACHE).filter((q) => q.y > eyeBottom - 3 && q.y <= eyeBottom + 4);
      expect(lip.length).toBeGreaterThan(3);
      expect((Math.min(...lip.map((q) => q.x)) + Math.max(...lip.map((q) => q.x))) / 2).toBe(eyeMid);
      const eyeKeys = new Set(eyes.map((q) => `${q.x},${q.y}`));
      expect(lip.every((q) => !eyeKeys.has(`${q.x},${q.y}`))).toBe(true);
    });
  }
});
