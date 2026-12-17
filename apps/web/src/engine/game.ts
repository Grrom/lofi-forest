import { Application, Container, Graphics, Sprite } from 'pixi.js';
import { setupPixi } from './pixiSetup';
import { assetLoader } from './assets/AssetLoader';
import { createWorldLayers, type WorldLayers } from './layers';
import { Camera, devicePixelRatioNow } from './camera';
import {
  casterForSprite,
  lightsForSprite,
  parseTiledMap,
  renderTiledMap,
  validateTiledMapJson,
  type MapLightSource,
  type ParsedTiledMap,
  type TiledMapJson,
  type TiledMapRenderer,
} from './tiled';
import { isTileSolid } from '../systems/collision';
import { applyAssetCollision } from '../systems/assetCollision';
import { Atmosphere } from './atmosphere';
import { projectDominantSilhouettes, type SilhouetteCaster } from './castShadows';
import type { WaterReflector } from './waterFx';
import type { GroundPlayerSample } from './groundFx';
import { NpcManager, type NpcManagerOptions } from '../systems/npc/NpcManager';
import type { NpcPlayerSample } from '../systems/npc/types';
import { gameEvents } from './events';
import { LocalPlayer, isInputFocused } from '../entities/LocalPlayer';
import { updateEmoteBubbles } from '../entities/EmoteBubble';
import { updateChatBubbles } from '../entities/ChatBubble';
import { updateDraftBubbles } from '../entities/DraftBubble';
import { FastTravelSystem, defaultFastTravelSystem } from '../systems/FastTravelSystem';
import { updateActiveBursts, clearActiveBursts } from './particles';
import type {
  BiomeId,
  CabinPermissionMode,
  EmoteId,
  PlayerAction,
  PomoBadge,
} from '@lofi/shared';
import type { ShadowStyle } from './ambientFx';
import { ART_PALETTE, TILE_SIZE, parseSpectatorParams, type SpectatorParams } from '@lofi/shared';
import { pomodoroController } from '../systems/PomodoroController';
import { createTransport } from '../net/createTransport';
import { LocalTransport } from '../net/LocalTransport';
import type { TransportAdapter } from '../net/TransportAdapter';
import { NetSync } from '../net/NetSync';
import { generateStarterMap } from './starterMapData';
import { generateCabinMap } from './cabinMapData';
import { mapFileForSlot } from './mapSlots';
import { stepPixelSprites } from './art/pixelTextures';
import { SpectatorCycleController } from '../systems/spectator';
import { audioEngine } from '../audio/AudioEngine';
import { FootstepTracker, RustleTracker, surfaceAt, isAirborne } from '../audio/footsteps';
import { setBiomeDefs } from '../audio/zoneMix';
import { defaultProgressStore, progressStore } from '../systems/ProgressStore';
import { handleBiomeDiscovery } from '../systems/biomeDiscovery';
import { processAchievementEvent } from '../systems/achievements';
import { StorageManager, type TimeOfDaySetting, type WeatherSetting } from '../systems/StorageManager';
import {
  createEmptyCabinLayout,
  DEFAULT_CABIN_GRID,
  loadCabinLayout,
  loadCabinPermissionMode,
  moveItem,
  placeItem,
  removeItem,
  saveCabinLayout,
  validateLayout,
  type CabinEditResult,
  type CabinLayout,
} from '../systems/cabinLayout';
import {
  CabinVisitController,
  type CabinVisitState,
} from '../systems/cabinVisit';

export const EMITTER_UPDATE_INTERVAL_MS = 100;
export const FOOTSTEP_CHECK_INTERVAL_MS = 40;

export interface PomoEffectTargets {
  player?: {
    celebrate?: () => void;
  };
  atmosphere?: {
    setVignette?: (enabled: boolean) => void;
    pulseGlow?: () => void;
  };
}

export function applyPomoPhaseEffects(
  prevBadge: PomoBadge,
  nextBadge: PomoBadge,
  targets: PomoEffectTargets
): void {
  if (nextBadge === 'focus') {
    targets.atmosphere?.setVignette?.(true);
  } else {
    targets.atmosphere?.setVignette?.(false);
  }

  // on focus → break: celebrate(), pulseGlow(), vignette off
  if (prevBadge === 'focus' && nextBadge === 'break') {
    targets.player?.celebrate?.();
    targets.atmosphere?.pulseGlow?.();
  }
}

export interface LoadMapOptions {
  mapId?: string;
  targetDoorId?: string;
  repositionPlayer?: boolean;
}

/** Anyone drawn as a character in the world: lit, shadowed, reflected and leaving tracks like a player. */
export interface SceneCharacter {
  x: number;
  y: number;
  action: PlayerAction;
  destroyed: boolean;
  visible: boolean;
  baseSprite: Sprite;
  /** Under the waterline: no cast shadow or reflection of the whole body. */
  submerged?: boolean;
  /** How the water mirrors them, when it isn't simply their base sprite. */
  waterReflector?(): WaterReflector<Sprite>;
  setShadowStyle?(style: ShadowStyle): void;
  setLightTint?(tint: number): void;
}

/** What director mode (src/director) plugs in to run the world with no local player, session or network. */
export interface DirectorHooks {
  /** The size of the picture in pixels, independent of the window. */
  output: { w: number; h: number };
  /** Called every frame before the world is drawn: place the cast and the camera. */
  frame(nowMs: number, dtSec: number): void;
  characters(): Iterable<[string, SceneCharacter]>;
}

export class GameEngine {
  public app!: Application;
  public worldContainer!: Container;
  public layers!: WorldLayers;
  public camera!: Camera;
  public currentMapId: string = 'starter';
  public parsedMap!: ParsedTiledMap;
  public mapRenderer!: TiledMapRenderer;
  public atmosphere!: Atmosphere;
  public npcManager?: NpcManager;
  public player!: LocalPlayer;
  public fastTravelSystem!: FastTravelSystem;
  public transport?: TransportAdapter;
  private pendingTransport?: TransportAdapter;
  public netSync?: NetSync;
  public isDebug = false;
  private director?: DirectorHooks;

  public isDecorating = false;
  public selectedDecorAssetId: string | null = null;
  public cabinLayout: CabinLayout = createEmptyCabinLayout();
  public cabinVisit?: CabinVisitController;
  private cabinPropSprites: Sprite[] = [];
  private cabinShadowCasters: SilhouetteCaster<Sprite>[] = [];
  private cabinGridOverlay?: Graphics;

  public isSpectator = false;
  public spectatorParams: SpectatorParams = parseSpectatorParams('');
  public spectatorCycle?: SpectatorCycleController;
  public isOverlayVisible = false;

  private currentBiome: BiomeId = 'forest';
  private keysPressed = new Set<string>();
  private lastTickMs = Date.now();
  private updateIntervalId: any = null;
  private footstepIntervalId: ReturnType<typeof setInterval> | null = null;
  private footsteps = new FootstepTracker();
  private rustles = new RustleTracker();
  private unsubBiomeChanged?: () => void;
  private unsubPlayerSat?: () => void;
  private unsubPomoCompleted?: () => void;
  private unsubPomo?: () => void;
  private unsubProgress?: () => void;
  private unsubPrefs?: () => void;
  private keydownListener?: (e: KeyboardEvent) => void;

  constructor() {
    this.camera = new Camera();
    try {
      this.parsedMap = parseTiledMap(generateStarterMap());
    } catch {}
  }

  public attachSpectatorHotkeys(): void {
    if (typeof window === 'undefined' || this.keydownListener) return;
    this.keydownListener = (e: KeyboardEvent) => {
      this.handleKeyDown(e);
    };
    window.addEventListener('keydown', this.keydownListener);
  }

  public detachSpectatorHotkeys(): void {
    if (this.keydownListener && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.keydownListener);
      this.keydownListener = undefined;
    }
  }

  public handleKeyDown(
    e: KeyboardEvent | { key: string; target?: any; preventDefault?: () => void }
  ): void {
    if (!this.isSpectator) return;
    const target = (e as any)?.target;
    if (target) {
      const tag = target.tagName ? target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || target.isContentEditable) {
        return;
      }
    }
    if (isInputFocused()) return;

    const key = e.key;
    if (key === 'F1') {
      e.preventDefault?.();
      this.setSpectatorBiome('forest');
    } else if (key === 'F2') {
      e.preventDefault?.();
      this.setSpectatorBiome('lake');
    } else if (key === 'F3') {
      e.preventDefault?.();
      this.setSpectatorBiome('pub');
    } else if (key === 'h' || key === 'H') {
      e.preventDefault?.();
      this.toggleOverlay();
    }
  }

  public toggleOverlay(): boolean {
    this.isOverlayVisible = !this.isOverlayVisible;
    gameEvents.emit('toggleOverlay', {});
    return this.isOverlayVisible;
  }

  private createAtmosphereForMap(parsed: ParsedTiledMap): Atmosphere {
    const isInterior = this.currentMapId === 'cabin';
    const interiorCenter = isInterior
      ? {
          x: (parsed.width * (parsed.tileWidth || TILE_SIZE)) / 2,
          y: (parsed.height * (parsed.tileHeight || TILE_SIZE)) / 2,
        }
      : undefined;
    const atmosphere = new Atmosphere(this.layers.atmosphereLayer, parsed.campfires, {
      lights: this.mapRenderer?.lights ?? [],
      canopies: this.mapRenderer?.canopyAnchors ?? [],
      waterTiles: this.mapRenderer?.waterTiles ?? [],
      mistAnchors: this.mapRenderer?.mistAnchors ?? [],
      chimneys: this.mapRenderer?.chimneys ?? [],
      waterReflectionContainer: this.mapRenderer?.waterReflectionContainer,
      isInterior,
      interiorCenter,
      timeOfDay: StorageManager.get().timeOfDay,
      weather: StorageManager.get().weather,
    });
    atmosphere.setBiome(this.currentBiome);
    audioEngine.setInterior(isInterior);
    return atmosphere;
  }

  public setTimeOfDay(setting: TimeOfDaySetting): void {
    StorageManager.update({ timeOfDay: setting });
    this.atmosphere?.setTimeOfDay(setting);
  }

  public setWeather(setting: WeatherSetting): void {
    StorageManager.update({ weather: setting });
    this.atmosphere?.setWeather(setting);
    audioEngine.setWeather(setting);
  }

  public setSpectatorBiome(biome: BiomeId): void {
    this.currentBiome = biome;
    this.atmosphere?.setBiome(biome);
    audioEngine.setBiome(biome);
    gameEvents.emit('biomeChanged', { biome });

    if (!this.parsedMap) {
      try {
        this.parsedMap = parseTiledMap(generateStarterMap());
      } catch {}
    }
    const focus = this.parsedMap?.cameraFoci?.find((f) => f.biome === biome);
    if (focus) {
      this.camera.target = focus;
      this.camera.lookAt(focus.x, focus.y);
    }
  }

  private handleBiomeEntered(biome: BiomeId): void {
    this.currentBiome = biome;
    this.atmosphere?.setBiome(biome);
    const catalog = assetLoader.getCatalog();
    const toast = handleBiomeDiscovery(biome, {
      catalog,
      store: defaultProgressStore,
    });
    if (toast) {
      gameEvents.emit('biomeDiscovered', { biome, toast });
      processAchievementEvent(
        {
          kind: 'biomeDiscovered',
          biome,
          catalogBiomes: catalog?.biomes.map((b) => b.id),
          totalBiomes: catalog?.biomes.length,
        },
        {
          catalog,
          store: defaultProgressStore,
          events: gameEvents,
        }
      );
    }
  }

  public async setupSession(params?: SpectatorParams): Promise<void> {
    const p =
      params ??
      parseSpectatorParams(
        typeof window !== 'undefined' ? window.location?.search : undefined
      );
    this.spectatorParams = p;
    this.isSpectator = p.spectator;
    this.isOverlayVisible = p.overlay;

    // Clean up any existing session
    if (this.spectatorCycle) {
      this.spectatorCycle.destroy();
      this.spectatorCycle = undefined;
    }
    this.detachSpectatorHotkeys();
    if (this.unsubBiomeChanged) {
      this.unsubBiomeChanged();
      this.unsubBiomeChanged = undefined;
    }
    if (this.unsubPlayerSat) {
      this.unsubPlayerSat();
      this.unsubPlayerSat = undefined;
    }
    if (this.unsubPomoCompleted) {
      this.unsubPomoCompleted();
      this.unsubPomoCompleted = undefined;
    }
    if (this.unsubPomo) {
      this.unsubPomo();
      this.unsubPomo = undefined;
    }
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = undefined;
    }
    if (this.cabinVisit) {
      this.cabinVisit.destroy();
      this.cabinVisit = undefined;
    }
    if (this.netSync) {
      this.netSync.destroy();
      this.netSync = undefined;
    }
    if (this.transport && this.transport !== this.pendingTransport) {
      this.transport.disconnect();
      this.transport = undefined;
    }
    if (this.player) {
      this.player.destroy();
      this.player = undefined as any;
    }

    if (this.isSpectator) {
      if (this.pendingTransport) {
        this.pendingTransport.disconnect();
        this.pendingTransport = undefined;
      }
      this.attachSpectatorHotkeys();

      // Audio: on load, call AudioEngine.unlockNow() (OBS allows autoplay)
      audioEngine.unlockNow().catch((err) => {
        console.warn('[GameEngine] unlockNow error:', err);
      });

      // Camera: park on camera_focus for the biome
      this.setSpectatorBiome(this.spectatorParams.biome);

      // Spectator stream-cycle controller
      this.spectatorCycle = new SpectatorCycleController({
        focusMin: this.spectatorParams.focusMin,
        breakMin: this.spectatorParams.breakMin,
        effects: {
          setVignette: (on) => this.atmosphere?.setVignette(on),
          pulseGlow: () => this.atmosphere?.pulseGlow(),
          scheduleChime: (endsAtMs) => audioEngine.scheduleChime(endsAtMs),
        },
      });

      // Read-only spectator transport
      this.transport = createTransport('?room=public&spectator=1');
      await this.transport.connect();
      this.netSync = new NetSync(this.transport, {
        layers: this.layers,
        worldUiLayer: this.layers?.worldUiLayer,
        entityLayer: this.layers?.entityLayer,
        hideNames: this.spectatorParams.hideNames,
      });
    } else {
      defaultFastTravelSystem.setMap(this.parsedMap);
      this.player = new LocalPlayer(
        this.parsedMap,
        this.camera,
        this.layers
      );
      this.player.onMapDoorEnter = (door) => {
        if (door.targetMap) {
          void this.loadMap(door.targetMap, {
            targetDoorId: door.targetDoorId || undefined,
          });
        }
      };
      defaultFastTravelSystem.setPlayer(this.player);
      this.fastTravelSystem = defaultFastTravelSystem;
      this.player.fastTravelSystem = defaultFastTravelSystem;

      this.cabinVisit = new CabinVisitController({
        getCatalog: () => assetLoader.getCatalog(),
        getLocalUnlocked: () => progressStore.get().unlockedMaterials,
        getLocalName: () =>
          this.player?.assignedName ??
          this.player?.avatar?.playerName ??
          StorageManager.get().profile.name,
        onLayoutChange: (layout) => {
          this.cabinLayout = layout;
          if (this.currentMapId === 'cabin') {
            this.renderCabinProps();
          }
          gameEvents.emit('cabinLayoutChanged', { items: layout.items });
        },
        onVisitStateChange: (state) => {
          if (!state.canLocalDecorate && this.isDecorating) {
            this.setDecoratingMode(false);
          }
          gameEvents.emit('cabinVisitChanged', {
            role: state.role,
            mode: state.mode,
            hostUnlockedIds: state.hostUnlockedIds,
            hostName: state.hostName,
          });
        },
      });
      this.cabinLayout = this.cabinVisit.getActiveLayout();

      this.unsubProgress = progressStore.subscribe(() => {
        this.cabinVisit?.notifyHostUnlocksChanged();
      });

      this.handleBiomeEntered(this.player.biome);

      this.unsubBiomeChanged = gameEvents.on('biomeChanged', ({ biome }) => {
        this.handleBiomeEntered(biome);
      });

      this.unsubPlayerSat = gameEvents.on('playerSat', ({ biome, raining }) => {
        const isRaining = raining ?? this.atmosphere?.isRaining() ?? false;
        processAchievementEvent(
          { kind: 'sat', biome, raining: isRaining },
          {
            catalog: assetLoader.getCatalog(),
            store: defaultProgressStore,
            events: gameEvents,
          }
        );
      });

      this.unsubPomoCompleted = gameEvents.on(
        'pomodoroCompleted',
        ({ biome: eventBiome, discoveredInSession }) => {
          const biome = eventBiome ?? this.player?.biome ?? this.currentBiome;
          const isNewBiome =
            discoveredInSession ??
            defaultProgressStore.isBiomeDiscoveredInSession(biome);
          processAchievementEvent(
            {
              kind: 'pomodoroCompleted',
              biome,
              discoveredInSession: isNewBiome,
            },
            {
              catalog: assetLoader.getCatalog(),
              store: defaultProgressStore,
              events: gameEvents,
            }
          );
        }
      );

      // Initial Pomodoro sync and event subscription
      const initialBadge = pomodoroController.localBadge();
      if (initialBadge === 'focus') {
        this.atmosphere?.setVignette(true);
      }

      let prevBadge: PomoBadge = initialBadge;
      this.unsubPomo = gameEvents.on('pomoPhaseChanged', ({ phase }) => {
        applyPomoPhaseEffects(prevBadge, phase, {
          player: this.player,
          atmosphere: this.atmosphere,
        });
        prevBadge = phase;
      });

      // Transport & NetSync setup
      if (this.pendingTransport) {
        this.transport = this.pendingTransport;
        this.pendingTransport = undefined;
      } else {
        const isLockedOnLoad =
          typeof window !== 'undefined' &&
          new URLSearchParams(window.location.search).get('locked') === '1';

        if (isLockedOnLoad) {
          this.transport = new LocalTransport();
        } else {
          this.transport = createTransport();
        }
      }
      await this.transport.connect();
      this.cabinVisit?.attachTransport(this.transport);
      this.netSync = new NetSync(this.transport, this.player, {
        layers: this.layers,
        worldUiLayer: this.layers?.worldUiLayer,
        entityLayer: this.layers?.entityLayer,
      });
    }

    this.syncAudioEmitters();
    this.startFootsteps();
  }

  private startFootsteps(): void {
    if (this.footstepIntervalId) clearInterval(this.footstepIntervalId);
    this.footstepIntervalId = setInterval(() => {
      const player = this.player;
      if (!player || !this.parsedMap) return;
      const map = this.parsedMap;
      const tx = Math.floor(player.x / map.tileWidth), ty = Math.floor(player.y / map.tileHeight);
      const tile = ty * map.width + tx;
      const pace = map.pace?.[tile] ?? 1;
      const { x, y, action, jumpEndsAtMs } = player;
      const footfall = this.footsteps.update({ x, y, action, jumpEndsAtMs, pace }, Date.now());
      if (this.rustles.update(tile, pace < 1, action, footfall)) {
        audioEngine.playRustle();
        this.mapRenderer?.rustle(tx, ty);
      }
      // grass stays down under whoever is standing in it
      this.mapRenderer?.stand(isAirborne(action) ? null : { x: tx, y: ty });
      if (!footfall) return;
      const surface = surfaceAt(map, x, y, assetLoader.getCatalog()?.assets);
      // in the water there is nothing to step on: the splash is the sound
      if (surface && action !== 'swim') audioEngine.playFootstep(surface, footfall === 'land', pace < 1);
    }, FOOTSTEP_CHECK_INTERVAL_MS);
  }

  public getListenerPosition(): { x: number; y: number } | null {
    if (this.player) {
      return { x: this.player.x, y: this.player.y };
    }
    if (this.isSpectator && this.camera?.target) {
      return { x: this.camera.target.x, y: this.camera.target.y };
    }
    if (this.camera) {
      const zoom = this.camera.zoom || 1;
      return {
        x: this.camera.x + this.camera.viewportW / (2 * zoom),
        y: this.camera.y + this.camera.viewportH / (2 * zoom),
      };
    }
    return null;
  }

  private syncAudioEmitters(): void {
    audioEngine.emitters.setGateProvider((_gate, nowMs) => this.atmosphere?.getFireSoundLevel(nowMs) ?? 1);
    void audioEngine.syncMapEmitters(this.parsedMap);
    const pos = this.getListenerPosition();
    if (pos) {
      audioEngine.emitters.updateListener(pos.x, pos.y);
    }
    audioEngine.emitters.startTracking(
      () => this.getListenerPosition(),
      EMITTER_UPDATE_INTERVAL_MS
    );
  }

  /**
   * Loads or reloads a Tiled map by manifest map id (async) or raw TiledMapJson (sync),
   * swapping renderer, collision, spawn/door entry, camera bounds, cabin props, and audio emitters.
   */
  public loadMap(mapId: string, options?: LoadMapOptions): Promise<ParsedTiledMap>;
  public loadMap(mapJson: TiledMapJson, options?: LoadMapOptions): ParsedTiledMap;
  public loadMap(
    mapOrId: string | TiledMapJson,
    options?: LoadMapOptions
  ): ParsedTiledMap | Promise<ParsedTiledMap> {
    if (typeof mapOrId === 'string') {
      return this.loadMapById(mapOrId, options);
    }
    const parsed = parseTiledMap(mapOrId);
    const mapId = options?.mapId ?? this.currentMapId;
    const reposition = options?.repositionPlayer ?? Boolean(options?.targetDoorId);
    return this.applyParsedMap(parsed, mapId, {
      ...options,
      repositionPlayer: reposition,
    });
  }

  private async loadMapById(
    mapId: string,
    options?: LoadMapOptions
  ): Promise<ParsedTiledMap> {
    let mapJson: TiledMapJson | null = null;
    const manifest = assetLoader.getManifest();
    const mapSrc = manifest?.maps?.[mapId]?.src;

    if (mapSrc && typeof fetch === 'function') {
      try {
        const res = await fetch(mapSrc);
        if (res.ok) {
          mapJson = (await res.json()) as TiledMapJson;
        }
      } catch (err) {
        console.warn(`[GameEngine] Failed to fetch map "${mapId}" from "${mapSrc}":`, err);
      }
    }

    if (!mapJson) {
      if (mapId === 'cabin') {
        mapJson = generateCabinMap();
      } else {
        mapJson = generateStarterMap();
      }
    }

    const parsed = parseTiledMap(mapJson);
    return this.applyParsedMap(parsed, mapId, {
      ...options,
      repositionPlayer: options?.repositionPlayer ?? true,
    });
  }

  private applyParsedMap(
    parsed: ParsedTiledMap,
    mapId: string,
    options?: LoadMapOptions
  ): ParsedTiledMap {
    this.currentMapId = mapId;
    this.parsedMap = parsed;

    if (mapId !== 'cabin' && this.isDecorating) {
      this.setDecoratingMode(false);
    }

    const tw = parsed.tileWidth || TILE_SIZE;
    const th = parsed.tileHeight || TILE_SIZE;
    this.camera?.setWorldBounds(parsed.width * tw, parsed.height * th);

    if (this.layers) {
      this.rebuildLayersForMap(parsed);
    }

    this.fastTravelSystem?.setMap(parsed);

    if (this.player) {
      this.player.map = parsed;
      this.player.collisionMap = {
        width: parsed.width,
        height: parsed.height,
        tileWidth: tw,
        tileHeight: th,
        collision: parsed.collision,
        paintedCollision: parsed.paintedCollision,
        boxes: parsed.boxes,
        water: parsed.water,
        pace: parsed.pace,
      };
      if (options?.repositionPlayer) {
        this.player.placeAtMapEntry(options.targetDoorId);
      } else {
        this.player.currentPath = [];
        this.player.checkBiomeChange();
      }
    }

    if (mapId === 'cabin') {
      this.cabinLayout = this.cabinVisit
        ? this.cabinVisit.syncOnEnterCabin()
        : validateLayout(
            loadCabinLayout(),
            assetLoader.getCatalog(),
            progressStore.get().unlockedMaterials
          ).layout;
      this.renderCabinProps();
      this.renderCabinGridOverlay();
    }

    void audioEngine.syncMapEmitters(parsed);
    const pos = this.getListenerPosition();
    if (pos) {
      audioEngine.emitters.updateListener(pos.x, pos.y);
    }

    gameEvents.emit('mapChanged', { mapId });
    return parsed;
  }

  private rebuildLayersForMap(parsed: ParsedTiledMap): void {
    if (!this.layers) return;

    this.atmosphere?.destroy();
    this.npcManager?.destroy();
    this.npcManager = undefined;

    this.cabinPropSprites = [];
    this.cabinShadowCasters = [];
    this.cabinGridOverlay = undefined;

    this.layers.groundLayer.removeChildren();
    this.layers.groundDecorLayer.removeChildren();
    this.layers.entityLayer.removeChildren();
    this.layers.canopyLayer.removeChildren();
    this.layers.atmosphereLayer.removeChildren();

    this.mapRenderer = renderTiledMap(parsed, this.layers, assetLoader);
    this.atmosphere = this.createAtmosphereForMap(parsed);
    this.npcManager = new NpcManager(this.layers.entityLayer, parsed, {
      isInterior: this.currentMapId === 'cabin',
      waterContainer: this.mapRenderer?.waterNpcContainer,
      ...this.birdOptions(),
    });

    if (this.player?.container) {
      this.layers.entityLayer.addChild(this.player.container);
    }
    if (this.netSync?.remotePlayers) {
      for (const rp of this.netSync.remotePlayers.values()) {
        if (!rp.destroyed) {
          this.layers.entityLayer.addChild(rp);
        }
      }
    }
  }

  /**
   * Rebuilds the map renderer (and cabin props if active) in place using the
   * current parsedMap and refreshed AssetLoader textures/metadata.
   * Preserves local player position, transport, and NetSync session.
   */
  public rebuildMapRenderer(): void {
    if (!this.parsedMap || !this.layers) return;
    this.rebuildLayersForMap(this.parsedMap);
    if (this.currentMapId === 'cabin') {
      this.renderCabinProps();
      this.renderCabinGridOverlay();
    }
  }

  /**
   * Refreshes registered biome definitions, atmosphere, and audio mix from the
   * current catalog.
   */
  public refreshBiomes(): void {
    setBiomeDefs(assetLoader.getCatalog()?.biomes ?? null);
    this.atmosphere?.setBiome(this.currentBiome);
    audioEngine.setBiome(this.currentBiome);
  }

  /**
   * Hot-reloads the current map from a map id (re-fetched with cache busting) or
   * raw JSON payload. Keeps the local player's tile if walkable in the new map,
   * otherwise moves the player to spawn. Leaves the current map intact and logs
   * a warning if the incoming payload is malformed or fails to load.
   * Never drops the transport or session.
   */
  public async hotReloadMap(mapIdOrPayload: string | unknown): Promise<boolean> {
    let raw: unknown;

    if (typeof mapIdOrPayload === 'string') {
      // The changed file matters only if it is the one the current map is loaded from
      const manifest = assetLoader.getManifest();
      if (mapIdOrPayload !== mapFileForSlot(manifest, this.currentMapId)) {
        return false;
      }
      const mapSrc =
        manifest?.maps?.[this.currentMapId]?.src ?? `/assets/maps/${this.currentMapId}.tmj`;
      const bustUrl = `${mapSrc}${mapSrc.includes('?') ? '&' : '?'}t=${Date.now()}`;
      try {
        const res = await fetch(bustUrl, { cache: 'no-store' });
        if (!res.ok) {
          console.warn(
            `[GameEngine] Hot-reload failed to fetch map "${mapIdOrPayload}" from "${mapSrc}" (HTTP ${res.status}); keeping existing map.`
          );
          return false;
        }
        raw = await res.json();
      } catch (err) {
        console.warn(
          `[GameEngine] Hot-reload failed to read map "${mapIdOrPayload}" from "${mapSrc}":`,
          err
        );
        return false;
      }
    } else {
      raw = mapIdOrPayload;
    }

    const validated = validateTiledMapJson(raw);
    if (!validated.ok) {
      console.warn(
        `[GameEngine] Malformed map payload for "${this.currentMapId}": ${validated.error}; keeping existing map.`
      );
      return false;
    }

    let parsed: ParsedTiledMap;
    try {
      parsed = parseTiledMap(validated.value);
    } catch (err) {
      console.warn(
        `[GameEngine] Failed to parse hot-reloaded map "${this.currentMapId}":`,
        err
      );
      return false;
    }

    let moveToSpawn = false;
    if (this.player) {
      const oldTw = this.parsedMap?.tileWidth || TILE_SIZE;
      const oldTh = this.parsedMap?.tileHeight || TILE_SIZE;
      const playerTileX = Math.floor(this.player.x / oldTw);
      const playerTileY = Math.floor(this.player.y / oldTh);
      const newCollisionMap = {
        width: parsed.width,
        height: parsed.height,
        tileWidth: parsed.tileWidth || TILE_SIZE,
        tileHeight: parsed.tileHeight || TILE_SIZE,
        collision: parsed.collision,
      };
      applyAssetCollision(parsed, (gid) => assetLoader.getAssetDefByGid(gid));
      moveToSpawn = isTileSolid(newCollisionMap, playerTileX, playerTileY);
    }

    this.applyParsedMap(parsed, this.currentMapId, {
      repositionPlayer: moveToSpawn,
    });
    return true;
  }

  public setDecoratingMode(enabled: boolean): boolean {
    const canDecorate = this.cabinVisit ? this.cabinVisit.canLocalDecorate() : true;
    const next = enabled && this.currentMapId === 'cabin' && canDecorate;
    if (this.isDecorating === next) return this.isDecorating;
    this.isDecorating = next;
    this.renderCabinGridOverlay();
    gameEvents.emit('cabinDecorModeChanged', {
      active: this.isDecorating,
      selectedAssetId: this.selectedDecorAssetId,
    });
    return this.isDecorating;
  }

  public setSelectedDecorAssetId(assetId: string | null): void {
    this.selectedDecorAssetId = assetId;
    gameEvents.emit('cabinDecorModeChanged', {
      active: this.isDecorating,
      selectedAssetId: this.selectedDecorAssetId,
    });
  }

  public setCabinPermissionMode(mode: CabinPermissionMode): void {
    this.cabinVisit?.setPermissionMode(mode);
  }

  public getCabinVisitState(): CabinVisitState {
    if (this.cabinVisit) {
      return this.cabinVisit.getState();
    }
    return {
      role: 'solo',
      mode: loadCabinPermissionMode(),
      layout: this.cabinLayout,
      hostUnlockedIds: [],
      hostName: null,
      canLocalDecorate: true,
    };
  }

  public placeCabinItemAtTile(tileX: number, tileY: number): CabinEditResult {
    const gx = tileX - DEFAULT_CABIN_GRID.offsetX;
    const gy = tileY - DEFAULT_CABIN_GRID.offsetY;
    if (!this.selectedDecorAssetId) {
      return { ok: false, error: 'not_placeable', layout: this.cabinLayout };
    }
    if (this.cabinVisit) {
      return this.cabinVisit.placeAtGrid(this.selectedDecorAssetId, gx, gy);
    }
    const catalog = assetLoader.getCatalog();
    const unlocked = progressStore.get().unlockedMaterials;
    const result = placeItem(
      this.cabinLayout,
      this.selectedDecorAssetId,
      gx,
      gy,
      catalog,
      unlocked
    );
    if (result.ok) {
      this.cabinLayout = result.layout;
      saveCabinLayout(this.cabinLayout);
      this.renderCabinProps();
      gameEvents.emit('cabinLayoutChanged', { items: this.cabinLayout.items });
    }
    return result;
  }

  public moveCabinItemAtTile(
    fromTileX: number,
    fromTileY: number,
    toTileX: number,
    toTileY: number
  ): CabinEditResult {
    const fromGx = fromTileX - DEFAULT_CABIN_GRID.offsetX;
    const fromGy = fromTileY - DEFAULT_CABIN_GRID.offsetY;
    const toGx = toTileX - DEFAULT_CABIN_GRID.offsetX;
    const toGy = toTileY - DEFAULT_CABIN_GRID.offsetY;
    if (this.cabinVisit) {
      return this.cabinVisit.moveAtGrid(fromGx, fromGy, toGx, toGy);
    }
    const result = moveItem(this.cabinLayout, fromGx, fromGy, toGx, toGy);
    if (result.ok) {
      this.cabinLayout = result.layout;
      saveCabinLayout(this.cabinLayout);
      this.renderCabinProps();
      gameEvents.emit('cabinLayoutChanged', { items: this.cabinLayout.items });
    }
    return result;
  }

  public removeCabinItemAtTile(tileX: number, tileY: number): CabinEditResult {
    const gx = tileX - DEFAULT_CABIN_GRID.offsetX;
    const gy = tileY - DEFAULT_CABIN_GRID.offsetY;
    if (this.cabinVisit) {
      return this.cabinVisit.removeAtGrid(gx, gy);
    }
    const result = removeItem(this.cabinLayout, gx, gy);
    if (result.ok) {
      this.cabinLayout = result.layout;
      saveCabinLayout(this.cabinLayout);
      this.renderCabinProps();
      gameEvents.emit('cabinLayoutChanged', { items: this.cabinLayout.items });
    }
    return result;
  }

  private stepCabinPixels(nowMs: number): void {
    if (this.currentMapId !== 'cabin') return;
    const items = this.cabinPropSprites.flatMap((sprite) => {
      const def = assetLoader.getAssetDef((sprite as any).assetId);
      return def?.visual.kind === 'pixels' && def.visual.frames ? [{ sprite, def, phase: 0 }] : [];
    });
    stepPixelSprites(items, nowMs);
  }

  public renderCabinProps(): void {
    if (!this.layers) return;

    for (const sprite of this.cabinPropSprites) {
      sprite.parent?.removeChild(sprite);
      sprite.destroy();
    }
    this.cabinPropSprites = [];
    this.cabinShadowCasters = [];

    if (this.currentMapId !== 'cabin') {
      this.atmosphere?.setDynamicLights([]);
      return;
    }

    const tw = this.parsedMap?.tileWidth || TILE_SIZE;
    const th = this.parsedMap?.tileHeight || TILE_SIZE;
    const cabinLights: MapLightSource[] = [];

    for (const item of this.cabinLayout.items) {
      const tileX = DEFAULT_CABIN_GRID.offsetX + item.gx;
      const tileY = DEFAULT_CABIN_GRID.offsetY + item.gy;
      const def = assetLoader.getAssetDef(item.assetId);
      const w = def?.size.w ?? tw;
      const h = def?.size.h ?? th;
      const baseY = def?.baseY ?? h;

      const texture = assetLoader.getAssetTextureSync(item.assetId);
      const sprite = new Sprite(texture);
      sprite.label = `cabin_prop_${item.assetId}_${item.gx}_${item.gy}`;
      (sprite as any).assetId = item.assetId;
      sprite.x = tileX * tw;
      sprite.y = (tileY + 1) * th - h;
      sprite.width = w;
      sprite.height = h;

      const footY = (tileY + 1) * th - (h - baseY);
      (sprite as any).footY = footY;
      sprite.zIndex = Math.round(footY);

      if (def?.visual.kind === 'png') {
        void assetLoader.getTexture(def.id).then((loadedTex) => {
          if (!sprite.destroyed) {
            sprite.texture = loadedTex;
          }
        });
      }

      this.layers.entityLayer.addChild(sprite);
      this.cabinPropSprites.push(sprite);
      cabinLights.push(...lightsForSprite(sprite, def));
      const cabinCaster = casterForSprite(sprite, def, false, tw);
      if (cabinCaster) this.cabinShadowCasters.push(cabinCaster);
    }
    this.atmosphere?.setDynamicLights(cabinLights);
  }

  private renderCabinGridOverlay(): void {
    if (!this.layers) return;
    if (this.cabinGridOverlay) {
      this.cabinGridOverlay.parent?.removeChild(this.cabinGridOverlay);
      this.cabinGridOverlay.destroy();
      this.cabinGridOverlay = undefined;
    }
    if (!this.isDecorating || this.currentMapId !== 'cabin') return;

    const tw = this.parsedMap?.tileWidth || TILE_SIZE;
    const th = this.parsedMap?.tileHeight || TILE_SIZE;
    const g = new Graphics();
    g.label = 'cabinGridOverlay';

    const startX = DEFAULT_CABIN_GRID.offsetX * tw;
    const startY = DEFAULT_CABIN_GRID.offsetY * th;
    const totalW = DEFAULT_CABIN_GRID.width * tw;
    const totalH = DEFAULT_CABIN_GRID.height * th;

    for (let x = 0; x <= DEFAULT_CABIN_GRID.width; x++) {
      g.moveTo(startX + x * tw, startY)
        .lineTo(startX + x * tw, startY + totalH)
        .stroke({ color: ART_PALETTE.swatch.cream, alpha: 0.25, width: 1 });
    }
    for (let y = 0; y <= DEFAULT_CABIN_GRID.height; y++) {
      g.moveTo(startX, startY + y * th)
        .lineTo(startX + totalW, startY + y * th)
        .stroke({ color: ART_PALETTE.swatch.cream, alpha: 0.25, width: 1 });
    }

    this.layers.groundDecorLayer.addChild(g);
    this.cabinGridOverlay = g;
  }

  /** Where birds fly and perch, and how they are heard: quieter the further off they are. */
  private birdOptions(): Pick<NpcManagerOptions, 'overheadContainer' | 'onCall'> {
    return {
      overheadContainer: this.layers?.canopyLayer,
      onCall: ({ call, x, y }) => {
        const ear = this.player ?? this.camera;
        const loudness = 1 - Math.hypot(x - ear.x, y - ear.y) / 360;
        if (loudness > 0) audioEngine.playBirdCall(call, loudness);
      },
    };
  }

  public async init(canvasContainer?: HTMLElement, director?: DirectorHooks): Promise<Application> {
    this.director = director;
    // 1. Ensure nearest neighbor scaleMode
    setupPixi();

    // 2. Load manifest and catalog
    const [manifest, catalog] = await Promise.all([
      assetLoader.loadManifest().catch((err) => {
        console.warn('Initial manifest load failed, using fallbacks:', err);
        return null;
      }),
      assetLoader.loadCatalog().catch((err) => {
        console.warn('Initial catalog load failed, using fallbacks:', err);
        return null;
      }),
    ]);
    setBiomeDefs(catalog?.biomes ?? null);

    // 3. Initialize Pixi Application:
    // antialias:false, roundPixels:true, resolution matches the display so that
    // every art pixel covers a whole number of device pixels, resizes with window
    this.app = new Application();
    // a director's picture is exactly the video's pixels; the page only scales it to fit
    const resolution = director ? 1 : devicePixelRatioNow();

    await this.app.init({
      antialias: false,
      roundPixels: true,
      resolution,
      ...(director
        ? { width: director.output.w, height: director.output.h }
        : { resizeTo: typeof window !== 'undefined' ? window : undefined }),
      backgroundColor: ART_PALETTE.foliage.deep,
      autoDensity: !director,
    });

    if (canvasContainer) {
      canvasContainer.prepend(this.app.canvas);
    } else if (typeof document !== 'undefined') {
      document.body.prepend(this.app.canvas);
    }

    // 4. World container and layers
    this.worldContainer = new Container();
    this.worldContainer.label = 'worldContainer';
    this.app.stage.addChild(this.worldContainer);
    this.layers = createWorldLayers(this.worldContainer);

    // 5. Load and parse starter map
    let mapJson: any = null;
    const mapSrc = manifest?.maps?.starter?.src;
    if (mapSrc) {
      try {
        const res = await fetch(mapSrc);
        if (res.ok) {
          mapJson = await res.json();
        }
      } catch (err) {
        console.warn(`Failed to fetch map from "${mapSrc}":`, err);
      }
    } else {
      assetLoader.warnOnce(
        'map:starter',
        '[GameEngine] Missing maps.starter.src in manifest; falling back to procedural starter map.'
      );
    }

    if (!mapJson) {
      // Fallback: dynamic generation if fetch fails
      mapJson = generateStarterMap();
    }

    this.parsedMap = parseTiledMap(mapJson);
    this.mapRenderer = renderTiledMap(
      this.parsedMap,
      this.layers,
      assetLoader
    );

    // 6. Camera setup
    this.camera = new Camera();
    const initW = director?.output.w ?? (typeof window !== 'undefined' ? window.innerWidth : 800);
    const initH = director?.output.h ?? (typeof window !== 'undefined' ? window.innerHeight : 600);
    this.camera.updateViewport(initW, initH);

    // 7. Atmosphere & NPC setup
    this.atmosphere = this.createAtmosphereForMap(this.parsedMap);
    this.npcManager?.destroy();
    this.npcManager = new NpcManager(this.layers.entityLayer, this.parsedMap, {
      isInterior: this.currentMapId === 'cabin',
      waterContainer: this.mapRenderer?.waterNpcContainer,
      ...this.birdOptions(),
    });
    this.unsubPrefs?.();
    // in director mode the scene owns the sky, not the player's settings
    this.unsubPrefs = director
      ? undefined
      : StorageManager.subscribe((prefs) => {
          this.atmosphere?.setTimeOfDay(prefs.timeOfDay);
          this.atmosphere?.setWeather(prefs.weather);
        });

    if (director) {
      this.lastTickMs = Date.now();
      this.app.ticker.add(() => this.tick());
      return this.app;
    }

    // 8. LocalPlayer / Spectator session setup
    await this.setupSession();

    // Tap / Click-to-walk on canvas
    this.app.canvas.addEventListener('pointerdown', (e: PointerEvent) => {
      if (this.isDebug || this.isSpectator || !this.player) return;
      if (Date.now() - this.player.lastPromptInteractTime < 200) return;

      const rect = this.app.canvas.getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const worldX = screenX / this.camera.zoom + this.camera.snappedX;
      const worldY = screenY / this.camera.zoom + this.camera.snappedY;

      // If near a seat and tapped directly on the seat/prompt, sit on it
      const seat = this.player.getNearestSeat(TILE_SIZE * 1.5);
      if (
        seat &&
        this.player.action !== 'sit' &&
        Math.hypot(
          worldX - (seat.x + TILE_SIZE / 2),
          worldY - (seat.y + TILE_SIZE / 2)
        ) <= TILE_SIZE
      ) {
        this.player.tapSeat(seat);
        return;
      }

      const tw = this.parsedMap.tileWidth || TILE_SIZE;
      const th = this.parsedMap.tileHeight || TILE_SIZE;
      const tileX = Math.floor(worldX / tw);
      const tileY = Math.floor(worldY / th);

      if (this.currentMapId === 'cabin' && this.isDecorating) {
        if (e.button === 2 || !this.selectedDecorAssetId) {
          this.removeCabinItemAtTile(tileX, tileY);
        } else {
          const res = this.placeCabinItemAtTile(tileX, tileY);
          if (!res.ok && res.error === 'occupied') {
            this.removeCabinItemAtTile(tileX, tileY);
          }
        }
        return;
      }

      this.player.walkToTile(tileX, tileY);
    });

    // 9. Debug mode setup (?debug=1)
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      this.isDebug = params.get('debug') === '1';

      if (this.isDebug) {
        window.addEventListener('keydown', (e) => {
          if (
            e.key === 'ArrowUp' ||
            e.key === 'ArrowDown' ||
            e.key === 'ArrowLeft' ||
            e.key === 'ArrowRight'
          ) {
            this.keysPressed.add(e.key);
          }
        });

        window.addEventListener('keyup', (e) => {
          this.keysPressed.delete(e.key);
        });
      }

      window.addEventListener('resize', () => {
        this.app.renderer.resolution = devicePixelRatioNow();
        this.app.renderer.resize(window.innerWidth, window.innerHeight);
        this.camera.updateViewport(window.innerWidth, window.innerHeight);
      });
    }

    // 10. Start main loop with wall-clock time
    this.lastTickMs = Date.now();
    this.app.ticker.add(() => {
      this.tick();
    });

    return this.app;
  }

  /** Director mode: change the size of the picture. */
  public setOutputSize(w: number, h: number): void {
    if (!this.director) return;
    this.director.output = { w, h };
    this.app?.renderer.resize(w, h);
    this.camera.updateViewport(w, h);
  }

  /** Director mode: light and sound of a biome, without moving the camera. */
  public setBiomeLook(biome: BiomeId): void {
    this.currentBiome = biome;
    this.atmosphere?.setBiome(biome);
    audioEngine.setBiome(biome);
  }

  /** Director mode: start the map's critters over. */
  public rebuildCritters(): void {
    if (!this.parsedMap || !this.layers) return;
    this.npcManager?.destroy();
    this.npcManager = new NpcManager(this.layers.entityLayer, this.parsedMap, {
      isInterior: this.currentMapId === 'cabin',
      waterContainer: this.mapRenderer?.waterNpcContainer,
      ...this.birdOptions(),
    });
  }

  /** Start the map's positional sounds, listened to from the camera. Director mode calls this once audio is unlocked. */
  public startWorldAudio(): void {
    this.syncAudioEmitters();
  }

  /** Everyone in the world besides the local player: network peers, and the director's cast. */
  private *characters(): Generator<[string, SceneCharacter]> {
    for (const [peerId, rp] of this.netSync?.remotePlayers.entries() ?? []) {
      if (!rp.destroyed) yield [`remote:${peerId}`, rp];
    }
    for (const [id, c] of this.director?.characters() ?? []) {
      if (!c.destroyed && c.visible) yield [`cast:${id}`, c];
    }
  }

  public tick(): void {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickMs) / 1000);
    this.lastTickMs = now;

    // Sync camera viewport size
    if (this.director) {
      this.director.frame(now, dt);
    } else if (typeof window !== 'undefined') {
      if (
        this.camera.viewportW !== window.innerWidth ||
        this.camera.viewportH !== window.innerHeight
      ) {
        this.camera.updateViewport(window.innerWidth, window.innerHeight);
      }
    }

    if (this.isSpectator && this.camera.target) {
      this.camera.lookAt(this.camera.target.x, this.camera.target.y);
    }

    // Update player (simulation, collision, biomes, doors, seats, camera follow)
    if (this.player) {
      this.player.update(dt);
    }

    // Free-pan debug camera (arrow keys) behind ?debug=1 overrides camera
    if (this.isDebug && this.keysPressed.size > 0) {
      const PAN_SPEED = 480; // px/s
      if (this.keysPressed.has('ArrowLeft')) {
        this.camera.x -= PAN_SPEED * dt;
      }
      if (this.keysPressed.has('ArrowRight')) {
        this.camera.x += PAN_SPEED * dt;
      }
      if (this.keysPressed.has('ArrowUp')) {
        this.camera.y -= PAN_SPEED * dt;
      }
      if (this.keysPressed.has('ArrowDown')) {
        this.camera.y += PAN_SPEED * dt;
      }
      this.camera.clamp();
    }

    // Camera transform applied to worldContainer
    // Scaled by camera.zoom, translated by -camera.snappedX * camera.zoom for crisp pixels with zero seams
    const zoom = this.camera.zoom;
    this.worldContainer.scale.set(zoom, zoom);
    this.worldContainer.position.set(
      -this.camera.snappedX * zoom,
      -this.camera.snappedY * zoom
    );

    // Update NPCs (before mapRenderer.update so entityLayer Y-sorts NPCs with trees & players)
    if (this.npcManager && this.atmosphere) {
      const players: NpcPlayerSample[] = [];
      if (this.player) {
        players.push({
          x: this.player.x,
          y: this.player.y,
          speed: Math.hypot(this.player.velocity.x, this.player.velocity.y),
          action: this.player.action,
        });
      }
      for (const [, rp] of this.characters()) {
        players.push({
          x: rp.x,
          y: rp.y,
          speed: rp.action === 'run' ? 95 : rp.action === 'walk' ? 40 : 0,
          action: rp.action,
        });
      }
      const npcLights = this.npcManager.update({
        nowMs: now,
        dayNight: this.atmosphere.getDayNightState(now),
        isRaining: this.atmosphere.isRaining(),
        soak: this.atmosphere.wetness.soak,
        isInterior: this.atmosphere.isInterior,
        players,
      });
      this.atmosphere.setTransientLights(npcLights);
    }

    // Update map animations (water frame swap, trees, bushes, grass & flora sway with occasional wind gusts)
    const windProfile = this.atmosphere?.getWindProfile?.(now);
    const isInteriorNow = this.atmosphere?.isInterior ?? false;
    this.mapRenderer?.setViewer(this.player ? { x: this.player.x, y: this.player.y } : null);
    this.mapRenderer?.update(now, windProfile, isInteriorNow, this.atmosphere?.wetness.soak ?? 0);
    // thunder follows the lightning by how far off the strike was; indoors it is muffled
    if (this.atmosphere) {
      for (const t of this.atmosphere.consumeThunder(now)) audioEngine.playThunder(t.loudness, t.rumbleSec, isInteriorNow);
    }
    this.stepCabinPixels(now);

    // Update atmosphere (true 2D lightmap illumination, cloud shadows, mist, smoke, reflections, motes, moths)
    this.atmosphere?.update(this.camera, now, this.app?.renderer);
    if (this.atmosphere) {
      const dayNightNow = this.atmosphere.getDayNightState(now);
      const shadow = this.atmosphere.currentShadowStyle;
      this.mapRenderer?.setShadowStyle?.(shadow);
      this.mapRenderer?.updateDuskSprites?.(dayNightNow, this.atmosphere.isInterior, now, this.atmosphere.getFireVitality());
      if (this.player?.avatar) {
        this.player.avatar.setShadowStyle?.(shadow);
        this.player.avatar.setLightTint?.(
          this.atmosphere.getCharacterLightTint(this.player.x, this.player.y, now)
        );
      }

      // Project live directional sun shadows + 360° campfire/point-light shadows for chairs, props, trees & players
      if (this.mapRenderer?.updateCastShadows) {
        const dayNight = this.atmosphere.getDayNightState(now);
        const view = {
          x: this.camera.snappedX,
          y: this.camera.snappedY,
          w: this.camera.viewportW / this.camera.zoom,
          h: this.camera.viewportH / this.camera.zoom,
        };
        const casters: SilhouetteCaster<Sprite>[] = [...(this.mapRenderer.shadowCasters ?? []), ...this.cabinShadowCasters];
        if (this.player?.avatar?.baseSprite && !this.player.avatar.submerged) {
          const base = this.player.avatar.baseSprite;
          casters.push({
            source: base,
            footX: this.player.x,
            footY: this.player.y,
            anchorX: base.anchor.x,
            anchorY: base.anchor.y,
            flipX: base.scale.x < 0 ? -1 : 1,
            liftPx: Math.max(0, -base.y),
            kind: 'character',
          });
        }
        for (const [, rp] of this.characters()) {
          rp.setShadowStyle?.(shadow);
          rp.setLightTint?.(this.atmosphere.getCharacterLightTint(rp.x, rp.y, now));
          const rpBase = rp.baseSprite;
          if (rpBase && !rp.submerged) {
            casters.push({
              source: rpBase,
              footX: rp.x,
              footY: rp.y,
              anchorX: rpBase.anchor.x,
              anchorY: rpBase.anchor.y,
              flipX: rpBase.scale.x < 0 ? -1 : 1,
              liftPx: Math.max(0, -rpBase.y),
              kind: 'character',
            });
          }
        }
        const nightFactor = Math.min(1, dayNight.fireflyAlpha + this.atmosphere.currentWeatherDarkness * 0.45);
        const shadows = projectDominantSilhouettes(casters, {
          sun: dayNight.sun,
          weatherDarkness: this.atmosphere.currentWeatherDarkness,
          isInterior: this.atmosphere.isInterior,
          lights: this.atmosphere.currentPointLightSources,
          nightFactor,
          view,
        });
        this.mapRenderer.updateCastShadows(shadows);

        // Update lively river/lake layer: rippled upside-down reflections (riverside props + live players),
        // bridge under-shadow & eddies, downstream leaves, rain ripples, sunlit sparkles & gliding fish
        if (this.mapRenderer.updateWater) {
          const dynamicReflectors: WaterReflector<Sprite>[] = [];
          if (this.player?.avatar?.baseSprite) dynamicReflectors.push(this.player.avatar.waterReflector());
          for (const [, rp] of this.characters()) {
            const rpBase = rp.baseSprite;
            if (!rpBase) continue;
            if (rp.waterReflector) {
              dynamicReflectors.push(rp.waterReflector());
              continue;
            }
            dynamicReflectors.push({
              source: rpBase,
              footX: rp.x,
              footY: rp.y,
              anchorX: rpBase.anchor.x,
              anchorY: rpBase.anchor.y,
              flipX: rpBase.scale.x < 0 ? -1 : 1,
              liftPx: Math.max(0, -rpBase.y),
              kind: 'character',
            });
          }
          this.mapRenderer.updateWater({
            dayNight,
            weatherDarkness: this.atmosphere.currentWeatherDarkness,
            isRaining: this.atmosphere.isRaining(),
            isInterior: this.atmosphere.isInterior,
            view,
            nowMs: now,
            dynamicReflectors,
          });
        }

        if (this.mapRenderer.updateGroundFx) {
          const groundPlayers: GroundPlayerSample[] = [];
          if (this.player) {
            groundPlayers.push({
              id: 'local',
              x: this.player.x,
              y: this.player.y,
              speed: Math.hypot(this.player.velocity.x, this.player.velocity.y),
              action: this.player.action,
              jumpEndsAtMs: this.player.jumpEndsAtMs,
            });
          }
          for (const [id, rp] of this.characters()) {
            groundPlayers.push({
              id,
              x: rp.x,
              y: rp.y,
              speed: rp.action === 'run' ? 95 : rp.action === 'walk' ? 40 : 0,
              action: rp.action,
            });
          }
          this.mapRenderer.updateGroundFx({
            dayNight,
            isRaining: this.atmosphere.isRaining(now),
            soak: this.atmosphere.wetness.soak,
            rainIntensity: this.atmosphere.rainLevel,
            windProfile: this.atmosphere.getWindProfile?.(now),
            isInterior: this.atmosphere.isInterior,
            view,
            nowMs: now,
            players: groundPlayers,
          });
        }
      } else {
        for (const [, rp] of this.characters()) {
          rp.setShadowStyle?.(shadow);
          rp.setLightTint?.(this.atmosphere.getCharacterLightTint(rp.x, rp.y, now));
        }
      }
    }

    // Update remote players via netSync
    this.netSync?.update(dt, now);

    // Update active emote bubbles
    updateEmoteBubbles(now);
    updateChatBubbles(now);
    updateDraftBubbles(now);

    // Update active particle bursts
    updateActiveBursts(now);
  }

  public triggerEmote(emoteId: EmoteId, now: number = Date.now()): boolean {
    return this.player?.triggerEmote(emoteId, now) ?? false;
  }

  public async setTransport(transport: TransportAdapter): Promise<void> {
    if (!this.player) {
      if (this.pendingTransport && this.pendingTransport !== transport) {
        this.pendingTransport.disconnect();
      }
      this.pendingTransport = transport;
      await transport.connect();
      return;
    }
    if (this.netSync) {
      this.netSync.destroy();
      this.netSync = undefined;
    }
    if (this.transport) {
      this.transport.disconnect();
    }
    this.transport = transport;
    await this.transport.connect();
    this.cabinVisit?.attachTransport(this.transport);
    if (this.player && this.layers) {
      this.netSync = new NetSync(this.transport, this.player, {
        layers: this.layers,
        worldUiLayer: this.layers?.worldUiLayer,
        entityLayer: this.layers?.entityLayer,
      });
    }
  }

  public async connectPublicLobby(): Promise<void> {
    if (typeof window !== 'undefined' && window.location) {
      const url = new URL(window.location.href);
      url.searchParams.set('room', 'public');
      window.history.pushState({}, '', url.toString());
    }

    if (this.transport) {
      this.transport.disconnect();
    }
    if (this.netSync) {
      this.netSync.destroy();
    }

    this.transport = createTransport('?room=public');
    await this.transport.connect();
    this.cabinVisit?.attachTransport(this.transport);
    if (this.player && this.layers) {
      this.netSync = new NetSync(this.transport, this.player, {
        layers: this.layers,
        worldUiLayer: this.layers.worldUiLayer,
        entityLayer: this.layers.entityLayer,
      });
    }
  }

  public destroy(): void {
    if (this.spectatorCycle) {
      this.spectatorCycle.destroy();
      this.spectatorCycle = undefined;
    }
    this.detachSpectatorHotkeys();
    if (this.unsubBiomeChanged) {
      this.unsubBiomeChanged();
      this.unsubBiomeChanged = undefined;
    }
    if (this.unsubPlayerSat) {
      this.unsubPlayerSat();
      this.unsubPlayerSat = undefined;
    }
    if (this.unsubPomoCompleted) {
      this.unsubPomoCompleted();
      this.unsubPomoCompleted = undefined;
    }
    if (this.unsubPomo) {
      this.unsubPomo();
      this.unsubPomo = undefined;
    }
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = undefined;
    }
    if (this.unsubPrefs) {
      this.unsubPrefs();
      this.unsubPrefs = undefined;
    }
    this.atmosphere?.destroy();
    this.npcManager?.destroy();
    this.npcManager = undefined;
    if (this.cabinVisit) {
      this.cabinVisit.destroy();
      this.cabinVisit = undefined;
    }
    if (this.updateIntervalId) {
      clearInterval(this.updateIntervalId);
      this.updateIntervalId = null;
    }
    if (this.footstepIntervalId) {
      clearInterval(this.footstepIntervalId);
      this.footstepIntervalId = null;
    }
    audioEngine.emitters.stopTracking();
    audioEngine.emitters.setGateProvider(null);
    void audioEngine.syncMapEmitters(null);
    if (this.pendingTransport) {
      this.pendingTransport.disconnect();
      this.pendingTransport = undefined;
    }
    this.netSync?.destroy();
    this.transport?.disconnect();
    this.player?.destroy();
    clearActiveBursts();
    this.app?.destroy(true, { children: true, texture: false });
  }
}

export const gameEngine = new GameEngine();
(globalThis as any).__lofiGameEngine = gameEngine;
