export type BiomeId = string;
export type EmoteId = 'heart' | 'coffee' | 'music' | 'wave' | 'zzz' | 'sparkle';
export type Facing =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'up-left'
  | 'up-right'
  | 'down-left'
  | 'down-right';
export type PlayerAction =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'runjump'
  | 'sit'
  | 'vibe'
  | 'sleep'
  | 'celebrate'
  | 'swim';
export type PomoBadge = 'none' | 'focus' | 'break';

export interface Outfit {
  baseId: string;
  hatId: string;
  colorHex: string;
  /** The rest of the wardrobe, as encoded by `encodeWear`. Absent when everything is at its default. */
  wear?: string;
}

export interface PlayerNetState {
  id: string;
  name: string;
  x: number;
  y: number;
  biome: BiomeId;
  facing: Facing;
  action: PlayerAction;
  outfit: Outfit;
  pomo: PomoBadge;
}

export interface ClientHelloMsg {
  t: 'hello';
  name: string;
  outfit: Outfit;
}

/** A change of clothes after the hello. */
export interface ClientOutfitMsg {
  t: 'outfit';
  outfit: Outfit;
}

export interface ClientStateMsg {
  t: 'state';
  x: number;
  y: number;
  biome: BiomeId;
  facing: Facing;
  action: PlayerAction;
  pomo: PomoBadge;
}

export interface ClientEmoteMsg {
  t: 'emote';
  e: EmoteId;
}

export interface ClientChatMsg {
  t: 'chat';
  m: string;
}

export type ClientMessage =
  | ClientHelloMsg
  | ClientOutfitMsg
  | ClientStateMsg
  | ClientEmoteMsg
  | ClientChatMsg;

export interface ServerWelcomeMsg {
  t: 'welcome';
  id: string;
  name?: string;
  players: PlayerNetState[];
}

export interface ServerSnapMsg {
  t: 'snap';
  players: PlayerNetState[];
  left: string[];
}

export interface ServerEmoteMsg {
  t: 'emote';
  id: string;
  e: EmoteId;
}

export interface ServerChatMsg {
  t: 'chat';
  id: string;
  m: string;
}

export interface ServerFullMsg {
  t: 'full';
}

export type ServerMessage =
  | ServerWelcomeMsg
  | ServerSnapMsg
  | ServerEmoteMsg
  | ServerChatMsg
  | ServerFullMsg;

export type P2PPlayerMsg = Omit<PlayerNetState, 'id'>;

export interface P2PEmoteMsg {
  e: EmoteId;
}

export interface P2PChatMsg {
  m: string;
}

export type CabinPermissionMode = 'look' | 'decorate';

export interface CabinItem {
  assetId: string;
  gx: number;
  gy: number;
}

export interface CabinLayout {
  items: CabinItem[];
}

export interface P2PCabinStateMsg {
  mode: CabinPermissionMode;
  layout: CabinLayout;
  unlocked?: string[];
  hostName?: string;
}

export interface P2PCabinPlaceEditMsg {
  op: 'place';
  assetId: string;
  gx: number;
  gy: number;
}

export interface P2PCabinMoveEditMsg {
  op: 'move';
  fromGx: number;
  fromGy: number;
  toGx: number;
  toGy: number;
}

export interface P2PCabinRemoveEditMsg {
  op: 'remove';
  gx: number;
  gy: number;
}

export type P2PCabinEditMsg =
  | P2PCabinPlaceEditMsg
  | P2PCabinMoveEditMsg
  | P2PCabinRemoveEditMsg;

export interface P2PCabinModeMsg {
  mode: CabinPermissionMode;
}
