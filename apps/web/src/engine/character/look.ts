import type { CharacterLook, HatShape, Ramp, RGB } from './rig';

// The character's colours. The shirt follows the outfit colour; everything else is the cozy default.

const SKIN: Ramp = [0xf6cfa6, 0xe3aa80, 0xc47f5c, 0x8f5440];
const HAIR: Ramp = [0x4a4a66, 0x34344c, 0x23233a, 0x14141f];
const PANTS: Ramp = [0xc4c6cc, 0xa3a6ae, 0x7f828c, 0x5a5d68]; // grey sweatpants
const SHOES: Ramp = [0x4a4a56, 0x32323c, 0x22222a, 0x16161c];
const SOLE: Ramp = [0x3a3a44, 0x2a2a32, 0x1e1e26, 0x14141a];
const FRAME = 0x2a2a3a;
export const DEFAULT_SHIRT = 0x23232b; // black tee
const INK = 0x211509;
const EYE = 0x2a2230;
const EYE_LIGHT = 0xf2f6ff;

export function parseHex(hex: string | undefined): RGB | null {
  if (!hex) return null;
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return parseInt(h, 16);
}

const mix = (a: RGB, b: RGB, t: number): RGB => {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

/** Four tones from one colour: a lit highlight, the colour, and two shades that lean warm-dark rather than grey. */
export function rampOf(base: RGB, light: RGB = 0xfff4e0, shade: RGB = 0x1e1028): Ramp {
  // a dark colour keeps a dim highlight: lifting black by the full amount reads as grey patches
  const lum = (((base >> 16) & 255) * 0.3 + ((base >> 8) & 255) * 0.59 + (base & 255) * 0.11) / 255;
  return [mix(base, light, 0.28 * Math.min(1, lum * 2.2)), base, mix(base, shade, 0.32), mix(base, shade, 0.58)];
}

const HATS: Record<HatShape, { main: Ramp; accent: Ramp; trim: Ramp }> = {
  none: { main: SKIN, accent: SKIN, trim: SKIN },
  beanie: { main: rampOf(0xf2780c), accent: rampOf(0xc2410c), trim: rampOf(0xfffaeb, 0xffffff, 0x6a5a40) },
  cap: { main: rampOf(0x2e7d46), accent: rampOf(0x1f5a32), trim: rampOf(0x8fd36a) },
  flower: { main: rampOf(0xf08ab0, 0xffe0ec), accent: rampOf(0xf7b731, 0xfff0a0), trim: rampOf(0x569e46) },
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
    shirt: rampOf(parseHex(colorHex) ?? DEFAULT_SHIRT),
    pants: PANTS,
    shoes: SHOES,
    ink: INK,
    eye: EYE,
    eyeLight: EYE_LIGHT,
    sole: SOLE,
    frame: FRAME,
  };
}
