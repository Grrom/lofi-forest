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
  it('are 32 x 32 and fully opaque', () => {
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
      expect([p.w, p.h]).toEqual([32, 32]);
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
    expect(tiles.pier(SIDE.N).get(16, 16)).toBe(tiles.pier(0).get(16, 16));
  });

  it('a rug has one border: edge sides get it, inside sides do not, and only the middle has the diamond', () => {
    expect(same(tiles.rug(SIDE.N | SIDE.W), tiles.rug(SIDE.S | SIDE.E))).toBe(false);
    expect(tiles.rug(SIDE.N).get(5, 0)).toBe(tiles.rug(SIDE.N).get(9, 0));
    expect(tiles.rug(0).get(16, 16)).not.toBe(tiles.rug(SIDE.N).get(16, 16));
    // fringe hangs from the top and bottom edges only
    expect(tiles.rug(SIDE.W).get(1, 0)).not.toBe(tiles.rug(SIDE.N).get(1, 0));
  });
});

describe('neighbour overlays', () => {
  it('are empty with no mask and only touch the masked sides', () => {
    for (const make of [(m: number) => tiles.spill(m, 'grass'), (m: number) => tiles.shore(m, 0)]) {
      expect(count(make(0))).toBe(0);
      const south = make(SIDE.S);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) expect(south.alphaAt(x, y)).toBe(0);
      expect(count(south)).toBeGreaterThan(32);
      expect(count(make(SIDE.S | SIDE.N))).toBeGreaterThan(count(south));
    }
  });

  it('shore foam laps: the line moves with the frame', () => {
    const frames = Array.from({ length: tiles.WATER_FRAMES }, (_, f) => tiles.shore(SIDE.W, f));
    expect(distinct(frames)).toBeGreaterThan(3);
  });
});

describe('spill', () => {
  it('turns corners, and keeps one edge shape across variants', () => {
    const { N, W, NW } = tiles.BANK;
    // a diagonal neighbour alone rounds off just that corner
    const corner = tiles.spill(NW, 'grass');
    expect(corner.alphaAt(0, 0)).toBe(255);
    expect(corner.alphaAt(16, 0)).toBe(0);
    expect(corner.alphaAt(0, 16)).toBe(0);
    // two sides meeting fill in further than the two strips would
    expect(tiles.spill(N | W, 'grass').alphaAt(7, 7)).toBe(255);
    const a = tiles.spill(W, 'grass', 0), b = tiles.spill(W, 'grass', 1);
    expect(same(a, b)).toBe(false);
    for (let y = 0; y < 32; y++) expect(a.alphaAt(0, y)).toBe(b.alphaAt(0, y));
    expect(same(a, tiles.spill(W, 'dirt', 0))).toBe(false);
  });
});

describe('water', () => {
  const frame = (f: number) => Array.from({ length: tiles.WATER_VARIANTS }, (_, v) => tiles.water(v, f));

  it('gives every place in its block its own opaque picture, so the lake is not one stamp', () => {
    expect(distinct(frame(0))).toBe(tiles.WATER_VARIANTS);
    for (const p of frame(0)) expect(opaque(p)).toBe(true);
  });

  it('moves from frame to frame, and the loop closes', () => {
    expect(distinct(Array.from({ length: tiles.WATER_FRAMES }, (_, f) => tiles.water(0, f)))).toBe(tiles.WATER_FRAMES);
    expect(same(tiles.water(3, 0), tiles.water(3, tiles.WATER_FRAMES))).toBe(true);
  });

  it('draws a bank on the land side only, with rounded corners and lapping foam', () => {
    expect(count(tiles.bank(0, 0))).toBe(0);
    const west = tiles.bank(tiles.BANK.W, 0);
    for (let y = 0; y < 32; y++) {
      expect(west.alphaAt(0, y)).toBe(255);
      for (let x = 20; x < 32; x++) expect(west.alphaAt(x, y)).toBe(0);
    }
    expect(count(tiles.bank(tiles.BANK.N | tiles.BANK.W, 0))).toBeGreaterThan(count(west));
    expect(distinct(Array.from({ length: tiles.WATER_FRAMES }, (_, f) => tiles.bank(tiles.BANK.W, f)))).toBeGreaterThan(3);
    expect(same(west, tiles.bank(tiles.BANK.W, 0, 'sand'))).toBe(false);
    expect(tiles.bankMask(tiles.BANK.W | tiles.BANK.NW | tiles.BANK.NE)).toBe(tiles.BANK.W | tiles.BANK.NE);
  });
});

describe('props', () => {
  it('seats and the bench are 32 x 32', () => {
    for (const p of [props.logSeat(), props.stool(), props.bench()]) {
      expect([p.w, p.h]).toEqual([32, 32]);
      expect(count(p)).toBeGreaterThan(240);
    }
  });

  it('the campfire by day is the same stones and logs with the fire out', () => {
    const out = props.campfireOut(), lit = props.campfire(0);
    expect([out.w, out.h]).toEqual([lit.w, lit.h]);
    // no flames above the tile, and fewer pixels overall than the burning fire
    let flame = false;
    for (let y = 0; y < 28; y++) for (let x = 0; x < 32; x++) if (out.alphaAt(x, y) > 0) flame = true;
    expect(flame).toBe(false);
    expect(count(out)).toBeLessThan(count(lit));
    expect(count(out)).toBeGreaterThan(240);
  });

  it('the campfire is taller than its tile, has a base in the last 32 rows, and flickers', () => {
    const frames = Array.from({ length: props.CAMPFIRE_FRAMES }, (_, f) => props.campfire(f));
    expect([frames[0].w, frames[0].h]).toEqual([32, 60]);
    expect(distinct(frames)).toBe(props.CAMPFIRE_FRAMES);
    for (const f of frames) {
      // flames reach above the tile; the stone ring and logs sit inside it
      let flame = false;
      for (let y = 0; y < 28; y++) for (let x = 0; x < 32; x++) if (f.alphaAt(x, y) > 0) flame = true;
      expect(flame).toBe(true);
      let base = 0;
      for (let y = 28; y < 60; y++) for (let x = 0; x < 32; x++) if (f.alphaAt(x, y) > 0) base++;
      expect(base).toBeGreaterThan(240);
    }
    // the base itself holds still
    expect(frames[0].get(4, 46)).toBeGreaterThanOrEqual(0);
    expect(frames[0].get(4, 46)).toBe(frames[3].get(4, 46));
  });

  it('flowers and tufts sway: the foot stays put while the heads and tips move', () => {
    const f = Array.from({ length: props.SWAY_FRAMES_SMALL }, (_, i) => props.flower(0, i));
    expect(distinct(f)).toBeGreaterThan(2);
    for (const frame of f) expect(frame.get(8, 31)).toBe(f[0].get(8, 31));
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
