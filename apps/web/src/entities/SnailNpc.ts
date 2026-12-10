import { Sprite, Texture, type Container } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import { Pix, type Rgb } from '../engine/art/pix';
import { selOut } from '../engine/art/selout';
import { stepSnailNpc, type SnailNpcState, type SnailPose } from '../systems/npc/snailNpc';
import type { NpcWorldContext } from '../systems/npc/types';

const { swatch: SW, stone: ST, outline: OL } = PAL;

const SNAIL_W = 12;
const SNAIL_H = 9;

function fromRows(rows: readonly string[], legend: Record<string, Rgb>, w: number, h: number): Pix {
  const p = new Pix(w, h);
  const top = h - rows.length;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = legend[row[x]!];
      if (c !== undefined) p.set(x, top + y, c);
    }
  });
  return p;
}

// R shell dark, M shell light, B body, D body shade, P eye
const SNAIL_LEGEND: Record<string, Rgb> = { R: SW.rust, M: SW.mustard, B: ST.highlight, D: ST.mid, P: OL.character };

// Facing right: a spiral shell on the back, a pale body with two eyestalks.
const SNAIL_ROWS: Record<SnailPose, readonly string[]> = {
  // stretched out, eyestalks up
  0: [
    '........P.P.',
    '........B.B.',
    '...RRRR.BBB.',
    '..RMMMMRBBB.',
    '.RMRRMMRBBBB',
    '.RMMRMMRBBBB',
    '.RRMMMRRBBB.',
    'BBBBBBBBBBD.',
  ],
  // bunched up, eyestalks shorter
  1: [
    '.........P.P',
    '...RRRR..B.B',
    '..RMMMMR.BBB',
    '.RMRRMMRBBBB',
    '.RMMRMMRBBBB',
    '.RRMMMRRBBB.',
    '.BBBBBBBBBD.',
  ],
  // pulled into the shell
  2: [
    '...RRRR.....',
    '..RMMMMR....',
    '.RMRRMMR....',
    '.RMMRMMR....',
    '.RRMMMRR..B.',
    '.BBBBBBBBBD.',
  ],
};

export function renderSnailPixels(pose: SnailPose): Pix {
  return selOut(fromRows(SNAIL_ROWS[pose], SNAIL_LEGEND, SNAIL_W, SNAIL_H), true);
}

function getSnailTexture(pose: SnailPose): Texture {
  return textureOf(`npc:snail:${pose}`, () => renderSnailPixels(pose));
}

/** Pixi entity wrapper for a Snail NPC living in `entityLayer` (Y-sorted by ground `footY`). */
export class SnailNpcEntity {
  public readonly state: SnailNpcState;
  public readonly sprite: Sprite;
  private lastPose: SnailPose | null = null;

  constructor(state: SnailNpcState, entityLayer: Container) {
    this.state = state;
    this.sprite = new Sprite(getSnailTexture(state.pose));
    this.sprite.label = `npc_${state.id}`;
    this.sprite.anchor.set(0.5, 1);
    this.syncSprite();
    entityLayer.addChild(this.sprite);
  }

  public update(ctx: NpcWorldContext): void {
    stepSnailNpc(this.state, ctx);
    this.syncSprite();
  }

  private syncSprite(): void {
    const s = this.state;
    if (s.pose !== this.lastPose) {
      this.lastPose = s.pose;
      this.sprite.texture = getSnailTexture(s.pose);
    }
    this.sprite.scale.x = s.facing === 'left' ? -1 : 1;
    this.sprite.position.set(Math.round(s.x), Math.round(s.y));
    const footY = Math.round(s.y);
    (this.sprite as Sprite & { footY?: number }).footY = footY;
    this.sprite.zIndex = footY;
  }

  public destroy(): void {
    if (this.sprite.parent) this.sprite.parent.removeChild(this.sprite);
    this.sprite.destroy();
  }
}
