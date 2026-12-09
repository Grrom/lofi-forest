import { describe, it, expect } from 'vitest';
import { Container, Sprite } from 'pixi.js';
import { Atmosphere } from './atmosphere';
import { Camera } from './camera';
import { lightsForSprite } from './tiled';
import type { AssetDef } from '@lofi/shared';

describe('Atmosphere', () => {
  it('campfire radial glow has sine flicker and pulseGlow boost over ~1.5 s', () => {
    const layer = new Container();
    const atmosphere = new Atmosphere(layer, [
      { id: 1, name: 'campfire', x: 100, y: 100, tileX: 6, tileY: 6 },
    ]);

    const baseTime = 100000;
    const baseGlow = atmosphere.getCampfireGlowBoost(baseTime);
    expect(baseGlow.scale).toBeGreaterThan(0.8);
    expect(baseGlow.scale).toBeLessThan(1.2);

    atmosphere.pulseGlow(baseTime);

    const midPulseGlow = atmosphere.getCampfireGlowBoost(baseTime + 750);
    expect(midPulseGlow.scale).toBeGreaterThan(baseGlow.scale);

    const postPulseGlow = atmosphere.getCampfireGlowBoost(baseTime + 1600);
    expect(postPulseGlow.scale).toBeLessThan(midPulseGlow.scale);
  });

  it('places warm asset lights above ambient darkness, deduplicates campfires, and supports dynamic lights', () => {
    const layer = new Container();
    const atmosphere = new Atmosphere(
      layer,
      [{ id: 1, name: 'campfire', x: 100, y: 100, tileX: 3, tileY: 3 }],
      {
        lights: [
          { kind: 'fire', x: 116, y: 116, radius: 105, color: '#ff9d42', intensity: 1, spillX: 116, spillY: 128, flicker: 0.6 },
          { kind: 'window', x: 240, y: 180, radius: 38, spillX: 240, spillY: 218 },
        ],
        timeOfDay: 'day',
      }
    );

    const labels = layer.children.map((c) => c.label);
    const ambientIdx = labels.indexOf('ambientMultiply');
    const hazeIdx = labels.indexOf('twilightHaze');
    const staticLightsIdx = labels.indexOf('staticLights');
    const dynamicLightsIdx = labels.indexOf('dynamicLights');

    expect(ambientIdx).toBe(0);
    expect(staticLightsIdx).toBeGreaterThan(hazeIdx);
    expect(dynamicLightsIdx).toBeGreaterThan(hazeIdx);

    const staticContainer = layer.children[staticLightsIdx] as Container;
    const fireBounces = staticContainer.children.filter((c) => c.label === 'campfireBounce');
    expect(fireBounces).toHaveLength(1);

    const fireBounce = fireBounces[0] as Sprite;
    const winHalo = staticContainer.children.find((c) => c.label === 'windowHalo') as Sprite;

    const cam = new Camera();
    cam.updateViewport(640, 360);
    cam.lookAt(320, 180);

    atmosphere.setTimeOfDay('day');
    atmosphere.update(cam, 1000);
    const dayTint = atmosphere.ambientMultiplySprite.tint;
    const dayFireAlpha = fireBounce.alpha;
    const dayWinAlpha = winHalo.alpha;

    atmosphere.setTimeOfDay('night');
    atmosphere.update(cam, 2000);
    const nightTint = atmosphere.ambientMultiplySprite.tint;
    const nightFireAlpha = fireBounce.alpha;
    const nightWinAlpha = winHalo.alpha;

    expect(nightTint).not.toBe(dayTint);
    expect(nightFireAlpha).toBeGreaterThan(dayFireAlpha);
    expect(nightWinAlpha).toBeGreaterThan(dayWinAlpha);

    const lanternDef: AssetDef = {
      schemaVersion: 1,
      id: 'lantern',
      name: 'Lantern',
      category: 'prop',
      visual: { kind: 'procedural', generator: 'proc:lantern' },
      baseY: 32,
      size: { w: 32, h: 32 },
      lights: [{ kind: 'point', x: 16, y: 12, radius: 56, color: '#ffc45c', intensity: 1.1 }],
    };
    const dynamicContainer = layer.children[dynamicLightsIdx] as Container;
    atmosphere.setDynamicLights(lightsForSprite({ x: 64, y: 96 }, lanternDef));
    expect(dynamicContainer.children.map((c) => c.label)).toEqual(['pointGlow']);
    expect((dynamicContainer.children[0] as Sprite).x).toBe(80);
    expect((dynamicContainer.children[0] as Sprite).y).toBe(108);

    atmosphere.setDynamicLights([]);
    expect(dynamicContainer.children).toHaveLength(0);
  });

  it('rain is active while camera is in lake and responds to setWeather (suppressed indoors)', () => {
    const layer = new Container();
    const atmosphere = new Atmosphere(layer);

    atmosphere.setBiome('forest');
    expect(atmosphere.isRaining()).toBe(false);

    atmosphere.setBiome('lake');
    expect(atmosphere.isRaining()).toBe(true);

    atmosphere.setWeather('clear');
    expect(atmosphere.isRaining()).toBe(false);

    atmosphere.setWeather('rain');
    atmosphere.setBiome('forest');
    expect(atmosphere.isRaining()).toBe(true);

    const cabinAtmo = new Atmosphere(new Container(), [], {
      isInterior: true,
      interiorCenter: { x: 256, y: 192 },
    });
    cabinAtmo.setWeather('rain');
    expect(cabinAtmo.isRaining()).toBe(false);
  });

  it('setVignette fades over 800 ms based on wall-clock time', () => {
    const layer = new Container();
    const atmosphere = new Atmosphere(layer);

    const startTime = 50000;
    expect(atmosphere.getVignetteAlpha(startTime)).toBe(0);

    atmosphere.setVignette(true, startTime);

    const midAlpha = atmosphere.getVignetteAlpha(startTime + 400);
    expect(midAlpha).toBeGreaterThan(0.2);
    expect(midAlpha).toBeLessThan(0.8);

    const fullAlpha = atmosphere.getVignetteAlpha(startTime + 800);
    expect(fullAlpha).toBe(1.0);

    atmosphere.setVignette(false, startTime + 1000);
    const fadeOutMid = atmosphere.getVignetteAlpha(startTime + 1400);
    expect(fadeOutMid).toBeGreaterThan(0.1);
    expect(fadeOutMid).toBeLessThan(0.9);

    const fadeOutEnd = atmosphere.getVignetteAlpha(startTime + 1800);
    expect(fadeOutEnd).toBe(0.0);
  });

  it('rain particles move proportionally to wall-clock dt', () => {
    const layer = new Container();
    const atmosphere = new Atmosphere(layer);
    atmosphere.setWeather('rain');

    const cam = new Camera();
    cam.updateViewport(800, 600);
    cam.lookAt(400, 300);

    const p = atmosphere.rainParticles[0];
    p.x = 200;
    p.y = 50;

    const initialY = p.y;
    const speed = p.speed;

    atmosphere.update(cam, 0);
    expect(p.y).toBe(initialY);

    atmosphere.update(cam, 500);
    const movedY = p.y - initialY;
    expect(movedY).toBeCloseTo(speed * 0.5, 1);

    const layerA = new Container();
    const atmosphereA = new Atmosphere(layerA);
    atmosphereA.setWeather('rain');
    const pA = atmosphereA.rainParticles[0];
    pA.x = 200;
    pA.y = 50;
    pA.speed = 300;

    atmosphereA.update(cam, 0);
    atmosphereA.update(cam, 500);
    const distanceOneUpdate = pA.y - 50;

    const layerB = new Container();
    const atmosphereB = new Atmosphere(layerB);
    atmosphereB.setWeather('rain');
    const pB = atmosphereB.rainParticles[0];
    pB.x = 200;
    pB.y = 50;
    pB.speed = 300;

    atmosphereB.update(cam, 0);
    atmosphereB.update(cam, 200);
    atmosphereB.update(cam, 500);
    const distanceTwoUpdates = pB.y - 50;

    expect(distanceTwoUpdates).toBeCloseTo(distanceOneUpdate, 5);
  });

  it('tint fades in for rain or focus and out again, and rain is 1×3 streaks', () => {
    const atmosphere = new Atmosphere(new Container());
    expect(atmosphere.stepTint(1)).toBe(0);

    atmosphere.setWeather('rain');
    expect(atmosphere.stepTint(0.4)).toBeCloseTo(0.5);
    expect(atmosphere.stepTint(1)).toBe(1);

    atmosphere.setWeather('clear');
    expect(atmosphere.stepTint(1)).toBe(0);

    atmosphere.setVignette(true);
    expect(atmosphere.stepTint(1)).toBe(1);

    expect(atmosphere.rainParticles.every((p) => p.length === 3)).toBe(true);
  });

  it('includes sunbeams and embers layers and updates time-responsive shadow style', () => {
    const layer = new Container();
    const atmosphere = new Atmosphere(
      layer,
      [{ id: 1, name: 'campfire', x: 100, y: 100, tileX: 3, tileY: 3 }],
      { timeOfDay: 'golden' }
    );

    const labels = layer.children.map((c) => c.label);
    const hazeIdx = labels.indexOf('twilightHaze');
    expect(labels.indexOf('forestSunbeams')).toBeGreaterThan(hazeIdx);
    expect(labels.indexOf('fireEmbers')).toBeGreaterThan(hazeIdx);

    const cam = new Camera();
    cam.updateViewport(640, 360);
    cam.lookAt(320, 180);

    atmosphere.setTimeOfDay('golden');
    atmosphere.update(cam, 1000);
    const goldenShadow = { ...atmosphere.currentShadowStyle };

    atmosphere.setTimeOfDay('night');
    atmosphere.update(cam, 2000);
    const nightShadow = { ...atmosphere.currentShadowStyle };

    expect(nightShadow.alpha).toBeLessThan(goldenShadow.alpha);
    expect(atmosphere.currentPointLightSources).toHaveLength(1);

    // Transient NPC lights reuse pooled sprites and hide when cleared
    const npcIdx = labels.indexOf('npcLights');
    expect(npcIdx).toBeGreaterThan(hazeIdx);
    const npcContainer = layer.children[npcIdx] as Container;
    atmosphere.setTransientLights([
      { x: 120, y: 140, radius: 16, color: '#fff3a8', alpha: 0.45 },
      { x: 200, y: 180, radius: 13, color: '#ffc45c', alpha: 0.32 },
    ]);
    expect(npcContainer.children).toHaveLength(2);
    expect(npcContainer.children.every((c) => c.visible)).toBe(true);

    atmosphere.setTransientLights([{ x: 130, y: 145, radius: 16, color: '#fff3a8', alpha: 0.4 }]);
    expect(npcContainer.children).toHaveLength(2); // pooled, no churn
    expect(npcContainer.children[0]!.visible).toBe(true);
    expect(npcContainer.children[1]!.visible).toBe(false);

    // Lightmap populates real illumination cutouts for campfires + transient NPC lights when renderer is supplied
    let rendered = false;
    const mockRenderer = { render: () => { rendered = true; } } as any;
    atmosphere.update(cam, 2500, mockRenderer);
    expect(rendered).toBe(true);
    expect(atmosphere.lastLightmapCount).toBeGreaterThanOrEqual(3);
    atmosphere.destroy();
  });

  it('exposes base wind gusts modulated by weather and slants rain streaks further during gusts', () => {
    const atmosphere = new Atmosphere(new Container());
    atmosphere.setBiome('forest');
    atmosphere.setWeather('clear');
    const clearProfile = atmosphere.getWindProfile(1000);

    atmosphere.setWeather('rain');
    const rainProfile = atmosphere.getWindProfile(1000);
    expect(rainProfile.gustScale).toBeGreaterThan(clearProfile.gustScale);

    // Rain streaks slant faster horizontally when a wind gust is passing
    atmosphere.rainParticles[0]!.x = 100;
    atmosphere.rainParticles[0]!.y = 50;
    atmosphere.stepRain(0.5, 0, 0, 640, 360, 0);
    const calmDx = atmosphere.rainParticles[0]!.x - 100;

    atmosphere.rainParticles[0]!.x = 100;
    atmosphere.rainParticles[0]!.y = 50;
    atmosphere.stepRain(0.5, 0, 0, 640, 360, 0.9);
    const gustDx = atmosphere.rainParticles[0]!.x - 100;
    expect(gustDx).toBeGreaterThan(calmDx + 20);

    const cabinAtmo = new Atmosphere(new Container(), [], { isInterior: true, weather: 'rain' });
    expect(cabinAtmo.getWindSnapshot(25000).strength).toBe(0);
    atmosphere.destroy();
    cabinAtmo.destroy();
  });
});
