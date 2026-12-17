import React from 'react';
import type { EmoteId, PlayerAction } from '@lofi/shared';
import { gameEngine } from '../engine/game';
import { gameEvents } from '../engine/events';
import { PixelIcon } from '../ui/hud/PixelIcon';
import {
  CHARACTER_ACTIONS,
  EMOTE_DEFINITIONS,
  type ExpressiveActionId,
} from '../systems/actionsRegistry';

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

export function triggerLocalAction(
  actionId: ExpressiveActionId,
  currentAction: PlayerAction = 'idle',
  now: number = Date.now()
): PlayerAction {
  if (gameEngine?.player) {
    return gameEngine.player.triggerAction(actionId, now);
  }
  const next: PlayerAction = currentAction === actionId ? 'idle' : actionId;
  gameEvents.emit('localInput', {});
  gameEvents.emit('playerActionChanged', { action: next });
  return next;
}

export interface ActionsPanelProps {
  activeAction: PlayerAction;
  onTriggerAction?: (actionId: ExpressiveActionId) => void;
  onTriggerEmote?: (emoteId: EmoteId) => void;
}

export function ActionsPanel({
  activeAction,
  onTriggerAction,
  onTriggerEmote,
}: ActionsPanelProps) {
  const handleAction = (actionId: ExpressiveActionId) => {
    if (onTriggerAction) {
      onTriggerAction(actionId);
    } else {
      triggerLocalAction(actionId, activeAction);
    }
  };

  const handleEmote = (emoteId: EmoteId) => {
    if (onTriggerEmote) {
      onTriggerEmote(emoteId);
    } else {
      triggerLocalEmote(emoteId);
    }
  };

  return (
    <div
      className="hud-panel hud-column hud-actions-panel"
      role="region"
      aria-label="Actions and Emotes"
    >
      <h2 className="hud-title">Actions &amp; Emotes</h2>

      <div className="hud-actions-section hud-column">
        <div className="hud-muted">Actions</div>
        <div
          className="hud-actions-grid"
          role="group"
          aria-label="Character actions"
        >
          {CHARACTER_ACTIONS.map((action) => {
            const isActive = activeAction === action.id;
            const title = action.hotkey
              ? `${action.description} (${action.hotkey})`
              : action.description;
            return (
              <button
                key={action.id}
                type="button"
                className={`hud-btn hud-action-item hud-action-btn-${action.id}`}
                aria-label={`Action ${action.label}`}
                aria-pressed={isActive}
                title={title}
                onClick={(e) => {
                  if (e.detail > 0) e.currentTarget.blur();
                  handleAction(action.id);
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  e.currentTarget.blur();
                  handleAction(action.id);
                }}
              >
                <PixelIcon name={action.icon} />
                <span className="hud-action-label">{action.label}</span>
                {action.hotkey && (
                  <span className="hud-muted hud-key-hint">{action.hotkey}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="hud-actions-section hud-column">
        <div className="hud-muted">Emotes</div>
        <div
          className="hud-emotes-grid"
          role="toolbar"
          aria-label="Emotes"
        >
          {EMOTE_DEFINITIONS.map((emote) => (
            <button
              key={emote.id}
              type="button"
              className={`hud-btn hud-column hud-emote-btn hud-emote-btn-${emote.id}`}
              aria-label={`Emote ${emote.id}`}
              title={`${emote.label} (${emote.hotkey})`}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                handleEmote(emote.id);
              }}
              onTouchEnd={(e) => {
                e.preventDefault();
                e.currentTarget.blur();
                handleEmote(emote.id);
              }}
            >
              <PixelIcon name={emote.icon} />
              <span>{emote.label}</span>
              <span className="hud-muted">{emote.hotkey}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
