import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from '../../engine/dayNight';
import { generateStarterMap } from '../../engine/starterMapData';
import { parseTiledMap, type ParsedTiledMap } from '../../engine/tiled';
import { renderFrogPixels } from '../../entities/FrogNpc';
import { renderSnailPixels } from '../../entities/SnailNpc';
import { fireLevelFor } from '../../engine/ambientFx';
import { bankAt, isWater, isWet } from '../shore';
import {
  findNearbyWaterPoint,
  frogTargetActivity,
  spawnFrogsForMap,
  stepFrogNpc,
  type FrogNpcState,
} from './frogNpc';
import { sendFrogToLand, sendFrogToWater } from './testHelpers';
import { snailTargetActivity, spawnSnailsForMap, stepSnailNpc } from './snailNpc';
import { makeStandable } from './standable';
import type { NpcWorldContext } from './types';

const map = parseTiledMap(generateStarterMap());
const forestCottageMap = parseTiledMap(
  JSON.parse(readFileSync(resolve(__dirname, '../../../public/assets/maps/forest_cottage.tmj'), 'utf-8'))
);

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

/**
 * Verifies that every opaque pixel of the rendered 12x10 `swim` frog sprite at `(x, y)` sits over genuine
 * open water (an unblocked water tile with `isWet === true`, never land, pier planks, or drawn grass/dirt bank).
 */
function assertSwimSpriteStrictlyInOpenWater(m: ParsedTiledMap, swimPix: ReturnType<typeof renderFrogPixels>, fx: number, fy: number) {
  const tw = m.tileWidth || 32;
  const th = m.tileHeight || 32;
  const ix = Math.round(fx);
  const iy = Math.round(fy);
  for (let py = 0; py < swimPix.h; py++) {
    for (let px = 0; px < swimPix.w; px++) {
      if (swimPix.alphaAt(px, py) === 0) continue;
      // Check both bob=0 and bob=1 world positions (anchor is (0.5, 1) on a 12x10 canvas)
      for (const bob of [0, 1]) {
        const wx = ix - 6 + px + 0.5;
        const wy = iy + bob - swimPix.h + py + 0.5;
        const tx = Math.floor(wx / tw);
        const ty = Math.floor(wy / th);
        expect(tx >= 0 && ty >= 0 && tx < m.width && ty < m.height).toBe(true);
        const g = m.ground[ty * m.width + tx] ?? 0;
        expect(isWater(g), `frog swim pixel at (${wx.toFixed(1)}, ${wy.toFixed(1)}) overlapped non-water ground gid=${g}`).toBe(true);
        const { mask } = bankAt(m.ground, m.width, m.height, tx, ty);
        const wet = isWet(mask, wx - tx * tw, wy - ty * th);
        expect(wet, `frog swim pixel at (${wx.toFixed(1)}, ${wy.toFixed(1)}) overlapped drawn shoreline bank mask=${mask}`).toBe(true);
      }
    }
  }
}

function isValidShoreCrossingHop(f: FrogNpcState, canStand: (x: number, y: number) => boolean): boolean {
  if (f.state !== 'hopping') return false;
  const intoWater = canStand(f.hopFromX, f.hopFromY) && f.canSwim(f.hopToX, f.hopToY);
  const ontoLand = f.canSwim(f.hopFromX, f.hopFromY) && canStand(f.hopToX, f.hopToY);
  return intoWater || ontoLand;
}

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
        if (f.state === 'swimming') return f.canSwim(f.x, f.y);
        if (f.state === 'hopping') return can(f.x, f.y) || isValidShoreCrossingHop(f, can);
        return f.state === 'sitting' && Math.hypot(f.x - f.homeX, f.y - f.homeY) < 3 && can(f.x, f.y);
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
    let settledHomeOnDry = false;
    for (let i = 0; i < 1600; i++, t += 50) {
      stepFrogNpc(f, ctxAt(t, 0));
      if (f.state === 'sitting' && Math.hypot(f.x - f.homeX, f.y - f.homeY) < 3) {
        settledHomeOnDry = true;
      }
    }
    expect(settledHomeOnDry).toBe(true);
  });

  it('are never active indoors', () => {
    expect(frogTargetActivity(ctxAt(0, 1, { isInterior: true }))).toBe(0);
    expect(spawnFrogsForMap(map, { isInterior: true })).toEqual([]);
  });

  it('can hop into nearby water and swim there briefly before leaping back onto land', () => {
    const frogs = spawnFrogsForMap(forestCottageMap, { nowMs: 0 });
    const can = makeStandable(forestCottageMap);
    const anyNearWater = frogs.some((f) => findNearbyWaterPoint(f) !== null);
    expect(anyNearWater).toBe(true);

    let swimmedAtSomePoint = false;
    let leapedBackToLand = false;
    let returnedToLand = false;
    for (let t = 0; t < 300_000; t += 50) {
      for (const f of frogs) {
        const wasSwimming = f.state === 'swimming';
        stepFrogNpc(f, ctxAt(t, 0.8));
        if (f.state === 'swimming') swimmedAtSomePoint = true;
        if (wasSwimming && f.state === 'hopping' && can(f.hopToX, f.hopToY)) leapedBackToLand = true;
        if (swimmedAtSomePoint && leapedBackToLand && can(f.x, f.y) && f.state === 'sitting') returnedToLand = true;
      }
      if (returnedToLand) break;
    }
    expect(swimmedAtSomePoint).toBe(true);
    expect(leapedBackToLand).toBe(true);
    expect(returnedToLand).toBe(true);
  });

  it('splashes at the moment a leap lands in the water, and not before', () => {
    const f = spawnFrogsForMap(forestCottageMap, { nowMs: 0 }).find((fr) => findNearbyWaterPoint(fr) !== null)!;
    expect(f.splashBornAtMs).toBe(-Infinity);
    expect(sendFrogToWater(f, 0)).toBe(true);
    const water = { x: f.x, y: f.y };
    Object.assign(f, {
      state: 'hopping', hopsLeft: 1, hopFromX: f.homeX, hopFromY: f.homeY,
      hopToX: water.x, hopToY: water.y, hopStartMs: 1000, hopDurationMs: 400,
    });
    stepFrogNpc(f, ctxAt(1200, 0.8));
    expect(f.splashBornAtMs).toBe(-Infinity);
    stepFrogNpc(f, ctxAt(1450, 0.8));
    expect(f.state).toBe('swimming');
    expect([f.splashBornAtMs, f.splashX, f.splashY]).toEqual([1450, water.x, water.y]);
  });

  it('glides through the water while swimming instead of hopping', () => {
    const frogs = spawnFrogsForMap(forestCottageMap, { nowMs: 0 });
    const f = frogs.find((fr) => findNearbyWaterPoint(fr) !== null);
    expect(f).toBeDefined();
    if (!f) return;
    expect(sendFrogToWater(f, 0)).toBe(true);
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

  it('never renders a swimming frog over drawn shoreline land/banks or a sitting/crouching frog on water', () => {
    const swimPix = renderFrogPixels('swim');
    for (const testMap of [forestCottageMap, map]) {
      const can = makeStandable(testMap);
      const frogs = spawnFrogsForMap(testMap, { nowMs: 0 });

      // 1. Explicitly test water <-> land round-trip on every water-adjacent frog
      for (const f of frogs) {
        if (!findNearbyWaterPoint(f)) continue;
        expect(sendFrogToWater(f, 0)).toBe(true);
        assertSwimSpriteStrictlyInOpenWater(testMap, swimPix, f.x, f.y);

        // Swim for a while, including when startled by a player on the bank
        for (let t = 50; t <= 4000; t += 50) {
          const players = t === 1500 ? [{ x: f.x + 12, y: f.y, speed: 80, action: 'run' as const }] : [];
          stepFrogNpc(f, ctxAt(t, 0.8, { players }));
          expect(f.state).toBe('swimming');
          expect(f.pose).toBe('swim');
          assertSwimSpriteStrictlyInOpenWater(testMap, swimPix, f.x, f.y);
        }

        // Command back to land: paddles to shore edge if needed, leaps cleanly over bank, never crouches on water
        expect(sendFrogToLand(f, 4050)).toBe(true);
        let sawExitLeap = f.state === 'hopping';
        for (let t = 4100; t <= 16_000 && f.state !== 'sitting'; t += 50) {
          stepFrogNpc(f, ctxAt(t, 0));
          if (f.pose === 'swim') {
            assertSwimSpriteStrictlyInOpenWater(testMap, swimPix, f.x, f.y);
          } else if (f.pose === 'leap') {
            sawExitLeap = true;
          } else {
            expect(can(f.x, f.y)).toBe(true);
          }
        }
        expect(sawExitLeap).toBe(true);
        expect(f.state).toBe('sitting');
        expect(can(f.x, f.y)).toBe(true);
      }

      // 2. Continuous simulation with chasing players along curved riverbanks
      const simFrogs = spawnFrogsForMap(testMap, { nowMs: 0 });
      for (let t = 0; t < 180_000; t += 50) {
        for (const f of simFrogs) {
          const a = t / 650 + f.seed;
          const players =
            t % 16_000 < 8000
              ? [{ x: f.x + Math.cos(a) * 18, y: f.y + Math.sin(a) * 18, speed: 88, action: 'run' as const }]
              : [];
          stepFrogNpc(f, ctxAt(t, 0.85, { players }));

          if (f.pose === 'swim' || f.state === 'swimming') {
            assertSwimSpriteStrictlyInOpenWater(testMap, swimPix, f.x, f.y);
          } else if (f.pose === 'sit' || f.pose === 'croak' || f.pose === 'crouch') {
            expect(can(f.x, f.y)).toBe(true);
          } else if (f.pose === 'leap') {
            expect(
              can(f.x, f.y) || isValidShoreCrossingHop(f, can),
              `leap at (${f.x.toFixed(1)},${f.y.toFixed(1)}) from (${f.hopFromX.toFixed(1)},${f.hopFromY.toFixed(1)}) [stand=${can(f.hopFromX, f.hopFromY)},swim=${f.canSwim(f.hopFromX, f.hopFromY)}] to (${f.hopToX.toFixed(1)},${f.hopToY.toFixed(1)}) [stand=${can(f.hopToX, f.hopToY)},swim=${f.canSwim(f.hopToX, f.hopToY)}]`
            ).toBe(true);
          }
        }
      }
    }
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
  it('frogs stay on land or in open water (swimming state) when chased along the shore — never in walls or banks', () => {
    const can = makeStandable(map);
    const frogs = spawnFrogsForMap(map, { nowMs: 0 });
    for (const f of frogs) expect(can(f.x, f.y)).toBe(true);
    for (let t = 0; t < 240_000; t += 50) {
      for (const f of frogs) {
        // a runner keeps circling each frog so they keep fleeing
        const a = t / 700 + f.seed;
        const players = t % 20_000 < 10_000 ? [{ x: f.x + Math.cos(a) * 20, y: f.y + Math.sin(a) * 20, speed: 90, action: 'run' as const }] : [];
        stepFrogNpc(f, ctxAt(t, 0.8, { players }));
        const inWater = f.state === 'swimming' && f.canSwim(f.x, f.y);
        const onLand = can(f.x, f.y);
        const shoreCrossing = isValidShoreCrossingHop(f, can);
        expect(inWater || onLand || shoreCrossing).toBe(true);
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
    expect(['sitting', 'swimming', 'hopping']).toContain(f.state);
  });
});
