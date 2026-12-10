import { ART_PALETTE } from '@lofi/shared';
import { hudFrames } from './frames';

/** The HUD's colours, taken from the same palette as the world so the two match. */
export const HUD_COLORS: Record<string, string> = {
  '--hud-outline': ART_PALETTE.wood.deep,
  '--hud-bg': ART_PALETTE.pubWood.deep,
  '--hud-raised': ART_PALETTE.pubWood.shadow,
  '--hud-hover': ART_PALETTE.pubWood.mid,
  '--hud-edge': ART_PALETTE.pubWood.highlight,
  '--hud-text': ART_PALETTE.swatch.cream,
  '--hud-muted': ART_PALETTE.dirt.highlight,
  '--hud-accent': ART_PALETTE.swatch.mustard,
  '--hud-focus': ART_PALETTE.foliage.highlight,
  '--hud-on': ART_PALETTE.grass.shadow,
  '--hud-danger': ART_PALETTE.brick.shadow,
};

export function applyHudTheme(root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries({ ...HUD_COLORS, ...hudFrames() })) root.style.setProperty(name, value);
}
