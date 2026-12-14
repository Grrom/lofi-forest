import React, { useState, useEffect, useMemo } from 'react';
import { parseSpectatorParams } from '@lofi/shared';
import { StreamOverlay } from './components/StreamOverlay';
import {
  usePrefs,
  StorageManager,
  type ZoomSetting,
} from './systems/StorageManager';
import { applyHudTheme } from './ui/hud/theme';
import './ui/hud/hud.css';
import { PixelIcon, type IconName } from './ui/hud/PixelIcon';
import { SettingsPanel } from './ui/hud/SettingsPanel';
import { useFocusFade } from './ui/hud/useFocusFade';
import { pomodoroController } from './systems/PomodoroController';
import {
  defaultFastTravelSystem,
  DEFAULT_LANDMARKS,
  type Landmark,
} from './systems/FastTravelSystem';
import { gameEngine } from './engine/game';
import { evaluateDayNight, type TimeOfDayPhase, type TimeOfDaySetting } from './engine/dayNight';
import { evaluateWeather, type WeatherPhase, type WeatherSetting } from './engine/weather';
import { AudioUnlockPill } from './components/AudioUnlockPill';
import { StatusPill } from './components/StatusPill';
import { MixerPanel } from './components/MixerPanel';
import { gameEvents } from './engine/events';
import { WardrobePanel } from './ui/WardrobePanel';
import { EmoteBar } from './components/EmoteBar';
import { BiomeDiscoveryToast } from './components/BiomeDiscoveryToast';
import { NpcDebugPanel } from './components/NpcDebugPanel'; // TEMPORARY: see NpcDebugPanel.tsx
import { PomoCard } from './components/PomoCard';
import { RosterPanel } from './components/RosterPanel';
import { RoomControls } from './components/RoomControls';
import { CabinDecorPanel } from './components/CabinDecorPanel';
import { createTransport, parseRoomParam } from './net/createTransport';
import type { TransportStatus } from './net/TransportAdapter';
import { PUBLIC_ROOM_CODE, type BiomeId, type CabinPermissionMode } from '@lofi/shared';
import type { CabinRole } from './systems/cabinVisit';

type Panel = 'sound' | 'settings' | 'wardrobe' | 'map' | 'friends';

applyHudTheme();

/** A HUD button that gives focus back to the world after a mouse click, so Space still jumps. */
function HudButton({
  icon,
  text,
  onClick,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; text?: string }) {
  return (
    <button
      type="button"
      {...rest}
      className={`hud-btn hud-column ${rest.className ?? ''}`}
      onClick={(e) => {
        if (e.detail > 0) e.currentTarget.blur();
        onClick?.(e);
      }}
    >
      <PixelIcon name={icon} />
      {text && <span aria-hidden="true">{text}</span>}
      {children}
    </button>
  );
}

export default function App({ search }: { search?: string } = {}) {
  const spectatorParams = useMemo(() => {
    const s =
      search !== undefined
        ? search
        : typeof window !== 'undefined'
          ? window.location?.search
          : '';
    return parseSpectatorParams(s);
  }, [search]);

  const [isOverlayVisible, setIsOverlayVisible] = useState(
    spectatorParams.overlay
  );
  const [isAutoStroll, setIsAutoStroll] = useState(false);
  const prefs = usePrefs();
  const [toast, setToast] = useState<string | null>(() =>
    defaultFastTravelSystem.getActiveToast()
  );
  const [isVibing, setIsVibing] = useState(false);
  const [openPanel, setOpenPanel] = useState<Panel | null>(null);
  const togglePanel = (panel: Panel) => setOpenPanel((open) => (open === panel ? null : panel));
  const [playerCount, setPlayerCount] = useState(0);
  const [isFocusing, setIsFocusing] = useState(false);
  const isFaded = useFocusFade(isFocusing && openPanel === null);
  const [autoPhase, setAutoPhase] = useState<TimeOfDayPhase>(() => evaluateDayNight('auto').phase);
  const [currentBiome, setCurrentBiome] = useState<BiomeId>(
    () => gameEngine?.atmosphere?.currentBiome ?? 'forest'
  );
  const [autoWeatherPhase, setAutoWeatherPhase] = useState<WeatherPhase>(
    () => evaluateWeather('auto', gameEngine?.atmosphere?.currentBiome ?? 'forest', false).phase
  );
  const [connectionStatus, setConnectionStatus] = useState<TransportStatus>('connected');
  const [assignedName, setAssignedName] = useState<string | null>(
    () => (gameEngine?.transport as any)?.assignedName ?? null
  );
  const [isPublic, setIsPublic] = useState<boolean>(() => {
    return (
      parseRoomParam() === PUBLIC_ROOM_CODE ||
      gameEngine?.transport?.mode === 'public'
    );
  });
  const [currentMapId, setCurrentMapId] = useState<string>(
    () => gameEngine?.currentMapId ?? 'starter'
  );
  const [isDecorating, setIsDecorating] = useState<boolean>(
    () => gameEngine?.isDecorating ?? false
  );
  const [selectedDecorAssetId, setSelectedDecorAssetId] = useState<string | null>(
    () => gameEngine?.selectedDecorAssetId ?? null
  );
  const [cabinItemCount, setCabinItemCount] = useState<number>(
    () => gameEngine?.cabinLayout?.items?.length ?? 0
  );
  const [cabinRole, setCabinRole] = useState<CabinRole>(
    () => gameEngine?.getCabinVisitState?.().role ?? 'solo'
  );
  const [cabinPermissionMode, setCabinPermissionMode] = useState<CabinPermissionMode>(
    () => gameEngine?.getCabinVisitState?.().mode ?? 'look'
  );
  const [cabinHostUnlockedIds, setCabinHostUnlockedIds] = useState<string[]>(
    () => gameEngine?.getCabinVisitState?.().hostUnlockedIds ?? []
  );
  const [cabinHostName, setCabinHostName] = useState<string | null>(
    () => gameEngine?.getCabinVisitState?.().hostName ?? null
  );

  useEffect(() => {
    // Sync Auto-Stroll and Vibe states on manual input
    const unsubInput = gameEvents.on('localInput', () => {
      if (gameEngine?.player) {
        setIsAutoStroll(gameEngine.player.isAutoStroll);
        setIsVibing(gameEngine.player.action === 'vibe');
      } else {
        setIsAutoStroll(false);
      }
    });

    // Subscribe to fast travel discovery toasts
    const unsubToast = defaultFastTravelSystem.subscribeToast((msg) => {
      setToast(msg);
    });

    let toastTimer: any = null;
    const unsubGameToast = gameEvents.on('toast', ({ message, durationMs = 3000 }) => {
      setToast(message);
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        setToast(null);
      }, durationMs);
    });

    const unsubStatus = gameEvents.on('connectionStatusChanged', ({ status }) => {
      setConnectionStatus(status);
    });

    const unsubToggleOverlay = gameEvents.on('toggleOverlay', () => {
      setIsOverlayVisible((prev) => !prev);
    });

    const unsubAssigned = gameEvents.on('assignedNameChanged', ({ name }) => {
      setAssignedName(name);
      setIsPublic(true);
    });

    const unsubMapChanged = gameEvents.on('mapChanged', ({ mapId }) => {
      setCurrentMapId(mapId);
      setIsDecorating(gameEngine?.isDecorating ?? false);
      setCabinItemCount(gameEngine?.cabinLayout?.items?.length ?? 0);
      const visit = gameEngine?.getCabinVisitState?.();
      if (visit) {
        setCabinRole(visit.role);
        setCabinPermissionMode(visit.mode);
        setCabinHostUnlockedIds(visit.hostUnlockedIds);
        setCabinHostName(visit.hostName ?? null);
      }
    });

    const unsubDecorMode = gameEvents.on(
      'cabinDecorModeChanged',
      ({ active, selectedAssetId }) => {
        setIsDecorating(active);
        setSelectedDecorAssetId(selectedAssetId);
      }
    );

    const unsubCabinLayout = gameEvents.on('cabinLayoutChanged', ({ items }) => {
      setCabinItemCount(items.length);
    });

    const unsubCabinVisit = gameEvents.on(
      'cabinVisitChanged',
      ({ role, mode, hostUnlockedIds, hostName }) => {
        setCabinRole(role);
        setCabinPermissionMode(mode);
        setCabinHostUnlockedIds(hostUnlockedIds);
        setCabinHostName(hostName ?? null);
      }
    );

    const unsubBiome = gameEvents.on('biomeChanged', ({ biome }) => {
      setCurrentBiome(biome);
    });

    return () => {
      unsubInput();
      unsubToast();
      unsubGameToast();
      unsubStatus();
      unsubToggleOverlay();
      unsubAssigned();
      unsubMapChanged();
      unsubDecorMode();
      unsubCabinLayout();
      unsubCabinVisit();
      unsubBiome();
      if (toastTimer) clearTimeout(toastTimer);
    };
  }, []);

  useEffect(() => {
    const syncFocus = () => {
      const state = pomodoroController.getState();
      setIsFocusing(state.phase === 'focus' && state.pausedRemainingMs === null);
    };
    syncFocus();
    const unsubPomo = pomodoroController.subscribe(syncFocus);
    const unsubPlayers = gameEvents.on('playersChanged', ({ players }) => setPlayerCount(players.size));

    // Esc, or a click on the world, puts the open panel away
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPanel(null);
    };
    const onPointerDown = (e: Event) => {
      if (e.target instanceof HTMLCanvasElement) setOpenPanel(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      unsubPomo();
      unsubPlayers();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  const handleJoinPublicLobby = async () => {
    if (typeof window !== 'undefined' && window.location) {
      const url = new URL(window.location.href);
      url.searchParams.set('room', 'public');
      window.history.pushState({}, '', url.toString());
    }
    if (gameEngine?.connectPublicLobby) {
      await gameEngine.connectPublicLobby();
    } else {
      const transport = createTransport('?room=public');
      await transport.connect();
    }
  };

  const handleTryAgain = async () => {
    if (gameEngine?.transport) {
      await gameEngine.transport.connect();
    }
    gameEvents.emit('retryConnection', {});
  };

  useEffect(() => {
    if (prefs.timeOfDay !== 'auto') return;
    setAutoPhase(evaluateDayNight('auto').phase);
    const id = setInterval(() => {
      setAutoPhase(evaluateDayNight('auto').phase);
    }, 2000);
    return () => clearInterval(id);
  }, [prefs.timeOfDay]);

  useEffect(() => {
    if (prefs.weather !== 'auto') return;
    setAutoWeatherPhase(evaluateWeather('auto', currentBiome, false).phase);
    const id = setInterval(() => {
      setAutoWeatherPhase(evaluateWeather('auto', currentBiome, false).phase);
    }, 2000);
    return () => clearInterval(id);
  }, [prefs.weather, currentBiome]);

  const handleTimeOfDay = (next: TimeOfDaySetting) => {
    if (gameEngine?.setTimeOfDay) {
      gameEngine.setTimeOfDay(next);
    } else {
      StorageManager.update({ timeOfDay: next });
    }
  };

  const handleWeather = (next: WeatherSetting) => {
    if (gameEngine?.setWeather) {
      gameEngine.setWeather(next);
    } else {
      StorageManager.update({ weather: next });
    }
  };

  const handleZoom = (next: ZoomSetting) => {
    if (gameEngine?.camera) {
      gameEngine.camera.setZoomSetting(next);
    } else {
      StorageManager.update({ zoom: next });
    }
  };

  const handleToggleAutoStroll = () => {
    if (gameEngine?.player) {
      const next = !gameEngine.player.isAutoStroll;
      gameEngine.player.setAutoStroll(next);
      setIsAutoStroll(next);
    } else {
      setIsAutoStroll((prev) => !prev);
    }
  };

  const handleFastTravel = (landmarkId: string) => {
    if (gameEngine?.player) {
      gameEngine.player.teleportToLandmark(landmarkId);
    } else {
      defaultFastTravelSystem.teleportToLandmark(landmarkId);
    }
  };

  const landmarks: Landmark[] =
    gameEngine?.parsedMap?.landmarks?.length
      ? gameEngine.parsedMap.landmarks
      : defaultFastTravelSystem.landmarks?.length
        ? defaultFastTravelSystem.landmarks
        : DEFAULT_LANDMARKS;

  const handleToggleVibe = () => {
    if (gameEngine?.player) {
      gameEvents.emit('localInput', {});
      const next = gameEngine.player.action === 'vibe' ? 'idle' : 'vibe';
      gameEngine.player.action = next;
      setIsVibing(next === 'vibe');
    } else {
      setIsVibing((prev) => !prev);
    }
  };
  if (spectatorParams.spectator) {
    return isOverlayVisible ? (
      <StreamOverlay
        focusMin={spectatorParams.focusMin}
        breakMin={spectatorParams.breakMin}
      />
    ) : null;
  }

  return (
    <div className={`hud${isFaded ? ' hud-faded' : ''}`}>
      {toast && (
        <div className="hud-toast" role="status">
          {toast}
        </div>
      )}

      <div className="hud-corner hud-top-left hud-fade">
        <h1 className="sr-only">lofi-forest</h1>
        <div className="hud-row hud-menu">
          <HudButton
            icon="wardrobe"
            text="Wardrobe"
            className="hud-wardrobe-btn"
            aria-label="Toggle Wardrobe"
            aria-expanded={openPanel === 'wardrobe'}
            onClick={() => togglePanel('wardrobe')}
          />
          <HudButton
            icon="map"
            text="Map"
            aria-label="Map"
            aria-expanded={openPanel === 'map'}
            onClick={() => togglePanel('map')}
          />
          <HudButton
            icon="friends"
            text="Friends"
            aria-label="Friends"
            aria-expanded={openPanel === 'friends'}
            onClick={() => togglePanel('friends')}
          >
            {playerCount > 0 && <span className="hud-badge">{playerCount}</span>}
          </HudButton>
          <StatusPill />
          {isPublic && assignedName && (
            <div className="hud-panel hud-player-name" aria-label={`Player Name: ${assignedName}`}>
              {assignedName}
            </div>
          )}
          {connectionStatus === 'room_full' && (
            <button
              type="button"
              className="hud-btn danger hud-try-again-btn"
              onClick={handleTryAgain}
              aria-label="Try again"
            >
              Try again
            </button>
          )}
        </div>
        {currentMapId === 'cabin' && (
          <CabinDecorPanel
            isDecorating={isDecorating}
            selectedAssetId={selectedDecorAssetId}
            itemCount={cabinItemCount}
            role={cabinRole}
            permissionMode={cabinPermissionMode}
            hostUnlockedIds={cabinHostUnlockedIds}
            hostName={cabinHostName}
            onToggleDecorating={() => {
              gameEngine?.setDecoratingMode?.(!isDecorating);
            }}
            onSelectAsset={(assetId) => {
              gameEngine?.setSelectedDecorAssetId?.(assetId);
            }}
            onChangePermissionMode={(mode) => {
              gameEngine?.setCabinPermissionMode?.(mode);
            }}
          />
        )}
      </div>

      <div className="hud-corner hud-top-right hud-fade">
        <AudioUnlockPill />
        <HudButton
          icon="sound"
          aria-label="Sound"
          title="Sound"
          aria-expanded={openPanel === 'sound'}
          onClick={() => togglePanel('sound')}
        />
        <HudButton
          icon="settings"
          aria-label="Settings"
          title="Settings"
          aria-expanded={openPanel === 'settings'}
          onClick={() => togglePanel('settings')}
        />
      </div>

      <div className="hud-corner hud-bottom-left">
        <PomoCard />
      </div>

      <div className="hud-panel hud-dock hud-fade">
        <EmoteBar />
      </div>

      <div className="hud-corner hud-bottom-right hud-fade">
        <HudButton
          icon="stroll"
          text="Stroll"
          className="hud-stroll-btn"
          aria-label="Toggle Auto-Stroll"
          aria-pressed={isAutoStroll}
          title="Walk around on your own"
          onClick={handleToggleAutoStroll}
        >
          <span className="sr-only">Auto-Stroll: {isAutoStroll ? 'ON' : 'OFF'}</span>
        </HudButton>
        <HudButton
          icon="vibe"
          text="Vibe"
          className="hud-vibe-btn"
          aria-label="Toggle Vibe"
          aria-pressed={isVibing}
          title="Sway to the music (V)"
          onClick={handleToggleVibe}
        >
          <span className="sr-only">Vibe: {isVibing ? 'ON' : 'OFF'}</span>
        </HudButton>
      </div>

      {openPanel === 'sound' && (
        <div className="hud-popover top">
          <MixerPanel />
        </div>
      )}
      {openPanel === 'settings' && (
        <div className="hud-popover top">
          <SettingsPanel
            zoom={prefs.zoom}
            timeOfDay={prefs.timeOfDay}
            weather={prefs.weather}
            autoPhase={autoPhase}
            autoWeather={autoWeatherPhase}
            onZoom={handleZoom}
            onTimeOfDay={handleTimeOfDay}
            onWeather={handleWeather}
          />
        </div>
      )}
      {openPanel === 'map' && (
        <div className="hud-popover top-left">
          <div className="hud-panel hud-column hud-fast-travel">
            <h2 className="hud-title">Fast Travel</h2>
            <div className="fast-travel-list hud-column">
              {landmarks.map((lm) =>
                prefs.unlockedLandmarks.includes(lm.id) ? (
                  <button
                    key={lm.id}
                    type="button"
                    className="hud-btn hud-landmark-btn unlocked"
                    onClick={() => handleFastTravel(lm.id)}
                    aria-label={lm.label}
                  >
                    {lm.label}
                  </button>
                ) : (
                  <div key={lm.id} className="hud-muted hud-landmark-btn locked" aria-label="Locked landmark">
                    ???
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}
      {/* Stays mounted while closed: it keeps track of the room and the players */}
      <div className="hud-popover top-left" hidden={openPanel !== 'friends'}>
        <div className="hud-panel hud-column">
          <h2 className="hud-title">Friends</h2>
          {isPublic ? (
            <div className="hud-muted">You are in the public lobby</div>
          ) : (
            <button
              type="button"
              className="hud-btn hud-public-btn"
              onClick={handleJoinPublicLobby}
              aria-label="Join Public Lobby"
            >
              Join Public Lobby
            </button>
          )}
          <RoomControls />
          <RosterPanel />
        </div>
      </div>

      {openPanel === 'wardrobe' && (
        <WardrobePanel isLobby={isPublic} serverName={assignedName} onClose={() => setOpenPanel(null)} />
      )}
      <BiomeDiscoveryToast />
      {import.meta.env.DEV && <NpcDebugPanel />}
    </div>
  );
}
