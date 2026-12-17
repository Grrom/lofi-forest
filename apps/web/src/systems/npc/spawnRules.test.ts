import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from '../../engine/dayNight';
import { generateStarterMap } from '../../engine/starterMapData';
import { parseTiledMap } from '../../engine/tiled';
import { NpcManager } from './NpcManager';
import { createRng, createSpawnRules, isOffscreen, pickHabitat, PopulationPlanner } from './spawnRules';
import type { NpcWorldContext } from './types';

const map = parseTiledMap(generateStarterMap());
const rule = (kind: 'frog' | 'snail' | 'owl') => createSpawnRules(map).find((r) => r.kind === kind)!;

const ctx = (nowMs: number, over: Partial<NpcWorldContext> = {}): NpcWorldContext => ({
  nowMs,
  dtSec: 0.1,
  dayNight: evaluateDayNight('day', nowMs),
  isRaining: false,
  soak: 0,
  isInterior: false,
  players: [],
  ...over,
});
const wet = (nowMs: number, over: Partial<NpcWorldContext> = {}) => ctx(nowMs, { isRaining: true, soak: 0.9, ...over });
const FAR = { x: 99_999, y: 99_999, speed: 0, action: 'idle' as const };

describe('spawn conditions', () => {
  it('only lets frogs and snails out in the wet, and the owl out at night', () => {
    expect(rule('frog').allowed(ctx(0))).toBe(false);
    expect(rule('frog').allowed(wet(0))).toBe(true);
    expect(rule('snail').allowed(ctx(0))).toBe(false);
    expect(rule('snail').allowed(wet(0))).toBe(true);
    expect(rule('owl').allowed(ctx(0))).toBe(false);
    expect(rule('owl').allowed(ctx(0, { dayNight: evaluateDayNight('night', 0) }))).toBe(true);
    expect(rule('owl').allowed(ctx(0, { dayNight: evaluateDayNight('night', 0), isInterior: true }))).toBe(false);
  });

  it('wants more frogs the wetter it gets', () => {
    const drizzle = rule('frog').target(ctx(0, { soak: 0.2 }), 0);
    expect(rule('frog').target(wet(0), 0)).toBeGreaterThan(drizzle);
  });
});

describe('PopulationPlanner', () => {
  const live = (n: number, x = 0, y = 0) => Array.from({ length: n }, () => ({ x, y, visible: true }));

  it('fills the whole population on the first tick, then adds one per interval', () => {
    const p = new PopulationPlanner(rule('frog'));
    const target = rule('frog').target(wet(0), 0);
    expect(p.plan(wet(0), []).spawn).toBe(target);
    expect(p.plan(wet(1000), live(1)).spawn).toBe(0);
    expect(p.plan(wet(4000), live(1)).spawn).toBe(1);
    expect(p.plan(wet(9000), live(target)).spawn).toBe(0);
  });

  it('spawns nothing while the conditions do not hold', () => {
    const p = new PopulationPlanner(rule('snail'));
    expect(p.plan(ctx(0), [])).toEqual({ spawn: 0, despawn: [] });
  });

  it('removes frogs only after a grace period, and only those nobody can see', () => {
    const p = new PopulationPlanner(rule('frog'));
    const members = [
      { x: 0, y: 0, visible: true },
      { x: 5000, y: 0, visible: true },
    ];
    const player = { x: 0, y: 0, speed: 0, action: 'idle' as const };
    p.plan(wet(0, { players: [player] }), members);
    expect(p.plan(ctx(1000, { players: [player] }), members).despawn).toEqual([]);
    expect(p.plan(ctx(25_000, { players: [player] }), members).despawn).toEqual([1]);
  });

  it('forgets the lapse when the weather comes back', () => {
    const p = new PopulationPlanner(rule('frog'));
    const members = live(1, 5000, 0);
    p.plan(ctx(0), members);
    p.plan(wet(15_000), members);
    expect(p.plan(ctx(30_000), members).despawn).toEqual([]);
  });

  it('thins a surplus once the conditions no longer call for it, but only unseen members', () => {
    const p = new PopulationPlanner(createSpawnRules(map).find((r) => r.kind === 'duck')!);
    const player = { x: 0, y: 0, speed: 0, action: 'idle' as const };
    const members = [
      { x: 0, y: 0, visible: true },
      { x: 9000, y: 0, visible: true },
      { x: 9000, y: 9000, visible: true },
    ];
    // 3 ducks, a rain wants ceil(4/2) = 2: one too many
    p.plan(wet(0, { players: [player] }), members, 4);
    expect(p.plan(wet(1000, { players: [player] }), members, 4).despawn).toEqual([]);
    expect(p.plan(wet(40_000, { players: [player] }), members, 4).despawn).toEqual([1]);
  });

  it('removes the owl as soon as it has faded out after the night', () => {
    const p = new PopulationPlanner(rule('owl'));
    const day = ctx(0);
    expect(p.plan(day, [{ x: 0, y: 0, visible: true }]).despawn).toEqual([]);
    expect(p.plan(day, [{ x: 0, y: 0, visible: false }]).despawn).toEqual([0]);
  });
});

describe('pickHabitat', () => {
  const pool = [0, 1, 2, 3, 4, 5].map((i) => ({ homeX: i * 100, homeY: 0 }));

  it('is random but repeatable for a given seed, and varies across seeds', () => {
    const pick = (seed: number) =>
      pickHabitat(pool, [], { players: [], spacingPx: 10, offscreen: false, rng: createRng(seed) });
    expect(pick(1)).toBe(pick(1));
    expect(new Set(Array.from({ length: 30 }, (_, s) => pick(s)!.homeX)).size).toBeGreaterThan(2);
  });

  it('keeps its distance from the live ones', () => {
    const picked = pickHabitat(pool, [{ homeX: 0, homeY: 0 }, { homeX: 100, homeY: 0 }], {
      players: [],
      spacingPx: 150,
      offscreen: false,
      rng: createRng(3),
    });
    expect(picked!.homeX).toBeGreaterThanOrEqual(300);
  });

  it('stays out of the players view when asked, and returns null when nowhere fits', () => {
    const player = { x: 0, y: 0, speed: 0, action: 'idle' as const };
    for (let s = 0; s < 20; s++) {
      const picked = pickHabitat(pool, [], { players: [player], spacingPx: 0, offscreen: true, rng: createRng(s) });
      expect(isOffscreen(picked!.homeX, picked!.homeY, [player])).toBe(true);
    }
    const none = pickHabitat(pool.slice(0, 2), [], { players: [player], spacingPx: 0, offscreen: true, rng: createRng(1) });
    expect(none).toBeNull();
  });
});

describe('NpcManager spawning by condition', () => {
  const tick = (mgr: NpcManager, nowMs: number, over: Partial<NpcWorldContext>) =>
    mgr.update({ nowMs, dayNight: evaluateDayNight('day', nowMs), isRaining: false, soak: 0, isInterior: false, players: [FAR], ...over });

  it('starts with no frogs, snails or owl, and brings them in only when conditions allow', () => {
    const layer = new Container();
    const mgr = new NpcManager(layer, map, { nowMs: 0, seed: 7 });
    expect([mgr.frogs.length, mgr.snails.length, mgr.owls.length]).toEqual([0, 0, 0]);

    for (let t = 0; t < 5000; t += 100) tick(mgr, t, {});
    expect([mgr.frogs.length, mgr.snails.length, mgr.owls.length]).toEqual([0, 0, 0]);

    for (let t = 5000; t < 40_000; t += 100) tick(mgr, t, { isRaining: true, soak: 0.9 });
    expect(mgr.frogs.length).toBeGreaterThan(0);
    expect(mgr.snails.length).toBeGreaterThan(0);
    expect(mgr.owls.length).toBe(0);
    expect(layer.children.length).toBeGreaterThanOrEqual(mgr.frogs.length + mgr.snails.length);

    // it dries out: after the grace period they leave, and their sprites are gone from the layer
    const leaving = [...mgr.frogs.map((f) => f.container), ...mgr.snails.map((s) => s.sprite)];
    for (let t = 40_000; t < 80_000; t += 100) tick(mgr, t, {});
    expect([mgr.frogs.length, mgr.snails.length]).toEqual([0, 0]);
    expect(leaving.length).toBeGreaterThan(0);
    expect(leaving.every((o) => o.destroyed)).toBe(true);
    mgr.destroy();
  });

  it('puts the owl out at night and takes it away again by day', () => {
    const mgr = new NpcManager(new Container(), map, { nowMs: 0, seed: 7 });
    for (let t = 0; t < 8000; t += 100) tick(mgr, t, { dayNight: evaluateDayNight('night', t) });
    expect(mgr.owls.length).toBe(1);
    for (let t = 8000; t < 20_000; t += 100) tick(mgr, t, {});
    expect(mgr.owls.length).toBe(0);
    mgr.destroy();
  });

  it('puts the same critters in different places on different seeds', () => {
    const homes = (seed: number) => {
      const mgr = new NpcManager(new Container(), map, { nowMs: 0, seed });
      tick(mgr, 0, { isRaining: true, soak: 0.9 });
      const result = mgr.frogs.map((f) => `${Math.round(f.state.homeX)},${Math.round(f.state.homeY)}`).join('|');
      mgr.destroy();
      return result;
    };
    expect(homes(1)).toBe(homes(1));
    expect(homes(1)).not.toBe(homes(2));
  });

  it('never spawns indoors', () => {
    const mgr = new NpcManager(new Container(), map, { nowMs: 0, isInterior: true, seed: 1 });
    for (let t = 0; t < 10_000; t += 100) tick(mgr, t, { isInterior: true, isRaining: true, soak: 1, dayNight: evaluateDayNight('night', t) });
    expect([mgr.frogs.length, mgr.snails.length, mgr.owls.length]).toEqual([0, 0, 0]);
  });
});

describe('spawn conditions for the rest of the cast', () => {
  const night = (t: number) => ({ dayNight: evaluateDayNight('night', t) });
  const tick = (mgr: NpcManager, nowMs: number, over: Partial<NpcWorldContext>) =>
    mgr.update({ nowMs, dayNight: evaluateDayNight('day', nowMs), isRaining: false, soak: 0, isInterior: false, players: [FAR], ...over });
  const run = (mgr: NpcManager, from: number, to: number, over: (t: number) => Partial<NpcWorldContext>) => {
    for (let t = from; t < to; t += 200) tick(mgr, t, over(t));
  };
  const get = (k: string) => createSpawnRules(map).find((r) => r.kind === k)!;

  it('has the conditions for each kind', () => {
    const dark = ctx(0, { dayNight: evaluateDayNight('night', 0) });
    expect(get('firefly').allowed(ctx(0))).toBe(false);
    expect(get('firefly').allowed(dark)).toBe(true);
    expect(get('firefly').allowed({ ...dark, isRaining: true })).toBe(false);
    expect(get('butterfly').allowed(ctx(0))).toBe(true);
    expect(get('butterfly').allowed(wet(0))).toBe(false);
    expect(get('butterfly').allowed(dark)).toBe(false);
    expect(get('bird').allowed(ctx(0))).toBe(true);
    expect(get('bird').allowed(dark)).toBe(false);
    expect(get('fish').target(dark, 8)).toBe(4);
    expect(get('fish').target(ctx(0), 8)).toBe(8);
    expect(get('duck').target(wet(0), 5)).toBe(3);
    expect(get('duck').target(ctx(0), 5)).toBe(5);
  });

  it('starts empty, then fills by day with butterflies, fish, ducks and birds but no fireflies', () => {
    const mgr = new NpcManager(new Container(), map, { nowMs: 0, seed: 3 });
    expect(mgr.butterflies.length + mgr.fishes.length + mgr.ducks.length + mgr.birds.length + mgr.fireflies.length).toBe(0);
    run(mgr, 0, 60_000, () => ({}));
    expect(mgr.butterflies.length).toBeGreaterThan(0);
    expect(mgr.fishes.length).toBeGreaterThan(0);
    expect(mgr.ducks.length).toBeGreaterThan(0);
    expect(mgr.birds.length).toBeGreaterThan(0);
    expect(mgr.fireflies.length).toBe(0);
    mgr.destroy();
  });

  it('swaps the day crowd for the night one: fireflies in, butterflies and birds out', () => {
    const mgr = new NpcManager(new Container(), map, { nowMs: 0, seed: 3 });
    run(mgr, 0, 30_000, () => ({}));
    expect(mgr.butterflies.length).toBeGreaterThan(0);
    expect(mgr.birds.length).toBeGreaterThan(0);
    const dayFish = mgr.fishes.length;
    run(mgr, 30_000, 120_000, night);
    expect(mgr.fireflies.length).toBeGreaterThan(0);
    expect(mgr.butterflies.length).toBe(0);
    expect(mgr.birds.length).toBe(0);
    expect(mgr.fishes.length).toBeLessThan(dayFish);
    expect(mgr.fishes.length).toBeGreaterThan(0);
    mgr.destroy();
  });

  it('keeps flock birds together and removes a flock as a whole', () => {
    const mgr = new NpcManager(new Container(), map, { nowMs: 0, seed: 9 });
    run(mgr, 0, 40_000, () => ({}));
    expect(mgr.birds.length).toBeGreaterThan(0);
    const sprites = mgr.birds.map((b) => b.sprite);
    run(mgr, 40_000, 120_000, night);
    expect(mgr.birds).toEqual([]);
    expect(sprites.every((s) => s.destroyed)).toBe(true);
    mgr.destroy();
  });

  it('puts different critters in different places on different seeds', () => {
    const homes = (seed: number) => {
      const mgr = new NpcManager(new Container(), map, { nowMs: 0, seed });
      tick(mgr, 0, {});
      const result = [...mgr.fishes, ...mgr.ducks, ...mgr.butterflies].map((e) => `${Math.round(e.state.homeX)},${Math.round(e.state.homeY)}`).join('|');
      mgr.destroy();
      return result;
    };
    expect(homes(1)).toBe(homes(1));
    expect(homes(1)).not.toBe(homes(2));
  });
});

describe('critters placed by hand and scripted scenes', () => {
  const tick = (mgr: NpcManager, nowMs: number) =>
    mgr.update({ nowMs, dayNight: evaluateDayNight('day', nowMs), isRaining: false, soak: 0, isInterior: false, players: [FAR] });

  it('leaves a critter added with spawnAt alone, even when the rules would send it away', () => {
    const mgr = new NpcManager(new Container(), map, { nowMs: 0, seed: 1 });
    tick(mgr, 0);
    const spot = mgr.butterflies[0]!.state;
    // a firefly in broad daylight is not wanted by the rules; the one placed by hand stays
    expect(mgr.spawnAt('firefly', spot.homeX, spot.homeY, 10_000)).toBe(true);
    for (let t = 200; t < 100_000; t += 500) tick(mgr, t);
    expect(mgr.fireflies.length).toBe(1);
    mgr.destroy();
  });

  it('stops a kind coming and going while a scene turns it off, and resumes when it is turned back on', () => {
    const mgr = new NpcManager(new Container(), map, { nowMs: 0, seed: 1 });
    mgr.setAmbient('butterfly', false);
    for (let t = 0; t < 30_000; t += 500) tick(mgr, t);
    expect(mgr.butterflies.length).toBe(0);
    mgr.setAmbient('butterfly', true);
    for (let t = 30_000; t < 60_000; t += 500) tick(mgr, t);
    expect(mgr.butterflies.length).toBeGreaterThan(0);
    mgr.destroy();
  });
});
