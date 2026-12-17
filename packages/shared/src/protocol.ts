import { sanitizeWear } from './wardrobe.js';
import {
  CABIN_GRID_HEIGHT,
  CABIN_GRID_WIDTH,
  EMOTE_IDS,
  MAX_CABIN_EDIT_BYTES,
  MAX_CABIN_ITEMS,
  MAX_CABIN_MODE_BYTES,
  MAX_CABIN_STATE_BYTES,
  MAX_CABIN_UNLOCKED,
  MAX_CHAT_LEN,
  MAX_FRAME_BYTES,
  MAX_NAME_LEN,
  PUBLIC_ROOM_CODE,
  WORLD_HEIGHT_PX,
  WORLD_WIDTH_PX,
} from './constants.js';
import type { AssetDef, CatalogIndex } from './content/types.js';
import { isSlug } from './content/validators.js';
import type {
  BiomeId,
  CabinItem,
  CabinPermissionMode,
  ClientMessage,
  EmoteId,
  Facing,
  Outfit,
  P2PCabinEditMsg,
  P2PCabinModeMsg,
  P2PCabinStateMsg,
  P2PChatMsg,
  P2PEmoteMsg,
  P2PPlayerMsg,
  PlayerAction,
  PlayerNetState,
  PomoBadge,
  ServerMessage,
} from './types.js';

const BIOME_ID_RE = /^[a-z][a-z0-9_]{0,31}$/;
const VALID_FACINGS = new Set<string>([
  'left',
  'right',
  'up',
  'down',
  'up-left',
  'up-right',
  'down-left',
  'down-right',
]);
const VALID_ACTIONS = new Set<string>([
  'idle',
  'walk',
  'run',
  'jump',
  'runjump',
  'sit',
  'vibe',
  'sleep',
  'celebrate',
  'swim',
]);
const VALID_POMO = new Set<string>(['none', 'focus', 'break']);
const VALID_EMOTES = new Set<string>(EMOTE_IDS);

export function isBiomeId(v: unknown): v is BiomeId {
  return typeof v === 'string' && BIOME_ID_RE.test(v);
}

export function isFacing(v: unknown): v is Facing {
  return typeof v === 'string' && VALID_FACINGS.has(v);
}

export function isPlayerAction(v: unknown): v is PlayerAction {
  return typeof v === 'string' && VALID_ACTIONS.has(v);
}

export function isPomoBadge(v: unknown): v is PomoBadge {
  return typeof v === 'string' && VALID_POMO.has(v);
}

export function isEmoteId(v: unknown): v is EmoteId {
  return typeof v === 'string' && VALID_EMOTES.has(v);
}

export function isValidOutfit(v: unknown): v is Outfit {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.baseId === 'string' &&
    typeof o.hatId === 'string' &&
    typeof o.colorHex === 'string'
  );
}

/** Only the fields an outfit is allowed to carry, with `wear` reduced to known choices. */
export function cleanOutfit(o: Outfit): Outfit {
  const wear = sanitizeWear(o.wear);
  return { baseId: o.baseId, hatId: o.hatId, colorHex: o.colorHex, ...(wear ? { wear } : {}) };
}

export function isValidPlayerNetState(v: unknown): v is PlayerNetState {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const p = v as Record<string, unknown>;
  if (!isValidOutfit(p.outfit)) return false;
  return (
    typeof p.id === 'string' &&
    p.id.length > 0 &&
    typeof p.name === 'string' &&
    typeof p.x === 'number' &&
    Number.isFinite(p.x) &&
    typeof p.y === 'number' &&
    Number.isFinite(p.y) &&
    isBiomeId(p.biome) &&
    isFacing(p.facing) &&
    isPlayerAction(p.action) &&
    isPomoBadge(p.pomo)
  );
}

/**
 * Sanitize player name:
 * keep only ASCII letters, digits and spaces; collapse spaces; trim; cut to 16;
 * return 'Wanderer' if empty.
 */
export function sanitizeName(s: unknown): string {
  if (typeof s !== 'string') return 'Wanderer';
  const ascii = s.replace(/[^a-zA-Z0-9 ]/g, '');
  const collapsed = ascii.replace(/ +/g, ' ');
  const trimmed = collapsed.trim();
  const truncated = trimmed.slice(0, MAX_NAME_LEN);
  return truncated.length > 0 ? truncated : 'Wanderer';
}

/**
 * Clamp coordinates to world boundaries [0, WORLD_WIDTH_PX] and [0, WORLD_HEIGHT_PX].
 */
export function clampToWorld(
  x: number,
  y: number
): { x: number; y: number } {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;
  const clampedX = Math.max(0, Math.min(safeX, WORLD_WIDTH_PX));
  const clampedY = Math.max(0, Math.min(safeY, WORLD_HEIGHT_PX));

  return {
    x: clampedX,
    y: clampedY,
  };
}

/**
 * Validate room code: /^[a-z0-9-]{3,32}$/ and not equal to PUBLIC_ROOM_CODE.
 */
export function isValidRoomCode(s: unknown): boolean {
  if (typeof s !== 'string') return false;
  if (s === PUBLIC_ROOM_CODE) return false;
  return /^[a-z0-9-]{3,32}$/.test(s);
}

const textEncoder = new TextEncoder();

/**
 * Parse client -> server message. Returns typed ClientMessage or null. Never throws.
 */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== 'string') return null;
  if (textEncoder.encode(raw).length > MAX_FRAME_BYTES) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const msg = parsed as Record<string, unknown>;

  switch (msg.t) {
    case 'hello': {
      if (typeof msg.name !== 'string' || msg.name.length > 64) {
        return null;
      }
      if (!isValidOutfit(msg.outfit)) {
        return null;
      }
      return {
        t: 'hello',
        name: sanitizeName(msg.name),
        outfit: cleanOutfit(msg.outfit),
      };
    }
    case 'outfit': {
      if (!isValidOutfit(msg.outfit)) return null;
      return { t: 'outfit', outfit: cleanOutfit(msg.outfit) };
    }
    case 'state': {
      if (typeof msg.x !== 'number' || !Number.isFinite(msg.x)) return null;
      if (typeof msg.y !== 'number' || !Number.isFinite(msg.y)) return null;
      if (!isBiomeId(msg.biome)) return null;
      if (!isFacing(msg.facing)) return null;
      if (!isPlayerAction(msg.action)) return null;
      if (!isPomoBadge(msg.pomo)) return null;
      return {
        t: 'state',
        x: msg.x,
        y: msg.y,
        biome: msg.biome,
        facing: msg.facing,
        action: msg.action,
        pomo: msg.pomo,
      };
    }
    case 'emote': {
      if (!isEmoteId(msg.e)) return null;
      return {
        t: 'emote',
        e: msg.e,
      };
    }
    case 'chat': {
      const m = sanitizeChat(msg.m);
      if (!m) return null;
      return { t: 'chat', m };
    }
    default:
      return null;
  }
}

/**
 * Parse server -> client message. Returns typed ServerMessage or null. Never throws.
 */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== 'string') return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const msg = parsed as Record<string, unknown>;

  switch (msg.t) {
    case 'welcome': {
      if (typeof msg.id !== 'string' || msg.id.length === 0) return null;
      if (msg.name !== undefined && (typeof msg.name !== 'string' || msg.name.length === 0)) return null;
      if (!Array.isArray(msg.players)) return null;
      for (const p of msg.players) {
        if (!isValidPlayerNetState(p)) return null;
      }
      return {
        t: 'welcome',
        id: msg.id,
        ...(typeof msg.name === 'string' ? { name: msg.name } : {}),
        players: msg.players as PlayerNetState[],
      };
    }
    case 'snap': {
      if (!Array.isArray(msg.players) || !Array.isArray(msg.left)) return null;
      for (const p of msg.players) {
        if (!isValidPlayerNetState(p)) return null;
      }
      for (const leftId of msg.left) {
        if (typeof leftId !== 'string') return null;
      }
      return {
        t: 'snap',
        players: msg.players as PlayerNetState[],
        left: msg.left as string[],
      };
    }
    case 'emote': {
      if (typeof msg.id !== 'string' || msg.id.length === 0) return null;
      if (!isEmoteId(msg.e)) return null;
      return {
        t: 'emote',
        id: msg.id,
        e: msg.e,
      };
    }
    case 'chat': {
      if (typeof msg.id !== 'string' || msg.id.length === 0) return null;
      const m = sanitizeChat(msg.m);
      if (!m) return null;
      return { t: 'chat', id: msg.id, m };
    }
    case 'full': {
      return { t: 'full' };
    }
    default:
      return null;
  }
}

/**
 * Validate P2P player state message. Returns typed P2PPlayerMsg or null. Never throws.
 */
export function validateP2PPlayer(v: unknown): P2PPlayerMsg | null {
  if (v == null) return null;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }

  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    return null;
  }

  const p = v as Record<string, unknown>;
  if (
    typeof p.name !== 'string' ||
    p.name.length > 64 ||
    typeof p.x !== 'number' ||
    !Number.isFinite(p.x) ||
    typeof p.y !== 'number' ||
    !Number.isFinite(p.y) ||
    !isBiomeId(p.biome) ||
    !isFacing(p.facing) ||
    !isPlayerAction(p.action) ||
    !isValidOutfit(p.outfit) ||
    !isPomoBadge(p.pomo)
  ) {
    return null;
  }

  return {
    name: sanitizeName(p.name),
    x: p.x,
    y: p.y,
    biome: p.biome,
    facing: p.facing,
    action: p.action,
    outfit: cleanOutfit(p.outfit),
    pomo: p.pomo,
  };
}

/**
 * Clean a speech-bubble message: printable characters only, whitespace collapsed, cut to MAX_CHAT_LEN.
 * Returns null when nothing is left. Never throws.
 */
export function sanitizeChat(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const clean = v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cut = Array.from(clean).slice(0, MAX_CHAT_LEN).join('').trim();
  return cut.length > 0 ? cut : null;
}

/**
 * Validate P2P chat message. Returns typed P2PChatMsg or null. Never throws.
 */
export function validateChat(v: unknown): P2PChatMsg | null {
  if (v == null) return null;
  if (typeof v === 'string') {
    try {
      const parsed = JSON.parse(v);
      if (parsed && typeof parsed === 'object') v = parsed;
    } catch {
      // not JSON
    }
  }
  if (typeof v === 'object' && v !== null && 'm' in v) {
    const m = sanitizeChat((v as { m: unknown }).m);
    if (m) return { m };
  }
  return null;
}

/**
 * Validate P2P emote message. Returns typed P2PEmoteMsg or null. Never throws.
 */
export function validateEmote(v: unknown): P2PEmoteMsg | null {
  if (v == null) return null;
  if (typeof v === 'string') {
    try {
      const parsed = JSON.parse(v);
      if (parsed && typeof parsed === 'object') {
        v = parsed;
      }
    } catch {
      // not JSON
    }
  }

  if (typeof v === 'object' && v !== null && 'e' in v) {
    const e = (v as { e: unknown }).e;
    if (isEmoteId(e)) {
      return { e };
    }
  }

  if (typeof v === 'string' && isEmoteId(v)) {
    return { e: v };
  }

  return null;
}

export interface CabinProtocolValidationOptions {
  catalog?: Pick<CatalogIndex, 'assets'> | readonly AssetDef[] | null;
  unlocked?: ReadonlySet<string> | readonly string[] | null;
  gridWidth?: number;
  gridHeight?: number;
  maxItems?: number;
  maxBytes?: number;
}

export function isCabinPermissionMode(v: unknown): v is CabinPermissionMode {
  return v === 'look' || v === 'decorate';
}

export function isCabinCell(
  gx: unknown,
  gy: unknown,
  gridWidth: number = CABIN_GRID_WIDTH,
  gridHeight: number = CABIN_GRID_HEIGHT
): boolean {
  return (
    typeof gx === 'number' &&
    typeof gy === 'number' &&
    Number.isInteger(gx) &&
    Number.isInteger(gy) &&
    gx >= 0 &&
    gx < gridWidth &&
    gy >= 0 &&
    gy < gridHeight
  );
}

function parsePlainObjectWithMaxBytes(
  v: unknown,
  maxBytes: number
): Record<string, unknown> | null {
  if (v == null) return null;
  if (typeof v === 'string') {
    if (textEncoder.encode(v).length > maxBytes) return null;
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    return null;
  }
  try {
    const serialized = JSON.stringify(v);
    if (typeof serialized !== 'string' || textEncoder.encode(serialized).length > maxBytes) {
      return null;
    }
  } catch {
    return null;
  }
  return v as Record<string, unknown>;
}

function resolveCatalogMap(
  catalog: CabinProtocolValidationOptions['catalog']
): Map<string, AssetDef> | null {
  if (!catalog) return null;
  const list = Array.isArray(catalog)
    ? catalog
    : 'assets' in catalog && Array.isArray(catalog.assets)
      ? catalog.assets
      : null;
  if (!list) return null;
  const map = new Map<string, AssetDef>();
  for (const asset of list) {
    map.set(asset.id, asset);
  }
  return map;
}

function resolveUnlockedSet(
  unlocked: CabinProtocolValidationOptions['unlocked']
): Set<string> | null {
  if (!unlocked) return null;
  return unlocked instanceof Set ? new Set(unlocked) : new Set(unlocked);
}

function isAllowedCabinAsset(
  assetId: unknown,
  catalogMap: Map<string, AssetDef> | null,
  unlockedSet: Set<string> | null
): assetId is string {
  if (!isSlug(assetId)) return false;
  if (catalogMap) {
    const asset = catalogMap.get(assetId);
    if (!asset || asset.cabinPlaceable !== true) return false;
  }
  if (unlockedSet && !unlockedSet.has(assetId)) {
    return false;
  }
  return true;
}

/**
 * Validate P2P `cabin_mode` message (`{ mode }`). Returns typed message or null. Never throws.
 */
export function validateCabinMode(
  v: unknown,
  options?: Pick<CabinProtocolValidationOptions, 'maxBytes'>
): P2PCabinModeMsg | null {
  const maxBytes = options?.maxBytes ?? MAX_CABIN_MODE_BYTES;
  const msg = parsePlainObjectWithMaxBytes(v, maxBytes);
  if (!msg || !isCabinPermissionMode(msg.mode)) {
    return null;
  }
  return { mode: msg.mode };
}

/**
 * Validate P2P `cabin_edit` message (`{ op: 'place' | 'move' | 'remove', ... }`).
 * Rejects invalid, oversized, off-grid, unknown, or non-placeable edits. Never throws.
 */
export function validateCabinEdit(
  v: unknown,
  options?: CabinProtocolValidationOptions
): P2PCabinEditMsg | null {
  const maxBytes = options?.maxBytes ?? MAX_CABIN_EDIT_BYTES;
  const gridWidth = options?.gridWidth ?? CABIN_GRID_WIDTH;
  const gridHeight = options?.gridHeight ?? CABIN_GRID_HEIGHT;

  const msg = parsePlainObjectWithMaxBytes(v, maxBytes);
  if (!msg) return null;

  const catalogMap = resolveCatalogMap(options?.catalog);
  const unlockedSet = resolveUnlockedSet(options?.unlocked);

  switch (msg.op) {
    case 'place': {
      if (!isAllowedCabinAsset(msg.assetId, catalogMap, unlockedSet)) {
        return null;
      }
      if (!isCabinCell(msg.gx, msg.gy, gridWidth, gridHeight)) {
        return null;
      }
      return {
        op: 'place',
        assetId: msg.assetId,
        gx: msg.gx as number,
        gy: msg.gy as number,
      };
    }
    case 'move': {
      if (
        !isCabinCell(msg.fromGx, msg.fromGy, gridWidth, gridHeight) ||
        !isCabinCell(msg.toGx, msg.toGy, gridWidth, gridHeight)
      ) {
        return null;
      }
      return {
        op: 'move',
        fromGx: msg.fromGx as number,
        fromGy: msg.fromGy as number,
        toGx: msg.toGx as number,
        toGy: msg.toGy as number,
      };
    }
    case 'remove': {
      if (!isCabinCell(msg.gx, msg.gy, gridWidth, gridHeight)) {
        return null;
      }
      return {
        op: 'remove',
        gx: msg.gx as number,
        gy: msg.gy as number,
      };
    }
    default:
      return null;
  }
}

/**
 * Validate P2P `cabin_state` message (`{ mode, layout, unlocked? }`).
 * Enforces size cap and the same rules as `validateLayout`, rejecting any invalid,
 * oversized, off-grid, overlapping, or unknown-asset layout. Never throws.
 */
export function validateCabinState(
  v: unknown,
  options?: CabinProtocolValidationOptions
): P2PCabinStateMsg | null {
  const maxBytes = options?.maxBytes ?? MAX_CABIN_STATE_BYTES;
  const maxItems = options?.maxItems ?? MAX_CABIN_ITEMS;
  const gridWidth = options?.gridWidth ?? CABIN_GRID_WIDTH;
  const gridHeight = options?.gridHeight ?? CABIN_GRID_HEIGHT;

  const msg = parsePlainObjectWithMaxBytes(v, maxBytes);
  if (!msg || !isCabinPermissionMode(msg.mode)) {
    return null;
  }

  const rawLayout = msg.layout;
  if (
    !rawLayout ||
    typeof rawLayout !== 'object' ||
    Array.isArray(rawLayout) ||
    !Array.isArray((rawLayout as Record<string, unknown>).items)
  ) {
    return null;
  }

  const rawItems = (rawLayout as { items: unknown[] }).items;
  if (rawItems.length > maxItems) {
    return null;
  }

  const catalogMap = resolveCatalogMap(options?.catalog);
  const unlockedSet = resolveUnlockedSet(options?.unlocked);
  const occupied = new Set<string>();
  const validItems: CabinItem[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return null;
    }
    const { assetId, gx, gy } = entry as Record<string, unknown>;
    if (!isAllowedCabinAsset(assetId, catalogMap, unlockedSet)) {
      return null;
    }
    if (!isCabinCell(gx, gy, gridWidth, gridHeight)) {
      return null;
    }
    const cellKey = `${gx as number},${gy as number}`;
    if (occupied.has(cellKey)) {
      return null;
    }
    occupied.add(cellKey);
    validItems.push({ assetId, gx: gx as number, gy: gy as number });
  }

  let validatedUnlocked: string[] | undefined;
  if (msg.unlocked !== undefined) {
    if (!Array.isArray(msg.unlocked) || msg.unlocked.length > MAX_CABIN_UNLOCKED) {
      return null;
    }
    const seen = new Set<string>();
    const list: string[] = [];
    for (const id of msg.unlocked) {
      if (!isSlug(id)) {
        return null;
      }
      if (!seen.has(id)) {
        seen.add(id);
        list.push(id);
      }
    }
    validatedUnlocked = list;
  }

  let validatedHostName: string | undefined;
  if (msg.hostName !== undefined) {
    if (typeof msg.hostName !== 'string') {
      return null;
    }
    validatedHostName = sanitizeName(msg.hostName);
  }

  return {
    mode: msg.mode,
    layout: { items: validItems },
    ...(validatedUnlocked !== undefined ? { unlocked: validatedUnlocked } : {}),
    ...(validatedHostName !== undefined ? { hostName: validatedHostName } : {}),
  };
}
