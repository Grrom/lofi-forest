// Pure, Pixi-free lively water simulation & FX:
// water spatial grid, upside-down sprite reflections, bridge under-shadow & foam eddies,
// sunlit water sparkles, downstream floating leaves/petals, raindrop surface ripples,
// and gliding underwater fish silhouettes with surface nibble rings & player-flee reactions.

import { ART_PALETTE } from '@lofi/shared';
import type { CloudShadowSample, ViewRect, WaterTileAnchor } from './ambientFx';
import type { DayNightState } from './dayNight';

/** Deterministic 0..1 hash (no Math.random so animations stay peer-synced and reproducible). */
function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------
// 1. Spatial Water Grid & Bridge Edge Geometry
// ---------------------------------------------------------------------------

export interface TileCoord {
  x: number;
  y: number;
}

export interface BridgeWaterEdge {
  /** World X center of the pier tile bordering water. */
  x: number;
  /** World Y of the water seam right beside the pier edge. */
  y: number;
  width: number;
  /** 'south' = water immediately downstream of bridge (gets under-shadow + trailing eddies). */
  side: 'north' | 'south';
  seed: number;
}

export class WaterGrid {
  public readonly tileSize: number;
  public readonly mapWidth: number;
  public readonly mapHeight: number;
  public readonly waterTiles: readonly WaterTileAnchor[];
  public readonly bridgeEdges: readonly BridgeWaterEdge[];
  private readonly waterSet: Set<number>;

  constructor(
    waterTiles: readonly WaterTileAnchor[],
    pierTiles: readonly TileCoord[],
    mapWidth: number,
    mapHeight: number,
    tileSize = 32
  ) {
    this.tileSize = tileSize;
    this.mapWidth = mapWidth;
    this.mapHeight = mapHeight;
    this.waterTiles = waterTiles;
    this.waterSet = new Set<number>();

    for (const wt of waterTiles) {
      const tx = Math.floor(wt.x / tileSize);
      const ty = Math.floor(wt.y / tileSize);
      this.waterSet.add(ty * mapWidth + tx);
    }

    const edges: BridgeWaterEdge[] = [];
    for (const p of pierTiles) {
      if (this.hasWaterTile(p.x, p.y + 1)) {
        edges.push({
          x: p.x * tileSize + tileSize / 2,
          y: (p.y + 1) * tileSize,
          width: tileSize,
          side: 'south',
          seed: p.y * mapWidth + p.x,
        });
      }
      if (this.hasWaterTile(p.x, p.y - 1)) {
        edges.push({
          x: p.x * tileSize + tileSize / 2,
          y: p.y * tileSize,
          width: tileSize,
          side: 'north',
          seed: p.y * mapWidth + p.x + 5000,
        });
      }
    }
    this.bridgeEdges = edges;
  }

  public get hasWater(): boolean {
    return this.waterSet.size > 0;
  }

  public hasWaterTile(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.mapWidth || ty >= this.mapHeight) return false;
    return this.waterSet.has(ty * this.mapWidth + tx);
  }

  public isWaterWorld(wx: number, wy: number): boolean {
    return this.hasWaterTile(Math.floor(wx / this.tileSize), Math.floor(wy / this.tileSize));
  }

  /** True if any water tile lies within the reflection footprint below/around (wx, wy). */
  public hasWaterNear(wx: number, wy: number, rxPx: number, southReachPx: number): boolean {
    if (!this.hasWater) return false;
    const ts = this.tileSize;
    const minTx = Math.max(0, Math.floor((wx - rxPx) / ts));
    const maxTx = Math.min(this.mapWidth - 1, Math.floor((wx + rxPx) / ts));
    const minTy = Math.max(0, Math.floor((wy - 16) / ts));
    const maxTy = Math.min(this.mapHeight - 1, Math.floor((wy + southReachPx) / ts));
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (this.waterSet.has(ty * this.mapWidth + tx)) return true;
      }
    }
    return false;
  }
}

// ---------------------------------------------------------------------------
// 2. Upside-Down Mirrored Sprite Reflections
// ---------------------------------------------------------------------------

export interface WaterReflector<TSource = unknown> {
  source: TSource;
  footX: number;
  footY: number;
  anchorX: number;
  anchorY: number;
  flipX?: number;
  baseScaleX?: number;
  baseScaleY?: number;
  liftPx?: number;
  kind?: 'tree' | 'building' | 'prop' | 'lantern' | 'character';
}

export interface ProjectedWaterReflection<TSource = unknown> {
  source: TSource;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  scaleX: number;
  scaleY: number;
  alpha: number;
  tint: number;
}

/**
 * Projects upside-down mirrored sprite reflections for riverside trees, street lights,
 * benches, bushes, boulders, and walking/jumping characters. Clipped strictly to waterMask.
 */
export function projectWaterReflections<TSource>(
  reflectors: readonly WaterReflector<TSource>[],
  waterGrid: WaterGrid,
  dayNight: DayNightState,
  weatherDarkness: number,
  isInterior: boolean,
  view: ViewRect | null = null
): ProjectedWaterReflection<TSource>[] {
  if (isInterior || !waterGrid.hasWater || reflectors.length === 0) return [];
  const overcast = Math.max(0, Math.min(1, weatherDarkness));
  const nightness = Math.max(0, Math.min(1, (dayNight.warmLightBoost - 0.5) / 0.85));

  const baseTint =
    dayNight.phase === 'golden'
      ? 0xf4dec0
      : dayNight.phase === 'dawn'
        ? 0xe8d8e8
        : dayNight.phase === 'twilight' || dayNight.phase === 'night'
          ? 0xa4bce0
          : 0xd2e4f0;
  const baseAlpha = (0.36 - nightness * 0.08) * (1 - overcast * 0.28);

  const pad = 200;
  const out: ProjectedWaterReflection<TSource>[] = [];

  for (const r of reflectors) {
    if (
      view &&
      (r.footX < view.x - pad ||
        r.footX > view.x + view.w + pad ||
        r.footY < view.y - pad ||
        r.footY > view.y + view.h + pad)
    ) {
      continue;
    }

    const reachY = r.kind === 'tree' || r.kind === 'building' ? 140 : r.kind === 'lantern' ? 96 : 72;
    const reachX = r.kind === 'tree' || r.kind === 'building' ? 96 : 48;
    if (!waterGrid.hasWaterNear(r.footX, r.footY, reachX, reachY)) continue;

    const lift = r.liftPx ?? 0;
    const isLitLantern = r.kind === 'lantern' && nightness > 0.25;
    const alpha = isLitLantern ? Math.min(0.46, baseAlpha + 0.14 * nightness) : baseAlpha;
    const tint = isLitLantern ? 0xffe4b5 : baseTint;

    out.push({
      source: r.source,
      x: r.footX,
      y: r.footY + 2 + lift * 0.85,
      anchorX: r.anchorX,
      anchorY: r.anchorY,
      scaleX: (r.flipX ?? 1) * (r.baseScaleX ?? 1),
      scaleY: -0.82 * (r.baseScaleY ?? 1),
      alpha,
      tint,
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// 3. Sunlit Water Sparkles (dimming automatically under cloud shadows)
// ---------------------------------------------------------------------------

export interface WaterSparkleSample {
  x: number;
  y: number;
  size: number;
  alpha: number;
  color: string;
}

export function sampleWaterSparkles(
  waterTiles: readonly WaterTileAnchor[],
  dayNight: DayNightState,
  weatherDarkness: number,
  clouds: readonly CloudShadowSample[],
  view: ViewRect,
  nowMs: number,
  isInterior = false
): WaterSparkleSample[] {
  if (isInterior || !dayNight.sun.aboveHorizon || waterTiles.length === 0) return [];
  const overcast = Math.max(0, Math.min(1, weatherDarkness));
  const sunPower = dayNight.sun.shadowStrength * (1 - overcast * 0.9);
  if (sunPower <= 0.08) return [];

  const color =
    dayNight.phase === 'golden'
      ? ART_PALETTE.light.core
      : dayNight.phase === 'dawn'
        ? ART_PALETTE.swatch.cream
        : ART_PALETTE.light.core;

  const pad = 32;
  const minX = view.x - pad;
  const maxX = view.x + view.w + pad;
  const minY = view.y - pad;
  const maxY = view.y + view.h + pad;
  const out: WaterSparkleSample[] = [];

  for (const tile of waterTiles) {
    if (tile.x < minX || tile.x > maxX || tile.y < minY || tile.y > maxY) continue;
    if (hash(tile.seed, 1, 1103) > 0.36) continue;

    // Fast twinkle cycle so sparkles pop briefly like real sun glints on moving ripples
    const periodMs = 1700 + hash(tile.seed, 2, 1109) * 1800;
    const phase = hash(tile.seed, 3, 1117) * periodMs;
    const u = ((((nowMs + phase) % periodMs) + periodMs) % periodMs) / periodMs;
    // Brief bright glint peak during the first 28% of the cycle
    if (u > 0.28) continue;
    const peak = Math.sin((u / 0.28) * Math.PI);

    const sx = Math.round(tile.x + (hash(tile.seed, 4, 1123) - 0.5) * 20);
    const sy = Math.round(tile.y + (hash(tile.seed, 5, 1129) - 0.5) * 20);

    // Dim glints when a drifting cloud shadow passes overhead
    let cloudShade = 1;
    for (const c of clouds) {
      const nx = (sx - c.x) / (c.width * 0.5);
      const ny = (sy - c.y) / (c.height * 0.5);
      const d2 = nx * nx + ny * ny;
      if (d2 < 1) {
        cloudShade = Math.min(cloudShade, 0.25 + 0.75 * d2);
      }
    }

    const alpha = Math.min(0.85, peak * sunPower * cloudShade * 0.72);
    if (alpha <= 0.05) continue;

    out.push({
      x: sx,
      y: sy,
      size: peak > 0.65 ? 3 : 1,
      alpha,
      color,
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// 4. Bridge Piling Foam Eddies
// ---------------------------------------------------------------------------

export interface FoamEddySample {
  x: number;
  y: number;
  width: number;
  alpha: number;
}

export function sampleBridgeEddies(
  bridgeEdges: readonly BridgeWaterEdge[],
  nowMs: number,
  isInterior = false
): FoamEddySample[] {
  if (isInterior || bridgeEdges.length === 0) return [];
  const out: FoamEddySample[] = [];
  const t = nowMs * 0.0032;

  for (const edge of bridgeEdges) {
    if (edge.side !== 'south') continue;
    for (let k = 0; k < 2; k++) {
      const ph = edge.seed * 0.9 + k * 2.4;
      const cycle = ((((t * 0.45 + ph) % 1) + 1) % 1);
      const driftY = 2 + cycle * 11;
      const swayX = Math.sin(t + ph) * 2.2;
      const ox = (k === 0 ? -7 : 7) + swayX;
      const alpha = Math.sin(cycle * Math.PI) * 0.36;
      if (alpha <= 0.03) continue;
      out.push({
        x: Math.round(edge.x + ox),
        y: Math.round(edge.y + driftY),
        width: Math.max(4, Math.round(8 - cycle * 3)),
        alpha,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. Downstream Floating Leaves & Flower Petals
// ---------------------------------------------------------------------------

export interface FloatingLeafSample {
  x: number;
  y: number;
  color: string;
  accent: string;
  alpha: number;
  flip: boolean;
}

const LEAF_PALETTE: ReadonlyArray<readonly [string, string]> = [
  [ART_PALETTE.foliage.highlight, ART_PALETTE.foliage.mid],
  [ART_PALETTE.swatch.mustard, ART_PALETTE.wood.highlight],
  [ART_PALETTE.swatch.rust, ART_PALETTE.brick.mid],
  [ART_PALETTE.swatch.cream, ART_PALETTE.stone.highlight], // flower petal
  [ART_PALETTE.brick.highlight, ART_PALETTE.swatch.berry], // blossom petal
];

/**
 * Tiny pixel leaves & flower petals drifting north -> south with the river current.
 * Clipped strictly to waterMask so they pass naturally *under* the wooden bridge!
 */
export function sampleFloatingLeaves(
  waterGrid: WaterGrid,
  view: ViewRect,
  nowMs: number,
  isInterior = false
): FloatingLeafSample[] {
  if (isInterior || !waterGrid.hasWater) return [];
  const tiles = waterGrid.waterTiles;
  const count = Math.min(18, Math.max(4, Math.floor(tiles.length / 8)));
  const minY = Math.min(...tiles.map((t) => t.y)) - 16;
  const maxY = Math.max(...tiles.map((t) => t.y)) + 16;
  const spanY = Math.max(96, maxY - minY);

  const pad = 32;
  const out: FloatingLeafSample[] = [];

  for (let i = 0; i < count; i++) {
    const anchor = tiles[Math.floor(hash(i, 1, 1201) * tiles.length)]!;
    const speed = 10 + hash(i, 2, 1213) * 8; // px/sec downstream
    const startOffset = hash(i, 3, 1217) * spanY;
    const rawY = (((nowMs * 0.001 * speed + startOffset) % spanY) + spanY) % spanY;
    const y = Math.round(minY + rawY);
    const sway = Math.sin(nowMs * 0.0016 + i * 2.1) * 5.5;
    const x = Math.round(anchor.x + (hash(i, 4, 1223) - 0.5) * 18 + sway);

    if (x < view.x - pad || x > view.x + view.w + pad || y < view.y - pad || y > view.y + view.h + pad) {
      continue;
    }
    if (!waterGrid.isWaterWorld(x, y)) continue;

    const pair = LEAF_PALETTE[i % LEAF_PALETTE.length]!;
    out.push({
      x,
      y,
      color: pair[0],
      accent: pair[1],
      alpha: 0.88,
      flip: Math.sin(nowMs * 0.002 + i) > 0,
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// 6. Expanding Raindrop Surface Ripples
// ---------------------------------------------------------------------------

export interface WaterRippleSample {
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
  color: string;
}

export function sampleRainWaterRipples(
  waterTiles: readonly WaterTileAnchor[],
  rainIntensity: number,
  view: ViewRect,
  nowMs: number,
  isInterior = false
): WaterRippleSample[] {
  if (isInterior || rainIntensity <= 0.05 || waterTiles.length === 0) return [];
  const pad = 24;
  const minX = view.x - pad;
  const maxX = view.x + view.w + pad;
  const minY = view.y - pad;
  const maxY = view.y + view.h + pad;
  const out: WaterRippleSample[] = [];

  for (const tile of waterTiles) {
    if (tile.x < minX || tile.x > maxX || tile.y < minY || tile.y > maxY) continue;
    if (hash(tile.seed, 1, 1301) > 0.58 * rainIntensity) continue;

    const periodMs = 950 + hash(tile.seed, 2, 1307) * 900;
    const offset = hash(tile.seed, 3, 1319) * periodMs;
    const cycle = Math.floor((nowMs + offset) / periodMs);
    const u = ((((nowMs + offset) % periodMs) + periodMs) % periodMs) / periodMs;
    if (u > 0.72) continue;

    const k = u / 0.72;
    const rx = 1.5 + k * 7.5;
    const ry = 0.8 + k * 3.1;
    const alpha = Math.sin(k * Math.PI) * 0.42 * rainIntensity;
    if (alpha <= 0.03) continue;

    const jx = (hash(tile.seed, cycle, 1321) - 0.5) * 20;
    const jy = (hash(tile.seed, cycle, 1327) - 0.5) * 20;
    out.push({
      x: Math.round(tile.x + jx),
      y: Math.round(tile.y + jy),
      rx,
      ry,
      alpha,
      color: ART_PALETTE.light.raindrop,
    });
  }

  return out;
}
