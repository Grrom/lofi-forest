import type { AchievementDef, BiomeDef } from '@lofi/shared';

export const BIOME_DISCOVERY_BONUS_POINTS = 50;
export const PASSIVE_POINTS_PER_MINUTE = 1;
export const POMODORO_COMPLETION_POINTS = 25;

export interface ProgressState {
  discoveredBiomes: string[];
  unlockedMaterials: string[];
  achievements: Record<string, number>;
  bonusPoints: number;
  passiveMinutes: number;
}

export interface DiscoverBiomeResult {
  state: ProgressState;
  newlyUnlockedMaterials: string[];
}

export interface AchievementContext {
  totalBiomes?: number;
  isSittingInRain?: boolean;
  pomodoroCompletedInNewBiome?: boolean;
  nowMs?: number;
}

export interface EvaluateAchievementsResult {
  state: ProgressState;
  newlyUnlocked: AchievementDef[];
}

export function createDefaultProgress(): ProgressState {
  return {
    discoveredBiomes: [],
    unlockedMaterials: [],
    achievements: {},
    bonusPoints: 0,
    passiveMinutes: 0,
  };
}

export function cloneProgress(state: ProgressState): ProgressState {
  return {
    discoveredBiomes: [...state.discoveredBiomes],
    unlockedMaterials: [...state.unlockedMaterials],
    achievements: { ...state.achievements },
    bonusPoints: state.bonusPoints,
    passiveMinutes: state.passiveMinutes,
  };
}

/**
 * Discovers a biome for the first time, unlocking any new material IDs from its
 * definition and awarding a one-time exploration bonus. If the biome was already
 * discovered, returns the state unchanged with an empty newly-unlocked list.
 */
export function discoverBiome(
  state: ProgressState,
  biomeId: string,
  biomeDef?: Pick<BiomeDef, 'unlocks'> | null
): DiscoverBiomeResult {
  if (typeof biomeId !== 'string' || biomeId.length === 0) {
    return { state, newlyUnlockedMaterials: [] };
  }

  if (state.discoveredBiomes.includes(biomeId)) {
    return { state, newlyUnlockedMaterials: [] };
  }

  const existingMaterials = new Set(state.unlockedMaterials);
  const newlyUnlockedMaterials: string[] = [];
  const rawUnlocks = Array.isArray(biomeDef?.unlocks) ? biomeDef.unlocks : [];

  for (const materialId of rawUnlocks) {
    if (
      typeof materialId === 'string' &&
      materialId.length > 0 &&
      !existingMaterials.has(materialId)
    ) {
      existingMaterials.add(materialId);
      newlyUnlockedMaterials.push(materialId);
    }
  }

  return {
    state: {
      ...state,
      discoveredBiomes: [...state.discoveredBiomes, biomeId],
      unlockedMaterials: [
        ...state.unlockedMaterials,
        ...newlyUnlockedMaterials,
      ],
      achievements: { ...state.achievements },
      bonusPoints: state.bonusPoints + BIOME_DISCOVERY_BONUS_POINTS,
    },
    newlyUnlockedMaterials,
  };
}

/**
 * Accrues passive minutes and awards steady points for each whole minute earned.
 */
export function awardPassive(
  state: ProgressState,
  minutes: number
): ProgressState {
  if (
    typeof minutes !== 'number' ||
    !Number.isFinite(minutes) ||
    minutes <= 0
  ) {
    return state;
  }

  // Epsilon avoids IEEE-754 drift (e.g. 60 * (1000/60000) === 0.9999999999999999)
  const prevWholeMinutes = Math.floor(state.passiveMinutes + 1e-9);
  const nextPassiveMinutes = state.passiveMinutes + minutes;
  const nextWholeMinutes = Math.floor(nextPassiveMinutes + 1e-9);
  const earnedPoints =
    Math.max(0, nextWholeMinutes - prevWholeMinutes) *
    PASSIVE_POINTS_PER_MINUTE;

  return {
    ...state,
    discoveredBiomes: [...state.discoveredBiomes],
    unlockedMaterials: [...state.unlockedMaterials],
    achievements: { ...state.achievements },
    passiveMinutes: nextPassiveMinutes,
    bonusPoints: state.bonusPoints + earnedPoints,
  };
}

/**
 * Awards steady points for completing a Pomodoro focus session.
 */
export function awardPomodoro(state: ProgressState): ProgressState {
  return {
    ...state,
    discoveredBiomes: [...state.discoveredBiomes],
    unlockedMaterials: [...state.unlockedMaterials],
    achievements: { ...state.achievements },
    bonusPoints: state.bonusPoints + POMODORO_COMPLETION_POINTS,
  };
}

/**
 * Records an achievement unlock timestamp if it has not been unlocked yet.
 */
export function unlockAchievement(
  state: ProgressState,
  achievementId: string,
  unlockedAtMs: number = Date.now()
): { state: ProgressState; unlocked: boolean } {
  if (
    typeof achievementId !== 'string' ||
    achievementId.length === 0 ||
    state.achievements[achievementId] !== undefined
  ) {
    return { state, unlocked: false };
  }

  const timestamp =
    typeof unlockedAtMs === 'number' &&
    Number.isFinite(unlockedAtMs) &&
    unlockedAtMs >= 0
      ? unlockedAtMs
      : Date.now();

  return {
    state: {
      ...state,
      discoveredBiomes: [...state.discoveredBiomes],
      unlockedMaterials: [...state.unlockedMaterials],
      achievements: {
        ...state.achievements,
        [achievementId]: timestamp,
      },
    },
    unlocked: true,
  };
}

/**
 * Checks whether a single achievement definition's trigger condition is satisfied.
 */
export function isAchievementTriggered(
  state: ProgressState,
  def: AchievementDef,
  context: AchievementContext
): boolean {
  switch (def.trigger.kind) {
    case 'biomes_discovered':
      if ('all' in def.trigger && def.trigger.all) {
        return (
          typeof context.totalBiomes === 'number' &&
          context.totalBiomes > 0 &&
          state.discoveredBiomes.length >= context.totalBiomes
        );
      }
      return (
        'count' in def.trigger &&
        state.discoveredBiomes.length >= def.trigger.count
      );
    case 'sit_in_rain':
      return Boolean(context.isSittingInRain);
    case 'pomodoro_in_new_biome':
      return Boolean(context.pomodoroCompletedInNewBiome);
  }
}

/**
 * Evaluates a list of achievement definitions against the current progress state
 * and unlocks any newly satisfied achievements.
 */
export function evaluateAchievements(
  state: ProgressState,
  achievementDefs: readonly AchievementDef[],
  context: AchievementContext = {}
): EvaluateAchievementsResult {
  const nowMs = context.nowMs ?? Date.now();
  let current = state;
  const newlyUnlocked: AchievementDef[] = [];

  for (const def of achievementDefs) {
    if (current.achievements[def.id] !== undefined) continue;
    if (isAchievementTriggered(current, def, context)) {
      const res = unlockAchievement(current, def.id, nowMs);
      if (res.unlocked) {
        current = res.state;
        newlyUnlocked.push(def);
      }
    }
  }

  return { state: current, newlyUnlocked };
}
