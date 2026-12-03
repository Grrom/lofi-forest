import type { BiomeDef } from '@lofi/shared';
import { useSyncExternalStore } from 'react';
import { deepFreeze } from './StorageManager';
import {
  awardPassive,
  awardPomodoro,
  cloneProgress,
  createDefaultProgress,
  discoverBiome,
  unlockAchievement,
  type ProgressState,
} from './progression';

export type { ProgressState } from './progression';

export const PROGRESS_STORAGE_KEY = 'lofi-forest:progress:v1';

export const DEFAULT_PROGRESS: ProgressState = deepFreeze(
  createDefaultProgress()
);

export type ProgressListener = (state: ProgressState) => void;

export type ProgressUpdateFn = (
  prev: ProgressState
) => ProgressState | Partial<ProgressState>;

export type ProgressUpdateArg = Partial<ProgressState> | ProgressUpdateFn;

function getLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function parseStringList(
  raw: unknown,
  fallback: string[]
): { values: string[]; invalid: boolean } {
  if (raw === undefined) {
    return { values: [...fallback], invalid: false };
  }
  if (!Array.isArray(raw)) {
    return { values: [...fallback], invalid: true };
  }

  let invalid = false;
  const seen = new Set<string>();
  const values: string[] = [];

  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0) {
      if (!seen.has(item)) {
        seen.add(item);
        values.push(item);
      }
    } else {
      invalid = true;
    }
  }

  return { values, invalid };
}

function parseAchievements(
  raw: unknown,
  fallback: Record<string, number>
): { values: Record<string, number>; invalid: boolean } {
  if (raw === undefined) {
    return { values: { ...fallback }, invalid: false };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { values: { ...fallback }, invalid: true };
  }

  let invalid = false;
  const values: Record<string, number> = {};

  for (const [id, unlockedAtMs] of Object.entries(raw)) {
    if (
      id.length > 0 &&
      typeof unlockedAtMs === 'number' &&
      Number.isFinite(unlockedAtMs) &&
      unlockedAtMs >= 0
    ) {
      values[id] = unlockedAtMs;
    } else {
      invalid = true;
    }
  }

  return { values, invalid };
}

function parseNonNegativeNumber(
  raw: unknown,
  fallback: number
): { value: number; invalid: boolean } {
  if (raw === undefined) {
    return { value: fallback, invalid: false };
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return { value: raw, invalid: false };
  }
  return { value: fallback, invalid: true };
}

/**
 * LocalStorage-backed store for player progression (discovered biomes,
 * unlocked materials, achievements, bonus points, and passive minutes).
 */
export class ProgressStore {
  private key: string;
  private current: ProgressState;
  private initialized = false;
  private lastStoredRaw: string | null = null;
  private inMemoryDirty = false;
  private listeners = new Set<ProgressListener>();
  private sessionDiscoveredBiomes = new Set<string>();

  constructor(key: string = PROGRESS_STORAGE_KEY) {
    this.key = key;
    this.current = deepFreeze(cloneProgress(DEFAULT_PROGRESS));
  }

  private loadFromRaw(raw: string | null): ProgressState {
    if (raw === null || raw === undefined) {
      return deepFreeze(cloneProgress(DEFAULT_PROGRESS));
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      console.warn(
        `[ProgressStore] Invalid JSON in storage for key "${this.key}"; falling back to defaults.`
      );
      return deepFreeze(cloneProgress(DEFAULT_PROGRESS));
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      console.warn(
        `[ProgressStore] Stored data for key "${this.key}" is not an object; falling back to defaults.`
      );
      return deepFreeze(cloneProgress(DEFAULT_PROGRESS));
    }

    const p = parsed as Record<string, unknown>;

    const biomes = parseStringList(
      p.discoveredBiomes,
      DEFAULT_PROGRESS.discoveredBiomes
    );
    const materials = parseStringList(
      p.unlockedMaterials,
      DEFAULT_PROGRESS.unlockedMaterials
    );
    const achievements = parseAchievements(
      p.achievements,
      DEFAULT_PROGRESS.achievements
    );
    const bonusPoints = parseNonNegativeNumber(
      p.bonusPoints,
      DEFAULT_PROGRESS.bonusPoints
    );
    const passiveMinutes = parseNonNegativeNumber(
      p.passiveMinutes,
      DEFAULT_PROGRESS.passiveMinutes
    );

    if (
      biomes.invalid ||
      materials.invalid ||
      achievements.invalid ||
      bonusPoints.invalid ||
      passiveMinutes.invalid
    ) {
      console.warn(
        `[ProgressStore] Invalid or wrong types in progress for key "${this.key}"; falling back to defaults field by field.`
      );
    }

    // Unknown keys are dropped by explicitly constructing the returned object
    return deepFreeze({
      discoveredBiomes: biomes.values,
      unlockedMaterials: materials.values,
      achievements: achievements.values,
      bonusPoints: bonusPoints.value,
      passiveMinutes: passiveMinutes.value,
    });
  }

  private mergeProgress(
    current: ProgressState,
    patch: Partial<ProgressState>
  ): ProgressState {
    const biomes =
      patch.discoveredBiomes !== undefined
        ? parseStringList(patch.discoveredBiomes, current.discoveredBiomes)
            .values
        : [...current.discoveredBiomes];

    const materials =
      patch.unlockedMaterials !== undefined
        ? parseStringList(patch.unlockedMaterials, current.unlockedMaterials)
            .values
        : [...current.unlockedMaterials];

    const achievements =
      patch.achievements !== undefined
        ? parseAchievements(patch.achievements, current.achievements).values
        : { ...current.achievements };

    const bonusPoints =
      patch.bonusPoints !== undefined
        ? parseNonNegativeNumber(patch.bonusPoints, current.bonusPoints).value
        : current.bonusPoints;

    const passiveMinutes =
      patch.passiveMinutes !== undefined
        ? parseNonNegativeNumber(patch.passiveMinutes, current.passiveMinutes)
            .value
        : current.passiveMinutes;

    return deepFreeze({
      discoveredBiomes: biomes,
      unlockedMaterials: materials,
      achievements,
      bonusPoints,
      passiveMinutes,
    });
  }

  public get(): ProgressState {
    let raw: string | null = null;
    let readSuccess = false;

    try {
      const storage = getLocalStorage();
      if (storage) {
        raw = storage.getItem(this.key);
        readSuccess = true;
      }
    } catch {
      readSuccess = false;
    }

    if (!this.initialized) {
      this.current = this.loadFromRaw(raw);
      this.lastStoredRaw = raw;
      this.initialized = true;
      this.inMemoryDirty = false;
    } else if (readSuccess && raw !== this.lastStoredRaw) {
      this.current = this.loadFromRaw(raw);
      this.lastStoredRaw = raw;
      this.inMemoryDirty = false;
    }

    return this.current;
  }

  public update(updater: ProgressUpdateArg): ProgressState {
    const current = this.get();
    const patch =
      typeof updater === 'function' ? updater(current) : updater;

    this.current = this.mergeProgress(current, patch);

    const json = JSON.stringify(this.current);
    try {
      const storage = getLocalStorage();
      if (storage) {
        storage.setItem(this.key, json);
        this.lastStoredRaw = json;
        this.inMemoryDirty = false;
      }
    } catch {
      // If localStorage throws, work in memory without crashing
      this.inMemoryDirty = true;
    }

    for (const listener of Array.from(this.listeners)) {
      try {
        listener(this.current);
      } catch (err) {
        console.error('[ProgressStore] Subscriber error:', err);
      }
    }

    return this.current;
  }

  public discoverBiome(
    biomeId: string,
    biomeDef?: Pick<BiomeDef, 'unlocks'> | null
  ): string[] {
    if (
      typeof biomeId !== 'string' ||
      biomeId.length === 0 ||
      this.get().discoveredBiomes.includes(biomeId)
    ) {
      return [];
    }

    let newlyUnlocked: string[] = [];
    this.update((prev) => {
      const res = discoverBiome(prev, biomeId, biomeDef);
      newlyUnlocked = res.newlyUnlockedMaterials;
      return res.state;
    });
    this.sessionDiscoveredBiomes.add(biomeId);
    return newlyUnlocked;
  }

  public isBiomeDiscoveredInSession(biomeId: string): boolean {
    return this.sessionDiscoveredBiomes.has(biomeId);
  }

  public awardPassive(minutes: number): ProgressState {
    if (
      typeof minutes !== 'number' ||
      !Number.isFinite(minutes) ||
      minutes <= 0
    ) {
      return this.get();
    }
    return this.update((prev) => awardPassive(prev, minutes));
  }

  public awardPomodoro(): ProgressState {
    return this.update((prev) => awardPomodoro(prev));
  }

  public unlockAchievement(
    achievementId: string,
    unlockedAtMs: number = Date.now()
  ): boolean {
    if (this.get().achievements[achievementId] !== undefined) {
      return false;
    }
    let unlocked = false;
    this.update((prev) => {
      const res = unlockAchievement(prev, achievementId, unlockedAtMs);
      unlocked = res.unlocked;
      return res.state;
    });
    return unlocked;
  }

  public subscribe(cb: ProgressListener): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  public reset(): void {
    this.initialized = false;
    this.lastStoredRaw = null;
    this.inMemoryDirty = false;
    this.listeners.clear();
    this.sessionDiscoveredBiomes.clear();
    this.current = deepFreeze(cloneProgress(DEFAULT_PROGRESS));
  }

  public static get(): ProgressState {
    return defaultProgressStore.get();
  }

  public static update(updater: ProgressUpdateArg): ProgressState {
    return defaultProgressStore.update(updater);
  }

  public static subscribe(cb: ProgressListener): () => void {
    return defaultProgressStore.subscribe(cb);
  }

  public static reset(): void {
    defaultProgressStore.reset();
  }
}

export const defaultProgressStore = new ProgressStore();
export const progressStore = defaultProgressStore;

export function getProgress(): ProgressState {
  return defaultProgressStore.get();
}

export function updateProgress(updater: ProgressUpdateArg): ProgressState {
  return defaultProgressStore.update(updater);
}

export function subscribeProgress(cb: ProgressListener): () => void {
  return defaultProgressStore.subscribe(cb);
}

export function resetProgressStore(): void {
  defaultProgressStore.reset();
}

export function useProgress(
  store: ProgressStore = defaultProgressStore
): ProgressState {
  return useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.get(),
    () => store.get()
  );
}

export default defaultProgressStore;
