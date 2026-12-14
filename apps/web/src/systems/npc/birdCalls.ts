// When the birds are heard: sparrows and robins chirp by day and most at dawn; the owl hoots at night. Pure.

import { birdMood, type BirdNpcState } from './birdNpc';
import type { OwlNpcState } from './owlNpc';
import type { NpcWorldContext } from './types';

export type BirdCall = 'chirp' | 'hoot';
export interface HeardCall {
  call: BirdCall;
  x: number;
  y: number;
}

const CHIRP_GAP_MS = { dawn: 1800, day: 6000 } as const;
const HOOT_GAP_MS = 14_000;

export class BirdCallClock {
  private nextChirpMs: number | null = null;
  private nextHootMs: number | null = null;
  private count = 0;

  public poll(birds: readonly BirdNpcState[], owls: readonly OwlNpcState[], ctx: NpcWorldContext): HeardCall[] {
    const calls: HeardCall[] = [];
    const mood = birdMood(ctx);
    const jitter = () => 0.6 + (((this.count * 0.618034) % 1) * 0.8);
    if ((mood === 'day' || mood === 'dawn') && birds.length > 0) {
      const gap = CHIRP_GAP_MS[mood];
      this.nextChirpMs ??= ctx.nowMs + gap;
      if (ctx.nowMs >= this.nextChirpMs) {
        this.count += 1;
        const bird = birds[this.count % birds.length]!;
        calls.push({ call: 'chirp', x: bird.x, y: bird.y });
        this.nextChirpMs = ctx.nowMs + gap * jitter();
      }
    } else {
      this.nextChirpMs = null;
    }
    const owl = owls.find((o) => o.activity > 0.9);
    if (owl) {
      this.nextHootMs ??= ctx.nowMs + 4000;
      if (ctx.nowMs >= this.nextHootMs) {
        this.count += 1;
        calls.push({ call: 'hoot', x: owl.x, y: owl.y });
        this.nextHootMs = ctx.nowMs + HOOT_GAP_MS * jitter();
      }
    } else {
      this.nextHootMs = null;
    }
    return calls;
  }
}
