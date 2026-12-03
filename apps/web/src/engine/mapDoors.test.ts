import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTiledMap } from './tiled';

const publicDir = resolve(__dirname, '../../public');
const read = (path: string) => JSON.parse(readFileSync(resolve(publicDir, `.${path}`), 'utf-8'));
const manifest: { maps: Record<string, { src: string }> } = read('/assets/manifest.json');
const load = (name: string) => parseTiledMap(read(manifest.maps[name]!.src));

describe('doors between maps', () => {
  it('each lead to a different map that has the door they name', () => {
    let followed = 0;
    for (const name of Object.keys(manifest.maps)) {
      for (const door of load(name).doors) {
        if (!door.targetMap) continue;
        followed++;
        expect(manifest.maps[door.targetMap]!.src).not.toBe(manifest.maps[name]!.src);
        expect(load(door.targetMap).doors.map((d) => d.doorId)).toContain(door.targetDoorId);
      }
    }
    expect(followed).toBeGreaterThanOrEqual(2);
  });
});
