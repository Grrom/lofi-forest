/** Layered 32×48 character painter (pure, no Pixi). Layers share one grid. */
import { ART_PALETTE as P, type Facing, type PlayerAction } from '@lofi/shared';
import { PixelCanvas, ellipseMask, rectMask, union, type Mask, type Tones } from './canvas';
import { ANIMATIONS } from './poses';

export const CHAR_W = 32;
export const CHAR_H = 48;

const OUTLINE = P.outline.character;
const SKIN: Tones = { light: P.skin.highlight, base: P.skin.base, dark: P.skin.shadow };
const HAIR: Tones = { light: P.hair.highlight, base: P.hair.base, dark: P.hair.shadow };
const PANTS: Tones = { light: P.pants.highlight, base: P.pants.base, dark: P.pants.shoes };

export type ShirtId = 'default' | 'rust' | 'mustard' | 'sage' | 'berry' | 'cream';

export const SHIRTS: Record<ShirtId, Tones> = {
  default: { light: P.shirt.highlight, base: P.shirt.base, dark: P.shirt.shadow },
  rust: { light: P.brick.highlight, base: P.swatch.rust, dark: P.brick.shadow },
  mustard: { light: P.light.inner, base: P.swatch.mustard, dark: P.wood.highlight },
  sage: { light: P.foliage.highlight, base: P.swatch.sage, dark: P.foliage.mid },
  berry: { light: P.brick.highlight, base: P.swatch.berry, dark: P.brick.deep },
  cream: { light: P.swatch.cream, base: P.swatch.cream, dark: P.stone.highlight },
};

/** Colors saved by earlier wardrobe versions, mapped onto the closest swatch. */
const LEGACY_SHIRTS: Record<string, ShirtId> = {
  '#4a7c59': 'sage',
  '#c2410c': 'rust',
  '#eab308': 'mustard',
  '#8b5cf6': 'berry',
  '#ec4899': 'berry',
};

export function resolveShirtId(colorHex?: string): ShirtId {
  const hex = (colorHex ?? '').toLowerCase();
  const match = (Object.keys(SHIRTS) as ShirtId[]).find((id) => SHIRTS[id].base === hex);
  return match ?? LEGACY_SHIRTS[hex] ?? 'default';
}

function poseFor(action: PlayerAction, frame: number) {
  const { frames } = ANIMATIONS[action];
  return frames[frame % frames.length];
}

/** Left-facing art mirrors the shapes, then lights them from the top left again. */
function mirrored(mask: Mask, facing: Facing): Mask {
  return facing === 'left' ? (x, y) => mask(CHAR_W - 1 - x, y) : mask;
}

export function paintBase(facing: Facing, action: PlayerAction, frame: number): PixelCanvas {
  const p = poseFor(action, frame);
  const side = facing === 'left' || facing === 'right';
  const c = new PixelCanvas(CHAR_W, CHAR_H);
  const m = (mask: Mask) => mirrored(mask, facing);
  const { dx, dy } = p;

  // Legs and shoes stay planted while the upper body moves.
  const legTop = p.seated ? 40 : 34;
  const legs: Array<[number, number]> = side
    ? [[12, p.liftL], [16, p.liftR]]
    : [[11, p.liftL], [17, p.liftR]];
  for (const [x, lift] of legs) {
    c.shade(m(rectMask(x, legTop, 4, 43 - legTop - lift)), PANTS, 1);
    c.rect(facing === 'left' ? CHAR_W - x - (side ? 5 : 4) : x, 43 - lift, side ? 5 : 4, 3, P.pants.shoes);
  }

  // Hands
  const handY = (swing: number) => (p.armsUp ? 17 : 35 + swing) + dy;
  const hands: Array<[number, number]> = side
    ? [[15, handY(p.armL)]]
    : [[7, handY(p.armL)], [22, handY(p.armR)]];
  for (const [x, y] of hands) c.shade(m(rectMask(x + dx, y, 3, 3)), SKIN, 1);

  // Head: face below, a broad crown of hair on top for the 3/4 view
  const head = m(ellipseMask(15.5 + dx, 16 + dy, 8.5, 9));
  c.shade(head, SKIN);
  const crown = ellipseMask(15.5 + dx, 11.5 + dy, 9.5, 6.5);
  let hair: Mask = crown;
  if (facing === 'up') hair = union(crown, ellipseMask(15.5 + dx, 17 + dy, 9, 8));
  if (side) hair = union(crown, ellipseMask(11 + dx, 15.5 + dy, 5, 7));
  c.shade(m(hair), HAIR);

  if (facing !== 'up') {
    const eyes = side ? [19] : [12, 18];
    for (const x of eyes) {
      const ex = (facing === 'left' ? CHAR_W - 2 - x : x) + dx;
      if (p.eyesClosed) c.rect(ex, 20 + dy, 2, 1, OUTLINE);
      else c.rect(ex, 19 + dy, 2, 3, OUTLINE);
    }
  }

  c.outline(OUTLINE);
  return c;
}

export function paintShirt(
  shirt: ShirtId,
  facing: Facing,
  action: PlayerAction,
  frame: number
): PixelCanvas {
  const p = poseFor(action, frame);
  const side = facing === 'left' || facing === 'right';
  const c = new PixelCanvas(CHAR_W, CHAR_H);
  const { dx, dy } = p;
  const torso = rectMask(11 + dx, 26 + dy, 10, 9);
  c.shade(mirrored(torso, facing), SHIRTS[shirt]);

  const sleeve = (x: number, swing: number): Mask =>
    p.armsUp ? rectMask(x + dx, 20 + dy, 3, 9) : rectMask(x + dx, 27 + dy, 3, 8 + swing);
  const sleeves: Mask[] = side
    ? [sleeve(15, p.armL)]
    : [sleeve(7, p.armL), sleeve(22, p.armR)];
  c.outline(OUTLINE);
  for (const mask of sleeves) {
    const arm = new PixelCanvas(CHAR_W, CHAR_H);
    arm.shade(mirrored(mask, facing), SHIRTS[shirt], 1);
    arm.outline(OUTLINE);
    c.stamp(arm);
  }
  return c;
}

export const HAT_PAINTERS: Record<string, (c: PixelCanvas, facing: Facing) => void> = {
  none: () => {},
  beanie: (c) => {
    const tones = SHIRTS.rust;
    c.shade((x, y) => ellipseMask(15.5, 12, 10, 8)(x, y) && y <= 12, tones);
    c.shade(rectMask(6, 11, 20, 4), { light: tones.base, base: tones.dark, dark: tones.dark }, 1);
    c.shade(ellipseMask(15.5, 4, 3, 2.5), SHIRTS.cream, 1);
  },
  cap: (c, facing) => {
    c.shade((x, y) => ellipseMask(15.5, 12, 9.5, 7.5)(x, y) && y <= 12, SHIRTS.sage);
    const brim: Record<Facing, Mask> = {
      down: rectMask(8, 12, 16, 3),
      up: rectMask(12, 12, 8, 1),
      left: rectMask(2, 11, 14, 3),
      right: rectMask(16, 11, 14, 3),
    };
    c.shade(brim[facing], SHIRTS.sage, 1);
  },
  flower: (c, facing) => {
    const x = facing === 'left' ? 9 : 22;
    c.shade(
      union(
        ellipseMask(x, 6, 2.5, 2.5),
        ellipseMask(x - 3, 9, 2.5, 2.5),
        ellipseMask(x + 3, 9, 2.5, 2.5),
        ellipseMask(x, 12, 2.5, 2.5)
      ),
      SHIRTS.berry,
      1
    );
    c.fill(ellipseMask(x, 9, 2, 2), P.light.inner);
  },
};

export function paintHat(id: string, facing: Facing = 'down'): PixelCanvas {
  const c = new PixelCanvas(CHAR_W, CHAR_H);
  HAT_PAINTERS[id]?.(c, facing);
  c.outline(OUTLINE);
  return c;
}
