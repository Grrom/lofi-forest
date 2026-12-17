import React from 'react';
import type { EmoteId, PlayerAction } from '@lofi/shared';
import { PixelIcon } from '../ui/hud/PixelIcon';
import {
  CHARACTER_ACTIONS,
  EMOTE_DEFINITIONS,
  type ExpressiveActionId,
} from '../systems/actionsRegistry';
import { triggerLocalAction, triggerLocalEmote } from './ActionsPanel';

export interface ActionsDockProps {
  activeAction: PlayerAction;
  onTriggerAction?: (actionId: ExpressiveActionId) => void;
  onTriggerEmote?: (emoteId: EmoteId) => void;
}

/** Actions and emotes, always on screen along the bottom middle. */
export function ActionsDock({ activeAction, onTriggerAction, onTriggerEmote }: ActionsDockProps) {
  const press = (fn: () => void) => ({
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      if (e.detail > 0) e.currentTarget.blur();
      fn();
    },
    onTouchEnd: (e: React.TouchEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.blur();
      fn();
    },
  });

  return (
    <div className="hud-dock hud-row" role="region" aria-label="Actions and Emotes">
      <div className="hud-dock-group hud-row" role="group" aria-label="Character actions">
        {CHARACTER_ACTIONS.map((action) => (
          <button
            key={action.id}
            type="button"
            className={`hud-btn hud-column hud-dock-btn hud-action-btn-${action.id}`}
            aria-label={`Action ${action.label}`}
            aria-pressed={activeAction === action.id}
            title={action.hotkey ? `${action.description} (${action.hotkey})` : action.description}
            {...press(() =>
              onTriggerAction
                ? onTriggerAction(action.id)
                : triggerLocalAction(action.id, activeAction)
            )}
          >
            <PixelIcon name={action.icon} />
            <span className="hud-muted">{action.hotkey || action.label}</span>
          </button>
        ))}
      </div>
      <div className="hud-dock-sep" aria-hidden="true" />
      <div className="hud-dock-group hud-row" role="toolbar" aria-label="Emotes">
        {EMOTE_DEFINITIONS.map((emote) => (
          <button
            key={emote.id}
            type="button"
            className={`hud-btn hud-column hud-dock-btn hud-emote-btn hud-emote-btn-${emote.id}`}
            aria-label={`Emote ${emote.id}`}
            title={`${emote.label} (${emote.hotkey})`}
            {...press(() =>
              onTriggerEmote ? onTriggerEmote(emote.id) : triggerLocalEmote(emote.id)
            )}
          >
            <PixelIcon name={emote.icon} />
            <span className="hud-muted">{emote.hotkey}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
