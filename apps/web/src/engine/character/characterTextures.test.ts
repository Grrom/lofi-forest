import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FRAME_GRACE_MS, MAX_CACHED_FRAMES, characterFrameKey, clearCharacterFrames, getCharacterFrame,
  holdCharacterFrame, releaseCharacterFrame,
} from './characterTextures';

vi.mock('./rig', () => ({
  renderPose: () => ({ n: 0, xs: new Int16Array(), ys: new Int16Array(), color: new Uint32Array(), crown: [0, -44], head: [0, -38] }),
}));

const outfit = (n: number) => ({ baseId: 'default', hatId: 'none', colorHex: `#${n}` });
const get = (n: number) => getCharacterFrame(outfit(n), 'idle', 'front', 0);

describe('character frame cache', () => {
  afterEach(() => {
    clearCharacterFrames();
    vi.useRealTimers();
  });

  it('gives each wear its own frame', () => {
    const plain = getCharacterFrame(outfit(1), 'idle', 'front', 0);
    expect(getCharacterFrame({ ...outfit(1), wear: 't=hoodie' }, 'idle', 'front', 0)).not.toBe(plain);
    expect(getCharacterFrame(outfit(1), 'idle', 'front', 0)).toBe(plain);
  });

  it('frees the least recently used frames once it is full', () => {
    vi.useFakeTimers();
    const first = get(0);
    vi.advanceTimersByTime(FRAME_GRACE_MS + 1);
    for (let n = 1; n <= MAX_CACHED_FRAMES; n++) get(n);
    expect(first.texture.destroyed).toBe(true);
    expect(get(0)).not.toBe(first);
  });

  it('never frees a frame an avatar is showing, until it lets go', () => {
    vi.useFakeTimers();
    const key = characterFrameKey(outfit(0), 'idle', 'front', 0);
    const shown = get(0);
    holdCharacterFrame(key);
    vi.advanceTimersByTime(FRAME_GRACE_MS + 1);
    for (let n = 1; n <= MAX_CACHED_FRAMES; n++) get(n);
    expect(shown.texture.destroyed).toBe(false);
    releaseCharacterFrame(key);
    get(MAX_CACHED_FRAMES + 1);
    expect(shown.texture.destroyed).toBe(true);
  });

  it('never frees a frame used in the last few seconds', () => {
    vi.useFakeTimers();
    const first = get(0);
    for (let n = 1; n <= MAX_CACHED_FRAMES + 5; n++) get(n);
    expect(first.texture.destroyed).toBe(false);
  });
});
