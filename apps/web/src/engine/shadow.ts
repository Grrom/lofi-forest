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

/** Layers of a soft shadow, outermost first, as changes to the radii. */
export const SHADOW_LAYERS = [{ grow: 1 }, { grow: -1 }, { grow: -3 }] as const;

const [, RGB, ALPHA] = /rgba\(([^)]*),\s*([\d.]+)\)/.exec(ATMOSPHERE_COLORS.contactShadow)!;
export const SHADOW_TINT = RGB!.split(',').reduce((c, part) => (c << 8) | Number(part), 0);
/** Alpha of one layer, so that all of them stacked reach the shadow's full strength. */
export const SHADOW_LAYER_ALPHA = 1 - (1 - Number(ALPHA)) ** (1 / SHADOW_LAYERS.length);

/** A soft contact shadow: stacked whole-pixel ellipses centred on (x, baseY), darkest in the middle. */
export function drawContactShadow(graphics: Graphics, x: number, baseY: number, rx: number, ry: number): Graphics {
  for (const { grow } of SHADOW_LAYERS) {
    for (const row of ellipseRows(Math.max(1, rx + grow), Math.max(1, ry + Math.sign(grow)))) {
      graphics.rect(Math.round(x) - row.halfWidth, Math.round(baseY) + row.y, row.halfWidth * 2, 1);
    }
    graphics.fill({ color: SHADOW_TINT, alpha: SHADOW_LAYER_ALPHA });
  }
  return graphics;
}
