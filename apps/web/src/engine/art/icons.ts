// Hats (for bodies that aren't the rigged character), emotes and status icons: 16 x 16, a dark outline, light from the top
// left. Emotes and the status icons move: each is a short set of frames with a sequence saying which to show when. Pure.

import { PAL } from './palette';
import { Pix, type Ramp, type Rgb } from './pix';

const { wood: WD, pubWood: PW, foliage: FO, water: WA, stone: ST, brick: BR, swatch: SW, light: LT, skin: SK } = PAL;
const B = { mid: PW.mid, base: PW.shadow, dark: PW.deep, darkest: PW.deep };
const G = { light: FO.highlight, mid: FO.mid };
const CREAM = SW.cream;
const RUST: Ramp = [BR.highlight, SW.rust, BR.mid, BR.shadow];
const BERRY: Ramp = [BR.highlight, SW.berry, BR.shadow, BR.deep];
const SAGE: Ramp = [FO.highlight, SW.sage, FO.mid, FO.shadow];
const MUSTARD: Ramp = [LT.inner, SW.mustard, WD.highlight, WD.mid];

/** A little animation: frames, which to show in order, and how long each step lasts (wall-clock). */
export interface IconSet {
  frames: Pix[];
  seq: number[];
  frameMs: number;
}

/** The frame to show at a moment, offset by `phase` steps. */
export function iconFrameAt(set: IconSet, nowMs: number, phase = 0): number {
  const step = Math.floor(nowMs / set.frameMs) + phase;
  return set.seq[((step % set.seq.length) + set.seq.length) % set.seq.length];
}

// ---- hats (overlays on a 16 x 16 body whose head sits at x 4..11, y 2..8)
export function hatBeanie(): Pix {
  const p = new Pix(16, 16);
  const wool = RUST;
  p.ball(7.5, 5.6, 4.6, 4.6, wool, (x, y, tone) => (y < 6 && (x + y) % 4 === 0 && tone > 0 && tone < 3 ? wool[0] : null));
  p.erase(0, 6, 16, 10);
  // the folded cuff, ribbed
  for (let y = 5; y <= 6; y++) for (let x = 3; x <= 12; x++) p.set(x, y, x % 2 === 0 ? BR.mid : BR.shadow);
  p.hline(3, 5, 10, SW.rust);
  // pom-pom
  p.ball(7.5, 1.6, 1.9, 1.9, [CREAM, CREAM, ST.highlight, ST.mid]);
  return p.outline(BR.deep);
}

export function hatCap(): Pix {
  const p = new Pix(16, 16);
  const cloth = SAGE;
  p.ball(7.5, 5.8, 4.4, 3.9, cloth);
  p.erase(0, 6, 16, 10);
  p.set(7, 2, FO.highlight).set(8, 2, FO.highlight); // the button
  p.hline(3, 5, 10, cloth[2]);
  // the visor, out to the right
  for (let x = 9; x <= 14; x++) p.set(x, 5, cloth[1]).set(x, 6, x > 12 ? cloth[3] : cloth[2]);
  p.hline(3, 6, 6, cloth[3]);
  return p.outline(FO.deep);
}

export function hatFlower(): Pix {
  const p = new Pix(16, 16);
  p.set(9, 5, G.light).set(8, 5, G.mid).set(9, 6, G.mid);
  const petals: Rgb[] = [BR.highlight, SW.berry];
  p.set(10, 3, petals[0]).set(12, 3, petals[1]).set(11, 2, petals[0]).set(11, 4, petals[1]).set(10, 4, petals[1]).set(12, 4, petals[1]).set(10, 2, petals[0]).set(12, 2, petals[1]);
  p.set(11, 3, SW.mustard);
  return p.outline(BR.deep);
}

// ---- emotes
const HEART_FILL = RUST;

function heartFrame(s: number, lift: number): Pix {
  const p = new Pix(16, 16), cx = 8, cy = 8.6 + lift;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const nx = (x - cx) / s, ny = -(y - cy) / s;
      const f = Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * Math.pow(ny, 3);
      if (f > 0) continue;
      const lit = (-(x - cx) * 0.5 - (y - cy) * 0.65) / (s * 1.1) + 0.45;
      p.set(x, y, HEART_FILL[lit > 0.85 ? 0 : lit > 0.4 ? 1 : lit > -0.05 ? 2 : 3]);
    }
  }
  p.outline(BR.deep);
  p.set(Math.round(cx - s * 0.62), Math.round(cy - s * 0.62), CREAM).set(Math.round(cx - s * 0.62) + 1, Math.round(cy - s * 0.62) + 1, BR.highlight);
  return p;
}

/** The heart beats: a small beat then a big one. */
export function heartIcon(): IconSet {
  return { frames: [heartFrame(4.9, 0), heartFrame(5.6, 0.3)], seq: [0, 1, 0, 0], frameMs: 170 };
}

function mugBody(): Pix {
  const p = new Pix(16, 16);
  const cup = MUSTARD;
  // body
  for (let y = 7; y <= 12; y++) for (let x = 3; x <= 10; x++) p.set(x, y, x <= 4 ? cup[0] : x <= 7 ? cup[1] : x <= 9 ? cup[2] : cup[3]);
  p.hline(3, 12, 8, cup[3]);
  // the coffee, seen from just above
  p.ball(6.5, 7, 3.9, 1.6, [WD.highlight, WD.mid, WD.shadow, WD.deep]);
  // handle
  p.set(11, 8, cup[1]).set(12, 8, cup[1]).set(12, 9, cup[2]).set(12, 10, cup[2]).set(11, 11, cup[2]).set(10, 10, cup[2]);
  p.outline(WD.deep);
  // saucer
  for (let x = 2; x <= 12; x++) p.set(x, 13, CREAM).set(x, 14, x < 4 || x > 10 ? ST.mid : ST.highlight);
  p.hline(3, 15, 9, ST.shadow);
  return p;
}

function coffeeFrame(frame: number): Pix {
  const p = mugBody();
  for (let k = 0; k < 2; k++) {
    const bx = k === 0 ? 5 : 8;
    for (let r = 0; r < 5; r++) {
      const x = bx + Math.round(Math.sin(frame * (Math.PI / 2) + r * 1.1 + k * 2.2) * 1.1), y = 5 - r;
      p.set(x, y, r < 3 ? CREAM : ST.highlight);
    }
  }
  return p;
}

/** Coffee with a wisp of steam curling up. Also the break-status icon. */
export function coffeeIcon(): IconSet {
  return { frames: [0, 1, 2, 3].map(coffeeFrame), seq: [0, 1, 2, 3], frameMs: 230 };
}

function noteFrame(dy1: number, dy2: number): Pix {
  const p = new Pix(16, 16), purple = BERRY;
  const head = (cx: number, cy: number) => p.ball(cx, cy, 2.6, 2.1, purple);
  head(4.5, 11.5 + dy1);
  head(10.5, 10 + dy2);
  p.vline(6, 4, 8 + dy1, purple[2]).vline(12, 3, 8 + dy2, purple[2]);
  p.line(6, 4, 12, 3, purple[1]).line(6, 5, 12, 4, purple[2]);
  return p.outline(PAL.outline.characterAlt);
}

export function musicIcon(): IconSet {
  return { frames: [noteFrame(0, 0), noteFrame(-1, 1), noteFrame(0, 0), noteFrame(1, -1)], seq: [0, 1, 2, 3], frameMs: 190 };
}

function handFrame(angleDeg: number): Pix {
  const p = new Pix(16, 16), skin: Ramp = [SK.highlight, SK.base, SK.shadow, SK.shadow];
  const a = (angleDeg * Math.PI) / 180, wrist: [number, number] = [8, 14.5];
  const R = (x: number, y: number): [number, number] => {
    const dx = x - wrist[0], dy = y - wrist[1];
    return [wrist[0] + dx * Math.cos(a) - dy * Math.sin(a), wrist[1] + dx * Math.sin(a) + dy * Math.cos(a)];
  };
  const [px, py] = R(8, 10.3);
  p.ball(px, py, 3.6, 3.3, skin);
  // fingers fan out from the top of the palm
  // one pixel wide with a pixel between, so the outline separates them
  const fingers: [number, number, number][] = [[5.1, 8, 4.4], [7, 7.6, 5.4], [9, 7.6, 5.6], [10.9, 8, 4.6]];
  for (const [fx, fy, len] of fingers) {
    const [x0, y0] = R(fx, fy), [x1, y1] = R(fx + (fx - 8) * 0.22, fy - len);
    p.line(x0, y0, x1, y1, skin[1]).set(x1, y1, skin[0]);
  }
  const [tx0, ty0] = R(4.6, 11), [tx1, ty1] = R(2, 8.6);
  p.line(tx0, ty0, tx1, ty1, skin[1]).set(tx1, ty1, skin[0]);
  p.outline(WD.shadow);
  // motion marks on the side it's swinging towards
  const sgn = Math.sign(angleDeg);
  if (sgn !== 0) {
    const mx = sgn > 0 ? 14 : 1;
    p.set(mx, 5, WA.shallow).set(mx - sgn, 4, WA.shallow).set(mx, 7, WA.shallow).set(mx - sgn, 8, WA.shallow);
  }
  return p;
}

export function waveIcon(): IconSet {
  return { frames: [handFrame(-16), handFrame(0), handFrame(16)], seq: [1, 2, 1, 0], frameMs: 150 };
}

function zFrame(frame: number): Pix {
  const p = new Pix(16, 16), fill = WA.shimmer, edge = WA.deep;
  const z = (x: number, y: number, n: number) => {
    // a Z of side n, top-left at (x, y)
    p.hline(x, y, n, fill).hline(x, y + n - 1, n, fill);
    for (let i = 0; i < n; i++) p.set(x + n - 1 - i, y + i, fill);
  };
  const bob = (k: number) => Math.round(Math.sin((frame * Math.PI) / 2 + k * 1.6));
  z(0, 11 + bob(0), 4);
  z(5, 6 + bob(1), 5);
  z(10, 0 + bob(2), 6);
  return p.outline(edge);
}

export function zzzIcon(): IconSet {
  return { frames: [0, 1, 2, 3].map(zFrame), seq: [0, 1, 2, 3], frameMs: 240 };
}

/** The tiny "z" that drifts off a sleeper: 1px strokes at native size. */
export function zzzGlyph(): Pix {
  const p = new Pix(5, 5);
  p.hline(0, 0, 5, WA.shimmer).hline(0, 4, 5, WA.shimmer);
  return p.set(3, 1, WA.shimmer).set(2, 2, WA.shimmer).set(1, 3, WA.shimmer);
}

function star(p: Pix, cx: number, cy: number, L: number, c1: Rgb, c2: Rgb, c3: Rgb) {
  for (let y = Math.floor(cy - L); y <= Math.ceil(cy + L); y++) {
    for (let x = Math.floor(cx - L); x <= Math.ceil(cx + L); x++) {
      const dx = Math.abs(x - cx) / L, dy = Math.abs(y - cy) / L, d = Math.pow(dx, 0.7) + Math.pow(dy, 0.7);
      if (d > 1) continue;
      p.set(x, y, d < 0.35 ? c3 : d < 0.7 ? c2 : c1);
    }
  }
}

function sparkleFrame(big: number, small: number, tiny: number): Pix {
  const p = new Pix(16, 16);
  star(p, 7.5, 8, big, SW.mustard, LT.inner, LT.core);
  if (small > 0) star(p, 13, 3, small, SW.mustard, LT.inner, LT.core);
  if (tiny > 0) star(p, 3, 13, tiny, SW.mustard, LT.inner, LT.core);
  return p.outline(WD.highlight);
}

export function sparkleIcon(): IconSet {
  return { frames: [sparkleFrame(6.4, 1.6, 0), sparkleFrame(5, 2.6, 1.4), sparkleFrame(3.8, 1.8, 2.4), sparkleFrame(5.6, 0, 1.6)], seq: [0, 1, 2, 3], frameMs: 160 };
}

// ---- status icons
function bookFrame(page: number): Pix {
  const p = new Pix(16, 16);
  p.rect(1, 4, 14, 9, B.base).rect(2, 3, 12, 9, B.mid);
  // the pages
  p.rect(2, 4, 6, 8, CREAM).rect(8, 4, 6, 8, CREAM);
  p.vline(7, 4, 8, ST.highlight).vline(8, 4, 8, ST.highlight);
  const lines = (x0: number, shift: number) => {
    for (const y of [6, 8, 10]) for (let x = x0; x < x0 + 4; x++) if ((x + y + shift) % 4 !== 0) p.set(x, y, ST.mid);
  };
  lines(3, 0);
  if (page === 0) lines(9, 0);
  else if (page === 1) {
    // a page rising off the right side
    for (let y = 3; y <= 11; y++) {
      const x = 8 + Math.round(Math.sin(((y - 3) / 8) * Math.PI) * 2.6);
      p.set(x, y, CREAM).set(x + 1, y, ST.highlight);
    }
    p.rect(9, 6, 4, 6, CREAM);
    lines(10, 1);
  } else {
    // turned: the left page now holds the other side
    lines(3, 2);
    lines(9, 1);
    p.vline(7, 3, 9, ST.highlight);
  }
  p.hline(2, 12, 12, B.dark);
  return p.outline(B.darkest);
}

/** Open book; a page turns now and then. The focus-status icon. */
export function bookIcon(): IconSet {
  return { frames: [bookFrame(0), bookFrame(1), bookFrame(2)], seq: [0, 0, 0, 0, 0, 1, 2, 0], frameMs: 240 };
}

export const EMOTE_ICONS = {
  heart: heartIcon,
  coffee: coffeeIcon,
  music: musicIcon,
  wave: waveIcon,
  zzz: zzzIcon,
  sparkle: sparkleIcon,
} as const;

export const STATUS_ICONS = { book: bookIcon, coffee: coffeeIcon } as const;

export const HAT_OVERLAYS = { none: () => new Pix(16, 16), beanie: hatBeanie, cap: hatCap, flower: hatFlower } as const;

