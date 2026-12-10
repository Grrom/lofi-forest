// Pure sky effects driven by the shared weather signals (rain intensity, ground soak, time of day): the flash of lightning
// and the thunder that follows it, the rainbow after a shower, ground mist, drops on cabin windows and eaves, and how heavy
// the wet foliage hangs. No Pixi, all on wall-clock time, deterministic so every player sees the same storm.

import { groundWetness } from './wetness';

const smooth = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------------------------------- lightning

/** Strikes only come in a downpour. */
export const LIGHTNING_MIN_INTENSITY = 0.9;
const BUCKET_MS = 9000;
/** Chance a nine-second window holds a strike. */
const STRIKE_CHANCE = 0.55;
/** The sound takes this long to arrive, at most (distance of the strike). */
const MAX_THUNDER_DELAY_MS = 4200;
const FLASH_TOTAL_MS = 450;

export interface Strike {
  atMs: number;
  /** 0 = right overhead, 1 = far off: sets the delay and loudness of the thunder. */
  distance: number;
}

function strikeInBucket(bucket: number): Strike | null {
  if (hash(bucket, 1, 9001) > STRIKE_CHANCE) return null;
  return {
    atMs: bucket * BUCKET_MS + 800 + Math.floor(hash(bucket, 2, 9003) * (BUCKET_MS - 1800)),
    distance: hash(bucket, 5, 9009),
  };
}

/** Every strike whose moment falls in (fromMs, toMs] while the downpour is on at that moment. */
export function strikesBetween(fromMs: number, toMs: number, intensityAt: (ms: number) => number): Strike[] {
  const out: Strike[] = [];
  for (let b = Math.floor(fromMs / BUCKET_MS); b <= Math.floor(toMs / BUCKET_MS); b++) {
    const s = strikeInBucket(b);
    if (s && s.atMs > fromMs && s.atMs <= toMs && intensityAt(s.atMs) >= LIGHTNING_MIN_INTENSITY) out.push(s);
  }
  return out;
}

/** The flash's brightness over time since the strike: a sharp hit, a flicker, then a decay. */
export function flashEnvelope(ageMs: number): number {
  if (ageMs < 0 || ageMs >= FLASH_TOTAL_MS) return 0;
  if (ageMs < 60) return 1;
  if (ageMs < 110) return 0.2;
  if (ageMs < 170) return 0.75;
  const k = 1 - (ageMs - 170) / (FLASH_TOTAL_MS - 170);
  return 0.75 * k * k;
}

export interface LightningNow {
  /** Sky flash brightness, 0..1. There is only the flash of light, no bolt is drawn. */
  flash: number;
}

export function lightningNow(nowMs: number, intensityAt: (ms: number) => number): LightningNow {
  let flash = 0;
  for (const s of strikesBetween(nowMs - FLASH_TOTAL_MS, nowMs, intensityAt)) flash = Math.max(flash, flashEnvelope(nowMs - s.atMs));
  return { flash };
}

export interface ThunderEvent {
  /** When the sound reaches the listener. */
  arrivesAtMs: number;
  /** 0..1, louder the closer the strike. */
  loudness: number;
  /** Seconds of rumble. */
  rumbleSec: number;
}

/** Thunder that reaches the listener in (fromMs, toMs]: each strike's sound lags its flash by how far away it was. */
export function thunderBetween(fromMs: number, toMs: number, intensityAt: (ms: number) => number): ThunderEvent[] {
  const out: ThunderEvent[] = [];
  for (const s of strikesBetween(fromMs - MAX_THUNDER_DELAY_MS, toMs, intensityAt)) {
    const arrivesAtMs = s.atMs + 350 + Math.round(s.distance * MAX_THUNDER_DELAY_MS);
    if (arrivesAtMs > fromMs && arrivesAtMs <= toMs) {
      out.push({ arrivesAtMs, loudness: 1 - s.distance * 0.65, rumbleSec: 2.2 + (1 - s.distance) * 1.8 });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- rainbow

export interface RainbowInputs {
  soak: number;
  /** The rain's current strength, 0..1. */
  rainLevel: number;
  /** Ms since the rain stopped, or null if it is raining or has not rained. */
  sinceRainEndedMs: number | null;
  sunAboveHorizon: boolean;
  /** Strength of the sun, 0..1 (how clearly shadows fall). */
  sunStrength: number;
  isInterior: boolean;
}

/** A rainbow appears when the sun comes out on wet ground after rain, builds over some seconds, and fades as it dries. */
export function rainbowStrength(i: RainbowInputs): number {
  if (i.isInterior || !i.sunAboveHorizon || i.rainLevel > 0.05 || i.sinceRainEndedMs === null) return 0;
  const build = smooth(i.sinceRainEndedMs / 20_000);
  const wet = smooth((i.soak - 0.35) / 0.25);
  const sun = smooth((i.sunStrength - 0.3) / 0.3);
  return build * wet * sun;
}

// ---------------------------------------------------------------------------------------------------- mist

/** Mist hangs over wet ground, thickest in the cool low-sun hours and thinner under a high bright sun. */
export function mistStrength(soak: number, sunStrength: number, isInterior: boolean): number {
  if (isInterior) return 0;
  return smooth((soak - 0.3) / 0.45) * (1 - 0.6 * Math.max(0, Math.min(1, sunStrength)));
}

// ---------------------------------------------------------------------------------------------------- cabin windows

export interface WindowDrop {
  x: number;
  y: number;
  /** 'glass' beads slide down the pane; 'eave' drops fall from the roof edge above it. */
  kind: 'glass' | 'eave';
  alpha: number;
}

/**
 * Drops on a window at (x, y) (the middle of the pane): a few beads that creep down the glass, and drops that fall from
 * the eave above past it. How many there are follows how wet things are.
 */
export function windowDrops(x: number, y: number, seed: number, wetness: number, nowMs: number): WindowDrop[] {
  const out: WindowDrop[] = [];
  const w = Math.max(0, Math.min(1, wetness));
  if (w < 0.05) return out;
  const beads = w > 0.6 ? 3 : w > 0.3 ? 2 : 1;
  for (let k = 0; k < beads; k++) {
    const periodMs = 5200 + hash(seed, k, 9021) * 3000;
    const t = (((nowMs + hash(seed, k, 9023) * periodMs) % periodMs) + periodMs) % periodMs / periodMs;
    // a bead creeps, then slips quickly at the end
    const slide = t < 0.7 ? t / 0.7 * 0.35 : 0.35 + (t - 0.7) / 0.3 * 0.65;
    out.push({ x: x - 4 + k * 4 + Math.round(hash(seed, k, 9025) * 2), y: y - 6 + Math.round(slide * 12), kind: 'glass', alpha: 0.5 });
  }
  const dripEvery = 900 + (1 - w) * 2200;
  for (let k = 0; k < 2; k++) {
    const t = (((nowMs + hash(seed, k, 9027) * dripEvery) % dripEvery) + dripEvery) % dripEvery / dripEvery;
    if (t > 0.45) continue;
    const u = t / 0.45;
    out.push({ x: x - 5 + k * 10 + Math.round(hash(seed, k, 9029) * 2), y: y - 16 + Math.round(u * u * 20), kind: 'eave', alpha: 0.65 });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- heavy foliage

/** 0..1: how waterlogged the leaves and grass are. */
export function foliageHeaviness(soak: number): number {
  return groundWetness(soak);
}

/** Wet leaves hang heavy and sway slower: multiply the time per sway frame by this. */
export function heavySwayFactor(heaviness: number): number {
  return 1 + 0.5 * Math.max(0, Math.min(1, heaviness));
}

/** The darker, cooler multiply colour for wet leaves (white when dry), snapped so the sprite is not re-tinted every frame. */
export function heavyFoliageTint(heaviness: number): number {
  const k = Math.round(Math.max(0, Math.min(1, heaviness)) * 12) / 12;
  const lerp = (a: number, b: number) => Math.round(a + (b - a) * k);
  return (lerp(255, 178) << 16) | (lerp(255, 196) << 8) | lerp(255, 200);
}
