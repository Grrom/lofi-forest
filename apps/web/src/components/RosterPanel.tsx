import React, { useState, useEffect } from 'react';
import type { PlayerNetState } from '@lofi/shared';
import { gameEvents } from '../engine/events';
import { gameEngine } from '../engine/game';

export interface RosterPanelProps {
  players?: PlayerNetState[] | Map<string, PlayerNetState>;
  teleportNear?: (x: number, y: number) => void;
  onTeleportNear?: (x: number, y: number) => void;
}

export const RosterPanel: React.FC<RosterPanelProps> = ({
  players: propPlayers,
  teleportNear,
  onTeleportNear,
}) => {
  const [eventPlayers, setEventPlayers] = useState<Map<string, PlayerNetState>>(() => new Map());

  useEffect(() => {
    if (propPlayers !== undefined) return;
    const unsub = gameEvents.on('playersChanged', ({ players }) => {
      setEventPlayers(new Map(players));
    });
    return unsub;
  }, [propPlayers]);

  const playerList: PlayerNetState[] =
    propPlayers !== undefined
      ? Array.isArray(propPlayers)
        ? propPlayers
        : Array.from(propPlayers.values())
      : Array.from(eventPlayers.values());

  const handlePlayerClick = (p: PlayerNetState) => {
    if (teleportNear) {
      teleportNear(p.x, p.y);
    } else if (onTeleportNear) {
      onTeleportNear(p.x, p.y);
    } else if (gameEngine?.player?.teleportNear) {
      gameEngine.player.teleportNear(p.x, p.y);
    }
  };

  return (
    <div
      className="hud-roster-panel hud-column"
      role="region"
      aria-label="Player Roster"
    >
      <div>
        Players ({playerList.length})
      </div>
      {playerList.length === 0 ? (
        <div className="hud-muted">No players nearby</div>
      ) : (
        <div>
          {playerList.map((p) => (
            <button
              key={p.id}
              type="button"
              className="hud-btn roster-entry hud-roster-btn"
              onClick={() => handlePlayerClick(p)}
              aria-label={`Teleport to ${p.name}`}
            >
              <span
              >
                {p.name}
              </span>
              {p.pomo && p.pomo !== 'none' && (
                <span className="hud-badge">
                  {p.pomo}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default RosterPanel;
