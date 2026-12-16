import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { textureOf } from '../engine/art/artTextures';
import { PAL } from '../engine/art/palette';
import type { Pix, Rgb } from '../engine/art/pix';
import { selOut } from '../engine/art/selout';
import { stepDuckNpc, type DuckNpcState, type DuckPose } from '../systems/npc/duckNpc';
import type { NpcWorldContext } from '../systems/npc/types';
import { drawSurfaceRing } from './FishNpc';
import { pixFromRows } from './pixRows';

const { wood: WO, stone: ST, swatch: SW, outline: OL, foliage: FO, dirt: DI } = PAL;

const DUCK_W = 16;
const DUCK_H = 12;
const RING_LIFE_MS = 1100;
/** How long each waddle step holds before swapping feet (ms). */
const WADDLE_STEP_MS = 260;

// G head, g head shine, N collar, M back, H back light, C chest, S wing and tail, E eye, K bill and feet
const LEGENDS: Record<DuckNpcState['species'], Record<string, Rgb>> = {
  drake: { G: FO.shadow, g: FO.mid, N: SW.cream, M: ST.mid, H: ST.highlight, C: WO.mid, S: ST.deep, E: OL.character, K: SW.mustard },
  hen: { G: DI.mid, g: DI.highlight, N: DI.highlight, M: WO.highlight, H: DI.highlight, C: WO.mid, S: WO.shadow, E: OL.character, K: SW.rust },
};

const ROWS: Record<DuckPose, readonly string[]> = {
  swim: [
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
  ],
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
  // standing/preening on dry bank. Below the belly sits a full, solid haunch row (the lower-body
  // volume a standing duck needs — losing this row is what made an earlier pass look like it had
  // no lower body at all) and only THEN the legs and feet, which keep a clear 3px-wide gap down
  // the middle: the outline pass fills an EMPTY cell that touches a FILLED one on any of its four
  // sides, so a gap narrower than this always gets bridged shut from one side or the other — the
  // middle column needs no filled neighbour in any direction to survive outlining and render as
  // two genuinely separate feet.
  stand: [
    '.........ggG....',
    '........gGGEG...',
    '........GGGGKKK.',
    '........GGG.....',
    '.........NN.....',
    '........MCCC....',
    '......MMMCCCC...',
    '.....SSSMMCCC...',
    '....S.MM..CC.C..',
    '......S....M....',
    '.....KKK...KKK..',
  ],
  // waddle step: front leg forward and planted flat, back leg trailing with only the toe down (heel lifted)
  walk1: [
    '.........ggG....',
    '........gGGEG...',
    '........GGGGKKK.',
    '........GGG.....',
    '.........NN.....',
    '........MCCC....',
    '......MMMCCCC...',
    '.....SSSMMCCC...',
    '....S.MM..CC.C..',
    '.....S......M...',
    '....KKK.....KKK.',
  ],
  // waddle step: mirror of walk1 — back leg forward and planted, front leg trailing with only the toe down
  walk2: [
    '.........ggG....',
    '........gGGEG...',
    '........GGGGKKK.',
    '........GGG.....',
    '.........NN.....',
    '........MCCC....',
    '......MMMCCCC...',
    '.....SSSMMCCC...',
    '....S.MM..CC.C..',
    '.......M....S...',
    '......KK...KKK..',
  ],
};

export function renderDuckPixels(species: DuckNpcState['species'], pose: DuckPose): Pix {
  return selOut(pixFromRows(ROWS[pose], LEGENDS[species], DUCK_W, DUCK_H), true);
}

const duckTexture = (species: DuckNpcState['species'], pose: DuckPose): Texture =>
  textureOf(`npc:duck:${species}:${pose}`, () => renderDuckPixels(species, pose));

/** Alternates `walk1`/`walk2` on wall-clock time, phase-offset per duck so a flock doesn't step in unison. */
export function waddlePose(seed: number, nowMs: number): DuckPose {
  return Math.floor((nowMs + seed * 97) / WADDLE_STEP_MS) % 2 === 0 ? 'walk1' : 'walk2';
}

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
    // 'toBank' is the duck waddling on dry land: step the walk cycle by wall-clock time instead of
    // holding a single frozen 'stand' pose, so the feet actually move while it crosses the bank.
    const pose = s.state === 'toBank' ? waddlePose(s.seed, nowMs) : s.pose;
    const texKey = `${s.species}:${pose}`;
    if (texKey !== this.lastTexKey) {
      this.lastTexKey = texKey;
      this.sprite.texture = duckTexture(s.species, pose);
    }
    const onBank = s.state === 'onBank' || s.state === 'toBank';
    // bob only applies on water; no bob when on the bank
    const bob = onBank ? 0 : Math.floor((nowMs + s.seed * 413) / 900) % 2;
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    this.sprite.scale.x = s.facing === 'left' ? -1 : 1;
    this.sprite.position.set(x, y + bob);
    this.water.clear();
    if (!onBank) {
      // the waterline under the body
      this.water.rect(x - 7, y + 1, 14, 1).fill({ color: PAL.water.shimmer, alpha: 0.45 });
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
