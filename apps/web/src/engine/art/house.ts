// The cottage in the same 3/4 view as the rest of the forest: a horizontal front and a narrow right side wall receding
// away, lit from the top left, under a mossy blue slate roof with a gable over the red door and a stone chimney.
// Textures are broken pixel clusters; dark lines are kept for silhouettes, eaves and recesses. Pure: no Pixi.

import { selOut } from './selout';
import { PAL } from './palette';
import { Pix, hash3 } from './pix';

export const COTTAGE_W = 224;
export const COTTAGE_H = 208;
/** How far the picture reaches past the footprint, each side. */
export const COTTAGE_EAVE = 16;
/** The doorway, in cottage pixels: it covers the third tile of the footprint. */
export const COTTAGE_DOOR = { x: COTTAGE_EAVE + 64, y: COTTAGE_H - 58, w: 32, h: 46 };
/** Chimney flue top center in cottage pixels, where cozy smoke puffs emerge. */
export const COTTAGE_CHIMNEY = { x: 152, y: 13 } as const;

export interface CottageWindow {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly lean: number;
  readonly spillDx: number;
  readonly spillDy: number;
}

/** Lit windows on the cottage, in cottage pixels, plus offsets to where their light spills on the ground. */
export const COTTAGE_WINDOWS: readonly CottageWindow[] = [
  { x: 38, y: 154, w: 22, h: 22, lean: 0, spillDx: 0, spillDy: 38 },
  { x: 136, y: 154, w: 22, h: 22, lean: 0, spillDx: 0, spillDy: 38 },
  { x: 188, y: 152, w: 13, h: 20, lean: 5, spillDx: 12, spillDy: 28 },
];

const { wood: WD, pubWood: PW, stone: ST, water: WA, grass: GR, foliage: FO, light: LI, swatch: SW } = PAL;

/** The front wall, and where the side wall ends. */
const FRONT_L = 18;
const FRONT_R = 180;
const SIDE_R = 212;
const WALL_TOP = 126;
const FOOT_H = 15;
/** How far the side wall's far end sits above its near end: about 23 degrees. */
const SIDE_RISE = 14;

/**
 * The two grid axes: across the front is level, and everything receding to the right climbs by this much per pixel.
 * This is how far up a receding line has gone `run` pixels along.
 */
export const recede = (run: number) => Math.round((run * SIDE_RISE) / (SIDE_R - FRONT_R));

/**
 * The main roof: its eave and ridge rows, the front corners at the eave, how far each front rake leans in by the ridge,
 * and the back corner of the right gable end.
 */
export const COTTAGE_ROOF = { eaveY: 131, ridgeY: 40, left: 8, right: 183, leftLean: 32, rightLean: 13, back: [218, 119] } as const;

/** The gable over the door: its front triangle, its level ridge and the far foot of its right slope. */
const GABLE = { apex: 61, base: 138, half: 47, ridge: 28, farFoot: [164, 129] } as const;

type Point = readonly [number, number];

/** Paint every pixel inside a convex polygon. */
function fill(p: Pix, points: readonly Point[], colour: (x: number, y: number) => number) {
  const ys = points.map((q) => q[1]);
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    const cuts: number[] = [];
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length]!;
      if (ay !== by && y >= Math.min(ay, by) && y <= Math.max(ay, by)) cuts.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
    });
    if (cuts.length < 2) continue;
    for (let x = Math.round(Math.min(...cuts)); x <= Math.round(Math.max(...cuts)); x++) p.set(x, y, colour(x, y));
  }
}

/** Short horizontal runs of 2-4 px that share one random value: the grain of the brushwork. */
const dab = (x: number, y: number, seed: number) => hash3((x + Math.floor(hash3(y >> 1, seed, 1) * 4)) >> 2, y >> 1, seed);

/** Horizontal planks, 9 px each, their seams broken and wandering. */
function planks(x: number, y: number, lit: boolean): number {
  const wander = dab(x, 0, 5) < 0.3 ? 1 : 0;
  const ly = (y + wander + 90) % 9;
  const n = dab(x, y, 20), seam = dab(x, y, 22);
  if (!lit) {
    if (ly === 0) return seam < 0.55 ? WD.deep : WD.shadow;
    return n < 0.22 ? WD.deep : n > 0.85 ? PW.shadow : WD.shadow;
  }
  if (ly === 0) return seam < 0.35 ? WD.shadow : PW.shadow;
  if (ly === 1) return n < 0.55 ? PW.highlight : PW.mid;
  if (ly >= 7) return n < 0.4 ? PW.shadow : PW.mid;
  return n < 0.16 ? PW.shadow : n > 0.9 ? PW.highlight : PW.mid;
}

/** Rounded fieldstones: each pixel belongs to the nearest of a jittered grid of centres, lit on its upper left. */
function fieldstone(x: number, y: number, lit: boolean): number {
  let best = Infinity, second = Infinity, dx = 0, dy = 0, id = 0;
  for (let j = Math.floor(y / 7) - 1; j <= Math.floor(y / 7) + 1; j++) {
    for (let i = Math.floor(x / 11) - 1; i <= Math.floor(x / 11) + 1; i++) {
      const cx = i * 11 + (j & 1) * 5 + hash3(i, j, 41) * 6, cy = j * 7 + 2 + hash3(i, j, 42) * 3;
      const d = Math.hypot((x - cx) * 0.65, y - cy);
      if (d < best) [second, best, dx, dy, id] = [best, d, x - cx, y - cy, hash3(i, j, 43)];
      else if (d < second) second = d;
    }
  }
  if (second - best < 0.8) return lit ? ST.shadow : ST.deep;
  const light = -dx * 0.35 - dy;
  if (!lit) return light > 1.5 && id > 0.5 ? ST.mid : ST.shadow;
  if (light > 1.8) return id > 0.35 ? ST.highlight : ST.mid;
  return light < -1.8 || id < 0.2 ? ST.shadow : ST.mid;
}

/** Overlapping slates: wandering rows of uneven width, each lower lip lit and casting a broken shadow. */
function slate(x: number, y: number, lit: boolean): number {
  const wave = Math.round(Math.sin(x / 13 + (y >> 4)) * 1.2);
  const row = Math.floor((y + wave) / 10), ly = y + wave - row * 10;
  const sx = x + Math.floor(hash3(row, 0, 61) * 13);
  const col = Math.floor(sx / 13), lx = sx - col * 13;
  const lip = 7 + (lx > 2 && lx < 10 ? 1 : 0);
  const tone = hash3(col, row, 62), n = dab(x, y, 63);
  // the upper left catches the light; further right and lower the slope falls to the middle tone
  const sun = lit && x * 0.55 + y + (n - 0.5) * 30 < 148;
  const base = !lit ? WA.deep : sun ? WA.shallow : WA.mid;
  const high = !lit ? WA.mid : sun ? (tone > 0.7 ? ST.highlight : WA.shallow) : WA.shallow;
  const low = !lit ? ST.deep : sun ? WA.mid : WA.deep;
  if (ly > lip) return n < 0.75 ? low : base;
  if (ly >= lip - 1 && lx > 1 && lx < 11) return n < 0.7 ? high : base;
  if (lx === 0 && ly > 2) return n < 0.6 ? low : base;
  return tone < 0.18 || n < 0.1 ? low : tone > 0.85 && n > 0.5 ? high : base;
}

/** A clump of moss: several small rounded pads, lit above, ragged below. */
function moss(p: Pix, cx: number, cy: number, spread: number, seed: number) {
  for (let k = 0; k < 7; k++) {
    const x = cx + Math.round((hash3(seed, k, 71) - 0.5) * spread * 2);
    const y = cy + Math.round((hash3(seed, k, 72) - 0.5) * spread * 0.7);
    const r = 2 + Math.floor(hash3(seed, k, 73) * 3);
    for (let j = -r; j <= r; j++) {
      for (let i = -r - 1; i <= r + 1; i++) {
        if ((i / (r + 1)) ** 2 + (j / r) ** 2 > 1 + (dab(x + i, y + j, 74) - 0.5)) continue;
        const light = -j - i * 0.4 + (dab(x + i, y + j, 75) - 0.5) * 3;
        p.set(x + i, y + j, light > 1 ? FO.highlight : light > -1.5 ? FO.mid : FO.shadow);
      }
    }
  }
}

/**
 * The thick edge of a roof along a rake from `top` down to `bottom`, `width` pixels measured to the right of that line:
 * a lit lip, the slates' dark thickness, and the shadow under it.
 */
function rake(p: Pix, top: Point, bottom: Point, width: number, lit: boolean) {
  for (let y = top[1]; y <= bottom[1]; y++) {
    const x = Math.round(top[0] + ((bottom[0] - top[0]) * (y - top[1])) / (bottom[1] - top[1]));
    for (let d = 0; d < width; d++) {
      const lip = d < 2, under = d >= width - 2;
      const c = lip ? (lit ? (dab(x, y, 84) < 0.7 ? WA.shallow : ST.highlight) : WA.mid)
        : under ? WD.deep : dab(x + d, y, 85) < 0.3 ? ST.deep : WA.deep;
      p.set(x + d, y, c);
    }
  }
}

/** A lit window set into the wall: shadowed lintel and left reveal, a sill that catches the light. `lean` shears it. */
function windowAt(p: Pix, x: number, y: number, w: number, h: number, lean = 0, lit = true) {
  for (let i = -3; i < w + 3; i++) {
    const up = Math.round((i / w) * lean);
    for (let j = -3; j < h + 3; j++) {
      const outside = i < 0 || i >= w || j < 0 || j >= h;
      let c: number;
      if (outside) c = j < 0 || i < 0 ? WD.deep : j >= h ? (j === h ? PW.highlight : PW.shadow) : PW.shadow;
      else if (i < 2 || j < 2) c = WD.shadow;
      else if (Math.abs(i - w / 2) < 1 || Math.abs(j - h / 2) < 1) c = PW.shadow;
      else if (lit) c = i < w / 2 && j < h / 2 ? LI.core : i > w / 2 && j > h / 2 ? LI.outer : LI.inner;
      else c = i + j < (w + h) * 0.36 ? WA.shimmer : i < w * 0.62 && j < h * 0.62 ? WA.shallow : i > w * 0.72 || j > h * 0.72 ? WA.deep : WA.mid;
      p.set(x + i, y + j - up, c);
    }
  }
}

export function cottage(lit = true): Pix {
  const p = new Pix(COTTAGE_W, COTTAGE_H);
  const bottom = COTTAGE_H - 1;
  const sideBase = (x: number) => bottom - recede(x - FRONT_R);

  // front wall and its footing, strictly level
  for (let y = WALL_TOP; y <= bottom; y++) {
    for (let x = FRONT_L; x < FRONT_R; x++) p.set(x, y, y > bottom - FOOT_H ? fieldstone(x, y, true) : planks(x, y, true));
  }
  // the side wall recedes to the right, in shade
  for (let x = FRONT_R; x < SIDE_R; x++) {
    const base = sideBase(x), lift = bottom - base;
    for (let y = WALL_TOP - lift; y <= base; y++) {
      p.set(x, y, y > base - FOOT_H ? fieldstone(x, y + lift, false) : planks(x, y + lift, false));
    }
    p.set(x, base - FOOT_H, ST.deep);
  }
  p.hline(FRONT_L, bottom - FOOT_H, FRONT_R - FRONT_L, WD.deep);
  // corner posts, lit on the left face
  for (const [x, c] of [[FRONT_L, PW.highlight], [FRONT_R - 6, PW.mid]] as const) {
    for (let y = WALL_TOP; y <= bottom - FOOT_H; y++) {
      p.rect(x, y, 6, 1, dab(x, y, 30) < 0.25 ? PW.shadow : PW.mid).set(x + 1, y, c).set(x + 5, y, WD.shadow);
    }
  }
  p.vline(FRONT_R, WALL_TOP, bottom - WALL_TOP - FOOT_H, WD.deep);

  for (const win of COTTAGE_WINDOWS) {
    windowAt(p, win.x, win.y, win.w, win.h, win.lean, lit);
  }

  // the main roof: the front slope between its two rakes, with a level ridge
  const { eaveY, ridgeY, left, right, leftLean, rightLean, back } = COTTAGE_ROOF;
  const ridgeL = left + leftLean, peak: Point = [right + rightLean, ridgeY];
  fill(p, [[ridgeL, ridgeY], peak, [right, eaveY], [left, eaveY]], (x, y) => slate(x, y, true));
  for (let x = ridgeL; x <= peak[0]; x++) {
    p.rect(x, ridgeY - 2, 1, 2, dab(x, 38, 81) < 0.35 ? WA.mid : ST.highlight).rect(x, ridgeY, 1, 3, WA.mid).set(x, ridgeY + 3, WA.deep);
  }

  // the right gable end above the side wall, in shade, between the front rake and the back one
  const sideTop = WALL_TOP - SIDE_RISE;
  fill(p, [peak, back, [SIDE_R, sideTop], [FRONT_R, WALL_TOP], [right, eaveY]], (x, y) => planks(x, y + recede(x - FRONT_R), false));
  // the eave along the top of the side wall, receding with it
  for (let x = right; x <= back[0]; x++) {
    const y = Math.round(eaveY + 2 - ((x - right) * (eaveY + 2 - back[1])) / (back[0] - right));
    p.rect(x, y - 3, 1, 2, ST.deep).rect(x, y - 1, 1, 2, WA.deep).rect(x, y + 1, 1, x <= SIDE_R ? 5 : 2, WD.deep);
  }
  rake(p, [ridgeL - 2, ridgeY - 2], [left - 2, eaveY], 8, true);
  rake(p, [peak[0] - 2, ridgeY - 2], [right - 2, eaveY + 3], 8, true);
  rake(p, [peak[0] + 3, ridgeY - 2], [back[0] - 2, back[1]], 7, false);

  // the chimney, seated in the upper right of the slope: level across the front, receding along its right side
  const cl = 136, cr = 160, depth = 14, capTop = 16, capH = 6, foot = 72;
  fill(p, [[cl, capTop + capH], [cr, capTop + capH], [cr, foot], [cl, foot]], (x, y) => fieldstone(x, y, true));
  for (let x = cr; x <= cr + depth; x++) {
    const up = recede(x - cr);
    for (let y = capTop + capH - up; y <= foot - up; y++) {
      const c = fieldstone(x + 30, y + up, false);
      p.set(x, y, c === ST.mid ? ST.shadow : c);
    }
    p.set(x, foot - up + 1, ST.deep).set(x, foot - up + 2, WD.deep);
  }
  p.hline(cl, foot + 1, cr - cl, ST.deep).hline(cl, foot + 2, cr - cl, WD.deep);
  p.vline(cr, capTop + capH, foot - capTop - capH, ST.deep);
  // the cap overhangs all round: front rim, right rim, then the top with its flue
  const capL = cl - 3, capR = cr + 3;
  p.rect(capL, capTop, capR - capL, capH, ST.mid).hline(capL, capTop, capR - capL, ST.highlight).hline(capL, capTop + capH - 1, capR - capL, ST.deep);
  for (let x = capR; x <= capR + depth; x++) {
    const y = capTop - recede(x - capR);
    p.rect(x, y, 1, capH - 1, ST.shadow).set(x, y + capH - 1, ST.deep);
  }
  for (let run = 0; run <= depth; run++) {
    const y = capTop - recede(run);
    p.hline(capL + run, y, capR - capL + 1, ST.mid).set(capL + run, y, ST.highlight).set(capR + run, y, ST.highlight);
  }
  p.hline(capL + depth, capTop - SIDE_RISE / 2, capR - capL + 1, ST.highlight).hline(capL, capTop, capR - capL, ST.highlight);
  for (let run = 5; run <= 10; run++) p.hline(capL + 5 + run, capTop - recede(run), 15, ST.deep);

  // eaves: the slates' thickness, then the shadow they throw on the wall
  for (let x = 6; x <= 184; x++) {
    const ragged = dab(x, 0, 82) < 0.4 ? 1 : 0;
    p.rect(x, 128, 1, 3 + ragged, WA.deep).set(x, 131 + ragged, WD.deep);
    if (x >= FRONT_L && x < FRONT_R) p.rect(x, 132 + ragged, 1, 4, WD.deep).set(x, 136 + ragged, dab(x, 1, 83) < 0.6 ? WD.shadow : PW.shadow);
  }

  // the gable over the door: a level ridge running back to the right, a wide right slope and a thick left edge
  const cx = COTTAGE_DOOR.x + COTTAGE_DOOR.w / 2;
  const { apex, base, half, ridge, farFoot } = GABLE;
  const ridgeEnd: Point = [cx + ridge, apex - 1];
  fill(p, [[cx, apex], ridgeEnd, farFoot, [cx + half, base]], (x, y) => slate(x, y, false));
  p.hline(cx, apex - 2, ridge, WA.shallow).hline(cx, apex - 1, ridge, WA.mid);
  rake(p, [ridgeEnd[0] - 3, ridgeEnd[1] - 1], [farFoot[0] - 3, farFoot[1]], 6, false);
  p.line(cx + half, base + 1, farFoot[0], farFoot[1] + 1, WD.deep);
  fill(p, [[cx, apex], [cx + half, base], [cx - half, base]], (x, y) => planks(x, y + 4, true));
  rake(p, [cx - 5, apex - 1], [cx - half - 5, base + 1], 11, true);
  rake(p, [cx - 2, apex - 1], [cx + half - 3, base], 6, false);
  p.hline(cx - half, base, half * 2 + 1, PW.highlight).hline(cx - half, base + 1, half * 2 + 1, WD.deep);
  p.rect(cx - half + 2, base + 2, half * 2 - 3, 3, WD.deep);

  // round attic window, set into the gable
  const ay = 112;
  for (let y = -12; y <= 12; y++) {
    for (let x = -12; x <= 12; x++) {
      const d = Math.hypot(x, y);
      if (d > 12) continue;
      const pane = lit ? (x + y < 0 ? LI.core : LI.inner) : (x + y < -2 ? WA.shimmer : x + y < 2 ? WA.shallow : WA.mid);
      const c = d > 10 ? (x + y < 0 ? PW.highlight : PW.shadow) : d > 8 || (d > 6.5 && x + y < 0) ? WD.deep
        : Math.abs(x) < 1 || Math.abs(y) < 1 ? PW.shadow : pane;
      p.set(cx + x, ay + y, c);
    }
  }

  // the door, recessed: shadowed head and left reveal, uneven planks, straps and a handle
  const dx = cx - 14, dw = 28, top = 150, sill = bottom - 7;
  for (let y = top - 3; y < sill; y++) {
    const arch = y < top + 8 ? Math.round(11 - Math.sqrt(Math.max(0, 121 - (top + 8 - y) ** 2))) : 0;
    for (let x = dx - 3 + arch; x < dx + dw + 3 - arch; x++) {
      const i = x - dx;
      let c: number;
      if (i < 0 || i >= dw || y < top) c = x < cx && y >= top ? PW.shadow : WD.deep;
      else if (i < 2 + arch || y < top + 3) c = WD.deep;
      else if (i % 7 === 0) c = WD.deep;
      else c = dab(x, y * 2, 90) < (i > 20 ? 0.5 : 0.14) ? PW.shadow : SW.rust;
      p.set(x, y, c);
    }
  }
  for (const y of [top + 13, top + 33]) p.rect(dx + 2, y, 17, 2, ST.deep).set(dx + 3, y, ST.mid);
  p.rect(dx + dw - 8, top + 24, 3, 3, SW.mustard).set(dx + dw - 8, top + 24, LI.core);
  // the step
  p.rect(dx - 6, sill, dw + 12, 3, ST.highlight).rect(dx - 6, sill + 3, dw + 12, 5, ST.shadow);

  // moss on the slates and at the foot of the chimney
  const clumps: readonly (readonly [number, number, number])[] = [
    [47, 47, 8], [27, 112, 8], [31, 124, 9], [80, 44, 7], [139, 74, 7], [168, 70, 5], [162, 106, 6], [171, 123, 5],
  ];
  clumps.forEach(([x, y, spread], i) => moss(p, x, y, spread, i));

  // ivy up the left corner and tufts along the footing
  for (let i = 0; i < 70; i++) {
    const y = 138 + Math.floor(hash3(i, 1, 91) * 66);
    const x = FRONT_L - 2 + Math.floor(hash3(i, 2, 92) * hash3(i, 3, 93) * 4 + hash3(i, 4, 94) * ((y - 130) / 8));
    p.rect(x, y, 3, 2, hash3(i, 5, 95) < 0.5 ? FO.mid : FO.shadow).set(x, y, FO.highlight);
  }

  selOut(p, true);

  // where it meets the ground: one unbroken dark edge, then a few blades of grass over it
  p.hline(FRONT_L, bottom, FRONT_R - FRONT_L, ST.deep).hline(FRONT_L, bottom - 1, FRONT_R - FRONT_L, WD.deep);
  for (let x = FRONT_R; x < SIDE_R; x++) p.set(x, sideBase(x), ST.deep).set(x, sideBase(x) - 1, WD.deep);
  for (let x = FRONT_L; x < FRONT_R; x++) {
    if (Math.abs(x - cx) < 22 || hash3(x >> 3, 3, 96) < 0.55) continue;
    const h = Math.floor(hash3(x, 4, 97) * 4);
    if (h) p.vline(x, bottom - 1 - h, h, x & 1 ? GR.mid : GR.shadow).set(x, bottom - 1 - h, GR.highlight);
  }
  return p;
}
