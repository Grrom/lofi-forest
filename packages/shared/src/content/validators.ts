import {
  ACHIEVEMENT_TRIGGER_KINDS,
  ASSET_CATEGORIES,
  CONTENT_KINDS,
  DIAGNOSTIC_SEVERITIES,
  EMITTER_GATES,
  EMITTER_KINDS,
  FOOTSTEP_SURFACES,
  LIGHT_KINDS,
  type FootstepSurface,
  type AchievementDef,
  type AchievementTrigger,
  type AssetDef,
  type AssetInteraction,
  type AssetLight,
  type AssetLightKind,
  type AssetSize,
  type AssetVisual,
  type BiomeAmbienceMix,
  type BiomeDef,
  type BiomeRoomTone,
  type CatalogDiagnostic,
  type CatalogIndex,
  type AssetVariant, CollisionBounds,
  type EmitterDefaults,
  type EmitterGate,
  type EmitterVariation,
  type ValidationResult,
  type PixelsVisual,
} from './types.js';
import { ART_PALETTE } from '../palette.js';

export const SLUG_REGEX = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

const MAX_SLUG_LEN = 128;

/** Returns true if `v` is a lowercase slug using letters, digits, `-` or `_`. */
export function isSlug(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    v.length <= MAX_SLUG_LEN &&
    SLUG_REGEX.test(v)
  );
}

type PlainRecord = Record<string, unknown>;

function isPlainObject(v: unknown): v is PlainRecord {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function ok<T>(value: T, warnings: string[] = []): ValidationResult<T> {
  return { ok: true, value, warnings };
}

function fail<T>(error: string, warnings: string[] = []): ValidationResult<T> {
  return { ok: false, error, warnings };
}

function warnUnknownFields(
  obj: PlainRecord,
  known: ReadonlySet<string>,
  prefix: string,
  warnings: string[]
): void {
  for (const key of Object.keys(obj)) {
    if (obj[key] !== undefined && !known.has(key)) {
      const label = prefix ? `${prefix}.${key}` : key;
      warnings.push(`Unknown field "${label}"`);
    }
  }
}

function requireNonEmptyString(
  obj: PlainRecord,
  key: string,
  path: string
): { ok: true; value: string } | { ok: false; error: string } {
  const val = obj[key];
  if (val === undefined) {
    return { ok: false, error: `Missing required field "${path}"` };
  }
  if (typeof val !== 'string' || val.trim().length === 0) {
    return { ok: false, error: `"${path}" must be a non-empty string` };
  }
  return { ok: true, value: val };
}

function requireSlug(
  obj: PlainRecord,
  key: string,
  path: string
): { ok: true; value: string } | { ok: false; error: string } {
  const val = obj[key];
  if (val === undefined) {
    return { ok: false, error: `Missing required field "${path}"` };
  }
  if (!isSlug(val)) {
    return {
      ok: false,
      error: `"${path}" must be a valid slug matching ${SLUG_REGEX}`,
    };
  }
  return { ok: true, value: val };
}

function requireNumber(
  obj: PlainRecord,
  key: string,
  path: string,
  opts: { integer?: boolean; min?: number; max?: number; gtZero?: boolean } = {}
): { ok: true; value: number } | { ok: false; error: string } {
  const val = obj[key];
  if (val === undefined) {
    return { ok: false, error: `Missing required field "${path}"` };
  }
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { ok: false, error: `"${path}" must be a finite number` };
  }
  if (opts.integer && !Number.isInteger(val)) {
    return { ok: false, error: `"${path}" must be an integer` };
  }
  if (opts.gtZero && val <= 0) {
    return { ok: false, error: `"${path}" must be greater than 0` };
  }
  if (opts.min !== undefined && val < opts.min) {
    return { ok: false, error: `"${path}" must be >= ${opts.min}` };
  }
  if (opts.max !== undefined && val > opts.max) {
    return { ok: false, error: `"${path}" must be <= ${opts.max}` };
  }
  return { ok: true, value: val };
}

function requireEnum<T extends string>(
  obj: PlainRecord,
  key: string,
  path: string,
  allowed: readonly T[]
): { ok: true; value: T } | { ok: false; error: string } {
  const val = obj[key];
  if (val === undefined) {
    return { ok: false, error: `Missing required field "${path}"` };
  }
  if (typeof val !== 'string' || !(allowed as readonly string[]).includes(val)) {
    return {
      ok: false,
      error: `"${path}" must be one of: ${allowed.join(', ')}`,
    };
  }
  return { ok: true, value: val as T };
}

function prefixWarnings(warnings: string[], prefix: string): string[] {
  return warnings.map((w) =>
    w.startsWith('Unknown field "')
      ? w.replace('Unknown field "', `Unknown field "${prefix}.`)
      : `${prefix}: ${w}`
  );
}

const EMITTER_KEYS = new Set([
  'kind',
  'radius',
  'falloff',
  'volume',
  'pan',
  'variation',
  'src',
  'gatedBy',
]);
const VARIATION_KEYS = new Set(['offset', 'pitch']);

/** Validate spatial audio emitter defaults. */
export function validateEmitterDefaults(
  input: unknown
): ValidationResult<EmitterDefaults> {
  if (!isPlainObject(input)) {
    return fail('EmitterDefaults must be a JSON object');
  }

  const warnings: string[] = [];
  warnUnknownFields(input, EMITTER_KEYS, '', warnings);

  const kind = requireEnum(input, 'kind', 'kind', EMITTER_KINDS);
  if (!kind.ok) return fail(kind.error, warnings);

  const radius = requireNumber(input, 'radius', 'radius', { gtZero: true });
  if (!radius.ok) return fail(radius.error, warnings);

  const falloff = requireNumber(input, 'falloff', 'falloff', { min: 0 });
  if (!falloff.ok) return fail(falloff.error, warnings);

  const volume = requireNumber(input, 'volume', 'volume', { min: 0, max: 1 });
  if (!volume.ok) return fail(volume.error, warnings);

  const pan = requireNumber(input, 'pan', 'pan', { min: 0, max: 1 });
  if (!pan.ok) return fail(pan.error, warnings);

  const rawVar = input.variation;
  if (rawVar === undefined) {
    return fail('Missing required field "variation"', warnings);
  }
  if (!isPlainObject(rawVar)) {
    return fail('"variation" must be a JSON object', warnings);
  }
  warnUnknownFields(rawVar, VARIATION_KEYS, 'variation', warnings);

  const offset = requireNumber(rawVar, 'offset', 'variation.offset', { min: 0 });
  if (!offset.ok) return fail(offset.error, warnings);

  const pitch = requireNumber(rawVar, 'pitch', 'variation.pitch', { min: 0 });
  if (!pitch.ok) return fail(pitch.error, warnings);

  const variation: EmitterVariation = {
    offset: offset.value,
    pitch: pitch.value,
  };

  let src: string | undefined;
  if (input.src !== undefined) {
    const srcRes = requireNonEmptyString(input, 'src', 'src');
    if (!srcRes.ok) return fail(srcRes.error, warnings);
    src = srcRes.value;
  }

  let gatedBy: EmitterGate | undefined;
  if (input.gatedBy !== undefined) {
    const gateRes = requireEnum(input, 'gatedBy', 'gatedBy', EMITTER_GATES);
    if (!gateRes.ok) return fail(gateRes.error, warnings);
    gatedBy = gateRes.value;
  }

  return ok(
    {
      ...(gatedBy !== undefined ? { gatedBy } : {}),
      kind: kind.value,
      radius: radius.value,
      falloff: falloff.value,
      volume: volume.value,
      pan: pan.value,
      variation,
      ...(src !== undefined ? { src } : {}),
    },
    warnings
  );
}

const VISUAL_PROCEDURAL_KEYS = new Set(['kind', 'generator']);
const VISUAL_PNG_KEYS = new Set(['kind', 'src', 'frames', 'frameW', 'frameH']);

export const MAX_PICTURE_SIDE = 256;
const MAX_FRAMES = 64;
const MAX_SETS = 512;

function isPaletteName(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const [group, tone, extra] = v.split('.');
  const palette = ART_PALETTE as Record<string, Record<string, string>>;
  return (
    extra === undefined &&
    Object.prototype.hasOwnProperty.call(palette, group!) &&
    tone !== undefined &&
    Object.prototype.hasOwnProperty.call(palette[group!], tone)
  );
}

function rowsError(rows: unknown, colors: Record<string, unknown>): string | null {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_PICTURE_SIDE) {
    return `must be a list of 1 to ${MAX_PICTURE_SIDE} rows`;
  }
  const width = typeof rows[0] === 'string' ? rows[0].length : 0;
  for (let y = 0; y < rows.length; y++) {
    const row: unknown = rows[y];
    if (typeof row !== 'string' || !row || row.length !== width || width > MAX_PICTURE_SIDE) {
      return `row ${y} must be a string as long as the first row`;
    }
    for (const ch of row) {
      if (ch !== '.' && !Object.prototype.hasOwnProperty.call(colors, ch)) {
        return `row ${y} uses "${ch}", which is not in "colors"`;
      }
    }
  }
  return null;
}

function validatePixelsVisual(raw: Record<string, unknown>): ValidationResult<AssetVisual> {
  const { colors, rows, frames, frameMs, behavior, sets } = raw;
  if (!isPlainObject(colors)) return fail('"visual.colors" must be a JSON object');
  for (const [key, name] of Object.entries(colors)) {
    if (key.length !== 1 || key === '.') {
      return fail(`"visual.colors" key "${key}" must be one character other than "."`);
    }
    if (!isPaletteName(name)) {
      return fail(`"visual.colors.${key}" must be a palette name such as "wood.mid"`);
    }
  }

  const pictures: [string, unknown][] = [];
  if (behavior !== undefined) {
    if (typeof behavior !== 'string' || !behavior) return fail('"visual.behavior" must be a string');
    if (rows !== undefined || frames !== undefined) {
      return fail('A "visual" with "behavior" uses "sets", not "rows" or "frames"');
    }
    if (!isPlainObject(sets) || Object.keys(sets).length > MAX_SETS) {
      return fail(`"visual.sets" must be an object with up to ${MAX_SETS} pictures`);
    }
    for (const [key, value] of Object.entries(sets)) pictures.push([`sets["${key}"]`, value]);
  } else {
    if (sets !== undefined) return fail('"visual.sets" needs "visual.behavior"');
    if ((rows === undefined) === (frames === undefined)) {
      return fail('"visual" needs exactly one of "rows" or "frames"');
    }
    if (rows !== undefined) {
      pictures.push(['rows', rows]);
    } else {
      if (!Array.isArray(frames) || frames.length < 1 || frames.length > MAX_FRAMES) {
        return fail(`"visual.frames" must be a list of 1 to ${MAX_FRAMES} frames`);
      }
      frames.forEach((frame, i) => pictures.push([`frames[${i}]`, frame]));
    }
  }
  for (const [where, picture] of pictures) {
    const error = rowsError(picture, colors);
    if (error) return fail(`"visual.${where}" ${error}`);
  }
  if (frameMs !== undefined && !(typeof frameMs === 'number' && frameMs >= 16 && frameMs <= 5000)) {
    return fail('"visual.frameMs" must be a number from 16 to 5000');
  }
  return ok(raw as unknown as PixelsVisual, []);
}

function validateVisual(raw: unknown): ValidationResult<AssetVisual> {
  if (raw === undefined) {
    return fail('Missing required field "visual"');
  }
  if (!isPlainObject(raw)) {
    return fail('"visual" must be a JSON object');
  }
  if (raw.kind === undefined) {
    return fail('Missing required field "visual.kind"');
  }

  const warnings: string[] = [];

  if (raw.kind === 'pixels') return validatePixelsVisual(raw);

  if (raw.kind === 'procedural') {
    warnUnknownFields(raw, VISUAL_PROCEDURAL_KEYS, 'visual', warnings);
    const generator = requireNonEmptyString(
      raw,
      'generator',
      'visual.generator'
    );
    if (!generator.ok) return fail(generator.error, warnings);
    return ok({ kind: 'procedural', generator: generator.value }, warnings);
  }

  if (raw.kind === 'png') {
    warnUnknownFields(raw, VISUAL_PNG_KEYS, 'visual', warnings);
    const src = requireNonEmptyString(raw, 'src', 'visual.src');
    if (!src.ok) return fail(src.error, warnings);

    const frameW = requireNumber(raw, 'frameW', 'visual.frameW', {
      integer: true,
      gtZero: true,
    });
    if (!frameW.ok) return fail(frameW.error, warnings);

    const frameH = requireNumber(raw, 'frameH', 'visual.frameH', {
      integer: true,
      gtZero: true,
    });
    if (!frameH.ok) return fail(frameH.error, warnings);

    let frames: number | undefined;
    if (raw.frames !== undefined) {
      const framesRes = requireNumber(raw, 'frames', 'visual.frames', {
        integer: true,
        gtZero: true,
      });
      if (!framesRes.ok) return fail(framesRes.error, warnings);
      frames = framesRes.value;
    }

    return ok(
      {
        kind: 'png',
        src: src.value,
        ...(frames !== undefined ? { frames } : {}),
        frameW: frameW.value,
        frameH: frameH.value,
      },
      warnings
    );
  }

  return fail(
    'Invalid "visual.kind": must be "procedural", "png" or "pixels"',
    warnings
  );
}

const SIZE_KEYS = new Set(['w', 'h']);
const COLLISION_KEYS = new Set(['x', 'y', 'w', 'h', 'points']);
const INTERACTION_KEYS = new Set(['sittable', 'toggleable']);
const LIGHT_KEYS = new Set(['kind', 'x', 'y', 'radius', 'color', 'intensity', 'spillDx', 'spillDy', 'flicker', 'shadowWeight']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function validateLight(raw: unknown, label: string): ValidationResult<AssetLight> {
  if (!isPlainObject(raw)) return fail(`${label} must be a JSON object`);

  const warnings: string[] = [];
  warnUnknownFields(raw, LIGHT_KEYS, label, warnings);

  if (typeof raw.kind !== 'string' || !(LIGHT_KINDS as readonly string[]).includes(raw.kind)) {
    return fail(`${label}.kind must be one of: ${LIGHT_KINDS.join(', ')}`, warnings);
  }
  const x = requireNumber(raw, 'x', `${label}.x`);
  if (!x.ok) return fail(x.error, warnings);
  const y = requireNumber(raw, 'y', `${label}.y`);
  if (!y.ok) return fail(y.error, warnings);
  const radius = requireNumber(raw, 'radius', `${label}.radius`, { min: 1 });
  if (!radius.ok) return fail(radius.error, warnings);

  let color: string | undefined;
  if (raw.color !== undefined) {
    if (typeof raw.color !== 'string' || !HEX_COLOR_RE.test(raw.color)) {
      return fail(`${label}.color must be a 6-digit hex string like "#ff9d42"`, warnings);
    }
    color = raw.color.toLowerCase();
  }

  let intensity: number | undefined;
  if (raw.intensity !== undefined) {
    const res = requireNumber(raw, 'intensity', `${label}.intensity`, { min: 0, max: 2 });
    if (!res.ok) return fail(res.error, warnings);
    intensity = res.value;
  }

  let spillDx: number | undefined;
  if (raw.spillDx !== undefined) {
    const res = requireNumber(raw, 'spillDx', `${label}.spillDx`);
    if (!res.ok) return fail(res.error, warnings);
    spillDx = res.value;
  }

  let spillDy: number | undefined;
  if (raw.spillDy !== undefined) {
    const res = requireNumber(raw, 'spillDy', `${label}.spillDy`);
    if (!res.ok) return fail(res.error, warnings);
    spillDy = res.value;
  }

  let flicker: number | undefined;
  if (raw.flicker !== undefined) {
    const res = requireNumber(raw, 'flicker', `${label}.flicker`, { min: 0, max: 1 });
    if (!res.ok) return fail(res.error, warnings);
    flicker = res.value;
  }

  let shadowWeight: number | undefined;
  if (raw.shadowWeight !== undefined) {
    const res = requireNumber(raw, 'shadowWeight', `${label}.shadowWeight`, { min: 0, max: 5 });
    if (!res.ok) return fail(res.error, warnings);
    shadowWeight = res.value;
  }

  return ok(
    {
      kind: raw.kind as AssetLightKind,
      x: x.value,
      y: y.value,
      radius: radius.value,
      ...(color !== undefined ? { color } : {}),
      ...(intensity !== undefined ? { intensity } : {}),
      ...(spillDx !== undefined ? { spillDx } : {}),
      ...(spillDy !== undefined ? { spillDy } : {}),
      ...(flicker !== undefined ? { flicker } : {}),
      ...(shadowWeight !== undefined ? { shadowWeight } : {}),
    },
    warnings
  );
}
const ASSET_KEYS = new Set([
  'schemaVersion',
  'id',
  'name',
  'category',
  'visual',
  'baseY',
  'size',
  'gid',
  'collision',
  'walkSpeed',
  'translucent',
  'castsShadow',
  'variants',
  'interaction',
  'emitter',
  'lights',
  'biomeUnlockId',
  'cabinPlaceable',
  'footstep',
]);

function validateSize(raw: unknown): ValidationResult<AssetSize> {
  if (raw === undefined) return fail('Missing required field "size"');
  if (!isPlainObject(raw)) return fail('"size" must be a JSON object');

  const warnings: string[] = [];
  warnUnknownFields(raw, SIZE_KEYS, 'size', warnings);

  const w = requireNumber(raw, 'w', 'size.w', { gtZero: true });
  if (!w.ok) return fail(w.error, warnings);

  const h = requireNumber(raw, 'h', 'size.h', { gtZero: true });
  if (!h.ok) return fail(h.error, warnings);

  return ok({ w: w.value, h: h.value }, warnings);
}

function validateCollision(raw: unknown): ValidationResult<CollisionBounds> {
  if (!isPlainObject(raw)) return fail('"collision" must be a JSON object');

  const warnings: string[] = [];
  warnUnknownFields(raw, COLLISION_KEYS, 'collision', warnings);

  const x = requireNumber(raw, 'x', 'collision.x');
  if (!x.ok) return fail(x.error, warnings);

  const y = requireNumber(raw, 'y', 'collision.y');
  if (!y.ok) return fail(y.error, warnings);

  const w = requireNumber(raw, 'w', 'collision.w', { gtZero: true });
  if (!w.ok) return fail(w.error, warnings);

  const h = requireNumber(raw, 'h', 'collision.h', { gtZero: true });
  if (!h.ok) return fail(h.error, warnings);

  const bounds: CollisionBounds = { x: x.value, y: y.value, w: w.value, h: h.value };
  if (raw.points !== undefined) {
    const points = raw.points;
    const isPoint = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n));
    if (!Array.isArray(points) || points.length < 3 || !points.every(isPoint)) {
      return fail('"collision.points" must be at least three [x, y] pairs', warnings);
    }
    bounds.points = points.map((p) => [p[0], p[1]]);
  }
  return ok(bounds, warnings);
}

function validateInteraction(raw: unknown): ValidationResult<AssetInteraction> {
  if (!isPlainObject(raw)) return fail('"interaction" must be a JSON object');

  const warnings: string[] = [];
  warnUnknownFields(raw, INTERACTION_KEYS, 'interaction', warnings);

  const out: AssetInteraction = {};
  if (raw.sittable !== undefined) {
    if (typeof raw.sittable !== 'boolean') {
      return fail('"interaction.sittable" must be a boolean', warnings);
    }
    out.sittable = raw.sittable;
  }
  if (raw.toggleable !== undefined) {
    if (typeof raw.toggleable !== 'boolean') {
      return fail('"interaction.toggleable" must be a boolean', warnings);
    }
    out.toggleable = raw.toggleable;
  }

  return ok(out, warnings);
}

/** Validate a per-asset JSON definition. */
export function validateAssetDef(input: unknown): ValidationResult<AssetDef> {
  if (!isPlainObject(input)) {
    return fail('AssetDef must be a JSON object');
  }

  const warnings: string[] = [];
  warnUnknownFields(input, ASSET_KEYS, '', warnings);

  const schemaVersion = requireNumber(input, 'schemaVersion', 'schemaVersion', {
    integer: true,
    min: 1,
  });
  if (!schemaVersion.ok) return fail(schemaVersion.error, warnings);

  const id = requireSlug(input, 'id', 'id');
  if (!id.ok) return fail(id.error, warnings);

  const name = requireNonEmptyString(input, 'name', 'name');
  if (!name.ok) return fail(name.error, warnings);

  const category = requireEnum(input, 'category', 'category', ASSET_CATEGORIES);
  if (!category.ok) return fail(category.error, warnings);

  const visual = validateVisual(input.visual);
  warnings.push(...visual.warnings);
  if (!visual.ok) return fail(visual.error, warnings);

  const baseY = requireNumber(input, 'baseY', 'baseY', { min: 0 });
  if (!baseY.ok) return fail(baseY.error, warnings);

  const size = validateSize(input.size);
  warnings.push(...size.warnings);
  if (!size.ok) return fail(size.error, warnings);

  let gid: number | undefined;
  if (input.gid !== undefined) {
    const gidRes = requireNumber(input, 'gid', 'gid', {
      integer: true,
      min: 1,
    });
    if (!gidRes.ok) return fail(gidRes.error, warnings);
    gid = gidRes.value;
  }

  let collision: CollisionBounds | undefined;
  if (input.collision !== undefined) {
    const colRes = validateCollision(input.collision);
    warnings.push(...colRes.warnings);
    if (!colRes.ok) return fail(colRes.error, warnings);
    collision = colRes.value;
  }

  let walkSpeed: number | undefined;
  if (input.walkSpeed !== undefined) {
    const speedRes = requireNumber(input, 'walkSpeed', 'walkSpeed', { min: 0.1 });
    if (!speedRes.ok) return fail(speedRes.error, warnings);
    walkSpeed = speedRes.value;
  }

  let translucent: boolean | undefined;
  if (input.translucent !== undefined) {
    if (typeof input.translucent !== 'boolean') return fail('"translucent" must be a boolean', warnings);
    translucent = input.translucent;
  }

  let castsShadow: boolean | undefined;
  if (input.castsShadow !== undefined) {
    if (typeof input.castsShadow !== 'boolean') return fail('"castsShadow" must be a boolean', warnings);
    castsShadow = input.castsShadow;
  }

  let variants: Record<string, AssetVariant> | undefined;
  if (input.variants !== undefined) {
    if (!isPlainObject(input.variants)) return fail('"variants" must be a JSON object', warnings);
    variants = {};
    for (const [look, raw] of Object.entries(input.variants)) {
      if (!isPlainObject(raw)) return fail(`"variants.${look}" must be a JSON object`, warnings);
      const entry: AssetVariant = {};
      if (raw.collision !== undefined) {
        const colRes = validateCollision(raw.collision);
        warnings.push(...colRes.warnings);
        if (!colRes.ok) return fail(`variants.${look}: ${colRes.error}`, warnings);
        entry.collision = colRes.value;
      }
      if (raw.baseY !== undefined) {
        const y = requireNumber(raw, 'baseY', `variants.${look}.baseY`, { min: 0 });
        if (!y.ok) return fail(y.error, warnings);
        entry.baseY = y.value;
      }
      variants[look] = entry;
    }
  }

  let interaction: AssetInteraction | undefined;
  if (input.interaction !== undefined) {
    const intRes = validateInteraction(input.interaction);
    warnings.push(...intRes.warnings);
    if (!intRes.ok) return fail(intRes.error, warnings);
    interaction = intRes.value;
  }

  let emitter: EmitterDefaults | undefined;
  if (input.emitter !== undefined) {
    const emRes = validateEmitterDefaults(input.emitter);
    warnings.push(...prefixWarnings(emRes.warnings, 'emitter'));
    if (!emRes.ok) return fail(`emitter.${emRes.error}`, warnings);
    emitter = emRes.value;
  }

  let lights: AssetLight[] | undefined;
  if (input.lights !== undefined) {
    if (!Array.isArray(input.lights)) return fail('"lights" must be an array', warnings);
    const parsed: AssetLight[] = [];
    for (let i = 0; i < input.lights.length; i++) {
      const lRes = validateLight(input.lights[i], `lights[${i}]`);
      warnings.push(...lRes.warnings);
      if (!lRes.ok) return fail(lRes.error, warnings);
      parsed.push(lRes.value);
    }
    if (parsed.length > 0) lights = parsed;
  }

  let biomeUnlockId: string | undefined;
  if (input.biomeUnlockId !== undefined) {
    const unlockRes = requireSlug(input, 'biomeUnlockId', 'biomeUnlockId');
    if (!unlockRes.ok) return fail(unlockRes.error, warnings);
    biomeUnlockId = unlockRes.value;
  }

  let cabinPlaceable: boolean | undefined;
  if (input.cabinPlaceable !== undefined) {
    if (typeof input.cabinPlaceable !== 'boolean') {
      return fail('"cabinPlaceable" must be a boolean', warnings);
    }
    cabinPlaceable = input.cabinPlaceable;
  }

  let footstep: FootstepSurface | undefined;
  if (input.footstep !== undefined) {
    if (!(FOOTSTEP_SURFACES as readonly unknown[]).includes(input.footstep)) {
      return fail(`"footstep" must be one of: ${FOOTSTEP_SURFACES.join(', ')}`, warnings);
    }
    footstep = input.footstep as FootstepSurface;
  }

  return ok(
    {
      schemaVersion: schemaVersion.value,
      id: id.value,
      name: name.value,
      category: category.value,
      visual: visual.value,
      baseY: baseY.value,
      size: size.value,
      ...(gid !== undefined ? { gid } : {}),
      ...(collision !== undefined ? { collision } : {}),
      ...(walkSpeed !== undefined ? { walkSpeed } : {}),
      ...(translucent !== undefined ? { translucent } : {}),
      ...(castsShadow !== undefined ? { castsShadow } : {}),
      ...(variants !== undefined ? { variants } : {}),
      ...(interaction !== undefined ? { interaction } : {}),
      ...(emitter !== undefined ? { emitter } : {}),
      ...(lights !== undefined ? { lights } : {}),
      ...(biomeUnlockId !== undefined ? { biomeUnlockId } : {}),
      ...(cabinPlaceable !== undefined ? { cabinPlaceable } : {}),
      ...(footstep !== undefined ? { footstep } : {}),
    },
    warnings
  );
}

const BIOME_KEYS = new Set([
  'id',
  'name',
  'ambience',
  'atmospherePreset',
  'unlocks',
  'roomTone',
]);
const AMBIENCE_KEYS = new Set([
  'forest',
  'campfire',
  'rain',
  'pub',
  'rainFilterCutoff',
  'rainLowPass',
]);
const ROOM_TONE_KINDS = ['walla'] as const;
const ROOM_TONE_KEYS = new Set(['kind', 'liveliness', 'src']);

function validateRoomTone(raw: unknown): ValidationResult<BiomeRoomTone> {
  if (!isPlainObject(raw)) return fail('"roomTone" must be a JSON object');

  const warnings: string[] = [];
  warnUnknownFields(raw, ROOM_TONE_KEYS, 'roomTone', warnings);

  const kind = requireEnum(raw, 'kind', 'roomTone.kind', ROOM_TONE_KINDS);
  if (!kind.ok) return fail(kind.error, warnings);

  const liveliness = requireNumber(raw, 'liveliness', 'roomTone.liveliness', {
    min: 0,
    max: 1,
  });
  if (!liveliness.ok) return fail(liveliness.error, warnings);

  let src: string | undefined;
  if (raw.src !== undefined) {
    const srcRes = requireNonEmptyString(raw, 'src', 'roomTone.src');
    if (!srcRes.ok) return fail(srcRes.error, warnings);
    src = srcRes.value;
  }

  return ok(
    {
      kind: kind.value,
      liveliness: liveliness.value,
      ...(src !== undefined ? { src } : {}),
    },
    warnings
  );
}

function validateAmbienceMix(raw: unknown): ValidationResult<BiomeAmbienceMix> {
  if (raw === undefined) return fail('Missing required field "ambience"');
  if (!isPlainObject(raw)) return fail('"ambience" must be a JSON object');

  const warnings: string[] = [];
  warnUnknownFields(raw, AMBIENCE_KEYS, 'ambience', warnings);

  const forest = requireNumber(raw, 'forest', 'ambience.forest', {
    min: 0,
    max: 1,
  });
  if (!forest.ok) return fail(forest.error, warnings);

  const campfire = requireNumber(raw, 'campfire', 'ambience.campfire', {
    min: 0,
    max: 1,
  });
  if (!campfire.ok) return fail(campfire.error, warnings);

  const rain = requireNumber(raw, 'rain', 'ambience.rain', { min: 0, max: 1 });
  if (!rain.ok) return fail(rain.error, warnings);

  const pub = requireNumber(raw, 'pub', 'ambience.pub', { min: 0, max: 1 });
  if (!pub.ok) return fail(pub.error, warnings);

  const rainFilterCutoff = requireNumber(
    raw,
    'rainFilterCutoff',
    'ambience.rainFilterCutoff',
    { gtZero: true }
  );
  if (!rainFilterCutoff.ok) return fail(rainFilterCutoff.error, warnings);

  let rainLowPass: boolean | undefined;
  if (raw.rainLowPass !== undefined) {
    if (typeof raw.rainLowPass !== 'boolean') {
      return fail('"ambience.rainLowPass" must be a boolean', warnings);
    }
    rainLowPass = raw.rainLowPass;
  }

  return ok(
    {
      forest: forest.value,
      campfire: campfire.value,
      rain: rain.value,
      pub: pub.value,
      rainFilterCutoff: rainFilterCutoff.value,
      ...(rainLowPass !== undefined ? { rainLowPass } : {}),
    },
    warnings
  );
}

/** Validate a biome definition. */
export function validateBiomeDef(input: unknown): ValidationResult<BiomeDef> {
  if (!isPlainObject(input)) {
    return fail('BiomeDef must be a JSON object');
  }

  const warnings: string[] = [];
  warnUnknownFields(input, BIOME_KEYS, '', warnings);

  const id = requireSlug(input, 'id', 'id');
  if (!id.ok) return fail(id.error, warnings);

  const name = requireNonEmptyString(input, 'name', 'name');
  if (!name.ok) return fail(name.error, warnings);

  const ambience = validateAmbienceMix(input.ambience);
  warnings.push(...ambience.warnings);
  if (!ambience.ok) return fail(ambience.error, warnings);

  const atmospherePreset = requireSlug(
    input,
    'atmospherePreset',
    'atmospherePreset'
  );
  if (!atmospherePreset.ok) return fail(atmospherePreset.error, warnings);

  if (input.unlocks === undefined) {
    return fail('Missing required field "unlocks"', warnings);
  }
  if (!Array.isArray(input.unlocks)) {
    return fail('"unlocks" must be an array of asset IDs', warnings);
  }
  const unlocks: string[] = [];
  for (let i = 0; i < input.unlocks.length; i++) {
    const item = input.unlocks[i];
    if (!isSlug(item)) {
      return fail(
        `"unlocks[${i}]" must be a valid slug matching ${SLUG_REGEX}`,
        warnings
      );
    }
    unlocks.push(item);
  }

  let roomTone: BiomeRoomTone | undefined;
  if (input.roomTone !== undefined) {
    const rtRes = validateRoomTone(input.roomTone);
    warnings.push(...rtRes.warnings);
    if (!rtRes.ok) return fail(rtRes.error, warnings);
    roomTone = rtRes.value;
  }

  return ok(
    {
      id: id.value,
      name: name.value,
      ambience: ambience.value,
      atmospherePreset: atmospherePreset.value,
      unlocks,
      ...(roomTone !== undefined ? { roomTone } : {}),
    },
    warnings
  );
}

const ACHIEVEMENT_KEYS = new Set(['id', 'name', 'description', 'trigger']);
const TRIGGER_BIOMES_KEYS = new Set(['kind', 'count', 'all']);
const TRIGGER_SIMPLE_KEYS = new Set(['kind']);

function validateTrigger(raw: unknown): ValidationResult<AchievementTrigger> {
  if (raw === undefined) return fail('Missing required field "trigger"');
  if (!isPlainObject(raw)) return fail('"trigger" must be a JSON object');

  const kind = requireEnum(
    raw,
    'kind',
    'trigger.kind',
    ACHIEVEMENT_TRIGGER_KINDS
  );
  if (!kind.ok) return fail(kind.error);

  const warnings: string[] = [];

  switch (kind.value) {
    case 'biomes_discovered': {
      warnUnknownFields(raw, TRIGGER_BIOMES_KEYS, 'trigger', warnings);
      const hasCount = raw.count !== undefined;
      const hasAll = raw.all !== undefined;
      if (hasCount && hasAll) {
        return fail(
          '"trigger" for biomes_discovered cannot specify both "count" and "all"',
          warnings
        );
      }
      if (!hasCount && !hasAll) {
        return fail(
          '"trigger" for biomes_discovered requires either "count" or "all: true"',
          warnings
        );
      }
      if (hasCount) {
        const count = requireNumber(raw, 'count', 'trigger.count', {
          integer: true,
          min: 1,
        });
        if (!count.ok) return fail(count.error, warnings);
        return ok(
          { kind: 'biomes_discovered', count: count.value },
          warnings
        );
      }
      if (raw.all !== true) {
        return fail('"trigger.all" must be true when specified', warnings);
      }
      return ok({ kind: 'biomes_discovered', all: true }, warnings);
    }
    case 'sit_in_rain':
    case 'pomodoro_in_new_biome': {
      warnUnknownFields(raw, TRIGGER_SIMPLE_KEYS, 'trigger', warnings);
      return ok({ kind: kind.value }, warnings);
    }
  }
}

/** Validate an achievement definition. */
export function validateAchievementDef(
  input: unknown
): ValidationResult<AchievementDef> {
  if (!isPlainObject(input)) {
    return fail('AchievementDef must be a JSON object');
  }

  const warnings: string[] = [];
  warnUnknownFields(input, ACHIEVEMENT_KEYS, '', warnings);

  const id = requireSlug(input, 'id', 'id');
  if (!id.ok) return fail(id.error, warnings);

  const name = requireNonEmptyString(input, 'name', 'name');
  if (!name.ok) return fail(name.error, warnings);

  const description = requireNonEmptyString(input, 'description', 'description');
  if (!description.ok) return fail(description.error, warnings);

  const trigger = validateTrigger(input.trigger);
  warnings.push(...trigger.warnings);
  if (!trigger.ok) return fail(trigger.error, warnings);

  return ok(
    {
      id: id.value,
      name: name.value,
      description: description.value,
      trigger: trigger.value,
    },
    warnings
  );
}

const DIAGNOSTIC_KEYS = new Set(['path', 'message', 'severity', 'kind']);
const CATALOG_KEYS = new Set([
  'schemaVersion',
  'assets',
  'biomes',
  'achievements',
  'diagnostics',
]);

function validateDiagnostic(raw: unknown): ValidationResult<CatalogDiagnostic> {
  if (!isPlainObject(raw)) {
    return fail('Diagnostic entry must be a JSON object');
  }

  const warnings: string[] = [];
  warnUnknownFields(raw, DIAGNOSTIC_KEYS, '', warnings);

  const path = requireNonEmptyString(raw, 'path', 'path');
  if (!path.ok) return fail(path.error, warnings);

  const message = requireNonEmptyString(raw, 'message', 'message');
  if (!message.ok) return fail(message.error, warnings);

  const severity = requireEnum(
    raw,
    'severity',
    'severity',
    DIAGNOSTIC_SEVERITIES
  );
  if (!severity.ok) return fail(severity.error, warnings);

  let kind: CatalogDiagnostic['kind'];
  if (raw.kind !== undefined) {
    const kindRes = requireEnum(raw, 'kind', 'kind', CONTENT_KINDS);
    if (!kindRes.ok) return fail(kindRes.error, warnings);
    kind = kindRes.value;
  }

  return ok(
    {
      path: path.value,
      message: message.value,
      severity: severity.value,
      ...(kind !== undefined ? { kind } : {}),
    },
    warnings
  );
}

function validateArrayOf<T>(
  raw: unknown,
  fieldName: string,
  itemValidator: (item: unknown) => ValidationResult<T>,
  warnings: string[]
): { ok: true; value: T[] } | { ok: false; error: string } {
  if (raw === undefined) {
    return { ok: false, error: `Missing required field "${fieldName}"` };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: `"${fieldName}" must be an array` };
  }
  const result: T[] = [];
  for (let i = 0; i < raw.length; i++) {
    const itemRes = itemValidator(raw[i]);
    warnings.push(...prefixWarnings(itemRes.warnings, `${fieldName}[${i}]`));
    if (!itemRes.ok) {
      return { ok: false, error: `${fieldName}[${i}]: ${itemRes.error}` };
    }
    result.push(itemRes.value);
  }
  return { ok: true, value: result };
}

/** Validate a catalog index containing valid defs by kind and diagnostics. */
export function validateCatalogIndex(
  input: unknown
): ValidationResult<CatalogIndex> {
  if (!isPlainObject(input)) {
    return fail('CatalogIndex must be a JSON object');
  }

  const warnings: string[] = [];
  warnUnknownFields(input, CATALOG_KEYS, '', warnings);

  let schemaVersion: number | undefined;
  if (input.schemaVersion !== undefined) {
    const sv = requireNumber(input, 'schemaVersion', 'schemaVersion', {
      integer: true,
      min: 1,
    });
    if (!sv.ok) return fail(sv.error, warnings);
    schemaVersion = sv.value;
  }

  const assets = validateArrayOf(
    input.assets,
    'assets',
    validateAssetDef,
    warnings
  );
  if (!assets.ok) return fail(assets.error, warnings);

  const biomes = validateArrayOf(
    input.biomes,
    'biomes',
    validateBiomeDef,
    warnings
  );
  if (!biomes.ok) return fail(biomes.error, warnings);

  const achievements = validateArrayOf(
    input.achievements,
    'achievements',
    validateAchievementDef,
    warnings
  );
  if (!achievements.ok) return fail(achievements.error, warnings);

  const diagnostics = validateArrayOf(
    input.diagnostics,
    'diagnostics',
    validateDiagnostic,
    warnings
  );
  if (!diagnostics.ok) return fail(diagnostics.error, warnings);

  return ok(
    {
      ...(schemaVersion !== undefined ? { schemaVersion } : {}),
      assets: assets.value,
      biomes: biomes.value,
      achievements: achievements.value,
      diagnostics: diagnostics.value,
    },
    warnings
  );
}
