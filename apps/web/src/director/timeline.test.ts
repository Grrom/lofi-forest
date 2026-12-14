import { describe, expect, it } from 'vitest';
import { createScene, nextId, parseScene, type Actor, type SceneEvent } from './scene';
import { actorStateAt, alongPath, arrivalTime, cameraAt, captionsAt, emoteAt, environmentAt, fadeAt, type Router } from './timeline';

const actor: Actor = { id: 'a', name: 'A', showName: false, outfit: { baseId: 'default', hatId: 'none', colorHex: '#000000' }, x: 0, y: 0, facing: 'down' };
const straight: Router = (from, to) => [from, to];

describe('director timeline', () => {
  const walk: SceneEvent[] = [{ id: 'e1', t: 1000, type: 'move', actor: 'a', x: 320, y: 0, gait: 'walk' }];

  it('walks at the game’s pace and stands still on arrival', () => {
    expect(actorStateAt(actor, walk, 500, straight)).toMatchObject({ x: 0, action: 'idle' });
    expect(actorStateAt(actor, walk, 2000, straight)).toMatchObject({ x: 160, action: 'walk', facing: 'right' });
    expect(actorStateAt(actor, walk, 9000, straight)).toMatchObject({ x: 320, action: 'idle', facing: 'right', actionSince: 3000 });
    expect(arrivalTime(straight({ x: 0, y: 0 }, { x: 320, y: 0 }), 1000, 'walk')).toBe(3000);
  });

  it('starts a second walk from wherever the first had got to', () => {
    const events: SceneEvent[] = [...walk, { id: 'e2', t: 2000, type: 'move', actor: 'a', x: 160, y: 160, gait: 'walk' }];
    expect(actorStateAt(actor, events, 2500, straight)).toMatchObject({ x: 160, y: 80, facing: 'down' });
  });

  it('ends one-off actions by themselves and keeps the rest', () => {
    const events: SceneEvent[] = [{ id: 'e1', t: 0, type: 'action', actor: 'a', action: 'celebrate' }];
    expect(actorStateAt(actor, events, 2000, straight).action).toBe('celebrate');
    expect(actorStateAt(actor, events, 3200, straight).action).toBe('idle');
    expect(actorStateAt(actor, [{ id: 'e1', t: 0, type: 'action', actor: 'a', action: 'sit' }], 60_000, straight).action).toBe('sit');
  });

  it('knows which bubble is up at any moment', () => {
    const events: SceneEvent[] = [{ id: 'e1', t: 1000, type: 'emote', actor: 'a', emote: 'wave' }];
    expect(emoteAt(events, 'a', 999)).toBeNull();
    expect(emoteAt(events, 'a', 1000)?.emote).toBe('wave');
    expect(emoteAt(events, 'a', 5000)).toBeNull();
    expect(emoteAt(events, 'b', 1000)).toBeNull();
  });

  it('follows a bending route', () => {
    expect(alongPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 15)).toMatchObject({ x: 10, y: 5, done: false });
  });

  it('eases or cuts between camera keys with whole zoom', () => {
    const keys = [
      { id: 'c1', t: 0, x: 0, y: 0, zoom: 3, ease: 'smooth' as const },
      { id: 'c2', t: 1000, x: 100, y: 0, zoom: 5, ease: 'linear' as const },
    ];
    expect(cameraAt(keys, 500, () => null)).toEqual({ x: 50, y: 0, zoom: 4 });
    expect(cameraAt([keys[0]!, { ...keys[1]!, ease: 'cut' }], 999, () => null)).toEqual({ x: 0, y: 0, zoom: 3 });
    expect(cameraAt([{ ...keys[0]!, follow: 'a', x: 5 }], 0, () => ({ x: 40, y: 8 }))).toEqual({ x: 45, y: 8, zoom: 3 });
    expect(cameraAt([], 0, () => null)).toBeNull();
  });

  it('changes the sky, shows captions and fades', () => {
    const scene = { ...createScene(), events: [{ id: 'e1', t: 1000, type: 'weather' as const, value: 'rain' as const }] };
    expect(environmentAt(scene, 0).weather).toBe('clear');
    expect(environmentAt(scene, 1000).weather).toBe('rain');
    const events: SceneEvent[] = [
      { id: 'c', t: 0, type: 'caption', text: 'hi', durationMs: 1000, position: 'top' },
      { id: 'f', t: 2000, type: 'fade', to: 'black', durationMs: 1000 },
    ];
    expect(captionsAt(events, 100)[0]).toMatchObject({ text: 'hi', alpha: 0.5 });
    expect(captionsAt(events, 1000)).toEqual([]);
    expect(fadeAt(events, 2500)).toBe(0.5);
    expect(fadeAt(events, 5000)).toBe(1);
    expect(fadeAt([{ id: 'f', t: 0, type: 'fade', to: 'clear', durationMs: 1000 }], 0)).toBe(1);
  });
});

describe('director scene files', () => {
  it('round-trips and fills what is missing', () => {
    expect(parseScene(JSON.parse(JSON.stringify(createScene('x'))))).toEqual(createScene('x'));
    expect(parseScene({ version: 1 }).critters.ambient.frog).toBe(true);
    expect(() => parseScene({ events: [] })).toThrow(/version/);
    expect(() => parseScene({ version: 1, aspect: '2:1' })).toThrow(/aspect/);
  });

  it('hands out unused ids', () => {
    expect(nextId({ ...createScene(), actors: [{ ...actor, id: 'actor1' }] }, 'actor')).toBe('actor2');
  });
});
