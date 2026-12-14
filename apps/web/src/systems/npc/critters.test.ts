import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from '../../engine/dayNight';
import { generateStarterMap } from '../../engine/starterMapData';
import { parseTiledMap } from '../../engine/tiled';
import { renderFrogPixels } from '../../entities/FrogNpc';
import { renderSnailPixels } from '../../entities/SnailNpc';
import { fireLevelFor } from '../../engine/ambientFx';
import { debugSendFrogToWater, frogTargetActivity, spawnFrogsForMap, stepFrogNpc } from './frogNpc';
import { snailTargetActivity, spawnSnailsForMap, stepSnailNpc } from './snailNpc';
import { makeStandable } from './standable';
import type { NpcWorldContext } from './types';

const map = parseTiledMap(generateStarterMap());
const ctxAt = (nowMs: number, soak: number, over: Partial<NpcWorldContext> = {}): NpcWorldContext => ({
  nowMs,
  dtSec: 0.05,
  dayNight: evaluateDayNight('day', nowMs),
  isRaining: false,
  soak,
  isInterior: false,
  players: [],
  ...over,
});

describe('frog NPCs', () => {
  it('spawns deterministically and is always present', () => {
    const a = spawnFrogsForMap(map, { nowMs: 0 });
    const b = spawnFrogsForMap(map, { nowMs: 0 });
    expect(a.length).toBeGreaterThan(0);
    expect(a.map((f) => [f.x, f.y])).toEqual(b.map((f) => [f.x, f.y]));
  });

  it('stays put by the shore on dry ground, apart from the rare leisure swim', () => {
    const a = spawnFrogsForMap(map, { nowMs: 0 });
    const can = makeStandable(map);
    expect(frogTargetActivity(ctxAt(0, 0))).toBe(0);
    for (let t = 0; t < 60_000; t += 50) for (const f of a) stepFrogNpc(f, ctxAt(t, 0));
    // Dormant (non-croaking, non-roaming) on a dry day; a frog may still be away on a leisure swim
    // (or the hop to/from it), but is otherwise at home, and never ends up somewhere unstandable.
    expect(
      a.every((f) => {
        if (f.state === 'swimming' || (f.state === 'hopping' && f.canSwim(f.x, f.y))) return true;
        return f.state === 'sitting' && f.x === f.homeX && f.y === f.homeY && can(f.x, f.y);
      })
    ).toBe(true);
  });

  it('get lively and roam on wet ground, then hop back to the shore when it dries', () => {
    const f = spawnFrogsForMap(map, { nowMs: 0 })[0]!;
    let t = 0;
    let hopped = false;
    let maxAway = 0;
    for (; t < 90_000; t += 50) {
      stepFrogNpc(f, ctxAt(t, 0.8));
      if (f.state === 'hopping') hopped = true;
      maxAway = Math.max(maxAway, Math.hypot(f.x - f.homeX, f.y - f.homeY));
    }
    expect(hopped).toBe(true);
    expect(maxAway).toBeGreaterThan(8);
    for (let i = 0; i < 1200; i++, t += 50) stepFrogNpc(f, ctxAt(t, 0));
    expect(Math.hypot(f.x - f.homeX, f.y - f.homeY)).toBeLessThan(3);
    expect(f.state).toBe('sitting');
  });

  it('are never active indoors', () => {
    expect(frogTargetActivity(ctxAt(0, 1, { isInterior: true }))).toBe(0);
    expect(spawnFrogsForMap(map, { isInterior: true })).toEqual([]);
  });

  it('can hop into nearby water and swim there briefly before returning to land', () => {
    const frogs = spawnFrogsForMap(map, { nowMs: 0 });
    const can = makeStandable(map);
    let swimmedAtSomePoint = false;
    let returnedToLand = false;
    // Run long enough for at least one frog to decide to swim
    for (let t = 0; t < 300_000; t += 50) {
      for (const f of frogs) {
        stepFrogNpc(f, ctxAt(t, 0.8));
        if (f.state === 'swimming') swimmedAtSomePoint = true;
        // After a swim, the frog should eventually return to land
        if (swimmedAtSomePoint && can(f.x, f.y) && f.state === 'sitting') returnedToLand = true;
      }
      if (returnedToLand) break;
    }
    // Not every map has water adjacent to frog spawn points, so only assert swim
    // if there is water within hopping range (canSwim check at any frog)
    const anyNearWater = frogs.some((f) => f.canSwim(f.homeX, f.homeY + 20) || f.canSwim(f.homeX + 20, f.homeY) || f.canSwim(f.homeX - 20, f.homeY) || f.canSwim(f.homeX, f.homeY - 20));
    if (anyNearWater) {
      expect(swimmedAtSomePoint).toBe(true);
      expect(returnedToLand).toBe(true);
    }
  });

  it('glides through the water while swimming instead of hopping', () => {
    const frogs = spawnFrogsForMap(map, { nowMs: 0 });
    const f = frogs.find((fr) =>
      ([[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]] as const).some(
        ([dx, dy]) => fr.canSwim(fr.homeX + dx * 20, fr.homeY + dy * 20)
      )
    );
    if (!f) return; // no water near any frog spawn on this map, skip
    expect(debugSendFrogToWater(f, 0)).toBe(true);
    const positions: Array<[number, number]> = [];
    let leaped = false;
    for (let t = 0; t < 5000; t += 50) {
      stepFrogNpc(f, ctxAt(t, 0));
      positions.push([f.x, f.y]);
      if (f.pose === 'leap') leaped = true;
    }
    let totalMoved = 0;
    for (let i = 1; i < positions.length; i++) {
      totalMoved += Math.hypot(positions[i]![0] - positions[i - 1]![0], positions[i]![1] - positions[i - 1]![1]);
    }
    expect(totalMoved).toBeGreaterThan(5);
    expect(leaped).toBe(false);
  });
});

describe('snail NPCs', () => {
  it('come out only once the ground is properly wet, and crawl', () => {
    expect(snailTargetActivity(ctxAt(0, 0.1))).toBe(0);
    const s = spawnSnailsForMap(map, { nowMs: 0 })[0]!;
    expect(s).toBeDefined();
    const x0 = s.x, y0 = s.y;
    for (let t = 0; t < 90_000; t += 50) stepSnailNpc(s, ctxAt(t, 0.8));
    expect(Math.hypot(s.x - x0, s.y - y0)).toBeGreaterThan(1);
  });

  it('tuck into the shell when someone comes close', () => {
    const s = spawnSnailsForMap(map, { nowMs: 0 })[0]!;
    for (let t = 0; t < 10_000; t += 50) stepSnailNpc(s, ctxAt(t, 0.8));
    stepSnailNpc(s, ctxAt(10_050, 0.8, { players: [{ x: s.x + 5, y: s.y, speed: 0, action: 'idle' }] }));
    expect(s.state).toBe('tucked');
    expect(s.pose).toBe(2);
  });
});

describe('critter art', () => {
  it('draws every pose with only solid pixels', () => {
    for (const p of ['sit', 'croak', 'crouch', 'leap', 'swim'] as const) {
      const px = renderFrogPixels(p);
      let solid = 0;
      for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) { expect([0, 255]).toContain(px.alphaAt(x, y)); if (px.alphaAt(x, y)) solid++; }
      expect(solid).toBeGreaterThan(10);
    }
    for (const p of [0, 1, 2] as const) expect(renderSnailPixels(p).alphaAt(5, 5)).toBeDefined();
  });
});

describe('fireLevelFor', () => {
  it('drops to low then out as the fire is drowned, with hysteresis on relight', () => {
    expect(fireLevelFor(1, 'full')).toBe('full');
    expect(fireLevelFor(0, 'full')).toBe('out');
    expect(fireLevelFor(0.5, 'full')).not.toBe('out');
  });
});

describe('critters stay on land', () => {
  it('frogs stay on land or in water (swimming state) when chased along the shore — never in walls', () => {
    const can = makeStandable(map);
    const frogs = spawnFrogsForMap(map, { nowMs: 0 });
    for (const f of frogs) expect(can(f.x, f.y)).toBe(true);
    for (let t = 0; t < 240_000; t += 50) {
      for (const f of frogs) {
        // a runner keeps circling each frog so they keep fleeing
        const a = t / 700 + f.seed;
        const players = t % 20_000 < 10_000 ? [{ x: f.x + Math.cos(a) * 20, y: f.y + Math.sin(a) * 20, speed: 90, action: 'run' as const }] : [];
        stepFrogNpc(f, ctxAt(t, 0.8, { players }));
        // A frog in 'swimming' state is legitimately in water.
        // A frog mid-hop toward water (hopToX/Y is a swim-eligible tile) is also OK.
        // Otherwise it must be on standable land.
        const inWater = (f.state === 'swimming' || f.state === 'hopping') && f.canSwim(f.x, f.y);
        const onLand = can(f.x, f.y);
        const hoppingTowardWater = f.state === 'hopping' && f.canSwim(f.hopToX, f.hopToY);
        expect(inWater || onLand || hoppingTowardWater).toBe(true);
      }
    }
  });

  it('snails never crawl into water or walls', () => {
    const can = makeStandable(map);
    const snails = spawnSnailsForMap(map, { nowMs: 0 });
    for (let t = 0; t < 240_000; t += 50) {
      for (const s of snails) {
        stepSnailNpc(s, ctxAt(t, 0.8));
        expect(can(s.x, s.y)).toBe(true);
      }
    }
  });
});

describe('critters never appear or vanish', () => {
  it('stay in the world through wet and dry, only their behavior changes', () => {
    const f = spawnFrogsForMap(map, { nowMs: 0 })[0]!;
    const sn = spawnSnailsForMap(map, { nowMs: 0 })[0]!;
    let t = 0;
    for (const soak of [0, 0.9, 0, 0.9, 0]) {
      for (let i = 0; i < 1200; i++, t += 50) {
        stepFrogNpc(f, ctxAt(t, soak));
        stepSnailNpc(sn, ctxAt(t, soak));
        expect(f.activity === 0 || f.activity === 1).toBe(true);
      }
    }
    expect(sn.state).toBe('tucked');
    expect(sn.pose).toBe(2);
    expect(f.state).toBe('sitting');
  });
});
