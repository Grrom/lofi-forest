import { describe, expect, it } from 'vitest';
import { CHAT_BUBBLE_MS } from '@lofi/shared';
import { getChatAlpha } from './ChatBubble';

describe('getChatAlpha', () => {
  it('holds fully visible, then fades out shortly after the hold ends', () => {
    expect(getChatAlpha(0)).toBe(1);
    expect(getChatAlpha(CHAT_BUBBLE_MS)).toBe(1);
    expect(getChatAlpha(CHAT_BUBBLE_MS + 150)).toBeCloseTo(0.5, 5);
    expect(getChatAlpha(CHAT_BUBBLE_MS + 300)).toBe(0);
    expect(getChatAlpha(-1)).toBe(0);
  });
});
