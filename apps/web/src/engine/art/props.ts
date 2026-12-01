// Things that sit on the ground: log seats, stools, the bench, flowers, grass tufts and the campfire. Same rules as the
// tiles (flat tones, light from the top left, a dark outline), and the living ones move: flowers and tufts sway, the fire
// flickers and throws sparks. Pure: no Pixi.

import { PAL, SHADOW, SHADOW_ALPHA } from './palette';
import { Pix, hash3, type Rgb } from './pix';

const { grass: GR, wood: WD, pubWood: PW, stone: ST, water: WA, brick: BR, swatch: SW, light: LT, outline: OL } = PAL;
const G = { sprout: GR.highlight, light: GR.highlight, mid: GR.shadow, dark: GR.deep };
const B = { pale: WD.highlight, light: WD.mid, mid: WD.mid, base: WD.shadow, dark: WD.deep, darkest: WD.deep };
const S = { dark: ST.deep, mid: ST.shadow, light: ST.mid, pale: ST.highlight };

/** A soft ellipse of shadow on the ground. */
function shadow(p: Pix, cx: number, cy: number, rx: number, ry: number) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) p.set(x, y, SHADOW, SHADOW_ALPHA);
    }
  }
}

// ---- seats
/** A stump seat: pale top with growth rings, a ridged bark side, a shadow under it. */
export function logSeat(): Pix {
  const p = new Pix(16, 16);
  shadow(p, 8, 13, 7.2, 2.3);
  // bark side: a lower ellipse and the band between it and the top
  p.ball(8, 10.5, 6.6, 4, [B.mid, B.base, B.base, B.dark]);
  for (let y = 7; y <= 10; y++) {
    for (let x = 2; x <= 14; x++) {
      const streak = hash3(x, 0, 900) < 0.35;
      p.set(x, y, x < 5 ? (streak ? B.mid : B.light) : x > 11 ? B.dark : streak ? B.base : B.mid);
    }
  }
  // the cut top
  const cx = 8, cy = 7, rx = 6.4, ry = 4.1;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry, d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      let c: Rgb = B.pale;
      if (d > 0.88) c = B.light; // the rim
      else if (Math.abs(d - 0.6) < 0.09 || Math.abs(d - 0.32) < 0.09) c = B.light;
      else if (d < 0.14) c = B.base;
      p.set(x, y, c);
    }
  }
  return p.outline(B.darkest);
}

/** A round-topped stool on three legs. */
export function stool(): Pix {
  const p = new Pix(16, 16);
  shadow(p, 8, 14, 6, 1.8);
  for (const [lx, h] of [[4, 6], [11, 6], [7.5, 7]] as const) {
    for (let y = 8; y <= 8 + h; y++) p.set(lx, y, B.base).set(lx + 1, y, B.dark);
    p.set(lx, 8, B.mid);
  }
  p.ball(8, 6.5, 6, 3.2, [PW.highlight, PW.highlight, PW.mid, PW.shadow]);
  p.hline(3, 8, 10, B.base);
  return p.outline(B.darkest);
}

/** A bench: a backrest of two slats, a plank seat, two legs. */
export function bench(): Pix {
  const p = new Pix(16, 16);
  shadow(p, 8, 14, 7.4, 1.8);
  for (const lx of [2, 12]) {
    p.rect(lx, 10, 2, 5, B.base);
    p.vline(lx, 10, 5, B.mid);
  }
  p.hline(1, 3, 14, B.pale).hline(1, 4, 14, B.light).hline(1, 5, 14, B.base);
  p.hline(1, 6, 14, B.pale).hline(1, 7, 14, B.light).hline(1, 8, 14, B.mid);
  p.hline(1, 9, 14, B.base);
  for (let x = 1; x < 15; x++) if (hash3(x, 1, 910) < 0.12) p.set(x, 7, B.mid);
  p.vline(3, 5, 2, B.dark).vline(12, 5, 2, B.dark);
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
  const p = new Pix(16, 16);
  const [light, base] = PETALS[kind % FLOWER_KINDS];
  const stems = [
    { x: 4, top: 7, big: true },
    { x: 8, top: 4, big: true },
    { x: 12, top: 8, big: false },
  ];
  // grass at the foot
  for (const x of [2, 6, 10, 14]) p.set(x, 14, G.mid).set(x, 15, G.dark).set(x + 1, 15, G.dark);
  stems.forEach((s, k) => {
    const dx = Math.round(Math.sin((Math.PI * 2 * frame) / SWAY_FRAMES_SMALL + k * 1.3) * 1.2);
    for (let y = s.top; y <= 14; y++) {
      const t = (14 - y) / (14 - s.top);
      p.set(s.x + Math.round(dx * t * t), y, y > 11 ? G.dark : G.mid);
    }
    const midY = Math.round((s.top + 14) / 2), lx = s.x + Math.round(dx * 0.25);
    p.set(lx + (k === 1 ? 1 : -1), midY, G.light).set(lx + (k === 1 ? 2 : -2), midY - 1, G.sprout);
    const hx = s.x + dx, hy = s.top;
    if (s.big) {
      p.set(hx - 1, hy, base).set(hx + 1, hy, base).set(hx, hy - 1, light).set(hx, hy + 1, base);
      p.set(hx, hy, kind === 1 ? BR.mid : SW.mustard);
    } else {
      p.set(hx, hy, base).set(hx, hy - 1, light).set(hx + 1, hy, base);
    }
  });
  return p;
}

export const TUFT_VARIANTS = 3;

/** A tuft of tall grass on the meadow, bending in the breeze. */
export function tuft(variant: number, frame: number): Pix {
  const p = new Pix(16, 16);
  const sway = Math.sin((Math.PI * 2 * frame) / SWAY_FRAMES_SMALL + variant * 1.7) * 1.6;
  const blades = 6 + (variant % 2);
  for (let i = 0; i < blades; i++) {
    const bx = 3 + Math.round((i * 10) / (blades - 1)), h = 6 + Math.floor(hash3(variant, i, 920) * 4);
    const lean = (i - (blades - 1) / 2) * 0.55;
    for (let y = 0; y < h; y++) {
      const t = y / h;
      const x = bx + lean * t + sway * t * t;
      const c = y === 0 ? G.dark : y < h - 3 ? G.mid : y === h - 1 ? G.sprout : G.light;
      p.set(x, 14 - y, c);
      if (y < 3) p.set(x + 1, 14 - y, i % 2 ? G.mid : G.dark); // a fuller base
    }
  }
  return p;
}

// ---- campfire
export const CAMPFIRE_FRAMES = 6;
export const CAMPFIRE_FRAME_MS = 120;
export const CAMPFIRE_W = 16;
export const CAMPFIRE_H = 30;

/**
 * The campfire, 16 wide and tall enough for the flames: a ring of stones, two logs, embers, and a fire whose tongues
 * lick up and flicker with the frame, throwing sparks. Its base fills the bottom 16 rows (the tile).
 */
export function campfire(frame: number): Pix {
  const p = new Pix(CAMPFIRE_W, CAMPFIRE_H);
  const a = (Math.PI * 2 * frame) / CAMPFIRE_FRAMES;
  const cx = 8, cy = 23;

  shadow(p, cx, cy + 3, 9, 4);

  // stones around the fire
  const stones = 10;
  for (let i = 0; i < stones; i++) {
    const t = (i / stones) * Math.PI * 2, sx = cx + Math.cos(t) * 6.6, sy = cy + Math.sin(t) * 3.7;
    const tone = hash3(i, 0, 930);
    const ramp: [Rgb, Rgb, Rgb] = tone < 0.5 ? [S.pale, S.light, S.mid] : [S.light, S.mid, S.dark];
    p.set(sx - 1, sy, ramp[0]).set(sx, sy, ramp[1]).set(sx + 1, sy, ramp[1]).set(sx - 1, sy + 1, ramp[1]).set(sx, sy + 1, ramp[2]).set(sx + 1, sy + 1, ramp[2]);
  }
  // the bed of ash
  p.ball(cx, cy, 5, 2.6, [WD.shadow, PW.deep, WD.deep, OL.character]);

  // two logs crossed over the bed
  const log = (x0: number, y0: number, x1: number, y1: number) => {
    p.line(x0, y0 - 1, x1, y1 - 1, B.light).line(x0, y0, x1, y1, B.mid).line(x0, y0 + 1, x1, y1 + 1, B.base);
    p.set(x0, y0, B.pale).set(x1, y1, B.pale);
  };
  log(4, cy + 2, 12, cy - 1);
  log(4, cy - 1, 12, cy + 2);

  // embers pulsing on the logs
  for (let k = 0; k < 6; k++) {
    const ex = 5 + Math.floor(hash3(k, 1, 940) * 7), ey = cy - 1 + Math.floor(hash3(k, 2, 940) * 3);
    if (p.get(ex, ey) >= 0) p.set(ex, ey, hash3(frame, k, 941) < 0.5 ? LT.outer : LT.ember);
  }

  // the fire: tongues, tallest in the middle, each flickering on its own beat
  const tongues = [
    { dx: -3.2, h: 8, w: 2.3, ph: 0.4 },
    { dx: 3.4, h: 7, w: 2.1, ph: 2.1 },
    { dx: -1.4, h: 12, w: 3.1, ph: 1.2 },
    { dx: 1.6, h: 11, w: 2.9, ph: 3.3 },
    { dx: 0, h: 15, w: 3.5, ph: 0 },
  ];
  const baseY = cy;
  for (const t of tongues) {
    const H = t.h + Math.sin(a * 1 + t.ph) * 2.2 + Math.sin(a * 2 + t.ph * 2) * 1.2;
    for (let y = baseY; y > baseY - H - 1; y--) {
      const k = (baseY - y) / H;
      if (k < 0 || k > 1) continue;
      const half = t.w * (1 - Math.pow(k, 1.45)) + 0.4;
      const wob = Math.sin(a + t.ph + k * 3.2) * 1.4 * k;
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
    const sx = cx + Math.sin(k * 2.3 + age * 3.4) * 4.5, sy = baseY - 11 - age * 10;
    p.set(sx, sy, age < 0.5 ? LT.inner : LT.ember);
  }
  return p;
}
