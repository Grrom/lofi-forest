import type { FootstepSurface } from '@lofi/shared';

export interface SynthHandle {
  stop: () => void;
}

/**
 * Generates a brown noise AudioBuffer using a leaky integrator on white noise.
 */
export function createBrownNoiseBuffer(
  ctx: AudioContext,
  durationSec = 3
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const bufferSize = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
  const data = buffer.getChannelData(0);
  let lastOut = 0.0;
  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1;
    lastOut = (lastOut + 0.02 * white) / 1.02;
    data[i] = Math.max(-1, Math.min(1, lastOut * 3.5));
  }
  return buffer;
}

/**
 * Generates a vinyl crackle AudioBuffer using sparse impulses shaped by
 * a high-pass filter and a gentle low-pass filter for warmth.
 */
export function createCrackleBuffer(
  ctx: AudioContext,
  durationSec = 4
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const bufferSize = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
  const data = buffer.getChannelData(0);

  // Sparse vinyl pops (~18 pops/sec) plus very subtle dust micro-ticks
  const popProb = 18 / sampleRate;
  const dustProb = 60 / sampleRate;
  let hasImpulse = false;

  for (let i = 0; i < bufferSize; i++) {
    const r = Math.random();
    if (r < popProb) {
      const sign = Math.random() < 0.5 ? -1 : 1;
      data[i] = sign * (0.35 + Math.random() * 0.55);
      hasImpulse = true;
    } else if (r < popProb + dustProb) {
      const sign = Math.random() < 0.5 ? -1 : 1;
      data[i] = sign * (0.04 + Math.random() * 0.12);
      hasImpulse = true;
    }
  }

  // Guarantee non-silent output even on very short requested buffer lengths
  if (!hasImpulse) {
    data[Math.floor(bufferSize / 2)] = 0.7;
  }

  // 1-pole high-pass (~900 Hz) followed by gentle 1-pole low-pass (~4500 Hz) for warmth
  const dt = 1 / sampleRate;
  const rcHp = 1 / (2 * Math.PI * 900);
  const alphaHp = rcHp / (rcHp + dt);
  const rcLp = 1 / (2 * Math.PI * 4500);
  const alphaLp = dt / (rcLp + dt);

  let prevX = 0;
  let hpOut = 0;
  let lpOut = 0;
  for (let i = 0; i < bufferSize; i++) {
    const x = data[i];
    hpOut = alphaHp * (hpOut + x - prevX);
    prevX = x;
    lpOut = lpOut + alphaLp * (hpOut - lpOut);
    data[i] = Math.max(-1, Math.min(1, lpOut));
  }

  return buffer;
}

/**
 * Generates an unintelligible room walla / murmur AudioBuffer using band-passed
 * noise with slow amplitude modulation whose depth scales with `liveliness` in [0, 1].
 * Higher liveliness suits lively pubs; lower liveliness suits quiet cafes.
 */
export function createWallaBuffer(
  ctx: AudioContext,
  liveliness = 0.5,
  durationSec = 4
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const bufferSize = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
  const data = buffer.getChannelData(0);

  const clampedLiveliness = Number.isFinite(liveliness)
    ? Math.max(0, Math.min(1, liveliness))
    : 0.5;

  // Biquad band-pass centered around 650 Hz (Q = 1.2) for warm, unintelligible vocal murmur
  const centerHz = Math.min(650, sampleRate * 0.4);
  const q = 1.2;
  const w0 = (2 * Math.PI * centerHz) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w0)) / a0;
  const a2 = (1 - alpha) / a0;

  // Loop-aligned slow LFO cycles so modulation loops cleanly and scales depth with liveliness
  const effectiveDur = bufferSize / sampleRate;
  const c1 = Math.max(1, Math.round(0.5 * effectiveDur));
  const c2 = Math.max(2, Math.round(1.25 * effectiveDur));
  const c3 = Math.max(3, Math.round(2.25 * effectiveDur));
  const depth = 0.1 + 0.7 * clampedLiveliness;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let maxAbs = 0;

  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1;
    const bp = b0 * white + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = white;
    y2 = y1;
    y1 = bp;

    const phase = i / bufferSize;
    const mod =
      0.55 * Math.sin(2 * Math.PI * c1 * phase) +
      0.30 * Math.sin(2 * Math.PI * c2 * phase + 1.1) +
      0.15 * Math.sin(2 * Math.PI * c3 * phase + 2.3);
    const envelope = 0.55 * (1 + depth * mod);

    const sample = Math.max(-1, Math.min(1, bp * 3.0 * envelope));
    data[i] = sample;
    const abs = Math.abs(sample);
    if (abs > maxAbs) maxAbs = abs;
  }

  // Safety guarantee against all-zero degenerate edge cases
  if (maxAbs === 0) {
    data[0] = 0.1;
  }

  return buffer;
}

/**
 * Generates a seamless procedural forest-wind AudioBuffer:
 * 1. Airy low-mid breeze whoosh using a swept resonant band-pass filter whose cutoff rises and falls with slow gusts.
 * 2. Soft high-mid canopy leaf shimmer trailing slightly behind each gust crest.
 * All modulation cycles are whole integers over the buffer so looping has zero seam or click.
 */
export function createWindBuffer(
  ctx: AudioContext,
  durationSec = 8
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const bufferSize = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
  const data = buffer.getChannelData(0);

  const effectiveDur = bufferSize / sampleRate;
  const c1 = Math.max(1, Math.round(0.25 * effectiveDur));
  const c2 = Math.max(2, Math.round(0.625 * effectiveDur));
  const c3 = Math.max(3, Math.round(1.125 * effectiveDur));

  const dt = 1 / sampleRate;
  const rcLeafHp = 1 / (2 * Math.PI * 1350);
  const alphaLeafHp = rcLeafHp / (rcLeafHp + dt);
  const alphaLeafLp = dt / (1 / (2 * Math.PI * 4400) + dt);

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let prevWhite = 0;
  let leafHp = 0;
  let leafLp = 0;
  let maxAbs = 0;

  let b0 = 0;
  let b2 = 0;
  let a1 = 0;
  let a2 = 0;

  for (let i = 0; i < bufferSize; i++) {
    const phase = (2 * Math.PI * i) / bufferSize;
    const gustRaw =
      0.55 * Math.sin(c1 * phase) +
      0.30 * Math.sin(c2 * phase + 0.9) +
      0.15 * Math.sin(c3 * phase + 2.1); // [-1, 1]
    const gust01 = Math.max(0, Math.min(1, 0.5 + 0.5 * gustRaw));

    // Update biquad band-pass coefficients every 32 samples as the gust sweeps 240..620 Hz
    if ((i & 31) === 0) {
      const centerHz = Math.min(240 + 380 * gust01, sampleRate * 0.4);
      const q = 1.65;
      const w0 = (2 * Math.PI * centerHz) / sampleRate;
      const alpha = Math.sin(w0) / (2 * q);
      const a0 = 1 + alpha;
      b0 = alpha / a0;
      b2 = -alpha / a0;
      a1 = (-2 * Math.cos(w0)) / a0;
      a2 = (1 - alpha) / a0;
    }

    const white = Math.random() * 2 - 1;
    const whoosh = b0 * white + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = white;
    y2 = y1;
    y1 = whoosh;

    // Distant canopy leaf shimmer lags slightly behind the main air gust
    leafHp = alphaLeafHp * (leafHp + white - prevWhite);
    prevWhite = white;
    leafLp += alphaLeafLp * (leafHp - leafLp);
    const leafGust =
      0.42 +
      0.38 * Math.sin(c1 * phase - 0.45) +
      0.20 * Math.sin(c3 * phase + 1.4);

    const airEnv = 0.28 + 0.72 * Math.pow(gust01, 1.25);
    const sample = Math.max(
      -1,
      Math.min(1, whoosh * 2.35 * airEnv + leafLp * Math.max(0, leafGust) * 0.24)
    );
    data[i] = sample;
    const abs = Math.abs(sample);
    if (abs > maxAbs) maxAbs = abs;
  }

  if (maxAbs === 0) {
    data[0] = 0.1;
  }

  return buffer;
}

/**
 * Generates a soft leaf-rustle AudioBuffer: band-limited noise that swells in slow gusts.
 * Gust cycles are whole numbers per buffer so the loop has no seam.
 */
export function createRustleBuffer(
  ctx: AudioContext,
  durationSec = 6
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const bufferSize = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
  const data = buffer.getChannelData(0);

  // 1-pole high-pass (~1500 Hz) and low-pass (~6000 Hz)
  const dt = 1 / sampleRate;
  const rcHp = 1 / (2 * Math.PI * 1500);
  const alphaHp = rcHp / (rcHp + dt);
  const alphaLp = dt / (1 / (2 * Math.PI * 6000) + dt);

  let prevX = 0;
  let hp = 0;
  let lp = 0;
  for (let i = 0; i < bufferSize; i++) {
    const x = Math.random() * 2 - 1;
    hp = alphaHp * (hp + x - prevX);
    prevX = x;
    lp += alphaLp * (hp - lp);
    const phase = (2 * Math.PI * i) / bufferSize;
    const gust = 0.5 + 0.3 * Math.sin(2 * phase) + 0.2 * Math.sin(5 * phase + 1.3);
    data[i] = Math.max(-1, Math.min(1, lp * gust * 0.8));
  }

  return buffer;
}

/** One brush through a bush: a short burst of crackly, leaf-bright noise that swells and dies away. */
export function createBushRustleBuffer(ctx: AudioContext, durationSec = 0.28): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const size = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, size, sampleRate);
  const data = buffer.getChannelData(0);

  const dt = 1 / sampleRate;
  const alpha = (hz: number) => dt / (1 / (2 * Math.PI * hz) + dt);
  const highAlpha = alpha(6500), lowAlpha = alpha(1800);
  let upper = 0, lower = 0, crackle = 1;
  for (let i = 0; i < size; i++) {
    if (i % 96 === 0) crackle = 0.25 + 0.75 * Math.random() ** 2;
    const white = Math.random() * 2 - 1;
    upper += highAlpha * (white - upper);
    lower += lowAlpha * (white - lower);
    const envelope = Math.sin(Math.PI * (i / size)) ** 1.5;
    data[i] = Math.max(-1, Math.min(1, (upper - lower) * crackle * envelope * 0.9));
  }
  return buffer;
}

/**
 * Thunder: a soft low boom, then a deep rumble that rolls in swells and dies off. Noise through steep (cascaded) low-passes
 * so no hiss gets through, and soft-limited rather than clamped, since clipping crackles.
 */
export function createThunderBuffer(ctx: AudioContext, durationSec = 3.5): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const size = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, size, sampleRate);
  const data = buffer.getChannelData(0);

  const dt = 1 / sampleRate;
  const alpha = (hz: number) => dt / (1 / (2 * Math.PI * hz) + dt);
  const rumbleAlpha = alpha(230), boomAlpha = alpha(450);
  const swellA = 1 + Math.random() * 2, swellB = 3 + Math.random() * 3;
  let r1 = 0, r2 = 0, r3 = 0, b1 = 0, b2 = 0, b3 = 0;
  let peak = 0;
  for (let i = 0; i < size; i++) {
    const t = i / sampleRate;
    const white = Math.random() * 2 - 1;
    r1 += rumbleAlpha * (white - r1);
    r2 += rumbleAlpha * (r1 - r2);
    r3 += rumbleAlpha * (r2 - r3);
    b1 += boomAlpha * (white - b1);
    b2 += boomAlpha * (b1 - b2);
    b3 += boomAlpha * (b2 - b3);
    const decay = Math.exp(-t * (1.1 / durationSec) * 3);
    const swell = 0.65 + 0.35 * Math.sin(t * swellA * Math.PI + 1) * Math.sin(t * swellB + 0.5);
    const boomEnv = Math.exp(-t * 6);
    const attack = Math.min(1, t / 0.08);
    const release = Math.min(1, (size - 1 - i) / (sampleRate * 0.3));
    const x = (r3 * decay * swell + b3 * 0.8 * boomEnv) * attack * attack * release;
    data[i] = x;
    peak = Math.max(peak, Math.abs(x));
  }
  if (peak > 0) {
    // soft-limited, so the body stays loud enough for laptop speakers (which play very little below 200 Hz)
    const drive = 6 / peak, scale = 0.9 / Math.tanh(6);
    for (let i = 0; i < size; i++) data[i] = Math.tanh(data[i]! * drive) * scale;
  }
  return buffer;
}

/**
 * Synthesizes a gentle sine/triangle wind-chime at scheduled time `when`.
 */
export function synthesizeWindChime(
  ctx: AudioContext,
  destination: AudioNode,
  when: number
): SynthHandle {
  const notes = [
    { freq: 587.33, offset: 0.0, type: 'sine' as OscillatorType },      // D5
    { freq: 880.0, offset: 0.08, type: 'triangle' as OscillatorType },  // A5
    { freq: 1174.66, offset: 0.16, type: 'sine' as OscillatorType },    // D6
    { freq: 1760.0, offset: 0.25, type: 'triangle' as OscillatorType }, // A6
  ];

  const oscs: OscillatorNode[] = [];
  const gains: GainNode[] = [];

  for (const note of notes) {
    if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      break;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = note.type;
    const noteStart = when + note.offset;
    if (osc.frequency.setValueAtTime) {
      osc.frequency.setValueAtTime(note.freq, noteStart);
    }

    if (gain.gain.setValueAtTime) {
      gain.gain.setValueAtTime(0, noteStart);
      if (gain.gain.linearRampToValueAtTime) {
        gain.gain.linearRampToValueAtTime(0.12, noteStart + 0.02);
      }
      if (gain.gain.exponentialRampToValueAtTime) {
        gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 2.0);
      }
    }

    osc.connect(gain);
    gain.connect(destination);

    if (osc.start) {
      osc.start(noteStart);
    }
    try {
      if (osc.stop) {
        osc.stop(noteStart + 2.2);
      }
    } catch {}

    oscs.push(osc);
    gains.push(gain);
  }

  return {
    stop: () => {
      for (const osc of oscs) {
        try {
          if (osc.stop) osc.stop();
          if (osc.disconnect) osc.disconnect();
        } catch {}
      }
      for (const gain of gains) {
        try {
          if (gain.disconnect) gain.disconnect();
        } catch {}
      }
    },
  };
}

/**
 * Synthesizes a soft arpeggio for teleport SFX.
 */
export function synthesizeTeleportArpeggio(
  ctx: AudioContext,
  destination: AudioNode,
  when: number = ctx.currentTime
): SynthHandle {
  const notes = [
    { freq: 523.25, offset: 0.0 },  // C5
    { freq: 659.25, offset: 0.07 }, // E5
    { freq: 783.99, offset: 0.14 }, // G5
    { freq: 1046.50, offset: 0.21 }, // C6
  ];

  const oscs: OscillatorNode[] = [];
  const gains: GainNode[] = [];

  for (const note of notes) {
    if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      break;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    const noteStart = when + note.offset;
    if (osc.frequency.setValueAtTime) {
      osc.frequency.setValueAtTime(note.freq, noteStart);
    }

    if (gain.gain.setValueAtTime) {
      gain.gain.setValueAtTime(0, noteStart);
      if (gain.gain.linearRampToValueAtTime) {
        gain.gain.linearRampToValueAtTime(0.15, noteStart + 0.01);
      }
      if (gain.gain.exponentialRampToValueAtTime) {
        gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.25);
      }
    }

    osc.connect(gain);
    gain.connect(destination);

    if (osc.start) {
      osc.start(noteStart);
    }
    try {
      if (osc.stop) {
        osc.stop(noteStart + 0.28);
      }
    } catch {}

    oscs.push(osc);
    gains.push(gain);
  }

  return {
    stop: () => {
      for (const osc of oscs) {
        try {
          if (osc.stop) osc.stop();
          if (osc.disconnect) osc.disconnect();
        } catch {}
      }
      for (const gain of gains) {
        try {
          if (gain.disconnect) gain.disconnect();
        } catch {}
      }
    },
  };
}

const FOOTSTEP_SHAPES: Record<
  FootstepSurface,
  { sec: number; lowHz: number; highHz: number; grain: number; thumpHz: number; thump: number; level: number }
> = {
  // soft, bright swish broken into blades
  grass: { sec: 0.13, lowHz: 1400, highHz: 6000, grain: 0.6, thumpHz: 90, thump: 0.1, level: 0.5 },
  // gritty mid-range crunch
  dirt: { sec: 0.1, lowHz: 400, highHz: 2600, grain: 0.35, thumpHz: 85, thump: 0.35, level: 0.7 },
  // short hollow knock
  wood: { sec: 0.09, lowHz: 150, highHz: 1200, grain: 0, thumpHz: 170, thump: 0.8, level: 0.6 },
  // muffled pat
  rug: { sec: 0.09, lowHz: 80, highHz: 600, grain: 0, thumpHz: 80, thump: 0.3, level: 0.45 },
};

/**
 * Synthesizes one footstep: band-limited, grainy noise plus a low thump, fading out.
 * A landing is the same surface hit with both feet: longer, deeper and heavier.
 */
export function createFootstepBuffer(
  ctx: AudioContext,
  surface: FootstepSurface,
  landing = false
): AudioBuffer {
  const base = FOOTSTEP_SHAPES[surface];
  const shape = landing
    ? {
        ...base,
        sec: base.sec * 1.8,
        thumpHz: base.thumpHz * 0.7,
        thump: base.thump + 0.45,
        level: base.level * 1.25,
      }
    : base;
  const sampleRate = ctx.sampleRate || 44100;
  const size = Math.max(1, Math.floor(sampleRate * shape.sec));
  const buffer = ctx.createBuffer(1, size, sampleRate);
  const data = buffer.getChannelData(0);

  const dt = 1 / sampleRate;
  const alpha = (hz: number) => dt / (1 / (2 * Math.PI * hz) + dt);
  const highAlpha = alpha(shape.highHz);
  const lowAlpha = alpha(shape.lowHz);
  let upper = 0;
  let lower = 0;
  let grainGain = 1;

  for (let i = 0; i < size; i++) {
    const t = i / sampleRate;
    if (i % 128 === 0) grainGain = 1 - shape.grain * Math.random();
    const white = Math.random() * 2 - 1;
    upper += highAlpha * (white - upper);
    lower += lowAlpha * (white - lower);
    const envelope = Math.min(1, t / 0.004) * Math.pow(1 - i / size, 3);
    const thump = Math.sin(2 * Math.PI * shape.thumpHz * t) * shape.thump;
    const sample = ((upper - lower) * grainGain + thump) * envelope * shape.level;
    data[i] = Math.max(-1, Math.min(1, sample));
  }

  return buffer;
}

/**
 * A water-entry splash in three layers: a low "ploomp" whose pitch drops as the water closes over, a soft, dark wash of
 * noise under it, and a scatter of bubbles after it. `big` is a jump in; otherwise wading in. The noise is filtered
 * steeply: any real hiss left in it sounds like crunching rather than water.
 */
export function createSplashBuffer(ctx: AudioContext, big = false): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const durationSec = big ? 1.1 : 0.55;
  const size = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, size, sampleRate);
  const data = buffer.getChannelData(0);

  const dt = 1 / sampleRate;
  const alpha = (hz: number) => dt / (1 / (2 * Math.PI * hz) + dt);
  const lowAlpha = alpha(120);
  const washSec = big ? 0.22 : 0.12;
  let lp1 = 0, lp2 = 0, lp3 = 0, lower = 0, phase = 0;

  for (let i = 0; i < size; i++) {
    const t = i * dt;
    const white = Math.random() * 2 - 1;
    // three poles in a row, closing down as the splash dies
    const a = alpha(900 + 3600 * Math.exp(-t / (washSec * 0.8)));
    lp1 += a * (white - lp1);
    lp2 += a * (lp1 - lp2);
    lp3 += a * (lp2 - lp3);
    lower += lowAlpha * (lp3 - lower);
    const attack = Math.sin((Math.PI / 2) * Math.min(1, t / 0.025)) ** 2;
    const wash = (lp3 - lower) * attack * Math.exp(-t / washSec);
    phase += 2 * Math.PI * ((big ? 60 : 110) + (big ? 190 : 230) * Math.exp(-t / 0.05)) * dt;
    const plop = Math.sin(phase) * Math.min(1, t / 0.008) * Math.exp(-t / (big ? 0.13 : 0.075));
    data[i] = wash * (big ? 1.05 : 0.7) + plop * (big ? 0.5 : 0.34);
  }

  // bubbles rise in pitch as they surface, each quieter than the last
  const bubbles = big ? 14 : 5;
  for (let b = 0; b < bubbles; b++) {
    const start = 0.07 + Math.random() * durationSec * 0.65;
    const length = 0.025 + Math.random() * 0.05;
    const from = 310 + Math.random() * 580;
    const loud = (0.05 + Math.random() * 0.08) * (1 - start / durationSec);
    const first = Math.floor(start * sampleRate);
    const count = Math.floor(length * sampleRate);
    let p = 0;
    for (let i = 0; i < count && first + i < size; i++) {
      const u = i / count;
      p += 2 * Math.PI * from * (1 + 0.9 * u) * dt;
      data[first + i] = data[first + i]! + Math.sin(p) * Math.sin(Math.PI * u) ** 2 * loud;
    }
  }

  const fade = Math.min(size, Math.floor(sampleRate * 0.04));
  for (let i = 0; i < size; i++) {
    const tail = Math.min(1, (size - 1 - i) / fade);
    data[i] = Math.max(-1, Math.min(1, data[i]! * tail));
  }
  return buffer;
}

/**
 * Climbing out of the water: a slosh that brightens as the water lets go, then drips pattering down, further and
 * further apart.
 */
export function createWaterExitBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const durationSec = 1.25;
  const size = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, size, sampleRate);
  const data = buffer.getChannelData(0);

  const dt = 1 / sampleRate;
  const alpha = (hz: number) => dt / (1 / (2 * Math.PI * hz) + dt);
  const lowAlpha = alpha(220);
  let lp1 = 0, lp2 = 0, lp3 = 0, lower = 0;
  const slosh = Math.floor(sampleRate * 0.38);
  for (let i = 0; i < slosh; i++) {
    const u = i / slosh;
    const white = Math.random() * 2 - 1;
    // filtered as steeply as the entry splash, for the same reason
    const a = alpha(700 + 1700 * u);
    lp1 += a * (white - lp1);
    lp2 += a * (lp1 - lp2);
    lp3 += a * (lp2 - lp3);
    lower += lowAlpha * (lp3 - lower);
    data[i] = (lp3 - lower) * Math.sin(Math.PI * Math.sqrt(u)) ** 2 * 1.0;
  }

  const drips = 13;
  for (let d = 0; d < drips; d++) {
    const at = d / drips;
    const start = 0.16 + at ** 1.6 * 0.95 + Math.random() * 0.035;
    const length = 0.018 + Math.random() * 0.03;
    const from = 500 + Math.random() * 600;
    const loud = (0.1 + Math.random() * 0.1) * (1 - at * 0.7);
    const first = Math.floor(start * sampleRate);
    const count = Math.floor(length * sampleRate);
    let p = 0;
    for (let i = 0; i < count && first + i < size; i++) {
      const u = i / count;
      p += 2 * Math.PI * from * (1 + 0.6 * u) * dt;
      data[first + i] = data[first + i]! + Math.sin(p) * Math.sin(Math.PI * u) ** 2 * loud;
    }
  }

  const fade = Math.floor(sampleRate * 0.04);
  for (let i = 0; i < size; i++) {
    data[i] = Math.max(-1, Math.min(1, data[i]! * Math.min(1, (size - 1 - i) / fade)));
  }
  return buffer;
}

/** A bird call made from sine sweeps: a quick run of high chirps, or an owl's two low hoots. */
export function createBirdCallBuffer(ctx: AudioContext, call: 'chirp' | 'hoot'): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  // [start s, length s, from Hz, to Hz, loudness]
  const notes: ReadonlyArray<readonly [number, number, number, number, number]> =
    call === 'chirp'
      ? [[0, 0.06, 3200, 4600, 0.7], [0.09, 0.05, 4100, 3300, 0.5], [0.17, 0.07, 3000, 4800, 0.6]]
      : [[0, 0.28, 390, 340, 0.8], [0.42, 0.55, 380, 300, 0.7]];
  const seconds = Math.max(...notes.map(([start, length]) => start + length));
  const size = Math.ceil(sampleRate * seconds);
  const buffer = ctx.createBuffer(1, size, sampleRate);
  const data = buffer.getChannelData(0);
  for (const [start, length, from, to, loud] of notes) {
    const first = Math.floor(start * sampleRate);
    const count = Math.floor(length * sampleRate);
    let phase = 0;
    for (let i = 0; i < count && first + i < size; i++) {
      const t = i / count;
      phase += (2 * Math.PI * (from + (to - from) * t)) / sampleRate;
      data[first + i] = Math.sin(phase) * Math.sin(Math.PI * t) * loud;
    }
  }
  return buffer;
}
