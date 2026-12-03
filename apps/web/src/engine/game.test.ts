import { describe, it, expect, vi } from 'vitest';
import { Container } from 'pixi.js';
import { TILE_SIZE } from '@lofi/shared';
import { applyPomoPhaseEffects, EMITTER_UPDATE_INTERVAL_MS, GameEngine } from './game';
import { LocalPlayer } from '../entities/LocalPlayer';
import { audioEngine } from '../audio/AudioEngine';
import { createMockAudioContext } from '../audio/mockAudioContext';
import { generateStarterMap } from './starterMapData';
import { CABIN_MAP_HEIGHT_TILES, CABIN_MAP_WIDTH_TILES } from './cabinMapData';
import { createWorldLayers } from './layers';
import { assetLoader } from './assets/AssetLoader';
import { progressStore } from '../systems/ProgressStore';
import { CABIN_STORAGE_KEY } from '../systems/cabinLayout';
import { TrysteroTransport } from '../net/TrysteroTransport';

describe('applyPomoPhaseEffects', () => {
  it('focus -> break celebrates, pulses glow, and turns vignette off', () => {
    const celebrate = vi.fn();
    const pulseGlow = vi.fn();
    const setVignette = vi.fn();

    applyPomoPhaseEffects('focus', 'break', {
      player: { celebrate },
      atmosphere: { pulseGlow, setVignette },
    });

    expect(setVignette).toHaveBeenCalledWith(false);
    expect(celebrate).toHaveBeenCalledTimes(1);
    expect(pulseGlow).toHaveBeenCalledTimes(1);
  });

  it('break -> focus turns vignette on without celebrate or pulseGlow', () => {
    const celebrate = vi.fn();
    const pulseGlow = vi.fn();
    const setVignette = vi.fn();

    applyPomoPhaseEffects('break', 'focus', {
      player: { celebrate },
      atmosphere: { pulseGlow, setVignette },
    });

    expect(setVignette).toHaveBeenCalledWith(true);
    expect(celebrate).not.toHaveBeenCalled();
    expect(pulseGlow).not.toHaveBeenCalled();
  });

  it('none -> focus turns vignette on', () => {
    const celebrate = vi.fn();
    const pulseGlow = vi.fn();
    const setVignette = vi.fn();

    applyPomoPhaseEffects('none', 'focus', {
      player: { celebrate },
      atmosphere: { pulseGlow, setVignette },
    });

    expect(setVignette).toHaveBeenCalledWith(true);
    expect(celebrate).not.toHaveBeenCalled();
    expect(pulseGlow).not.toHaveBeenCalled();
  });

  it('focus -> none turns vignette off without celebrate or pulseGlow', () => {
    const celebrate = vi.fn();
    const pulseGlow = vi.fn();
    const setVignette = vi.fn();

    applyPomoPhaseEffects('focus', 'none', {
      player: { celebrate },
      atmosphere: { pulseGlow, setVignette },
    });

    expect(setVignette).toHaveBeenCalledWith(false);
    expect(celebrate).not.toHaveBeenCalled();
    expect(pulseGlow).not.toHaveBeenCalled();
  });
});

describe('GameEngine setupSession', () => {
  it('spectator mode creates no local avatar, parks camera on biome focus, and NetSync has no local player', async () => {
    const engine = new GameEngine();
    await engine.setupSession({
      spectator: true,
      biome: 'pub',
      hideNames: true,
      overlay: true,
      focusMin: 50,
      breakMin: 10,
    });

    expect(engine.isSpectator).toBe(true);
    expect(engine.player).toBeUndefined();
    expect(engine.camera.target).toBeDefined();
    expect(engine.camera.target?.biome).toBe('pub');
    expect((engine.netSync as any).localPlayer).toBeUndefined();

    engine.destroy();
  });

  it('normal mode creates a LocalPlayer avatar and links it to NetSync', async () => {
    const engine = new GameEngine();
    await engine.setupSession({
      spectator: false,
      biome: 'forest',
      hideNames: false,
      overlay: false,
      focusMin: 50,
      breakMin: 10,
    });

    expect(engine.isSpectator).toBe(false);
    expect(engine.player).toBeDefined();
    expect(engine.player).toBeInstanceOf(LocalPlayer);
    expect((engine.netSync as any).localPlayer).toBe(engine.player);

    engine.destroy();
  });

  it('transport passed to setTransport before setupSession is the one NetSync ends up using', async () => {
    const engine = new GameEngine();
    const mockTransport: any = {
      mode: 'p2p',
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn(),
      sendLocalState: vi.fn(),
      sendEmote: vi.fn(),
      onPlayersChange: vi.fn(() => vi.fn()),
      onEmote: vi.fn(() => vi.fn()),
      onStatusChange: vi.fn(() => vi.fn()),
    };

    await engine.setTransport(mockTransport);

    // Prior to setupSession, player is undefined, so transport is not yet set
    expect(engine.transport).toBeUndefined();

    await engine.setupSession({
      spectator: false,
      biome: 'forest',
      hideNames: false,
      overlay: false,
      focusMin: 50,
      breakMin: 10,
    });

    expect(engine.transport).toBe(mockTransport);
    expect(engine.netSync?.transport).toBe(mockTransport);
    expect(mockTransport.connect).toHaveBeenCalled();

    engine.destroy();
  });

  // Acceptance criterion:
  // "Updates run from a timer, not the ticker (test via fake timers)."
  // "Campfire objects from the parsed map (and emitter objects) register emitters... Emitters unregister when a map reloads."
  it('updates spatial emitters via setInterval rather than tick(), and unregisters emitters on map reload', async () => {
    vi.useFakeTimers();
    const mockCtx = createMockAudioContext(0);
    audioEngine.resetForTest(mockCtx);
    const engine = new GameEngine();

    try {
      await engine.setupSession({
        spectator: false,
        biome: 'forest',
        hideNames: false,
        overlay: false,
        focusMin: 50,
        breakMin: 10,
      });

      // Starter map campfires are registered
      expect(audioEngine.emitters.has('campfire_clearing')).toBe(true);
      expect(audioEngine.emitters.has('campfire_pub_fireplace')).toBe(true);

      const updateSpy = vi.spyOn(audioEngine.emitters, 'updateListener');
      engine.worldContainer = new Container();

      // Moving player and calling tick() (the Pixi ticker callback) does NOT update emitters
      engine.player.x += 64;
      engine.tick();
      expect(updateSpy).not.toHaveBeenCalled();

      // Advancing the setInterval timer DOES update emitters
      vi.advanceTimersByTime(EMITTER_UPDATE_INTERVAL_MS);
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy).toHaveBeenLastCalledWith(engine.player.x, engine.player.y);

      // Reloading a map with a different emitter unregisters previous map emitters
      const reloadedMap = generateStarterMap();
      const objLayer = reloadedMap.layers.find((l) => l.name === 'objects')!;
      objLayer.objects = objLayer.objects!.filter((o) => o.type !== 'campfire');
      objLayer.objects.push({
        id: 99,
        name: 'cabin_fireplace',
        type: 'emitter',
        x: 320,
        y: 320,
        width: 32,
        height: 32,
        properties: [{ name: 'kind', type: 'string', value: 'crackle' }],
      });

      engine.loadMap(reloadedMap);
      expect(audioEngine.emitters.has('campfire_clearing')).toBe(false);
      expect(audioEngine.emitters.has('campfire_pub_fireplace')).toBe(false);
      expect(audioEngine.emitters.has('cabin_fireplace')).toBe(true);
    } finally {
      engine.destroy();
      audioEngine.resetForTest();
      vi.useRealTimers();
    }
  });

  // Acceptance criterion:
  // "Entering the cabin door loads the cabin map and the exit returns to the starter map at the door (test)."
  it('entering the cabin door loads the cabin map and the exit returns to the starter map at the door', async () => {
    const engine = new GameEngine();
    engine.worldContainer = new Container();
    engine.layers = createWorldLayers(engine.worldContainer);
    engine.camera.updateViewport(640, 360);

    try {
      await engine.setupSession({
        spectator: false,
        biome: 'forest',
        hideNames: false,
        overlay: false,
        focusMin: 50,
        breakMin: 10,
      });

      expect(engine.currentMapId).toBe('starter');

      const cabinEntrance = engine.parsedMap.doors.find(
        (d) => d.doorId === 'cabin_entrance'
      );
      expect(cabinEntrance).toBeDefined();
      expect(cabinEntrance?.targetMap).toBe('cabin');
      expect(cabinEntrance?.targetDoorId).toBe('cabin_exit');

      // Enter the cabin entrance door on the starter map
      engine.player.enterDoor(cabinEntrance!);
      // Wait for async loadMap('cabin') triggered by onMapDoorEnter
      await vi.waitFor(() => {
        expect(engine.currentMapId).toBe('cabin');
      });

      expect(engine.parsedMap.width).toBe(CABIN_MAP_WIDTH_TILES);
      expect(engine.parsedMap.height).toBe(CABIN_MAP_HEIGHT_TILES);
      expect(engine.camera.worldWidthPx).toBe(CABIN_MAP_WIDTH_TILES * TILE_SIZE);
      expect(engine.camera.worldHeightPx).toBe(CABIN_MAP_HEIGHT_TILES * TILE_SIZE);

      const cabinExit = engine.parsedMap.doors.find(
        (d) => d.doorId === 'cabin_exit'
      );
      expect(cabinExit).toBeDefined();
      expect(cabinExit?.targetMap).toBe('starter');
      expect(cabinExit?.targetDoorId).toBe('cabin_entrance');

      // Player spawned just inside the cabin adjacent to the exit door
      const cabinPlayerTileX = Math.floor(engine.player.x / TILE_SIZE);
      const cabinPlayerTileY = Math.floor(engine.player.y / TILE_SIZE);
      expect(
        Math.abs(cabinPlayerTileX - cabinExit!.tileX) +
          Math.abs(cabinPlayerTileY - cabinExit!.tileY)
      ).toBe(1);

      // Now enter the cabin exit door to return to the starter map at the cabin door
      engine.player.enterDoor(cabinExit!);
      await vi.waitFor(() => {
        expect(engine.currentMapId).toBe('starter');
      });

      const returnedTileX = Math.floor(engine.player.x / TILE_SIZE);
      const returnedTileY = Math.floor(engine.player.y / TILE_SIZE);
      expect(
        Math.abs(returnedTileX - cabinEntrance!.tileX) +
          Math.abs(returnedTileY - cabinEntrance!.tileY)
      ).toBe(1);
    } finally {
      engine.destroy();
    }
  });

  // Review finding: remote players must remain rendered in entityLayer after cabin round trip
  it('preserves remote players in entityLayer after entering the cabin and returning to starter', async () => {
    const engine = new GameEngine();
    engine.worldContainer = new Container();
    engine.layers = createWorldLayers(engine.worldContainer);
    engine.camera.updateViewport(640, 360);

    try {
      await engine.setupSession({
        spectator: false,
        biome: 'forest',
        hideNames: false,
        overlay: false,
        focusMin: 50,
        breakMin: 10,
      });

      const stubRemote = new Container() as any;
      stubRemote.label = 'remote_peer_1';
      stubRemote.destroy = vi.fn();
      engine.layers.entityLayer.addChild(stubRemote);
      engine.netSync!.remotePlayers.set('peer-1', stubRemote);

      expect(engine.layers.entityLayer.children).toContain(stubRemote);

      const cabinEntrance = engine.parsedMap.doors.find(
        (d) => d.doorId === 'cabin_entrance'
      )!;
      engine.player.enterDoor(cabinEntrance);
      await vi.waitFor(() => {
        expect(engine.currentMapId).toBe('cabin');
      });

      const cabinExit = engine.parsedMap.doors.find(
        (d) => d.doorId === 'cabin_exit'
      )!;
      engine.player.enterDoor(cabinExit);
      await vi.waitFor(() => {
        expect(engine.currentMapId).toBe('starter');
      });

      expect(engine.layers.entityLayer.children).toContain(stubRemote);
    } finally {
      engine.destroy();
    }
  });

  // Review suggestion: entering cabin validates stored layout against catalog and unlocked materials
  it('validates stored cabin layout against catalog and unlocked materials on cabin load', async () => {
    const engine = new GameEngine();
    engine.worldContainer = new Container();
    engine.layers = createWorldLayers(engine.worldContainer);
    engine.camera.updateViewport(640, 360);

    const prevCatalog = assetLoader.getCatalog();
    const storeMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v);
      },
      removeItem: (k: string) => {
        storeMap.delete(k);
      },
      clear: () => {
        storeMap.clear();
      },
      key: () => null,
      length: 0,
    } as Storage);

    try {
      assetLoader.setCatalog({
        assets: [
          {
            schemaVersion: 1,
            id: 'flower',
            name: 'Wildflowers',
            category: 'decor',
            visual: { kind: 'procedural', generator: 'proc:flower' },
            baseY: 32,
            size: { w: 32, h: 32 },
            biomeUnlockId: 'forest',
            cabinPlaceable: true,
          },
          {
            schemaVersion: 1,
            id: 'rug',
            name: 'Rug',
            category: 'decor',
            visual: { kind: 'procedural', generator: 'proc:rug' },
            baseY: 32,
            size: { w: 32, h: 32 },
            biomeUnlockId: 'pub',
            cabinPlaceable: true,
          },
          {
            schemaVersion: 1,
            id: 'wall',
            name: 'Wall',
            category: 'prop',
            visual: { kind: 'procedural', generator: 'proc:wall' },
            baseY: 32,
            size: { w: 32, h: 32 },
            cabinPlaceable: false,
          },
        ],
        biomes: [],
        achievements: [],
        diagnostics: [],
      });

      progressStore.reset();
      progressStore.discoverBiome('forest', { unlocks: ['flower'] });

      storeMap.set(
        CABIN_STORAGE_KEY,
        JSON.stringify({
          items: [
            { assetId: 'flower', gx: 1, gy: 1 }, // unlocked + placeable -> kept
            { assetId: 'rug', gx: 2, gy: 1 }, // locked -> dropped
            { assetId: 'wall', gx: 3, gy: 1 }, // not cabinPlaceable -> dropped
          ],
        })
      );

      await engine.setupSession({
        spectator: false,
        biome: 'forest',
        hideNames: false,
        overlay: false,
        focusMin: 50,
        breakMin: 10,
      });

      await engine.loadMap('cabin');

      expect(engine.cabinLayout.items).toEqual([{ assetId: 'flower', gx: 1, gy: 1 }]);
    } finally {
      engine.destroy();
      assetLoader.setCatalog(prevCatalog);
      progressStore.reset();
      vi.unstubAllGlobals();
    }
  });

  // Acceptance criteria:
  // - Visitor edit in `look` mode is ignored and the layout is unchanged (test).
  // - Visitor edit in `decorate` mode is applied and rebroadcast.
  // - Mode change reaches a connected visitor.
  // - Visitor never persists the host's layout into their own cabin key.
  it('syncs live cabin visits over Trystero with host-controlled permissions and never persists host layout to visitor storage', async () => {
    const prevCatalog = assetLoader.getCatalog();
    const visitorStorageMap = new Map<string, string>();
    const visitorOwnRaw = JSON.stringify({
      items: [{ assetId: 'flower', gx: 0, gy: 0 }],
    });
    visitorStorageMap.set(CABIN_STORAGE_KEY, visitorOwnRaw);

    vi.stubGlobal('localStorage', {
      getItem: (k: string) => visitorStorageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        visitorStorageMap.set(k, v);
      },
      removeItem: (k: string) => {
        visitorStorageMap.delete(k);
      },
      clear: () => {
        visitorStorageMap.clear();
      },
      key: () => null,
      length: 0,
    } as Storage);

    assetLoader.setCatalog({
      assets: [
        {
          schemaVersion: 1,
          id: 'flower',
          name: 'Wildflowers',
          category: 'decor',
          visual: { kind: 'procedural', generator: 'proc:flower' },
          baseY: 32,
          size: { w: 32, h: 32 },
          cabinPlaceable: true,
        },
        {
          schemaVersion: 1,
          id: 'rug',
          name: 'Rug',
          category: 'decor',
          visual: { kind: 'procedural', generator: 'proc:rug' },
          baseY: 32,
          size: { w: 32, h: 32 },
          cabinPlaceable: true,
        },
      ],
      biomes: [],
      achievements: [],
      diagnostics: [],
    });

    const peers = new Map<
      string,
      {
        peerJoinCbs: Array<(peerId: string) => void>;
        actionReceivers: Map<string, (data: any, peerId: string) => void>;
      }
    >();
    const makeJoinRoomFn = (selfId: string) => () => {
      const entry = {
        peerJoinCbs: [] as Array<(peerId: string) => void>,
        actionReceivers: new Map<string, (data: any, peerId: string) => void>(),
      };
      peers.set(selfId, entry);
      return {
        makeAction: (actionName: string) => {
          const sendFn = (data: any, targetPeerId?: string) => {
            for (const [otherId, other] of peers.entries()) {
              if (otherId === selfId) continue;
              if (targetPeerId !== undefined && otherId !== targetPeerId) continue;
              other.actionReceivers.get(actionName)?.(data, selfId);
            }
          };
          const onReceiveFn = (cb: (data: any, peerId: string) => void) => {
            entry.actionReceivers.set(actionName, cb);
          };
          return [sendFn, onReceiveFn];
        },
        onPeerJoin: (cb: (peerId: string) => void) => {
          entry.peerJoinCbs.push(cb);
        },
        onPeerLeave: vi.fn(),
        getPeers: () => ({}),
        leave: vi.fn(),
      };
    };

    const visitorEngine = new GameEngine();
    visitorEngine.worldContainer = new Container();
    visitorEngine.layers = createWorldLayers(visitorEngine.worldContainer);
    visitorEngine.camera.updateViewport(640, 360);

    const hostTransport = new TrysteroTransport('pine-777', {
      isHost: true,
      joinRoomFn: makeJoinRoomFn('host-peer') as any,
    });
    const visitorTransport = new TrysteroTransport('pine-777', {
      isHost: false,
      joinRoomFn: makeJoinRoomFn('visitor-peer') as any,
    });

    try {
      await hostTransport.connect();
      await visitorEngine.setupSession({
        spectator: false,
        biome: 'forest',
        hideNames: false,
        overlay: false,
        focusMin: 50,
        breakMin: 10,
      });
      await visitorEngine.setTransport(visitorTransport);
      await visitorEngine.loadMap('cabin');

      // Host sends initial cabin_state (look mode) to visitor
      hostTransport.sendCabinState(
        {
          mode: 'look',
          layout: { items: [{ assetId: 'rug', gx: 4, gy: 4 }] },
          unlocked: ['rug'],
        },
        'visitor-peer'
      );

      expect(visitorEngine.cabinLayout.items).toEqual([
        { assetId: 'rug', gx: 4, gy: 4 },
      ]);
      expect(visitorEngine.setDecoratingMode(true)).toBe(false);
      // Visitor storage was never touched
      expect(visitorStorageMap.get(CABIN_STORAGE_KEY)).toBe(visitorOwnRaw);

      // Mode change reaches connected visitor immediately
      hostTransport.sendCabinMode({ mode: 'decorate' });
      expect(visitorEngine.getCabinVisitState().mode).toBe('decorate');
      expect(visitorEngine.setDecoratingMode(true)).toBe(true);

      // Host switches back to look -> visitor decorating mode exits immediately
      hostTransport.sendCabinMode({ mode: 'look' });
      expect(visitorEngine.getCabinVisitState().mode).toBe('look');
      expect(visitorEngine.isDecorating).toBe(false);

      // Visitor storage key still holds only the visitor's own cabin layout
      expect(visitorStorageMap.get(CABIN_STORAGE_KEY)).toBe(visitorOwnRaw);
    } finally {
      visitorEngine.destroy();
      hostTransport.disconnect();
      assetLoader.setCatalog(prevCatalog);
      progressStore.reset();
      vi.unstubAllGlobals();
    }
  });
});
