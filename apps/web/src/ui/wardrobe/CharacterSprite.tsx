import { useEffect, useRef } from 'react';
import type { Facing, Outfit, PlayerAction } from '@lofi/shared';
import { renderPose } from '../../engine/character/rig';
import { mirrorOf, poseFor, viewOf } from '../../engine/character/poses';
import { lookForOutfit } from '../../engine/character/look';
import { FEET_X, FEET_Y, FRAME_H, FRAME_W, RIG_SCALE } from '../../engine/character/characterTextures';

/** The part of the 64 x 64 frame to show. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CROPS = {
  frame: { x: 0, y: 0, w: FRAME_W, h: FRAME_H },
  body: { x: 8, y: 2, w: 48, h: 60 },
  head: { x: 12, y: 2, w: 40, h: 40 },
  torso: { x: 16, y: 26, w: 32, h: 30 },
  legs: { x: 16, y: 34, w: 32, h: 28 },
  feet: { x: 18, y: 42, w: 28, h: 20 },
} satisfies Record<string, Crop>;

interface Props {
  outfit: Outfit;
  action?: PlayerAction;
  facing?: Facing;
  frame?: number;
  crop?: Crop;
  /** Screen pixels per art pixel. */
  scale: number;
  className?: string;
}

/** One frame of the character in an outfit, drawn on a 2D canvas (for menus and tools; the world uses Pixi). */
export function CharacterSprite({ outfit, action = 'idle', facing = 'down', frame = 0, crop = CROPS.body, scale, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { baseId, hatId, colorHex, wear } = outfit;
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, crop.w, crop.h);
    const image = ctx.createImageData(crop.w, crop.h);
    const p = renderPose(poseFor(action, viewOf(facing), frame), lookForOutfit({ baseId, hatId, colorHex, wear }), RIG_SCALE);
    const flip = mirrorOf(facing) ? -1 : 1;
    for (let k = 0; k < p.n; k++) {
      const x = FEET_X + flip * p.xs[k] - crop.x, y = FEET_Y + p.ys[k] - crop.y;
      if (x < 0 || y < 0 || x >= crop.w || y >= crop.h) continue;
      const c = p.color[k], o = (y * crop.w + x) * 4;
      image.data[o] = (c >>> 16) & 255;
      image.data[o + 1] = (c >>> 8) & 255;
      image.data[o + 2] = c & 255;
      image.data[o + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [baseId, hatId, colorHex, wear, action, facing, frame, crop]);
  return (
    <canvas
      ref={ref}
      width={crop.w}
      height={crop.h}
      className={className}
      aria-hidden="true"
      style={{ width: crop.w * scale, height: crop.h * scale, imageRendering: 'pixelated', display: 'block' }}
    />
  );
}
