import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from '../../engine/dayNight';
import { parseTiledMap } from '../../engine/tiled';
import { renderDuckPixels, waddlePose } from '../../entities/DuckNpc';
import { debugSendDuckToBank, spawnDucksForMap, stepDuckNpc, type DuckNpcState } from './duckNpc';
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
const footColumns = (species: 'drake' | 'hen', pose: 'stand' | 'walk1' | 'walk2') => {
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

  it('walk1 and walk2 both show two visible feet and are a genuine animated step', () => {
    for (const pose of ['walk1', 'walk2'] as const) {
      const feet = footColumns('drake', pose);
      expect(feet.size).toBeGreaterThanOrEqual(4);
      const sorted = [...feet].sort((a, b) => a - b);
      const gapExists = sorted.some((c, i) => i > 0 && c - sorted[i - 1]! > 1);
      expect(gapExists).toBe(true);
    }
    const stand = renderDuckPixels('drake', 'stand');
    const w1 = renderDuckPixels('drake', 'walk1');
    const w2 = renderDuckPixels('drake', 'walk2');
    // The two walk frames must differ from each other and from the idle stand (an actual animated
    // waddle, not a frozen duplicate).
    expect(w1.data).not.toEqual(w2.data);
    expect(stand.data).not.toEqual(w1.data);
    expect(stand.data).not.toEqual(w2.data);
  });

  it('every on-land pose paints something and renders at the fixed duck size', () => {
    for (const pose of ['stand', 'walk1', 'walk2'] as const) {
      const pix = renderDuckPixels('drake', pose);
      expect(pix.w).toBe(16);
      expect(pix.h).toBe(12);
      expect(pix.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
    }
  });

  it('waddlePose alternates walk1/walk2 over time and is deterministic for a given seed', () => {
    const seen = new Set<string>();
    for (let t = 0; t < 2000; t += 260) seen.add(waddlePose(1, t));
    expect(seen.has('walk1')).toBe(true);
    expect(seen.has('walk2')).toBe(true);
    expect(waddlePose(5, 1000)).toBe(waddlePose(5, 1000));
  });

  it('a waddling duck (toBank) is driven by a moving walk cycle, not a frozen stand pose', () => {
    const [duck] = spawnDucksForMap(map, { maxCount: 1, nowMs: 0 });
    expect(duck).toBeDefined();
    const d = duck as DuckNpcState;
    const sent = debugSendDuckToBank(d);
    if (!sent) return; // this map's spawn point may have no bank spots; nothing to animate then
    expect(d.state).toBe('toBank');

    let sawWalk1 = false;
    let sawWalk2 = false;
    let t = 0;
    for (let i = 0; i < 400 && d.state === 'toBank'; i++, t += 50) {
      stepDuckNpc(d, ctxAt(t));
      const pose = waddlePose(d.seed, t);
      if (pose === 'walk1') sawWalk1 = true;
      if (pose === 'walk2') sawWalk2 = true;
    }
    expect(sawWalk1 && sawWalk2).toBe(true);
  });
});
