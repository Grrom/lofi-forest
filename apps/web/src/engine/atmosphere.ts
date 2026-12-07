import {
  Container,
  Graphics,
  Sprite,
  Texture,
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
  type DayNightState,
  type TimeOfDaySetting,
} from './dayNight';
import type { MapLightSource, ParsedCampfire } from './tiled';

export type WeatherType = 'auto' | 'clear' | 'rain';

const GLOW_SIZE_PX = 128;
const VIGNETTE_SIZE_PX = 64;
const RAIN_LENGTH_PX = 3;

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

export interface RainParticle {
  x: number;
  y: number;
  length: number;
  speed: number;
}

export interface AtmosphereOptions {
  lights?: MapLightSource[];
  isInterior?: boolean;
  timeOfDay?: TimeOfDaySetting;
  interiorCenter?: { x: number; y: number };
}

interface FireLightRig {
  kind: 'fire';
  bounce: Sprite;
  spill: Sprite;
  core: Sprite;
  baseDiameter: number;
  intensity: number;
  flicker: number;
  phase: number;
}

interface HaloLightRig {
  kind: 'window' | 'point';
  halo: Sprite;
  spill: Sprite | null;
  baseDiameter: number;
  intensity: number;
  flicker: number;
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
  private windowBeamGraphics: Graphics;
  private staticLightsContainer: Container;
  private dynamicLightsContainer: Container;
  private staticBeamSources: MapLightSource[] = [];
  private dynamicBeamSources: MapLightSource[] = [];
  private staticRigs: LightRig[] = [];
  private dynamicRigs: LightRig[] = [];
  private interiorGlowSprite: Sprite | null = null;
  private rainGraphics: Graphics;
  private vignetteSprite: Sprite;

  // Rain particles pool
  public rainParticles: RainParticle[] = [];
  public lastUpdateMs: number | null = null;
  private readonly MAX_RAIN_PARTICLES = 160;

  constructor(
    atmosphereLayer: Container,
    campfires: ParsedCampfire[] = [],
    options: AtmosphereOptions = {}
  ) {
    this.container = atmosphereLayer;
    this.isInterior = Boolean(options.isInterior);
    this.timeOfDay = options.timeOfDay ?? 'auto';

    // 1. Multiplicative Day/Night + Biome + Rain ambient color grade (drawn FIRST so warm lights cut through it)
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

    // 3. Angled interior window shafts (top-left daylight / moonlight spilling across floors)
    this.windowBeamGraphics = new Graphics();
    this.windowBeamGraphics.label = 'windowBeams';
    this.windowBeamGraphics.blendMode = 'add';
    this.container.addChild(this.windowBeamGraphics);

    // 4. Static & dynamic asset-driven warm light containers (above ambient darkness)
    this.staticLightsContainer = new Container();
    this.staticLightsContainer.label = 'staticLights';
    this.container.addChild(this.staticLightsContainer);

    this.dynamicLightsContainer = new Container();
    this.dynamicLightsContainer.label = 'dynamicLights';
    this.container.addChild(this.dynamicLightsContainer);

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
        });
      }
    }

    this.buildLightRigs(mergedLights, this.staticLightsContainer, this.staticRigs, this.staticBeamSources);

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

    // 6. Rain particles (crisp 1x3 streaks, outdoors only)
    this.rainGraphics = new Graphics();
    this.rainGraphics.label = 'rainStreaks';
    this.container.addChild(this.rainGraphics);
    this.initRainParticles();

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
    beamsOut: MapLightSource[]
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
          bounce,
          spill,
          core,
          baseDiameter: diameter,
          intensity,
          flicker: light.flicker ?? 0.6,
          phase: idx * 1.7,
        });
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
        halo,
        spill,
        baseDiameter: diameter,
        intensity,
        flicker: light.flicker ?? (light.kind === 'window' ? 0.2 : 0.1),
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
    this.buildLightRigs(lights, this.dynamicLightsContainer, this.dynamicRigs, this.dynamicBeamSources);
  }

  private initRainParticles(): void {
    for (let i = 0; i < this.MAX_RAIN_PARTICLES; i++) {
      this.rainParticles.push({
        x: Math.random() * VIRTUAL_WIDTH_PX,
        y: Math.random() * VIRTUAL_HEIGHT_PX,
        length: RAIN_LENGTH_PX,
        speed: 500 + Math.random() * 200,
      });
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

  public isRaining(): boolean {
    if (this.isInterior) return false;
    if (this.weather === 'rain') return true;
    if (this.weather === 'clear') return false;
    // Auto: active while camera is in lake
    return this.currentBiome === 'lake';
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

  public stepRain(
    dtSec: number,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number
  ): void {
    if (dtSec <= 0) return;
    for (const p of this.rainParticles) {
      p.y += p.speed * dtSec;
      p.x += 60 * dtSec; // Falls downwind, with the gusts in the trees

      // Wrap around camera view
      if (p.y > camY + viewH) {
        p.y = camY - p.length;
        p.x = camX + Math.random() * viewW;
      }
      if (p.x > camX + viewW) {
        p.x = camX;
      }
    }
  }

  private updateLightRigs(
    rigs: LightRig[],
    nowMs: number,
    fireScale: number,
    fireAlpha: number,
    boost: number
  ): void {
    for (const rig of rigs) {
      if (rig.kind === 'fire') {
        const localFlicker = Math.sin(nowMs * 0.009 + rig.phase) * 0.05 * rig.flicker;
        const s = 1 + (fireScale - 1) * (0.4 + 0.6 * rig.flicker) + localFlicker;
        const d = rig.baseDiameter;

        rig.bounce.width = d * s;
        rig.bounce.height = d * 0.9 * s;
        rig.bounce.alpha = Math.min(0.65, fireAlpha * (0.48 + boost * 0.42) * rig.intensity);

        rig.spill.width = d * 0.8 * (1 + (s - 1) * 0.75);
        rig.spill.height = d * 0.45 * (1 + (s - 1) * 0.75);
        rig.spill.alpha = Math.min(0.58, fireAlpha * (0.42 + boost * 0.38) * rig.intensity);

        rig.core.width = d * 0.34 * (1 + (s - 1) * 0.6);
        rig.core.height = d * 0.32 * (1 + (s - 1) * 0.6);
        rig.core.alpha = Math.min(0.7, fireAlpha * (0.55 + boost * 0.35) * rig.intensity);
        continue;
      }

      const shimmer = 1 + Math.sin(nowMs * 0.0024 + rig.phase) * 0.16 * rig.flicker;
      const haloBase = rig.kind === 'window' ? 0.08 + boost * 0.34 : 0.14 + boost * 0.38;
      rig.halo.alpha = Math.min(0.62, haloBase * rig.intensity * shimmer);
      if (rig.spill) {
        const spillBase = rig.kind === 'window' ? 0.05 + boost * 0.28 : 0.08 + boost * 0.3;
        rig.spill.alpha = Math.min(0.48, spillBase * rig.intensity * shimmer);
      }
    }
  }

  public update(camera: Camera, nowMs = Date.now()): void {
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
    const dayNight = this.getDayNightState(nowMs);
    const composed = composeLighting({
      dayNight,
      biome: this.currentBiome,
      weatherDarkness,
      isInterior: this.isInterior,
    });

    // Stretch multiplicative ambient grade over the visible viewport
    this.ambientMultiplySprite.position.set(camX - 2, camY - 2);
    this.ambientMultiplySprite.width = viewW + 4;
    this.ambientMultiplySprite.height = viewH + 4;
    this.ambientMultiplySprite.tint = composed.ambientTint;

    // Subtle cool twilight haze
    const haze = this.isInterior
      ? weatherDarkness * 0.25
      : Math.min(1, weatherDarkness * 0.55 + dayNight.hazeAlpha * 0.45);
    this.tintOverlay.alpha = haze;

    // 2. Interior window light shafts (top-left slant matching global light direction)
    this.windowBeamGraphics.clear();
    const allBeams =
      this.dynamicBeamSources.length > 0
        ? [...this.staticBeamSources, ...this.dynamicBeamSources]
        : this.staticBeamSources;
    if (allBeams.length > 0 && composed.windowBeamAlpha > 0.01) {
      for (const src of allBeams) {
        const len = Math.max(24, src.radius);
        const slant = Math.round(len * 0.5);
        const alpha = Math.min(0.6, composed.windowBeamAlpha * 0.45 * (src.intensity ?? 1));
        this.windowBeamGraphics
          .poly([
            src.x - 10, src.y,
            src.x + 10, src.y,
            src.x + 10 + slant, src.y + len,
            src.x - 10 + slant * 0.7, src.y + len,
          ])
          .fill({ color: composed.windowBeamTint, alpha });
      }
    }

    // 3. Static & dynamic asset lights (fires, windows, point lamps)
    const { scale, alpha } = this.getCampfireGlowBoost(nowMs);
    this.updateLightRigs(this.staticRigs, nowMs, scale, alpha, composed.warmLightBoost);
    if (this.dynamicRigs.length > 0) {
      this.updateLightRigs(this.dynamicRigs, nowMs, scale, alpha, composed.warmLightBoost);
    }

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

    // 6. Rain: crisp 1x3 streaks (outdoors only)
    this.rainGraphics.clear();
    if (this.isRaining()) {
      this.stepRain(dt, camX, camY, viewW, viewH);

      for (const p of this.rainParticles) {
        this.rainGraphics.rect(Math.round(p.x), Math.round(p.y), 1, p.length);
      }
      this.rainGraphics.fill({
        color: ART_PALETTE.light.raindrop,
        alpha: ATMOSPHERE_COLORS.raindropAlpha,
      });
    }
  }
}
