import { describe, expect, it } from 'vitest';
import { LocalPlayer, SEAT_RANGE_PX } from './LocalPlayer';
import { parseTiledMap } from '../engine/tiled';
import { generateStarterMap } from '../engine/starterMapData';

describe('solid seats', () => {
  it('can still be walked up to and sat on, though other solid tiles cannot be a goal', () => {
    const map = parseTiledMap(generateStarterMap());
    map.collision.fill(0);
    const seat = { id: 1, name: 'seat', seatKind: 'log', tileX: 6, tileY: 4, x: 192, y: 128 };
    map.seats = [seat as (typeof map.seats)[number]];
    map.collision[4 * map.width + 6] = 1;
    map.boxes = [{ x: 195, y: 145, w: 26, h: 13 }];
    map.paintedCollision = map.collision.map(() => 0);
    map.collision[8 * map.width + 6] = 1;

    const player = new LocalPlayer(map);
    player.x = 80;
    player.y = 144;
    expect(player.walkToTile(6, 8)).toBe(false);
    expect(player.walkToTile(6, 4)).toBe(true);
    for (let i = 0; i < 200; i++) player.update(1 / 60);

    expect(Math.hypot(player.x - 208, player.y - 144)).toBeLessThanOrEqual(SEAT_RANGE_PX);
    expect(player.x).toBeLessThan(195);
    expect(player.action).toBe('idle');
    expect(player.sitNearestSeat()).toBe(true);
  });
});
