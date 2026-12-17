/**
 * What a character can wear beyond the original shirt colour and hat. It travels and is saved as one short string
 * (`Outfit.wear`) holding only the choices that differ from the default, so an untouched character has no string at all.
 */

export const TOP_IDS = ['tee', 'longsleeve', 'hoodie', 'sweater', 'striped', 'flannel', 'tank'] as const;
export const BOTTOM_IDS = ['sweatpants', 'jeans', 'shorts', 'cargos', 'overalls', 'skirt'] as const;
export const SHOE_IDS = ['sneakers', 'boots', 'sandals'] as const;
export const GLASSES_IDS = ['round', 'none', 'square', 'shades'] as const;
export const HAIR_IDS = ['short', 'buzz', 'bob', 'long', 'ponytail', 'bun', 'curly'] as const;
export const GENDER_IDS = ['neutral', 'male', 'female'] as const;
export const FACIAL_IDS = ['none', 'mustache', 'pencil', 'walrus', 'handlebar'] as const;
export const BANGS_IDS = ['none', 'straight', 'side', 'curtain', 'wispy', 'baby'] as const;
export const SKIN_IDS = ['peach', 'porcelain', 'tan', 'brown', 'deep'] as const;
export const COLOR_IDS = [
  'ink', 'charcoal', 'grey', 'slate', 'cream', 'tan', 'brown', 'oak', 'mustard',
  'orange', 'rust', 'red', 'berry', 'sage', 'moss', 'forest', 'denim',
] as const;
/** `auto` is the item's own colours (and for the top, the shirt colour in `Outfit.colorHex`). */
export const COLOR_CHOICES = ['auto', ...COLOR_IDS] as const;

export type TopId = (typeof TOP_IDS)[number];
export type BottomId = (typeof BOTTOM_IDS)[number];
export type ShoeId = (typeof SHOE_IDS)[number];
export type GlassesId = (typeof GLASSES_IDS)[number];
export type HairId = (typeof HAIR_IDS)[number];
export type GenderId = (typeof GENDER_IDS)[number];
export type FacialId = (typeof FACIAL_IDS)[number];
export type BangsId = (typeof BANGS_IDS)[number];
export type SkinId = (typeof SKIN_IDS)[number];
export type ColorId = (typeof COLOR_IDS)[number];
export type ColorChoice = (typeof COLOR_CHOICES)[number];

export interface Wear {
  gender: GenderId;
  /** Only worn by the male build. */
  facial: FacialId;
  /** Only worn by the female build. */
  bangs: BangsId;
  top: TopId;
  topColor: ColorChoice;
  topAccent: ColorChoice;
  bottom: BottomId;
  bottomColor: ColorChoice;
  shoes: ShoeId;
  shoesColor: ColorChoice;
  hatColor: ColorChoice;
  hatAccent: ColorChoice;
  glasses: GlassesId;
  glassesColor: ColorChoice;
  skin: SkinId;
  hair: HairId;
  hairColor: ColorChoice;
}

/** Every field's choices. The first choice of each is its default. */
export const WEAR_OPTIONS: { [K in keyof Wear]: readonly Wear[K][] } = {
  gender: GENDER_IDS,
  facial: FACIAL_IDS,
  bangs: BANGS_IDS,
  top: TOP_IDS,
  topColor: COLOR_CHOICES,
  topAccent: COLOR_CHOICES,
  bottom: BOTTOM_IDS,
  bottomColor: COLOR_CHOICES,
  shoes: SHOE_IDS,
  shoesColor: COLOR_CHOICES,
  hatColor: COLOR_CHOICES,
  hatAccent: COLOR_CHOICES,
  glasses: GLASSES_IDS,
  glassesColor: COLOR_CHOICES,
  skin: SKIN_IDS,
  hair: HAIR_IDS,
  hairColor: COLOR_CHOICES,
};

// Short keys keep a fully customised outfit well inside the 512-byte frame limit.
const KEYS: Record<keyof Wear, string> = {
  gender: 'x', facial: 'f', bangs: 'bg',
  top: 't', topColor: 'tc', topAccent: 'ta',
  bottom: 'b', bottomColor: 'bc',
  shoes: 's', shoesColor: 'sc',
  hatColor: 'hc', hatAccent: 'ha',
  glasses: 'g', glassesColor: 'gc',
  skin: 'k', hair: 'h', hairColor: 'rc',
};
const FIELDS = Object.keys(KEYS) as (keyof Wear)[];

export const MAX_WEAR_LENGTH = 256;

export const DEFAULT_WEAR: Readonly<Wear> = Object.freeze(
  Object.fromEntries(FIELDS.map((f) => [f, WEAR_OPTIONS[f][0]])) as unknown as Wear
);

/** Read a wear string. Anything missing, unknown or malformed falls back to that field's default. Never throws. */
export function decodeWear(raw: unknown): Wear {
  const wear: Record<string, string> = { ...DEFAULT_WEAR };
  if (typeof raw !== 'string' || raw.length > MAX_WEAR_LENGTH) return wear as unknown as Wear;
  for (const pair of raw.split(',')) {
    const [key, value] = pair.split('=');
    const field = FIELDS.find((f) => KEYS[f] === key);
    if (field && (WEAR_OPTIONS[field] as readonly string[]).includes(value)) wear[field] = value;
  }
  return wear as unknown as Wear;
}

/** The canonical string for `wear`, or undefined when everything is at its default. */
export function encodeWear(wear: Partial<Wear>): string | undefined {
  const parts: string[] = [];
  for (const f of FIELDS) {
    const v = wear[f];
    if (v !== undefined && v !== DEFAULT_WEAR[f] && (WEAR_OPTIONS[f] as readonly string[]).includes(v)) {
      parts.push(`${KEYS[f]}=${v}`);
    }
  }
  return parts.length ? parts.join(',') : undefined;
}

/** A wear string from an untrusted source, reduced to its canonical form. */
export function sanitizeWear(raw: unknown): string | undefined {
  return encodeWear(decodeWear(raw));
}
