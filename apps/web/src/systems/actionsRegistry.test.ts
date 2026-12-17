import { describe, it, expect } from 'vitest';
import { EMOTE_IDS } from '@lofi/shared';
import {
  CHARACTER_ACTIONS,
  EMOTE_DATA,
  EMOTE_DEFINITIONS,
  getActionFromKey,
  getCharacterActionDef,
  getEmoteFromKey,
  isExpressiveAction,
} from './actionsRegistry';
import { ICONS } from '../ui/hud/PixelIcon';

describe('actionsRegistry', () => {
  it('registers all starter character actions with valid icons and unique ids', () => {
    const ids = CHARACTER_ACTIONS.map((a) => a.id);
    expect(ids).toEqual(['vibe', 'sit', 'celebrate', 'sleep']);
    expect(new Set(ids).size).toBe(ids.length);

    for (const def of CHARACTER_ACTIONS) {
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(0);
      expect(ICONS[def.icon]).toBeDefined();
      expect(isExpressiveAction(def.id)).toBe(true);
      expect(getCharacterActionDef(def.id)).toEqual(def);
    }

    expect(isExpressiveAction('walk')).toBe(false);
    expect(getCharacterActionDef('idle')).toBeUndefined();
  });

  it('derives EMOTE_DEFINITIONS from EMOTE_IDS with valid icons and hotkeys', () => {
    expect(EMOTE_DEFINITIONS.map((e) => e.id)).toEqual([...EMOTE_IDS]);
    for (const id of EMOTE_IDS) {
      const def = EMOTE_DATA[id];
      expect(def).toBeDefined();
      expect(ICONS[def.icon]).toBeDefined();
      expect(def.hotkey.length).toBeGreaterThan(0);
    }
  });

  it('resolves keyboard codes to actions and emotes', () => {
    expect(getActionFromKey('KeyV')).toBe('vibe');
    expect(getActionFromKey('KeyW')).toBeNull();

    expect(getEmoteFromKey('Digit1')).toBe('heart');
    expect(getEmoteFromKey('Numpad3')).toBe('music');
    expect(getEmoteFromKey('', '6')).toBe('sparkle');
    expect(getEmoteFromKey('Digit9')).toBeNull();
  });
});
