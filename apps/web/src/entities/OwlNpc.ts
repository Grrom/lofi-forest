import { Sprite, Texture, type Container } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import type { Pix, Rgb } from '../engine/art/pix';
import { selOut } from '../engine/art/selout';
import { stepOwlNpc, type OwlNpcState, type OwlPose } from '../systems/npc/owlNpc';
import type { NpcWorldContext } from '../systems/npc/types';
import { pixFromRows } from './pixRows';

const { wood: WO, swatch: SW, outline: OL, dirt: DI, light: LI } = PAL;

const OWL_W = 13;
const OWL_H = 16;

// M feathers, S dark edges, F face disc, Y eye, P pupil, K beak and talons, C chest, c chest flecks
const LEGEND: Record<string, Rgb> = {
  M: WO.highlight, S: WO.mid, F: DI.highlight, Y: LI.core, P: OL.character, K: SW.mustard, C: SW.cream, c: DI.mid,
};

const BODY = [
  '..MMMMMMMMM..',
  '.SMCCCCCCCMS.',
  'SSMCcCCcCCMSS',
  'SSMCCCCCCCMSS',
  'SSMCcCCcCCMSS',
  '.SSMCCCCCMSS.',
  '...MMMMMMM...',
  '....K...K....',
] as const;

const FACES: Record<OwlPose, readonly string[]> = {
  front: [
    '..S.......S..',
    '..SS.....SS..',
    '..SMMMMMMMS..',
    '.MFFFMMMFFFM.',
    '.FYYFFMFFYYF.',
    '.FYPFFKFFPYF.',
    '.MFFFKKKFFFM.',
    '..MMMFKFMMM..',
  ],
  // turned to the right: the whole face slides over
  side: [
    '..S.......S..',
    '..SS.....SS..',
    '..SMMMMMMMS..',
    '.MMMFFFMMFFF.',
    '.MMFYYFFMFYY.',
    '.MMFYPFFKFPY.',
    '.MMMFFFKKKFF.',
    '..MMMMMFKFM..',
  ],
  blink: [
    '..S.......S..',
    '..SS.....SS..',
    '..SMMMMMMMS..',
    '.MFFFMMMFFFM.',
    '.FFFFFMFFFFF.',
    '.FSSFFKFFSSF.',
    '.MFFFKKKFFFM.',
    '..MMMFKFMMM..',
  ],
};

export function renderOwlPixels(pose: OwlPose): Pix {
  return selOut(pixFromRows([...FACES[pose], ...BODY], LEGEND, OWL_W, OWL_H), true);
}

const owlTexture = (pose: OwlPose): Texture => textureOf(`npc:owl:${pose}`, () => renderOwlPixels(pose));

/** Perched in a crown, so it lives in the overhead layer. */
export class OwlNpcEntity {
  public readonly state: OwlNpcState;
  public readonly sprite: Sprite;
  private lastPose: OwlPose | null = null;

  constructor(state: OwlNpcState, overheadLayer: Container) {
    this.state = state;
    this.sprite = new Sprite(owlTexture(state.pose));
    this.sprite.label = `npc_${state.id}`;
    this.sprite.anchor.set(0.5, 1);
    this.sync();
    overheadLayer.addChild(this.sprite);
  }

  public update(ctx: NpcWorldContext): void {
    stepOwlNpc(this.state, ctx);
    this.sync();
  }

  private sync(): void {
    const s = this.state;
    if (s.pose !== this.lastPose) {
      this.lastPose = s.pose;
      this.sprite.texture = owlTexture(s.pose);
    }
    this.sprite.scale.x = s.facing === 'left' ? -1 : 1;
    this.sprite.position.set(Math.round(s.x), Math.round(s.y - s.altitude));
    this.sprite.alpha = s.activity;
    this.sprite.visible = s.activity > 0;
  }

  public destroy(): void {
    this.sprite.removeFromParent();
    this.sprite.destroy();
  }
}
