import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WardrobePanel } from './WardrobePanel';
import { StorageManager } from '../systems/StorageManager';

describe('WardrobePanel', () => {
  beforeEach(() => {
    localStorage.clear();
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

    // nothing is stored until Save, which stores the sanitized name
    expect(StorageManager.get().profile.name).not.toBe('Hero123456789012');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(StorageManager.get().profile.name).toBe('Hero123456789012');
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

    // Clear input again
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');

    // On blur, empty string falls back to Wanderer
    fireEvent.blur(input);
    expect(input.value).toBe('Wanderer');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(StorageManager.get().profile.name).toBe('Wanderer');
  });

  // what ends up stored once you press Save (a no-op when there is nothing to save)
  const outfit = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    return StorageManager.get().profile.outfit;
  };
  const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('changes stay a draft until Save: storage and the game keep the old outfit', () => {
    const before = StorageManager.get().profile;
    render(<WardrobePanel />);
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    click('Top: Hoodie');
    fireEvent.change(screen.getByLabelText(/character name/i), { target: { value: 'Moss' } });
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
    expect(save.disabled).toBe(false);
    expect(StorageManager.get().profile).toEqual(before);
    fireEvent.click(save);
    expect(StorageManager.get().profile.outfit.wear).toBe('t=hoodie');
    expect(StorageManager.get().profile.name).toBe('Moss');
    expect(screen.getByRole('status').textContent).toBe('Saved');
    expect(save.disabled).toBe(true);
  });

  it('closing without saving throws the draft away', () => {
    const { unmount } = render(<WardrobePanel />);
    click('Top: Hoodie');
    click('Randomize');
    unmount();
    expect(StorageManager.get().profile.outfit.wear).toBeUndefined();
    render(<WardrobePanel />);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Top: Hoodie' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('Reset and Randomize are drafts too, until Save', () => {
    render(<WardrobePanel />);
    click('Top: Hoodie');
    click('Save');
    click('Reset');
    expect(StorageManager.get().profile.outfit.wear).toBe('t=hoodie');
    click('Save');
    expect(StorageManager.get().profile.outfit.wear).toBeUndefined();
  });

  it('an original shirt colour is stored in colorHex, where older clients can see it', () => {
    render(<WardrobePanel />);
    click('Top color: Sage');
    expect(outfit().colorHex).toBe('#6b8e78');
    expect(outfit().wear).toBeUndefined();
  });

  it('a new shirt colour is stored in wear, and going back to an original one clears it', () => {
    render(<WardrobePanel />);
    click('Top color: Denim');
    expect(outfit().wear).toBe('tc=denim');
    click('Top color: Rust');
    expect(outfit().wear).toBeUndefined();
    expect(outfit().colorHex).toBe('#b85344');
  });

  it('picks a top and its accent', () => {
    render(<WardrobePanel />);
    click('Top: Hoodie');
    click('Top accent: Mustard');
    expect(outfit().wear).toBe('t=hoodie,ta=mustard');
  });

  it('picks bottoms and shoes with their colours', () => {
    render(<WardrobePanel />);
    openTab('Bottom');
    click('Bottom: Overalls');
    click('Bottom color: Forest');
    openTab('Shoes');
    click('Shoes: Boots');
    click('Shoe color: Oak');
    expect(outfit().wear).toBe('b=overalls,bc=forest,s=boots,sc=oak');
  });

  it('every hat can be picked, and a new hat arrives in its own colours', () => {
    render(<WardrobePanel />);
    openTab('Hat');
    expect(screen.getAllByRole('button', { name: /^Hat: / })).toHaveLength(12);
    click('Hat: Witch');
    expect(outfit().hatId).toBe('witch');
    click('Hat color: Berry');
    click('Hat accent: Cream');
    expect(outfit().wear).toBe('hc=berry,ha=cream');
    click('Hat: Frog');
    expect(outfit().hatId).toBe('frog');
    expect(outfit().wear).toBeUndefined();
  });

  it('picks glasses, and hides the frame colour when there are none', () => {
    render(<WardrobePanel />);
    openTab('Glasses');
    click('Frame color: Red');
    expect(outfit().wear).toBe('gc=red');
    click('Glasses: None');
    expect(screen.queryByRole('button', { name: /^Frame color/ })).toBeNull();
  });

  it('picks skin, hair style and hair colour', () => {
    render(<WardrobePanel />);
    openTab('Body');
    click('Skin: Deep');
    click('Hair: Curly');
    click('Hair color: Orange');
    expect(outfit().wear).toBe('k=deep,h=curly,rc=orange');
  });

  it('picks a gender, and Neutral stores nothing', () => {
    render(<WardrobePanel />);
    openTab('Body');
    click('Gender: Male');
    expect(outfit().wear).toBe('x=male');
    click('Gender: Neutral');
    expect(outfit().wear).toBeUndefined();
  });

  it('picking Female with the default short hair starts with a bob', () => {
    render(<WardrobePanel />);
    openTab('Body');
    click('Gender: Female');
    expect(outfit().wear).toBe('x=female,h=bob');
  });

  it('picking Female keeps a hair style that was already chosen', () => {
    render(<WardrobePanel />);
    openTab('Body');
    click('Hair: Curly');
    click('Gender: Female');
    expect(outfit().wear).toBe('x=female,h=curly');
  });

  it('offers a mustache to Male only and bangs to Female only', () => {
    const has = (name: string) => screen.queryByRole('button', { name }) !== null;
    render(<WardrobePanel />);
    openTab('Body');
    expect(has('Facial hair: Mustache') || has('Bangs: Straight')).toBe(false);
    click('Gender: Male');
    expect(has('Facial hair: Mustache')).toBe(true);
    expect(has('Bangs: Straight')).toBe(false);
    click('Facial hair: Mustache');
    expect(outfit().wear).toBe('x=male,f=mustache');
    click('Gender: Female');
    expect(has('Facial hair: Mustache')).toBe(false);
    click('Bangs: Side-swept');
    // the mustache choice is remembered (it just isn't drawn on a female build)
    expect(outfit().wear).toBe('x=female,f=mustache,bg=side,h=bob');
    click('Gender: Male');
    expect(has('Bangs: Side-swept')).toBe(false);
    expect(screen.getByRole('button', { name: 'Facial hair: Mustache' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('Reset returns to the original character', () => {
    render(<WardrobePanel />);
    click('Top: Flannel');
    click('Top color: Moss');
    openTab('Hat');
    click('Hat: Mushroom');
    click('Reset');
    expect(outfit()).toEqual({ baseId: 'default', hatId: 'none', colorHex: '#1a1c23' });
  });

  it('Randomize changes the outfit to valid choices', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    render(<WardrobePanel />);
    click('Randomize');
    vi.mocked(Math.random).mockRestore();
    expect(outfit().hatId).toBe('witch');
    expect(outfit().wear).toContain('t=tank');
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
