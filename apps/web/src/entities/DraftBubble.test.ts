import { describe, expect, it } from 'vitest';
import { isCaretOn } from './DraftBubble';

describe('isCaretOn', () => {
  it('blinks half a second on, half a second off', () => {
    expect(isCaretOn(0)).toBe(true);
    expect(isCaretOn(499)).toBe(true);
    expect(isCaretOn(500)).toBe(false);
    expect(isCaretOn(999)).toBe(false);
    expect(isCaretOn(1000)).toBe(true);
  });
});
