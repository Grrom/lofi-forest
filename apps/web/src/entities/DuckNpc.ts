import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import type { Pix, Rgb } from '../engine/art/pix';
import { getSelOutColor, selOut } from '../engine/art/selout';
import { stepDuckNpc, waddlePose, type DuckNpcState, type DuckPose } from '../systems/npc/duckNpc';
import type { NpcWorldContext } from '../systems/npc/types';
import { drawSurfaceRing } from './FishNpc';
import { pixFromRows } from './pixRows';

export { waddlePose };

const { wood: WO, stone: ST, swatch: SW, outline: OL, foliage: FO, dirt: DI } = PAL;

const DUCK_W = 16;
const DUCK_H = 16;
const RING_LIFE_MS = 1100;

// G head, g head shine, N collar, M back, H back light, C chest, S wing and tail, E eye, K bill and feet
const LEGENDS: Record<DuckNpcState['species'], Record<string, Rgb>> = {
  drake: { G: FO.shadow, g: FO.mid, N: SW.cream, M: ST.mid, H: ST.highlight, C: WO.mid, S: ST.deep, E: OL.character, K: SW.mustard },
  hen: { G: DI.mid, g: DI.highlight, N: DI.highlight, M: WO.highlight, H: DI.highlight, C: WO.mid, S: WO.shadow, E: OL.character, K: SW.rust },
};

const SWIM_BODY = [
  '.........ggG....',
  '........gGGEG...',
  '........GGGGKKK.',
  '........GGG.....',
  '.........NN.....',
  'S.......MCCC....',
  'SSHHHHMMCCCC....',
  '.SHHSSSMMCCC....',
  '.SMSSSSMMMCC....',
  '..SMMMMMMMM.....',
] as const;

const WATER_ROWS: Record<'swim' | 'paddle' | 'dabble' | 'sleep', readonly string[]> = {
  swim: SWIM_BODY,
  paddle: [
    '................',
    '.........ggG....',
    '........gGGEG...',
    '........GGGGKKK.',
    '........GGG.....',
    'S........NN.....',
    'SSHHHHMMMCCC....',
    '.SHHSSSMMCCC....',
    '.SMSSSSMMMCC....',
    '..SMMMMMMMM.....',
  ],
  // head under, tail and feet in the air
  dabble: [
    '.....S..........',
    '....SSS.........',
    '....SHHS........',
    '...KSHHMM.......',
    '...KMHSSMM......',
    '....MMSSSMM.....',
    '....MMMSSMMC....',
    '.....MMMMMCCC...',
    '......MMCCCC....',
  ],
  // head laid back along its body
  sleep: [
    '................',
    '................',
    '................',
    '.......ggG......',
    '......gGGGG.....',
    'S....KKGGGNC....',
    'SSHHHHHGGNCC....',
    '.SHHSSSMMCCC....',
    '.SMSSSSMMMCC....',
    '..SMMMMMMMM.....',
  ],
};

// Land poses pair the swim torso with short, centered 2-row legs & forward-pointing webbed feet.
// Outlining the body first (with inner-AA softening) and stamping the legs second (with crisp outer
// sel-out only, no inner-AA softening, and a preserved 1px gap between feet) keeps tiny orange/rust
// toes bright and readable instead of bloating or muddying them.
const LAND_POSES: Record<
  Exclude<DuckPose, 'swim' | 'paddle' | 'dabble' | 'sleep'>,
  { readonly body: readonly string[]; readonly legs: readonly string[] }
> = {
  stand: {
    body: SWIM_BODY,
    legs: [
      '.....K..K.......',
      '.....KK.KK......',
    ],
  },
  idle: {
    body: [
      '.........ggG....',
      '........gGGEG...',
      '........GGGGKKK.',
      '.........NN.....',
      'S.......MCCC....',
      'SSHHHHMMCCCC....',
      '.SHHSSSMMCCC....',
      '.SMSSSSMMMCC....',
      '..SMMMMMMMM.....',
    ],
    legs: [
      '.....K..K.......',
      '.....KK.KK......',
    ],
  },
  preen: {
    body: [
      '......ggG.......',
      '.....gGGEG......',
      '....KKGGGG......',
      '.....KGGGNN.....',
      'S...SSHMMCCC....',
      'SSHHHHMMCCCC....',
      '.SHHSSSMMCCC....',
      '.SMSSSSMMMCC....',
      '..SMMMMMMMM.....',
    ],
    legs: [
      '.....K..K.......',
      '.....KK.KK......',
    ],
  },
  walk1: {
    body: [
      '.........ggG....',
      '........gGGEG...',
      '........GGGGKKK.',
      '........GGG.....',
      'S........NN.....',
      'S.......MCCC....',
      'SSHHHHMMCCCC....',
      '.SHHSSSMMCCC....',
      '.SMSSSSMMMCC....',
      '..SMMMMMMMM.....',
    ],
    legs: [
      '....KK..K.......',
      '........KK......',
    ],
  },
  walk2: {
    body: SWIM_BODY,
    legs: [
      '.....K..K.......',
      '.....K..KK......',
    ],
  },
  walk3: {
    body: [
      '.........ggG....',
      '........gGGEG...',
      '........GGGGKKK.',
      '........GGG.....',
      '.........NN.....',
      '........MCCC....',
      'SSHHHHMMCCCC....',
      '.SHHSSSMMCCC....',
      '.SMSSSSMMMCC....',
      '..SMMMMMMMM.....',
    ],
    legs: [
      '.....K...KK.....',
      '.....KK.........',
    ],
  },
  walk4: {
    body: SWIM_BODY,
    legs: [
      '.....K...K......',
      '.....KK..K......',
    ],
  },
};

export function renderDuckPixels(species: DuckNpcState['species'], pose: DuckPose): Pix {
  const legend = LEGENDS[species];
  if (pose === 'swim' || pose === 'paddle' || pose === 'dabble' || pose === 'sleep') {
    return selOut(pixFromRows(WATER_ROWS[pose], legend, DUCK_W, DUCK_H), true);
  }
  const { body, legs: legRows } = LAND_POSES[pose];
  const paddedBody = [...body, ...Array.from({ length: legRows.length }, () => '................')];
  const p = selOut(pixFromRows(paddedBody, legend, DUCK_W, DUCK_H), true);
  const legs = pixFromRows(legRows, legend, DUCK_W, DUCK_H);

  const legCols: number[] = [];
  for (let x = 0; x < DUCK_W; x++) {
    for (let y = DUCK_H - legRows.length; y < DUCK_H; y++) {
      if (legs.get(x, y) >= 0) {
        legCols.push(x);
        break;
      }
    }
  }
  const gapCols = new Set<number>();
  for (let i = 1; i < legCols.length; i++) {
    const prev = legCols[i - 1]!;
    const cur = legCols[i]!;
    if (cur - prev > 1) gapCols.add(Math.floor((prev + cur) / 2));
  }

  for (let y = 0; y < DUCK_H; y++) {
    for (let x = 0; x < DUCK_W; x++) {
      const c = legs.get(x, y);
      if (c >= 0) p.set(x, y, c);
    }
  }

  for (let y = DUCK_H - legRows.length; y < DUCK_H; y++) {
    for (let x = 0; x < DUCK_W; x++) {
      if (gapCols.has(x) || p.alphaAt(x, y) > 0) continue;
      const l = x > 0 ? legs.get(x - 1, y) : -1;
      const r = x < DUCK_W - 1 ? legs.get(x + 1, y) : -1;
      const u = y > 0 ? legs.get(x, y - 1) : -1;
      const d = y < DUCK_H - 1 ? legs.get(x, y + 1) : -1;
      const beside = [l, r, u, d].find((c) => c >= 0);
      if (beside !== undefined) {
        p.set(x, y, getSelOutColor(beside, u < 0 && l < 0));
      }
    }
  }

  for (const gx of gapCols) {
    for (let y = DUCK_H - 2; y < DUCK_H; y++) {
      if (legs.get(gx, y) < 0) {
        const o = (y * DUCK_W + gx) * 4;
        p.data.fill(0, o, o + 4);
      }
    }
  }
  return p;
}

const duckTexture = (species: DuckNpcState['species'], pose: DuckPose): Texture =>
  textureOf(`npc:duck:${species}:${pose}`, () => renderDuckPixels(species, pose));

export class DuckNpcEntity {
  public readonly state: DuckNpcState;
  public readonly container = new Container();
  public readonly sprite: Sprite;
  private readonly water = new Graphics();
  private lastTexKey = '';

  constructor(state: DuckNpcState, entityLayer: Container) {
    this.state = state;
    this.container.label = `npc_${state.id}`;
    this.sprite = new Sprite(duckTexture(state.species, state.pose));
    this.sprite.anchor.set(0.5, 1);
    this.container.addChild(this.water, this.sprite);
    this.sync(Date.now());
    entityLayer.addChild(this.container);
  }

  public update(ctx: NpcWorldContext): void {
    stepDuckNpc(this.state, ctx);
    this.sync(ctx.nowMs);
  }

  private sync(nowMs: number): void {
    const s = this.state;
    const pose = s.pose;
    const texKey = `${s.species}:${pose}`;
    if (texKey !== this.lastTexKey) {
      this.lastTexKey = texKey;
      this.sprite.texture = duckTexture(s.species, pose);
    }
    const inWater = s.isWater(s.x, s.y);
    // bob only applies on water; no bob when on dry land
    const bob = inWater ? Math.floor((nowMs + s.seed * 413) / 900) % 2 : 0;
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    this.sprite.scale.x = s.facing === 'left' ? -1 : 1;
    this.sprite.position.set(x, y + bob);
    this.water.clear();
    if (inWater) {
      // the waterline under the body
      this.water.rect(x - 7, y + 1, 14, 1).fill({ color: PAL.water.shimmer, alpha: 0.45 });
    } else {
      // subtle contact shadow when standing/waddling on dry land
      this.water.rect(x - 5, y, 10, 2).fill({ color: PAL.outline.character, alpha: 0.25 });
    }
    const age = nowMs - s.ringBornAtMs;
    if (age >= 0 && age < RING_LIFE_MS) {
      const t = age / RING_LIFE_MS;
      drawSurfaceRing(this.water, s.ringX, s.ringY, 7 + t * 9, 3 + t * 5, (1 - t) * 0.5);
    }
    (this.container as Container & { footY?: number }).footY = y;
    this.container.zIndex = y;
  }

  public destroy(): void {
    this.container.removeFromParent();
    this.container.destroy({ children: true });
  }
}
