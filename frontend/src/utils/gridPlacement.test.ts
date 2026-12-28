import { describe, expect, it } from 'vitest';
import type { WidgetInstance } from '../types';
import { checkOverlap, findNextAvailablePosition } from './gridPlacement';

const widget = (id: string, x: number, y: number, width: number, height: number) =>
  ({ id, x, y, width, height }) as WidgetInstance;

describe('placing a new widget', () => {
  it('uses the first gap that is wide enough', () => {
    const widgets = [widget('a', 0, 0, 10, 4), widget('b', 14, 0, 10, 4)];
    expect(findNextAvailablePosition(widgets, 24, 24, 4, 4)).toEqual({ x: 10, y: 0 });
    expect(findNextAvailablePosition(widgets, 24, 24, 5, 4)).toEqual({ x: 0, y: 4 });
  });

  it('goes below a full panel', () => {
    expect(findNextAvailablePosition([widget('a', 0, 0, 24, 30)], 24, 24, 6, 6)).toEqual({ x: 0, y: 30 });
  });

  it('lets widgets touch but not overlap, and ignores the widget being moved', () => {
    const widgets = [widget('a', 0, 0, 4, 4)];
    expect(checkOverlap(4, 0, 4, 4, widgets)).toBe(false);
    expect(checkOverlap(3, 3, 4, 4, widgets)).toBe(true);
    expect(checkOverlap(3, 3, 4, 4, widgets, 'a')).toBe(false);
  });
});
