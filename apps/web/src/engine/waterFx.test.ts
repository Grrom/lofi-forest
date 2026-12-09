import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from './dayNight';
import {
  WaterGrid,
  createFishSchool,
  projectWaterReflections,
  sampleBridgeEddies,
  sampleFishRings,
  sampleFloatingLeaves,
  sampleRainWaterRipples,
  sampleWaterSparkles,
  stepFishSchool,
} from './waterFx';

function makeRiverGrid() {
  // 4-tile wide river at x=10..13, y=0..19, with a 2-tile tall wooden bridge at y=10..11
  const waterTiles = [];
  const pierTiles = [];
  for (let y = 0; y < 20; y++) {
    for (let x = 10; x <= 13; x++) {
      if (y === 10 || y === 11) {
        pierTiles.push({ x, y });
      } else {
        waterTiles.push({ x: x * 32 + 16, y: y * 32 + 16, seed: y * 30 + x });
      }
    }
  }
  return new WaterGrid(waterTiles, pierTiles, 30, 20, 32);
}

describe('waterFx (reflections, bridge eddies, sparkles, floating leaves, rain ripples & fish)', () => {
  it('tracks water tiles and detects north/south bridge seams', () => {
    const grid = makeRiverGrid();
    expect(grid.hasWater).toBe(true);
    expect(grid.hasWaterTile(10, 9)).toBe(true);
    expect(grid.hasWaterTile(10, 10)).toBe(false); // bridge pier, not water
    expect(grid.hasWaterTile(5, 5)).toBe(false);

    const southEdges = grid.bridgeEdges.filter((e) => e.side === 'south');
    const northEdges = grid.bridgeEdges.filter((e) => e.side === 'north');
    expect(southEdges).toHaveLength(4);
    expect(northEdges).toHaveLength(4);

    const eddies = sampleBridgeEddies(grid.bridgeEdges, 2500, false);
    expect(eddies.length).toBeGreaterThan(0);
    expect(eddies.every((e) => e.y > 12 * 32)).toBe(true);
  });

  it('mirrors riverside entities upside-down, skips inland ones, and brightens lit lanterns at night', () => {
    const grid = makeRiverGrid();
    const view = { x: 0, y: 0, w: 960, h: 640 };
    const reflectors = [
      { source: 'lamp', footX: 10 * 32, footY: 9 * 32, anchorX: 0.5, anchorY: 1, kind: 'lantern' as const },
      { source: 'inland_tree', footX: 2 * 32, footY: 8 * 32, anchorX: 0.5, anchorY: 1, kind: 'tree' as const },
      { source: 'jumper', footX: 11 * 32 + 16, footY: 11 * 32 + 16, anchorX: 0.5, anchorY: 1, liftPx: 12, kind: 'character' as const },
    ];

    const nightRefs = projectWaterReflections(reflectors, grid, evaluateDayNight('night'), 0, false, view);
    expect(nightRefs.map((r) => r.source)).toEqual(['lamp', 'jumper']);
    expect(nightRefs[0]!.scaleY).toBeLessThan(0);
    expect(nightRefs[0]!.tint).toBe(0xffe4b5); // warm golden reflection for lit street lamp
    expect(nightRefs[1]!.y).toBeGreaterThan(11 * 32 + 16); // jumping lifts reflection downward

    expect(projectWaterReflections(reflectors, grid, evaluateDayNight('night'), 0, true, view)).toEqual([]);
  });

  it('emits sunlit water sparkles that dim under cloud shadows and hide at night', () => {
    const grid = makeRiverGrid();
    const view = { x: 0, y: 0, w: 960, h: 640 };
    const day = evaluateDayNight('day');
    const night = evaluateDayNight('night');

    // Collect across a couple timestamps to ensure twinkle peak is captured
    const clearSparkles = [500, 1200, 2100].flatMap((t) =>
      sampleWaterSparkles(grid.waterTiles, day, 0, [], view, t, false)
    );
    expect(clearSparkles.length).toBeGreaterThan(0);

    // A giant cloud directly over the river should lower average sparkle alpha
    const bigCloud = [{ x: 11.5 * 32, y: 10 * 32, width: 600, height: 800, alpha: 0.14 }];
    const shadedSparkles = [500, 1200, 2100].flatMap((t) =>
      sampleWaterSparkles(grid.waterTiles, day, 0, bigCloud, view, t, false)
    );
    const avgClear = clearSparkles.reduce((s, a) => s + a.alpha, 0) / clearSparkles.length;
    const avgShaded = shadedSparkles.length > 0
      ? shadedSparkles.reduce((s, a) => s + a.alpha, 0) / shadedSparkles.length
      : 0;
    expect(avgShaded).toBeLessThan(avgClear);

    expect(sampleWaterSparkles(grid.waterTiles, night, 0, [], view, 1200, false)).toEqual([]);
  });

  it('floats leaves strictly inside water tiles and drifts them downstream over time', () => {
    const grid = makeRiverGrid();
    const view = { x: 0, y: 0, w: 960, h: 640 };
    const leavesA = sampleFloatingLeaves(grid, view, 1000, false);
    const leavesB = sampleFloatingLeaves(grid, view, 3500, false);

    expect(leavesA.length).toBeGreaterThan(0);
    expect(leavesA).not.toEqual(leavesB);
    for (const lf of leavesA) {
      expect(grid.isWaterWorld(lf.x, lf.y)).toBe(true);
    }
    expect(sampleFloatingLeaves(grid, view, 1000, true)).toEqual([]);
  });

  it('pops expanding oval raindrop ripples on water only when raining', () => {
    const grid = makeRiverGrid();
    const view = { x: 0, y: 0, w: 960, h: 640 };
    expect(sampleRainWaterRipples(grid.waterTiles, 0, view, 2000, false)).toEqual([]);
    const ripples = sampleRainWaterRipples(grid.waterTiles, 1, view, 2000, false);
    expect(ripples.length).toBeGreaterThan(0);
    expect(ripples.every((r) => r.rx > r.ry && r.alpha > 0)).toBe(true);
  });

  it('keeps gliding fish inside water, darts away from jumping players, and emits surface rings', () => {
    const grid = makeRiverGrid();
    const school = createFishSchool(grid, 1000);
    expect(school.fish.length).toBeGreaterThanOrEqual(2);

    // Step calmly and confirm every fish stays strictly in water
    for (let t = 1100; t <= 4000; t += 100) {
      stepFishSchool(school, grid, [], t, false);
      for (const f of school.fish) {
        expect(grid.isWaterWorld(f.x, f.y)).toBe(true);
      }
    }

    // Trigger a jump right next to fish[0] -> fish should dart and emit a splash ring
    const target = school.fish[0]!;
    stepFishSchool(
      school,
      grid,
      [{ x: target.x + 12, y: target.y, speed: 0, action: 'jump' }],
      4100,
      false
    );
    expect(target.state).toBe('dart');
    expect(school.rings.length).toBeGreaterThan(0);

    const renderedRings = sampleFishRings(school, 4400);
    expect(renderedRings.length).toBeGreaterThan(0);
    expect(renderedRings[0]!.rx).toBeGreaterThan(1.5);
  });
});
