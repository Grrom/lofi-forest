import { describe, expect, it } from 'vitest';
import { MAX_CHAT_LEN, parseClientMessage, parseServerMessage, sanitizeChat, validateChat } from './index.js';

describe('chat protocol', () => {
  it('cleans messages: trims, collapses whitespace, strips control characters, caps length', () => {
    expect(sanitizeChat('  hi \n\t there\u0000 ')).toBe('hi there');
    expect(sanitizeChat('x'.repeat(MAX_CHAT_LEN + 40))).toHaveLength(MAX_CHAT_LEN);
    expect(sanitizeChat('   ')).toBeNull();
    expect(sanitizeChat(42)).toBeNull();
    expect(sanitizeChat('\u202eevil')).toBe('evil');
  });

  it('parses client and server chat messages, rejecting empty or non-string ones', () => {
    expect(parseClientMessage(JSON.stringify({ t: 'chat', m: ' hello ' }))).toEqual({ t: 'chat', m: 'hello' });
    expect(parseClientMessage(JSON.stringify({ t: 'chat', m: '' }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'chat', m: { a: 1 } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: 'chat', id: 'p1', m: 'yo' }))).toEqual({ t: 'chat', id: 'p1', m: 'yo' });
    expect(parseServerMessage(JSON.stringify({ t: 'chat', m: 'yo' }))).toBeNull();
  });

  it('validates P2P chat payloads', () => {
    expect(validateChat({ m: ' hey ' })).toEqual({ m: 'hey' });
    expect(validateChat(JSON.stringify({ m: 'hey' }))).toEqual({ m: 'hey' });
    expect(validateChat({ m: '' })).toBeNull();
    expect(validateChat({})).toBeNull();
    expect(validateChat(null)).toBeNull();
  });
});
