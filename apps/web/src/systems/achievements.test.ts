import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  cpSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Container } from 'pixi.js';
import type { AchievementDef, BiomeDef, CatalogIndex } from '@lofi/shared';
import { validateAchievementDef } from '@lofi/shared';
import {
  evaluateAchievements,
  processAchievementEvent,
} from './achievements';
import { createDefaultProgress } from './progression';
import {
  PROGRESS_STORAGE_KEY,
  ProgressStore,
  defaultProgressStore,
  resetProgressStore,
} from './ProgressStore';
import { PomodoroController } from './PomodoroController';
import { GameEvents, gameEvents } from '../engine/events';
import { GameEngine } from '../engine/game';
import { Atmosphere } from '../engine/atmosphere';
import { assetLoader } from '../engine/assets/AssetLoader';
import { buildCatalog } from '../engine/assets/catalogBuilder';
import {
  generateCatalog,
  readCatalogInputFiles,
} from '../../scripts/gen-catalog';
import { audioEngine } from '../audio/AudioEngine';
import { createMockAudioContext } from '../audio/mockAudioContext';

const ASSETS_DIR = resolve(__dirname, '../../public/assets');

function makeBiome(id: string, name: string): BiomeDef {
  return {
    id,
    name,
    ambience: {
      forest: 0.5,
      campfire: 0,
      rain: id === 'lake' ? 1 : 0,
      pub: 0,
      rainFilterCutoff: 20000,
    },
    atmospherePreset: id,
    unlocks: [],
  };
}

function makeStarterDefs(): AchievementDef[] {
  return [
    {
      id: 'first_biome',
      name: 'First Footsteps',
      description: 'Discover your first biome.',
      trigger: { kind: 'biomes_discovered', count: 1 },
    },
    {
      id: 'all_biomes',
      name: 'Forest Cartographer',
      description: 'Discover every biome in the world.',
      trigger: { kind: 'biomes_discovered', all: true },
    },
    {
      id: 'sit_in_rain',
      name: 'Rain Watcher',
      description: 'Take a seat while the rain falls.',
      trigger: { kind: 'sit_in_rain' },
    },
    {
      id: 'pomodoro_in_new_biome',
      name: 'Fresh Focus',
      description: 'Complete a Pomodoro in a newly discovered biome.',
      trigger: { kind: 'pomodoro_in_new_biome' },
    },
  ];
}

describe('achievements', () => {
  beforeEach(() => {
    localStorage.clear();
    resetProgressStore();
    assetLoader.setCatalog(null);
    gameEvents.removeAllListeners();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    gameEvents.removeAllListeners();
    assetLoader.setCatalog(null);
    resetProgressStore();
    localStorage.clear();
  });

  // Acceptance criterion:
  // "biomes_discovered all earns only when every catalog biome is discovered; count 1 earns on the first."
  it('biomes_discovered all earns only when every catalog biome is discovered; count 1 earns on the first', () => {
    const defs = makeStarterDefs();
    const catalogBiomes = ['forest', 'lake', 'pub'];

    // First biome discovered -> earns count: 1 only
    const state1 = {
      ...createDefaultProgress(),
      discoveredBiomes: ['forest'],
    };
    const earned1 = evaluateAchievements(defs, state1, {
      kind: 'biomeDiscovered',
      biome: 'forest',
      catalogBiomes,
      totalBiomes: catalogBiomes.length,
    });
    expect(earned1).toEqual(['first_biome']);

    // Second biome discovered -> first_biome already earned, not all yet
    const state2 = {
      ...state1,
      discoveredBiomes: ['forest', 'lake'],
      achievements: { first_biome: 1000 },
    };
    const earned2 = evaluateAchievements(defs, state2, {
      kind: 'biomeDiscovered',
      biome: 'lake',
      catalogBiomes,
      totalBiomes: catalogBiomes.length,
    });
    expect(earned2).toEqual([]);

    // Non-catalog biome does not satisfy "all"
    const stateUnknown = {
      ...state2,
      discoveredBiomes: ['forest', 'lake', 'secret_cave'],
      achievements: { first_biome: 1000 },
    };
    const earnedUnknown = evaluateAchievements(defs, stateUnknown, {
      kind: 'biomeDiscovered',
      biome: 'secret_cave',
      catalogBiomes,
      totalBiomes: catalogBiomes.length,
    });
    expect(earnedUnknown).toEqual([]);

    // All catalog biomes discovered -> earns all_biomes
    const state3 = {
      ...state2,
      discoveredBiomes: ['forest', 'lake', 'pub'],
      achievements: { first_biome: 1000 },
    };
    const earned3 = evaluateAchievements(defs, state3, {
      kind: 'biomeDiscovered',
      biome: 'pub',
      catalogBiomes,
      totalBiomes: catalogBiomes.length,
    });
    expect(earned3).toEqual(['all_biomes']);

    // Empty catalog never grants "all"
    expect(
      evaluateAchievements(defs, createDefaultProgress(), {
        kind: 'biomeDiscovered',
        biome: 'forest',
        catalogBiomes: [],
        totalBiomes: 0,
      })
    ).toEqual(['first_biome']);
  });

  // Acceptance criterion:
  // "Sitting while raining earns sit_in_rain; sitting dry does not."
  it('sitting while raining earns sit_in_rain; sitting dry does not', () => {
    const defs = makeStarterDefs();
    const state = createDefaultProgress();

    const dry = evaluateAchievements(defs, state, {
      kind: 'sat',
      biome: 'forest',
      raining: false,
    });
    expect(dry).toEqual([]);

    const wet = evaluateAchievements(defs, state, {
      kind: 'sat',
      biome: 'lake',
      raining: true,
    });
    expect(wet).toEqual(['sit_in_rain']);
  });

  // Acceptance criterion:
  // "Pomodoro completed in a newly discovered biome earns its achievement; in an old biome does not."
  it('Pomodoro completed in a newly discovered biome earns its achievement; in an old biome does not', () => {
    const defs = makeStarterDefs();
    const state = createDefaultProgress();

    const oldBiome = evaluateAchievements(defs, state, {
      kind: 'pomodoroCompleted',
      biome: 'forest',
      discoveredInSession: false,
    });
    expect(oldBiome).toEqual([]);

    const newBiome = evaluateAchievements(defs, state, {
      kind: 'pomodoroCompleted',
      biome: 'lake',
      discoveredInSession: true,
    });
    expect(newBiome).toEqual(['pomodoro_in_new_biome']);
  });

  // Acceptance criterion:
  // "An achievement is never granted twice."
  it('an achievement is never granted twice', () => {
    const defs = makeStarterDefs();
    const dupDefs = [...defs, ...defs];
    const store = new ProgressStore('ach-no-double-grant');
    const events = new GameEvents();
    const unlockedEvents: string[] = [];
    events.on('achievementUnlocked', ({ achievement }) => {
      unlockedEvents.push(achievement.id);
    });

    const catalog: Pick<CatalogIndex, 'biomes' | 'achievements'> = {
      biomes: [makeBiome('forest', 'Forest Clearing'), makeBiome('lake', 'Misty Lake')],
      achievements: dupDefs,
    };

    // Pure check with duplicate defs only yields once
    expect(
      evaluateAchievements(dupDefs, store.get(), {
        kind: 'sat',
        biome: 'lake',
        raining: true,
      })
    ).toEqual(['sit_in_rain']);

    // First unlock persists timestamp and emits once
    const first = processAchievementEvent(
      { kind: 'sat', biome: 'lake', raining: true },
      { catalog, store, events, nowMs: 1111 }
    );
    expect(first.map((a) => a.id)).toEqual(['sit_in_rain']);
    expect(store.get().achievements).toEqual({ sit_in_rain: 1111 });
    expect(unlockedEvents).toEqual(['sit_in_rain']);

    // Second trigger does not grant again or overwrite original timestamp
    const second = processAchievementEvent(
      { kind: 'sat', biome: 'lake', raining: true },
      { catalog, store, events, nowMs: 9999 }
    );
    expect(second).toEqual([]);
    expect(store.get().achievements).toEqual({ sit_in_rain: 1111 });
    expect(unlockedEvents).toEqual(['sit_in_rain']);
  });

  it('ships valid starter achievement defs under public/assets/achievements', () => {
    const files = readCatalogInputFiles(ASSETS_DIR);
    const catalog = buildCatalog(files);

    expect(catalog.diagnostics).toEqual([]);
    expect(catalog.achievements.map((a) => a.id).sort()).toEqual([
      'all_biomes',
      'first_biome',
      'pomodoro_in_new_biome',
      'sit_in_rain',
    ]);

    for (const def of catalog.achievements) {
      const res = validateAchievementDef(def);
      expect(res.ok).toBe(true);
      expect(res.warnings).toEqual([]);
    }
  });

  // Acceptance criterion:
  // "New achievement JSON dropped into the folder works with no code change (catalog-driven test)."
  it('new achievement JSON dropped into the folder works with no code change (catalog-driven test)', () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), 'lofi-ach-catalog-'));
    try {
      cpSync(ASSETS_DIR, tmpRoot, { recursive: true });

      const droppedDef: AchievementDef = {
        id: 'two_biomes',
        name: 'Trailblazer',
        description: 'Discover 2 different biomes.',
        trigger: { kind: 'biomes_discovered', count: 2 },
      };
      writeFileSync(
        join(tmpRoot, 'achievements/two_biomes.json'),
        JSON.stringify(droppedDef, null, 2),
        'utf-8'
      );

      const { catalog } = generateCatalog({ assetsDir: tmpRoot });
      expect(catalog.diagnostics).toEqual([]);
      expect(catalog.achievements.some((a) => a.id === 'two_biomes')).toBe(true);

      const store = new ProgressStore('catalog-driven-ach-test');
      store.discoverBiome('forest');
      const firstEarned = processAchievementEvent(
        {
          kind: 'biomeDiscovered',
          biome: 'forest',
          catalogBiomes: catalog.biomes.map((b) => b.id),
          totalBiomes: catalog.biomes.length,
        },
        { catalog, store, nowMs: 100 }
      );
      expect(firstEarned.map((a) => a.id)).toEqual(['first_biome']);
      expect(store.get().achievements.two_biomes).toBeUndefined();

      store.discoverBiome('lake');
      const secondEarned = processAchievementEvent(
        {
          kind: 'biomeDiscovered',
          biome: 'lake',
          catalogBiomes: catalog.biomes.map((b) => b.id),
          totalBiomes: catalog.biomes.length,
        },
        { catalog, store, nowMs: 200 }
      );
      expect(secondEarned.map((a) => a.id)).toEqual(['two_biomes']);
      expect(store.get().achievements.two_biomes).toBe(200);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('GameEngine achievement event wiring', () => {
  beforeEach(() => {
    localStorage.clear();
    resetProgressStore();
    assetLoader.setCatalog(null);
    gameEvents.removeAllListeners();
    audioEngine.resetForTest(createMockAudioContext(0));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    audioEngine.resetForTest();
    gameEvents.removeAllListeners();
    assetLoader.setCatalog(null);
    resetProgressStore();
    localStorage.clear();
  });

  // Acceptance criterion:
  // "biomes_discovered all earns only when every catalog biome is discovered; count 1 earns on the first."
  // "An achievement is never granted twice."
  it('wires spawn biome discovery in setupSession to first_biome and does not grant twice when persisted', async () => {
    const catalog = buildCatalog(readCatalogInputFiles(ASSETS_DIR));
    assetLoader.setCatalog(catalog);

    expect(defaultProgressStore.get().discoveredBiomes).toEqual([]);
    expect(defaultProgressStore.get().achievements).toEqual({});

    const unlocked: string[] = [];
    const unsub = gameEvents.on('achievementUnlocked', ({ achievement }) => {
      unlocked.push(achievement.id);
    });

    const engine = new GameEngine();
    try {
      await engine.setupSession({
        spectator: false,
        biome: 'forest',
        hideNames: false,
        overlay: false,
        focusMin: 25,
        breakMin: 5,
      });

      const firstTimestamp = defaultProgressStore.get().achievements.first_biome;
      expect(defaultProgressStore.get().discoveredBiomes).toEqual(['forest']);
      expect(firstTimestamp).toBeTypeOf('number');
      expect(unlocked).toEqual(['first_biome']);

      // Reload from persisted localStorage and call setupSession again -> never granted twice
      resetProgressStore();
      await engine.setupSession({
        spectator: false,
        biome: 'forest',
        hideNames: false,
        overlay: false,
        focusMin: 25,
        breakMin: 5,
      });

      expect(defaultProgressStore.get().achievements.first_biome).toBe(
        firstTimestamp
      );
      expect(unlocked).toEqual(['first_biome']);
    } finally {
      unsub();
      engine.destroy();
    }
  });

  it('wires seat sit action + Atmosphere.isRaining() to sit_in_rain achievement', async () => {
    const catalog = buildCatalog(readCatalogInputFiles(ASSETS_DIR));
    assetLoader.setCatalog(catalog);

    const engine = new GameEngine();
    await engine.setupSession({
      spectator: false,
      biome: 'forest',
      hideNames: false,
      overlay: false,
      focusMin: 25,
      breakMin: 5,
    });
    engine.atmosphere = new Atmosphere(new Container(), []);

    const unlocked: string[] = [];
    const unsub = gameEvents.on('achievementUnlocked', ({ achievement }) => {
      unlocked.push(achievement.id);
    });

    try {
      // Place a seat near player in forest (clear / dry)
      const seat = engine.parsedMap.seats[0];
      expect(seat).toBeDefined();
      engine.player.x = seat.x + 16;
      engine.player.y = seat.y + 16;
      engine.atmosphere.setBiome('forest');
      engine.atmosphere.setWeather('clear');
      expect(engine.atmosphere.isRaining()).toBe(false);

      // Sitting dry does not earn sit_in_rain
      expect(engine.player.sitNearestSeat(seat)).toBe(true);
      expect(defaultProgressStore.get().achievements.sit_in_rain).toBeUndefined();
      expect(unlocked).toEqual([]);

      // Stand up, turn rain on, and sit again -> earns sit_in_rain once
      engine.player.action = 'idle';
      engine.atmosphere.setWeather('rain');
      expect(engine.atmosphere.isRaining()).toBe(true);
      expect(engine.player.sitNearestSeat(seat)).toBe(true);

      expect(defaultProgressStore.get().achievements.sit_in_rain).toBeTypeOf('number');
      expect(unlocked).toEqual(['sit_in_rain']);

      // Sitting again in rain does not grant it twice
      engine.player.action = 'idle';
      engine.player.sitNearestSeat(seat);
      expect(unlocked).toEqual(['sit_in_rain']);
    } finally {
      unsub();
      engine.destroy();
    }
  });

  it('wires PomodoroController + session biome discovery to pomodoro_in_new_biome', async () => {
    const catalog = buildCatalog(readCatalogInputFiles(ASSETS_DIR));
    assetLoader.setCatalog(catalog);

    // Simulate 'forest' already discovered in a prior session (persisted in localStorage)
    localStorage.setItem(
      PROGRESS_STORAGE_KEY,
      JSON.stringify({
        discoveredBiomes: ['forest'],
        unlockedMaterials: [],
        achievements: { first_biome: 1000 },
        bonusPoints: 50,
        passiveMinutes: 0,
      })
    );
    resetProgressStore();
    expect(defaultProgressStore.get().discoveredBiomes).toEqual(['forest']);
    expect(defaultProgressStore.isBiomeDiscoveredInSession('forest')).toBe(false);

    const engine = new GameEngine();
    await engine.setupSession({
      spectator: false,
      biome: 'forest',
      hideNames: false,
      overlay: false,
      focusMin: 25,
      breakMin: 5,
    });

    let nowMs = 10_000;
    const pomo = new PomodoroController({
      now: () => nowMs,
      progressStore: defaultProgressStore,
      gameEvents,
      autoDriver: false,
      audio: { scheduleChime: vi.fn(), cancelChime: vi.fn() },
    });

    const unlocked: string[] = [];
    const unsub = gameEvents.on('achievementUnlocked', ({ achievement }) => {
      unlocked.push(achievement.id);
    });

    try {
      // Complete a Pomodoro in old biome ('forest') -> does NOT earn pomodoro_in_new_biome
      engine.player.biome = 'forest';
      pomo.setPreset('25/5');
      pomo.start();
      nowMs += 25 * 60 * 1000;
      pomo.tick();
      expect(
        defaultProgressStore.get().achievements.pomodoro_in_new_biome
      ).toBeUndefined();
      expect(unlocked).toEqual([]);

      // Move into 'lake' during this session (discovers 'lake' in this session)
      const lakeTrigger = engine.parsedMap.biomeTriggers.find(
        (t) => t.biome === 'lake'
      );
      expect(lakeTrigger).toBeDefined();
      engine.player.x = lakeTrigger!.x + 32;
      engine.player.y = lakeTrigger!.y + 32;
      engine.player.checkBiomeChange();

      expect(defaultProgressStore.isBiomeDiscoveredInSession('lake')).toBe(true);

      // Complete a Pomodoro in newly discovered 'lake' -> earns pomodoro_in_new_biome
      pomo.reset();
      pomo.start();
      nowMs += 25 * 60 * 1000;
      pomo.tick();

      expect(
        defaultProgressStore.get().achievements.pomodoro_in_new_biome
      ).toBeTypeOf('number');
      expect(unlocked).toEqual(['pomodoro_in_new_biome']);

      // Completing another Pomodoro does not grant it twice
      pomo.reset();
      pomo.start();
      nowMs += 25 * 60 * 1000;
      pomo.tick();
      expect(unlocked).toEqual(['pomodoro_in_new_biome']);
    } finally {
      unsub();
      pomo.destroy();
      engine.destroy();
    }
  });
});
