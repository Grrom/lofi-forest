import { describe, it, expect, vi } from 'vitest';
import type { AssetDef, CatalogIndex } from '@lofi/shared';
import { TrysteroTransport } from '../net/TrysteroTransport';
import {
  CABIN_STORAGE_KEY,
  saveCabinLayout,
  loadCabinLayout,
  loadCabinPermissionMode,
} from './cabinLayout';
import { CabinVisitController } from './cabinVisit';

function makeAsset(overrides: Partial<AssetDef> & { id: string }): AssetDef {
  return {
    schemaVersion: 1,
    name: overrides.id,
    category: 'decor',
    visual: { kind: 'procedural', generator: `proc:${overrides.id}` },
    baseY: 32,
    size: { w: 32, h: 32 },
    cabinPlaceable: true,
    ...overrides,
  };
}

const sampleCatalog: CatalogIndex = {
  assets: [
    makeAsset({ id: 'flower', name: 'Wildflowers' }),
    makeAsset({ id: 'rug', name: 'Rug' }),
    makeAsset({ id: 'bench', name: 'Bench', category: 'seat' }),
    makeAsset({ id: 'wall', name: 'Wall', category: 'prop', cabinPlaceable: false }),
  ],
  biomes: [],
  achievements: [],
  diagnostics: [],
};

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

/**
 * In-memory Trystero room hub connecting host and visitor transports directly.
 */
function createInMemoryTrysteroHub() {
  const peers = new Map<
    string,
    {
      peerJoinCbs: Array<(peerId: string) => void>;
      peerLeaveCbs: Array<(peerId: string) => void>;
      actionReceivers: Map<string, (data: any, peerId: string) => void>;
    }
  >();

  function joinRoomFnFor(selfId: string) {
    return () => {
      const entry = {
        peerJoinCbs: [] as Array<(peerId: string) => void>,
        peerLeaveCbs: [] as Array<(peerId: string) => void>,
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
        onPeerLeave: (cb: (peerId: string) => void) => {
          entry.peerLeaveCbs.push(cb);
        },
        getPeers: () => {
          const res: Record<string, object> = {};
          for (const id of peers.keys()) {
            if (id !== selfId) res[id] = {};
          }
          return res;
        },
        leave: () => {
          peers.delete(selfId);
        },
      };
    };
  }

  function connectPair(hostId: string, visitorId: string) {
    const hostEntry = peers.get(hostId);
    const visitorEntry = peers.get(visitorId);
    for (const cb of hostEntry?.peerJoinCbs ?? []) cb(visitorId);
    for (const cb of visitorEntry?.peerJoinCbs ?? []) cb(hostId);
  }

  return { joinRoomFnFor, connectPair };
}

describe('CabinVisitController', () => {
  // Acceptance criterion:
  // "Visitor edit in `look` mode is ignored and the layout is unchanged (test)."
  it('Visitor edit in look mode is ignored and the layout is unchanged', async () => {
    const hub = createInMemoryTrysteroHub();
    const hostStorage = createMemoryStorage();
    const visitorStorage = createMemoryStorage();

    saveCabinLayout({ items: [{ assetId: 'flower', gx: 1, gy: 1 }] }, hostStorage);

    const hostTransport = new TrysteroTransport('pine-101', {
      isHost: true,
      joinRoomFn: hub.joinRoomFnFor('host-1') as any,
    });
    const visitorTransport = new TrysteroTransport('pine-101', {
      isHost: false,
      joinRoomFn: hub.joinRoomFnFor('visitor-1') as any,
    });
    await hostTransport.connect();
    await visitorTransport.connect();

    const host = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['flower', 'rug'],
      storage: hostStorage,
      initialMode: 'look',
    });
    const visitor = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['bench'],
      storage: visitorStorage,
    });

    host.attachTransport(hostTransport);
    visitor.attachTransport(visitorTransport);
    hub.connectPair('host-1', 'visitor-1');

    expect(visitor.getMode()).toBe('look');
    expect(visitor.getActiveLayout().items).toEqual([{ assetId: 'flower', gx: 1, gy: 1 }]);

    // Visitor attempts to place, move, and remove while in look mode
    const placeAttempt = visitor.placeAtGrid('rug', 2, 2);
    expect(placeAttempt.ok).toBe(false);

    // Even if a visitor sends a raw cabin_edit packet directly over Trystero in look mode:
    const sendSpy = vi.spyOn(hostTransport, 'sendCabinState');
    visitorTransport.sendCabinEdit({ op: 'place', assetId: 'rug', gx: 2, gy: 2 });
    visitorTransport.sendCabinEdit({ op: 'move', fromGx: 1, fromGy: 1, toGx: 4, toGy: 4 });
    visitorTransport.sendCabinEdit({ op: 'remove', gx: 1, gy: 1 });

    // Host ignores all edits and layout remains unchanged
    expect(host.getActiveLayout().items).toEqual([{ assetId: 'flower', gx: 1, gy: 1 }]);
    expect(visitor.getActiveLayout().items).toEqual([{ assetId: 'flower', gx: 1, gy: 1 }]);
    expect(sendSpy).not.toHaveBeenCalled();

    // Host's own cabin remains editable even when visitor mode is 'look'
    const hostSelfPlace = host.placeAtGrid('rug', 3, 3);
    expect(hostSelfPlace.ok).toBe(true);
    expect(host.getActiveLayout().items).toHaveLength(2);
    expect(visitor.getActiveLayout().items).toHaveLength(2);

    host.destroy();
    visitor.destroy();
    hostTransport.disconnect();
    visitorTransport.disconnect();
  });

  // Acceptance criterion:
  // "Visitor edit in `decorate` mode is applied and rebroadcast."
  it('Visitor edit in decorate mode is applied and rebroadcast', async () => {
    const hub = createInMemoryTrysteroHub();
    const hostStorage = createMemoryStorage();
    const visitorAStorage = createMemoryStorage();
    const visitorBStorage = createMemoryStorage();

    const hostTransport = new TrysteroTransport('pine-102', {
      isHost: true,
      joinRoomFn: hub.joinRoomFnFor('host-1') as any,
    });
    const visitorATransport = new TrysteroTransport('pine-102', {
      isHost: false,
      joinRoomFn: hub.joinRoomFnFor('visitor-a') as any,
    });
    const visitorBTransport = new TrysteroTransport('pine-102', {
      isHost: false,
      joinRoomFn: hub.joinRoomFnFor('visitor-b') as any,
    });
    await hostTransport.connect();
    await visitorATransport.connect();
    await visitorBTransport.connect();

    // Host has 'flower' and 'rug' unlocked, NOT 'bench'
    const host = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['flower', 'rug'],
      storage: hostStorage,
      initialMode: 'decorate',
    });
    // Visitor A only unlocked 'bench' locally, NOT 'flower' or 'rug'
    const visitorA = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['bench'],
      storage: visitorAStorage,
    });
    const visitorB = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => [],
      storage: visitorBStorage,
    });

    host.attachTransport(hostTransport);
    visitorA.attachTransport(visitorATransport);
    visitorB.attachTransport(visitorBTransport);
    hub.connectPair('host-1', 'visitor-a');
    hub.connectPair('host-1', 'visitor-b');

    // Visitor can only use host's unlocked cabinPlaceable items; own unlocks ('bench') do not matter
    expect(visitorA.getHostUnlockedIds()).toEqual(['flower', 'rug']);
    expect(visitorA.placeAtGrid('bench', 0, 0).ok).toBe(false);

    // Even a raw cabin_edit for 'bench' (unlocked on visitor, locked on host) is rejected by host
    visitorATransport.sendCabinEdit({ op: 'place', assetId: 'bench', gx: 0, gy: 0 });
    expect(host.getActiveLayout().items).toEqual([]);

    // Valid place edit in decorate mode is applied by host and rebroadcast to all visitors
    const placeRes = visitorA.placeAtGrid('rug', 4, 5);
    expect(placeRes.ok).toBe(true);
    expect(host.getActiveLayout().items).toEqual([{ assetId: 'rug', gx: 4, gy: 5 }]);
    expect(visitorA.getActiveLayout().items).toEqual([{ assetId: 'rug', gx: 4, gy: 5 }]);
    expect(visitorB.getActiveLayout().items).toEqual([{ assetId: 'rug', gx: 4, gy: 5 }]);

    // Valid move edit is applied and rebroadcast
    const moveRes = visitorA.moveAtGrid(4, 5, 6, 2);
    expect(moveRes.ok).toBe(true);
    expect(host.getActiveLayout().items).toEqual([{ assetId: 'rug', gx: 6, gy: 2 }]);
    expect(visitorB.getActiveLayout().items).toEqual([{ assetId: 'rug', gx: 6, gy: 2 }]);

    // Valid remove edit is applied and rebroadcast
    const removeRes = visitorA.removeAtGrid(6, 2);
    expect(removeRes.ok).toBe(true);
    expect(host.getActiveLayout().items).toEqual([]);
    expect(visitorB.getActiveLayout().items).toEqual([]);

    host.destroy();
    visitorA.destroy();
    visitorB.destroy();
    hostTransport.disconnect();
    visitorATransport.disconnect();
    visitorBTransport.disconnect();
  });

  // Acceptance criterion:
  // "Edits above the rate limit are dropped."
  it('Edits above the rate limit are dropped', async () => {
    let nowMs = 10_000;
    const hub = createInMemoryTrysteroHub();
    const hostStorage = createMemoryStorage();

    const hostTransport = new TrysteroTransport('pine-103', {
      isHost: true,
      clock: () => nowMs,
      joinRoomFn: hub.joinRoomFnFor('host-1') as any,
    });
    const visitorTransport = new TrysteroTransport('pine-103', {
      isHost: false,
      clock: () => nowMs,
      joinRoomFn: hub.joinRoomFnFor('visitor-1') as any,
    });
    await hostTransport.connect();
    await visitorTransport.connect();

    const host = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['flower'],
      storage: hostStorage,
      clock: () => nowMs,
      editRateLimit: { capacity: 10, refillRate: 5 },
      initialMode: 'decorate',
    });
    const visitor = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => [],
      storage: createMemoryStorage(),
    });

    host.attachTransport(hostTransport);
    visitor.attachTransport(visitorTransport);
    hub.connectPair('host-1', 'visitor-1');

    // Send 15 distinct valid place edits at the same timestamp -> first 10 applied, 11..15 dropped
    for (let i = 0; i < 15; i++) {
      const gx = i % 12;
      const gy = Math.floor(i / 12);
      visitorTransport.sendCabinEdit({ op: 'place', assetId: 'flower', gx, gy });
    }
    expect(host.getActiveLayout().items).toHaveLength(10);

    // Advance clock by 1000 ms -> 5 tokens refill, 5 more edits pass, 6th is dropped
    nowMs += 1000;
    for (let i = 10; i < 16; i++) {
      const gx = i % 12;
      const gy = Math.floor(i / 12);
      visitorTransport.sendCabinEdit({ op: 'place', assetId: 'flower', gx, gy });
    }
    expect(host.getActiveLayout().items).toHaveLength(15);

    host.destroy();
    visitor.destroy();
    hostTransport.disconnect();
    visitorTransport.disconnect();
  });

  // Acceptance criterion:
  // "Mode change reaches a connected visitor."
  it('Mode change reaches a connected visitor', async () => {
    const hub = createInMemoryTrysteroHub();

    const hostTransport = new TrysteroTransport('pine-104', {
      isHost: true,
      joinRoomFn: hub.joinRoomFnFor('host-1') as any,
    });
    const visitorTransport = new TrysteroTransport('pine-104', {
      isHost: false,
      joinRoomFn: hub.joinRoomFnFor('visitor-1') as any,
    });
    await hostTransport.connect();
    await visitorTransport.connect();

    const host = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['flower'],
      storage: createMemoryStorage(),
      initialMode: 'look',
    });
    const visitorStates: Array<{ mode: string; canLocalDecorate: boolean }> = [];
    const visitor = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => [],
      storage: createMemoryStorage(),
      onVisitStateChange: (state) => {
        visitorStates.push({
          mode: state.mode,
          canLocalDecorate: state.canLocalDecorate,
        });
      },
    });

    host.attachTransport(hostTransport);
    visitor.attachTransport(visitorTransport);
    hub.connectPair('host-1', 'visitor-1');

    expect(visitor.getMode()).toBe('look');
    expect(visitor.canLocalDecorate()).toBe(false);

    // Host switches to 'decorate' -> connected visitor receives immediately
    host.setPermissionMode('decorate');
    expect(visitor.getMode()).toBe('decorate');
    expect(visitor.canLocalDecorate()).toBe(true);

    // Host switches back to 'look' -> connected visitor updates immediately
    host.setPermissionMode('look');
    expect(visitor.getMode()).toBe('look');
    expect(visitor.canLocalDecorate()).toBe(false);
    expect(visitorStates.slice(-2)).toEqual([
      { mode: 'decorate', canLocalDecorate: true },
      { mode: 'look', canLocalDecorate: false },
    ]);

    host.destroy();
    visitor.destroy();
    hostTransport.disconnect();
    visitorTransport.disconnect();
  });

  // Acceptance criterion:
  // "Visitor never persists the host's layout into their own cabin key."
  it("Visitor never persists the host's layout into their own cabin key", async () => {
    const hub = createInMemoryTrysteroHub();
    const hostStorage = createMemoryStorage();
    const visitorStorage = createMemoryStorage();

    // Visitor has their own pre-existing personal cabin layout saved
    const visitorOwnLayout = { items: [{ assetId: 'bench', gx: 0, gy: 0 }] };
    saveCabinLayout(visitorOwnLayout, visitorStorage);
    const setItemSpy = vi.spyOn(visitorStorage, 'setItem');

    // Host has a different cabin layout
    saveCabinLayout({ items: [{ assetId: 'rug', gx: 5, gy: 4 }] }, hostStorage);

    const hostTransport = new TrysteroTransport('pine-105', {
      isHost: true,
      joinRoomFn: hub.joinRoomFnFor('host-1') as any,
    });
    const visitorTransport = new TrysteroTransport('pine-105', {
      isHost: false,
      joinRoomFn: hub.joinRoomFnFor('visitor-1') as any,
    });
    await hostTransport.connect();
    await visitorTransport.connect();

    const host = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['flower', 'rug'],
      storage: hostStorage,
      initialMode: 'decorate',
    });
    const visitor = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['bench'],
      storage: visitorStorage,
    });

    host.attachTransport(hostTransport);
    visitor.attachTransport(visitorTransport);
    hub.connectPair('host-1', 'visitor-1');

    // Visitor renders host's layout on entering cabin
    expect(visitor.syncOnEnterCabin()).toEqual({
      items: [{ assetId: 'rug', gx: 5, gy: 4 }],
    });

    // Visitor places an item in host's cabin
    expect(visitor.placeAtGrid('flower', 2, 2).ok).toBe(true);
    expect(visitor.getActiveLayout().items).toEqual([
      { assetId: 'rug', gx: 5, gy: 4 },
      { assetId: 'flower', gx: 2, gy: 2 },
    ]);

    // Visitor storage key was NEVER written during the visit
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(loadCabinLayout(visitorStorage)).toEqual(visitorOwnLayout);
    expect(visitorStorage.getItem(CABIN_STORAGE_KEY)).toBe(
      JSON.stringify(visitorOwnLayout)
    );

    // After leaving P2P room back to solo, visitor's own cabin layout is intact
    visitor.attachTransport(undefined);
    expect(visitor.syncOnEnterCabin()).toEqual(visitorOwnLayout);

    host.destroy();
    visitor.destroy();
    hostTransport.disconnect();
    visitorTransport.disconnect();
  });

  // Acceptance criteria:
  // - Default selected option is "Just look around".
  // - Selecting "Let friends decorate" updates stored mode and triggers the cabin_mode send (test with mock transport).
  it('defaults host mode to look, persists mode changes to cabin storage, sends cabin_mode, and resolves hostName for visitors', () => {
    const hostStorage = createMemoryStorage();
    let cabinStateCb: ((peerId: string, state: any) => void) | undefined;
    let cabinModeCb: ((peerId: string, msg: any) => void) | undefined;
    let playersCb: ((players: Map<string, any>) => void) | undefined;

    const mockHostTransport = {
      mode: 'p2p' as const,
      isHost: true,
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn(),
      sendLocalState: vi.fn(),
      sendEmote: vi.fn(),
      onPlayersChange: vi.fn(() => () => {}),
      onEmote: vi.fn(() => () => {}),
      onStatusChange: vi.fn(() => () => {}),
      sendCabinState: vi.fn(),
      sendCabinMode: vi.fn(),
    };

    const host = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['flower'],
      getLocalName: () => 'Maple',
      storage: hostStorage,
    });

    // Default mode is 'look'
    expect(host.getMode()).toBe('look');
    expect(loadCabinPermissionMode(hostStorage)).toBe('look');

    host.attachTransport(mockHostTransport);
    host.setPermissionMode('decorate');

    // Stored mode updated and cabin_mode sent
    expect(loadCabinPermissionMode(hostStorage)).toBe('decorate');
    expect(mockHostTransport.sendCabinMode).toHaveBeenCalledWith({ mode: 'decorate' });

    // A reloaded host controller reads 'decorate' from cabin storage
    const reloadedHost = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => ['flower'],
      getLocalName: () => 'Maple',
      storage: hostStorage,
    });
    expect(reloadedHost.getMode()).toBe('decorate');

    // Visitor resolves hostName from cabin_state and updates if player roster provides/updates name
    const mockVisitorTransport = {
      mode: 'p2p' as const,
      isHost: false,
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn(),
      sendLocalState: vi.fn(),
      sendEmote: vi.fn(),
      onPlayersChange: vi.fn((cb) => {
        playersCb = cb;
        return () => {};
      }),
      onEmote: vi.fn(() => () => {}),
      onStatusChange: vi.fn(() => () => {}),
      onCabinState: vi.fn((cb) => {
        cabinStateCb = cb;
        return () => {};
      }),
      onCabinMode: vi.fn((cb) => {
        cabinModeCb = cb;
        return () => {};
      }),
    };

    const visitor = new CabinVisitController({
      getCatalog: () => sampleCatalog,
      getLocalUnlocked: () => [],
      storage: createMemoryStorage(),
    });
    visitor.attachTransport(mockVisitorTransport);

    cabinStateCb?.('host-peer', {
      mode: 'look',
      layout: { items: [] },
      unlocked: ['flower'],
      hostName: 'Maple',
    });
    expect(visitor.getState().hostName).toBe('Maple');
    expect(visitor.getState().mode).toBe('look');

    cabinModeCb?.('host-peer', { mode: 'decorate' });
    expect(visitor.getState().mode).toBe('decorate');
    expect(visitor.getState().hostName).toBe('Maple');

    // Roster name update propagates to visitor state
    playersCb?.(
      new Map([
        [
          'host-peer',
          {
            id: 'host-peer',
            name: 'Cedar',
            x: 0,
            y: 0,
            biome: 'forest',
            facing: 'down',
            action: 'idle',
            outfit: { baseId: 'default', hatId: 'none', colorHex: '#ffffff' },
            pomo: 'none',
          },
        ],
      ])
    );
    expect(visitor.getState().hostName).toBe('Cedar');

    host.destroy();
    reloadedHost.destroy();
    visitor.destroy();
  });
});
