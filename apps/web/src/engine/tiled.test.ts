import { describe, it, expect } from 'vitest';
import { Container } from 'pixi.js';
import { createWorldLayers, updateEntityZIndexes } from './layers';
import { renderTiledMap, parseTiledMap } from './tiled';
import { generateStarterMap } from './starterMapData';
import { TREE_CLUMPS } from './ambient';
import { SEAT_FOOT_OFFSET_PX } from '../entities/LocalPlayer';

describe('World Layers & Tiled Rendering', () => {
  it('creates layers in exact order: groundLayer, groundDecorLayer, entityLayer, canopyLayer, atmosphereLayer, worldUiLayer', () => {
    const stage = new Container();
    const layers = createWorldLayers(stage);

    expect(stage.children[0]).toBe(layers.groundLayer);
    expect(stage.children[1]).toBe(layers.groundDecorLayer);
    expect(stage.children[2]).toBe(layers.entityLayer);
    expect(stage.children[3]).toBe(layers.canopyLayer);
    expect(stage.children[4]).toBe(layers.atmosphereLayer);
    expect(stage.children[5]).toBe(layers.worldUiLayer);

    expect(layers.entityLayer.sortableChildren).toBe(true);
  });

  it('updates entityLayer zIndex = Math.round(footY)', () => {
    const layer = new Container();
    layer.sortableChildren = true;

    const entity1 = new Container();
    (entity1 as any).footY = 42.7;
    const entity2 = new Container();
    (entity2 as any).footY = 15.2;

    layer.addChild(entity1);
    layer.addChild(entity2);

    updateEntityZIndexes(layer);

    expect(entity1.zIndex).toBe(43);
    expect(entity2.zIndex).toBe(15);
  });

  it('swaps water frames every 500 ms based on wall-clock time', () => {
    const stage = new Container();
    const layers = createWorldLayers(stage);
    const rawMap = generateStarterMap();
    const parsed = parseTiledMap(rawMap);

    const renderer = renderTiledMap(parsed, layers);
    expect(renderer.waterSprites.length).toBeGreaterThan(0);

    // Frame 0 at t = 0..499 ms
    renderer.update(200);
    expect(renderer.currentWaterFrame).toBe(0);

    // Frame 1 at t = 500..999 ms
    renderer.update(600);
    expect(renderer.currentWaterFrame).toBe(1);

    // Frame 0 at t = 1000..1499 ms
    renderer.update(1100);
    expect(renderer.currentWaterFrame).toBe(0);
  });
});

describe('Starter map depth and shadows', () => {
  const stage = new Container();
  const layers = createWorldLayers(stage);
  const parsed = parseTiledMap(generateStarterMap());
  const renderer = renderTiledMap(parsed, layers);

  it('builds each tree as a trunk plus leaf clumps sorted by its base', () => {
    const trees = layers.entityLayer.children.filter((c) => c.label === 'tree');
    expect(trees).toHaveLength(16);
    for (const tree of trees) {
      // trunk + clumps + falling leaves
      expect(tree.children).toHaveLength(1 + TREE_CLUMPS.length + 2);
      expect((tree as any).footY % parsed.tileHeight).toBe(0);
    }
    expect(layers.canopyLayer.children).toHaveLength(0);
  });

  it('draws contact shadows beneath the entities', () => {
    expect(layers.groundDecorLayer.children.some((c) => c.label === 'contactShadows')).toBe(true);
  });

  it('sorts a seated player in front of the seat and a player north of it behind', () => {
    const seat = parsed.seats[0];
    const seatSprite = layers.entityLayer.children.find(
      (c) => c.x === seat.x && c.y === seat.y
    ) as any;
    expect(seat.y + SEAT_FOOT_OFFSET_PX).toBeGreaterThan(seatSprite.footY);
    expect(seat.y).toBeLessThan(seatSprite.footY);
  });

  it('keeps clumps on whole pixels while the wind moves them', () => {
    renderer.update(12345);
    const tree = layers.entityLayer.children.find((c) => c.label === 'tree')!;
    for (const child of tree.children) {
      expect(Number.isInteger(child.x) && Number.isInteger(child.y)).toBe(true);
    }
  });
});
