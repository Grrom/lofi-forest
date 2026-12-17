import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import App from './App';
import { gameEvents } from './engine/events';
import { StorageManager, resetStorageManager } from './systems/StorageManager';
import { audioEngine } from './audio/AudioEngine';
import { createMockAudioContext } from './audio/mockAudioContext';
import { gameEngine } from './engine/game';
import { LocalPlayer } from './entities/LocalPlayer';
import { defaultFastTravelSystem } from './systems/FastTravelSystem';
import { generateStarterMap } from './engine/starterMapData';
import { parseTiledMap } from './engine/tiled';
import { pomodoroController } from './systems/PomodoroController';
import { parseSpectatorParams } from '@lofi/shared';

describe('apps/web HUD and Audio UI', () => {
  beforeEach(() => {
    StorageManager.reset();
    pomodoroController.reset();
    const mockCtx = createMockAudioContext(0);
    audioEngine.resetForTest(mockCtx);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (gameEngine as any).player = undefined;
  });
  it('renders the HUD heading', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('lofi-forest');
  });

  // Acceptance criterion:
  // Test: the master slider persists volumes.master.
  it('the master slider persists volumes.master', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Sound' }));
    const masterSlider = screen.getByLabelText(/master volume/i) as HTMLInputElement;
    expect(masterSlider).toBeDefined();

    // Change master slider value to 0.35
    fireEvent.change(masterSlider, { target: { value: '0.35' } });

    // Assert StorageManager persists volumes.master
    expect(StorageManager.get().volumes.master).toBe(0.35);
    expect(masterSlider.value).toBe('0.35');
  });

  // Acceptance criterion:
  // Test: the pill is visible before unlock and hidden after the first gesture.
  it('the pill is visible before unlock and hidden after the first gesture', async () => {
    render(<App />);

    // Pill should be visible before unlock
    const pill = screen.getByText('Click to enable sound');
    expect(pill).toBeDefined();
    expect(pill).not.toBeNull();

    // Trigger gesture (pointerdown on window)
    fireEvent.pointerDown(window);

    // Pill should now be hidden after gesture unlocks audio
    await waitFor(() => {
      expect(screen.queryByText('Click to enable sound')).toBeNull();
    });
  });

  it('clicking the pill unlocks audio as well', async () => {
    render(<App />);

    const pill = screen.getByText('Click to enable sound');
    expect(pill).toBeDefined();

    fireEvent.click(pill);

    await waitFor(() => {
      expect(screen.queryByText('Click to enable sound')).toBeNull();
    });
  });

  it('keydown gesture on window unlocks audio and hides pill', async () => {
    render(<App />);

    const pill = screen.getByText('Click to enable sound');
    expect(pill).toBeDefined();

    fireEvent.keyDown(window, { key: ' ' });

    await waitFor(() => {
      expect(screen.queryByText('Click to enable sound')).toBeNull();
    });
  });

  it('renders the Auto-Stroll HUD toggle and allows toggling', () => {
    render(<App />);
    const strollBtn = screen.getByRole('button', { name: /toggle auto-stroll/i });
    expect(strollBtn).toBeDefined();
    expect(strollBtn.textContent).toContain('Auto-Stroll: OFF');

    // Toggle on
    fireEvent.click(strollBtn);
    expect(strollBtn.textContent).toContain('Auto-Stroll: ON');

    // Toggle off
    fireEvent.click(strollBtn);
    expect(strollBtn.textContent).toContain('Auto-Stroll: OFF');
  });

  it('updates the HUD toggle to OFF when manual input turns auto-stroll off', () => {
    const width = 30;
    const height = 30;
    const mockMap: any = {
      width,
      height,
      tileWidth: 16,
      tileHeight: 16,
      ground: new Array(width * height).fill(1),
      decor: new Array(width * height).fill(0),
      entities: new Array(width * height).fill(0),
      canopy: new Array(width * height).fill(0),
      collision: new Array(width * height).fill(0),
      spawn: { id: 1, name: 'spawn', x: 32, y: 32, tileX: 2, tileY: 2 },
      seats: [
        { id: 10, name: 'seat_log', x: 100, y: 100, tileX: 6, tileY: 6, seatKind: 'log' },
      ],
      landmarks: [],
      biomeTriggers: [
        { id: 20, name: 'trigger_forest', biome: 'forest', x: 0, y: 0, width: 480, height: 480 },
      ],
      campfires: [],
      doors: [],
      cameraFoci: [],
    };
    const player = new LocalPlayer(mockMap, undefined, undefined, {
      initialX: 50,
      initialY: 50,
      skipPixi: true,
    });
    gameEngine.player = player;

    render(<App />);
    const strollBtn = screen.getByRole('button', { name: /toggle auto-stroll/i });
    expect(strollBtn.textContent).toContain('Auto-Stroll: OFF');

    // 1. Click toggle to turn ON
    fireEvent.click(strollBtn);
    expect(strollBtn.textContent).toContain('Auto-Stroll: ON');
    expect(player.isAutoStroll).toBe(true);

    // Call player.handleKeyDown('KeyD') inside act
    act(() => {
      player.handleKeyDown('KeyD');
    });
    expect(player.isAutoStroll).toBe(false);
    expect(strollBtn.textContent).toContain('Auto-Stroll: OFF');

    // 2. Click toggle to turn ON again
    fireEvent.click(strollBtn);
    expect(strollBtn.textContent).toContain('Auto-Stroll: ON');
    expect(player.isAutoStroll).toBe(true);

    // Call player.walkToTile(...) inside act
    act(() => {
      player.walkToTile(5, 5);
    });
    expect(player.isAutoStroll).toBe(false);
    expect(strollBtn.textContent).toContain('Auto-Stroll: OFF');

    // 3. Click toggle to turn ON again
    fireEvent.click(strollBtn);
    expect(strollBtn.textContent).toContain('Auto-Stroll: ON');
    expect(player.isAutoStroll).toBe(true);

    // Call player.tapSeat() inside act
    player.x = 105;
    player.y = 100;
    act(() => {
      player.tapSeat();
    });
    expect(player.isAutoStroll).toBe(false);
    expect(strollBtn.textContent).toContain('Auto-Stroll: OFF');

    (gameEngine as any).player = undefined;
  });

  // Acceptance Criterion:
  // React Fast Travel panel: unlocked landmarks are clickable; locked ones show as greyed ???.
  it('renders the Fast Travel panel: unlocked landmarks are clickable; locked ones show as greyed ???', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Map' }));

    // Fast travel section exists
    expect(screen.getByText('Fast Travel')).toBeDefined();

    // With fresh storage, only Forest Clearing is unlocked
    const clearingBtn = screen.getByRole('button', { name: /forest clearing/i });
    expect(clearingBtn).toBeDefined();

    // Locked landmarks show as greyed ???
    const lockedItems = screen.getAllByText('???');
    expect(lockedItems.length).toBeGreaterThanOrEqual(2); // Lakeside Dock and Cozy Pub are locked
  });

  it('clicking an unlocked landmark invokes teleportToLandmark', async () => {
    const teleportSpy = vi.fn();
    gameEngine.player = {
      teleportToLandmark: teleportSpy,
      isAutoStroll: false,
    } as any;

    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    const clearingBtn = screen.getByRole('button', { name: /forest clearing/i });
    await act(async () => {
      fireEvent.click(clearingBtn);
    });

    expect(teleportSpy).toHaveBeenCalledWith('forest_clearing');

    (gameEngine as any).player = undefined;
  });

  it('keeps actions and emotes in a bottom-center dock and toggles them', () => {
    const mockMap: any = { width: 10, height: 10, collision: new Array(100).fill(0) };
    const player = new LocalPlayer(mockMap, undefined, undefined, { skipPixi: true });
    gameEngine.player = player;

    const { container } = render(<App />);
    // Always visible: no popover to open, and it lives in the bottom-center corner
    const dock = container.querySelector('.hud-dock')!;
    expect(dock.closest('.hud-corner')!.className).toContain('hud-bottom-center');
    expect(screen.getByRole('toolbar', { name: /emotes/i })).toBeDefined();
    expect(player.action).toBe('idle');

    const vibeBtn = screen.getByRole('button', { name: /action vibe/i });
    fireEvent.click(vibeBtn);
    expect(player.action).toBe('vibe');
    expect(vibeBtn.getAttribute('aria-pressed')).toBe('true');

    // Switch directly to Sit
    const sitBtn = screen.getByRole('button', { name: /action sit/i });
    fireEvent.click(sitBtn);
    expect(player.action).toBe('sit');
    expect(sitBtn.getAttribute('aria-pressed')).toBe('true');
    expect(vibeBtn.getAttribute('aria-pressed')).toBe('false');

    // Toggle Sit OFF
    fireEvent.click(sitBtn);
    expect(player.action).toBe('idle');
    expect(sitBtn.getAttribute('aria-pressed')).toBe('false');

    const triggerEmoteSpy = vi.spyOn(player, 'triggerEmote');
    fireEvent.click(screen.getByRole('button', { name: /emote heart/i }));
    expect(triggerEmoteSpy).toHaveBeenCalledWith('heart', expect.any(Number));

    player.destroy();
    (gameEngine as any).player = undefined;
  });

  it('displays the discovery toast for 3 seconds', () => {
    vi.useFakeTimers();
    try {
      localStorage.clear();
      resetStorageManager();
      defaultFastTravelSystem.clearToast();

      const rawMap = generateStarterMap();
      const starterMap = parseTiledMap(rawMap);
      defaultFastTravelSystem.setMap(starterMap);

      const player = new LocalPlayer(starterMap, undefined, undefined, {
        skipPixi: true,
        fastTravelSystem: defaultFastTravelSystem,
      });
      defaultFastTravelSystem.setPlayer(player);
      gameEngine.player = player;

      render(<App />);

      // Before discovery: no toast
      expect(screen.queryByRole('status')).toBeNull();

      // Find lakeside_dock landmark
      const dock = starterMap.landmarks.find((l) => l.id === 'lakeside_dock')!;
      expect(dock).toBeDefined();

      // Move player into lakeside_dock radius
      player.x = dock.x;
      player.y = dock.y;

      act(() => {
        player.update(0.016);
      });

      // Assert that getByRole('status') has text 'Discovered: Lakeside Dock'
      const toast = screen.getByRole('status');
      expect(toast).toBeDefined();
      expect(toast.textContent).toBe('Discovered: Lakeside Dock');

      // Then advance timers by 3000 ms
      act(() => {
        vi.advanceTimersByTime(3000);
      });

      // Assert the status element is gone
      expect(screen.queryByRole('status')).toBeNull();
    } finally {
      (gameEngine as any).player = undefined;
      vi.useRealTimers();
    }
  });

  it('pressing V key updates the dock active action to Vibe and back', () => {
    const mockMap: any = { width: 10, height: 10, collision: new Array(100).fill(0) };
    const player = new LocalPlayer(mockMap, undefined, undefined, { skipPixi: true });
    gameEngine.player = player;

    render(<App />);
    const vibeBtn = screen.getByRole('button', { name: /action vibe/i });
    expect(vibeBtn.getAttribute('aria-pressed')).toBe('false');

    act(() => {
      player.handleKeyDown('KeyV');
    });
    expect(player.action).toBe('vibe');
    expect(vibeBtn.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      player.handleKeyDown('KeyV');
    });
    expect(player.action).toBe('idle');
    expect(vibeBtn.getAttribute('aria-pressed')).toBe('false');

    player.destroy();
    (gameEngine as any).player = undefined;
  });

  it('selecting Vibe in the dock wakes an AFK-sleeping player and sets the action to Vibe', async () => {
    const mockMap: any = { width: 10, height: 10, collision: new Array(100).fill(0) };
    const player = new LocalPlayer(mockMap, undefined, undefined, { skipPixi: true });
    gameEngine.player = player;

    render(<App />);
    act(() => {
      player.afkDetector!.goToSleep();
    });
    expect(player.action).toBe('sleep');
    expect(screen.getByRole('button', { name: /action nap/i }).getAttribute('aria-pressed')).toBe('true');

    const vibeBtn = screen.getByRole('button', { name: /action vibe/i });
    await act(async () => {
      fireEvent.click(vibeBtn);
    });

    expect(player.afkDetector!.isSleeping).toBe(false);
    expect(player.action).toBe('vibe');
    expect(vibeBtn.getAttribute('aria-pressed')).toBe('true');

    player.destroy();
    (gameEngine as any).player = undefined;
  });

  it('sends what you type as a speech bubble and keeps no chat history', () => {
    const mockMap: any = { width: 10, height: 10, collision: new Array(100).fill(0) };
    const player = new LocalPlayer(mockMap, undefined, undefined, { skipPixi: true });
    gameEngine.player = player;
    const say = vi.spyOn(player, 'say');

    const { container } = render(<App />);
    expect(container.querySelector('.hud-chat')!.closest('.hud-corner')!.className).toContain('hud-bottom-center');

    const drafts: Array<string | null> = [];
    const unsubDraft = gameEvents.on('chatDraft', ({ text }) => drafts.push(text));
    const input = screen.getByRole('textbox', { name: /chat message/i }) as HTMLInputElement;
    // The Talk button tells the player how to start, and then how to finish
    const talk = screen.getByRole('button', { name: 'Talk' });
    expect(talk.textContent).toContain('T');
    fireEvent.focus(input);
    expect(talk.getAttribute('aria-pressed')).toBe('true');
    expect(talk.textContent).toContain('Send');
    fireEvent.change(input, { target: { value: 'hello there' } });
    fireEvent.submit(input.closest('form')!);

    expect(drafts).toContain('hello there');
    expect(say).toHaveBeenCalledWith('hello there', expect.any(Number));
    expect(input.value).toBe('');
    // Nothing of it lingers in the page: it only ever shows over the character
    expect(container.textContent).not.toContain('hello there');

    // T from the game focuses the box; Enter sends and lets go, so it takes another T for the next message
    expect(document.activeElement).not.toBe(input);
    fireEvent.keyDown(window, { code: 'KeyT', key: 't' });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'second' } });
    fireEvent.submit(input.closest('form')!);
    expect(document.activeElement).not.toBe(input);
    fireEvent.keyDown(window, { code: 'KeyT', key: 't' });
    expect(document.activeElement).toBe(input);
    fireEvent.blur(input);
    expect(drafts[drafts.length - 1]).toBeNull();
    unsubDraft();

    player.destroy();
    (gameEngine as any).player = undefined;
  });

  it('renders the Wardrobe HUD button and toggles the Wardrobe dialog', () => {
    render(<App />);

    // Wardrobe dialog not initially shown
    expect(screen.queryByRole('dialog', { name: /wardrobe/i })).toBeNull();

    // Click Wardrobe button
    const wardrobeBtn = screen.getByRole('button', { name: /toggle wardrobe/i });
    fireEvent.click(wardrobeBtn);

    // Wardrobe dialog opens
    expect(screen.getByRole('dialog', { name: /wardrobe/i })).toBeDefined();

    // Close via close button in dialog
    const closeBtn = screen.getByRole('button', { name: /close wardrobe/i });
    fireEvent.click(closeBtn);

    // Dialog closes
    expect(screen.queryByRole('dialog', { name: /wardrobe/i })).toBeNull();
  });

  // Acceptance criterion:
  // Test: the countdown renders 24:59 one second after start.
  it('the countdown renders 24:59 one second after start', () => {
    vi.useFakeTimers();
    render(<App />);

    const startBtn = screen.getByRole('button', { name: /start pomodoro/i });
    fireEvent.click(startBtn);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText('24:59')).toBeDefined();
    vi.useRealTimers();
  });

  it('choosing a zoom in Settings stores it, and a fresh StorageManager reads it back', () => {
    localStorage.clear();
    StorageManager.reset();

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const zoom = within(screen.getByRole('group', { name: 'Camera zoom' }));
    expect(zoom.getByRole('button', { name: 'Auto' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(zoom.getByRole('button', { name: '3x' }));
    expect(zoom.getByRole('button', { name: '3x' }).getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(localStorage.getItem('lofi-forest:v1')!).zoom).toBe(3);
    expect(new StorageManager().get().zoom).toBe(3);
  });

  // Acceptance criterion:
  // HUD: a "Join Public Lobby" button sets ?room=public and connects.
  it('HUD: a "Join Public Lobby" button sets ?room=public and connects', async () => {
    const connectSpy = vi.fn().mockResolvedValue(undefined);
    (gameEngine as any).connectPublicLobby = connectSpy;

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Friends' }));
    const joinBtn = screen.getByRole('button', { name: /join public lobby/i });
    expect(joinBtn).toBeDefined();

    await act(async () => {
      fireEvent.click(joinBtn);
    });

    expect(window.location.search).toContain('room=public');
    expect(connectSpy).toHaveBeenCalled();
    (gameEngine as any).connectPublicLobby = undefined;
  });

  // Acceptance criterion:
  // close 4001 or {t:'full'}: status room_full, no auto-retry, HUD offers "Try again"
  it('HUD offers "Try again" when room_full and calls connect on retry', async () => {
    const connectSpy = vi.fn().mockResolvedValue(undefined);
    (gameEngine as any).transport = {
      connect: connectSpy,
    };

    render(<App />);

    // Initially room_full is false -> no "Try again" button
    expect(screen.queryByRole('button', { name: /try again/i })).toBeNull();

    // Emit connectionStatusChanged { status: 'room_full' }
    act(() => {
      (gameEngine as any).gameEvents?.emit?.('connectionStatusChanged', { status: 'room_full' });
      // or import gameEvents directly
    });

    // Alternatively, use imported gameEvents
    const { gameEvents } = await import('./engine/events');
    act(() => {
      gameEvents.emit('connectionStatusChanged', { status: 'room_full' });
    });

    // "Try again" button should now be visible
    const retryBtn = screen.getByRole('button', { name: /try again/i });
    expect(retryBtn).toBeDefined();

    // Click "Try again"
    await act(async () => {
      fireEvent.click(retryBtn);
    });

    expect(connectSpy).toHaveBeenCalled();
    (gameEngine as any).transport = undefined;
  });

  // Acceptance criterion:
  it('pressing a canvas inside the wardrobe keeps it open, and pressing the world canvas closes it', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /toggle wardrobe/i }));
    const dialog = screen.getByRole('dialog', { name: /wardrobe/i });
    const thumbnail = dialog.querySelector('.wardrobe-item canvas');
    expect(thumbnail).not.toBeNull();
    fireEvent.pointerDown(thumbnail!);
    expect(screen.queryByRole('dialog', { name: /wardrobe/i })).not.toBeNull();

    const world = document.createElement('canvas');
    document.body.appendChild(world);
    fireEvent.pointerDown(world);
    world.remove();
    expect(screen.queryByRole('dialog', { name: /wardrobe/i })).toBeNull();
  });

  // Test: in spectator mode the wardrobe, mixer, fast travel, emote bar, roster, room controls and Pomodoro card are not rendered, and no local avatar exists.
  it('in spectator mode the wardrobe, mixer, fast travel, emote bar, roster, room controls and Pomodoro card are not rendered, and no local avatar exists', async () => {
    await gameEngine.setupSession(
      parseSpectatorParams(
        '?room=public&mode=spectator&biome=forest&hideNames=1&overlay=1'
      )
    );

    render(
      <App search="?room=public&mode=spectator&biome=forest&hideNames=1&overlay=1" />
    );

    // 1. Wardrobe is not rendered
    expect(
      screen.queryByRole('button', { name: /toggle wardrobe/i })
    ).toBeNull();
    expect(screen.queryByRole('dialog', { name: /wardrobe/i })).toBeNull();

    // 2. Mixer is not rendered
    expect(screen.queryByRole('heading', { name: /mixer/i })).toBeNull();
    expect(screen.queryByLabelText(/master volume/i)).toBeNull();

    // 3. Fast travel is not rendered
    expect(screen.queryByText('Fast Travel')).toBeNull();

    // 4. Emote bar is not rendered
    expect(screen.queryByRole('toolbar', { name: /emote/i })).toBeNull();

    // 5. Roster is not rendered
    expect(screen.queryByText(/players \(\d+\)/i)).toBeNull();

    // 6. Room controls are not rendered
    expect(
      screen.queryByRole('button', { name: /join public lobby/i })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: /toggle auto-stroll/i })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: /actions and emotes/i })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: /toggle camera zoom/i })
    ).toBeNull();

    // 7. Personal Pomodoro card is not rendered
    expect(
      screen.queryByRole('button', { name: /start pomodoro/i })
    ).toBeNull();
    expect(screen.queryByText('Pomodoro')).toBeNull();

    // 8. Sound pill is not rendered
    expect(screen.queryByText('Click to enable sound')).toBeNull();

    // 9. No local avatar exists
    expect(gameEngine.player).toBeUndefined();

    // 10. Overlay is rendered (since overlay=1)
    expect(
      screen.getByRole('complementary', { name: /stream overlay/i })
    ).toBeDefined();

    // 11. H toggles the overlay
    const { gameEvents } = await import('./engine/events');
    act(() => {
      gameEvents.emit('toggleOverlay', {});
    });
    expect(
      screen.queryByRole('complementary', { name: /stream overlay/i })
    ).toBeNull();

    act(() => {
      gameEvents.emit('toggleOverlay', {});
    });
    expect(
      screen.getByRole('complementary', { name: /stream overlay/i })
    ).toBeDefined();
  });

  // Client test: in public mode the HUD shows the server-assigned name and the wardrobe hint, and StorageManager profile.name is unchanged.
  it('Client test: in public mode the HUD shows the server-assigned name and the wardrobe hint, and StorageManager profile.name is unchanged', async () => {
    StorageManager.reset();
    StorageManager.update({
      profile: {
        name: 'CustomPlayer',
        outfit: { baseId: 'default', hatId: 'none', colorHex: '#ffffff' },
      },
    });
    expect(StorageManager.get().profile.name).toBe('CustomPlayer');

    const prevSearch = window.location.search;
    window.history.pushState({}, '', '?room=public');

    (gameEngine as any).transport = {
      mode: 'public',
      assignedName: 'Mossy Fox',
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn(),
      onStatusChange: vi.fn().mockReturnValue(() => {}),
      onPlayersChange: vi.fn().mockReturnValue(() => {}),
      onEmote: vi.fn().mockReturnValue(() => {}),
      sendLocalState: vi.fn(),
      sendEmote: vi.fn(),
    };

    render(<App />);

    const { gameEvents } = await import('./engine/events');
    act(() => {
      gameEvents.emit('assignedNameChanged', { name: 'Mossy Fox' });
    });

    // 1. In public mode, HUD shows the server-assigned name
    expect(screen.getByText('Mossy Fox')).toBeDefined();

    // 2. Open wardrobe panel
    const wardrobeBtn = screen.getByRole('button', { name: /toggle wardrobe/i });
    act(() => {
      fireEvent.click(wardrobeBtn);
    });

    // Wardrobe shows the hint
    expect(
      screen.getByText('Custom names appear in your own rooms only')
    ).toBeDefined();

    // 3. StorageManager profile.name is unchanged
    expect(StorageManager.get().profile.name).toBe('CustomPlayer');

    // Cleanup
    window.history.pushState({}, '', prevSearch || '/');
    (gameEngine as any).transport = undefined;
    StorageManager.reset();
  });

  // Acceptance criteria:
  // "First entry shows a toast with the biome name and unlocked item names; second entry shows nothing."
  // "Unlocked materials are stored in the progress store."
  it('shows BiomeDiscoveryToast in App on first biomeChanged and stores unlocked materials', async () => {
    const { assetLoader } = await import('./engine/assets/AssetLoader');
    const { gameEvents } = await import('./engine/events');
    const { defaultProgressStore, resetProgressStore } = await import('./systems/ProgressStore');

    localStorage.clear();
    resetProgressStore();
    assetLoader.setCatalog({
      schemaVersion: 1,
      assets: [
        {
          schemaVersion: 1,
          id: 'driftwood',
          name: 'Driftwood Bench',
          category: 'decor',
          visual: { kind: 'png', src: 'driftwood.png', frameW: 32, frameH: 32 },
          baseY: 24,
          size: { w: 32, h: 32 },
          biomeUnlockId: 'lake',
        },
      ],
      biomes: [
        {
          id: 'lake',
          name: 'Misty Lake',
          ambience: {
            forest: 0.4,
            campfire: 0,
            rain: 1,
            pub: 0,
            rainFilterCutoff: 20000,
          },
          atmospherePreset: 'misty',
          unlocks: ['driftwood'],
        },
      ],
      achievements: [],
      diagnostics: [],
    });

    try {
      render(<App />);

      expect(screen.queryByTestId('biome-discovery-toast')).toBeNull();

      act(() => {
        gameEvents.emit('biomeChanged', { biome: 'lake' });
      });

      const toast = screen.getByTestId('biome-discovery-toast');
      expect(toast.textContent).toContain('Misty Lake');
      expect(toast.textContent).toContain('Driftwood Bench');
      expect(defaultProgressStore.get().discoveredBiomes).toEqual(['lake']);
      expect(defaultProgressStore.get().unlockedMaterials).toEqual(['driftwood']);
    } finally {
      assetLoader.setCatalog(null);
      resetProgressStore();
      localStorage.clear();
    }
  });

  // Acceptance criteria:
  // "Wire events from the game (existing weather/atmosphere state, seat sit action, Pomodoro controller); persist via the progress store; show unlocks with the same toast component."
  it('shows achievement unlock toast in App via BiomeDiscoveryToast when GameEngine unlocks an achievement', async () => {
    const { assetLoader } = await import('./engine/assets/AssetLoader');
    const { gameEvents } = await import('./engine/events');
    const { defaultProgressStore, resetProgressStore } = await import('./systems/ProgressStore');
    const { Atmosphere } = await import('./engine/atmosphere');
    const { Container } = await import('pixi.js');

    localStorage.clear();
    resetProgressStore();
    assetLoader.setCatalog({
      schemaVersion: 1,
      assets: [],
      biomes: [],
      achievements: [
        {
          id: 'sit_in_rain',
          name: 'Rain Watcher',
          description: 'Take a seat while the rain falls.',
          trigger: { kind: 'sit_in_rain' },
        },
      ],
      diagnostics: [],
    });

    await gameEngine.setupSession({
      spectator: false,
      biome: 'lake',
      hideNames: false,
      overlay: false,
      focusMin: 25,
      breakMin: 5,
    });
    gameEngine.atmosphere = new Atmosphere(new Container(), []);
    gameEngine.atmosphere.setWeather('rain');

    try {
      render(<App />);

      expect(screen.queryByTestId('achievement-toast')).toBeNull();

      act(() => {
        gameEvents.emit('playerSat', { biome: 'lake' });
      });

      const toast = screen.getByTestId('achievement-toast');
      expect(toast.textContent).toContain('Rain Watcher');
      expect(defaultProgressStore.get().achievements.sit_in_rain).toBeTypeOf('number');
    } finally {
      gameEngine.destroy();
      gameEngine.atmosphere = undefined as any;
      assetLoader.setCatalog(null);
      resetProgressStore();
      localStorage.clear();
    }
  });

  // Acceptance criteria:
  // - Default selected option is "Just look around".
  // - Selecting "Let friends decorate" updates stored mode and triggers the cabin_mode send (test with mock transport).
  // - Visitor view shows the matching label for each mode and hides decorate tools in look mode.
  // - A test greps rendered text for forbidden technical wording and finds none.
  it('host cabin permission picker defaults to "Just look around", stores choice, sends cabin_mode, and renders no forbidden wording', async () => {
    const { CABIN_STORAGE_KEY, loadCabinPermissionMode } = await import('./systems/cabinLayout');
    const { GameEngine } = await import('./engine/game');

    localStorage.clear();
    StorageManager.reset();

    const mockHostTransport = {
      mode: 'p2p' as const,
      isHost: true,
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn(),
      sendLocalState: vi.fn(),
      sendEmote: vi.fn(),
      onPlayersChange: vi.fn().mockReturnValue(() => {}),
      onEmote: vi.fn().mockReturnValue(() => {}),
      onStatusChange: vi.fn().mockReturnValue(() => {}),
      sendCabinState: vi.fn(),
      sendCabinEdit: vi.fn(),
      sendCabinMode: vi.fn(),
      onCabinState: vi.fn().mockReturnValue(() => {}),
      onCabinEdit: vi.fn().mockReturnValue(() => {}),
      onCabinMode: vi.fn().mockReturnValue(() => {}),
      onPeerJoin: vi.fn().mockReturnValue(() => {}),
      onPeerLeave: vi.fn().mockReturnValue(() => {}),
    };

    const hostEngine = new GameEngine();
    await hostEngine.setTransport(mockHostTransport);
    await hostEngine.setupSession({
      spectator: false,
      biome: 'forest',
      hideNames: false,
      overlay: false,
      focusMin: 25,
      breakMin: 5,
    });
    await hostEngine.loadMap('cabin');

    // Point App's gameEngine methods to our isolated hostEngine instance
    const origCurrentMapId = gameEngine.currentMapId;
    const origGetState = gameEngine.getCabinVisitState.bind(gameEngine);
    const origSetMode = gameEngine.setCabinPermissionMode.bind(gameEngine);
    gameEngine.currentMapId = 'cabin';
    gameEngine.getCabinVisitState = () => hostEngine.getCabinVisitState();
    gameEngine.setCabinPermissionMode = (m) => hostEngine.setCabinPermissionMode(m);

    try {
      const { container } = render(<App />);

      const lookBtn = screen.getByRole('button', { name: 'Just look around' });
      const decorateBtn = screen.getByRole('button', { name: 'Let friends decorate' });
      expect(lookBtn.getAttribute('aria-pressed')).toBe('true');
      expect(decorateBtn.getAttribute('aria-pressed')).toBe('false');
      expect(screen.getByText('Friends can visit but not change anything.')).toBeDefined();
      expect(screen.getByText('Friends can add, move and remove items.')).toBeDefined();

      // Greps full rendered App text for forbidden technical wording
      const forbidden = /(readonly|read\s+and\s+write|\bread\b|\bwrite\b)/i;
      expect(container.textContent ?? '').not.toMatch(forbidden);

      // Selecting "Let friends decorate" updates stored mode and triggers cabin_mode send
      act(() => {
        fireEvent.click(decorateBtn);
      });

      expect(decorateBtn.getAttribute('aria-pressed')).toBe('true');
      expect(lookBtn.getAttribute('aria-pressed')).toBe('false');
      expect(loadCabinPermissionMode()).toBe('decorate');
      expect(JSON.parse(localStorage.getItem(CABIN_STORAGE_KEY)!).mode).toBe('decorate');
      expect(mockHostTransport.sendCabinMode).toHaveBeenCalledWith({ mode: 'decorate' });
      expect(container.textContent ?? '').not.toMatch(forbidden);
    } finally {
      gameEngine.currentMapId = origCurrentMapId;
      gameEngine.getCabinVisitState = origGetState;
      gameEngine.setCabinPermissionMode = origSetMode;
      hostEngine.destroy();
      localStorage.clear();
    }
  });

  it('visitor cabin HUD shows matching plain-language label on arrival and mode change and hides decorate tools in look mode', async () => {
    const { GameEngine } = await import('./engine/game');

    localStorage.clear();
    StorageManager.reset();

    let cabinStateCb: ((peerId: string, state: any) => void) | undefined;
    let cabinModeCb: ((peerId: string, msg: any) => void) | undefined;

    const mockVisitorTransport = {
      mode: 'p2p' as const,
      isHost: false,
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn(),
      sendLocalState: vi.fn(),
      sendEmote: vi.fn(),
      onPlayersChange: vi.fn().mockReturnValue(() => {}),
      onEmote: vi.fn().mockReturnValue(() => {}),
      onStatusChange: vi.fn().mockReturnValue(() => {}),
      sendCabinState: vi.fn(),
      sendCabinEdit: vi.fn(),
      sendCabinMode: vi.fn(),
      onCabinState: vi.fn((cb) => {
        cabinStateCb = cb;
        return () => {};
      }),
      onCabinEdit: vi.fn().mockReturnValue(() => {}),
      onCabinMode: vi.fn((cb) => {
        cabinModeCb = cb;
        return () => {};
      }),
      onPeerJoin: vi.fn().mockReturnValue(() => {}),
      onPeerLeave: vi.fn().mockReturnValue(() => {}),
    };

    const visitorEngine = new GameEngine();
    await visitorEngine.setTransport(mockVisitorTransport);
    await visitorEngine.setupSession({
      spectator: false,
      biome: 'forest',
      hideNames: false,
      overlay: false,
      focusMin: 25,
      breakMin: 5,
    });
    await visitorEngine.loadMap('cabin');

    const origCurrentMapId = gameEngine.currentMapId;
    const origGetState = gameEngine.getCabinVisitState.bind(gameEngine);
    gameEngine.currentMapId = 'cabin';
    gameEngine.getCabinVisitState = () => visitorEngine.getCabinVisitState();

    try {
      const { container } = render(<App />);

      // Arrival state: host sends cabin_state in look mode
      act(() => {
        cabinStateCb?.('host-1', {
          mode: 'look',
          layout: { items: [] },
          unlocked: [],
          hostName: 'PineHost',
        });
      });

      expect(
        screen.getByText("You're visiting PineHost's cabin. Just looking around.")
      ).toBeDefined();
      expect(screen.queryByRole('button', { name: /toggle cabin decorating/i })).toBeNull();
      expect(screen.queryByRole('group', { name: /cabin decor palette/i })).toBeNull();

      const forbidden = /(readonly|read\s+and\s+write|\bread\b|\bwrite\b)/i;
      expect(container.textContent ?? '').not.toMatch(forbidden);

      // Host changes mode to decorate -> label updates and decorate button appears
      act(() => {
        cabinModeCb?.('host-1', { mode: 'decorate' });
      });

      expect(
        screen.getByText("You're visiting PineHost's cabin. Feel free to help decorate!")
      ).toBeDefined();
      expect(
        screen.getByRole('button', { name: /toggle cabin decorating/i })
      ).toBeDefined();
      expect(container.textContent ?? '').not.toMatch(forbidden);
    } finally {
      gameEngine.currentMapId = origCurrentMapId;
      gameEngine.getCabinVisitState = origGetState;
      visitorEngine.destroy();
      localStorage.clear();
    }
  });

  it('offers every weather in Settings and stores the one picked', () => {
    localStorage.clear();
    StorageManager.reset();

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const weather = within(screen.getByRole('group', { name: 'Weather' }));
    expect(weather.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Auto',
      'Clear',
      'Drizzle',
      'Rain',
      'Downpour',
    ]);

    fireEvent.click(weather.getByRole('button', { name: 'Rain' }));
    expect(StorageManager.get().weather).toBe('rain');
    fireEvent.click(weather.getByRole('button', { name: 'Auto' }));
    expect(StorageManager.get().weather).toBe('auto');
  });

  it('shows one panel at a time and Esc closes it', () => {
    render(<App />);
    expect(screen.queryByLabelText(/master volume/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Sound' }));
    expect(screen.getByLabelText(/master volume/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    expect(screen.queryByLabelText(/master volume/i)).toBeNull();
    expect(screen.getByText('Fast Travel')).toBeDefined();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Fast Travel')).toBeNull();
  });

  it('fades everything but the timer while focusing, until the pointer moves', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /start pomodoro/i }));
      act(() => void vi.advanceTimersByTime(5000));
      expect(container.querySelector('.hud-faded')).not.toBeNull();
      expect(container.querySelector('.hud-pomo-card')!.closest('.hud-fade')).toBeNull();

      fireEvent.pointerMove(window);
      expect(container.querySelector('.hud-faded')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts the menus top left, and stroll, actions and talk bottom center', () => {
    render(<App />);
    const corner = (name: string) => screen.getByRole('button', { name }).closest('.hud-corner')!.className;
    for (const name of ['Toggle Wardrobe', 'Map', 'Friends']) expect(corner(name)).toContain('hud-top-left');
    expect(corner('Toggle Auto-Stroll')).toContain('hud-bottom-center');
    expect(screen.getByRole('button', { name: 'Talk' }).closest('.hud-corner')!.className).toContain('hud-bottom-center');
  });
});
