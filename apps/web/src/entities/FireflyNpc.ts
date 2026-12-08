import { Sprite, Texture, type Container } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import { Pix } from '../engine/art/pix';
import {
  fireflyLightOf,
  stepFireflyNpc,
  type FireflyNpcState,
} from '../systems/npc/fireflyNpc';
import type { NpcPointLight, NpcWorldContext } from '../systems/npc/types';

const { outline: OL, light: LI, swatch: SW } = PAL;

/**
 * Pure 100%-opaque pixel art for a firefly NPC (no blur, no translucency, strict ART_PALETTE).
 * 2-frame wing flutter + bright/dim tail states.
 */
export function renderFireflyPixels(
  size: 'small' | 'large',
  wingFrame: 0 | 1,
  bright: boolean
): Pix {
  const tail = bright ? LI.core : LI.inner;
  const wing = SW.cream;
  const body = OL.character;

  if (size === 'small') {
    const p = new Pix(3, 3);
    if (wingFrame === 0) {
      p.set(0, 0, wing).set(2, 0, wing);
    } else {
      p.set(0, 1, wing).set(2, 1, wing);
    }
    p.set(1, 1, body).set(1, 2, tail);
    return p;
  }

  const p = new Pix(5, 5);
  if (wingFrame === 0) {
    p.set(1, 0, wing).set(3, 0, wing);
  } else {
    p.set(0, 1, wing).set(4, 1, wing);
  }
  p.set(2, 1, body)
    .set(1, 2, body)
    .set(2, 2, tail)
    .set(3, 2, body)
    .set(2, 3, tail);
  return p;
}

function getFireflyTexture(
  size: 'small' | 'large',
  wingFrame: 0 | 1,
  bright: boolean
): Texture {
  const key = `npc:firefly:${size}:${wingFrame}:${bright ? 1 : 0}`;
  return textureOf(key, () => renderFireflyPixels(size, wingFrame, bright));
}

/**
 * Pixi entity wrapper for a Firefly NPC living in `entityLayer` (Y-sorted by ground `footY`).
 */
export class FireflyNpcEntity {
  public readonly state: FireflyNpcState;
  public readonly sprite: Sprite;
  private lastTexKey = '';

  constructor(state: FireflyNpcState, entityLayer: Container) {
    this.state = state;
    this.sprite = new Sprite(getFireflyTexture(state.size, state.wingFrame, true));
    this.sprite.label = `npc_${state.id}`;
    this.sprite.anchor.set(0.5, 0.5);
    this.sprite.visible = false;
    this.syncSprite();
    entityLayer.addChild(this.sprite);
  }

  public update(ctx: NpcWorldContext): NpcPointLight | null {
    stepFireflyNpc(this.state, ctx);
    this.syncSprite();
    return fireflyLightOf(this.state);
  }

  private syncSprite(): void {
    const s = this.state;
    const active = s.activity > 0.01;
    this.sprite.visible = active;
    if (!active) return;

    const bright = s.glow >= 0.45 * s.activity;
    const texKey = `${s.size}:${s.wingFrame}:${bright ? 1 : 0}`;
    if (texKey !== this.lastTexKey) {
      this.lastTexKey = texKey;
      this.sprite.texture = getFireflyTexture(s.size, s.wingFrame, bright);
    }

    this.sprite.position.set(Math.round(s.x), Math.round(s.y - s.altitude));
    this.sprite.alpha = Math.min(1, s.activity);
    // Y-sort by ground contact row so fireflies fly cleanly in front of and behind trees & players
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
