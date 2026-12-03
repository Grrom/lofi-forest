import { Application, Container } from 'pixi.js';
import { setupPixi } from './pixiSetup';
import { assetLoader } from './assets/AssetLoader';
import { createWorldLayers, type WorldLayers } from './layers';
import { Camera, devicePixelRatioNow } from './camera';
import {
  parseTiledMap,
  renderTiledMap,
  type ParsedTiledMap,
  type TiledMapJson,
  type TiledMapRenderer,
} from './tiled';
import { Atmosphere } from './atmosphere';
import { gameEvents } from './events';
import { LocalPlayer, isInputFocused } from '../entities/LocalPlayer';
import { updateEmoteBubbles } from '../entities/EmoteBubble';
import { FastTravelSystem, defaultFastTravelSystem } from '../systems/FastTravelSystem';
import { updateActiveBursts, clearActiveBursts } from './particles';
import type { BiomeId, EmoteId, PomoBadge } from '@lofi/shared';
import { ART_PALETTE, TILE_SIZE, parseSpectatorParams, type SpectatorParams } from '@lofi/shared';
import { pomodoroController } from '../systems/PomodoroController';
import { createTransport } from '../net/createTransport';
import { LocalTransport } from '../net/LocalTransport';
import type { TransportAdapter } from '../net/TransportAdapter';
import { NetSync } from '../net/NetSync';
import { generateStarterMap } from './starterMapData';
import { SpectatorCycleController } from '../systems/spectator';
import { audioEngine } from '../audio/AudioEngine';
import { setBiomeDefs } from '../audio/zoneMix';
import { defaultProgressStore } from '../systems/ProgressStore';
import { handleBiomeDiscovery } from '../systems/biomeDiscovery';
import { processAchievementEvent } from '../systems/achievements';

export const EMITTER_UPDATE_INTERVAL_MS = 100;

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

export class GameEngine {
  public app!: Application;
  public worldContainer!: Container;
  public layers!: WorldLayers;
  public camera!: Camera;
  public parsedMap!: ParsedTiledMap;
  public mapRenderer!: TiledMapRenderer;
  public atmosphere!: Atmosphere;
  public player!: LocalPlayer;
  public fastTravelSystem!: FastTravelSystem;
  public transport?: TransportAdapter;
  private pendingTransport?: TransportAdapter;
  public netSync?: NetSync;
  public isDebug = false;

  public isSpectator = false;
  public spectatorParams: SpectatorParams = parseSpectatorParams('');
  public spectatorCycle?: SpectatorCycleController;
  public isOverlayVisible = false;

  private currentBiome: BiomeId = 'forest';
  private keysPressed = new Set<string>();
  private lastTickMs = Date.now();
  private updateIntervalId: any = null;
  private unsubBiomeChanged?: () => void;
  private unsubPlayerSat?: () => void;
  private unsubPomoCompleted?: () => void;
  private unsubPomo?: () => void;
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
      defaultFastTravelSystem.setPlayer(this.player);
      this.fastTravelSystem = defaultFastTravelSystem;
      this.player.fastTravelSystem = defaultFastTravelSystem;

      this.currentBiome = this.player.biome;
      this.atmosphere?.setBiome(this.player.biome);

      this.unsubBiomeChanged = gameEvents.on('biomeChanged', ({ biome }) => {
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
      this.netSync = new NetSync(this.transport, this.player, {
        layers: this.layers,
        worldUiLayer: this.layers?.worldUiLayer,
        entityLayer: this.layers?.entityLayer,
      });
    }

    this.syncAudioEmitters();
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
   * Loads or reloads a Tiled map, unregistering previous map emitters
   * and registering the new map's campfires and emitter objects.
   */
  public loadMap(mapJson: TiledMapJson): ParsedTiledMap {
    const parsed = parseTiledMap(mapJson);
    this.parsedMap = parsed;

    if (this.layers) {
      this.layers.groundLayer.removeChildren();
      this.layers.groundDecorLayer.removeChildren();
      this.layers.entityLayer.removeChildren();
      this.layers.canopyLayer.removeChildren();
      this.layers.atmosphereLayer.removeChildren();

      this.mapRenderer = renderTiledMap(parsed, this.layers, assetLoader);
      this.atmosphere = new Atmosphere(this.layers.atmosphereLayer, parsed.campfires);
      this.atmosphere.setBiome(this.currentBiome);

      if (this.player?.container) {
        this.layers.entityLayer.addChild(this.player.container);
      }
    }

    this.fastTravelSystem?.setMap(parsed);

    if (this.player) {
      this.player.map = parsed;
      this.player.collisionMap = {
        width: parsed.width,
        height: parsed.height,
        tileWidth: parsed.tileWidth || TILE_SIZE,
        tileHeight: parsed.tileHeight || TILE_SIZE,
        collision: parsed.collision,
      };
    }

    void audioEngine.syncMapEmitters(parsed);
    const pos = this.getListenerPosition();
    if (pos) {
      audioEngine.emitters.updateListener(pos.x, pos.y);
    }

    return parsed;
  }

  public async init(canvasContainer?: HTMLElement): Promise<Application> {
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
    const resolution = devicePixelRatioNow();

    await this.app.init({
      antialias: false,
      roundPixels: true,
      resolution,
      resizeTo: typeof window !== 'undefined' ? window : undefined,
      backgroundColor: ART_PALETTE.foliage.deep,
      autoDensity: true,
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
    const initW = typeof window !== 'undefined' ? window.innerWidth : 800;
    const initH = typeof window !== 'undefined' ? window.innerHeight : 600;
    this.camera.updateViewport(initW, initH);

    // 7. Atmosphere setup
    this.atmosphere = new Atmosphere(
      this.layers.atmosphereLayer,
      this.parsedMap.campfires
    );

    // 8. LocalPlayer / Spectator session setup
    await this.setupSession();

    // Tap / Click-to-walk on canvas
    this.app.canvas.addEventListener('pointerdown', (e: PointerEvent) => {
      if (this.isDebug || this.isSpectator || !this.player) return;
      if (Date.now() - this.player.lastPromptInteractTime < 200) return;

      const rect = this.app.canvas.getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const worldX = screenX / this.camera.zoom + this.camera.roundedX;
      const worldY = screenY / this.camera.zoom + this.camera.roundedY;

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

  public tick(): void {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickMs) / 1000);
    this.lastTickMs = now;

    // Sync camera viewport size
    if (typeof window !== 'undefined') {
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
    // Scaled by camera.zoom, translated by -camera.roundedX * camera.zoom for crisp pixels with zero seams
    const zoom = this.camera.zoom;
    this.worldContainer.scale.set(zoom, zoom);
    this.worldContainer.position.set(
      -this.camera.roundedX * zoom,
      -this.camera.roundedY * zoom
    );

    // Update map animations (water frame swap every 500 ms)
    this.mapRenderer?.update(now);

    // Update atmosphere (glow flicker, pulse, rain, vignette)
    this.atmosphere?.update(this.camera, now);

    // Update remote players via netSync
    this.netSync?.update(dt, now);

    // Update active emote bubbles
    updateEmoteBubbles(now);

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
    if (this.updateIntervalId) {
      clearInterval(this.updateIntervalId);
      this.updateIntervalId = null;
    }
    audioEngine.emitters.stopTracking();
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
