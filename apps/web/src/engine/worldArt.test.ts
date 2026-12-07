import { describe, it, expect } from 'vitest';
import { Container, Sprite } from 'pixi.js';
import { createWorldLayers } from './layers';
import { parseTiledMap, renderTiledMap } from './tiled';
import { GID, generateStarterMap } from './starterMapData';
import { art } from './art/artTextures';
import { TALL_GRASS_PARTED } from './art/tallGrass';
import { SIDE, WATER_FRAME_MS, WATER_VARIANTS } from './art/tiles';
import { CAMPFIRE_FRAME_MS, CAMPFIRE_H, SWAY_FRAME_MS_SMALL } from './art/props';
import { SEAT_SORT_LIFT_PX, WorldArt } from './worldArt';

function build() {
  const stage = new Container();
  const layers = createWorldLayers(stage);
  const map = parseTiledMap(generateStarterMap());
  const renderer = renderTiledMap(map, layers);
  return { layers, map, renderer };
}

const spriteAt = (c: Container, x: number, y: number, tile = 32) =>
  c.children.filter((s): s is Sprite => s instanceof Sprite && s.x === x * tile && s.y === y * tile);

describe('world art on the starter map', () => {
  it('draws the lake shore: a bank on water tiles that meet land, nothing in open water', () => {
    const { layers } = build();
    // the lake is x 2..22, y 16..48: its west edge meets land, its north-west corner meets it on two sides
    const banks = (mask: number) =>
      (['grass', 'dirt', 'sand'] as const).map((ground) => art.bank(mask, 0, ground));
    const has = (x: number, y: number, mask: number) =>
      spriteAt(layers.groundDecorLayer, x, y).some((s) => banks(mask).includes(s.texture));
    expect(has(2, 20, SIDE.W)).toBe(true);
    expect(has(2, 16, SIDE.N | SIDE.W)).toBe(true);
    expect(spriteAt(layers.groundDecorLayer, 10, 40)).toHaveLength(0);
  });

  it('foam laps against the pier too', () => {
    const { layers } = build();
    // water at (10, 30) sits just north of the pier (rows 31..32)
    expect(spriteAt(layers.groundDecorLayer, 10, 30).some((s) => s.texture === art.shore(SIDE.S, 0))).toBe(true);
  });

  it('gives the pier beams only on the edges that face water', () => {
    const { layers } = build();
    expect(spriteAt(layers.groundLayer, 10, 31).some((s) => s.texture === art.pier(SIDE.N))).toBe(true);
    expect(spriteAt(layers.groundLayer, 10, 32).some((s) => s.texture === art.pier(SIDE.S))).toBe(true);
    // the far end has a beam across it too
    expect(spriteAt(layers.groundLayer, 3, 31).some((s) => s.texture === art.pier(SIDE.N | SIDE.W))).toBe(true);
  });

  it('lets meadow grow over the edges of the path, but not where path meets path', () => {
    const { layers } = build();
    const fringed = (x: number, y: number) =>
      spriteAt(layers.groundDecorLayer, x, y).filter((s) =>
        [0, 1].some((v) => [SIDE.N, SIDE.S].some((m) => s.texture === art.spill(m, 'grass', v))));
    // the path is two tiles wide (y 31..32): grass on the north of the top row, the south of the bottom row
    expect(fringed(30, 31)).toHaveLength(1);
    expect(fringed(30, 32)).toHaveLength(1);
  });

  it('draws the rug as one rug: border on the outside, diamond in the middle', () => {
    const { layers } = build();
    // rug x 119..121, y 10..12
    expect(spriteAt(layers.groundDecorLayer, 120, 11).some((s) => s.texture === art.rug(0))).toBe(true);
    expect(spriteAt(layers.groundDecorLayer, 119, 10).some((s) => s.texture === art.rug(SIDE.N | SIDE.W))).toBe(true);
    expect(spriteAt(layers.groundDecorLayer, 121, 12).some((s) => s.texture === art.rug(SIDE.S | SIDE.E))).toBe(true);
  });

  it('the campfire is a tall sprite that sorts by the tile it stands on and flickers', () => {
    const { layers, renderer } = build();
    const fire = layers.entityLayer.children.find((c) => c instanceof Sprite && c.x === 60 * 32 && c.y === 33 * 32 - CAMPFIRE_H) as Sprite;
    expect(fire).toBeDefined();
    expect(fire.height).toBe(CAMPFIRE_H);
    expect((fire as any).footY).toBe(33 * 32);
    expect(fire.zIndex).toBe(33 * 32);

    renderer.update(0);
    const first = fire.texture;
    renderer.update(CAMPFIRE_FRAME_MS * 2 + 5);
    expect(fire.texture).not.toBe(first);
    // and it's still sorted by its feet
    expect(fire.zIndex).toBe(33 * 32);
  });

  it('seats, stools and the bench are drawn, and sort by their feet', () => {
    const { layers } = build();
    const seat = spriteAt(layers.entityLayer, 60, 30)[0];
    expect(seat.texture).toBe(art.logSeat());
    expect(seat.zIndex).toBe(31 * 32 - SEAT_SORT_LIFT_PX);
    expect(spriteAt(layers.entityLayer, 113, 21)[0].texture).toBe(art.stool());
    expect(spriteAt(layers.entityLayer, 4, 31)[0].texture).toBe(art.bench());
  });

  it('flowers keep their kind and sway on wall-clock time; the foot stays put', () => {
    const { layers, renderer } = build();
    const flower = spriteAt(layers.groundDecorLayer, 52, 28).find((s) => s.texture !== undefined && s.y === 28 * 32)!;
    expect(flower).toBeDefined();
    const seen = new Set<unknown>();
    for (let t = 0; t < SWAY_FRAME_MS_SMALL * 8; t += SWAY_FRAME_MS_SMALL) {
      renderer.update(t + 3);
      seen.add(flower.texture);
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  it('scatters tufts of grass on open meadow only', () => {
    const { layers, map } = build();
    const tuftSprites = layers.groundDecorLayer.children.filter((c): c is Sprite => {
      if (!(c instanceof Sprite)) return false;
      return [0, 1, 2].some((v) => [0, 1, 2, 3].some((f) => c.texture === art.tuft(v, f)));
    });
    expect(tuftSprites.length).toBeGreaterThan(100);
    for (const s of tuftSprites) {
      const x = s.x / 32, y = s.y / 32, i = y * map.width + x;
      expect(map.ground[i]).toBe(GID.GRASS_0);
      expect(map.entities[i]).toBe(0);
      expect(map.decor[i]).toBe(0);
    }
  });

  it('lays contact shadows on the ground, above the tufts and below whatever stands', () => {
    const { layers } = build();
    const top = layers.groundDecorLayer.children.at(-1)!;
    expect(top.label).toBe('contactShadows');
    // the shadow under the north log seat at tile (60, 30)
    expect(top.getBounds().containsPoint(60 * 32 + 16, 30 * 32 + 26)).toBe(true);
  });

  it('keeps the water in step with itself: every water tile shows the same frame of the swell', () => {
    const { renderer } = build();
    renderer.update(WATER_FRAME_MS * 3 + 5);
    expect(renderer.currentWaterFrame).toBe(3);
    const frames = new Set(renderer.waterSprites.map((s) => s.texture.source));
    // one picture per place in the block, all on the same frame
    expect(frames.size).toBeLessThanOrEqual(WATER_VARIANTS);
  });
});

describe('tall grass', () => {
  const field = () => {
    const into = new Container();
    const map = { ...parseTiledMap(generateStarterMap()) };
    const world = new WorldArt(map, new Container());
    const front = world.tile('entities', GID.TALL_GRASS, 3, 4, into)!;
    const [back] = into.children as Sprite[];
    return { world, front, back: back! };
  };

  it('stands a row behind and a row in front of whoever is in the tile', () => {
    const { front, back } = field();
    expect(back.zIndex).toBe(4 * 32 + 16);
    expect(front.zIndex).toBe(5 * 32);
  });

  it('stays down while someone stands in it, and springs back after they leave', () => {
    const { world, front, back } = field();
    const parted = (s: Sprite) => [0, 1, 2].some((v) => s.texture === art.tallGrass(v, TALL_GRASS_PARTED));
    world.stand({ x: 3, y: 4 }, 1000);
    world.update(60000);
    expect([parted(front), parted(back)]).toEqual([true, true]);
    world.stand({ x: 4, y: 4 }, 61000);
    world.update(61010);
    expect(parted(front)).toBe(true);
    world.update(63000);
    expect([parted(front), parted(back)]).toEqual([false, false]);
  });

  it('parts both rows when someone brushes through that tile only', () => {
    const { world, front, back } = field();
    const parted = (s: Sprite) => [0, 1, 2].some((v) => s.texture === art.tallGrass(v, TALL_GRASS_PARTED));
    world.rustle(9, 9, 1000);
    world.update(1010);
    expect(parted(front)).toBe(false);
    world.rustle(3, 4, 2000);
    world.update(2010);
    expect([parted(front), parted(back)]).toEqual([true, true]);
    world.update(5000);
    expect(parted(front)).toBe(false);
  });
});

describe('WorldArt', () => {
  it('holds every animation still for reduced motion', () => {
    const map = parseTiledMap(generateStarterMap());
    const overlay = new Container();
    const world = new WorldArt(map, overlay, true);
    const into = new Container();
    const water = world.tile('ground', GID.WATER_0, 10, 40, into)!;
    const first = water.texture;
    world.update(WATER_FRAME_MS * 3);
    expect(water.texture).toBe(first);
    expect(world.currentWaterFrame).toBe(0);
  });

  it('leaves tiles it does not draw to the caller', () => {
    const map = parseTiledMap(generateStarterMap());
    const world = new WorldArt(map, new Container());
    expect(world.tile('ground', GID.EMPTY, 0, 0, new Container())).toBeNull();
    expect(world.tile('entities', GID.TREE_TRUNK, 0, 0, new Container())).toBeNull();
    expect(world.tile('decor', GID.GRASS_0, 0, 0, new Container())).toBeNull();
  });
});
