import { describe, it, expect } from 'vitest';
import {
  RAIN_LAYERS,
  RAIN_MAX_DROPS,
  SPLASH_MS,
  activeDropCount,
  createRain,
  splashFrame,
  stepRain,
  streakLength,
  streakOpacityBoost,
  type RainView,
} from './rain';

const VIEW: RainView = { x: 0, y: 0, w: 640, h: 360 };
const calm = () => 0;

/** Run the rain for `seconds` in 1/60 s steps, returning the clock afterwards. */
function run(sim: ReturnType<typeof createRain>, seconds: number, view: RainView, intensity: number, drift: (x: number) => number = calm, t0 = 0) {
  let t = t0;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    t += 1000 / 60;
    stepRain(sim, 1 / 60, view, intensity, drift, t);
  }
  return t;
}

describe('rain simulation', () => {
  it('is deterministic: the same steps make the same rain', () => {
    const a = createRain(3), b = createRain(3);
    run(a, 2, VIEW, 0.65);
    run(b, 2, VIEW, 0.65);
    expect(a.drops.map((d) => [d.x, d.y])).toEqual(b.drops.map((d) => [d.x, d.y]));
    const c = createRain(4);
    run(c, 2, VIEW, 0.65);
    expect(c.drops.map((d) => d.x)).not.toEqual(a.drops.map((d) => d.x));
  });

  it('drizzle, rain and downpour fall in rising numbers, and none at all when clear', () => {
    const drizzle = activeDropCount(0.3), rain = activeDropCount(0.65), downpour = activeDropCount(1);
    expect(activeDropCount(0)).toBe(0);
    expect(drizzle).toBeGreaterThan(0);
    expect(rain).toBeGreaterThan(drizzle);
    expect(downpour).toBe(RAIN_MAX_DROPS);
    // a downpour is far denser than steady rain, not just a little more
    expect(downpour).toBeGreaterThan(rain * 1.5);
    // drizzle is light, and rain sits clearly between it and a downpour (a steady shower, about half the pool)
    expect(drizzle).toBe(126);
    expect(rain).toBe(480);
    expect(rain).toBeGreaterThan(drizzle * 3);
    // the climb is smooth: no jump or dip between the levels
    let prev = 0;
    for (let i = 0; i <= 100; i++) {
      const n = activeDropCount(i / 100);
      expect(n).toBeGreaterThanOrEqual(prev);
      prev = n;
    }
    // rain and downpour stretch the streaks (a downpour most of all); drizzle leaves them alone
    expect(streakLength(2, 0.3)).toBe(RAIN_LAYERS[2]!.length);
    expect(streakLength(2, 0.65)).toBe(RAIN_LAYERS[2]!.length + 1);
    expect(streakLength(2, 1)).toBe(RAIN_LAYERS[2]!.length + 2);
    expect(streakLength(1, 0.3)).toBe(RAIN_LAYERS[1]!.length);
    expect(streakLength(1, 1)).toBe(RAIN_LAYERS[1]!.length + 1);
    expect(streakLength(0, 1)).toBe(RAIN_LAYERS[0]!.length);
    expect(streakOpacityBoost(0.3)).toBe(1);
    expect(streakOpacityBoost(0.65)).toBeGreaterThan(1.1);
    expect(streakOpacityBoost(0.65)).toBeLessThan(1.2);
    expect(streakOpacityBoost(1)).toBeCloseTo(1.3, 6);
  });

  it('near drops fall faster than far ones, and gentle rain falls slower than a downpour', () => {
    const sim = createRain(1);
    run(sim, 0.1, VIEW, 1);
    const speed = (layer: number) => sim.drops.find((d) => d.layer === layer && d.vy > 0)!.vy;
    expect(speed(2)).toBeGreaterThan(speed(0));
    const soft = createRain(1);
    run(soft, 0.1, VIEW, 0.3);
    const avg = (s: typeof sim) => s.drops.filter((d) => d.vy > 0).reduce((n, d) => n + d.vy, 0) / s.drops.filter((d) => d.vy > 0).length;
    expect(avg(soft)).toBeLessThan(avg(sim));
  });

  it('is pushed only where the wind blows: a gust over one part of the view slants just those drops', () => {
    const sim = createRain(2);
    // a gust band over the right half of the view, none on the left
    const gust = (x: number) => (x > 320 ? 160 : 0);
    run(sim, 0.5, VIEW, 1, gust);
    const active = sim.drops.slice(0, activeDropCount(1)).filter((d) => d.vy > 0);
    const right = active.filter((d) => d.x > 340), left = active.filter((d) => d.x < 300);
    expect(right.length).toBeGreaterThan(20);
    expect(left.length).toBeGreaterThan(20);
    expect(right.every((d) => d.vx === 160)).toBe(true);
    expect(left.every((d) => d.vx === 0)).toBe(true);
  });

  it('keeps the density even when the camera jumps or the wind blows hard', () => {
    const sim = createRain(5);
    let t = run(sim, 1, VIEW, 1, () => 200);
    const far: RainView = { x: 5000, y: 900, w: 640, h: 360 };
    t = run(sim, 3, far, 1, () => 200, t);
    const active = sim.drops.slice(0, activeDropCount(1));
    const inside = active.filter((d) => d.x >= far.x - 24 && d.x <= far.x + far.w + 24 && d.y >= far.y - 540 && d.y <= far.y + far.h + 24);
    expect(inside.length / active.length).toBeGreaterThan(0.95);
    // and across the width, not bunched to one side
    const leftHalf = active.filter((d) => d.x < far.x + far.w / 2).length;
    expect(leftHalf / active.length).toBeGreaterThan(0.35);
    expect(leftHalf / active.length).toBeLessThan(0.65);
  });

  it('splashes where the nearer drops land, and the splashes fade out', () => {
    const sim = createRain(6);
    const t = run(sim, 2, VIEW, 1);
    expect(sim.splashes.length).toBeGreaterThan(0);
    const first = sim.splashes[0]!;
    expect(splashFrame(first, first.bornMs)).toBe(0);
    expect(splashFrame(first, first.bornMs + SPLASH_MS - 1)).toBe(2);
    // no rain: the splashes go away
    stepRain(sim, 1 / 60, VIEW, 0, calm, t + 1000);
    expect(sim.splashes).toHaveLength(0);
  });

  it('falls the same distance however the time is sliced', () => {
    const fall = (steps: number) => {
      const sim = createRain(9);
      run(sim, 0.05, VIEW, 1); // place the drops
      const d = sim.drops[0]!;
      d.y = 10;
      d.landFrac = 1;
      const y0 = d.y;
      for (let i = 0; i < steps; i++) stepRain(sim, 0.2 / steps, VIEW, 1, calm, 1000);
      return d.y - y0;
    };
    // (a single step is capped at 0.1 s, so a long hitch never throws drops across the screen)
    expect(fall(2)).toBeCloseTo(fall(4), 3);
    expect(fall(1)).toBeLessThan(fall(2));
  });
});
