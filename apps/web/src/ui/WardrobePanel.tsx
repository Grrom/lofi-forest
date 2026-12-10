import React, { useState, useEffect } from 'react';
import { StorageManager, usePrefs } from '../systems/StorageManager';
import { assetLoader } from '../engine/assets/AssetLoader';
import { SHIRT_COLORS, resolveShirt } from '../engine/character/look';
import { HAT_IDS, PUBLIC_ROOM_CODE, sanitizeName, type HatId } from '@lofi/shared';
import { parseRoomParam } from '../net/createTransport';
import { gameEngine } from '../engine/game';

export const PALETTE_PRESETS = Object.values(SHIRT_COLORS);

export interface WardrobePanelProps {
  onClose?: () => void;
  isLobby?: boolean;
  serverName?: string | null;
}

export function WardrobePanel({
  onClose,
  isLobby: propIsLobby,
}: WardrobePanelProps) {
  const prefs = usePrefs();
  const [name, setName] = useState(prefs.profile.name);

  const isLobby =
    propIsLobby ??
    (parseRoomParam() === PUBLIC_ROOM_CODE ||
      gameEngine?.transport?.mode === 'public');

  // Sync state if prefs change externally
  useEffect(() => {
    if (sanitizeName(name) !== prefs.profile.name) {
      setName(prefs.profile.name);
    }
  }, [prefs.profile.name]);

  // Hat options from manifest or shared constants
  const hats: readonly (HatId | string)[] =
    assetLoader.getManifest()?.sprites?.hats?.map((h) => h.id) ?? HAT_IDS;

  const currentHat = prefs.profile.outfit.hatId;
  // Older saved colours highlight the shirt they now render as
  const currentColor = SHIRT_COLORS[resolveShirt(prefs.profile.outfit.colorHex)];

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Block invalid characters as you type: letters, digits, and spaces only, max 16 chars
    const filtered = raw.replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 16);
    setName(filtered);
    if (filtered.trim().length > 0) {
      StorageManager.update((prev) => ({
        profile: {
          ...prev.profile,
          name: filtered,
        },
      }));
    }
  };

  const handleNameBlur = () => {
    if (name.trim().length === 0) {
      setName('Wanderer');
      StorageManager.update((prev) => ({
        profile: {
          ...prev.profile,
          name: 'Wanderer',
        },
      }));
    } else {
      const sanitized = sanitizeName(name);
      setName(sanitized);
      StorageManager.update((prev) => ({
        profile: {
          ...prev.profile,
          name: sanitized,
        },
      }));
    }
  };

  const handleSelectHat = (hatId: string) => {
    StorageManager.update((prev) => ({
      profile: {
        ...prev.profile,
        outfit: {
          ...prev.profile.outfit,
          hatId,
        },
      },
    }));
  };

  const handleSelectColor = (colorHex: string) => {
    StorageManager.update((prev) => ({
      profile: {
        ...prev.profile,
        outfit: {
          ...prev.profile.outfit,
          colorHex,
        },
      },
    }));
  };

  return (
    <div
      className="wardrobe-panel"
      role="dialog"
      aria-label="Wardrobe"
    >
      <div className="hud-title">
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 400 }}>
          Wardrobe
        </h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="hud-btn"
            aria-label="Close Wardrobe"
          >
            ✕
          </button>
        )}
      </div>

      {/* Name Input */}
      <div>
        <label
          htmlFor="wardrobe-name-input"
        >
          Character Name
        </label>
        <input
          id="wardrobe-name-input"
          className="hud-input"
          type="text"
          value={name}
          maxLength={16}
          onChange={handleNameChange}
          onBlur={handleNameBlur}
          aria-label="Character Name"
          placeholder="Wanderer"
        />
        {isLobby && (
          <div
            className="wardrobe-name-hint hud-muted"
          >
            Custom names appear in your own rooms only
          </div>
        )}
      </div>

      {/* Palette Presets */}
      <div style={{ margin: '10px 0' }}>
        <div>Clothing Color</div>
        <div className="hud-wrap">
          {PALETTE_PRESETS.map((color) => {
            const isSelected = currentColor === color;
            return (
              <button
                key={color}
                type="button"
                className="hud-swatch"
                onClick={() => handleSelectColor(color)}
                aria-pressed={isSelected}
                style={{ backgroundColor: color, borderColor: isSelected ? 'var(--hud-text)' : 'var(--hud-outline)' }}
                aria-label={`Palette: ${color}`}
              />
            );
          })}
        </div>
      </div>

      {/* Hat Picker */}
      <div>
        <div>Hat</div>
        <div className="hud-wrap">
          {hats.map((hatId) => {
            const isSelected = currentHat === hatId;
            return (
              <button
                key={hatId}
                type="button"
                className="hud-btn"
                onClick={() => handleSelectHat(hatId)}
                aria-pressed={isSelected}
                style={{ textTransform: 'capitalize' }}
                aria-label={`Hat: ${hatId}`}
              >
                {hatId}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default WardrobePanel;
