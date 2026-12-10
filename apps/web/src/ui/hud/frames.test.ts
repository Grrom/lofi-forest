import { describe, it, expect } from 'vitest';
import { applyHudTheme } from './theme';
import { PALETTES, SPRIG, buttonGrid, panelGrid } from './frames';

describe('HUD frames', () => {
  it('rounds the corners and nails each corner of a board', () => {
    const panel = panelGrid();
    const last = panel.length - 1;
    for (const [x, y] of [[0, 0], [last, 0], [0, last], [last, last]]) expect(panel[y][x]).toBe('.');
    expect(panel[0][10]).toBe('o');
    expect(panel.flat().filter((c) => c === 'w')).toHaveLength(4);
  });

  it('uses only colours its palette knows', () => {
    const check = (grid: readonly (readonly string[] | string)[], colors: object) => {
      for (const row of grid) for (const c of row) expect(c === '.' || c in colors, c).toBe(true);
    };
    check(panelGrid(), PALETTES.panel);
    check(buttonGrid(), PALETTES.button);
    check(SPRIG, PALETTES.sprig);
  });

  it('puts every frame on the page for the stylesheet', () => {
    const root = document.createElement('div');
    applyHudTheme(root);
    expect(root.style.getPropertyValue('--hud-frame-panel')).toContain('data:image/svg+xml');
    expect(root.style.getPropertyValue('--hud-sprig')).toContain('data:image/svg+xml');
  });
});
