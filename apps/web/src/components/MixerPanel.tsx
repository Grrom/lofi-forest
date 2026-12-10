import React, { useState, useEffect } from 'react';
import { StorageManager, usePrefs } from '../systems/StorageManager';
import { audioEngine, AudioEngine, type MixerChannel } from '../audio/AudioEngine';

interface MixerPanelProps {
  engine?: AudioEngine;
}

const CHANNEL_LABELS: Record<MixerChannel, string> = {
  master: 'Master',
  music: 'Music',
  rain: 'Rain',
  wind: 'Wind',
  campfire: 'Campfire',
  ambience: 'Ambience',
  chatter: 'Chatter / Crowd',
};

const MAIN_CHANNELS: MixerChannel[] = ['master', 'music'];
const MORE_CHANNELS: MixerChannel[] = ['rain', 'wind', 'campfire', 'ambience', 'chatter'];

export const MixerPanel: React.FC<MixerPanelProps> = ({ engine = audioEngine }) => {
  const prefs = usePrefs();
  const volumes = prefs.volumes;
  const [currentTrack, setCurrentTrack] = useState<{ title: string; artist: string } | null>(
    () => engine.currentTrack()
  );

  useEffect(() => {
    setCurrentTrack(engine.currentTrack());
    const unsub = engine.onTrackChange((track) => {
      setCurrentTrack(track);
    });
    return unsub;
  }, [engine]);

  const handleSliderChange = (channel: MixerChannel, value: number) => {
    engine.setVolume?.(channel, value);
    // Persist in StorageManager; AudioEngine's subscription skips re-ramping since lastVolumes is updated
    StorageManager.update((prev) => ({
      volumes: {
        ...prev.volumes,
        [channel]: value,
      },
    }));
  };

  const slider = (ch: MixerChannel) => {
    const val = volumes[ch] ?? 0.5;
    const label = CHANNEL_LABELS[ch];
    return (
      <div key={ch} className="hud-row" style={{ justifyContent: 'space-between' }}>
        <label htmlFor={`slider-${ch}`} style={{ width: 100 }}>
          {label}
        </label>
        <input
          id={`slider-${ch}`}
          className="hud-range"
          type="range"
          aria-label={`${label} Volume`}
          min="0"
          max="1"
          step="0.01"
          value={val}
          onChange={(e) => handleSliderChange(ch, parseFloat(e.target.value))}
        />
        <span className="hud-muted" style={{ width: 36, textAlign: 'right' }}>
          {Math.round(val * 100)}%
        </span>
      </div>
    );
  };

  return (
    <div className="hud-panel hud-column hud-mixer-panel">
      <h2 className="hud-title">Audio Mixer</h2>
      {currentTrack && (
        <div className="hud-muted">
          ♫ {currentTrack.title} - {currentTrack.artist}
        </div>
      )}
      {MAIN_CHANNELS.map(slider)}
      <details>
        <summary style={{ cursor: 'pointer' }}>More sounds</summary>
        <div className="hud-column" style={{ marginTop: 6 }}>
          {MORE_CHANNELS.map(slider)}
        </div>
      </details>
    </div>
  );
};

export default MixerPanel;
