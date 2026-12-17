import { Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { evaluateDayNight } from '../engine/dayNight';
import { generateStarterMap } from '../engine/starterMapData';
import { parseTiledMap } from '../engine/tiled';
import { PlayerAvatar } from '../entities/PlayerAvatar';
import { NpcManager } from '../systems/npc/NpcManager';
import { parseMapJson, serializeMapJson } from '../tools/studio/mapModel';
import { blankMap, eraseAt, paintAsset } from './mapEdit';
import { pickRecordingType } from './recorder';
import { makeRouter } from './route';

const size = { w: 32, h: 32 };
const trunk = { id: 'tree_trunk', category: 'tree' as const, gid: 20, size };
const crown = { id: 'tree_canopy', category: 'tree' as const, gid: 21, size };
const dirt = { id: 'dirt_path', category: 'terrain_tile' as const, gid: 3, size };
const lamp = { id: 'my_lamp', category: 'prop' as const, size };

describe('director map painting', () => {
  const doc = blankMap(10, 8, 1);

  it('puts each kind of piece on its own layer and takes it away again', () => {
    const assets = [trunk, crown, dirt, lamp];
    let next = paintAsset(doc, dirt, 1, 1, assets);
    next = paintAsset(next, trunk, 4, 4, assets);
    next = paintAsset(next, lamp, 6, 6, assets);
    expect(next.layers.ground[11]).toBe(3);
    expect(next.layers.entities[44]).toBe(20);
    expect(next.layers.canopy[34]).toBe(21);
    expect(next.objects.some((o) => o.assetId === 'my_lamp')).toBe(true);
    expect(paintAsset(next, lamp, 6, 6, assets)).toBe(next);
    const felled = eraseAt(eraseAt(next, 4, 4), 6, 6);
    expect(felled.layers.entities[44]).toBe(0);
    expect(felled.layers.canopy[34]).toBe(0);
    expect(felled.objects.some((o) => o.assetId === 'my_lamp')).toBe(false);
  });

  it('makes a blank map the game can load', () => {
    const parsed = parseTiledMap(serializeMapJson(doc));
    expect([parsed.width, parsed.height]).toEqual([10, 8]);
    expect(parseMapJson(serializeMapJson(doc)).layers.ground).toEqual(doc.layers.ground);
  });

  it('routes walkers round walls', () => {
    const collision = new Array(25).fill(0);
    for (let y = 0; y < 4; y++) collision[y * 5 + 2] = 1;
    const route = makeRouter({ width: 5, height: 5, tileWidth: 32, tileHeight: 32, collision })({ x: 16, y: 16 }, { x: 144, y: 16 });
    expect(Math.max(...route.map((p) => p.y))).toBeGreaterThan(128);
    expect(route[0]).toEqual({ x: 16, y: 16 });
    expect(route[route.length - 1]).toEqual({ x: 144, y: 16 });
  });
});

describe('director critters', () => {
  it('adds one where its kind can live, and clears a kind', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const map = parseTiledMap(generateStarterMap());
    const npcs = new NpcManager(new Container(), map, { seed: 1 });
    // fireflies come out at dusk
    npcs.update({ nowMs: 0, dayNight: evaluateDayNight('night', 0), isRaining: false, isInterior: false, players: [] });
    const home = npcs.fireflies[0]!;
    const before = npcs.fireflies.length;
    expect(npcs.spawnAt('firefly', (home as any).state.homeX, (home as any).state.homeY)).toBe(true);
    expect(npcs.fireflies.length).toBe(before + 1);
    expect(npcs.spawnAt('fish', -5000, -5000)).toBe(false);
    npcs.clear('firefly');
    expect(npcs.fireflies).toEqual([]);
    npcs.destroy();
  });
});

describe('director rewind', () => {
  it('clears sparks still in the air', () => {
    const avatar = new PlayerAvatar();
    avatar.celebrate();
    expect(avatar.particlesContainer.children.length).toBeGreaterThan(0);
    avatar.clearParticles();
    expect(avatar.particlesContainer.children.length).toBe(0);
    avatar.destroy();
  });
});

describe('director recording', () => {
  it('prefers MP4 and falls back to WebM', () => {
    expect(pickRecordingType(() => true)?.extension).toBe('mp4');
    expect(pickRecordingType((m) => m.startsWith('video/webm'))?.extension).toBe('webm');
    expect(pickRecordingType(() => false)).toBeNull();
  });
});
