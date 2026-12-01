import type { Graphics } from 'pixi.js';
import { ATMOSPHERE_COLORS } from '@lofi/shared';
import { ellipseRows } from './ambient';

/** Soft translucent ellipse built from whole-pixel rows, centered on (x, baseY). */
export function drawContactShadow(
  graphics: Graphics,
  x: number,
  baseY: number,
  rx: number,
  ry: number
): Graphics {
  for (const row of ellipseRows(rx, ry)) {
    graphics.rect(Math.round(x) - row.halfWidth, Math.round(baseY) + row.y, row.halfWidth * 2, 1);
  }
  return graphics.fill(ATMOSPHERE_COLORS.contactShadow);
}
