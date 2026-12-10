// Wooden fence pieces to build with, in the same 3/4 view as the rest of the forest. Each is a tile wide: a post with a
// flat cap, and rails that run to the tile's edge so the next piece's post meets them. East-west runs use `rail_h`;
// north-south runs use `rail_v`, whose rails climb the screen toward the next post. End a run with `post`. `gate_open`
// is a gap between two taller posts with the gate swung back against one. Lit from the top left. Pure: no Pixi.

import { PAL } from './palette';
import { Pix, hash3 } from './pix';

const { wood: WD, pubWood: PW, grass: GR } = PAL;

export const FENCE_W = 32;
export const FENCE_H = 40;
/** A north-south piece also holds the rails that reach up to the post a tile away. */
export const FENCE_V_H = 72;

export type FenceKind = 'post' | 'rail_h' | 'rail_v' | 'gate_open';

export const FENCE_NAMES: Readonly<Record<FenceKind, string>> = {
  post: 'Wooden Fence Post',
  rail_h: 'Wooden Fence (East-West)',
  rail_v: 'Wooden Fence (North-South)',
  gate_open: 'Wooden Fence Gate (Open)',
};

export const fenceSize = (kind: FenceKind) => ({ w: FENCE_W, h: kind === 'rail_v' ? FENCE_V_H : FENCE_H });

/** Where a piece's collision lies, in its own picture: the strip along the ground it stands on. */
export function fenceCollision(kind: FenceKind) {
  const { h } = fenceSize(kind);
  switch (kind) {
    case 'post': return { x: 11, y: h - 8, w: 10, h: 7 };
    case 'rail_h': return { x: 0, y: h - 8, w: FENCE_W, h: 7 };
    case 'rail_v': return { x: 12, y: h - 32, w: 8, h: 31 };
    // two posts with a gap between: the walkway is a slit that runs out through the bottom edge
    case 'gate_open':
      return { x: 1, y: h - 8, w: 30, h: 7, points: [[1, h - 8], [9, h - 8], [9, h - 1], [23, h - 1], [23, h - 8], [31, h - 8], [31, h - 1], [1, h - 1]] as [number, number][] };
  }
}

/** A square post with a capped top, lit on its left face, 8 wide with its foot in the grass. */
function post(p: Pix, x: number, top: number, foot: number, seed: number, tufts: Tuft[]) {
  const w = 8;
  for (let y = top + 4; y < foot; y++) {
    for (let i = 0; i < w; i++) {
      const grain = hash3(x + i, y >> 1, seed);
      const c = i === 0 ? WD.highlight : i >= w - 2 ? WD.shadow : i === 1 && grain < 0.5 ? WD.highlight : grain < 0.1 ? WD.shadow : WD.mid;
      p.set(x + i, y, c);
    }
  }
  // a knot, and the post sunk into the ground
  p.rect(x + 3, top + 12 + (seed % 5), 2, 2, WD.shadow);
  for (let i = 0; i < w; i++) p.set(x + i, foot - 1, WD.shadow).set(x + i, foot - 2, i < 2 ? WD.mid : WD.shadow);
  // the cap overhangs by a pixel, with its top face catching the light
  p.rect(x - 1, top, w + 2, 4, WD.mid).hline(x - 1, top, w + 2, WD.highlight).hline(x, top + 1, w, WD.highlight)
    .hline(x - 1, top + 3, w + 2, WD.shadow).vline(x + w, top + 1, 3, WD.shadow);
  tufts.push([x, foot, seed]);
}

type Tuft = readonly [x: number, foot: number, seed: number];

/** Grass at the foot of a post, painted over the outline so it is not ringed in dark. */
function tuft(p: Pix, [x, foot, seed]: Tuft) {
  for (const gx of [x - 2, x - 1, x + 8, x + 9]) {
    if (hash3(gx, foot, seed + 1) < 0.75) p.set(gx, foot, GR.mid).set(gx, foot - 1, GR.shadow);
  }
  p.set(x - 2, foot - 2, GR.highlight).set(x + 9, foot - 2, GR.mid);
}

/** A level rail, `h` tall: a lit top edge, grain, and a shaded lower edge. */
function rail(p: Pix, x0: number, x1: number, y: number, seed: number, h = 6) {
  for (let x = x0; x <= x1; x++) {
    for (let j = 0; j < h; j++) {
      const grain = hash3(x >> 2, j + seed, seed);
      p.set(x, y + j, j === 0 ? WD.highlight : j >= h - 2 ? WD.shadow : grain < 0.12 ? WD.shadow : WD.mid);
    }
  }
}

/** A rail climbing the screen: the top of a plank seen from the front, 5 wide, lit on its left. */
function railUp(p: Pix, x: number, y0: number, y1: number, seed: number, shade: number) {
  const tones = shade ? [WD.shadow, WD.shadow, WD.shadow, PW.deep, PW.deep] : [WD.highlight, WD.mid, WD.mid, WD.shadow, WD.shadow];
  for (let y = y0; y <= y1; y++) {
    for (let i = 0; i < 5; i++) p.set(x + i, y, !shade && hash3(i, y >> 2, seed) < 0.1 ? WD.shadow : tones[i]!);
  }
}

export function fence(kind: FenceKind): Pix {
  const { w, h } = fenceSize(kind);
  const p = new Pix(w, h), tufts: Tuft[] = [];
  switch (kind) {
    case 'post':
      post(p, 12, 6, h - 2, 1, tufts);
      break;
    case 'rail_h':
      rail(p, 9, FENCE_W - 1, 13, 3);
      rail(p, 9, FENCE_W - 1, 25, 7);
      post(p, 1, 6, h - 2, 2, tufts);
      // nails where the rails meet the post
      p.set(4, 15, WD.deep).set(4, 27, WD.deep);
      break;
    case 'rail_v':
      // the lower rail is further back and darker; the upper rail runs from the cap of the post here to the cap of the next
      railUp(p, 16, 20, 60, 5, 1);
      railUp(p, 13, 8, 46, 4, 0);
      post(p, 12, 38, h - 2, 3, tufts);
      break;
    case 'gate_open':
      post(p, 1, 3, h - 2, 4, tufts);
      post(p, 23, 3, h - 2, 5, tufts);
      // the gate swung back against the left post: a narrow leaf of lighter boards, seen edge on
      for (let y = 10; y < 33; y++) {
        const band = (y >= 13 && y <= 15) || (y >= 27 && y <= 29);
        p.set(9, y, PW.highlight).set(10, y, band ? WD.mid : PW.mid).set(11, y, band ? WD.shadow : PW.mid).set(12, y, PW.shadow);
      }
      p.set(9, 14, WD.deep).set(9, 28, WD.deep);
      break;
  }
  p.outline(WD.deep);
  tufts.forEach((t) => tuft(p, t));
  return p;
}
