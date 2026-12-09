// Pixi renderer for ground-life FX:
// - Ground marks (fading dirt/sand footprints & settled fallen leaves) in groundDecorLayer (under shadows)
// - Airborne particles (footstep dust/grass puffs, fluttering canopy leaves & daytime dandelion seeds)
//   in entityLayer (high zIndex, sitting cleanly below tree canopies).

import { ART_PALETTE } from '@lofi/shared';
import { Graphics, type Container } from 'pixi.js';
import type { CanopyAnchor } from './ambientFx';
import type { DayNightState } from './dayNight';
import { DEFAULT_WIND_PROFILE, type WindProfile } from './wind';
import {
  collectMeadowSeedAnchors,
  GroundFootstepSystem,
  sampleGroundDrift,
  type GroundMapData,
  type GroundPlayerSample,
  type GroundViewRect,
  type MeadowSeedAnchor,
} from './groundFx';

const CREAM_HEX = parseInt(ART_PALETTE.swatch.cream.slice(1), 16);
const STONE_HI_HEX = parseInt(ART_PALETTE.stone.highlight.slice(1), 16);

export interface GroundFxUpdateContext {
  dayNight: DayNightState;
  isRaining: boolean;
  windProfile?: WindProfile;
  isInterior: boolean;
  view: GroundViewRect;
  nowMs: number;
  players: readonly GroundPlayerSample[];
}

export class GroundFxLayer {
  public readonly groundMarksGraphics: Graphics;
  public readonly airborneGraphics: Graphics;

  private readonly footsteps = new GroundFootstepSystem();
  private readonly meadowAnchors: MeadowSeedAnchor[];

  constructor(
    groundDecorLayer: Container,
    entityLayer: Container,
    private readonly map: GroundMapData,
    private readonly canopies: readonly CanopyAnchor[],
    private readonly reducedMotion = false
  ) {
    this.meadowAnchors = collectMeadowSeedAnchors(map);

    this.groundMarksGraphics = new Graphics();
    this.groundMarksGraphics.label = 'groundMarks';
    // Insert right before castShadows/contactShadows so footprints & settled leaves lie under shadows
    const castIdx = groundDecorLayer.children.findIndex(
      (c) => c.label === 'castShadows' || c.label === 'contactShadows'
    );
    if (castIdx >= 0) {
      groundDecorLayer.addChildAt(this.groundMarksGraphics, castIdx);
    } else {
      groundDecorLayer.addChild(this.groundMarksGraphics);
    }

    this.airborneGraphics = new Graphics();
    this.airborneGraphics.label = 'groundAirborneFx';
    // High zIndex in sortable entityLayer: above props & players, still beneath canopyLayer
    this.airborneGraphics.zIndex = 99999;
    entityLayer.addChild(this.airborneGraphics);
  }

  public update(ctx: GroundFxUpdateContext): void {
    const gm = this.groundMarksGraphics;
    const air = this.airborneGraphics;
    gm.clear();
    air.clear();

    // 1. Footsteps, footprints & landing puffs
    const { footprints, particles } = this.footsteps.update(
      ctx.players,
      this.map,
      ctx.nowMs,
      this.reducedMotion
    );

    for (const fp of footprints) {
      const fx = Math.round(fp.x);
      const fy = Math.round(fp.y);
      // Crisp 1:1 art-pixel shoeprint (3x1 sole + 1x1 toe step, zero vector mixels)
      gm.rect(fx - 1, fy, 3, 1).fill({ color: fp.color, alpha: fp.alpha });
      gm.rect(fx, fy - 1, 1, 1).fill({ color: fp.color, alpha: fp.alpha * 0.75 });
    }

    for (const pt of particles) {
      const target = pt.grounded ? gm : air;
      const s = pt.size >= 1.75 ? 2 : 1;
      const ox = Math.round(pt.x) - (s >> 1);
      const oy = Math.round(pt.y) - (s >> 1);
      target.rect(ox, oy, s, s).fill({ color: pt.color, alpha: pt.alpha });
    }

    // 2. Falling canopy leaves & daytime drifting dandelion seeds
    const { leaves, seeds } = sampleGroundDrift(
      this.canopies,
      this.meadowAnchors,
      ctx.dayNight,
      ctx.isRaining,
      ctx.isInterior,
      ctx.view,
      ctx.nowMs,
      this.reducedMotion,
      ctx.windProfile ?? DEFAULT_WIND_PROFILE
    );

    for (const lf of leaves) {
      const g = lf.settled ? gm : air;
      const lx = Math.round(lf.x);
      const ly = Math.round(lf.y);
      if (lf.flipped) {
        g.rect(lx, ly, 2, 1).fill({ color: lf.color, alpha: lf.alpha });
        g.rect(lx - 1, ly + 1, 2, 1).fill({ color: lf.shadeColor, alpha: lf.alpha });
      } else {
        g.rect(lx - 1, ly, 2, 1).fill({ color: lf.color, alpha: lf.alpha });
        g.rect(lx, ly + 1, 2, 1).fill({ color: lf.shadeColor, alpha: lf.alpha });
      }
    }

    for (const sd of seeds) {
      const sx = Math.round(sd.x);
      const sy = Math.round(sd.y);
      // Tiny wispy dandelion fluff tuft (top 3px cross) + hanging seed dot
      air.rect(sx - 1, sy - 1, 3, 1).fill({ color: CREAM_HEX, alpha: sd.alpha });
      air.rect(sx, sy - 2, 1, 1).fill({ color: CREAM_HEX, alpha: sd.alpha * 0.85 });
      air.rect(sx, sy, 1, 2).fill({ color: STONE_HI_HEX, alpha: sd.alpha * 0.8 });
    }
  }

  public destroy(): void {
    this.footsteps.clear();
    if (this.groundMarksGraphics.parent) {
      this.groundMarksGraphics.parent.removeChild(this.groundMarksGraphics);
    }
    this.groundMarksGraphics.destroy();
    if (this.airborneGraphics.parent) {
      this.airborneGraphics.parent.removeChild(this.airborneGraphics);
    }
    this.airborneGraphics.destroy();
  }
}
