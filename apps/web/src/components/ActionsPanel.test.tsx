import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EMOTE_IDS } from '@lofi/shared';
import {
  ActionsPanel,
  resetStandaloneEmoteCooldown,
} from './ActionsPanel';
import { CHARACTER_ACTIONS } from '../systems/actionsRegistry';
import { gameEvents } from '../engine/events';
import { gameEngine } from '../engine/game';
import { LocalPlayer } from '../entities/LocalPlayer';

describe('ActionsPanel', () => {
  beforeEach(() => {
    resetStandaloneEmoteCooldown();
    gameEvents.removeAllListeners();
    (gameEngine as any).player = undefined;
  });

  afterEach(() => {
    resetStandaloneEmoteCooldown();
    gameEvents.removeAllListeners();
    (gameEngine as any).player = undefined;
    vi.restoreAllMocks();
  });

  it('renders all registered character actions and all emotes with hotkeys', () => {
    render(<ActionsPanel activeAction="vibe" />);

    for (const action of CHARACTER_ACTIONS) {
      const btn = screen.getByRole('button', {
        name: new RegExp(`^action ${action.label}$`, 'i'),
      });
      expect(btn).toBeDefined();
      expect(btn.getAttribute('aria-pressed')).toBe(
        action.id === 'vibe' ? 'true' : 'false'
      );
    }

    expect(screen.getByText('V')).toBeDefined();

    for (const emoteId of EMOTE_IDS) {
      const btn = screen.getByRole('button', {
        name: new RegExp(`^emote ${emoteId}$`, 'i'),
      });
      expect(btn).toBeDefined();
    }

    for (const hotkey of ['1', '2', '3', '4', '5', '6']) {
      expect(screen.getByText(hotkey)).toBeDefined();
    }
  });

  it('delegates action clicks and touches to LocalPlayer.triggerAction when active', () => {
    const mockMap: any = {
      width: 10,
      height: 10,
      collision: new Array(100).fill(0),
    };
    const player = new LocalPlayer(mockMap, undefined, undefined, {
      skipPixi: true,
    });
    gameEngine.player = player;
    const triggerActionSpy = vi.spyOn(player, 'triggerAction');

    render(<ActionsPanel activeAction="idle" />);

    const sitBtn = screen.getByRole('button', { name: /action sit/i });
    fireEvent.click(sitBtn);
    expect(triggerActionSpy).toHaveBeenCalledWith('sit', expect.any(Number));
    expect(player.action).toBe('sit');

    const napBtn = screen.getByRole('button', { name: /action nap/i });
    fireEvent.touchEnd(napBtn);
    expect(triggerActionSpy).toHaveBeenCalledWith('sleep', expect.any(Number));
    expect(player.action).toBe('sleep');

    player.destroy();
  });

  it('fires emotes on click and touch and enforces 1000 ms cooldown', () => {
    vi.useFakeTimers();
    try {
      render(<ActionsPanel activeAction="idle" />);

      const emoteListener = vi.fn();
      gameEvents.on('localEmote', emoteListener);

      const coffeeBtn = screen.getByRole('button', { name: /emote coffee/i });
      fireEvent.click(coffeeBtn);
      expect(emoteListener).toHaveBeenCalledTimes(1);
      expect(emoteListener).toHaveBeenLastCalledWith({ emote: 'coffee' });

      vi.advanceTimersByTime(400);
      fireEvent.click(coffeeBtn);
      expect(emoteListener).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(700);
      const waveBtn = screen.getByRole('button', { name: /emote wave/i });
      fireEvent.touchEnd(waveBtn);
      expect(emoteListener).toHaveBeenCalledTimes(2);
      expect(emoteListener).toHaveBeenLastCalledWith({ emote: 'wave' });
    } finally {
      vi.useRealTimers();
    }
  });
});
