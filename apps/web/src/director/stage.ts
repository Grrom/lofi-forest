/** Puts a scene on screen: drives the game engine's world, cast, camera, sky, sound and titles for one moment of it. */
import { Container, Graphics, Text } from 'pixi.js';
import { ART_PALETTE, TILE_SIZE, type PlayerAction } from '@lofi/shared';
import { audioEngine } from '../audio/AudioEngine';
import { FootstepTracker, isAirborne, surfaceAt } from '../audio/footsteps';
import { assetLoader } from '../engine/assets/AssetLoader';
import type { GameEngine, SceneCharacter } from '../engine/game';
import { destroyEmoteBubble } from '../entities/EmoteBubble';
import { PlayerAvatar } from '../entities/PlayerAvatar';
import { SEAT_FOOT_OFFSET_PX } from '../entities/LocalPlayer';
import { makeRouter } from './route';
import { ASPECTS, CRITTER_KINDS, type Actor, type Scene } from './scene';
import {
  actorStateAt,
  captionsAt,
  emoteAt,
  environmentAt,
  fadeAt,
  shakeAt,
  type ActorState,
  type CameraView,
  type Point,
  type Router,
} from './timeline';

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 12;
const SEAT_PICK_PX = TILE_SIZE * 1.5;

class CastMember extends PlayerAvatar {
  private since: number | null = null;
  private emoteShown: string | null = null;
  private readonly footsteps = new FootstepTracker();

  /** Bring the avatar to `state`. `dt` is 0 while the scene is paused. */
  public pose(actor: Actor, state: ActorState, dt: number): void {
    if (this.outfit.colorHex !== actor.outfit.colorHex || this.outfit.hatId !== actor.outfit.hatId || this.outfit.wear !== actor.outfit.wear) {
      this.setOutfit(actor.outfit);
    }
    const name = actor.showName ? actor.name : null;
    if (this.playerName !== name || this.showNames !== actor.showName) {
      this.showNames = actor.showName;
      this.setName(name);
    }
    this.position.set(state.x, state.y);
    (this as unknown as { footY: number }).footY = state.y;
    this.zIndex = Math.round(state.y);
    this.visible = state.visible;
    if (this.status !== state.status) this.setStatus(state.status);
    if (this.facing !== state.facing) this.setFacing(state.facing);
    this.act(state.action, state.actionSince);
    this.update(dt);
  }

  private act(action: PlayerAction, since: number): void {
    if (action === this.action && since === this.since) return;
    this.since = since;
    if (action === 'celebrate') {
      this.setAction('idle');
      this.celebrate();
    } else if (action === this.action) {
      this.restartAction();
    } else {
      this.setAction(action);
    }
  }

  /** Drop everything left over from another moment: bubbles, sparks, half-played actions. */
  public rewind(): void {
    destroyEmoteBubble(this);
    this.clearParticles();
    this.emoteShown = null;
    this.since = null;
  }

  public emoting(event: ReturnType<typeof emoteAt>, t: number): void {
    if (!event || event.id === this.emoteShown) return;
    this.emoteShown = event.id;
    // backdated, so a bubble met halfway through is halfway through
    let born: number | null = Date.now() - (t - event.t);
    this.showEmote(event.emote, () => {
      const at = born ?? Date.now();
      born = null;
      return at;
    });
  }

  public footfall(now: number, pace: number) {
    const { x, y, action } = this;
    return this.footsteps.update({ x, y, action, jumpEndsAtMs: 0, pace }, now);
  }
}

export interface StageFrame {
  scene: Scene;
  t: number;
  playing: boolean;
  dt: number;
  view: CameraView;
}

export class DirectorStage {
  private readonly cast = new Map<string, CastMember>();
  private readonly overlay = new Container();
  private readonly shade = new Graphics();
  private readonly titles = new Map<string, Text>();
  private shadeKey = '';
  private world: unknown = null;
  private envKey = '';
  private critterKey = '';
  private biome = '';
  private router: Router | null = null;
  private rewound = false;
  /** Critters asked for where their kind can't live. */
  public homeless: string[] = [];

  constructor(private readonly engine: GameEngine) {
    this.overlay.label = 'directorOverlay';
    this.overlay.addChild(this.shade);
  }

  public *characters(): Iterable<[string, SceneCharacter]> {
    yield* this.cast;
  }

  /** The way between two points on the loaded map. */
  public route: Router = (from, to) => {
    this.router ??= makeRouter(this.engine.parsedMap);
    return this.router(from, to);
  };

  /** The foot position of an actor sitting on the seat nearest `at`, if there is one close by. */
  public seatNear(at: Point): Point | null {
    let best: Point | null = null;
    let bestDistance = SEAT_PICK_PX;
    for (const seat of this.engine.parsedMap.seats) {
      const distance = Math.hypot(at.x - (seat.x + TILE_SIZE / 2), at.y - (seat.y + TILE_SIZE / 2));
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = { x: seat.x + TILE_SIZE / 2, y: seat.y + SEAT_FOOT_OFFSET_PX };
      }
    }
    return best;
  }

  public stateOf(scene: Scene, actorId: string, t: number): ActorState | null {
    const actor = scene.actors.find((a) => a.id === actorId);
    return actor ? actorStateAt(actor, scene.events, t, this.route) : null;
  }

  /** The playhead jumped or the scene changed: start the effects over on the next frame. */
  public rewind(): void {
    this.rewound = true;
  }

  public apply({ scene, t, playing, dt, view }: StageFrame): void {
    // a loaded or repainted map comes with a fresh atmosphere, critters and layers
    if (this.world !== this.engine.atmosphere) {
      this.world = this.engine.atmosphere;
      this.envKey = '';
      this.critterKey = '';
      this.biome = '';
      this.router = null;
    }
    this.applyCast(scene, t, dt, playing);
    this.rewound = false;
    this.applyCamera(scene, t, view);
    this.applyEnvironment(scene, t);
    this.applyCritters(scene);
    this.applyOverlay(scene, t);
  }

  private applyCast(scene: Scene, t: number, dt: number, playing: boolean): void {
    const { engine } = this;
    const wanted = new Set(scene.actors.map((a) => a.id));
    for (const [id, member] of this.cast) {
      if (wanted.has(id)) continue;
      member.destroy();
      this.cast.delete(id);
    }
    const now = Date.now();
    for (const actor of scene.actors) {
      let member = this.cast.get(actor.id);
      if (!member) {
        member = new CastMember({ outfit: actor.outfit, facing: actor.facing, name: null, showNames: false });
        this.cast.set(actor.id, member);
      }
      if (member.parent !== engine.layers.entityLayer) engine.layers.entityLayer.addChild(member);
      member.worldUiLayer = engine.layers.worldUiLayer;
      const state = actorStateAt(actor, scene.events, t, this.route);
      if (this.rewound) member.rewind();
      member.pose(actor, state, dt);
      member.emoting(emoteAt(scene.events, actor.id, t), t);
      if (!playing) continue;
      const map = engine.parsedMap;
      const tile = Math.floor(state.y / map.tileHeight) * map.width + Math.floor(state.x / map.tileWidth);
      const pace = map.pace?.[tile] ?? 1;
      const footfall = state.visible && !isAirborne(state.action) ? member.footfall(now, pace) : null;
      if (footfall) {
        const surface = surfaceAt(map, state.x, state.y, assetLoader.getCatalog()?.assets);
        if (surface) audioEngine.playFootstep(surface, footfall === 'land', pace < 1);
      }
    }
  }

  private applyCamera(scene: Scene, t: number, view: CameraView): void {
    const { camera } = this.engine;
    const size = ASPECTS[scene.aspect];
    if (camera.viewportW !== size.w || camera.viewportH !== size.h) this.engine.setOutputSize(size.w, size.h);
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(view.zoom)));
    const shake = shakeAt(scene.events, t);
    camera.zoom = zoom;
    camera.x = view.x + shake.x - camera.viewportW / zoom / 2;
    camera.y = view.y + shake.y - camera.viewportH / zoom / 2;
    camera.clamp();
    // whole output pixels, so tiles never show seams
    camera.x = Math.round(camera.x * zoom) / zoom;
    camera.y = Math.round(camera.y * zoom) / zoom;
  }

  private applyEnvironment(scene: Scene, t: number): void {
    const { atmosphere, parsedMap, camera } = this.engine;
    const env = environmentAt(scene, t);
    const key = `${env.timeOfDay}|${env.weather}`;
    if (key !== this.envKey) {
      this.envKey = key;
      atmosphere.setTimeOfDay(env.timeOfDay);
      atmosphere.setWeather(env.weather);
      audioEngine.setWeather(env.weather);
    }
    // light and ambience follow whatever the camera is looking at, as they follow the player in the game
    const cx = camera.x + camera.viewportW / camera.zoom / 2;
    const cy = camera.y + camera.viewportH / camera.zoom / 2;
    const biome =
      parsedMap.biomeTriggers.find((b) => cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height)?.biome ??
      this.biome;
    if (biome && biome !== this.biome) {
      this.biome = biome;
      this.engine.setBiomeLook(biome);
    }
  }

  private applyCritters(scene: Scene): void {
    const key = JSON.stringify(scene.critters);
    const npcs = this.engine.npcManager;
    if (key === this.critterKey || !npcs) return;
    // rebuild from the map's own set, so turning a kind back on works
    if (this.critterKey) this.engine.rebuildCritters();
    this.critterKey = key;
    const manager = this.engine.npcManager!;
    for (const kind of CRITTER_KINDS) {
      const ambient = !!scene.critters.ambient[kind];
      manager.setAmbient(kind, ambient);
      if (!ambient) manager.clear(kind);
    }
    this.homeless = scene.critters.added.filter((c) => !manager.spawnAt(c.kind, c.x, c.y)).map((c) => c.id);
  }

  private applyOverlay(scene: Scene, t: number): void {
    const { stage } = this.engine.app;
    if (this.overlay.parent !== stage) stage.addChild(this.overlay);
    const { w, h } = ASPECTS[scene.aspect];

    const level = fadeAt(scene.events, t);
    const shadeKey = `${w}x${h}`;
    if (shadeKey !== this.shadeKey) {
      this.shadeKey = shadeKey;
      this.shade.clear().rect(0, 0, w, h).fill({ color: ART_PALETTE.outline.character });
    }
    this.shade.alpha = level;
    this.shade.visible = level > 0;

    const live = captionsAt(scene.events, t);
    const size = Math.round(Math.min(w, h) / 14);
    for (const [id, text] of this.titles) {
      if (live.some((c) => c.id === id)) continue;
      text.destroy();
      this.titles.delete(id);
    }
    for (const caption of live) {
      let text = this.titles.get(caption.id);
      if (!text) {
        text = new Text({
          text: '',
          style: {
            fontFamily: 'Jersey 10',
            fontSize: size,
            fill: ART_PALETTE.swatch.cream,
            stroke: { color: ART_PALETTE.outline.character, width: Math.max(4, size / 7), join: 'round' },
            align: 'center',
            wordWrap: true,
          },
        });
        text.anchor.set(0.5);
        this.titles.set(caption.id, text);
        this.overlay.addChild(text);
      }
      text.style.fontSize = size;
      text.style.wordWrapWidth = w * 0.86;
      if (text.text !== caption.text) text.text = caption.text;
      // clear of the top bar and bottom buttons that social apps draw over vertical video
      const y = caption.position === 'top' ? 0.16 : caption.position === 'bottom' ? 0.74 : 0.5;
      text.position.set(Math.round(w / 2), Math.round(h * y));
      text.alpha = caption.alpha;
    }
  }
}
