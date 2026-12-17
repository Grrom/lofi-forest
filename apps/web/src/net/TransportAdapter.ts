import type {
  EmoteId,
  P2PCabinEditMsg,
  P2PCabinModeMsg,
  P2PCabinStateMsg,
  PlayerNetState,
} from '@lofi/shared';

export type TransportMode = 'solo' | 'p2p' | 'public';
export type TransportStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'room_full';

export interface TransportAdapter {
  readonly mode: TransportMode;
  readonly isHost?: boolean;
  connect(): Promise<void>;
  disconnect(): void;
  sendLocalState(state: Omit<PlayerNetState, 'id'>): void;
  sendEmote(e: EmoteId): void;
  onPlayersChange(cb: (players: Map<string, PlayerNetState>) => void): () => void;
  onEmote(cb: (playerId: string, e: EmoteId) => void): () => void;
  /** Speech bubbles: optional so older transports and test doubles keep working */
  sendChat?(m: string): void;
  onChat?(cb: (playerId: string, m: string) => void): () => void;
  onStatusChange(cb: (status: TransportStatus) => void): () => void;

  sendCabinState?(state: P2PCabinStateMsg, targetPeerId?: string): void;
  sendCabinEdit?(edit: P2PCabinEditMsg, targetPeerId?: string): void;
  sendCabinMode?(msg: P2PCabinModeMsg, targetPeerId?: string): void;
  onCabinState?(cb: (peerId: string, state: P2PCabinStateMsg) => void): () => void;
  onCabinEdit?(cb: (peerId: string, edit: P2PCabinEditMsg) => void): () => void;
  onCabinMode?(cb: (peerId: string, msg: P2PCabinModeMsg) => void): () => void;
  onPeerJoin?(cb: (peerId: string) => void): () => void;
  onPeerLeave?(cb: (peerId: string) => void): () => void;
}
