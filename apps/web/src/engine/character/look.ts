import { ART_PALETTE, DEFAULT_WEAR, decodeWear, type ColorId, type HatId, type Outfit, type SkinId, type Wear } from '@lofi/shared';
import { PAL } from '../art/palette';
import type { CharacterLook, HatShape, Ramp, RGB } from './rig';

// The character's colours, all from the shared palette. The shirt follows the outfit colour.

const { skin: SK, hair: HR, pants: PA, shirt: SH, wood: WD, foliage: FO, stone: ST, brick: BR, swatch: SW, light: LT, outline: OL, grass: GR, dirt: DI, water: WA, pubWood: PW } = PAL;

const SKIN: Ramp = [SK.highlight, SK.base, SK.shadow, WD.highlight];
const HAIR: Ramp = [HR.highlight, HR.base, HR.base, HR.shadow];
const PANTS: Ramp = [PA.highlight, PA.base, PA.shoes, HR.base]; // grey sweatpants
const SHOES: Ramp = [PA.shoes, SH.highlight, SH.base, OL.character];
const SOLE: Ramp = [SH.highlight, SH.base, HR.base, OL.character];
const FRAME = PA.shoes;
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

const INK_CLOTH: Ramp = [SH.highlight, SH.base, SH.shadow, OL.character];

/** Every colour a garment can be dyed, lit to dark, all from the shared palette. */
export const COLOR_RAMPS: Record<ColorId, Ramp> = {
  ink: INK_CLOTH,
  charcoal: [PA.base, PA.shoes, HR.highlight, HR.base],
  grey: PANTS,
  slate: [ST.highlight, ST.mid, ST.shadow, ST.deep],
  cream: CREAM,
  tan: [DI.highlight, DI.mid, DI.shadow, DI.deep],
  brown: [WD.highlight, WD.mid, WD.shadow, WD.deep],
  oak: [PW.highlight, PW.mid, PW.shadow, PW.deep],
  mustard: SHIRTS.mustard,
  orange: [LT.bloom, LT.outer, BR.mid, BR.shadow],
  rust: RUST,
  red: [LT.outer, LT.ember, BR.shadow, BR.deep],
  berry: BERRY,
  sage: SAGE,
  moss: [GR.highlight, GR.mid, GR.shadow, GR.deep],
  forest: [FO.mid, FO.shadow, FO.shadow, FO.deep],
  denim: [WA.shallow, WA.mid, WA.deep, OL.character],
};

/** The one colour that stands for each dye in a picker. */
export function swatchHex(ramp: Ramp): string {
  return `#${ramp[1].toString(16).padStart(6, '0')}`;
}

export const SKIN_RAMPS: Record<SkinId, Ramp> = {
  peach: SKIN,
  porcelain: [SW.cream, SK.highlight, SK.base, SK.shadow],
  tan: [SK.base, DI.highlight, DI.mid, DI.shadow],
  brown: [DI.highlight, WD.highlight, WD.mid, WD.shadow],
  deep: [WD.highlight, WD.mid, WD.shadow, WD.deep],
};

const FACE_TINTS: Record<SkinId, { blush: RGB }> = {
  peach: { blush: BR.highlight },
  porcelain: { blush: SK.base },
  tan: { blush: BR.highlight },
  brown: { blush: BR.mid },
  deep: { blush: BR.shadow },
};

interface HatColors {
  main: Ramp;
  accent: Ramp;
  trim: Ramp;
}

const HATS: Record<HatId, HatColors> = {
  none: { main: SKIN, accent: SKIN, trim: SKIN },
  beanie: { main: RUST, accent: [BR.mid, BR.shadow, BR.shadow, BR.deep], trim: CREAM },
  cap: { main: SAGE, accent: [FO.mid, FO.shadow, FO.shadow, FO.deep], trim: [FO.highlight, FO.highlight, SW.sage, FO.mid] },
  flower: { main: BERRY, accent: [LT.core, LT.inner, SW.mustard, WD.highlight], trim: [FO.highlight, FO.mid, FO.shadow, FO.deep] },
  bucket: { main: COLOR_RAMPS.tan, accent: COLOR_RAMPS.forest, trim: CREAM },
  straw: { main: COLOR_RAMPS.mustard, accent: RUST, trim: CREAM },
  beret: { main: COLOR_RAMPS.red, accent: COLOR_RAMPS.ink, trim: COLOR_RAMPS.red },
  headphones: { main: COLOR_RAMPS.charcoal, accent: COLOR_RAMPS.orange, trim: COLOR_RAMPS.ink },
  catears: { main: COLOR_RAMPS.ink, accent: BERRY, trim: COLOR_RAMPS.ink },
  frog: { main: COLOR_RAMPS.moss, accent: COLOR_RAMPS.ink, trim: CREAM },
  mushroom: { main: COLOR_RAMPS.red, accent: CREAM, trim: CREAM },
  witch: { main: COLOR_RAMPS.charcoal, accent: COLOR_RAMPS.berry, trim: COLOR_RAMPS.mustard },
};

/** What each garment looks like until it is dyed. */
const TOP_ACCENTS: Record<Wear['top'], Ramp> = {
  tee: CREAM, longsleeve: CREAM, hoodie: CREAM, sweater: CREAM, striped: CREAM, flannel: COLOR_RAMPS.ink, tank: CREAM,
};
const BOTTOM_RAMPS: Record<Wear['bottom'], Ramp> = {
  sweatpants: PANTS, jeans: COLOR_RAMPS.denim, shorts: COLOR_RAMPS.tan, cargos: COLOR_RAMPS.moss, overalls: COLOR_RAMPS.denim, skirt: COLOR_RAMPS.berry,
};
const SHOE_RAMPS: Record<Wear['shoes'], Ramp> = { sneakers: SHOES, boots: COLOR_RAMPS.brown, sandals: COLOR_RAMPS.oak };

export function isHatShape(id: string | undefined): id is HatShape {
  return id !== undefined && Object.prototype.hasOwnProperty.call(HATS, id);
}

export function lookFor(colorHex?: string, hatId?: string, wearCode?: string): CharacterLook {
  const hat: HatShape = isHatShape(hatId) ? hatId : 'none';
  const w = wearCode ? decodeWear(wearCode) : DEFAULT_WEAR;
  const dyed = (choice: Wear['topColor'], fallback: Ramp): Ramp => (choice === 'auto' ? fallback : COLOR_RAMPS[choice]);
  return {
    hat,
    hatMain: dyed(w.hatColor, HATS[hat].main),
    hatAccent: dyed(w.hatAccent, HATS[hat].accent),
    hatTrim: HATS[hat].trim,
    skin: SKIN_RAMPS[w.skin],
    ...FACE_TINTS[w.skin],
    hair: dyed(w.hairColor, HAIR),
    hairStyle: w.hair,
    gender: w.gender,
    // each is only worn by the build it belongs to, but stays chosen if you switch and switch back
    facial: w.gender === 'male' ? w.facial : 'none',
    bangs: w.gender === 'female' ? w.bangs : 'none',
    top: w.top,
    shirt: dyed(w.topColor, SHIRTS[resolveShirt(colorHex)]),
    topAccent: dyed(w.topAccent, TOP_ACCENTS[w.top]),
    bottom: w.bottom,
    pants: dyed(w.bottomColor, BOTTOM_RAMPS[w.bottom]),
    shoeShape: w.shoes,
    shoes: dyed(w.shoesColor, SHOE_RAMPS[w.shoes]),
    ink: INK,
    eye: EYE,
    eyeLight: EYE_LIGHT,
    sole: SOLE,
    glasses: w.glasses,
    frame: w.glasses === 'none' ? undefined : w.glassesColor === 'auto' ? FRAME : COLOR_RAMPS[w.glassesColor][1],
  };
}

export function lookForOutfit(outfit: Outfit): CharacterLook {
  return lookFor(outfit.colorHex, outfit.hatId, outfit.wear);
}
