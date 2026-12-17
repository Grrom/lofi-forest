import type {
  AchievementDef,
  BiomeId,
  CabinPermissionMode,
  EmoteId,
  PlayerAction,
  PlayerNetState,
  PomoBadge,
} from '@lofi/shared';
import type { TransportStatus } from '../net/TransportAdapter';
import type { MapEmittersSource } from '../audio/emitters';
import type { BiomeDiscoveryToastData } from '../systems/biomeDiscovery';
import type { CabinRole } from '../systems/cabinVisit';

export interface GameEventPayloads {
  biomeChanged: { biome: BiomeId };
  biomeDiscovered: { biome: BiomeId; toast: BiomeDiscoveryToastData };
  playerSat: { biome: BiomeId; raining?: boolean };
  pomodoroCompleted: {
    count: number;
    biome?: BiomeId;
    discoveredInSession?: boolean;
  };
  achievementUnlocked: { achievement: AchievementDef };
  teleported: { x: number; y: number };
  mapLoaded: { map: MapEmittersSource };
  mapChanged: { mapId: string };
  cabinDecorModeChanged: { active: boolean; selectedAssetId: string | null };
  cabinLayoutChanged: { items: ReadonlyArray<{ assetId: string; gx: number; gy: number }> };
  cabinVisitChanged: {
    role: CabinRole;
    mode: CabinPermissionMode;
    hostUnlockedIds: string[];
    hostName?: string | null;
  };
  pomoPhaseChanged: { phase: PomoBadge; endsAtMs: number | null };
  playerActionChanged: { action: PlayerAction };
  localEmote: { emote: EmoteId };
  localChat: { message: string };
  /** What the local player is typing (never sent): text while the chat box is open, null when it closes */
  chatDraft: { text: string | null };
  localInput: Record<string, never>;
  toast: { message: string; durationMs?: number };
  playersChanged: { players: Map<string, PlayerNetState> };
  connectionStatusChanged: { status: TransportStatus };
  retryConnection: Record<string, never>;
  toggleOverlay: Record<string, never>;
  assignedNameChanged: { name: string };
}

export type GameEventName = keyof GameEventPayloads;
export type GameEventHandler<K extends GameEventName> = (
  payload: GameEventPayloads[K]
) => void;

export class GameEvents {
  private handlers = new Map<GameEventName, Set<GameEventHandler<any>>>();

  /**
   * Subscribe to a typed game event. Returns an unsubscribe function.
   */
  public on<K extends GameEventName>(
    event: K,
    handler: GameEventHandler<K>
  ): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      this.off(event, handler);
    };
  }

  /**
   * Unsubscribe a handler from an event.
   */
  public off<K extends GameEventName>(
    event: K,
    handler: GameEventHandler<K>
  ): void {
    const set = this.handlers.get(event);
    if (set) {
      set.delete(handler);
      if (set.size === 0) {
        this.handlers.delete(event);
      }
    }
  }

  /**
   * Emit a typed event payload to all subscribed listeners.
   */
  public emit<K extends GameEventName>(
    event: K,
    payload: GameEventPayloads[K]
  ): void {
    const set = this.handlers.get(event);
    if (set) {
      // Snapshot the handlers to avoid issues if a listener unsubscribes during emit
      const snapshot = Array.from(set);
      for (const handler of snapshot) {
        handler(payload);
      }
    }
  }

  /**
   * Remove all listeners for a given event, or all listeners if event is omitted.
   */
  public removeAllListeners(event?: GameEventName): void {
    if (event) {
      this.handlers.delete(event);
    } else {
      this.handlers.clear();
    }
  }
}

export const gameEvents = new GameEvents();
