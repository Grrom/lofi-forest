import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import type { Pix, Rgb } from '../engine/art/pix';
import { selOut } from '../engine/art/selout';
import { birdIsOverhead, type BirdNpcState, type BirdPose, type BirdSpecies } from '../systems/npc/birdNpc';
import { pixFromRows } from './pixRows';

const { wood: WO, stone: ST, swatch: SW, outline: OL, dirt: DI } = PAL;

const BIRD_W = 13;
const BIRD_H = 11;

// H cap, C cheek and throat, M back, S wing bars and tail, B breast, U belly, E eye, K beak, L legs
const LEGENDS: Record<BirdSpecies, Record<string, Rgb>> = {
  sparrow: { H: WO.highlight, C: SW.cream, M: DI.mid, S: WO.shadow, B: DI.highlight, U: SW.cream, E: OL.character, K: SW.mustard, L: WO.shadow },
  robin: { H: ST.shadow, C: SW.rust, M: ST.mid, S: ST.deep, B: SW.rust, U: SW.cream, E: OL.character, K: SW.mustard, L: WO.shadow },
};

const ROWS: Record<BirdPose, readonly string[]> = {
  stand: [
    '.......HHH...',
    '......HHHEH..',
    '......HCCHHKK',
    '...SSMMMCCB..',
    '.SSMSSSMBBB..',
    'SSMMMSSMBBB..',
    'S..MMMMBBB...',
    '....UUUUU....',
    '.....L.L.....',
    '.....L.L.....',
  ],
  peck: [
    'S............',
    'SS..MMM......',
    '.SSMSSSMM....',
    '..MMMSSMHHH..',
    '...MMMMBHEHH.',
    '....UUUBCCHH.',
    '.....L.L..KK.',
    '.....L.L...K.',
  ],
  // leaning back, a worm stretched from its beak
  tug: [
    '....HHH......',
    '...HHHEH.....',
    '...HCCHHKK...',
    'SSMMMCCB..K..',
    '.SMSSSMBB..K.',
    '..MMSSMBBB.K.',
    '...MMMBBB..K.',
    '....UUUU...K.',
    '.....L..L.KK.',
    '....L....L...',
  ],
  flyUp: [
    '...SS........',
    '...SMS..HHH..',
    '....SMSHHHEH.',
    '.....SMCCHHKK',
    'SSMMMMMBBBB..',
    '.SSMMMMBBB...',
    '....UUUU.....',
  ],
  flyDown: [
    '........HHH..',
    '.......HHHEH.',
    'SSMMMMMCCHHKK',
    '.SSSMSMBBBB..',
    '....SMSUUU...',
    '...SMS.......',
    '...SS........',
  ],
  // fluffed into a ball, eyes shut
  sleep: [
    '....HHHH.....',
    '...HHHHHH....',
    '..HHSSHHCC...',
    '.SMMCCCCCKK..',
    'SMMSBBBBBMM..',
    'SMSBBBBBBSM..',
    '.SMBBBBBBMS..',
    '..SUUUUUUS...',
  ],
};

export function renderBirdPixels(species: BirdSpecies, pose: BirdPose): Pix {
  return selOut(pixFromRows(ROWS[pose], LEGENDS[species], BIRD_W, BIRD_H), true);
}

const birdTexture = (species: BirdSpecies, pose: BirdPose): Texture =>
  textureOf(`npc:bird:${species}:${pose}`, () => renderBirdPixels(species, pose));

/** A bird on the ground sorts with everything else; in the air or up a tree it moves to the overhead layer. */
export class BirdNpcEntity {
  public readonly state: BirdNpcState;
  public readonly sprite: Sprite;
  private readonly shadow = new Graphics();
  private lastTexKey = '';

  constructor(
    state: BirdNpcState,
    private readonly entityLayer: Container,
    private readonly overheadLayer: Container
  ) {
    this.state = state;
    this.sprite = new Sprite(birdTexture(state.species, state.pose));
    this.sprite.label = `npc_${state.id}`;
    this.sprite.anchor.set(0.5, 1);
    this.shadow.label = `npc_${state.id}_shadow`;
    this.shadow.rect(-3, -1, 6, 2).fill({ color: OL.character, alpha: 0.25 });
    this.shadow.visible = false;
    entityLayer.addChild(this.shadow);
    entityLayer.addChild(this.sprite);
    this.sync();
  }

  /** Redraw from the state, which `stepBirds` advances for the whole flock at once. */
  public sync(): void {
    const s = this.state;
    const texKey = `${s.species}:${s.pose}`;
    if (texKey !== this.lastTexKey) {
      this.lastTexKey = texKey;
      this.sprite.texture = birdTexture(s.species, s.pose);
    }
    this.sprite.scale.x = s.facing === 'left' ? -1 : 1;
    this.sprite.position.set(Math.round(s.x), Math.round(s.y - s.altitude));
    const footY = Math.round(s.y);
    (this.sprite as Sprite & { footY?: number }).footY = footY;
    this.sprite.zIndex = footY;
    const layer = birdIsOverhead(s) ? this.overheadLayer : this.entityLayer;
    if (this.sprite.parent !== layer) layer.addChild(this.sprite);

    this.shadow.visible = s.mode === 'flying';
    this.shadow.position.set(Math.round(s.x), footY);
    (this.shadow as Graphics & { footY?: number }).footY = footY - 1;
    this.shadow.zIndex = footY - 1;
  }

  public destroy(): void {
    this.sprite.removeFromParent();
    this.shadow.removeFromParent();
    this.sprite.destroy();
    this.shadow.destroy();
  }
}
