import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AssetDef, BiomeDef } from '@lofi/shared';
import { AudioEngine } from './AudioEngine';
import { gameEvents } from '../engine/events';
import { AssetLoader } from '../engine/assets/AssetLoader';
import { createMockAudioContext } from './mockAudioContext';
import { StorageManager } from '../systems/StorageManager';

describe('AudioEngine', () => {
  let engine: AudioEngine;
  let mockCtx: any;
  let mockLoader: AssetLoader;

  beforeEach(() => {
    localStorage.clear();
    StorageManager.reset();
    mockCtx = createMockAudioContext(10);
    mockLoader = new AssetLoader();
    engine = new AudioEngine(mockCtx, mockLoader);
  });

  afterEach(() => {
    engine.destroy();
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // Test (mocked AudioContext, currentTime=10, Date.now()=1000): scheduleChime(61000) starts at when = 70; a past atMs starts at currentTime; cancelChime stops it.
  it('(mocked AudioContext, currentTime=10, Date.now()=1000): scheduleChime(61000) starts at when = 70; a past atMs starts at currentTime; cancelChime stops it', () => {
    mockCtx.currentTime = 10;
    const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(1000);

    // 1. Future chime at 61000 ms: delay is (61000 - 1000) / 1000 = 60 s -> when = 10 + 60 = 70
    const handleFuture = engine.scheduleChime(61000);
    expect(handleFuture.when).toBe(70);

    // With synth fallback: 4 oscillators created for handleFuture
    const futureOscs = mockCtx.createOscillator.mock.results.slice(0, 4).map((r: any) => r.value);
    expect(futureOscs.length).toBe(4);
    for (const osc of futureOscs) {
      expect(osc.start).toHaveBeenCalled();
      expect(osc.start.mock.calls[0][0]).toBeGreaterThanOrEqual(70);
    }

    // 2. Past chime at 500 ms (less than Date.now() = 1000): when = currentTime = 10
    const handlePast = engine.scheduleChime(500);
    expect(handlePast.when).toBe(10);

    const pastOscs = mockCtx.createOscillator.mock.results.slice(4, 8).map((r: any) => r.value);
    expect(pastOscs.length).toBe(4);
    for (const osc of pastOscs) {
      expect(osc.start).toHaveBeenCalled();
      expect(osc.start.mock.calls[0][0]).toBeGreaterThanOrEqual(10);
      expect(osc.start.mock.calls[0][0]).toBeLessThan(70);
    }

    // 3. cancelChime stops future chime oscillators immediately and leaves past chime unaffected
    const futureStopsBefore = futureOscs.map((osc: any) => osc.stop.mock.calls.length);
    const pastStopsBefore = pastOscs.map((osc: any) => osc.stop.mock.calls.length);

    engine.cancelChime(handleFuture);

    // Check every oscillator of that chime was stopped immediately with no arguments
    for (let i = 0; i < futureOscs.length; i++) {
      const osc = futureOscs[i];
      expect(osc.stop.mock.calls.length).toBeGreaterThan(futureStopsBefore[i]);
      expect(osc.stop.mock.calls.at(-1)).toEqual([]);
    }

    // Check past chime oscillators were NOT stopped by cancelling the future one
    for (let i = 0; i < pastOscs.length; i++) {
      const osc = pastOscs[i];
      expect(osc.stop.mock.calls.length).toBe(pastStopsBefore[i]);
    }

    dateSpy.mockRestore();
  });

  it('scheduleChime uses non-null chime buffer and starts buffer source at when', () => {
    mockCtx.currentTime = 10;
    const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(1000);

    const mockBuffer = { duration: 2 } as AudioBuffer;
    engine.chimeBuffer = mockBuffer;

    const handle = engine.scheduleChime(15000); // (15000 - 1000) / 1000 = 14s -> when = 24
    expect(handle.when).toBe(24);

    const bufferSources = mockCtx.createBufferSource.mock.results.map((r: any) => r.value);
    const chimeSource = bufferSources.at(-1);
    expect(chimeSource).toBeDefined();
    expect(chimeSource.buffer).toBe(mockBuffer);
    expect(chimeSource.start).toHaveBeenCalledWith(24);

    const stopsBefore = chimeSource.stop.mock.calls.length;
    engine.cancelChime(handle);
    expect(chimeSource.stop.mock.calls.length).toBeGreaterThan(stopsBefore);
    expect(chimeSource.stop.mock.calls.at(-1)).toEqual([]);

    dateSpy.mockRestore();
  });

  it('scheduleChime falls back to synth wind-chime when chime buffer is null', () => {
    mockCtx.currentTime = 10;
    const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(1000);

    engine.chimeBuffer = null;
    const oscCountBefore = mockCtx.createOscillator.mock.calls.length;

    const handle = engine.scheduleChime(15000);
    expect(handle.when).toBe(24);
    expect(mockCtx.createOscillator.mock.calls.length).toBe(oscCountBefore + 4);

    dateSpy.mockRestore();
  });

  // Acceptance criterion:
  // Test: biomeChanged to pub ramps each channel with end time currentTime + 1.5.
  // Existing AudioEngine tests pass or are updated (global campfire zone gain is removed).
  it('biomeChanged to pub ramps each channel with end time currentTime + 1.5', () => {
    mockCtx.currentTime = 12.0;
    const expectedEnd = 12.0 + 1.5; // 13.5

    // Global campfire zone gain is removed (campfires use spatial EmitterManager)
    expect((engine.biomeGains as any).campfire).toBeUndefined();

    // Emit biomeChanged to pub
    engine.setWeather('downpour');
    (engine.biomeGains.rain.gain.linearRampToValueAtTime as any).mockClear();
    gameEvents.emit('biomeChanged', { biome: 'pub' });

    // Pub mix: pub 1, rain 0.35 through a 900 Hz low-pass, forest 0
    expect(engine.biomeGains.pub.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, expectedEnd);
    expect(engine.biomeGains.rain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.35, expectedEnd);
    expect(engine.biomeGains.forest.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expectedEnd);

    // Rain low-pass filter frequency ramped to 900 Hz
    expect(engine.rainFilter.frequency.linearRampToValueAtTime).toHaveBeenCalledWith(900, expectedEnd);
  });

  // Acceptance criterion:
  it('rain volume follows the weather, not the biome', () => {
    mockCtx.currentTime = 3;
    const ramp = engine.biomeGains.rain.gain.linearRampToValueAtTime as any;

    engine.setWeather('clear');
    ramp.mockClear();
    engine.setBiome('lake');
    expect(ramp).toHaveBeenLastCalledWith(0, 4.5);

    engine.setWeather('downpour');
    ramp.mockClear();
    engine.setBiome('forest');
    expect(ramp).toHaveBeenLastCalledWith(1, 4.5);
  });

  // Test: a null rain buffer creates a noise source.
  it('a null rain buffer creates a noise source', async () => {
    // mockLoader returns null for 'rain'
    vi.spyOn(mockLoader, 'loadAudioBuffer').mockResolvedValue(null);

    await engine.startAmbience();

    expect(engine.isRainNoiseSource()).toBe(true);
    const rainSource = engine.getRainSource();
    expect(rainSource).toBeDefined();
    expect(rainSource?.buffer).toBeDefined();
    expect(rainSource?.loop).toBe(true);
    expect(rainSource?.start).toHaveBeenCalledWith(0);
    expect(mockCtx.createBuffer).toHaveBeenCalled();
  });

  it('unlockNow tries resume without a gesture', async () => {
    mockCtx.state = 'suspended';
    expect(engine.isUnlocked()).toBe(false);

    const unlocked = await engine.unlockNow();
    expect(unlocked).toBe(true);
    expect(mockCtx.resume).toHaveBeenCalled();
    expect(engine.isUnlocked()).toBe(true);
  });

  it('teleported event triggers teleport sfx', async () => {
    const playSfxSpy = vi.spyOn(engine, 'playSfx');
    gameEvents.emit('teleported', { x: 100, y: 200 });

    expect(playSfxSpy).toHaveBeenCalledWith('teleport');
  });

  it('volume slider ramp applies with 50 ms ramp', () => {
    mockCtx.currentTime = 20.0;
    engine.setVolume('master', 0.45);

    expect(engine.channels.master.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.45,
      20.0 + 0.05
    );
  });

  // Acceptance criterion:
  // AudioEngine creates the channel and applies pref changes (test with mock context).
  it('AudioEngine creates the npcs channel and applies pref changes (test with mock context)', () => {
    expect(engine.channels.npcs).toBeDefined();
    expect(engine.channels.npcs.gain.value).toBe(0.5);
    expect(engine.channels.npcs.connect).toHaveBeenCalledWith(engine.channels.master);

    mockCtx.currentTime = 15.0;
    StorageManager.update({ volumes: { npcs: 0.25 } });

    expect(engine.channels.npcs.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.25,
      15.0 + 0.05
    );
    expect(engine.channels.master.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

    mockCtx.currentTime = 20.0;
    engine.setVolume('npcs', 0.8);
    expect(engine.channels.npcs.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.8,
      20.0 + 0.05
    );
  });

  it('BGM loops queue order with crossfade and notifies onTrackChange', async () => {
    const tracks = [
      { id: 'track_1', title: 'Song 1', artist: 'Artist 1' },
      { id: 'track_2', title: 'Song 2', artist: 'Artist 2' },
    ];

    const mockBuffer1 = {
      duration: 10,
    } as AudioBuffer;

    vi.spyOn(mockLoader, 'loadAudioBuffer').mockResolvedValue(mockBuffer1);

    const trackChanges: any[] = [];
    engine.onTrackChange((t) => trackChanges.push(t));

    await engine.startBgm(tracks);

    expect(engine.currentTrack()).toEqual({ title: 'Song 1', artist: 'Artist 1' });
    expect(trackChanges).toContainEqual({ title: 'Song 1', artist: 'Artist 1' });
  });

  it('BGM skips missing tracks and starts the first present one', async () => {
    const tracks = [
      { id: 'missing_track', title: 'Missing Song', artist: 'Nobody' },
      { id: 'present_track', title: 'Present Song', artist: 'Somebody' },
    ];

    const mockBuffer = { duration: 60 } as AudioBuffer;
    vi.spyOn(mockLoader, 'loadAudioBuffer').mockImplementation(async (_ctx, id) => {
      if (id === 'present_track') return mockBuffer;
      return null;
    });

    await engine.startBgm(tracks);

    expect(engine.currentTrack()).toEqual({ title: 'Present Song', artist: 'Somebody' });

    const bufferSources = mockCtx.createBufferSource.mock.results.map((r: any) => r.value);
    const bgmSource = bufferSources.find((s: any) => s.buffer === mockBuffer);
    expect(bgmSource).toBeDefined();
    expect(bgmSource?.start).toHaveBeenCalled();
  });

  it('BGM handles all missing tracks without throwing or playing', async () => {
    const tracks = [
      { id: 'missing_1', title: 'Missing 1', artist: 'Nobody' },
      { id: 'missing_2', title: 'Missing 2', artist: 'Nobody' },
    ];

    vi.spyOn(mockLoader, 'loadAudioBuffer').mockResolvedValue(null);

    await engine.startBgm(tracks);

    expect(engine.currentTrack()).toBeNull();
  });

  // Acceptance criterion:
  // "Moving the listener changes the mocked gain/pan node values."
  it('Moving the listener changes the mocked gain/pan node values', async () => {
    const mockBuffer = { duration: 10 } as AudioBuffer;
    await engine.emitters.register('fire_1', {
      x: 300,
      y: 100,
      channel: 'environment',
      radius: 200,
      falloff: 1.5,
      volume: 0.8,
      maxPan: 0.6,
      buffer: mockBuffer,
    });

    const handle = engine.emitters.get('fire_1')!;
    expect(handle).toBeDefined();
    expect(handle.gainNode).not.toBeNull();
    expect(handle.pannerNode).not.toBeNull();
    expect(handle.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.environment);

    // Listener at emitter position -> gain = 0.8, pan = 0
    mockCtx.currentTime = 1.0;
    engine.emitters.updateListener(300, 100);
    expect(handle.gainNode!.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      0.8,
      expect.closeTo(1.08, 5)
    );
    expect(handle.pannerNode!.pan.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      0,
      expect.closeTo(1.08, 5)
    );
    expect(handle.gainNode!.gain.value).toBeCloseTo(0.8, 5);
    expect(handle.pannerNode!.pan.value).toBe(0);

    // Listener to the left of emitter (emitter is to the right -> positive pan, reduced gain)
    mockCtx.currentTime = 2.0;
    engine.emitters.updateListener(200, 100);
    const rightGain = handle.gainNode!.gain.value;
    const rightPan = handle.pannerNode!.pan.value;
    expect(rightGain).toBeGreaterThan(0);
    expect(rightGain).toBeLessThan(0.8);
    expect(rightPan).toBeGreaterThan(0);
    expect(rightPan).toBeLessThanOrEqual(0.6);

    // Listener to the right of emitter (emitter is to the left -> negative pan)
    mockCtx.currentTime = 3.0;
    engine.emitters.updateListener(400, 100);
    expect(handle.pannerNode!.pan.value).toBeLessThan(0);
    expect(handle.pannerNode!.pan.value).toBeCloseTo(-rightPan, 5);

    // Listener outside radius -> gain = 0
    mockCtx.currentTime = 4.0;
    engine.emitters.updateListener(600, 100);
    expect(handle.gainNode!.gain.value).toBe(0);
  });

  it('routes emitters to environment, environment, and npcs channels and applies variation', async () => {
    const mockBuffer = { duration: 12 } as AudioBuffer;

    await engine.emitters.register('e_campfire', {
      x: 0,
      y: 0,
      channel: 'environment',
      radius: 200,
      buffer: mockBuffer,
    });
    await engine.emitters.register('e_ambience', {
      x: 100,
      y: 0,
      channel: 'environment',
      radius: 200,
      buffer: mockBuffer,
    });
    await engine.emitters.register('e_chatter', {
      x: 200,
      y: 0,
      channel: 'npcs',
      radius: 200,
      buffer: mockBuffer,
    });

    const cf = engine.emitters.get('e_campfire')!;
    const amb = engine.emitters.get('e_ambience')!;
    const chat = engine.emitters.get('e_chatter')!;

    expect(cf.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.environment);
    expect(amb.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.environment);
    expect(chat.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.npcs);

    expect(cf.source!.loop).toBe(true);
    expect(cf.source!.playbackRate.value).not.toBe(amb.source!.playbackRate.value);
    expect(cf.source!.start).toHaveBeenCalledWith(0, expect.any(Number));
  });

  // Acceptance criterion:
  // "Updates run from a timer, not the ticker (test via fake timers)."
  it('Updates run from a timer, not the ticker (test via fake timers)', async () => {
    vi.useFakeTimers();
    try {
      const mockBuffer = { duration: 8 } as AudioBuffer;
      await engine.emitters.register('timed_emitter', {
        x: 300,
        y: 100,
        channel: 'environment',
        radius: 200,
        buffer: mockBuffer,
      });

      const pos = { x: 300, y: 100 };
      const updateSpy = vi.spyOn(engine.emitters, 'updateListener');

      engine.emitters.startTracking(() => pos, 100);
      expect(updateSpy).not.toHaveBeenCalled();

      pos.x = 200;
      vi.advanceTimersByTime(99);
      expect(updateSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy).toHaveBeenLastCalledWith(200, 100);

      const handle = engine.emitters.get('timed_emitter')!;
      expect(handle.pannerNode!.pan.value).toBeGreaterThan(0);

      pos.x = 400;
      vi.advanceTimersByTime(100);
      expect(updateSpy).toHaveBeenCalledTimes(2);
      expect(handle.pannerNode!.pan.value).toBeLessThan(0);

      engine.emitters.stopTracking();
      vi.advanceTimersByTime(500);
      expect(updateSpy).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('registers map campfires and emitter objects, synthesizes campfire crackle if no file, and unregisters on map reload', async () => {
    const loadSpy = vi.spyOn(mockLoader, 'loadAudioBuffer').mockResolvedValue(null);

    await engine.startAmbience();
    // Global campfire loop is not loaded by startAmbience
    expect(loadSpy).not.toHaveBeenCalledWith(mockCtx, 'campfire');

    // Load map 1 with missing files -> the campfire crackles (synth), the loop emitter stays silent
    const sourcesBefore = mockCtx.createBufferSource.mock.calls.length;
    await engine.syncMapEmitters({
      tileWidth: 32,
      tileHeight: 32,
      campfires: [{ id: 40, name: 'campfire_clearing', x: 64, y: 64 }],
      emitters: [
        {
          id: 50,
          name: 'record_player',
          x: 128,
          y: 64,
          kind: 'loop',
          channel: 'environment',
          src: 'vinyl',
          radius: 160,
        },
      ],
    });

    expect(engine.emitters.has('campfire_clearing')).toBe(true);
    expect(engine.emitters.has('record_player')).toBe(true);
    expect(mockCtx.createBufferSource.mock.calls.length).toBe(sourcesBefore + 1);
    expect(engine.emitters.get('campfire_clearing')!.source).not.toBeNull();
    expect(engine.emitters.get('record_player')!.source).toBeNull();

    // Reload map 2 with a real mock buffer -> old map emitters unregister and stop
    const mockBuffer = { duration: 10 } as AudioBuffer;
    loadSpy.mockResolvedValue(mockBuffer);

    await engine.syncMapEmitters({
      tileWidth: 32,
      tileHeight: 32,
      campfires: [{ id: 41, name: 'campfire_pub', x: 320, y: 320 }],
      emitters: [],
    });

    expect(engine.emitters.has('campfire_clearing')).toBe(false);
    expect(engine.emitters.has('record_player')).toBe(false);
    expect(engine.emitters.has('campfire_pub')).toBe(true);

    const pubFire = engine.emitters.get('campfire_pub')!;
    const pubSource = pubFire.source!;
    expect(pubSource).not.toBeNull();

    // Reloading map 3 unregisters campfire_pub and stops its source
    await engine.syncMapEmitters({
      tileWidth: 32,
      tileHeight: 32,
      campfires: [],
      emitters: [],
    });

    expect(engine.emitters.has('campfire_pub')).toBe(false);
    expect(pubSource.stop).toHaveBeenCalled();
    expect(pubFire.source).toBeNull();
    expect(pubFire.gainNode).toBeNull();
  });

  // Acceptance criterion:
  // "A record-player emitter routes to ambience and not to the music channel (graph test)."
  it('A record-player emitter routes to ambience and not to the music channel (graph test)', async () => {
    const recordPlayerAsset: AssetDef = {
      schemaVersion: 1,
      id: 'record_player',
      name: 'Record Player',
      category: 'prop',
      visual: { kind: 'procedural', generator: 'recordPlayer' },
      baseY: 24,
      size: { w: 32, h: 32 },
      emitter: {
        kind: 'crackle',
        radius: 200,
        falloff: 1.5,
        volume: 0.7,
        pan: 0.5,
        variation: { offset: 0.5, pitch: 0.04 },
      },
    };

    mockLoader.setCatalog({
      assets: [recordPlayerAsset],
      biomes: [],
      achievements: [],
      diagnostics: [],
    });

    await engine.syncMapEmitters({
      tileWidth: 32,
      tileHeight: 32,
      props: [
        {
          id: 88,
          name: 'pub_record_player',
          x: 160,
          y: 160,
          assetId: 'record_player',
        },
      ],
    });

    const handle = engine.emitters.get('pub_record_player')!;
    expect(handle).toBeDefined();
    expect(handle.spec.channel).toBe('environment');
    expect(handle.filterNode).not.toBeNull();
    expect(handle.filterNode!.type).toBe('lowpass');
    expect(handle.source).not.toBeNull();
    expect(handle.source!.buffer).toBeDefined();
    expect(handle.source!.loop).toBe(true);

    // Graph chain: source -> filterNode -> gainNode -> pannerNode -> channels.ambience
    expect(handle.source!.connect).toHaveBeenCalledWith(handle.filterNode);
    expect(handle.filterNode!.connect).toHaveBeenCalledWith(handle.gainNode);
    expect(handle.gainNode!.connect).toHaveBeenCalledWith(handle.pannerNode);
    expect(handle.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.environment);

    // Must NOT route to the music channel
    expect(handle.source!.connect).not.toHaveBeenCalledWith(engine.channels.music);
    expect(handle.filterNode!.connect).not.toHaveBeenCalledWith(engine.channels.music);
    expect(handle.gainNode!.connect).not.toHaveBeenCalledWith(engine.channels.music);
    expect(handle.pannerNode!.connect).not.toHaveBeenCalledWith(engine.channels.music);
    expect(engine.channels.environment.connect).not.toHaveBeenCalledWith(engine.channels.music);

    // BGM stays music-only and never starts a crackle synth
    const bgmBuf = { duration: 30 } as AudioBuffer;
    vi.spyOn(mockLoader, 'loadAudioBuffer').mockResolvedValue(bgmBuf);
    await engine.startBgm([{ id: 'forest_lullaby', title: 'Forest Lullaby', artist: 'Artist' }]);
    const bufferSources = mockCtx.createBufferSource.mock.results.map((r: any) => r.value);
    const bgmSource = bufferSources.find((s: any) => s.buffer === bgmBuf);
    expect(bgmSource).toBeDefined();
    expect(bgmSource.connect).not.toHaveBeenCalledWith(engine.channels.environment);
  });

  // Acceptance criterion:
  // "Entering a biome with `roomTone` ramps the chatter-channel room tone up; leaving ramps it down."
  it('Entering a biome with roomTone ramps the npcs-channel room tone up; leaving ramps it down', () => {
    const pubBiome: BiomeDef = {
      id: 'pub',
      name: 'Cozy Pub',
      ambience: {
        forest: 0,
        campfire: 1,
        rain: 0.35,
        pub: 1,
        rainFilterCutoff: 900,
        rainLowPass: true,
      },
      atmospherePreset: 'warm',
      unlocks: [],
      roomTone: {
        kind: 'walla',
        liveliness: 0.8,
      },
    };
    const forestBiome: BiomeDef = {
      id: 'forest',
      name: 'Whispering Forest',
      ambience: {
        forest: 1,
        campfire: 0.6,
        rain: 0,
        pub: 0,
        rainFilterCutoff: 20000,
      },
      atmospherePreset: 'twilight',
      unlocks: [],
    };

    mockLoader.setCatalog({
      assets: [],
      biomes: [forestBiome, pubBiome],
      achievements: [],
      diagnostics: [],
    });

    expect(engine.roomToneGain).toBeDefined();
    expect(engine.roomToneGain.connect).toHaveBeenCalledWith(engine.channels.npcs);
    expect(engine.roomToneGain.gain.value).toBe(0);

    // Enter biome with roomTone
    mockCtx.currentTime = 10.0;
    gameEvents.emit('biomeChanged', { biome: 'pub' });

    expect(engine.roomToneGain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, 11.5);
    const wallaSource = engine.getRoomToneSource();
    expect(wallaSource).not.toBeNull();
    expect(wallaSource!.loop).toBe(true);
    expect(wallaSource!.connect).toHaveBeenCalledWith(engine.roomToneGain);
    expect(wallaSource!.start).toHaveBeenCalledWith(0);

    // Leave biome for one without roomTone
    mockCtx.currentTime = 20.0;
    gameEvents.emit('biomeChanged', { biome: 'forest' });

    expect(engine.roomToneGain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 21.5);
  });

  // Acceptance criterion:
  // "Two chatter groups get different pitch/offset."
  it('Two npcs groups get different pitch/offset and fade with proximity', async () => {
    await engine.syncMapEmitters({
      tileWidth: 32,
      tileHeight: 32,
      emitters: [
        {
          id: 91,
          name: 'npc_chatter_hearth',
          x: 100,
          y: 100,
          kind: 'chatter',
          channel: 'npcs',
          radius: 160,
        },
        {
          id: 92,
          name: 'npc_chatter_bar',
          x: 500,
          y: 100,
          kind: 'chatter',
          channel: 'npcs',
          radius: 160,
        },
      ],
    });

    const groupA = engine.emitters.get('npc_chatter_hearth')!;
    const groupB = engine.emitters.get('npc_chatter_bar')!;

    expect(groupA.source).not.toBeNull();
    expect(groupB.source).not.toBeNull();
    expect(groupA.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.npcs);
    expect(groupB.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.npcs);

    // Different pitch (playbackRate) and playback offset
    expect(groupA.source!.playbackRate.value).not.toBe(groupB.source!.playbackRate.value);
    const offsetA = (groupA.source!.start as any).mock.calls[0][1];
    const offsetB = (groupB.source!.start as any).mock.calls[0][1];
    expect(offsetA).not.toBe(offsetB);

    // Fade in as player approaches hearth group, fade out as player leaves
    engine.emitters.updateListener(116, 116); // at center of groupA
    expect(groupA.gainNode!.gain.value).toBeCloseTo(1, 5);
    expect(groupB.gainNode!.gain.value).toBe(0);

    engine.emitters.updateListener(900, 900); // far away
    expect(groupA.gainNode!.gain.value).toBe(0);
    expect(groupB.gainNode!.gain.value).toBe(0);
  });

  // Acceptance criterion:
  // "Catalog `src` takes precedence over the synth; a load failure falls back to the synth."
  it('Catalog src takes precedence over the synth; a load failure falls back to the synth', async () => {
    const catalogBuffer = { duration: 8 } as AudioBuffer;
    const recordPlayerWithSrc: AssetDef = {
      schemaVersion: 1,
      id: 'record_player',
      name: 'Record Player',
      category: 'prop',
      visual: { kind: 'procedural', generator: 'recordPlayer' },
      baseY: 24,
      size: { w: 32, h: 32 },
      emitter: {
        kind: 'crackle',
        radius: 200,
        falloff: 1.5,
        volume: 0.8,
        pan: 0.5,
        variation: { offset: 0.5, pitch: 0.05 },
        src: '/assets/audio/vinyl_real.ogg',
      },
    };
    const chatterWithSrc: AssetDef = {
      schemaVersion: 1,
      id: 'npc_group',
      name: 'NPC Group',
      category: 'audio_emitter',
      visual: { kind: 'procedural', generator: 'npcGroup' },
      baseY: 24,
      size: { w: 32, h: 32 },
      emitter: {
        kind: 'chatter',
        radius: 200,
        falloff: 1.5,
        volume: 0.8,
        pan: 0.5,
        variation: { offset: 0.5, pitch: 0.05 },
        src: '/assets/audio/chatter_real.ogg',
      },
    };

    mockLoader.setCatalog({
      assets: [recordPlayerWithSrc, chatterWithSrc],
      biomes: [],
      achievements: [],
      diagnostics: [],
    });

    // 1. When catalog src loads successfully, catalog buffer is used instead of synth
    const loadSpy = vi
      .spyOn(mockLoader, 'loadAudioBuffer')
      .mockResolvedValue(catalogBuffer);

    await engine.emitters.register('vinyl_ok', {
      x: 100,
      y: 100,
      channel: 'environment',
      kind: 'crackle',
      assetId: 'record_player',
      radius: 200,
    });
    await engine.emitters.register('chatter_ok', {
      x: 200,
      y: 100,
      channel: 'npcs',
      kind: 'chatter',
      assetId: 'npc_group',
      radius: 200,
    });

    expect(loadSpy).toHaveBeenCalledWith(mockCtx, '/assets/audio/vinyl_real.ogg');
    expect(loadSpy).toHaveBeenCalledWith(mockCtx, '/assets/audio/chatter_real.ogg');
    expect(engine.emitters.get('vinyl_ok')!.source!.buffer).toBe(catalogBuffer);
    expect(engine.emitters.get('chatter_ok')!.source!.buffer).toBe(catalogBuffer);

    // 2. When catalog src fails to load (returns null / rejects), falls back to non-silent synth
    loadSpy.mockRejectedValueOnce(new Error('404')).mockResolvedValueOnce(null);

    await engine.emitters.register('vinyl_fallback', {
      x: 100,
      y: 100,
      channel: 'environment',
      kind: 'crackle',
      assetId: 'record_player',
      radius: 200,
    });
    await engine.emitters.register('chatter_fallback', {
      x: 200,
      y: 100,
      channel: 'npcs',
      kind: 'chatter',
      assetId: 'npc_group',
      radius: 200,
    });

    const vinylFallbackBuf = engine.emitters.get('vinyl_fallback')!.source!.buffer!;
    const chatterFallbackBuf = engine.emitters.get('chatter_fallback')!.source!.buffer!;
    expect(vinylFallbackBuf).toBeDefined();
    expect(vinylFallbackBuf).not.toBe(catalogBuffer);
    expect(chatterFallbackBuf).toBeDefined();
    expect(chatterFallbackBuf).not.toBe(catalogBuffer);

    const hasNonZero = (buf: AudioBuffer) => {
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        if (data[i] !== 0) return true;
      }
      return false;
    };
    expect(hasNonZero(vinylFallbackBuf)).toBe(true);
    expect(hasNonZero(chatterFallbackBuf)).toBe(true);
  });

  it('Biome roomTone catalog src takes precedence over walla synth and falls back on load failure', async () => {
    const wallaCatalogBuffer = { duration: 6 } as AudioBuffer;
    const cafeBiome: BiomeDef = {
      id: 'cafe',
      name: 'Forest Cafe',
      ambience: {
        forest: 0.4,
        campfire: 0,
        rain: 0.2,
        pub: 0.6,
        rainFilterCutoff: 1200,
      },
      atmospherePreset: 'warm',
      unlocks: [],
      roomTone: {
        kind: 'walla',
        liveliness: 0.35,
        src: '/assets/audio/cafe_walla.ogg',
      },
    };
    const bistroBiome: BiomeDef = {
      ...cafeBiome,
      id: 'bistro',
      roomTone: {
        kind: 'walla',
        liveliness: 0.75,
        src: '/assets/audio/bistro_walla_missing.ogg',
      },
    };

    engine.setBiomeDefs([cafeBiome, bistroBiome]);

    const loadSpy = vi
      .spyOn(mockLoader, 'loadAudioBuffer')
      .mockResolvedValueOnce(wallaCatalogBuffer)
      .mockResolvedValueOnce(null);

    gameEvents.emit('biomeChanged', { biome: 'cafe' });
    await vi.waitFor(() => {
      expect(engine.getRoomToneSource()?.buffer).toBe(wallaCatalogBuffer);
    });
    expect(loadSpy).toHaveBeenCalledWith(mockCtx, '/assets/audio/cafe_walla.ogg');

    // Failure to load falls back to procedural walla synth buffer
    gameEvents.emit('biomeChanged', { biome: 'bistro' });
    await vi.waitFor(() => {
      const buf = engine.getRoomToneSource()?.buffer;
      expect(buf).toBeDefined();
      expect(buf).not.toBe(wallaCatalogBuffer);
    });
  });

  it('synthesizes wind ambience fallback, swells during occasional gusts, and muffles indoors', async () => {
    const { evaluateWind, GUST_WINDOW_MS } = await import('../engine/wind');
    vi.spyOn(mockLoader, 'loadAudioBuffer').mockResolvedValue(null);
    expect(engine.channels.weather).toBeDefined();
    expect(engine.channels.weather.gain.value).toBe(0.5);

    await engine.startAmbience();
    expect(engine.isWindNoiseSource()).toBe(true);
    expect(engine.getWindSource()?.loop).toBe(true);

    // Locate a calm timestamp and a gust crest timestamp on wall-clock time
    let calmMs = 0;
    let gustMs = 0;
    for (let t = 0; t < GUST_WINDOW_MS * 8; t += 250) {
      const g = evaluateWind(t, 0).gust;
      if (g === 0 && calmMs === 0) calmMs = t;
      if (g > 0.5 && gustMs === 0) gustMs = t;
    }
    expect(gustMs).toBeGreaterThan(0);

    // Calm between gusts -> windGain ramps to 0
    mockCtx.currentTime = 30.0;
    engine.updateWindAudio(calmMs);
    expect(engine.windGain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 30.28);

    // Gentle gust outdoors -> soft warm breeze swell
    mockCtx.currentTime = 35.0;
    engine.updateWindAudio(gustMs);
    const outdoorGain = vi.mocked(engine.windGain.gain.linearRampToValueAtTime).mock.calls.at(-1)![0];
    const outdoorCutoff = vi.mocked(engine.windFilter.frequency.linearRampToValueAtTime).mock.calls.at(-1)![0];
    expect(outdoorGain).toBeGreaterThan(0.25);
    expect(outdoorGain).toBeLessThanOrEqual(0.55);
    expect(outdoorCutoff).toBeGreaterThan(2000);

    // Same gust while inside cabin -> muffled gain (< outdoorGain, <= 0.22) & low-pass cutoff (<= 750 Hz)
    mockCtx.currentTime = 40.0;
    gameEvents.emit('mapChanged', { mapId: 'cabin' });
    engine.updateWindAudio(gustMs);
    const indoorGain = vi.mocked(engine.windGain.gain.linearRampToValueAtTime).mock.calls.at(-1)![0];
    const indoorCutoff = vi.mocked(engine.windFilter.frequency.linearRampToValueAtTime).mock.calls.at(-1)![0];
    expect(indoorGain).toBeGreaterThan(0.08);
    expect(indoorGain).toBeLessThan(outdoorGain);
    expect(indoorGain).toBeLessThanOrEqual(0.22);
    expect(indoorCutoff).toBeLessThanOrEqual(750);
  });

  it('keeps tree canopy rustle emitters silent when calm and only swells them during wind gusts', async () => {
    const { evaluateWind, GUST_WINDOW_MS } = await import('../engine/wind');
    await engine.emitters.register('trees_0_0', {
      x: 100,
      y: 100,
      channel: 'environment',
      kind: 'rustle',
      radius: 256,
      volume: 0.25,
    });
    const handle = engine.emitters.get('trees_0_0')!;
    expect(handle.gainNode).toBeDefined();

    let calmMs = 0;
    let gustMs = 0;
    for (let t = 0; t < GUST_WINDOW_MS * 8; t += 250) {
      const g = evaluateWind(t, 100).gust;
      if (g === 0 && calmMs === 0) calmMs = t;
      if (g > 0.48 && gustMs === 0) gustMs = t;
    }
    expect(gustMs).toBeGreaterThan(0);

    // Standing right under the tree while calm -> canopy rustle is completely silent (0)
    mockCtx.currentTime = 10.0;
    engine.emitters.updateListener(100, 100, calmMs);
    expect(handle.gainNode!.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 10.08);

    // Standing still as a gust sweeps through -> canopy rustle swells in
    mockCtx.currentTime = 15.0;
    engine.updateWindAudio(gustMs);
    const gustRustleGain = vi.mocked(handle.gainNode!.gain.linearRampToValueAtTime).mock.calls.at(-1)![0];
    expect(gustRustleGain).toBeGreaterThan(0.15);

    // Once the gust passes -> canopy rustle returns to 0
    mockCtx.currentTime = 22.0;
    engine.updateWindAudio(calmMs);
    expect(handle.gainNode!.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 22.28);
  });
});
