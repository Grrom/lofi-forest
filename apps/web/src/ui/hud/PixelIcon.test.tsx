import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { ICONS, ICON_COLORS, ICON_SIZE, PixelIcon } from './PixelIcon';

describe('PixelIcon', () => {
  it('every icon is a square grid using only known colours', () => {
    for (const [name, rows] of Object.entries(ICONS)) {
      expect(rows, name).toHaveLength(ICON_SIZE);
      for (const row of rows) {
        expect(row, name).toHaveLength(ICON_SIZE);
        for (const char of row) expect(char === '.' || char in ICON_COLORS, `${name}: ${char}`).toBe(true);
      }
    }
  });

  it('draws one square per painted pixel and is hidden from screen readers', () => {
    const { container } = render(<PixelIcon name="pause" />);
    const painted = ICONS.pause.join('').replace(/\./g, '').length;
    expect(container.querySelectorAll('rect')).toHaveLength(painted);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
