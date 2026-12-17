import React from 'react';
import { EMOTE_IDS, type EmoteId } from '@lofi/shared';
import { PixelIcon } from '../ui/hud/PixelIcon';
import { EMOTE_DATA } from '../systems/actionsRegistry';
import {
  triggerLocalEmote,
  resetStandaloneEmoteCooldown,
} from './ActionsPanel';

export { EMOTE_DATA, triggerLocalEmote, resetStandaloneEmoteCooldown };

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
            <PixelIcon name={data.icon} />
            <span className="hud-muted">{data.hotkey}</span>
          </button>
        );
      })}
    </div>
  );
}
