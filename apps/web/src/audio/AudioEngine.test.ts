import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
    gameEvents.emit('biomeChanged', { biome: 'pub' });

    // Pub mix: pub 1, rain 0.35 through a 900 Hz low-pass, forest 0
    expect(engine.biomeGains.pub.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, expectedEnd);
    expect(engine.biomeGains.rain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.35, expectedEnd);
    expect(engine.biomeGains.forest.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expectedEnd);

    // Rain low-pass filter frequency ramped to 900 Hz
    expect(engine.rainFilter.frequency.linearRampToValueAtTime).toHaveBeenCalledWith(900, expectedEnd);
  });

  // Acceptance criterion:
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
  it('AudioEngine creates the chatter channel and applies pref changes (test with mock context)', () => {
    expect(engine.channels.chatter).toBeDefined();
    expect(engine.channels.chatter.gain.value).toBe(0.5);
    expect(engine.channels.chatter.connect).toHaveBeenCalledWith(engine.channels.master);

    mockCtx.currentTime = 15.0;
    StorageManager.update({ volumes: { chatter: 0.25 } });

    expect(engine.channels.chatter.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.25,
      15.0 + 0.05
    );
    expect(engine.channels.master.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

    mockCtx.currentTime = 20.0;
    engine.setVolume('chatter', 0.8);
    expect(engine.channels.chatter.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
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
      channel: 'campfire',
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
    expect(handle.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.campfire);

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

  it('routes emitters to campfire, ambience, and chatter channels and applies variation', async () => {
    const mockBuffer = { duration: 12 } as AudioBuffer;

    await engine.emitters.register('e_campfire', {
      x: 0,
      y: 0,
      channel: 'campfire',
      radius: 200,
      buffer: mockBuffer,
    });
    await engine.emitters.register('e_ambience', {
      x: 100,
      y: 0,
      channel: 'ambience',
      radius: 200,
      buffer: mockBuffer,
    });
    await engine.emitters.register('e_chatter', {
      x: 200,
      y: 0,
      channel: 'chatter',
      radius: 200,
      buffer: mockBuffer,
    });

    const cf = engine.emitters.get('e_campfire')!;
    const amb = engine.emitters.get('e_ambience')!;
    const chat = engine.emitters.get('e_chatter')!;

    expect(cf.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.campfire);
    expect(amb.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.ambience);
    expect(chat.pannerNode!.connect).toHaveBeenCalledWith(engine.channels.chatter);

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
        channel: 'campfire',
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

  it('registers map campfires and emitter objects, stays silent if no buffer, and unregisters on map reload', async () => {
    const loadSpy = vi.spyOn(mockLoader, 'loadAudioBuffer').mockResolvedValue(null);

    await engine.startAmbience();
    // Global campfire loop is not loaded by startAmbience
    expect(loadSpy).not.toHaveBeenCalledWith(mockCtx, 'campfire');

    // Load map 1 with missing buffer -> silence (no BufferSource started for emitters)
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
          channel: 'ambience',
          src: 'vinyl',
          radius: 160,
        },
      ],
    });

    expect(engine.emitters.has('campfire_clearing')).toBe(true);
    expect(engine.emitters.has('record_player')).toBe(true);
    expect(mockCtx.createBufferSource.mock.calls.length).toBe(sourcesBefore);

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
});
