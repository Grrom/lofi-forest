// Render the generated art to a PNG contact sheet so you can LOOK at it. Pixel art is judged with eyes, not tests.
//
//   pnpm --filter web art:preview <sheet> <out.png> [zoom]
//
// sheets: tiles | icons | trees | character | hats | grass | critters
//         wardrobe-facial | wardrobe-bangs | wardrobe-gender | wardrobe-tops | wardrobe-bottoms | wardrobe-shoes | wardrobe-hair | wardrobe-glasses | wardrobe-hats | wardrobe-female-hats | wardrobe-actions
// Open the PNG (or read it with an image-capable tool) after every change to the art code.

import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import * as T from '../src/engine/art/tiles';
import * as P from '../src/engine/art/props';
import * as I from '../src/engine/art/icons';
import { cottage, COTTAGE_H, COTTAGE_W } from '../src/engine/art/house';
import { fence, FENCE_H, FENCE_V_H, FENCE_W } from '../src/engine/art/fences';
import { yardProp } from '../src/engine/art/yardProps';
import { renderFrogPixels } from '../src/entities/FrogNpc';
import { renderSnailPixels } from '../src/entities/SnailNpc';
import { renderDuckPixels } from '../src/entities/DuckNpc';
import type { DuckPose } from '../src/systems/npc/duckNpc';
import { TALL_GRASS_FRAMES, TALL_GRASS_H, TALL_GRASS_PARTED, TALL_GRASS_VARIANTS, TALL_GRASS_W, tallGrass } from '../src/engine/art/tallGrass';
import { renderCanopy, renderTrunk, SHAPES_PER_VARIANT, SWAY_FRAMES, TREE_VARIANTS, canopyMetrics } from '../src/engine/trees/treeArt';
import { renderPose } from '../src/engine/character/rig';
import { CLIPS, RIG_VIEWS, mirrorOf, poseFor, viewOf } from '../src/engine/character/poses';
import { lookFor } from '../src/engine/character/look';
import { FEET_X, FEET_Y, FRAME_H, FRAME_W, RIG_SCALE } from '../src/engine/character/characterTextures';
import { BANGS_IDS, BOTTOM_IDS, FACIAL_IDS, GENDER_IDS, GLASSES_IDS, HAIR_IDS, HAT_IDS, SHOE_IDS, TOP_IDS, encodeWear, type Facing, type PlayerAction, type Wear } from '@lofi/shared';

interface Img { w: number; h: number; data: Uint8Array }

class Sheet {
  readonly buf: Uint8Array;
  constructor(readonly W: number, readonly H: number) {
    this.buf = new Uint8Array(W * H * 4);
    // a quiet green checker so transparency and edges are visible
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4, g = ((x >> 3) + (y >> 3)) % 2 ? 4 : 0;
      this.buf[o] = 0x3c + g; this.buf[o + 1] = 0x5a + g; this.buf[o + 2] = 0x3a + g; this.buf[o + 3] = 255;
    }
  }
  blit(p: Img, ox: number, oy: number, mirror = false) {
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = (y * p.w + (mirror ? p.w - 1 - x : x)) * 4, a = p.data[i + 3];
      const X = ox + x, Y = oy + y;
      if (!a || X < 0 || Y < 0 || X >= this.W || Y >= this.H) continue;
      const o = (Y * this.W + X) * 4, k = a / 255;
      for (let c = 0; c < 3; c++) this.buf[o + c] = this.buf[o + c] * (1 - k) + p.data[i + c] * k;
    }
  }
  save(path: string, zoom: number) {
    const w = this.W * zoom, h = this.H * zoom, raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = (((y / zoom) | 0) * this.W + ((x / zoom) | 0)) * 4;
      for (let k = 0; k < 4; k++) raw[y * (w * 4 + 1) + 1 + x * 4 + k] = this.buf[s + k];
    }
    const table: number[] = [];
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
    const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type: string, d: Buffer) => {
      const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
      const body = Buffer.concat([Buffer.from(type), d]), sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
      return Buffer.concat([len, body, sum]);
    };
    const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
    writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  }
}

function tiles(): Sheet {
  const s = new Sheet(16 * 12, 16 * 13);
  let y = 0;
  [...[0, 1, 2, 3].map(T.grass), ...[0, 1].map(T.grassFlowers), ...[0, 1, 2, 3].map(T.dirt), T.woodenFloor(0), T.woodenFloor(1)].forEach((p, i) => s.blit(p, i * 16, y));
  y += 16;
  [T.wall(0), T.wall(1), T.door(), T.pier(0), T.pier(T.SIDE.N), T.pier(T.SIDE.S), T.pier(T.SIDE.N | T.SIDE.W), P.logSeat(), P.stool(), P.bench()].forEach((p, i) => s.blit(p, i * 16, y));
  y += 16;
  for (let cy = 0; cy < 3; cy++) for (let cx = 0; cx < 3; cx++) {
    s.blit(T.rug((cy === 0 ? T.SIDE.N : 0) | (cx === 2 ? T.SIDE.E : 0) | (cy === 2 ? T.SIDE.S : 0) | (cx === 0 ? T.SIDE.W : 0)), cx * 16, y + cy * 16);
  }
  for (let cx = 0; cx < 6; cx++) { // a path with meadow either side
    s.blit(T.grass(cx), 64 + cx * 16, y); s.blit(T.dirt(cx), 64 + cx * 16, y + 16); s.blit(T.spill(T.SIDE.N, 'grass'), 64 + cx * 16, y + 16);
    s.blit(T.dirt(cx + 1), 64 + cx * 16, y + 32); s.blit(T.spill(T.SIDE.S, 'grass'), 64 + cx * 16, y + 32); s.blit(T.grass(cx + 1), 64 + cx * 16, y + 48);
  }
  y += 64;
  for (let v = 0; v < 2; v++) for (let f = 0; f < T.WATER_FRAMES; f++) s.blit(T.water(v, f), f * 16, y + v * 16);
  y += 32;
  for (let f = 0; f < T.WATER_FRAMES; f++) { s.blit(T.water(0, f), f * 16, y); s.blit(T.shore(T.SIDE.S | T.SIDE.W, f), f * 16, y); s.blit(T.grass(f), f * 16, y + 16); }
  y += 32;
  for (let k = 0; k < P.FLOWER_KINDS; k++) for (let f = 0; f < 2; f++) s.blit(P.flower(k, f * 2), (k * 2 + f) * 16, y);
  y += 16;
  for (let f = 0; f < P.CAMPFIRE_FRAMES; f++) s.blit(P.campfire(f), f * 16, y);
  for (let f = 0; f < P.SWAY_FRAMES_SMALL; f++) s.blit(P.tuft(0, f), 112 + f * 16, y);
  return s;
}

function icons(): Sheet {
  const sets = [...Object.values(I.EMOTE_ICONS), ...Object.values(I.STATUS_ICONS)].map((make) => make());
  const s = new Sheet(16 * 6, 16 * (sets.length + 1));
  sets.forEach((set, r) => set.frames.slice(0, 6).forEach((f, i) => s.blit(f, i * 16, r * 16)));
  [I.hatBeanie(), I.hatCap(), I.hatFlower()].forEach((h, i) => s.blit(h, i * 16, sets.length * 16));
  return s;
}

function trees(): Sheet {
  const CW = 176, CH = 192, rows: [(typeof TREE_VARIANTS)[number], number, 0 | 1][] = [];
  for (const v of TREE_VARIANTS) for (let sh = 0; sh < SHAPES_PER_VARIANT; sh++) for (const w of [0, 1] as const) rows.push([v, sh, w]);
  const s = new Sheet(CW * SWAY_FRAMES, CH * rows.length);
  rows.forEach(([v, sh, w], r) => {
    for (let f = 0; f < SWAY_FRAMES; f++) {
      const trunk = renderTrunk(v, sh), can = renderCanopy(v, sh, f, w), m = canopyMetrics(v, sh);
      const bottom = r * CH + CH - 4, x = f * CW + CW / 2;
      s.blit({ w: trunk.w, h: trunk.h, data: trunk.rgba }, x - trunk.w / 2, bottom - trunk.h);
      s.blit({ w: can.w, h: can.h, data: can.rgba }, x - can.w / 2, bottom - m.ground);
    }
  });
  return s;
}

function cottageSheet(): Sheet {
  // the cottage lit and unlit beside an oak and a few props, so it can be judged against the rest of the forest
  const s = new Sheet(COTTAGE_W * 2 + 200, COTTAGE_H + 20), base = COTTAGE_H + 10;
  for (const [i, lit] of [true, false].entries()) {
    const c = cottage(lit);
    s.blit({ w: c.w, h: c.h, data: c.data }, i * COTTAGE_W, 10);
  }
  const v = TREE_VARIANTS[0]!, trunk = renderTrunk(v, 0), can = renderCanopy(v, 0, 0, 0), m = canopyMetrics(v, 0), x = COTTAGE_W * 2 + 90;
  s.blit({ w: trunk.w, h: trunk.h, data: trunk.rgba }, x - trunk.w / 2, base - trunk.h);
  s.blit({ w: can.w, h: can.h, data: can.rgba }, x - can.w / 2, base - m.ground);
  for (const [i, pix] of [P.bench(), P.stool(), P.logSeat(0)].entries()) s.blit({ w: pix.w, h: pix.h, data: pix.data }, COTTAGE_W * 2 + 8 + i * 36, base - pix.h);
  return s;
}

function fences(): Sheet {
  // a run each way, a gate, and the cottage beside it so the fence can be judged against it
  const s = new Sheet(FENCE_W * 9, FENCE_V_H + FENCE_H + 40), put = (k: Parameters<typeof fence>[0], x: number, y: number) => {
    const f = fence(k);
    s.blit({ w: f.w, h: f.h, data: f.data }, x, y);
  };
  const row = FENCE_V_H + 8;
  (['rail_h', 'rail_h', 'gate_open', 'rail_h', 'rail_h', 'post'] as const).forEach((k, i) => put(k, i * FENCE_W, row));
  // a north-south run: pieces stack up the screen, each a tile above the last, closed by a post at the far end
  put('post', FENCE_W * 7, 0);
  put('rail_v', FENCE_W * 7, 32);
  for (const [i, k] of (['barrel', 'firewood'] as const).entries()) {
    const y = yardProp(k);
    s.blit({ w: y.w, h: y.h, data: y.data }, FENCE_W * (4 + i), 4);
  }
  return s;
}

function rigImage(pose: ReturnType<typeof poseFor>, look: ReturnType<typeof lookFor>, mirror: boolean): Img {
  const p = renderPose(pose, look, RIG_SCALE), data = new Uint8Array(FRAME_W * FRAME_H * 4);
  for (let j = 0; j < p.n; j++) {
    const x = FEET_X + p.xs[j], y = FEET_Y + p.ys[j];
    if (x < 0 || y < 0 || x >= FRAME_W || y >= FRAME_H) continue;
    const o = (y * FRAME_W + x) * 4, c = p.color[j];
    data[o] = (c >>> 16) & 255; data[o + 1] = (c >>> 8) & 255; data[o + 2] = c & 255; data[o + 3] = 255;
  }
  void mirror;
  return { w: FRAME_W, h: FRAME_H, data };
}

function character(): Sheet {
  const look = lookFor('#23232b'), actions = Object.keys(CLIPS) as PlayerAction[];
  const s = new Sheet(FRAME_W * 8, FRAME_H * actions.length * RIG_VIEWS.length);
  let row = 0;
  for (const a of actions) for (const v of RIG_VIEWS) {
    for (let i = 0; i < CLIPS[a].frames; i++) s.blit(rigImage(poseFor(a, v, i), look, false), i * FRAME_W, row * FRAME_H);
    row++;
  }
  return s;
}

/** Tall grass: every variant, a few breeze frames, then a gust frame and the parted one. */
function grass(): Sheet {
  const frames = [0, 2, 4, 6, TALL_GRASS_PARTED];
  const s = new Sheet(TALL_GRASS_W * (frames.length + 1), TALL_GRASS_H * TALL_GRASS_VARIANTS * 2);
  for (let v = 0; v < TALL_GRASS_VARIANTS; v++) {
    frames.forEach((f, c) => s.blit(tallGrass(v, f), c * TALL_GRASS_W, v * TALL_GRASS_H * 2));
    s.blit(tallGrass(v, 1, 2), frames.length * TALL_GRASS_W, v * TALL_GRASS_H * 2);
    // a row of three side by side, the way the map lays them
    for (let k = 0; k < 3; k++) s.blit(tallGrass((v + k) % TALL_GRASS_VARIANTS, 0), k * 32, v * TALL_GRASS_H * 2 + TALL_GRASS_H);
  }
  return s;
}

/** The wet-weather critters: a frog in each pose, then a snail in each pose. */
function critters(): Sheet {
  const s = new Sheet(16 * 4, 12 * 2 + 2);
  (['sit', 'croak', 'crouch', 'leap'] as const).forEach((pose, i) => s.blit(renderFrogPixels(pose), i * 16 + 2, 2));
  ([0, 1, 2] as const).forEach((pose, i) => s.blit(renderSnailPixels(pose), i * 16 + 2, 16));
  return s;
}

function hats(): Sheet {
  const facings: Facing[] = ['up-left', 'up', 'up-right', 'left', 'right', 'down-left', 'down', 'down-right'];
  const names = ['none', 'beanie', 'cap', 'flower'];
  const s = new Sheet(FRAME_W * facings.length, FRAME_H * names.length);
  names.forEach((hat, r) => facings.forEach((f, c) => s.blit(rigImage(poseFor('idle', viewOf(f), 0), lookFor('#23232b', hat), false), c * FRAME_W, r * FRAME_H, mirrorOf(f))));
  return s;
}

/** One row per choice, the character standing in each of the eight facings. */
function wardrobeSheet(rows: { hat?: string; wear: Partial<Wear> }[]): Sheet {
  const facings: Facing[] = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];
  const W = 48, H = 60;
  const s = new Sheet(W * facings.length, H * rows.length);
  rows.forEach((row, r) => facings.forEach((f, c) => {
    const look = lookFor('#b85344', row.hat ?? 'none', encodeWear(row.wear));
    s.blit(rigImage(poseFor('idle', viewOf(f), 0), look, false), c * W - (FRAME_W - W) / 2, r * H - (FRAME_H - H), mirrorOf(f));
  }));
  return s;
}

/** The fiddly combinations in the poses most likely to break them. */
function wardrobeActions(): Sheet {
  const combos: { hat: string; wear: Partial<Wear> }[] = [
    { hat: 'witch', wear: { bottom: 'skirt', shoes: 'boots', hair: 'long', top: 'sweater' } },
    { hat: 'frog', wear: { bottom: 'overalls', top: 'striped', shoes: 'sandals' } },
    { hat: 'headphones', wear: { bottom: 'shorts', top: 'hoodie', topColor: 'sage', hair: 'ponytail', skin: 'brown' } },
    { hat: 'mushroom', wear: { bottom: 'cargos', top: 'flannel', glasses: 'shades', hair: 'curly', skin: 'deep' } },
  ];
  const cells: [PlayerAction, Facing, number][] = [['walk', 'right', 2], ['run', 'down-right', 3], ['jump', 'down', 3], ['sit', 'down', 0], ['sit', 'right', 0], ['sleep', 'down-right', 0], ['celebrate', 'down', 2], ['swim', 'right', 1]];
  const s = new Sheet(FRAME_W * cells.length, FRAME_H * combos.length);
  combos.forEach((k, r) => cells.forEach(([a, f, i], c) => {
    s.blit(rigImage(poseFor(a, viewOf(f), i), lookFor('#b85344', k.hat, encodeWear(k.wear)), false), c * FRAME_W, r * FRAME_H, mirrorOf(f));
  }));
  return s;
}

/** Ducks: drake and hen in every pose. */
function ducks(): Sheet {
  const poses: readonly DuckPose[] = ['swim', 'paddle', 'dabble', 'sleep', 'stand', 'idle', 'preen', 'walk1', 'walk2', 'walk3', 'walk4'];
  const s = new Sheet(18 * poses.length, 18 * 2 + 2);
  (['drake', 'hen'] as const).forEach((species, r) => {
    poses.forEach((pose, c) => s.blit(renderDuckPixels(species, pose), c * 18 + 1, r * 18 + 2));
  });
  return s;
}

const sheets: Record<string, () => Sheet> = { cottage: cottageSheet, fences, tiles, icons, trees, character, hats, grass, critters, ducks,
  'wardrobe-gender': () => wardrobeSheet([
    ...GENDER_IDS.map((gender) => ({ wear: { gender, glasses: 'none' as const } })),
    { wear: { gender: 'female', glasses: 'none', hair: 'bob' } },
    { wear: { gender: 'female', glasses: 'none', hair: 'long', skin: 'deep', top: 'tank', bottom: 'shorts' } },
  ]),
  'wardrobe-facial': () => wardrobeSheet([
    ...FACIAL_IDS.slice(1).map((facial) => ({ wear: { gender: 'male' as const, glasses: 'none' as const, facial } })),
    ...FACIAL_IDS.slice(1).map((facial) => ({ wear: { gender: 'male' as const, glasses: 'none' as const, facial, hair: 'buzz' as const, hairColor: 'oak' as const, skin: 'tan' as const } })),
  ]),
  'wardrobe-bangs': () => wardrobeSheet([
    ...BANGS_IDS.map((bangs) => ({ wear: { gender: 'female' as const, glasses: 'none' as const, bangs } })),
    ...BANGS_IDS.map((bangs) => ({ wear: { gender: 'female' as const, glasses: 'none' as const, bangs, hair: 'long' as const, hairColor: 'oak' as const } })),
  ]),
  'wardrobe-tops': () => wardrobeSheet(TOP_IDS.map((top) => ({ wear: { top } }))),
  'wardrobe-bottoms': () => wardrobeSheet(BOTTOM_IDS.map((bottom) => ({ wear: { bottom } }))),
  'wardrobe-shoes': () => wardrobeSheet(SHOE_IDS.map((shoes) => ({ wear: { shoes, bottom: 'shorts' } }))),
  'wardrobe-hair': () => wardrobeSheet(HAIR_IDS.map((hair) => ({ wear: { hair, hairColor: 'oak' } }))),
  'wardrobe-glasses': () => wardrobeSheet(GLASSES_IDS.map((glasses) => ({ wear: { glasses, hair: 'buzz' } }))),
  'wardrobe-hats': () => wardrobeSheet(HAT_IDS.slice(4).map((hat) => ({ hat, wear: {} }))),
  'wardrobe-female-hats': () => wardrobeSheet(HAT_IDS.slice(1).map((hat) => ({ hat, wear: { gender: 'female', glasses: 'none' } }))),
  'wardrobe-actions': wardrobeActions,
};
const [name, out, zoom = '6'] = process.argv.slice(2);
if (!name || !out || !sheets[name]) {
  console.error(`usage: art:preview <${Object.keys(sheets).join('|')}> <out.png> [zoom]`);
  process.exit(1);
}
sheets[name]().save(out, Number(zoom));
console.log(`wrote ${out}`);
