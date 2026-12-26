import { describe, expect, it } from 'vitest';
import { pageOf, pageStarts, type RowBox } from './paginate';

/** Rows stacked with a 5 px gap, as offsetTop reports them */
function stack(...heights: number[]): RowBox[] {
  let top = 100;
  return heights.map((height) => {
    const row = { top, bottom: top + height };
    top += height + 5;
    return row;
  });
}

describe('pageStarts', () => {
  it('keeps rows that fit on one page', () => {
    expect(pageStarts(stack(20, 20, 20), 70)).toEqual([0]);
  });
  it('starts a new page at the first row that would be cut off', () => {
    expect(pageStarts(stack(20, 20, 20), 69)).toEqual([0, 2]);
  });
  it('gives a row taller than the page a page of its own', () => {
    expect(pageStarts(stack(20, 200, 20), 50)).toEqual([0, 1, 2]);
  });
  it('has one page when there are no rows', () => {
    expect(pageStarts([], 50)).toEqual([0]);
  });
});

describe('pageOf', () => {
  it('finds the page holding a row', () => {
    expect([0, 1, 2, 3, 9].map((row) => pageOf([0, 2, 3], row))).toEqual([0, 0, 1, 2, 2]);
  });
});
