// The cottage seen from the front: log walls on a stone footing, a mossy blue shingle roof with a gable over the door,
// a stone chimney, lit windows with flower boxes and a lantern. Pure: no Pixi.

import { PAL } from './palette';
import { Pix, hash3 } from './pix';

/** Six tiles of wall plus the eaves either side. */
export const COTTAGE_W = 224;
export const COTTAGE_H = 208;
/** How far the eaves reach past the footprint, each side. */
export const COTTAGE_EAVE = 16;
/** The doorway, in cottage pixels: it covers the third tile of the footprint. */
export const COTTAGE_DOOR = { x: COTTAGE_EAVE + 64, y: COTTAGE_H - 52, w: 32, h: 46 };

const { wood: WD, pubWood: PW, stone: ST, water: WA, grass: GR, foliage: FO, light: LI, swatch: SW } = PAL;

const WALL_L = COTTAGE_EAVE + 2;
const WALL_R = COTTAGE_W - COTTAGE_EAVE - 2;
const WALL_TOP = 120;
const FOOT_TOP = COTTAGE_H - 12;
const RIDGE = 30;
const EAVE_Y = 130;

/** Rows of rounded shingles, with moss gathering low down and on the left. */
function shingle(p: Pix, x: number, y: number, lit: boolean) {
  const row = Math.floor(y / 7);
  const sx = x + (row & 1) * 5;
  const col = Math.floor(sx / 10);
  const lx = sx % 10, ly = y % 7;
  const worn = hash3(col, row, 3);
  let c: number = worn < 0.2 ? WA.deep : worn > 0.8 ? WA.shallow : WA.mid;
  if (!lit) c = worn > 0.8 ? WA.mid : WA.deep;
  if (ly === 0 && lx > 1 && lx < 8) c = lit ? WA.shallow : WA.mid;
  if (ly >= 5 && (lx < 2 || lx > 7)) c = ST.deep;
  if (ly === 6 || (lx === 0 && ly > 1)) c = ST.deep;
  const moss = hash3(x >> 3, y >> 3, 9) * 0.7 + hash3(x >> 1, y >> 1, 11) * 0.3;
  if (moss < 0.14 + Math.max(0, (y - 95) / 220) + Math.max(0, (60 - x) / 400)) {
    c = hash3(x >> 1, y >> 1, 13) < 0.35 ? GR.highlight : hash3(x, y, 14) < 0.6 ? GR.mid : GR.shadow;
  }
  p.set(x, y, c);
}

/** Round logs laid across, 8 px each. */
function logs(p: Pix, x0: number, x1: number, y0: number, y1: number) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ly = (y - y0) % 8;
      let c: number = ly < 2 ? PW.highlight : ly < 5 ? PW.mid : ly < 7 ? PW.shadow : WD.deep;
      if (ly > 1 && ly < 6 && hash3(x >> 3, y >> 1, 21) < 0.18) c = PW.shadow;
      p.set(x, y, c);
    }
  }
}

/** A lit four-pane window in a timber frame, shutters either side and flowers in the box. */
function window4(p: Pix, x: number, y: number, seed: number) {
  p.rect(x - 8, y - 1, 7, 28, WD.deep);
  p.rect(x + 25, y - 1, 7, 28, WD.deep);
  for (const sx of [x - 7, x + 26]) {
    p.rect(sx, y, 5, 26, GR.shadow);
    for (let j = 3; j < 25; j += 4) p.hline(sx, y + j, 5, GR.deep);
  }
  p.rect(x - 1, y - 2, 26, 30, WD.deep);
  p.rect(x, y - 1, 24, 28, PW.highlight);
  p.rect(x + 2, y + 1, 20, 24, LI.inner);
  p.rect(x + 3, y + 2, 8, 6, LI.core);
  p.rect(x + 13, y + 14, 8, 10, LI.outer);
  p.rect(x + 11, y + 1, 2, 24, PW.shadow);
  p.rect(x + 2, y + 12, 20, 2, PW.shadow);
  p.rect(x - 3, y + 28, 30, 6, WD.deep);
  p.rect(x - 2, y + 29, 28, 4, PW.mid);
  for (let i = 0; i < 26; i += 2) {
    const h = hash3(i, seed, 31);
    p.rect(x - 1 + i, y + 26 - (h < 0.5 ? 1 : 0), 2, 3, h < 0.5 ? FO.highlight : FO.mid);
    if (h > 0.62) p.rect(x - 1 + i, y + 24, 2, 2, h > 0.82 ? SW.cream : SW.rust);
  }
}

function stoneAt(x: number, y: number, h: number): number {
  const row = Math.floor(y / h), sx = x + (row & 1) * 6, col = Math.floor(sx / 12);
  if (sx % 12 === 0 || y % h === 0) return ST.deep;
  const t = hash3(col, row, 41);
  if (y % h === 1) return t > 0.5 ? ST.highlight : ST.mid;
  return t < 0.35 ? ST.shadow : ST.mid;
}

export function cottage(): Pix {
  const p = new Pix(COTTAGE_W, COTTAGE_H);

  // chimney, behind the roof
  for (let y = 6; y < 70; y++) for (let x = 164; x < 190; x++) p.set(x, y, stoneAt(x, y, 7));
  p.rect(161, 4, 32, 7, ST.shadow);
  p.hline(161, 4, 32, ST.highlight);
  p.rect(167, 2, 20, 2, ST.deep);

  // walls, corner posts and footing
  logs(p, WALL_L, WALL_R, WALL_TOP, FOOT_TOP);
  for (const x of [WALL_L - 2, WALL_R - 6]) {
    for (let y = WALL_TOP; y < FOOT_TOP; y++) {
      const ly = (y - WALL_TOP) % 8;
      p.hline(x, y, 8, ly === 7 ? WD.deep : ly < 3 ? PW.highlight : PW.shadow);
      p.set(x, y, WD.deep);
      p.set(x + 7, y, WD.deep);
    }
  }
  for (let y = FOOT_TOP; y < COTTAGE_H - 1; y++) for (let x = WALL_L - 2; x < WALL_R + 2; x++) p.set(x, y, stoneAt(x, y - FOOT_TOP, 6));
  // shade under the eaves
  p.rect(WALL_L, EAVE_Y, WALL_R - WALL_L, 5, WD.deep);

  // main roof: the front slope, narrowing a little towards the ridge
  for (let y = RIDGE; y < EAVE_Y; y++) {
    const inset = Math.round((1 - (y - RIDGE) / (EAVE_Y - RIDGE)) * 14);
    for (let x = 2 + inset; x < COTTAGE_W - 2 - inset; x++) shingle(p, x, y, true);
    p.rect(2 + inset, y, 3, 1, PW.shadow);
    p.rect(COTTAGE_W - 5 - inset, y, 3, 1, WD.shadow);
  }
  // ridge beam and eave board
  p.rect(14, RIDGE - 4, COTTAGE_W - 28, 6, PW.shadow);
  p.hline(14, RIDGE - 4, COTTAGE_W - 28, PW.highlight);
  p.rect(2, EAVE_Y, COTTAGE_W - 4, 4, PW.mid);
  p.hline(2, EAVE_Y + 3, COTTAGE_W - 4, WD.deep);

  // the gable over the door
  const cx = COTTAGE_DOOR.x + COTTAGE_DOOR.w / 2;
  const apex = 70, base = 142, half = 52;
  for (let y = apex; y < base; y++) {
    const w = Math.round(((y - apex) / (base - apex)) * half);
    for (let x = cx - w; x <= cx + w; x++) {
      const board = (x - cx + 64) % 7;
      p.set(x, y, board === 0 ? WD.shadow : board === 1 ? PW.highlight : PW.mid);
    }
    // its two roof slopes, lit on the left
    for (let d = 0; d < 12; d++) {
      shingle(p, cx - w - d, y, true);
      shingle(p, cx + w + d, y, false);
    }
    p.rect(cx - w, y, 3, 1, PW.shadow);
    p.rect(cx + w - 2, y, 3, 1, WD.shadow);
    // timber edging, so the gable's roof reads apart from the one behind it
    p.rect(cx - w - 15, y, 3, 1, PW.highlight);
    p.rect(cx + w + 13, y, 3, 1, PW.shadow);
    p.set(cx - w - 16, y, ST.deep);
    p.rect(cx + w + 16, y, 3, 1, ST.deep);
  }
  for (let d = 0; d < 12; d++) p.rect(cx - d, apex - 8 + d, d * 2 + 1, 1, d < 3 ? PW.highlight : PW.shadow);
  // round attic window
  for (let y = -10; y <= 10; y++) {
    for (let x = -10; x <= 10; x++) {
      const d = x * x + y * y;
      if (d > 100) continue;
      p.set(cx + x, 112 + y, d > 64 ? WD.deep : d > 42 ? PW.highlight : x === 0 || y === 0 ? PW.shadow : y < 0 ? LI.core : LI.inner);
    }
  }

  // door: arched planks, iron straps and a handle
  const { x: dx, y: dy, w: dw, h: dh } = COTTAGE_DOOR;
  for (let y = 0; y < dh; y++) {
    const arch = y < 10 ? Math.round(10 - Math.sqrt(100 - (10 - y) ** 2)) : 0;
    for (let x = arch; x < dw - arch; x++) {
      const edge = x < arch + 3 || x >= dw - arch - 3 || y < 3;
      const plank = x % 7;
      p.set(dx + x, dy + y, edge ? WD.deep : plank === 0 ? WD.shadow : plank === 1 ? PW.highlight : PW.mid);
    }
  }
  for (const y of [14, 34]) p.rect(dx + 3, dy + y, dw - 10, 3, ST.deep);
  p.rect(dx + dw - 9, dy + 24, 4, 4, SW.mustard);
  p.set(dx + dw - 9, dy + 24, LI.core);
  p.rect(dx - 4, dy + dh, dw + 8, 5, ST.highlight);
  p.rect(dx - 4, dy + dh + 3, dw + 8, 2, ST.shadow);

  window4(p, 40, 152, 1);
  window4(p, 134, 152, 2);
  window4(p, 174, 152, 3);

  // lantern by the door
  p.rect(dx + dw + 5, 154, 6, 2, ST.deep);
  p.rect(dx + dw + 4, 156, 8, 11, ST.deep);
  p.rect(dx + dw + 6, 158, 4, 7, LI.inner);
  p.rect(dx + dw + 6, 158, 2, 3, LI.core);

  // ivy climbing the left corner
  for (let y = 134; y < COTTAGE_H - 3; y += 2) {
    const reach = 4 + Math.floor(hash3(y, 5, 51) * 10 * ((y - 124) / 80));
    for (let x = WALL_L - 4; x < WALL_L - 2 + reach; x += 2) {
      const h = hash3(x, y, 53);
      if (h < 0.7) p.rect(x, y, 3, 2, h < 0.2 ? FO.highlight : h < 0.45 ? FO.mid : FO.shadow);
    }
  }

  p.outline(WD.deep);
  return p;
}
