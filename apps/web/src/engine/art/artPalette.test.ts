import { describe, it, expect } from 'vitest';
import { ART_PALETTE, EMOTE_IDS, HAT_IDS } from '@lofi/shared';
import type { Pix } from './pix';
import * as tiles from './tiles';
import * as props from './props';
import * as icons from './icons';
import { cottage } from './house';
import { SHAPES_PER_VARIANT, SWAY_FRAMES, TREE_VARIANTS, WIND_LEVELS, renderCanopy, renderTrunk, type WindLevel } from '../trees/treeArt';
import { renderPose } from '../character/rig';
import { CLIPS, poseFor, viewOf } from '../character/poses';
import { SHIRT_COLORS, lookFor } from '../character/look';

const PALETTE = new Set(
  Object.values(ART_PALETTE).flatMap((tones) => Object.values(tones).map((hex) => parseInt((hex as string).slice(1), 16)))
);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Everything wrong with a straight-alpha RGBA buffer: off-palette colours and stray translucency. */
function offences(name: string, rgba: Uint8Array): string[] {
  const found = new Set<string>();
  for (let o = 0; o < rgba.length; o += 4) {
    const a = rgba[o + 3], c = (rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2];
    if (a === 0 || (a === 255 && PALETTE.has(c))) continue;
    found.add(`${name}: #${c.toString(16).padStart(6, '0')} alpha ${a}`);
  }
  return [...found];
}

describe('generated art is fully opaque and follows the shared palette', () => {
  it('tiles and props', () => {
    const pix: Pix[] = [
      ...range(tiles.GRASS_VARIANTS).map(tiles.grass),
      ...range(tiles.GRASS_FLOWER_VARIANTS).map(tiles.grassFlowers),
      ...range(tiles.DIRT_VARIANTS).map(tiles.dirt),
      ...range(tiles.FLOOR_VARIANTS).map(tiles.woodenFloor),
      ...range(tiles.WALL_VARIANTS).map(tiles.wall),
      ...range(tiles.MASKS).flatMap((m) => [tiles.spill(m * 17, 'grass'), tiles.spill(m * 17, 'dirt', 1), tiles.pier(m), tiles.rug(m)]),
      ...range(tiles.WATER_FRAMES).flatMap((f) => [tiles.water(0, f), tiles.shore(15, f), tiles.bank(255, f), tiles.bank(255, f, 'sand')]),
      tiles.door(),
      props.logSeat(),
      props.stool(),
      props.bench(),
      props.lanternPost(true),
      props.lanternPost(false),
      cottage(false),
      ...range(props.CAMPFIRE_FRAMES).map(props.campfire),
      ...range(props.SWAY_FRAMES_SMALL).flatMap((f) => [
        ...range(props.FLOWER_KINDS).map((k) => props.flower(k, f)),
        ...range(props.TUFT_VARIANTS).map((v) => props.tuft(v, f)),
      ]),
    ];
    expect(pix.flatMap((p, i) => offences(`art ${i}`, p.data))).toEqual([]);
  });

  it('icons and hat overlays', () => {
    const sets = [...Object.values(icons.EMOTE_ICONS), ...Object.values(icons.STATUS_ICONS)];
    const pix = [...sets.flatMap((make) => make().frames), ...Object.values(icons.HAT_OVERLAYS).map((make) => make()), icons.zzzGlyph()];
    expect(sets.length).toBeGreaterThanOrEqual(EMOTE_IDS.length);
    expect(pix.flatMap((p, i) => offences(`icon ${i}`, p.data))).toEqual([]);
  });

  it('trees', () => {
    const found = TREE_VARIANTS.flatMap((v) =>
      range(SHAPES_PER_VARIANT).flatMap((s) => [
        ...offences(`${v} trunk`, renderTrunk(v, s).rgba),
        ...range(SWAY_FRAMES).flatMap((f) =>
          range(WIND_LEVELS).flatMap((w) => offences(`${v} canopy`, renderCanopy(v, s, f, w as WindLevel).rgba))
        ),
      ])
    );
    expect(found).toEqual([]);
  });

  it('the character, in every shirt, hat and action', () => {
    const found = new Set<string>();
    const view = viewOf('down');
    for (const shirt of Object.values(SHIRT_COLORS)) {
      for (const hat of HAT_IDS) {
        for (const action of Object.keys(CLIPS) as Array<keyof typeof CLIPS>) {
          for (const c of renderPose(poseFor(action, view, 0), lookFor(shirt, hat), 0.74).color) {
            if (!PALETTE.has(c)) found.add(`${shirt} ${hat} ${action}: #${c.toString(16)}`);
          }
        }
      }
    }
    expect([...found]).toEqual([]);
  });
});
