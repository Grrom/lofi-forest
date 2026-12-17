import {
  behaviorOf,
  TILE_SIZE,
  type AssetDef,
  type CatalogIndex,
  type EmitterGate,
  type EmitterKind,
  type EmitterVariation,
} from '@lofi/shared';

export type EmitterChannel = 'environment' | 'npcs';

export const DEFAULT_EMITTER_RADIUS = 320;
export const DEFAULT_EMITTER_FALLOFF = 1.5;
export const DEFAULT_EMITTER_MAX_PAN = 0.6;

export const VARIATION_BOUNDS = {
  offsetMin: 0,
  offsetMax: 1,
  pitchMin: 0.94,
  pitchMax: 1.06,
} as const;

export interface EmitterVariationBounds {
  maxOffset?: number;
  maxPitch?: number;
}

export interface EmitterSpec {
  x: number;
  y: number;
  channel: EmitterChannel;
  radius: number;
  falloff?: number;
  volume?: number;
  maxPan?: number;
  /** Emitter kind ('loop' | 'crackle' | 'walla' | 'chatter'). */
  kind?: EmitterKind;
  /** Explicit audio URL/path (e.g. from catalog emitter.src). */
  src?: string;
  /** Catalog asset id associated with this emitter. */
  assetId?: string;
  /** Audio asset key in manifest/AssetLoader (e.g. 'campfire'). */
  soundKey?: string;
  /** Optional pre-decoded buffer override (useful in tests or synths). */
  buffer?: AudioBuffer | null;
  /** Deterministic seed for playback offset and pitch variation. */
  seed?: string | number;
  /** Optional variation bounds overriding VARIATION_BOUNDS. */
  variationBounds?: EmitterVariationBounds;
  /** Optional liveliness in [0, 1] for procedural walla/chatter synths. */
  liveliness?: number;
  /** Optional warm lowpass cutoff in Hz; null disables, undefined defaults for crackle. */
  lowpassCutoff?: number | null;
  /** World state this emitter's loudness follows; ungated when unset. */
  gatedBy?: EmitterGate;
}

export interface MapCampfireLike {
  id: number;
  name: string;
  x: number;
  y: number;
  radius?: number;
  falloff?: number;
  volume?: number;
  pan?: number;
  src?: string;
}

export interface MapEmitterLike {
  id: number;
  name: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  kind?: EmitterKind;
  channel?: EmitterChannel;
  src?: string;
  assetId?: string;
  radius?: number;
  falloff?: number;
  volume?: number;
  pan?: number;
  seed?: string | number;
  liveliness?: number;
  lowpassCutoff?: number | null;
}

export interface MapPropLike {
  id: number;
  name: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  assetId: string;
  src?: string;
  radius?: number;
  falloff?: number;
  volume?: number;
  pan?: number;
  seed?: string | number;
  lowpassCutoff?: number | null;
}

export interface MapEmittersSource {
  tileWidth?: number;
  tileHeight?: number;
  campfires?: MapCampfireLike[];
  emitters?: MapEmitterLike[];
  props?: MapPropLike[];
  /** Map width in tiles; needed to locate trees in `entities`. */
  width?: number;
  /** Entity tile layer (row-major GIDs), where tree trunks live. */
  entities?: readonly number[];
}

/** Trees within one square of this many tiles share a single rustle source. */
export const TREE_CLUSTER_TILES = 8;
export const TREE_RUSTLE_RADIUS = 256;
const TREE_TRUNK_GID = 9;

/**
 * Groups tree trunks into grid cells and returns one quiet rustle emitter per cell,
 * placed at the trees' average position. Denser cells are slightly louder.
 */
export function treeEmittersFromParsedMap(
  map: MapEmittersSource,
  catalog?: CatalogIndex | null
): RegisteredMapEmitter[] {
  const { entities, width } = map;
  if (!entities || !width) return [];
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const trunkGid =
    catalog?.assets?.find(
      (a) => behaviorOf(a) === 'proc:tree_trunk'
    )?.gid ?? TREE_TRUNK_GID;

  const cells = new Map<string, { x: number; y: number; count: number }>();
  entities.forEach((gid, i) => {
    if (gid !== trunkGid) return;
    const tx = i % width;
    const ty = Math.floor(i / width);
    const key = `${Math.floor(tx / TREE_CLUSTER_TILES)}_${Math.floor(ty / TREE_CLUSTER_TILES)}`;
    const cell = cells.get(key) ?? { x: 0, y: 0, count: 0 };
    cell.x += (tx + 0.5) * tw;
    cell.y += (ty + 0.5) * th;
    cell.count++;
    cells.set(key, cell);
  });

  return Array.from(cells, ([key, cell]) => ({
    id: `trees_${key}`,
    spec: {
      x: cell.x / cell.count,
      y: cell.y / cell.count,
      channel: 'environment' as const,
      kind: 'rustle' as const,
      radius: TREE_RUSTLE_RADIUS,
      volume: 0.15 + 0.15 * Math.min(1, cell.count / 8),
      seed: `trees_${key}`,
    },
  }));
}

export interface RegisteredMapEmitter {
  id: string;
  spec: EmitterSpec;
}

/**
 * Computes distance attenuation gain in [0, 1]:
 * - 1 at distance <= 0
 * - 0 at distance >= radius
 * - smooth monotonic decreasing curve shaped by `falloff` in (0, radius).
 */
export function emitterGain(
  distance: number,
  radius: number,
  falloff = DEFAULT_EMITTER_FALLOFF
): number {
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(distance)) {
    return 0;
  }
  if (distance <= 0) {
    return 1;
  }
  if (distance >= radius) {
    return 0;
  }

  const t = distance / radius;
  const u = 1 - t;
  // Smoothstep curve: C1 continuous with zero slope at distance=0 and distance=radius.
  const smooth = u * u * (3 - 2 * u);
  const exponent = Number.isFinite(falloff) && falloff > 0 ? falloff : 1;
  return Math.pow(smooth, exponent);
}

/**
 * Computes stereo pan in [-maxPan, maxPan] for horizontal offset `dx = emitterX - listenerX`:
 * - negative when emitter is to the left of listener (dx < 0)
 * - positive when emitter is to the right of listener (dx > 0)
 * - 0 when centered (dx === 0)
 */
export function emitterPan(
  dx: number,
  radius: number,
  maxPan = DEFAULT_EMITTER_MAX_PAN
): number {
  if (
    !Number.isFinite(dx) ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    !Number.isFinite(maxPan)
  ) {
    return 0;
  }

  const limit = Math.max(0, Math.min(1, maxPan));
  if (dx === 0 || limit === 0) {
    return 0;
  }

  const norm = Math.max(-1, Math.min(1, dx / radius));
  const pan = norm * limit;
  return pan === 0 ? 0 : pan;
}

function fnv1a32(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function splitmix32(state: number): { value: number; next: number } {
  const next = (state + 0x9e3779b9) >>> 0;
  let z = next;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  z = (z ^ (z >>> 16)) >>> 0;
  return { value: z / 4294967296, next };
}

/**
 * Returns deterministic playback offset and pitch (playbackRate) for a seed
 * so colocated emitters of the same kind sound distinct.
 */
export function variation(
  seed: string | number,
  bounds?: EmitterVariationBounds
): EmitterVariation {
  const s1 = splitmix32(fnv1a32(String(seed)));
  const s2 = splitmix32(s1.next);

  const maxOffset =
    bounds?.maxOffset !== undefined &&
    Number.isFinite(bounds.maxOffset) &&
    bounds.maxOffset >= 0
      ? bounds.maxOffset
      : VARIATION_BOUNDS.offsetMax;

  const defaultPitchRange = (VARIATION_BOUNDS.pitchMax - VARIATION_BOUNDS.pitchMin) / 2;
  const maxPitch =
    bounds?.maxPitch !== undefined &&
    Number.isFinite(bounds.maxPitch) &&
    bounds.maxPitch >= 0
      ? bounds.maxPitch
      : defaultPitchRange;

  const offset = s1.value * maxOffset;
  const pitch = 1 + (s2.value * 2 - 1) * maxPitch;

  return { offset, pitch };
}

export function channelForEmitterKind(kind: EmitterKind | string | undefined): EmitterChannel {
  if (kind === 'crackle') return 'environment';
  if (kind === 'walla' || kind === 'chatter') return 'npcs';
  return 'environment';
}

/**
 * Builds an EmitterSpec from a catalog AssetDef that defines `emitter` defaults.
 * Returns null if the asset has no `emitter` configuration.
 */
export function emitterSpecFromAsset(
  asset: AssetDef,
  pos: { x: number; y: number },
  overrides: Partial<EmitterSpec> = {}
): EmitterSpec | null {
  const em = asset.emitter;
  if (!em) return null;

  const kind = overrides.kind ?? em.kind;
  const src = overrides.src ?? em.src;
  const assetId = overrides.assetId ?? asset.id;

  return {
    x: pos.x,
    y: pos.y,
    channel: overrides.channel ?? channelForEmitterKind(kind),
    kind,
    radius: overrides.radius ?? em.radius,
    falloff: overrides.falloff ?? em.falloff,
    volume: overrides.volume ?? em.volume,
    maxPan: overrides.maxPan ?? em.pan,
    ...(src !== undefined ? { src } : {}),
    assetId,
    ...(em.gatedBy !== undefined ? { gatedBy: em.gatedBy } : {}),
    soundKey: overrides.soundKey ?? src ?? assetId,
    seed: overrides.seed ?? asset.id,
    variationBounds: overrides.variationBounds ?? {
      maxOffset: em.variation.offset,
      maxPitch: em.variation.pitch,
    },
    ...(overrides.liveliness !== undefined ? { liveliness: overrides.liveliness } : {}),
    ...(overrides.lowpassCutoff !== undefined
      ? { lowpassCutoff: overrides.lowpassCutoff }
      : {}),
    ...(overrides.buffer !== undefined ? { buffer: overrides.buffer } : {}),
  };
}

function allocateUniqueId(base: string, fallbackId: number, used: Set<string>): string {
  const candidate = base || `emitter_${fallbackId}`;
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  const withNum = `${candidate}_${fallbackId}`;
  if (!used.has(withNum)) {
    used.add(withNum);
    return withNum;
  }
  let suffix = 2;
  while (used.has(`${withNum}_${suffix}`)) {
    suffix++;
  }
  const finalId = `${withNum}_${suffix}`;
  used.add(finalId);
  return finalId;
}

/**
 * Converts parsed map campfires, emitter objects, and emitter-bearing props into emitter specs.
 */
export function mapEmittersFromParsedMap(
  map: MapEmittersSource | null | undefined,
  catalog?: CatalogIndex | null
): RegisteredMapEmitter[] {
  if (!map) return [];
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const usedIds = new Set<string>();
  const result: RegisteredMapEmitter[] = [];

  const assetsById = new Map<string, AssetDef>();
  if (catalog?.assets) {
    for (const asset of catalog.assets) {
      assetsById.set(asset.id, asset);
    }
  }

  for (const cf of map.campfires ?? []) {
    const id = allocateUniqueId(cf.name || `campfire_${cf.id}`, cf.id, usedIds);
    result.push({
      id,
      spec: {
        x: cf.x + tw / 2,
        y: cf.y + th / 2,
        channel: 'environment',
        kind: 'crackle',
        gatedBy: 'fire',
        soundKey: cf.src || 'campfire',
        radius: cf.radius ?? DEFAULT_EMITTER_RADIUS,
        falloff: cf.falloff ?? DEFAULT_EMITTER_FALLOFF,
        volume: cf.volume ?? 1,
        maxPan: cf.pan ?? DEFAULT_EMITTER_MAX_PAN,
        seed: cf.name || cf.id,
      },
    });
  }

  for (const em of map.emitters ?? []) {
    const id = allocateUniqueId(em.name || `emitter_${em.id}`, em.id, usedIds);
    const w = em.width !== undefined ? em.width : tw;
    const h = em.height !== undefined ? em.height : th;
    const asset = em.assetId ? assetsById.get(em.assetId) : undefined;
    const kind = em.kind ?? asset?.emitter?.kind;
    const channel = em.channel ?? channelForEmitterKind(kind);
    const src = em.src ?? asset?.emitter?.src;
    const fallbackKey =
      kind === 'crackle' || kind === 'walla' || kind === 'chatter' || kind === 'rustle'
        ? undefined
        : 'environment';
    const soundKey = src || em.assetId || fallbackKey;
    const variationBounds = asset?.emitter?.variation
      ? {
          maxOffset: asset.emitter.variation.offset,
          maxPitch: asset.emitter.variation.pitch,
        }
      : undefined;
    result.push({
      id,
      spec: {
        x: em.x + w / 2,
        y: em.y + h / 2,
        channel,
        ...(kind !== undefined ? { kind } : {}),
        ...(src !== undefined ? { src } : {}),
        ...(em.assetId !== undefined ? { assetId: em.assetId } : {}),
        ...(soundKey !== undefined ? { soundKey } : {}),
        radius: em.radius ?? asset?.emitter?.radius ?? DEFAULT_EMITTER_RADIUS,
        falloff: em.falloff ?? asset?.emitter?.falloff ?? DEFAULT_EMITTER_FALLOFF,
        volume: em.volume ?? asset?.emitter?.volume ?? 1,
        maxPan: em.pan ?? asset?.emitter?.pan ?? DEFAULT_EMITTER_MAX_PAN,
        seed: em.seed ?? (em.name || em.id),
        ...(variationBounds ? { variationBounds } : {}),
        ...(asset?.emitter?.gatedBy ? { gatedBy: asset.emitter.gatedBy } : {}),
        ...(em.liveliness !== undefined ? { liveliness: em.liveliness } : {}),
        ...(em.lowpassCutoff !== undefined ? { lowpassCutoff: em.lowpassCutoff } : {}),
      },
    });
  }

  for (const prop of map.props ?? []) {
    const asset = assetsById.get(prop.assetId);
    if (!asset?.emitter) continue;
    const id = allocateUniqueId(prop.name || `${prop.assetId}_${prop.id}`, prop.id, usedIds);
    const w = prop.width !== undefined ? prop.width : tw;
    const h = prop.height !== undefined ? prop.height : th;
    const spec = emitterSpecFromAsset(
      asset,
      { x: prop.x + w / 2, y: prop.y + h / 2 },
      {
        ...(prop.src !== undefined ? { src: prop.src } : {}),
        ...(prop.radius !== undefined ? { radius: prop.radius } : {}),
        ...(prop.falloff !== undefined ? { falloff: prop.falloff } : {}),
        ...(prop.volume !== undefined ? { volume: prop.volume } : {}),
        ...(prop.pan !== undefined ? { maxPan: prop.pan } : {}),
        ...(prop.lowpassCutoff !== undefined ? { lowpassCutoff: prop.lowpassCutoff } : {}),
        seed: prop.seed ?? (prop.name || prop.id),
      }
    );
    if (spec) {
      result.push({ id, spec });
    }
  }

  result.push(...treeEmittersFromParsedMap(map, catalog));

  return result;
}
