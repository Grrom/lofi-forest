import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AFK_MS,
  CABIN_GRID_HEIGHT,
  CABIN_GRID_WIDTH,
  clampToWorld,
  EMOTE_HOLD_MS,
  EMOTE_IDS,
  INTERP_DELAY_MS,
  isBiomeId,
  isValidRoomCode,
  type AssetDef,
  type BiomeId,
  type CatalogIndex,
  MAP_HEIGHT_TILES,
  MAP_WIDTH_TILES,
  MAX_CABIN_EDIT_BYTES,
  MAX_CABIN_ITEMS,
  MAX_CABIN_MODE_BYTES,
  MAX_CABIN_STATE_BYTES,
  MAX_FRAME_BYTES,
  MAX_NAME_LEN,
  NET_HEARTBEAT_MS,
  NET_SEND_HZ,
  P2P_MAX_PEERS,
  parseClientMessage,
  parseServerMessage,
  PLAYER_SPEED_PX_S,
  PUBLIC_ROOM_CODE,
  sanitizeName,
  TELEPORT_SNAP_PX,
  TILE_SIZE,
  validateCabinEdit,
  validateCabinMode,
  validateCabinState,
  validateEmote,
  validateP2PPlayer,
  WORLD_HEIGHT_PX,
  WORLD_WIDTH_PX,
} from './index.js';

describe('Issue #2 Acceptance Criteria', () => {
  // Acceptance criterion:
  // Tests: `parseClientMessage` returns null for each of these inputs:
  // - a string over 512 UTF-8 bytes
  // - invalid JSON
  // - unknown `t`
  // - an invalid enum value (biome, facing, action, pomo, emote)
  // - `NaN`, `Infinity` or a non-number coordinate
  // - a raw name over 64 chars
  // - missing fields
  describe('parseClientMessage returns null for invalid inputs', () => {
    it('returns null for a string over 512 UTF-8 bytes', () => {
      // Create a payload that exceeds 512 UTF-8 bytes
      const longPadding = 'a'.repeat(513);
      expect(parseClientMessage(longPadding)).toBeNull();

      // Multibyte characters exceeding 512 bytes
      const multiBytePayload = JSON.stringify({
        t: 'hello',
        name: 'test',
        outfit: { baseId: 'b', hatId: 'h', colorHex: '#fff' },
        pad: '🌲'.repeat(130), // each 🌲 is 4 bytes, 130 * 4 = 520 bytes
      });
      expect(parseClientMessage(multiBytePayload)).toBeNull();
    });

    it('returns null for invalid JSON', () => {
      expect(parseClientMessage('{t:hello')).toBeNull();
      expect(parseClientMessage('not-even-json')).toBeNull();
      expect(parseClientMessage('')).toBeNull();
    });

    it('returns null for unknown t', () => {
      const msg = JSON.stringify({ t: 'unknown_type' });
      expect(parseClientMessage(msg)).toBeNull();

      const missingT = JSON.stringify({
        x: 10,
        y: 20,
        biome: 'forest',
        facing: 'down',
        action: 'idle',
        pomo: 'none',
      });
      expect(parseClientMessage(missingT)).toBeNull();
    });

    it('returns null for an invalid enum value (biome, facing, action, pomo, emote)', () => {
      const validState = {
        t: 'state',
        x: 100,
        y: 200,
        biome: 'forest',
        facing: 'down',
        action: 'idle',
        pomo: 'none',
      };

      // Invalid biome
      expect(
        parseClientMessage(JSON.stringify({ ...validState, biome: 'Cafe!' }))
      ).toBeNull();
      expect(
        parseClientMessage(JSON.stringify({ ...validState, biome: 123 }))
      ).toBeNull();

      // Invalid facing
      expect(
        parseClientMessage(
          JSON.stringify({ ...validState, facing: 'diagonal' })
        )
      ).toBeNull();

      // Invalid action
      expect(
        parseClientMessage(JSON.stringify({ ...validState, action: 'flying' }))
      ).toBeNull();

      // Invalid pomo
      expect(
        parseClientMessage(JSON.stringify({ ...validState, pomo: 'working' }))
      ).toBeNull();

      // Invalid emote
      expect(
        parseClientMessage(JSON.stringify({ t: 'emote', e: 'fire' }))
      ).toBeNull();
    });

    it('accepts the four diagonal facings', () => {
      const state = { t: 'state', x: 10, y: 20, biome: 'forest', action: 'walk', pomo: 'none' };
      for (const facing of ['up-left', 'up-right', 'down-left', 'down-right']) {
        const msg = parseClientMessage(JSON.stringify({ ...state, facing }));
        expect(msg).not.toBeNull();
        expect(msg && 'facing' in msg && msg.facing).toBe(facing);
      }
    });

    it('returns null for NaN, Infinity or a non-number coordinate', () => {
      const baseState = {
        t: 'state',
        biome: 'forest',
        facing: 'down',
        action: 'idle',
        pomo: 'none',
      };

      // Non-number types and null
      expect(
        parseClientMessage(JSON.stringify({ ...baseState, x: null, y: 100 }))
      ).toBeNull();
      expect(
        parseClientMessage(JSON.stringify({ ...baseState, x: '100', y: 100 }))
      ).toBeNull();
      expect(
        parseClientMessage(JSON.stringify({ ...baseState, x: 100, y: true }))
      ).toBeNull();

      // Valid JSON numbers that parse to Infinity / -Infinity in JavaScript (e.g. 1e999)
      // Note: JSON.parse('1e999') === Infinity and JSON.parse('-1e999') === -Infinity
      expect(JSON.parse('1e999')).toBe(Infinity);
      expect(JSON.parse('-1e999')).toBe(-Infinity);
      expect(
        parseClientMessage(
          '{"t":"state","x":1e999,"y":100,"biome":"forest","facing":"down","action":"idle","pomo":"none"}'
        )
      ).toBeNull();
      expect(
        parseClientMessage(
          '{"t":"state","x":100,"y":-1e999,"biome":"forest","facing":"down","action":"idle","pomo":"none"}'
        )
      ).toBeNull();

      // Literal NaN and Infinity in JSON strings are invalid JSON syntax and also rejected
      expect(
        parseClientMessage(
          '{"t":"state","x":NaN,"y":100,"biome":"forest","facing":"down","action":"idle","pomo":"none"}'
        )
      ).toBeNull();
      expect(
        parseClientMessage(
          '{"t":"state","x":Infinity,"y":100,"biome":"forest","facing":"down","action":"idle","pomo":"none"}'
        )
      ).toBeNull();
      expect(
        parseClientMessage(
          '{"t":"state","x":100,"y":-Infinity,"biome":"forest","facing":"down","action":"idle","pomo":"none"}'
        )
      ).toBeNull();
    });

    it('returns null for a raw name over 64 chars', () => {
      const validOutfit = { baseId: 'base1', hatId: 'hat1', colorHex: '#ffffff' };
      const longName = 'a'.repeat(65);
      expect(
        parseClientMessage(
          JSON.stringify({ t: 'hello', name: longName, outfit: validOutfit })
        )
      ).toBeNull();

      // 64 chars should be accepted (and then sanitized/truncated to 16 by sanitizeName)
      const exactly64 = 'a'.repeat(64);
      const parsed = parseClientMessage(
        JSON.stringify({ t: 'hello', name: exactly64, outfit: validOutfit })
      );
      expect(parsed).not.toBeNull();
      expect(parsed?.t).toBe('hello');
      if (parsed?.t === 'hello') {
        expect(parsed.name).toBe('a'.repeat(16));
      }
    });

    it('returns null for missing fields', () => {
      // Missing fields in hello
      expect(parseClientMessage(JSON.stringify({ t: 'hello' }))).toBeNull();
      expect(
        parseClientMessage(JSON.stringify({ t: 'hello', name: 'Alice' }))
      ).toBeNull();
      expect(
        parseClientMessage(
          JSON.stringify({
            t: 'hello',
            name: 'Alice',
            outfit: { baseId: 'b' }, // missing hatId and colorHex
          })
        )
      ).toBeNull();

      // Missing fields in state
      expect(
        parseClientMessage(JSON.stringify({ t: 'state', x: 10, y: 20 }))
      ).toBeNull();
      expect(
        parseClientMessage(
          JSON.stringify({
            t: 'state',
            x: 10,
            y: 20,
            biome: 'lake',
            facing: 'up',
            action: 'walk',
            // missing pomo
          })
        )
      ).toBeNull();

      // Missing fields in emote
      expect(parseClientMessage(JSON.stringify({ t: 'emote' }))).toBeNull();
    });
  });

  // Acceptance criterion:
  // Test: a valid `state` message parses to the typed object with `x`/`y` unchanged.
  it('parses a valid state message to the typed object with x/y unchanged', () => {
    const raw = JSON.stringify({
      t: 'state',
      x: 123.456,
      y: 789.012,
      biome: 'lake',
      facing: 'left',
      action: 'sit',
      pomo: 'focus',
    });

    const parsed = parseClientMessage(raw);
    expect(parsed).toEqual({
      t: 'state',
      x: 123.456,
      y: 789.012,
      biome: 'lake',
      facing: 'left',
      action: 'sit',
      pomo: 'focus',
    });
  });

  // Acceptance criterion:
  // Tests: `sanitizeName('  héllo\u0000 world!!  ')` → `'hllo world'`; a 30-char name is cut to 16; `''` → `'Wanderer'`.
  describe('sanitizeName tests', () => {
    it("sanitizeName('  héllo\\u0000 world!!  ') → 'hllo world'", () => {
      expect(sanitizeName('  héllo\u0000 world!!  ')).toBe('hllo world');
    });

    it('a 30-char name is cut to 16', () => {
      const name30 = 'abcdefghijklmnopqrstuvwxyz1234';
      expect(name30.length).toBe(30);
      const sanitized = sanitizeName(name30);
      expect(sanitized.length).toBe(16);
      expect(sanitized).toBe('abcdefghijklmnop');
    });

    it("'' → 'Wanderer'", () => {
      expect(sanitizeName('')).toBe('Wanderer');
      expect(sanitizeName('    ')).toBe('Wanderer');
      expect(sanitizeName('!@#$%^&*()')).toBe('Wanderer');
      expect(sanitizeName(null as unknown as string)).toBe('Wanderer');
      expect(sanitizeName(undefined as unknown as string)).toBe('Wanderer');
    });
  });

  // Acceptance criterion:
  // Test: `clampToWorld(-5, 99999)` → `(0, WORLD_HEIGHT_PX)`.
  it('clampToWorld(-5, 99999) → (0, WORLD_HEIGHT_PX)', () => {
    const clamped = clampToWorld(-5, 99999);
    expect(clamped.x).toBe(0);
    expect(clamped.y).toBe(WORLD_HEIGHT_PX);
    expect(clamped).toEqual({ x: 0, y: WORLD_HEIGHT_PX });
  });

  // Acceptance criterion:
  // Tests: `isValidRoomCode('pine-482')` is true; `'public'`, `'AB'` and `'a b'` are false.
  describe('isValidRoomCode tests', () => {
    it("isValidRoomCode('pine-482') is true", () => {
      expect(isValidRoomCode('pine-482')).toBe(true);
      expect(isValidRoomCode('abc')).toBe(true);
      expect(isValidRoomCode('a-1-b-2')).toBe(true);
      expect(isValidRoomCode('a'.repeat(32))).toBe(true);
    });

    it("'public', 'AB' and 'a b' are false", () => {
      expect(isValidRoomCode('public')).toBe(false);
      expect(isValidRoomCode('AB')).toBe(false);
      expect(isValidRoomCode('a b')).toBe(false);

      // Additional edge cases
      expect(isValidRoomCode('ab')).toBe(false); // too short (< 3)
      expect(isValidRoomCode('a'.repeat(33))).toBe(false); // too long (> 32)
      expect(isValidRoomCode('')).toBe(false);
      expect(isValidRoomCode('pine_482')).toBe(false); // underscore not in [a-z0-9-]
      expect(isValidRoomCode(null as unknown as string)).toBe(false);
    });
  });

  // Acceptance criterion:
  // The package has no runtime `dependencies`.
  it('has no runtime dependencies in package.json', () => {
    const pkgPath = resolve(__dirname, '../package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    expect(pkg.dependencies).toBeUndefined();
  });
});

describe('Additional protocol and P2P validator tests', () => {
  const sampleOutfit = { baseId: 'skin1', hatId: 'beanie', colorHex: '#4a90e2' };

  it('parses valid emote client message', () => {
    const msg = JSON.stringify({ t: 'emote', e: 'sparkle' });
    expect(parseClientMessage(msg)).toEqual({ t: 'emote', e: 'sparkle' });
  });

  it('parses server messages', () => {
    const player1 = {
      id: 'p1',
      name: 'Alice',
      x: 50,
      y: 60,
      biome: 'pub' as BiomeId,
      facing: 'right' as const,
      action: 'celebrate' as const,
      outfit: sampleOutfit,
      pomo: 'break' as const,
    };

    // welcome
    const welcomeRaw = JSON.stringify({
      t: 'welcome',
      id: 'p1',
      name: 'Mossy Fox',
      players: [player1],
    });
    expect(parseServerMessage(welcomeRaw)).toEqual({
      t: 'welcome',
      id: 'p1',
      name: 'Mossy Fox',
      players: [player1],
    });

    // snap
    const snapRaw = JSON.stringify({
      t: 'snap',
      players: [player1],
      left: ['p2', 'p3'],
    });
    expect(parseServerMessage(snapRaw)).toEqual({
      t: 'snap',
      players: [player1],
      left: ['p2', 'p3'],
    });

    // emote
    const emoteRaw = JSON.stringify({ t: 'emote', id: 'p1', e: 'coffee' });
    expect(parseServerMessage(emoteRaw)).toEqual({
      t: 'emote',
      id: 'p1',
      e: 'coffee',
    });

    // full
    const fullRaw = JSON.stringify({ t: 'full' });
    expect(parseServerMessage(fullRaw)).toEqual({ t: 'full' });

    // invalid server messages
    expect(parseServerMessage('invalid-json')).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: 'unknown' }))).toBeNull();
    expect(
      parseServerMessage(JSON.stringify({ t: 'welcome', id: '' }))
    ).toBeNull();
    expect(
      parseServerMessage(
        JSON.stringify({
          t: 'snap',
          players: [{ ...player1, biome: 'Cafe!' }],
          left: [],
        })
      )
    ).toBeNull();
  });

  it('validates P2P player messages', () => {
    const validPlayer = {
      name: 'Bob',
      x: 100,
      y: 200,
      biome: 'forest',
      facing: 'left',
      action: 'vibe',
      outfit: sampleOutfit,
      pomo: 'none',
    };

    expect(validateP2PPlayer(validPlayer)).toEqual(validPlayer);
    expect(validateP2PPlayer(JSON.stringify(validPlayer))).toEqual(validPlayer);

    // invalid cases
    expect(validateP2PPlayer(null)).toBeNull();
    expect(validateP2PPlayer({ ...validPlayer, x: NaN })).toBeNull();
    expect(validateP2PPlayer({ ...validPlayer, biome: 'Cafe!' })).toBeNull();
    expect(validateP2PPlayer({ ...validPlayer, biome: 42 })).toBeNull();
    expect(validateP2PPlayer({ ...validPlayer, outfit: null })).toBeNull();
  });

  // Acceptance criterion:
  // A protocol message with biome `forest` is accepted; `Cafe!` (invalid slug) and non-strings are rejected; a new valid slug such as `snowy_peak` is accepted.
  it('accepts valid biome slugs (forest, snowy_peak) and rejects invalid slugs (Cafe!) and non-strings', () => {
    expect(isBiomeId('forest')).toBe(true);
    expect(isBiomeId('snowy_peak')).toBe(true);
    expect(isBiomeId('a')).toBe(true);
    expect(isBiomeId('a'.repeat(32))).toBe(true);

    expect(isBiomeId('Cafe!')).toBe(false);
    expect(isBiomeId('')).toBe(false);
    expect(isBiomeId('1forest')).toBe(false);
    expect(isBiomeId('a'.repeat(33))).toBe(false);
    expect(isBiomeId(null)).toBe(false);
    expect(isBiomeId(123)).toBe(false);
    expect(isBiomeId(undefined)).toBe(false);

    const baseState = {
      t: 'state',
      x: 100,
      y: 200,
      facing: 'down',
      action: 'idle',
      pomo: 'none',
    };

    expect(
      parseClientMessage(JSON.stringify({ ...baseState, biome: 'forest' }))
    ).toEqual({ ...baseState, biome: 'forest' });
    expect(
      parseClientMessage(JSON.stringify({ ...baseState, biome: 'snowy_peak' }))
    ).toEqual({ ...baseState, biome: 'snowy_peak' });
    expect(
      parseClientMessage(JSON.stringify({ ...baseState, biome: 'Cafe!' }))
    ).toBeNull();
    expect(
      parseClientMessage(JSON.stringify({ ...baseState, biome: 42 }))
    ).toBeNull();
    expect(
      parseClientMessage(JSON.stringify({ ...baseState, biome: null }))
    ).toBeNull();
  });

  it('validates P2P emote messages', () => {
    expect(validateEmote({ e: 'wave' })).toEqual({ e: 'wave' });
    expect(validateEmote(JSON.stringify({ e: 'zzz' }))).toEqual({ e: 'zzz' });
    expect(validateEmote('heart')).toEqual({ e: 'heart' });

    expect(validateEmote(null)).toBeNull();
    expect(validateEmote({ e: 'invalid' })).toBeNull();
    expect(validateEmote(123)).toBeNull();
  });

  it('verifies all expected constants', () => {
    expect(TILE_SIZE).toBe(32);
    expect(MAP_WIDTH_TILES).toBe(128);
    expect(MAP_HEIGHT_TILES).toBe(64);
    expect(WORLD_WIDTH_PX).toBe(4096);
    expect(WORLD_HEIGHT_PX).toBe(2048);
    expect(PLAYER_SPEED_PX_S).toBe(160);
    expect(NET_SEND_HZ).toBe(10);
    expect(NET_HEARTBEAT_MS).toBe(2000);
    expect(MAX_NAME_LEN).toBe(16);
    expect(MAX_FRAME_BYTES).toBe(512);
    expect(P2P_MAX_PEERS).toBe(10);
    expect(EMOTE_HOLD_MS).toBe(3500);
    expect(AFK_MS).toBe(300000);
    expect(TELEPORT_SNAP_PX).toBe(256);
    expect(INTERP_DELAY_MS).toBe(140);
    expect(PUBLIC_ROOM_CODE).toBe('public');
    expect(EMOTE_IDS).toEqual([
      'heart',
      'coffee',
      'music',
      'wave',
      'zzz',
      'sparkle',
    ]);
  });
});

function makeCabinTestAsset(
  overrides: Partial<AssetDef> & { id: string }
): AssetDef {
  return {
    schemaVersion: 1,
    name: overrides.id,
    category: 'decor',
    visual: { kind: 'procedural', generator: `proc:${overrides.id}` },
    baseY: 32,
    size: { w: 32, h: 32 },
    ...overrides,
  };
}

describe('Issue #58 Cabin Visit Protocol Validators', () => {
  const catalog: CatalogIndex = {
    assets: [
      makeCabinTestAsset({ id: 'flower', cabinPlaceable: true }),
      makeCabinTestAsset({ id: 'rug', cabinPlaceable: true }),
      makeCabinTestAsset({ id: 'wall', category: 'prop', cabinPlaceable: false }),
      makeCabinTestAsset({ id: 'grass_0', category: 'terrain_tile' }),
    ],
    biomes: [],
    achievements: [],
    diagnostics: [],
  };

  // Acceptance criterion:
  // "Invalid, oversized or unknown-asset layouts and edits are rejected by the validators (tests)."
  describe('Invalid, oversized or unknown-asset layouts and edits are rejected by the validators (tests)', () => {
    it('accepts valid cabin_state, cabin_edit, and cabin_mode payloads', () => {
      const state = validateCabinState(
        {
          mode: 'decorate',
          layout: {
            items: [
              { assetId: 'flower', gx: 0, gy: 0 },
              { assetId: 'rug', gx: 11, gy: 7 },
            ],
          },
          unlocked: ['flower', 'rug'],
        },
        { catalog }
      );
      expect(state).toEqual({
        mode: 'decorate',
        layout: {
          items: [
            { assetId: 'flower', gx: 0, gy: 0 },
            { assetId: 'rug', gx: 11, gy: 7 },
          ],
        },
        unlocked: ['flower', 'rug'],
      });

      expect(
        validateCabinEdit(
          { op: 'place', assetId: 'flower', gx: 3, gy: 4 },
          { catalog, unlocked: ['flower'] }
        )
      ).toEqual({ op: 'place', assetId: 'flower', gx: 3, gy: 4 });

      expect(
        validateCabinEdit(
          { op: 'move', fromGx: 0, fromGy: 0, toGx: 5, toGy: 6 },
          { catalog }
        )
      ).toEqual({ op: 'move', fromGx: 0, fromGy: 0, toGx: 5, toGy: 6 });

      expect(
        validateCabinEdit({ op: 'remove', gx: 5, gy: 6 }, { catalog })
      ).toEqual({ op: 'remove', gx: 5, gy: 6 });

      expect(validateCabinMode({ mode: 'look' })).toEqual({ mode: 'look' });
      expect(validateCabinMode(JSON.stringify({ mode: 'decorate' }))).toEqual({
        mode: 'decorate',
      });

      const withHostName = validateCabinState(
        {
          mode: 'look',
          layout: { items: [] },
          hostName: '  Alice!! ',
        },
        { catalog }
      );
      expect(withHostName).toEqual({
        mode: 'look',
        layout: { items: [] },
        hostName: 'Alice',
      });
    });

    it('rejects invalid cabin_state shapes, modes, off-grid coordinates, and duplicate cells', () => {
      expect(validateCabinState(null)).toBeNull();
      expect(validateCabinState(undefined)).toBeNull();
      expect(validateCabinState('not-json')).toBeNull();
      expect(validateCabinState([])).toBeNull();

      // Invalid hostName type
      expect(
        validateCabinState({ mode: 'look', layout: { items: [] }, hostName: 123 })
      ).toBeNull();

      // Invalid mode
      expect(
        validateCabinState({ mode: 'admin', layout: { items: [] } })
      ).toBeNull();

      // Missing or invalid layout
      expect(validateCabinState({ mode: 'look', layout: null })).toBeNull();
      expect(
        validateCabinState({ mode: 'look', layout: { items: 'bad' } })
      ).toBeNull();

      // Off-grid and non-integer coordinates
      for (const [gx, gy] of [
        [-1, 0],
        [0, -1],
        [CABIN_GRID_WIDTH, 0],
        [0, CABIN_GRID_HEIGHT],
        [1.5, 2],
        [NaN, 0],
        [Infinity, 0],
        ['1' as unknown as number, 0],
      ]) {
        expect(
          validateCabinState({
            mode: 'look',
            layout: { items: [{ assetId: 'flower', gx, gy }] },
          })
        ).toBeNull();
      }

      // Duplicate/overlapping cell
      expect(
        validateCabinState({
          mode: 'look',
          layout: {
            items: [
              { assetId: 'flower', gx: 2, gy: 3 },
              { assetId: 'rug', gx: 2, gy: 3 },
            ],
          },
        })
      ).toBeNull();
    });

    it('rejects oversized cabin_state layouts (> 64 items or > max byte cap)', () => {
      // 65 items (above MAX_CABIN_ITEMS = 64) across distinct cells
      const items65 = [];
      for (let gy = 0; gy < CABIN_GRID_HEIGHT; gy++) {
        for (let gx = 0; gx < CABIN_GRID_WIDTH; gx++) {
          items65.push({ assetId: 'flower', gx, gy });
        }
      }
      expect(items65.length).toBe(96);
      expect(
        validateCabinState(
          { mode: 'look', layout: { items: items65.slice(0, MAX_CABIN_ITEMS) } },
          { catalog }
        )
      ).not.toBeNull();
      expect(
        validateCabinState(
          {
            mode: 'look',
            layout: { items: items65.slice(0, MAX_CABIN_ITEMS + 1) },
          },
          { catalog }
        )
      ).toBeNull();

      // Byte-oversized JSON payload
      const huge = JSON.stringify({
        mode: 'look',
        layout: { items: [] },
        extra: 'a'.repeat(MAX_CABIN_STATE_BYTES + 1),
      });
      expect(validateCabinState(huge)).toBeNull();
    });

    it('rejects unknown-asset, non-cabinPlaceable, and locked-asset layouts', () => {
      // Unknown asset
      expect(
        validateCabinState(
          {
            mode: 'look',
            layout: { items: [{ assetId: 'unknown_lamp', gx: 0, gy: 0 }] },
          },
          { catalog }
        )
      ).toBeNull();

      // Non-cabinPlaceable asset
      expect(
        validateCabinState(
          {
            mode: 'look',
            layout: { items: [{ assetId: 'wall', gx: 0, gy: 0 }] },
          },
          { catalog }
        )
      ).toBeNull();
      expect(
        validateCabinState(
          {
            mode: 'look',
            layout: { items: [{ assetId: 'grass_0', gx: 0, gy: 0 }] },
          },
          { catalog }
        )
      ).toBeNull();

      // Invalid assetId slug
      expect(
        validateCabinState({
          mode: 'look',
          layout: { items: [{ assetId: '../bad!', gx: 0, gy: 0 }] },
        })
      ).toBeNull();

      // Locked asset when unlocked set is supplied
      expect(
        validateCabinState(
          {
            mode: 'decorate',
            layout: { items: [{ assetId: 'rug', gx: 0, gy: 0 }] },
          },
          { catalog, unlocked: ['flower'] }
        )
      ).toBeNull();
    });

    it('rejects invalid, oversized, off-grid, unknown-asset, or non-placeable cabin_edit messages', () => {
      expect(validateCabinEdit(null)).toBeNull();
      expect(validateCabinEdit('bad-json')).toBeNull();
      expect(validateCabinEdit({ op: 'drop' })).toBeNull();

      // Unknown / non-placeable / locked asset in place
      expect(
        validateCabinEdit(
          { op: 'place', assetId: 'does_not_exist', gx: 1, gy: 1 },
          { catalog }
        )
      ).toBeNull();
      expect(
        validateCabinEdit(
          { op: 'place', assetId: 'wall', gx: 1, gy: 1 },
          { catalog }
        )
      ).toBeNull();
      expect(
        validateCabinEdit(
          { op: 'place', assetId: 'rug', gx: 1, gy: 1 },
          { catalog, unlocked: ['flower'] }
        )
      ).toBeNull();
      expect(
        validateCabinEdit({ op: 'place', assetId: 'Bad Slug!', gx: 1, gy: 1 })
      ).toBeNull();

      // Off-grid coordinates in place, move, remove
      expect(
        validateCabinEdit(
          { op: 'place', assetId: 'flower', gx: -1, gy: 0 },
          { catalog }
        )
      ).toBeNull();
      expect(
        validateCabinEdit(
          { op: 'place', assetId: 'flower', gx: 12, gy: 0 },
          { catalog }
        )
      ).toBeNull();
      expect(
        validateCabinEdit({
          op: 'move',
          fromGx: 0,
          fromGy: 0,
          toGx: 0,
          toGy: 8,
        })
      ).toBeNull();
      expect(
        validateCabinEdit({
          op: 'move',
          fromGx: -1,
          fromGy: 0,
          toGx: 1,
          toGy: 1,
        })
      ).toBeNull();
      expect(validateCabinEdit({ op: 'remove', gx: 1.5, gy: 2 })).toBeNull();

      // Oversized cabin_edit payload
      const oversizedEdit = JSON.stringify({
        op: 'remove',
        gx: 0,
        gy: 0,
        pad: 'x'.repeat(MAX_CABIN_EDIT_BYTES + 1),
      });
      expect(validateCabinEdit(oversizedEdit)).toBeNull();
    });

    it('rejects invalid or oversized cabin_mode messages', () => {
      expect(validateCabinMode(null)).toBeNull();
      expect(validateCabinMode({ mode: 'invalid' })).toBeNull();
      expect(validateCabinMode({ mode: 123 })).toBeNull();
      expect(
        validateCabinMode(
          JSON.stringify({
            mode: 'look',
            pad: 'x'.repeat(MAX_CABIN_MODE_BYTES + 1),
          })
        )
      ).toBeNull();
    });
  });
});
