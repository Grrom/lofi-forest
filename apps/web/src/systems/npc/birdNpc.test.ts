import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateDayNight, type TimeOfDayPhase } from '../../engine/dayNight';
import { parseTiledMap } from '../../engine/tiled';
import { renderBirdPixels } from '../../entities/BirdNpc';
import { renderDuckPixels } from '../../entities/DuckNpc';
import { renderOwlPixels } from '../../entities/OwlNpc';
import { createBirdCallBuffer } from '../../audio/synths';
import { BirdCallClock } from './birdCalls';
import { birdIsOverhead, spawnBirdsForMap, stepBirds, TRUST_NEAR_MS, TRUST_TOUCH_MS, type BirdNpcState } from './birdNpc';
import { collectPerches } from './birdPerches';
import { spawnDucksForMap, stepDuckNpc } from './duckNpc';
import { spawnOwlsForMap, stepOwlNpc } from './owlNpc';
import { StillnessTracker } from './stillness';
import type { NpcPlayerSample, NpcWorldContext } from './types';

const map = parseTiledMap(
  JSON.parse(readFileSync(resolve(__dirname, '../../../public/assets/maps/forest_cottage.tmj'), 'utf-8'))
);
const ctxAt = (nowMs: number, over: Partial<NpcWorldContext> = {}, phase: TimeOfDayPhase = 'day'): NpcWorldContext => ({
  nowMs,
  dtSec: 0.05,
  dayNight: evaluateDayNight(phase, nowMs),
  isRaining: false,
  soak: 0,
  isInterior: false,
  players: [],
  ...over,
});

/** Step for `ms`, returning the time reached. */
function run(birds: BirdNpcState[], from: number, ms: number, over: Partial<NpcWorldContext> = {}, phase: TimeOfDayPhase = 'day') {
  let t = from;
  for (; t < from + ms; t += 50) stepBirds(birds, ctxAt(t, over, phase));
  return t;
}

const flock = () => {
  const birds = spawnBirdsForMap(map, { nowMs: 0 });
  return birds.filter((b) => b.flock === birds[0]!.flock);
};

const playerBy = (b: BirdNpcState, over: Partial<NpcPlayerSample> = {}): NpcPlayerSample => ({
  x: b.x + 30,
  y: b.y,
  speed: 0,
  action: 'idle',
  ...over,
});

describe('perches', () => {
  it('are found in tree crowns, on the cabin roof, on boulders and on seats', () => {
    const kinds = new Set(collectPerches(map).map((p) => p.kind));
    expect([...kinds].sort()).toEqual(['boulder', 'roof', 'seat', 'tree']);
  });
});

describe('stillness', () => {
  it('counts how long someone has stayed put and starts over when they move', () => {
    const tracker = new StillnessTracker();
    const still: NpcPlayerSample = { x: 10, y: 10, speed: 0, action: 'sit' };
    expect(tracker.update([still], 0)[0]!.stillMs).toBe(0);
    expect(tracker.update([still], 5000)[0]!.stillMs).toBe(5000);
    expect(tracker.update([{ ...still, speed: 40, action: 'walk' }], 6000)[0]!.stillMs).toBe(0);
    expect(tracker.update([still], 7000)[0]!.stillMs).toBe(0);
  });
});

describe('sparrows and robins', () => {
  it('spawn both species deterministically, with sparrows in flocks, and none indoors', () => {
    const a = spawnBirdsForMap(map, { nowMs: 0 });
    expect(a.map((b) => [b.x, b.y])).toEqual(spawnBirdsForMap(map, { nowMs: 0 }).map((b) => [b.x, b.y]));
    expect(new Set(a.map((b) => b.species))).toEqual(new Set(['sparrow', 'robin']));
    expect(flock().length).toBeGreaterThanOrEqual(2);
    expect(spawnBirdsForMap(map, { isInterior: true })).toEqual([]);
  });

  it('forage by hopping and pecking', () => {
    const birds = flock();
    const start = birds.map((b) => [b.x, b.y]);
    const poses = new Set<string>();
    for (let t = 0; t < 20_000; t += 50) {
      stepBirds(birds, ctxAt(t));
      for (const b of birds) poses.add(b.pose);
    }
    expect(poses.has('peck')).toBe(true);
    expect(birds.some((b, i) => b.x !== start[i]![0] || b.y !== start[i]![1])).toBe(true);
  });

  it('take off for the trees a split second apart when someone runs at them', () => {
    const birds = flock();
    const runner = playerBy(birds[0]!, { speed: 95, action: 'run' });
    stepBirds(birds, ctxAt(0, { players: [runner] }));
    expect(birds[0]!.mode).toBe('flying');
    expect(birds[1]!.mode).not.toBe('flying');
    run(birds, 50, 600, { players: [runner] });
    expect(birds.every((b) => b.mode !== 'foraging')).toBe(true);
    run(birds, 650, 3000);
    expect(birds.some((b) => b.mode === 'perched' && b.perch?.kind === 'tree' && birdIsOverhead(b))).toBe(true);
  });

  it('hop away from someone walking up', () => {
    const [bird] = flock();
    const walker = playerBy(bird!, { x: bird!.x + 14, speed: 40, action: 'walk' });
    const before = Math.hypot(bird!.x - walker.x, bird!.y - walker.y);
    run([bird!], 0, 300, { players: [walker] });
    const moved = bird!.mode === 'flying' || Math.hypot(bird!.x - walker.x, bird!.y - walker.y) > before;
    expect(moved).toBe(true);
  });

  it('does not restart its escape hop every tick while a walker keeps pace close by (would otherwise shake in place)', () => {
    const [bird] = flock();
    let restarted = 0;
    let lastHopStartMs = bird!.hopStartMs;
    let t = 0;
    for (; t < 2000; t += 50) {
      // a player following right on the bird's tail: close enough to stay inside WALK_SHY_PX every tick
      const walker = playerBy(bird!, { x: bird!.x + 14, y: bird!.y, speed: 40, action: 'walk' });
      stepBirds([bird!], ctxAt(t, { players: [walker] }));
      if (bird!.mode === 'flying') break;
      if (bird!.hopStartMs !== lastHopStartMs) {
        // a hop may only restart once the one before it has landed
        expect(bird!.hopStartMs - lastHopStartMs).toBeGreaterThanOrEqual(170);
        restarted += 1;
        lastHopStartMs = bird!.hopStartMs;
      }
    }
    expect(restarted).toBeGreaterThan(0);
  });

  it('come close after a minute of quiet, land on your head after ten, and leave when you get up', () => {
    const birds = flock();
    const sitter = (stillMs: number): NpcPlayerSample => ({ ...playerBy(birds[0]!), action: 'sit', stillMs });
    const me = sitter(0);
    const at = (stillMs: number): NpcPlayerSample => ({ ...me, stillMs });
    let t = run(birds, 0, 3000, { players: [at(TRUST_NEAR_MS - 5000)] });
    expect(birds.filter((b) => b.visit)).toHaveLength(0);
    t = run(birds, t, 4000, { players: [at(TRUST_NEAR_MS)] });
    expect(birds.filter((b) => b.visit).map((b) => b.visit!.spot)).toEqual(['near']);
    t = run(birds, t, 5000, { players: [at(TRUST_TOUCH_MS)] });
    const visitors = birds.filter((b) => b.visit);
    expect(visitors.map((b) => b.visit!.spot).sort()).toEqual(['head', 'seat']);
    expect(visitors.every((b) => b.mode === 'visiting' && !birdIsOverhead(b))).toBe(true);
    run(birds, t, 100, { players: [{ ...me, speed: 40, action: 'walk' }] });
    expect(birds.filter((b) => b.visit)).toHaveLength(0);
  });

  it('a seated visitor does not flap back off the seat when `sit` flickers off for a frame (used to shake wildly)', () => {
    const birds = flock();
    const sitter = (stillMs: number): NpcPlayerSample => ({ ...playerBy(birds[0]!), action: 'sit', stillMs });
    const me = sitter(0);
    const at = (stillMs: number): NpcPlayerSample => ({ ...me, stillMs });
    let t = run(birds, 0, 3000, { players: [at(TRUST_NEAR_MS - 5000)] });
    t = run(birds, t, 4000, { players: [at(TRUST_NEAR_MS)] });
    t = run(birds, t, 5000, { players: [at(TRUST_TOUCH_MS)] });
    const seated = birds.find((b) => b.visit?.spot === 'seat')!;
    expect(seated).toBeDefined();

    // staying put and trusted, but the sit action reads differently almost every tick (e.g. a UI or animation
    // readback quirk): the bird should stay seated rather than retargeting its flight on every toggle
    let flights = 0;
    let lastFlightStartMs = seated.flight?.startMs ?? -1;
    for (let i = 0; i < 20; i++, t += 500) {
      const action = i % 2 === 0 ? 'sit' : 'idle';
      stepBirds(birds, ctxAt(t, { players: [{ ...me, stillMs: TRUST_TOUCH_MS + 9000, action }] }));
      const startMs = seated.flight?.startMs ?? -1;
      if (startMs !== lastFlightStartMs) {
        flights += 1;
        lastFlightStartMs = startMs;
      }
    }
    expect(flights).toBe(0);
    expect(seated.visit?.spot).toBe('seat');
  });

  it('shelter in the rain and sleep in the trees at night', () => {
    const wet = flock();
    run(wet, 0, 8000, { isRaining: true });
    expect(wet.every((b) => b.mode === 'perched' && b.perch?.kind === 'tree')).toBe(true);
    const night = flock();
    run(night, 0, 8000, {}, 'night');
    expect(night.every((b) => b.mode === 'sleeping' && b.pose === 'sleep')).toBe(true);
    expect(new Set(night.map((b) => [b.x, b.y, b.altitude].join())).size).toBe(night.length);
  });

  it('robins tug worms out of wet ground', () => {
    const robin = spawnBirdsForMap(map, { nowMs: 0 }).find((b) => b.species === 'robin')!;
    const poses = new Set<string>();
    for (let t = 0; t < 60_000; t += 50) {
      stepBirds([robin], ctxAt(t, { soak: 0.8 }));
      poses.add(robin.pose);
    }
    expect(poses.has('tug')).toBe(true);
  });
});

describe('ducks', () => {
  it('paddle on the water, dabble, flee someone running at the bank and sleep at night', () => {
    const ducks = spawnDucksForMap(map, { nowMs: 0 });
    expect(ducks.length).toBeGreaterThan(0);
    const states = new Set<string>();
    let t = 0;
    for (; t < 60_000; t += 50) {
      for (const d of ducks) {
        stepDuckNpc(d, ctxAt(t));
        states.add(d.state);
        // A duck is either in water, or on the bank (toBank/onBank states are legitimate dry-land positions)
        const onBank = d.state === 'onBank' || d.state === 'toBank';
        expect(d.isWater(d.x, d.y) || onBank).toBe(true);
      }
    }
    expect(states.has('paddling')).toBe(true);
    expect(states.has('dabbling')).toBe(true);
    const duck = ducks[0]!;
    stepDuckNpc(duck, ctxAt(t, { players: [{ x: duck.x - 40, y: duck.y, speed: 95, action: 'run' }] }));
    expect(duck.state).toBe('fleeing');
    for (let i = 0; i < 200; i++, t += 50) stepDuckNpc(duck, ctxAt(t, {}, 'night'));
    expect(duck.state).toBe('sleeping');
  });

  it('occasionally waddle onto the bank and return to the water on their own', () => {
    const ducks = spawnDucksForMap(map, { nowMs: 0 });
    // Only run the test when at least one duck has bank spots (map-dependent)
    const ducksWithBanks = ducks.filter((d) => d.bankSpots.length > 0);
    if (ducksWithBanks.length === 0) return; // no bank spots on this map, skip
    let onBankAtSomePoint = false;
    let returnedToWaterAfterBank = false;
    let wasOnBank = false;
    for (let t = 0; t < 600_000; t += 50) {
      for (const d of ducksWithBanks) {
        stepDuckNpc(d, ctxAt(t));
        if (d.state === 'onBank') { onBankAtSomePoint = true; wasOnBank = true; }
        if (wasOnBank && d.isWater(d.x, d.y)) { returnedToWaterAfterBank = true; wasOnBank = false; }
      }
      if (returnedToWaterAfterBank) break;
    }
    expect(onBankAtSomePoint).toBe(true);
    expect(returnedToWaterAfterBank).toBe(true);
  });

  it('scrambles onto the bank when cornered with no further water to flee into', () => {
    const ducks = spawnDucksForMap(map, { nowMs: 0 });
    const duck = ducks.find((d) => d.bankSpots.length > 0);
    if (!duck) return; // no bank spots on this map, skip
    const bank = duck.bankSpots[0]!;
    // Put the duck in the water just off its bank spot, with the threat on the far side so every open-water
    // waypoint is a dead end: the only way to gain distance is to scramble up the bank.
    const dirX = bank.x - duck.homeX, dirY = bank.y - duck.homeY;
    const len = Math.hypot(dirX, dirY) || 1;
    duck.x = bank.x - (dirX / len) * 20;
    duck.y = bank.y - (dirY / len) * 20;
    duck.untilMs = -1; // already 'floating' from spawn
    const threat = { x: duck.x - (dirX / len) * 40, y: duck.y - (dirY / len) * 40, speed: 40, action: 'run' as const };

    let reachedBank = false;
    for (let t = 0; t < 30_000; t += 50) {
      stepDuckNpc(duck, ctxAt(t, { players: [threat] }));
      if (duck.state === 'onBank') { reachedBank = true; break; }
    }
    expect(reachedBank).toBe(true);
  });
});

describe('the owl', () => {
  it('shows only at night and turns its head toward you', () => {
    const [owl] = spawnOwlsForMap(map);
    for (let t = 0; t < 5000; t += 50) stepOwlNpc(owl!, ctxAt(t));
    expect(owl!.activity).toBe(0);
    const left = { x: owl!.x - 100, y: owl!.y, speed: 0, action: 'idle' as const };
    for (let t = 5000; t < 10_000; t += 50) stepOwlNpc(owl!, ctxAt(t, { players: [left] }, 'night'));
    expect(owl!.activity).toBe(1);
    expect(owl!.facing).toBe('left');
  });
});

describe('bird calls', () => {
  it('chirps more at dawn than by day, and hoots only while the owl is out', () => {
    const birds = flock();
    const heard = (phase: TimeOfDayPhase) => {
      const clock = new BirdCallClock();
      let n = 0;
      for (let t = 0; t < 60_000; t += 100) n += clock.poll(birds, [], ctxAt(t, {}, phase)).length;
      return n;
    };
    expect(heard('dawn')).toBeGreaterThan(heard('day'));
    expect(heard('night')).toBe(0);
    const [owl] = spawnOwlsForMap(map);
    const clock = new BirdCallClock();
    const calls = [];
    owl!.activity = 1;
    for (let t = 0; t < 30_000; t += 100) calls.push(...clock.poll(birds, [owl!], ctxAt(t, {}, 'night')));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.call === 'hoot')).toBe(true);
  });

  it('synthesises audible chirps and hoots', () => {
    const ctx = {
      sampleRate: 8000,
      createBuffer: (_c: number, size: number) => {
        const data = new Float32Array(size);
        return { getChannelData: () => data };
      },
    } as unknown as AudioContext;
    for (const call of ['chirp', 'hoot'] as const) {
      const data = createBirdCallBuffer(ctx, call).getChannelData(0);
      expect(data.some((v) => Math.abs(v) > 0.3)).toBe(true);
    }
  });
});

describe('bird art', () => {
  it('draws every pose without clipping to nothing', () => {
    const painted = (p: { data: Uint8Array }) => p.data.some((v, i) => i % 4 === 3 && v > 0);
    for (const pose of ['stand', 'peck', 'tug', 'flyUp', 'flyDown', 'sleep'] as const) {
      expect(painted(renderBirdPixels('sparrow', pose))).toBe(true);
      expect(painted(renderBirdPixels('robin', pose))).toBe(true);
    }
    for (const pose of ['swim', 'paddle', 'dabble', 'sleep', 'stand', 'walk1', 'walk2'] as const) expect(painted(renderDuckPixels('drake', pose))).toBe(true);
    for (const pose of ['front', 'side', 'blink'] as const) expect(painted(renderOwlPixels(pose))).toBe(true);
  });
});
