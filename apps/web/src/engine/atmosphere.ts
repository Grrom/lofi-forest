import {
  Container,
  Graphics,
  RenderTexture,
  Sprite,
  Texture,
  type Renderer,
} from 'pixi.js';
import type { BiomeId } from '@lofi/shared';
import {
  ART_PALETTE,
  ATMOSPHERE_COLORS,
  TILE_SIZE,
  VIRTUAL_HEIGHT_PX,
  VIRTUAL_WIDTH_PX,
  WORLD_WIDTH_PX,
  WORLD_HEIGHT_PX,
} from '@lofi/shared';
import { createProceduralTexture } from './assets/placeholders';
import type { Camera } from './camera';
import {
  composeLighting,
  evaluateDayNight,
  getDayProgress,
  lerpRgb,
  packRgb,
  type DayNightState,
  type TimeOfDaySetting,
} from './dayNight';
import {
  computeCharacterLightTint,
  computeFireGlow,
  computeLampActivation,
  computeLampGlowFactor,
  computeShadowStyle,
  sampleCanopySunbeams,
  sampleChimneySmoke,
  sampleCloudShadows,
  cloudMask,
  CLOUD_MASK,
  sampleEmbers,
  sampleLanternMoths,
  sampleMistWisps,
  sampleSunbeamMotes,
  sampleWaterReflections,
  type CanopyAnchor,
  type ChimneyAnchor,
  type EmberSource,
  type LanternMothSource,
  type MistAnchor,
  type ReflectionLightInput,
  type ShadowStyle,
  type WaterTileAnchor,
} from './ambientFx';
import type { PointLightShadowSource } from './castShadows';
import type { MapLightSource, ParsedCampfire } from './tiled';
import type { NpcPointLight } from '../systems/npc/types';
import {
  RAIN_INTENSITY,
  evaluateWeather,
  type WeatherPhase,
  type WeatherSetting,
  type WeatherState,
} from './weather';
import { windDriftAt, type WindProfile, type WindSnapshot } from './wind';
import { FireSoundGate } from '../audio/fireSoundGate';
import { WetnessModel, fireVitality, groundWetness } from './wetness';
import { lightningNow, mistStrength, rainbowStrength, thunderBetween, windowDrops, type ThunderEvent } from './storm';
import {
  FOG_BANK_COUNT,
  FOG_BANK_MAX_ALPHA,
  FOG_HALO_MAX,
  FOG_HALO_MAX_ALPHA,
  FOG_POOL_MAX,
  activeFogBanks,
  approachFog,
  dayCycleFogDensity,
  createFogTerrain,
  fogBank,
  fogFieldMultiplier,
  fogLightHalos,
  fogPoolsInView,
  fogVeilAlpha,
  type FogTerrain,
} from './fog';
import { RAIN_LAYERS, createRain, splashFrame, stepRain, streakLength, streakOpacityBoost, activeDropCount, type RainSim } from './rain';

export type WeatherType = WeatherSetting;
export type { WeatherPhase, WeatherSetting, WeatherState };

const GLOW_SIZE_PX = 128;
const VIGNETTE_SIZE_PX = 64;
/** Seconds for the rain to ramp up or die away when the weather changes. */
const RAIN_FADE_SEC = 5;
const LIGHTMAP_W = 320;
const LIGHTMAP_H = 180;

const radialTextureCache = new Map<string, Texture>();

/** Smooth radial gradient for the atmosphere overlay; never used for sprites. */
function createRadialTexture(
  size: number,
  hex: string,
  power: number
): Texture {
  const key = `${size}:${hex.toLowerCase()}:${power}`;
  const cached = radialTextureCache.get(key);
  if (cached) return cached;

  const rgb = parseInt(hex.slice(1), 16);
  const center = (size - 1) / 2;
  const tex = createProceduralTexture(size, size, (x, y) => {
    const dist = Math.hypot(x - center, y - center) / (size / 2);
    const a = Math.pow(Math.max(0, 1 - dist), power);
    return [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, Math.round(255 * a)];
  });
  tex.source.scaleMode = 'linear';
  radialTextureCache.set(key, tex);
  return tex;
}

/** The shadow of one cloud shape, soft at the edges. */
function createCloudShadowTexture(variant: number, hex: string): Texture {
  const key = `cloud:${variant}:${hex}`;
  const cached = radialTextureCache.get(key);
  if (cached) return cached;
  const mask = cloudMask(variant);
  const rgb = parseInt(hex.slice(1), 16);
  const tex = createProceduralTexture(CLOUD_MASK.w, CLOUD_MASK.h, (x, y) => {
    const a = mask[y * CLOUD_MASK.w + x]!;
    return [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, Math.round(255 * a)];
  });
  tex.source.scaleMode = 'linear';
  radialTextureCache.set(key, tex);
  return tex;
}

/**
 * Soft feathered light-shaft texture for atmosphere sunbeams and window shafts:
 * silky horizontal bell-curve edges + smooth fade-in at top and long fade-out at bottom.
 */
function createFeatheredBeamTexture(hex: string): Texture {
  const key = `beam:${hex.toLowerCase()}`;
  const cached = radialTextureCache.get(key);
  if (cached) return cached;

  const w = 64;
  const h = 128;
  const rgb = parseInt(hex.slice(1), 16);
  const tex = createProceduralTexture(w, h, (x, y) => {
    const u = (x + 0.5) / w; // 0..1 across width
    const v = (y + 0.5) / h; // 0..1 along length
    // Gentle widening from top (narrower) to bottom (wider)
    const halfSpread = 0.28 + v * 0.22;
    const distFromCenter = Math.abs(u - 0.5) / halfSpread;
    if (distFromCenter >= 1) return [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, 0];
    const across = Math.pow(Math.cos((distFromCenter * Math.PI) / 2), 1.8);
    const fadeIn = Math.min(1, v / 0.14);
    const fadeOut = Math.pow(Math.max(0, 1 - v), 1.45);
    const a = across * fadeIn * fadeOut;
    return [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, Math.round(255 * a)];
  });
  tex.source.scaleMode = 'linear';
  radialTextureCache.set(key, tex);
  return tex;
}

function createVignetteTexture(): Texture {
  const key = `vignette:${VIGNETTE_SIZE_PX}`;
  const cached = radialTextureCache.get(key);
  if (cached) return cached;

  const rgb = parseInt(ART_PALETTE.outline.character.slice(1), 16);
  const center = (VIGNETTE_SIZE_PX - 1) / 2;
  const tex = createProceduralTexture(VIGNETTE_SIZE_PX, VIGNETTE_SIZE_PX, (x, y) => {
    const dist = Math.hypot(x - center, y - center) / (VIGNETTE_SIZE_PX / 2);
    const a = Math.min(0.65, Math.max(0, dist - 0.6) * 1.1);
    return [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, Math.round(255 * a)];
  });
  tex.source.scaleMode = 'linear';
  radialTextureCache.set(key, tex);
  return tex;
}

export interface AtmosphereOptions {
  lights?: MapLightSource[];
  canopies?: CanopyAnchor[];
  waterTiles?: WaterTileAnchor[];
  mistAnchors?: MistAnchor[];
  chimneys?: ChimneyAnchor[];
  /** Optional container (e.g. in groundDecorLayer) so water reflections stay under piers & players. */
  waterReflectionContainer?: Container;
  isInterior?: boolean;
  timeOfDay?: TimeOfDaySetting;
  weather?: WeatherSetting;
  interiorCenter?: { x: number; y: number };
}

interface FireLightRig {
  kind: 'fire';
  x: number;
  y: number;
  spillX: number;
  spillY: number;
  radius: number;
  color: string;
  bounce: Sprite;
  spill: Sprite;
  core: Sprite;
  baseDiameter: number;
  intensity: number;
  flicker: number;
  shadowWeight: number;
  phase: number;
}

interface HaloLightRig {
  kind: 'window' | 'point';
  x: number;
  y: number;
  spillX?: number;
  spillY?: number;
  radius: number;
  color: string;
  halo: Sprite;
  spill: Sprite | null;
  baseDiameter: number;
  intensity: number;
  flicker: number;
  shadowWeight: number;
  seed: number;
  phase: number;
}

type LightRig = FireLightRig | HaloLightRig;

export class Atmosphere {
  public weather: WeatherType = 'auto';
  public currentBiome: BiomeId = 'forest';
  public timeOfDay: TimeOfDaySetting = 'auto';
  public readonly isInterior: boolean;

  // Pulse glow state (~1.5s boost)
  private pulseStartTimeMs = 0;
  private readonly PULSE_DURATION_MS = 1500;

  // Vignette state (fading over 800 ms)
  private vignetteOn = false;
  private vignetteAlpha = 0;
  private vignetteFadeStartAlpha = 0;
  private vignetteFadeStartTimeMs = 0;
  private readonly VIGNETTE_DURATION_MS = 800;

  // Pixi containers & objects (ordered bottom -> top inside atmosphereLayer)
  private container: Container;
  public readonly ambientMultiplySprite: Sprite;
  private tintOverlay: Graphics;
  private tintAlpha = 0;
  private windowBeamContainer: Container;
  private windowBeamPool: Sprite[] = [];
  private sunbeamContainer: Container;
  private sunbeamPool: Sprite[] = [];
  private staticLightsContainer: Container;
  private dynamicLightsContainer: Container;
  private transientLightsContainer: Container;
  private transientLightPool: Sprite[] = [];
  private transientLightsCache: readonly NpcPointLight[] = [];
  private lightmapStage: Container;
  private lightmapBg: Sprite;
  private lightmapCloudContainer: Container;
  private lightmapCloudPool: Sprite[] = [];
  private lightmapSpotsContainer: Container;
  private lightmapPool: Sprite[] = [];
  private lightmapTexture: RenderTexture | null = null;
  public lastLightmapCount = 0;
  private mistContainer: Container;
  private mistPool: Sprite[] = [];
  private smokeGraphics: Graphics;
  private waterReflectionGraphics: Graphics;
  private emberGraphics: Graphics;
  private moteGraphics: Graphics;
  private staticBeamSources: MapLightSource[] = [];
  private dynamicBeamSources: MapLightSource[] = [];
  private staticEmberSources: EmberSource[] = [];
  private dynamicEmberSources: EmberSource[] = [];
  private staticRigs: LightRig[] = [];
  private dynamicRigs: LightRig[] = [];
  private interiorGlowSprite: Sprite | null = null;
  private canopies: CanopyAnchor[] = [];
  private waterTiles: WaterTileAnchor[] = [];
  private mistAnchors: MistAnchor[] = [];
  private chimneys: ChimneyAnchor[] = [];
  private rainGraphics: Graphics;
  /** Drifting ground mist, a rainbow after the rain, drops on cabin windows, and the lightning flash. */
  private fogContainer: Container;
  private fogSprites: Sprite[] = [];
  private fogSx: number[] = [];
  /** Fog weather: a pale veil over the view and banks of fog drifting past, rolling in and burning off slowly. */
  private fogVeil: Graphics;
  private fogBankSprites: Sprite[] = [];
  private fogPoolSprites: Sprite[] = [];
  private fogHaloSprites: Sprite[] = [];
  private fogTerrain: FogTerrain = createFogTerrain([]);
  public fogLevel = 0;
  private rainbowGraphics: Graphics;
  private rainbowFor = '';
  private windowDropGraphics: Graphics;
  private flashGraphics: Graphics;
  private rainWasOn = false;
  private rainEndedAtMs: number | null = null;
  private lastThunderPollMs: number | null = null;
  private vignetteSprite: Sprite;
  public currentShadowStyle: ShadowStyle = { offsetX: 0, offsetY: 0, alpha: 1 };
  public currentWeatherDarkness = 0;
  public currentPointLightSources: PointLightShadowSource[] = [];
  public currentActiveLights: ReflectionLightInput[] = [];
  private lastDayNightState: DayNightState | null = null;

  // Rain (pure simulation in ./rain.ts) and how hard it is falling right now, eased so showers start and stop gradually
  public readonly rain: RainSim = createRain(7);
  public rainLevel = 0;
  /** How soaked the ground is: rises in rain whether or not you are outdoors, and dries by itself afterwards. */
  public readonly wetness = new WetnessModel();
  private readonly fireSound = new FireSoundGate();
  public lastUpdateMs: number | null = null;

  constructor(
    atmosphereLayer: Container,
    campfires: ParsedCampfire[] = [],
    options: AtmosphereOptions = {}
  ) {
    this.container = atmosphereLayer;
    this.isInterior = Boolean(options.isInterior);
    this.timeOfDay = options.timeOfDay ?? 'auto';
    this.weather = options.weather ?? 'auto';
    this.canopies = options.canopies ? [...options.canopies] : [];
    this.waterTiles = options.waterTiles ? [...options.waterTiles] : [];
    this.fogTerrain = createFogTerrain(this.waterTiles);
    this.mistAnchors = options.mistAnchors ? [...options.mistAnchors] : [];
    this.chimneys = options.chimneys ? [...options.chimneys] : [];

    // 1. True 2D Lightmap (ambient sky/night color + drifting cloud shadows + additive light cutouts)
    this.lightmapStage = new Container();
    this.lightmapStage.label = 'lightmapStage';
    this.lightmapBg = new Sprite(Texture.WHITE);
    this.lightmapBg.width = LIGHTMAP_W;
    this.lightmapBg.height = LIGHTMAP_H;
    this.lightmapBg.tint = 0xffffff;
    this.lightmapStage.addChild(this.lightmapBg);

    this.lightmapCloudContainer = new Container();
    this.lightmapCloudContainer.label = 'lightmapClouds';
    this.lightmapStage.addChild(this.lightmapCloudContainer);

    this.lightmapSpotsContainer = new Container();
    this.lightmapSpotsContainer.label = 'lightmapSpots';
    this.lightmapStage.addChild(this.lightmapSpotsContainer);

    this.ambientMultiplySprite = new Sprite(Texture.WHITE);
    this.ambientMultiplySprite.label = 'ambientMultiply';
    this.ambientMultiplySprite.blendMode = 'multiply';
    this.ambientMultiplySprite.tint = 0xffffff;
    this.ambientMultiplySprite.width = WORLD_WIDTH_PX;
    this.ambientMultiplySprite.height = WORLD_HEIGHT_PX;
    this.container.addChild(this.ambientMultiplySprite);

    // 2. Subtle rain / twilight haze (below warm lights so fires & windows stay luminous)
    this.tintOverlay = new Graphics();
    this.tintOverlay.label = 'twilightHaze';
    this.tintOverlay
      .rect(0, 0, WORLD_WIDTH_PX, WORLD_HEIGHT_PX)
      .fill(ATMOSPHERE_COLORS.twilightTint);
    this.tintOverlay.alpha = 0;
    this.container.addChild(this.tintOverlay);

    // 3. Feathered interior window shafts + sky-anchored outdoor forest sunbeams
    this.windowBeamContainer = new Container();
    this.windowBeamContainer.label = 'windowBeams';
    this.container.addChild(this.windowBeamContainer);

    // Rippling water reflections (in groundDecorLayer when provided so piers/players stay above, else above ambient)
    this.waterReflectionGraphics = new Graphics();
    this.waterReflectionGraphics.label = 'waterReflections';
    this.waterReflectionGraphics.blendMode = 'add';
    (options.waterReflectionContainer ?? this.container).addChild(this.waterReflectionGraphics);

    this.mistContainer = new Container();
    this.mistContainer.label = 'riverMist';
    this.container.addChild(this.mistContainer);

    this.sunbeamContainer = new Container();
    this.sunbeamContainer.label = 'forestSunbeams';
    this.container.addChild(this.sunbeamContainer);

    this.smokeGraphics = new Graphics();
    this.smokeGraphics.label = 'chimneySmoke';
    this.container.addChild(this.smokeGraphics);

    // 4. Static & dynamic asset-driven warm light containers (above ambient darkness)
    this.staticLightsContainer = new Container();
    this.staticLightsContainer.label = 'staticLights';
    this.container.addChild(this.staticLightsContainer);

    this.dynamicLightsContainer = new Container();
    this.dynamicLightsContainer.label = 'dynamicLights';
    this.container.addChild(this.dynamicLightsContainer);

    this.transientLightsContainer = new Container();
    this.transientLightsContainer.label = 'npcLights';
    this.container.addChild(this.transientLightsContainer);

    // Merge asset-defined map lights with legacy ParsedCampfire objects (deduplicating nearby fire lights)
    const mergedLights: MapLightSource[] = [...(options.lights ?? [])];
    for (const campfire of campfires) {
      const cx = campfire.x + TILE_SIZE / 2;
      const cy = campfire.y + TILE_SIZE / 2;
      const alreadyHasFire = mergedLights.some(
        (l) => l.kind === 'fire' && Math.hypot(l.x - cx, l.y - cy) < 24
      );
      if (!alreadyHasFire) {
        mergedLights.push({
          kind: 'fire',
          x: cx,
          y: cy,
          radius: 105,
          color: ART_PALETTE.light.bloom,
          intensity: 1,
          spillX: cx,
          spillY: cy + 12,
          flicker: 0.6,
          shadowWeight: 2.2,
        });
      }
    }

    this.buildLightRigs(
      mergedLights,
      this.staticLightsContainer,
      this.staticRigs,
      this.staticBeamSources,
      this.staticEmberSources
    );

    // 4b. Rising fire embers + sunbeam dust motes & lantern moths (above warm light pools)
    this.emberGraphics = new Graphics();
    this.emberGraphics.label = 'fireEmbers';
    this.emberGraphics.blendMode = 'add';
    this.container.addChild(this.emberGraphics);

    this.moteGraphics = new Graphics();
    this.moteGraphics.label = 'sunbeamMotesAndMoths';
    this.moteGraphics.blendMode = 'add';
    this.container.addChild(this.moteGraphics);

    // 5. Cozy cabin interior hearth glow
    if (this.isInterior && options.interiorCenter) {
      const glow = new Sprite(createRadialTexture(GLOW_SIZE_PX, ART_PALETTE.light.bloom, 2.1));
      glow.label = 'interiorHearthGlow';
      glow.anchor.set(0.5, 0.5);
      glow.position.set(options.interiorCenter.x, options.interiorCenter.y);
      glow.width = 340;
      glow.height = 240;
      glow.blendMode = 'add';
      glow.alpha = 0.2;
      this.container.addChild(glow);
      this.interiorGlowSprite = glow;
    }

    // 5c. Rainbow and ground mist hang in the air behind the rain
    this.rainbowGraphics = new Graphics();
    this.rainbowGraphics.label = 'rainbow';
    this.rainbowGraphics.alpha = 0;
    this.container.addChild(this.rainbowGraphics);
    this.fogContainer = new Container();
    this.fogContainer.label = 'groundMist';
    const mistTexture = createRadialTexture(128, ART_PALETTE.water.shimmer, 1.5);
    for (let i = 0; i < 9; i++) {
      const wisp = new Sprite(mistTexture);
      wisp.anchor.set(0.5);
      wisp.width = 190 + (i % 3) * 50;
      wisp.height = 70 + (i % 4) * 14;
      wisp.alpha = 0;
      this.fogContainer.addChild(wisp);
      this.fogSprites.push(wisp);
      this.fogSx.push((i / 9) * 600 + (i % 3) * 37);
    }
    this.container.addChild(this.fogContainer);
    this.fogVeil = new Graphics();
    this.fogVeil.label = 'fogVeil';
    this.fogVeil.visible = false;
    this.container.addChild(this.fogVeil);
    const fogPools = new Container();
    fogPools.label = 'fogPools';
    for (let i = 0; i < FOG_POOL_MAX; i++) {
      const pool = new Sprite(mistTexture);
      pool.visible = false;
      fogPools.addChild(pool);
      this.fogPoolSprites.push(pool);
    }
    this.container.addChild(fogPools);
    const fogBanks = new Container();
    fogBanks.label = 'fogBanks';
    for (let i = 0; i < FOG_BANK_COUNT; i++) {
      const bank = new Sprite(mistTexture);
      bank.visible = false;
      fogBanks.addChild(bank);
      this.fogBankSprites.push(bank);
    }
    this.container.addChild(fogBanks);
    // light scattering in the fog: soft additive halos around lights, in each light's own colour
    const fogHalos = new Container();
    fogHalos.label = 'fogHalos';
    const haloTexture = createRadialTexture(128, '#ffffff', 2);
    for (let i = 0; i < FOG_HALO_MAX; i++) {
      const halo = new Sprite(haloTexture);
      halo.anchor.set(0.5);
      halo.blendMode = 'add';
      halo.visible = false;
      fogHalos.addChild(halo);
      this.fogHaloSprites.push(halo);
    }
    this.container.addChild(fogHalos);

    // 6. Rain particles (crisp 1x3 streaks, outdoors only)
    this.rainGraphics = new Graphics();
    this.rainGraphics.label = 'rainStreaks';
    this.container.addChild(this.rainGraphics);

    // 6b. Drops on cabin windows, then the lightning flash above everything else but the focus vignette
    this.windowDropGraphics = new Graphics();
    this.windowDropGraphics.label = 'windowDrops';
    this.container.addChild(this.windowDropGraphics);
    this.flashGraphics = new Graphics();
    this.flashGraphics.label = 'lightningFlash';
    this.flashGraphics.blendMode = 'add';
    this.container.addChild(this.flashGraphics);

    // 7. Pomodoro focus vignette, stretched over the viewport
    this.vignetteSprite = new Sprite(createVignetteTexture());
    this.vignetteSprite.label = 'focusVignette';
    this.vignetteSprite.alpha = 0;
    this.container.addChild(this.vignetteSprite);
  }

  private buildLightRigs(
    sources: MapLightSource[],
    parent: Container,
    rigsOut: LightRig[],
    beamsOut: MapLightSource[],
    embersOut: EmberSource[]
  ): void {
    sources.forEach((light, idx) => {
      if (light.kind === 'beam') {
        beamsOut.push(light);
        return;
      }

      const radius = Math.max(8, light.radius);
      const diameter = radius * 2;
      const intensity = light.intensity ?? 1;
      const primaryHex = light.color ?? (light.kind === 'window' ? ART_PALETTE.light.inner : ART_PALETTE.light.bloom);

      if (light.kind === 'fire') {
        const bounce = new Sprite(createRadialTexture(GLOW_SIZE_PX, primaryHex, 2.1));
        bounce.label = 'campfireBounce';
        bounce.anchor.set(0.5, 0.5);
        bounce.position.set(light.x, light.y);
        bounce.width = diameter;
        bounce.height = diameter * 0.9;
        bounce.blendMode = 'add';
        bounce.alpha = 0.28 * intensity;
        parent.addChild(bounce);

        const spill = new Sprite(createRadialTexture(GLOW_SIZE_PX, ART_PALETTE.light.outer, 1.9));
        spill.label = 'campfireSpill';
        spill.anchor.set(0.5, 0.5);
        spill.position.set(light.spillX ?? light.x, light.spillY ?? light.y + 12);
        spill.width = diameter * 0.8;
        spill.height = diameter * 0.45;
        spill.blendMode = 'add';
        spill.alpha = 0.24 * intensity;
        parent.addChild(spill);

        const core = new Sprite(createRadialTexture(GLOW_SIZE_PX, ART_PALETTE.light.inner, 2.4));
        core.label = 'campfireCore';
        core.anchor.set(0.5, 0.5);
        core.position.set(light.x, light.y - 2);
        core.width = diameter * 0.34;
        core.height = diameter * 0.32;
        core.blendMode = 'add';
        core.alpha = 0.34 * intensity;
        parent.addChild(core);

        rigsOut.push({
          kind: 'fire',
          x: light.x,
          y: light.y,
          spillX: light.spillX ?? light.x,
          spillY: light.spillY ?? light.y + 12,
          radius,
          color: primaryHex,
          bounce,
          spill,
          core,
          baseDiameter: diameter,
          intensity,
          flicker: light.flicker ?? 0.6,
          shadowWeight: light.shadowWeight ?? 2.0,
          phase: idx * 1.7,
        });
        embersOut.push({ x: light.x, y: light.y, intensity });
        return;
      }

      // 'window' or 'point' light
      let spill: Sprite | null = null;
      if (light.spillX !== undefined || light.spillY !== undefined) {
        const spillColor = light.kind === 'window' ? ART_PALETTE.light.bloom : primaryHex;
        spill = new Sprite(createRadialTexture(GLOW_SIZE_PX, spillColor, 2.0));
        spill.label = light.kind === 'window' ? 'windowSpill' : 'pointSpill';
        spill.anchor.set(0.5, 0.5);
        spill.position.set(light.spillX ?? light.x, light.spillY ?? light.y + radius * 0.8);
        spill.width = diameter * 1.12;
        spill.height = diameter * 0.55;
        spill.blendMode = 'add';
        spill.alpha = 0.2 * intensity;
        parent.addChild(spill);
      }

      const halo = new Sprite(createRadialTexture(GLOW_SIZE_PX, primaryHex, 2.2));
      halo.label = light.kind === 'window' ? 'windowHalo' : 'pointGlow';
      halo.anchor.set(0.5, 0.5);
      halo.position.set(light.x, light.y);
      halo.width = diameter;
      halo.height = diameter;
      halo.blendMode = 'add';
      halo.alpha = 0.26 * intensity;
      parent.addChild(halo);

      rigsOut.push({
        kind: light.kind,
        x: light.x,
        y: light.y,
        spillX: light.spillX,
        spillY: light.spillY,
        radius,
        color: primaryHex,
        halo,
        spill,
        baseDiameter: diameter,
        intensity,
        flicker: light.flicker ?? (light.kind === 'window' ? 0.2 : 0.1),
        shadowWeight: light.shadowWeight ?? 1.0,
        seed: light.duskSeed ?? (Math.round(light.x) * 31 + Math.round(light.y)),
        phase: idx * 2.13,
      });
    });
  }

  /** Replace dynamic lights (e.g. player-placed cabin decor props with `def.lights`). */
  public setDynamicLights(lights: MapLightSource[]): void {
    for (const child of this.dynamicLightsContainer.removeChildren()) {
      child.destroy();
    }
    this.dynamicRigs = [];
    this.dynamicBeamSources = [];
    this.dynamicEmberSources = [];
    this.buildLightRigs(
      lights,
      this.dynamicLightsContainer,
      this.dynamicRigs,
      this.dynamicBeamSources,
      this.dynamicEmberSources
    );
  }

  /** Zero-allocation update of moving NPC point lights (e.g., Firefly NPCs). */
  public setTransientLights(lights: readonly NpcPointLight[]): void {
    this.transientLightsCache = lights;
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i]!;
      let sprite = this.transientLightPool[i];
      if (!sprite) {
        sprite = new Sprite(createRadialTexture(GLOW_SIZE_PX, l.color, 2.2));
        sprite.label = 'npcPointLight';
        sprite.anchor.set(0.5, 0.5);
        sprite.blendMode = 'add';
        this.transientLightsContainer.addChild(sprite);
        this.transientLightPool.push(sprite);
      } else {
        const tex = createRadialTexture(GLOW_SIZE_PX, l.color, 2.2);
        if (sprite.texture !== tex) sprite.texture = tex;
      }
      sprite.visible = true;
      sprite.position.set(l.x, l.y);
      const d = Math.max(4, l.radius * 2);
      sprite.width = d;
      sprite.height = d;
      sprite.alpha = l.alpha;
    }
    for (let i = lights.length; i < this.transientLightPool.length; i++) {
      this.transientLightPool[i]!.visible = false;
    }
  }

  /** Smoothly approaches 1 while it rains or during focus, 0 otherwise. */
  public stepTint(dtSec: number): number {
    const target = this.isRaining() || this.vignetteOn ? 1 : 0;
    const step = (Math.max(0, dtSec) * 1000) / this.VIGNETTE_DURATION_MS;
    this.tintAlpha =
      target > this.tintAlpha
        ? Math.min(target, this.tintAlpha + step)
        : Math.max(target, this.tintAlpha - step);
    return this.tintAlpha;
  }

  public setWeather(weather: WeatherType): void {
    this.weather = weather;
  }

  public setBiome(biome: BiomeId): void {
    this.currentBiome = biome;
  }

  public setTimeOfDay(setting: TimeOfDaySetting): void {
    this.timeOfDay = setting;
  }

  public getDayNightState(nowMs = Date.now()): DayNightState {
    return evaluateDayNight(this.timeOfDay, nowMs);
  }

  /**
   * Triggers a campfire glow boost of ~1.5 s.
   */
  public pulseGlow(nowMs = Date.now()): void {
    this.pulseStartTimeMs = nowMs;
  }

  /**
   * Toggles vignette on/off, fading smoothly over 800 ms.
   */
  public setVignette(on: boolean, nowMs = Date.now()): void {
    if (this.vignetteOn === on) return;
    this.vignetteFadeStartAlpha = this.getVignetteAlpha(nowMs);
    this.vignetteAlpha = this.vignetteFadeStartAlpha;
    this.vignetteOn = on;
    this.vignetteFadeStartTimeMs = nowMs;
  }

  public getWeatherState(nowMs = Date.now(), worldX = 0): WeatherState {
    return evaluateWeather(this.weather, this.isInterior, nowMs, worldX);
  }

  /** How well a campfire burns in the current wet (1 dry, 0 drowned); indoor hearths are never wet. */
  public getFireVitality(): number {
    return this.isInterior ? 1 : fireVitality(this.wetness.soak);
  }

  /**
   * How loud campfires crackle now (0..1). Called from the audio timer, so it advances the wetness itself: the Pixi
   * ticker that normally does is paused while the tab is hidden.
   */
  public getFireSoundLevel(nowMs = Date.now()): number {
    this.wetness.step(nowMs, RAIN_INTENSITY[this.getWeatherState(nowMs).phase]);
    return this.fireSound.update(this.getDayNightState(nowMs), this.isInterior, this.getFireVitality(), nowMs);
  }

  /** Campfire glow now: lit by dusk and by day/night, and fading with the fire's own vitality in the wet. */
  private fireGlowNow(dayNight: DayNightState, nowMs: number): number {
    return computeFireGlow(dayNight, this.isInterior, nowMs) * this.getFireVitality();
  }

  public isRaining(nowMs = Date.now()): boolean {
    return this.getWeatherState(nowMs).isRaining;
  }

  public getWindProfile(nowMs = Date.now()): WindProfile {
    return this.getWeatherState(nowMs).windProfile;
  }

  public getWindSnapshot(nowMs = Date.now(), worldX = 0): WindSnapshot {
    return this.getWeatherState(nowMs, worldX).wind;
  }

  public getCampfireGlowBoost(nowMs = Date.now()): {
    scale: number;
    alpha: number;
  } {
    // Wall-clock sine flicker
    const flicker =
      Math.sin(nowMs * 0.007) * 0.08 + Math.sin(nowMs * 0.017) * 0.04;

    // Pulse boost (~1.5 s boost)
    let pulseBoost = 0;
    const pulseElapsed = nowMs - this.pulseStartTimeMs;
    if (pulseElapsed >= 0 && pulseElapsed < this.PULSE_DURATION_MS) {
      const progress = pulseElapsed / this.PULSE_DURATION_MS;
      pulseBoost = Math.sin(progress * Math.PI) * 0.55;
    }

    const scale = 1.0 + flicker + pulseBoost;
    const alpha = Math.min(0.75, 0.45 + flicker * 0.5 + pulseBoost * 0.35);

    return { scale, alpha };
  }

  public getVignetteAlpha(nowMs = Date.now()): number {
    const targetAlpha = this.vignetteOn ? 1.0 : 0.0;
    const elapsed = nowMs - this.vignetteFadeStartTimeMs;
    if (elapsed >= this.VIGNETTE_DURATION_MS) {
      return targetAlpha;
    }
    const t = Math.max(0, elapsed / this.VIGNETTE_DURATION_MS);
    // Smoothstep transition
    const smoothT = t * t * (3 - 2 * t);
    return (
      this.vignetteFadeStartAlpha +
      (targetAlpha - this.vignetteFadeStartAlpha) * smoothT
    );
  }

  private updateLightRigs(
    rigs: LightRig[],
    nowMs: number,
    dayNight: DayNightState,
    fireScale: number,
    fireAlpha: number,
    boost: number,
    shadowSourcesOut: PointLightShadowSource[],
    activeLightsOut: ReflectionLightInput[],
    activeLanternsOut: LanternMothSource[]
  ): void {
    for (const rig of rigs) {
      if (rig.kind === 'fire') {
        // Campfires are banked down by day like street lamps: no glow, shadows or reflections until dusk
        const fireGlow = this.fireGlowNow(dayNight, nowMs);
        if (fireGlow <= 0.005) {
          rig.bounce.alpha = 0;
          rig.spill.alpha = 0;
          rig.core.alpha = 0;
          continue;
        }
        const localFlicker = Math.sin(nowMs * 0.009 + rig.phase) * 0.05 * rig.flicker;
        const s = 1 + (fireScale - 1) * (0.4 + 0.6 * rig.flicker) + localFlicker;
        const d = rig.baseDiameter;

        // Subtle atmospheric bloom on top (true surface illumination now happens inside the lightmap!)
        rig.bounce.width = d * s;
        rig.bounce.height = d * 0.9 * s;
        rig.bounce.alpha = Math.min(0.32, fireAlpha * (0.2 + boost * 0.22) * rig.intensity) * fireGlow;

        rig.spill.width = d * 0.8 * (1 + (s - 1) * 0.75);
        rig.spill.height = d * 0.45 * (1 + (s - 1) * 0.75);
        rig.spill.alpha = Math.min(0.28, fireAlpha * (0.18 + boost * 0.2) * rig.intensity) * fireGlow;

        rig.core.width = d * 0.34 * (1 + (s - 1) * 0.6);
        rig.core.height = d * 0.32 * (1 + (s - 1) * 0.6);
        rig.core.alpha = Math.min(0.45, fireAlpha * (0.34 + boost * 0.24) * rig.intensity) * fireGlow;

        shadowSourcesOut.push({
          x: rig.x,
          y: rig.y,
          radius: rig.radius,
          strength: rig.intensity * 0.9 * fireGlow,
          shadowWeight: rig.shadowWeight,
          flickerScale: s,
        });
        activeLightsOut.push({
          x: rig.x,
          y: rig.y,
          radius: rig.radius,
          color: ART_PALETTE.light.inner,
          intensity: rig.intensity * fireGlow,
        });
        continue;
      }

      // Staggered dusk/dawn activation so street lamps & cottage windows switch off by day and light up at dusk
      const act = computeLampActivation(dayNight, rig.seed, this.isInterior, nowMs);
      const glow = computeLampGlowFactor(act);
      const shimmer = 1 + Math.sin(nowMs * 0.0024 + rig.phase) * 0.12 * rig.flicker;
      const haloBase = rig.kind === 'window' ? 0.06 + boost * 0.16 : 0.09 + boost * 0.18;
      rig.halo.alpha = glow <= 0.005 ? 0 : Math.min(0.32, haloBase * rig.intensity * shimmer * glow);
      if (rig.spill) {
        const spillBase = rig.kind === 'window' ? 0.04 + boost * 0.14 : 0.06 + boost * 0.15;
        rig.spill.alpha = glow <= 0.005 ? 0 : Math.min(0.26, spillBase * rig.intensity * shimmer * glow);
      }
      if (glow > 0.02) {
        const gx = rig.spillX ?? rig.x;
        const gy = rig.spillY ?? rig.y;
        activeLightsOut.push({
          x: gx,
          y: gy,
          radius: rig.radius,
          color: rig.color,
          intensity: rig.intensity * glow,
        });
        if (rig.kind === 'point') {
          shadowSourcesOut.push({
            x: gx,
            y: gy,
            radius: rig.radius,
            strength: rig.intensity * glow * (0.3 + 0.65 * boost),
            shadowWeight: rig.shadowWeight,
            flickerScale: shimmer,
          });
          activeLanternsOut.push({
            x: rig.x,
            y: rig.y,
            activation: act,
            seed: rig.seed,
          });
        }
      }
    }
  }

  /**
   * Populates the offscreen lightmap stage with every active light source (campfires, windows,
   * point lamps, firefly NPCs, cabin hearth) so lights genuinely illuminate surfaces through night/twilight.
   */
  private renderLightmap(
    renderer: Renderer | undefined,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number,
    ambientTint: number,
    dayNight: DayNightState,
    weatherDarkness: number,
    nowMs: number,
    fireScale: number
  ): boolean {
    const sx = LIGHTMAP_W / Math.max(1, viewW);
    const sy = LIGHTMAP_H / Math.max(1, viewH);
    this.lightmapBg.tint = ambientTint;

    // 1. Drifting cloud shadows across sunlit meadows (stamped before additive lights so lamps cut through)
    const clouds = sampleCloudShadows(
      dayNight,
      weatherDarkness,
      this.isInterior,
      { x: camX, y: camY, w: viewW, h: viewH },
      nowMs
    );
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i]!;
      let sp = this.lightmapCloudPool[i];
      if (!sp) {
        sp = new Sprite();
        sp.anchor.set(0.5, 0.5);
        this.lightmapCloudContainer.addChild(sp);
        this.lightmapCloudPool.push(sp);
      }
      sp.visible = true;
      sp.texture = createCloudShadowTexture(c.variant, ART_PALETTE.stone.deep);
      sp.position.set((c.x - camX) * sx, (c.y - camY) * sy);
      sp.width = c.width * sx;
      sp.height = c.height * sy;
      sp.alpha = c.alpha;
    }
    for (let i = clouds.length; i < this.lightmapCloudPool.length; i++) {
      this.lightmapCloudPool[i]!.visible = false;
    }

    let count = 0;
    const addSpot = (
      wx: number,
      wy: number,
      ww: number,
      wh: number,
      hex: string,
      alpha: number,
      power = 1.65
    ) => {
      if (alpha <= 0.01) return;
      // Cull spots completely outside the visible viewport
      if (wx + ww * 0.6 < camX || wx - ww * 0.6 > camX + viewW || wy + wh * 0.6 < camY || wy - wh * 0.6 > camY + viewH) {
        return;
      }
      const tex = createRadialTexture(GLOW_SIZE_PX, hex, power);
      let sp = this.lightmapPool[count];
      if (!sp) {
        sp = new Sprite(tex);
        sp.anchor.set(0.5, 0.5);
        sp.blendMode = 'add';
        this.lightmapSpotsContainer.addChild(sp);
        this.lightmapPool.push(sp);
      } else if (sp.texture !== tex) {
        sp.texture = tex;
      }
      sp.visible = true;
      sp.position.set((wx - camX) * sx, (wy - camY) * sy);
      sp.width = ww * sx;
      sp.height = wh * sy;
      sp.alpha = Math.min(1, alpha);
      count++;
    };

    const allRigs = this.dynamicRigs.length > 0 ? [...this.staticRigs, ...this.dynamicRigs] : this.staticRigs;
    for (const rig of allRigs) {
      if (rig.kind === 'fire') {
        const localFlicker = Math.sin(nowMs * 0.009 + rig.phase) * 0.05 * rig.flicker;
        const s = 1 + (fireScale - 1) * (0.4 + 0.6 * rig.flicker) + localFlicker;
        const d = rig.baseDiameter * 1.28 * s;
        const fireGlow = this.fireGlowNow(dayNight, nowMs);
        if (fireGlow <= 0.005) continue;
        // Broad warm illumination lifting night shadows back up to vivid full albedo!
        addSpot(rig.x, rig.y + 4, d, d * 0.88, ART_PALETTE.light.inner, 0.92 * rig.intensity * fireGlow, 1.5);
        // Bright crisp warm center right around logs & nearby chairs
        addSpot(rig.spillX, rig.spillY, d * 0.62, d * 0.48, ART_PALETTE.light.core, 0.72 * rig.intensity * fireGlow, 1.8);
      } else if (rig.kind === 'window') {
        const glow = computeLampGlowFactor(computeLampActivation(dayNight, rig.seed, this.isInterior, nowMs));
        if (glow <= 0.005) continue;
        const shimmer = 1 + Math.sin(nowMs * 0.0024 + rig.phase) * 0.08 * rig.flicker;
        const d = rig.baseDiameter * 1.45;
        addSpot(rig.x, rig.y, d, d, ART_PALETTE.light.inner, 0.78 * rig.intensity * shimmer * glow, 1.6);
        if (rig.spillX !== undefined || rig.spillY !== undefined) {
          addSpot(
            rig.spillX ?? rig.x,
            rig.spillY ?? rig.y + rig.radius,
            d * 1.25,
            d * 0.68,
            ART_PALETTE.light.core,
            0.85 * rig.intensity * shimmer * glow,
            1.55
          );
        }
      } else {
        // Point lamp / lantern (dusk-activated)
        const glow = computeLampGlowFactor(computeLampActivation(dayNight, rig.seed, this.isInterior, nowMs));
        if (glow <= 0.005) continue;
        const shimmer = 1 + Math.sin(nowMs * 0.0024 + rig.phase) * 0.08 * rig.flicker;
        const d = rig.baseDiameter * 1.25;
        addSpot(rig.x, rig.y, d, d * 0.92, rig.color, 0.9 * rig.intensity * shimmer * glow, 1.55);
        if (rig.spillX !== undefined || rig.spillY !== undefined) {
          addSpot(rig.spillX ?? rig.x, rig.spillY ?? rig.y + rig.radius * 0.8, d * 0.9, d * 0.55, ART_PALETTE.light.core, 0.65 * rig.intensity * shimmer * glow, 1.7);
        }
      }
    }

    // Cabin interior warm hearth illumination
    if (this.interiorGlowSprite) {
      addSpot(
        this.interiorGlowSprite.x,
        this.interiorGlowSprite.y,
        360,
        260,
        ART_PALETTE.light.inner,
        0.55,
        1.5
      );
    }

    // Firefly NPC real illumination specks!
    for (const fl of this.transientLightsCache) {
      if (fl.alpha <= 0.03) continue;
      const d = Math.max(16, fl.radius * 2.4);
      addSpot(fl.x, fl.y, d, d, fl.color, Math.min(0.85, fl.alpha * 1.45), 1.7);
    }

    for (let i = count; i < this.lightmapPool.length; i++) {
      this.lightmapPool[i]!.visible = false;
    }
    this.lastLightmapCount = count;

    if (!renderer || typeof renderer.render !== 'function') {
      return false;
    }

    if (!this.lightmapTexture) {
      this.lightmapTexture = RenderTexture.create({
        width: LIGHTMAP_W,
        height: LIGHTMAP_H,
        scaleMode: 'linear',
      });
    }
    renderer.render({
      container: this.lightmapStage,
      target: this.lightmapTexture,
      clear: true,
    });
    return true;
  }

  public destroy(): void {
    if (this.lightmapTexture) {
      this.lightmapTexture.destroy(true);
      this.lightmapTexture = null;
    }
    if (!this.waterReflectionGraphics.destroyed) {
      this.waterReflectionGraphics.destroy();
    }
    this.lightmapStage.destroy({ children: true });
  }

  /** Subtle warm/cool 0xRRGGBB light tint for characters standing in lamp pools vs deep forest night shade. */
  public getCharacterLightTint(x: number, y: number, nowMs = Date.now()): number {
    const dayNight = this.lastDayNightState ?? this.getDayNightState(nowMs);
    return computeCharacterLightTint(x, y, this.currentActiveLights, dayNight, this.isInterior);
  }

  public update(camera: Camera, nowMs = Date.now(), renderer?: Renderer): void {
    const dt =
      this.lastUpdateMs === null
        ? 0
        : Math.max(0, Math.min(1.0, (nowMs - this.lastUpdateMs) / 1000));
    this.lastUpdateMs = nowMs;

    const viewW = camera.viewportW / camera.zoom;
    const viewH = camera.viewportH / camera.zoom;
    const camX = camera.snappedX;
    const camY = camera.snappedY;

    // 1. Evaluate Day/Night + Biome + Rain/Focus ambient lighting
    const weatherDarkness = this.stepTint(dt);
    this.currentWeatherDarkness = weatherDarkness;
    const dayNight = this.getDayNightState(nowMs);
    this.lastDayNightState = dayNight;
    const composed = composeLighting({
      dayNight,
      biome: this.currentBiome,
      weatherDarkness,
      isInterior: this.isInterior,
    });

    // Compute fire flicker early so lightmap illumination stays locked to flame animation
    const { scale, alpha } = this.getCampfireGlowBoost(nowMs);

    // Render true 2D illumination lightmap when Pixi renderer is available; fallback to flat tint in headless tests
    const usedLightmap = this.renderLightmap(
      renderer,
      camX,
      camY,
      viewW,
      viewH,
      composed.ambientTint,
      dayNight,
      weatherDarkness,
      nowMs,
      scale
    );

    if (usedLightmap && this.lightmapTexture) {
      if (this.ambientMultiplySprite.texture !== this.lightmapTexture) {
        this.ambientMultiplySprite.texture = this.lightmapTexture;
      }
      this.ambientMultiplySprite.position.set(camX, camY);
      this.ambientMultiplySprite.width = viewW;
      this.ambientMultiplySprite.height = viewH;
      this.ambientMultiplySprite.tint = 0xffffff;
      // Keep tintOverlay off when lightmap is active so dark haze doesn't dull brightly lit fire/window pools
      this.tintOverlay.alpha = 0;
    } else {
      if (this.ambientMultiplySprite.texture !== Texture.WHITE) {
        this.ambientMultiplySprite.texture = Texture.WHITE;
      }
      this.ambientMultiplySprite.position.set(camX - 2, camY - 2);
      this.ambientMultiplySprite.width = viewW + 4;
      this.ambientMultiplySprite.height = viewH + 4;
      this.ambientMultiplySprite.tint = composed.ambientTint;
      const haze = this.isInterior
        ? weatherDarkness * 0.25
        : Math.min(1, weatherDarkness * 0.55 + dayNight.hazeAlpha * 0.45);
      this.tintOverlay.alpha = haze;
    }

    // 2. Feathered interior window light shafts (top-left slant matching global light direction)
    const allBeams =
      this.dynamicBeamSources.length > 0
        ? [...this.staticBeamSources, ...this.dynamicBeamSources]
        : this.staticBeamSources;
    const beamCount = composed.windowBeamAlpha > 0.01 ? allBeams.length : 0;
    const whiteBeamTex = createFeatheredBeamTexture('#ffffff');
    for (let i = 0; i < beamCount; i++) {
      const src = allBeams[i]!;
      let sprite = this.windowBeamPool[i];
      if (!sprite) {
        sprite = new Sprite(whiteBeamTex);
        sprite.label = 'windowBeam';
        sprite.anchor.set(0.5, 0);
        sprite.blendMode = 'add';
        this.windowBeamContainer.addChild(sprite);
        this.windowBeamPool.push(sprite);
      }
      const len = Math.max(28, src.radius * 1.15);
      sprite.visible = true;
      sprite.position.set(src.x, src.y);
      sprite.width = 34;
      sprite.height = len;
      sprite.rotation = -0.45;
      sprite.tint = composed.windowBeamTint;
      sprite.alpha = Math.min(0.6, composed.windowBeamAlpha * 0.65 * (src.intensity ?? 1));
    }
    for (let i = beamCount; i < this.windowBeamPool.length; i++) {
      this.windowBeamPool[i]!.visible = false;
    }

    // 2b. Canopy-edge forest sunbeams anchored to real trees & aligned with the real sun arc
    const sunBeams = !this.isInterior
      ? sampleCanopySunbeams(
          this.canopies,
          dayNight.sun,
          { x: camX, y: camY, w: viewW, h: viewH },
          nowMs,
          dayNight.sunbeamAlpha * (1 - weatherDarkness),
          dayNight.phase === 'golden'
        )
      : [];
    const goldenBlend = Math.max(0, Math.min(1, (dayNight.warmLightBoost - 0.36) / 0.4));
    const sunbeamTint = packRgb(lerpRgb([255, 243, 168], [255, 196, 92], goldenBlend));
    for (let i = 0; i < sunBeams.length; i++) {
      const b = sunBeams[i]!;
      let sprite = this.sunbeamPool[i];
      if (!sprite) {
        sprite = new Sprite(whiteBeamTex);
        sprite.label = 'forestSunbeam';
        sprite.anchor.set(0.5, 0);
        sprite.blendMode = 'add';
        this.sunbeamContainer.addChild(sprite);
        this.sunbeamPool.push(sprite);
      } else if (sprite.texture !== whiteBeamTex) {
        sprite.texture = whiteBeamTex;
      }
      sprite.visible = true;
      sprite.position.set(b.x, b.y);
      sprite.width = b.width;
      sprite.height = b.length;
      sprite.rotation = b.rotation;
      sprite.tint = sunbeamTint;
      sprite.alpha = b.alpha;
    }
    for (let i = sunBeams.length; i < this.sunbeamPool.length; i++) {
      this.sunbeamPool[i]!.visible = false;
    }

    const viewRect = { x: camX, y: camY, w: viewW, h: viewH };

    // 2c. Dawn & riverbank mist ribbons
    const mistWisps = sampleMistWisps(
      this.mistAnchors,
      dayNight,
      weatherDarkness,
      this.isInterior,
      viewRect,
      nowMs
    );
    for (let i = 0; i < mistWisps.length; i++) {
      const w = mistWisps[i]!;
      const tex = createRadialTexture(GLOW_SIZE_PX, w.color, 1.45);
      let sp = this.mistPool[i];
      if (!sp) {
        sp = new Sprite(tex);
        sp.label = 'mistWisp';
        sp.anchor.set(0.5, 0.5);
        this.mistContainer.addChild(sp);
        this.mistPool.push(sp);
      } else if (sp.texture !== tex) {
        sp.texture = tex;
      }
      sp.visible = true;
      sp.position.set(w.x, w.y);
      sp.width = w.width;
      sp.height = w.height;
      sp.alpha = w.alpha;
    }
    for (let i = mistWisps.length; i < this.mistPool.length; i++) {
      this.mistPool[i]!.visible = false;
    }

    // 2d. Cozy cottage chimney smoke puffs (pixel-clustered soft silhouettes)
    this.smokeGraphics.clear();
    if (this.chimneys.length > 0) {
      const puffs = sampleChimneySmoke(this.chimneys, dayNight, this.isRaining(nowMs), this.isInterior, nowMs, this.getWindProfile(nowMs));
      for (const p of puffs) {
        if (p.x < camX - 24 || p.x > camX + viewW + 24 || p.y < camY - 24 || p.y > camY + viewH + 24) continue;
        const r = Math.max(2, Math.round(p.radius));
        this.smokeGraphics.rect(p.x - r, p.y - Math.max(1, r - 1), r * 2, Math.max(2, (r - 1) * 2)).fill({ color: p.color, alpha: p.alpha * 0.72 });
        this.smokeGraphics.rect(p.x - Math.max(1, r - 1), p.y - r, Math.max(2, (r - 1) * 2), r * 2).fill({ color: p.color, alpha: p.alpha * 0.55 });
      }
    }

    // 3. Static & dynamic asset lights (fires, dusk-activated windows & street lamps)
    const pointSources: PointLightShadowSource[] = [];
    const activeLights: ReflectionLightInput[] = [];
    const activeLanterns: LanternMothSource[] = [];
    this.updateLightRigs(
      this.staticRigs,
      nowMs,
      dayNight,
      scale,
      alpha,
      composed.warmLightBoost,
      pointSources,
      activeLights,
      activeLanterns
    );
    if (this.dynamicRigs.length > 0) {
      this.updateLightRigs(
        this.dynamicRigs,
        nowMs,
        dayNight,
        scale,
        alpha,
        composed.warmLightBoost,
        pointSources,
        activeLights,
        activeLanterns
      );
    }
    for (const fl of this.transientLightsCache) {
      if (fl.alpha > 0.05) {
        activeLights.push({
          x: fl.x,
          y: fl.y,
          radius: Math.max(28, fl.radius * 1.4),
          color: fl.color,
          intensity: fl.alpha * 0.7,
        });
      }
    }
    this.currentPointLightSources = pointSources;
    this.currentActiveLights = activeLights;

    // 3a. Rippling river / water reflections under lamps, campfires, windows, and sunset/moonlight
    this.waterReflectionGraphics.clear();
    if (this.waterTiles.length > 0 && !this.isInterior) {
      const refs = sampleWaterReflections(
        this.waterTiles,
        activeLights,
        dayNight,
        viewRect,
        nowMs,
        this.isInterior
      );
      for (const r of refs) {
        this.waterReflectionGraphics
          .rect(r.x - Math.floor(r.width / 2), r.y, r.width, r.height)
          .fill({ color: r.color, alpha: r.alpha });
      }
    }

    // 3b. Rising campfire embers (1x1 crisp sparks + subtle additive halo)
    this.emberGraphics.clear();
    const allEmberSources =
      this.dynamicEmberSources.length > 0
        ? [...this.staticEmberSources, ...this.dynamicEmberSources]
        : this.staticEmberSources;
    const emberGlow = this.fireGlowNow(dayNight, nowMs);
    if (allEmberSources.length > 0 && emberGlow > 0.02) {
      const embers = sampleEmbers(allEmberSources, nowMs, this.getWindProfile(nowMs));
      for (const e of embers) {
        if (e.x < camX - 16 || e.x > camX + viewW + 16 || e.y < camY - 16 || e.y > camY + viewH + 16) continue;
        this.emberGraphics.rect(e.x - 1, e.y - 1, 3, 3).fill({ color: e.color, alpha: e.alpha * 0.2 * emberGlow });
        this.emberGraphics.rect(e.x, e.y, 1, 1).fill({ color: e.color, alpha: e.alpha * emberGlow });
      }
    }

    // 3c. Sunbeam dust motes (day/golden) & tiny pixel lantern moths (dusk/night)
    this.moteGraphics.clear();
    if (sunBeams.length > 0) {
      const motes = sampleSunbeamMotes(sunBeams, nowMs);
      for (const m of motes) {
        this.moteGraphics.rect(m.x - 1, m.y - 1, m.size + 2, m.size + 2).fill({ color: m.color, alpha: m.alpha * 0.2 });
        this.moteGraphics.rect(m.x, m.y, m.size, m.size).fill({ color: m.color, alpha: m.alpha });
      }
    }
    if (activeLanterns.length > 0) {
      const moths = sampleLanternMoths(activeLanterns, this.isRaining(), this.isInterior, nowMs);
      for (const m of moths) {
        this.moteGraphics.rect(m.x, m.y, m.size, 1).fill({ color: m.color, alpha: m.alpha });
      }
    }

    // Update synced directional/soft shadow style for map & characters
    this.currentShadowStyle = computeShadowStyle(dayNight, weatherDarkness, this.isInterior);

    // 4. Cozy cabin interior hearth glow
    if (this.interiorGlowSprite) {
      const breathe = 1 + Math.sin(nowMs * 0.0018) * 0.04;
      this.interiorGlowSprite.alpha = Math.min(0.32, (0.14 + composed.warmLightBoost * 0.1) * breathe);
    }

    // 5. Focus Vignette fade over 800 ms
    this.vignetteAlpha = this.getVignetteAlpha(nowMs);
    this.vignetteSprite.alpha = this.vignetteAlpha;
    this.vignetteSprite.position.set(camX, camY);
    this.vignetteSprite.width = viewW;
    this.vignetteSprite.height = viewH;

    // 5b. The ground soaks in rain wherever you are (the weather outside goes on while you are in the cabin)
    this.wetness.step(nowMs, RAIN_INTENSITY[this.getWeatherState(nowMs).phase]);

    // 6. Rain: crisp pixel streaks in three depth layers, pushed by the same wind as everything else (outdoors only)
    this.rainGraphics.clear();
    const rainTarget = this.getWeatherState(nowMs).rainIntensity;
    const fade = dt / RAIN_FADE_SEC;
    this.rainLevel =
      rainTarget > this.rainLevel ? Math.min(rainTarget, this.rainLevel + fade) : Math.max(rainTarget, this.rainLevel - fade);
    if (this.rainLevel > 0.01) {
      const windProfile = this.getWindProfile(nowMs);
      stepRain(
        this.rain,
        dt,
        { x: camX, y: camY, w: viewW, h: viewH },
        this.rainLevel,
        (worldX) => windDriftAt(nowMs, worldX, windProfile, this.isInterior),
        nowMs
      );
      const active = activeDropCount(this.rainLevel);
      const opacity = streakOpacityBoost(this.rainLevel);
      for (let layer = 0; layer < RAIN_LAYERS.length; layer++) {
        const len = streakLength(layer, this.rainLevel);
        let any = false;
        for (let i = 0; i < active; i++) {
          const d = this.rain.drops[i]!;
          if (d.layer !== layer || d.vy === 0) continue;
          // the streak leans with the wind: a pixel per step back along the drop's path
          const slant = d.vx / d.vy;
          if (Math.abs(slant * len) < 0.5) {
            this.rainGraphics.rect(Math.round(d.x), Math.round(d.y), 1, len);
          } else {
            for (let k = 0; k < len; k++) this.rainGraphics.rect(Math.round(d.x - slant * k), Math.round(d.y - k), 1, 1);
          }
          any = true;
        }
        if (any) {
          this.rainGraphics.fill({
            color: ART_PALETTE.light.raindrop,
            alpha: Math.min(0.85, ((ATMOSPHERE_COLORS.raindropAlpha * RAIN_LAYERS[layer]!.alpha) / 0.9) * opacity),
          });
        }
      }
      // little splashes where the nearer drops land: a dot, then a wider ring, then two fading specks
      for (const sp of this.rain.splashes) {
        const f = splashFrame(sp, nowMs);
        if (f === 0) this.rainGraphics.rect(sp.x, sp.y, 1, 1);
        else if (f === 1) this.rainGraphics.rect(sp.x - 1, sp.y, 1, 1).rect(sp.x + 1, sp.y, 1, 1).rect(sp.x, sp.y - 1, 1, 1);
        else this.rainGraphics.rect(sp.x - 2, sp.y, 1, 1).rect(sp.x + 2, sp.y, 1, 1);
      }
      this.rainGraphics.fill({ color: ART_PALETTE.light.raindrop, alpha: ATMOSPHERE_COLORS.raindropAlpha });
    }

    this.updateFog(camX, camY, viewW, viewH, nowMs, dt);
    this.updateSkyFx(camX, camY, viewW, viewH, nowMs, dt, dayNight);
  }

  /** Fog weather: the veil and the drifting banks, fading in and out with the weather (outdoors only). */
  private updateFog(camX: number, camY: number, viewW: number, viewH: number, nowMs: number, dt: number): void {
    // fog comes with the time of day (every dawn, some nights) whatever the weather setting, and rain washes it away
    const rain = RAIN_INTENSITY[this.getWeatherState(nowMs).phase];
    const target = this.isInterior ? 0 : dayCycleFogDensity(this.timeOfDay, getDayProgress(this.timeOfDay, nowMs), nowMs, rain);
    this.fogLevel = approachFog(this.fogLevel, target, dt);
    const level = this.fogLevel;
    const veilAlpha = fogVeilAlpha(level);
    this.fogVeil.visible = veilAlpha > 0.005;
    if (this.fogVeil.visible) {
      this.fogVeil.clear().rect(camX, camY, viewW, viewH).fill({ color: ART_PALETTE.light.raindrop, alpha: veilAlpha });
    }
    const active = activeFogBanks(level);
    for (let i = 0; i < this.fogBankSprites.length; i++) {
      const sprite = this.fogBankSprites[i]!;
      sprite.visible = i < active;
      if (i >= active) continue;
      const b = fogBank(i, nowMs, camX, viewW, viewH, level);
      // thicker over water and in the thick patches of the world's fog, thin inland, wherever the bank is now
      const field = fogFieldMultiplier(this.fogTerrain, camX + b.x + b.w / 2, camY + b.y + b.h / 2, nowMs);
      sprite.position.set(camX + b.x, camY + b.y);
      sprite.width = b.w;
      sprite.height = b.h;
      sprite.alpha = Math.min(1, b.alpha * field) * FOG_BANK_MAX_ALPHA;
    }
    // ground fog pooling over the water, fixed in the world
    const pools = this.isInterior ? [] : fogPoolsInView(this.fogTerrain, { x: camX, y: camY, w: viewW, h: viewH }, nowMs, level);
    for (let i = 0; i < this.fogPoolSprites.length; i++) {
      const sprite = this.fogPoolSprites[i]!;
      const pool = pools[i];
      sprite.visible = !!pool;
      if (!pool) continue;
      sprite.position.set(pool.x, pool.y);
      sprite.width = pool.w;
      sprite.height = pool.h;
      sprite.alpha = pool.alpha * FOG_BANK_MAX_ALPHA;
    }
    // lights scatter in the fog: a soft halo in the light's own colour, wider and brighter the thicker the fog
    const halos = this.isInterior ? [] : fogLightHalos(this.currentActiveLights, level, { x: camX, y: camY, w: viewW, h: viewH });
    for (let i = 0; i < this.fogHaloSprites.length; i++) {
      const sprite = this.fogHaloSprites[i]!;
      const halo = halos[i];
      sprite.visible = !!halo;
      if (!halo) continue;
      sprite.position.set(halo.x, halo.y);
      sprite.width = sprite.height = halo.radius * 2;
      sprite.tint = parseInt(halo.color.slice(1), 16);
      sprite.alpha = halo.alpha * FOG_HALO_MAX_ALPHA;
    }
  }

  /** Outdoor rain strength at any moment, for the storm (the weather outside goes on while you are in the cabin). */
  private outdoorRainAt = (ms: number): number => RAIN_INTENSITY[this.getWeatherState(ms).phase];

  /** Thunder that has reached the listener since the last call. Call once per frame; the first call hears nothing. */
  public consumeThunder(nowMs: number): ThunderEvent[] {
    const from = this.lastThunderPollMs;
    this.lastThunderPollMs = nowMs;
    if (from === null || nowMs <= from || nowMs - from > 10_000) return [];
    return thunderBetween(from, nowMs, this.outdoorRainAt);
  }

  private updateSkyFx(camX: number, camY: number, viewW: number, viewH: number, nowMs: number, dt: number, dayNight: DayNightState): void {
    const soak = this.wetness.soak;
    const interior = this.isInterior;

    // The rainbow follows the rain: it needs to know how long ago the rain stopped
    const raining = this.rainLevel > 0.05;
    if (raining) this.rainEndedAtMs = null;
    else if (this.rainWasOn) this.rainEndedAtMs = nowMs;
    this.rainWasOn = raining;
    const sunStrength = dayNight.sun.aboveHorizon ? dayNight.sun.shadowStrength : 0;
    const rainbow = rainbowStrength({
      soak,
      rainLevel: this.rainLevel,
      sinceRainEndedMs: this.rainEndedAtMs === null ? null : nowMs - this.rainEndedAtMs,
      sunAboveHorizon: dayNight.sun.aboveHorizon,
      sunStrength,
      isInterior: interior,
    });
    const key = `${Math.round(viewW)}x${Math.round(viewH)}`;
    if (rainbow > 0.01 && key !== this.rainbowFor) {
      this.rainbowFor = key;
      this.drawRainbow(viewW, viewH);
    }
    this.rainbowGraphics.position.set(camX, camY);
    this.rainbowGraphics.alpha = rainbow * 0.34;

    // Mist drifts on the same wind as everything else
    const mist = mistStrength(soak, sunStrength, interior);
    const windProfile = this.getWindProfile(nowMs);
    this.fogContainer.visible = mist > 0.01;
    if (mist > 0.01) {
      for (let i = 0; i < this.fogSprites.length; i++) {
        const wisp = this.fogSprites[i]!;
        const span = viewW + wisp.width;
        const drift = 3 + windDriftAt(nowMs, camX + (this.fogSx[i] ?? 0), windProfile, interior) * 0.18;
        this.fogSx[i] = (((this.fogSx[i]! + drift * dt) % span) + span) % span;
        wisp.position.set(camX + this.fogSx[i]! - wisp.width / 2, camY + viewH * (0.5 + 0.45 * ((i * 0.37) % 1)));
        wisp.alpha = mist * 0.2 * (0.75 + 0.25 * Math.sin(nowMs / 3400 + i * 1.7));
      }
    }

    // Drops creeping down cabin windows and falling from the eaves
    const g = this.windowDropGraphics;
    g.clear();
    const wet = Math.max(this.rainLevel, groundWetness(soak) * 0.6);
    if (wet > 0.05) {
      for (const rig of [...this.staticRigs, ...this.dynamicRigs]) {
        if (rig.kind !== 'window') continue;
        if (rig.x < camX - 24 || rig.x > camX + viewW + 24 || rig.y < camY - 24 || rig.y > camY + viewH + 24) continue;
        for (const d of windowDrops(rig.x, rig.y, rig.seed, wet, nowMs)) {
          if (interior && d.kind === 'eave') continue;
          g.rect(Math.round(d.x), Math.round(d.y), 1, d.kind === 'glass' ? 2 : 1).fill({ color: ART_PALETTE.water.shimmer, alpha: d.alpha });
        }
      }
    }

    // Lightning: just the flash, the whole sky lighting up (dimly through a window), followed later by thunder
    const flash = this.flashGraphics;
    flash.clear();
    const strike = lightningNow(nowMs, this.outdoorRainAt);
    if (strike.flash > 0.01) {
      flash.rect(camX, camY, viewW, viewH).fill({ color: ART_PALETTE.light.raindrop, alpha: strike.flash * (interior ? 0.14 : 0.42) });
    }
  }

  /** A rainbow's seven bands as a pixel arc, in screen-relative coordinates (drawn once per view size). */
  private drawRainbow(viewW: number, viewH: number): void {
    const g = this.rainbowGraphics;
    g.clear();
    const bands = [
      ART_PALETTE.brick.highlight,
      ART_PALETTE.swatch.rust,
      ART_PALETTE.swatch.mustard,
      ART_PALETTE.foliage.highlight,
      ART_PALETTE.water.shimmer,
      ART_PALETTE.water.mid,
      ART_PALETTE.water.deep,
    ].map((h) => parseInt(h.slice(1), 16));
    const cx = viewW * 0.68, cy = viewH * 1.2, outer = Math.min(viewW * 0.56, viewH * 1.05);
    const thickness = 3;
    bands.forEach((color, b) => {
      const r = outer - b * thickness;
      const yAt = (x: number) => cy - Math.sqrt(Math.max(0, r * r - (x - cx) * (x - cx)));
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(viewW, Math.ceil(cx + r)); x++) {
        const y0 = yAt(x), y1 = yAt(x + 1);
        const top = Math.round(Math.min(y0, y1));
        if (top > viewH) continue;
        g.rect(x, top, 1, Math.max(1, Math.round(Math.abs(y1 - y0)) + 1));
      }
      g.fill({ color });
    });
  }
}
