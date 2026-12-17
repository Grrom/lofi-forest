import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AssetDef } from '@lofi/shared';
import { evaluateDayNight } from '../../engine/dayNight';
import { renderRows } from '../../engine/art/pixelArt';
import { parseTiledMap } from '../../engine/tiled';
import { renderDuckPixels, waddlePose } from '../../entities/DuckNpc';
import { sendDuckToBank, sendDuckToWater } from './testHelpers';
import { landIdlePose, spawnDucksForMap, stepDuckNpc, type DuckNpcState, type DuckPose } from './duckNpc';
import type { NpcWorldContext } from './types';

const map = parseTiledMap(
  JSON.parse(readFileSync(resolve(__dirname, '../../../public/assets/maps/forest_cottage.tmj'), 'utf-8'))
);
const ctxAt = (nowMs: number, over: Partial<NpcWorldContext> = {}): NpcWorldContext => ({
  nowMs,
  dtSec: 0.05,
  dayNight: evaluateDayNight('day', nowMs),
  isRaining: false,
  soak: 0,
  isInterior: false,
  players: [],
  ...over,
});

/** Opaque columns in the bottom two rows (the leg/foot band) of a rendered duck. */
const footColumns = (species: 'drake' | 'hen', pose: 'stand' | 'idle' | 'preen' | 'walk1' | 'walk2' | 'walk3' | 'walk4') => {
  const pix = renderDuckPixels(species, pose);
  const cols = new Set<number>();
  for (let y = pix.h - 2; y < pix.h; y++) {
    for (let x = 0; x < pix.w; x++) if (pix.alphaAt(x, y) > 0) cols.add(x);
  }
  return cols;
};

describe('duck feet', () => {
  it('stand has two separate webbed feet, each connected up into the body with no gap in the leg', () => {
    const pix = renderDuckPixels('drake', 'stand');
    const feet = footColumns('drake', 'stand');
    expect(feet.size).toBeGreaterThan(0);

    // Two distinct feet, not one fused blob: there is an empty column between the leftmost and
    // rightmost clusters of foot columns on the bottom row.
    const sorted = [...feet].sort((a, b) => a - b);
    const gapExists = sorted.some((c, i) => i > 0 && c - sorted[i - 1]! > 1);
    expect(gapExists).toBe(true);

    // Each foot's own columns are unbroken from the foot up through the leg into the body (no
    // floating foot). Only check the leg/foot columns themselves — the body and bill silhouettes
    // have their own natural staircase tapers elsewhere in the sprite that aren't legs at all.
    for (const x of feet) {
      for (let y = pix.h - 1; y >= pix.h - 3; y--) {
        if (pix.alphaAt(x, y) === 0) continue;
        expect(pix.alphaAt(x, y - 1) > 0 || pix.alphaAt(x - 1, y - 1) > 0 || pix.alphaAt(x + 1, y - 1) > 0).toBe(true);
      }
    }
  });

  it('walk1..walk4 all show two visible feet and form a 4-frame animated waddle', () => {
    const walkPoses = ['walk1', 'walk2', 'walk3', 'walk4'] as const;
    for (const pose of walkPoses) {
      const feet = footColumns('drake', pose);
      expect(feet.size).toBeGreaterThanOrEqual(4);
      const sorted = [...feet].sort((a, b) => a - b);
      const gapExists = sorted.some((c, i) => i > 0 && c - sorted[i - 1]! > 1);
      expect(gapExists).toBe(true);
    }
    const stand = renderDuckPixels('drake', 'stand');
    const frames = walkPoses.map((p) => renderDuckPixels('drake', p));
    for (let i = 0; i < frames.length; i++) {
      expect(frames[i]!.data).not.toEqual(stand.data);
      for (let j = i + 1; j < frames.length; j++) {
        expect(frames[i]!.data).not.toEqual(frames[j]!.data);
      }
    }
  });

  it('every on-land pose paints something and renders at the fixed duck size', () => {
    for (const pose of ['stand', 'idle', 'preen', 'walk1', 'walk2', 'walk3', 'walk4'] as const) {
      const pix = renderDuckPixels('drake', pose);
      expect(pix.w).toBe(16);
      expect(pix.h).toBe(16);
      expect(pix.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
    }
  });

  it('waddlePose cycles walk1..walk4 over time and is deterministic for a given seed', () => {
    const seen = new Set<string>();
    for (let t = 0; t < 2000; t += 165) seen.add(waddlePose(1, t));
    expect(seen.has('walk1')).toBe(true);
    expect(seen.has('walk2')).toBe(true);
    expect(seen.has('walk3')).toBe(true);
    expect(seen.has('walk4')).toBe(true);
    expect(waddlePose(5, 1000)).toBe(waddlePose(5, 1000));
  });

  it('onBank cycles through land idle poses (stand, idle, preen) instead of freezing', () => {
    const ducks = spawnDucksForMap(map, { nowMs: 0 });
    const d = ducks.find((x) => x.bankSpots.length > 0);
    if (!d) return;
    const bank = d.bankSpots[0]!;
    d.state = 'onBank';
    d.x = bank.x;
    d.y = bank.y;
    d.untilMs = 10_000;

    const seen = new Set<string>();
    for (let t = 0; t < 6000; t += 300) {
      stepDuckNpc(d, ctxAt(t));
      if (d.state === 'onBank') seen.add(d.pose);
    }
    expect(seen.has('stand')).toBe(true);
    expect(seen.has('idle')).toBe(true);
    expect(seen.has('preen')).toBe(true);
    expect(landIdlePose(1, 0)).toBe(landIdlePose(1, 0));
  });

  it('swims while over water during toBank and only waddles once on dry land', () => {
    const ducks = spawnDucksForMap(map, { nowMs: 0 });
    const d = ducks.find((x) => x.bankSpots.length > 0);
    if (!d) return;
    const sent = sendDuckToBank(d);
    expect(sent).toBe(true);
    expect(d.state).toBe('toBank');

    let sawSwimInWater = false;
    let sawWalkOnLand = false;
    for (let t = 0; t < 60_000 && d.state === 'toBank'; t += 50) {
      stepDuckNpc(d, ctxAt(t));
      if (d.state !== 'toBank') break;
      if (d.isWater(d.x, d.y)) {
        expect(['swim', 'paddle']).toContain(d.pose);
        sawSwimInWater = true;
      } else {
        expect(['walk1', 'walk2', 'walk3', 'walk4']).toContain(d.pose);
        sawWalkOnLand = true;
      }
    }
    expect(sawSwimInWater).toBe(true);
    expect(sawWalkOnLand).toBe(true);

    // Returning from the bank to water: waddles on dry land, then swims once in water
    const back = sendDuckToWater(d);
    expect(back).toBe(true);
    let sawWalkLeavingBank = false;
    let sawSwimReturning = false;
    for (let t = 60_000; t < 120_000 && d.state === 'paddling'; t += 50) {
      stepDuckNpc(d, ctxAt(t));
      if (d.state !== 'paddling') break;
      if (d.isWater(d.x, d.y)) {
        expect(['swim', 'paddle']).toContain(d.pose);
        sawSwimReturning = true;
      } else {
        expect(['walk1', 'walk2', 'walk3', 'walk4']).toContain(d.pose);
        sawWalkLeavingBank = true;
      }
    }
    expect(sawWalkLeavingBank).toBe(true);
    expect(sawSwimReturning).toBe(true);
  });

  it('emits periodic ripples while swimming and entering water, never on dry land', () => {
    const ducks = spawnDucksForMap(map, { nowMs: 0 });
    const d = ducks.find((x) => x.bankSpots.length > 0 && x.waypoints.length > 1);
    expect(d).toBeDefined();
    if (!d) return;

    // 1. Calm paddling across open water emits multiple ripple rings over time
    const farWp = d.waypoints.find((w) => Math.hypot(w.x - d.x, w.y - d.y) > 20) ?? d.waypoints[1]!;
    d.state = 'paddling';
    d.targetX = farWp.x;
    d.targetY = farWp.y;
    d.ringBornAtMs = -Infinity;

    const ringTimes = new Set<number>();
    for (let t = 100; t <= 4000 && d.state === 'paddling'; t += 50) {
      stepDuckNpc(d, ctxAt(t));
      if (Number.isFinite(d.ringBornAtMs)) {
        ringTimes.add(d.ringBornAtMs);
        expect(d.isWater(d.ringX, d.ringY)).toBe(true);
      }
    }
    expect(ringTimes.size).toBeGreaterThanOrEqual(2);

    // 2. Starting on the bank (even when startled) never spawns a dry-land ripple, then emits one upon entering water
    const bank = d.bankSpots[0]!;
    d.x = bank.x;
    d.y = bank.y;
    d.state = 'onBank';
    d.untilMs = 50_000;
    d.ringBornAtMs = -Infinity;

    stepDuckNpc(d, ctxAt(5000, { players: [{ x: bank.x + 12, y: bank.y, speed: 80, action: 'run' }] }));
    expect(d.ringBornAtMs).toBe(-Infinity);

    d.x = bank.x;
    d.y = bank.y;
    d.state = 'onBank';
    expect(sendDuckToWater(d)).toBe(true);
    let enteredWaterRipple = false;
    for (let t = 5050; t <= 35_000 && (d.state as DuckNpcState['state']) === 'paddling'; t += 50) {
      stepDuckNpc(d, ctxAt(t));
      if (Number.isFinite(d.ringBornAtMs)) {
        expect(d.isWater(d.ringX, d.ringY)).toBe(true);
        enteredWaterRipple = true;
      }
    }
    expect(enteredWaterRipple).toBe(true);
  });

  it('keeps head steady across walk1..walk4 and keeps saved duck asset.json overrides free of legs on swim', () => {
    const topY = (pose: DuckPose) => {
      const pix = renderDuckPixels('drake', pose);
      for (let y = 0; y < pix.h; y++) {
        for (let x = 0; x < pix.w; x++) if (pix.alphaAt(x, y) > 0) return y;
      }
      return pix.h;
    };
    const walkTops = (['walk1', 'walk2', 'walk3', 'walk4'] as const).map(topY);
    expect(new Set(walkTops).size).toBe(1);

    for (const species of ['drake', 'hen'] as const) {
      const defPath = resolve(__dirname, `../../../public/assets/defs/character/npc_duck_${species}/asset.json`);
      const def = JSON.parse(readFileSync(defPath, 'utf-8')) as AssetDef;
      expect(def.visual.kind).toBe('pixels');
      if (def.visual.kind !== 'pixels') continue;
      for (const pose of ['swim', 'paddle', 'dabble', 'sleep', 'stand', 'idle', 'preen', 'walk1', 'walk2', 'walk3', 'walk4'] as const) {
        const key = `npc:duck:${species}:${pose}`;
        const rows = def.visual.sets?.[key];
        expect(rows, `${key} should exist in saved asset.json`).toBeDefined();
        expect(renderRows(rows!, def.visual.colors).data).toEqual(renderDuckPixels(species, pose).data);
      }
    }
  });
});
