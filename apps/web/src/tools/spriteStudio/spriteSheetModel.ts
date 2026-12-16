import type { Facing, PlayerAction } from '@lofi/shared';
import { ART_PALETTE, MAX_PICTURE_SIDE } from '@lofi/shared';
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

/**
 * Resize an RGBA pixel canvas from (srcW x srcH) to (destW x destH), anchoring
 * the source art bottom-center in the destination (matching pixFromRows bottom-align
 * convention). Newly exposed rows/columns are transparent; cropping removes from the
 * top/right/left edges. Resizing to the same size is an exact copy.
 */
export function resizeRgbaCanvas(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  destW: number,
  destH: number
): Uint8ClampedArray {
  const dest = new Uint8ClampedArray(destW * destH * 4);
  // Bottom-center anchor: src bottom row -> dest bottom row; src horizontally centered in dest.
  const offsetX = Math.floor((destW - srcW) / 2);
  const offsetY = destH - srcH;
  for (let sy = 0; sy < srcH; sy++) {
    const dy = sy + offsetY;
    if (dy < 0 || dy >= destH) continue;
    for (let sx = 0; sx < srcW; sx++) {
      const dx = sx + offsetX;
      if (dx < 0 || dx >= destW) continue;
      const si = (sy * srcW + sx) * 4;
      const di = (dy * destW + dx) * 4;
      dest[di] = rgba[si];
      dest[di + 1] = rgba[si + 1];
      dest[di + 2] = rgba[si + 2];
      dest[di + 3] = rgba[si + 3];
    }
  }
  return dest;
}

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

/** Render a single character frame into an RGBA buffer.
 * When frameW/frameH/feetX/feetY are omitted, uses the standard 64x64 constants,
 * preserving existing call-site behavior exactly.
 * When a larger/smaller canvas is requested, the rig is drawn with the feet anchor
 * kept horizontally centered and vertically inset 6px from the bottom, giving the rig
 * more room above/to the sides when the canvas grows. (Dev tool: simplest correct
 * behavior without corrupting pixels is the bar.) */
export function renderFrameBuffer(
  action: PlayerAction,
  facing: Facing,
  frameIndex: number,
  colorHex: string | undefined,
  hatId: HatShape,
  poseOverride?: Partial<Pose>,
  frameW = STUDIO_FRAME_W,
  frameH = STUDIO_FRAME_H,
  feetX = STUDIO_FEET_X,
  feetY = STUDIO_FEET_Y
): RenderedFrameBuffer {
  const view = viewOf(facing);
  const mirrored = mirrorOf(facing);
  const total = CLIPS[action].frames;
  const idx = ((frameIndex % total) + total) % total;
  const pose = mergePose(poseFor(action, view, idx), poseOverride);
  const look = lookFor(colorHex, hatId);
  const p = renderPose(pose, look, STUDIO_RIG_SCALE);
  const joints = jointsOf(pose);

  const rgba = new Uint8ClampedArray(frameW * frameH * 4);
  for (let k = 0; k < p.n; k++) {
    const lx = mirrored ? -p.xs[k] : p.xs[k];
    const x = feetX + lx;
    const y = feetY + p.ys[k];
    if (x < 0 || y < 0 || x >= frameW || y >= frameH) continue;
    const c = p.color[k];
    const o = (y * frameW + x) * 4;
    rgba[o] = (c >>> 16) & 255;
    rgba[o + 1] = (c >>> 8) & 255;
    rgba[o + 2] = c & 255;
    rgba[o + 3] = 255;
  }

  return { width: frameW, height: frameH, rgba, pose, mirrored, joints };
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

// ─────────────────────────────────────────────────────────────────────────────
// NPC subject support
// ─────────────────────────────────────────────────────────────────────────────

import { renderDuckPixels } from '../../entities/DuckNpc';
import { renderFrogPixels } from '../../entities/FrogNpc';
import { renderBirdPixels } from '../../entities/BirdNpc';
import { renderOwlPixels } from '../../entities/OwlNpc';
import type { DuckPose } from '../../systems/npc/duckNpc';
import type { FrogPose } from '../../systems/npc/frogNpc';
import type { BirdSpecies, BirdPose } from '../../systems/npc/birdNpc';
import type { OwlPose } from '../../systems/npc/owlNpc';

export type NpcKind = 'duck' | 'frog' | 'bird' | 'owl';

export type DuckSpecies = 'drake' | 'hen';

export const NPC_POSES: {
  duck: readonly DuckPose[];
  frog: readonly FrogPose[];
  bird: readonly BirdPose[];
  owl: readonly OwlPose[];
} = {
  duck: ['swim', 'paddle', 'dabble', 'sleep', 'stand', 'idle', 'preen', 'walk1', 'walk2', 'walk3', 'walk4'],
  frog: ['sit', 'croak', 'crouch', 'leap', 'swim'],
  bird: ['stand', 'peck', 'tug', 'flyUp', 'flyDown', 'sleep'],
  owl: ['front', 'side', 'blink'],
};

export const NPC_SPECIES: {
  duck: readonly DuckSpecies[];
  frog: null;
  bird: readonly BirdSpecies[];
  owl: null;
} = {
  duck: ['drake', 'hen'],
  frog: null,
  bird: ['sparrow', 'robin'],
  owl: null,
};

export type NpcPoseFor<K extends NpcKind> =
  K extends 'duck' ? DuckPose :
  K extends 'frog' ? FrogPose :
  K extends 'bird' ? BirdPose :
  K extends 'owl' ? OwlPose :
  never;

export type NpcSpeciesFor<K extends NpcKind> =
  K extends 'duck' ? DuckSpecies :
  K extends 'bird' ? BirdSpecies :
  null;

/** Build the per-frame pixel-override key for an NPC frame. */
export function npcFrameKey(kind: NpcKind, species: string | null, pose: string): string {
  return `npc:${kind}:${species ?? ''}:${pose}`;
}

export interface RenderedNpcFrameBuffer {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

/** Render one NPC pose into an RGBA buffer.
 * When destW/destH are omitted the NPC's native dimensions are used (existing behavior).
 * When a different size is requested, the native art is composed into the new canvas via
 * resizeRgbaCanvas (bottom-center anchor, transparent fill for new area, crop for shrink). */
export function renderNpcFrameBuffer(kind: NpcKind, species: string | null, pose: string, destW?: number, destH?: number): RenderedNpcFrameBuffer {
  let pix;
  switch (kind) {
    case 'duck':
      pix = renderDuckPixels((species ?? 'drake') as DuckSpecies, pose as DuckPose);
      break;
    case 'frog':
      pix = renderFrogPixels(pose as FrogPose);
      break;
    case 'bird':
      pix = renderBirdPixels((species ?? 'sparrow') as BirdSpecies, pose as BirdPose);
      break;
    case 'owl':
      pix = renderOwlPixels(pose as OwlPose);
      break;
  }
  const nativeRgba = new Uint8ClampedArray(pix.data);
  if (destW === undefined && destH === undefined) {
    return { width: pix.w, height: pix.h, rgba: nativeRgba };
  }
  const w = destW ?? pix.w;
  const h = destH ?? pix.h;
  return { width: w, height: h, rgba: resizeRgbaCanvas(nativeRgba, pix.w, pix.h, w, h) };
}

/** Serialize an RGBA buffer to a pretty-printed JSON array of rows.
 *  Each cell is `"#rrggbb"` for opaque pixels (alpha > 0) or `null` for transparent (alpha === 0).
 */
export function formatPixelsJson(rgba: Uint8ClampedArray, width: number, height: number): string {
  const rows: Array<Array<string | null>> = [];
  for (let y = 0; y < height; y++) {
    const row: Array<string | null> = [];
    for (let x = 0; x < width; x++) {
      row.push(readPixelHex(rgba, x, y, width, height));
    }
    rows.push(row);
  }
  return JSON.stringify(rows, null, 2);
}

/** Parse a pixel-data JSON string (array of rows, each cell `"#rrggbb"` or `null`) back into an RGBA buffer.
 *  Validates: valid JSON, correct row count, correct column count per row, valid hex strings.
 */
export function parsePixelsJson(
  text: string,
  width: number,
  height: number
): { ok: true; rgba: Uint8ClampedArray } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: `Expected an array of ${height} rows` };
  }
  if (raw.length !== height) {
    return { ok: false, error: `Expected ${height} rows, got ${raw.length}` };
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = raw[y];
    if (!Array.isArray(row)) {
      return { ok: false, error: `Row ${y}: expected an array of ${width} cells` };
    }
    if (row.length !== width) {
      return { ok: false, error: `Row ${y}: expected ${width} cells, got ${row.length}` };
    }
    for (let x = 0; x < width; x++) {
      const cell = row[x];
      if (cell === null) {
        // transparent — already zero from Uint8ClampedArray init
        continue;
      }
      if (typeof cell !== 'string' || !/^#[0-9a-f]{6}$/i.test(cell)) {
        return { ok: false, error: `Row ${y}, col ${x}: expected "#rrggbb" or null, got ${JSON.stringify(cell)}` };
      }
      const parsed = parseInt(cell.slice(1), 16);
      const o = (y * width + x) * 4;
      rgba[o] = (parsed >>> 16) & 255;
      rgba[o + 1] = (parsed >>> 8) & 255;
      rgba[o + 2] = parsed & 255;
      rgba[o + 3] = 255;
    }
  }
  return { ok: true, rgba };
}

/** Like `parsePixelsJson`, but the size comes from the JSON itself: rows are the height, cells per row the width. */
export function parseSizedPixelsJson(
  text: string
): { ok: true; rgba: Uint8ClampedArray; width: number; height: number } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
  if (!Array.isArray(raw) || !Array.isArray(raw[0]) || raw[0].length === 0) {
    return { ok: false, error: 'Expected an array of rows, each a non-empty array of cells' };
  }
  const width = raw[0].length;
  const height = raw.length;
  if (width > MAX_PICTURE_SIDE || height > MAX_PICTURE_SIDE) {
    return { ok: false, error: `At most ${MAX_PICTURE_SIDE} × ${MAX_PICTURE_SIDE}` };
  }
  const parsed = parsePixelsJson(text, width, height);
  return parsed.ok ? { ...parsed, width, height } : parsed;
}

/**
 * Compute a sensible feetX/feetY anchor for the player rig when the canvas has been
 * resized away from the native STUDIO_FRAME_W × STUDIO_FRAME_H.
 *
 * Rules:
 * - feetX is horizontally centered in the new canvas.
 * - feetY preserves the same distance from the bottom edge that the native anchor uses
 *   (STUDIO_FRAME_H - STUDIO_FEET_Y = 6 px), so the character "stands on the floor"
 *   regardless of canvas height.
 */
export function computePlayerFeetAnchor(newW: number, newH: number): { feetX: number; feetY: number } {
  const bottomInset = STUDIO_FRAME_H - STUDIO_FEET_Y; // 6 px in native 64-tall frame
  return {
    feetX: Math.round(newW / 2),
    feetY: newH - bottomInset,
  };
}

/**
 * Returns true when `rgba` has the exact length needed for a `frameW × frameH` RGBA buffer.
 * Use this before passing data to `new ImageData(...)` to avoid a RangeError.
 */
export function isValidRgbaLength(rgba: Uint8ClampedArray, frameW: number, frameH: number): boolean {
  return rgba.length === frameW * frameH * 4;
}

// ─────────────────────────────────────────────────────────────────────────────
// Row-art conversion (for saving NPC pixels as a `visual.kind: "pixels"` asset)
// ─────────────────────────────────────────────────────────────────────────────

export const LEGEND_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

let paletteEntries: Array<{ name: string; rgb: [number, number, number] }> | null = null;

function nearestPaletteName(r: number, g: number, b: number): string {
  paletteEntries ??= Object.entries(ART_PALETTE).flatMap(([group, tones]) =>
    Object.entries(tones as Record<string, string>).map(([tone, hex]) => {
      const n = parseInt(hex.slice(1), 16);
      return { name: `${group}.${tone}`, rgb: [(n >>> 16) & 255, (n >>> 8) & 255, n & 255] as [number, number, number] };
    })
  );
  let best = paletteEntries[0]!;
  let bestDist = Infinity;
  for (const entry of paletteEntries) {
    const d = (entry.rgb[0] - r) ** 2 + (entry.rgb[1] - g) ** 2 + (entry.rgb[2] - b) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = entry;
    }
  }
  return best.name;
}

/** Convert an RGBA buffer into row-strings + a palette-name color map, snapping each opaque pixel to its
 *  nearest ART_PALETTE color (squared RGB distance). Letters are assigned in order of first appearance. */
export function rgbaToPixelRowsAndPalette(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { rows: string[]; colors: Record<string, string> } {
  const letterOf = new Map<string, string>();
  const colors: Record<string, string> = {};
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (rgba[o + 3] === 0) {
        row += '.';
        continue;
      }
      const name = nearestPaletteName(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!);
      let letter = letterOf.get(name);
      if (!letter) {
        letter = LEGEND_CHARS[letterOf.size];
        if (!letter) throw new Error(`More than ${LEGEND_CHARS.length} distinct colors in one picture`);
        letterOf.set(name, letter);
        colors[letter] = name;
      }
      row += letter;
    }
    rows.push(row);
  }
  return { rows, colors };
}
