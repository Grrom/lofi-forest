import {
  P2P_MAX_PEERS,
  validateCabinEdit,
  validateCabinMode,
  validateCabinState,
  validateChat,
  validateEmote,
  validateP2PPlayer,
  type EmoteId,
  type P2PCabinEditMsg,
  type P2PCabinModeMsg,
  type P2PCabinStateMsg,
  type PlayerNetState,
} from '@lofi/shared';
import { joinRoom as defaultJoinRoom } from 'trystero';
import type { TransportAdapter, TransportMode, TransportStatus } from './TransportAdapter';

export type TrysteroJoinRoomFn = (config: any, roomCode: string) => any;

export interface TrysteroTransportOptions {
  password?: string;
  isHost?: boolean;
  joinRoomFn?: TrysteroJoinRoomFn;
  clock?: () => number;
  appId?: string;
  rtcConfig?: RTCConfiguration;
  turnUrl?: string;
  iceServersJson?: string;
}

export class TrysteroTransport implements TransportAdapter {
  public readonly mode: TransportMode = 'p2p';
  public readonly isHost: boolean;

  private roomCode: string;
  private password?: string;
  private joinRoomFn: TrysteroJoinRoomFn;
  private clock: () => number;
  private appId?: string;
  private explicitRtcConfig?: RTCConfiguration;
  private turnUrl?: string;
  private iceServersJson?: string;

  private status: TransportStatus = 'connecting';
  private room: any = null;
  private players = new Map<string, PlayerNetState>();
  private peerLastSeen = new Map<string, number>();
  private peerMessageTimestamps = new Map<string, number[]>();

  private latestLocalState: Omit<PlayerNetState, 'id'> | null = null;
  private sendPlayerFn: ((data: any, targetPeerId?: string) => void) | null = null;
  private sendChatFn: ((data: any, targetPeerId?: string) => void) | null = null;
  private chatListeners = new Set<(playerId: string, m: string) => void>();
  private sendEmoteFn: ((data: any, targetPeerId?: string) => void) | null = null;
  private sendCabinStateFn: ((data: any, targetPeerId?: string) => void) | null = null;
  private sendCabinEditFn: ((data: any, targetPeerId?: string) => void) | null = null;
  private sendCabinModeFn: ((data: any, targetPeerId?: string) => void) | null = null;

  private statusListeners = new Set<(status: TransportStatus) => void>();
  private playersListeners = new Set<(players: Map<string, PlayerNetState>) => void>();
  private emoteListeners = new Set<(playerId: string, e: EmoteId) => void>();
  private cabinStateListeners = new Set<(peerId: string, state: P2PCabinStateMsg) => void>();
  private cabinEditListeners = new Set<(peerId: string, edit: P2PCabinEditMsg) => void>();
  private cabinModeListeners = new Set<(peerId: string, msg: P2PCabinModeMsg) => void>();
  private peerJoinListeners = new Set<(peerId: string) => void>();
  private peerLeaveListeners = new Set<(peerId: string) => void>();

  private joinCapTimer: any = null;
  private cleanupInterval: any = null;

  private connectPromise: Promise<void> | null = null;
  private turnAbortController: AbortController | null = null;
  private isDisposed = false;
  private connectGeneration = 0;

  constructor(roomCode: string, options?: TrysteroTransportOptions) {
    this.roomCode = roomCode;
    this.password = options?.password;
    this.isHost = Boolean(options?.isHost);
    this.joinRoomFn = options?.joinRoomFn ?? (defaultJoinRoom as unknown as TrysteroJoinRoomFn);
    this.clock = options?.clock ?? (() => Date.now());
    this.appId = options?.appId;
    this.explicitRtcConfig = options?.rtcConfig;
    this.turnUrl = options?.turnUrl;
    this.iceServersJson = options?.iceServersJson;
  }

  public connect(): Promise<void> {
    if (this.room) return Promise.resolve();
    if (this.connectPromise) {
      return this.connectPromise;
    }

    const currentGen = ++this.connectGeneration;
    this.isDisposed = false;
    this.setStatus('connecting');

    const inFlightPromise = (async () => {
      const appId =
        this.appId ??
        (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TRYSTERO_APP_ID
          ? String(import.meta.env.VITE_TRYSTERO_APP_ID)
          : typeof process !== 'undefined' && process.env?.VITE_TRYSTERO_APP_ID
            ? String(process.env.VITE_TRYSTERO_APP_ID)
            : 'lofi-forest');

      const turnUrl =
        this.turnUrl ??
        (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TURN_URL
          ? String(import.meta.env.VITE_TURN_URL)
          : typeof process !== 'undefined' && process.env?.VITE_TURN_URL
            ? String(process.env.VITE_TURN_URL)
            : undefined);

      const iceServersJson =
        this.iceServersJson ??
        (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ICE_SERVERS_JSON
          ? String(import.meta.env.VITE_ICE_SERVERS_JSON)
          : typeof process !== 'undefined' && process.env?.VITE_ICE_SERVERS_JSON
            ? String(process.env.VITE_ICE_SERVERS_JSON)
            : undefined);

      let iceServers: RTCIceServer[] | undefined;

      if (turnUrl && turnUrl.trim().length > 0) {
        try {
          const controller = new AbortController();
          this.turnAbortController = controller;
          let timeoutHandle: any;
          const timeoutPromise = new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(() => {
              controller.abort();
              reject(new Error('TURN fetch timeout'));
            }, 3000);
          });

          const fetchPromise = (async () => {
            const res = await fetch(turnUrl.trim(), { signal: controller.signal });
            if (!res.ok) {
              throw new Error(`TURN fetch failed with status ${res.status}`);
            }
            const data = (await res.json()) as { iceServers?: RTCIceServer[] };
            if (!data || !Array.isArray(data.iceServers) || data.iceServers.length === 0) {
              throw new Error('TURN fetch returned invalid or empty iceServers');
            }
            return data.iceServers;
          })();

          try {
            iceServers = await Promise.race([fetchPromise, timeoutPromise]);
          } finally {
            clearTimeout(timeoutHandle);
            fetchPromise.catch(() => {});
            if (this.turnAbortController === controller) {
              this.turnAbortController = null;
            }
          }
        } catch (err) {
          if (this.isDisposed || this.connectGeneration !== currentGen) {
            this.setStatus('disconnected');
            return;
          }
          console.warn('[TrysteroTransport] Failed to fetch TURN credentials, falling back:', err);
        }
      }

      if (this.isDisposed || this.connectGeneration !== currentGen) {
        this.setStatus('disconnected');
        return;
      }

      if (!iceServers && iceServersJson && iceServersJson.trim().length > 0) {
        try {
          iceServers = JSON.parse(iceServersJson.trim());
        } catch (err) {
          console.warn('[TrysteroTransport] Failed to parse VITE_ICE_SERVERS_JSON:', err);
        }
      }

      if (this.isDisposed || this.connectGeneration !== currentGen) {
        this.setStatus('disconnected');
        return;
      }

      const rtcConfig: RTCConfiguration = {
        ...this.explicitRtcConfig,
        ...(iceServers ? { iceServers } : {}),
      };

      const config: { appId: string; password?: string; rtcConfig?: RTCConfiguration } = {
        appId,
        rtcConfig,
      };
      if (this.password) {
        config.password = this.password;
      }

      if (this.isDisposed || this.connectGeneration !== currentGen) {
        this.setStatus('disconnected');
        return;
      }

      try {
        console.log(
          `[TrysteroTransport] joining room "${this.roomCode}" (appId: ${appId}, password: ${Boolean(this.password)})`
        );
        this.room = this.joinRoomFn(config, this.roomCode);
      } catch (err) {
        console.error('[TrysteroTransport] joinRoom failed:', err);
        this.setStatus('disconnected');
        return;
      }

      if (this.room && typeof this.room.onError === 'function') {
        this.room.onError((err: any) => {
          console.error('[TrysteroTransport] room error:', err);
        });
      }

      if (this.isDisposed || this.connectGeneration !== currentGen) {
        if (this.room) {
          try {
            if (typeof this.room.leave === 'function') {
              this.room.leave();
            } else if (typeof this.room.leaveRoom === 'function') {
              this.room.leaveRoom();
            }
          } catch {}
          this.room = null;
        }
        this.setStatus('disconnected');
        return;
      }

    const bindAction = (
      actionName: string,
      onData: (data: unknown, peerId: string) => void
    ): ((data: any, targetPeerId?: string) => void) | null => {
      if (!this.room || typeof this.room.makeAction !== 'function') return null;
      const actionResult = this.room.makeAction(actionName);

      if (Array.isArray(actionResult)) {
        const [sendFn, onReceiveFn] = actionResult;
        if (typeof onReceiveFn === 'function') {
          onReceiveFn((data: unknown, peerIdOrContext: unknown) => {
            const peerId =
              typeof peerIdOrContext === 'object' &&
              peerIdOrContext !== null &&
              'peerId' in peerIdOrContext
                ? String((peerIdOrContext as any).peerId)
                : String(peerIdOrContext);
            onData(data, peerId);
          });
        }
        return (data: any, targetPeerId?: string) => {
          if (targetPeerId !== undefined) {
            sendFn(data, targetPeerId);
          } else {
            sendFn(data);
          }
        };
      } else if (actionResult && typeof actionResult === 'object') {
        if ('onMessage' in actionResult && typeof actionResult.onMessage === 'function') {
          actionResult.onMessage((data: unknown, context: any) => {
            const peerId =
              typeof context === 'object' && context !== null && 'peerId' in context
                ? String(context.peerId)
                : String(context);
            onData(data, peerId);
          });
        }
        return (data: any, targetPeerId?: string) => {
          if (typeof actionResult.send === 'function') {
            actionResult.send(data, targetPeerId ? { target: targetPeerId } : undefined);
          }
        };
      }
      return null;
    };

    this.sendPlayerFn = bindAction('player', (data, peerId) => {
      if (!this.checkRateLimit(peerId)) {
        return;
      }
      const validated = validateP2PPlayer(data);
      if (!validated) {
        return;
      }
      const now = this.clock();
      this.peerLastSeen.set(peerId, now);
      this.players.set(peerId, {
        id: peerId,
        ...validated,
      });
      this.notifyPlayers();
    });

    this.sendEmoteFn = bindAction('emote', (data, peerId) => {
      if (!this.checkRateLimit(peerId)) {
        return;
      }
      const validated = validateEmote(data);
      if (!validated) {
        return;
      }
      const now = this.clock();
      this.peerLastSeen.set(peerId, now);
      this.notifyEmote(peerId, validated.e);
    });

    this.sendChatFn = bindAction('chat', (data, peerId) => {
      if (!this.checkRateLimit(peerId)) {
        return;
      }
      const validated = validateChat(data);
      if (!validated) {
        return;
      }
      this.peerLastSeen.set(peerId, this.clock());
      for (const cb of this.chatListeners) cb(peerId, validated.m);
    });

    this.sendCabinStateFn = bindAction('cabin_state', (data, peerId) => {
      if (!this.checkRateLimit(peerId)) {
        return;
      }
      const validated = validateCabinState(data);
      if (!validated) {
        return;
      }
      this.peerLastSeen.set(peerId, this.clock());
      this.notifyCabinState(peerId, validated);
    });

    this.sendCabinEditFn = bindAction('cabin_edit', (data, peerId) => {
      const validated = validateCabinEdit(data);
      if (!validated) {
        return;
      }
      this.peerLastSeen.set(peerId, this.clock());
      this.notifyCabinEdit(peerId, validated);
    });

    this.sendCabinModeFn = bindAction('cabin_mode', (data, peerId) => {
      if (!this.checkRateLimit(peerId)) {
        return;
      }
      const validated = validateCabinMode(data);
      if (!validated) {
        return;
      }
      this.peerLastSeen.set(peerId, this.clock());
      this.notifyCabinMode(peerId, validated);
    });

    if (this.room && typeof this.room.onPeerJoin === 'function') {
      this.room.onPeerJoin((contextOrPeerId: any) => {
        const peerId =
          typeof contextOrPeerId === 'object' &&
          contextOrPeerId !== null &&
          'peerId' in contextOrPeerId
            ? String(contextOrPeerId.peerId)
            : String(contextOrPeerId);
        console.log(`[TrysteroTransport] peer joined: ${peerId}`);
        // Broadcast via NetSync, and sent directly to each newly joined peer
        if (this.latestLocalState && this.sendPlayerFn) {
          this.sendPlayerFn(this.latestLocalState, peerId);
        }
        this.notifyPeerJoin(peerId);
      });
    }

    if (this.room && typeof this.room.onPeerLeave === 'function') {
      this.room.onPeerLeave((contextOrPeerId: any) => {
        const peerId =
          typeof contextOrPeerId === 'object' &&
          contextOrPeerId !== null &&
          'peerId' in contextOrPeerId
            ? String(contextOrPeerId.peerId)
            : String(contextOrPeerId);
        console.log(`[TrysteroTransport] peer left: ${peerId}`);
        // after onPeerLeave(A), A is removed
        if (this.players.has(peerId)) {
          this.players.delete(peerId);
          this.peerLastSeen.delete(peerId);
          this.peerMessageTimestamps.delete(peerId);
          this.notifyPlayers();
        }
        this.notifyPeerLeave(peerId);
      });
    }

    this.setStatus('connected');

    // Cap check: 2 s after joining, if getPeers() returns >= P2P_MAX_PEERS - 1 peers, leave and report room_full
    this.joinCapTimer = setTimeout(() => {
      if (this.status !== 'connected' || !this.room) return;
      const peers = typeof this.room.getPeers === 'function' ? this.room.getPeers() : {};
      const peerCount = Array.isArray(peers)
        ? peers.length
        : typeof peers === 'object' && peers !== null
          ? Object.keys(peers).length
          : 0;

      if (peerCount >= P2P_MAX_PEERS - 1) {
        this.setStatus('room_full');
        this.leaveAndCleanup(false);
      }
    }, 2000);

    // Heartbeat check for inactive peers: peer that sends nothing for 10 s is removed
    this.cleanupInterval = setInterval(() => {
      const now = this.clock();
      let changed = false;
      for (const [peerId, lastSeen] of Array.from(this.peerLastSeen.entries())) {
        if (now - lastSeen >= 10000) {
          this.players.delete(peerId);
          this.peerLastSeen.delete(peerId);
          this.peerMessageTimestamps.delete(peerId);
          changed = true;
        }
      }
      if (changed) {
        this.notifyPlayers();
      }
    }, 1000);
    })().finally(() => {
      if (this.connectPromise === inFlightPromise) {
        this.connectPromise = null;
      }
    });

    this.connectPromise = inFlightPromise;
    return this.connectPromise;
  }

  public disconnect(): void {
    this.leaveAndCleanup(true);
  }

  private leaveAndCleanup(setDisconnected: boolean): void {
    this.isDisposed = true;
    this.connectGeneration++;
    this.connectPromise = null;

    if (this.turnAbortController) {
      try {
        this.turnAbortController.abort();
      } catch {}
      this.turnAbortController = null;
    }

    if (this.joinCapTimer) {
      clearTimeout(this.joinCapTimer);
      this.joinCapTimer = null;
    }
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    if (this.room) {
      try {
        if (typeof this.room.leave === 'function') {
          this.room.leave();
        } else if (typeof this.room.leaveRoom === 'function') {
          this.room.leaveRoom();
        }
      } catch (err) {
        // ignore
      }
      this.room = null;
    }

    this.sendPlayerFn = null;
    this.sendEmoteFn = null;
    this.sendChatFn = null;
    this.sendCabinStateFn = null;
    this.sendCabinEditFn = null;
    this.sendCabinModeFn = null;
    this.players.clear();
    this.peerLastSeen.clear();
    this.peerMessageTimestamps.clear();
    this.notifyPlayers();

    if (setDisconnected) {
      this.setStatus('disconnected');
    }
  }

  public sendLocalState(state: Omit<PlayerNetState, 'id'>): void {
    this.latestLocalState = state;
    if (this.sendPlayerFn && this.status === 'connected') {
      this.sendPlayerFn(state);
    }
  }

  public sendEmote(e: EmoteId): void {
    if (this.sendEmoteFn && this.status === 'connected') {
      this.sendEmoteFn({ e });
    }
  }

  public sendChat(m: string): void {
    if (this.sendChatFn && this.status === 'connected') {
      this.sendChatFn({ m });
    }
  }

  public onChat(cb: (playerId: string, m: string) => void): () => void {
    this.chatListeners.add(cb);
    return () => {
      this.chatListeners.delete(cb);
    };
  }

  public sendCabinState(state: P2PCabinStateMsg, targetPeerId?: string): void {
    if (this.sendCabinStateFn && this.status === 'connected') {
      this.sendCabinStateFn(state, targetPeerId);
    }
  }

  public sendCabinEdit(edit: P2PCabinEditMsg, targetPeerId?: string): void {
    if (this.sendCabinEditFn && this.status === 'connected') {
      this.sendCabinEditFn(edit, targetPeerId);
    }
  }

  public sendCabinMode(msg: P2PCabinModeMsg, targetPeerId?: string): void {
    if (this.sendCabinModeFn && this.status === 'connected') {
      this.sendCabinModeFn(msg, targetPeerId);
    }
  }

  public onPlayersChange(cb: (players: Map<string, PlayerNetState>) => void): () => void {
    this.playersListeners.add(cb);
    cb(new Map(this.players));
    return () => {
      this.playersListeners.delete(cb);
    };
  }

  public onEmote(cb: (playerId: string, e: EmoteId) => void): () => void {
    this.emoteListeners.add(cb);
    return () => {
      this.emoteListeners.delete(cb);
    };
  }

  public onCabinState(cb: (peerId: string, state: P2PCabinStateMsg) => void): () => void {
    this.cabinStateListeners.add(cb);
    return () => {
      this.cabinStateListeners.delete(cb);
    };
  }

  public onCabinEdit(cb: (peerId: string, edit: P2PCabinEditMsg) => void): () => void {
    this.cabinEditListeners.add(cb);
    return () => {
      this.cabinEditListeners.delete(cb);
    };
  }

  public onCabinMode(cb: (peerId: string, msg: P2PCabinModeMsg) => void): () => void {
    this.cabinModeListeners.add(cb);
    return () => {
      this.cabinModeListeners.delete(cb);
    };
  }

  public onPeerJoin(cb: (peerId: string) => void): () => void {
    this.peerJoinListeners.add(cb);
    return () => {
      this.peerJoinListeners.delete(cb);
    };
  }

  public onPeerLeave(cb: (peerId: string) => void): () => void {
    this.peerLeaveListeners.add(cb);
    return () => {
      this.peerLeaveListeners.delete(cb);
    };
  }

  public onStatusChange(cb: (status: TransportStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  private setStatus(status: TransportStatus): void {
    this.status = status;
    for (const cb of this.statusListeners) {
      cb(status);
    }
  }

  private notifyPlayers(): void {
    const copy = new Map(this.players);
    for (const cb of this.playersListeners) {
      cb(copy);
    }
  }

  private notifyEmote(playerId: string, emote: EmoteId): void {
    for (const cb of this.emoteListeners) {
      cb(playerId, emote);
    }
  }

  private notifyCabinState(peerId: string, state: P2PCabinStateMsg): void {
    for (const cb of this.cabinStateListeners) {
      cb(peerId, state);
    }
  }

  private notifyCabinEdit(peerId: string, edit: P2PCabinEditMsg): void {
    for (const cb of this.cabinEditListeners) {
      cb(peerId, edit);
    }
  }

  private notifyCabinMode(peerId: string, msg: P2PCabinModeMsg): void {
    for (const cb of this.cabinModeListeners) {
      cb(peerId, msg);
    }
  }

  private notifyPeerJoin(peerId: string): void {
    for (const cb of this.peerJoinListeners) {
      cb(peerId);
    }
  }

  private notifyPeerLeave(peerId: string): void {
    for (const cb of this.peerLeaveListeners) {
      cb(peerId);
    }
  }

  /**
   * Rate limit: more than 15 messages/s from one peer are dropped.
   * Uses a sliding 1-second window.
   */
  private checkRateLimit(peerId: string): boolean {
    const now = this.clock();
    let timestamps = this.peerMessageTimestamps.get(peerId);
    if (!timestamps) {
      timestamps = [];
      this.peerMessageTimestamps.set(peerId, timestamps);
    }

    const windowStart = now - 1000;
    timestamps = timestamps.filter((t) => t > windowStart);

    if (timestamps.length >= 15) {
      this.peerMessageTimestamps.set(peerId, timestamps);
      return false; // drop message
    }

    timestamps.push(now);
    this.peerMessageTimestamps.set(peerId, timestamps);
    return true;
  }
}
