import { describe, expect, it } from 'vitest';
import { mapFileForSlot, withMapSource } from './mapSlots';

describe('map slots', () => {
  const manifest = { maps: { cabin: { src: '/assets/maps/cabin.tmj' } }, sprites: {} };

  it('points one slot at another file and keeps everything else', () => {
    const next = withMapSource(manifest, 'starter', 'meadow');

    expect(mapFileForSlot(next, 'starter')).toBe('meadow');
    expect(next.maps.cabin).toEqual(manifest.maps.cabin);
    expect(next.sprites).toBe(manifest.sprites);
  });

  it('falls back to the slot name when the manifest has no entry', () => {
    expect(mapFileForSlot(null, 'starter')).toBe('starter');
  });
});
