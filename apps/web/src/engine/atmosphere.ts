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
import type { ParsedCampfire } from './tiled';

export type WeatherType = 'auto' | 'clear' | 'rain';

const GLOW_SIZE_PX = 128;
const VIGNETTE_SIZE_PX = 64;
const RAIN_LENGTH_PX = 3;

/** Smooth radial gradient for the atmosphere overlay; never used for sprites. */
function createRadialTexture(
  size: number,
  hex: string,
  alphaAt: (dist: number) => number
): Texture {
  const rgb = parseInt(hex.slice(1), 16);
  const center = (size - 1) / 2;
  return createProceduralTexture(size, size, (x, y) => {
    const dist = Math.hypot(x - center, y - center) / (size / 2);
    return [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, Math.round(255 * alphaAt(dist))];
  });
}

export interface RainParticle {
  x: number;
  y: number;
  length: number;
  speed: number;
}

export class Atmosphere {
  public weather: WeatherType = 'auto';
  public currentBiome: BiomeId = 'forest';

  // Pulse glow state (~1.5s boost)
  private pulseStartTimeMs = 0;
  private readonly PULSE_DURATION_MS = 1500;

  // Vignette state (fading over 800 ms)
  private vignetteOn = false;
  private vignetteAlpha = 0;
  private vignetteFadeStartAlpha = 0;
  private vignetteFadeStartTimeMs = 0;
  private readonly VIGNETTE_DURATION_MS = 800;

  // Pixi containers & objects
  private container: Container;
  private campfireGlows: Sprite[] = [];
  private rainGraphics: Graphics;
  private tintOverlay: Graphics;
  private tintAlpha = 0;
  private vignetteSprite: Sprite;

  // Rain particles pool
  public rainParticles: RainParticle[] = [];
  public lastUpdateMs: number | null = null;
  private readonly MAX_RAIN_PARTICLES = 160;

  constructor(atmosphereLayer: Container, campfires: ParsedCampfire[] = []) {
    this.container = atmosphereLayer;

    // 1. Additive radial bloom on each campfire
    const glowTexture = createRadialTexture(
      GLOW_SIZE_PX,
      ART_PALETTE.light.bloom,
      (dist) => Math.pow(Math.max(0, 1 - dist), 1.8)
    );
    for (const campfire of campfires) {
      const glowSprite = new Sprite(glowTexture);
      glowSprite.anchor.set(0.5, 0.5);
      glowSprite.x = campfire.x + TILE_SIZE / 2;
      glowSprite.y = campfire.y + TILE_SIZE / 2;
      glowSprite.blendMode = 'add';
      glowSprite.alpha = 0.45;
      this.campfireGlows.push(glowSprite);
      this.container.addChild(glowSprite);
    }

    // 2. Rain / twilight tint covering the map, faded in by weather and focus
    this.tintOverlay = new Graphics();
    this.tintOverlay
      .rect(0, 0, WORLD_WIDTH_PX, WORLD_HEIGHT_PX)
      .fill(ATMOSPHERE_COLORS.twilightTint);
    this.tintOverlay.alpha = 0;
    this.container.addChild(this.tintOverlay);

    // 3. Rain particles
    this.rainGraphics = new Graphics();
    this.container.addChild(this.rainGraphics);
    this.initRainParticles();

    // 4. Pomodoro focus vignette, stretched over the viewport
    this.vignetteSprite = new Sprite(
      createRadialTexture(VIGNETTE_SIZE_PX, ART_PALETTE.outline.character, (dist) =>
        Math.min(0.65, Math.max(0, dist - 0.6) * 1.1)
      )
    );
    this.vignetteSprite.texture.source.scaleMode = 'linear';
    this.vignetteSprite.alpha = 0;
    this.container.addChild(this.vignetteSprite);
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

  public update(camera: Camera, nowMs = Date.now()): void {
    const dt =
      this.lastUpdateMs === null
        ? 0
        : Math.max(0, Math.min(1.0, (nowMs - this.lastUpdateMs) / 1000));
    this.lastUpdateMs = nowMs;

    // 1. Update Campfire glow flicker and pulse
    const { scale, alpha } = this.getCampfireGlowBoost(nowMs);
    for (const glow of this.campfireGlows) {
      glow.scale.set(scale);
      glow.alpha = alpha;
    }

    const viewW = camera.viewportW / camera.zoom;
    const viewH = camera.viewportH / camera.zoom;
    const camX = camera.snappedX;
    const camY = camera.snappedY;

    // 2. Update Vignette fade over 800 ms
    this.vignetteAlpha = this.getVignetteAlpha(nowMs);
    this.vignetteSprite.alpha = this.vignetteAlpha;
    this.vignetteSprite.position.set(camX, camY);
    this.vignetteSprite.width = viewW;
    this.vignetteSprite.height = viewH;

    // 3. Weather tint
    this.tintOverlay.alpha = this.stepTint(dt);

    // 4. Rain: crisp 1×3 streaks (active while camera is in lake)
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
