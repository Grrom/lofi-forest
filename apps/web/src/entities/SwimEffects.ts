import { Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { ART_PALETTE } from '@lofi/shared';
import { drawSurfaceRing } from './FishNpc';
import { isSurfaceWater } from '../systems/waterSurface';
import {
  EXIT_LIFE_MS,
  EXIT_MIN_SWIM_MS,
  sampleDrips,
  sampleExitRings,
  RING_LIFE_MS,
  RIPPLE_PERIOD_MS,
  SPLASH_LIFE_MS,
  WATERLINE_Y,
  ringShape,
  sampleSplash,
  sinkAt,
  type SplashSize,
} from '../systems/swimFx';

/** Slower than this (px/s) is floating in place: no new ripples. */
const MOVING_PX_S = 6;
const IDLE_PERIOD_MS = 2400;

/** The part of each frame above a given row, for reflections. Character frames are cached for good, so these are too. */
const crops = new WeakMap<Texture, Map<number, Texture>>();
function topOf(texture: Texture, rows: number): Texture {
  let byRows = crops.get(texture);
  if (!byRows) crops.set(texture, (byRows = new Map()));
  let top = byRows.get(rows);
  if (!top) {
    const f = texture.frame;
    top = new Texture({ source: texture.source, frame: new Rectangle(f.x, f.y, f.width, rows) });
    byRows.set(rows, top);
  }
  return top;
}

/**
 * Everything the water does to one avatar: hides the body below the waterline, and draws its waterline, ripples and
 * entry splash. Ripples and splashes stay where they happened in the world while the swimmer moves on.
 */
export class SwimEffects {
  public submerged = false;
  public readonly back = new Graphics();
  public readonly front = new Graphics();
  private masks: Graphics[] = [];
  private enteredAt = -Infinity;
  private swimmingSince = -Infinity;
  private exit: { x: number; y: number; bornMs: number } | null = null;
  private size: SplashSize = 'small';
  private rings: Array<{ x: number; y: number; bornMs: number }> = [];
  private splashes: Array<{ x: number; y: number; bornMs: number; size: SplashSize }> = [];
  private last: { x: number; y: number; t: number } | null = null;
  private attached = false;
  /** Never drawn itself: it carries the above-water part of the body to the water layer's reflections. */
  private readonly mirror = new Sprite();

  /** The above-water part of `body`, ending at the waterline. */
  public reflectionOf(body: Sprite): Sprite {
    const h = body.texture.frame.height;
    const rows = Math.min(h, Math.max(1, Math.round(body.anchor.y * h + WATERLINE_Y - body.y)));
    this.mirror.texture = topOf(body.texture, rows);
    return this.mirror;
  }

  constructor(
    private readonly owner: Container,
    private readonly layers: readonly Container[],
    private readonly still: boolean
  ) {
    this.back.label = 'waterBack';
    this.front.label = 'waterFront';
  }

  /** `size` null means they were already swimming when first seen: no plunge and no splash. */
  public enter(now: number, size: SplashSize | null): void {
    if (this.submerged) return;
    this.submerged = true;
    this.attach();
    this.size = size ?? 'small';
    this.enteredAt = size ? now : -Infinity;
    this.swimmingSince = this.enteredAt;
    this.exit = null;
    if (size) this.splashes.push({ x: this.owner.x, y: this.owner.y, bornMs: now, size });
    for (const [i, layer] of this.layers.entries()) layer.mask = this.masks[i]!;
  }

  /** `climbingOut` is false when they left some other way (sat down, was moved), which gets no splash. */
  public leave(now: number, climbingOut: boolean): void {
    if (!this.submerged) return;
    this.submerged = false;
    // the last place they were seen swimming: by now they are already on the bank
    const at = this.last ?? this.owner;
    const near = Math.hypot(at.x - this.owner.x, at.y - this.owner.y) < 48;
    if (climbingOut && near && now - this.swimmingSince >= EXIT_MIN_SWIM_MS) {
      this.exit = { x: at.x, y: at.y + WATERLINE_Y, bornMs: now };
    }
    for (const layer of this.layers) layer.mask = null;
    for (const m of this.masks) m.visible = false;
  }

  private attach(): void {
    for (const m of this.masks) m.visible = true;
    if (this.attached) return;
    this.attached = true;
    this.masks = this.layers.map(() => {
      const m = new Graphics();
      m.label = 'waterlineMask';
      m.rect(-96, -160, 192, 160 + WATERLINE_Y).fill(0xffffff);
      this.owner.addChild(m);
      return m;
    });
    this.owner.addChildAt(this.back, 0);
    this.owner.addChildAt(this.front, this.owner.getChildIndex(this.layers[this.layers.length - 1]!) + 1);
  }

  /** Redraws for this moment and returns how many px lower the figure should be drawn. */
  public update(now: number): number {
    if (!this.attached) return 0;
    const { x, y } = this.owner;
    const prev = this.last;
    this.last = { x, y, t: now };

    if (this.submerged && now - this.enteredAt > 300) {
      const speed = prev && now > prev.t ? (Math.hypot(x - prev.x, y - prev.y) * 1000) / (now - prev.t) : 0;
      const newest = this.rings[this.rings.length - 1]?.bornMs ?? -Infinity;
      if (now - newest >= (speed > MOVING_PX_S ? RIPPLE_PERIOD_MS : IDLE_PERIOD_MS)) {
        this.rings.push({ x, y: y + WATERLINE_Y, bornMs: now });
      }
    }
    this.rings = this.rings.filter((r) => now - r.bornMs < RING_LIFE_MS);
    this.splashes = this.splashes.filter((s) => now - s.bornMs < SPLASH_LIFE_MS[s.size]);

    this.back.clear();
    this.front.clear();
    for (const r of this.rings) {
      const shape = ringShape(now - r.bornMs);
      if (shape) drawSurfaceRing(this.back, r.x - x, r.y - y, shape.rx, shape.ry, shape.alpha, x, y);
    }
    for (const s of this.splashes) {
      const ox = Math.round(s.x - x);
      const oy = Math.round(s.y - y) + WATERLINE_Y;
      const { pixels, rings } = sampleSplash(now - s.bornMs, s.size, this.still);
      for (const r of rings) drawSurfaceRing(this.back, ox + r.x, oy + r.y, r.rx, r.ry, r.alpha, x, y);
      for (const p of pixels) {
        if (p.onWater && !isSurfaceWater(x + ox + p.x + 0.5, y + oy + p.y + 0.5)) continue;
        this.front.rect(ox + p.x, oy + p.y, p.w, p.h).fill({ color: p.color, alpha: p.alpha });
      }
    }
    if (this.exit) {
      const age = now - this.exit.bornMs;
      if (age >= EXIT_LIFE_MS) this.exit = null;
      else {
        const ox = Math.round(this.exit.x - x), oy = Math.round(this.exit.y - y);
        for (const r of sampleExitRings(age)) drawSurfaceRing(this.back, ox + r.x, oy + r.y, r.rx, r.ry, r.alpha, x, y);
        // the drips come off the body, so they go where it goes
        for (const p of sampleDrips(age, this.still)) this.front.rect(p.x, p.y, p.w, p.h).fill({ color: p.color, alpha: p.alpha });
      }
    }

    if (!this.submerged) return 0;
    const bob = this.still ? 0 : Math.floor(now / 900) % 2;
    this.front.rect(-10, WATERLINE_Y, 20, 1).fill({ color: ART_PALETTE.water.shimmer, alpha: 0.55 });
    this.front.rect(-7, WATERLINE_Y + 2, 14, 1).fill({ color: ART_PALETTE.water.shimmer, alpha: 0.25 });
    return (this.still ? sinkAt(Infinity, this.size) : sinkAt(now - this.enteredAt, this.size)) + bob;
  }
}
