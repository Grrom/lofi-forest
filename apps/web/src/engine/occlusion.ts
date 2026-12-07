// When an asset marked `translucent` stands between the camera and your character (a tree, the cottage, a boulder), it turns see-through
// so you can still see yourself. Pure: no Pixi.

/** How see-through a thing in the way becomes, and how long the change takes (wall-clock). */
export const COVERED_ALPHA = 0.18;
/** Tree trunks fade half as far as canopies when your character walks behind them. */
export const TRUNK_COVERED_ALPHA = (1 + COVERED_ALPHA) / 2;
export const FADE_MS = 160;

/** The part of a character that matters, measured from the point between their feet. */
const BODY = { w: 18, h: 40 };
const COLS = 3;
const ROWS = 5;
/** This many of the sample points hidden counts as being behind it. */
const HIDDEN_POINTS = 4;

export interface Cover {
  /** Where the picture is on the map, in px. */
  left: number;
  top: number;
  w: number;
  h: number;
  /** The row it stands on: only someone further up the screen is behind it. Null for what always draws on top. */
  footY: number | null;
  /** Whether the picture has a pixel at this point of its box, in map px from its top left. */
  solidAt(x: number, y: number): boolean;
}

/** Whether a character with their feet at (x, y) is hidden behind `c`. */
export function hides(c: Cover, x: number, y: number): boolean {
  if (c.footY !== null && y >= c.footY) return false;
  if (x + BODY.w / 2 < c.left || x - BODY.w / 2 >= c.left + c.w || y < c.top || y - BODY.h >= c.top + c.h) return false;
  let hidden = 0;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const px = x - BODY.w / 2 + (col * BODY.w) / (COLS - 1) - c.left;
      const py = y - 2 - (row * (BODY.h - 2)) / (ROWS - 1) - c.top;
      if (px >= 0 && py >= 0 && px < c.w && py < c.h && c.solidAt(px, py)) hidden++;
    }
  }
  return hidden >= HIDDEN_POINTS;
}

/** One step of the fade from `alpha` toward see-through or solid, `elapsedMs` after the last. */
export function fadeToward(alpha: number, covered: boolean, elapsedMs: number, coveredAlpha = COVERED_ALPHA): number {
  const step = ((1 - coveredAlpha) * Math.max(0, elapsedMs)) / FADE_MS;
  return covered ? Math.max(coveredAlpha, alpha - step) : Math.min(1, alpha + step);
}
