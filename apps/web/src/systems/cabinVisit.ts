import {
  RateLimiter,
  validateCabinEdit,
  validateCabinMode,
  validateCabinState,
  type AssetDef,
  type CabinLayout,
  type CabinPermissionMode,
  type P2PCabinStateMsg,
} from '@lofi/shared';
import type { TransportAdapter } from '../net/TransportAdapter';
import {
  createEmptyCabinLayout,
  getUnlockedCabinDecor,
  loadCabinLayout,
  moveItem,
  placeItem,
  removeItem,
  saveCabinLayout,
  validateLayout,
  type CabinCatalogLike,
  type CabinEditError,
  type CabinEditResult,
  type UnlockedAssetsLike,
} from './cabinLayout';

export type CabinRole = 'solo' | 'host' | 'visitor';

export interface CabinVisitState {
  role: CabinRole;
  mode: CabinPermissionMode;
  layout: CabinLayout;
  hostUnlockedIds: string[];
  canLocalDecorate: boolean;
}

export interface CabinEditApplyResult {
  applied: boolean;
  reason?: string;
}

export interface CabinVisitControllerOptions {
  getCatalog: () => CabinCatalogLike;
  getLocalUnlocked: () => UnlockedAssetsLike;
  storage?: Storage | null;
  clock?: () => number;
  editRateLimit?: {
    capacity?: number;
    refillRate?: number;
  };
  initialMode?: CabinPermissionMode;
  onLayoutChange?: (layout: CabinLayout) => void;
  onVisitStateChange?: (state: CabinVisitState) => void;
}

const DEFAULT_EDIT_RATE_LIMIT = {
  capacity: 10,
  refillRate: 5,
};

function toAssetMap(catalog: CabinCatalogLike): Map<string, AssetDef> {
  const map = new Map<string, AssetDef>();
  if (!catalog) return map;
  const list = Array.isArray(catalog)
    ? catalog
    : 'assets' in catalog && Array.isArray(catalog.assets)
      ? catalog.assets
      : [];
  for (const asset of list) {
    map.set(asset.id, asset);
  }
  return map;
}

/**
 * Coordinates live P2P cabin visits between host authority and connected visitors.
 * Pure TypeScript module (no Pixi imports) for full unit testability.
 */
export class CabinVisitController {
  private readonly getCatalog: () => CabinCatalogLike;
  private readonly getLocalUnlocked: () => UnlockedAssetsLike;
  private readonly storage?: Storage | null;
  private readonly clock: () => number;
  private readonly editCapacity: number;
  private readonly editRefillRate: number;
  private readonly onLayoutChange?: (layout: CabinLayout) => void;
  private readonly onVisitStateChange?: (state: CabinVisitState) => void;

  private transport?: TransportAdapter;
  private unsubs: Array<() => void> = [];

  private role: CabinRole = 'solo';
  private hostMode: CabinPermissionMode;
  private ownLayout: CabinLayout = createEmptyCabinLayout();

  private visitedMode: CabinPermissionMode = 'look';
  private visitedLayout: CabinLayout = createEmptyCabinLayout();
  private visitedHostUnlockedIds: string[] = [];
  private hostPeerId: string | null = null;

  private peerLimiters = new Map<string, RateLimiter>();

  constructor(options: CabinVisitControllerOptions) {
    this.getCatalog = options.getCatalog;
    this.getLocalUnlocked = options.getLocalUnlocked;
    this.storage = options.storage;
    this.clock = options.clock ?? (() => Date.now());
    this.editCapacity =
      options.editRateLimit?.capacity ?? DEFAULT_EDIT_RATE_LIMIT.capacity;
    this.editRefillRate =
      options.editRateLimit?.refillRate ?? DEFAULT_EDIT_RATE_LIMIT.refillRate;
    this.hostMode = options.initialMode ?? 'look';
    this.onLayoutChange = options.onLayoutChange;
    this.onVisitStateChange = options.onVisitStateChange;
    this.ownLayout = this.loadAndValidateOwnLayout();
  }

  public getRole(): CabinRole {
    return this.role;
  }

  public getMode(): CabinPermissionMode {
    return this.role === 'visitor' ? this.visitedMode : this.hostMode;
  }

  public getActiveLayout(): CabinLayout {
    return this.role === 'visitor' ? this.visitedLayout : this.ownLayout;
  }

  public getHostUnlockedIds(): string[] {
    if (this.role === 'visitor') {
      return [...this.visitedHostUnlockedIds];
    }
    return this.getHostUnlockedPlaceableIds();
  }

  public canLocalDecorate(): boolean {
    return this.role !== 'visitor' || this.visitedMode === 'decorate';
  }

  public getState(): CabinVisitState {
    return {
      role: this.role,
      mode: this.getMode(),
      layout: this.getActiveLayout(),
      hostUnlockedIds: this.getHostUnlockedIds(),
      canLocalDecorate: this.canLocalDecorate(),
    };
  }

  public attachTransport(transport?: TransportAdapter): void {
    this.clearTransportListeners();
    this.peerLimiters.clear();
    this.hostPeerId = null;
    this.transport = transport;

    if (transport?.mode === 'p2p') {
      this.role = transport.isHost ? 'host' : 'visitor';
    } else {
      this.role = 'solo';
    }

    if (this.role === 'visitor') {
      this.visitedLayout = createEmptyCabinLayout();
      this.visitedMode = 'look';
      this.visitedHostUnlockedIds = [];
    } else {
      this.ownLayout = this.loadAndValidateOwnLayout();
    }

    if (transport) {
      if (transport.onCabinState) {
        this.unsubs.push(
          transport.onCabinState((peerId, state) => {
            this.handleIncomingCabinState(peerId, state);
          })
        );
      }
      if (transport.onCabinEdit) {
        this.unsubs.push(
          transport.onCabinEdit((peerId, edit) => {
            this.handleIncomingEdit(peerId, edit);
          })
        );
      }
      if (transport.onCabinMode) {
        this.unsubs.push(
          transport.onCabinMode((peerId, msg) => {
            this.handleIncomingCabinMode(peerId, msg);
          })
        );
      }
      if (transport.onPeerJoin) {
        this.unsubs.push(
          transport.onPeerJoin((peerId) => {
            this.handlePeerJoin(peerId);
          })
        );
      }
      if (transport.onPeerLeave) {
        this.unsubs.push(
          transport.onPeerLeave((peerId) => {
            this.handlePeerLeave(peerId);
          })
        );
      }
    }

    this.onLayoutChange?.(this.getActiveLayout());
    this.onVisitStateChange?.(this.getState());
  }

  /**
   * Returns the layout to render when entering the cabin map.
   * Visitors never read or persist to localStorage's cabin key.
   */
  public syncOnEnterCabin(): CabinLayout {
    if (this.role === 'visitor') {
      return this.visitedLayout;
    }
    this.ownLayout = this.loadAndValidateOwnLayout();
    return this.ownLayout;
  }

  public setPermissionMode(mode: CabinPermissionMode): void {
    if (this.role === 'visitor') return;
    if (this.hostMode === mode) return;
    this.hostMode = mode;
    if (this.role === 'host') {
      this.transport?.sendCabinMode?.({ mode });
    }
    this.onVisitStateChange?.(this.getState());
  }

  public notifyHostUnlocksChanged(): void {
    if (this.role !== 'host') return;
    this.broadcastHostState();
    this.onVisitStateChange?.(this.getState());
  }

  public placeAtGrid(assetId: string, gx: number, gy: number): CabinEditResult {
    const catalog = this.getCatalog();
    if (this.role === 'visitor') {
      if (this.visitedMode !== 'decorate') {
        return { ok: false, error: 'locked', layout: this.visitedLayout };
      }
      const check = placeItem(
        this.visitedLayout,
        assetId,
        gx,
        gy,
        catalog,
        this.visitedHostUnlockedIds
      );
      if (!check.ok) {
        return { ok: false, error: check.error, layout: this.visitedLayout };
      }
      this.transport?.sendCabinEdit?.(
        { op: 'place', assetId, gx, gy },
        this.hostPeerId ?? undefined
      );
      return { ok: true, layout: this.visitedLayout };
    }

    const res = placeItem(
      this.ownLayout,
      assetId,
      gx,
      gy,
      catalog,
      this.getLocalUnlocked()
    );
    if (res.ok) {
      this.commitOwnLayout(res.layout);
    }
    return res;
  }

  public moveAtGrid(
    fromGx: number,
    fromGy: number,
    toGx: number,
    toGy: number
  ): CabinEditResult {
    if (this.role === 'visitor') {
      if (this.visitedMode !== 'decorate') {
        return { ok: false, error: 'locked', layout: this.visitedLayout };
      }
      const check = moveItem(this.visitedLayout, fromGx, fromGy, toGx, toGy);
      if (!check.ok) {
        return { ok: false, error: check.error, layout: this.visitedLayout };
      }
      this.transport?.sendCabinEdit?.(
        { op: 'move', fromGx, fromGy, toGx, toGy },
        this.hostPeerId ?? undefined
      );
      return { ok: true, layout: this.visitedLayout };
    }

    const res = moveItem(this.ownLayout, fromGx, fromGy, toGx, toGy);
    if (res.ok) {
      this.commitOwnLayout(res.layout);
    }
    return res;
  }

  public removeAtGrid(gx: number, gy: number): CabinEditResult {
    if (this.role === 'visitor') {
      if (this.visitedMode !== 'decorate') {
        return { ok: false, error: 'locked', layout: this.visitedLayout };
      }
      const check = removeItem(this.visitedLayout, gx, gy);
      if (!check.ok) {
        return { ok: false, error: check.error, layout: this.visitedLayout };
      }
      this.transport?.sendCabinEdit?.(
        { op: 'remove', gx, gy },
        this.hostPeerId ?? undefined
      );
      return { ok: true, layout: this.visitedLayout };
    }

    const res = removeItem(this.ownLayout, gx, gy);
    if (res.ok) {
      this.commitOwnLayout(res.layout);
    }
    return res;
  }

  public handlePeerJoin(peerId: string): void {
    if (this.role !== 'host') return;
    this.transport?.sendCabinState?.(this.buildHostStateMsg(), peerId);
  }

  public handlePeerLeave(peerId: string): void {
    this.peerLimiters.delete(peerId);
    if (this.role === 'visitor' && this.hostPeerId === peerId) {
      this.hostPeerId = null;
    }
  }

  public handleIncomingEdit(
    peerId: string,
    rawEdit: unknown
  ): CabinEditApplyResult {
    if (this.role !== 'host') {
      return { applied: false, reason: 'not_host' };
    }

    if (this.hostMode !== 'decorate') {
      return { applied: false, reason: 'look_mode' };
    }

    let limiter = this.peerLimiters.get(peerId);
    if (!limiter) {
      limiter = new RateLimiter({
        capacity: this.editCapacity,
        refillRate: this.editRefillRate,
        now: this.clock,
      });
      this.peerLimiters.set(peerId, limiter);
    }
    if (!limiter.consume()) {
      return { applied: false, reason: 'rate_limited' };
    }

    const catalog = this.getCatalog();
    const hostUnlocked = this.getHostUnlockedPlaceableIds();
    const edit = validateCabinEdit(rawEdit, {
      catalog,
      unlocked: hostUnlocked,
    });
    if (!edit) {
      return { applied: false, reason: 'invalid_edit' };
    }

    let result: CabinEditResult;
    if (edit.op === 'place') {
      result = placeItem(
        this.ownLayout,
        edit.assetId,
        edit.gx,
        edit.gy,
        catalog,
        hostUnlocked
      );
    } else if (edit.op === 'move') {
      result = moveItem(
        this.ownLayout,
        edit.fromGx,
        edit.fromGy,
        edit.toGx,
        edit.toGy
      );
    } else {
      result = removeItem(this.ownLayout, edit.gx, edit.gy);
    }

    if (!result.ok) {
      return {
        applied: false,
        reason: result.error as CabinEditError,
      };
    }

    this.commitOwnLayout(result.layout);
    return { applied: true };
  }

  public handleIncomingCabinState(peerId: string, rawState: unknown): boolean {
    if (this.role !== 'visitor') return false;
    if (this.hostPeerId !== null && this.hostPeerId !== peerId) return false;

    const catalog = this.getCatalog();
    const validated = validateCabinState(rawState, {
      catalog: catalog ?? undefined,
    });
    if (!validated) return false;

    this.hostPeerId = peerId;
    this.visitedMode = validated.mode;
    this.visitedLayout = validated.layout;
    this.visitedHostUnlockedIds = this.filterCatalogPlaceables(
      validated.unlocked ?? []
    );

    this.onLayoutChange?.(this.visitedLayout);
    this.onVisitStateChange?.(this.getState());
    return true;
  }

  public handleIncomingCabinMode(peerId: string, rawMode: unknown): boolean {
    if (this.role !== 'visitor') return false;
    if (this.hostPeerId !== null && this.hostPeerId !== peerId) return false;

    const validated = validateCabinMode(rawMode);
    if (!validated) return false;

    this.hostPeerId = peerId;
    this.visitedMode = validated.mode;
    this.onVisitStateChange?.(this.getState());
    return true;
  }

  public destroy(): void {
    this.clearTransportListeners();
    this.peerLimiters.clear();
    this.transport = undefined;
  }

  private clearTransportListeners(): void {
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs = [];
  }

  private loadAndValidateOwnLayout(): CabinLayout {
    const raw =
      this.storage !== undefined
        ? loadCabinLayout(this.storage)
        : loadCabinLayout();
    return validateLayout(
      raw,
      this.getCatalog(),
      this.getLocalUnlocked()
    ).layout;
  }

  private getHostUnlockedPlaceableIds(): string[] {
    return getUnlockedCabinDecor(
      this.getCatalog(),
      this.getLocalUnlocked()
    ).map((a) => a.id);
  }

  private filterCatalogPlaceables(ids: readonly string[]): string[] {
    const assetMap = toAssetMap(this.getCatalog());
    const seen = new Set<string>();
    const result: string[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      const asset = assetMap.get(id);
      if (asset && asset.cabinPlaceable === true) {
        seen.add(id);
        result.push(id);
      }
    }
    return result;
  }

  private buildHostStateMsg(): P2PCabinStateMsg {
    return {
      mode: this.hostMode,
      layout: { items: this.ownLayout.items.map((i) => ({ ...i })) },
      unlocked: this.getHostUnlockedPlaceableIds(),
    };
  }

  private broadcastHostState(): void {
    if (this.role !== 'host') return;
    this.transport?.sendCabinState?.(this.buildHostStateMsg());
  }

  private commitOwnLayout(layout: CabinLayout): void {
    this.ownLayout = layout;
    if (this.storage !== undefined) {
      saveCabinLayout(this.ownLayout, this.storage);
    } else {
      saveCabinLayout(this.ownLayout);
    }
    this.onLayoutChange?.(this.ownLayout);
    if (this.role === 'host') {
      this.broadcastHostState();
    }
  }
}
