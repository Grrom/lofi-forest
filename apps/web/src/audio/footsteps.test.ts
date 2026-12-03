import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOOTSTEP_SURFACES, validateAssetDef, type AssetDef } from '@lofi/shared';
import { createBushRustleBuffer, createFootstepBuffer } from './synths';
import { createMockAudioContext } from './mockAudioContext';
import { FootstepTracker, RustleTracker, surfaceAt, WALK_STEP_MS } from './footsteps';

function load(path: string): AssetDef {
  const file = resolve(__dirname, '../../public/assets/defs', path, 'asset.json');
  const result = validateAssetDef(JSON.parse(readFileSync(file, 'utf8')));
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const assets = [
  load('terrain_tile/grass_0'),
  load('terrain_tile/dirt_path'),
  load('terrain_tile/wooden_floor'),
  load('decor/rug'),
];

describe('surfaceAt', () => {
  const map = { width: 4, height: 1, tileWidth: 32, tileHeight: 32, ground: [1, 3, 6, 6], decor: [0, 0, 0, 16] };

  it('reads each tile, with a rug covering the floor', () => {
    const surfaces = [0, 1, 2, 3].map((tx) => surfaceAt(map, tx * 32 + 16, 16, assets));
    expect(surfaces).toEqual(['grass', 'dirt', 'wood', 'rug']);
  });

  it('is silent off the map or without a catalog', () => {
    expect(surfaceAt(map, -1, 16, assets)).toBeNull();
    expect(surfaceAt(map, 16, 16, undefined)).toBeNull();
  });
});

describe('FootstepTracker', () => {
  it('steps on a wall-clock cadence only while moving', () => {
    const t = new FootstepTracker();
    t.update({ x: 0, y: 0, action: 'idle' }, 0);
    expect(t.update({ x: 5, y: 0, action: 'walk' }, 40)).toBe('step');
    expect(t.update({ x: 10, y: 0, action: 'walk' }, 80)).toBeNull();
    expect(t.update({ x: 15, y: 0, action: 'walk' }, 40 + WALK_STEP_MS)).toBe('step');
    expect(t.update({ x: 15, y: 0, action: 'walk' }, 2000)).toBeNull();
  });

  it('lands between chained jumps even though the action never changes', () => {
    const t = new FootstepTracker();
    const jumping = { x: 0, y: 0, action: 'jump' as const };
    t.update({ ...jumping, jumpEndsAtMs: 520 }, 40);
    expect(t.update({ ...jumping, jumpEndsAtMs: 520 }, 80)).toBeNull();
    expect(t.update({ ...jumping, jumpEndsAtMs: 1040 }, 520)).toBe('land');
  });

  it('is silent in the air, thuds on landing, and ignores teleports', () => {
    const t = new FootstepTracker();
    t.update({ x: 0, y: 0, action: 'idle' }, 0);
    expect(t.update({ x: 5, y: 0, action: 'jump' }, 40)).toBeNull();
    expect(t.update({ x: 5, y: 0, action: 'idle' }, 600)).toBe('land');
    expect(t.update({ x: 900, y: 0, action: 'walk' }, 2000)).toBeNull();
  });
});

describe('createFootstepBuffer', () => {
  it.each(FOOTSTEP_SURFACES)('makes an audible, in-range %s step', (surface) => {
    const ctx = createMockAudioContext() as unknown as AudioContext;
    const data = createFootstepBuffer(ctx, surface).getChannelData(0);
    expect(data.some((v) => v !== 0)).toBe(true);
    expect(data.every((v) => Math.abs(v) <= 1)).toBe(true);
  });

  it('makes a longer buffer for a landing', () => {
    const ctx = createMockAudioContext() as unknown as AudioContext;
    const step = createFootstepBuffer(ctx, 'grass').getChannelData(0);
    const land = createFootstepBuffer(ctx, 'grass', true).getChannelData(0);
    expect(land.length).toBeGreaterThan(step.length);
  });
});

describe('slow going', () => {
  it('spaces footfalls out by the pace', () => {
    const t = new FootstepTracker();
    const at = (x: number, now: number) => t.update({ x, y: 0, action: 'walk', pace: 0.5 }, now);
    at(0, 0);
    expect(at(1, 10)).toBe('step');
    expect(at(2, 10 + WALK_STEP_MS)).toBeNull();
    expect(at(3, 10 + WALK_STEP_MS * 2)).toBe('step');
  });

  it('rustles on entering and with each step inside, not while standing or jumping', () => {
    const r = new RustleTracker();
    expect(r.update(1, false, 'walk', 'step')).toBe(false);
    expect(r.update(2, true, 'walk', null)).toBe(true);
    expect(r.update(2, true, 'idle', null)).toBe(false);
    expect(r.update(2, true, 'walk', 'step')).toBe(true);
    expect(r.update(2, true, 'jump', null)).toBe(false);
    expect(r.update(2, true, 'walk', 'land')).toBe(true);
  });

  it('makes an audible rustle that starts and ends quietly', () => {
    const data = createBushRustleBuffer(createMockAudioContext() as unknown as AudioContext).getChannelData(0);
    expect(data.some((v) => Math.abs(v) > 0.02)).toBe(true);
    expect(Math.abs(data[0]!)).toBeLessThan(0.01);
    expect(Math.abs(data[data.length - 1]!)).toBeLessThan(0.01);
  });
});
