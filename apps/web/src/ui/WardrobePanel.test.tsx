import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WardrobePanel, PALETTE_PRESETS } from './WardrobePanel';
import { StorageManager } from '../systems/StorageManager';

describe('WardrobePanel', () => {
  beforeEach(() => {
    StorageManager.reset();
  });

  afterEach(() => {
    StorageManager.reset();
  });

  // Acceptance criterion:
  // Test: the wardrobe name input rejects !/emoji and caps at 16, and saving updates StorageManager.
  it('the wardrobe name input rejects !/emoji and caps at 16, and saving updates StorageManager', () => {
    render(<WardrobePanel />);

    const input = screen.getByLabelText(/character name/i) as HTMLInputElement;
    expect(input).toBeDefined();

    // Type name with exclamation marks, emojis, and length > 16
    // 'Hero!😀1234567890123456789'
    // Characters rejected: '!' and '😀'
    // Remaining valid: 'Hero1234567890123456789'
    // Capped at 16: 'Hero123456789012'
    fireEvent.change(input, { target: { value: 'Hero!😀1234567890123456789' } });

    expect(input.value).toBe('Hero123456789012');
    expect(input.value.length).toBe(16);
    expect(input.value).not.toContain('!');
    expect(input.value).not.toContain('😀');

    // StorageManager should be updated immediately with the sanitized name
    const stored = StorageManager.get();
    expect(stored.profile.name).toBe('Hero123456789012');
  });

  it('allows clearing the name input without immediately snapping back to Wanderer while typing, and falls back to Wanderer on blur if empty', () => {
    render(<WardrobePanel />);

    const input = screen.getByLabelText(/character name/i) as HTMLInputElement;

    // Clear input
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');

    // Type a new character
    fireEvent.change(input, { target: { value: 'A' } });
    expect(input.value).toBe('A');
    expect(StorageManager.get().profile.name).toBe('A');

    // Clear input again
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');

    // On blur, empty string falls back to Wanderer
    fireEvent.blur(input);
    expect(input.value).toBe('Wanderer');
    expect(StorageManager.get().profile.name).toBe('Wanderer');
  });

  it('selects from 6 palette presets and updates StorageManager immediately', () => {
    render(<WardrobePanel />);

    expect(PALETTE_PRESETS).toHaveLength(6);

    // Pick forest green '#6b8e78'
    const colorBtn = screen.getByRole('button', { name: 'Palette: #6b8e78' });
    fireEvent.click(colorBtn);

    expect(StorageManager.get().profile.outfit.colorHex).toBe('#6b8e78');

    // Pick cozy amber '#b85344'
    const amberBtn = screen.getByRole('button', { name: 'Palette: #b85344' });
    fireEvent.click(amberBtn);

    expect(StorageManager.get().profile.outfit.colorHex).toBe('#b85344');
  });

  it('selects hat from manifest hats and updates StorageManager immediately', () => {
    render(<WardrobePanel />);

    const beanieBtn = screen.getByRole('button', { name: 'Hat: beanie' });
    fireEvent.click(beanieBtn);

    expect(StorageManager.get().profile.outfit.hatId).toBe('beanie');

    const flowerBtn = screen.getByRole('button', { name: 'Hat: flower' });
    fireEvent.click(flowerBtn);

    expect(StorageManager.get().profile.outfit.hatId).toBe('flower');
  });

  it('calls onClose when close button is clicked', () => {
    const handleClose = vi.fn();
    render(<WardrobePanel onClose={handleClose} />);

    const closeBtn = screen.getByRole('button', { name: /close wardrobe/i });
    fireEvent.click(closeBtn);

    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('in the lobby, the wardrobe name field shows the hint "Custom names appear in your own rooms only"', () => {
    render(<WardrobePanel isLobby={true} />);
    expect(
      screen.getByText('Custom names appear in your own rooms only')
    ).toBeDefined();
  });

  it('does not show the lobby hint when not in the lobby', () => {
    render(<WardrobePanel isLobby={false} />);
    expect(
      screen.queryByText('Custom names appear in your own rooms only')
    ).toBeNull();
  });
});
