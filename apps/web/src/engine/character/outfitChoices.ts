// Editing an outfit: what each picker shows as selected, and what choosing something does. Pure: no Pixi, no React.
import {
  COLOR_IDS, DEFAULT_WEAR, HAT_IDS, WEAR_OPTIONS, decodeWear, encodeWear,
  type ColorChoice, type ColorId, type GenderId, type HatId, type Outfit, type Wear,
} from '@lofi/shared';
import { SHIRT_COLORS, resolveShirt, type ShirtId } from './look';

export const COLOR_LABELS: Record<ColorChoice, string> = {
  auto: 'Original', ink: 'Ink', charcoal: 'Charcoal', grey: 'Grey', slate: 'Slate', cream: 'Cream', tan: 'Tan',
  brown: 'Brown', oak: 'Oak', mustard: 'Mustard', orange: 'Orange', rust: 'Rust', red: 'Red', berry: 'Berry',
  sage: 'Sage', moss: 'Moss', forest: 'Forest', denim: 'Denim',
};

export const ITEM_LABELS: Record<string, string> = {
  neutral: 'Neutral', male: 'Male', female: 'Female',
  mustache: 'Mustache', pencil: 'Pencil', walrus: 'Walrus', handlebar: 'Handlebar',
  straight: 'Straight', side: 'Side-swept', curtain: 'Curtain', wispy: 'Wispy', baby: 'Baby',
  tee: 'Tee', longsleeve: 'Long sleeve', hoodie: 'Hoodie', sweater: 'Sweater', striped: 'Striped', flannel: 'Flannel', tank: 'Tank',
  sweatpants: 'Sweatpants', jeans: 'Jeans', shorts: 'Shorts', cargos: 'Cargos', overalls: 'Overalls', skirt: 'Skirt',
  sneakers: 'Sneakers', boots: 'Boots', sandals: 'Sandals',
  round: 'Round', square: 'Square', shades: 'Shades', none: 'None',
  short: 'Short', buzz: 'Buzz', bob: 'Bob', long: 'Long', ponytail: 'Ponytail', bun: 'Bun', curly: 'Curly',
  peach: 'Peach', porcelain: 'Porcelain', tan: 'Tan', brown: 'Brown', deep: 'Deep',
  beanie: 'Beanie', cap: 'Cap', flower: 'Flower', bucket: 'Bucket', straw: 'Straw', beret: 'Beret',
  headphones: 'Headphones', catears: 'Cat ears', frog: 'Frog', mushroom: 'Mushroom', witch: 'Witch',
};

// The six original shirt colours live in `colorHex`, which is all an older client understands.
const SHIRT_OF_COLOR: Partial<Record<ColorId, ShirtId>> = {
  ink: 'default', rust: 'rust', mustard: 'mustard', sage: 'sage', berry: 'berry', cream: 'cream',
};

export function withWear(outfit: Outfit, patch: Partial<Wear>): Outfit {
  const { wear: _old, ...rest } = outfit;
  const wear = encodeWear({ ...decodeWear(outfit.wear), ...patch });
  // `wear` is always present as a key, so merging this over a saved outfit also clears it
  return { ...rest, wear };
}

export function topColorOf(outfit: Outfit): ColorId {
  const { topColor } = decodeWear(outfit.wear);
  if (topColor !== 'auto') return topColor;
  const shirt = resolveShirt(outfit.colorHex);
  return shirt === 'default' ? 'ink' : shirt;
}

export function withTopColor(outfit: Outfit, color: ColorId): Outfit {
  const shirt = SHIRT_OF_COLOR[color];
  return shirt
    ? { ...withWear(outfit, { topColor: 'auto' }), colorHex: SHIRT_COLORS[shirt] }
    : withWear(outfit, { topColor: color });
}

export function withGender(outfit: Outfit, gender: GenderId): Outfit {
  // hair says more than anything at this size, so she starts with a bob; a style already chosen is left alone
  const startWithBob = gender === 'female' && decodeWear(outfit.wear).hair === 'short';
  return withWear(outfit, startWithBob ? { gender, hair: 'bob' } : { gender });
}

export function withHat(outfit: Outfit, hatId: HatId): Outfit {
  // a new hat arrives in its own colours
  return { ...withWear(outfit, { hatColor: 'auto', hatAccent: 'auto' }), hatId };
}

export function resetOutfit(outfit: Outfit): Outfit {
  return { baseId: outfit.baseId, hatId: 'none', colorHex: SHIRT_COLORS.default, wear: undefined };
}

export function randomOutfit(outfit: Outfit, random: () => number = Math.random): Outfit {
  const pick = <T,>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  const wear = { ...DEFAULT_WEAR } as Record<keyof Wear, string>;
  for (const field of Object.keys(WEAR_OPTIONS) as (keyof Wear)[]) wear[field] = pick<string>(WEAR_OPTIONS[field]);
  return withTopColor({ ...outfit, hatId: pick(HAT_IDS), wear: encodeWear(wear as unknown as Wear) }, pick(COLOR_IDS));
}
