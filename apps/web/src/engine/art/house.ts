// The cottage in the same 3/4 view as the rest of the forest: seen from the front and above. A deep twilight-slate
// hip roof (a broad front slope with stepped shingle rakes and chunky eave tiles, plus a darker wrap-around right hip
// sweeping down over a receding 3/4 right side wall) over a warm horizontal-timber cabin on an organic fieldstone
// foundation with dressed stone corner quoins, an arched lit dormer, a 3/4 stone chimney with glowing flue, a
// slate-roofed gabled porch on monolithic two-tier stone pedestals above broad stone steps, a rustic red plank door
// with iron strap hinges and brass ring knocker, flower-boxed glowing windows, and a warm hanging lantern on a timber
// gallows post at the right. Pure: no Pixi.

import { selOut } from './selout';
import { PAL } from './palette';
import { Pix, hash3 } from './pix';

export const COTTAGE_W = 240;
export const COTTAGE_H = 208;
/** How far the picture reaches past the front-left wall footprint tile. */
export const COTTAGE_EAVE = 16;
/** The doorway, in cottage pixels: centered on the third tile of the 5-tile front footprint (cx = 96). */
export const COTTAGE_DOOR = { x: COTTAGE_EAVE + 64, y: COTTAGE_H - 62, w: 32, h: 46 };
/** Chimney flue top center in cottage pixels, where cozy smoke puffs emerge. */
export const COTTAGE_CHIMNEY = { x: 145, y: 5 } as const;

export interface CottageWindow {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly lean: number;
  readonly spillDx: number;
  readonly spillDy: number;
}

/** Lit windows on the cottage, in cottage pixels, plus offsets to where their light spills: two in the wall and a dormer. */
export const COTTAGE_WINDOWS: readonly CottageWindow[] = [
  { x: 33, y: 145, w: 24, h: 20, lean: 0, spillDx: 0, spillDy: 40 },
  { x: 135, y: 145, w: 24, h: 20, lean: 0, spillDx: 0, spillDy: 40 },
  { x: 74, y: 67, w: 16, h: 17, lean: 0, spillDx: 0, spillDy: 20 },
];

const {
  wood: WD,
  pubWood: PW,
  dirt: DI,
  brick: BR,
  stone: ST,
  water: WA,
  grass: GR,
  foliage: FO,
  light: LI,
  pants: PA,
  hair: HA,
  swatch: SW,
} = PAL;

/** Symmetrical 5-tile front wall (cx = 96), plus a receding 3/4 right side wall. */
export const WALL_L = COTTAGE_EAVE;
export const WALL_R = 176;
const SIDE_R = 201;
const SIDE_RISE = 12;
/** The stone footing's height along the front wall. */
const FOOT_H = 18;
/** Shingle course height (9 courses across the main front slope). */
const ROW_H = 9;

/**
 * The hip roof: its ridge and front eave rows, the ridge ends, the eave corners of the front slope, and the wrap-around
 * right hip/catslide wing extending out to `hipFoot` (receding `hipRise` up-right from its front-lower corner).
 */
export const COTTAGE_ROOF = {
  ridgeY: 28,
  eaveY: 123,
  ridgeL: 36,
  ridgeR: 138,
  left: 2,
  right: 166,
  hipCornerX: 194,
  hipCornerY: 139,
  hipFoot: 211,
  hipRise: 14,
} as const;

/** The 3/4 stone chimney: front face [l..midR), shaded right face [midR..r), rising from roof `foot` to `capTop`. */
const CHIMNEY = { l: 132, midR: 154, r: 160, foot: 70, capTop: 11, capH: 7 } as const;
/** The dormer and the porch gable geometry. */
const DORMER = { cx: 82, apex: 49, half: 21, base: 69, band: 9, bottom: 88 } as const;
const PORCH = { cx: 96, apex: 110, half: 34, base: 138, band: 11 } as const;

type Point = readonly [number, number];

/** Paint every pixel inside a convex polygon. */
function fill(p: Pix, points: readonly Point[], colour: (x: number, y: number) => number) {
  const ys = points.map((q) => q[1]);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(p.h - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) {
    const cuts: number[] = [];
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length]!;
      if (ay !== by && y >= Math.min(ay, by) && y <= Math.max(ay, by)) {
        cuts.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    });
    if (cuts.length < 2) continue;
    const x0 = Math.max(0, Math.round(Math.min(...cuts)));
    const x1 = Math.min(p.w - 1, Math.round(Math.max(...cuts)));
    for (let x = x0; x <= x1; x++) p.set(x, y, colour(x, y));
  }
}

/** Short horizontal runs of 2-4 px that share one deterministic hash value: clean pixel-cluster grain. */
const dab = (x: number, y: number, seed: number) =>
  hash3((x + Math.floor(hash3(y >> 1, seed, 1) * 4)) >> 2, y >> 1, seed);

/**
 * Organic fitted rounded fieldstones/cobbles via a jittered cellular Voronoi grid.
 * Produces natural rounded stone shapes with dark mortar crevices and top-left directional bevels.
 */
function cobble(
  x: number,
  y: number,
  cellW: number,
  cellH: number,
  lit: boolean,
  seed = 0
): number {
  const gx = Math.floor(x / cellW);
  const gy = Math.floor(y / cellH);
  let d1 = 999;
  let d2 = 999;
  let bestDx = 0;
  let bestDy = 0;
  let bestTone = 0.5;

  for (let oy = -1; oy <= 1; oy++) {
    const cyCell = gy + oy;
    const rowShift = (cyCell & 1) * 0.45;
    for (let ox = -1; ox <= 1; ox++) {
      const cxCell = gx + ox;
      const jx = (hash3(cxCell, cyCell, seed + 11) - 0.5) * 0.52;
      const jy = (hash3(cxCell, cyCell, seed + 17) - 0.5) * 0.46;
      const sx = (cxCell + 0.5 + rowShift + jx) * cellW;
      const sy = (cyCell + 0.5 + jy) * cellH;
      const rx = cellW * (0.48 + hash3(cxCell, cyCell, seed + 23) * 0.16);
      const ry = cellH * (0.48 + hash3(cxCell, cyCell, seed + 29) * 0.14);
      const dx = (x - sx) / rx;
      const dy = (y - sy) / ry;
      const dist = Math.hypot(dx, dy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestDx = dx;
        bestDy = dy;
        bestTone = hash3(cxCell, cyCell, seed + 37);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }

  const gap = d2 - d1;
  if (gap < 0.2) return lit ? ST.deep : HA.base;

  const light = -(bestDx * 0.42 + bestDy * 0.78);
  if (!lit) {
    if (light > 0.34 && gap < 0.55) return ST.mid;
    if (light < -0.28) return ST.deep;
    return bestTone < 0.35 ? ST.deep : ST.shadow;
  }
  if (light > 0.34) return bestTone < 0.24 ? PA.highlight : ST.highlight;
  if (light < -0.3) return bestTone < 0.35 ? ST.deep : ST.shadow;
  if (bestTone > 0.8) return PA.highlight;
  if (bestTone < 0.24) return PA.base;
  return ST.mid;
}

/** Horizontal log / heavy timber clapboard siding with warm grain, overlap grooves, and staggered joints. */
function siding(x: number, y: number, topY: number = COTTAGE_ROOF.eaveY): number {
  const h = 8;
  const row = Math.floor((y - topY) / h);
  const ly = y - topY - row * h;
  if (ly === 0) return WD.deep;
  const jointX = (x + row * 29 + Math.floor(hash3(row, 3, 19) * 17)) % 58;
  if (jointX === 0 && ly >= 1 && ly <= h - 2) return WD.deep;
  const boardId = Math.floor((x + row * 29) / 58);
  const boardTone = hash3(boardId, row, 24);
  const n = dab(x, y, 20);
  if (ly === 1) return boardTone < 0.25 ? PW.mid : n < 0.72 ? PW.highlight : WD.highlight;
  if (ly === h - 1) return WD.shadow;
  if (ly === h - 2) return boardTone < 0.3 ? WD.shadow : PW.shadow;
  if (boardTone < 0.22) return n < 0.28 ? WD.shadow : PW.shadow;
  if (boardTone > 0.82) return n < 0.32 ? PW.highlight : PW.mid;
  return n < 0.14 ? PW.shadow : n > 0.88 ? WD.highlight : PW.mid;
}

/**
 * Calm, cel-shaded twilight-navy roof shingles in staggered courses, with rounded overlap notches,
 * subtle per-tile lip jitter, and whole-tile slate tone variation (free of noisy intra-tile speckles).
 */
function shingle(
  x: number,
  y: number,
  top: number,
  tone: 'front' | 'dark' | 'bright' = 'front'
): number {
  const approxRow = Math.max(0, Math.floor((y - top) / ROW_H));
  const stagger = (approxRow & 1) * 8 + Math.floor(hash3(approxRow, 2, 60) * 5);
  const tileW = 15;
  const col0 = Math.floor((x + stagger) / tileW);
  const drop = Math.floor(hash3(col0, approxRow, 61) * 2); // 0..1 px organic lip variation
  const yy = y - top - drop;
  const row = Math.floor(yy / ROW_H);
  const ly = yy - row * ROW_H;
  const sx = x + (row & 1) * 8 + Math.floor(hash3(row, 2, 60) * 5);
  const col = Math.floor(sx / tileW);
  const lx = sx - col * tileW;
  const t = hash3(col, row, 62);

  // Horizontal course overlap shadow + 1px rounded corner notches
  if (ly === ROW_H - 1) return HA.base;
  if (ly === ROW_H - 2 && (lx === 0 || lx === tileW - 1)) return tone === 'dark' ? HA.base : ST.deep;
  // Soft vertical seam between adjacent shingles
  if (lx === tileW - 1) return tone === 'dark' ? HA.base : ST.deep;

  if (tone === 'dark') {
    if (ly === 0) return HA.highlight;
    if (ly === 1 && t > 0.62 && lx > 0 && lx < tileW - 3) return WA.mid;
    if (ly >= ROW_H - 3) return ST.deep;
    return t > 0.72 ? WA.deep : t < 0.25 ? ST.deep : PA.shoes;
  }

  // Front & bright gable slopes: deep moody slate-blue planes with restrained top-left bevel highlights
  const upperLeftBias = tone === 'bright' ? 0.22 : Math.max(0, 0.2 - row * 0.02 - x * 0.0008);
  const face =
    t > 0.72 - upperLeftBias
      ? WA.mid
      : t < 0.24
        ? WA.deep
        : PA.base;

  if (ly === 0) return ST.deep;
  if (ly === 1) {
    if (t > 0.58 - upperLeftBias && lx >= 1 && lx <= tileW - 4) return WA.shallow;
    return WA.mid;
  }
  if (lx === 0 && ly >= 2 && ly <= 4 && t > 0.62 - upperLeftBias) return WA.shallow;
  if (ly === ROW_H - 2) return t < 0.45 ? ST.deep : WA.deep;
  return face;
}

/** Flattened mossy cushion draping naturally across shingle courses. */
function moss(p: Pix, cx: number, cy: number, spreadX: number, spreadY: number, seed: number) {
  for (let k = 0; k < 6; k++) {
    const ox = cx + Math.round((hash3(seed, k, 71) - 0.5) * spreadX * 2);
    const oy = cy + Math.round((hash3(seed, k, 72) - 0.5) * spreadY * 1.4);
    const rx = 2 + Math.floor(hash3(seed, k, 73) * 3);
    const ry = 1 + Math.floor(hash3(seed, k, 76) * 2);
    for (let j = -ry; j <= ry; j++) {
      for (let i = -rx; i <= rx; i++) {
        if ((i / (rx + 0.5)) ** 2 + (j / (ry + 0.5)) ** 2 > 1 + (dab(ox + i, oy + j, 74) - 0.5) * 0.45) continue;
        if (p.alphaAt(ox + i, oy + j) === 0) continue;
        const light = -j * 1.1 - i * 0.35 + (dab(ox + i, oy + j, 75) - 0.5) * 2.2;
        const c =
          light > 1.3
            ? GR.highlight
            : light > 0.15
              ? GR.mid
              : light > -0.9
                ? FO.mid
                : FO.shadow;
        p.set(ox + i, oy + j, c);
      }
    }
  }
}

/**
 * Chunky stepped slate gable roof for the dormer and porch: layered dark-blue shingle slopes (left lit, right shaded),
 * stepped shingle bargeboards, warm timber fascia underneath, and recessed timber gable triangle.
 */
function slateGable(
  p: Pix,
  g: { cx: number; apex: number; half: number; base: number; band: number },
  tympanum: (x: number, y: number) => number
) {
  const { cx, apex, half, base, band } = g;
  const up = Math.round(band * 1.08);

  // Recessed wooden gable triangle + deep soffit shadow under the rakes
  fill(p, [[cx, apex], [cx + half, base], [cx - half, base]], (x, y) => {
    const edgeDist = y - (apex + (Math.abs(x - cx) * (base - apex)) / half);
    if (edgeDist < 3) return WD.deep;
    if (edgeDist < 5) return WD.shadow;
    return tympanum(x, y);
  });

  // Warm timber verge / bargeboard trim between soffit and slate slabs
  for (let dx = 0; dx <= half; dx++) {
    const yR = Math.round(apex + (dx * (base - apex)) / half);
    for (let k = 0; k < 3; k++) {
      p.set(cx - dx, yR - k, k === 0 ? WD.deep : PW.mid);
      p.set(cx + dx, yR - k, k === 0 ? WD.deep : WD.shadow);
    }
  }

  // Left (lit) and right (shaded) thick slate gable slopes with stepped shingle courses
  for (let y = apex - up; y <= base + 1; y++) {
    const courseStep = Math.floor((y - (apex - up)) / 6) * 0.8;
    for (let x = cx - half - band - 2; x <= cx + half + band + 2; x++) {
      const side = x < cx ? -1 : 1;
      const dx = Math.abs(x - cx);
      const maxSpan = half + band - 1 + Math.min(1, Math.floor((y - (apex - up)) / 12));
      if (dx > maxSpan) continue;
      const yOuter = apex - up + ((dx - band * 0.48) * (base - apex)) / half - (courseStep % 1.4) * 0.7;
      const yInner = apex + (dx * (base - apex)) / half - 2;
      if (y >= Math.round(yOuter) && y <= Math.round(yInner)) {
        const dTop = y - Math.round(yOuter);
        const dBot = Math.round(yInner) - y;
        let c: number;
        if (dTop === 0) c = HA.base;
        else if (dTop === 1) c = side < 0 ? WA.shallow : WA.mid;
        else if (dBot === 0) c = HA.base;
        else if (dBot === 1) c = ST.deep;
        else c = shingle(x + (side > 0 ? 5 : 0), y, apex - up, side < 0 ? 'bright' : 'dark');
        p.set(x, y, c);
      }
    }
  }

  // Thick blocky eave tips at left & right bottom ends of the gable wings
  for (const s of [-1, 1] as const) {
    const ex = s < 0 ? cx - half - band + 1 : cx + half + 1;
    const ew = band - 1;
    p.rect(ex, base - 3, ew, 4, s < 0 ? WA.deep : ST.deep)
      .hline(ex, base - 4, ew, s < 0 ? WA.mid : WA.deep)
      .hline(ex, base + 1, ew, HA.base);
  }

  // Rounded ridge saddle cap at the gable peak
  const capW = 7;
  p.rect(cx - 3, apex - up - 1, capW, 4, WA.mid)
    .hline(cx - 2, apex - up - 2, capW - 2, WA.shallow)
    .hline(cx - 3, apex - up - 1, capW, WA.shallow)
    .hline(cx - 3, apex - up + 3, capW, ST.deep);
}

/**
 * Framed cottage window with thick mitered wooden casing, 4 warm glowing panes, cross mullion,
 * and optional arched top (for the cozy dormer window).
 */
function windowAt(
  p: Pix,
  x: number,
  y: number,
  w: number,
  h: number,
  lit = true,
  frame = 4,
  arched = false
) {
  const archDrop = (ix: number) => {
    if (!arched) return 0;
    const u = Math.abs((ix + 0.5 - w / 2) / (w / 2));
    return u > 0.82 ? 3 : u > 0.58 ? 2 : u > 0.34 ? 1 : 0;
  };

  for (let i = -frame; i < w + frame; i++) {
    const clampedI = Math.max(0, Math.min(w - 1, i));
    const drop = arched ? archDrop(clampedI) : 0;
    for (let j = -frame + drop; j < h + frame; j++) {
      const inGlass = i >= 0 && i < w && j >= archDrop(i) && j < h;
      if (inGlass) continue;
      let c: number;
      const topRim = j === -frame + drop;
      const botRim = j === h + frame - 1;
      const leftRim = i === -frame;
      const rightRim = i === w + frame - 1;
      if (botRim || rightRim) c = WD.deep;
      else if (topRim || leftRim) c = PW.highlight;
      else if (j >= h) c = j === h ? (lit ? SW.mustard : PW.highlight) : WD.shadow;
      else if (j < drop) c = j === -frame + drop + 1 ? PW.highlight : PW.mid;
      else if (i < 0) c = i === -frame + 1 ? PW.highlight : PW.mid;
      else c = PW.shadow;
      p.set(x + i, y + j, c);
    }
  }
  p.rect(x - frame - 1, y + h, w + frame * 2 + 2, frame, WD.mid)
    .hline(x - frame - 1, y + h, w + frame * 2 + 2, lit ? SW.mustard : PW.highlight)
    .hline(x - frame - 1, y + h + frame - 1, w + frame * 2 + 2, WD.deep);

  const mx = Math.floor(w / 2);
  const my = Math.floor(h / 2) + (arched ? 1 : 0);
  for (let i = 0; i < w; i++) {
    const topJ = archDrop(i);
    for (let j = topJ; j < h; j++) {
      let c: number;
      if (j === topJ || i === 0) c = WD.deep;
      else if (i === w - 1 || j === h - 1) c = PW.shadow;
      else if (i === mx - 1 || i === mx || j === my - 1 || j === my) {
        c = i === mx - 1 && j !== my ? PW.mid : WD.shadow;
      } else if (lit) {
        const cxPane = i < mx ? mx * 0.52 : mx + (w - mx) * 0.45;
        const cyPane = j < my ? (topJ + my) * 0.52 : my + (h - my) * 0.45;
        const d = Math.hypot((i - cxPane) / (w * 0.34), (j - cyPane) / (h * 0.34));
        c = d < 0.58 ? LI.core : d < 1.02 ? LI.inner : LI.bloom;
      } else {
        c = i + j < (w + h) * 0.38 ? WA.shimmer : i + j < (w + h) * 0.68 ? WA.shallow : WA.deep;
      }
      p.set(x + i, y + j, c);
    }
  }
}

/** Lush overflowing window planter box attached right beneath the window sill, leaves peeking onto the glowing glass. */
function flowerBox(p: Pix, x: number, sillY: number, w: number, lit: boolean, seed: number) {
  p.rect(x + 1, sillY + 7, w - 1, 3, WD.deep);
  p.rect(x, sillY, w, 7, PW.mid)
    .hline(x - 1, sillY, w + 2, lit ? SW.mustard : PW.highlight)
    .hline(x - 1, sillY + 1, w + 2, PW.mid)
    .hline(x, sillY + 5, w, WD.shadow)
    .hline(x, sillY + 6, w, WD.deep)
    .vline(x, sillY + 1, 5, PW.highlight)
    .vline(x + w - 1, sillY + 1, 5, WD.deep);

  for (let i = 1; i < w - 1; i++) {
    const tuftH = 3 + Math.floor(hash3(i >> 1, seed, 101) * 4);
    for (let k = 0; k < tuftH; k++) {
      const yy = sillY - 1 - k;
      const topLeaf = k >= tuftH - 1;
      const c = topLeaf
        ? lit && (i + seed) % 3 !== 0
          ? FO.highlight
          : GR.highlight
        : (i + k) % 3 === 0
          ? FO.shadow
          : FO.mid;
      p.set(x + i, yy, c);
    }
    if (hash3(i, seed, 102) > 0.62) {
      p.set(x + i, sillY, FO.mid).set(x + i, sillY + 1, FO.shadow);
    }
  }

  const palettes: readonly (readonly [number, number])[] = [
    [SW.rust, LI.outer],
    [LI.outer, LI.core],
    [SW.cream, LI.core],
    [LI.inner, LI.core],
    [SW.rust, SW.mustard],
  ];
  for (let i = 3; i < w - 3; i += 4) {
    const bh = 3 + Math.floor(hash3(i, seed, 104) * 3);
    const [body, tip] = palettes[Math.floor(hash3(i, seed, 105) * palettes.length)]!;
    const bx = x + i;
    const by = sillY - bh;
    p.rect(bx - 1, by, 2, 2, body).set(bx, by - 1, tip).set(bx - 1, by - 1, lit ? tip : body);
  }
}

/**
 * Monolithic dressed ashlar stone block or 2-tier porch pedestal (contrasting cleanly against the irregular
 * cobblestone wall foundation, just like the reference cabin).
 */
function dressedPlinth(p: Pix, x: number, y: number, w: number, h: number, twoTier = false) {
  const split = twoTier ? Math.floor(h * 0.52) : h;
  const paintBlock = (bx: number, by: number, bw: number, bh: number, capOverhang: number) => {
    for (let j = 0; j < bh; j++) {
      for (let i = 0; i < bw; i++) {
        const rightFace = i >= bw - 3;
        let c: number;
        if (j === bh - 1 || i === bw - 1) c = ST.deep;
        else if (j === 0) c = rightFace ? ST.mid : ST.highlight;
        else if (j === 1) c = rightFace ? ST.shadow : PA.highlight;
        else if (i === 0) c = ST.highlight;
        else if (rightFace) c = ST.shadow;
        else if (j >= bh - 2) c = ST.shadow;
        else c = i < Math.floor(bw * 0.42) && j < Math.floor(bh * 0.55) ? PA.highlight : ST.mid;
        p.set(bx + i, by + j, c);
      }
    }
    if (capOverhang > 0) {
      const cx0 = bx - capOverhang;
      const cw = bw + capOverhang * 2;
      p.rect(cx0, by, cw, 3, ST.mid)
        .hline(cx0, by, cw - 1, ST.highlight)
        .hline(cx0, by + 1, cw - 3, PA.highlight)
        .hline(cx0, by + 3, cw, ST.deep)
        .vline(cx0 + cw - 1, by, 3, ST.shadow);
    }
    // One subtle weathered stone chip so the dressed block feels hand-carved
    p.set(bx + Math.floor(bw * 0.52), by + Math.max(4, Math.floor(bh * 0.6)), ST.shadow);
  };

  paintBlock(x, y, w, split, 1);
  if (twoTier) {
    paintBlock(x - 2, y + split, w + 4, h - split, 0);
  }
}

/** Broad smooth 3/4 stone step between the porch pedestals: pale lit top tread, shaded riser, subtle block seam. */
function step(p: Pix, x: number, y: number, w: number, h = 8) {
  p.rect(x, y, w, 3, ST.highlight)
    .hline(x, y + 2, w, PA.highlight)
    .rect(x, y + 3, w, h - 4, ST.mid)
    .hline(x, y + h - 2, w, ST.shadow)
    .hline(x, y + h - 1, w, ST.deep);
  p.vline(x, y, h - 1, ST.shadow).vline(x + w - 1, y, h - 1, ST.deep);
  const jx = x + Math.floor(w * 0.58);
  p.vline(jx, y + 3, h - 4, ST.shadow).set(jx, y + 1, ST.mid);
}

/** Sturdy vertical timber post, lit from top-left. */
function timber(p: Pix, x: number, top: number, bottom: number, w: number) {
  for (let y = top; y < bottom; y++) {
    const g = dab(x, y, 31);
    for (let i = 0; i < w; i++) {
      let c: number;
      if (i === 0) c = PW.highlight;
      else if (i === 1) c = g < 0.7 ? PW.highlight : PW.mid;
      else if (i === w - 1) c = WD.deep;
      else if (i === w - 2) c = WD.shadow;
      else c = g < 0.2 ? PW.shadow : PW.mid;
      p.set(x + i, y, c);
    }
  }
}

export function cottage(lit = true): Pix {
  const p = new Pix(COTTAGE_W, COTTAGE_H);
  const bottom = COTTAGE_H - 1;
  const { ridgeY, eaveY, ridgeL, ridgeR, left, right, hipCornerX, hipCornerY, hipFoot, hipRise } = COTTAGE_ROOF;
  const cx = COTTAGE_DOOR.x + COTTAGE_DOOR.w / 2; // 96
  const fnd = bottom - FOOT_H; // 189

  // ── 1. RECEDING 3/4 RIGHT SIDE WALL (x = WALL_R .. SIDE_R) ─────────────────────────────────────────────
  // Three broad recessed horizontal timber panels framed by a warm lantern-lit back-right corner post
  for (let x = WALL_R; x <= SIDE_R; x++) {
    const t = (x - WALL_R) / (SIDE_R - WALL_R);
    const footY = Math.round(bottom - 3 - t * SIDE_RISE);
    const stoneTop = footY - FOOT_H + 4;
    const wallTop = Math.round(eaveY + 6 + t * 8);

    for (let y = wallTop; y < stoneTop; y++) {
      const slantY = y + Math.round((x - WALL_R) * 0.42);
      const panelH = 12;
      const ly = ((slantY - eaveY) % panelH + panelH) % panelH;
      const underEave = y < wallTop + 5;
      let c: number;
      if (underEave) c = WD.deep;
      else if (x >= SIDE_R - 6) {
        // Back-right vertical corner timber catching warm golden lantern light
        const dx = SIDE_R - x;
        c = lit
          ? dx <= 1
            ? SW.mustard
            : dx <= 3
              ? PW.highlight
              : PW.mid
          : dx <= 1
            ? PW.mid
            : WD.shadow;
      } else if (ly === 0) c = WD.deep;
      else if (ly === 1) c = PW.shadow;
      else if (ly === panelH - 1) c = PW.deep;
      else c = x < WALL_R + 4 ? WD.deep : WD.shadow;
      p.set(x, y, c);
    }

    for (let y = stoneTop; y <= footY; y++) {
      const c =
        y === stoneTop
          ? ST.mid
          : y === footY
            ? HA.base
            : cobble(x, y, 9, 6, false, 43);
      p.set(x, y, c);
    }
  }

  // ── 2. FRONT TIMBER WALL & ORGANIC FIELDSTONE FOUNDATION (x = WALL_L .. WALL_R) ────────────────────────
  for (let y = eaveY + 2; y <= fnd; y++) {
    for (let x = WALL_L; x < WALL_R; x++) {
      p.set(x, y, siding(x, y, eaveY + 4));
    }
  }
  p.rect(WALL_L, fnd - 3, WALL_R - WALL_L, 3, PW.mid)
    .hline(WALL_L, fnd - 3, WALL_R - WALL_L, PW.highlight)
    .hline(WALL_L, fnd - 1, WALL_R - WALL_L, WD.deep);

  // Chunky irregular fieldstone foundation along the bottom of the front wall (flush to bottom - 1 so selOut grounds bottom)
  for (let y = fnd; y <= bottom - 1; y++) {
    for (let x = WALL_L - 1; x <= WALL_R; x++) {
      const c =
        y === fnd
          ? x % 8 === 0
            ? ST.mid
            : ST.highlight
          : y === bottom - 1
            ? ST.deep
            : cobble(x, y, 10, 6, true, 7);
      p.set(x, y, c);
    }
  }

  // Front-left and front-right vertical corner timber posts resting on smooth dressed stone corner quoins
  // (quoins sit cleanly atop the cobblestone foundation course, matching the reference cabin)
  timber(p, WALL_L, eaveY + 4, fnd - 12, 8);
  timber(p, WALL_R - 8, eaveY + 4, fnd - 12, 8);
  dressedPlinth(p, WALL_L, fnd - 12, 11, 13, false);
  dressedPlinth(p, WALL_R - 11, fnd - 12, 12, 13, false);

  // Front windows & lush flower boxes
  for (const win of COTTAGE_WINDOWS.slice(0, 2)) {
    windowAt(p, win.x, win.y, win.w, win.h, lit, 4, false);
    flowerBox(p, win.x - 5, win.y + win.h + 4, win.w + 10, lit, win.x);
  }

  // ── 3. HANGING LANTERN GALLOWS AT THE RIGHT (x = 199 .. 235) ───────────────────────────────────────────
  const gx = 221;
  const gFoot = bottom - 6;
  p.rect(SIDE_R - 2, 129, gx + 14 - (SIDE_R - 2), 6, PW.mid)
    .hline(SIDE_R - 2, 129, gx + 14 - (SIDE_R - 2), PW.highlight)
    .hline(SIDE_R - 2, 133, gx + 14 - (SIDE_R - 2), WD.shadow)
    .hline(SIDE_R - 2, 134, gx + 14 - (SIDE_R - 2), WD.deep)
    .vline(gx + 14, 129, 6, WD.deep);
  timber(p, gx, 125, gFoot - 10, 8);
  p.hline(gx, 125, 8, PW.highlight).hline(gx, 135, 8, WD.deep);
  for (let i = 0; i < 6; i++) {
    p.rect(gx - 2 - i, 135 + (5 - i), 2, 2, PW.shadow).set(gx - 2 - i, 135 + (5 - i), PW.mid);
  }
  // Smooth dressed stone plinth base under the lantern post
  dressedPlinth(p, gx - 2, gFoot - 10, 12, 10, false);

  // Curved iron hook & warm tapered hanging lantern (centered at lx = 210)
  const lx = 210;
  p.set(lx, 135, ST.deep)
    .set(lx + 1, 136, ST.mid)
    .set(lx, 137, ST.deep)
    .set(lx - 1, 138, ST.mid)
    .set(lx, 139, ST.deep);
  p.rect(lx - 2, 140, 5, 2, ST.mid)
    .hline(lx - 2, 140, 5, ST.highlight)
    .rect(lx - 5, 142, 11, 2, ST.shadow)
    .hline(lx - 6, 144, 13, HA.base);
  for (let dy = 0; dy < 11; dy++) {
    const hw = dy > 7 ? 4 : 5;
    for (let dx = -hw; dx <= hw; dx++) {
      let c: number;
      if (Math.abs(dx) === hw) c = HA.base;
      else if (dx === 2) c = lit ? PW.shadow : ST.deep;
      else if (!lit) c = dx < 0 ? WA.shallow : WA.deep;
      else {
        const d = Math.hypot((dx + 0.3) / 3.8, (dy - 5) / 4.8);
        c = d < 0.65 ? LI.core : d < 1.08 ? LI.inner : LI.outer;
      }
      p.set(lx + dx, 145 + dy, c);
    }
  }
  p.hline(lx - 4, 156, 9, ST.shadow)
    .hline(lx - 3, 157, 7, HA.base)
    .rect(lx - 1, 158, 3, 1, ST.deep)
    .set(lx, 159, HA.base);

  // ── 4. MAIN SLATE ROOF (FRONT SLOPE + WRAP-AROUND RIGHT HIP/CATSLIDE WING) ─────────────────────────────
  const hipBackTop: Point = [CHIMNEY.r - 3, ridgeY + 5];
  const hipFarEave: Point = [hipFoot, hipCornerY - hipRise];
  const hipFrontCorner: Point = [hipCornerX, hipCornerY];
  fill(
    p,
    [[ridgeR, ridgeY], [right, eaveY], hipFrontCorner, hipFarEave, hipBackTop],
    (x, y) => {
      const slantedY = Math.round(y - (x - right) * 0.45);
      return shingle(x + 9, slantedY, ridgeY, 'dark');
    }
  );

  for (let x = right; x <= hipCornerX; x++) {
    const t = (x - right) / (hipCornerX - right);
    const vy = Math.round(eaveY + t * (hipCornerY - eaveY));
    const stepNotch = Math.floor((x - right) / 7) % 2;
    p.rect(x, vy, 1, 3 + stepNotch, WA.deep)
      .set(x, vy - 1, WA.mid)
      .rect(x, vy + 3 + stepNotch, 1, 2, HA.base);
  }
  for (let x = hipCornerX + 1; x <= hipFoot; x++) {
    const t = (x - hipCornerX) / (hipFoot - hipCornerX);
    const ey = Math.round(hipCornerY - t * hipRise);
    p.rect(x, ey, 1, 3, ST.deep).set(x, ey - 1, WA.deep).set(x, ey + 3, HA.base);
  }

  // Front slate slope with stepped shingle courses along the left rake
  for (let y = ridgeY; y <= eaveY; y++) {
    const course = Math.floor((y - ridgeY) / ROW_H);
    const courseT = (course * ROW_H + ROW_H * 0.45) / (eaveY - ridgeY);
    const smoothT = (y - ridgeY) / (eaveY - ridgeY);
    const xLeft = Math.round(ridgeL + (left - ridgeL) * (courseT * 0.68 + smoothT * 0.32));
    const xRight = Math.round(ridgeR + (right - ridgeR) * smoothT);
    for (let x = xLeft; x <= xRight; x++) {
      const dLeft = x - xLeft;
      let c: number;
      if (dLeft === 0) c = HA.base;
      else if (dLeft <= 2) c = (y - ridgeY) % ROW_H === ROW_H - 1 ? ST.deep : WA.shallow;
      else if (dLeft <= 4) c = (y - ridgeY) % ROW_H === ROW_H - 1 ? ST.deep : WA.mid;
      else c = shingle(x, y, ridgeY, 'front');
      p.set(x, y, c);
    }
    if ((y - ridgeY) % ROW_H === ROW_H - 1) {
      p.rect(xLeft, y + 1, 4, 2, HA.base);
    }
  }

  // Chunky overlapping saddle cap tiles stepping down the right hip spine
  for (let y = ridgeY; y <= eaveY + 2; y++) {
    const t = (y - ridgeY) / (eaveY - ridgeY);
    const hx = Math.round(ridgeR + (right - ridgeR) * t);
    const ly = (y - ridgeY) % ROW_H;
    const widen = ly >= ROW_H - 3 ? 1 : 0;
    for (let d = -3 - widen; d <= 3 + widen; d++) {
      let c: number;
      if (ly === ROW_H - 1) c = HA.base;
      else if (d === -3 - widen) c = ST.deep;
      else if (d === -2 - widen) c = ly <= 2 ? WA.shallow : WA.mid;
      else if (d <= 0) c = WA.mid;
      else if (d <= 2) c = WA.deep;
      else c = ST.deep;
      p.set(hx + d, y, c);
    }
  }

  // Broad rounded ridge cap tiles along the top ridge
  for (let x = ridgeL - 1; x <= CHIMNEY.l + 2; x++) {
    const seg = Math.floor((x - ridgeL + 4) / 16);
    const lx2 = x - ridgeL + 4 - seg * 16;
    const joint = lx2 === 0;
    p.set(x, ridgeY - 4, HA.base)
      .set(x, ridgeY - 3, joint ? ST.deep : WA.shallow)
      .set(x, ridgeY - 2, joint ? ST.deep : WA.mid)
      .set(x, ridgeY - 1, joint ? HA.base : PA.base)
      .set(x, ridgeY, ST.deep)
      .set(x, ridgeY + 1, HA.base);
  }

  // Individual chunky rounded eave shingles overhanging the front timber wall
  for (let x = left; x <= right + 2; x++) {
    const col = Math.floor((x + 4) / 14);
    const lx2 = x + 4 - col * 14;
    const drop = Math.floor(hash3(col, 9, 82) * 2);
    const seam = lx2 === 0;
    const corner = lx2 === 1 || lx2 === 13;
    const hTile = 5 + drop - (corner ? 1 : 0);
    for (let k = 0; k < hTile; k++) {
      const c = seam
        ? HA.base
        : k === 0
          ? WA.mid
          : k <= 2
            ? PA.base
            : k === hTile - 1
              ? ST.deep
              : WA.deep;
      p.set(x, eaveY + 1 + k, c);
    }
    p.set(x, eaveY + 1 + hTile, HA.base);
    if (x >= WALL_L && x < WALL_R) {
      const sy = eaveY + 2 + hTile;
      p.rect(x, sy, 1, 4, WD.deep).set(x, sy + 4, PW.deep);
    }
  }

  // ── 5. 3/4 COBBLESTONE CHIMNEY WITH OVERHANGING CORNICE & RECESSED GLOWING FLUE ────────────────────────
  const { l: cl, midR: cm, r: cr, foot: cFoot, capTop, capH } = CHIMNEY;
  for (let y = ridgeY + 4; y <= cFoot + 3; y++) {
    p.rect(cr, y, 4, 1, HA.base);
  }
  for (let y = capTop + capH; y <= cFoot; y++) {
    const taper = y < 44 ? 1 : 0;
    for (let x = cl - taper; x < cr; x++) {
      const onRightFace = x >= cm;
      let c: number;
      if (x === cl - taper) c = y % 7 === 0 ? ST.deep : ST.highlight;
      else if (x === cm) c = ST.deep;
      else if (x === cr - 1) c = HA.base;
      else c = cobble(x, y, 10, 7, !onRightFace, 55);
      p.set(x, y, c);
    }
  }
  p.hline(cl - 1, cFoot + 1, cm - cl + 2, ST.deep)
    .hline(cl - 2, cFoot + 2, cr - cl + 3, HA.base)
    .hline(cm, cFoot, cr - cm + 1, HA.base);

  // Overhanging 3/4 stone chimney cornice
  const capL = cl - 3;
  const capMid = cm + 2;
  const capR = cr + 2;
  for (let y = capTop; y < capTop + capH; y++) {
    const dy = y - capTop;
    for (let x = capL; x < capR; x++) {
      const rightSide = x >= capMid;
      let c: number;
      if (dy === 0) c = rightSide ? ST.mid : ST.highlight;
      else if (dy === 1) c = rightSide ? ST.shadow : PA.highlight;
      else if (dy === capH - 1) c = HA.base;
      else if (dy === capH - 2) c = ST.deep;
      else c = rightSide ? ST.shadow : x === capL ? ST.highlight : ST.mid;
      p.set(x, y, c);
    }
  }
  // 3/4-view stone flue crown: back rim, dark recessed firebox interior, warm centered fire glow, and front stone wall
  p.rect(cl, capTop - 6, cr - cl - 1, 6, ST.mid)
    .hline(cl, capTop - 6, cm - cl + 1, ST.highlight)
    .rect(cm + 1, capTop - 6, cr - cm - 2, 6, ST.shadow)
    .rect(cl + 3, capTop - 5, cm - cl - 2, 3, HA.base)
    .hline(cl, capTop - 2, cm - cl + 1, ST.highlight)
    .hline(cl, capTop - 1, cm - cl + 1, PA.highlight);
  if (lit) {
    // Warm hearth glow nested inside the recessed flue opening (with back rim above and front stone lip below)
    p.rect(cl + 5, capTop - 5, 13, 3, LI.outer)
      .rect(cl + 7, capTop - 5, 9, 3, LI.inner)
      .rect(cl + 9, capTop - 4, 5, 2, LI.core)
      .hline(cl + 6, capTop - 6, 11, SW.mustard);
  }

  // ── 6. ARCHED DORMER WINDOW ON THE FRONT ROOF SLOPE (cx = 82) ──────────────────────────────────────────
  const d = DORMER;
  const dw = COTTAGE_WINDOWS[2]!;
  // Compact dormer cheeks sized snugly to the arched window casing (no wide boxy plank ears!)
  const cheekL = dw.x - 4;
  const cheekR = dw.x + dw.w + 3;
  fill(
    p,
    [[cheekR, d.base - 2], [cheekR + 5, d.base + 3], [cheekR + 5, d.bottom - 1], [cheekR, d.bottom]],
    () => HA.base
  );
  for (let y = d.base - 2; y <= d.bottom - 2; y++) {
    for (let x = cheekL; x <= cheekR; x++) {
      p.set(x, y, x === cheekL ? PW.highlight : x === cheekR ? WD.deep : PW.mid);
    }
  }
  slateGable(p, d, (x, y) => siding(x, y + 3, d.base - 6));
  // Grounding cast shadow directly beneath the dormer roof wings onto the main roof slates
  p.rect(d.cx - d.half - d.band + 1, d.base + 2, d.band + 3, 2, HA.base)
    .rect(d.cx + d.half - 2, d.base + 2, d.band + 3, 2, HA.base);
  windowAt(p, dw.x, dw.y, dw.w, dw.h, lit, 3, true);
  p.rect(cheekL - 1, d.bottom - 1, cheekR - cheekL + 3, 2, PW.mid)
    .hline(cheekL - 1, d.bottom - 1, cheekR - cheekL + 3, lit ? SW.mustard : PW.highlight)
    .hline(cheekL - 1, d.bottom + 1, cheekR - cheekL + 3, HA.base);

  // ── 7. ROOF MOSS PATCHES ───────────────────────────────────────────────────────────────────────────────
  const mossClumps: readonly (readonly [number, number, number, number])[] = [
    [52, 40, 7, 3],
    [35, 92, 8, 4],
    [22, 108, 6, 3],
    [115, 70, 6, 3],
    [138, 75, 8, 3],
    [106, 95, 9, 4],
    [122, 112, 7, 3],
    [56, 114, 6, 3],
  ];
  mossClumps.forEach(([mx, my, sx, sy], idx) => moss(p, mx, my, sx, sy, idx + 1));

  // ── 8. GABLED PORCH, MONOLITHIC 2-TIER STONE PEDESTALS, STEPS & RED PLANK DOOR ─────────────────────────
  const pc = PORCH;
  const door = { w: 28, top: 146, sill: 188 };
  const dx = cx - door.w / 2; // 82

  // Deep shadow recess behind the porch posts
  p.rect(68, pc.base - 4, 56, door.sill - pc.base + 5, WD.deep);

  // Rustic red vertical-plank door in a dark recessed timber frame
  for (let y = door.top - 3; y < door.sill; y++) {
    for (let x = dx - 3; x < dx + door.w + 3; x++) {
      const i = x - dx;
      if (i < 0 || i >= door.w || y < door.top) {
        p.set(x, y, i === -3 || y === door.top - 3 ? PW.shadow : WD.deep);
        continue;
      }
      const groove = i === 0 || i === 9 || i === 18 || i === door.w - 1;
      const underPorchShadow = y < door.top + 5;
      const g = dab(x, y * 2, 90);
      let c: number;
      if (groove || y === door.top) c = BR.deep;
      else if (underPorchShadow) c = y < door.top + 2 ? BR.deep : BR.shadow;
      else if (i % 9 === 1) c = i < 19 && g > 0.25 ? BR.highlight : SW.rust;
      else if (i % 9 === 8 || i >= 23) c = g < 0.45 ? BR.shadow : BR.mid;
      else c = g > 0.78 ? SW.rust : g < 0.16 ? BR.shadow : BR.mid;
      p.set(x, y, c);
    }
  }
  p.hline(dx - 2, door.sill - 1, door.w + 4, PW.shadow);

  // Three wrought-iron strap hinges on the left side of the door
  for (const hy of [door.top + 8, door.top + 20, door.top + 32]) {
    p.rect(dx + 1, hy, 13, 2, HA.base)
      .hline(dx + 1, hy + 2, 13, BR.deep)
      .set(dx + 14, hy, HA.base)
      .set(dx + 13, hy + 1, HA.base)
      .set(dx + 3, hy, ST.mid)
      .set(dx + 8, hy, ST.mid)
      .set(dx + 12, hy, ST.mid);
  }

  // Round golden/brass ring knocker on the right plank + drop shadow
  const kx = dx + 21;
  const ky = door.top + 22;
  const ringOffsets: readonly Point[] = [
    [-1, -3], [0, -3], [1, -3],
    [-2, -2], [2, -2],
    [-3, -1], [3, -1],
    [-3, 0], [3, 0],
    [-2, 1], [2, 1],
    [-1, 2], [0, 2], [1, 2],
  ];
  for (const [ox, oy] of ringOffsets) p.set(kx + ox + 1, ky + oy + 1, BR.deep);
  for (const [ox, oy] of ringOffsets) {
    p.set(kx + ox, ky + oy, ox + oy <= 0 ? (lit ? LI.inner : SW.mustard) : SW.mustard);
  }
  p.rect(kx - 1, ky - 4, 3, 2, ST.shadow).set(kx, ky - 4, SW.mustard);

  // Porch timber columns & curved arch brackets rising cleanly into the gable (no heavy horizontal T-beam!)
  timber(p, 67, pc.base - 3, fnd - 6, 8);
  timber(p, 117, pc.base - 3, fnd - 6, 8);
  for (let i = 0; i < 10; i++) {
    const rise = Math.round((i * i) / 9);
    p.rect(75 + i, pc.base + 5 - rise, 2, 3, PW.shadow).set(75 + i, pc.base + 5 - rise, PW.mid);
    p.rect(115 - i, pc.base + 5 - rise, 2, 3, WD.shadow);
  }
  slateGable(p, pc, (_x, y) => (y % 6 === 0 ? WD.deep : PW.shadow));

  // Broad 3/4 stone steps flanked by smooth monolithic 2-tier stone pedestals
  step(p, 77, 190, 38, 8);
  step(p, 76, 198, 40, 9);
  dressedPlinth(p, 63, fnd - 6, 14, 6 + FOOT_H, true);
  dressedPlinth(p, 115, fnd - 6, 14, 6 + FOOT_H, true);

  // Hue-shifted selective outline around the completed architecture
  selOut(p, true);

  // ── 9. GROUND DETAILS AT THE BASE ──────────────────────────────────────────────────────────────────────
  // Small flowering shrub nestled below the left window
  const sx = 43;
  const sy = bottom - 1;
  for (let j = -8; j <= 0; j++) {
    for (let i = -9; i <= 9; i++) {
      if ((i / 9.2) ** 2 + ((j + 3) / 5.8) ** 2 > 1 + (dab(sx + i, sy + j, 91) - 0.5) * 0.35) continue;
      const light = -j * 0.9 - i * 0.4 + (dab(sx + i, sy + j, 92) - 0.5) * 2.4;
      const c = light > 3.2 ? FO.highlight : light > 1.2 ? GR.highlight : light > -0.6 ? FO.mid : FO.shadow;
      if (sy + j <= bottom) p.set(sx + i, sy + j, c);
    }
  }
  for (const [fx, fy] of [[sx - 4, sy - 6], [sx + 1, sy - 7], [sx + 5, sy - 4], [sx - 2, sy - 3]] as const) {
    p.set(fx, fy, LI.core).set(fx + 1, fy, SW.cream);
  }

  // Little tilted rustic wooden trough / planter basket at the foot of the right stone wall
  const bx = 139;
  const by = bottom - 1;
  for (let j = -8; j <= 0; j++) {
    const tilt = Math.round((j + 4) * 0.25);
    const hw = j <= -6 ? 7 : 6 - Math.floor((j + 5) * 0.35);
    for (let i = -hw; i <= hw; i++) {
      const ix = bx + i - tilt;
      let c: number;
      if (j === -8 || Math.abs(i) === hw || j === 0) c = WD.deep;
      else if (j === -7) c = DI.highlight;
      else if (j === -6) c = Math.abs(i) >= hw - 1 ? PW.highlight : DI.shadow;
      else if (j === -5) c = PW.highlight;
      else c = i < -1 ? PW.mid : i < 3 ? WD.mid : WD.shadow;
      p.set(ix, by + j, c);
    }
  }
  p.set(bx - 2, by - 7, GR.highlight).set(bx + 1, by - 7, FO.mid).set(bx - 6, by - 1, GR.highlight).set(bx + 6, by - 1, FO.mid);

  // Soft meadow grass blades tucking the front wall foundation into the meadow
  for (let x = WALL_L - 3; x <= WALL_R + 2; x++) {
    if (x >= 60 && x <= 132) continue;
    if (hash3(x >> 1, 4, 96) < 0.44) continue;
    const gh = 1 + Math.floor(hash3(x, 5, 97) * 4);
    for (let k = 0; k < gh; k++) {
      p.set(x, bottom - 1 - k, k === gh - 1 ? GR.highlight : x & 1 ? GR.mid : FO.shadow);
    }
  }

  return p;
}
