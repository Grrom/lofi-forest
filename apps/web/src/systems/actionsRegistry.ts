import { EMOTE_IDS, type EmoteId, type PlayerAction } from '@lofi/shared';
import type { IconName } from '../ui/hud/PixelIcon';

/** Subset of PlayerAction values exposed as user-triggerable character poses/actions in the HUD. */
export type ExpressiveActionId = Extract<
  PlayerAction,
  'vibe' | 'sit' | 'celebrate' | 'sleep'
>;

export interface CharacterActionDef {
  id: ExpressiveActionId;
  label: string;
  description: string;
  icon: IconName;
  /** Short display label for keyboard shortcut, if bound (e.g. "V"). */
  hotkey?: string;
  /** KeyboardEvent.code that triggers this action when no text input is focused. */
  keyCode?: string;
  /** 'toggle' holds the pose until toggled off or interrupted; 'oneshot' runs a timed animation. */
  kind: 'toggle' | 'oneshot';
}

export interface EmoteDef {
  id: EmoteId;
  label: string;
  icon: IconName;
  hotkey: string;
}

/**
 * Extensible registry of character poses/actions shown in the Actions & Emotes menu.
 * Add new entries here when adding new expressive PlayerAction poses.
 */
export const CHARACTER_ACTIONS: readonly CharacterActionDef[] = [
  {
    id: 'vibe',
    label: 'Vibe',
    description: 'Sway to the music',
    icon: 'vibe',
    hotkey: 'V',
    keyCode: 'KeyV',
    kind: 'toggle',
  },
  {
    id: 'sit',
    label: 'Sit',
    description: 'Take a seat',
    icon: 'sit',
    kind: 'toggle',
  },
  {
    id: 'celebrate',
    label: 'Celebrate',
    description: 'Cheer with confetti',
    icon: 'celebrate',
    kind: 'oneshot',
  },
  {
    id: 'sleep',
    label: 'Nap',
    description: 'Catch some Zzzs',
    icon: 'nap',
    kind: 'toggle',
  },
];

const EMOTE_META: Record<EmoteId, { label: string; hotkey: string; icon: IconName }> = {
  heart: { hotkey: '1', label: 'Heart', icon: 'heart' },
  coffee: { hotkey: '2', label: 'Coffee', icon: 'coffee' },
  music: { hotkey: '3', label: 'Music', icon: 'music' },
  wave: { hotkey: '4', label: 'Wave', icon: 'wave' },
  zzz: { hotkey: '5', label: 'Zzz', icon: 'zzz' },
  sparkle: { hotkey: '6', label: 'Sparkle', icon: 'sparkle' },
};

/**
 * Ordered list of bubble emotes derived from @lofi/shared EMOTE_IDS.
 * Adding a new EmoteId to EMOTE_IDS + EMOTE_META automatically surfaces it in the menu and hotkeys.
 */
export const EMOTE_DEFINITIONS: readonly EmoteDef[] = EMOTE_IDS.map((id) => ({
  id,
  ...EMOTE_META[id],
}));

export const EMOTE_DATA: Readonly<Record<EmoteId, EmoteDef>> = Object.fromEntries(
  EMOTE_DEFINITIONS.map((def) => [def.id, def])
) as Record<EmoteId, EmoteDef>;

const ACTION_BY_ID = new Map<PlayerAction, CharacterActionDef>(
  CHARACTER_ACTIONS.map((def) => [def.id, def])
);

const ACTION_BY_KEYCODE = new Map<string, ExpressiveActionId>(
  CHARACTER_ACTIONS.filter((def): def is CharacterActionDef & { keyCode: string } => Boolean(def.keyCode)).map(
    (def) => [def.keyCode, def.id]
  )
);

export function isExpressiveAction(action: PlayerAction): action is ExpressiveActionId {
  return ACTION_BY_ID.has(action);
}

export function getCharacterActionDef(action: PlayerAction): CharacterActionDef | undefined {
  return ACTION_BY_ID.get(action);
}

export function getActionFromKey(code: string): ExpressiveActionId | null {
  return ACTION_BY_KEYCODE.get(code) ?? null;
}

export function getEmoteFromKey(code: string, key?: string): EmoteId | null {
  const k = key || code;
  for (const def of EMOTE_DEFINITIONS) {
    const digit = def.hotkey;
    if (!digit) continue;
    if (
      code === `Digit${digit}` ||
      code === `Numpad${digit}` ||
      code === digit ||
      k === digit
    ) {
      return def.id;
    }
  }
  return null;
}
