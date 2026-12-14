import { Sprite, Texture, type Container } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import { Pix, type Rgb } from '../engine/art/pix';
import { selOut } from '../engine/art/selout';
import { stepFrogNpc, type FrogNpcState, type FrogPose } from '../systems/npc/frogNpc';
import type { NpcWorldContext } from '../systems/npc/types';

const { foliage: FO, swatch: SW, outline: OL } = PAL;

const FROG_W = 12;
const FROG_H = 10;

/** One row string per pixel row, bottom-aligned in the picture. `.` is empty; the letters are the legend's colours. */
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

const FROG_LEGEND: Record<string, Rgb> = { H: FO.highlight, M: FO.mid, S: FO.shadow, B: SW.cream, E: SW.cream, P: OL.character, F: OL.character };

// Seen from the front: bulging eyes on top, a wide mouth, a pale belly and splayed feet.
const FROG_ROWS: Record<FrogPose, readonly string[]> = {
  sit: [
    '..HH....HH..',
    '.HEPH..HPEH.',
    '.HHHHHHHHHH.',
    'HMMMMMMMMMMH',
    'HMMSSSSSSMMH',
    'MMMBBBBBBMMM',
    'SMMBBBBBBMMS',
    'SSMMBBBBMMSS',
    'SSS......SSS',
    'FF........FF',
  ],
  // the throat swells while it croaks
  croak: [
    '..HH....HH..',
    '.HEPH..HPEH.',
    '.HHHHHHHHHH.',
    'HMMMMMMMMMMH',
    'HMMSSSSSSMMH',
    'MMBBBBBBBBMM',
    'SBBBBBBBBBBS',
    'SSBBBBBBBBSS',
    'SSS......SSS',
    'FF........FF',
  ],
  // squashed down, ready to spring
  crouch: [
    '..HH....HH..',
    '.HEPH..HPEH.',
    'HHHHHHHHHHHH',
    'HMMSSSSSSMMH',
    'MMMBBBBBBMMM',
    'SMMMMMMMMMMS',
    'SSSMMMMMMSSS',
    'SSSS....SSSS',
    'FFF......FFF',
  ],
  // stretched out in the air, legs trailing
  leap: [
    '..HH....HH..',
    '.HEPH..HPEH.',
    '.HHHHHHHHHH.',
    '.HMSSSSSSMH.',
    '..MBBBBBBM..',
    '..MBBBBBBM..',
    '..SMMMMMMS..',
    '.SS......SS.',
    '.S........S.',
    'SS........SS',
  ],
  // only the head and eyes poke above the waterline, body submerged. Blank rows above the head push it
  // down to the bottom of the canvas (the anchor point, at the waterline) instead of floating mid-air.
  swim: [
    '............',
    '............',
    '............',
    '............',
    '............',
    '............',
    '..HH....HH..',
    '.HEPH..HPEH.',
    '.HHHHHHHHHH.',
    'HMMMMMMMMMMH',
  ],
};

export function renderFrogPixels(pose: FrogPose): Pix {
  return selOut(fromRows(FROG_ROWS[pose], FROG_LEGEND, FROG_W, FROG_H), true);
}

function getFrogTexture(pose: FrogPose): Texture {
  return textureOf(`npc:frog:${pose}`, () => renderFrogPixels(pose));
}

/** Pixi entity wrapper for a Frog NPC living in `entityLayer` (Y-sorted by ground `footY`). */
export class FrogNpcEntity {
  public readonly state: FrogNpcState;
  public readonly sprite: Sprite;
  private lastPose: FrogPose | null = null;

  constructor(state: FrogNpcState, entityLayer: Container) {
    this.state = state;
    this.sprite = new Sprite(getFrogTexture(state.pose));
    this.sprite.label = `npc_${state.id}`;
    this.sprite.anchor.set(0.5, 1);
    this.syncSprite();
    entityLayer.addChild(this.sprite);
  }

  public update(ctx: NpcWorldContext): void {
    stepFrogNpc(this.state, ctx);
    this.syncSprite();
  }

  private syncSprite(): void {
    const s = this.state;
    if (s.pose !== this.lastPose) {
      this.lastPose = s.pose;
      this.sprite.texture = getFrogTexture(s.pose);
    }
    this.sprite.scale.x = s.facing === 'left' ? -1 : 1;
    this.sprite.position.set(Math.round(s.x), Math.round(s.y - s.altitude));
    const footY = Math.round(s.y);
    (this.sprite as Sprite & { footY?: number }).footY = footY;
    this.sprite.zIndex = footY;
  }

  public destroy(): void {
    if (this.sprite.parent) this.sprite.parent.removeChild(this.sprite);
    this.sprite.destroy();
  }
}
