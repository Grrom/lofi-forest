import React, { useState, useEffect } from 'react';
import { audioEngine, AudioEngine } from '../audio/AudioEngine';

interface AudioUnlockPillProps {
  engine?: AudioEngine;
}

export const AudioUnlockPill: React.FC<AudioUnlockPillProps> = ({ engine = audioEngine }) => {
  const [unlocked, setUnlocked] = useState(() => engine.isUnlocked());

  useEffect(() => {
    if (engine.isUnlocked()) {
      setUnlocked(true);
      return;
    }
    const unsub = engine.onUnlock(() => {
      setUnlocked(true);
    });
    return unsub;
  }, [engine]);

  if (unlocked) {
    return null;
  }

  return (
    <button
      type="button"
      className="hud-btn audio-unlock-pill"
      onClick={() => engine.unlock()}
    >
      Click to enable sound
    </button>
  );
};

export default AudioUnlockPill;
