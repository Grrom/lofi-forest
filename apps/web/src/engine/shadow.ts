import type { Graphics } from 'pixi.js';
import { ATMOSPHERE_COLORS } from '@lofi/shared';

/** The pixel rows of a horizontal ellipse centred on (0, 0). */
export function ellipseRows(rx: number, ry: number): Array<{ y: number; halfWidth: number }> {
  const rows: Array<{ y: number; halfWidth: number }> = [];
  for (let y = -ry; y < ry; y++) {
    const halfWidth = Math.round(rx * Math.sqrt(1 - ((y + 0.5) / ry) ** 2));
    if (halfWidth > 0) rows.push({ y, halfWidth });
  }
  return rows;
}

/** A translucent contact shadow made of whole-pixel rows, centred on (x, baseY). */
export function drawContactShadow(graphics: Graphics, x: number, baseY: number, rx: number, ry: number): Graphics {
  for (const row of ellipseRows(rx, ry)) {
    graphics.rect(Math.round(x) - row.halfWidth, Math.round(baseY) + row.y, row.halfWidth * 2, 1);
  }
  return graphics.fill(ATMOSPHERE_COLORS.contactShadow);
}
