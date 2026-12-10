// Pure, Pixi-free puddles and the other things the wet does to open ground:
// 1. Puddle spots on the dirt paths and the low grass beside them, each filling and draining with the ground's soak
// 2. Ripples on a puddle from falling rain
// 3. Splashes when someone wades through one
// 4. Trees dripping onto the ground below after (and during) rain
// Deterministic and wall-clock driven. How big a puddle is comes from `puddleSize` in ./wetness.ts.

import { TILE_SIZE, type PlayerAction } from '@lofi/shared';
import type { CanopyAnchor } from './ambientFx';
import { classifyGroundSurface, type GroundMapData, type GroundViewRect } from './groundFx';
import { GID } from './starterMapData';
import { puddleSize } from './wetness';

export interface PuddleSite {
  /** World px centre of the puddle. */
  x: number;
  y: number;
  /** Full-size radii in px (wider than tall: the ground is seen at an angle). */
  rx: number;
  ry: number;
  /** 0..1: how soaked the ground must be before this spot holds water (low spots fill first). */
  threshold: number;
  seed: number;
}

function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Fewest px between two puddle centres, so they read as separate puddles. */
const MIN_SPACING_PX = 26;

/**
 * Pick where puddles can form: plenty on dirt and sand paths, and the odd low spot on the grass right beside a path.
 * Spots under props, trees and flowers are skipped. The same map always gives the same puddles.
 */
export function collectPuddleSites(map: GroundMapData): PuddleSite[] {
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const sites: PuddleSite[] = [];
  const isPath = (tx: number, ty: number) => {
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    const kind = classifyGroundSurface(map, tx * tw + tw / 2, ty * th + th / 2);
    return kind === 'dirt' || kind === 'sand';
  };
  for (let ty = 1; ty < map.height - 1; ty++) {
    for (let tx = 1; tx < map.width - 1; tx++) {
      const idx = ty * map.width + tx;
      if ((map.entities[idx] ?? 0) !== 0 || (map.canopy[idx] ?? 0) !== 0 || (map.decor[idx] ?? 0) === GID.FLOWER) continue;
      const kind = classifyGroundSurface(map, tx * tw + tw / 2, ty * th + th / 2);
      let chance = 0;
      if (kind === 'dirt' || kind === 'sand') chance = 0.3;
      else if ((kind === 'grass' || kind === 'grass_flowers') && (isPath(tx - 1, ty) || isPath(tx + 1, ty) || isPath(tx, ty - 1) || isPath(tx, ty + 1))) {
        chance = 0.07;
      }
      if (chance === 0 || hash(tx, ty, 4101) > chance) continue;
      const x = tx * tw + tw * (0.3 + hash(tx, ty, 4103) * 0.4);
      const y = ty * th + th * (0.35 + hash(tx, ty, 4105) * 0.35);
      if (sites.some((s) => Math.hypot(s.x - x, s.y - y) < MIN_SPACING_PX)) continue;
      const rx = 6 + Math.round(hash(tx, ty, 4107) * 5);
      sites.push({ x, y, rx, ry: Math.max(3, Math.round(rx * 0.45)), threshold: hash(tx, ty, 4109), seed: idx });
    }
  }
  return sites;
}

export interface PuddleState {
  site: PuddleSite;
  /** 0..1: how full it is right now. */
  size: number;
  /** Current radii in px. */
  rx: number;
  ry: number;
}

/** The puddles in `view` and how big each is at this puddle coverage (see `puddleCoverage`). Empty ones are left out. */
export function visiblePuddles(sites: readonly PuddleSite[], coverage: number, view: GroundViewRect): PuddleState[] {
  if (coverage <= 0) return [];
  const out: PuddleState[] = [];
  for (const site of sites) {
    if (site.x < view.x - 16 || site.x > view.x + view.w + 16 || site.y < view.y - 16 || site.y > view.y + view.h + 16) continue;
    const size = puddleSize(coverage, site.threshold);
    if (size <= 0.04) continue;
    out.push({ site, size, rx: Math.max(2, site.rx * (0.4 + 0.6 * size)), ry: Math.max(1, site.ry * (0.4 + 0.6 * size)) });
  }
  return out;
}

export interface PuddleRipple {
  x: number;
  y: number;
  rx: number;
  ry: number;
  /** 0..1 fade of the ring. */
  alpha: number;
}

/** Rings from raindrops landing in a puddle: a few at a time, each growing and fading, more in heavy rain. */
export function puddleRipples(puddles: readonly PuddleState[], rainIntensity: number, nowMs: number): PuddleRipple[] {
  if (rainIntensity <= 0.05) return [];
  const out: PuddleRipple[] = [];
  const RING_MS = 700;
  for (const p of puddles) {
    const rings = 1 + Math.round(rainIntensity * 2);
    for (let k = 0; k < rings; k++) {
      const period = RING_MS * (1.5 + hash(p.site.seed, k, 4111) * 1.5) / (0.5 + rainIntensity);
      const shifted = nowMs + hash(p.site.seed, k, 4113) * period * 3;
      const u = (((shifted % period) + period) % period) / RING_MS;
      if (u >= 1) continue;
      // each ring starts at its own spot inside the puddle
      const ox = (hash(p.site.seed, k + Math.floor(shifted / period), 4115) - 0.5) * p.rx * 0.9;
      const oy = (hash(p.site.seed, k + Math.floor(shifted / period), 4117) - 0.5) * p.ry * 0.9;
      out.push({ x: p.site.x + ox, y: p.site.y + oy, rx: 1 + u * Math.max(2, p.rx * 0.45), ry: 1 + u * Math.max(1, p.ry * 0.45), alpha: (1 - u) * 0.6 });
    }
  }
  return out;
}

export interface PuddlePlayer {
  x: number;
  y: number;
  speed: number;
  action: PlayerAction;
}

export interface WadeSplash {
  x: number;
  y: number;
  /** Droplet height above the water in px (0 on the water: a ripple ring instead). */
  lift: number;
  /** 0..1 */
  alpha: number;
  /** True for the flat ring on the water, false for a flying droplet. */
  ring: boolean;
}

/** Splashes round the feet of anyone moving through a puddle: droplets flung up and a ring spreading on the water. */
export function wadeSplashes(players: readonly PuddlePlayer[], puddles: readonly PuddleState[], nowMs: number): WadeSplash[] {
  const out: WadeSplash[] = [];
  for (const pl of players) {
    if (pl.speed < 8) continue;
    const inside = puddles.find((p) => {
      const dx = (pl.x - p.site.x) / (p.rx + 2), dy = (pl.y - p.site.y) / (p.ry + 2);
      return dx * dx + dy * dy <= 1;
    });
    if (!inside || inside.size < 0.25) continue;
    const STEP_MS = pl.speed > 60 ? 200 : 320;
    const u = (((nowMs % STEP_MS) + STEP_MS) % STEP_MS) / STEP_MS;
    const beat = Math.floor(nowMs / STEP_MS);
    out.push({ x: pl.x, y: pl.y, lift: 0, alpha: (1 - u) * 0.7, ring: true });
    for (let k = 0; k < 3; k++) {
      const side = (hash(beat, k, 4121) - 0.5) * 8;
      out.push({ x: pl.x + side * (0.4 + u), y: pl.y, lift: Math.sin(u * Math.PI) * (3 + hash(beat, k, 4123) * 4), alpha: 1 - u * 0.8, ring: false });
    }
  }
  return out;
}

export interface CanopyDrip {
  x: number;
  y: number;
  /** 'drop' falling from the leaves, 'splash' where it lands (frame 0 or 1). */
  kind: 'drop' | 'splash';
  frame: number;
  alpha: number;
}

const DRIP_FALL_MS = 420;
const DRIP_SPLASH_MS = 200;

/**
 * Drops from the crown of a tree onto the ground below, while it rains and for as long as the leaves stay wet.
 * Only some trees drip, more of them the wetter it is.
 */
export function sampleCanopyDrips(
  canopies: readonly CanopyAnchor[],
  soak: number,
  view: GroundViewRect,
  nowMs: number
): CanopyDrip[] {
  if (soak < 0.12) return [];
  const out: CanopyDrip[] = [];
  const margin = 64;
  for (const c of canopies) {
    if (c.x < view.x - margin || c.x > view.x + view.w + margin || c.y < view.y - margin || c.y > view.y + view.h + margin + c.crownRy) continue;
    if (hash(c.seed, 1, 4131) > Math.min(1, soak * 1.5)) continue;
    const period = (2400 + hash(c.seed, 2, 4133) * 2600) / (0.6 + soak);
    const shifted = nowMs + hash(c.seed, 3, 4135) * period;
    const cycle = Math.floor(shifted / period);
    const t = ((shifted % period) + period) % period;
    // where on the crown's lower edge this drip gathers, and where it lands
    const dx = (hash(c.seed, cycle, 4137) - 0.5) * c.crownRx * 1.5;
    const startY = c.y + c.crownRy * 0.75;
    const groundY = c.y + c.crownRy * 1.25 + 14;
    if (t < DRIP_FALL_MS) {
      const u = t / DRIP_FALL_MS;
      out.push({ x: c.x + dx, y: startY + (groundY - startY) * u * u, kind: 'drop', frame: 0, alpha: 0.9 });
    } else if (t < DRIP_FALL_MS + DRIP_SPLASH_MS) {
      const f = Math.floor(((t - DRIP_FALL_MS) / DRIP_SPLASH_MS) * 2);
      out.push({ x: c.x + dx, y: groundY, kind: 'splash', frame: Math.min(1, f), alpha: 0.8 });
    }
  }
  return out;
}
