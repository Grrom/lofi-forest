import React, { useState, useEffect } from 'react';
import {
  pomodoroController,
  PomodoroController,
  formatTimerMs,
  type PomodoroState,
} from '../systems/PomodoroController';
import { PixelIcon } from '../ui/hud/PixelIcon';
import { usePrefs, type PomoPreset } from '../systems/StorageManager';

interface PomoCardProps {
  controller?: PomodoroController;
}

/** How much of the current focus or break has passed, 0..1. */
export function timerProgress(state: PomodoroState, remainingMs: number): number {
  if (state.phase === 'idle') return 0;
  const totalMs = (state.phase === 'break' ? state.breakMin : state.focusMin) * 60_000;
  return Math.min(1, Math.max(0, 1 - remainingMs / totalMs));
}

export const PomoCard: React.FC<PomoCardProps> = ({
  controller = pomodoroController,
}) => {
  const prefs = usePrefs();
  const [state, setState] = useState(() => controller.getState());
  const [remainingMs, setRemainingMs] = useState(() => controller.remainingMs());
  const [customFocus, setCustomFocus] = useState(prefs.pomo.focusMin);
  const [customBreak, setCustomBreak] = useState(prefs.pomo.breakMin);

  const [isPickerOpen, setIsPickerOpen] = useState(false);

  useEffect(() => {
    const unsub = controller.subscribe((newState) => {
      setState(newState);
      setRemainingMs(controller.remainingMs());
    });
    return unsub;
  }, [controller]);

  useEffect(() => {
    // If running, tick remainingMs every 250ms for smooth UI display
    if (state.phase === 'idle' || state.pausedRemainingMs !== null) {
      setRemainingMs(controller.remainingMs());
      return;
    }

    const interval = setInterval(() => {
      setRemainingMs(controller.remainingMs());
    }, 250);

    return () => clearInterval(interval);
  }, [state.phase, state.pausedRemainingMs, state.endsAtMs, controller]);

  const handleStart = () => {
    controller.start();
  };

  const handlePause = () => {
    controller.pause();
  };

  const handleResume = () => {
    controller.resume();
  };

  const handleReset = () => {
    controller.reset();
  };

  const handleSkip = () => {
    controller.skip();
  };

  const handlePresetChange = (preset: PomoPreset) => {
    if (preset === '25/5') {
      controller.setPreset('25/5', 25, 5);
    } else if (preset === '50/10') {
      controller.setPreset('50/10', 50, 10);
    } else {
      controller.setPreset('custom', customFocus, customBreak);
    }
  };

  const handleCustomFocusChange = (val: number) => {
    const clamped = Math.max(1, Math.min(180, Math.round(val || 1)));
    setCustomFocus(clamped);
    if (prefs.pomo.preset === 'custom') {
      controller.setPreset('custom', clamped, customBreak);
    }
  };

  const handleCustomBreakChange = (val: number) => {
    const clamped = Math.max(1, Math.min(60, Math.round(val || 1)));
    setCustomBreak(clamped);
    if (prefs.pomo.preset === 'custom') {
      controller.setPreset('custom', customFocus, clamped);
    }
  };

  const isPaused = state.pausedRemainingMs !== null;

  const phaseLabel =
    state.phase === 'focus'
      ? 'Focus'
      : state.phase === 'break'
        ? 'Break'
        : 'Idle';

  const progress = timerProgress(state, remainingMs);
  const primary =
    state.phase === 'idle'
      ? { className: 'pomo-start-btn', onClick: handleStart, label: 'Start Pomodoro', icon: 'play' as const, text: 'Start' }
      : isPaused
        ? { className: 'pomo-resume-btn', onClick: handleResume, label: 'Resume Pomodoro', icon: 'play' as const, text: 'Resume' }
        : { className: 'pomo-pause-btn', onClick: handlePause, label: 'Pause Pomodoro', icon: 'pause' as const, text: 'Pause' };

  return (
    <div className="hud-panel hud-pomo-card">
      <div className="hud-title">
        <span>Pomodoro</span>
        <span className="pomo-phase-label hud-muted">{phaseLabel}</span>
      </div>

      <button
        type="button"
        className="hud-btn pomo-time-btn"
        onClick={() => setIsPickerOpen((open) => !open)}
        aria-label="Change timer length"
        aria-expanded={isPickerOpen}
        title="Change timer length"
      >
        <span className={`pomo-countdown ${state.phase}`}>{formatTimerMs(remainingMs)}</span>
      </button>

      <div
        className={`pomo-progress ${state.phase}`}
        role="progressbar"
        aria-label="Timer progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
      >
        <div style={{ width: `${progress * 100}%` }} />
      </div>

      <div className="hud-row">
        <button
          type="button"
          className={`hud-btn ${primary.className}`}
          style={{ flex: 1 }}
          onClick={primary.onClick}
          aria-label={primary.label}
        >
          <PixelIcon name={primary.icon} />
          {primary.text}
        </button>
        <button type="button" className="hud-btn pomo-reset-btn" onClick={handleReset} aria-label="Reset Pomodoro" title="Reset">
          <PixelIcon name="reset" />
        </button>
        <button type="button" className="hud-btn pomo-skip-btn" onClick={handleSkip} aria-label="Skip Pomodoro" title="Skip">
          <PixelIcon name="skip" />
        </button>
      </div>

      {isPickerOpen && (
        <div className="hud-column" style={{ marginTop: 8 }}>
          <div className="hud-row" style={{ justifyContent: 'space-between' }}>
            <label htmlFor="pomo-preset-select">Preset</label>
            <select
              id="pomo-preset-select"
              className="hud-input"
              style={{ width: 'auto' }}
              aria-label="Pomodoro Preset"
              value={prefs.pomo.preset}
              onChange={(e) => handlePresetChange(e.target.value as PomoPreset)}
            >
              <option value="25/5">25/5</option>
              <option value="50/10">50/10</option>
              <option value="custom">Custom</option>
            </select>
          </div>

          {prefs.pomo.preset === 'custom' && (
            <div className="hud-row">
              <label className="hud-muted" htmlFor="custom-focus-min">
                Focus (m)
                <input
                  id="custom-focus-min"
                  className="hud-input"
                  type="number"
                  min="1"
                  max="180"
                  aria-label="Custom Focus Minutes"
                  value={customFocus}
                  onChange={(e) => handleCustomFocusChange(Number(e.target.value))}
                />
              </label>
              <label className="hud-muted" htmlFor="custom-break-min">
                Break (m)
                <input
                  id="custom-break-min"
                  className="hud-input"
                  type="number"
                  min="1"
                  max="60"
                  aria-label="Custom Break Minutes"
                  value={customBreak}
                  onChange={(e) => handleCustomBreakChange(Number(e.target.value))}
                />
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
