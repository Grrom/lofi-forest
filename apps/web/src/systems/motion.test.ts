import { describe, expect, it } from 'vitest';
import { BodySpring } from '../entities/BodySpring';
import { Camera, LOOK_AHEAD_PX } from '../engine/camera';
import { approach, dampedSpring } from './motion';

describe('movement easing', () => {
  it('speeds up gradually and covers the same ground at any frame rate', () => {
    const run = (steps: number) => {
      let velocity = 0, moved = 0;
      for (let i = 0; i < steps; i++) {
        const next = approach(velocity, 120, 18, 0.5 / steps);
        velocity = next.velocity;
        moved += next.moved;
      }
      return { velocity, moved };
    };
    expect(approach(0, 120, 18, 1 / 60).velocity).toBeLessThan(60);
    expect(run(30).moved).toBeCloseTo(run(5).moved, 6);
    expect(run(30).velocity).toBeCloseTo(120, 0);
  });

  it('settles a damped spring without overshooting', () => {
    const spring = { value: 0, velocity: 0 };
    for (let i = 0; i < 120; i++) {
      dampedSpring(spring, 100, 9, 1 / 60);
      expect(spring.value).toBeLessThanOrEqual(100);
    }
    expect(spring.value).toBeCloseTo(100, 1);
  });
});

describe('camera follow', () => {
  it('trails a target that sets off, then leads it, and cuts across a teleport', () => {
    const camera = new Camera();
    camera.updateViewport(640, 360);
    camera.zoom = 1;
    camera.setWorldBounds(4000, 4000);
    camera.lookAt(1000, 1000);
    const centre = () => camera.x + 320;
    let x = 1000;
    camera.follow((x += 2), 1000, 120, 0, 1 / 60);
    expect(centre()).toBeLessThan(x);
    for (let i = 0; i < 180; i++) camera.follow((x += 2), 1000, 120, 0, 1 / 60);
    expect(centre()).toBeGreaterThan(x - 12);
    expect(centre()).toBeLessThan(x + LOOK_AHEAD_PX);
    camera.follow(3000, 1000, 0, 0, 1 / 60);
    expect(centre()).toBe(3000);
  });
});

describe('body spring', () => {
  it('rests square, squashes on landing and recovers, and leans into movement', () => {
    const body = new BodySpring();
    const rest = { scaleX: 1, scaleY: 1, rotation: 0 };
    expect(body.update(1 / 60, 0, 0, 'idle')).toEqual(rest);
    body.update(1 / 60, 0, 0, 'jump');
    for (let i = 0; i < 30; i++) body.update(1 / 60, 0, 0, 'jump');
    body.update(1 / 60, 0, 0, 'idle');
    const landed = body.update(1 / 60, 0, 0, 'idle');
    expect(landed.scaleY).toBeLessThan(1);
    expect(landed.scaleX).toBeGreaterThan(1);
    for (let i = 0; i < 120; i++) body.update(1 / 60, 0, 0, 'idle');
    expect(body.update(1 / 60, 0, 0, 'idle')).toEqual(rest);
    let x = 0, shape = rest;
    for (let i = 0; i < 30; i++) shape = body.update(1 / 60, (x += 3), 0, 'run');
    expect(shape.rotation).toBeGreaterThan(0.03);
  });
});
