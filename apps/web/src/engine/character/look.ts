import { ART_PALETTE } from '@lofi/shared';
import { PAL } from '../art/palette';
import type { CharacterLook, HatShape, Ramp, RGB } from './rig';

// The character's colours, all from the shared palette. The shirt follows the outfit colour.

const { skin: SK, hair: HR, pants: PA, shirt: SH, wood: WD, foliage: FO, stone: ST, brick: BR, swatch: SW, light: LT, outline: OL } = PAL;

const SKIN: Ramp = [SK.highlight, SK.base, SK.shadow, WD.highlight];
const HAIR: Ramp = [HR.highlight, HR.base, HR.base, HR.shadow];
const PANTS: Ramp = [PA.highlight, PA.base, PA.shoes, HR.base]; // grey sweatpants
const SHOES: Ramp = [PA.shoes, SH.highlight, SH.base, OL.character];
const SOLE: Ramp = [SH.highlight, SH.base, HR.base, OL.character];
const FRAME = HR.highlight;
const INK = OL.character;
const EYE = OL.characterAlt;
const EYE_LIGHT = SW.cream;

const RUST: Ramp = [BR.highlight, SW.rust, BR.mid, BR.shadow];
const CREAM: Ramp = [SW.cream, SW.cream, ST.highlight, ST.mid];
const BERRY: Ramp = [BR.highlight, SW.berry, BR.shadow, BR.deep];
const SAGE: Ramp = [FO.highlight, SW.sage, FO.mid, FO.shadow];

/** The wardrobe's shirts, keyed by the colour that is stored in the outfit. */
export const SHIRT_COLORS = {
  default: ART_PALETTE.shirt.base,
  rust: ART_PALETTE.swatch.rust,
  mustard: ART_PALETTE.swatch.mustard,
  sage: ART_PALETTE.swatch.sage,
  berry: ART_PALETTE.swatch.berry,
  cream: ART_PALETTE.swatch.cream,
} as const;
export type ShirtId = keyof typeof SHIRT_COLORS;

const SHIRTS: Record<ShirtId, Ramp> = {
  default: [SH.highlight, SH.base, SH.shadow, OL.character],
  rust: RUST,
  mustard: [LT.inner, SW.mustard, WD.highlight, WD.mid],
  sage: SAGE,
  berry: BERRY,
  cream: CREAM,
};

/** Colours saved by the earlier wardrobe, mapped onto the closest shirt. */
const LEGACY_SHIRTS: Record<string, ShirtId> = {
  '#ffffff': 'cream',
  '#4a7c59': 'sage',
  '#c2410c': 'rust',
  '#eab308': 'mustard',
  '#8b5cf6': 'berry',
  '#ec4899': 'berry',
};

export function resolveShirt(colorHex?: string): ShirtId {
  const hex = (colorHex ?? '').trim().toLowerCase();
  const match = (Object.keys(SHIRT_COLORS) as ShirtId[]).find((id) => SHIRT_COLORS[id] === hex);
  return match ?? LEGACY_SHIRTS[hex] ?? 'default';
}

export function parseHex(hex: string | undefined): RGB | null {
  if (!hex) return null;
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return parseInt(h, 16);
}

const HATS: Record<HatShape, { main: Ramp; accent: Ramp; trim: Ramp }> = {
  none: { main: SKIN, accent: SKIN, trim: SKIN },
  beanie: { main: RUST, accent: [BR.mid, BR.shadow, BR.shadow, BR.deep], trim: CREAM },
  cap: { main: SAGE, accent: [FO.mid, FO.shadow, FO.shadow, FO.deep], trim: [FO.highlight, FO.highlight, SW.sage, FO.mid] },
  flower: { main: BERRY, accent: [LT.core, LT.inner, SW.mustard, WD.highlight], trim: [FO.highlight, FO.mid, FO.shadow, FO.deep] },
};

export function isHatShape(id: string | undefined): id is HatShape {
  return id === 'none' || id === 'beanie' || id === 'cap' || id === 'flower';
}

export function lookFor(colorHex?: string, hatId?: string): CharacterLook {
  const hat: HatShape = isHatShape(hatId) ? hatId : 'none';
  return {
    hat,
    hatMain: HATS[hat].main,
    hatAccent: HATS[hat].accent,
    hatTrim: HATS[hat].trim,
    skin: SKIN,
    hair: HAIR,
    shirt: SHIRTS[resolveShirt(colorHex)],
    pants: PANTS,
    shoes: SHOES,
    ink: INK,
    eye: EYE,
    eyeLight: EYE_LIGHT,
    sole: SOLE,
    frame: FRAME,
  };
}
