import { Container, Graphics, Sprite, Text } from 'pixi.js';
import {
  ART_PALETTE,
  CHAR_HEIGHT_PX,
  type EmoteId,
  type Facing,
  type Outfit,
  type PlayerAction,
} from '@lofi/shared';
import { assetLoader } from '../engine/assets/AssetLoader';
import { ANIMATIONS, poseFrame } from '../engine/assets/pixel/poses';
import { drawContactShadow } from '../engine/shadow';
import { StorageManager } from '../systems/StorageManager';
import { ProceduralAnimator, type AnimationSample } from './ProceduralAnimator';
import {
  destroyEmoteBubble,
  showEmote,
  type EmoteBubble,
} from './EmoteBubble';

export { showEmote, type EmoteBubble } from './EmoteBubble';

const HEAD_Y = -(CHAR_HEIGHT_PX - 16);
const NAMEPLATE_Y = -(CHAR_HEIGHT_PX - 2);
const STATUS_Y = -(CHAR_HEIGHT_PX + 18);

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

/**
 * PlayerAvatar renders a layered, procedurally animated character avatar.
 *
 * Layers (in container order):
 * 1. ellipse drop shadow (Graphics)
 * 2. base sprite (`char_base`, one 32×48 frame per facing and pose)
 * 3. hat layer at head anchor (Sprite)
 * 4. clothing layer in the `outfit.colorHex` palette swatch (Sprite)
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
  private frame = 0;
  private celebrateStartTime = 0;
  private lastZzzSpawnTime = 0;
  private particles: Particle[] = [];
  private unsubStorage?: () => void;

  constructor(options?: PlayerAvatarOptions) {
    super();
    this.label = 'playerAvatar';

    this.outfit = options?.outfit
      ? { ...options.outfit }
      : { ...StorageManager.get().profile.outfit };
    this.facing = options?.facing ?? 'down';
    this.action = options?.action ?? 'idle';
    this.playerName = options?.name !== undefined ? options.name : StorageManager.get().profile.name;
    this.showNames = options?.showNames !== undefined ? options.showNames : StorageManager.get().showNames;
    this.status = options?.status ?? 'none';

    // 1. Ellipse drop shadow
    this.shadow = new Graphics();
    this.shadow.label = 'shadow';
    drawContactShadow(this.shadow, 0, 0, 11, 4);
    this.addChild(this.shadow);

    // 2. Base sprite
    const baseTexture = assetLoader.getCharacterTextureSync(
      resolveBaseTextureKey(this.outfit.baseId)
    );
    this.baseSprite = new Sprite(baseTexture);
    this.baseSprite.label = 'baseSprite';
    this.baseSprite.anchor.set(0.5, 1.0);
    this.addChild(this.baseSprite);

    // 3. Hat layer at head anchor
    const hatTexture = assetLoader.getHatTextureSync(this.outfit.hatId || 'none');
    this.hatLayer = new Sprite(hatTexture);
    this.hatLayer.label = 'hatLayer';
    this.hatLayer.anchor.set(0.5, 1.0);
    this.hatLayer.position.set(this.headAnchor.x, this.headAnchor.y);
    this.hatLayer.visible = this.outfit.hatId !== 'none';
    this.hatSprite = this.hatLayer;
    this.addChild(this.hatLayer);

    // 4. Clothing layer (tinted with outfit.colorHex)
    const clothingTexture = assetLoader.getClothingTextureSync(this.outfit.colorHex);
    this.clothingLayer = new Sprite(clothingTexture);
    this.clothingLayer.label = 'clothingLayer';
    this.clothingLayer.anchor.set(0.5, 1.0);
    this.clothingSprite = this.clothingLayer;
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
    this.nameplate.position.set(0, NAMEPLATE_Y);
    this.nameplate.visible = Boolean(this.playerName && this.showNames);
    this.addChild(this.nameplate);

    // Status icon container & sprite
    this.statusContainer = new Container();
    this.statusContainer.label = 'statusContainer';
    this.statusContainer.position.set(0, STATUS_Y);
    this.statusContainer.visible = this.status !== 'none';

    this.statusSprite = new Sprite(
      this.status === 'focus'
        ? assetLoader.getTextureSync('book')
        : this.status === 'break'
          ? assetLoader.getTextureSync('coffee')
          : assetLoader.getTextureSync('book')
    );
    this.statusSprite.label = 'statusSprite';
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

    this.setFacing(this.facing);
    this.setAction(this.action);
  }

  public setOutfit(outfit: Outfit): void {
    this.outfit = { ...outfit };
    this.hatLayer.visible = Boolean(outfit.hatId && outfit.hatId !== 'none');
    this.refreshTextures();
  }

  private refreshTextures(): void {
    const { baseId, hatId, colorHex } = this.outfit;
    this.baseSprite.texture = assetLoader.getCharacterTextureSync(
      resolveBaseTextureKey(baseId),
      this.facing,
      this.action,
      this.frame
    );
    this.clothingLayer.texture = assetLoader.getClothingTextureSync(
      colorHex,
      this.facing,
      this.action,
      this.frame
    );
    this.hatLayer.texture = assetLoader.getHatTextureSync(hatId || 'none', this.facing);
  }

  public setAction(action: PlayerAction): void {
    if (this.action === action) return;
    this.action = action;
    this.frame = 0;
    this.refreshTextures();

    if (action !== 'sleep') {
      this.clearZzzParticles();
    }
  }

  public setFacing(facing: Facing): void {
    // Each facing has its own art so the key light stays top left (no mirroring)
    if (this.facing === facing) return;
    this.facing = facing;
    this.refreshTextures();
  }

  public setName(name: string | null): void {
    this.playerName = name;
    this.nameplate.text = name ?? '';
    this.nameplate.visible = Boolean(name && this.showNames);
  }

  public getName(): string | null {
    return this.playerName;
  }

  public setShowNames(show: boolean): void {
    this.showNames = show;
    this.nameplate.visible = Boolean(this.playerName && this.showNames);
  }

  public setStatus(status: 'none' | 'focus' | 'break'): void {
    this.status = status;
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
      this.previousAction = this.action;
    }
    this.setAction('celebrate');
    this.celebrateStartTime = Date.now();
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
      const x = Math.round((Math.random() - 0.5) * 16);
      sprite.position.set(x, HEAD_Y);
      this.particlesContainer.addChild(sprite);
      this.particles.push({
        sprite,
        x,
        y: HEAD_Y,
        vx: (Math.random() - 0.5) * 80,
        vy: -50 - Math.random() * 60,
        alpha: 1,
        life: 0,
        maxLife: 1.2 + Math.random() * 0.6,
      });
    }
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

    // 2. Procedural animation sampling
    const tMs = this.action === 'celebrate' ? now - this.celebrateStartTime : now;
    const anim: AnimationSample = ProceduralAnimator.sample(this.action, tMs);

    const frame = poseFrame(this.action, tMs);
    if (frame !== this.frame) {
      this.frame = frame;
      this.refreshTextures();
    }
    const pose = ANIMATIONS[this.action].frames[frame];

    const sx = anim.scaleX;
    const sy = anim.scaleY;
    const oy = Math.round(anim.offsetY);
    const rot = anim.rotation;

    // Apply procedural transforms to visible layers
    this.baseSprite.position.set(0, oy);
    this.baseSprite.scale.set(sx, sy);
    this.baseSprite.rotation = rot;

    this.clothingLayer.position.set(0, oy);
    this.clothingLayer.scale.set(sx, sy);
    this.clothingLayer.rotation = rot;

    this.hatLayer.position.set(
      this.headAnchor.x + pose.dx,
      this.headAnchor.y + pose.dy + oy
    );
    this.hatLayer.scale.set(sx, sy);
    this.hatLayer.rotation = rot;

    // Nameplate offset with animation
    this.nameplate.position.set(0, NAMEPLATE_Y + oy);

    // Floating status icon bobbing
    if (this.status !== 'none') {
      const bob = Math.round(Math.sin((now / 500) * Math.PI) * 2);
      this.statusContainer.position.set(0, STATUS_Y + oy + bob);
    }

    // Sleep Zzz particles emission
    if (this.action === 'sleep') {
      if (now - this.lastZzzSpawnTime >= 900) {
        this.lastZzzSpawnTime = now;
        const tex = assetLoader.getZzzTextureSync();
        const sprite = new Sprite(tex);
        sprite.label = 'zzzParticle';
        sprite.anchor.set(0.5, 0.5);
        sprite.position.set(6, HEAD_Y);
        this.particlesContainer.addChild(sprite);
        this.particles.push({
          sprite,
          x: 6,
          y: HEAD_Y,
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
      p.sprite.position.set(Math.round(p.x), Math.round(p.y));
      p.sprite.alpha = Math.max(0, p.alpha * (1 - p.life / p.maxLife));
    }
  }

  public showEmote(emoteId: EmoteId, clock?: () => number): EmoteBubble {
    return showEmote(this, emoteId, this.worldUiLayer, clock);
  }

  public override destroy(options?: Parameters<Container['destroy']>[0]): void {
    destroyEmoteBubble(this);
    if (this.unsubStorage) {
      this.unsubStorage();
      this.unsubStorage = undefined;
    }
    super.destroy(options ?? { children: true });
  }
}
