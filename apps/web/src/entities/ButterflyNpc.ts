import { Sprite, Texture, type Container } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import { Pix, type Rgb } from '../engine/art/pix';
import {
  stepButterflyNpc,
  type ButterflyNpcState,
  type ButterflySpecies,
  type ButterflyWingPose,
} from '../systems/npc/butterflyNpc';
import type { NpcWorldContext } from '../systems/npc/types';

const { outline: OL, swatch: SW, stone: ST, water: WA, brick: BR } = PAL;

const SPECIES_COLORS: Record<ButterflySpecies, { light: Rgb; mid: Rgb; trim: Rgb }> = {
  monarch: { light: SW.mustard, mid: SW.rust, trim: OL.character },
  cream: { light: SW.cream, mid: ST.highlight, trim: OL.character },
  azure: { light: WA.shimmer, mid: WA.shallow, trim: OL.character },
  berry: { light: BR.highlight, mid: SW.berry, trim: OL.character },
};

/**
 * Pure 100%-opaque pixel art for a daytime Butterfly NPC (7x6, strict ART_PALETTE).
 * 3 wing poses: 0 = wings wide open, 1 = mid-flap, 2 = folded upright.
 */
export function renderButterflyPixels(
  species: ButterflySpecies,
  wingPose: ButterflyWingPose,
  facing: 'left' | 'right'
): Pix {
  const { light, mid, trim } = SPECIES_COLORS[species];
  const p = new Pix(7, 6);

  if (wingPose === 0) {
    // Wide-open forewings + hindwings
    p.set(1, 0, trim).set(2, 0, light).set(4, 0, light).set(5, 0, trim);
    p.set(0, 1, trim).set(1, 1, light).set(2, 1, mid).set(3, 1, trim).set(4, 1, mid).set(5, 1, light).set(6, 1, trim);
    p.set(0, 2, light).set(1, 2, mid).set(2, 2, mid).set(3, 2, trim).set(4, 2, mid).set(5, 2, mid).set(6, 2, light);
    p.set(1, 3, mid).set(2, 3, light).set(3, 3, trim).set(4, 3, light).set(5, 3, mid);
    p.set(2, 4, trim).set(3, 4, trim).set(4, 4, trim);
  } else if (wingPose === 1) {
    // Mid-stroke wings angled upward
    p.set(1, 0, light).set(2, 0, trim).set(4, 0, trim).set(5, 0, light);
    p.set(1, 1, mid).set(2, 1, light).set(3, 1, trim).set(4, 1, light).set(5, 1, mid);
    p.set(2, 2, mid).set(3, 2, trim).set(4, 2, mid);
    p.set(2, 3, light).set(3, 3, trim).set(4, 3, light);
    p.set(3, 4, trim);
  } else {
    // Upright folded wings (perched / top of stroke), facing-aware profile
    if (facing === 'right') {
      p.set(2, 0, trim).set(3, 0, light);
      p.set(1, 1, trim).set(2, 1, light).set(3, 1, mid).set(4, 1, light);
      p.set(1, 2, mid).set(2, 2, mid).set(3, 2, light).set(4, 2, trim);
      p.set(2, 3, trim).set(3, 3, trim).set(4, 3, trim).set(5, 3, trim);
      p.set(3, 4, trim);
    } else {
      p.set(3, 0, light).set(4, 0, trim);
      p.set(2, 1, light).set(3, 1, mid).set(4, 1, light).set(5, 1, trim);
      p.set(2, 2, trim).set(3, 2, light).set(4, 2, mid).set(5, 2, mid);
      p.set(1, 3, trim).set(2, 3, trim).set(3, 3, trim).set(4, 3, trim);
      p.set(3, 4, trim);
    }
  }

  return p;
}

function getButterflyTexture(
  species: ButterflySpecies,
  wingPose: ButterflyWingPose,
  facing: 'left' | 'right'
): Texture {
  const key = `npc:butterfly:${species}:${wingPose}:${facing}`;
  return textureOf(key, () => renderButterflyPixels(species, wingPose, facing));
}

/**
 * Pixi entity wrapper for a daytime Butterfly NPC living in `entityLayer` (Y-sorted by ground `footY`).
 */
export class ButterflyNpcEntity {
  public readonly state: ButterflyNpcState;
  public readonly sprite: Sprite;
  private lastTexKey = '';

  constructor(state: ButterflyNpcState, entityLayer: Container) {
    this.state = state;
    this.sprite = new Sprite(getButterflyTexture(state.species, state.wingPose, state.facing));
    this.sprite.label = `npc_${state.id}`;
    this.sprite.anchor.set(0.5, 0.5);
    this.sprite.visible = false;
    this.syncSprite();
    entityLayer.addChild(this.sprite);
  }

  public update(ctx: NpcWorldContext): void {
    stepButterflyNpc(this.state, ctx);
    this.syncSprite();
  }

  private syncSprite(): void {
    const s = this.state;
    const active = s.activity > 0.01;
    this.sprite.visible = active;
    if (!active) return;

    const texKey = `${s.species}:${s.wingPose}:${s.facing}`;
    if (texKey !== this.lastTexKey) {
      this.lastTexKey = texKey;
      this.sprite.texture = getButterflyTexture(s.species, s.wingPose, s.facing);
    }

    this.sprite.position.set(Math.round(s.x), Math.round(s.y - s.altitude));
    this.sprite.alpha = Math.min(1, s.activity);
    // Y-sort by ground contact row so butterflies flutter cleanly in front of and behind trees, bushes & players
    const footY = Math.round(s.y);
    (this.sprite as Sprite & { footY?: number }).footY = footY;
    this.sprite.zIndex = footY;
  }

  public destroy(): void {
    if (this.sprite.parent) {
      this.sprite.parent.removeChild(this.sprite);
    }
    this.sprite.destroy();
  }
}
