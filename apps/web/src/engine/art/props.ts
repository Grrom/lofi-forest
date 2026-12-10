// Things that sit on the ground: log seats, stools, the bench, flowers, grass tufts and the campfire. Same rules as the
// tiles (flat tones, light from the top left, a dark outline), and the living ones move: flowers and tufts sway, the fire
// flickers and throws sparks. Pure: no Pixi.

import { selOut } from './selout';
import { PAL } from './palette';
import { Pix, hash3, type Rgb } from './pix';

const { grass: GR, foliage: FO, wood: WD, pubWood: PW, stone: ST, water: WA, brick: BR, swatch: SW, light: LT, outline: OL } = PAL;
const G = { sprout: GR.highlight, light: GR.highlight, mid: GR.shadow, dark: GR.deep };
const B = { pale: WD.highlight, light: WD.mid, mid: WD.mid, base: WD.shadow, dark: WD.deep, darkest: WD.deep };
const S = { dark: ST.deep, mid: ST.shadow, light: ST.mid, pale: ST.highlight };

// ---- seats
export const LOG_SEAT_VARIANTS = 3;

/**
 * Three cozy woodland log seats:
 * - 0: Classic upright cut stump with growth rings and ridged bark
 * - 1: Mossy weathered stump with a radial heartwood check crack & tiny bracket mushrooms
 * - 2: Horizontal fallen campfire log with flat-hewn seat top & pale end-grain rings
 */
export function logSeat(variant = 0): Pix {
  const v = ((variant % LOG_SEAT_VARIANTS) + LOG_SEAT_VARIANTS) % LOG_SEAT_VARIANTS;
  const p = new Pix(32, 32);

  if (v === 2) {
    // Horizontal fallen campfire log resting lengthwise across the tile
    // Bark body cylinder (x = 7..27, y = 11..25)
    for (let y = 11; y <= 25; y++) {
      const ny = (y - 18) / 7.2;
      if (Math.abs(ny) > 1) continue;
      for (let x = 8; x <= 27; x++) {
        // Taper the far right cut end into a rounded oval cap
        const rightDx = (x - 24) / 4.2;
        if (x > 24 && rightDx * rightDx + ny * ny > 1) continue;
        const grain = hash3(x >> 2, y >> 1, 905);
        let c: Rgb;
        if (ny < -0.58) c = grain < 0.25 ? B.mid : B.pale;
        else if (ny < -0.1) c = grain < 0.32 ? B.base : B.mid;
        else if (ny < 0.45) c = grain < 0.35 ? B.dark : B.base;
        else c = B.dark;
        p.set(x, y, c);
      }
    }
    // Flat-hewn warm sitting shelf along top of the log (x = 10..23, y = 11..15)
    for (let y = 11; y <= 15; y++) {
      for (let x = 10; x <= 23; x++) {
        const edge = y === 11 || y === 15 || x === 10 || x === 23;
        const streak = hash3(x >> 2, y, 906) < 0.22;
        p.set(x, y, edge ? (y === 15 ? B.base : B.mid) : streak ? PW.mid : PW.highlight);
      }
    }
    // Little sheared branch knot stub on upper-right flank
    p.rect(22, 16, 3, 3, B.dark).set(23, 17, B.pale).set(22, 16, B.mid);
    // Cut end-grain face on the left end (ellipse centered at x = 8, y = 18)
    const ecx = 8.2, ecy = 18, erx = 4.2, ery = 6.8;
    for (let y = 10; y <= 26; y++) {
      for (let x = 3; x <= 14; x++) {
        const dx = (x - ecx) / erx, dy = (y - ecy) / ery;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 1) continue;
        let c: Rgb = B.pale;
        if (d > 0.84) c = dx + dy < 0 ? B.mid : B.dark; // bark rim
        else if (Math.abs(d - 0.56) < 0.09) c = B.mid; // growth ring
        else if (d < 0.22) c = B.base; // pith
        p.set(x, y, c);
      }
    }
    // Tiny moss tuck on lower-right bark end
    p.set(24, 21, GR.highlight).set(25, 21, GR.mid).set(24, 22, GR.shadow).set(25, 22, GR.deep);
    return selOut(p, true);
  }

  // Variants 0 and 1: upright cut tree stump seat
  p.ball(16, 22, 12, 7, [B.mid, B.base, B.base, B.dark]);
  for (let y = 14; y <= 22; y++) {
    for (let x = 4; x <= 28; x++) {
      const streak = hash3(x >> 1, y >> 3, v === 1 ? 902 : 900) < 0.35;
      p.set(x, y, x < 10 ? (streak ? B.mid : B.pale) : x > 22 ? (streak ? B.dark : B.base) : streak ? B.base : B.mid);
    }
  }
  // Cut top with concentric growth rings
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

  if (v === 1) {
    // Weathered radial wood crack running from pith toward lower-right rim
    p.set(17, 14, B.dark).set(18, 15, B.dark).set(19, 16, B.dark).set(20, 17, B.base).set(21, 18, B.dark);
    // Velvety moss shoulder draped along the left bark lip & foot
    p.hline(5, 15, 4, GR.highlight).set(6, 14, FO.highlight);
    p.hline(4, 16, 5, GR.mid).set(5, 16, GR.highlight);
    p.hline(4, 17, 5, GR.shadow).hline(5, 18, 3, GR.deep);
    p.set(5, 25, GR.mid).set(6, 25, GR.highlight).set(6, 26, GR.shadow).set(7, 26, GR.deep);
    // Pair of tiny cozy woodland shelf mushrooms tucked on the shaded right bark
    p.hline(23, 21, 4, SW.cream).hline(24, 20, 3, SW.mustard).hline(24, 22, 3, BR.mid);
    p.hline(25, 24, 3, SW.cream).set(26, 23, SW.mustard).hline(25, 25, 3, B.dark);
  }

  return selOut(p, true);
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
  return selOut(p, true);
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
  return selOut(p, false);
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
export function flower(kind: number, frame: number, gust: 0 | 1 | 2 = 0): Pix {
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
    const gustBias = gust === 2 ? (s.x > 20 ? 1.5 : 2.2) : gust === 1 ? (s.x > 20 ? 0.8 : 1.2) : 0;
    const amp = gust > 0 ? 1.4 : 2;
    const maxDx = (s.big ? 27 : 28) - s.x;
    const dx = Math.min(maxDx, Math.round(gustBias + Math.sin((Math.PI * 2 * frame) / SWAY_FRAMES_SMALL + k * 1.3) * amp));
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
export function tuft(variant: number, frame: number, gust: 0 | 1 | 2 = 0): Pix {
  const p = new Pix(32, 32);
  const gustBias = gust === 2 ? 2.8 : gust === 1 ? 1.6 : 0;
  const oscAmp = gust === 2 ? 1.5 : gust === 1 ? 2.0 : 3;
  const sway = gustBias + Math.sin((Math.PI * 2 * frame) / SWAY_FRAMES_SMALL + variant * 1.7) * oscAmp;
  const blades = 7 + (variant % 2);
  for (let i = 0; i < blades; i++) {
    const bx = 7 + Math.round((i * 18) / (blades - 1));
    const rawH = 10 + Math.floor(hash3(variant, i, 920) * 8);
    const h = gust === 2 ? Math.max(8, Math.round(rawH * 0.95)) : rawH;
    const lean = (i - (blades - 1) / 2) * (gust > 0 ? 0.8 : 1);
    const roomScale = gust > 0 ? Math.max(0.45, Math.min(1, (29 - bx) / 14)) : 1;
    for (let y = 0; y < h; y++) {
      const t = y / h;
      const curve = gust > 0 ? Math.pow(t, 1.4) : t * t;
      const x = Math.max(1, Math.min(30, bx + lean * t + sway * roomScale * curve));
      const c = y < 2 ? G.dark : y < h - 6 ? G.mid : y > h - 3 ? G.sprout : G.light;
      p.set(x, 29 - y, c);
      if (y < h * 0.4 && x + 1 <= 30) p.set(x + 1, 29 - y, i % 2 ? G.mid : G.dark); // a fuller base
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
export const campfire = (frame: number): Pix => drawCampfire(frame, true, 1);
/** The same fire drowning in the rain: a low, guttering flame and no sparks. */
export const campfireLow = (frame: number): Pix => drawCampfire(frame, true, 0.4);
/** The same campfire by day: stones, ash and logs with the fire out. */
export const campfireOut = (): Pix => drawCampfire(0, false, 0);

function drawCampfire(frame: number, lit: boolean, flame: number): Pix {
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

  // banked down by day: cold ash and logs, no embers, flames or sparks
  if (!lit) return p;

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
    const H = Math.max(3, (t.h + Math.sin(a * 1 + t.ph) * 4.4 + Math.sin(a * 2 + t.ph * 2) * 2.4) * flame);
    for (let y = baseY; y > baseY - H - 1; y--) {
      const k = (baseY - y) / H;
      if (k < 0 || k > 1) continue;
      const half = t.w * (0.55 + 0.45 * flame) * (1 - Math.pow(k, 1.45)) + 0.6;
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
  // sparks rising and fading (a drowning fire throws none)
  for (let k = 0; k < (flame > 0.9 ? 4 : 0); k++) {
    const age = ((frame + k * 2) % CAMPFIRE_FRAMES) / CAMPFIRE_FRAMES;
    const sx = cx + Math.sin(k * 2.3 + age * 3.4) * 9, sy = baseY - 22 - age * 20;
    p.rect(Math.round(sx), Math.round(sy), 2, 2, age < 0.5 ? LT.inner : LT.ember);
  }
  return p;
}

// ---- street lantern post
export const LANTERN_POST_W = 32;
export const LANTERN_POST_H = 64;

/**
 * A cozy woodland street light (32 x 64): mossy cobblestone plinth, banded timber post,
 * wrought-iron scroll brackets, peaked iron hood, and a warm glowing glass lantern.
 * Base rests near the bottom of the 32x64 frame (baseY = 62) so it stands cleanly two tiles tall.
 */
export function lanternPost(lit = true, mossy = false): Pix {
  const p = new Pix(LANTERN_POST_W, LANTERN_POST_H);

  // ---- Stone plinth base (y = 54..61)
  p.rect(10, 56, 12, 6, S.mid)
    .hline(10, 56, 12, S.pale)
    .vline(10, 56, 6, S.pale)
    .vline(11, 57, 4, S.light)
    .vline(20, 57, 5, S.dark)
    .vline(21, 56, 6, S.dark)
    .hline(10, 61, 12, S.dark);
  // subtle stone block seams
  p.vline(15, 57, 4, S.mid).set(16, 59, S.dark).set(13, 58, S.light);
  // upper stone collar (y = 53..55)
  p.rect(12, 53, 8, 3, S.light)
    .hline(12, 53, 8, S.pale)
    .vline(12, 53, 3, S.pale)
    .vline(18, 54, 2, S.mid)
    .vline(19, 53, 3, S.dark)
    .hline(12, 55, 8, S.mid);
  // tiny moss tuft at the left foot of the plinth
  p.set(10, 60, G.mid).set(11, 61, G.dark).set(9, 61, G.mid);

  // ---- Timber lamp post (y = 26..52, x = 14..17)
  p.rect(14, 26, 4, 27, B.mid)
    .vline(14, 26, 27, B.pale)
    .vline(16, 26, 27, B.base)
    .vline(17, 26, 27, B.dark);
  // Warm golden down-light bounce on upper timber post beneath the lantern when lit
  if (lit) {
    p.vline(14, 26, 8, PW.highlight).vline(15, 26, 7, PW.mid).vline(16, 26, 5, PW.shadow);
  }
  // Subtle bark grain ticks
  p.set(15, 38, B.base).set(14, 42, B.mid).set(16, 49, B.dark);
  // Wrought-iron post bands at y = 33..34 and y = 46..47
  for (const by of [33, 46]) {
    p.rect(13, by, 6, 2, S.mid)
      .set(13, by, S.light)
      .set(14, by, S.pale)
      .vline(18, by, 2, S.dark)
      .hline(13, by + 1, 6, S.dark);
  }

  // ---- Iron scroll brackets & tapered lantern collar (y = 22..28)
  p.rect(12, 22, 8, 2, S.mid)
    .hline(12, 22, 8, S.light)
    .set(12, 22, S.pale)
    .vline(19, 22, 2, S.dark);
  p.rect(13, 24, 6, 2, S.mid).set(13, 24, S.light).vline(18, 24, 2, S.dark);
  // Left decorative scroll arm
  p.set(11, 24, S.light).set(10, 25, S.light).set(10, 26, S.mid).set(11, 27, S.mid).set(12, 27, S.mid).set(13, 26, S.mid);
  // Right decorative scroll arm
  p.set(20, 24, S.mid).set(21, 25, S.mid).set(21, 26, S.dark).set(20, 27, S.dark).set(19, 27, S.dark).set(18, 26, S.dark);

  // ---- Glass lantern chamber (y = 11..21, x = 11..20)
  if (lit) {
    // Outer glass glow
    p.rect(12, 12, 8, 10, LT.outer);
    // Mid warm golden pane
    p.rect(12, 13, 8, 8, LT.inner);
    p.rect(13, 12, 6, 10, LT.inner);
    // Bright luminous candle/filament core
    p.rect(14, 14, 4, 6, LT.core);
    p.rect(15, 13, 2, 8, LT.core);
    // Subtle glass reflection glint top-left
    p.set(13, 13, LT.core);
  } else {
    // Unlit daytime reflective sky glass
    p.rect(12, 12, 8, 10, WA.deep);
    p.rect(12, 12, 7, 8, WA.mid);
    p.rect(13, 13, 4, 5, WA.shallow);
    p.rect(13, 13, 2, 2, WA.shimmer);
    // Unlit brass wick inside center
    p.rect(15, 18, 2, 3, B.base);
  }
  // Wrought-iron corner stiles & top/bottom sills framing the panes
  p.vline(11, 11, 11, S.light).set(11, 11, S.pale).set(11, 21, S.mid);
  p.vline(20, 11, 11, S.dark).set(20, 11, S.mid);
  p.hline(11, 11, 10, S.mid).hline(11, 11, 4, S.light);
  p.hline(11, 21, 10, S.dark).hline(11, 21, 3, S.mid);
  // Thin delicate central muntin ticks at top & bottom of glass
  p.set(15, 12, S.mid).set(16, 12, S.dark).set(15, 20, S.mid).set(16, 20, S.dark);

  // ---- Peaked wrought-iron lantern hood & finial (y = 4..10)
  p.hline(9, 10, 14, S.dark).hline(9, 10, 6, S.mid).set(9, 10, S.light);
  p.hline(10, 9, 12, S.mid).hline(10, 9, 5, S.light).set(10, 9, S.pale).hline(19, 9, 3, S.dark);
  p.hline(11, 8, 10, S.mid).hline(11, 8, 4, S.light).hline(18, 8, 3, S.dark);
  p.hline(12, 7, 8, S.mid).hline(12, 7, 3, S.pale).hline(18, 7, 2, S.dark);
  p.hline(14, 6, 4, S.light).set(14, 6, S.pale).set(17, 6, S.dark);
  // Finial spike
  p.set(15, 5, S.pale).set(16, 5, S.mid).set(15, 4, S.light).set(16, 4, S.dark);

  if (mossy) {
    // ---- Mossy stone plinth cushions (left shoulder, right lip & front root)
    p.rect(10, 52, 5, 3, GR.mid)
      .hline(10, 52, 4, GR.highlight)
      .set(11, 51, FO.highlight)
      .set(12, 51, GR.highlight)
      .hline(10, 54, 5, GR.shadow)
      .rect(9, 54, 4, 3, GR.shadow)
      .hline(9, 54, 3, GR.mid)
      .set(10, 53, GR.highlight)
      .hline(9, 57, 4, GR.deep)
      .hline(10, 58, 3, GR.deep);
    // Right plinth moss tuck + tiny base tuft
    p.rect(18, 55, 4, 3, GR.shadow)
      .hline(19, 55, 3, GR.mid)
      .set(19, 54, GR.highlight)
      .hline(18, 58, 4, GR.deep)
      .set(22, 57, GR.shadow)
      .set(22, 58, GR.deep);
    p.set(14, 57, GR.mid).set(15, 57, GR.shadow).set(15, 58, GR.deep);

    // ---- Climbing woodland ivy vine wrapping up the timber post (y = 26..51)
    const vine: Array<[number, number, number]> = [
      [13, 51, GR.shadow], [14, 50, GR.mid], [15, 49, GR.highlight], [16, 48, GR.mid],
      [17, 47, GR.shadow], [18, 46, GR.deep], [17, 44, GR.mid], [16, 43, GR.highlight],
      [15, 42, GR.mid], [14, 41, GR.shadow], [13, 40, GR.mid], [14, 38, GR.highlight],
      [15, 37, GR.mid], [16, 36, GR.shadow], [17, 35, GR.mid], [16, 33, GR.highlight],
      [15, 32, GR.mid], [14, 31, GR.shadow], [13, 29, GR.mid], [13, 28, GR.highlight],
      [12, 27, GR.mid],
    ];
    for (const [vx, vy, col] of vine) p.set(vx, vy, col);
    // Small ivy leaf buds branching off the vine
    p.set(12, 49, GR.highlight).set(13, 49, GR.mid).set(12, 50, GR.deep);
    p.set(18, 44, GR.mid).set(19, 44, GR.highlight).set(18, 45, GR.deep);
    p.set(12, 39, FO.highlight).set(13, 39, GR.highlight).set(12, 40, GR.shadow);
    p.set(18, 34, GR.highlight).set(18, 35, GR.shadow);
    p.set(12, 30, GR.highlight).set(13, 30, GR.mid);
    // Trailing moss wisp hanging from the left scroll bracket
    p.set(10, 27, GR.highlight).set(10, 28, GR.mid).set(10, 29, GR.shadow).set(11, 28, GR.deep);

    // ---- Velvety moss cap hugging the left roof slope & eave of the iron lantern hood
    p.hline(11, 7, 4, GR.highlight)
      .set(12, 6, FO.highlight)
      .set(13, 6, GR.highlight)
      .hline(10, 8, 5, GR.mid)
      .set(10, 8, GR.highlight)
      .hline(9, 9, 5, GR.shadow)
      .set(10, 9, GR.mid)
      .set(9, 10, GR.deep)
      .set(10, 10, GR.shadow)
      .set(11, 10, GR.deep)
      .set(19, 9, GR.mid)
      .set(20, 9, GR.shadow)
      .set(20, 10, GR.deep);
  }

  return selOut(p, true);
}
