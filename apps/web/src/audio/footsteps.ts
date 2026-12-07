import type { AssetDef, FootstepSurface, PlayerAction } from '@lofi/shared';

/** Time between footfalls: half of the 8-frame walk and run cycles. */
export const WALK_STEP_MS = 360;
export const RUN_STEP_MS = 320;
/** A bigger move than this between two checks is a teleport or door, not a stride. */
const MAX_STRIDE_PX = 64;

interface SurfaceMap {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  ground: number[];
  decor: number[];
}

/** The surface under a world position; decor such as a rug covers the ground beneath it. */
export function surfaceAt(
  map: SurfaceMap,
  x: number,
  y: number,
  assets: readonly AssetDef[] | undefined
): FootstepSurface | null {
  const tx = Math.floor(x / map.tileWidth);
  const ty = Math.floor(y / map.tileHeight);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return null;

  const i = ty * map.width + tx;
  for (const gid of [map.decor[i], map.ground[i]]) {
    if (!gid) continue;
    const surface = assets?.find((a) => a.gid === gid)?.footstep;
    if (surface) return surface;
  }
  return null;
}

interface Walker {
  x: number;
  y: number;
  action: PlayerAction;
  /** When the current jump lands; it changes when one jump chains straight into the next. */
  jumpEndsAtMs?: number;
  /** Share of normal walking speed here; steps come that much further apart. */
  pace?: number;
}

export type Footfall = 'step' | 'land';

export const isAirborne = (action: PlayerAction) => action === 'jump' || action === 'runjump';

/** Decides, from successive wall-clock samples of the player, when a foot hits the ground, and how. */
export class FootstepTracker {
  private last: Walker | null = null;
  private nextStepMs = 0;

  public update({ x, y, action, jumpEndsAtMs, pace = 1 }: Walker, now: number): Footfall | null {
    const last = this.last;
    this.last = { x, y, action, jumpEndsAtMs };
    if (!last) return null;

    const distance = Math.hypot(x - last.x, y - last.y);
    if (distance > MAX_STRIDE_PX) return null;

    const landed =
      isAirborne(last.action) && (!isAirborne(action) || jumpEndsAtMs !== last.jumpEndsAtMs);
    if (landed) {
      this.nextStepMs = now + WALK_STEP_MS;
      return 'land';
    }
    if (isAirborne(action)) return null;

    // Keeping the cooldown while stopped means quick taps can't machine-gun
    if (distance === 0 || now < this.nextStepMs) return null;
    this.nextStepMs = now + (action === 'run' ? RUN_STEP_MS : WALK_STEP_MS) / pace;
    return 'step';
  }
}

/**
 * Decides when foliage underfoot rustles: on stepping into a slowing tile, and with every footfall inside one. `tile` is
 * the walker's tile index, `slowed` whether that tile slows them.
 */
export class RustleTracker {
  private lastTile: number | null = null;

  public update(tile: number, slowed: boolean, action: PlayerAction, footfall: Footfall | null): boolean {
    // in the air nothing is brushed; landing counts as arriving
    if (isAirborne(action)) {
      this.lastTile = null;
      return false;
    }
    const entered = tile !== this.lastTile;
    this.lastTile = tile;
    return slowed && (entered || footfall !== null);
  }
}
