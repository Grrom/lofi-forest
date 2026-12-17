import { isSurfaceWater } from '../systems/waterSurface';
import { ART_PALETTE } from '@lofi/shared';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import { Pix, type Rgb } from '../engine/art/pix';
import {
  FISH_RING_LIFE_MS,
  stepFishNpc,
  type FishNpcState,
  type FishOctant,
  type FishSpecies,
  type FishTailFrame,
} from '../systems/npc/fishNpc';
import type { NpcWorldContext } from '../systems/npc/types';

const { water: WA, stone: ST, swatch: SW } = PAL;

const SPECIES_TONES: Record<FishSpecies, { dorsal: Rgb; body: Rgb; fin: Rgb }> = {
  trout: { dorsal: ST.shadow, body: WA.deep, fin: WA.deep },
  minnow: { dorsal: WA.shallow, body: WA.mid, fin: WA.deep },
  koi: { dorsal: SW.mustard, body: SW.rust, fin: WA.deep },
};

const OCTANT_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0.7071, 0.7071],
  [0, 1],
  [-0.7071, 0.7071],
  [-1, 0],
  [-0.7071, -0.7071],
  [0, -1],
  [0.7071, -0.7071],
];

/**
 * Pure 100%-opaque pixel art for an underwater Fish NPC (9x9, strict ART_PALETTE).
 * Pre-rendered across 8 octant headings x 3 tail-wag poses so sprites never rotate at fractional angles.
 */
export function renderFishPixels(
  species: FishSpecies,
  octant: FishOctant,
  tailFrame: FishTailFrame
): Pix {
  const { dorsal, body, fin } = SPECIES_TONES[species];
  const p = new Pix(9, 9);
  const [fx, fy] = OCTANT_DIRS[octant]!;
  // Perpendicular vector for body width & tail wag
  const px = -fy;
  const py = fx;

  const cx = 4;
  const cy = 4;
  const wagOffset = tailFrame === 0 ? -1 : tailFrame === 2 ? 1 : 0;

  const plot = (x: number, y: number, c: Rgb) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 0 && iy >= 0 && ix < 9 && iy < 9) p.set(ix, iy, c);
  };

  // Tail fork (behind body, offset laterally by tailFrame)
  const tx = cx - fx * 3 + px * wagOffset * 0.85;
  const ty = cy - fy * 3 + py * wagOffset * 0.85;
  plot(tx, ty, fin);
  plot(tx + px * 0.9 - fx * 0.5, ty + py * 0.9 - fy * 0.5, fin);
  plot(tx - px * 0.9 - fx * 0.5, ty - py * 0.9 - fy * 0.5, fin);

  // Mid-body & side fins
  plot(cx - fx * 1.4, cy - fy * 1.4, body);
  plot(cx - fx * 0.5 + px * 0.9, cy - fy * 0.5 + py * 0.9, body);
  plot(cx - fx * 0.5 - px * 0.9, cy - fy * 0.5 - py * 0.9, body);
  plot(cx, cy, dorsal);

  // Nose / head (leading edge)
  plot(cx + fx * 1.1, cy + fy * 1.1, dorsal);
  plot(cx + fx * 1.1 + px * 0.6, cy + fy * 1.1 + py * 0.6, body);
  plot(cx + fx * 1.1 - px * 0.6, cy + fy * 1.1 - py * 0.6, body);
  plot(cx + fx * 2.1, cy + fy * 2.1, body);

  return p;
}

function getFishTexture(
  species: FishSpecies,
  octant: FishOctant,
  tailFrame: FishTailFrame
): Texture {
  const key = `npc:fish:${species}:${octant}:${tailFrame}`;
  return textureOf(key, () => renderFishPixels(species, octant, tailFrame));
}

/**
 * Crisp 1:1 art-pixel oval ripple ring, drawn only where there is water. `originX/Y` is where `g`'s own (0, 0) is in the
 * world, for graphics that move with their owner.
 */
export function drawSurfaceRing(
  g: Graphics,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
  originX = 0,
  originY = 0
): void {
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const irx = Math.max(1, Math.round(rx));
  const iry = Math.max(1, Math.round(ry));
  const color = ART_PALETTE.water.shimmer;
  const plotted = new Set<number>();
  const steps = Math.max(12, (irx + iry) * 4);
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const px = icx + Math.round(Math.cos(a) * irx);
    const py = icy + Math.round(Math.sin(a) * iry);
    const key = ((px + 4096) << 14) | ((py + 4096) & 0x3fff);
    if (!plotted.has(key) && isSurfaceWater(originX + px + 0.5, originY + py + 0.5)) {
      plotted.add(key);
      g.rect(px, py, 1, 1).fill({ color, alpha });
    }
  }
}

/**
 * Pixi entity wrapper for an underwater Fish NPC managed by `NpcManager`
 * and attached to `WaterSurfaceLayer.fishNpcContainer` (strictly masked to water tiles).
 */
export class FishNpcEntity {
  public readonly state: FishNpcState;
  public readonly container: Container;
  public readonly sprite: Sprite;
  private readonly ringGraphics: Graphics;
  private lastTexKey = '';

  constructor(state: FishNpcState, parentLayer: Container) {
    this.state = state;
    this.container = new Container();
    this.container.label = `npc_${state.id}`;

    this.sprite = new Sprite(getFishTexture(state.species, state.octant, state.tailFrame));
    this.sprite.anchor.set(0.5, 0.5);
    this.container.addChild(this.sprite);

    this.ringGraphics = new Graphics();
    this.ringGraphics.label = `npc_${state.id}_ring`;
    this.container.addChild(this.ringGraphics);

    this.syncVisuals(Date.now(), false);
    parentLayer.addChild(this.container);
  }

  public update(ctx: NpcWorldContext): void {
    stepFishNpc(this.state, ctx);
    this.syncVisuals(ctx.nowMs, ctx.isInterior);
  }

  private syncVisuals(nowMs: number, isInterior: boolean): void {
    const s = this.state;
    this.container.visible = !isInterior;
    if (isInterior) return;

    const texKey = `${s.species}:${s.octant}:${s.tailFrame}`;
    if (texKey !== this.lastTexKey) {
      this.lastTexKey = texKey;
      this.sprite.texture = getFishTexture(s.species, s.octant, s.tailFrame);
    }

    this.sprite.position.set(Math.round(s.x), Math.round(s.y));
    // Deeper underwater = softer submerged silhouette; rising to nibble = clearer silhouette
    this.sprite.alpha = Math.max(0.22, Math.min(0.68, 0.72 - s.depth * 0.42));

    this.ringGraphics.clear();
    const ringAge = nowMs - s.ringBornAtMs;
    if (ringAge >= 0 && ringAge < FISH_RING_LIFE_MS) {
      const t = ringAge / FISH_RING_LIFE_MS;
      const rx = 2 + t * 8;
      const ry = 1 + t * 4.5;
      const alpha = (1 - t) * 0.52;
      drawSurfaceRing(this.ringGraphics, s.ringX, s.ringY, rx, ry, alpha);
    }
  }

  public destroy(): void {
    if (this.container.parent) {
      this.container.parent.removeChild(this.container);
    }
    this.ringGraphics.destroy();
    this.sprite.destroy();
    this.container.destroy();
  }
}
