import type { EmoteId } from './types.js';

export const TILE_SIZE = 32;
export const VIRTUAL_WIDTH_PX = 640;
export const VIRTUAL_HEIGHT_PX = 360;
export const MAP_WIDTH_TILES = 128;
export const MAP_HEIGHT_TILES = 64;
export const WORLD_WIDTH_PX = MAP_WIDTH_TILES * TILE_SIZE;
export const WORLD_HEIGHT_PX = MAP_HEIGHT_TILES * TILE_SIZE;

export const PLAYER_SPEED_PX_S = 160;
/** Hold Shift to run. */
export const PLAYER_RUN_SPEED_PX_S = 280;
/** A jump (Space) lasts this long and lifts the figure this many pixels at its peak. */
export const PLAYER_JUMP_MS = 520;
export const PLAYER_JUMP_HEIGHT_PX = 24;

export const NET_SEND_HZ = 10;
export const NET_HEARTBEAT_MS = 2000;

export const MAX_NAME_LEN = 16;
export const MAX_FRAME_BYTES = 512;

export const P2P_MAX_PEERS = 10;

export const EMOTE_HOLD_MS = 3500;

/** Speech bubbles: short, transient, never stored or listed anywhere */
export const MAX_CHAT_LEN = 80;
export const CHAT_COOLDOWN_MS = 1500;
export const CHAT_BUBBLE_MS = 6000;
export const AFK_MS = 300000;

export const TELEPORT_SNAP_PX = 256;
export const INTERP_DELAY_MS = 140;

export const EMOTE_IDS: readonly EmoteId[] = [
  'heart',
  'coffee',
  'music',
  'wave',
  'zzz',
  'sparkle',
] as const;

export const PUBLIC_ROOM_CODE = 'public';

export const CABIN_GRID_WIDTH = 12;
export const CABIN_GRID_HEIGHT = 8;
export const CABIN_GRID_OFFSET_X = 2;
export const CABIN_GRID_OFFSET_Y = 2;
export const MAX_CABIN_ITEMS = 64;
export const MAX_CABIN_STATE_BYTES = 16384;
export const MAX_CABIN_EDIT_BYTES = 512;
export const MAX_CABIN_MODE_BYTES = 128;
export const MAX_CABIN_UNLOCKED = 256;
