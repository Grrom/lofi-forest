// Pixi renderer for ground-life FX:
// - Ground marks (fading dirt/sand footprints & settled fallen leaves) in groundDecorLayer (under shadows)
// - Airborne particles (footstep dust/grass puffs, fluttering canopy leaves & daytime dandelion seeds)
//   in entityLayer (high zIndex, sitting cleanly below tree canopies).

import { ART_PALETTE } from '@lofi/shared';
import { Graphics, type Container } from 'pixi.js';
import type { CanopyAnchor } from './ambientFx';
import type { DayNightState } from './dayNight';
import { DEFAULT_WIND_PROFILE, type WindProfile } from './wind';
import { collectPuddleSites, puddleRipples, sampleCanopyDrips, visiblePuddles, wadeSplashes, type PuddleSite } from './puddles';
import { groundWetness, puddleCoverage } from './wetness';
import {
  collectMeadowSeedAnchors,
  GroundFootstepSystem,
  sampleGroundDrift,
  wetGroundKind,
  type GroundMapData,
  type GroundPlayerSample,
  type GroundViewRect,
  type MeadowSeedAnchor,
} from './groundFx';

const CREAM_HEX = parseInt(ART_PALETTE.swatch.cream.slice(1), 16);
const STONE_HI_HEX = parseInt(ART_PALETTE.stone.highlight.slice(1), 16);
const hexOf = (s: string) => parseInt(s.slice(1), 16);
const WATER_SHIMMER = hexOf(ART_PALETTE.water.shimmer);
const WATER_SHALLOW = hexOf(ART_PALETTE.water.shallow);
const WATER_MID = hexOf(ART_PALETTE.water.mid);
const WATER_DEEP = hexOf(ART_PALETTE.water.deep);
const WET_GRASS = hexOf(ART_PALETTE.grass.deep);
const WET_DIRT = hexOf(ART_PALETTE.dirt.deep);

export interface GroundFxUpdateContext {
  dayNight: DayNightState;
  isRaining: boolean;
  /** How soaked the ground is, 0..1 (see wetness.ts). Drives the wet look, puddles and dripping trees. */
  soak?: number;
  /** How hard it is raining right now, 0..1. */
  rainIntensity?: number;
  windProfile?: WindProfile;
  isInterior: boolean;
  view: GroundViewRect;
  nowMs: number;
  players: readonly GroundPlayerSample[];
}

export class GroundFxLayer {
  public readonly groundMarksGraphics: Graphics;
  public readonly airborneGraphics: Graphics;
  /** The ground darkening as it gets wet, under everything else in the ground layer. */
  public readonly wetTintGraphics: Graphics;
  /** Puddles and the rings the rain makes on them. */
  public readonly puddleGraphics: Graphics;
  private readonly puddleSites: PuddleSite[];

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
    this.puddleSites = collectPuddleSites(map);

    this.wetTintGraphics = new Graphics();
    this.wetTintGraphics.label = 'wetGroundTint';
    this.puddleGraphics = new Graphics();
    this.puddleGraphics.label = 'puddles';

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
    // wet tint, then puddles, then footprints on top of both
    const marksIdx = groundDecorLayer.children.indexOf(this.groundMarksGraphics);
    groundDecorLayer.addChildAt(this.wetTintGraphics, marksIdx);
    groundDecorLayer.addChildAt(this.puddleGraphics, marksIdx + 1);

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
    this.wetTintGraphics.clear();
    this.puddleGraphics.clear();
    const soak = ctx.isInterior || this.reducedMotion ? 0 : ctx.soak ?? 0;
    const puddles = soak > 0 ? visiblePuddles(this.puddleSites, puddleCoverage(soak), ctx.view) : [];
    this.drawWetGround(soak, ctx);
    this.drawPuddles(puddles, ctx);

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

    // 1b. Splashes round the feet of anyone wading through a puddle
    for (const sp of wadeSplashes(ctx.players, puddles, ctx.nowMs)) {
      if (sp.ring) {
        const rx = Math.round(sp.x), ry = Math.round(sp.y);
        gm.rect(rx - 3, ry, 1, 1).rect(rx + 3, ry, 1, 1).rect(rx - 2, ry - 1, 1, 1).rect(rx + 2, ry - 1, 1, 1)
          .rect(rx - 2, ry + 1, 1, 1).rect(rx + 2, ry + 1, 1, 1).fill({ color: WATER_SHIMMER, alpha: sp.alpha });
      } else {
        air.rect(Math.round(sp.x), Math.round(sp.y - 2 - sp.lift), 1, 1).fill({ color: WATER_SHIMMER, alpha: sp.alpha });
      }
    }

    // 1c. Trees dripping onto the ground below while the leaves are wet
    if (soak > 0) {
      for (const d of sampleCanopyDrips(this.canopies, soak, ctx.view, ctx.nowMs)) {
        const dx = Math.round(d.x), dy = Math.round(d.y);
        if (d.kind === 'drop') {
          air.rect(dx, dy, 1, 2).fill({ color: WATER_SHIMMER, alpha: d.alpha });
        } else if (d.frame === 0) {
          gm.rect(dx - 1, dy, 3, 1).fill({ color: WATER_SHIMMER, alpha: d.alpha });
        } else {
          gm.rect(dx - 2, dy, 1, 1).rect(dx + 2, dy, 1, 1).fill({ color: WATER_SHIMMER, alpha: d.alpha * 0.7 });
        }
      }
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

  /** Darken the grass and paths in view as the ground soaks, the way wet earth looks richer and darker. */
  private drawWetGround(soak: number, ctx: GroundFxUpdateContext): void {
    const g = this.wetTintGraphics;
    const wet = groundWetness(soak);
    if (wet <= 0.01) return;
    const tw = this.map.tileWidth || 32, th = this.map.tileHeight || 32;
    const x0 = Math.max(0, Math.floor(ctx.view.x / tw)), x1 = Math.min(this.map.width - 1, Math.floor((ctx.view.x + ctx.view.w) / tw));
    const y0 = Math.max(0, Math.floor(ctx.view.y / th)), y1 = Math.min(this.map.height - 1, Math.floor((ctx.view.y + ctx.view.h) / th));
    const grass: [number, number][] = [], dirt: [number, number][] = [];
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const kind = wetGroundKind(this.map, tx, ty);
        if (kind === 'grass') grass.push([tx, ty]);
        else if (kind === 'dirt') dirt.push([tx, ty]);
      }
    }
    for (const [tiles, color, alpha] of [[grass, WET_GRASS, 0.2], [dirt, WET_DIRT, 0.3]] as const) {
      if (tiles.length === 0) continue;
      for (const [tx, ty] of tiles) g.rect(tx * tw, ty * th, tw, th);
      g.fill({ color, alpha: alpha * wet });
    }
  }

  /** Puddles as flat pixel shapes: a dark rim, shallow water in the lit top half, a glint, and rain rings. */
  private drawPuddles(puddles: ReturnType<typeof visiblePuddles>, ctx: GroundFxUpdateContext): void {
    const g = this.puddleGraphics;
    for (const p of puddles) {
      const cx = Math.round(p.site.x), cy = Math.round(p.site.y);
      const ry = Math.max(1, Math.round(p.ry));
      for (let dy = -ry; dy <= ry; dy++) {
        const half = p.rx * Math.sqrt(Math.max(0, 1 - (dy / ry) * (dy / ry)));
        const xa = Math.round(cx - half), xb = Math.round(cx + half), y = cy + dy;
        if (dy === -ry || dy === ry || xb - xa < 2) {
          g.rect(xa, y, xb - xa + 1, 1).fill({ color: WATER_DEEP });
          continue;
        }
        g.rect(xa, y, 1, 1).rect(xb, y, 1, 1).fill({ color: WATER_DEEP });
        g.rect(xa + 1, y, xb - xa - 1, 1).fill({ color: dy < -ry * 0.2 ? WATER_SHALLOW : WATER_MID });
      }
      if (p.rx >= 5 && ry >= 2) g.rect(cx - Math.floor(p.rx * 0.5), cy - ry + 1, 3, 1).fill({ color: WATER_SHIMMER });
    }
    for (const r of puddleRipples(puddles, ctx.rainIntensity ?? (ctx.isRaining ? 0.65 : 0), ctx.nowMs)) {
      const x = Math.round(r.x), y = Math.round(r.y), rx = Math.round(r.rx), ry = Math.max(1, Math.round(r.ry));
      g.rect(x - rx, y, 1, 1).rect(x + rx, y, 1, 1).rect(x - Math.floor(rx / 2), y - ry, 1, 1).rect(x + Math.floor(rx / 2), y - ry, 1, 1)
        .rect(x - Math.floor(rx / 2), y + ry, 1, 1).rect(x + Math.floor(rx / 2), y + ry, 1, 1).fill({ color: WATER_SHIMMER, alpha: r.alpha });
    }
  }

  public destroy(): void {
    for (const g of [this.wetTintGraphics, this.puddleGraphics]) {
      if (g.parent) g.parent.removeChild(g);
      g.destroy();
    }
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
