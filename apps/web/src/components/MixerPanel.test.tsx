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
  // MixerPanel renders an NPCs & Crowd slider; changing it persists and calls setVolume('npcs', v).
  it("renders an NPCs & Crowd slider; changing it persists and calls setVolume('npcs', v)", () => {
    const engine = new AudioEngine(createMockAudioContext(0));
    const setVolumeSpy = vi.spyOn(engine, 'setVolume');

    render(<MixerPanel engine={engine} />);

    expect(screen.getByText('NPCs & Crowd')).toBeDefined();
    const npcsSlider = screen.getByLabelText('NPCs & Crowd Volume') as HTMLInputElement;
    expect(npcsSlider.value).toBe('0.5');

    fireEvent.change(npcsSlider, { target: { value: '0.25' } });

    expect(npcsSlider.value).toBe('0.25');
    expect(StorageManager.get().volumes.npcs).toBe(0.25);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).volumes.npcs).toBe(0.25);
    expect(setVolumeSpy).toHaveBeenCalledTimes(1);
    expect(setVolumeSpy).toHaveBeenCalledWith('npcs', 0.25);

    engine.destroy();
  });

  it('renders all six mixer channel sliders with default values and persists Weather changes', () => {
    const engine = new AudioEngine(createMockAudioContext(0));
    const setVolumeSpy = vi.spyOn(engine, 'setVolume');
    render(<MixerPanel engine={engine} />);

    expect((screen.getByLabelText('Master Volume') as HTMLInputElement).value).toBe('0.8');
    expect((screen.getByLabelText('Music Volume') as HTMLInputElement).value).toBe('0.6');
    expect((screen.getByLabelText('Player Volume') as HTMLInputElement).value).toBe('0.5');
    const weatherSlider = screen.getByLabelText('Weather Volume') as HTMLInputElement;
    expect(weatherSlider.value).toBe('0.5');
    expect((screen.getByLabelText('NPCs & Crowd Volume') as HTMLInputElement).value).toBe('0.5');
    expect((screen.getByLabelText('Environment Volume') as HTMLInputElement).value).toBe('0.5');

    fireEvent.change(weatherSlider, { target: { value: '0.65' } });
    expect(StorageManager.get().volumes.weather).toBe(0.65);
    expect(setVolumeSpy).toHaveBeenCalledWith('weather', 0.65);
    engine.destroy();
  });
});
