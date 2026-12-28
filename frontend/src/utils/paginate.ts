/** Position of one row inside its list, in layout pixels */
export interface RowBox {
  top: number;
  bottom: number;
}

/**
 * Split rows into pages that each fit `height`; returns the index of the first row of each page.
 * A row taller than a page gets a page of its own.
 */
export function pageStarts(rows: readonly RowBox[], height: number): number[] {
  const starts = [0];
  rows.forEach((row, index) => {
    const first = starts[starts.length - 1];
    if (index > first && row.bottom - rows[first].top > height) starts.push(index);
  });
  return starts;
}

/** The page that holds the row at `index`. */
export function pageOf(starts: readonly number[], index: number): number {
  return starts.reduce((page, start, i) => (start <= index ? i : page), 0);
}
