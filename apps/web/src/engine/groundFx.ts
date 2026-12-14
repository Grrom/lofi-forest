// Pure, Pixi-free ground-life simulation:
// 1. Surface-aware footsteps, fading dirt/sand footprints, grass flecks & jump-landing bursts
// 2. Canopy-anchored falling leaves (fluttering down, resting on the ground, then fading)
// 3. Daytime drifting meadow dandelion seeds (calm ambient drift, no weather wind wave)
// Wall-clock Date.now() driven.

import { ART_PALETTE, PLAYER_JUMP_MS, TILE_SIZE, type PlayerAction } from '@lofi/shared';
import type { CanopyAnchor } from './ambientFx';
import { DEFAULT_WIND_PROFILE, evaluateWind, type WindProfile } from './wind';
import type { DayNightState } from './dayNight';
import { GID } from './starterMapData';

export type GroundSurfaceKind =
  | 'grass'
  | 'grass_flowers'
  | 'dirt'
  | 'sand'
  | 'wood'
  | 'stone'
  | 'water'
  | 'none';

export interface GroundMapData {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  ground: readonly number[];
  decor: readonly number[];
  entities: readonly number[];
  canopy: readonly number[];
}

export interface GroundPlayerSample {
  id: string;
  x: number;
  y: number;
  speed: number;
  action: PlayerAction;
  /** Wall-clock end timestamp of the current jump (bumps on every back-to-back hop). */
  jumpEndsAtMs?: number;
}

export interface FootstepMark {
  x: number;
  y: number;
  angle: number;
  color: number;
  alpha: number;
}

export interface GroundParticle {
  x: number;
  y: number;
  size: number;
  color: number;
  alpha: number;
  /** True when the particle should be drawn flat on the ground rather than airborne. */
  grounded: boolean;
}

export interface FallingLeafSample {
  x: number;
  y: number;
  color: number;
  shadeColor: number;
  alpha: number;
  flipped: boolean;
  settled: boolean;
}

export interface DandelionSeedSample {
  x: number;
  y: number;
  alpha: number;
  driftPhase: number;
}

export interface GroundViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const hex = (s: string) => parseInt(s.slice(1), 16);

const COLORS = {
  dirtShadow: hex(ART_PALETTE.dirt.shadow),
  dirtDeep: hex(ART_PALETTE.dirt.deep),
  dirtMid: hex(ART_PALETTE.dirt.mid),
  dirtHighlight: hex(ART_PALETTE.dirt.highlight),
  grassHighlight: hex(ART_PALETTE.grass.highlight),
  grassMid: hex(ART_PALETTE.grass.mid),
  grassShadow: hex(ART_PALETTE.grass.shadow),
  foliageHighlight: hex(ART_PALETTE.foliage.highlight),
  foliageMid: hex(ART_PALETTE.foliage.mid),
  foliageShadow: hex(ART_PALETTE.foliage.shadow),
  woodHighlight: hex(ART_PALETTE.pubWood.highlight),
  stoneHighlight: hex(ART_PALETTE.stone.highlight),
  cream: hex(ART_PALETTE.swatch.cream),
  mustard: hex(ART_PALETTE.swatch.mustard),
  rust: hex(ART_PALETTE.swatch.rust),
  brickHighlight: hex(ART_PALETTE.brick.highlight),
} as const;

const LEAF_PALETTE: ReadonlyArray<readonly [number, number]> = [
  [COLORS.foliageHighlight, COLORS.foliageMid],
  [COLORS.foliageMid, COLORS.foliageShadow],
  [COLORS.mustard, COLORS.rust],
  [COLORS.rust, COLORS.dirtDeep],
];

const PETAL_COLORS = [COLORS.cream, COLORS.mustard, COLORS.brickHighlight] as const;

/** Deterministic 0..1 hash. */
function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Classify the ground surface beneath world coordinate (worldX, worldY). */
export function classifyGroundSurface(
  map: GroundMapData,
  worldX: number,
  worldY: number
): GroundSurfaceKind {
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const tx = Math.floor(worldX / tw);
  const ty = Math.floor(worldY / th);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 'none';

  const idx = ty * map.width + tx;
  const dec = map.decor[idx] ?? 0;
  if (dec === GID.STEPPING_STONE) return 'stone';
  if (dec === GID.FLOWER) return 'grass_flowers';

  const g = map.ground[idx] ?? 0;
  switch (g) {
    case GID.DIRT_PATH:
      return 'dirt';
    case GID.SAND_PATH:
      return 'sand';
    case GID.PIER_PLANKS:
    case GID.WOODEN_FLOOR:
      return 'wood';
    case GID.GRASS_1:
      return 'grass_flowers';
    case GID.GRASS_0:
      return 'grass';
    case GID.WATER_0:
    case GID.WATER_1:
      return 'water';
    default:
      return 'none';
  }
}

/**
 * What the ground under a tile is made of for the purpose of wetting it: the tile itself, never what lies on top of it.
 * (A stepping stone or flower sits on grass or dirt, and that tile soaks and darkens like its neighbours.)
 */
export function wetGroundKind(map: GroundMapData, tx: number, ty: number): 'grass' | 'dirt' | null {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return null;
  switch (map.ground[ty * map.width + tx] ?? 0) {
    case GID.GRASS_0:
    case GID.GRASS_1:
      return 'grass';
    case GID.DIRT_PATH:
    case GID.SAND_PATH:
      return 'dirt';
    default:
      return null;
  }
}

interface ActiveFootprint {
  x: number;
  y: number;
  angle: number;
  color: number;
  bornAtMs: number;
  lifeMs: number;
  baseAlpha: number;
}

interface ActiveParticle {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  color: number;
  bornAtMs: number;
  lifeMs: number;
  baseAlpha: number;
  grounded: boolean;
}

interface PlayerFootTracker {
  lastX: number;
  lastY: number;
  distAccum: number;
  stepCount: number;
  wasAirborne: boolean;
  lastJumpEndsAtMs: number;
  airborneCycleStartMs: number;
  lastSeenMs: number;
}

const FOOTPRINT_LIFE_MS = 2600;
const STEP_STRIDE_WALK_PX = 14;
const STEP_STRIDE_RUN_PX = 11;
const MAX_FOOTPRINTS = 64;
const MAX_PARTICLES = 96;

/**
 * Tracks player footsteps & jump landings on wall-clock time and emits
 * surface-aware footprints, dust puffs, and grass/petal flecks.
 */
export class GroundFootstepSystem {
  private readonly trackers = new Map<string, PlayerFootTracker>();
  private readonly footprints: ActiveFootprint[] = [];
  private readonly particles: ActiveParticle[] = [];
  private seedCounter = 1;

  private nextRand(): number {
    this.seedCounter = (this.seedCounter + 1) | 0;
    return hash(this.seedCounter, 97, 311);
  }

  public update(
    players: readonly GroundPlayerSample[],
    map: GroundMapData,
    nowMs: number,
    reducedMotion = false
  ): { footprints: FootstepMark[]; particles: GroundParticle[] } {
    if (!reducedMotion) {
      for (const p of players) {
        const airborne = p.action === 'jump' || p.action === 'runjump';
        let tr = this.trackers.get(p.id);
        if (!tr) {
          tr = {
            lastX: p.x,
            lastY: p.y,
            distAccum: 0,
            stepCount: 0,
            wasAirborne: airborne,
            lastJumpEndsAtMs: p.jumpEndsAtMs ?? 0,
            airborneCycleStartMs: airborne ? nowMs : 0,
            lastSeenMs: nowMs,
          };
          this.trackers.set(p.id, tr);
          continue;
        }

        const dx = p.x - tr.lastX;
        const dy = p.y - tr.lastY;
        const dist = Math.hypot(dx, dy);

        // Teleport / map-switch guard
        if (dist > 96) {
          tr.lastX = p.x;
          tr.lastY = p.y;
          tr.distAccum = 0;
          tr.wasAirborne = airborne;
          tr.lastJumpEndsAtMs = p.jumpEndsAtMs ?? 0;
          tr.airborneCycleStartMs = airborne ? nowMs : 0;
          tr.lastSeenMs = nowMs;
          continue;
        }

        const surface = classifyGroundSurface(map, p.x, p.y);

        // Detect both final landings (airborne -> grounded) and back-to-back continuous jump landings
        // (LocalPlayer keeps action='jump'/'runjump' continuously while bumping jumpEndsAtMs each hop).
        const rejumpedLocal =
          airborne &&
          tr.wasAirborne &&
          p.jumpEndsAtMs !== undefined &&
          tr.lastJumpEndsAtMs > 0 &&
          p.jumpEndsAtMs > tr.lastJumpEndsAtMs;
        const rejumpedRemote =
          airborne &&
          tr.wasAirborne &&
          p.jumpEndsAtMs === undefined &&
          tr.airborneCycleStartMs > 0 &&
          nowMs - tr.airborneCycleStartMs >= PLAYER_JUMP_MS;

        if ((tr.wasAirborne && !airborne) || rejumpedLocal || rejumpedRemote) {
          this.emitLanding(p.x, p.y, surface, nowMs);
          tr.distAccum = 0;
          if (airborne) tr.airborneCycleStartMs = nowMs;
        } else if (!airborne && p.action !== 'sit' && p.action !== 'sleep' && dist > 0.25) {
          tr.distAccum += dist;
          const isRunning = p.action === 'run' || p.speed >= 78;
          const stride = isRunning ? STEP_STRIDE_RUN_PX : STEP_STRIDE_WALK_PX;
          if (tr.distAccum >= stride) {
            tr.distAccum %= stride;
            tr.stepCount += 1;
            const dirAngle = Math.atan2(dy, dx);
            this.emitStep(p.x, p.y, dirAngle, tr.stepCount, isRunning, surface, nowMs);
          }
        }

        if (!tr.wasAirborne && airborne) {
          tr.airborneCycleStartMs = nowMs;
        } else if (!airborne) {
          tr.airborneCycleStartMs = 0;
        }
        tr.lastX = p.x;
        tr.lastY = p.y;
        tr.wasAirborne = airborne;
        tr.lastJumpEndsAtMs = p.jumpEndsAtMs ?? tr.lastJumpEndsAtMs;
        tr.lastSeenMs = nowMs;
      }

      // Drop stale trackers
      for (const [id, tr] of this.trackers) {
        if (nowMs - tr.lastSeenMs > 5000) this.trackers.delete(id);
      }
    }

    // Prune & evaluate active footprints
    const outFootprints: FootstepMark[] = [];
    for (let i = this.footprints.length - 1; i >= 0; i--) {
      const fp = this.footprints[i]!;
      const age = nowMs - fp.bornAtMs;
      if (age < 0 || age >= fp.lifeMs) {
        this.footprints.splice(i, 1);
        continue;
      }
      const t = age / fp.lifeMs;
      const fade = t < 0.15 ? 1 : 1 - (t - 0.15) / 0.85;
      outFootprints.push({
        x: fp.x,
        y: fp.y,
        angle: fp.angle,
        color: fp.color,
        alpha: fp.baseAlpha * fade,
      });
    }

    // Prune & evaluate active particles
    const outParticles: GroundParticle[] = [];
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i]!;
      const age = nowMs - pt.bornAtMs;
      if (age < 0 || age >= pt.lifeMs) {
        this.particles.splice(i, 1);
        continue;
      }
      const sec = age / 1000;
      const t = age / pt.lifeMs;
      const x = pt.x0 + pt.vx * sec;
      const y = pt.y0 + pt.vy * sec + 0.5 * pt.gravity * sec * sec;
      const fade = t < 0.25 ? 1 : 1 - (t - 0.25) / 0.75;
      outParticles.push({
        x,
        y,
        size: pt.size,
        color: pt.color,
        alpha: pt.baseAlpha * fade,
        grounded: pt.grounded,
      });
    }

    return { footprints: outFootprints, particles: outParticles };
  }

  private pushFootprint(fp: ActiveFootprint): void {
    if (this.footprints.length >= MAX_FOOTPRINTS) this.footprints.shift();
    this.footprints.push(fp);
  }

  private pushParticle(pt: ActiveParticle): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push(pt);
  }

  private emitStep(
    x: number,
    y: number,
    dirAngle: number,
    stepCount: number,
    isRunning: boolean,
    surface: GroundSurfaceKind,
    nowMs: number
  ): void {
    const side = stepCount % 2 === 0 ? 1 : -1;
    const perpX = -Math.sin(dirAngle) * 2.4 * side;
    const perpY = Math.cos(dirAngle) * 1.6 * side;
    const fx = x + perpX;
    const fy = y - 1 + perpY;

    if (surface === 'dirt' || surface === 'sand') {
      this.pushFootprint({
        x: fx,
        y: fy,
        angle: dirAngle,
        color: surface === 'sand' ? COLORS.dirtShadow : COLORS.dirtDeep,
        bornAtMs: nowMs,
        lifeMs: FOOTPRINT_LIFE_MS,
        baseAlpha: surface === 'sand' ? 0.34 : 0.28,
      });

      const puffCount = isRunning ? 2 : 1;
      for (let i = 0; i < puffCount; i++) {
        const backX = -Math.cos(dirAngle) * (8 + this.nextRand() * 10);
        const backY = -Math.sin(dirAngle) * (5 + this.nextRand() * 7) - (10 + this.nextRand() * 8);
        this.pushParticle({
          x0: fx + (this.nextRand() - 0.5) * 3,
          y0: fy,
          vx: backX + (this.nextRand() - 0.5) * 8,
          vy: backY,
          gravity: 22,
          size: isRunning && i === 0 ? 2 : 1.5,
          color: surface === 'sand' ? COLORS.cream : i === 0 ? COLORS.dirtHighlight : COLORS.dirtMid,
          bornAtMs: nowMs,
          lifeMs: isRunning ? 420 : 340,
          baseAlpha: isRunning ? 0.72 : 0.52,
          grounded: false,
        });
      }
      return;
    }

    if (surface === 'grass' || surface === 'grass_flowers') {
      if (!isRunning && stepCount % 2 !== 0) return;
      const count = isRunning ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const isPetal = surface === 'grass_flowers' && i === count - 1 && this.nextRand() < 0.65;
        const color = isPetal
          ? PETAL_COLORS[Math.floor(this.nextRand() * PETAL_COLORS.length)]!
          : this.nextRand() < 0.6
            ? COLORS.grassHighlight
            : COLORS.grassMid;
        this.pushParticle({
          x0: fx + (this.nextRand() - 0.5) * 4,
          y0: fy,
          vx: -Math.cos(dirAngle) * (6 + this.nextRand() * 8) + (this.nextRand() - 0.5) * 14,
          vy: -(16 + this.nextRand() * 12),
          gravity: isPetal ? 28 : 58,
          size: isPetal ? 2 : 1.5,
          color,
          bornAtMs: nowMs,
          lifeMs: isPetal ? 620 : 420,
          baseAlpha: isRunning ? 0.85 : 0.65,
          grounded: false,
        });
      }
      return;
    }

    if ((surface === 'wood' || surface === 'stone') && isRunning && stepCount % 2 === 0) {
      this.pushParticle({
        x0: fx,
        y0: fy,
        vx: -Math.cos(dirAngle) * 7 + (this.nextRand() - 0.5) * 6,
        vy: -(8 + this.nextRand() * 6),
        gravity: 16,
        size: 1.5,
        color: surface === 'wood' ? COLORS.woodHighlight : COLORS.stoneHighlight,
        bornAtMs: nowMs,
        lifeMs: 320,
        baseAlpha: 0.45,
        grounded: false,
      });
    }
  }

  private emitLanding(
    x: number,
    y: number,
    surface: GroundSurfaceKind,
    nowMs: number
  ): void {
    if (surface === 'none' || surface === 'water') return;

    if (surface === 'dirt' || surface === 'sand') {
      for (const sx of [-2.8, 2.8]) {
        this.pushFootprint({
          x: x + sx,
          y: y - 1,
          angle: 0,
          color: surface === 'sand' ? COLORS.dirtShadow : COLORS.dirtDeep,
          bornAtMs: nowMs,
          lifeMs: FOOTPRINT_LIFE_MS + 400,
          baseAlpha: 0.36,
        });
      }
    }

    const count = surface === 'dirt' || surface === 'sand' ? 6 : surface === 'grass' || surface === 'grass_flowers' ? 5 : 3;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (this.nextRand() - 0.5) * 0.45;
      const spd = 12 + this.nextRand() * 14;
      let color: number = COLORS.dirtHighlight;
      let gravity = 32;
      if (surface === 'sand') {
        color = i % 2 === 0 ? COLORS.cream : COLORS.dirtHighlight;
      } else if (surface === 'dirt') {
        color = i % 2 === 0 ? COLORS.dirtHighlight : COLORS.dirtMid;
      } else if (surface === 'grass' || surface === 'grass_flowers') {
        if (surface === 'grass_flowers' && i < 2) {
          color = PETAL_COLORS[i % PETAL_COLORS.length]!;
          gravity = 26;
        } else {
          color = i % 2 === 0 ? COLORS.grassHighlight : COLORS.grassMid;
          gravity = 56;
        }
      } else {
        color = surface === 'wood' ? COLORS.woodHighlight : COLORS.stoneHighlight;
        gravity = 20;
      }

      this.pushParticle({
        x0: x + Math.cos(a) * 3,
        y0: y - 1 + Math.sin(a) * 1.5,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.4 - (12 + this.nextRand() * 10),
        gravity,
        size: i % 2 === 0 ? 2 : 1.5,
        color,
        bornAtMs: nowMs,
        lifeMs: 420 + Math.round(this.nextRand() * 200),
        baseAlpha: 0.78,
        grounded: false,
      });
    }
  }

  public clear(): void {
    this.trackers.clear();
    this.footprints.length = 0;
    this.particles.length = 0;
  }
}

export interface MeadowSeedAnchor {
  x: number;
  y: number;
  seed: number;
}

/** Collect sparse open-meadow anchor coordinates for daytime drifting dandelion seeds. */
export function collectMeadowSeedAnchors(map: GroundMapData): MeadowSeedAnchor[] {
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const anchors: MeadowSeedAnchor[] = [];
  for (let ty = 1; ty < map.height - 1; ty += 3) {
    for (let tx = 1; tx < map.width - 1; tx += 3) {
      const idx = ty * map.width + tx;
      const g = map.ground[idx] ?? 0;
      if (g !== GID.GRASS_0 && g !== GID.GRASS_1) continue;
      if ((map.entities[idx] ?? 0) > 0 || (map.canopy[idx] ?? 0) > 0) continue;
      if (hash(tx, ty, 821) > 0.42) continue;
      anchors.push({
        x: (tx + 0.5) * tw,
        y: (ty + 0.5) * th,
        seed: tx * 131 + ty * 37 + 11,
      });
    }
  }
  return anchors;
}

/**
 * Sample wall-clock deterministic falling tree leaves (which settle briefly on the ground
 * before fading) and gentle daytime drifting dandelion seeds over open meadow.
 */
export function sampleGroundDrift(
  canopies: readonly CanopyAnchor[],
  meadowAnchors: readonly MeadowSeedAnchor[],
  dayNight: DayNightState,
  isRaining: boolean,
  isInterior: boolean,
  view: GroundViewRect,
  nowMs: number,
  reducedMotion = false,
  windProfile: WindProfile = DEFAULT_WIND_PROFILE
): { leaves: FallingLeafSample[]; seeds: DandelionSeedSample[] } {
  if (isInterior || reducedMotion) {
    return { leaves: [], seeds: [] };
  }

  const leaves: FallingLeafSample[] = [];
  const margin = 96;
  const minX = view.x - margin;
  const maxX = view.x + view.w + margin;
  const minY = view.y - margin;
  const maxY = view.y + view.h + margin;

  // 1. Gently fluttering canopy leaves that land and rest briefly on the ground
  const leafVisibility = isRaining ? 0.55 : 0.92;
  for (let i = 0; i < canopies.length; i++) {
    const c = canopies[i]!;
    if (c.x < minX || c.x > maxX || c.y < minY || c.y > maxY) continue;

    const w = evaluateWind(nowMs, c.x, windProfile, false);
    // Baseline calm share always sheds on a slow cycle; a gust widens that share continuously (w.level 0..2,
    // w.gust 0..1) so more canopies join in and shed faster as the gust builds, with no fixed on/off split.
    const treeRoll = hash(Math.round(c.x), Math.round(c.y), 907);
    const neverSheds = treeRoll > 0.88;
    if (neverSheds) continue;
    const calmShare = 0.52;
    const gustShare = (0.88 - calmShare) * Math.max(w.gust, w.level / 2);
    const isGustRecruit = treeRoll > calmShare;
    if (isGustRecruit && treeRoll > calmShare + gustShare) continue;

    const cycleMs = isGustRecruit
      ? 5200 + Math.round(hash(i, 3, 911) * 2600)
      : 9500 + Math.round(hash(i, 3, 911) * 5500);
    const phaseMs = Math.round(hash(i, 7, 919) * cycleMs);
    const shifted = nowMs + phaseMs;
    const cycleIndex = Math.floor(shifted / cycleMs);
    const u = (((shifted % cycleMs) + cycleMs) % cycleMs) / cycleMs;

    if (u > 0.72) continue;
    const p = u / 0.72; // 0..1

    // Sample peak gust across this leaf's airborne window (0..0.40 of cycle) so it lands smoothly where the breeze carried it
    const dropStartMs = cycleIndex * cycleMs - phaseMs;
    const fallGust = Math.max(
      evaluateWind(dropStartMs + cycleMs * 0.08, c.x, windProfile, false).gust,
      evaluateWind(dropStartMs + cycleMs * 0.22, c.x, windProfile, false).gust,
      evaluateWind(dropStartMs + cycleMs * 0.38, c.x, windProfile, false).gust
    );

    const startX = c.x + (hash(i, cycleIndex, 929) - 0.5) * 26;
    const startY = c.y - 26 - hash(i, cycleIndex, 937) * 14;
    const landX = startX + (hash(i, cycleIndex, 941) - 0.32) * 24 + fallGust * (26 + hash(i, cycleIndex, 939) * 16);
    const landY = c.y + 8 + hash(i, cycleIndex, 947) * 16;

    const palIdx = Math.floor(hash(i, cycleIndex, 953) * LEAF_PALETTE.length);
    const [color, shadeColor] = LEAF_PALETTE[palIdx]!;

    let x: number;
    let y: number;
    let alpha: number;
    let settled = false;
    let flipped = false;

    if (p < 0.56) {
      // Falling gently with figure-8 horizontal sway
      const fallT = p / 0.56;
      const ease = fallT * (0.85 + 0.15 * fallT);
      const sway = Math.sin(fallT * Math.PI * 3.2 + hash(i, cycleIndex, 967) * Math.PI * 2) * (1 - fallT * 0.65) * 6.5;
      x = startX + (landX - startX) * ease + sway;
      y = startY + (landY - startY) * ease + Math.cos(fallT * Math.PI * 6.4) * 1.1;
      alpha = (fallT < 0.12 ? fallT / 0.12 : 1) * leafVisibility;
      flipped = Math.sin(fallT * Math.PI * 4.5 + i) > 0;
    } else if (p < 0.84) {
      // Resting peacefully on the ground tile
      x = landX;
      y = landY;
      alpha = 0.85 * leafVisibility;
      settled = true;
      flipped = hash(i, cycleIndex, 971) > 0.5;
    } else {
      // Fading out cleanly on the ground
      const fadeT = (p - 0.84) / 0.16;
      x = landX;
      y = landY;
      alpha = 0.85 * (1 - fadeT) * leafVisibility;
      settled = true;
      flipped = hash(i, cycleIndex, 971) > 0.5;
    }

    if (alpha > 0.03) {
      leaves.push({ x, y, color, shadeColor, alpha, flipped, settled });
    }
  }

  // 2. Daytime drifting dandelion seeds over open meadow (none at night or during rain)
  const seeds: DandelionSeedSample[] = [];
  const dayFactor =
    isRaining || !dayNight.sun.aboveHorizon
      ? 0
      : Math.max(0, Math.min(1, (1 - dayNight.fireflyAlpha * 1.4) * (0.4 + 0.6 * dayNight.sun.shadowStrength)));

  if (dayFactor > 0.08) {
    for (let i = 0; i < meadowAnchors.length; i++) {
      const a = meadowAnchors[i]!;
      if (a.x < minX - 24 || a.x > maxX + 24 || a.y < minY - 24 || a.y > maxY + 24) continue;

      const w = evaluateWind(nowMs, a.x, windProfile, false);
      const cycleMs = 11000 + Math.round(hash(a.seed, 11, 983) * 6000);
      const phaseMs = Math.round(hash(a.seed, 13, 991) * cycleMs);
      const shifted = nowMs + phaseMs;
      const cycleIndex = Math.floor(shifted / cycleMs);
      const t = (((shifted % cycleMs) + cycleMs) % cycleMs) / cycleMs;

      const driftX = (t - 0.5) * 44 + w.gust * t * 30;
      const liftY = -8 - t * 18 + Math.sin(t * Math.PI * 3.5 + hash(a.seed, cycleIndex, 997) * 6.28) * 4.5;
      const x = a.x + driftX;
      const y = a.y + liftY;
      const envelope = Math.sin(t * Math.PI);
      const alpha = envelope * 0.72 * dayFactor;
      if (alpha > 0.04) {
        seeds.push({
          x,
          y,
          alpha,
          driftPhase: t * Math.PI * 2 + a.seed,
        });
      }
    }
  }

  return { leaves, seeds };
}
