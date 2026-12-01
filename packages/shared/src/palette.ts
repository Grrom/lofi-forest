/**
 * Single source of truth for game colors. See docs/art-style.md (Section 4).
 * Keep art/palette.json (the Pixelbolt preset) in step; palette.test.ts checks it.
 */
export const ART_PALETTE = {
  grass: { highlight: '#6a8f63', mid: '#527551', shadow: '#3b5944', deep: '#2a4237' },
  dirt: { highlight: '#a68a6d', mid: '#876b53', shadow: '#664e3e', deep: '#47352c' },
  foliage: { highlight: '#78a164', mid: '#4c754d', shadow: '#2e4f42', deep: '#18221e' },
  wood: { highlight: '#8c664a', mid: '#694936', shadow: '#473026', deep: '#241816' },
  water: { shimmer: '#a8c7cc', shallow: '#5a8494', mid: '#3e6175', deep: '#284154' },
  stone: { highlight: '#9ca3ab', mid: '#737b85', shadow: '#4e5561', deep: '#2b303a' },
  pubWood: { highlight: '#9c6f49', mid: '#7a5236', shadow: '#573826', deep: '#2e1c16' },
  brick: { highlight: '#b36350', mid: '#8f493b', shadow: '#5e2d28', deep: '#2e1818' },
  light: {
    core: '#fff3a8',
    inner: '#ffc45c',
    outer: '#f07c3e',
    ember: '#c44536',
    raindrop: '#b8d4e3',
    bloom: '#ff9d42',
  },
  outline: { character: '#14161a', characterAlt: '#1e1824' },
  hair: { highlight: '#2e323d', base: '#1d1f26', shadow: '#14161a' },
  shirt: { highlight: '#2a2d38', base: '#1a1c23', shadow: '#14161a' },
  pants: { highlight: '#7b8391', base: '#525864', shoes: '#3b404a' },
  skin: { highlight: '#f2c9a0', base: '#d9a37c', shadow: '#a8705c' },
  swatch: {
    rust: '#b85344',
    mustard: '#d49a4a',
    sage: '#6b8e78',
    berry: '#7d4e6d',
    cream: '#e3dac9',
  },
} as const;

/** Translucent colors for shadows and the atmosphere overlay. Never baked into sprite pixels. */
export const ATMOSPHERE_COLORS = {
  contactShadow: 'rgba(15, 18, 30, 0.35)',
  twilightTint: 'rgba(24, 34, 58, 0.28)',
  raindropAlpha: 0.55,
} as const;
