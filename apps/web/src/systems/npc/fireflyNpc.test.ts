import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from '../../engine/dayNight';
import { generateStarterMap } from '../../engine/starterMapData';
import { parseTiledMap } from '../../engine/tiled';
import {
  fireflyLightOf,
  spawnFirefliesForMap,
  stepFireflyNpc,
} from './fireflyNpc';

describe('Firefly NPC simulation', () => {
  it('spawns fireflies around outdoor habitats and spawns none indoors', () => {
    const map = parseTiledMap(generateStarterMap());
    const outdoor = spawnFirefliesForMap(map, { isInterior: false, nowMs: 1000 });
    const indoor = spawnFirefliesForMap(map, { isInterior: true, nowMs: 1000 });

    expect(outdoor.length).toBeGreaterThanOrEqual(12);
    expect(indoor).toEqual([]);
    // Deterministic spawns
    const outdoorAgain = spawnFirefliesForMap(map, { isInterior: false, nowMs: 1000 });
    expect(outdoorAgain.map((f) => [f.homeX, f.homeY])).toEqual(outdoor.map((f) => [f.homeX, f.homeY]));
  });

  it('tucks away during bright day or rain and emerges glowing at night', () => {
    const map = parseTiledMap(generateStarterMap());
    const [fly] = spawnFirefliesForMap(map, { maxCount: 1, nowMs: 0 });
    expect(fly).toBeDefined();

    // Bright day -> resting & no light
    stepFireflyNpc(fly!, {
      nowMs: 1000,
      dtSec: 0.1,
      dayNight: evaluateDayNight('day'),
      isRaining: false,
      isInterior: false,
      players: [],
    });
    expect(fly!.state).toBe('resting');
    expect(fly!.activity).toBe(0);
    expect(fireflyLightOf(fly!)).toBeNull();

    // Night -> emerges & emits additive point light
    for (let t = 1; t <= 30; t++) {
      stepFireflyNpc(fly!, {
        nowMs: 1000 + t * 100,
        dtSec: 0.1,
        dayNight: evaluateDayNight('night'),
        isRaining: false,
        isInterior: false,
        players: [],
      });
    }
    expect(fly!.activity).toBeGreaterThan(0.8);
    expect(fly!.state).not.toBe('resting');
    const light = fireflyLightOf(fly!);
    expect(light).not.toBeNull();
    expect(light!.alpha).toBeGreaterThan(0.05);

    // Rain makes it tuck away again
    for (let t = 1; t <= 30; t++) {
      stepFireflyNpc(fly!, {
        nowMs: 5000 + t * 100,
        dtSec: 0.1,
        dayNight: evaluateDayNight('night'),
        isRaining: true,
        isInterior: false,
        players: [],
      });
    }
    expect(fly!.activity).toBe(0);
    expect(fly!.state).toBe('resting');
  });

  it('becomes curious around calm/sitting players and flees when startled by a running player', () => {
    const map = parseTiledMap(generateStarterMap());
    const [fly] = spawnFirefliesForMap(map, { maxCount: 1, nowMs: 0 });
    const night = evaluateDayNight('night');

    // Wake up at night
    stepFireflyNpc(fly!, { nowMs: 1000, dtSec: 0, dayNight: night, isRaining: false, isInterior: false, players: [] });
    expect(fly!.activity).toBe(1);

    // Calm sitting player nearby -> curious
    stepFireflyNpc(fly!, {
      nowMs: 1100,
      dtSec: 0.1,
      dayNight: night,
      isRaining: false,
      isInterior: false,
      players: [{ x: fly!.x + 30, y: fly!.y, speed: 0, action: 'sit' }],
    });
    expect(fly!.state).toBe('curious');

    // Running player right next to it -> flees away and upward
    const startX = fly!.x;
    const startAlt = fly!.altitude;
    for (let t = 1; t <= 5; t++) {
      stepFireflyNpc(fly!, {
        nowMs: 1100 + t * 100,
        dtSec: 0.1,
        dayNight: night,
        isRaining: false,
        isInterior: false,
        players: [{ x: startX + 10, y: fly!.y, speed: 150, action: 'run' }],
      });
    }
    expect(fly!.state).toBe('flee');
    expect(fly!.x).toBeLessThan(startX); // fled away from player on the right
    expect(fly!.altitude).toBeGreaterThan(startAlt);
  });
});
