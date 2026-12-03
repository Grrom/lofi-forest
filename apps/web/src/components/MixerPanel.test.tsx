import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MixerPanel } from './MixerPanel';
import { StorageManager, STORAGE_KEY } from '../systems/StorageManager';
import { AudioEngine, audioEngine } from '../audio/AudioEngine';
import { createMockAudioContext } from '../audio/mockAudioContext';

describe('MixerPanel', () => {
  beforeEach(() => {
    localStorage.clear();
    StorageManager.reset();
    audioEngine.resetForTest(createMockAudioContext(0));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // MixerPanel renders a Chatter / Crowd slider; changing it persists and calls setVolume('chatter', v).
  it("MixerPanel renders a Chatter / Crowd slider; changing it persists and calls setVolume('chatter', v)", () => {
    const engine = new AudioEngine(createMockAudioContext(0));
    const setVolumeSpy = vi.spyOn(engine, 'setVolume');

    render(<MixerPanel engine={engine} />);

    expect(screen.getByText('Chatter / Crowd')).toBeDefined();
    const chatterSlider = screen.getByLabelText('Chatter / Crowd Volume') as HTMLInputElement;
    expect(chatterSlider.value).toBe('0.5');

    fireEvent.change(chatterSlider, { target: { value: '0.25' } });

    expect(chatterSlider.value).toBe('0.25');
    expect(StorageManager.get().volumes.chatter).toBe(0.25);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).volumes.chatter).toBe(0.25);
    expect(setVolumeSpy).toHaveBeenCalledTimes(1);
    expect(setVolumeSpy).toHaveBeenCalledWith('chatter', 0.25);

    engine.destroy();
  });

  it('renders all six mixer channel sliders with default values', () => {
    render(<MixerPanel />);

    expect((screen.getByLabelText('Master Volume') as HTMLInputElement).value).toBe('0.8');
    expect((screen.getByLabelText('Music Volume') as HTMLInputElement).value).toBe('0.6');
    expect((screen.getByLabelText('Rain Volume') as HTMLInputElement).value).toBe('0.5');
    expect((screen.getByLabelText('Campfire Volume') as HTMLInputElement).value).toBe('0.5');
    expect((screen.getByLabelText('Ambience Volume') as HTMLInputElement).value).toBe('0.5');
    expect((screen.getByLabelText('Chatter / Crowd Volume') as HTMLInputElement).value).toBe('0.5');
  });
});
