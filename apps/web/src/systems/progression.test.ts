import { describe, it, expect } from 'vitest';
import type { AchievementDef, BiomeDef } from '@lofi/shared';
import {
  BIOME_DISCOVERY_BONUS_POINTS,
  PASSIVE_POINTS_PER_MINUTE,
  POMODORO_COMPLETION_POINTS,
  awardPassive,
  awardPomodoro,
  createDefaultProgress,
  discoverBiome,
  evaluateAchievements,
  unlockAchievement,
} from './progression';

const lakeBiome: BiomeDef = {
  id: 'lake',
  name: 'Misty Lake',
  ambience: {
    forest: 0.3,
    campfire: 0,
    rain: 0.5,
    pub: 0,
    rainFilterCutoff: 1200,
  },
  atmospherePreset: 'misty',
  unlocks: ['driftwood', 'lily_pad'],
};

const pubBiome: BiomeDef = {
  id: 'pub',
  name: 'Cozy Pub',
  ambience: {
    forest: 0,
    campfire: 0.4,
    rain: 0.2,
    pub: 0.8,
    rainFilterCutoff: 800,
  },
  atmospherePreset: 'warm',
  unlocks: ['driftwood', 'oak_table'],
};

describe('progression', () => {
  // Acceptance criterion:
  // Discovering a biome twice unlocks its materials only once and awards the bonus only once.
  it('discovering a biome twice unlocks its materials only once and awards the bonus only once', () => {
    const initial = createDefaultProgress();

    const first = discoverBiome(initial, 'lake', lakeBiome);
    expect(first.newlyUnlockedMaterials).toEqual(['driftwood', 'lily_pad']);
    expect(first.state.discoveredBiomes).toEqual(['lake']);
    expect(first.state.unlockedMaterials).toEqual(['driftwood', 'lily_pad']);
    expect(first.state.bonusPoints).toBe(BIOME_DISCOVERY_BONUS_POINTS);

    const second = discoverBiome(first.state, 'lake', lakeBiome);
    expect(second.newlyUnlockedMaterials).toEqual([]);
    expect(second.state.discoveredBiomes).toEqual(['lake']);
    expect(second.state.unlockedMaterials).toEqual(['driftwood', 'lily_pad']);
    expect(second.state.bonusPoints).toBe(BIOME_DISCOVERY_BONUS_POINTS);
    expect(second.state).toBe(first.state);
  });

  it('deduplicates already-unlocked materials when discovering a second biome', () => {
    const initial = createDefaultProgress();
    const first = discoverBiome(initial, 'lake', lakeBiome);
    const second = discoverBiome(first.state, 'pub', pubBiome);

    expect(second.newlyUnlockedMaterials).toEqual(['oak_table']);
    expect(second.state.discoveredBiomes).toEqual(['lake', 'pub']);
    expect(second.state.unlockedMaterials).toEqual([
      'driftwood',
      'lily_pad',
      'oak_table',
    ]);
    expect(second.state.bonusPoints).toBe(BIOME_DISCOVERY_BONUS_POINTS * 2);
  });

  it('ignores empty biome ids in discoverBiome', () => {
    const initial = createDefaultProgress();
    const res = discoverBiome(initial, '', lakeBiome);
    expect(res.newlyUnlockedMaterials).toEqual([]);
    expect(res.state).toBe(initial);
  });

  it('awardPassive accrues passiveMinutes and awards steady points per whole minute', () => {
    const initial = createDefaultProgress();

    const halfMin = awardPassive(initial, 0.5);
    expect(halfMin.passiveMinutes).toBeCloseTo(0.5);
    expect(halfMin.bonusPoints).toBe(0);

    const fullMin = awardPassive(halfMin, 0.5);
    expect(fullMin.passiveMinutes).toBeCloseTo(1);
    expect(fullMin.bonusPoints).toBe(PASSIVE_POINTS_PER_MINUTE);

    // 60 ticks of 1 second should cross 1 minute without IEEE-754 floor loss
    let stepped = createDefaultProgress();
    for (let i = 0; i < 60; i++) {
      stepped = awardPassive(stepped, 1000 / 60_000);
    }
    expect(stepped.passiveMinutes).toBeCloseTo(1);
    expect(stepped.bonusPoints).toBe(PASSIVE_POINTS_PER_MINUTE);

    // Non-positive or non-finite values are ignored
    expect(awardPassive(fullMin, 0)).toBe(fullMin);
    expect(awardPassive(fullMin, -3)).toBe(fullMin);
    expect(awardPassive(fullMin, Number.NaN)).toBe(fullMin);
  });

  // Acceptance criterion:
  // Completed Pomodoro awards steady points.
  it('completed Pomodoro awards steady points', () => {
    const initial = createDefaultProgress();
    const afterOne = awardPomodoro(initial);
    expect(afterOne.bonusPoints).toBe(POMODORO_COMPLETION_POINTS);

    const afterTwo = awardPomodoro(afterOne);
    expect(afterTwo.bonusPoints).toBe(POMODORO_COMPLETION_POINTS * 2);
  });

  it('unlockAchievement and evaluateAchievements record timestamps once', () => {
    const defs: AchievementDef[] = [
      {
        id: 'explorer_2',
        name: 'Wanderer',
        description: 'Discover 2 biomes',
        trigger: { kind: 'biomes_discovered', count: 2 },
      },
      {
        id: 'explorer_all',
        name: 'Cartographer',
        description: 'Discover all biomes',
        trigger: { kind: 'biomes_discovered', all: true },
      },
      {
        id: 'rain_sitter',
        name: 'Rain Watcher',
        description: 'Sit in the rain',
        trigger: { kind: 'sit_in_rain' },
      },
      {
        id: 'pomo_explorer',
        name: 'Deep Focus',
        description: 'Complete a Pomodoro in a new biome',
        trigger: { kind: 'pomodoro_in_new_biome' },
      },
    ];

    let state = createDefaultProgress();
    state = discoverBiome(state, 'lake', lakeBiome).state;
    state = discoverBiome(state, 'pub', pubBiome).state;

    const eval1 = evaluateAchievements(state, defs, {
      totalBiomes: 3,
      nowMs: 12345,
    });
    expect(eval1.newlyUnlocked.map((a) => a.id)).toEqual(['explorer_2']);
    expect(eval1.state.achievements).toEqual({ explorer_2: 12345 });

    const eval2 = evaluateAchievements(eval1.state, defs, {
      totalBiomes: 2,
      isSittingInRain: true,
      pomodoroCompletedInNewBiome: true,
      nowMs: 67890,
    });
    expect(eval2.newlyUnlocked.map((a) => a.id)).toEqual([
      'explorer_all',
      'rain_sitter',
      'pomo_explorer',
    ]);
    expect(eval2.state.achievements).toEqual({
      explorer_2: 12345,
      explorer_all: 67890,
      rain_sitter: 67890,
      pomo_explorer: 67890,
    });

    // Re-unlocking an existing achievement does not overwrite timestamp
    const dup = unlockAchievement(eval2.state, 'explorer_2', 99999);
    expect(dup.unlocked).toBe(false);
    expect(dup.state.achievements.explorer_2).toBe(12345);
  });
});
