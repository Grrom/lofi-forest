import { describe, it, expect } from 'vitest';
import {
  FOG_BANK_COUNT,
  FOG_FADE_SEC,
  FOG_LAYERS,
  FOG_VEIL_MAX_ALPHA,
  DAWN_FOG_MAX,
  FOG_HALO_MAX,
  FOG_HALO_SPREAD,
  FOG_POOL_MAX,
  NIGHT_FOG_CHANCE,
  NIGHT_FOG_MAX,
  isFoggyNight,
  nightFogDensity,
  createFogTerrain,
  fogFieldMultiplier,
  fogLightHalos,
  fogNoise,
  fogPoolsInView,
  waterProximity,
  activeFogBanks,
  approachFog,
  dayCycleFogDensity,
  dawnFogDensity,
  fogBank,
  fogBankLayer,
  fogBankThickness,
  fogVeilAlpha,
} from './fog';
import { DAY_CYCLE_DURATION_MS, PHASE_PROGRESS } from './dayNight';

describe('fog density', () => {
  it('shows no banks without fog and more banks as it thickens, never past the pool', () => {
    expect(activeFogBanks(0)).toBe(0);
    expect(activeFogBanks(0.2)).toBeGreaterThan(0);
    expect(activeFogBanks(0.9)).toBeGreaterThan(activeFogBanks(0.3));
    expect(activeFogBanks(1)).toBe(FOG_BANK_COUNT);
    expect(activeFogBanks(5)).toBe(FOG_BANK_COUNT);
  });

  it('thickens the veil with density but never makes it opaque', () => {
    expect(fogVeilAlpha(0)).toBe(0);
    expect(fogVeilAlpha(0.5)).toBeLessThan(fogVeilAlpha(1));
    expect(fogVeilAlpha(1)).toBe(FOG_VEIL_MAX_ALPHA);
    expect(fogVeilAlpha(1)).toBeLessThan(0.5);
  });

  it('rolls in and burns off slowly, taking FOG_FADE_SEC from none to full and never overshooting', () => {
    expect(approachFog(0, 1, FOG_FADE_SEC / 2)).toBeCloseTo(0.5);
    expect(approachFog(0, 1, FOG_FADE_SEC * 4)).toBe(1);
    expect(approachFog(1, 0, FOG_FADE_SEC / 4)).toBeCloseTo(0.75);
    expect(approachFog(0.3, 0.3, 5)).toBe(0.3);
    expect(approachFog(0.5, 1, -3)).toBe(0.5);
  });
});

describe('fog banks', () => {
  const view = { w: 640, h: 360 };

  it('are deterministic: the same moment and camera always give the same bank', () => {
    expect(fogBank(4, 123456, 80, view.w, view.h, 0.85)).toEqual(fogBank(4, 123456, 80, view.w, view.h, 0.85));
  });

  it('always sit within one bank-width of the view so the sky never shows a gap', () => {
    for (let i = 0; i < FOG_BANK_COUNT; i++) {
      for (const t of [0, 4000, 91_000, 7_777_777]) {
        for (const camX of [-300, 0, 512, 9000]) {
          const b = fogBank(i, t, camX, view.w, view.h, 1);
          expect(b.x).toBeGreaterThanOrEqual(-b.w);
          expect(b.x).toBeLessThanOrEqual(view.w);
          expect(b.w).toBeGreaterThan(0);
          expect(b.h).toBeGreaterThan(0);
        }
      }
    }
  });

  it('drift with wall-clock time, near layers faster than far ones', () => {
    const farIndex = FOG_LAYERS.findIndex((_, l) => l === 0);
    const nearIndex = FOG_LAYERS.length - 1;
    const travel = (i: number) => {
      const a = fogBank(i, 0, 0, view.w, view.h, 1);
      const b = fogBank(i, 1000, 0, view.w, view.h, 1);
      return b.x - a.x;
    };
    // find a bank per layer that does not wrap in the one second measured
    const pick = (layer: number) => Array.from({ length: FOG_BANK_COUNT }, (_, i) => i).filter((i) => fogBankLayer(i) === layer && travel(i) > 0)[0]!;
    expect(travel(pick(farIndex))).toBeGreaterThan(0);
    expect(travel(pick(nearIndex))).toBeGreaterThan(travel(pick(farIndex)));
  });

  it('trail the camera by the layer parallax: near banks slip past the ground faster than far banks', () => {
    const shift = (i: number) => fogBank(i, 0, 0, view.w, view.h, 1).x - fogBank(i, 0, 20, view.w, view.h, 1).x;
    const far = shift(0);
    const near = shift(2);
    expect(Math.abs(near)).toBeGreaterThan(Math.abs(far));
  });

  it('fade with density and never go opaque', () => {
    expect(fogBank(1, 5000, 0, view.w, view.h, 0).alpha).toBe(0);
    for (let i = 0; i < FOG_BANK_COUNT; i++) {
      const thin = fogBank(i, 5000, 0, view.w, view.h, 0.4).alpha;
      const full = fogBank(i, 5000, 0, view.w, view.h, 1).alpha;
      expect(full).toBeGreaterThan(thin);
      expect(full).toBeLessThanOrEqual(1);
    }
  });

  it('are patchy: some banks are thick and some thin, with plenty of wisps and a few dense banks', () => {
    const thickness = Array.from({ length: FOG_BANK_COUNT }, (_, i) => fogBankThickness(i));
    expect(Math.min(...thickness)).toBeLessThan(0.2);
    expect(Math.max(...thickness)).toBeGreaterThan(0.7);
    expect(thickness.filter((t) => t < 0.4).length).toBeGreaterThan(thickness.filter((t) => t > 0.7).length);
    // the thickness shows in how dense, and how big, a bank is
    const bank = (i: number) => fogBank(i, 5000, 0, view.w, view.h, 1);
    const sorted = thickness.map((t, i) => ({ t, i })).sort((a, b) => a.t - b.t);
    const thinnest = sorted[0]!.i;
    const thickest = sorted[sorted.length - 1]!.i;
    expect(bank(thickest).h).toBeGreaterThan(bank(thinnest).h);
  });

  it('thin and thicken over time on their own rhythm', () => {
    const alphas = [0, 1500, 3000, 4500, 6000, 7500].map((t) => fogBank(3, t, 0, view.w, view.h, 1).alpha);
    expect(Math.max(...alphas)).toBeGreaterThan(Math.min(...alphas) * 1.15);
  });
});

describe('dawn fog', () => {
  it('forms before sunrise, peaks around it and burns off as the sun climbs', () => {
    expect(dawnFogDensity(0.5)).toBe(0);
    expect(dawnFogDensity(0.8)).toBe(0);
    const forming = [0.9, 0.93, 0.96, 0.99].map((p) => dawnFogDensity(p));
    for (let i = 1; i < forming.length; i++) expect(forming[i]!).toBeGreaterThan(forming[i - 1]!);
    expect(dawnFogDensity(0.02)).toBeCloseTo(DAWN_FOG_MAX, 6);
    expect(dawnFogDensity(PHASE_PROGRESS.dawn)).toBeCloseTo(DAWN_FOG_MAX, 6);
    const burning = [0.12, 0.17, 0.22, 0.27].map((p) => dawnFogDensity(p));
    for (let i = 1; i < burning.length; i++) expect(burning[i]!).toBeLessThan(burning[i - 1]!);
    expect(dawnFogDensity(PHASE_PROGRESS.day)).toBe(0);
    expect(dawnFogDensity(PHASE_PROGRESS.night)).toBe(0);
    expect(dawnFogDensity(1.05)).toBeCloseTo(dawnFogDensity(0.05), 6);
  });

  it('is thicker on some mornings than others, never thinner than 60% of the thickest', () => {
    const peaks = Array.from({ length: 40 }, (_, d) => dawnFogDensity(0.05, d));
    expect(Math.max(...peaks)).toBeGreaterThan(Math.min(...peaks) + 0.05);
    expect(Math.min(...peaks)).toBeGreaterThanOrEqual(DAWN_FOG_MAX * 0.6 - 1e-9);
    expect(Math.max(...peaks)).toBeLessThanOrEqual(DAWN_FOG_MAX);
  });

  it('comes whatever the weather setting is, and only rain washes it away', () => {
    const dawnMs = PHASE_PROGRESS.dawn * DAY_CYCLE_DURATION_MS;
    expect(dayCycleFogDensity('auto', PHASE_PROGRESS.dawn, dawnMs, 0)).toBeGreaterThan(0.4);
    expect(dayCycleFogDensity('auto', PHASE_PROGRESS.dawn, dawnMs, 0.3)).toBe(0);
    expect(dayCycleFogDensity('auto', PHASE_PROGRESS.day, 0.3 * DAY_CYCLE_DURATION_MS, 0)).toBe(0);
  });

  it('is full strength when the dawn is picked by hand', () => {
    expect(dayCycleFogDensity('dawn', PHASE_PROGRESS.dawn, 123456, 0)).toBeCloseTo(DAWN_FOG_MAX, 6);
    expect(dayCycleFogDensity('day', PHASE_PROGRESS.day, 123456, 0)).toBe(0);
  });

  it('counts the pre-sunrise hours with the dawn that follows them, so one dawn is one fog', () => {
    const cycle = DAY_CYCLE_DURATION_MS;
    // the same dawn seen just before the cycle ends and just after the next begins has one thickness
    const justAfter = dayCycleFogDensity('auto', 0.000001, 4 * cycle + 0.000001 * cycle, 0);
    expect(justAfter).toBeCloseTo(Math.max(dawnFogDensity(0, 4), nightFogDensity(0, 3)), 3);
    const peakBefore = dawnFogDensity(1, 4);
    expect(dayCycleFogDensity('auto', 0.999999, 3 * cycle + 0.999999 * cycle, 0)).toBeCloseTo(peakBefore, 3);
  });
});

// a lake: water tiles filling x 320..640, y 160..480 (tiles are 32px, tile centers)
const lakeTiles = Array.from({ length: 10 * 10 }, (_, i) => ({ x: 320 + (i % 10) * 32 + 16, y: 160 + Math.floor(i / 10) * 32 + 16 }));
const lake = createFogTerrain(lakeTiles);
const noWater = createFogTerrain([]);

describe('fog and the terrain', () => {
  it('knows how much water is around a point: all over a lake, about half at the shore, none inland', () => {
    expect(waterProximity(lake, 480, 320)).toBe(1);
    const shore = waterProximity(lake, 320, 320);
    expect(shore).toBeGreaterThan(0.3);
    expect(shore).toBeLessThan(0.9);
    expect(waterProximity(lake, 40, 40)).toBe(0);
    expect(waterProximity(noWater, 480, 320)).toBe(0);
  });

  it('has smooth, deterministic noise in 0..1 that varies across the world and over time', () => {
    expect(fogNoise(123, 456, 7000)).toBe(fogNoise(123, 456, 7000));
    const samples = Array.from({ length: 60 }, (_, i) => fogNoise(i * 53, i * 31, i * 900));
    for (const n of samples) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1);
    }
    expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.3);
    // smooth: a pixel apart is nearly the same
    expect(Math.abs(fogNoise(500, 500, 0) - fogNoise(501, 500, 0))).toBeLessThan(0.02);
  });

  it('is thicker over the water than inland, on average over the world and over time', () => {
    const mean = (x: number, y: number) => {
      let sum = 0;
      for (let k = 0; k < 40; k++) sum += fogFieldMultiplier(lake, x + (k % 8) * 10, y + (k % 5) * 7, k * 2500);
      return sum / 40;
    };
    expect(mean(420, 300)).toBeGreaterThan(mean(60, 60) * 1.8);
    // with no water anywhere it is just the patchy noise, the same everywhere on average
    expect(fogFieldMultiplier(noWater, 480, 320, 0)).toBeLessThan(fogFieldMultiplier(lake, 480, 320, 0));
  });

  it('keeps the multiplier in a sane range so it never zeroes or blows out a bank', () => {
    for (let k = 0; k < 80; k++) {
      const m = fogFieldMultiplier(lake, k * 17, k * 11, k * 1234);
      expect(m).toBeGreaterThan(0.3);
      expect(m).toBeLessThan(2.2);
    }
  });
});

describe('fog pools over water', () => {
  const view = { x: 280, y: 140, w: 640, h: 360 };

  it('gather over the water only, and not at all in clear air', () => {
    expect(fogPoolsInView(lake, view, 1000, 0)).toEqual([]);
    expect(fogPoolsInView(noWater, view, 1000, 1)).toEqual([]);
    const pools = fogPoolsInView(lake, view, 1000, 1);
    expect(pools.length).toBeGreaterThan(0);
    for (const p of pools) {
      const cx = p.x + p.w / 2;
      const cy = p.y + p.h / 2;
      expect(cx).toBeGreaterThan(320 - 8);
      expect(cx).toBeLessThan(640 + 8);
      expect(cy).toBeGreaterThan(160 - 8);
      expect(cy).toBeLessThan(480 + 8);
    }
  });

  it('stay fixed in the world as the camera moves, and only those in view are drawn', () => {
    const at = (x: number) => fogPoolsInView(lake, { x, y: 140, w: 640, h: 360 }, 5000, 1);
    const a = at(280);
    const b = at(300);
    const shared = a.filter((p) => b.some((q) => q.x === p.x && Math.abs(q.y - p.y) <= 0));
    expect(shared.length).toBe(Math.min(a.length, b.length));
    expect(at(5000)).toEqual([]);
  });

  it('are low and wide, thicken with density, and respect the pool limit', () => {
    for (const p of fogPoolsInView(lake, view, 2000, 1)) expect(p.w).toBeGreaterThan(p.h * 2);
    const thin = fogPoolsInView(lake, view, 2000, 0.3)[0]!;
    const thick = fogPoolsInView(lake, view, 2000, 1)[0]!;
    expect(thick.alpha).toBeGreaterThan(thin.alpha);
    expect(fogPoolsInView(lake, view, 2000, 1, 2)).toHaveLength(2);
    expect(FOG_POOL_MAX).toBeGreaterThan(8);
  });

  it('swell and thin over time', () => {
    const alphas = [0, 1800, 3600, 5400, 7200].map((t) => fogPoolsInView(lake, view, t, 1)[0]!.alpha);
    expect(Math.max(...alphas)).toBeGreaterThan(Math.min(...alphas) * 1.1);
  });
});

describe('light in fog', () => {
  const view = { x: 0, y: 0, w: 640, h: 360 };
  const fire = { x: 300, y: 200, radius: 100, color: '#ff9d42', intensity: 1 };
  const lamp = { x: 100, y: 100, radius: 40, color: '#ffd08a', intensity: 0.6 };

  it('gives no halo in clear air: the light only lights the ground', () => {
    expect(fogLightHalos([fire, lamp], 0, view)).toEqual([]);
  });

  it('scatters in the fog: a halo in the light\'s own colour, wider than its reach on the ground', () => {
    const [halo] = fogLightHalos([fire], 0.8, view);
    expect(halo!.color).toBe('#ff9d42');
    expect(halo!.x).toBe(300);
    expect(halo!.y).toBe(200);
    expect(halo!.radius).toBeGreaterThanOrEqual(fire.radius * FOG_HALO_SPREAD);
  });

  it('grows wider and brighter as the fog thickens, and a brighter light makes a brighter halo', () => {
    const thin = fogLightHalos([fire], 0.3, view)[0]!;
    const thick = fogLightHalos([fire], 1, view)[0]!;
    expect(thick.radius).toBeGreaterThan(thin.radius);
    expect(thick.alpha).toBeGreaterThan(thin.alpha);
    const dim = fogLightHalos([{ ...fire, intensity: 0.3 }], 1, view)[0]!;
    expect(dim.alpha).toBeLessThan(thick.alpha);
  });

  it('skips lights that are out, or well out of view', () => {
    expect(fogLightHalos([{ ...fire, intensity: 0.01 }], 1, view)).toEqual([]);
    expect(fogLightHalos([{ ...fire, x: 5000 }], 1, view)).toEqual([]);
    // a light just off the edge still glows into view
    expect(fogLightHalos([{ ...fire, x: -50 }], 1, view)).toHaveLength(1);
  });

  it('keeps the strongest few when there are too many lights', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ ...lamp, x: 20 + i * 20, intensity: 0.2 + (i % 5) * 0.2 }));
    const halos = fogLightHalos([...many, fire], 1, view);
    expect(halos).toHaveLength(FOG_HALO_MAX);
    expect(halos[0]!.x).toBe(300);
  });
});

describe('night fog', () => {
  const foggy = Array.from({ length: 60 }, (_, i) => i).find((i) => isFoggyNight(i))!;
  const clearNight = Array.from({ length: 60 }, (_, i) => i).find((i) => !isFoggyNight(i))!;

  it('only some nights are foggy: a good number, but far from all', () => {
    const nights = Array.from({ length: 400 }, (_, i) => isFoggyNight(i));
    const share = nights.filter(Boolean).length / nights.length;
    expect(share).toBeGreaterThan(NIGHT_FOG_CHANCE - 0.1);
    expect(share).toBeLessThan(NIGHT_FOG_CHANCE + 0.1);
    expect(foggy).toBeDefined();
    expect(clearNight).toBeDefined();
  });

  it('gathers as twilight deepens, hangs through the dark and thins away after the cycle turns over', () => {
    expect(nightFogDensity(0.5, foggy)).toBe(0);
    expect(nightFogDensity(0.69, foggy)).toBe(0);
    const gathering = [0.71, 0.73, 0.75, 0.77].map((p) => nightFogDensity(p, foggy));
    for (let i = 1; i < gathering.length; i++) expect(gathering[i]!).toBeGreaterThan(gathering[i - 1]!);
    expect(nightFogDensity(PHASE_PROGRESS.night, foggy)).toBeGreaterThan(0.3);
    expect(nightFogDensity(0.88, foggy)).toBeLessThanOrEqual(NIGHT_FOG_MAX);
    const thinning = [0.01, 0.04, 0.07, 0.095].map((p) => nightFogDensity(p, foggy));
    for (let i = 1; i < thinning.length; i++) expect(thinning[i]!).toBeLessThan(thinning[i - 1]!);
    expect(nightFogDensity(0.1, foggy)).toBe(0);
    expect(nightFogDensity(0.3, foggy)).toBe(0);
  });

  it('is continuous across the turn of the cycle, so the fog does not jump at midnight', () => {
    expect(nightFogDensity(0.999999, foggy)).toBeCloseTo(nightFogDensity(0.000001, foggy), 3);
  });

  it('is absent on a clear night, and full strength when the night is picked by hand', () => {
    expect(nightFogDensity(0.88, clearNight)).toBe(0);
    expect(nightFogDensity(PHASE_PROGRESS.night, null)).toBeCloseTo(NIGHT_FOG_MAX, 6);
  });

  it('is lighter than the dawn fog', () => {
    expect(NIGHT_FOG_MAX).toBeLessThan(DAWN_FOG_MAX);
  });

  it('follows the night in automatic weather: foggy nights have it, clear nights do not, rain washes it away', () => {
    const cycle = DAY_CYCLE_DURATION_MS;
    const at = (night: number, progress: number, rain = 0) =>
      dayCycleFogDensity('auto', progress, progress >= 0.5 ? night * cycle + progress * cycle : (night + 1) * cycle + progress * cycle, rain);
    expect(at(foggy, 0.85)).toBeGreaterThan(0.2);
    expect(at(clearNight, 0.85)).toBe(0);
    expect(at(foggy, 0.85, 0.65)).toBe(0);
    // the small hours after the cycle turns over still belong to the night that began in the last one
    expect(at(foggy, 0.03)).toBeGreaterThan(0);
  });

  it('is on a night picked by hand, and not on a day picked by hand', () => {
    expect(dayCycleFogDensity('night', PHASE_PROGRESS.night, 1234, 0)).toBeCloseTo(NIGHT_FOG_MAX, 6);
    expect(dayCycleFogDensity('day', PHASE_PROGRESS.day, 1234, 0)).toBe(0);
  });
});
