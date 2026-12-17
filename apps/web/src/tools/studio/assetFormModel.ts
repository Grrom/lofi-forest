import { woodWall } from '../../engine/art/woodWalls';
import { bush } from '../../engine/art/bushes';
import { tallGrass } from '../../engine/art/tallGrass';
import { cottage } from '../../engine/art/house';
import { boulder } from '../../engine/art/boulders';
import type { PixelsVisual } from '@lofi/shared';
import {
  ART_PALETTE,
  ASSET_CATEGORIES,
  validateAssetDef,
  type AssetCategory,
  type AssetDef,
  type AssetLight,
  type AssetLightKind,
  type CollisionPoint,
  type EmitterGate,
  type EmitterKind,
  type ValidationResult,
} from '@lofi/shared';
import { Pix } from '../../engine/art/pix';
import * as propsArt from '../../engine/art/props';
import * as tilesArt from '../../engine/art/tiles';
import { renderCanopy, renderTrunk, type TreePixels } from '../../engine/trees/treeArt';
import { applyPixelEdit } from '../spriteStudio/spriteSheetModel';

export const STUDIO_SAVE_ENDPOINT = '/__studio/save';
export const STUDIO_DELETE_ENDPOINT = '/__studio/delete';

/** The collision box and sort row, as typed. */
export type ShapeFields = Pick<
  AssetFormState,
  'baseY' | 'hasCollision' | 'collisionX' | 'collisionY' | 'collisionW' | 'collisionH' | 'collisionPoints'
>;

/** A look with nothing set yet. An empty `baseY` sorts on the bottom of the picture. */
export const BLANK_SHAPE: ShapeFields = {
  baseY: '',
  hasCollision: false,
  collisionX: '0',
  collisionY: '0',
  collisionW: '32',
  collisionH: '32',
};

/** The look a picture belongs to, for assets whose looks each have their own collision box. */
export function lookOfPicture(name: string | undefined): string | null {
  return /^tree:([a-z]+):\d+:trunk$/.exec(name ?? '')?.[1] ?? null;
}

export interface AssetFormState {
  variants?: Record<string, ShapeFields>;
  schemaVersion: number;
  id: string;
  name: string;
  category: AssetCategory;
  visualKind: 'procedural' | 'png' | 'pixels';
  /** The drawing of a `pixels` asset; edited as JSON, so the form carries it unchanged. */
  pixels?: PixelsVisual;
  generator: string;
  pngSrc: string;
  pngFrameW: string;
  pngFrameH: string;
  pngFrames: string;
  sizeW: string;
  sizeH: string;
  baseY: string;
  gid: string;
  hasCollision: boolean;
  collisionX: string;
  collisionY: string;
  collisionW: string;
  collisionH: string;
  /** A free-form outline; absent while the area is a box. */
  collisionPoints?: CollisionPoint[];
  sittable: boolean;
  toggleable: boolean;
  hasEmitter: boolean;
  emitterKind: EmitterKind;
  emitterRadius: string;
  emitterFalloff: string;
  emitterVolume: string;
  emitterPan: string;
  emitterVariationOffset: string;
  emitterVariationPitch: string;
  emitterSrc: string;
  /** Not editable in the form; carried through so saving keeps it. */
  emitterGatedBy?: EmitterGate;
  lights: AssetLightFormRow[];
  biomeUnlockId: string;
  cabinPlaceable: boolean;
  translucent?: boolean;
  castsShadow?: boolean;
  footstep?: AssetDef['footstep'];
  walkSpeed?: number;
}

export interface AssetLightFormRow {
  kind: AssetLightKind;
  x: string;
  y: string;
  radius: string;
  color: string;
  intensity: string;
  spillDx: string;
  spillDy: string;
  flicker: string;
  shadowWeight: string;
}

export function createDefaultLightRow(w = 32, h = 32): AssetLightFormRow {
  return {
    kind: 'point',
    x: String(Math.round(w / 2)),
    y: String(Math.round(h / 2)),
    radius: '64',
    color: ART_PALETTE.light.bloom,
    intensity: '1',
    spillDx: '',
    spillDy: '',
    flicker: '0.15',
    shadowWeight: '1',
  };
}

export interface PaletteSwatch {
  group: string;
  name: string;
  hex: string;
}

export interface PixelBuffer {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

/** Unique color swatches derived from `@lofi/shared`'s `ART_PALETTE`. */
export const ASSET_PALETTE_SWATCHES: readonly PaletteSwatch[] = (() => {
  const seen = new Set<string>();
  const list: PaletteSwatch[] = [];
  for (const [group, ramp] of Object.entries(ART_PALETTE)) {
    for (const [name, rawHex] of Object.entries(ramp as Record<string, string>)) {
      const hex = rawHex.toLowerCase();
      if (seen.has(hex)) continue;
      seen.add(hex);
      list.push({ group, name, hex });
    }
  }
  return list;
})();

/** Normalized lowercase `#rrggbb` set of every allowed color from `ART_PALETTE`. */
export const ALLOWED_PALETTE_HEXES: ReadonlySet<string> = new Set(
  ASSET_PALETTE_SWATCHES.map((swatch) => swatch.hex)
);

/** Returns true only when `hex` matches a color in `@lofi/shared`'s `ART_PALETTE`. */
export function isAllowedPaletteColor(hex: string): boolean {
  return ALLOWED_PALETTE_HEXES.has(hex.trim().toLowerCase());
}

/** Build the default public URL path for a PNG asset's sprite file. */
export function defaultPngSrc(category: AssetCategory, id: string): string {
  const safeId = id.trim() || 'new_asset';
  return `/assets/defs/${category}/${safeId}/${safeId}.png`;
}

/** Relative path under `public/assets/` for an asset's `asset.json`. */
export function assetJsonRelPath(category: AssetCategory, id: string): string {
  return `defs/${category}/${id}/asset.json`;
}

/** Relative path under `public/assets/` for an asset's PNG file. */
export function assetPngRelPath(
  category: AssetCategory,
  id: string,
  pngSrc?: string
): string {
  const trimmed = pngSrc?.trim() ?? '';
  if (trimmed.startsWith('/assets/') && trimmed.length > '/assets/'.length) {
    return trimmed.slice('/assets/'.length);
  }
  return `defs/${category}/${id}/${id}.png`;
}

/** Create a fresh draft form for creating a new PNG asset. */
export function createEmptyAssetForm(
  id = '',
  category: AssetCategory = 'prop'
): AssetFormState {
  return {
    schemaVersion: 1,
    id,
    name: '',
    category,
    visualKind: 'png',
    generator: '',
    pngSrc: defaultPngSrc(category, id),
    pngFrameW: '32',
    pngFrameH: '32',
    pngFrames: '',
    sizeW: '32',
    sizeH: '32',
    baseY: '32',
    gid: '',
    hasCollision: false,
    collisionX: '0',
    collisionY: '0',
    collisionW: '32',
    collisionH: '32',
    sittable: false,
    toggleable: false,
    hasEmitter: false,
    emitterKind: 'loop',
    emitterRadius: '160',
    emitterFalloff: '1',
    emitterVolume: '0.8',
    emitterPan: '0.5',
    emitterVariationOffset: '0',
    emitterVariationPitch: '0',
    emitterSrc: '',
    lights: [],
    biomeUnlockId: '',
    cabinPlaceable: false,
  };
}

/** Convert a validated `AssetDef` into editable `AssetFormState`. */
export function defToForm(def: AssetDef): AssetFormState {
  const visual = def.visual;
  return {
    schemaVersion: def.schemaVersion,
    id: def.id,
    name: def.name,
    category: def.category,
    visualKind: visual.kind,
    ...(visual.kind === 'pixels' ? { pixels: visual } : {}),
    generator: visual.kind === 'procedural' ? visual.generator : '',
    pngSrc: visual.kind === 'png' ? visual.src : defaultPngSrc(def.category, def.id),
    pngFrameW: visual.kind === 'png' ? String(visual.frameW) : String(def.size.w),
    pngFrameH: visual.kind === 'png' ? String(visual.frameH) : String(def.size.h),
    pngFrames:
      visual.kind === 'png' && visual.frames !== undefined ? String(visual.frames) : '',
    sizeW: String(def.size.w),
    sizeH: String(def.size.h),
    baseY: String(def.baseY),
    gid: def.gid !== undefined ? String(def.gid) : '',
    ...(def.variants
      ? {
          variants: Object.fromEntries(
            Object.entries(def.variants).map(([look, v]) => [
              look,
              {
                baseY: v.baseY !== undefined ? String(v.baseY) : '',
                hasCollision: v.collision !== undefined,
                collisionX: String(v.collision?.x ?? 0),
                collisionY: String(v.collision?.y ?? 0),
                collisionW: String(v.collision?.w ?? 32),
                collisionH: String(v.collision?.h ?? 32),
                collisionPoints: v.collision?.points,
              },
            ])
          ),
        }
      : {}),
    hasCollision: def.collision !== undefined,
    collisionX: def.collision ? String(def.collision.x) : '0',
    collisionY: def.collision ? String(def.collision.y) : '0',
    collisionW: def.collision ? String(def.collision.w) : String(def.size.w),
    collisionH: def.collision ? String(def.collision.h) : String(def.size.h),
    collisionPoints: def.collision?.points,
    sittable: Boolean(def.interaction?.sittable),
    toggleable: Boolean(def.interaction?.toggleable),
    hasEmitter: def.emitter !== undefined,
    emitterKind: def.emitter?.kind ?? 'loop',
    emitterRadius: def.emitter ? String(def.emitter.radius) : '160',
    emitterFalloff: def.emitter ? String(def.emitter.falloff) : '1',
    emitterVolume: def.emitter ? String(def.emitter.volume) : '0.8',
    emitterPan: def.emitter ? String(def.emitter.pan) : '0.5',
    emitterVariationOffset: def.emitter ? String(def.emitter.variation.offset) : '0',
    emitterVariationPitch: def.emitter ? String(def.emitter.variation.pitch) : '0',
    emitterSrc: def.emitter?.src ?? '',
    emitterGatedBy: def.emitter?.gatedBy,
    lights: (def.lights ?? []).map((l) => ({
      kind: l.kind,
      x: String(l.x),
      y: String(l.y),
      radius: String(l.radius),
      color: l.color ?? '',
      intensity: l.intensity !== undefined ? String(l.intensity) : '',
      spillDx: l.spillDx !== undefined ? String(l.spillDx) : '',
      spillDy: l.spillDy !== undefined ? String(l.spillDy) : '',
      flicker: l.flicker !== undefined ? String(l.flicker) : '',
      shadowWeight: l.shadowWeight !== undefined ? String(l.shadowWeight) : '',
    })),
    biomeUnlockId: def.biomeUnlockId ?? '',
    cabinPlaceable: Boolean(def.cabinPlaceable),
    translucent: def.translucent,
    castsShadow: def.castsShadow,
    footstep: def.footstep,
    walkSpeed: def.walkSpeed,
  };
}

function parseRequiredNum(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  return Number(trimmed);
}

function parseOptionalNum(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  return Number(trimmed);
}

/** Convert `AssetFormState` back into an `AssetDef` candidate object for validation and saving. */
export function formToDef(form: AssetFormState): AssetDef {
  const id = form.id.trim();
  const name = form.name.trim();
  const gid = parseOptionalNum(form.gid);
  const pngFrames = parseOptionalNum(form.pngFrames);
  const biomeUnlockId = form.biomeUnlockId.trim();
  const emitterSrc = form.emitterSrc.trim();

  const visual =
    form.visualKind === 'pixels'
      ? form.pixels!
      : form.visualKind === 'procedural'
      ? {
          kind: 'procedural' as const,
          generator: form.generator,
        }
      : {
          kind: 'png' as const,
          src: form.pngSrc.trim(),
          ...(pngFrames !== undefined ? { frames: pngFrames } : {}),
          frameW: parseRequiredNum(form.pngFrameW) as number,
          frameH: parseRequiredNum(form.pngFrameH) as number,
        };

  const variants = form.variants
    ? Object.fromEntries(
        Object.entries(form.variants).map(([look, v]) => [
          look,
          {
            ...(v.baseY.trim() !== '' ? { baseY: Number(v.baseY) } : {}),
            ...(v.hasCollision
              ? {
                  collision: {
                    x: parseRequiredNum(v.collisionX) as number,
                    y: parseRequiredNum(v.collisionY) as number,
                    w: parseRequiredNum(v.collisionW) as number,
                    h: parseRequiredNum(v.collisionH) as number,
                    ...(v.collisionPoints ? { points: v.collisionPoints } : {}),
                  },
                }
              : {}),
          },
        ])
      )
    : undefined;

  const hasInteraction = form.sittable || form.toggleable;
  const interaction = hasInteraction
    ? {
        ...(form.sittable ? { sittable: true } : {}),
        ...(form.toggleable ? { toggleable: true } : {}),
      }
    : undefined;

  const collision = form.hasCollision
    ? {
        x: parseRequiredNum(form.collisionX) as number,
        y: parseRequiredNum(form.collisionY) as number,
        w: parseRequiredNum(form.collisionW) as number,
        h: parseRequiredNum(form.collisionH) as number,
        ...(form.collisionPoints ? { points: form.collisionPoints } : {}),
      }
    : undefined;

  const emitter = form.hasEmitter
    ? {
        kind: form.emitterKind,
        radius: parseRequiredNum(form.emitterRadius) as number,
        falloff: parseRequiredNum(form.emitterFalloff) as number,
        volume: parseRequiredNum(form.emitterVolume) as number,
        pan: parseRequiredNum(form.emitterPan) as number,
        variation: {
          offset: parseRequiredNum(form.emitterVariationOffset) as number,
          pitch: parseRequiredNum(form.emitterVariationPitch) as number,
        },
        ...(emitterSrc ? { src: emitterSrc } : {}),
        ...(form.emitterGatedBy ? { gatedBy: form.emitterGatedBy } : {}),
      }
    : undefined;

  const lights: AssetLight[] | undefined =
    form.lights.length > 0
      ? form.lights.map((row) => {
          const color = row.color.trim();
          const intensity = parseOptionalNum(row.intensity);
          const spillDx = parseOptionalNum(row.spillDx);
          const spillDy = parseOptionalNum(row.spillDy);
          const flicker = parseOptionalNum(row.flicker);
          const shadowWeight = parseOptionalNum(row.shadowWeight);
          return {
            kind: row.kind,
            x: parseRequiredNum(row.x) as number,
            y: parseRequiredNum(row.y) as number,
            radius: parseRequiredNum(row.radius) as number,
            ...(color !== '' ? { color } : {}),
            ...(intensity !== undefined ? { intensity } : {}),
            ...(spillDx !== undefined ? { spillDx } : {}),
            ...(spillDy !== undefined ? { spillDy } : {}),
            ...(flicker !== undefined ? { flicker } : {}),
            ...(shadowWeight !== undefined ? { shadowWeight } : {}),
          };
        })
      : undefined;

  return {
    schemaVersion: form.schemaVersion,
    id,
    name,
    category: form.category,
    visual,
    baseY: parseRequiredNum(form.baseY) as number,
    size: {
      w: parseRequiredNum(form.sizeW) as number,
      h: parseRequiredNum(form.sizeH) as number,
    },
    ...(gid !== undefined ? { gid } : {}),
    ...(collision !== undefined ? { collision } : {}),
    ...(variants !== undefined ? { variants } : {}),
    ...(interaction !== undefined ? { interaction } : {}),
    ...(emitter !== undefined ? { emitter } : {}),
    ...(lights !== undefined ? { lights } : {}),
    ...(biomeUnlockId !== '' ? { biomeUnlockId } : {}),
    ...(form.cabinPlaceable ? { cabinPlaceable: true } : {}),
    ...(form.translucent !== undefined ? { translucent: form.translucent } : {}),
    ...(form.castsShadow !== undefined ? { castsShadow: form.castsShadow } : {}),
    ...(form.footstep ? { footstep: form.footstep } : {}),
    ...(form.walkSpeed !== undefined ? { walkSpeed: form.walkSpeed } : {}),
  };
}

/** Validate `AssetFormState` using the shared `@lofi/shared` validator. */
export function validateAssetForm(form: AssetFormState): ValidationResult<AssetDef> {
  return validateAssetDef(formToDef(form));
}

/**
 * Check whether saving `id` would collide with an existing catalog asset.
 * When editing an existing asset (`editingOriginalId` is set), keeping its own
 * id is allowed even if its category changes.
 */
export function hasAssetIdConflict(
  id: string,
  existingIds: ReadonlySet<string>,
  editingOriginalId: string | null
): boolean {
  if (!existingIds.has(id)) return false;
  return editingOriginalId === null || id !== editingOriginalId;
}

/** Build a duplicated draft form with a unique slug id and cleared `gid`. */
export function duplicateAssetForm(
  source: AssetDef,
  existingIds: ReadonlySet<string>
): AssetFormState {
  const base = `${source.id}_copy`;
  let candidate = base;
  let index = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}_${index}`;
    index++;
  }

  const form = defToForm(source);
  form.id = candidate;
  form.name = `${source.name} Copy`;
  form.gid = '';
  if (form.visualKind === 'png') {
    form.pngSrc = defaultPngSrc(form.category, candidate);
  }
  return form;
}

/** Group catalog assets by `ASSET_CATEGORIES` order. */
export function groupAssetsByCategory(
  assets: readonly AssetDef[]
): Array<{ category: AssetCategory; assets: AssetDef[] }> {
  const buckets = new Map<AssetCategory, AssetDef[]>();
  for (const cat of ASSET_CATEGORIES) {
    buckets.set(cat, []);
  }
  for (const asset of assets) {
    const list = buckets.get(asset.category);
    if (list) {
      list.push(asset);
    }
  }
  return ASSET_CATEGORIES.map((category) => ({
    category,
    assets: buckets.get(category) ?? [],
  })).filter((group) => group.assets.length > 0);
}

/**
 * Paint or erase a pixel on an asset RGBA buffer using `applyPixelEdit`,
 * rejecting any non-null color outside `@lofi/shared`'s `ART_PALETTE`.
 */
export function paintAssetPixel(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  hexColor: string | null,
  mirrorX = false
): { ok: true; rgba: Uint8ClampedArray } | { ok: false; error: string; rgba: Uint8ClampedArray } {
  if (hexColor === null) {
    return {
      ok: true,
      rgba: applyPixelEdit(rgba, x, y, null, mirrorX, width, height),
    };
  }
  const normalized = hexColor.trim().toLowerCase();
  if (!isAllowedPaletteColor(normalized)) {
    return {
      ok: false,
      error: `Color "${hexColor}" is not in ART_PALETTE`,
      rgba,
    };
  }
  return {
    ok: true,
    rgba: applyPixelEdit(rgba, x, y, normalized, mirrorX, width, height),
  };
}

/** Resize an RGBA buffer preserving overlapping top-left pixels. */
export function resizeRgbaBuffer(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const w = Math.max(1, Math.floor(dstW));
  const h = Math.max(1, Math.floor(dstH));
  const out = new Uint8ClampedArray(w * h * 4);
  const copyW = Math.min(srcW, w);
  const copyH = Math.min(srcH, h);
  for (let y = 0; y < copyH; y++) {
    const srcStart = y * srcW * 4;
    const dstStart = y * w * 4;
    out.set(src.subarray(srcStart, srcStart + copyW * 4), dstStart);
  }
  return out;
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 255;
  buf[offset + 1] = (value >>> 16) & 255;
  buf[offset + 2] = (value >>> 8) & 255;
  buf[offset + 3] = value & 255;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(4 + 4 + data.length + 4);
  writeU32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

/**
 * Pure PNG encoder (valid 8-bit RGBA PNG using uncompressed zlib stored blocks).
 * Works identically in Node, jsdom, and browser environments with zero dependencies.
 */
export function encodeRgbaToPngBytes(
  width: number,
  height: number,
  rgba: Uint8ClampedArray
): Uint8Array {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const rowBytes = 1 + w * 4;
  const raw = new Uint8Array(h * rowBytes);
  for (let y = 0; y < h; y++) {
    const rawOffset = y * rowBytes;
    raw[rawOffset] = 0; // filter type None
    const srcOffset = y * w * 4;
    const avail = Math.max(0, Math.min(w * 4, rgba.length - srcOffset));
    if (avail > 0) {
      raw.set(rgba.subarray(srcOffset, srcOffset + avail), rawOffset + 1);
    }
  }

  const maxBlock = 65535;
  const numBlocks = Math.max(1, Math.ceil(raw.length / maxBlock));
  const zlib = new Uint8Array(2 + numBlocks * 5 + raw.length + 4);
  zlib[0] = 0x78; // CMF: deflate, 32K window
  zlib[1] = 0x01; // FLG: fastest, FCHECK valid (0x7801 % 31 === 0)

  let zPos = 2;
  let rPos = 0;
  for (let blockIdx = 0; blockIdx < numBlocks; blockIdx++) {
    const remaining = raw.length - rPos;
    const blockLen = Math.min(maxBlock, remaining);
    const isFinal = blockIdx === numBlocks - 1;
    zlib[zPos++] = isFinal ? 0x01 : 0x00;
    zlib[zPos++] = blockLen & 255;
    zlib[zPos++] = (blockLen >>> 8) & 255;
    const nlen = (~blockLen) & 0xffff;
    zlib[zPos++] = nlen & 255;
    zlib[zPos++] = (nlen >>> 8) & 255;
    zlib.set(raw.subarray(rPos, rPos + blockLen), zPos);
    zPos += blockLen;
    rPos += blockLen;
  }
  writeU32BE(zlib, zPos, adler32(raw));

  const ihdrData = new Uint8Array(13);
  writeU32BE(ihdrData, 0, w);
  writeU32BE(ihdrData, 4, h);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  const ihdr = makePngChunk('IHDR', ihdrData);
  const idat = makePngChunk('IDAT', zlib);
  const iend = makePngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(PNG_SIGNATURE.length + ihdr.length + idat.length + iend.length);
  let pos = 0;
  out.set(PNG_SIGNATURE, pos);
  pos += PNG_SIGNATURE.length;
  out.set(ihdr, pos);
  pos += ihdr.length;
  out.set(idat, pos);
  pos += idat.length;
  out.set(iend, pos);
  return out;
}

/** Encode bytes to standard base64 without requiring Node `Buffer`. */
export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** Encode an RGBA pixel buffer directly to PNG base64. */
export function encodeRgbaToPngBase64(
  width: number,
  height: number,
  rgba: Uint8ClampedArray
): string {
  return bytesToBase64(encodeRgbaToPngBytes(width, height, rgba));
}

/** Validate PNG signature and read IHDR dimensions, or return `null` if invalid. */
export function parsePngDimensions(
  bytes: Uint8Array
): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }
  const type = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (type !== 'IHDR') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

function cropTreePixels(tree: TreePixels): Pix {
  const whole = new Pix(tree.w, tree.h);
  whole.data.set(tree.rgba);
  return whole.crop((tree.w - tilesArt.TILE) >> 1, (tree.h - tilesArt.TILE) >> 1, tilesArt.TILE, tilesArt.TILE);
}

const PROCEDURAL_PIX_MAP: Readonly<Record<string, () => Pix>> = {
  'proc:grass_0': () => tilesArt.grass(0),
  'proc:grass_1': () => tilesArt.grassFlowers(0),
  'proc:dirt_path': () => tilesArt.dirt(0),
  'proc:sand_path': () => tilesArt.sand(0),
  'proc:stepping_stone': () => tilesArt.steppingStone(0),
  'proc:wall_wood': () => woodWall('wall_wood'),
  'proc:wall_wood_window': () => woodWall('wall_wood_window'),
  'proc:wall_wood_low': () => woodWall('wall_wood_low'),
  'proc:bush': () => bush(0, 0),
  'proc:tall_grass': () => tallGrass(0, 0),
  'proc:bush_medium': () => bush(0, 0, 'medium'),
  'proc:bush_large': () => bush(0, 0, 'large'),
  'proc:boulder_small': () => boulder('small'),
  'proc:boulder_medium': () => boulder('medium'),
  'proc:boulder_large': () => boulder('large'),
  'proc:cottage': () => cottage(),
  'proc:water_0': () => tilesArt.water(0, 0),
  'proc:water_1': () => tilesArt.water(0, 4),
  'proc:wooden_floor': () => tilesArt.woodenFloor(0),
  'proc:wall': () => tilesArt.wall(0),
  'proc:door': () => tilesArt.door(),
  'proc:tree_trunk': () => cropTreePixels(renderTrunk('oak', 0)),
  'proc:tree_canopy': () => cropTreePixels(renderCanopy('oak', 0, 0, 0)),
  'proc:log_seat': () => propsArt.logSeat(),
  'proc:stool': () => propsArt.stool(),
  'proc:bench': () => propsArt.bench(),
  'proc:campfire': () => propsArt.campfire(0),
  'proc:pier_planks': () => tilesArt.pier(0),
  'proc:rug': () => tilesArt.rug(0),
  'proc:flower': () => propsArt.flower(0, 0),
};

/** Render a procedural asset generator to an RGBA buffer without Pixi. */
export function renderProceduralPreview(generator: string): PixelBuffer | null {
  const make = PROCEDURAL_PIX_MAP[generator];
  if (!make) return null;
  const pix = make();
  return {
    width: pix.w,
    height: pix.h,
    rgba: new Uint8ClampedArray(pix.data),
  };
}

async function postStudioJson(
  fetchFn: typeof fetch,
  endpoint: string,
  payload: unknown
): Promise<{ ok: true; status: number } | { ok: false; status: number; error: string }> {
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let parsedError: string | undefined;
  try {
    const json = (await res.json()) as { ok?: boolean; error?: string };
    if (typeof json.error === 'string') parsedError = json.error;
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: parsedError ?? `Request to ${endpoint} failed (HTTP ${res.status})`,
    };
  }
  return { ok: true, status: res.status };
}

export interface SaveAssetOptions {
  def: AssetDef;
  originalDef?: AssetDef | null;
  pngBase64?: string | null;
  fetchFn?: typeof fetch;
}

/**
 * Validate an `AssetDef` and persist its `asset.json` (and PNG if provided)
 * via `/__studio/save`. Cleans up old files if category or id changed.
 */
export async function saveAssetToStudio(
  options: SaveAssetOptions
): Promise<
  | { ok: true; savedPaths: string[]; def: AssetDef; warnings: string[] }
  | { ok: false; error: string }
> {
  const validated = validateAssetDef(options.def);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }

  const def = validated.value;
  const doFetch = options.fetchFn ?? fetch;
  const jsonPath = assetJsonRelPath(def.category, def.id);
  const savedPaths: string[] = [];
  let wrotePngPath: string | null = null;

  if (def.visual.kind === 'png' && options.pngBase64) {
    const pngPath = assetPngRelPath(def.category, def.id, def.visual.src);
    const pngRes = await postStudioJson(doFetch, STUDIO_SAVE_ENDPOINT, {
      path: pngPath,
      base64: options.pngBase64,
    });
    if (!pngRes.ok) {
      return { ok: false, error: pngRes.error };
    }
    savedPaths.push(pngPath);
    wrotePngPath = pngPath;
  }

  const jsonRes = await postStudioJson(doFetch, STUDIO_SAVE_ENDPOINT, {
    path: jsonPath,
    text: `${JSON.stringify(def, null, 2)}\n`,
  });
  if (!jsonRes.ok) {
    return { ok: false, error: jsonRes.error };
  }
  savedPaths.push(jsonPath);

  const warnings: string[] = [];
  if (options.originalDef) {
    const oldJsonPath = assetJsonRelPath(options.originalDef.category, options.originalDef.id);
    if (oldJsonPath !== jsonPath) {
      const delJsonRes = await postStudioJson(doFetch, STUDIO_DELETE_ENDPOINT, {
        path: oldJsonPath,
      });
      if (!delJsonRes.ok && delJsonRes.status !== 404) {
        warnings.push(`Could not remove old definition ${oldJsonPath}: ${delJsonRes.error}`);
      }
    }
    if (options.originalDef.visual.kind === 'png') {
      const oldPngPath = assetPngRelPath(
        options.originalDef.category,
        options.originalDef.id,
        options.originalDef.visual.src
      );
      if (wrotePngPath !== null && wrotePngPath !== oldPngPath) {
        const delPngRes = await postStudioJson(doFetch, STUDIO_DELETE_ENDPOINT, {
          path: oldPngPath,
        });
        if (!delPngRes.ok && delPngRes.status !== 404) {
          warnings.push(`Could not remove old PNG ${oldPngPath}: ${delPngRes.error}`);
        }
      }
    }
  }

  return { ok: true, savedPaths, def, warnings };
}

/** Delete an asset's `asset.json` (and its PNG if `visual.kind === 'png'`) via `/__studio/delete`. */
export async function deleteAssetFromStudio(
  def: AssetDef,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: true; deletedPaths: string[] } | { ok: false; error: string }> {
  const jsonPath = assetJsonRelPath(def.category, def.id);
  const jsonRes = await postStudioJson(fetchFn, STUDIO_DELETE_ENDPOINT, { path: jsonPath });
  if (!jsonRes.ok) {
    return { ok: false, error: jsonRes.error };
  }

  const deletedPaths = [jsonPath];
  if (def.visual.kind === 'png') {
    const pngPath = assetPngRelPath(def.category, def.id, def.visual.src);
    const pngRes = await postStudioJson(fetchFn, STUDIO_DELETE_ENDPOINT, { path: pngPath });
    if (pngRes.ok) {
      deletedPaths.push(pngPath);
    } else if (pngRes.status !== 404) {
      return { ok: false, error: pngRes.error };
    }
  }

  return { ok: true, deletedPaths };
}

/** `water:0:0 … water:3:7` style summary of set names, grouped by their first part. */
function describeSets(names: string[]): string {
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const head = name.split(':')[0]!;
    groups.set(head, [...(groups.get(head) ?? []), name]);
  }
  return Array.from(groups.values(), (g) =>
    g.length === 1 ? g[0] : `${g[0]} … ${g[g.length - 1]} (${g.length})`
  ).join(', ');
}

function describeArt(visual: AssetDef['visual']): string {
  if (visual.kind === 'png') return 'PNG file';
  if (visual.kind === 'procedural') return `drawn by code (${visual.generator})`;
  if (visual.behavior) {
    const names = Object.keys(visual.sets ?? {});
    return `${visual.behavior}; ${names.length ? `sets: ${describeSets(names)}` : 'no sets of its own'}`;
  }
  return visual.frames ? `animation, ${visual.frames.length} frames` : 'still';
}

/** Markdown inventory of the current assets, to hand to an asset-authoring agent. */
export function formatAssetInventory(assets: readonly AssetDef[]): string {
  const nextGid = Math.max(0, ...assets.map((a) => a.gid ?? 0)) + 1;
  const rows = [...assets]
    .sort((a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id))
    .map(
      (a) =>
        `| ${a.id} | ${a.name} | ${a.category} | ${a.gid ?? '-'} | ${a.size.w}×${a.size.h} | ${describeArt(a.visual)} |`
    );
  return [
    '# Current assets',
    '',
    `Do not reuse an id or GID. The next free GID is ${nextGid}.`,
    '',
    '| id | Name | Category | GID | Size (px) | Art |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
