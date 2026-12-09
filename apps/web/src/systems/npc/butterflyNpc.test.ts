import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from '../../engine/dayNight';
import { generateStarterMap } from '../../engine/starterMapData';
import { parseTiledMap } from '../../engine/tiled';
import {
  butterflyTargetActivity,
  spawnButterfliesForMap,
  stepButterflyNpc,
} from './butterflyNpc';
import type { NpcWorldContext } from './types';

function makeCtx(overrides: Partial<NpcWorldContext> = {}): NpcWorldContext {
  return {
    nowMs: 10_000,
    dtSec: 0.1,
    dayNight: evaluateDayNight('day'),
    isRaining: false,
    isInterior: false,
    players: [],
    ...overrides,
  };
}

describe('Butterfly NPC simulation', () => {
  it('spawns deterministically outdoors around flowers & meadow, and spawns none indoors', () => {
    const map = parseTiledMap(generateStarterMap());
    const a = spawnButterfliesForMap(map, { nowMs: 1000 });
    const b = spawnButterfliesForMap(map, { nowMs: 1000 });
    expect(a.length).toBeGreaterThanOrEqual(8);
    expect(a.map((n) => [n.id, n.species, n.homeX, n.homeY])).toEqual(
      b.map((n) => [n.id, n.species, n.homeX, n.homeY])
    );

    const indoors = spawnButterfliesForMap(map, { isInterior: true, nowMs: 1000 });
    expect(indoors).toEqual([]);
  });

  it('emerges in daytime, hides at night/rain/indoors, and perches on flowers', () => {
    const map = parseTiledMap(generateStarterMap());
    const [npc] = spawnButterfliesForMap(map, { nowMs: 0 });
    expect(npc).toBeDefined();

    expect(butterflyTargetActivity(makeCtx({ dayNight: evaluateDayNight('day') }))).toBeGreaterThan(0.7);
    expect(butterflyTargetActivity(makeCtx({ dayNight: evaluateDayNight('night') }))).toBe(0);
    expect(butterflyTargetActivity(makeCtx({ isRaining: true }))).toBe(0);
    expect(butterflyTargetActivity(makeCtx({ isInterior: true }))).toBe(0);

    // Step across daytime -> butterfly becomes active and alternates flight & perching
    let sawPerched = false;
    let sawFlying = false;
    for (let i = 1; i <= 140; i++) {
      stepButterflyNpc(npc!, makeCtx({ nowMs: i * 100, dtSec: 0.1 }));
      if (npc!.state === 'perched') sawPerched = true;
      if (npc!.state === 'flutter' || npc!.state === 'flowerHop') sawFlying = true;
    }
    expect(npc!.activity).toBeGreaterThan(0.7);
    expect(sawPerched).toBe(true);
    expect(sawFlying).toBe(true);

    // Night falls -> tucks away to resting
    for (let i = 1; i <= 35; i++) {
      stepButterflyNpc(
        npc!,
        makeCtx({ nowMs: 20_000 + i * 100, dtSec: 0.1, dayNight: evaluateDayNight('night') })
      );
    }
    expect(npc!.activity).toBe(0);
    expect(npc!.state).toBe('resting');
  });

  it('flees upward when a player walks/runs close by, but stays calm if the player is still', () => {
    const map = parseTiledMap(generateStarterMap());
    const [npc] = spawnButterfliesForMap(map, { nowMs: 0 });
    expect(npc).toBeDefined();
    npc!.activity = 1;
    npc!.state = 'perched';
    npc!.stateEndsAtMs = 50_000;

    // Calm idle player nearby -> does NOT flee
    stepButterflyNpc(
      npc!,
      makeCtx({
        nowMs: 1000,
        players: [{ x: npc!.x + 18, y: npc!.y, speed: 0, action: 'idle' }],
      })
    );
    expect(npc!.state).toBe('perched');

    // Moving player walks right past -> startles & flees!
    const startAlt = npc!.altitude;
    for (let i = 1; i <= 6; i++) {
      stepButterflyNpc(
        npc!,
        makeCtx({
          nowMs: 1000 + i * 100,
          players: [{ x: npc!.x + 14, y: npc!.y, speed: 60, action: 'walk' }],
        })
      );
    }
    expect(npc!.state).toBe('flee');
    expect(npc!.altitude).toBeGreaterThan(startAlt);
  });
});
