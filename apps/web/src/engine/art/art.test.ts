import { describe, it, expect } from 'vitest';
import type { Pix } from './pix';
import { hash3, mix, rampOf } from './pix';
import * as tiles from './tiles';
import * as props from './props';
import * as icons from './icons';
import { SIDE } from './tiles';

const opaque = (p: Pix) => {
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i] !== 255) return false;
  return true;
};
const count = (p: Pix) => {
  let n = 0;
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 0) n++;
  return n;
};
const same = (a: Pix, b: Pix) => a.w === b.w && a.h === b.h && a.data.every((v, i) => v === b.data[i]);
const distinct = (ps: Pix[]) => new Set(ps.map((p) => Array.from(p.data).join(','))).size;

describe('pixel kit', () => {
  it('hashes are stable and spread across [0, 1)', () => {
    expect(hash3(3, 4, 5)).toBe(hash3(3, 4, 5));
    let lo = 1, hi = 0;
    for (let i = 0; i < 500; i++) {
      const h = hash3(i, i * 7, 3);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    expect(lo).toBeLessThan(0.05);
    expect(hi).toBeGreaterThan(0.95);
  });

  it('mixes colours and builds a light-to-dark ramp', () => {
    expect(mix(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(mix(0x000000, 0xffffff, 1)).toBe(0xffffff);
    const lum = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    const r = rampOf(0x4a90e2);
    expect(lum(r[0])).toBeGreaterThan(lum(r[1]));
    expect(lum(r[3])).toBeLessThan(lum(r[2]));
  });
});

describe('ground tiles', () => {
  it('are 16 x 16 and fully opaque', () => {
    const all: Pix[] = [
      ...[0, 1, 2, 3].map(tiles.grass),
      ...[0, 1].map(tiles.grassFlowers),
      ...[0, 1, 2, 3].map(tiles.dirt),
      ...[0, 1].map(tiles.woodenFloor),
      ...[0, 1].map(tiles.wall),
      tiles.door(),
      tiles.pier(0),
      tiles.pier(SIDE.N | SIDE.S),
      tiles.rug(0),
      tiles.rug(SIDE.N | SIDE.W),
    ];
    for (const p of all) {
      expect([p.w, p.h]).toEqual([16, 16]);
      expect(opaque(p)).toBe(true);
    }
  });

  it('variants of a tile differ, so a field is not a stamp', () => {
    expect(distinct([0, 1, 2, 3].map(tiles.grass))).toBe(4);
    expect(distinct([0, 1, 2, 3].map(tiles.dirt))).toBe(4);
    expect(same(tiles.grass(0), tiles.grass(0))).toBe(true);
  });

  it('a pier draws a beam only on the sides that face water', () => {
    expect(same(tiles.pier(0), tiles.pier(SIDE.N))).toBe(false);
    expect(same(tiles.pier(SIDE.N), tiles.pier(SIDE.S))).toBe(false);
    // the planks themselves are the same
    expect(tiles.pier(SIDE.N).get(8, 8)).toBe(tiles.pier(0).get(8, 8));
  });

  it('a rug has one border: edge sides get it, inside sides do not, and only the middle has the diamond', () => {
    expect(same(tiles.rug(SIDE.N | SIDE.W), tiles.rug(SIDE.S | SIDE.E))).toBe(false);
    expect(tiles.rug(SIDE.N).get(5, 0)).toBe(tiles.rug(SIDE.N).get(9, 0));
    expect(tiles.rug(0).get(8, 8)).not.toBe(tiles.rug(SIDE.N).get(8, 8));
    // fringe hangs from the top and bottom edges only
    expect(tiles.rug(SIDE.W).get(1, 0)).not.toBe(tiles.rug(SIDE.N).get(1, 0));
  });
});

describe('neighbour overlays', () => {
  it('are empty with no mask and only touch the masked sides', () => {
    for (const make of [(m: number) => tiles.dirtFringe(m), (m: number) => tiles.shore(m, 0)]) {
      expect(count(make(0))).toBe(0);
      const south = make(SIDE.S);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) expect(south.alphaAt(x, y)).toBe(0);
      expect(count(south)).toBeGreaterThan(16);
      expect(count(make(SIDE.S | SIDE.N))).toBeGreaterThan(count(south));
    }
  });

  it('shore foam laps: the line moves with the frame', () => {
    const frames = Array.from({ length: tiles.WATER_FRAMES }, (_, f) => tiles.shore(SIDE.W, f));
    expect(distinct(frames)).toBeGreaterThan(3);
  });
});

describe('water', () => {
  it('the swell is periodic over a tile, so it runs unbroken across neighbouring tiles', () => {
    for (let f = 0; f < tiles.WATER_FRAMES; f++) {
      for (let y = 0; y < 16; y += 3) {
        for (let x = 0; x < 16; x += 3) {
          const a = tiles.waterBand(x, y, f), b = tiles.waterBand(x + 16, y + 32, f);
          expect(b.ripple).toBeCloseTo(a.ripple, 9);
          expect(b.breakup).toBeCloseTo(a.breakup, 9);
        }
      }
    }
  });

  it('the loop closes: frame 8 is frame 0', () => {
    for (let y = 0; y < 16; y += 3) {
      const a = tiles.waterBand(5, y, 0), b = tiles.waterBand(5, y, tiles.WATER_FRAMES);
      expect(b.ripple).toBeCloseTo(a.ripple, 9);
    }
  });

  it('moves from frame to frame and is fully opaque', () => {
    const frames = Array.from({ length: tiles.WATER_FRAMES }, (_, f) => tiles.water(0, f));
    expect(distinct(frames)).toBe(tiles.WATER_FRAMES);
    for (const f of frames) expect(opaque(f)).toBe(true);
  });

  it('variants differ only by a few glints, so the swell still joins up', () => {
    const a = tiles.water(0, 3), b = tiles.water(1, 3);
    let diff = 0;
    for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) diff++;
    expect(diff).toBeGreaterThan(0);
    expect(diff).toBeLessThanOrEqual(8);
  });
});

describe('props', () => {
  it('seats and the bench are 16 x 16 with a shadow under them', () => {
    for (const p of [props.logSeat(), props.stool(), props.bench()]) {
      expect([p.w, p.h]).toEqual([16, 16]);
      expect(count(p)).toBeGreaterThan(80);
      let shadow = false;
      for (let x = 0; x < 16; x++) if (p.alphaAt(x, 14) > 0 && p.alphaAt(x, 14) < 255) shadow = true;
      expect(shadow || p.alphaAt(8, 14) > 0).toBe(true);
    }
  });

  it('the campfire is taller than its tile, has a base in the last 16 rows, and flickers', () => {
    const frames = Array.from({ length: props.CAMPFIRE_FRAMES }, (_, f) => props.campfire(f));
    expect([frames[0].w, frames[0].h]).toEqual([16, 30]);
    expect(distinct(frames)).toBe(props.CAMPFIRE_FRAMES);
    for (const f of frames) {
      // flames reach above the tile; the stone ring and logs sit inside it
      let flame = false;
      for (let y = 0; y < 14; y++) for (let x = 0; x < 16; x++) if (f.alphaAt(x, y) > 0) flame = true;
      expect(flame).toBe(true);
      let base = 0;
      for (let y = 14; y < 30; y++) for (let x = 0; x < 16; x++) if (f.alphaAt(x, y) > 0) base++;
      expect(base).toBeGreaterThan(60);
    }
    // the base itself holds still
    expect(frames[0].get(2, 25)).toBe(frames[3].get(2, 25));
  });

  it('flowers and tufts sway: the foot stays put while the heads and tips move', () => {
    const f = Array.from({ length: props.SWAY_FRAMES_SMALL }, (_, i) => props.flower(0, i));
    expect(distinct(f)).toBeGreaterThan(2);
    for (const frame of f) expect(frame.get(4, 15)).toBe(f[0].get(4, 15));
    const t = Array.from({ length: props.SWAY_FRAMES_SMALL }, (_, i) => props.tuft(0, i));
    expect(distinct(t)).toBeGreaterThan(2);
  });

  it('flower kinds are different colours', () => {
    expect(distinct(Array.from({ length: props.FLOWER_KINDS }, (_, k) => props.flower(k, 0)))).toBe(props.FLOWER_KINDS);
  });
});

describe('icons', () => {
  const emotes = Object.entries(icons.EMOTE_ICONS).map(([id, make]) => [id, make()] as const);

  it('every emote and status icon is 16 x 16 with sensible frames', () => {
    for (const [id, set] of [...emotes, ...Object.entries(icons.STATUS_ICONS).map(([id, make]) => [`status:${id}`, make()] as const)]) {
      expect(set.frames.length, id).toBeGreaterThan(1);
      for (const f of set.frames) {
        expect([f.w, f.h], id).toEqual([16, 16]);
        expect(count(f), id).toBeGreaterThan(30);
      }
      for (const i of set.seq) expect(set.frames[i], id).toBeDefined();
      expect(set.frameMs, id).toBeGreaterThan(50);
      expect(distinct(set.frames), id).toBeGreaterThan(1);
    }
  });

  it('every emote looks different from the others', () => {
    expect(distinct(emotes.map(([, s]) => s.frames[0]))).toBe(emotes.length);
  });

  it('icon frames step on wall-clock time, offset by phase, and wrap', () => {
    const set = icons.waveIcon();
    expect(icons.iconFrameAt(set, 0)).toBe(set.seq[0]);
    expect(icons.iconFrameAt(set, set.frameMs)).toBe(set.seq[1]);
    expect(icons.iconFrameAt(set, set.frameMs * set.seq.length)).toBe(set.seq[0]);
    expect(icons.iconFrameAt(set, 0, 1)).toBe(set.seq[1]);
    expect(icons.iconFrameAt(set, 0, -1)).toBe(set.seq[set.seq.length - 1]);
  });

  it('the book mostly rests and turns a page now and then', () => {
    const book = icons.bookIcon();
    const rest = book.seq.filter((i) => i === 0).length;
    expect(rest).toBeGreaterThan(book.seq.length / 2);
    expect(book.seq.some((i) => i !== 0)).toBe(true);
  });

  it('hats: none is empty, the others are drawn and differ', () => {
    expect(count(icons.HAT_OVERLAYS.none())).toBe(0);
    const hats = [icons.hatBeanie(), icons.hatCap(), icons.hatFlower()];
    for (const h of hats) {
      expect([h.w, h.h]).toEqual([16, 16]);
      expect(count(h)).toBeGreaterThan(10);
    }
    expect(distinct(hats)).toBe(3);
  });
});
