import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import { Pix, type Rgb } from '../engine/art/pix';
import { selOut } from '../engine/art/selout';
import { stepFrogNpc, type FrogNpcState, type FrogPose } from '../systems/npc/frogNpc';
import type { NpcWorldContext } from '../systems/npc/types';
import { drawSurfaceRing } from './FishNpc';
import { sampleSplash } from '../systems/swimFx';
import { isSurfaceWater } from '../systems/waterSurface';
import { prefersReducedMotion } from '../systems/motion';

const { foliage: FO, swatch: SW, outline: OL } = PAL;

const FROG_W = 12;
const FROG_H = 10;
const RING_LIFE_MS = 1050;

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
  public readonly container = new Container();
  public readonly sprite: Sprite;
  private readonly fx = new Graphics();
  /** Spray from landing in the water, drawn over the frog. */
  private readonly spray = new Graphics();
  private readonly still = prefersReducedMotion();
  private lastPose: FrogPose | null = null;

  constructor(state: FrogNpcState, entityLayer: Container) {
    this.state = state;
    this.container.label = `npc_${state.id}`;
    this.sprite = new Sprite(getFrogTexture(state.pose));
    this.sprite.anchor.set(0.5, 1);
    this.spray.label = 'splash';
    this.container.addChild(this.fx, this.sprite, this.spray);
    this.syncSprite(Date.now());
    entityLayer.addChild(this.container);
  }

  public update(ctx: NpcWorldContext): void {
    stepFrogNpc(this.state, ctx);
    this.syncSprite(ctx.nowMs);
  }

  private syncSprite(nowMs: number): void {
    const s = this.state;
    if (s.pose !== this.lastPose) {
      this.lastPose = s.pose;
      this.sprite.texture = getFrogTexture(s.pose);
    }
    const inWater = s.state === 'swimming' && s.canSwim(s.x, s.y);
    const bob = inWater ? Math.floor((nowMs + s.seed * 413) / 900) % 2 : 0;
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    this.sprite.scale.x = s.facing === 'left' ? -1 : 1;
    this.sprite.position.set(x, Math.round(s.y - s.altitude) + bob);

    this.fx.clear();
    if (inWater) {
      // Crisp 1px waterline shimmer right at the submerged chin
      this.fx.rect(x - 5, y + bob, 10, 1).fill({ color: PAL.water.shimmer, alpha: 0.45 });
    } else if (s.canStand(s.x, s.y)) {
      // Ground contact shadow only while over dry standable ground (never dragged onto water mid-leap)
      const shrink = s.altitude > 3 ? 1 : 0;
      this.fx
        .rect(x - (4 - shrink), y - 1, (4 - shrink) * 2, 2)
        .fill({ color: PAL.outline.character, alpha: s.altitude > 0 ? 0.16 : 0.25 });
    }

    const age = nowMs - s.ringBornAtMs;
    if (age >= 0 && age < RING_LIFE_MS) {
      const t = age / RING_LIFE_MS;
      drawSurfaceRing(this.fx, s.ringX, s.ringY, 5 + t * 7, 2 + t * 4, (1 - t) * 0.48);
    }

    this.spray.clear();
    const splash = sampleSplash(nowMs - s.splashBornAtMs, 'tiny', this.still);
    const sx = Math.round(s.splashX), sy = Math.round(s.splashY);
    for (const r of splash.rings) drawSurfaceRing(this.fx, sx + r.x, sy + r.y, r.rx, r.ry, r.alpha);
    for (const p of splash.pixels) {
      if (p.onWater && !isSurfaceWater(sx + p.x + 0.5, sy + p.y + 0.5)) continue;
      this.spray.rect(sx + p.x, sy + p.y, p.w, p.h).fill({ color: p.color, alpha: p.alpha });
    }

    (this.container as Container & { footY?: number }).footY = y;
    this.container.zIndex = y;
  }

  public destroy(): void {
    this.container.removeFromParent();
    this.container.destroy({ children: true });
  }
}
