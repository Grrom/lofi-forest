import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WEAR, MAX_FRAME_BYTES, WEAR_OPTIONS, decodeWear, encodeWear, parseClientMessage, sanitizeWear,
  validateP2PPlayer, type Wear,
} from './index.js';

const base = { baseId: 'default', hatId: 'witch', colorHex: '#1a1c23' };

describe('wear', () => {
  it('leaves an untouched character with no string at all', () => {
    expect(encodeWear(DEFAULT_WEAR)).toBeUndefined();
    expect(decodeWear(undefined)).toEqual(DEFAULT_WEAR);
  });

  it('round-trips every choice of every field', () => {
    for (const field of Object.keys(WEAR_OPTIONS) as (keyof Wear)[]) {
      for (const value of WEAR_OPTIONS[field]) {
        expect(decodeWear(encodeWear({ [field]: value }))[field]).toBe(value);
      }
    }
  });

  it('drops unknown keys, unknown values and junk', () => {
    expect(sanitizeWear('t=hoodie,t2=x,b=jetpack,garbage,__proto__=y')).toBe('t=hoodie');
    expect(sanitizeWear('x'.repeat(10_000))).toBeUndefined();
    expect(sanitizeWear(42)).toBeUndefined();
  });

  it('a fully customised hello still fits in one frame', () => {
    const longest = Object.fromEntries(
      Object.entries(WEAR_OPTIONS).map(([k, v]) => [k, [...v].slice(1).sort((a, b) => b.length - a.length)[0]])
    ) as unknown as Wear;
    const hello = JSON.stringify({
      t: 'hello', name: 'x'.repeat(64),
      outfit: { ...base, hatId: 'headphones', wear: encodeWear(longest) },
    });
    expect(hello.length).toBeLessThan(MAX_FRAME_BYTES);
  });
});

describe('outfits on the wire', () => {
  it('hello keeps a sanitised wear', () => {
    const msg = parseClientMessage(JSON.stringify({ t: 'hello', name: 'a', outfit: { ...base, wear: 'b=skirt,zz=1', junk: 1 } }));
    expect(msg).toMatchObject({ t: 'hello', outfit: { ...base, wear: 'b=skirt' } });
    expect((msg as { outfit: object }).outfit).not.toHaveProperty('junk');
  });

  it('parses an outfit change and rejects a malformed one', () => {
    expect(parseClientMessage(JSON.stringify({ t: 'outfit', outfit: { ...base, wear: 'h=bun' } }))).toEqual({ t: 'outfit', outfit: { ...base, wear: 'h=bun' } });
    expect(parseClientMessage(JSON.stringify({ t: 'outfit', outfit: { hatId: 'cap' } }))).toBeNull();
  });

  it('peer-to-peer player state keeps a sanitised wear', () => {
    const p = validateP2PPlayer({
      name: 'a', x: 1, y: 2, biome: 'forest', facing: 'down', action: 'idle', pomo: 'none',
      outfit: { ...base, wear: 't=flannel,tc=plaid' },
    });
    expect(p?.outfit).toEqual({ ...base, wear: 't=flannel' });
  });
});
