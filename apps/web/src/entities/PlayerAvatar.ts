import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { ART_PALETTE, type EmoteId, type Facing, type Outfit, type PlayerAction } from '@lofi/shared';
import { assetLoader } from '../engine/assets/AssetLoader';
import { StorageManager } from '../systems/StorageManager';
import { animFrameAt, art, type IconAnim } from '../engine/art/artTextures';
import { drawContactShadow } from '../engine/shadow';
import type { ShadowStyle } from '../engine/ambientFx';
import { ProceduralAnimator, type AnimationSample } from './ProceduralAnimator';
import {
  FEET_X,
  FEET_Y,
  FRAME_H,
  FRAME_W,
  getCharacterFrame,
  characterFrameKey,
  holdCharacterFrame,
  releaseCharacterFrame,
} from '../engine/character/characterTextures';
import { CLIPS, RUNJUMP_STEPS, RUNJUMP_VARIANTS, frameAt, mirrorOf, viewOf } from '../engine/character/poses';
import {
  destroyEmoteBubble,
  showEmote,
  type EmoteBubble,
} from './EmoteBubble';
import { BodySpring } from './BodySpring';
import { SwimEffects } from './SwimEffects';
import { WATERLINE_Y } from '../systems/swimFx';
import type { WaterReflector } from '../engine/waterFx';
import { prefersReducedMotion } from '../systems/motion';

export { showEmote, type EmoteBubble } from './EmoteBubble';
import { destroyChatBubble, showChat, type ChatBubble } from './ChatBubble';

export interface PlayerAvatarOptions {
  outfit?: Outfit;
  facing?: Facing;
  action?: PlayerAction;
  name?: string | null;
  showNames?: boolean;
  status?: 'none' | 'focus' | 'break';
}

interface Particle {
  sprite: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  life: number;
  maxLife: number;
}

export function resolveBaseTextureKey(baseId?: string): string {
  return !baseId || baseId === 'default' ? 'char_base' : baseId;
}

/** The default body is drawn from the skeleton rig; other bases are plain sprites. */
export function isRiggedBase(baseId?: string): boolean {
  return resolveBaseTextureKey(baseId) === 'char_base';
}

// Where things sit relative to the feet on the rigged body (it's taller than the old 16 px sprite)
const RIG_NAMEPLATE_Y = -52;
const RIG_STATUS_Y = -76;
// Emote bubbles sit relative to `headAnchor`: the top of the rigged head, nudged this far so the bubble clears the
// nameplate, and up again by HAT_CLEARANCE when there's a hat
const BUBBLE_ANCHOR_DROP = -8;
const HAT_CLEARANCE = 8;

const isStride = (a: PlayerAction) => a === 'walk' || a === 'run' || a === 'swim';

/** Both jumps lift the whole figure off its shadow. */
const isJump = (a: PlayerAction) => a === 'jump' || a === 'runjump';

/**
 * PlayerAvatar renders a layered, procedurally animated character avatar.
 *
 * The default body is a rigged character (engine/character): every action and facing is a loop of frames
 * rendered from a skeleton, with the outfit colour baked into the shirt, so the clothing layer stays hidden
 * and the hat follows the head. Custom bases fall back to a single sprite with squash-and-stretch.
 *
 * Layers (in container order):
 * 1. ellipse drop shadow (Graphics)
 * 2. base sprite (`char_base`, mirrored by facing)
 * 3. hat layer at head anchor (Sprite)
 * 4. clothing layer with `outfit.colorHex` tint (Sprite)
 * + nameplate text (pixel font, toggled by showNames)
 * + floating status icon (book for focus, coffee for break)
 * + particles (drifting Zzz during sleep, sparkle/heart burst on celebrate)
 */
export class PlayerAvatar extends Container {
  public outfit: Outfit;
  public facing: Facing;
  public action: PlayerAction;
  public playerName: string | null = null;
  public showNames: boolean;
  public status: 'none' | 'focus' | 'break';
  public worldUiLayer?: Container;

  public headAnchor = { x: 0, y: 0 };

  // Layers
  public readonly shadow: Graphics;
  public readonly baseSprite: Sprite;
  public readonly hatLayer: Sprite;
  public readonly hatSprite: Sprite;
  public readonly clothingLayer: Sprite;
  public readonly clothingSprite: Sprite;
  public readonly nameplate: Text;
  public readonly statusContainer: Container;
  public readonly statusSprite: Sprite;
  public readonly particlesContainer: Container;

  private previousAction: PlayerAction = 'idle';
  private body = new BodySpring();
  private bodyShape = { scaleX: 1, scaleY: 1, rotation: 0 };
  private still = prefersReducedMotion();
  private actionStartTime = Date.now();
  private pace = 1;
  private runJumpVariant = -1;
  /** The status icon's animation, when the generated art draws it. */
  private statusAnim: IconAnim | null = null;
  private rigFrameKey = '';
  private celebrateStartTime = 0;
  private lastZzzSpawnTime = 0;
  private particles: Particle[] = [];
  private unsubStorage?: () => void;
  private swimFx!: SwimEffects;
  /** Px the figure is lowered by while it's in the water. */
  private sink = 0;

  constructor(options?: PlayerAvatarOptions) {
    super();
    this.label = 'playerAvatar';

    this.outfit = options?.outfit
      ? { ...options.outfit }
      : { ...StorageManager.get().profile.outfit };
    this.facing = options?.facing ?? 'down';
    this.action = options?.action ?? 'idle';
    if (this.action === 'celebrate') {
      this.celebrateStartTime = this.actionStartTime;
    }
    this.playerName = options?.name !== undefined ? options.name : StorageManager.get().profile.name;
    this.showNames = options?.showNames !== undefined ? options.showNames : StorageManager.get().showNames;
    this.status = options?.status ?? 'none';

    // 1. Ellipse drop shadow
    this.shadow = new Graphics();
    this.shadow.label = 'shadow';
    drawContactShadow(this.shadow, 0, 0, 12, 4);
    this.addChild(this.shadow);

    // 2. Base sprite (char_base, mirrored by facing)
    const baseTexture = assetLoader.getTextureSync(resolveBaseTextureKey(this.outfit.baseId));
    this.baseSprite = new Sprite(baseTexture);
    this.baseSprite.label = 'baseSprite';
    this.baseSprite.anchor.set(0.5, 1.0);
    this.applyBaseMode();
    this.addChild(this.baseSprite);

    // 3. Hat layer at head anchor
    const hatTexture = assetLoader.getHatTextureSync(this.outfit.hatId || 'none');
    this.hatLayer = new Sprite(hatTexture);
    this.hatLayer.label = 'hatLayer';
    this.hatLayer.anchor.set(0.5, 1.0);
    this.hatLayer.position.set(this.headAnchor.x, this.headAnchor.y);
    // the rigged body wears its hat as part of the drawing; other bodies get the overlay sprite
    this.hatLayer.visible = !this.isRigged && this.outfit.hatId !== 'none';
    this.hatSprite = this.hatLayer;
    this.addChild(this.hatLayer);

    // 4. Clothing layer (tinted with outfit.colorHex)
    const clothingTexture = assetLoader.getTextureSync('char_clothing');
    this.clothingLayer = new Sprite(clothingTexture);
    this.clothingLayer.label = 'clothingLayer';
    this.clothingLayer.anchor.set(0.5, 1.0);
    if (this.outfit.colorHex) {
      this.clothingLayer.tint = this.outfit.colorHex;
    }
    this.clothingSprite = this.clothingLayer;
    this.clothingLayer.visible = !this.isRigged;
    this.addChild(this.clothingLayer);

    // Nameplate Text
    this.nameplate = new Text({
      text: this.playerName ?? '',
      style: {
        fontFamily: 'monospace',
        fontSize: 10,
        fill: ART_PALETTE.swatch.cream,
        stroke: { color: ART_PALETTE.outline.character, width: 2 },
        align: 'center',
      },
    });
    this.nameplate.label = 'nameplate';
    this.nameplate.anchor.set(0.5, 1.0);
    this.nameplate.position.set(0, -18);
    this.nameplate.visible = Boolean(this.playerName && this.showNames);
    this.addChild(this.nameplate);

    // Status icon container & sprite
    this.statusContainer = new Container();
    this.statusContainer.label = 'statusContainer';
    this.statusContainer.position.set(0, -30);
    this.statusContainer.visible = this.status !== 'none';

    this.statusSprite = new Sprite(
      this.status === 'focus'
        ? assetLoader.getTextureSync('book')
        : this.status === 'break'
          ? assetLoader.getTextureSync('coffee')
          : assetLoader.getTextureSync('book')
    );
    this.statusSprite.label = 'statusSprite';
    this.statusAnim = this.status === 'none' ? null : assetLoader.getStatusAnimationSync(this.status === 'break' ? 'coffee' : 'book');
    this.statusSprite.anchor.set(0.5, 0.5);
    this.statusSprite.visible = this.status !== 'none';
    this.statusContainer.addChild(this.statusSprite);
    this.addChild(this.statusContainer);

    // Particles container
    this.particlesContainer = new Container();
    this.particlesContainer.label = 'particlesContainer';
    this.addChild(this.particlesContainer);

    // Subscribe to StorageManager to automatically sync showNames pref
    this.unsubStorage = StorageManager.subscribe((prefs) => {
      if (this.showNames !== prefs.showNames) {
        this.setShowNames(prefs.showNames);
      }
    });

    this.swimFx = new SwimEffects(this, [this.baseSprite, this.hatLayer, this.clothingLayer], this.still);
    // someone first seen mid-swim is already in the water: no splash for them
    if (this.action === 'swim') this.swimFx.enter(Date.now(), null);

    this.setFacing(this.facing);
    this.setAction(this.action);
  }

  /** True while the body is under the waterline (swimming, or celebrating where they float). */
  public get submerged(): boolean {
    return this.swimFx.submerged;
  }

  public setOutfit(outfit: Outfit): void {
    this.outfit = { ...outfit };

    // Update hat layer (a rigged body draws its own hat, so the overlay stays hidden)
    if (outfit.hatId && outfit.hatId !== 'none') {
      this.hatLayer.texture = assetLoader.getHatTextureSync(outfit.hatId);
      this.hatLayer.visible = !this.isRigged;
    } else {
      this.hatLayer.texture = assetLoader.getHatTextureSync('none');
      this.hatLayer.visible = false;
    }

    // Update clothing layer tint
    if (outfit.colorHex) {
      this.clothingLayer.tint = outfit.colorHex;
    }

    // Update base sprite
    const baseKey = resolveBaseTextureKey(outfit.baseId);
    this.baseSprite.texture = assetLoader.getTextureSync(baseKey);
    this.applyBaseMode();
  }

  /** What the water should mirror for this character: the whole body from the feet, or a swimmer from the waterline up. */
  public waterReflector(): WaterReflector<Sprite> {
    const body = this.baseSprite;
    const common = { footX: this.x, anchorX: body.anchor.x, flipX: body.scale.x < 0 ? -1 : 1, kind: 'character' as const };
    if (!this.submerged) {
      return { ...common, source: body, footY: this.y, anchorY: body.anchor.y, liftPx: Math.max(0, -body.y) };
    }
    // reflections are drawn from 2 px below their foot point; this puts the flip right under the waterline
    return { ...common, source: this.swimFx.reflectionOf(body), footY: this.y + WATERLINE_Y - 1, anchorY: 1 };
  }

  public get isRigged(): boolean {
    return isRiggedBase(this.outfit.baseId);
  }

  /** Rigged bodies anchor at the feet inside a taller frame and carry the outfit colour themselves. */
  private applyBaseMode(): void {
    this.rigFrameKey = '';
    if (this.isRigged) {
      this.baseSprite.anchor.set(FEET_X / FRAME_W, FEET_Y / FRAME_H);
      this.clothingLayer && (this.clothingLayer.visible = false);
      this.hatLayer && (this.hatLayer.visible = false);
      this.updateRigFrame(Date.now());
    } else {
      this.holdFrame(null);
      this.baseSprite.anchor.set(0.5, 1.0);
      this.clothingLayer && (this.clothingLayer.visible = true);
      this.hatLayer && (this.hatLayer.visible = this.outfit.hatId !== 'none');
    }
  }

  private updateRigFrame(now: number): void {
    const view = viewOf(this.facing);
    const start = this.action === 'celebrate' ? this.celebrateStartTime : this.actionStartTime;
    const elapsed = Math.max(0, now - start);
    const i =
      this.action === 'runjump'
        ? Math.max(0, this.runJumpVariant) * RUNJUMP_STEPS +
          Math.min(RUNJUMP_STEPS - 1, Math.floor(elapsed / CLIPS.runjump.frameMs))
        : frameAt(this.action, elapsed * (isStride(this.action) ? this.pace : 1));
    const key = characterFrameKey(this.outfit, this.action, view, i);
    if (key === this.rigFrameKey) return;
    this.rigFrameKey = key;
    this.holdFrame(key);
    const frame = getCharacterFrame(this.outfit, this.action, view, i);
    this.baseSprite.texture = frame.texture;
    this.rigCrown = frame.crown;
  }

  private rigCrown = { x: 0, y: -44 };
  private heldFrameKey: string | null = null;

  private holdFrame(key: string | null): void {
    if (key === this.heldFrameKey) return;
    if (this.heldFrameKey !== null) releaseCharacterFrame(this.heldFrameKey);
    if (key !== null) holdCharacterFrame(key);
    this.heldFrameKey = key;
  }

  /** Particles (Zzz, celebrate burst) start around the head. */
  private get particleOriginY(): number {
    return this.isRigged ? this.rigCrown.y + 2 : -14;
  }

  /**
   * Slow the walk and run cycles to match slower going (1 is normal). The cycle carries on from the same pose.
   */
  public setPace(pace: number, now: number = Date.now()): void {
    if (pace === this.pace) return;
    if (isStride(this.action)) this.actionStartTime = now - ((now - this.actionStartTime) * this.pace) / pace;
    this.pace = pace;
  }

  public setAction(action: PlayerAction): void {
    if (this.action === action) return;
    if (action === 'runjump') {
      this.runJumpVariant = (this.runJumpVariant + 1) % RUNJUMP_VARIANTS;
    }
    const now = Date.now();
    if (action === 'swim') this.swimFx.enter(now, isJump(this.action) ? 'big' : 'small');
    else if (action !== 'celebrate') this.swimFx.leave(now, action === 'walk' || action === 'run' || action === 'idle');
    if (action === 'celebrate') {
      this.previousAction = this.action;
      this.celebrateStartTime = now;
    }
    this.action = action;
    this.actionStartTime = now;

    if (action === 'celebrate') {
      this.spawnCelebrateBurst();
    }
    if (action !== 'sleep') {
      this.clearZzzParticles();
    }
  }

  /**
   * Begin the current action's loop again from its first frame. A jump that follows straight on from another keeps the
   * same action, so setAction() alone would leave its arc measured from the first jump's start.
   */
  public restartAction(): void {
    if (this.action === 'runjump') {
      this.runJumpVariant = (this.runJumpVariant + 1) % RUNJUMP_VARIANTS;
    }
    this.actionStartTime = Date.now();
    this.rigFrameKey = '';
  }

  public setFacing(facing: Facing): void {
    this.facing = facing;
    const facingSign = mirrorOf(facing) ? -1 : 1;
    this.baseSprite.scale.x = facingSign * Math.abs(this.baseSprite.scale.x || 1);
    this.clothingLayer.scale.x = facingSign * Math.abs(this.clothingLayer.scale.x || 1);
    this.hatLayer.scale.x = facingSign * Math.abs(this.hatLayer.scale.x || 1);
  }

  public setName(name: string | null): void {
    this.playerName = name;
    this.nameplate.text = name ?? '';
    this.nameplate.visible = Boolean(name && this.showNames);
  }

  public getName(): string | null {
    return this.playerName;
  }

  public setShadowStyle(style: ShadowStyle): void {
    this.shadow.position.set(style.offsetX, style.offsetY);
    this.shadow.alpha = style.alpha;
  }

  /** Applies subtle warm/cool environmental light tinting to the character body & hat. */
  public setLightTint(tint: number): void {
    this.baseSprite.tint = tint;
    this.hatLayer.tint = tint;
  }

  public setShowNames(show: boolean): void {
    this.showNames = show;
    this.nameplate.visible = Boolean(this.playerName && this.showNames);
  }

  public setStatus(status: 'none' | 'focus' | 'break'): void {
    this.status = status;
    this.statusAnim = status === 'none' ? null : assetLoader.getStatusAnimationSync(status === 'break' ? 'coffee' : 'book');
    if (status === 'none') {
      this.statusContainer.visible = false;
      this.statusSprite.visible = false;
    } else if (status === 'focus') {
      this.statusSprite.texture = assetLoader.getTextureSync('book');
      this.statusContainer.visible = true;
      this.statusSprite.visible = true;
    } else if (status === 'break') {
      this.statusSprite.texture = assetLoader.getTextureSync('coffee');
      this.statusContainer.visible = true;
      this.statusSprite.visible = true;
    }
  }

  public celebrate(): void {
    if (this.action !== 'celebrate') {
      this.setAction('celebrate');
      return;
    }
    const now = Date.now();
    this.celebrateStartTime = now;
    this.actionStartTime = now;
    this.rigFrameKey = '';
    this.spawnCelebrateBurst();
  }

  private spawnCelebrateBurst(): void {
    for (let i = 0; i < 6; i++) {
      const isSparkle = i % 2 === 0;
      const tex = isSparkle
        ? assetLoader.getEmoteTextureSync('sparkle')
        : assetLoader.getEmoteTextureSync('heart');
      const sprite = new Sprite(tex);
      sprite.anchor.set(0.5, 0.5);
      sprite.blendMode = 'add';
      // drawn at native size: scaled pixels would not match the rest of the world
      const x = Math.round((Math.random() - 0.5) * 16);
      sprite.position.set(x, this.particleOriginY);
      this.particlesContainer.addChild(sprite);
      this.particles.push({
        sprite,
        x,
        y: this.particleOriginY,
        vx: (Math.random() - 0.5) * 80,
        vy: -50 - Math.random() * 60,
        alpha: 1,
        life: 0,
        maxLife: 1.2 + Math.random() * 0.6,
      });
    }
  }

  /** Remove sparks, hearts and Zzz still in the air. */
  public clearParticles(): void {
    for (const p of this.particles) p.sprite.destroy();
    this.particles.length = 0;
  }

  private clearZzzParticles(): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      if (this.particles[i].sprite.label === 'zzzParticle') {
        this.particles[i].sprite.destroy();
        this.particles.splice(i, 1);
      }
    }
  }

  public update(dt: number, now: number = Date.now()): void {
    // 1. Celebrate timer check: revert to previousAction after 3000 ms
    if (this.action === 'celebrate') {
      const elapsed = now - this.celebrateStartTime;
      if (elapsed >= 3000) {
        this.setAction(this.previousAction || 'idle');
      }
    }

    // The status icon moves on wall-clock time (a page turns, steam curls)
    if (this.statusAnim && this.status !== 'none') {
      this.statusSprite.texture = animFrameAt(this.statusAnim, now);
    }

    // 2. Procedural animation sampling (sampled before shadow so celebrate & jump lift shrink the ground shadow)
    const tMs =
      this.action === 'celebrate' ? now - this.celebrateStartTime : isJump(this.action) ? now - this.actionStartTime : now;
    const anim: AnimationSample = ProceduralAnimator.sample(this.action, tMs);

    // The shadow stays on the ground and shrinks as the figure rises
    const lift = isJump(this.action) || this.action === 'celebrate' ? Math.max(0, -anim.offsetY) : 0;
    this.shadow.scale.set(1 - Math.min(0.4, lift / 60));
    this.shadow.visible = !this.swimFx.submerged;
    this.sink = this.swimFx.update(now);

    if (!this.still) this.bodyShape = this.body.update(dt, this.x, this.y, this.action);

    const facingSign = mirrorOf(this.facing) ? -1 : 1;
    const sx = facingSign * anim.scaleX * this.bodyShape.scaleX;
    const sy = anim.scaleY * this.bodyShape.scaleY;
    const oy = anim.offsetY + this.sink;
    const rot = anim.rotation + this.bodyShape.rotation;

    if (this.isRigged) {
      this.updateRiggedLayers(now, facingSign, anim);
      this.updateParticles(dt, now);
      return;
    }

    // Apply procedural transforms to visible layers
    this.baseSprite.position.set(0, oy);
    this.baseSprite.scale.set(sx, sy);
    this.baseSprite.rotation = rot;

    this.clothingLayer.position.set(0, oy);
    this.clothingLayer.scale.set(sx, sy);
    this.clothingLayer.rotation = rot;

    this.hatLayer.position.set(this.headAnchor.x, this.headAnchor.y + oy);
    this.hatLayer.scale.set(sx, sy);
    this.hatLayer.rotation = rot;

    // Nameplate offset with animation
    this.nameplate.position.set(0, -18 + oy);

    // Floating status icon bobbing
    if (this.status !== 'none') {
      const bob = Math.sin((now / 500) * Math.PI) * 2;
      this.statusContainer.position.set(0, -30 + oy + bob);
    }

    this.updateParticles(dt, now);
  }

  /** Rigged body: the frame does the animating; only celebrate's and jump's lift moves the whole figure. */
  private updateRiggedLayers(now: number, facingSign: number, anim: AnimationSample): void {
    this.updateRigFrame(now);
    const oy = (this.action === 'celebrate' || isJump(this.action) ? anim.offsetY : 0) + this.sink;

    this.baseSprite.position.set(0, oy);
    // anchored at the feet, so it squashes into the ground and leans from it
    const celScaleX = !this.still && this.action === 'celebrate' ? 1 + (anim.scaleX - 1) * 0.45 : 1;
    const celScaleY = !this.still && this.action === 'celebrate' ? 1 + (anim.scaleY - 1) * 0.45 : 1;
    this.baseSprite.scale.set(
      facingSign * this.bodyShape.scaleX * celScaleX,
      this.bodyShape.scaleY * celScaleY
    );
    this.baseSprite.rotation = this.bodyShape.rotation;

    this.headAnchor.x = this.rigCrown.x * facingSign;
    this.headAnchor.y = this.rigCrown.y + this.sink + BUBBLE_ANCHOR_DROP - (this.outfit.hatId && this.outfit.hatId !== 'none' ? HAT_CLEARANCE : 0);

    this.nameplate.position.set(0, RIG_NAMEPLATE_Y + oy);

    if (this.status !== 'none') {
      const bob = Math.sin((now / 500) * Math.PI) * 2;
      this.statusContainer.position.set(0, RIG_STATUS_Y + oy + bob);
    }
  }

  private updateParticles(dt: number, now: number): void {
    // Sleep Zzz particles emission
    if (this.action === 'sleep') {
      if (now - this.lastZzzSpawnTime >= 900) {
        this.lastZzzSpawnTime = now;
        const tex = art.zzzGlyph();
        const sprite = new Sprite(tex);
        sprite.label = 'zzzParticle';
        sprite.anchor.set(0.5, 0.5);
        sprite.position.set(2, this.particleOriginY);
        this.particlesContainer.addChild(sprite);
        this.particles.push({
          sprite,
          x: 2,
          y: this.particleOriginY,
          vx: 10 + (Math.random() - 0.5) * 8,
          vy: -24,
          alpha: 0.9,
          life: 0,
          maxLife: 1.8,
        });
      }
    }

    // Update active particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.sprite.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.sprite.position.set(p.x, p.y);
      p.sprite.alpha = Math.max(0, p.alpha * (1 - p.life / p.maxLife));
    }
  }

  public showEmote(emoteId: EmoteId, clock?: () => number): EmoteBubble {
    return showEmote(this, emoteId, this.worldUiLayer, clock);
  }

  public showChat(message: string, clock?: () => number): ChatBubble {
    return showChat(this, message, this.worldUiLayer, clock);
  }

  public override destroy(options?: Parameters<Container['destroy']>[0]): void {
    destroyEmoteBubble(this);
    destroyChatBubble(this);
    this.holdFrame(null);
    if (this.unsubStorage) {
      this.unsubStorage();
      this.unsubStorage = undefined;
    }
    super.destroy(options ?? { children: true });
  }
}
