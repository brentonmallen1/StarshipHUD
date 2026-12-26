import { describe, expect, it, vi } from 'vitest';
import { fitScale, layoutPixelHeight, layoutsEqual, type RGLLayoutItem, laptopOverflow } from './panelGrid';

// The registry pulls in every widget and its styles; only its minimum sizes are used here
vi.mock('../components/widgets/widgetRegistry', () => ({ getWidgetType: () => undefined }));

const item = (i: string, y = 0, h = 4): RGLLayoutItem => ({ i, x: 0, y, w: 4, h });

describe('panel grid', () => {
  it('measures rows, the gaps between them and the padding', () => {
    // 24 rows of 17px, 23 gaps of 16px, 8px above and below
    expect(layoutPixelHeight([item('a', 0, 10), item('b', 10, 14)])).toBe(792);
    expect(layoutPixelHeight([])).toBe(0);
  });

  it('shrinks a tall panel to fit and never enlarges a short one', () => {
    expect(fitScale([item('a', 0, 24)], 396)).toBe(0.5);
    expect(fitScale([item('a', 0, 24)], 2000)).toBe(1);
    expect(fitScale([item('a', 0, 24)], 0)).toBe(1);
  });

  it('compares positions only, in any order', () => {
    const moved = { ...item('a'), static: true };
    expect(layoutsEqual([item('a'), item('b', 4)], [item('b', 4), moved])).toBe(true);
    expect(layoutsEqual([item('a')], [item('a', 1)])).toBe(false);
    expect(layoutsEqual([item('a')], [item('b')])).toBe(false);
  });
});

describe('laptopOverflow', () => {
  const rows = (h: number) => [{ i: 'a', x: 0, y: 0, w: 24, h }];

  it('says nothing about a layout that fits', () => {
    expect(laptopOverflow([])).toBeNull();
    expect(laptopOverflow(rows(21))).toBeNull();
  });

  it('names the shrunk text size and the rows to remove', () => {
    expect(laptopOverflow(rows(22))).toEqual({ percent: 99, extraRows: 1 });
    expect(laptopOverflow(rows(32))).toEqual({ percent: 68, extraRows: 11 });
  });
});
