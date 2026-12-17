import { Container, Graphics, Rectangle, Sprite, Text } from 'pixi.js';
import type {
  BiomeId,
  EmoteId,
  Facing,
  Outfit,
  PlayerAction,
  PomoBadge,
} from '@lofi/shared';
import { ART_PALETTE } from '@lofi/shared';
import { CHAT_COOLDOWN_MS, sanitizeChat } from '@lofi/shared';
import { PLAYER_JUMP_MS, PLAYER_RUN_SPEED_PX_S, PLAYER_SPEED_PX_S, TILE_SIZE } from '@lofi/shared';
import type { WorldLayers } from '../engine/layers';
import type { Camera } from '../engine/camera';
import type {
  ParsedDoor,
  ParsedSeat,
  ParsedTiledMap,
} from '../engine/tiled';
import { assetLoader } from '../engine/assets/AssetLoader';
import { gameEvents } from '../engine/events';
import {
  type CollisionMap,
  isTileSolid,
  moveWithCollision,
  PLAYER_COLLISION_RADIUS,
  steerAround,
  checkCollision,
  paceAt,
  swimsAt,
  STEER_LOOK_PX,
} from '../systems/collision';
import { audioEngine } from '../audio/AudioEngine';
import { findPath } from '../systems/pathfinding';
import { FastTravelSystem, defaultFastTravelSystem } from '../systems/FastTravelSystem';
import { spawnParticleBurst } from '../engine/particles';
import { approach } from '../systems/motion';
import { EXIT_MIN_SWIM_MS } from '../systems/swimFx';
import { PlayerAvatar } from './PlayerAvatar';
import { AfkDetector } from '../systems/AfkDetector';
import { StorageManager } from '../systems/StorageManager';
import { showEmote, type EmoteBubble } from './EmoteBubble';
import { showChat } from './ChatBubble';
import { setDraft } from './DraftBubble';
import { pomodoroController } from '../systems/PomodoroController';
import { facingFromVector } from '../systems/facing';
import { mirrorOf } from '../engine/character/poses';
import {
  getActionFromKey,
  getEmoteFromKey,
  type ExpressiveActionId,
} from '../systems/actionsRegistry';

export { showEmote, type EmoteBubble } from './EmoteBubble';
export { getActionFromKey, getEmoteFromKey, type ExpressiveActionId };

const JUMP_BUFFER_MS = 150;
export const ACCEL_RATE = 18;
export const DECEL_RATE = 22;
/** Slower than this is standing still. */
const STOP_PX_S = 8;
export const SEAT_RANGE_PX = TILE_SIZE * 1.25;
/** A seated player's feet sit just inside the seat tile, in front of it for Y-sorting. */
export const SEAT_FOOT_OFFSET_PX = TILE_SIZE - 6;

export interface LocalPlayerOptions {
  initialX?: number;
  initialY?: number;
  initialBiome?: BiomeId;
  skipPixi?: boolean;
  fastTravelSystem?: FastTravelSystem;
}

export function isInputFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    (active as HTMLElement).isContentEditable
  );
}

export interface TeleportTransition {
  phase: 'fade_out' | 'fade_in';
  startTime: number;
  durationMs: number;
  destX: number;
  destY: number;
  fadeStartTime: number;
  midpointTimeoutId?: any;
  finishTimeoutId?: any;
  onComplete?: () => void;
}

export class LocalPlayer {
  public x: number = 0;
  public y: number = 0;
  public biome: BiomeId = 'forest';
  public facing: Facing = 'down';
  private _action: PlayerAction = 'idle';

  public get action(): PlayerAction {
    return this._action;
  }

  public set action(next: PlayerAction) {
    if (this._action === next) return;
    this._action = next;
    gameEvents.emit('playerActionChanged', { action: next });
  }

  public isAutoStroll: boolean = false;
  public currentPath: Array<{ x: number; y: number }> = [];
  public lastPromptInteractTime = 0;

  public container?: Container;
  public sprite?: Sprite;
  public avatar?: PlayerAvatar;
  public afkDetector?: AfkDetector;
  public promptContainer?: Container;

  public map: ParsedTiledMap;
  public camera?: Camera;
  public layers?: WorldLayers;
  public collisionMap: CollisionMap;
  public fastTravelSystem?: FastTravelSystem;
  public assignedName: string | null = null;
  public onMapDoorEnter?: (door: ParsedDoor) => void;

  public teleportTransition: TeleportTransition | null = null;
  private inFlightTeleportPromise: Promise<void> | null = null;

  /** Current velocity in px/s: it eases in and out rather than starting and stopping dead. */
  public velocity = { x: 0, y: 0 };
  private keysPressed = new Set<string>();
  private activeSeat: ParsedSeat | null = null;
  private strollWaitUntilMs = 0;
  private doorCooldownUntilMs = 0;
  private lastDoorId: string | null = null;
  private unsubAssignedName?: () => void;
  private celebrateUntilMs = 0;
  private celebrateTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private jumpUntilMs = 0;
  private jumpAction: 'jump' | 'runjump' = 'jump';
  /** A Space press that came while still airborne counts when it lands, if it's this recent. */
  private jumpBufferedUntilMs = 0;
  private previousActionBeforeCelebrate: PlayerAction = 'idle';
  private lastEmoteTime = -Infinity;
  private lastChatTime = -Infinity;
  /** Whether the player was in water on the previous frame, for detecting the dry→wet transition. */
  private wasInWater = false;
  /** Where and since when the current swim has been going, for the sound of climbing out. */
  private swim = { x: 0, y: 0, sinceMs: 0 };
  private unsubStorage?: () => void;
  private unsubPomo?: () => void;
  private unsubDraft?: () => void;

  private onKeyDownBound?: (e: KeyboardEvent) => void;
  private onKeyUpBound?: (e: KeyboardEvent) => void;
  private onBlurBound?: () => void;

  constructor(
    map: ParsedTiledMap,
    camera?: Camera,
    layers?: WorldLayers,
    options?: LocalPlayerOptions
  ) {
    this.map = map;
    this.camera = camera;
    this.layers = layers;

    this.collisionMap = {
      width: map.width,
      height: map.height,
      tileWidth: map.tileWidth || TILE_SIZE,
      tileHeight: map.tileHeight || TILE_SIZE,
      collision: map.collision,
      paintedCollision: map.paintedCollision,
      boxes: map.boxes,
      water: map.water,
      pace: map.pace,
    };

    // Initial position
    if (options?.initialX !== undefined && options?.initialY !== undefined) {
      this.x = options.initialX;
      this.y = options.initialY;
    } else if (map.spawn) {
      const half = TILE_SIZE / 2;
      this.x =
        map.spawn.x % TILE_SIZE === 0 ? map.spawn.x + half : map.spawn.x;
      this.y =
        map.spawn.y % TILE_SIZE === 0 ? map.spawn.y + half : map.spawn.y;
    }

    if (options?.initialBiome) {
      this.biome = options.initialBiome;
    } else {
      this.biome = this.getBiomeAt(this.x, this.y) || 'forest';
    }

    this.fastTravelSystem = options?.fastTravelSystem || defaultFastTravelSystem;
    this.fastTravelSystem.setMap(this.map);
    this.fastTravelSystem.setPlayer(this);

    // Initialize AfkDetector
    this.afkDetector = new AfkDetector(
      this,
      () => this.isAutoStroll || pomodoroController.phase === 'focus'
    );

    // The text being typed shows over this character, for this player only
    this.unsubDraft = gameEvents.on('chatDraft', ({ text }) => {
      if (this.avatar) setDraft(this.avatar, text, this.layers?.worldUiLayer);
    });
    this.unsubPomo = gameEvents.on('pomoPhaseChanged', ({ phase }) => {
      this.setStatus(phase);
    });

    this.unsubAssignedName = gameEvents.on('assignedNameChanged', ({ name }) => {
      this.assignedName = name;
      if (this.avatar) {
        this.avatar.setName(name);
      }
    });

    // Setup Pixi containers if not skipped
    if (!options?.skipPixi && layers) {
      this.setupPixiVisuals();
    }

    // Bind DOM keyboard events if in browser
    if (typeof window !== 'undefined') {
      this.onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e.code, e.key);
      this.onKeyUpBound = (e: KeyboardEvent) => this.handleKeyUp(e.code);
      window.addEventListener('keydown', this.onKeyDownBound);
      window.addEventListener('keyup', this.onKeyUpBound);
      this.onBlurBound = () => this.keysPressed.clear();
      window.addEventListener('blur', this.onBlurBound);
    }
  }

  private setupPixiVisuals(): void {
    if (!this.layers) return;

    const prefs = StorageManager.get();
    this.avatar = new PlayerAvatar({
      outfit: prefs.profile.outfit,
      name: this.assignedName ?? prefs.profile.name,
      showNames: prefs.showNames,
      facing: this.facing,
      action: this.action,
    });
    this.avatar.worldUiLayer = this.layers.worldUiLayer;
    this.avatar.setStatus(pomodoroController.localBadge());
    this.avatar.position.set(this.x, this.y);
    (this.avatar as any).footY = this.y;
    this.avatar.zIndex = Math.round(this.y);

    this.container = this.avatar;
    this.sprite = this.avatar.baseSprite;

    this.layers.entityLayer.addChild(this.avatar);

    // Subscribe to StorageManager to update avatar immediately when wardrobe/prefs change
    this.unsubStorage = StorageManager.subscribe((newPrefs) => {
      if (this.avatar) {
        this.avatar.setOutfit(newPrefs.profile.outfit);
        this.avatar.setName(this.assignedName ?? newPrefs.profile.name);
        this.avatar.setShowNames(newPrefs.showNames);
      }
    });

    // [E] prompt container in worldUiLayer
    this.promptContainer = this.createPromptContainer();
    this.layers.worldUiLayer.addChild(this.promptContainer);
  }

  private createPromptContainer(): Container {
    const container = new Container();
    container.label = 'seatPrompt';
    container.visible = false;

    const bg = new Graphics();
    bg.rect(-8, -8, 16, 16).fill({ color: ART_PALETTE.swatch.cream });
    bg.rect(-7, -7, 14, 14).fill({ color: ART_PALETTE.wood.deep });

    const label = new Text({
      text: 'E',
      style: {
        fontFamily: 'monospace',
        fontSize: 10,
        fontWeight: 'bold',
        fill: ART_PALETTE.swatch.cream,
      },
    });
    label.anchor.set(0.5, 0.5);
    label.position.set(0, 0);

    container.addChild(bg);
    container.addChild(label);

    container.eventMode = 'static';
    container.cursor = 'pointer';
    container.hitArea = new Rectangle(-16, -16, 32, 32);

    container.on('pointerdown', (e) => {
      e.stopPropagation();
      this.lastPromptInteractTime = Date.now();
      this.tapSeat();
    });

    return container;
  }

  public get pomo(): PomoBadge {
    return pomodoroController.localBadge();
  }

  public getLocalState(): {
    x: number;
    y: number;
    biome: BiomeId;
    facing: Facing;
    action: PlayerAction;
  } {
    return {
      x: this.x,
      y: this.y,
      biome: this.biome,
      facing: this.facing,
      action: this.action,
    };
  }

  public triggerEmote(emoteId: EmoteId, now: number = Date.now()): boolean {
    if (now - this.lastEmoteTime < 1000) {
      return false;
    }
    this.lastEmoteTime = now;

    if (this.afkDetector?.isSleeping) {
      this.afkDetector.wakeUp();
    }

    gameEvents.emit('localInput', {});
    gameEvents.emit('localEmote', { emote: emoteId });

    if (this.avatar) {
      showEmote(this.avatar, emoteId, this.layers?.worldUiLayer);
    }

    return true;
  }

  /** Say something: a speech bubble over this character, and over it for everyone else in the room */
  public say(raw: string, now: number = Date.now()): boolean {
    const message = sanitizeChat(raw);
    if (!message || now - this.lastChatTime < CHAT_COOLDOWN_MS) return false;
    this.lastChatTime = now;

    if (this.afkDetector?.isSleeping) {
      this.afkDetector.wakeUp();
    }
    gameEvents.emit('localInput', {});
    gameEvents.emit('localChat', { message });
    if (this.avatar) {
      showChat(this.avatar, message, this.layers?.worldUiLayer);
    }
    return true;
  }

  public handleKeyDown(
    code: string,
    key?: string,
    now: number = Date.now()
  ): void {
    if (isInputFocused()) return;

    // Shift runs while it's held; it is not an input that cancels anything by itself
    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      this.keysPressed.add(code);
      return;
    }

    // Space jumps, and keeps jumping for as long as it's held (the browser stops repeating Space's keydown once
    // another key goes down, so the hold is checked every frame in update, not here)
    if (code === 'Space') {
      // the keyboard's auto-repeat is the same press
      const fresh = !this.keysPressed.has(code);
      this.keysPressed.add(code);
      if (fresh) this.tryJump(now);
      gameEvents.emit('localInput', {});
      return;
    }

    // Manual input cancels auto-stroll immediately
    if (this.isAutoStroll) {
      this.setAutoStroll(false);
    }

    // Emote hotkeys 1-6
    const emoteId = getEmoteFromKey(code, key);
    if (emoteId) {
      this.triggerEmote(emoteId, now);
      return;
    }

    const actionId = getActionFromKey(code);
    if (actionId) {
      this.triggerAction(actionId, now);
      return;
    }

    if (code === 'KeyE') {
      if (this.afkDetector?.isSleeping) {
        this.afkDetector.wakeUp();
      }
      if (this.action === 'sit') {
        // Stand up on E
        this.action = 'idle';
      } else {
        this.sitNearestSeat();
      }
      gameEvents.emit('localInput', {});
      return;
    }

    if (
      code === 'KeyW' ||
      code === 'KeyS' ||
      code === 'KeyA' ||
      code === 'KeyD' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      if (this.afkDetector?.isSleeping) {
        this.afkDetector.wakeUp();
      }
      // Movement key cancels any click-to-walk or stroll path
      this.currentPath = [];
      // Movement stands up from sitting
      if (this.action === 'sit') {
        this.action = 'walk';
      }
      this.keysPressed.add(code);
      gameEvents.emit('localInput', {});
      return;
    }

    gameEvents.emit('localInput', {});
  }

  /** Wall-clock time the latest jump lands. */
  public get jumpEndsAtMs(): number {
    return this.jumpUntilMs;
  }

  /** A short hop you can steer in mid-air; not while sitting, sleeping, celebrating, swimming, or already airborne. */
  private tryJump(now: number): void {
    if (this.action === 'sit' || this.action === 'sleep' || this.action === 'celebrate') return;
    if (this.wasInWater || (now >= this.jumpUntilMs && swimsAt(this.x, this.y, this.collisionMap))) return;
    if (now < this.jumpUntilMs) {
      // still in the air: remember the press so it isn't lost
      this.jumpBufferedUntilMs = now + JUMP_BUFFER_MS;
      return;
    }
    // Taken at a run, the leap keeps its stride. That's read from the keys, not from the current action, which can
    // lag them by a frame (Space pressed with or just before the direction keys).
    const heldDir = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) =>
      this.keysPressed.has(k)
    );
    const heldShift = this.keysPressed.has('ShiftLeft') || this.keysPressed.has('ShiftRight');
    this.jumpAction = heldDir && heldShift ? 'runjump' : 'jump';
    this.jumpBufferedUntilMs = 0;
    this.jumpUntilMs = now + PLAYER_JUMP_MS;
    this.action = this.jumpAction;
    // back-to-back jumps never change action, so the avatar has to be told this one is new
    this.avatar?.restartAction();
  }

  public handleKeyUp(code: string): void {
    this.keysPressed.delete(code);
  }

  public setAutoStroll(enabled: boolean): void {
    if (this.isAutoStroll === enabled) return;
    this.isAutoStroll = enabled;

    if (enabled) {
      if (this.action === 'sit' || this.action === 'sleep' || this.action === 'vibe') {
        this.action = 'idle';
      }
      this.strollWaitUntilMs = 0;
      this.pickNextStrollTarget();
    } else {
      this.currentPath = [];
      if (this.action === 'walk' || this.action === 'run' || this.action === 'jump' || this.action === 'runjump') {
        this.action = 'idle';
      }
    }
  }

  public walkToTile(
    targetTileX: number,
    targetTileY: number,
    isManual = true
  ): boolean {
    if (isManual) {
      if (this.isAutoStroll) {
        this.setAutoStroll(false);
      }
      gameEvents.emit('localInput', {});
    }

    if (this.action === 'sit' || this.action === 'sleep' || this.action === 'vibe') {
      this.action = 'idle';
    }

    const curTileX = Math.floor(this.x / (this.collisionMap.tileWidth || TILE_SIZE));
    const curTileY = Math.floor(this.y / (this.collisionMap.tileHeight || TILE_SIZE));

    const path = findPath(
      { tileX: curTileX, tileY: curTileY },
      { tileX: targetTileX, tileY: targetTileY },
      // a box may cover the middle of the tile we're partly standing in; we can still walk out of it
      {
        ...this.collisionMap,
        // and a seat's own tile can be the goal: we stop against it, close enough to sit
        isSolid: (x, y) =>
          !(x === curTileX && y === curTileY) &&
          !(x === targetTileX && y === targetTileY && this.isSeatTile(x, y)) &&
          isTileSolid(this.collisionMap, x, y),
      }
    );

    if (!path || path.length === 0) {
      return false;
    }

    // Convert tile path to world pixel waypoints (tile centers)
    const tw = this.collisionMap.tileWidth || TILE_SIZE;
    const th = this.collisionMap.tileHeight || TILE_SIZE;

    const waypoints: Array<{ x: number; y: number }> = [];
    // Skip the first tile if player is already practically at its center
    for (let i = 1; i < path.length; i++) {
      waypoints.push({
        x: path[i].tileX * tw + tw / 2,
        y: path[i].tileY * th + th / 2,
      });
    }

    // If path has only 1 tile (start == goal), walk to its center
    if (waypoints.length === 0 && path.length === 1) {
      waypoints.push({
        x: path[0].tileX * tw + tw / 2,
        y: path[0].tileY * th + th / 2,
      });
    }

    this.currentPath = waypoints;
    return true;
  }

  public tapSeat(seat?: ParsedSeat | null): boolean {
    if (this.isAutoStroll) {
      this.setAutoStroll(false);
    }
    const sat = this.sitNearestSeat(seat);
    gameEvents.emit('localInput', {});
    return sat;
  }

  private isSeatTile(tileX: number, tileY: number): boolean {
    return !!this.map.seats?.some((s) => s.tileX === tileX && s.tileY === tileY);
  }

  public sitNearestSeat(targetSeat?: ParsedSeat | null): boolean {
    const seat = targetSeat || this.activeSeat || this.getNearestSeat(SEAT_RANGE_PX);
    if (!seat) return false;

    // E snaps the player to the seat, action='sit', foot y +2 px
    this.x = seat.x + TILE_SIZE / 2;
    this.y = seat.y + SEAT_FOOT_OFFSET_PX;
    this.action = 'sit';
    this.velocity = { x: 0, y: 0 };
    this.facing = 'down';
    this.currentPath = [];
    if (this.promptContainer) {
      this.promptContainer.visible = false;
    }
    gameEvents.emit('playerSat', { biome: this.biome });
    return true;
  }

  public getNearestSeat(maxDist = SEAT_RANGE_PX): ParsedSeat | null {
    if (!this.map.seats || this.map.seats.length === 0) return null;

    let nearest: ParsedSeat | null = null;
    let minDist = maxDist;

    for (const seat of this.map.seats) {
      const dist = Math.hypot(
        this.x - (seat.x + TILE_SIZE / 2),
        this.y - (seat.y + TILE_SIZE / 2)
      );
      if (dist <= minDist) {
        minDist = dist;
        nearest = seat;
      }
    }
    return nearest;
  }

  public enterDoor(door: ParsedDoor): void {
    if (door.targetMap) {
      this.currentPath = [];
      this.doorCooldownUntilMs = Date.now() + 1000;
      this.lastDoorId = door.doorId;
      this.onMapDoorEnter?.(door);
      return;
    }

    const targetDoor = this.map.doors?.find(
      (d) =>
        d.doorId === door.targetDoorId ||
        d.name === door.targetDoorId ||
        String(d.id) === door.targetDoorId
    );
    if (!targetDoor) return;

    const tw = this.collisionMap.tileWidth || TILE_SIZE;
    const th = this.collisionMap.tileHeight || TILE_SIZE;

    // Find outward tile:
    // Direction from source door to target door
    const dirX = Math.sign(targetDoor.tileX - door.tileX);
    const dirY = Math.sign(targetDoor.tileY - door.tileY);

    let outTileX = targetDoor.tileX + dirX;
    let outTileY = targetDoor.tileY + dirY;

    // If the step candidate is solid or no movement direction, search adjacent non-solid neighbors
    if (
      isTileSolid(this.collisionMap, outTileX, outTileY) ||
      (dirX === 0 && dirY === 0)
    ) {
      const neighbors = [
        { dx: 0, dy: -1 },
        { dx: 0, dy: 1 },
        { dx: -1, dy: 0 },
        { dx: 1, dy: 0 },
      ];
      for (const n of neighbors) {
        const nx = targetDoor.tileX + n.dx;
        const ny = targetDoor.tileY + n.dy;
        if (
          !isTileSolid(this.collisionMap, nx, ny) &&
          !(nx === door.tileX && ny === door.tileY)
        ) {
          outTileX = nx;
          outTileY = ny;
          break;
        }
      }
    }

    const outX = outTileX * tw + tw / 2;
    const outY = outTileY * th + th / 2;

    this.x = outX;
    this.y = outY;
    this.velocity = { x: 0, y: 0 };
    this.currentPath = [];
    this.doorCooldownUntilMs = Date.now() + 1000;
    this.lastDoorId = targetDoor.doorId;

    this.camera?.lookAt(this.x, this.y);
    gameEvents.emit('teleported', { x: this.x, y: this.y });
    this.checkBiomeChange();
  }

  /**
   * Positions the player when entering a newly loaded map, either beside a target door
   * or at the map's spawn point.
   */
  public placeAtMapEntry(targetDoorId?: string): void {
    this.velocity = { x: 0, y: 0 };
    const tw = this.collisionMap.tileWidth || TILE_SIZE;
    const th = this.collisionMap.tileHeight || TILE_SIZE;

    const targetDoor = targetDoorId
      ? this.map.doors?.find(
          (d) =>
            d.doorId === targetDoorId ||
            d.name === targetDoorId ||
            String(d.id) === targetDoorId
        )
      : undefined;

    if (targetDoor) {
      let outTileX = targetDoor.tileX;
      let outTileY = targetDoor.tileY;

      const neighbors = [
        { dx: 0, dy: 1 },
        { dx: 0, dy: -1 },
        { dx: -1, dy: 0 },
        { dx: 1, dy: 0 },
      ];
      for (const n of neighbors) {
        const nx = targetDoor.tileX + n.dx;
        const ny = targetDoor.tileY + n.dy;
        if (!isTileSolid(this.collisionMap, nx, ny)) {
          outTileX = nx;
          outTileY = ny;
          break;
        }
      }

      this.x = outTileX * tw + tw / 2;
      this.y = outTileY * th + th / 2;
      this.lastDoorId = targetDoor.doorId;
      this.doorCooldownUntilMs = Date.now() + 1000;
    } else if (this.map.spawn) {
      const half = tw / 2;
      this.x = this.map.spawn.x % tw === 0 ? this.map.spawn.x + half : this.map.spawn.x;
      this.y = this.map.spawn.y % th === 0 ? this.map.spawn.y + th / 2 : this.map.spawn.y;
      this.lastDoorId = null;
    }

    this.currentPath = [];
    if (this.action === 'sit' || this.action === 'sleep' || this.action === 'vibe') {
      this.action = 'idle';
    }
    this.camera?.lookAt(this.x, this.y);
    this.syncVisuals();
    this.checkBiomeChange();
  }

  /**
   * Teleports the player with the specified transition:
   * 1. firefly/leaf particle burst at player
   * 2. alpha fades 1 -> 0 over 250 ms
   * 3. move the player and snap the camera
   * 4. burst at destination, alpha back to 1 over 250 ms
   * 5. emit GameEvents.teleported {x, y}
   * The biome is re-evaluated after teleport.
   */
  public teleport(
    destX: number,
    destY: number,
    options?: { immediate?: boolean; onComplete?: () => void }
  ): Promise<void> {
    const isHeadless = !this.layers || options?.immediate;

    if (isHeadless) {
      if (this.teleportTransition) {
        if (this.teleportTransition.midpointTimeoutId) {
          clearTimeout(this.teleportTransition.midpointTimeoutId);
        }
        if (this.teleportTransition.finishTimeoutId) {
          clearTimeout(this.teleportTransition.finishTimeoutId);
        }
        this.teleportTransition = null;
      }
      this.inFlightTeleportPromise = null;
      this.x = destX;
      this.y = destY;
      this.currentPath = [];
      this.camera?.lookAt(this.x, this.y);
      this.syncVisuals();
      gameEvents.emit('teleported', { x: destX, y: destY });
      this.checkBiomeChange();
      options?.onComplete?.();
      return Promise.resolve();
    }

    if (this.teleportTransition) {
      return this.inFlightTeleportPromise || Promise.resolve();
    }

    const promise = new Promise<void>((resolve) => {
      this.currentPath = [];

      // 1. Particle burst at the player
      if (this.layers) {
        spawnParticleBurst(this.x, this.y, this.layers.entityLayer);
      }

      // 2. Alpha fade 1 -> 0 over 250 ms
      const startTime = Date.now();
      const transition: TeleportTransition = {
        phase: 'fade_out',
        startTime,
        durationMs: 250,
        destX,
        destY,
        fadeStartTime: 0,
        onComplete: () => {
          this.inFlightTeleportPromise = null;
          options?.onComplete?.();
          resolve();
        },
      };
      this.teleportTransition = transition;

      // Fallback timeouts to ensure completion if tab is backgrounded
      transition.midpointTimeoutId = setTimeout(() => {
        if (
          this.teleportTransition &&
          this.teleportTransition === transition &&
          this.teleportTransition.phase === 'fade_out'
        ) {
          this.executeTeleportMidpoint();
        }
      }, 260);

      transition.finishTimeoutId = setTimeout(() => {
        if (
          this.teleportTransition &&
          this.teleportTransition === transition &&
          this.teleportTransition.phase === 'fade_in'
        ) {
          this.finishTeleport();
        }
      }, 520);
    });

    this.inFlightTeleportPromise = promise;
    return promise;
  }

  public executeTeleportMidpoint(): void {
    if (!this.teleportTransition || this.teleportTransition.phase !== 'fade_out') return;
    if (this.teleportTransition.midpointTimeoutId) {
      clearTimeout(this.teleportTransition.midpointTimeoutId);
      this.teleportTransition.midpointTimeoutId = null;
    }
    this.x = this.teleportTransition.destX;
    this.y = this.teleportTransition.destY;
    this.camera?.lookAt(this.x, this.y);
    this.syncVisuals();

    // 4. Burst at destination
    if (this.layers) {
      spawnParticleBurst(this.x, this.y, this.layers.entityLayer);
    }

    this.teleportTransition.phase = 'fade_in';
    this.teleportTransition.fadeStartTime = Date.now();
  }

  public finishTeleport(): void {
    if (!this.teleportTransition) return;
    const destX = this.teleportTransition.destX;
    const destY = this.teleportTransition.destY;
    const onComplete = this.teleportTransition.onComplete;
    if (this.teleportTransition.midpointTimeoutId) {
      clearTimeout(this.teleportTransition.midpointTimeoutId);
    }
    if (this.teleportTransition.finishTimeoutId) {
      clearTimeout(this.teleportTransition.finishTimeoutId);
    }
    this.teleportTransition = null;
    this.inFlightTeleportPromise = null;

    if (this.container) {
      this.container.alpha = 1;
    }

    // 5. Emit GameEvents.teleported {x, y}
    gameEvents.emit('teleported', { x: destX, y: destY });

    // Biome re-evaluation after teleport
    this.checkBiomeChange();

    onComplete?.();
  }

  public teleportToLandmark(
    landmarkId: string,
    options?: { immediate?: boolean; onComplete?: () => void }
  ): Promise<boolean> | boolean {
    if (this.fastTravelSystem) {
      return this.fastTravelSystem.teleportToLandmark(landmarkId, options);
    }
    return false;
  }

  public teleportNear(
    x: number,
    y: number,
    options?: { immediate?: boolean; onComplete?: () => void }
  ): boolean {
    if (this.fastTravelSystem) {
      return this.fastTravelSystem.teleportNear(x, y, options);
    }
    return false;
  }

  public getBiomeAt(x: number, y: number): BiomeId | null {
    if (!this.map.biomeTriggers) return null;
    for (const trigger of this.map.biomeTriggers) {
      if (
        x >= trigger.x &&
        x <= trigger.x + trigger.width &&
        y >= trigger.y &&
        y <= trigger.y + trigger.height
      ) {
        return trigger.biome;
      }
    }
    return null;
  }

  public checkBiomeChange(): void {
    const newBiome = this.getBiomeAt(this.x, this.y);
    if (newBiome && newBiome !== this.biome) {
      this.biome = newBiome;
      gameEvents.emit('biomeChanged', { biome: newBiome });
    }
  }

  private pickNextStrollTarget(): void {
    // Gather reachable candidate waypoints in current biome
    const candidates: Array<{ tileX: number; tileY: number }> = [];

    // 1. Seats in current biome
    if (this.map.seats) {
      for (const s of this.map.seats) {
        const biome = this.getBiomeAt(s.x, s.y);
        if (biome === this.biome) {
          candidates.push({ tileX: s.tileX, tileY: s.tileY });
        }
      }
    }

    // 2. Landmarks in current biome
    if (this.map.landmarks) {
      for (const lm of this.map.landmarks) {
        const biome = this.getBiomeAt(lm.x, lm.y);
        if (biome === this.biome && !isTileSolid(this.collisionMap, lm.tileX, lm.tileY)) {
          candidates.push({ tileX: lm.tileX, tileY: lm.tileY });
        }
      }
    }

    // 3. Campfires in current biome (walk to adjacent non-solid tile)
    if (this.map.campfires) {
      for (const cf of this.map.campfires) {
        const biome = this.getBiomeAt(cf.x, cf.y);
        if (biome === this.biome) {
          const neighbors = [
            { dx: 0, dy: 1 },
            { dx: 0, dy: -1 },
            { dx: 1, dy: 0 },
            { dx: -1, dy: 0 },
          ];
          for (const n of neighbors) {
            const nx = cf.tileX + n.dx;
            const ny = cf.tileY + n.dy;
            if (!isTileSolid(this.collisionMap, nx, ny)) {
              candidates.push({ tileX: nx, tileY: ny });
              break;
            }
          }
        }
      }
    }

    const curTileX = Math.floor(this.x / (this.collisionMap.tileWidth || TILE_SIZE));
    const curTileY = Math.floor(this.y / (this.collisionMap.tileHeight || TILE_SIZE));

    // Filter to reachable candidates that are not the current tile
    const reachable = candidates.filter((c) => {
      const path = findPath(
        { tileX: curTileX, tileY: curTileY },
        c,
        this.collisionMap
      );
      return path !== null && path.length > 1;
    });

    if (reachable.length === 0) {
      // Retry in 4 seconds
      this.strollWaitUntilMs = Date.now() + 4000;
      return;
    }

    const picked = reachable[Math.floor(Math.random() * reachable.length)];
    this.walkToTile(picked.tileX, picked.tileY, false);
  }

  public update(dt: number): void {
    // Delta time comes from the Pixi ticker, capped at 100 ms
    const cappedDt = Math.min(0.1, Math.max(0, dt));

    // Handle Active Teleport Transition
    if (this.teleportTransition) {
      const now = Date.now();
      if (this.teleportTransition.phase === 'fade_out') {
        const elapsed = now - this.teleportTransition.startTime;
        const progress = Math.min(1, Math.max(0, elapsed / 250));
        if (this.container) {
          this.container.alpha = 1 - progress;
        }
        if (elapsed >= 250) {
          this.executeTeleportMidpoint();
        }
      } else if (this.teleportTransition.phase === 'fade_in') {
        const elapsed = now - this.teleportTransition.fadeStartTime;
        const progress = Math.min(1, Math.max(0, elapsed / 250));
        if (this.container) {
          this.container.alpha = progress;
        }
        if (elapsed >= 250) {
          this.finishTeleport();
        }
      }
      this.syncVisuals(cappedDt);
      return;
    }

    // Handle Celebrate state timer
    if (this.action === 'celebrate') {
      if (Date.now() >= this.celebrateUntilMs) {
        this.action = this.previousActionBeforeCelebrate || 'idle';
      }
    }

    // Handle Sitting State
    if (this.action === 'sit') {
      // Movement input stands up
      let hasMovementKey = false;
      if (!isInputFocused()) {
        hasMovementKey =
          this.keysPressed.has('KeyW') ||
          this.keysPressed.has('KeyS') ||
          this.keysPressed.has('KeyA') ||
          this.keysPressed.has('KeyD') ||
          this.keysPressed.has('ArrowUp') ||
          this.keysPressed.has('ArrowDown') ||
          this.keysPressed.has('ArrowLeft') ||
          this.keysPressed.has('ArrowRight');
      }

      if (hasMovementKey) {
        this.action = 'walk';
      } else {
        // While sitting, hide prompt and sync visual container
        if (this.promptContainer) {
          this.promptContainer.visible = false;
        }
        this.velocity = { x: 0, y: 0 };
        this.syncVisuals(cappedDt);
        this.camera?.follow(this.x, this.y, 0, 0, cappedDt);
        return;
      }
    }

    // Handle Keyboard Movement
    let inputX = 0;
    let inputY = 0;

    if (!isInputFocused()) {
      if (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp')) {
        inputY -= 1;
      }
      if (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown')) {
        inputY += 1;
      }
      if (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft')) {
        inputX -= 1;
      }
      if (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight')) {
        inputX += 1;
      }
    }

    if (inputX !== 0 || inputY !== 0) {
      // Cancel click-to-walk or stroll path when keyboard input starts
      this.currentPath = [];

      const running = this.keysPressed.has('ShiftLeft') || this.keysPressed.has('ShiftRight');
      const speed = (running ? PLAYER_RUN_SPEED_PX_S : PLAYER_SPEED_PX_S) * paceAt(this.x, this.y, this.collisionMap);
      const heading = steerAround(this, inputX, inputY, this.collisionMap, PLAYER_COLLISION_RADIUS);
      this.glide(heading.x * speed, heading.y * speed, ACCEL_RATE, cappedDt);

      // Update facing (8 directions)
      this.facing = facingFromVector(heading.x, heading.y, this.facing);
      this.action = running ? 'run' : 'walk';
    } else if (this.currentPath.length === 0 && Math.hypot(this.velocity.x, this.velocity.y) > STOP_PX_S) {
      // Coasting to a stop
      this.glide(0, 0, DECEL_RATE, cappedDt);
      if (this.action === 'run' || this.action === 'jump' || this.action === 'runjump') this.action = 'walk';
    } else if (this.currentPath.length > 0) {
      // Follow pathfinding waypoints
      const nextWp = this.currentPath[0];
      const dx = nextWp.x - this.x;
      const dy = nextWp.y - this.y;
      const dist = Math.hypot(dx, dy);
      const pace = approach(Math.hypot(this.velocity.x, this.velocity.y), PLAYER_SPEED_PX_S * paceAt(this.x, this.y, this.collisionMap), ACCEL_RATE, cappedDt);
      const step = pace.moved;

      if (dist <= step || dist < 1.0) {
        this.x = nextWp.x;
        this.y = nextWp.y;
        this.currentPath.shift();
        this.velocity =
          this.currentPath.length === 0 ? { x: 0, y: 0 } : { x: (dx / (dist || 1)) * pace.velocity, y: (dy / (dist || 1)) * pace.velocity };

        if (this.currentPath.length === 0) {
          this.action = 'idle';
          if (this.isAutoStroll) {
            // Wait 4-10 s, repeat
            const waitMs = 4000 + Math.random() * 6000;
            this.strollWaitUntilMs = Date.now() + waitMs;
          }
        }
      } else {
        const nx = dx / dist;
        const ny = dy / dist;
        // no going round the thing we're walking up to
        const goal = this.currentPath[this.currentPath.length - 1]!;
        const heading = checkCollision(goal.x, goal.y, PLAYER_COLLISION_RADIUS, this.collisionMap)
          ? { x: nx, y: ny }
          : steerAround(
              this,
              nx,
              ny,
              this.collisionMap,
              PLAYER_COLLISION_RADIUS,
              Math.min(STEER_LOOK_PX, dist)
            );
        const moveX = heading.x * step;
        const moveY = heading.y * step;

        const prevX = this.x;
        const prevY = this.y;

        const nextPos = moveWithCollision(
          { x: this.x, y: this.y },
          moveX,
          moveY,
          this.collisionMap,
          PLAYER_COLLISION_RADIUS
        );

        const actualMoved = Math.hypot(nextPos.x - prevX, nextPos.y - prevY);
        this.x = nextPos.x;
        this.y = nextPos.y;
        this.velocity = { x: heading.x * pace.velocity, y: heading.y * pace.velocity };

        this.facing = facingFromVector(heading.x, heading.y, this.facing);
        this.action = 'walk';

        // Stop when blocked
        if (step > 0.1 && actualMoved < 0.01) {
          this.currentPath = [];
          this.velocity = { x: 0, y: 0 };
          this.action = 'idle';
          if (this.isAutoStroll) {
            this.strollWaitUntilMs = Date.now() + 2000;
          }
        }
      }
    } else {
      // Idle
      this.velocity = { x: 0, y: 0 };
      if (this.action === 'walk' || this.action === 'run' || this.action === 'jump' || this.action === 'runjump') {
        this.action = 'idle';
      }

      if (this.isAutoStroll && Date.now() >= this.strollWaitUntilMs) {
        this.pickNextStrollTarget();
      }
    }

    // Space still held when a jump lands: jump again, whatever other keys have gone down since. Only once landed:
    // asking while airborne would count as a fresh press and keep the buffer alive
    if (
      Date.now() >= this.jumpUntilMs &&
      (this.keysPressed.has('Space') || Date.now() < this.jumpBufferedUntilMs) &&
      !isInputFocused()
    ) {
      this.tryJump(Date.now());
    }

    // Airborne: whatever the legs were doing, the pose is the jump until it lands
    if (Date.now() < this.jumpUntilMs && this.action !== 'celebrate') {
      this.action = this.jumpAction;
    }

    // Swimming: if in water and not jumping/celebrating, override walk/run/idle with swim
    // in the air over water is not in it: the splash waits for the landing
    const nowInWater = Date.now() >= this.jumpUntilMs && swimsAt(this.x, this.y, this.collisionMap);
    if (!this.wasInWater && nowInWater) {
      // Dry → wet: the avatar draws the splash when its action turns to swim
      audioEngine.playSplash(this.action === 'jump' || this.action === 'runjump' || this.avatar?.action === 'jump' || this.avatar?.action === 'runjump' ? 'big' : 'small');
      this.swim.sinceMs = Date.now();
    } else if (
      this.wasInWater &&
      !nowInWater &&
      (this.action === 'walk' || this.action === 'run' || this.action === 'idle') &&
      Date.now() - this.swim.sinceMs >= EXIT_MIN_SWIM_MS &&
      Math.hypot(this.x - this.swim.x, this.y - this.swim.y) < 48
    ) {
      audioEngine.playSplash('exit');
    }
    if (nowInWater) {
      this.swim.x = this.x;
      this.swim.y = this.y;
    }
    this.wasInWater = nowInWater;
    // 'sit' can't reach here: the sitting block above returns early every tick while seated.
    if (nowInWater && Date.now() >= this.jumpUntilMs && this.action !== 'celebrate' && this.action !== 'sleep') {
      this.action = 'swim';
    }

    // Door check: stepping onto a door moves to paired door
    const curTileX = Math.floor(
      this.x / (this.collisionMap.tileWidth || TILE_SIZE)
    );
    const curTileY = Math.floor(
      this.y / (this.collisionMap.tileHeight || TILE_SIZE)
    );

    if (Date.now() >= this.doorCooldownUntilMs && this.map.doors) {
      const doorHere = this.map.doors.find(
        (d) => d.tileX === curTileX && d.tileY === curTileY
      );
      if (doorHere && doorHere.doorId !== this.lastDoorId) {
        this.enterDoor(doorHere);
      } else if (!doorHere) {
        this.lastDoorId = null;
      }
    }

    // Biome check: current biome is the biome_trigger containing the player
    this.checkBiomeChange();

    // Fast travel landmark check
    this.fastTravelSystem?.checkPosition(this.x, this.y);

    // Seats prompt check: within 20 px of a seat, show [E] prompt
    this.activeSeat = this.getNearestSeat(SEAT_RANGE_PX);
    if (this.promptContainer) {
      if (this.activeSeat) {
        this.promptContainer.visible = true;
        this.promptContainer.position.set(
          this.activeSeat.x + TILE_SIZE / 2,
          this.activeSeat.y - TILE_SIZE / 2
        );
      } else {
        this.promptContainer.visible = false;
      }
    }

    // Sync Pixi visuals and camera
    this.syncVisuals(cappedDt);
    this.camera?.follow(this.x, this.y, this.velocity.x, this.velocity.y, cappedDt);
  }

  /** Move with the velocity easing towards (vx, vy). A wall takes the speed out of whichever axis hit it. */
  private glide(vx: number, vy: number, rate: number, dt: number): void {
    const x = approach(this.velocity.x, vx, rate, dt);
    const y = approach(this.velocity.y, vy, rate, dt);
    const next = moveWithCollision(this, x.moved, y.moved, this.collisionMap, PLAYER_COLLISION_RADIUS);
    const hit = (got: number, wanted: number) => Math.abs(got - wanted) > 0.01;
    this.velocity = {
      x: hit(next.x - this.x, x.moved) ? 0 : x.velocity,
      y: hit(next.y - this.y, y.moved) ? 0 : y.velocity,
    };
    this.x = next.x;
    this.y = next.y;
  }

  private syncVisuals(dt: number = 0.016): void {
    if (this.avatar) {
      this.avatar.position.set(this.x, this.y);
      (this.avatar as any).footY = this.y;
      this.avatar.zIndex = Math.round(this.y);
      this.avatar.setFacing(this.facing);
      this.avatar.setAction(this.action);
      this.avatar.setPace(paceAt(this.x, this.y, this.collisionMap));
      this.avatar.update(dt, Date.now());
    } else if (this.container) {
      this.container.position.set(Math.round(this.x), Math.round(this.y));
      (this.container as any).footY = this.y;
      this.container.zIndex = Math.round(this.y);

      if (this.sprite) {
        if (mirrorOf(this.facing)) {
          this.sprite.scale.x = -1;
        } else {
          this.sprite.scale.x = 1;
        }
      }
    }
  }

  public triggerAction(
    actionId: ExpressiveActionId,
    now: number = Date.now()
  ): PlayerAction {
    if (this.isAutoStroll) {
      this.setAutoStroll(false);
    }

    const wasAction = this.action;
    if (this.afkDetector?.isSleeping) {
      this.afkDetector.wakeUp();
    }

    switch (actionId) {
      case 'vibe': {
        if (wasAction === 'vibe') {
          this.action = 'idle';
        } else {
          this.currentPath = [];
          this.velocity = { x: 0, y: 0 };
          this.action = 'vibe';
        }
        break;
      }
      case 'sit': {
        if (wasAction === 'sit') {
          this.action = 'idle';
        } else if (!this.sitNearestSeat()) {
          if (!swimsAt(this.x, this.y, this.collisionMap)) {
            this.currentPath = [];
            this.velocity = { x: 0, y: 0 };
            this.action = 'sit';
            if (this.promptContainer) {
              this.promptContainer.visible = false;
            }
            gameEvents.emit('playerSat', { biome: this.biome });
          }
        }
        break;
      }
      case 'sleep': {
        if (wasAction === 'sleep') {
          this.action = 'idle';
        } else if (!swimsAt(this.x, this.y, this.collisionMap)) {
          this.currentPath = [];
          this.velocity = { x: 0, y: 0 };
          this.action = 'sleep';
        }
        break;
      }
      case 'celebrate': {
        if (wasAction === 'celebrate') {
          if (this.celebrateTimeoutId) {
            clearTimeout(this.celebrateTimeoutId);
            this.celebrateTimeoutId = null;
          }
          this.celebrateUntilMs = 0;
          const prev =
            this.previousActionBeforeCelebrate === 'celebrate'
              ? 'idle'
              : this.previousActionBeforeCelebrate || 'idle';
          this.action = prev;
        } else {
          this.currentPath = [];
          this.celebrate(now);
        }
        break;
      }
    }

    gameEvents.emit('localInput', {});
    return this.action;
  }

  public celebrate(now: number = Date.now()): void {
    if (this.action !== 'celebrate') {
      this.previousActionBeforeCelebrate = this.action;
    }
    this.action = 'celebrate';
    this.celebrateUntilMs = now + 3000;
    if (this.celebrateTimeoutId) {
      clearTimeout(this.celebrateTimeoutId);
    }
    this.celebrateTimeoutId = setTimeout(() => {
      this.celebrateTimeoutId = null;
      if (this.action === 'celebrate' && Date.now() >= this.celebrateUntilMs) {
        this.action = this.previousActionBeforeCelebrate || 'idle';
      }
    }, 3000);
    this.avatar?.celebrate();
  }

  public setStatus(status: 'none' | 'focus' | 'break'): void {
    this.avatar?.setStatus(status);
  }

  public setOutfit(outfit: Outfit): void {
    this.avatar?.setOutfit(outfit);
  }

  public setName(name: string | null): void {
    this.avatar?.setName(name);
  }

  public destroy(): void {
    if (this.celebrateTimeoutId) {
      clearTimeout(this.celebrateTimeoutId);
      this.celebrateTimeoutId = null;
    }
    if (this.teleportTransition) {
      if (this.teleportTransition.midpointTimeoutId) {
        clearTimeout(this.teleportTransition.midpointTimeoutId);
      }
      if (this.teleportTransition.finishTimeoutId) {
        clearTimeout(this.teleportTransition.finishTimeoutId);
      }
      this.teleportTransition = null;
    }
    this.inFlightTeleportPromise = null;

    if (typeof window !== 'undefined') {
      if (this.onKeyDownBound) {
        window.removeEventListener('keydown', this.onKeyDownBound);
      }
      if (this.onKeyUpBound) {
        window.removeEventListener('keyup', this.onKeyUpBound);
      }
      if (this.onBlurBound) {
        window.removeEventListener('blur', this.onBlurBound);
      }
    }
    if (this.unsubStorage) {
      this.unsubStorage();
      this.unsubStorage = undefined;
    }
    if (this.unsubDraft) {
      this.unsubDraft();
      this.unsubDraft = undefined;
    }
    if (this.avatar) setDraft(this.avatar, null);
    if (this.unsubPomo) {
      this.unsubPomo();
      this.unsubPomo = undefined;
    }
    if (this.unsubAssignedName) {
      this.unsubAssignedName();
      this.unsubAssignedName = undefined;
    }
    this.afkDetector?.destroy();
    this.avatar?.destroy();
    this.container?.destroy({ children: true });
    this.promptContainer?.destroy({ children: true });
  }
}
