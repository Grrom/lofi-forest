// Things that sit on the ground: log seats, stools, the bench, flowers, grass tufts and the campfire. Same rules as the
// tiles (flat tones, light from the top left, a dark outline), and the living ones move: flowers and tufts sway, the fire
// flickers and throws sparks. Pure: no Pixi.

import { PAL } from './palette';
import { Pix, hash3, type Rgb } from './pix';

const { grass: GR, wood: WD, pubWood: PW, stone: ST, water: WA, brick: BR, swatch: SW, light: LT, outline: OL } = PAL;
const G = { sprout: GR.highlight, light: GR.highlight, mid: GR.shadow, dark: GR.deep };
const B = { pale: WD.highlight, light: WD.mid, mid: WD.mid, base: WD.shadow, dark: WD.deep, darkest: WD.deep };
const S = { dark: ST.deep, mid: ST.shadow, light: ST.mid, pale: ST.highlight };

// ---- seats
/** A stump seat: pale top with growth rings, a ridged bark side. */
export function logSeat(): Pix {
  const p = new Pix(32, 32);
  p.ball(16, 22, 12, 7, [B.mid, B.base, B.base, B.dark]);
  for (let y = 14; y <= 22; y++) {
    for (let x = 4; x <= 28; x++) {
      const streak = hash3(x >> 1, y >> 3, 900) < 0.35;
      p.set(x, y, x < 10 ? (streak ? B.mid : B.pale) : x > 22 ? (streak ? B.dark : B.base) : streak ? B.base : B.mid);
    }
  }
  // the cut top
  const cx = 16, cy = 13, rx = 12.4, ry = 7.4;
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry, d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      let c: Rgb = B.pale;
      if (d > 0.88) c = dx + dy < 0 ? B.pale : B.mid; // the rim
      else if (Math.abs(d - 0.64) < 0.05 || Math.abs(d - 0.36) < 0.06) c = B.mid;
      else if (d < 0.12) c = B.base;
      p.set(x, y, c);
    }
  }
  return p.outline(B.darkest);
}

/** A round-topped stool on three legs. */
export function stool(): Pix {
  const p = new Pix(32, 32);
  for (const [lx, h] of [[8, 13], [21, 13], [15, 15]] as const) {
    p.rect(lx, 16, 3, h, B.base).vline(lx, 16, h, B.mid).vline(lx + 2, 16, h, B.dark);
  }
  p.hline(9, 23, 14, B.base).hline(9, 24, 14, B.dark);
  p.ball(16, 14, 11, 4, [PW.mid, PW.shadow, PW.shadow, PW.deep]);
  p.ball(16, 12, 11, 5.5, [PW.highlight, PW.highlight, PW.mid, PW.shadow]);
  return p.outline(B.darkest);
}

/** A bench: a backrest of two slats, a plank seat, two legs. */
export function bench(): Pix {
  const p = new Pix(32, 32);
  for (const lx of [4, 24]) p.rect(lx, 20, 4, 10, B.base).vline(lx, 20, 10, B.mid).vline(lx + 3, 20, 10, B.dark);
  const slat = (y: number) => p.rect(2, y, 28, 2, B.pale).rect(2, y + 2, 28, 2, B.mid).hline(2, y + 4, 28, B.base);
  slat(6);
  p.rect(6, 11, 3, 2, B.dark).rect(23, 11, 3, 2, B.dark);
  slat(13);
  p.hline(2, 18, 28, B.dark).hline(2, 19, 28, B.base);
  for (let x = 3; x < 29; x++) if (hash3(x >> 2, 1, 910) < 0.25) p.set(x, 15, B.base);
  return p.outline(B.darkest);
}

// ---- flowers and grass (they sway)
export const SWAY_FRAMES_SMALL = 4;
export const SWAY_FRAME_MS_SMALL = 260;
export const FLOWER_KINDS = 5;

const PETALS: [Rgb, Rgb][] = [
  [BR.highlight, SW.rust], // red
  [LT.inner, SW.mustard], // yellow
  [WA.shimmer, WA.shallow], // blue
  [BR.highlight, SW.berry], // berry
  [SW.cream, ST.highlight], // white
];

/** Three flowers on one tile; the heads sway more than the stems. `kind` picks the colour. */
export function flower(kind: number, frame: number): Pix {
  const p = new Pix(32, 32);
  const [light, base] = PETALS[kind % FLOWER_KINDS];
  const stems = [
    { x: 8, top: 15, big: true },
    { x: 16, top: 9, big: true },
    { x: 25, top: 18, big: false },
  ];
  // grass at the foot
  for (const x of [4, 12, 20, 28]) p.vline(x, 28, 3, G.mid).hline(x, 31, 3, G.dark).vline(x + 2, 29, 2, G.mid);
  stems.forEach((s, k) => {
    const dx = Math.round(Math.sin((Math.PI * 2 * frame) / SWAY_FRAMES_SMALL + k * 1.3) * 2);
    for (let y = s.top; y <= 29; y++) {
      const t = (29 - y) / (29 - s.top);
      p.set(s.x + Math.round(dx * t * t), y, y > 23 ? G.dark : G.mid);
    }
    const midY = Math.round((s.top + 29) / 2), lx = s.x + Math.round(dx * 0.25), side = k === 1 ? 1 : -1;
    p.hline(side > 0 ? lx + 1 : lx - 3, midY, 3, G.light).set(lx + side * 4, midY - 1, G.sprout);
    const hx = s.x + dx, hy = s.top;
    const r = s.big ? 2 : 1;
    p.ball(hx - r - 1, hy, r + 0.4, r + 0.4, [light, base, base, base]);
    p.ball(hx + r + 1, hy, r + 0.4, r + 0.4, [light, base, base, base]);
    p.ball(hx, hy - r - 1, r + 0.4, r + 0.4, [light, light, base, base]);
    p.ball(hx, hy + r + 1, r + 0.4, r + 0.4, [base, base, base, base]);
    p.rect(hx - 1, hy - 1, r + 1, r + 1, kind === 1 ? BR.mid : SW.mustard);
  });
  return p;
}

export const TUFT_VARIANTS = 3;

/** A tuft of tall grass on the meadow, bending in the breeze. */
export function tuft(variant: number, frame: number): Pix {
  const p = new Pix(32, 32);
  const sway = Math.sin((Math.PI * 2 * frame) / SWAY_FRAMES_SMALL + variant * 1.7) * 3;
  const blades = 7 + (variant % 2);
  for (let i = 0; i < blades; i++) {
    const bx = 7 + Math.round((i * 18) / (blades - 1)), h = 10 + Math.floor(hash3(variant, i, 920) * 8);
    const lean = (i - (blades - 1) / 2) * 1;
    for (let y = 0; y < h; y++) {
      const t = y / h;
      const x = bx + lean * t + sway * t * t;
      const c = y < 2 ? G.dark : y < h - 6 ? G.mid : y > h - 3 ? G.sprout : G.light;
      p.set(x, 29 - y, c);
      if (y < h * 0.4) p.set(x + 1, 29 - y, i % 2 ? G.mid : G.dark); // a fuller base
    }
  }
  return p;
}

// ---- campfire
export const CAMPFIRE_FRAMES = 6;
export const CAMPFIRE_FRAME_MS = 120;
export const CAMPFIRE_W = 32;
export const CAMPFIRE_H = 60;

/**
 * The campfire, 32 wide and tall enough for the flames: a ring of stones, two logs, embers, and a fire whose tongues
 * lick up and flicker with the frame, throwing sparks. Its base fills the bottom 32 rows (the tile).
 */
export function campfire(frame: number): Pix {
  const p = new Pix(CAMPFIRE_W, CAMPFIRE_H);
  const a = (Math.PI * 2 * frame) / CAMPFIRE_FRAMES;
  const cx = 16, cy = 46;

  // stones around the fire, back row first
  const stones = 10;
  const ring = Array.from({ length: stones }, (_, i) => {
    const t = (i / stones) * Math.PI * 2;
    return { i, x: cx + Math.cos(t) * 12, y: cy + Math.sin(t) * 7.5 };
  }).sort((l, r) => l.y - r.y);
  for (const s of ring) {
    const pale = hash3(s.i, 0, 930) < 0.5;
    p.ball(s.x, s.y, 3.6, 3, pale ? [S.pale, S.light, S.mid, S.dark] : [S.light, S.mid, S.mid, S.dark]);
  }
  // the bed of ash
  p.ball(cx, cy, 9, 5, [WD.shadow, PW.deep, WD.deep, OL.character]);

  // two logs crossed over the bed
  const log = (x0: number, y0: number, x1: number, y1: number) => {
    [B.pale, B.pale, B.mid, B.base, B.dark].forEach((c, d) => p.line(x0, y0 - 2 + d, x1, y1 - 2 + d, c));
    p.rect(x0 - 1, y0 - 1, 2, 3, B.pale).rect(x1, y1 - 1, 2, 3, B.pale);
  };
  log(8, cy + 4, 24, cy - 2);
  log(8, cy - 2, 24, cy + 4);

  // embers pulsing on the logs
  for (let k = 0; k < 9; k++) {
    const ex = 10 + Math.floor(hash3(k, 1, 940) * 12), ey = cy - 2 + Math.floor(hash3(k, 2, 940) * 6);
    if (p.get(ex, ey) >= 0) p.rect(ex, ey, 2, 1, hash3(frame, k, 941) < 0.5 ? LT.outer : LT.ember);
  }

  // the fire: tongues, tallest in the middle, each flickering on its own beat
  const tongues = [
    { dx: -6.4, h: 16, w: 4.6, ph: 0.4 },
    { dx: 6.8, h: 14, w: 4.2, ph: 2.1 },
    { dx: -2.8, h: 24, w: 6.2, ph: 1.2 },
    { dx: 3.2, h: 22, w: 5.8, ph: 3.3 },
    { dx: 0, h: 30, w: 7, ph: 0 },
  ];
  const baseY = cy;
  for (const t of tongues) {
    const H = t.h + Math.sin(a * 1 + t.ph) * 4.4 + Math.sin(a * 2 + t.ph * 2) * 2.4;
    for (let y = baseY; y > baseY - H - 1; y--) {
      const k = (baseY - y) / H;
      if (k < 0 || k > 1) continue;
      const half = t.w * (1 - Math.pow(k, 1.45)) + 0.6;
      const wob = Math.sin(a + t.ph + k * 3.2) * 2.8 * k;
      for (let x = Math.floor(cx + t.dx + wob - half); x <= Math.ceil(cx + t.dx + wob + half); x++) {
        const u = Math.abs(x - (cx + t.dx + wob)) / half;
        if (u > 1) continue;
        let c: Rgb;
        if (u < 0.32 && k < 0.5) c = LT.core;
        else if (u < 0.62 && k < 0.78) c = LT.inner;
        else if (k > 0.86 || u > 0.86) c = LT.ember;
        else c = LT.outer;
        p.set(x, y, c);
      }
    }
  }
  // sparks rising and fading
  for (let k = 0; k < 4; k++) {
    const age = ((frame + k * 2) % CAMPFIRE_FRAMES) / CAMPFIRE_FRAMES;
    const sx = cx + Math.sin(k * 2.3 + age * 3.4) * 9, sy = baseY - 22 - age * 20;
    p.rect(Math.round(sx), Math.round(sy), 2, 2, age < 0.5 ? LT.inner : LT.ember);
  }
  return p;
}
