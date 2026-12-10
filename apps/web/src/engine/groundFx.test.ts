import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from './dayNight';
import {
  classifyGroundSurface,
  collectMeadowSeedAnchors,
  GroundFootstepSystem,
  sampleGroundDrift,
  wetGroundKind,
  type GroundMapData,
} from './groundFx';
import { GID } from './starterMapData';

function makeMap(w = 12, h = 12): GroundMapData {
  const n = w * h;
  const ground = new Array<number>(n).fill(GID.GRASS_0);
  const decor = new Array<number>(n).fill(0);
  const entities = new Array<number>(n).fill(0);
  const canopy = new Array<number>(n).fill(0);
  // Tile (2,2) dirt, (3,2) sand, (4,2) pier, (5,2) grass_1, (6,2) stepping stone
  ground[2 * w + 2] = GID.DIRT_PATH;
  ground[2 * w + 3] = GID.SAND_PATH;
  ground[2 * w + 4] = GID.PIER_PLANKS;
  ground[2 * w + 5] = GID.GRASS_1;
  decor[2 * w + 6] = GID.STEPPING_STONE;
  return { width: w, height: h, tileWidth: 32, tileHeight: 32, ground, decor, entities, canopy };
}

describe('groundFx', () => {
  it('classifies ground surfaces accurately across terrain & decor tiles', () => {
    const map = makeMap();
    expect(classifyGroundSurface(map, 16, 16)).toBe('grass');
    expect(classifyGroundSurface(map, 2 * 32 + 16, 2 * 32 + 16)).toBe('dirt');
    expect(classifyGroundSurface(map, 3 * 32 + 16, 2 * 32 + 16)).toBe('sand');
    expect(classifyGroundSurface(map, 4 * 32 + 16, 2 * 32 + 16)).toBe('wood');
    expect(classifyGroundSurface(map, 5 * 32 + 16, 2 * 32 + 16)).toBe('grass_flowers');
    expect(classifyGroundSurface(map, 6 * 32 + 16, 2 * 32 + 16)).toBe('stone');
    expect(classifyGroundSurface(map, -5, 16)).toBe('none');
  });

  it('emits fading footprints and dust puffs when walking/running on dirt & sand', () => {
    const map = makeMap();
    const sys = new GroundFootstepSystem();
    const y = 2 * 32 + 16;

    // Seed tracker on dirt tile (2,2)
    sys.update([{ id: 'p1', x: 66, y, speed: 50, action: 'walk' }], map, 1000);
    // Walk 18px across dirt -> triggers step
    const res = sys.update([{ id: 'p1', x: 84, y, speed: 50, action: 'walk' }], map, 1250);
    expect(res.footprints.length).toBe(1);
    expect(res.particles.length).toBeGreaterThanOrEqual(1);

    // After 4 seconds without moving, footprints and particles fade out cleanly
    const faded = sys.update([{ id: 'p1', x: 84, y, speed: 0, action: 'idle' }], map, 5500);
    expect(faded.footprints.length).toBe(0);
    expect(faded.particles.length).toBe(0);
  });

  it('emits surface-matched bursts on jump landing across dirt and meadow flowers', () => {
    const map = makeMap();
    const sys = new GroundFootstepSystem();
    const y = 2 * 32 + 16;

    // Airborne over flower meadow tile (5,2)
    sys.update([{ id: 'p1', x: 5 * 32 + 16, y, speed: 60, action: 'jump' }], map, 1000);
    // Lands on flower meadow
    const landed = sys.update([{ id: 'p1', x: 5 * 32 + 16, y, speed: 0, action: 'idle' }], map, 1300);
    expect(landed.particles.length).toBeGreaterThanOrEqual(4);
    expect(landed.footprints.length).toBe(0);

    // Airborne over sand tile (3,2) -> landing leaves pair of footprints + dust burst
    sys.update([{ id: 'p2', x: 3 * 32 + 16, y, speed: 0, action: 'jump' }], map, 1000);
    const sandLand = sys.update([{ id: 'p2', x: 3 * 32 + 16, y, speed: 0, action: 'idle' }], map, 1350);
    expect(sandLand.footprints.length).toBe(2);
    expect(sandLand.particles.length).toBeGreaterThanOrEqual(5);
  });

  it('produces falling canopy leaves that settle on the ground and daytime dandelion seeds', () => {
    const map = makeMap(24, 24);
    const anchors = collectMeadowSeedAnchors(map);
    expect(anchors.length).toBeGreaterThan(0);

    const canopies = Array.from({ length: 16 }, (_, i) => ({
      x: 80 + (i % 4) * 90,
      y: 80 + Math.floor(i / 4) * 90,
      crownRx: 26,
      crownRy: 22,
      seed: i + 1,
    }));
    const view = { x: 0, y: 0, w: 640, h: 360 };
    const day = evaluateDayNight('day');
    const night = evaluateDayNight('night');

    let sawFalling = false;
    let sawSettled = false;
    let sawSeedsDay = false;
    for (let t = 0; t < 15000; t += 450) {
      const sample = sampleGroundDrift(canopies, anchors, day, false, false, view, t);
      if (sample.leaves.some((l) => !l.settled)) sawFalling = true;
      if (sample.leaves.some((l) => l.settled)) sawSettled = true;
      if (sample.seeds.length > 0) sawSeedsDay = true;
    }
    expect(sawFalling).toBe(true);
    expect(sawSettled).toBe(true);
    expect(sawSeedsDay).toBe(true);

    // Dandelion seeds hide at night & everything hides indoors
    const nightSample = sampleGroundDrift(canopies, anchors, night, false, false, view, 4000);
    expect(nightSample.seeds.length).toBe(0);

    const indoorSample = sampleGroundDrift(canopies, anchors, day, false, true, view, 4000);
    expect(indoorSample.leaves.length).toBe(0);
    expect(indoorSample.seeds.length).toBe(0);
  });

  it('carries falling leaves further downwind during occasional wind gusts than with zero gusts', () => {
    const map = makeMap(24, 24);
    const anchors = collectMeadowSeedAnchors(map);
    const canopies = [{ x: 160, y: 140, crownRx: 26, crownRy: 22, seed: 3 }];
    const view = { x: 0, y: 0, w: 640, h: 360 };
    const day = evaluateDayNight('day');

    let maxDownwindDelta = 0;
    for (let t = 0; t < 240000; t += 400) {
      const still = sampleGroundDrift(canopies, anchors, day, false, false, view, t, false, { ambientBase: 0, gustScale: 0 });
      const gusty = sampleGroundDrift(canopies, anchors, day, false, false, view, t, false, { ambientBase: 0.04, gustScale: 1.0 });
      if (still.leaves[0]?.settled && gusty.leaves[0]?.settled) {
        maxDownwindDelta = Math.max(maxDownwindDelta, gusty.leaves[0].x - still.leaves[0].x);
      }
    }
    expect(maxDownwindDelta).toBeGreaterThan(10);
  });

  it('emits landing dust bursts on every hop during continuous back-to-back jumps', () => {
    const map = makeMap();
    const sys = new GroundFootstepSystem();
    const x = 2 * 32 + 16; // dirt
    const y = 2 * 32 + 16;

    // Hop 1 launches (jumpEndsAtMs = 1520)
    sys.update([{ id: 'p1', x, y, speed: 60, action: 'jump', jumpEndsAtMs: 1520 }], map, 1000);
    // Mid-air during hop 1 -> no landing burst yet
    const mid = sys.update([{ id: 'p1', x: x + 4, y, speed: 60, action: 'jump', jumpEndsAtMs: 1520 }], map, 1250);
    expect(mid.particles.length).toBe(0);

    // Hop 2 launches immediately on landing (action stays 'jump', jumpEndsAtMs bumps to 2040)
    const hop2 = sys.update([{ id: 'p1', x: x + 10, y, speed: 60, action: 'jump', jumpEndsAtMs: 2040 }], map, 1520);
    expect(hop2.particles.length).toBeGreaterThanOrEqual(5);
    expect(hop2.footprints.length).toBe(2);

    // Hop 3 launches immediately on landing (jumpEndsAtMs bumps to 2560)
    const hop3 = sys.update([{ id: 'p1', x: x + 16, y, speed: 60, action: 'jump', jumpEndsAtMs: 2560 }], map, 2040);
    expect(hop3.particles.length).toBeGreaterThanOrEqual(5);
    expect(hop3.footprints.length).toBe(4);
  });
});

describe('wetGroundKind', () => {
  it('soaks the tile itself, so a stepping stone on a path darkens like the path around it', () => {
    let map = makeMap();
    // a stone lying on the dirt tile (2,2) and on a grass tile (6,2)
    const decor = [...map.decor];
    decor[2 * map.width + 2] = GID.STEPPING_STONE;
    map = { ...map, decor };
    expect(classifyGroundSurface(map, 2 * 32 + 16, 2 * 32 + 16)).toBe('stone');
    expect(wetGroundKind(map, 2, 2)).toBe('dirt');
    expect(wetGroundKind(map, 6, 2)).toBe('grass');
    expect(wetGroundKind(map, 3, 2)).toBe('dirt'); // sand path
    expect(wetGroundKind(map, 5, 2)).toBe('grass'); // grass with flowers
    expect(wetGroundKind(map, 4, 2)).toBeNull(); // pier planks stay dry-looking
    expect(wetGroundKind(map, -1, 0)).toBeNull();
  });
});

