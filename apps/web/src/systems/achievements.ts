import type { AchievementDef, BiomeDef } from '@lofi/shared';
import type { GameEvents } from '../engine/events';
import type { ProgressStore } from './ProgressStore';
import type { ProgressState } from './progression';

export type AchievementEvent =
  | {
      kind: 'biomeDiscovered';
      biome: string;
      catalogBiomes?: readonly string[];
      totalBiomes?: number;
    }
  | {
      kind: 'sat';
      biome: string;
      raining: boolean;
    }
  | {
      kind: 'pomodoroCompleted';
      biome?: string;
      discoveredInSession: boolean;
    };

export type AchievementProgressView = Pick<
  ProgressState,
  'discoveredBiomes' | 'achievements'
>;

function isTriggeredForEvent(
  def: AchievementDef,
  state: AchievementProgressView,
  event: AchievementEvent
): boolean {
  switch (def.trigger.kind) {
    case 'biomes_discovered': {
      if (event.kind !== 'biomeDiscovered') return false;

      const discovered = new Set(state.discoveredBiomes);
      if (typeof event.biome === 'string' && event.biome.length > 0) {
        discovered.add(event.biome);
      }

      if ('all' in def.trigger && def.trigger.all === true) {
        if (Array.isArray(event.catalogBiomes)) {
          return (
            event.catalogBiomes.length > 0 &&
            event.catalogBiomes.every((id) => discovered.has(id))
          );
        }
        return (
          typeof event.totalBiomes === 'number' &&
          Number.isFinite(event.totalBiomes) &&
          event.totalBiomes > 0 &&
          discovered.size >= event.totalBiomes
        );
      }

      if ('count' in def.trigger && typeof def.trigger.count === 'number') {
        return def.trigger.count > 0 && discovered.size >= def.trigger.count;
      }

      return false;
    }
    case 'sit_in_rain':
      return event.kind === 'sat' && event.raining === true;
    case 'pomodoro_in_new_biome':
      return (
        event.kind === 'pomodoroCompleted' && event.discoveredInSession === true
      );
  }
}

/**
 * Pure achievement evaluator. Given achievement definitions, current progress
 * state, and a game event, returns the IDs of newly earned achievements
 * without mutating inputs or granting already-earned achievements twice.
 */
export function evaluateAchievements(
  defs: readonly AchievementDef[],
  state: AchievementProgressView,
  event: AchievementEvent
): string[] {
  if (!Array.isArray(defs) || defs.length === 0) {
    return [];
  }

  const newlyEarned: string[] = [];
  const seen = new Set<string>();

  for (const def of defs) {
    if (!def || typeof def.id !== 'string' || def.id.length === 0) {
      continue;
    }
    if (
      Object.prototype.hasOwnProperty.call(state.achievements, def.id) &&
      state.achievements[def.id] !== undefined
    ) {
      continue;
    }
    if (seen.has(def.id)) {
      continue;
    }

    if (isTriggeredForEvent(def, state, event)) {
      seen.add(def.id);
      newlyEarned.push(def.id);
    }
  }

  return newlyEarned;
}

export interface ProcessAchievementOptions {
  catalog?: {
    biomes?: readonly BiomeDef[];
    achievements?: readonly AchievementDef[];
  } | null;
  store: ProgressStore;
  events?: GameEvents;
  nowMs?: number;
}

/**
 * Evaluates an achievement event against catalog definitions and current
 * store state, persists newly unlocked achievements, and optionally emits
 * `achievementUnlocked` events for toast display.
 */
export function processAchievementEvent(
  event: AchievementEvent,
  options: ProcessAchievementOptions
): AchievementDef[] {
  const defs = options.catalog?.achievements;
  if (!Array.isArray(defs) || defs.length === 0) {
    return [];
  }

  const earnedIds = evaluateAchievements(defs, options.store.get(), event);
  if (earnedIds.length === 0) {
    return [];
  }

  const nowMs = options.nowMs ?? Date.now();
  const newlyUnlocked: AchievementDef[] = [];

  for (const id of earnedIds) {
    if (options.store.unlockAchievement(id, nowMs)) {
      const def = defs.find((d) => d.id === id);
      if (def) {
        newlyUnlocked.push(def);
        options.events?.emit('achievementUnlocked', { achievement: def });
      }
    }
  }

  return newlyUnlocked;
}
