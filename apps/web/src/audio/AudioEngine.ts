import type { EmitterGate } from '@lofi/shared';
import type { BiomeDef, BiomeId, BiomeRoomTone, FootstepSurface } from '@lofi/shared';
import { StorageManager, type VolumePrefs } from '../systems/StorageManager';
import { RAIN_AUDIO_GAIN, evaluateWeather, windProfileForWeather, type WeatherPhase, type WeatherSetting } from '../engine/weather';
import { evaluateWind } from '../engine/wind';
import { gameEvents } from '../engine/events';
import { assetLoader, type AssetLoader } from '../engine/assets/AssetLoader';
import { zoneMix } from './zoneMix';
import {
  DEFAULT_EMITTER_FALLOFF,
  DEFAULT_EMITTER_MAX_PAN,
  emitterGain,
  emitterPan,
  mapEmittersFromParsedMap,
  variation,
  type EmitterChannel,
  type EmitterSpec,
  type MapEmittersSource,
} from './emitters';
import {
  createBrownNoiseBuffer,
  createCrackleBuffer,
  createBirdCallBuffer,
  createBushRustleBuffer,
  createThunderBuffer,
  createFootstepBuffer,
  createRustleBuffer,
  createSplashBuffer,
  createWaterExitBuffer,
  createWallaBuffer,
  createWindBuffer,
  synthesizeWindChime,
  synthesizeTeleportArpeggio,
  type SynthHandle,
} from './synths';

export const DEFAULT_CRACKLE_LOWPASS_HZ = 3800;
export const DEFAULT_CHATTER_LIVELINESS = 0.65;
export const BIOME_RAMP_SEC = 1.5;
export const WIND_MUFFLED_LOWPASS_HZ = 750;
export const WIND_INDOOR_GAIN = 0.35;
export const WIND_UPDATE_INTERVAL_MS = 250;
export const WIND_RAMP_SEC = 0.28;

export type MixerChannel = 'master' | 'music' | 'player' | 'npcs' | 'weather' | 'environment';
export type BiomeAmbienceChannel = 'forest' | 'rain' | 'pub';
export type { EmitterChannel, EmitterSpec, MapEmittersSource } from './emitters';

export interface EmitterHandle {
  id: string;
  spec: EmitterSpec;
  filterNode: BiquadFilterNode | null;
  gainNode: GainNode | null;
  pannerNode: StereoPannerNode | null;
  source: AudioBufferSourceNode | null;
}

interface RegisteredEmitter extends EmitterHandle {
  effectiveKind: string | undefined;
  falloff: number;
  volume: number;
  maxPan: number;
  seed: string | number;
  disposed: boolean;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function rampAudioParam(
  param: AudioParam | undefined,
  target: number,
  now: number,
  rampEnd: number
): void {
  if (!param) return;
  if (param.cancelScheduledValues) {
    param.cancelScheduledValues(now);
  }
  if (param.setValueAtTime) {
    param.setValueAtTime(param.value, now);
  }
  if (param.linearRampToValueAtTime) {
    param.linearRampToValueAtTime(target, rampEnd);
  } else {
    param.value = target;
  }
}

/**
 * Spatial audio emitter registry and distance/pan updater.
 * Listener updates are driven by a timer (setInterval), not the Pixi ticker.
 */
export class EmitterManager {
  private ctx: AudioContext | null = null;
  private channels: Record<MixerChannel, GainNode> | null = null;
  private loader: AssetLoader;
  private entries = new Map<string, RegisteredEmitter>();
  /** One rustle loop per context, shared by every tree cluster. */
  private rustleBuffers = new WeakMap<AudioContext, AudioBuffer>();
  private lastListener: { x: number; y: number } | null = null;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private rampSec: number;
  private gateLevel: ((gate: EmitterGate, nowMs: number) => number) | null = null;
  private sampleGustAt: (worldX: number, nowMs: number) => number = (worldX, nowMs) =>
    evaluateWind(nowMs, worldX).gust;

  constructor(
    loader: AssetLoader,
    rampSec = 0.08,
    sampleGustAt?: (worldX: number, nowMs: number) => number
  ) {
    this.loader = loader;
    this.rampSec = rampSec;
    if (sampleGustAt) {
      this.sampleGustAt = sampleGustAt;
    }
  }

  /** Supplies the current loudness (0..1) of each gate. Without a provider, gated emitters play in full. */
  public setGateProvider(provider: ((gate: EmitterGate, nowMs: number) => number) | null): void {
    this.gateLevel = provider;
  }

  private emitterGateFactor(entry: RegisteredEmitter, nowMs: number): number {
    const gate = entry.spec.gatedBy;
    return gate && this.gateLevel ? clamp01(this.gateLevel(gate, nowMs)) : 1;
  }

  private emitterWindFactor(entry: RegisteredEmitter, nowMs: number): number {
    if (entry.effectiveKind !== 'rustle') return 1;
    const gust = this.sampleGustAt(entry.spec.x, nowMs);
    if (gust <= 0.02) return 0;
    return Math.min(1, gust / 0.5);
  }

  public setContext(
    ctx: AudioContext | null,
    channels: Record<MixerChannel, GainNode> | null
  ): void {
    this.ctx = ctx;
    this.channels = channels;
    if (ctx && channels) {
      for (const entry of this.entries.values()) {
        if (!entry.gainNode && !entry.disposed) {
          void this.startEntry(entry);
        }
      }
    }
  }

  public register(id: string, spec: EmitterSpec): Promise<void> {
    if (this.entries.has(id)) {
      this.unregister(id);
    }

    const falloff =
      spec.falloff !== undefined && Number.isFinite(spec.falloff) && spec.falloff >= 0
        ? spec.falloff
        : DEFAULT_EMITTER_FALLOFF;
    const volume = spec.volume !== undefined ? clamp01(spec.volume) : 1;
    const maxPan =
      spec.maxPan !== undefined && Number.isFinite(spec.maxPan)
        ? clamp01(spec.maxPan)
        : DEFAULT_EMITTER_MAX_PAN;
    const seed = spec.seed ?? id;

    const entry: RegisteredEmitter = {
      id,
      spec: { ...spec },
      effectiveKind: spec.kind,
      filterNode: null,
      gainNode: null,
      pannerNode: null,
      source: null,
      falloff,
      volume,
      maxPan,
      seed,
      disposed: false,
    };

    this.entries.set(id, entry);

    if (this.ctx && this.channels) {
      return this.startEntry(entry);
    }
    return Promise.resolve();
  }

  private async startEntry(entry: RegisteredEmitter): Promise<void> {
    const ctx = this.ctx;
    const channels = this.channels;
    if (!ctx || !channels || entry.disposed) return;

    const catalogAsset = entry.spec.assetId
      ? this.loader.getCatalog()?.assets?.find((a) => a.id === entry.spec.assetId)
      : undefined;
    const effectiveKind = entry.spec.kind ?? catalogAsset?.emitter?.kind;
    entry.effectiveKind = effectiveKind;

    const lowpassCutoff =
      entry.spec.lowpassCutoff === null
        ? undefined
        : entry.spec.lowpassCutoff ??
          (effectiveKind === 'crackle' ? DEFAULT_CRACKLE_LOWPASS_HZ : undefined);

    const gainNode = ctx.createGain();
    const filterNode =
      lowpassCutoff !== undefined &&
      Number.isFinite(lowpassCutoff) &&
      lowpassCutoff > 0 &&
      typeof ctx.createBiquadFilter === 'function'
        ? ctx.createBiquadFilter()
        : null;
    const pannerNode =
      typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;

    if (filterNode && lowpassCutoff !== undefined) {
      filterNode.type = 'lowpass';
      filterNode.frequency.value = lowpassCutoff;
      filterNode.connect(gainNode);
    }

    let initGain = 0;
    let initPan = 0;
    if (this.lastListener) {
      const dx = entry.spec.x - this.lastListener.x;
      const dy = entry.spec.y - this.lastListener.y;
      const dist = Math.hypot(dx, dy);
      initGain =
        emitterGain(dist, entry.spec.radius, entry.falloff) *
        entry.volume *
        this.emitterGateFactor(entry, Date.now()) *
        this.emitterWindFactor(entry, Date.now());
      initPan = emitterPan(dx, entry.spec.radius, entry.maxPan);
    }

    gainNode.gain.value = initGain;
    const destChannel = channels[entry.spec.channel] ?? channels.environment;

    if (pannerNode) {
      pannerNode.pan.value = initPan;
      gainNode.connect(pannerNode);
      pannerNode.connect(destChannel);
    } else {
      gainNode.connect(destChannel);
    }

    entry.filterNode = filterNode;
    entry.gainNode = gainNode;
    entry.pannerNode = pannerNode;

    let buffer: AudioBuffer | null = null;
    if (entry.spec.buffer !== undefined) {
      buffer = entry.spec.buffer;
    } else {
      const lookupKey =
        catalogAsset?.emitter?.src ??
        entry.spec.src ??
        (catalogAsset ? undefined : entry.spec.soundKey);
      if (lookupKey) {
        try {
          buffer = await this.loader.loadAudioBuffer(ctx, lookupKey);
        } catch {
          buffer = null;
        }
      }

      if (entry.disposed || this.ctx !== ctx) {
        return;
      }

      if (!buffer) {
        if (effectiveKind === 'crackle') {
          buffer = createCrackleBuffer(ctx);
        } else if (effectiveKind === 'rustle') {
          buffer = this.rustleBuffers.get(ctx) ?? createRustleBuffer(ctx);
          this.rustleBuffers.set(ctx, buffer);
        } else if (effectiveKind === 'walla' || effectiveKind === 'chatter') {
          buffer = createWallaBuffer(
            ctx,
            entry.spec.liveliness ?? DEFAULT_CHATTER_LIVELINESS
          );
        }
      }
    }

    if (entry.disposed || this.ctx !== ctx || !buffer) {
      return;
    }

    const v = variation(entry.seed, entry.spec.variationBounds);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    if (source.playbackRate) {
      source.playbackRate.value = v.pitch;
    }
    const duration = buffer.duration || 0;
    const startOffset = duration > 0 ? (v.offset * duration) % duration : 0;
    source.connect(filterNode ?? gainNode);
    source.start(0, startOffset);
    entry.source = source;
  }

  public unregister(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    entry.disposed = true;
    if (entry.source) {
      try {
        entry.source.stop();
        entry.source.disconnect();
      } catch {}
      entry.source = null;
    }
    if (entry.filterNode) {
      try {
        entry.filterNode.disconnect();
      } catch {}
      entry.filterNode = null;
    }
    if (entry.gainNode) {
      try {
        entry.gainNode.disconnect();
      } catch {}
      entry.gainNode = null;
    }
    if (entry.pannerNode) {
      try {
        entry.pannerNode.disconnect();
      } catch {}
      entry.pannerNode = null;
    }
    this.entries.delete(id);
    return true;
  }

  public clear(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.unregister(id);
    }
  }

  public getLastListener(): { x: number; y: number } | null {
    return this.lastListener;
  }

  public updateListener(x: number, y: number, nowMs = Date.now()): void {
    this.lastListener = { x, y };
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const rampEnd = now + this.rampSec;

    for (const entry of this.entries.values()) {
      const dx = entry.spec.x - x;
      const dy = entry.spec.y - y;
      const dist = Math.hypot(dx, dy);
      const targetGain =
        emitterGain(dist, entry.spec.radius, entry.falloff) *
        entry.volume *
        this.emitterGateFactor(entry, nowMs) *
        this.emitterWindFactor(entry, nowMs);
      const targetPan = emitterPan(dx, entry.spec.radius, entry.maxPan);

      if (entry.gainNode) {
        rampAudioParam(entry.gainNode.gain, targetGain, now, rampEnd);
      }
      if (entry.pannerNode) {
        rampAudioParam(entry.pannerNode.pan, targetPan, now, rampEnd);
      }
    }
  }

  /** Refresh wind-gated ('rustle') emitters at wall-clock nowMs even when the listener stands still. */
  public refreshWindEmitters(nowMs = Date.now()): void {
    if (!this.ctx || !this.lastListener) return;
    const { x, y } = this.lastListener;
    const now = this.ctx.currentTime;
    const rampEnd = now + WIND_RAMP_SEC;
    for (const entry of this.entries.values()) {
      if (entry.effectiveKind !== 'rustle' || !entry.gainNode) continue;
      const dist = Math.hypot(entry.spec.x - x, entry.spec.y - y);
      const targetGain =
        emitterGain(dist, entry.spec.radius, entry.falloff) *
        entry.volume *
        this.emitterGateFactor(entry, nowMs) *
        this.emitterWindFactor(entry, nowMs);
      rampAudioParam(entry.gainNode.gain, targetGain, now, rampEnd);
    }
  }

  public startTracking(
    getListener: () => { x: number; y: number } | null | undefined,
    intervalMs = 100
  ): void {
    this.stopTracking();
    this.intervalId = setInterval(() => {
      const pos = getListener();
      if (pos) {
        this.updateListener(pos.x, pos.y);
      }
    }, intervalMs);
  }

  public stopTracking(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  public has(id: string): boolean {
    return this.entries.has(id);
  }

  public get(id: string): EmitterHandle | undefined {
    return this.entries.get(id);
  }

  public ids(): string[] {
    return Array.from(this.entries.keys());
  }

  public size(): number {
    return this.entries.size;
  }

  public destroy(): void {
    this.stopTracking();
    this.clear();
    this.lastListener = null;
    this.ctx = null;
    this.channels = null;
  }
}

export interface BgmTrack {
  id: string;
  title: string;
  artist: string;
  src?: string;
}

export interface ChimeHandle {
  id: number;
  when: number;
  stop: () => void;
}

let nextChimeId = 1;

export class AudioEngine {
  public ctx: AudioContext | null = null;
  public chimeBuffer: AudioBuffer | null = null;
  private _unlocked = false;
  private _started = false;
  private unlockListeners = new Set<() => void>();
  private lastVolumes: VolumePrefs = { ...StorageManager.get().volumes };

  // 6 mixer channels: master, music, player, npcs, weather, environment
  public channels!: Record<MixerChannel, GainNode>;
  // 3 global biome mix ambient channels: forest, rain, pub (campfire is spatial via EmitterManager)
  public biomeGains!: Record<BiomeAmbienceChannel, GainNode>;
  public rainFilter!: BiquadFilterNode;
  public windFilter!: BiquadFilterNode;
  public windGain!: GainNode;
  public roomToneGain!: GainNode;
  public readonly emitters: EmitterManager;

  // Active sources
  private ambientSources = new Map<BiomeAmbienceChannel, AudioBufferSourceNode>();
  private roomToneSource: AudioBufferSourceNode | null = null;
  private roomToneKey: string | null = null;
  private roomToneRequestId = 0;
  private biomeDefs = new Map<string, BiomeDef>();
  private mapEmitterIds = new Set<string>();
  private windSource: AudioBufferSourceNode | null = null;
  private isRainNoise = false;
  private isWindNoise = false;
  private currentBiomeId: BiomeId = 'forest';
  private weatherSetting: WeatherSetting = StorageManager.get().weather;
  private isInteriorMap = false;
  /** The weather phase the rain sound is currently mixed for. */
  private rainPhase: WeatherPhase = 'clear';
  private windTimer: ReturnType<typeof setInterval> | null = null;

  // BGM Queue
  private bgmQueue: BgmTrack[] = [];
  private currentBgmIndex = -1;
  private currentBgmSource: AudioBufferSourceNode | null = null;
  private currentBgmGain: GainNode | null = null;
  private bgmTimer: any = null;
  private trackChangeListeners = new Set<(track: { title: string; artist: string } | null) => void>();

  private footstepBuffers = new Map<string, AudioBuffer>();

  // Scheduled chimes
  private activeChimes = new Map<number, ChimeHandle>();

  // Listeners teardown
  private unsubStorage: (() => void) | null = null;
  private unsubBiome: (() => void) | null = null;
  private unsubTeleport: (() => void) | null = null;
  private unsubMap: (() => void) | null = null;
  private unsubMapChanged: (() => void) | null = null;
  private gestureListenersAttached = false;
  private customAssetLoader: AssetLoader;

  constructor(providedCtx?: AudioContext, loader: AssetLoader = assetLoader) {
    this.customAssetLoader = loader;
    this.emitters = new EmitterManager(loader, 0.08, (worldX, nowMs) => {
      if (this.isInteriorMap) return 0;
      const outdoor = evaluateWeather(this.weatherSetting, false, nowMs, worldX);
      return evaluateWind(nowMs, worldX, windProfileForWeather(outdoor.phase), false).gust;
    });

    if (providedCtx) {
      this.initGraph(providedCtx);
    }

    this.attachGestureListeners();
    this.subscribeEvents();
  }

  public getContext(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtxClass =
        typeof window !== 'undefined'
          ? window.AudioContext || (window as any).webkitAudioContext
          : null;
      if (AudioCtxClass) {
        try {
          this.initGraph(new AudioCtxClass());
        } catch {
          return null;
        }
      } else {
        return null;
      }
    }
    return this.ctx;
  }

  public init(ctx?: AudioContext): void {
    if (ctx) {
      this.initGraph(ctx);
    } else {
      this.getContext();
    }
  }

  public resetForTest(mockCtx?: AudioContext): void {
    this.removeGestureListeners();
    if (this.unsubStorage) {
      this.unsubStorage();
      this.unsubStorage = null;
    }
    if (this.unsubBiome) {
      this.unsubBiome();
      this.unsubBiome = null;
    }
    if (this.unsubTeleport) {
      this.unsubTeleport();
      this.unsubTeleport = null;
    }
    if (this.unsubMap) {
      this.unsubMap();
      this.unsubMap = null;
    }
    if (this.unsubMapChanged) {
      this.unsubMapChanged();
      this.unsubMapChanged = null;
    }
    this.stopWindTimer();
    this.stopWindSource();
    this.emitters.destroy();
    this.mapEmitterIds.clear();
    this.stopRoomToneSource();
    this.biomeDefs.clear();
    this._unlocked = false;
    this._started = false;
    this.isRainNoise = false;
    this.isWindNoise = false;
    this.isInteriorMap = false;
    this.chimeBuffer = null;
    this.ambientSources.clear();
    this.footstepBuffers.clear();
    this.lastVolumes = { ...StorageManager.get().volumes };
    this.weatherSetting = StorageManager.get().weather;
    if (mockCtx) {
      this.initGraph(mockCtx);
    }
    this.attachGestureListeners();
    this.subscribeEvents();
  }

  private initGraph(ctx: AudioContext): void {
    this.ctx = ctx;

    // 1. Master gain
    const masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);

    // 2. 4 mixer sub-channels -> master
    const musicGain = ctx.createGain();
    musicGain.connect(masterGain);

    const playerMixerGain = ctx.createGain();
    playerMixerGain.connect(masterGain);

    const npcsMixerGain = ctx.createGain();
    npcsMixerGain.connect(masterGain);

    const weatherMixerGain = ctx.createGain();
    weatherMixerGain.connect(masterGain);

    const environmentMixerGain = ctx.createGain();
    environmentMixerGain.connect(masterGain);

    this.channels = {
      master: masterGain,
      music: musicGain,
      player: playerMixerGain,
      npcs: npcsMixerGain,
      weather: weatherMixerGain,
      environment: environmentMixerGain,
    };

    // Initialize mixer gains from StorageManager
    const initialVols = StorageManager.get().volumes;
    masterGain.gain.value = initialVols.master;
    musicGain.gain.value = initialVols.music;
    playerMixerGain.gain.value = initialVols.player;
    npcsMixerGain.gain.value = initialVols.npcs;
    weatherMixerGain.gain.value = initialVols.weather;
    environmentMixerGain.gain.value = initialVols.environment;
    this.lastVolumes = { ...initialVols };

    // 3. Global biome ambient gain nodes (campfire uses spatial EmitterManager)
    const forestGain = ctx.createGain();
    forestGain.connect(environmentMixerGain);

    const pubGain = ctx.createGain();
    pubGain.connect(environmentMixerGain);

    // Rain low-pass filter (900 Hz in pub, 20000 Hz otherwise)
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'lowpass';
    rainFilter.frequency.value = 20000;

    const rainBiomeGain = ctx.createGain();
    rainBiomeGain.connect(rainFilter);
    rainFilter.connect(weatherMixerGain);

    // Wind low-pass filter (750 Hz indoors / pub, 20000 Hz outdoors)
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 20000;

    const windGain = ctx.createGain();
    windGain.connect(windFilter);
    windFilter.connect(weatherMixerGain);

    const roomToneGain = ctx.createGain();
    roomToneGain.connect(npcsMixerGain);

    this.rainFilter = rainFilter;
    this.windFilter = windFilter;
    this.windGain = windGain;
    this.roomToneGain = roomToneGain;

    this.biomeGains = {
      forest: forestGain,
      rain: rainBiomeGain,
      pub: pubGain,
    };

    // Apply initial biome mix
    const initBiomeDef = this.resolveBiomeDef(this.currentBiomeId);
    const initMix = initBiomeDef
      ? initBiomeDef.ambience
      : zoneMix(
          this.currentBiomeId,
          this.customAssetLoader.getCatalog()?.biomes
        );
    const initOutdoor = evaluateWeather(this.weatherSetting, false);
    this.rainPhase = initOutdoor.phase;
    const initMuffled = this.isInteriorMap || initMix.rainFilterCutoff < 20000;
    const initWind = evaluateWind(Date.now(), 0, initOutdoor.windProfile, false);
    forestGain.gain.value = initMix.forest;
    rainBiomeGain.gain.value =
      RAIN_AUDIO_GAIN[initOutdoor.phase] * (initMuffled ? 0.35 : 1);
    pubGain.gain.value = initMix.pub;
    rainFilter.frequency.value =
      initMuffled
          ? 900
          : 20000;
    windGain.gain.value = this.targetWindGain(initWind.gust, initMuffled);
    windFilter.frequency.value = this.targetWindCutoff(initWind.gust, initMuffled);
    roomToneGain.gain.value = initBiomeDef?.roomTone ? 1 : 0;

    this.emitters.setContext(ctx, this.channels);

    // If context was passed in already running, start audio once
    if (ctx.state === 'running') {
      this.checkAndStartAudio();
    }
  }

  public isUnlocked(): boolean {
    return this._unlocked || this.ctx?.state === 'running';
  }

  public onUnlock(cb: () => void): () => void {
    this.unlockListeners.add(cb);
    return () => {
      this.unlockListeners.delete(cb);
    };
  }

  private notifyUnlock(): void {
    for (const cb of Array.from(this.unlockListeners)) {
      try {
        cb();
      } catch (err) {
        console.error('[AudioEngine] unlock listener error:', err);
      }
    }
  }

  private checkAndStartAudio(): void {
    if (this._started) return;
    if (this.ctx?.state === 'running') {
      this._started = true;
      this._unlocked = true;
      this.removeGestureListeners();
      this.notifyUnlock();
      this.startAmbientAndBgm();
    }
  }

  private attachGestureListeners(): void {
    if (typeof window === 'undefined' || this.gestureListenersAttached) return;
    this.gestureListenersAttached = true;

    const handleGesture = () => {
      this.unlock();
    };

    const events = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
    for (const evt of events) {
      window.addEventListener(evt, handleGesture, { capture: true });
    }
    (this as any)._removeGestures = () => {
      for (const evt of events) {
        window.removeEventListener(evt, handleGesture, { capture: true });
      }
      this.gestureListenersAttached = false;
    };
  }

  private removeGestureListeners(): void {
    if ((this as any)._removeGestures) {
      (this as any)._removeGestures();
      (this as any)._removeGestures = null;
    }
  }

  public async unlock(): Promise<boolean> {
    if (this._started && this.isUnlocked()) return true;

    try {
      const ctx = this.getContext();
      if (ctx && ctx.state === 'suspended' && ctx.resume) {
        await ctx.resume();
      }
      if (this.ctx?.state === 'running') {
        this.checkAndStartAudio();
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  /**
   * Tries to resume() without a gesture (for OBS / headless).
   */
  public async unlockNow(): Promise<boolean> {
    try {
      const ctx = this.getContext();
      if (ctx && ctx.resume) {
        await ctx.resume();
      }
      if (this.ctx?.state === 'running') {
        this.checkAndStartAudio();
        return true;
      }
    } catch {
      // Resume failed
    }
    return false;
  }

  private subscribeEvents(): void {
    this.unsubStorage = StorageManager.subscribe((prefs) => {
      this.applyVolumePrefs(prefs.volumes);
      if (prefs.weather !== this.weatherSetting) {
        this.setWeather(prefs.weather);
      }
    });

    this.unsubBiome = gameEvents.on('biomeChanged', ({ biome }) => {
      this.setBiome(biome);
    });

    this.unsubTeleport = gameEvents.on('teleported', () => {
      this.playSfx('teleport');
    });

    this.unsubMap = gameEvents.on('mapLoaded', ({ map }) => {
      void this.syncMapEmitters(map);
    });

    this.unsubMapChanged = gameEvents.on('mapChanged', ({ mapId }) => {
      this.setInterior(mapId === 'cabin');
    });
  }

  /**
   * Unregisters previous map emitters and registers campfires and emitter objects
   * from the newly loaded map.
   */
  public syncMapEmitters(map: MapEmittersSource | null | undefined): Promise<void> {
    for (const id of this.mapEmitterIds) {
      this.emitters.unregister(id);
    }
    this.mapEmitterIds.clear();

    if (!map) return Promise.resolve();

    const pending: Promise<void>[] = [];
    const catalog = this.customAssetLoader.getCatalog();
    for (const { id, spec } of mapEmittersFromParsedMap(map, catalog)) {
      this.mapEmitterIds.add(id);
      pending.push(this.emitters.register(id, spec));
    }
    return Promise.all(pending).then(() => undefined);
  }

  public setBiomeDefs(biomes: readonly BiomeDef[]): void {
    this.biomeDefs.clear();
    for (const b of biomes) {
      this.biomeDefs.set(b.id, b);
    }
  }

  public registerBiomeDef(biome: BiomeDef): void {
    this.biomeDefs.set(biome.id, biome);
  }

  public getRoomToneSource(): AudioBufferSourceNode | null {
    return this.roomToneSource;
  }

  private resolveBiomeDef(biomeId: BiomeId): BiomeDef | undefined {
    return (
      this.biomeDefs.get(biomeId) ??
      this.customAssetLoader.getCatalog()?.biomes?.find((b) => b.id === biomeId)
    );
  }

  private stopRoomToneSource(): void {
    this.roomToneRequestId++;
    if (this.roomToneSource) {
      try {
        this.roomToneSource.stop();
        this.roomToneSource.disconnect();
      } catch {}
      this.roomToneSource = null;
    }
    this.roomToneKey = null;
  }

  private startRoomToneSource(
    ctx: AudioContext,
    buffer: AudioBuffer,
    key: string
  ): void {
    if (this.roomToneSource) {
      try {
        this.roomToneSource.stop();
        this.roomToneSource.disconnect();
      } catch {}
      this.roomToneSource = null;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.roomToneGain);
    source.start(0);
    this.roomToneSource = source;
    this.roomToneKey = key;
  }

  private async ensureRoomToneSource(
    biomeId: BiomeId,
    roomTone: BiomeRoomTone
  ): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || !this.roomToneGain) return;

    const catalog = this.customAssetLoader.getCatalog();
    const catalogAsset = catalog?.assets?.find(
      (a) => a.id === `room_tone_${biomeId}` || a.id === 'walla'
    );
    const manifestAmbience = (
      this.customAssetLoader.getManifest()?.audio?.ambience as
        | Record<string, { src: string }>
        | undefined
    )?.walla?.src;
    const src = roomTone.src ?? catalogAsset?.emitter?.src ?? manifestAmbience;
    const nextKey = `${roomTone.kind}:${roomTone.liveliness}:${src ?? ''}`;

    if (this.roomToneSource && this.roomToneKey === nextKey) {
      return;
    }

    const reqId = ++this.roomToneRequestId;
    if (src) {
      let buffer: AudioBuffer | null = null;
      try {
        buffer = await this.customAssetLoader.loadAudioBuffer(ctx, src);
      } catch {
        buffer = null;
      }
      if (
        reqId !== this.roomToneRequestId ||
        this.ctx !== ctx ||
        this.currentBiomeId !== biomeId
      ) {
        return;
      }
      this.startRoomToneSource(
        ctx,
        buffer ?? createWallaBuffer(ctx, roomTone.liveliness),
        nextKey
      );
      return;
    }

    const buffer = createWallaBuffer(ctx, roomTone.liveliness);
    this.startRoomToneSource(ctx, buffer, nextKey);
  }

  public setVolume(channel: MixerChannel, value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.lastVolumes[channel] = clamped;
    if (!this.ctx || !this.channels) return;
    const gainNode = this.channels[channel];
    if (gainNode) {
      const now = this.ctx.currentTime;
      if (gainNode.gain.cancelScheduledValues) {
        gainNode.gain.cancelScheduledValues(now);
      }
      if (gainNode.gain.setValueAtTime) {
        gainNode.gain.setValueAtTime(gainNode.gain.value, now);
      }
      if (gainNode.gain.linearRampToValueAtTime) {
        gainNode.gain.linearRampToValueAtTime(clamped, now + 0.05); // 50 ms ramp
      } else {
        gainNode.gain.value = clamped;
      }
    }
  }

  private applyVolumePrefs(volumes: VolumePrefs): void {
    const keys: MixerChannel[] = ['master', 'music', 'player', 'npcs', 'weather', 'environment'];
    for (const key of keys) {
      if (volumes[key] !== this.lastVolumes[key]) {
        this.setVolume(key, volumes[key]);
      }
    }
  }

  /**
   * On biomeChanged, ramp each ambience channel gain and optional roomTone gain
   * with linearRampToValueAtTime over 1.5 s.
   */
  public setBiome(biome: BiomeId): void {
    this.currentBiomeId = biome;
    if (!this.ctx || !this.biomeGains) return;
    this.rainPhase = evaluateWeather(this.weatherSetting).phase;

    const biomeDef = this.resolveBiomeDef(biome);
    const mix = biomeDef
      ? biomeDef.ambience
      : zoneMix(biome, this.customAssetLoader.getCatalog()?.biomes);
    const now = this.ctx.currentTime;
    const rampEnd = now + BIOME_RAMP_SEC;

    const isMuffled = this.isInteriorMap || mix.rainFilterCutoff < 20000;
    const rainTarget =
      RAIN_AUDIO_GAIN[this.rainPhase] * (isMuffled ? 0.35 : 1);
    const rainCutoff =
      isMuffled ? 900 : 20000;

    const targets: [BiomeAmbienceChannel, number][] = [
      ['forest', mix.forest],
      ['rain', rainTarget],
      ['pub', mix.pub],
    ];

    for (const [ch, target] of targets) {
      rampAudioParam(this.biomeGains[ch]?.gain, target, now, rampEnd);
    }

    if (this.rainFilter) {
      rampAudioParam(this.rainFilter.frequency, rainCutoff, now, rampEnd);
    }

    this.updateWindAudio(Date.now(), isMuffled);

    const roomTone = biomeDef?.roomTone;
    if (this.roomToneGain) {
      rampAudioParam(this.roomToneGain.gain, roomTone ? 1 : 0, now, rampEnd);
    }
    if (roomTone) {
      void this.ensureRoomToneSource(biome, roomTone);
    }
  }

  /**
   * Global ambience loops: rain, forest, pub.
   * Campfire ambience is handled spatially per emitter via EmitterManager.
   * Null buffer fallbacks:
   * - rain: brown noise
   * - others: stay silent
   */
  public async startAmbience(): Promise<void> {
    const ctx = this.getContext();
    if (!ctx) return;

    let manifest = this.customAssetLoader.getManifest();
    if (!manifest) {
      manifest = await this.customAssetLoader.loadManifest().catch(() => null);
    }

    const channels: BiomeAmbienceChannel[] = ['rain', 'forest', 'pub'];

    for (const ch of channels) {
      if (this.ambientSources.has(ch)) continue;

      let buffer: AudioBuffer | null = null;
      try {
        buffer = await this.customAssetLoader.loadAudioBuffer(ctx, ch);
      } catch {
        buffer = null;
      }

      if (buffer) {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(this.biomeGains[ch]);
        source.start(0);
        this.ambientSources.set(ch, source);
      } else if (ch === 'rain') {
        // Rain fallback: brown noise
        const noiseBuffer = createBrownNoiseBuffer(ctx);
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer;
        source.loop = true;
        source.connect(this.biomeGains[ch]);
        source.start(0);
        this.ambientSources.set(ch, source);
        this.isRainNoise = true;
      }
      // campfire, forest, pub with null buffer stay silent
    }

    if (!this.windSource && this.windGain) {
      let windBuffer: AudioBuffer | null = null;
      try {
        windBuffer = await this.customAssetLoader.loadAudioBuffer(ctx, 'wind');
      } catch {
        windBuffer = null;
      }
      if (!windBuffer) {
        windBuffer = createWindBuffer(ctx);
        this.isWindNoise = true;
      }
      const source = ctx.createBufferSource();
      source.buffer = windBuffer;
      source.loop = true;
      source.connect(this.windGain);
      source.start(0);
      this.windSource = source;
    }

    this.updateWindAudio(Date.now());
    this.startWindTimer();
  }

  private stopWindSource(): void {
    if (this.windSource) {
      try {
        this.windSource.stop();
        this.windSource.disconnect();
      } catch {}
      this.windSource = null;
    }
  }

  private startWindTimer(): void {
    if (this.windTimer !== null) return;
    this.windTimer = setInterval(() => {
      const now = Date.now();
      // automatic weather changes on its own: remix the rain when it does
      if (evaluateWeather(this.weatherSetting, false, now).phase !== this.rainPhase) this.syncWeatherAudio(now);
      else this.updateWindAudio(now);
    }, WIND_UPDATE_INTERVAL_MS);
  }

  private stopWindTimer(): void {
    if (this.windTimer !== null) {
      clearInterval(this.windTimer);
      this.windTimer = null;
    }
  }

  private isCurrentZoneMuffled(): boolean {
    if (this.isInteriorMap) return true;
    const biomeDef = this.resolveBiomeDef(this.currentBiomeId);
    const mix = biomeDef
      ? biomeDef.ambience
      : zoneMix(this.currentBiomeId, this.customAssetLoader.getCatalog()?.biomes);
    return mix.rainFilterCutoff < 20000;
  }

  private targetWindGain(gust: number, isMuffled: boolean): number {
    if (gust <= 0.005) return 0;
    const peak = isMuffled ? 0.22 : 0.55;
    return Math.max(0, Math.min(peak, gust * peak));
  }

  private targetWindCutoff(gust: number, isMuffled: boolean): number {
    if (isMuffled) {
      return Math.round(460 + gust * (WIND_MUFFLED_LOWPASS_HZ - 460));
    }
    return Math.round(950 + gust * 2600);
  }

  /**
   * Ramps the wind sound effect to follow the pure wall-clock occasional gust envelope
   * at the listener's world X position (muffled indoors, expressive whoosh outdoors).
   */
  public updateWindAudio(nowMs = Date.now(), isMuffled = this.isCurrentZoneMuffled()): void {
    if (!this.ctx || !this.windGain) return;
    const listenerX = this.emitters.getLastListener()?.x ?? 0;
    const outdoor = evaluateWeather(this.weatherSetting, false, nowMs, listenerX);
    const profile = windProfileForWeather(outdoor.phase);
    const wind = evaluateWind(nowMs, listenerX, profile, false);

    const now = this.ctx.currentTime;
    const rampEnd = now + WIND_RAMP_SEC;
    rampAudioParam(this.windGain.gain, this.targetWindGain(wind.gust, isMuffled), now, rampEnd);
    if (this.windFilter) {
      rampAudioParam(this.windFilter.frequency, this.targetWindCutoff(wind.gust, isMuffled), now, rampEnd);
    }
    this.emitters.refreshWindEmitters(nowMs);
  }

  public syncWeatherAudio(nowMs = Date.now()): void {
    if (!this.ctx || !this.biomeGains) return;
    this.rainPhase = evaluateWeather(this.weatherSetting, false, nowMs).phase;
    const biomeDef = this.resolveBiomeDef(this.currentBiomeId);
    const mix = biomeDef
      ? biomeDef.ambience
      : zoneMix(this.currentBiomeId, this.customAssetLoader.getCatalog()?.biomes);
    const isMuffled = this.isInteriorMap || mix.rainFilterCutoff < 20000;
    const now = this.ctx.currentTime;
    const rampEnd = now + BIOME_RAMP_SEC;
    const rainTarget =
      RAIN_AUDIO_GAIN[this.rainPhase] * (isMuffled ? 0.35 : 1);
    const rainCutoff =
      isMuffled ? 900 : 20000;
    rampAudioParam(this.biomeGains.rain?.gain, rainTarget, now, rampEnd);
    if (this.rainFilter) {
      rampAudioParam(this.rainFilter.frequency, rainCutoff, now, rampEnd);
    }
    this.updateWindAudio(nowMs, isMuffled);
  }

  public setWeather(setting: WeatherSetting, nowMs = Date.now()): void {
    this.weatherSetting = setting;
    this.syncWeatherAudio(nowMs);
  }

  public setInterior(isInterior: boolean, nowMs = Date.now()): void {
    if (this.isInteriorMap === isInterior) return;
    this.isInteriorMap = isInterior;
    this.syncWeatherAudio(nowMs);
  }

  public getRainSource(): AudioBufferSourceNode | undefined {
    return this.ambientSources.get('rain');
  }

  public isRainNoiseSource(): boolean {
    return this.isRainNoise;
  }

  public getWindSource(): AudioBufferSourceNode | null {
    return this.windSource;
  }

  public isWindNoiseSource(): boolean {
    return this.isWindNoise;
  }

  /**
   * Preloads the Pomodoro chime buffer so scheduleChime can stay synchronous.
   */
  public async preloadChime(): Promise<void> {
    const ctx = this.getContext();
    if (!ctx) return;

    let manifest = this.customAssetLoader.getManifest();
    if (!manifest) {
      manifest = await this.customAssetLoader.loadManifest().catch(() => null);
    }

    try {
      this.chimeBuffer = await this.customAssetLoader.loadAudioBuffer(ctx, 'pomo_chime');
    } catch {
      this.chimeBuffer = null;
    }
  }

  /**
   * BGM Queue with 3 s crossfade looping the list.
   */
  /**
   * A copy of everything that reaches the speakers, for recording. `input` takes extra sound (a music track) that is
   * both heard and recorded. Call `release` when done.
   */
  public createCaptureStream(): { stream: MediaStream; input: AudioNode; ctx: AudioContext; release: () => void } | null {
    const ctx = this.getContext();
    const master = this.channels?.master;
    if (!ctx || !master || typeof ctx.createMediaStreamDestination !== 'function') return null;
    const tap = ctx.createMediaStreamDestination();
    master.connect(tap);
    return {
      stream: tap.stream,
      input: master,
      ctx,
      release: () => master.disconnect(tap),
    };
  }

  public currentTrack(): { title: string; artist: string } | null {
    if (this.currentBgmIndex >= 0 && this.currentBgmIndex < this.bgmQueue.length) {
      const track = this.bgmQueue[this.currentBgmIndex];
      return { title: track.title, artist: track.artist };
    }
    return null;
  }

  public onTrackChange(
    cb: (track: { title: string; artist: string } | null) => void
  ): () => void {
    this.trackChangeListeners.add(cb);
    return () => {
      this.trackChangeListeners.delete(cb);
    };
  }

  private notifyTrackChange(): void {
    const track = this.currentTrack();
    for (const cb of Array.from(this.trackChangeListeners)) {
      try {
        cb(track);
      } catch (err) {
        console.error('[AudioEngine] trackChange error:', err);
      }
    }
  }

  public async startBgm(queue?: BgmTrack[]): Promise<void> {
    const ctx = this.getContext();
    if (!ctx) return;
    if (queue) {
      this.bgmQueue = queue;
    } else {
      let manifest = this.customAssetLoader.getManifest();
      if (!manifest) {
        manifest = await this.customAssetLoader.loadManifest().catch(() => null);
      }
      this.bgmQueue = (manifest?.audio?.bgm as BgmTrack[]) || [];
    }

    if (this.bgmQueue.length === 0) return;
    await this.playNextBgm(0);
  }

  private async playNextBgm(index: number, skipCount = 0): Promise<void> {
    const ctx = this.getContext();
    if (!ctx || this.bgmQueue.length === 0) return;

    if (skipCount >= this.bgmQueue.length) {
      this.currentBgmIndex = -1;
      this.notifyTrackChange();
      return;
    }

    const targetIndex = index % this.bgmQueue.length;
    const track = this.bgmQueue[targetIndex];

    let buffer: AudioBuffer | null = null;
    try {
      buffer = await this.customAssetLoader.loadAudioBuffer(ctx, track.id);
    } catch {
      buffer = null;
    }

    if (!buffer) {
      // Missing BGM stays silent: skip to next track and continue queue
      return this.playNextBgm(index + 1, skipCount + 1);
    }

    this.currentBgmIndex = targetIndex;
    this.notifyTrackChange();

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    source.connect(gain);
    gain.connect(this.channels.music);

    const now = ctx.currentTime;
    const duration = buffer.duration || 60;
    const fadeSec = Math.min(3.0, duration / 2);

    // Fade in
    if (gain.gain.setValueAtTime) {
      gain.gain.setValueAtTime(0, now);
      if (gain.gain.linearRampToValueAtTime) {
        gain.gain.linearRampToValueAtTime(1, now + fadeSec);
      }
    }
    source.start(now);

    // Fade out previous
    if (this.currentBgmGain && this.currentBgmSource) {
      const prevGain = this.currentBgmGain;
      const prevSource = this.currentBgmSource;
      if (prevGain.gain.setValueAtTime) {
        prevGain.gain.setValueAtTime(prevGain.gain.value, now);
        if (prevGain.gain.linearRampToValueAtTime) {
          prevGain.gain.linearRampToValueAtTime(0, now + fadeSec);
        }
      }
      try {
        prevSource.stop(now + fadeSec);
      } catch {}
    }

    this.currentBgmSource = source;
    this.currentBgmGain = gain;

    // Schedule next track crossfade at (now + duration - fadeSec)
    const playNextAtMs = Math.max(100, (duration - fadeSec) * 1000);
    if (this.bgmTimer) {
      clearTimeout(this.bgmTimer);
    }
    this.bgmTimer = setTimeout(() => {
      this.playNextBgm(this.currentBgmIndex + 1);
    }, playNextAtMs);
  }

  private startAmbientAndBgm(): void {
    this.startAmbience().catch((err) => console.warn('Ambience start error:', err));
    this.startBgm().catch((err) => console.warn('BGM start error:', err));
    this.preloadChime().catch((err) => console.warn('Chime preload error:', err));
    const initRoomTone = this.resolveBiomeDef(this.currentBiomeId)?.roomTone;
    if (initRoomTone) {
      this.ensureRoomToneSource(this.currentBiomeId, initRoomTone).catch((err) =>
        console.warn('RoomTone start error:', err)
      );
    }
  }

  /**
   * Scheduled chime:
   * computes when = ctx.currentTime + max(0, (atMs - Date.now())/1000), so it plays even in hidden tabs.
   * Uses preloaded chimeBuffer when available, falling back to gentle synth wind-chime.
   */
  public scheduleChime(atMs: number): ChimeHandle {
    const ctx = this.getContext();
    const id = nextChimeId++;
    if (!ctx) {
      return { id, when: atMs, stop: () => {} };
    }

    const delaySec = Math.max(0, (atMs - Date.now()) / 1000);
    const when = ctx.currentTime + delaySec;

    let stopped = false;
    let sourceNode: AudioBufferSourceNode | null = null;
    let synthHandle: SynthHandle | null = null;

    if (this.chimeBuffer) {
      sourceNode = ctx.createBufferSource();
      sourceNode.buffer = this.chimeBuffer;
      sourceNode.connect(this.channels?.master ?? ctx.destination);
      sourceNode.start(when);
    } else {
      // Synth fallback: gentle sine/triangle wind-chime
      synthHandle = synthesizeWindChime(ctx, this.channels?.master ?? ctx.destination, when);
    }

    const handle: ChimeHandle = {
      id,
      when,
      stop: () => {
        if (stopped) return;
        stopped = true;
        if (sourceNode) {
          try {
            sourceNode.stop();
            sourceNode.disconnect();
          } catch {}
        }
        if (synthHandle) {
          synthHandle.stop();
        }
        this.activeChimes.delete(id);
      },
    };

    this.activeChimes.set(id, handle);
    return handle;
  }

  public cancelChime(handle: ChimeHandle | number): void {
    if (typeof handle === 'number') {
      const active = this.activeChimes.get(handle);
      active?.stop();
    } else if (handle && typeof handle.stop === 'function') {
      handle.stop();
    }
  }

  /**
   * SFX playback (teleport, pomo_chime).
   */
  /** Plays one footstep or jump landing on the player channel; silent until audio is unlocked. */
  public playFootstep(surface: FootstepSurface, landing = false, muffled = false): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const key = landing ? `${surface}:land` : surface;
    let buffer = this.footstepBuffers.get(key);
    if (!buffer) {
      buffer = createFootstepBuffer(ctx, surface, landing);
      this.footstepBuffers.set(key, buffer);
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (source.playbackRate) {
      // Vary the pitch so repeated steps don't sound mechanical
      // a step among leaves is duller and softer
      source.playbackRate.value = (0.9 + Math.random() * 0.2) * (muffled ? 0.8 : 1);
    }
    const gain = ctx.createGain();
    gain.gain.value = (landing ? 0.5 : 0.35) * (muffled ? 0.55 : 1);
    source.connect(gain);
    gain.connect(this.channels.player);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  /** Plays getting into the water (`small` wading, `big` jumping in) or climbing out of it, on the player channel. */
  public playSplash(kind: 'small' | 'big' | 'exit' = 'small'): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const key = `splash:${kind}`;
    let buffer = this.footstepBuffers.get(key);
    if (!buffer) {
      buffer = kind === 'exit' ? createWaterExitBuffer(ctx) : createSplashBuffer(ctx, kind === 'big');
      this.footstepBuffers.set(key, buffer);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (source.playbackRate) {
      source.playbackRate.value = 0.9 + Math.random() * 0.2;
    }
    const gain = ctx.createGain();
    gain.gain.value = { small: 0.4, big: 0.6, exit: 0.42 }[kind];
    source.connect(gain);
    gain.connect(this.channels.player);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  /** One clap of thunder (loudness 0..1); muffled when heard from indoors. Silent until audio is unlocked. */
  public playThunder(loudness: number, rumbleSec = 3, muffled = false): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const buffer = createThunderBuffer(ctx, Math.max(1.5, Math.min(6, rumbleSec)));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, loudness)) * (muffled ? 0.55 : 1.1);
    source.connect(gain);
    gain.connect(this.channels.weather);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  /** Plays one brush through foliage on the environment channel; silent until audio is unlocked. */
  public playRustle(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    let buffer = this.footstepBuffers.get('rustle');
    if (!buffer) {
      buffer = createBushRustleBuffer(ctx);
      this.footstepBuffers.set('rustle', buffer);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (source.playbackRate) source.playbackRate.value = 0.85 + Math.random() * 0.3;
    const gain = ctx.createGain();
    gain.gain.value = 0.4;
    source.connect(gain);
    gain.connect(this.channels.environment);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  /** One chirp or hoot on the npcs channel; silent until audio is unlocked. */
  public playBirdCall(call: 'chirp' | 'hoot', loudness: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    let buffer = this.footstepBuffers.get(call);
    if (!buffer) {
      buffer = createBirdCallBuffer(ctx, call);
      this.footstepBuffers.set(call, buffer);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (source.playbackRate) source.playbackRate.value = 0.92 + Math.random() * 0.16;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, loudness)) * 0.3;
    source.connect(gain);
    gain.connect(this.channels.npcs);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  public async playSfx(name: 'teleport' | 'pomo_chime'): Promise<void> {
    const ctx = this.getContext();
    if (!ctx) return;

    let buffer: AudioBuffer | null = null;
    if (name === 'pomo_chime' && this.chimeBuffer) {
      buffer = this.chimeBuffer;
    } else {
      try {
        buffer = await this.customAssetLoader.loadAudioBuffer(ctx, name);
      } catch {
        buffer = null;
      }
    }

    const dest = this.channels?.master ?? ctx.destination;

    if (buffer) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(dest);
      source.start(0);
    } else if (name === 'teleport') {
      // Soft arpeggio synth fallback
      synthesizeTeleportArpeggio(ctx, dest);
    } else if (name === 'pomo_chime') {
      synthesizeWindChime(ctx, dest, ctx.currentTime);
    }
  }

  public destroy(): void {
    this.removeGestureListeners();
    if (this.unsubStorage) this.unsubStorage();
    if (this.unsubBiome) this.unsubBiome();
    if (this.unsubTeleport) this.unsubTeleport();
    if (this.unsubMap) this.unsubMap();
    if (this.unsubMapChanged) this.unsubMapChanged();
    this.stopWindTimer();
    this.stopWindSource();
    if (this.bgmTimer) clearTimeout(this.bgmTimer);
    this.emitters.destroy();
    this.mapEmitterIds.clear();

    for (const chime of this.activeChimes.values()) {
      chime.stop();
    }
    this.activeChimes.clear();

    for (const src of this.ambientSources.values()) {
      try {
        src.stop();
        src.disconnect();
      } catch {}
    }
    this.ambientSources.clear();
    this.stopRoomToneSource();
    this.biomeDefs.clear();

    if (this.currentBgmSource) {
      try {
        this.currentBgmSource.stop();
        this.currentBgmSource.disconnect();
      } catch {}
    }

    this.chimeBuffer = null;
    this._started = false;
  }
}

export const audioEngine = new AudioEngine();
