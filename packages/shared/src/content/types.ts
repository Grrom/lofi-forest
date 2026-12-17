/** Result of validating a content definition. */
export type ValidationResult<T> =
  | { ok: true; value: T; warnings: string[] }
  | { ok: false; error: string; warnings: string[] };

export const ASSET_CATEGORIES = [
  'terrain_tile',
  'prop',
  'tree',
  'seat',
  'character',
  'decor',
  'audio_emitter',
  'icon',
] as const;

export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export interface ProceduralVisual {
  kind: 'procedural';
  generator: string;
}

export interface PngVisual {
  kind: 'png';
  src: string;
  frames?: number;
  frameW: number;
  frameH: number;
}

/** Rows of one picture: each character is a key of `colors`, or "." for empty. */
export type PixelRows = string[];

/** Art stored as pixels. A still picture uses `rows`; an animation uses `frames`. */
export interface PixelsVisual {
  kind: 'pixels';
  /** One character to a palette colour name such as "wood.mid". */
  colors: Record<string, string>;
  rows?: PixelRows;
  frames?: PixelRows[];
  /** Milliseconds each frame is held (default 200). */
  frameMs?: number;
  /** Built-in behaviour (variants, edges, wind) that chooses among `sets`, e.g. "proc:water_0". */
  behavior?: string;
  /** Named pictures the behaviour picks from, e.g. "grass:2". */
  sets?: Record<string, PixelRows>;
}

export type AssetVisual = ProceduralVisual | PngVisual | PixelsVisual;

/** The built-in behaviour that draws an asset, if any: a procedural generator, or pixel art's `behavior`. */
export function behaviorOf(asset: { visual: AssetVisual }): string | undefined {
  const { visual } = asset;
  if (visual.kind === 'procedural') return visual.generator;
  return visual.kind === 'pixels' ? visual.behavior : undefined;
}

export interface AssetSize {
  w: number;
  h: number;
}

/** A corner of a free-form collision shape: [x, y] in the same pixels as the box. */
export type CollisionPoint = [number, number];

export interface CollisionBounds {
  x: number;
  y: number;
  w: number;
  h: number;
  /** A free-form outline. When present it is what collides, and x, y, w, h are its bounds. */
  points?: CollisionPoint[];
}

export interface AssetInteraction {
  sittable?: boolean;
  toggleable?: boolean;
}

export const EMITTER_KINDS = ['loop', 'crackle', 'walla', 'chatter', 'rustle'] as const;

export type EmitterKind = (typeof EMITTER_KINDS)[number];

/** World state an emitter's loudness can follow ('fire': silent while campfires are banked or rained out). */
export const EMITTER_GATES = ['fire'] as const;

export type EmitterGate = (typeof EMITTER_GATES)[number];

export interface EmitterVariation {
  offset: number;
  pitch: number;
}

/** Spatial audio emitter defaults attached to an asset or standalone emitter def. */
export interface EmitterDefaults {
  kind: EmitterKind;
  radius: number;
  falloff: number;
  volume: number;
  pan: number;
  variation: EmitterVariation;
  src?: string;
  gatedBy?: EmitterGate;
}

export const LIGHT_KINDS = ['point', 'fire', 'window', 'beam'] as const;

export type AssetLightKind = (typeof LIGHT_KINDS)[number];

/** Light emitter attached to an asset, positioned in asset pixels from top-left. */
export interface AssetLight {
  kind: AssetLightKind;
  x: number;
  y: number;
  radius: number;
  /** Hex color (defaults to ART_PALETTE.light.bloom). */
  color?: string;
  /** Relative brightness multiplier (0..2, default 1). */
  intensity?: number;
  /** Optional oblique ground light spill offset in px from (x, y). */
  spillDx?: number;
  spillDy?: number;
  /** Optional flicker/shimmer strength (0..1). */
  flicker?: number;
  /** Weight for winning cast-shadow dominance over sun and other lights (0..5, default 1). */
  shadowWeight?: number;
}

/** Ground materials that make a sound when walked on. */
export const FOOTSTEP_SURFACES = ['grass', 'dirt', 'wood', 'rug'] as const;

export type FootstepSurface = (typeof FOOTSTEP_SURFACES)[number];

/** Settings for one look of an asset that has several, in that look's own picture pixels. */
export interface AssetVariant {
  collision?: CollisionBounds;
  /** Row the sprite sorts on; the bottom of the picture when absent. */
  baseY?: number;
}

/** Per-asset JSON definition shared by the game, Studio, and catalog tools. */
export interface AssetDef {
  schemaVersion: number;
  id: string;
  name: string;
  category: AssetCategory;
  visual: AssetVisual;
  baseY: number;
  size: AssetSize;
  gid?: number;
  collision?: CollisionBounds;
  /** Walking speed, as a share of normal, while standing on this asset's tile. */
  walkSpeed?: number;
  /** Turns see-through while your character is behind it. */
  translucent?: boolean;
  /** Casts a directional / point-light silhouette shadow on the ground. */
  castsShadow?: boolean;
  /** Per-look settings, keyed by look name (tree types). */
  variants?: Record<string, AssetVariant>;
  interaction?: AssetInteraction;
  emitter?: EmitterDefaults;
  /** Optional light sources emitted by this asset on the atmosphere layer. */
  lights?: AssetLight[];
  biomeUnlockId?: string;
  cabinPlaceable?: boolean;
  /** Sound made when walking on this tile. */
  footstep?: FootstepSurface;
}

/** Ambience channel gains (0..1) and rain low-pass cutoff (Hz) for a biome. */
export interface BiomeAmbienceMix {
  forest: number;
  campfire: number;
  rain: number;
  pub: number;
  rainFilterCutoff: number;
  rainLowPass?: boolean;
}

/** Optional ambient room tone for a biome (e.g. unintelligible walla murmur). */
export interface BiomeRoomTone {
  kind: 'walla';
  liveliness: number;
  src?: string;
}

/** Biome JSON definition replacing hardcoded zones. */
export interface BiomeDef {
  id: string;
  name: string;
  ambience: BiomeAmbienceMix;
  atmospherePreset: string;
  unlocks: string[];
  roomTone?: BiomeRoomTone;
}

export const ACHIEVEMENT_TRIGGER_KINDS = [
  'biomes_discovered',
  'sit_in_rain',
  'pomodoro_in_new_biome',
] as const;

export type AchievementTriggerKind = (typeof ACHIEVEMENT_TRIGGER_KINDS)[number];

export type BiomesDiscoveredTrigger =
  | { kind: 'biomes_discovered'; count: number }
  | { kind: 'biomes_discovered'; all: true };

export interface SitInRainTrigger {
  kind: 'sit_in_rain';
}

export interface PomodoroInNewBiomeTrigger {
  kind: 'pomodoro_in_new_biome';
}

export type AchievementTrigger =
  | BiomesDiscoveredTrigger
  | SitInRainTrigger
  | PomodoroInNewBiomeTrigger;

/** Achievement definition with a discriminated trigger condition. */
export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  trigger: AchievementTrigger;
}

export const DIAGNOSTIC_SEVERITIES = ['error', 'warning'] as const;

export type DiagnosticSeverity = (typeof DIAGNOSTIC_SEVERITIES)[number];

export const CONTENT_KINDS = ['asset', 'biome', 'achievement', 'catalog'] as const;

export type ContentKind = (typeof CONTENT_KINDS)[number];

export interface CatalogDiagnostic {
  path: string;
  message: string;
  severity: DiagnosticSeverity;
  kind?: ContentKind;
}

/** Generated index of valid content definitions grouped by kind plus diagnostics. */
export interface CatalogIndex {
  schemaVersion?: number;
  assets: AssetDef[];
  biomes: BiomeDef[];
  achievements: AchievementDef[];
  diagnostics: CatalogDiagnostic[];
}
