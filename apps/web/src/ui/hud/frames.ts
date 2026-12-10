import { ART_PALETTE } from '@lofi/shared';

/**
 * The HUD's wooden boards and buttons, drawn as pixels and used as CSS nine-slices, so corners round in whole
 * art pixels like everything else in the world.
 */

export type Grid = string[][];

const wood = ART_PALETTE.pubWood;
const BOARD = { o: ART_PALETTE.wood.deep, l: wood.highlight, m: wood.mid, d: wood.shadow, f: wood.deep };

/** A rounded square, outlined, with rings of colour from the outside in: lit above the middle, shaded below. */
function rounded(size: number, radius: number, rings: [top: string, bottom: string][]): Grid {
  const inside = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return false;
    const dx = Math.max(radius - x - 0.5, x + 0.5 - (size - radius), 0);
    const dy = Math.max(radius - y - 0.5, y + 0.5 - (size - radius), 0);
    return dx * dx + dy * dy <= radius * radius;
  };
  const grid: Grid = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => (inside(x, y) ? 'f' : '.'))
  );
  rings.forEach(([top, bottom], depth) => {
    const edge: [number, number][] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (grid[y][x] !== 'f') continue;
        // Anything already painted (or off the board) next door puts this pixel on the next ring
        const touches = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(
          ([nx, ny]) => !inside(nx, ny) || (depth > 0 && grid[ny][nx] !== 'f')
        );
        if (touches) edge.push([x, y]);
      }
    }
    for (const [x, y] of edge) grid[y][x] = y < size / 2 ? top : bottom;
  });
  return grid;
}

export const PANEL_SIZE = 20;
export const PANEL_SLICE = 8;
export const BUTTON_SIZE = 12;
export const BUTTON_SLICE = 5;

/** A board with a thick rim and a brass nail in each corner. */
export function panelGrid(): Grid {
  const grid = rounded(PANEL_SIZE, 6, [['o', 'o'], ['l', 'd'], ['m', 'd'], ['o', 'o']]);
  const far = PANEL_SIZE - 6;
  for (const [x, y] of [[4, 4], [far, 4], [4, far], [far, far]]) {
    grid[y][x] = 'w';
    grid[y][x + 1] = grid[y + 1][x] = 'y';
    grid[y + 1][x + 1] = 'o';
  }
  return grid;
}

/** A small rounded block with a thicker lip underneath, so it looks like it can be pushed. */
export function buttonGrid(): Grid {
  const grid = rounded(BUTTON_SIZE, 4, [['o', 'o'], ['l', 'd']]);
  const lip = BUTTON_SIZE - 3;
  grid[lip] = grid[lip].map((c) => (c === 'f' ? 'd' : c));
  return grid;
}

/** A leafy sprig with a flower, laid over the top edge of the bigger boards. */
export const SPRIG = [
  '.....gg.................',
  '...ggGGg....yy..........',
  '..gGGGGGg..yooy...gg....',
  '.gGGDGGGGg..yy..ggGGg...',
  'gGGDDDGGGGGg..gGGGGGGGg.',
  '.DDD.DDDGGGGGGGGDDDDDD..',
  '......D..DDDDDDD...D....',
  '.........D...D..........',
];

const leaf = ART_PALETTE.foliage;

export const PALETTES = {
  panel: { ...BOARD, y: ART_PALETTE.swatch.mustard, w: ART_PALETTE.swatch.cream },
  button: { ...BOARD, f: wood.shadow, d: wood.deep },
  hover: { ...BOARD, f: wood.mid, d: wood.shadow },
  on: { ...BOARD, f: ART_PALETTE.grass.shadow, l: ART_PALETTE.grass.highlight, d: ART_PALETTE.grass.deep },
  danger: { ...BOARD, f: ART_PALETTE.brick.shadow, l: ART_PALETTE.brick.highlight, d: ART_PALETTE.brick.deep },
  sprig: {
    g: leaf.highlight,
    G: leaf.mid,
    D: leaf.shadow,
    y: ART_PALETTE.swatch.mustard,
    o: ART_PALETTE.swatch.rust,
  },
} satisfies Record<string, Record<string, string>>;

export function gridToUrl(grid: readonly (readonly string[] | string)[], colors: Record<string, string>): string {
  const rects = grid.flatMap((row, y) =>
    [...row].map((char, x) =>
      char === '.' ? '' : `<rect x='${x}' y='${y}' width='1' height='1' fill='${colors[char]}'/>`
    )
  );
  const [w, h] = [grid[0].length, grid.length];
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' shape-rendering='crispEdges'>${rects.join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function hudFrames(): Record<string, string> {
  const button = buttonGrid();
  return {
    '--hud-frame-panel': gridToUrl(panelGrid(), PALETTES.panel),
    '--hud-frame-button': gridToUrl(button, PALETTES.button),
    '--hud-frame-hover': gridToUrl(button, PALETTES.hover),
    '--hud-frame-on': gridToUrl(button, PALETTES.on),
    '--hud-frame-danger': gridToUrl(button, PALETTES.danger),
    '--hud-sprig': gridToUrl(SPRIG, PALETTES.sprig),
  };
}
