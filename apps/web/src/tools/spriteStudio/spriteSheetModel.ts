import type { Facing, PlayerAction } from '@lofi/shared';
import { ART_PALETTE } from '@lofi/shared';
import { lookFor } from '../../engine/character/look';
import { CLIPS, mirrorOf, poseFor, viewOf } from '../../engine/character/poses';
import { jointsOf, renderPose, type CharacterLook, type HatShape, type Pose } from '../../engine/character/rig';

export const STUDIO_FRAME_W = 64;
export const STUDIO_FRAME_H = 64;
export const STUDIO_FEET_X = 32;
export const STUDIO_FEET_Y = 58;
export const STUDIO_RIG_SCALE = 1.3;

export const ALL_ACTIONS: readonly PlayerAction[] = [
  'idle',
  'walk',
  'run',
  'jump',
  'runjump',
  'vibe',
  'sit',
  'sleep',
  'celebrate',
];

export const ALL_FACINGS: readonly Facing[] = [
  'up',
  'up-right',
  'right',
  'down-right',
  'down',
  'down-left',
  'left',
  'up-left',
];

export const ALL_HATS: readonly HatShape[] = ['none', 'beanie', 'cap', 'flower'];

export const OUTFIT_SWATCHES: readonly string[] = [
  ART_PALETTE.shirt.base,
  ART_PALETTE.swatch.rust,
  ART_PALETTE.swatch.mustard,
  ART_PALETTE.swatch.sage,
  ART_PALETTE.swatch.berry,
  ART_PALETTE.swatch.cream,
];

export interface RenderedFrameBuffer {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  pose: Pose;
  mirrored: boolean;
  joints: ReturnType<typeof jointsOf>;
}

/** Merge a base pose with partial overrides, preserving nested elbow tuple edits cleanly. */
export function mergePose(base: Pose, override?: Partial<Pose>): Pose {
  if (!override) return base;
  return {
    ...base,
    ...override,
    ...(override.elbows || base.elbows
      ? { elbows: override.elbows ?? base.elbows }
      : {}),
  };
}

/** Render a single character frame into a 64x64 RGBA buffer, applying horizontal mirror for left facings. */
export function renderFrameBuffer(
  action: PlayerAction,
  facing: Facing,
  frameIndex: number,
  colorHex: string | undefined,
  hatId: HatShape,
  poseOverride?: Partial<Pose>
): RenderedFrameBuffer {
  const view = viewOf(facing);
  const mirrored = mirrorOf(facing);
  const total = CLIPS[action].frames;
  const idx = ((frameIndex % total) + total) % total;
  const pose = mergePose(poseFor(action, view, idx), poseOverride);
  const look = lookFor(colorHex, hatId);
  const p = renderPose(pose, look, STUDIO_RIG_SCALE);
  const joints = jointsOf(pose);

  const rgba = new Uint8ClampedArray(STUDIO_FRAME_W * STUDIO_FRAME_H * 4);
  for (let k = 0; k < p.n; k++) {
    const lx = mirrored ? -p.xs[k] : p.xs[k];
    const x = STUDIO_FEET_X + lx;
    const y = STUDIO_FEET_Y + p.ys[k];
    if (x < 0 || y < 0 || x >= STUDIO_FRAME_W || y >= STUDIO_FRAME_H) continue;
    const c = p.color[k];
    const o = (y * STUDIO_FRAME_W + x) * 4;
    rgba[o] = (c >>> 16) & 255;
    rgba[o + 1] = (c >>> 8) & 255;
    rgba[o + 2] = c & 255;
    rgba[o + 3] = 255;
  }

  return { width: STUDIO_FRAME_W, height: STUDIO_FRAME_H, rgba, pose, mirrored, joints };
}

/** Paint or erase a pixel (with optional horizontal mirror) on a cloned RGBA buffer. */
export function applyPixelEdit(
  rgba: Uint8ClampedArray,
  x: number,
  y: number,
  hexColor: string | null,
  mirrorX = false,
  width = STUDIO_FRAME_W,
  height = STUDIO_FRAME_H
): Uint8ClampedArray {
  const next = new Uint8ClampedArray(rgba);
  const paintAt = (px: number, py: number) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    const o = (py * width + px) * 4;
    if (hexColor === null) {
      next[o] = 0;
      next[o + 1] = 0;
      next[o + 2] = 0;
      next[o + 3] = 0;
      return;
    }
    const parsed = parseInt(hexColor.replace(/^#/, ''), 16);
    if (Number.isNaN(parsed)) return;
    next[o] = (parsed >>> 16) & 255;
    next[o + 1] = (parsed >>> 8) & 255;
    next[o + 2] = parsed & 255;
    next[o + 3] = 255;
  };
  paintAt(x, y);
  if (mirrorX) {
    paintAt(width - 1 - x, y);
  }
  return next;
}

/** Read a `#rrggbb` hex string at `(x, y)`, or `null` if transparent/out of bounds. */
export function readPixelHex(
  rgba: Uint8ClampedArray,
  x: number,
  y: number,
  width = STUDIO_FRAME_W,
  height = STUDIO_FRAME_H
): string | null {
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const o = (y * width + x) * 4;
  if (rgba[o + 3] === 0) return null;
  const hex = ((rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2]).toString(16).padStart(6, '0');
  return `#${hex}`;
}

/** Convert a 2D canvas pixel drag delta into pre-yaw pose-space `(dx, dyPose, dz)` deltas. */
export function screenDeltaToPoseDelta(
  dxPx: number,
  dyPx: number,
  zoom: number,
  yaw: number,
  mirrored: boolean
): { dx: number; dy: number; dz: number } {
  const scale = zoom * STUDIO_RIG_SCALE;
  const wx = (mirrored ? -1 : 1) * (dxPx / scale);
  const dy = dyPx / scale;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  return {
    dx: wx * cy,
    dy,
    dz: -wx * sy,
  };
}

/** Unique `#rrggbb` swatches from a `CharacterLook` so pixel edits stay in-palette. */
export function paletteSwatchesOf(look: CharacterLook): string[] {
  const seen = new Set<number>();
  const add = (c: number) => {
    seen.add(c);
  };
  add(look.ink);
  for (const ramp of [look.skin, look.shirt, look.pants, look.shoes, look.hair, look.hatMain, look.hatAccent, look.hatTrim]) {
    for (const c of ramp) add(c);
  }
  return Array.from(seen, (c) => `#${c.toString(16).padStart(6, '0')}`);
}

function roundPoseObject(pose: Partial<Pose>): Record<string, unknown> {
  const round = (n: number) => Math.round(n * 100) / 100;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(pose)) {
    if (v === undefined) continue;
    if (typeof v === 'number') out[k] = round(v);
    else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        Array.isArray(item) ? item.map((n) => (typeof n === 'number' ? round(n) : n)) : typeof item === 'number' ? round(item) : item
      );
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** Format a pose (or partial override) as a compact TypeScript snippet for pasting into `poses.ts`. */
export function formatPoseSnippet(pose: Partial<Pose>): string {
  return JSON.stringify(roundPoseObject(pose), null, 2);
}

/** Format all frame poses of a clip as a JSON array. */
export function formatAllFramesPoseSnippet(poses: Partial<Pose>[]): string {
  return JSON.stringify(poses.map(roundPoseObject), null, 2);
}

const POSE_NUMBER_KEYS = new Set<keyof Pose>([
  'lean',
  'leanDir',
  'crouch',
  'yaw',
  'turn',
  'shoulderRoll',
  'clavicle',
  'twist',
  'fx',
  'fy',
  'bx',
  'by',
  'ffx',
  'ffy',
  'fbx',
  'fby',
  'fz',
  'bz',
  'fzz',
  'bzz',
  'footYaw',
  'footSplay',
  'hy',
  'hx',
]);

const POSE_BOOL_KEYS = new Set<keyof Pose>(['depthDim', 'eyesClosed']);

function isFiniteV3(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function validatePoseObject(raw: unknown, prefix = ''): { ok: true; pose: Partial<Pose> } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: `${prefix}Pose JSON must be an object` };
  }

  const pose: Partial<Pose> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k as keyof Pose;
    if (POSE_NUMBER_KEYS.has(key)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        return { ok: false, error: `${prefix}"${k}" must be a finite number` };
      }
      (pose as Record<string, unknown>)[k] = v;
    } else if (POSE_BOOL_KEYS.has(key)) {
      if (typeof v !== 'boolean') {
        return { ok: false, error: `${prefix}"${k}" must be a boolean` };
      }
      (pose as Record<string, unknown>)[k] = v;
    } else if (key === 'footPitch') {
      if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        return { ok: false, error: `${prefix}"footPitch" must be [number, number]` };
      }
      pose.footPitch = [v[0], v[1]];
    } else if (key === 'elbows' || key === 'knees') {
      if (!Array.isArray(v) || v.length !== 2 || !isFiniteV3(v[0]) || !isFiniteV3(v[1])) {
        return { ok: false, error: `${prefix}"${k}" must be [[x, y, z], [x, y, z]]` };
      }
      pose[key] = [
        [v[0][0], v[0][1], v[0][2]],
        [v[1][0], v[1][1], v[1][2]],
      ];
    } else {
      return { ok: false, error: `${prefix}Unknown pose key "${k}"` };
    }
  }
  return { ok: true, pose };
}

/** Parse and validate a pose JSON string for live editing in Sprite Studio. */
export function parsePoseJson(text: string): { ok: true; pose: Partial<Pose> } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
  return validatePoseObject(raw);
}

/** Parse and validate a JSON array of frame poses for live editing in Sprite Studio. */
export function parseAllFramesPoseJson(
  text: string,
  expectedCount: number
): { ok: true; poses: Partial<Pose>[] } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: `Expected an array of ${expectedCount} frame poses` };
  }
  if (raw.length !== expectedCount) {
    return { ok: false, error: `Expected ${expectedCount} frame poses, got ${raw.length}` };
  }
  const poses: Partial<Pose>[] = [];
  for (let i = 0; i < raw.length; i++) {
    const res = validatePoseObject(raw[i], `Frame ${i}: `);
    if (!res.ok) return res;
    poses.push(res.pose);
  }
  return { ok: true, poses };
}
