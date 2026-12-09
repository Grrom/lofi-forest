// PixiJS rendering layer for lively water:
// strictly water-masked underwater fish silhouettes, rippled upside-down sprite reflections
// (DisplacementFilter + subtle soft AA), bridge under-shadow & foam eddies, light shimmer host,
// expanding rain/fish ripples, downstream floating leaves & petals, and sunlit water sparkles.

import { BlurFilter, Container, DisplacementFilter, Graphics, Sprite, Texture } from 'pixi.js';
import { ART_PALETTE } from '@lofi/shared';
import { createProceduralTexture } from './assets/placeholders';
import { sampleCloudShadows, type ViewRect } from './ambientFx';
import type { DayNightState } from './dayNight';
import {
  createFishSchool,
  projectWaterReflections,
  sampleBridgeEddies,
  sampleFishRings,
  sampleFloatingLeaves,
  sampleRainWaterRipples,
  sampleWaterSparkles,
  stepFishSchool,
  type FishPlayerSample,
  type FishSchoolState,
  type WaterGrid,
  type WaterReflector,
} from './waterFx';

let cachedWaveTexture: Texture | null = null;

/** Seamless 64x64 procedural wave displacement texture for gentle horizontal water ripples. */
function getWaterWaveTexture(): Texture {
  if (cachedWaveTexture) return cachedWaveTexture;
  const size = 64;
  const tex = createProceduralTexture(size, size, (x, y) => {
    const u = (x / size) * Math.PI * 2;
    const v = (y / size) * Math.PI * 2;
    // Layered horizontal ripples with subtle vertical undulation
    const wx = Math.sin(v * 3 + Math.sin(u * 2) * 0.8) * 0.65 + Math.cos(v * 5 - u) * 0.35;
    const wy = Math.cos(u * 2 + v * 2) * 0.5 + Math.sin(v * 4) * 0.5;
    const r = Math.max(0, Math.min(255, Math.round(128 + wx * 115)));
    const g = Math.max(0, Math.min(255, Math.round(128 + wy * 90)));
    return [r, g, 128, 255];
  });
  tex.source.scaleMode = 'linear';
  tex.source.addressMode = 'repeat';
  cachedWaveTexture = tex;
  return tex;
}

export interface WaterUpdateContext {
  dayNight: DayNightState;
  weatherDarkness: number;
  isRaining: boolean;
  isInterior: boolean;
  view: ViewRect;
  nowMs: number;
  reflectors: readonly WaterReflector<Sprite>[];
  players: readonly FishPlayerSample[];
}

export class WaterSurfaceLayer {
  public readonly host: Container;
  public readonly lightShimmerContainer: Container;
  public readonly waterGrid: WaterGrid;
  public readonly fishSchool: FishSchoolState;

  private readonly waterMask: Graphics;
  private readonly fishGraphics: Graphics;
  private readonly mirroredReflections: Container;
  private readonly reflectionPool: Sprite[] = [];
  private readonly displacementSprite: Sprite;
  private readonly bridgeGraphics: Graphics;
  private readonly surfaceFxGraphics: Graphics;

  constructor(parent: Container, waterGrid: WaterGrid) {
    this.waterGrid = waterGrid;
    this.fishSchool = createFishSchool(waterGrid, Date.now());

    this.host = new Container();
    this.host.label = 'waterSurfaceHost';
    // Insert at index 0 of groundDecorLayer (above base water tiles in groundLayer, strictly BELOW
    // worldArt's opaque curved grass/dirt/sand bank overlays and pier foam) so reflections, fish,
    // and ripples never appear on the land overhang of shoreline water tiles!
    parent.addChildAt(this.host, 0);

    // 1. Strict mask covering ONLY water_0 / water_1 tiles (never grass, banks, or pier planks)
    this.waterMask = new Graphics();
    this.waterMask.label = 'waterMask';
    const ts = waterGrid.tileSize;
    for (const wt of waterGrid.waterTiles) {
      this.waterMask.rect(wt.x - ts / 2, wt.y - ts / 2, ts, ts).fill(0xffffff);
    }
    this.host.addChild(this.waterMask);
    if (waterGrid.hasWater) {
      this.host.mask = this.waterMask;
    } else {
      this.host.visible = false;
    }

    // 2. Underwater gliding fish silhouettes (deepest layer inside water)
    this.fishGraphics = new Graphics();
    this.fishGraphics.label = 'waterFish';
    this.host.addChild(this.fishGraphics);

    // 3. Upside-down mirrored riverside & character reflections with gentle wave displacement + soft AA
    this.displacementSprite = new Sprite(getWaterWaveTexture());
    this.displacementSprite.label = 'waterWaveMap';
    this.displacementSprite.renderable = false;
    this.host.addChild(this.displacementSprite);

    this.mirroredReflections = new Container();
    this.mirroredReflections.label = 'mirroredWaterReflections';
    this.mirroredReflections.visible = false;
    const filters: Array<BlurFilter | DisplacementFilter> = [
      new BlurFilter({ strength: 0.85, quality: 2, resolution: 1 }),
    ];
    try {
      const disp = new DisplacementFilter({
        sprite: this.displacementSprite,
        scale: { x: 4.5, y: 1.4 },
      });
      filters.unshift(disp);
    } catch {
      // Headless Node/jsdom without WebGL context: keep BlurFilter cleanly
    }
    this.mirroredReflections.filters = filters;
    this.host.addChild(this.mirroredReflections);

    // 4. Bridge under-shadow & foaming piling eddies
    this.bridgeGraphics = new Graphics();
    this.bridgeGraphics.label = 'bridgeWaterShadow';
    this.host.addChild(this.bridgeGraphics);

    // 5. Host for Atmosphere's additive lamp/fire/sunset/moonlight shimmer bars (also clipped to water!)
    this.lightShimmerContainer = new Container();
    this.lightShimmerContainer.label = 'waterReflectionsHost';
    this.host.addChild(this.lightShimmerContainer);

    // 6. Surface ripples (rain + fish rings), downstream floating leaves/petals, and sunlit sparkles
    this.surfaceFxGraphics = new Graphics();
    this.surfaceFxGraphics.label = 'waterSurfaceFx';
    this.host.addChild(this.surfaceFxGraphics);
  }

  public update(ctx: WaterUpdateContext): void {
    if (!this.waterGrid.hasWater || ctx.isInterior) {
      this.host.visible = false;
      return;
    }
    this.host.visible = true;

    const { dayNight, weatherDarkness, isRaining, isInterior, view, nowMs, reflectors, players } = ctx;

    // 1. Scroll wave displacement map gently downstream + sideways
    this.displacementSprite.position.set(
      Math.sin(nowMs * 0.0006) * 14,
      (nowMs * 0.012) % 64
    );

    // 2. Step & draw underwater fish silhouettes
    stepFishSchool(this.fishSchool, this.waterGrid, players, nowMs, isInterior);
    this.fishGraphics.clear();
    const fishColor = ART_PALETTE.outline.character;
    const fishEdge = ART_PALETTE.water.deep;
    for (const f of this.fishSchool.fish) {
      if (f.x < view.x - 24 || f.x > view.x + view.w + 24 || f.y < view.y - 24 || f.y > view.y + view.h + 24) {
        continue;
      }
      const cos = Math.cos(f.heading);
      const sin = Math.sin(f.heading);
      const px = -sin;
      const py = cos;
      const tailWag = Math.sin(f.tailPhase) * 1.4;

      // Head + tapered body + wagging tail pixel silhouette
      const hx = Math.round(f.x + cos * (f.size * 0.45));
      const hy = Math.round(f.y + sin * (f.size * 0.45));
      const mx = Math.round(f.x);
      const my = Math.round(f.y);
      const tx = Math.round(f.x - cos * (f.size * 0.65) + px * tailWag);
      const ty = Math.round(f.y - sin * (f.size * 0.65) + py * tailWag);

      this.fishGraphics.rect(hx - 1, hy - 1, 3, 2).fill({ color: fishColor, alpha: f.depthAlpha });
      this.fishGraphics.rect(mx - 1, my - 1, 3, 3).fill({ color: fishEdge, alpha: f.depthAlpha * 0.9 });
      this.fishGraphics.rect(tx - 1, ty, 2, 2).fill({ color: fishEdge, alpha: f.depthAlpha * 0.72 });
    }

    // 3. Upside-down rippled sprite reflections (trees, street lights, benches, bushes, boulders, players)
    const projected = projectWaterReflections(
      reflectors,
      this.waterGrid,
      dayNight,
      weatherDarkness,
      isInterior,
      view
    );
    this.mirroredReflections.visible = projected.length > 0;
    for (let i = 0; i < projected.length; i++) {
      const r = projected[i]!;
      let sp = this.reflectionPool[i];
      if (!sp) {
        sp = new Sprite(r.source.texture);
        sp.label = 'waterReflectionSprite';
        this.mirroredReflections.addChild(sp);
        this.reflectionPool.push(sp);
      } else if (sp.texture !== r.source.texture) {
        sp.texture = r.source.texture;
      }
      sp.visible = true;
      sp.anchor.set(r.anchorX, r.anchorY);
      sp.position.set(r.x, r.y);
      sp.scale.set(r.scaleX, r.scaleY);
      sp.alpha = r.alpha;
      sp.tint = r.tint;
    }
    for (let i = projected.length; i < this.reflectionPool.length; i++) {
      this.reflectionPool[i]!.visible = false;
    }

    // 4. Bridge under-shadow + foaming downstream eddies
    this.bridgeGraphics.clear();
    for (const edge of this.waterGrid.bridgeEdges) {
      if (edge.side === 'south') {
        // Two-band soft water shadow tucked directly beneath the wooden bridge deck
        this.bridgeGraphics
          .rect(edge.x - edge.width / 2, edge.y, edge.width, 6)
          .fill({ color: ART_PALETTE.outline.character, alpha: 0.24 });
        this.bridgeGraphics
          .rect(edge.x - edge.width / 2, edge.y + 6, edge.width, 5)
          .fill({ color: ART_PALETTE.water.deep, alpha: 0.16 });
      } else {
        // Subtle shadow lip on the north water seam
        this.bridgeGraphics
          .rect(edge.x - edge.width / 2, edge.y - 3, edge.width, 3)
          .fill({ color: ART_PALETTE.outline.character, alpha: 0.14 });
      }
    }
    const eddies = sampleBridgeEddies(this.waterGrid.bridgeEdges, nowMs, isInterior);
    for (const e of eddies) {
      this.bridgeGraphics
        .rect(e.x - Math.floor(e.width / 2), e.y, e.width, 1)
        .fill({ color: ART_PALETTE.water.shimmer, alpha: e.alpha });
    }

    // 5. Expanding rain ripples + fish nibble rings + downstream floating leaves + sunlit sparkles
    this.surfaceFxGraphics.clear();

    const rainStrength = isRaining ? Math.max(0.75, weatherDarkness) : Math.max(0, weatherDarkness - 0.3);
    const rainRipples = sampleRainWaterRipples(
      this.waterGrid.waterTiles,
      rainStrength,
      view,
      nowMs,
      isInterior
    );
    for (const r of rainRipples) {
      this.surfaceFxGraphics
        .ellipse(r.x, r.y, r.rx, r.ry)
        .stroke({ color: r.color, alpha: r.alpha, width: 1 });
    }

    const fishRings = sampleFishRings(this.fishSchool, nowMs);
    for (const r of fishRings) {
      this.surfaceFxGraphics
        .ellipse(r.x, r.y, r.rx, r.ry)
        .stroke({ color: r.color, alpha: r.alpha, width: 1 });
    }

    const leaves = sampleFloatingLeaves(this.waterGrid, view, nowMs, isInterior);
    for (const lf of leaves) {
      // Crisp 3x2 pixel leaf + tiny dark water contact shadow right beneath it
      this.surfaceFxGraphics
        .rect(lf.x - 1, lf.y + 1, 3, 1)
        .fill({ color: ART_PALETTE.water.deep, alpha: 0.35 });
      this.surfaceFxGraphics
        .rect(lf.x - 1, lf.y, 2, 1)
        .fill({ color: lf.color, alpha: lf.alpha });
      this.surfaceFxGraphics
        .rect(lf.flip ? lf.x : lf.x - 1, lf.y - 1, 2, 1)
        .fill({ color: lf.accent, alpha: lf.alpha });
    }

    // Sunlit '+' diamond water sparkles (dimming naturally under drifting cloud shadows)
    const clouds = sampleCloudShadows(dayNight, weatherDarkness, isInterior, view, nowMs);
    const sparkles = sampleWaterSparkles(
      this.waterGrid.waterTiles,
      dayNight,
      weatherDarkness,
      clouds,
      view,
      nowMs,
      isInterior
    );
    for (const s of sparkles) {
      if (s.size >= 3) {
        this.surfaceFxGraphics.rect(s.x - 1, s.y, 3, 1).fill({ color: s.color, alpha: s.alpha });
        this.surfaceFxGraphics.rect(s.x, s.y - 1, 1, 3).fill({ color: s.color, alpha: s.alpha * 0.85 });
      } else {
        this.surfaceFxGraphics.rect(s.x, s.y, 1, 1).fill({ color: s.color, alpha: s.alpha });
      }
    }
  }
}
