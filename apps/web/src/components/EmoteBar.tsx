import React from 'react';
import { EMOTE_IDS, type EmoteId } from '@lofi/shared';
import { gameEngine } from '../engine/game';
import { gameEvents } from '../engine/events';
import { PixelIcon } from '../ui/hud/PixelIcon';

export const EMOTE_DATA: Record<
  EmoteId,
  { hotkey: string; label: string; icon: string }
> = {
  heart: { hotkey: '1', label: 'Heart', icon: '❤️' },
  coffee: { hotkey: '2', label: 'Coffee', icon: '☕' },
  music: { hotkey: '3', label: 'Music', icon: '🎵' },
  wave: { hotkey: '4', label: 'Wave', icon: '👋' },
  zzz: { hotkey: '5', label: 'Zzz', icon: '💤' },
  sparkle: { hotkey: '6', label: 'Sparkle', icon: '✨' },
};

let standaloneLastEmoteTime = -Infinity;

export function triggerLocalEmote(
  emoteId: EmoteId,
  now: number = Date.now()
): boolean {
  if (gameEngine?.player) {
    return gameEngine.player.triggerEmote(emoteId, now);
  }
  if (now - standaloneLastEmoteTime < 1000) {
    return false;
  }
  standaloneLastEmoteTime = now;
  gameEvents.emit('localInput', {});
  gameEvents.emit('localEmote', { emote: emoteId });
  return true;
}

export function resetStandaloneEmoteCooldown(): void {
  standaloneLastEmoteTime = -Infinity;
}

export function EmoteBar() {
  const handleEmoteClick = (emoteId: EmoteId) => {
    triggerLocalEmote(emoteId);
  };

  return (
    <div
      className="hud-emote-bar hud-row"
      role="toolbar"
      aria-label="Emotes"
    >
      {EMOTE_IDS.map((id) => {
        const data = EMOTE_DATA[id];
        return (
          <button
            key={id}
            type="button"
            className={`hud-btn hud-column hud-emote-btn hud-emote-btn-${id}`}
            aria-label={`Emote ${id}`}
            title={`${data.label} (${data.hotkey})`}
            onClick={(e) => {
              e.currentTarget.blur();
              handleEmoteClick(id);
            }}
            onTouchEnd={(e) => {
              e.preventDefault();
              e.currentTarget.blur();
              handleEmoteClick(id);
            }}
          >
            <PixelIcon name={id} />
            <span className="hud-muted">{data.hotkey}</span>
          </button>
        );
      })}
    </div>
  );
}
