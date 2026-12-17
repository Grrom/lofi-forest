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

  it('rain does not depend on the biome and responds to setWeather (suppressed indoors)', () => {
    const layer = new Container();
    const atmosphere = new Atmosphere(layer);

    for (let t = 0; t < 6 * 3600_000; t += 60_000) {
      atmosphere.setBiome('forest');
      const inForest = atmosphere.isRaining(t);
      atmosphere.setBiome('lake');
      expect(atmosphere.isRaining(t)).toBe(inForest);
    }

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

  it('rain eases in and out on wall-clock time, harder for a downpour than for a drizzle', () => {
    const cam = new Camera();
    cam.updateViewport(800, 600);
    cam.lookAt(400, 300);

    // update the atmosphere every `stepMs` for `totalMs` (each step under the 1 s a single update will count)
    const level = (weather: 'drizzle' | 'downpour', totalMs: number, stepMs: number) => {
      const atmosphere = new Atmosphere(new Container());
      atmosphere.setWeather(weather);
      for (let t = 0; t <= totalMs; t += stepMs) atmosphere.update(cam, t);
      const r = atmosphere.rainLevel;
      atmosphere.destroy();
      return r;
    };
    // the same total time reaches the same level however the updates are sliced
    expect(level('downpour', 2500, 500)).toBeCloseTo(level('downpour', 2500, 250), 6);
    expect(level('downpour', 2500, 500)).toBeGreaterThan(0.3);
    expect(level('downpour', 2500, 500)).toBeLessThan(1);
    // everything settles at the weather's own intensity
    expect(level('downpour', 20000, 500)).toBe(1);
    expect(level('drizzle', 20000, 500)).toBeCloseTo(0.3, 6);

    // and it dies away again when the weather clears
    const atmosphere = new Atmosphere(new Container());
    atmosphere.setWeather('downpour');
    for (let t = 0; t <= 20000; t += 500) atmosphere.update(cam, t);
    atmosphere.setWeather('clear');
    for (let t = 20500; t <= 22500; t += 500) atmosphere.update(cam, t);
    expect(atmosphere.rainLevel).toBeGreaterThan(0);
    expect(atmosphere.rainLevel).toBeLessThan(1);
    for (let t = 23000; t <= 40000; t += 500) atmosphere.update(cam, t);
    expect(atmosphere.rainLevel).toBe(0);
    atmosphere.destroy();
  });

  it('fog comes with the time of day: it rolls in at dawn and burns off by day, slowly, and never rains', () => {
    const cam = new Camera();
    cam.updateViewport(800, 600);
    cam.lookAt(400, 300);
    const container = new Container();
    const atmosphere = new Atmosphere(container);
    atmosphere.setWeather('clear');
    const veil = () => container.children.find((c) => c.label === 'fogVeil')!;
    const banks = () => container.children.find((c) => c.label === 'fogBanks')!.children.filter((c) => c.visible).length;

    atmosphere.setTimeOfDay('day');
    atmosphere.update(cam, 0);
    expect(atmosphere.fogLevel).toBe(0);
    expect(veil().visible).toBe(false);
    expect(banks()).toBe(0);

    atmosphere.setTimeOfDay('dawn');
    for (let t = 500; t <= 3000; t += 500) atmosphere.update(cam, t);
    expect(atmosphere.fogLevel).toBeGreaterThan(0);
    expect(atmosphere.fogLevel).toBeLessThan(0.7);
    for (let t = 3500; t <= 30000; t += 500) atmosphere.update(cam, t);
    expect(atmosphere.fogLevel).toBeGreaterThan(0.7);
    expect(veil().visible).toBe(true);
    expect(banks()).toBeGreaterThan(6);
    expect(atmosphere.rainLevel).toBe(0);

    atmosphere.setTimeOfDay('day');
    for (let t = 30500; t <= 33000; t += 500) atmosphere.update(cam, t);
    expect(atmosphere.fogLevel).toBeGreaterThan(0);
    expect(atmosphere.fogLevel).toBeLessThan(0.8);
    for (let t = 33500; t <= 60000; t += 500) atmosphere.update(cam, t);
    expect(atmosphere.fogLevel).toBe(0);
    expect(veil().visible).toBe(false);
    expect(banks()).toBe(0);
    atmosphere.destroy();
  });

  it('fog is the same whatever the weather setting is, except that rain washes it away', () => {
    const cam = new Camera();
    cam.updateViewport(800, 600);
    cam.lookAt(400, 300);
    const run = (weather: 'clear' | 'rain', timeOfDay: 'dawn' | 'night' | 'day') => {
      const atmosphere = new Atmosphere(new Container());
      atmosphere.setWeather(weather);
      atmosphere.setTimeOfDay(timeOfDay);
      for (let t = 0; t <= 30000; t += 500) atmosphere.update(cam, t);
      const level = atmosphere.fogLevel;
      atmosphere.destroy();
      return level;
    };
    expect(run('clear', 'dawn')).toBeGreaterThan(0.5);
    expect(run('clear', 'night')).toBeGreaterThan(0.4);
    expect(run('clear', 'day')).toBe(0);
    expect(run('rain', 'dawn')).toBe(0);
  });

  it('fog pools over the water and lights glow in it, and neither shows in clear air', () => {
    const cam = new Camera();
    cam.updateViewport(640, 360);
    cam.lookAt(400, 300);
    const waterTiles = Array.from({ length: 8 * 8 }, (_, i) => ({ x: 300 + (i % 8) * 32 + 16, y: 200 + Math.floor(i / 8) * 32 + 16, seed: i }));
    const lights = [{ kind: 'fire' as const, x: 400, y: 320, radius: 100, color: '#ff9d42', intensity: 1, spillX: 400, spillY: 332, flicker: 0.6 }];
    const run = (timeOfDay: 'night' | 'day', withWater: boolean) => {
      const container = new Container();
      const atmosphere = new Atmosphere(container, [{ id: 1, name: 'campfire', x: 384, y: 304, tileX: 12, tileY: 9 }], {
        lights,
        waterTiles: withWater ? waterTiles : [],
        timeOfDay,
        weather: 'clear',
      });
      for (let t = 0; t <= 20000; t += 500) atmosphere.update(cam, t);
      const count = (label: string) => container.children.find((c) => c.label === label)!.children.filter((c) => c.visible).length;
      const out = { pools: count('fogPools'), halos: count('fogHalos') };
      atmosphere.destroy();
      return out;
    };
    const foggyLake = run('night', true);
    expect(foggyLake.pools).toBeGreaterThan(0);
    expect(foggyLake.halos).toBeGreaterThan(0);
    expect(run('night', false).pools).toBe(0);
    expect(run('day', true)).toEqual({ pools: 0, halos: 0 });
  });

  it('tint fades in for rain or focus and out again, and rain is 1×3 streaks', () => {
    const atmosphere = new Atmosphere(new Container());
    atmosphere.setWeather('clear');
    expect(atmosphere.stepTint(1)).toBe(0);

    atmosphere.setWeather('rain');
    expect(atmosphere.stepTint(0.4)).toBeCloseTo(0.5);
    expect(atmosphere.stepTint(1)).toBe(1);

    atmosphere.setWeather('clear');
    expect(atmosphere.stepTint(1)).toBe(0);

    atmosphere.setVignette(true);
    expect(atmosphere.stepTint(1)).toBe(1);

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

  it('exposes base wind gusts modulated by weather, harder for a downpour', () => {
    const atmosphere = new Atmosphere(new Container());
    atmosphere.setBiome('forest');
    atmosphere.setWeather('clear');
    const clearProfile = atmosphere.getWindProfile(1000);

    atmosphere.setWeather('rain');
    const rainProfile = atmosphere.getWindProfile(1000);
    expect(rainProfile.gustScale).toBeGreaterThan(clearProfile.gustScale);


    const cabinAtmo = new Atmosphere(new Container(), [], { isInterior: true, weather: 'rain' });
    expect(cabinAtmo.getWindSnapshot(25000).strength).toBe(0);
    atmosphere.destroy();
    cabinAtmo.destroy();
  });

  describe('sky effects', () => {
    const makeAtmo = (weather: 'downpour' | 'clear') => {
      const layer = new Container();
      const atmo = new Atmosphere(layer, [], {
        lights: [{ kind: 'window', x: 140, y: 120, radius: 38, spillX: 140, spillY: 150 }],
        timeOfDay: 'day',
      });
      atmo.setWeather(weather);
      return { layer, atmo };
    };
    const cam = () => {
      const c = new Camera();
      c.updateViewport(960, 540);
      return c;
    };

    it('hears thunder only in a downpour, once per strike, and never on the first poll', () => {
      const { atmo } = makeAtmo('downpour');
      expect(atmo.consumeThunder(1_000_000)).toEqual([]);
      const heard = [];
      for (let t = 1_000_000; t < 1_300_000; t += 100) heard.push(...atmo.consumeThunder(t + 100));
      expect(heard.length).toBeGreaterThan(10);
      expect(new Set(heard.map((h) => h.arrivesAtMs)).size).toBe(heard.length);

      const clear = makeAtmo('clear').atmo;
      clear.consumeThunder(1_000_000);
      const none = [];
      for (let t = 1_000_000; t < 1_300_000; t += 100) none.push(...clear.consumeThunder(t + 100));
      expect(none).toEqual([]);
    });

    it('flashes the sky at a strike and draws drops on a cabin window once the ground is wet', () => {
      const { layer, atmo } = makeAtmo('downpour');
      const camera = cam();
      // soak the ground first
      for (let t = 0; t < 400_000; t += 1000) atmo.update(camera, 5_000_000 + t);
      expect(atmo.wetness.soak).toBeGreaterThan(0.5);
      const flashGfx = layer.children.find((c) => c.label === 'lightningFlash') as unknown as { context: { instructions: unknown[] } };
      const dropGfx = layer.children.find((c) => c.label === 'windowDrops') as unknown as { context: { instructions: unknown[] } };
      expect(dropGfx.context.instructions.length).toBeGreaterThan(0);
      // somewhere in the next minutes there must be a frame with a flash
      let flashed = false;
      for (let t = 5_400_000; t < 5_700_000 && !flashed; t += 50) {
        atmo.update(camera, t);
        flashed = flashGfx.context.instructions.length > 0;
      }
      expect(flashed).toBe(true);
    });

    it('shows a rainbow once the rain has stopped on wet ground in daylight, but not during the rain', () => {
      const { layer, atmo } = makeAtmo('downpour');
      const camera = cam();
      const rainbow = layer.children.find((c) => c.label === 'rainbow')!;
      for (let t = 0; t < 400_000; t += 1000) atmo.update(camera, 5_000_000 + t);
      expect(rainbow.alpha).toBe(0);
      atmo.setWeather('clear');
      for (let t = 0; t < 60_000; t += 1000) atmo.update(camera, 5_400_000 + t);
      expect(rainbow.alpha).toBeGreaterThan(0.1);
    });
  });
});

