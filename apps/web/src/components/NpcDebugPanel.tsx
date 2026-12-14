import React from 'react';
import { gameEngine } from '../engine/game';
import { debugSendDuckToBank, debugSendDuckToWater } from '../systems/npc/duckNpc';
import { debugSendFrogToWater, debugSendFrogToLand } from '../systems/npc/frogNpc';

/**
 * TEMPORARY debug panel: buttons to force every duck/frog to switch between land and water on
 * demand, bypassing their normal random decision, so the bank-waddle / water-dip behaviour is
 * easy to see without waiting on it. Dev-only (gated by import.meta.env.DEV); safe to delete this
 * file and its mount point in App.tsx once the behaviour has been checked.
 */
export const NpcDebugPanel: React.FC = () => {
  const npcs = gameEngine.npcManager;

  const sendDucks = (toBank: boolean) => {
    if (!npcs) return;
    for (const duck of npcs.ducks) {
      if (toBank) debugSendDuckToBank(duck.state);
      else debugSendDuckToWater(duck.state);
    }
  };

  const sendFrogs = (toWater: boolean) => {
    if (!npcs) return;
    const nowMs = Date.now();
    for (const frog of npcs.frogs) {
      if (toWater) debugSendFrogToWater(frog.state, nowMs);
      else debugSendFrogToLand(frog.state, nowMs);
    }
  };

  return (
    <div
      className="hud-panel hud-column"
      style={{ position: 'fixed', bottom: 12, right: 12, zIndex: 9999, gap: 6, padding: 10, opacity: 0.92 }}
    >
      <div className="hud-title" style={{ fontSize: 12 }}>
        NPC Debug (dev only)
      </div>
      <div className="hud-row" style={{ gap: 6 }}>
        <span className="hud-muted" style={{ width: 56 }}>
          Ducks
        </span>
        <button type="button" className="hud-btn" onClick={() => sendDucks(true)}>
          Go to land
        </button>
        <button type="button" className="hud-btn" onClick={() => sendDucks(false)}>
          Go to water
        </button>
      </div>
      <div className="hud-row" style={{ gap: 6 }}>
        <span className="hud-muted" style={{ width: 56 }}>
          Frogs
        </span>
        <button type="button" className="hud-btn" onClick={() => sendFrogs(true)}>
          Go to water
        </button>
        <button type="button" className="hud-btn" onClick={() => sendFrogs(false)}>
          Go to land
        </button>
      </div>
    </div>
  );
};

export default NpcDebugPanel;
