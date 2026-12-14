// Pure, Pixi-free owl behaviour: one owl keeps watch from a tree through the night, turning its head to follow whoever
// is closest, blinking and hooting now and then. Wall-clock driven (nowMs).

import type { ParsedTiledMap } from '../../engine/tiled';
import { collectPerches } from './birdPerches';
import type { NpcWorldContext } from './types';

export type OwlPose = 'front' | 'side' | 'blink';

export interface OwlNpcState {
  id: string;
  kind: 'owl';
  seed: number;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  altitude: number;
  facing: 'left' | 'right';
  pose: OwlPose;
  /** 0 hidden (day) .. 1 fully out. */
  activity: number;
}

const FADE_MS = 2500;
const WATCH_RADIUS_PX = 220;
const FRONT_CONE_PX = 22;

export interface SpawnOwlOptions {
  isInterior?: boolean;
  maxCount?: number;
  minSpacingPx?: number;
  nowMs?: number;
}

/** One owl, in the tree nearest the cabin roof or campfire seats (so it is somewhere you will actually see it). */
export function spawnOwlsForMap(map: ParsedTiledMap, options: SpawnOwlOptions = {}): OwlNpcState[] {
  if (options.isInterior) return [];
  const perches = collectPerches(map);
  const trees = perches.filter((p) => p.kind === 'tree');
  if (trees.length === 0) return [];
  const anchor = perches.find((p) => p.kind === 'seat') ?? perches.find((p) => p.kind === 'roof') ?? trees[0]!;
  const sorted = [...trees].sort(
    (a, b) => Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y)
  );
  return sorted.slice(0, options.maxCount ?? 1).map((p, i) => ({
    id: `owl_${i}`,
    kind: 'owl' as const,
    seed: i + 1,
    homeX: p.x,
    homeY: p.y,
    x: p.x,
    y: p.y,
    // lower in the crown than the day birds, where its face shows
    altitude: Math.round(p.altitude * 0.75),
    facing: 'right' as const,
    pose: 'front' as const,
    activity: 0,
  }));
}

export function owlTargetActivity(ctx: NpcWorldContext): number {
  return !ctx.isInterior && ctx.dayNight.phase === 'night' ? 1 : 0;
}

export function stepOwlNpc(owl: OwlNpcState, ctx: NpcWorldContext): void {
  const target = owlTargetActivity(ctx);
  const step = (Math.max(0, Math.min(0.25, ctx.dtSec)) * 1000) / FADE_MS;
  owl.activity = Math.abs(target - owl.activity) <= step ? target : owl.activity + Math.sign(target - owl.activity) * step;

  let watched: { x: number } | null = null;
  let nearest = WATCH_RADIUS_PX;
  for (const p of ctx.players) {
    const d = Math.hypot(p.x - owl.x, p.y - owl.y);
    if (d < nearest) {
      nearest = d;
      watched = p;
    }
  }
  const dx = watched ? watched.x - owl.x : 0;
  const blinking = (ctx.nowMs + owl.seed * 977) % 4200 < 160;
  if (Math.abs(dx) > FRONT_CONE_PX) owl.facing = dx > 0 ? 'right' : 'left';
  owl.pose = blinking ? 'blink' : Math.abs(dx) > FRONT_CONE_PX ? 'side' : 'front';
}
