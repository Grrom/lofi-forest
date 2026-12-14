/** The director's scene file: everything needed to replay a take. Pure data, no Pixi. */
import type { EmoteId, Facing, Outfit, PlayerAction } from '@lofi/shared';
import type { TimeOfDaySetting } from '../engine/dayNight';
import type { TiledMapJson } from '../engine/tiled';
import type { WeatherSetting } from '../engine/weather';
import type { NpcKind } from '../systems/npc/types';

export const ASPECTS = {
  '9:16': { w: 1080, h: 1920 },
  '4:5': { w: 1080, h: 1350 },
  '1:1': { w: 1080, h: 1080 },
  '16:9': { w: 1920, h: 1080 },
} as const;
export type Aspect = keyof typeof ASPECTS;

export const CRITTER_KINDS: readonly NpcKind[] = ['firefly', 'butterfly', 'fish', 'frog', 'snail', 'bird', 'duck', 'owl'];

export interface Actor {
  id: string;
  name: string;
  showName: boolean;
  outfit: Outfit;
  x: number;
  y: number;
  facing: Facing;
}

export type Gait = 'walk' | 'run';
export type CaptionPosition = 'top' | 'middle' | 'bottom';

export type EventBody =
  | { type: 'move'; actor: string; x: number; y: number; gait: Gait }
  | { type: 'action'; actor: string; action: PlayerAction; facing?: Facing }
  /** Snap an actor somewhere (a seat, an off-screen entrance). */
  | { type: 'place'; actor: string; x: number; y: number; facing?: Facing; action?: PlayerAction }
  | { type: 'emote'; actor: string; emote: EmoteId }
  | { type: 'status'; actor: string; status: 'none' | 'focus' | 'break' }
  | { type: 'visible'; actor: string; visible: boolean }
  | { type: 'time'; value: TimeOfDaySetting }
  | { type: 'weather'; value: WeatherSetting }
  | { type: 'caption'; text: string; durationMs: number; position: CaptionPosition }
  | { type: 'fade'; to: 'black' | 'clear'; durationMs: number }
  | { type: 'shake'; durationMs: number; amp: number };

/** `t` is milliseconds from the start of the scene. */
export type SceneEvent = EventBody & { id: string; t: number };

export interface CameraKey {
  id: string;
  t: number;
  /** World position of the picture's centre; an offset from the actor when `follow` is set. */
  x: number;
  y: number;
  zoom: number;
  follow?: string;
  /** How the camera arrives at this key from the one before. */
  ease: 'smooth' | 'linear' | 'cut';
}

export interface CritterSetup {
  /** The map's own critters, by kind. */
  ambient: Record<NpcKind, boolean>;
  /** Extra ones dropped by the director. */
  added: Array<{ id: string; kind: NpcKind; x: number; y: number }>;
}

export type SceneMap =
  | { source: 'starter' | 'cabin' }
  | { source: 'custom'; interior: boolean; json: TiledMapJson };

export interface Scene {
  version: 1;
  name: string;
  aspect: Aspect;
  durationMs: number;
  map: SceneMap;
  timeOfDay: TimeOfDaySetting;
  weather: WeatherSetting;
  actors: Actor[];
  events: SceneEvent[];
  camera: CameraKey[];
  critters: CritterSetup;
}

export function createScene(name = 'untitled'): Scene {
  return {
    version: 1,
    name,
    aspect: '9:16',
    durationMs: 15_000,
    map: { source: 'starter' },
    timeOfDay: 'golden',
    weather: 'clear',
    actors: [],
    events: [],
    camera: [],
    critters: { ambient: { firefly: true, butterfly: true, fish: true, frog: true, snail: true, bird: true, duck: true, owl: true }, added: [] },
  };
}

/** Read a scene from JSON, filling what's missing. Throws on something that isn't a scene. */
export function parseScene(raw: unknown): Scene {
  const s = raw as Partial<Scene> | null;
  if (!s || typeof s !== 'object' || s.version !== 1) throw new Error('Not a director scene (expected "version": 1)');
  for (const key of ['actors', 'events', 'camera'] as const) {
    if (s[key] !== undefined && !Array.isArray(s[key])) throw new Error(`Scene "${key}" must be a list`);
  }
  if (s.aspect !== undefined && !(s.aspect in ASPECTS)) throw new Error(`Unknown aspect "${s.aspect}"`);
  const base = createScene();
  return {
    ...base,
    ...s,
    critters: {
      ambient: { ...base.critters.ambient, ...s.critters?.ambient },
      added: s.critters?.added ?? [],
    },
  } as Scene;
}

/** An id with `prefix` that nothing in the scene uses yet. */
export function nextId(scene: Scene, prefix: string): string {
  const used = new Set(
    [...scene.actors, ...scene.events, ...scene.camera, ...scene.critters.added].map((item) => item.id)
  );
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}
