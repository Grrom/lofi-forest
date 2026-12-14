/** Where everything is at a given moment of a scene. Pure: the same scene and time always give the same answer. */
import { PLAYER_JUMP_MS, PLAYER_RUN_SPEED_PX_S, PLAYER_SPEED_PX_S, type Facing, type PlayerAction } from '@lofi/shared';
import { facingFromVector } from '../systems/facing';
import type { Actor, CameraKey, CaptionPosition, Gait, Scene, SceneEvent } from './scene';

export interface Point {
  x: number;
  y: number;
}

/** The way from one point to another, both ends included. */
export type Router = (from: Point, to: Point) => Point[];

export const CELEBRATE_MS = 3000;
/** How long an emote bubble stays up, as in the game. */
export const EMOTE_MS = 4000;
export const CAPTION_FADE_MS = 200;
export const GAIT_SPEED: Record<Gait, number> = { walk: PLAYER_SPEED_PX_S, run: PLAYER_RUN_SPEED_PX_S };

export interface ActorState extends Point {
  facing: Facing;
  action: PlayerAction;
  /** Scene time the current action began, so a repeat of the same action can restart its animation. */
  actionSince: number;
  status: 'none' | 'focus' | 'break';
  visible: boolean;
}

interface Stride {
  points: Point[];
  startedAt: number;
  gait: Gait;
}

/** Walk `distance` along a polyline. `done` once the end is reached. */
export function alongPath(points: Point[], distance: number): Point & { dx: number; dy: number; done: boolean } {
  let left = Math.max(0, distance);
  let dx = 0;
  let dy = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    dx = b.x - a.x;
    dy = b.y - a.y;
    if (left < length) return { x: a.x + (dx * left) / length, y: a.y + (dy * left) / length, dx, dy, done: false };
    left -= length;
  }
  const end = points[points.length - 1]!;
  return { x: end.x, y: end.y, dx, dy, done: true };
}

function pathLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  }
  return total;
}

/** Events in the order they happen; ties keep the order they were written in. */
export function inOrder(events: readonly SceneEvent[]): SceneEvent[] {
  return [...events].sort((a, b) => a.t - b.t);
}

export function actorStateAt(actor: Actor, events: readonly SceneEvent[], t: number, route: Router): ActorState {
  const state: ActorState = {
    x: actor.x,
    y: actor.y,
    facing: actor.facing,
    action: 'idle',
    actionSince: 0,
    status: 'none',
    visible: true,
  };
  let stride: Stride | null = null;

  /** Bring a walk in progress up to `time`. */
  const advance = (time: number) => {
    if (!stride) return;
    const speed = GAIT_SPEED[stride.gait];
    const at = alongPath(stride.points, (speed * (time - stride.startedAt)) / 1000);
    state.x = at.x;
    state.y = at.y;
    state.facing = facingFromVector(at.dx, at.dy, state.facing);
    if (at.done) {
      state.action = 'idle';
      state.actionSince = stride.startedAt + (pathLength(stride.points) / speed) * 1000;
      stride = null;
    }
  };

  for (const event of inOrder(events)) {
    if (event.t > t) break;
    if (!('actor' in event) || event.actor !== actor.id) continue;
    advance(event.t);
    switch (event.type) {
      case 'move':
        stride = { points: route({ x: state.x, y: state.y }, { x: event.x, y: event.y }), startedAt: event.t, gait: event.gait };
        state.action = event.gait;
        state.actionSince = event.t;
        break;
      case 'action':
        stride = null;
        state.action = event.action;
        state.actionSince = event.t;
        if (event.facing) state.facing = event.facing;
        break;
      case 'place':
        stride = null;
        state.x = event.x;
        state.y = event.y;
        state.facing = event.facing ?? state.facing;
        state.action = event.action ?? 'idle';
        state.actionSince = event.t;
        break;
      case 'status':
        state.status = event.status;
        break;
      case 'visible':
        state.visible = event.visible;
        break;
    }
  }
  advance(t);

  // one-off actions end by themselves
  const lasts = state.action === 'celebrate' ? CELEBRATE_MS : state.action === 'jump' || state.action === 'runjump' ? PLAYER_JUMP_MS : null;
  if (lasts !== null && t - state.actionSince >= lasts) {
    state.actionSince += lasts;
    state.action = 'idle';
  }
  return state;
}

/** When an actor's walk starting at `startedAt` arrives, in scene time. */
export function arrivalTime(points: Point[], startedAt: number, gait: Gait): number {
  return startedAt + Math.ceil((pathLength(points) / GAIT_SPEED[gait]) * 1000);
}

/** The emote bubble an actor should be showing at `t`. */
export function emoteAt(events: readonly SceneEvent[], actorId: string, t: number) {
  let found: Extract<SceneEvent, { type: 'emote' }> | null = null;
  for (const event of inOrder(events)) {
    if (event.type === 'emote' && event.actor === actorId && t >= event.t && t < event.t + EMOTE_MS) found = event;
  }
  return found;
}

export interface CameraView extends Point {
  zoom: number;
}

/** The shot at `t`, or null when the scene has no camera keys. `where` locates a followed actor. */
export function cameraAt(
  keys: readonly CameraKey[],
  t: number,
  where: (actorId: string) => Point | null
): CameraView | null {
  if (keys.length === 0) return null;
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  let i = 0;
  while (i + 1 < sorted.length && sorted[i + 1]!.t <= t) i++;
  const resolve = (key: CameraKey): CameraView => {
    const anchor = key.follow ? where(key.follow) : null;
    return { x: (anchor?.x ?? 0) + key.x, y: (anchor?.y ?? 0) + key.y, zoom: key.zoom };
  };
  const from = sorted[i]!;
  const to = sorted[i + 1];
  const a = resolve(from);
  if (!to || to.ease === 'cut' || t <= from.t) return a;
  const b = resolve(to);
  const u = Math.min(1, (t - from.t) / (to.t - from.t));
  const k = to.ease === 'smooth' ? u * u * (3 - 2 * u) : u;
  // zoom stays whole so every art pixel is the same size on screen
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, zoom: Math.round(a.zoom + (b.zoom - a.zoom) * k) };
}

/** A jolt of the camera, in world pixels. */
export function shakeAt(events: readonly SceneEvent[], t: number): Point {
  const out = { x: 0, y: 0 };
  for (const event of events) {
    if (event.type !== 'shake' || t < event.t || t >= event.t + event.durationMs) continue;
    const strength = event.amp * (1 - (t - event.t) / event.durationMs);
    const step = Math.floor((t - event.t) / 33);
    out.x += Math.round(Math.sin(step * 12.9898) * strength);
    out.y += Math.round(Math.sin(step * 78.233) * strength);
  }
  return out;
}

export function environmentAt(scene: Scene, t: number): Pick<Scene, 'timeOfDay' | 'weather'> {
  const env = { timeOfDay: scene.timeOfDay, weather: scene.weather };
  for (const event of inOrder(scene.events)) {
    if (event.t > t) break;
    if (event.type === 'time') env.timeOfDay = event.value;
    if (event.type === 'weather') env.weather = event.value;
  }
  return env;
}

export interface CaptionState {
  id: string;
  text: string;
  position: CaptionPosition;
  alpha: number;
}

export function captionsAt(events: readonly SceneEvent[], t: number): CaptionState[] {
  const out: CaptionState[] = [];
  for (const event of inOrder(events)) {
    if (event.type !== 'caption' || t < event.t || t >= event.t + event.durationMs) continue;
    const alpha = Math.min(1, (t - event.t) / CAPTION_FADE_MS, (event.t + event.durationMs - t) / CAPTION_FADE_MS);
    out.push({ id: event.id, text: event.text, position: event.position, alpha });
  }
  return out;
}

/** How black the picture is, 0..1. A fade holds where it ends until the next one. */
export function fadeAt(events: readonly SceneEvent[], t: number): number {
  let level = 0;
  for (const event of inOrder(events)) {
    if (event.type !== 'fade' || event.t > t) continue;
    const to = event.to === 'black' ? 1 : 0;
    const u = event.durationMs > 0 ? Math.min(1, (t - event.t) / event.durationMs) : 1;
    // a fade up from black starts black even when nothing darkened the picture first
    const from = to === 0 ? Math.max(level, 1) : level;
    level = from + (to - from) * u;
  }
  return level;
}
