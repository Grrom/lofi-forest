import { describe, it, expect } from 'vitest';
import type { CanopyAnchor } from './ambientFx';
import { GID } from './starterMapData';
import type { GroundMapData } from './groundFx';
import {
  collectPuddleSites,
  puddleRipples,
  sampleCanopyDrips,
  visiblePuddles,
  wadeSplashes,
} from './puddles';
import { puddleCoverage } from './wetness';

/** A 24x16 meadow with a dirt path along rows 7-8 and a tree trunk on one tile. */
function makeMap(): GroundMapData {
  const width = 24, height = 16, n = width * height;
  const ground = new Array<number>(n).fill(GID.GRASS_0);
  for (let x = 0; x < width; x++) for (const y of [7, 8]) ground[y * width + x] = GID.DIRT_PATH;
  const entities = new Array<number>(n).fill(0);
  entities[7 * width + 3] = GID.TREE_TRUNK; // a prop on the path: no puddle here
  return { width, height, tileWidth: 32, tileHeight: 32, ground, decor: new Array<number>(n).fill(0), entities, canopy: new Array<number>(n).fill(0) };
}

describe('puddle sites', () => {
  it('are on the paths and the grass beside them, never under props, and the same every time', () => {
    const map = makeMap();
    const sites = collectPuddleSites(map);
    expect(sites.length).toBeGreaterThan(3);
    expect(collectPuddleSites(map)).toEqual(sites);
    for (const s of sites) {
      const ty = Math.floor(s.y / 32), tx = Math.floor(s.x / 32);
      // paths are rows 7-8; the only grass allowed is the rows touching them
      expect(ty).toBeGreaterThanOrEqual(6);
      expect(ty).toBeLessThanOrEqual(9);
      expect(!(tx === 3 && ty === 7)).toBe(true);
      expect(s.rx).toBeGreaterThan(s.ry);
      expect(s.threshold).toBeGreaterThanOrEqual(0);
      expect(s.threshold).toBeLessThanOrEqual(1);
    }
    // well spaced
    for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) {
      expect(Math.hypot(sites[i]!.x - sites[j]!.x, sites[i]!.y - sites[j]!.y)).toBeGreaterThanOrEqual(26);
    }
  });
});

describe('puddles filling and draining', () => {
  const view = { x: 0, y: 0, w: 24 * 32, h: 16 * 32 };
  const sites = collectPuddleSites(makeMap());

  it('none while dry, more and bigger as the ground soaks, low spots first', () => {
    expect(visiblePuddles(sites, puddleCoverage(0.1), view)).toHaveLength(0);
    const some = visiblePuddles(sites, puddleCoverage(0.4), view);
    const all = visiblePuddles(sites, puddleCoverage(1), view);
    expect(some.length).toBeGreaterThan(0);
    expect(all.length).toBeGreaterThanOrEqual(some.length);
    expect(all.length).toBe(sites.length);
    // a puddle that exists early is at least as big when soaked through
    for (const p of some) {
      const later = all.find((q) => q.site === p.site)!;
      expect(later.rx).toBeGreaterThanOrEqual(p.rx);
    }
    // soaked through, every puddle is at its full radius
    for (const p of all) expect(p.rx).toBeCloseTo(p.site.rx, 6);
  });

  it('leaves out puddles outside the view', () => {
    const tiny = { x: 0, y: 0, w: 64, h: 64 };
    expect(visiblePuddles(sites, 1, tiny).length).toBeLessThan(sites.length);
  });

  it('rain makes rings on them, more of them in harder rain, none when it is not raining', () => {
    const puddles = visiblePuddles(sites, 1, view);
    let drizzle = 0, downpour = 0;
    for (let t = 0; t < 5000; t += 100) {
      drizzle += puddleRipples(puddles, 0.3, t).length;
      downpour += puddleRipples(puddles, 1, t).length;
    }
    expect(drizzle).toBeGreaterThan(0);
    expect(downpour).toBeGreaterThan(drizzle);
    expect(puddleRipples(puddles, 0, 1234)).toHaveLength(0);
    for (const r of puddleRipples(puddles, 1, 777)) {
      expect(r.alpha).toBeGreaterThan(0);
      expect(r.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('splash round the feet of anyone moving through a puddle, and not for someone standing still or on dry ground', () => {
    const puddles = visiblePuddles(sites, 1, view);
    const p = puddles[0]!;
    const walker = { x: p.site.x, y: p.site.y, speed: 40, action: 'walk' as const };
    const splashes = wadeSplashes([walker], puddles, 1000);
    expect(splashes.some((s) => s.ring)).toBe(true);
    expect(splashes.some((s) => !s.ring)).toBe(true);
    expect(wadeSplashes([{ ...walker, speed: 0 }], puddles, 1000)).toHaveLength(0);
    expect(wadeSplashes([{ ...walker, x: -500, y: -500 }], puddles, 1000)).toHaveLength(0);
    expect(wadeSplashes([walker], [], 1000)).toHaveLength(0);
  });
});

describe('canopy drips', () => {
  const canopies: CanopyAnchor[] = Array.from({ length: 12 }, (_, i) => ({ x: 100 + i * 60, y: 80, crownRx: 40, crownRy: 30, seed: i + 1 }));
  const view = { x: 0, y: 0, w: 900, h: 400 };
  const count = (soak: number) => {
    let n = 0;
    for (let t = 0; t < 8000; t += 50) n += sampleCanopyDrips(canopies, soak, view, t).length;
    return n;
  };

  it('trees stay dry until the leaves are wet, then drip more the wetter it is', () => {
    expect(count(0)).toBe(0);
    expect(count(0.05)).toBe(0);
    expect(count(0.3)).toBeGreaterThan(0);
    expect(count(1)).toBeGreaterThan(count(0.3));
  });

  it('a drop falls from the crown to the ground, then splashes there', () => {
    const seen = new Set<string>();
    let lastDropY = -1;
    for (let t = 0; t < 8000; t += 10) {
      for (const d of sampleCanopyDrips([canopies[0]!], 1, view, t)) {
        seen.add(d.kind);
        if (d.kind === 'drop') {
          expect(d.y).toBeGreaterThanOrEqual(canopies[0]!.y);
          lastDropY = Math.max(lastDropY, d.y);
        }
      }
    }
    expect(seen.has('drop')).toBe(true);
    expect(seen.has('splash')).toBe(true);
    // lands below the crown
    expect(lastDropY).toBeGreaterThan(canopies[0]!.y + canopies[0]!.crownRy);
  });
});
