/** The director's state and everything that can be done to it. The UI and `window.director` both go through here. */
import { TILE_SIZE, type AssetDef, type EmoteId, type PlayerAction } from '@lofi/shared';
import { audioEngine } from '../audio/AudioEngine';
import { assetLoader } from '../engine/assets/AssetLoader';
import type { DirectorHooks, GameEngine } from '../engine/game';
import type { TiledMapJson } from '../engine/tiled';
import { DEFAULT_OUTFIT } from '../systems/StorageManager';
import type { NpcKind } from '../systems/npc/types';
import { parseMapJson, serializeMapJson, setCollision, type MapDocument } from '../tools/studio/mapModel';
import { blankMap, eraseAt, paintAsset } from './mapEdit';
import { startRecording, type Recording } from './recorder';
import {
  ASPECTS,
  createScene,
  nextId,
  parseScene,
  type Actor,
  type CameraKey,
  type EventBody,
  type Gait,
  type Scene,
  type SceneMap,
} from './scene';
import { DirectorStage, MAX_ZOOM, MIN_ZOOM } from './stage';
import { arrivalTime, cameraAt, type CameraView, type Point } from './timeline';

export const STORAGE_KEY = 'lofi-forest:director';
/** Time for the sky and critters to settle before a take starts. */
export const SETTLE_MS = 1500;
const HISTORY = 100;
const SAVE_DELAY_MS = 400;

export class DirectorController {
  public scene: Scene = createScene();
  public time = 0;
  public playing = false;
  public recording: 'off' | 'settling' | 'rolling' = 'off';
  /** Look through the scene's camera keys while paused, instead of the free camera. */
  public throughShot = false;
  public free: CameraView = { x: 0, y: 0, zoom: 4 };
  public selected: string | null = null;
  public message = '';
  public musicName = '';
  public readonly stage: DirectorStage;
  public readonly hooks: DirectorHooks;

  private startedAt = 0;
  private past: Scene[] = [];
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private lastNotify = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private take: { recording: Recording; release: () => void } | null = null;
  private music: AudioBuffer | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private worldAudio = false;
  private mapDoc: MapDocument | null = null;
  private mapEdits: Promise<void> = Promise.resolve();

  constructor(private readonly engine: GameEngine) {
    this.stage = new DirectorStage(engine);
    this.hooks = {
      output: { ...ASPECTS[this.scene.aspect] },
      frame: (now, dt) => this.frame(now, dt),
      characters: () => this.stage.characters(),
    };
  }

  // --- subscription ---

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  public getVersion = (): number => this.version;

  private notify(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  private say(message: string): void {
    this.message = message;
    this.notify();
  }

  // --- the frame loop, called by the engine ---

  private frame(now: number, dt: number): void {
    if (this.playing) {
      this.time = Math.min(this.scene.durationMs, now - this.startedAt);
    }
    this.stage.apply({
      scene: this.scene,
      t: this.time,
      playing: this.playing,
      dt: this.playing ? dt : Math.min(dt, 0.02),
      view: this.view(),
    });
    if (this.playing && this.time >= this.scene.durationMs) {
      this.pause();
      if (this.recording === 'rolling') void this.finishTake();
    } else if (this.playing && now - this.lastNotify > 100) {
      this.lastNotify = now;
      this.notify();
    }
  }

  /** The camera in use right now. */
  public view(): CameraView {
    const shot = this.playing || this.recording !== 'off' || this.throughShot;
    const keyed = shot
      ? cameraAt(this.scene.camera, this.time, (id) => {
          const state = this.stage.stateOf(this.scene, id, this.time);
          // a followed actor is framed on the body, not the feet
          return state ? { x: state.x, y: state.y - 24 } : null;
        })
      : null;
    return keyed ?? this.free;
  }

  // --- transport ---

  public async unlockAudio(): Promise<void> {
    await audioEngine.unlock();
    if (!this.worldAudio && audioEngine.isUnlocked()) {
      this.worldAudio = true;
      this.engine.startWorldAudio();
    }
  }

  public seek(t: number): void {
    this.time = Math.max(0, Math.min(this.scene.durationMs, Math.round(t)));
    this.stage.rewind();
    if (this.playing) this.startedAt = Date.now() - this.time;
    this.notify();
  }

  public play(): void {
    if (this.time >= this.scene.durationMs) this.time = 0;
    this.startedAt = Date.now() - this.time;
    this.stage.rewind();
    this.playing = true;
    this.startMusic();
    this.notify();
  }

  public pause(): void {
    this.playing = false;
    this.musicSource?.stop();
    this.musicSource = null;
    this.notify();
  }

  public async loadMusic(file: File | null): Promise<void> {
    this.music = null;
    this.musicName = '';
    const ctx = audioEngine.getContext();
    if (file && ctx) {
      this.music = await ctx.decodeAudioData(await file.arrayBuffer());
      this.musicName = file.name;
    }
    this.notify();
  }

  private startMusic(): void {
    const capture = this.music ? audioEngine.createCaptureStream() : null;
    if (!capture || !this.music) return;
    capture.release();
    const source = capture.ctx.createBufferSource();
    source.buffer = this.music;
    source.connect(capture.input);
    source.start(0, Math.min(this.time / 1000, this.music.duration));
    this.musicSource = source;
  }

  // --- recording ---

  /** Play the scene once from the top and save it as a video. The tab has to stay visible while it runs. */
  public async record(): Promise<void> {
    if (this.recording !== 'off') return;
    this.pause();
    await this.unlockAudio();
    this.recording = 'settling';
    this.seek(0);
    this.say('Settling the world…');
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    if (this.recording !== 'settling') return;
    try {
      const capture = audioEngine.createCaptureStream();
      const recording = startRecording(this.engine.app.canvas, capture?.stream ?? null);
      this.take = { recording, release: capture?.release ?? (() => {}) };
    } catch (err) {
      this.recording = 'off';
      this.say(err instanceof Error ? err.message : String(err));
      return;
    }
    this.recording = 'rolling';
    this.say(audioEngine.isUnlocked() ? 'Recording…' : 'Recording (no sound: audio is locked)…');
    this.time = 0;
    this.play();
  }

  public cancelRecording(reason = 'Recording cancelled'): void {
    if (this.recording === 'off') return;
    this.recording = 'off';
    this.pause();
    const take = this.take;
    this.take = null;
    if (take) void take.recording.stop().then(take.release);
    this.say(reason);
  }

  private async finishTake(): Promise<void> {
    const take = this.take;
    if (!take) return;
    this.take = null;
    // the last frame is drawn after this one is worked out: give it time to reach the recorder
    await new Promise((resolve) => setTimeout(resolve, 200));
    const blob = await take.recording.stop();
    take.release();
    this.recording = 'off';
    const name = `${this.scene.name || 'scene'}-${this.scene.aspect.replace(':', 'x')}.${take.recording.extension}`;
    download(blob, name);
    this.say(`Saved ${name} (${(blob.size / 1_000_000).toFixed(1)} MB)`);
  }

  // --- editing the scene ---

  public update(change: (scene: Scene) => Scene): void {
    if (this.recording !== 'off') return;
    const next = change(this.scene);
    if (next === this.scene) return;
    this.past = [...this.past.slice(-HISTORY + 1), this.scene];
    this.scene = next;
    this.stage.rewind();
    this.save();
    this.notify();
  }

  public undo(): void {
    const previous = this.past.pop();
    if (!previous || this.recording !== 'off') return;
    const mapChanged = previous.map !== this.scene.map;
    this.scene = previous;
    this.stage.rewind();
    if (mapChanged) void this.showMap(previous.map);
    this.save();
    this.notify();
  }

  public select(actorId: string | null): void {
    this.selected = actorId;
    this.notify();
  }

  public addActor(at: Point, patch: Partial<Actor> = {}): string {
    const id = nextId(this.scene, 'actor');
    const actor: Actor = {
      id,
      name: `Camper ${id.slice(5)}`,
      showName: false,
      outfit: { ...DEFAULT_OUTFIT },
      x: Math.round(at.x),
      y: Math.round(at.y),
      facing: 'down',
      ...patch,
    };
    this.update((s) => ({ ...s, actors: [...s.actors, actor] }));
    this.select(actor.id);
    return actor.id;
  }

  public setActor(id: string, patch: Partial<Actor>): void {
    this.update((s) => ({ ...s, actors: s.actors.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
  }

  public removeActor(id: string): void {
    this.update((s) => ({
      ...s,
      actors: s.actors.filter((a) => a.id !== id),
      events: s.events.filter((e) => !('actor' in e) || e.actor !== id),
      // a key that followed them keeps its framing as a fixed point
      camera: s.camera.map((k) => {
        if (k.follow !== id) return k;
        const at = this.stage.stateOf(s, id, k.t);
        return { ...k, follow: undefined, x: Math.round((at?.x ?? 0) + k.x), y: Math.round((at?.y ?? 0) + k.y - 24) };
      }),
    }));
    if (this.selected === id) this.select(null);
  }

  public addEvent(body: EventBody, t = this.time): string {
    const id = nextId(this.scene, 'e');
    this.update((s) => ({ ...s, events: [...s.events, { ...body, id, t: Math.round(t) }] }));
    return id;
  }

  public moveEvent(id: string, t: number): void {
    this.update((s) => ({ ...s, events: s.events.map((e) => (e.id === id ? { ...e, t: Math.max(0, Math.round(t)) } : e)) }));
  }

  public removeEvent(id: string): void {
    this.update((s) => ({ ...s, events: s.events.filter((e) => e.id !== id) }));
  }

  public walk(actor: string, to: Point, gait: Gait = 'walk', t = this.time): void {
    this.addEvent({ type: 'move', actor, x: Math.round(to.x), y: Math.round(to.y), gait }, t);
  }

  /** Walk to the seat nearest `at` and sit down on arrival. */
  public sit(actor: string, at: Point, t = this.time): boolean {
    const seat = this.stage.seatNear(at);
    const from = this.stage.stateOf(this.scene, actor, t);
    if (!seat || !from) {
      this.say('No seat there: click on a bench, log or stool');
      return false;
    }
    const arrives = arrivalTime(this.stage.route(from, seat), t, 'walk');
    this.walk(actor, seat, 'walk', t);
    this.addEvent({ type: 'place', actor, ...seat, facing: 'down', action: 'sit' }, arrives);
    return true;
  }

  public perform(actor: string, action: PlayerAction, t = this.time): void {
    this.addEvent({ type: 'action', actor, action }, t);
  }

  public emote(actor: string, emote: EmoteId, t = this.time): void {
    this.addEvent({ type: 'emote', actor, emote }, t);
  }

  /** Remember the current framing as the shot at the playhead. */
  public keyCamera(ease: CameraKey['ease'] = 'smooth', follow?: string): void {
    const view = this.view();
    const anchor = follow ? this.stage.stateOf(this.scene, follow, this.time) : null;
    const key: CameraKey = {
      id: nextId(this.scene, 'cam'),
      t: Math.round(this.time),
      // a following shot starts centred on its actor
      x: anchor ? 0 : Math.round(view.x),
      y: anchor ? 0 : Math.round(view.y),
      zoom: view.zoom,
      follow: anchor ? follow : undefined,
      ease,
    };
    this.update((s) => ({ ...s, camera: [...s.camera.filter((k) => k.t !== key.t), key].sort((a, b) => a.t - b.t) }));
  }

  public removeCameraKey(id: string): void {
    this.update((s) => ({ ...s, camera: s.camera.filter((k) => k.id !== id) }));
  }

  public addCritter(kind: NpcKind, at: Point): void {
    const added = { id: nextId(this.scene, 'critter'), kind, x: Math.round(at.x), y: Math.round(at.y) };
    this.update((s) => ({ ...s, critters: { ...s.critters, added: [...s.critters.added, added] } }));
  }

  /** The camera as drawn, for turning a click into a place in the world. */
  public engineCamera(): { x: number; y: number; zoom: number } {
    return this.engine.camera;
  }

  /** Who is under a world position: their body stands above their feet. */
  public actorAt(at: Point): string | null {
    let found: string | null = null;
    let front = -Infinity;
    for (const actor of this.scene.actors) {
      const s = this.stage.stateOf(this.scene, actor.id, this.time)!;
      if (s.visible && Math.abs(at.x - s.x) <= 14 && at.y <= s.y + 6 && at.y >= s.y - 48 && s.y > front) {
        found = actor.id;
        front = s.y;
      }
    }
    return found;
  }

  /** Put an actor somewhere at once. At the very start of the scene that is where they begin. */
  public moveTo(actor: string, at: Point): void {
    const point = { x: Math.round(at.x), y: Math.round(at.y) };
    const moved = this.scene.events.some((e) => 'actor' in e && e.actor === actor && (e.type === 'move' || e.type === 'place'));
    if (this.time === 0 && !moved) this.setActor(actor, point);
    else this.addEvent({ type: 'place', actor, ...point });
  }

  // --- the free camera ---

  public pan(dx: number, dy: number): void {
    this.free = { ...this.free, x: this.free.x + dx, y: this.free.y + dy };
  }

  public zoomBy(step: number): void {
    this.free = { ...this.free, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.free.zoom + step)) };
    this.notify();
  }

  public centreOnMap(): void {
    const map = this.engine.parsedMap;
    this.free = { ...this.free, x: (map.width * map.tileWidth) / 2, y: (map.height * map.tileHeight) / 2 };
  }

  // --- maps ---

  private async showMap(map: SceneMap): Promise<void> {
    this.mapDoc = null;
    if (map.source === 'custom') {
      this.engine.loadMap(map.json, { mapId: map.interior ? 'cabin' : 'director' });
    } else {
      await this.engine.loadMap(map.source);
    }
  }

  public async setMap(map: SceneMap): Promise<void> {
    this.update((s) => ({ ...s, map }));
    await this.showMap(map);
    this.centreOnMap();
    this.notify();
  }

  public async newMap(width: number, height: number): Promise<void> {
    const grass = assetLoader.getCatalog()?.assets.find((a) => a.id === 'grass_0')?.gid ?? 1;
    const clamp = (n: number) => Math.max(8, Math.min(128, Math.round(n) || 8));
    const doc = blankMap(clamp(width), clamp(height), grass);
    await this.setMap({ source: 'custom', interior: false, json: serializeMapJson(doc) });
  }

  private async document(): Promise<MapDocument> {
    if (this.mapDoc) return this.mapDoc;
    const map = this.scene.map;
    if (map.source === 'custom') return parseMapJson(map.json, 'director');
    // painting on a game map works on a copy of it, kept inside the scene
    const src = assetLoader.getManifest()?.maps?.[map.source]?.src;
    if (!src) throw new Error(`No file for the "${map.source}" map`);
    const json = (await (await fetch(src)).json()) as TiledMapJson;
    return parseMapJson(json, 'director');
  }

  /** Edits run one at a time, so a quick stroke can't start every tile from the same unpainted map. */
  private editMap(change: (doc: MapDocument) => MapDocument): Promise<void> {
    this.mapEdits = this.mapEdits
      .then(() => this.applyMapEdit(change))
      .catch((err) => this.say(`Could not edit the map: ${err instanceof Error ? err.message : String(err)}`));
    return this.mapEdits;
  }

  private async applyMapEdit(change: (doc: MapDocument) => MapDocument): Promise<void> {
    if (this.recording !== 'off') return;
    const doc = await this.document();
    const next = change(doc);
    if (next === doc) return;
    const interior = this.scene.map.source === 'cabin' || (this.scene.map.source === 'custom' && this.scene.map.interior);
    const json = serializeMapJson(next);
    this.update((s) => ({ ...s, map: { source: 'custom', interior, json } }));
    this.engine.loadMap(json, { mapId: interior ? 'cabin' : 'director' });
    this.mapDoc = next;
  }

  private tileAt(at: Point): { tx: number; ty: number } {
    return { tx: Math.floor(at.x / TILE_SIZE), ty: Math.floor(at.y / TILE_SIZE) };
  }

  public paint(assetId: string, at: Point): Promise<void> {
    const assets: AssetDef[] = [...(assetLoader.getCatalog()?.assets ?? [])];
    const asset = assets.find((a) => a.id === assetId);
    const { tx, ty } = this.tileAt(at);
    return asset ? this.editMap((doc) => paintAsset(doc, asset, tx, ty, assets)) : Promise.resolve();
  }

  public erase(at: Point): Promise<void> {
    const { tx, ty } = this.tileAt(at);
    return this.editMap((doc) => eraseAt(doc, tx, ty));
  }

  public block(at: Point, solid: boolean): Promise<void> {
    const { tx, ty } = this.tileAt(at);
    return this.editMap((doc) => setCollision(doc, tx, ty, solid));
  }

  // --- scene files ---

  public async load(raw: unknown): Promise<void> {
    if (this.recording !== 'off') return;
    const scene = parseScene(raw);
    this.pause();
    this.past = [...this.past.slice(-HISTORY + 1), this.scene];
    this.scene = scene;
    this.selected = null;
    await this.showMap(scene.map);
    this.centreOnMap();
    const first = scene.camera.length > 0 ? cameraAt(scene.camera, 0, (id) => this.stage.stateOf(scene, id, 0)) : null;
    if (first) this.free = first;
    this.seek(0);
    this.save();
  }

  public async restore(): Promise<void> {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* private mode */
    }
    if (saved) {
      try {
        await this.load(JSON.parse(saved));
        this.past = [];
        return;
      } catch (err) {
        console.warn('[director] could not restore the last scene:', err);
      }
    }
    this.centreOnMap();
  }

  public export(): string {
    return `${JSON.stringify(this.scene, null, 2)}\n`;
  }

  public saveFile(): void {
    download(new Blob([this.export()], { type: 'application/json' }), `${this.scene.name || 'scene'}.director.json`);
  }

  private save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.scene));
      } catch {
        this.say('Too big to autosave: use Save to keep this scene');
      }
    }, SAVE_DELAY_MS);
  }
}

function download(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
